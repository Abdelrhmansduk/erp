/**
 * Enterprise Resilient Storage Engine (IndexedDB + In-Memory Write-Through Cache + Quota-Safe LocalStorage)
 * Prevents 5MB Browser LocalStorage QuotaExceededError on large ledgers, trial balances, and BOQ sheets.
 */

import { decryptStoragePayload, encryptStoragePayload } from '../../utils/securitySanitizers';
import {
  supabase,
  isDummySupabase,
  isSupabaseCircuitOpen,
  hasActiveSupabaseAuthSession,
} from '../supabaseClient';

const IDB_DATABASE_NAME = 'ALSULAIM_ERP_IDB_V1';
const IDB_DATABASE_VERSION = 1;
const IDB_STORE_NAME = 'erp_kv_store';
const DEFAULT_MAX_LOCALSTORAGE_BYTES = 1_800_000; // ~1.8 MB per key safety threshold
const MAX_CLOUD_KV_BYTES = 3_500_000; // ~3.5 MB cloud KV threshold (syncs CVs, ledgers, HR catalogs; skips >10MB static sheets)

function canSyncCloudKvInBrowser(): boolean {
  return hasActiveSupabaseAuthSession();
}

function isCrossCompanySharedHrKey(key: string): boolean {
  return (
    key.startsWith('HR_INTV_CV_BIN_') ||
    key.startsWith('ALSULAIM_HR_') ||
    key.startsWith('ALSULAIM_REGISTERED_BIOMETRIC_DEVICES')
  );
}

function resolveActiveCloudCompanyId(key: string): string {
  if (isCrossCompanySharedHrKey(key)) {
    return 'SAF';
  }
  const compMatch = key.match(/_(SAF|YAQ|TOP|DAR|KAS|ALL|HOLDING)$/i);
  if (compMatch?.[1]) {
    const c = compMatch[1].toUpperCase();
    return c === 'ALL' ? 'all' : c;
  }
  if (key.startsWith('kas_')) return 'KAS';
  if (key.startsWith('erp_shelter_') || key.startsWith('DAR_')) return 'DAR';
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const rawActive = decryptStoragePayload(window.localStorage.getItem('alsulaim_active_company'));
      if (rawActive && rawActive.trim()) return rawActive.trim();
      const rawLocked = decryptStoragePayload(
        window.localStorage.getItem('ALSULAIM_LOCKED_SESSION_COMPANY')
      );
      if (rawLocked && rawLocked.trim()) return rawLocked.trim();
      const rawUser = decryptStoragePayload(window.localStorage.getItem('ALSULAIM_AUTH_USER'));
      if (rawUser) {
        const parsed = JSON.parse(rawUser);
        if (parsed?.company_id) return String(parsed.company_id).trim();
      }
    } catch {
      // ignore
    }
  }
  return 'SAF';
}

interface StoredEnvelope<T = unknown> {
  key: string;
  value: T;
  updatedAt: string;
  byteSize: number;
}

class ErpIndexedStorageEngine {
  private memoryCache = new Map<string, unknown>();
  private localStorageMirroredKeys = new Set<string>();
  private localUpdatedAt = new Map<string, string>();
  private lastCloudCheckTs = new Map<string, number>();
  private pendingCloudKeys = new Set<string>();
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private hydrationInFlight = new Set<string>();

  constructor() {
    if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
      const flush = () => {
        this.lastCloudCheckTs.clear();
        void this.flushPendingCloudKv();
      };
      window.addEventListener('kas-supabase-session-ready', flush);
      window.addEventListener('alsulaim-auth-updated', flush);
      window.addEventListener('online', flush);
    }
  }

  /**
   * Check whether IndexedDB API is available in the current runtime environment
   */
  public isIndexedDbSupported(): boolean {
    return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB !== null;
  }

  /**
   * Lazily open the IndexedDB database connection
   */
  private openDb(): Promise<IDBDatabase | null> {
    if (!this.isIndexedDbSupported()) {
      return Promise.resolve(null);
    }
    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = globalThis.indexedDB.open(IDB_DATABASE_NAME, IDB_DATABASE_VERSION);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
            db.createObjectStore(IDB_STORE_NAME, { keyPath: 'key' });
          }
        };

        request.onsuccess = () => {
          resolve(request.result);
        };

        request.onerror = () => {
          resolve(null);
        };
      } catch {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  /**
   * Asynchronously read a value from IndexedDB (falling back to memoryCache and localStorage)
   */
  public async getAsync<T>(key: string, fallback?: T): Promise<T | undefined> {
    if (this.memoryCache.has(key)) {
      return this.memoryCache.get(key) as T;
    }

    const db = await this.openDb();
    if (db) {
      const idbResult = await new Promise<{ value: T; updatedAt?: string } | undefined>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readonly');
          const store = tx.objectStore(IDB_STORE_NAME);
          const req = store.get(key);
          req.onsuccess = () => {
            const record = req.result as StoredEnvelope<T> | undefined;
            resolve(record ? { value: record.value, updatedAt: record.updatedAt } : undefined);
          };
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      });

      if (idbResult !== undefined) {
        this.memoryCache.set(key, idbResult.value);
        if (idbResult.updatedAt && !this.localUpdatedAt.has(key)) {
          this.localUpdatedAt.set(key, idbResult.updatedAt);
        }
        return idbResult.value;
      }
    }

    // Fallback to localStorage
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = decryptStoragePayload(localStorage.getItem(key));
        if (raw !== null) {
          const parsed = JSON.parse(raw) as T;
          this.memoryCache.set(key, parsed);
          return parsed;
        }
      }
    } catch {
      // Ignore parse or security errors
    }

    // Cloud KV fallback (`erp_cloud_kv_store`) for cross-device / cross-browser hydration
    if (
      import.meta.env?.MODE !== 'test' &&
      !isDummySupabase &&
      !isSupabaseCircuitOpen() &&
      canSyncCloudKvInBrowser()
    ) {
      try {
        const companyId = resolveActiveCloudCompanyId(key);
        let q = supabase.from('erp_cloud_kv_store').select('value').eq('key', key);
        if (!isCrossCompanySharedHrKey(key) && companyId !== 'all') {
          q = q.eq('company_id', companyId);
        }
        const { data, error } = await q.order('updated_at', { ascending: false }).limit(1).maybeSingle();
        if (!error && data && data.value !== undefined && data.value !== null) {
          const cloudVal = data.value as T;
          this.memoryCache.set(key, cloudVal);
          return cloudVal;
        }
      } catch {
        // Ignore cloud KV read errors
      }
    }

    return fallback;
  }

  private reconcileWithCloudKv(key: string): void {
    if (
      import.meta.env?.MODE === 'test' ||
      isDummySupabase ||
      isSupabaseCircuitOpen() ||
      !canSyncCloudKvInBrowser() ||
      this.pendingCloudKeys.has(key)
    ) {
      return;
    }
    const now = Date.now();
    const lastCheck = this.lastCloudCheckTs.get(key) || 0;
    if (now - lastCheck < 12_000) return;
    this.lastCloudCheckTs.set(key, now);

    const companyId = resolveActiveCloudCompanyId(key);
    let q = supabase.from('erp_cloud_kv_store').select('value, updated_at').eq('key', key);
    if (!isCrossCompanySharedHrKey(key) && companyId !== 'all') {
      q = q.eq('company_id', companyId);
    }
    void q
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(
        ({ data, error }) => {
          if (error || !data || data.value === undefined || data.value === null) return;
          const cloudTs = typeof data.updated_at === 'string' ? data.updated_at : '';
          const localTs = this.localUpdatedAt.get(key) || '';
          const cloudEpoch = cloudTs ? Date.parse(cloudTs) : 0;
          const localEpoch = localTs ? Date.parse(localTs) : 0;
          // Never overwrite an active in-memory/IDB value whose timestamp is unknown unless cloud actually has a valid timestamp and local doesn't exist
          const hasLocalValue = this.memoryCache.has(key);
          const shouldApplyCloud =
            (!hasLocalValue && Boolean(cloudTs)) ||
            (localEpoch > 0 && cloudEpoch > localEpoch);
          if (shouldApplyCloud) {
            this.memoryCache.set(key, data.value);
            if (cloudTs) this.localUpdatedAt.set(key, cloudTs);
            void this.setIdbOnlyAsync(key, data.value, cloudTs || new Date().toISOString());
            try {
              if (typeof localStorage !== 'undefined') {
                const serialized = JSON.stringify(data.value);
                if (serialized.length <= DEFAULT_MAX_LOCALSTORAGE_BYTES) {
                  localStorage.setItem(key, encryptStoragePayload(serialized));
                  this.localStorageMirroredKeys.add(key);
                }
              }
            } catch {
              // ignore quota
            }
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('alsulaim_erp_storage_hydrated', {
                  detail: { key, updatedAt: cloudTs || new Date().toISOString() },
                })
              );
              window.dispatchEvent(new Event('erp-data-updated'));
            }
          }
        },
        () => {}
      );
  }

  public async flushPendingCloudKv(): Promise<void> {
    if (
      import.meta.env?.MODE === 'test' ||
      isDummySupabase ||
      isSupabaseCircuitOpen() ||
      !canSyncCloudKvInBrowser() ||
      this.pendingCloudKeys.size === 0
    ) {
      return;
    }
    const keys = Array.from(this.pendingCloudKeys);
    for (const k of keys) {
      const val = this.memoryCache.get(k);
      if (val === undefined) {
        this.pendingCloudKeys.delete(k);
        continue;
      }
      let len = 0;
      try {
        len = JSON.stringify(val).length;
      } catch {
        len = 0;
      }
      if (len <= 0 || len > MAX_CLOUD_KV_BYTES) {
        this.pendingCloudKeys.delete(k);
        continue;
      }
      const companyId = resolveActiveCloudCompanyId(k);
      const nowIso = this.localUpdatedAt.get(k) || new Date().toISOString();
      const { error } = await supabase
        .from('erp_cloud_kv_store')
        .upsert(
          [{ company_id: companyId, key: k, value: val as any, byte_size: len, updated_at: nowIso }],
          { onConflict: 'company_id,key' }
        );
      if (!error) {
        this.pendingCloudKeys.delete(k);
      }
    }
  }

  private pushCloudKvAsync<T>(key: string, value: T, byteSize: number): void {
    const nowIso = new Date().toISOString();
    this.localUpdatedAt.set(key, nowIso);
    if (
      import.meta.env?.MODE === 'test' ||
      isDummySupabase ||
      byteSize <= 0 ||
      byteSize > MAX_CLOUD_KV_BYTES
    ) {
      return;
    }
    if (isSupabaseCircuitOpen() || !canSyncCloudKvInBrowser()) {
      this.pendingCloudKeys.add(key);
      return;
    }
    const companyId = resolveActiveCloudCompanyId(key);
    void supabase
      .from('erp_cloud_kv_store')
      .upsert(
        [
          {
            company_id: companyId,
            key,
            value: value as any,
            byte_size: byteSize,
            updated_at: nowIso,
          },
        ],
        { onConflict: 'company_id,key' }
      )
      .then(
        ({ error }) => {
          if (error) {
            this.pendingCloudKeys.add(key);
          } else {
            this.pendingCloudKeys.delete(key);
          }
        },
        () => {
          this.pendingCloudKeys.add(key);
        }
      );
  }

  /**
   * Read directly from local IndexedDB without triggering cloud KV fallback
   */
  public async getIdbOnlyAsync<T>(key: string): Promise<T | undefined> {
    if (this.memoryCache.has(key)) {
      return this.memoryCache.get(key) as T;
    }
    const db = await this.openDb();
    if (!db) return undefined;
    return new Promise<T | undefined>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readonly');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => {
          const record = req.result as StoredEnvelope<T> | undefined;
          if (record) {
            this.memoryCache.set(key, record.value);
            if (record.updatedAt) this.localUpdatedAt.set(key, record.updatedAt);
            resolve(record.value);
          } else {
            resolve(undefined);
          }
        };
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  }

  /**
   * Write directly to local IndexedDB & memoryCache without pushing to erp_cloud_kv_store
   */
  public async setIdbOnlyAsync<T>(key: string, value: T, updatedAt?: string): Promise<boolean> {
    this.memoryCache.set(key, value);
    const ts = updatedAt || new Date().toISOString();
    this.localUpdatedAt.set(key, ts);
    const db = await this.openDb();
    if (!db) return false;
    let computedBytes = 0;
    try {
      computedBytes = JSON.stringify(value).length;
    } catch {
      computedBytes = 0;
    }
    return new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const envelope: StoredEnvelope<T> = {
          key,
          value,
          updatedAt: ts,
          byteSize: computedBytes,
        };
        const req = store.put(envelope);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * Asynchronously persist a value into IndexedDB and update the write-through memory cache
   */
  public async setAsync<T>(key: string, value: T): Promise<boolean> {
    this.memoryCache.set(key, value);
    let computedBytes = 0;
    try {
      computedBytes = JSON.stringify(value).length;
    } catch {
      computedBytes = 0;
    }
    this.pushCloudKvAsync(key, value, computedBytes);

    const db = await this.openDb();
    if (!db) {
      return false;
    }

    return new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const envelope: StoredEnvelope<T> = {
          key,
          value,
          updatedAt: new Date().toISOString(),
          byteSize: computedBytes,
        };

        const req = store.put(envelope);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * Asynchronously remove a key from IndexedDB, memoryCache, and localStorage
   */
  public async removeAsync(key: string): Promise<boolean> {
    this.memoryCache.delete(key);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore
    }

    const db = await this.openDb();
    if (!db) {
      return true;
    }

    return new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.delete(key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * Synchronous read with write-through memory cache and automatic background IndexedDB hydration
   */
  public getSync<T>(key: string, fallback: T): T {
    this.reconcileWithCloudKv(key);
    if (this.memoryCache.has(key)) {
      if (this.localStorageMirroredKeys.has(key) && typeof localStorage !== 'undefined') {
        try {
          if (localStorage.getItem(key) === null) {
            this.memoryCache.delete(key);
            this.localStorageMirroredKeys.delete(key);
          } else {
            return this.memoryCache.get(key) as T;
          }
        } catch {
          return this.memoryCache.get(key) as T;
        }
      } else {
        return this.memoryCache.get(key) as T;
      }
    }

    try {
      if (typeof localStorage !== 'undefined') {
        const raw = decryptStoragePayload(localStorage.getItem(key));
        if (raw !== null) {
          const parsed = JSON.parse(raw) as T;
          this.memoryCache.set(key, parsed);
          this.localStorageMirroredKeys.add(key);
          return parsed;
        }
      }
    } catch {
      // Ignore parse or security errors
    }

    // Trigger non-blocking background hydration from IndexedDB
    if (this.isIndexedDbSupported() && !this.hydrationInFlight.has(key)) {
      this.hydrationInFlight.add(key);
      void this.getAsync<T>(key).then((hydrated) => {
        this.hydrationInFlight.delete(key);
        if (hydrated !== undefined && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('alsulaim_erp_storage_hydrated', {
              detail: { key, updatedAt: new Date().toISOString() },
            })
          );
        }
      });
    }

    return fallback;
  }

  /**
   * Synchronous quota-guarded write:
   * 1. Immediately updates in-memory write-through cache (0ms latency).
   * 2. Safely writes to localStorage if payload is within threshold; catches QuotaExceededError gracefully.
   * 3. Queues asynchronous IndexedDB persistence for unlimited capacity.
   */
  public setSync<T>(
    key: string,
    value: T,
    options?: { maxLocalStorageBytes?: number }
  ): { storedInMemory: boolean; storedInLocalStorage: boolean; queuedForIdb: boolean } {
    this.memoryCache.set(key, value);

    let storedInLocalStorage = false;
    const maxBytes = options?.maxLocalStorageBytes ?? DEFAULT_MAX_LOCALSTORAGE_BYTES;

    try {
      if (typeof localStorage !== 'undefined') {
        const serialized = JSON.stringify(value);
        if (serialized.length <= maxBytes) {
          localStorage.setItem(key, encryptStoragePayload(serialized));
          storedInLocalStorage = true;
          this.localStorageMirroredKeys.add(key);
        } else {
          // Payload exceeds safe LocalStorage threshold; remove stale LocalStorage entry and rely on IndexedDB + Memory
          localStorage.removeItem(key);
          this.localStorageMirroredKeys.delete(key);
        }
      }
    } catch {
      // QuotaExceededError or private browsing restriction — safely absorbed by memoryCache + IndexedDB
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(key);
        }
      } catch {
        // Ignore
      }
      this.localStorageMirroredKeys.delete(key);
      storedInLocalStorage = false;
    }

    const queuedForIdb = this.isIndexedDbSupported();
    if (queuedForIdb) {
      void this.setAsync(key, value);
    } else {
      let computedBytes = 0;
      try {
        computedBytes = JSON.stringify(value).length;
      } catch {
        computedBytes = 0;
      }
      this.pushCloudKvAsync(key, value, computedBytes);
    }

    return {
      storedInMemory: true,
      storedInLocalStorage,
      queuedForIdb,
    };
  }

  /**
   * Synchronously clear a key from memory and localStorage, and queue IndexedDB deletion
   */
  public removeSync(key: string): void {
    this.memoryCache.delete(key);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore
    }
    if (this.isIndexedDbSupported()) {
      void this.removeAsync(key);
    }
  }

  /**
   * Clear in-memory cache (useful in unit tests)
   */
  public clearMemoryCache(): void {
    this.memoryCache.clear();
  }

  /**
   * Reset all transient runtime caches on sign-out or session switch without discarding persisted IDB drafts
   */
  public resetSessionRuntimeCaches(): void {
    this.memoryCache.clear();
    this.localUpdatedAt.clear();
    this.lastCloudCheckTs.clear();
    this.pendingCloudKeys.clear();
    this.hydrationInFlight.clear();
  }

  /**
   * Diagnostic metrics for storage health inspection
   */
  public getStorageDiagnostics(): {
    memoryKeysCount: number;
    localStorageUsedBytes: number;
    idbSupported: boolean;
  } {
    let localStorageUsedBytes = 0;
    try {
      if (typeof localStorage !== 'undefined') {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k) {
            const v = localStorage.getItem(k) || '';
            localStorageUsedBytes += k.length + v.length;
          }
        }
      }
    } catch {
      localStorageUsedBytes = 0;
    }

    return {
      memoryKeysCount: this.memoryCache.size,
      localStorageUsedBytes,
      idbSupported: this.isIndexedDbSupported(),
    };
  }
}

export const erpIndexedStorage = new ErpIndexedStorageEngine();

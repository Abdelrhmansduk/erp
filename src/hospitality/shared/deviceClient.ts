/**
 * Tablet-side Edge Gateway & Realtime client for `cafe.kas-erp.com`.
 *
 * Tablets never hold a Supabase Auth session. Every mutation/query runs through
 * `/api/hospitality-device` with the device's secret token, and failed network
 * mutations enqueue automatically into IndexedDB (`hospOfflineQueue.ts`).
 */
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type {
  HospBootstrap,
  HospDeliveryQueue,
  HospGuestSessionSummary,
  HospLocationState,
  HospOrderDraftItem,
  HospOrderItemStatus,
  HospOrderSerialized,
  HospPairResult,
  HospServiceRequestType,
  HospStationQueue,
} from '../../types/hospitality';
import {
  HOSP_PUBLIC_ORIGIN,
  classifyHospError,
  extractPairingCodeFromUrl,
  isValidPairingCode,
  normalizeClaimCode,
  normalizePairingCode,
} from './hospitalityLogic';
import { enqueueHospitalityAction, flushHospitalityOfflineQueue } from './hospOfflineQueue';

export const HOSP_APP_VERSION = '0.3.0';
const TOKEN_STORAGE_KEY = 'kas-hosp-device-token';
const PERMANENT_CODE_STORAGE_KEY = 'kas-hosp-permanent-code';
const BOOTSTRAP_CACHE_KEY = 'kas-hosp-bootstrap-cache-v1';
const SELF_CLAIM_STORAGE_KEY = 'kas-hosp-self-claim-v1';
const SESSION_STORAGE_KEY = 'kas-hosp-guest-session-id';
const TOKEN_COOKIE_NAME = 'kas_hosp_device_token';
const CODE_COOKIE_NAME = 'kas_hosp_permanent_code';
const VAULT_DB_NAME = 'kas_hosp_device_vault_v1';
const VAULT_STORE_NAME = 'credentials';

function readCookieValue(name: string): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const prefix = `${name}=`;
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        const val = decodeURIComponent(trimmed.slice(prefix.length)).trim();
        return val || null;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function writeCookieValue(name: string, value: string | null): void {
  if (typeof document === 'undefined') return;
  try {
    const secureFlag =
      typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
    if (value) {
      // 10-year first-party persistent cookie so iPad Safari / Android Chrome never drops the pairing
      document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=315360000; Path=/; SameSite=Lax${secureFlag}`;
    } else {
      document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${secureFlag}`;
    }
  } catch {
    // ignore
  }
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(VAULT_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(VAULT_STORE_NAME)) {
          db.createObjectStore(VAULT_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeVaultRecord(key: string, value: string | null): Promise<void> {
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(VAULT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VAULT_STORE_NAME);
      if (value) store.put(value, key);
      else store.delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function readVaultRecord(key: string): Promise<string | null> {
  const db = await openVaultDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VAULT_STORE_NAME, 'readonly');
      const req = tx.objectStore(VAULT_STORE_NAME).get(key);
      req.onsuccess = () => {
        db.close();
        resolve(typeof req.result === 'string' && req.result ? req.result : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

function requestPersistentTabletStorage(): void {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist();
    }
  } catch {
    // ignore
  }
}

export class HospDeviceRevokedError extends Error {
  constructor(message = 'hosp: device revoked or unknown') {
    super(message);
    this.name = 'HospDeviceRevokedError';
  }
}

let client: SupabaseClient | null = null;

export function getHospClient(): SupabaseClient {
  if (client) return client;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) {
    throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not configured for the hospitality app.');
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'kas-hosp-anon' },
    realtime: { params: { eventsPerSecond: 8 } },
  });
  return client;
}

export function readDeviceToken(): string | null {
  try {
    const fromLs = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (fromLs) return fromLs;
  } catch {
    // ignore
  }
  const fromCookie = readCookieValue(TOKEN_COOKIE_NAME);
  if (fromCookie) {
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, fromCookie);
    } catch {
      // ignore
    }
    return fromCookie;
  }
  return null;
}

function writeDeviceToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
  writeCookieValue(TOKEN_COOKIE_NAME, token);
  void writeVaultRecord(TOKEN_STORAGE_KEY, token);
  if (token) requestPersistentTabletStorage();
}

export function readSavedPairingCode(): string | null {
  try {
    const fromLs = localStorage.getItem(PERMANENT_CODE_STORAGE_KEY);
    if (fromLs) return normalizePairingCode(fromLs);
  } catch {
    // ignore
  }
  const fromCookie = readCookieValue(CODE_COOKIE_NAME);
  if (fromCookie) {
    const norm = normalizePairingCode(fromCookie);
    try {
      localStorage.setItem(PERMANENT_CODE_STORAGE_KEY, norm);
    } catch {
      // ignore
    }
    return norm;
  }
  return null;
}

function writeSavedPairingCode(code: string | null): void {
  const norm = code ? normalizePairingCode(code) : null;
  try {
    if (norm) localStorage.setItem(PERMANENT_CODE_STORAGE_KEY, norm);
    else localStorage.removeItem(PERMANENT_CODE_STORAGE_KEY);
  } catch {
    // ignore
  }
  writeCookieValue(CODE_COOKIE_NAME, norm);
  void writeVaultRecord(PERMANENT_CODE_STORAGE_KEY, norm);
}

export function readCachedBootstrap(): HospBootstrap | null {
  try {
    const raw = localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HospBootstrap;
    return parsed && parsed.device?.id && parsed.company?.company_id ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCachedBootstrap(data: HospBootstrap | null): void {
  try {
    if (data) localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(data));
    else localStorage.removeItem(BOOTSTRAP_CACHE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Hydrates `localStorage` + cookies from IndexedDB vault if Safari ITP or browser memory
 * evicted `localStorage`, ensuring paired tablets never drop back to the barcode screen.
 */
export async function hydrateDeviceCredentialsFromVault(): Promise<{
  token: string | null;
  permanentCode: string | null;
}> {
  let token = readDeviceToken();
  let permanentCode = readSavedPairingCode();

  if (!token) {
    const vaultToken = await readVaultRecord(TOKEN_STORAGE_KEY);
    if (vaultToken) {
      writeDeviceToken(vaultToken);
      token = vaultToken;
    }
  } else {
    void writeVaultRecord(TOKEN_STORAGE_KEY, token);
    writeCookieValue(TOKEN_COOKIE_NAME, token);
  }

  if (!permanentCode) {
    const vaultCode = await readVaultRecord(PERMANENT_CODE_STORAGE_KEY);
    if (vaultCode) {
      writeSavedPairingCode(vaultCode);
      permanentCode = normalizePairingCode(vaultCode);
    }
  } else {
    void writeVaultRecord(PERMANENT_CODE_STORAGE_KEY, permanentCode);
    writeCookieValue(CODE_COOKIE_NAME, permanentCode);
  }

  return { token, permanentCode };
}

/**
 * Extracts live same-pairing credentials (`#dt=<device_token>` and/or `?pair=<permanent_code>`)
 * from a URL so downloaded App Launchers, scanned QR codes from an active Kitchen/Hospitality
 * screen, and iPadOS Home-Screen WebApps inherit the exact same pairing with zero code entry
 * and without disconnecting the existing screen.
 */
export function adoptPairingCredentialsFromUrl(href: string): {
  adoptedToken: string | null;
  pairCode: string | null;
} {
  try {
    const parsed = new URL(href);
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const rawDt = (hashParams.get('dt') || '').trim();
    const pairCode = extractPairingCodeFromUrl(href);

    let adoptedToken: string | null = null;
    if (rawDt.length >= 32 && rawDt.length <= 256 && !/\s/.test(rawDt)) {
      writeDeviceToken(rawDt);
      adoptedToken = rawDt;
    }
    if (pairCode) {
      writeSavedPairingCode(pairCode);
    }
    return { adoptedToken, pairCode };
  } catch {
    return { adoptedToken: null, pairCode: null };
  }
}

/**
 * Builds a shareable / installable URL carrying the exact current pairing (`?pair=...` +
 * client-only `#dt=...` hash) so opening or installing the app on any phone, tablet, or PC
 * connects immediately to the exact same Kitchen, Delivery, or Office Hospitality pairing.
 */
export function buildSamePairingAppUrl(opts?: {
  includeInstallModal?: boolean;
  includeApkAutoDownload?: boolean;
  explicitPairCode?: string | null;
  explicitDeviceToken?: string | null;
  includeLiveTokenHash?: boolean;
  originOverride?: string;
}): string {
  const defaultOrigin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    (window.location.origin.includes('cafe.kas-erp.com') ||
      (typeof document !== 'undefined' && Boolean(document.getElementById('hosp-root'))))
      ? window.location.origin
      : HOSP_PUBLIC_ORIGIN;

  const baseOrigin = (opts?.originOverride || defaultOrigin).replace(/\/+$/, '');
  const url = new URL(`${baseOrigin}/`);

  const rawCode = opts?.explicitPairCode ?? readSavedPairingCode();
  const normCode = normalizePairingCode(rawCode);
  if (isValidPairingCode(normCode)) {
    url.searchParams.set('pair', normCode);
  }

  if (opts?.includeInstallModal) {
    url.searchParams.set('install', '1');
  }
  if (opts?.includeApkAutoDownload) {
    url.searchParams.set('apk', '1');
  }

  if (opts?.includeLiveTokenHash !== false) {
    const liveToken = (opts?.explicitDeviceToken ?? readDeviceToken() ?? '').trim();
    if (liveToken.length >= 32 && liveToken.length <= 256 && !/\s/.test(liveToken)) {
      url.hash = `dt=${encodeURIComponent(liveToken)}`;
    }
  }

  return url.toString();
}

/**
 * Registers a 45-minute same-pairing deferred handoff on `cafe.kas-erp.com` so that when
 * the user downloads and installs `kas-hospitality.apk` on Android and taps "Open", the
 * freshly installed APK automatically inherits the exact same Kitchen/Hospitality pairing.
 */
export async function registerApkSamePairingHandoff(opts?: {
  explicitPairCode?: string | null;
  explicitDeviceToken?: string | null;
  pairedTargetLabel?: string;
}): Promise<boolean> {
  const token = (opts?.explicitDeviceToken ?? readDeviceToken() ?? '').trim();
  const code = normalizePairingCode(opts?.explicitPairCode ?? readSavedPairingCode());
  const validCode = isValidPairingCode(code) ? code : '';
  if (!token && !validCode) return false;

  const endpoint =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    (window.location.origin.includes('cafe.kas-erp.com') ||
      (typeof document !== 'undefined' && Boolean(document.getElementById('hosp-root'))))
      ? '/api/hospitality-device'
      : `${HOSP_PUBLIC_ORIGIN}/api/hospitality-device`;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'register_apk_handoff',
        token: token || undefined,
        code: validCode || undefined,
        targetLabel: opts?.pairedTargetLabel || undefined,
      }),
      signal: ctrl?.signal,
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

/**
 * Claims a pending same-pairing APK handoff when a newly installed `kas-hospitality.apk`
 * boots for the first time without stored credentials.
 */
export async function claimApkSamePairingHandoff(): Promise<{
  deviceToken: string | null;
  pairingCode: string | null;
  targetLabel: string | null;
}> {
  try {
    const resp = await fetch('/api/hospitality-device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'claim_apk_handoff' }),
    });
    const payload = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      data?: {
        status?: string;
        device_token?: string | null;
        pairing_code?: string | null;
        target_label?: string | null;
      };
    } | null;
    if (resp.ok && payload?.ok && payload.data?.status === 'ready') {
      const dt =
        typeof payload.data.device_token === 'string' && payload.data.device_token.length >= 32
          ? payload.data.device_token
          : null;
      const pc = normalizePairingCode(payload.data.pairing_code);
      const validPc = isValidPairingCode(pc) ? pc : null;
      if (dt) writeDeviceToken(dt);
      if (validPc) writeSavedPairingCode(validPc);
      return {
        deviceToken: dt,
        pairingCode: validPc,
        targetLabel: payload.data.target_label ?? null,
      };
    }
  } catch {
    // ignore offline/transient errors
  }
  return { deviceToken: null, pairingCode: null, targetLabel: null };
}

export function readStoredSessionId(): string | null {
  try {
    return sessionStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeStoredSessionId(sessionId: string | null): void {
  try {
    if (sessionId) sessionStorage.setItem(SESSION_STORAGE_KEY, sessionId);
    else sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function forgetDevice(): void {
  writeDeviceToken(null);
  writeSavedPairingCode(null);
  writeCachedBootstrap(null);
  writeStoredSessionId(null);
}

function requireToken(): string {
  const token = readDeviceToken();
  if (!token) throw new HospDeviceRevokedError('hosp: no device token');
  return token;
}

function isNetworkFailure(err: unknown): boolean {
  return classifyHospError(err) === 'network';
}

let silentRePairInFlight: Promise<string | null> | null = null;

async function trySilentAutoHealToken(): Promise<string | null> {
  const savedCode = readSavedPairingCode();
  if (!savedCode || savedCode.length !== 12) return null;
  if (silentRePairInFlight) return silentRePairInFlight;

  silentRePairInFlight = (async () => {
    try {
      const resp = await fetch('/api/hospitality-device', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'pair',
          code: savedCode,
          appVersion: HOSP_APP_VERSION,
        }),
      });
      const payload = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        data?: HospPairResult;
      } | null;
      if (resp.ok && payload?.ok && payload.data?.device_token) {
        writeDeviceToken(payload.data.device_token);
        if (payload.data.permanent_code) {
          writeSavedPairingCode(payload.data.permanent_code);
        }
        const { device_token: _omit, permanent_code: _omitCode, ...bootstrap } = payload.data;
        void _omit;
        void _omitCode;
        writeCachedBootstrap(bootstrap);
        return payload.data.device_token;
      }
      return null;
    } catch {
      return null;
    } finally {
      silentRePairInFlight = null;
    }
  })();

  return silentRePairInFlight;
}

async function callDeviceGateway<T>(body: Record<string, unknown>, allowAutoHeal = true): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch('/api/hospitality-device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(`network: ${err instanceof Error ? err.message : String(err)}`);
  }

  const payload = (await resp.json().catch(() => null)) as { ok?: boolean; data?: T; error?: string } | null;
  if (!resp.ok || !payload || payload.ok === false) {
    const message = payload?.error || (resp.status >= 502 ? `network: HTTP ${resp.status}` : `HTTP ${resp.status}`);
    if (classifyHospError(message) === 'revoked') {
      // Before disconnecting the tablet, attempt silent auto-heal via its permanent device barcode!
      if (allowAutoHeal && body.action !== 'pair') {
        const healedToken = await trySilentAutoHealToken();
        if (healedToken) {
          return callDeviceGateway<T>({ ...body, token: healedToken }, false);
        }
      }
      forgetDevice();
      throw new HospDeviceRevokedError(message);
    }
    throw new Error(message);
  }
  return payload.data as T;
}

export async function flushDeviceOfflineQueue(): Promise<{ sent: number; remaining: number }> {
  const token = readDeviceToken();
  if (!token) return { sent: 0, remaining: 0 };
  return flushHospitalityOfflineQueue(
    payload => callDeviceGateway({ ...payload, token }),
    isNetworkFailure
  );
}

/* ---------- Device lifecycle ---------- */

export interface HospDeviceClaimSession {
  code: string;
  claimSecret: string;
  expires_at: string;
}

export interface HospDeviceClaimPollResult {
  status: 'waiting' | 'approved' | 'expired';
  pairing_code?: string;
  expires_at?: string;
}

function generateClaimSecretHex(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export function readPersistedSelfClaimSession(): HospDeviceClaimSession | null {
  try {
    const raw = localStorage.getItem(SELF_CLAIM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HospDeviceClaimSession;
    if (
      parsed &&
      typeof parsed.code === 'string' &&
      parsed.code.length === 6 &&
      typeof parsed.claimSecret === 'string' &&
      /^[0-9a-f]{64}$/.test(parsed.claimSecret)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPersistedSelfClaimSession(): void {
  try {
    localStorage.removeItem(SELF_CLAIM_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function startDeviceClaim(forceNewCode = false): Promise<HospDeviceClaimSession> {
  const existing = !forceNewCode ? readPersistedSelfClaimSession() : null;
  const claimSecret = existing?.claimSecret || generateClaimSecretHex();
  const preferredCode = existing?.code ? normalizeClaimCode(existing.code) : undefined;
  const res = await callDeviceGateway<{ code: string; expires_at: string }>({
    action: 'start_claim',
    claimSecret,
    preferredCode,
    appVersion: HOSP_APP_VERSION,
  });
  const session: HospDeviceClaimSession = {
    code: normalizeClaimCode(res.code),
    claimSecret,
    expires_at: res.expires_at,
  };
  try {
    localStorage.setItem(SELF_CLAIM_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
  return session;
}

export async function pollDeviceClaim(code: string, claimSecret: string): Promise<HospDeviceClaimPollResult> {
  return callDeviceGateway<HospDeviceClaimPollResult>({
    action: 'poll_claim',
    code: normalizeClaimCode(code),
    claimSecret,
  });
}

export async function pairDevice(code: string): Promise<HospBootstrap> {
  const normalizedCode = normalizePairingCode(code);
  const result = await callDeviceGateway<HospPairResult>({
    action: 'pair',
    code: normalizedCode,
    appVersion: HOSP_APP_VERSION,
  });
  writeDeviceToken(result.device_token);
  writeSavedPairingCode(result.permanent_code || normalizedCode);
  clearPersistedSelfClaimSession();
  writeStoredSessionId(null);
  const { device_token: _omit, permanent_code: _omitCode, ...bootstrap } = result;
  void _omit;
  void _omitCode;
  writeCachedBootstrap(bootstrap);
  return bootstrap;
}

export async function bootstrapDevice(): Promise<HospBootstrap> {
  const token = requireToken();
  const data = await callDeviceGateway<HospBootstrap>({
    action: 'bootstrap',
    token,
    appVersion: HOSP_APP_VERSION,
  });
  writeCachedBootstrap(data);
  return data;
}

export async function sendHeartbeat(): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'heartbeat', token, appVersion: HOSP_APP_VERSION });
}

/* ---------- Location (Visitor) Tablet ---------- */

export async function startGuestSession(guestName?: string | null, guestCount = 1): Promise<HospGuestSessionSummary> {
  const token = requireToken();
  const session = await callDeviceGateway<HospGuestSessionSummary>({
    action: 'start_session',
    token,
    guestName: guestName ?? null,
    guestCount,
  });
  writeStoredSessionId(session.id);
  return session;
}

export async function endGuestSession(sessionId: string): Promise<{ ok: boolean; open_orders?: number }> {
  const token = requireToken();
  const res = await callDeviceGateway<{ ok: boolean; open_orders?: number }>({
    action: 'end_session',
    token,
    sessionId,
  });
  if (res.ok) writeStoredSessionId(null);
  return res;
}

export async function fetchLocationState(sessionId?: string | null): Promise<HospLocationState> {
  const token = requireToken();
  const state = await callDeviceGateway<HospLocationState>({
    action: 'location_state',
    token,
    sessionId: sessionId ?? readStoredSessionId(),
  });
  if (state.session?.id) writeStoredSessionId(state.session.id);
  return state;
}

export async function submitVisitorOrder(input: {
  items: HospOrderDraftItem[];
  sessionId?: string | null;
  scheduledFor?: string | null;
  note?: string | null;
  guestName?: string | null;
}): Promise<{ order: HospOrderSerialized | null; queuedOffline: boolean; clientRequestId: string }> {
  const token = requireToken();
  const clientRequestId = crypto.randomUUID();
  const payload = {
    action: 'create_order',
    clientRequestId,
    items: input.items,
    sessionId: input.sessionId ?? readStoredSessionId(),
    scheduledFor: input.scheduledFor ?? null,
    note: input.note ?? null,
    guestName: input.guestName ?? null,
  };
  try {
    const order = await callDeviceGateway<HospOrderSerialized>({ ...payload, token });
    if (order.session_id) writeStoredSessionId(order.session_id);
    return { order, queuedOffline: false, clientRequestId };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload, clientRequestId);
      return { order: null, queuedOffline: true, clientRequestId };
    }
    throw err;
  }
}

export async function submitOrderRound(input: {
  orderId: string;
  items: HospOrderDraftItem[];
}): Promise<{ order: HospOrderSerialized | null; queuedOffline: boolean }> {
  const token = requireToken();
  const clientRequestId = crypto.randomUUID();
  const payload = {
    action: 'add_round',
    orderId: input.orderId,
    clientRequestId,
    items: input.items,
  };
  try {
    const order = await callDeviceGateway<HospOrderSerialized>({ ...payload, token });
    return { order, queuedOffline: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload, clientRequestId);
      return { order: null, queuedOffline: true };
    }
    throw err;
  }
}

export async function requestOrderCancel(orderId: string, reason?: string): Promise<HospOrderSerialized> {
  const token = requireToken();
  return callDeviceGateway<HospOrderSerialized>({ action: 'request_cancel', token, orderId, reason: reason ?? null });
}

export async function acknowledgeApology(orderId: string): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'ack_apology', token, orderId });
}

export async function submitServiceRequest(input: {
  serviceType: HospServiceRequestType;
  note?: string | null;
  sessionId?: string | null;
}): Promise<{ queuedOffline: boolean }> {
  const token = requireToken();
  const clientRequestId = crypto.randomUUID();
  const payload = {
    action: 'create_service_request',
    clientRequestId,
    serviceType: input.serviceType,
    note: input.note ?? null,
    sessionId: input.sessionId ?? readStoredSessionId(),
  };
  try {
    await callDeviceGateway({ ...payload, token });
    return { queuedOffline: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload, clientRequestId);
      return { queuedOffline: true };
    }
    throw err;
  }
}

export async function rateDeliveredOrder(orderId: string, rating: number): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'rate_order', token, orderId, rating });
}

/* ---------- KDS (Barista & Kitchen) ---------- */

export async function fetchStationQueue(includeAll = true): Promise<HospStationQueue> {
  const token = requireToken();
  return callDeviceGateway<HospStationQueue>({ action: 'station_queue', token, includeAll });
}

export async function setStationItemsStatus(input: {
  itemIds: string[];
  status: HospOrderItemStatus;
  reason?: string | null;
  alsoMarkUnavailable?: boolean;
}): Promise<{ queuedOffline: boolean }> {
  const token = requireToken();
  const payload = {
    action: 'station_set_item_status',
    itemIds: input.itemIds,
    status: input.status,
    reason: input.reason ?? null,
    alsoMarkUnavailable: Boolean(input.alsoMarkUnavailable),
  };
  try {
    await callDeviceGateway({ ...payload, token });
    return { queuedOffline: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload);
      return { queuedOffline: true };
    }
    throw err;
  }
}

export async function resolveStationCancel(orderId: string, approve: boolean): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_resolve_cancel', token, orderId, approve });
}

export async function toggleStationMenuItem(menuItemId: string, isAvailable: boolean): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_toggle_item', token, menuItemId, isAvailable });
}

export async function toggleStationModifier(modifierId: string, isAvailable: boolean): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_toggle_modifier', token, modifierId, isAvailable });
}

export async function setStationOpenModeFromKds(
  mode: 'force_open' | 'open_today' | 'force_closed' | 'schedule'
): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_set_open_mode', token, mode });
}

export type HospStationControlAction =
  | 'acknowledge'
  | 'hold'
  | 'resume'
  | 'ping_runner'
  | 'start_service'
  | 'complete_service';

export async function controlStationOrder(
  orderId: string,
  control: HospStationControlAction,
  reason?: string | null
): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_control_order', token, orderId, control, reason: reason ?? null });
}

/* ---------- Delivery Runner ---------- */

export async function fetchDeliveryQueue(): Promise<HospDeliveryQueue> {
  const token = requireToken();
  return callDeviceGateway<HospDeliveryQueue>({ action: 'delivery_queue', token });
}

export async function updateDeliveryOrders(
  orderIds: string[],
  status: 'ready' | 'out_for_delivery' | 'delivered'
): Promise<{ queuedOffline: boolean }> {
  const token = requireToken();
  const payload = { action: 'delivery_update', orderIds, status };
  try {
    await callDeviceGateway({ ...payload, token });
    return { queuedOffline: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload);
      return { queuedOffline: true };
    }
    throw err;
  }
}

/* ---------- Realtime ---------- */

export type HospRealtimeStatus = 'connecting' | 'connected' | 'disconnected';

export function subscribeToTopics(
  topics: string[],
  onEvent: (event: string, payload: Record<string, unknown>) => void,
  onStatus: (status: HospRealtimeStatus) => void
): () => void {
  const supabase = getHospClient();
  const channels = new Map<string, RealtimeChannel>();
  const statuses = new Map<string, HospRealtimeStatus>();
  const retryTimers = new Map<string, number>();
  let disposed = false;

  const report = () => {
    if (disposed) return;
    const all = [...statuses.values()];
    if (all.length && all.every(s => s === 'connected')) onStatus('connected');
    else if (all.some(s => s === 'disconnected')) onStatus('disconnected');
    else onStatus('connecting');
  };

  const attachTopic = (topic: string) => {
    if (disposed) return;
    const prev = channels.get(topic);
    if (prev) {
      channels.delete(topic);
      void supabase.removeChannel(prev);
    }
    statuses.set(topic, 'connecting');
    const channel = supabase
      .channel(topic, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: '*' }, msg => {
        if (!disposed) {
          onEvent(String(msg.event), (msg.payload ?? {}) as Record<string, unknown>);
        }
      })
      .subscribe(status => {
        if (disposed) return;
        const mapped: HospRealtimeStatus =
          status === 'SUBSCRIBED'
            ? 'connected'
            : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED'
              ? 'disconnected'
              : 'connecting';
        statuses.set(topic, mapped);
        report();

        // Automatically self-heal dead/timed-out WebSocket channels so the tablet never stays disconnected
        if (mapped === 'disconnected' && !retryTimers.has(topic)) {
          const tid = window.setTimeout(() => {
            retryTimers.delete(topic);
            attachTopic(topic);
          }, 4500);
          retryTimers.set(topic, tid);
        }
      });
    channels.set(topic, channel);
  };

  for (const topic of topics) {
    attachTopic(topic);
  }
  report();

  return () => {
    disposed = true;
    for (const tid of retryTimers.values()) window.clearTimeout(tid);
    retryTimers.clear();
    for (const channel of channels.values()) void supabase.removeChannel(channel);
    channels.clear();
  };
}

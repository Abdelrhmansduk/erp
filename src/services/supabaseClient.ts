import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { resolveSupabaseEdgeUrl } from './cloudflareEdgeService';
import type { Database, DatabaseTableName, Tables, TablesInsert, TablesUpdate } from '../types/database.types';

export type { Database, DatabaseTableName, Tables, TablesInsert, TablesUpdate };

/**
 * Supabase client — single connection point for the ERP.
 *
 * Security notes (P0.5):
 *  - No hardcoded keys or URLs. Configuration comes from VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
 *  - No fake responses. When Supabase is not configured every request FAILS with a clear error,
 *    so the UI can never report a save/login that did not actually happen.
 *  - The localStorage override (CUSTOM_SUPABASE_URL / CUSTOM_SUPABASE_KEY) is honoured in development only.
 */

export const isLocalHost = (url: string): boolean =>
  url.startsWith('http://127.') ||
  url.startsWith('http://localhost') ||
  url.startsWith('http://0.0.0.0') ||
  url.includes('127.0.0.1') ||
  url.includes('localhost');

export const isRemoteEnvironment = (): boolean => {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h !== 'localhost' && h !== '127.0.0.1' && h !== '0.0.0.0';
};

const readDevOverride = (key: 'CUSTOM_SUPABASE_URL' | 'CUSTOM_SUPABASE_KEY'): string | null => {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

interface ResolvedConfig {
  url: string;
  anonKey: string;
  error: string | null;
}

const resolveConfig = (): ResolvedConfig => {
  const overrideUrl = readDevOverride('CUSTOM_SUPABASE_URL');
  const overrideKey = readDevOverride('CUSTOM_SUPABASE_KEY');

  const rawUrl = (overrideUrl && overrideUrl.startsWith('http') ? overrideUrl : import.meta.env.VITE_SUPABASE_URL) || '';
  const url = resolveSupabaseEdgeUrl(rawUrl);
  const anonKey = overrideKey || import.meta.env.VITE_SUPABASE_ANON_KEY || '';

  if (!url || !url.startsWith('http')) {
    return { url, anonKey, error: 'متغير البيئة VITE_SUPABASE_URL غير مُعرّف. لا يمكن الاتصال بقاعدة البيانات.' };
  }
  if (!anonKey) {
    return { url, anonKey, error: 'متغير البيئة VITE_SUPABASE_ANON_KEY غير مُعرّف. لا يمكن الاتصال بقاعدة البيانات.' };
  }
  // A public deployment cannot reach a loopback database (browser Private Network Access blocks it).
  if (isRemoteEnvironment() && isLocalHost(url)) {
    return { url, anonKey, error: 'عنوان قاعدة البيانات يشير إلى جهاز محلي (localhost) بينما التطبيق منشور على خادم عام. يرجى ضبط VITE_SUPABASE_URL على مشروع Supabase السحابي.' };
  }
  return { url, anonKey, error: null };
};

const CONFIG = resolveConfig();

/** Human readable configuration error, or null when Supabase is correctly configured. */
export const supabaseConfigError: string | null = CONFIG.error;

/** True when the client has a usable URL + key. */
export const isSupabaseConfigured: boolean = CONFIG.error === null;

// Circuit-break when local loopback is offline OR when upstream times out repeatedly (prevents 30s+ browser hangs)
let localSupabaseOfflineCircuitOpen =
  isLocalHost(CONFIG.url) &&
  typeof window !== 'undefined' &&
  window.localStorage.getItem('ENABLE_LOCAL_SUPABASE_DOCKER') !== 'true';

let remoteCircuitOpenUntilMs = 0;
let consecutiveRemoteTimeouts = 0;

export const isSupabaseCircuitOpen = (): boolean =>
  localSupabaseOfflineCircuitOpen || Date.now() < remoteCircuitOpenUntilMs;

/**
 * @deprecated Kept for backwards compatibility with existing read-only callers.
 * Means "Supabase is NOT configured or local loopback is in offline standby".
 */
export const isDummySupabase: boolean = !isSupabaseConfigured || localSupabaseOfflineCircuitOpen;

export const STANDALONE_SUPABASE_URL = CONFIG.url;
export const STANDALONE_SUPABASE_ANON_KEY = CONFIG.anonKey;

export class SupabaseNotConfiguredError extends Error {
  constructor() {
    super(supabaseConfigError || 'Supabase is not configured');
    this.name = 'SupabaseNotConfiguredError';
  }
}

export const isSupabaseRealtimeAvailable = (): boolean =>
  isSupabaseConfigured &&
  !isSupabaseCircuitOpen() &&
  (!CONFIG.url.includes('/api/supabase-proxy') || import.meta.env.VITE_ENABLE_EDGE_REALTIME_WS === 'true');

export const SUPABASE_SESSION_EXPIRED_EVENT = 'kas-supabase-session-expired';

const PUBLIC_ANON_CAREER_SELECT_TABLES = new Set(['hr_career_job_postings']);
const PUBLIC_ANON_CAREER_INSERT_TABLES = new Set(['hr_career_applications']);

/**
 * Shared guard matching DB privileges after anon lockdown:
 * only public Career Portal endpoints allow anon access (job postings SELECT, applications INSERT).
 * All other ERP tables strictly require a non-expired authenticated Supabase JWT (`TO authenticated`).
 */
export function canAccessCloudTable(
  tableName: string,
  operation: 'select' | 'insert' | 'write' = 'select'
): boolean {
  if (!isSupabaseConfigured || isDummySupabase || isSupabaseCircuitOpen()) {
    return false;
  }
  if (operation === 'select' && PUBLIC_ANON_CAREER_SELECT_TABLES.has(tableName)) {
    return true;
  }
  if (operation === 'insert' && PUBLIC_ANON_CAREER_INSERT_TABLES.has(tableName)) {
    return true;
  }
  return hasActiveSupabaseAuthSession();
}

const SUPABASE_FETCH_TIMEOUT_MS = import.meta.env.MODE === 'test' ? 200 : 10000;
const SUPABASE_MUTATION_TIMEOUT_MS = import.meta.env.MODE === 'test' ? 200 : 22000;
const SUPABASE_CIRCUIT_THRESHOLD = import.meta.env.MODE === 'test' ? 1 : 3;

function decodeJwtPayloadExp(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, '=');
    const nodeBuffer = (globalThis as unknown as { Buffer?: { from: (s: string, enc: string) => { toString: (enc: string) => string } } }).Buffer;
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : nodeBuffer
          ? nodeBuffer.from(padded, 'base64').toString('utf8')
          : '';
    if (!json) return null;
    const parsed = JSON.parse(json) as { exp?: unknown };
    return typeof parsed?.exp === 'number' && Number.isFinite(parsed.exp) ? parsed.exp : null;
  } catch {
    return null;
  }
}

export function isStoredSupabaseSessionValid(raw: string | null): boolean {
  if (!raw || !raw.includes('"access_token"')) return false;
  try {
    const parsed = JSON.parse(raw);
    const sessionObj = parsed?.currentSession || parsed?.session || parsed;
    const token = sessionObj?.access_token;
    if (typeof token !== 'string' || token.split('.').length !== 3) return false;
    const nowSec = Date.now() / 1000;
    const expiresAt = typeof sessionObj?.expires_at === 'number' ? sessionObj.expires_at : null;
    if (expiresAt !== null && nowSec >= expiresAt - 10) return false;
    const exp = decodeJwtPayloadExp(token);
    if (exp !== null && nowSec >= exp - 10) return false;
    return true;
  } catch {
    return false;
  }
}

export function hasActiveSupabaseAuthSession(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    if (isStoredSupabaseSessionValid(window.localStorage.getItem('erp-supabase-auth'))) {
      return true;
    }
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && (k === 'erp-supabase-auth' || /^sb-.*-auth-token$/i.test(k))) {
        if (isStoredSupabaseSessionValid(window.localStorage.getItem(k))) {
          return true;
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}

export function clearStaleSupabaseAuthStorage(emitExpiredEvent = true): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  let removed = false;
  try {
    if (window.localStorage.getItem('erp-supabase-auth') !== null) {
      window.localStorage.removeItem('erp-supabase-auth');
      removed = true;
    }
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const k = window.localStorage.key(i);
      if (k && /^sb-.*-auth-token$/i.test(k)) {
        window.localStorage.removeItem(k);
        removed = true;
      }
    }
  } catch {
    // ignore storage errors
  }
  if (removed && emitExpiredEvent && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(SUPABASE_SESSION_EXPIRED_EVENT));
  }
}

const resilientSupabaseFetch: typeof fetch = async (input, init) => {
  if (
    typeof window !== 'undefined' &&
    (window as unknown as { __KAS_PAGE_UNLOADING__?: boolean }).__KAS_PAGE_UNLOADING__
  ) {
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (!isSupabaseConfigured || isSupabaseCircuitOpen()) {
    return new Response(
      JSON.stringify({ code: 'SUPABASE_STANDBY', message: 'Database in offline standby mode' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const reqUrl = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input || '');
  const isRefreshTokenGrant = reqUrl.includes('/auth/v1/token') && reqUrl.includes('grant_type=refresh_token');

  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const method = (init?.method || 'GET').toUpperCase();
  const effectiveTimeout =
    method === 'GET' || method === 'HEAD' ? SUPABASE_FETCH_TIMEOUT_MS : SUPABASE_MUTATION_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);

  try {
    const res = await fetch(input, { ...init, signal: controller.signal });
    if (isRefreshTokenGrant && (res.status === 400 || res.status === 401)) {
      // Purge stale rotated/invalid refresh token so GoTrue stops retrying and REST stops firing 401s
      clearStaleSupabaseAuthStorage();
      return res;
    }
    if (res.status === 401 && !reqUrl.includes('/auth/v1/')) {
      const hdrs = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      const authVal = String(hdrs.get('authorization') || '').trim();
      const bearerTok = authVal.toLowerCase().startsWith('bearer ') ? authVal.slice(7).trim() : '';
      if (bearerTok && bearerTok !== CONFIG.anonKey) {
        clearStaleSupabaseAuthStorage();
      }
      return res;
    }
    if (res.status === 429) {
      const retryAfterSec = Number.parseInt(res.headers.get('Retry-After') || '12', 10);
      const backoffMs = Math.min(30_000, Math.max(8_000, (Number.isFinite(retryAfterSec) ? retryAfterSec : 12) * 1000));
      remoteCircuitOpenUntilMs = Date.now() + backoffMs;
      return res;
    }
    consecutiveRemoteTimeouts = 0;
    return res;
  } catch (err) {
    if (isLocalHost(CONFIG.url)) {
      localSupabaseOfflineCircuitOpen = true;
    } else {
      consecutiveRemoteTimeouts += 1;
      if (consecutiveRemoteTimeouts >= SUPABASE_CIRCUIT_THRESHOLD) {
        remoteCircuitOpenUntilMs = Date.now() + 45_000;
      }
    }
    return new Response(
      JSON.stringify({ code: 'NETWORK_TIMEOUT', message: err instanceof Error ? err.message : 'Network timeout' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
};

// createClient requires a syntactically valid URL even when we will never use it.
const CLIENT_URL = isSupabaseConfigured ? CONFIG.url : 'https://not-configured.invalid';
const CLIENT_KEY = isSupabaseConfigured ? CONFIG.anonKey : 'not-configured';

export const supabase: SupabaseClient = createClient(CLIENT_URL, CLIENT_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: isSupabaseConfigured && !localSupabaseOfflineCircuitOpen,
    detectSessionInUrl: isSupabaseConfigured && !localSupabaseOfflineCircuitOpen,
    storageKey: 'erp-supabase-auth',
  },
  global: { fetch: resilientSupabaseFetch },
});

/** Schema-typed Supabase client bound to the 289-table `Database` definition (`database.types.ts`). */
export const typedSupabase = supabase as unknown as SupabaseClient<Database>;

/** Type-safe query builder helper for compile-time verified ERP tables. */
export const fromErpTable = <T extends DatabaseTableName>(table: T) => typedSupabase.from(table);

export interface StandaloneSupabaseStatus {
  url: string;
  studioUrl: string;
  isLocal: boolean;
  connected: boolean;
  error?: string | null;
}

export const getStandaloneSupabaseStatus = async (): Promise<StandaloneSupabaseStatus> => {
  const isLocal = isLocalHost(CONFIG.url);
  const studioUrl = isLocal ? 'http://127.0.0.1:54423' : '';
  if (!isSupabaseConfigured || localSupabaseOfflineCircuitOpen) {
    return { url: CONFIG.url, studioUrl: isLocal ? studioUrl : '', isLocal, connected: false, error: supabaseConfigError || 'Local offline standby mode' };
  }
  try {
    // Auth health endpoint does not depend on table privileges (anon has no table access after P0.6).
    const res = await fetch(`${CONFIG.url}/auth/v1/health`, { headers: { apikey: CONFIG.anonKey } });
    return { url: CONFIG.url, studioUrl, isLocal, connected: res.ok, error: res.ok ? null : `HTTP ${res.status}` };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Network error';
    return { url: CONFIG.url, studioUrl, isLocal, connected: false, error: message };
  }
};

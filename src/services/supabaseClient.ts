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

const SUPABASE_FETCH_TIMEOUT_MS = import.meta.env.MODE === 'test' ? 200 : 7500;
const SUPABASE_CIRCUIT_THRESHOLD = import.meta.env.MODE === 'test' ? 1 : 2;

const resilientSupabaseFetch: typeof fetch = async (input, init) => {
  if (!isSupabaseConfigured || isSupabaseCircuitOpen()) {
    return new Response(
      JSON.stringify({ code: 'SUPABASE_STANDBY', message: 'Database in offline standby mode' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), SUPABASE_FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(input, { ...init, signal: controller.signal });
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

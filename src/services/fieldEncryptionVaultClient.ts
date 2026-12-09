/**
 * Edge Envelope Field Encryption & Blind Indexing Client (`PDPL` & `NCA` Compliance)
 * ==================================================================================
 * Protects high-sensitivity PII & financial columns (`national_id`, `iqama_number`,
 * `passport_number`, `iban`, `bank_account`, `basic_salary`) via `/api/crypto/field-vault`:
 * - Every request is cryptographically bound to the caller's device via `DPoP` (`ES256`).
 * - Master key (`ERP_FIELD_MASTER_KEY`) NEVER touches the browser or Supabase database;
 *   it lives exclusively inside Cloudflare Worker Encrypted Secrets.
 * - Derives per-tenant, per-field `AES-256-GCM` subkeys via `HKDF-SHA256` (`KASV2:GCM:...`)
 *   and deterministic `HMAC-SHA256` Blind Indexes (`BIDX:<32hex>`) so SQL equality lookups
 *   work at full speed without exposing plaintext in PostgreSQL.
 */

import { fetchWithDeviceBoundDpop } from './dpopSessionBindingService';
import { isDummySupabase, isSupabaseConfigured, supabase } from './supabaseClient';

async function resolveVaultAccessToken(explicitToken?: string): Promise<string | undefined> {
  if (explicitToken && explicitToken.trim()) return explicitToken.trim();
  if (!isSupabaseConfigured || isDummySupabase || import.meta.env?.MODE === 'test') {
    return undefined;
  }
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || undefined;
  } catch {
    return undefined;
  }
}

export interface ProtectedFieldOutput {
  ciphertext: string;
  blindIndex: string;
}

export function isEncryptedVaultField(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('KASV2:GCM:');
}

export function isBlindIndexToken(value: unknown): value is string {
  return typeof value === 'string' && /^BIDX:[0-9a-f]{32}$/i.test(value);
}

/**
 * Encrypts one or more sensitive fields for a specific tenant (`companyId`) and returns
 * both `KASV2:GCM:...` ciphertexts and `BIDX:...` searchable blind indexes.
 */
export async function protectSensitiveFields<K extends string>(params: {
  companyId: string;
  fields: Record<K, string>;
  accessToken?: string;
  endpointUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  dpopJkt?: string;
  results?: Record<K, ProtectedFieldOutput>;
  error?: string;
}> {
  try {
    const accessToken = await resolveVaultAccessToken(params.accessToken);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    const resp = await fetchWithDeviceBoundDpop(
      params.endpointUrl || '/api/crypto/field-vault',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'protect',
          companyId: params.companyId,
          fields: params.fields,
        }),
      },
      { accessToken, fetchImpl: params.fetchImpl }
    );
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json?.ok) {
      return { ok: false, error: json?.error || `HTTP_${resp.status}` };
    }
    return {
      ok: true,
      dpopJkt: json.dpopJkt,
      results: json.results as Record<K, ProtectedFieldOutput>,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

/**
 * Decrypts `KASV2:GCM:...` fields for authorized views, enforcing strict tenant isolation.
 */
export async function revealSensitiveFields<K extends string>(params: {
  companyId: string;
  fields: Record<K, string>;
  accessToken?: string;
  endpointUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  dpopJkt?: string;
  results?: Record<K, { plaintext: string }>;
  error?: string;
}> {
  try {
    const accessToken = await resolveVaultAccessToken(params.accessToken);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    const resp = await fetchWithDeviceBoundDpop(
      params.endpointUrl || '/api/crypto/field-vault',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'reveal',
          companyId: params.companyId,
          fields: params.fields,
        }),
      },
      { accessToken, fetchImpl: params.fetchImpl }
    );
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json?.ok) {
      return { ok: false, error: json?.error || `HTTP_${resp.status}` };
    }
    return {
      ok: true,
      dpopJkt: json.dpopJkt,
      results: json.results as Record<K, { plaintext: string }>,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

/**
 * Computes a deterministic `BIDX:<32hex>` search token for SQL equality queries
 * (e.g. searching for an Iqama or IBAN without storing or querying plaintext).
 */
export async function computeSearchBlindIndex(params: {
  companyId: string;
  fieldName: string;
  searchValue: string;
  accessToken?: string;
  endpointUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; blindIndex?: string; error?: string }> {
  try {
    const accessToken = await resolveVaultAccessToken(params.accessToken);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    const resp = await fetchWithDeviceBoundDpop(
      params.endpointUrl || '/api/crypto/field-vault',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'blind_index',
          companyId: params.companyId,
          fields: { [params.fieldName]: params.searchValue },
        }),
      },
      { accessToken, fetchImpl: params.fetchImpl }
    );
    const json = await resp.json().catch(() => ({}));
    const token = json?.results?.[params.fieldName]?.blindIndex;
    if (!resp.ok || !json?.ok || typeof token !== 'string') {
      return { ok: false, error: json?.error || `HTTP_${resp.status}` };
    }
    return { ok: true, blindIndex: token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

/**
 * Verifies the browser's hardware/OS-bound `DPoP` (`ES256`) session proof with Cloudflare Edge.
 */
export async function verifyDeviceDpopBindingWithEdge(params?: {
  accessToken?: string;
  endpointUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; jkt?: string; replayProtected?: boolean; error?: string }> {
  try {
    const accessToken = await resolveVaultAccessToken(params?.accessToken);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    const resp = await fetchWithDeviceBoundDpop(
      params?.endpointUrl || '/api/crypto/verify-dpop',
      {
        method: 'POST',
        headers,
        body: '{}',
      },
      { accessToken, fetchImpl: params?.fetchImpl }
    );
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json?.ok) {
      return { ok: false, error: json?.error || `HTTP_${resp.status}` };
    }
    return {
      ok: true,
      jkt: json.jkt,
      replayProtected: Boolean(json.replayProtected),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

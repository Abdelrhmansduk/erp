/**
 * Ensures a real Supabase Auth session (JWT) exists for an employee who signed in
 * with the directory strong password. Without it every query runs as `anon` and
 * RLS-protected tables (inventory `wms_*`, etc.) silently reject writes.
 *
 * Flow:
 *  1. Session already active for this e-mail → done.
 *  2. Try `signInWithPassword` directly (works once the Auth user is aligned).
 *  3. Ask the server bridge (`/api/auth/supabase-session`) to re-verify the password
 *     server-side and align the Auth user, then sign in again.
 */
import { supabase, isSupabaseConfigured, isDummySupabase } from './supabaseClient';

export const SUPABASE_SESSION_READY_EVENT = 'kas-supabase-session-ready';

let inFlight: Promise<{ ok: boolean; error?: string }> | null = null;

function isTestRuntime(): boolean {
  return Boolean(
    (import.meta as any)?.env?.VITEST ||
      (import.meta as any)?.env?.MODE === 'test' ||
      (globalThis as any)?.process?.env?.VITEST
  );
}

export async function hasSupabaseSession(email?: string): Promise<boolean> {
  if (!isSupabaseConfigured || isDummySupabase) return false;
  try {
    const { data } = await supabase.auth.getSession();
    const user = data?.session?.user;
    const sessEmail = user?.email?.toLowerCase();
    if (!sessEmail) return false;
    if (email && sessEmail !== email.trim().toLowerCase()) return false;
    // Require company_id claim in app_metadata so legacy tokens lacking tenant scope auto-refresh
    if (!user?.app_metadata?.company_id) return false;
    return true;
  } catch {
    return false;
  }
}

export function ensureSupabaseSession(
  email: string,
  password: string,
  linkedGoogleEmail?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || isDummySupabase || isTestRuntime()) {
    return Promise.resolve({ ok: false, error: 'Supabase not configured' });
  }
  if (inFlight) return inFlight;

  const cleanEmail = (email || '').trim().toLowerCase();
  inFlight = (async () => {
    try {
      if (await hasSupabaseSession(cleanEmail)) {
        if (linkedGoogleEmail) {
          void syncServerGoogleBinding(linkedGoogleEmail);
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(SUPABASE_SESSION_READY_EVENT, { detail: { email: cleanEmail } })
          );
        }
        return { ok: true };
      }

      // 1. Align/provision the Supabase Auth user server-side FIRST so we never trigger a 400 on /auth/v1/token
      const resp = await fetch('/api/auth/supabase-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password,
          googleEmail: linkedGoogleEmail || undefined,
        }),
      }).catch(() => null);

      if (resp && !resp.ok && resp.status !== 404) {
        const body = await resp.json().catch(() => ({}));
        return { ok: false, error: body?.error || `HTTP ${resp.status}` };
      }

      // 2. Sign in cleanly once the Auth user is aligned (or directly in local dev when bridge returns 404)
      const signInRes = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
      if (signInRes.error || !signInRes.data?.session) {
        return { ok: false, error: signInRes.error?.message || 'Supabase sign-in failed' };
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(SUPABASE_SESSION_READY_EVENT, { detail: { email: cleanEmail } })
        );
        window.dispatchEvent(new Event('erp-data-updated'));
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Session bridge error' };
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export async function syncServerGoogleBinding(googleEmail: string): Promise<boolean> {
  if (!isSupabaseConfigured || isDummySupabase || isTestRuntime()) return false;
  const cleanGoogle = (googleEmail || '').trim().toLowerCase();
  if (!cleanGoogle || !cleanGoogle.includes('@')) return false;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return false;
    const resp = await fetch('/api/auth/supabase-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'bind_google', googleEmail: cleanGoogle }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function ensureSupabaseSessionFromGoogleToken(
  kasEmail: string,
  firebaseIdToken: string
): Promise<{ ok: boolean; email?: string; error?: string }> {
  if (!isSupabaseConfigured || isDummySupabase || isTestRuntime()) {
    return { ok: false, error: 'Supabase not configured' };
  }
  const cleanEmail = (kasEmail || '').trim().toLowerCase();
  const cleanToken = (firebaseIdToken || '').trim();
  if (!cleanToken) {
    return { ok: false, error: 'Missing token' };
  }
  try {
    if (cleanEmail && (await hasSupabaseSession(cleanEmail))) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(SUPABASE_SESSION_READY_EVENT, { detail: { email: cleanEmail } })
        );
      }
      return { ok: true, email: cleanEmail };
    }
    const resp = await fetch('/api/auth/supabase-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: cleanEmail ? 'google_jwt' : 'google_lookup_and_jwt',
        email: cleanEmail || undefined,
        firebaseIdToken: cleanToken,
      }),
    });
    if (!resp.ok) {
      const body = await resp.json().catch(() => ({}));
      return { ok: false, error: body?.error || `HTTP ${resp.status}` };
    }
    const body = await resp.json().catch(() => ({}));
    const resolvedKasEmail = String(body?.email || cleanEmail || '').trim().toLowerCase();
    const otpHash = typeof body?.supabaseOtpHash === 'string' ? body.supabaseOtpHash.trim() : '';
    if (!otpHash) {
      return { ok: false, error: 'Missing OTP hash' };
    }
    const verifyRes = await supabase.auth.verifyOtp({
      token_hash: otpHash,
      type: 'magiclink',
    });
    if (verifyRes.error || !verifyRes.data?.session) {
      return { ok: false, error: verifyRes.error?.message || 'OTP verification failed' };
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(SUPABASE_SESSION_READY_EVENT, { detail: { email: resolvedKasEmail } })
      );
      window.dispatchEvent(new Event('erp-data-updated'));
    }
    return { ok: true, email: resolvedKasEmail };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Google session bridge failed' };
  }
}

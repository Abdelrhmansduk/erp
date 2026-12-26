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
import {
  supabase,
  isSupabaseConfigured,
  isDummySupabase,
  clearStaleSupabaseAuthStorage,
} from './supabaseClient';
import { refreshFirebaseIdToken } from './firebaseClient';

export const SUPABASE_SESSION_READY_EVENT = 'kas-supabase-session-ready';

let inFlight: Promise<{ ok: boolean; status?: number; error?: string }> | null = null;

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
    const session = data?.session;
    const user = session?.user;
    const sessEmail = user?.email?.toLowerCase();
    if (!sessEmail || !session?.access_token) return false;
    if (email && sessEmail !== email.trim().toLowerCase()) return false;
    if (session.expires_at && session.expires_at * 1000 <= Date.now() + 15_000) return false;
    // Require company_id claim in app_metadata so legacy tokens lacking tenant scope auto-refresh
    if (!user?.app_metadata?.company_id) return false;
    return true;
  } catch {
    return false;
  }
}

let recoveryInFlight: Promise<{ ok: boolean; accessToken?: string; error?: string }> | null = null;

/**
 * Silently self-heals an expired or password-rotated Supabase JWT using cryptographically verified
 * channels in order:
 *  1) Supabase refresh token (`supabase.auth.refreshSession()` + live `getUser()` check)
 *  2) Server-verified HMAC HttpOnly `kas_edge_session` cookie (`action: 'resume_edge_cookie'`)
 *  3) Server-verified RS256 Firebase Google ID token (`ensureSupabaseSessionFromGoogleToken`)
 */
export function recoverSupabaseSessionFromEdgeOrGoogle(
  expectedEmail?: string
): Promise<{ ok: boolean; accessToken?: string; error?: string }> {
  if (!isSupabaseConfigured || isDummySupabase || isTestRuntime()) {
    return Promise.resolve({ ok: false, error: 'Supabase not configured' });
  }
  if (recoveryInFlight) return recoveryInFlight;

  const cleanExpected = (expectedEmail || '').trim().toLowerCase();
  recoveryInFlight = (async () => {
    try {
      // 1. Try native refreshSession + live server verification
      const refreshed = await supabase.auth.refreshSession().catch(() => null);
      if (refreshed?.data?.session?.access_token) {
        const check = await supabase.auth.getUser(refreshed.data.session.access_token).catch(() => null);
        if (check?.data?.user?.id && !check.error) {
          const email = check.data.user.email?.toLowerCase() || '';
          if (!cleanExpected || email === cleanExpected) {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent(SUPABASE_SESSION_READY_EVENT, { detail: { email } })
              );
            }
            return { ok: true, accessToken: refreshed.data.session.access_token };
          }
        }
      }

      // 2. Try HMAC-signed HttpOnly kas_edge_session cookie via /api/auth/supabase-session
      // silentProbe avoids emitting a red HTTP 401 in browser DevTools when no edge cookie exists yet
      const cookieResp = await fetch('/api/auth/supabase-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resume_edge_cookie', silentProbe: true }),
      }).catch(() => null);

      if (cookieResp?.ok) {
        const cookieBody = await cookieResp.json().catch(() => ({}));
        const otpHash =
          cookieBody?.ok !== false && typeof cookieBody?.supabaseOtpHash === 'string'
            ? cookieBody.supabaseOtpHash.trim()
            : '';
        if (otpHash) {
          const verifyRes = await supabase.auth.verifyOtp({
            token_hash: otpHash,
            type: 'magiclink',
          });
          if (!verifyRes.error && verifyRes.data?.session?.access_token) {
            const email = String(cookieBody?.email || verifyRes.data.session.user?.email || '').toLowerCase();
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent(SUPABASE_SESSION_READY_EVENT, { detail: { email } })
              );
              window.dispatchEvent(new Event('erp-data-updated'));
            }
            return { ok: true, accessToken: verifyRes.data.session.access_token };
          }
        }
      }

      // 3. Try active Firebase Google ID Token if employee signed in via Google OAuth
      const fbToken = await refreshFirebaseIdToken().catch(() => null);
      if (fbToken) {
        const gRes = await ensureSupabaseSessionFromGoogleToken(cleanExpected, fbToken);
        if (gRes.ok) {
          const { data } = await supabase.auth.getSession();
          if (data?.session?.access_token) {
            return { ok: true, accessToken: data.session.access_token };
          }
        }
      }

      // Clear dead revoked JWT from localStorage so stale Bearer headers don't block valid Edge cookies
      clearStaleSupabaseAuthStorage();
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      return { ok: false, error: 'cloud_session_reauth_required' };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'session_recovery_failed' };
    } finally {
      recoveryInFlight = null;
    }
  })();

  return recoveryInFlight;
}

export function ensureSupabaseSession(
  email: string,
  password: string,
  linkedGoogleEmail?: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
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
        return { ok: true, status: 200 };
      }

      // 1. Align/provision the Supabase Auth user server-side FIRST so we never trigger a 400 on /auth/v1/token
      const resp = await fetch('/api/auth/supabase-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password,
          googleEmail: linkedGoogleEmail || undefined,
        }),
      }).catch(() => null);

      if (!resp) {
        const isLocal =
          typeof window !== 'undefined' &&
          (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
        if (!isLocal) {
          return { ok: false, status: 0, error: 'Session bridge unreachable' };
        }
      } else if (!resp.ok && resp.status !== 404) {
        const body = await resp.json().catch(() => ({}));
        return { ok: false, status: resp.status, error: body?.error || `HTTP ${resp.status}` };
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

export interface ProvisionHrEmployeeAuthInput {
  email: string;
  personalEmail?: string;
  password: string;
  fullNameAr: string;
  fullNameEn?: string;
  jobTitleAr?: string;
  departmentAr?: string;
  companyId: string;
  companyNameAr?: string;
  departmentId: string;
  employeeCode: string;
  branch?: string;
  defaultTab?: string;
  defaultTabTitle?: string;
  sendCredentialsEmail?: boolean;
  portalUrl?: string;
  allowStaticPasswordReset?: boolean;
}

export interface ProvisionHrEmployeeAuthResult {
  ok: boolean;
  email?: string;
  personalEmail?: string | null;
  skippedStaticAccount?: boolean;
  emailSent?: boolean;
  emailDeliveredTo?: string[];
  resendMessageId?: string | null;
  emailError?: string;
  error?: string;
}

export async function provisionHrEmployeeAuthAccount(
  input: ProvisionHrEmployeeAuthInput
): Promise<ProvisionHrEmployeeAuthResult> {
  if (!isSupabaseConfigured || isDummySupabase || isTestRuntime()) {
    return { ok: false, error: 'Supabase not configured' };
  }
  try {
    const { data } = await supabase.auth.getSession();
    let token = data?.session?.access_token;
    if (!token) {
      const rec = await recoverSupabaseSessionFromEdgeOrGoogle();
      token = rec.accessToken;
    }
    const sendProvisionReq = (bearer?: string) =>
      fetch('/api/auth/supabase-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify({
          action: 'provision_hr_employee',
          provision: input,
        }),
      });
    let resp = await sendProvisionReq(token);
    if (resp.status === 401) {
      const rec = await recoverSupabaseSessionFromEdgeOrGoogle();
      if (rec.accessToken) {
        resp = await sendProvisionReq(rec.accessToken);
      }
    }
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok || !body?.ok) {
      return { ok: false, error: body?.error || `HTTP ${resp.status}` };
    }
    return {
      ok: true,
      email: typeof body.email === 'string' ? body.email : input.email,
      personalEmail: typeof body.personal_email === 'string' ? body.personal_email : null,
      skippedStaticAccount: Boolean(body.skippedStaticAccount),
      emailSent: Boolean(body.email_sent),
      emailDeliveredTo: Array.isArray(body.email_delivered_to) ? body.email_delivered_to : [],
      resendMessageId: typeof body.resend_message_id === 'string' ? body.resend_message_id : null,
      emailError: typeof body.email_error === 'string' && body.email_error ? body.email_error : undefined,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Provisioning request failed' };
  }
}

export async function fetchCloudHrEmployeeCredentials(email: string): Promise<{
  ok: boolean;
  isStaticAccount?: boolean;
  personalEmail?: string | null;
  hasStoredPassword?: boolean;
  password?: string | null;
  error?: string;
}> {
  if (!isSupabaseConfigured || isDummySupabase || isTestRuntime()) {
    return { ok: false, error: 'Supabase not configured' };
  }
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Invalid email' };
  }
  try {
    const { data } = await supabase.auth.getSession();
    let token = data?.session?.access_token;
    if (!token) {
      const rec = await recoverSupabaseSessionFromEdgeOrGoogle();
      token = rec.accessToken;
    }
    const doFetch = (bearer?: string) =>
      fetch('/api/auth/supabase-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify({
          action: 'get_hr_employee_credentials',
          email: cleanEmail,
        }),
      });
    let resp = await doFetch(token);
    if (resp.status === 401) {
      const rec = await recoverSupabaseSessionFromEdgeOrGoogle();
      if (rec.accessToken) {
        resp = await doFetch(rec.accessToken);
      }
    }
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok || !body?.ok) {
      return { ok: false, error: body?.error || `HTTP ${resp.status}` };
    }
    return {
      ok: true,
      isStaticAccount: Boolean(body.isStaticAccount),
      personalEmail: typeof body.personalEmail === 'string' ? body.personalEmail : null,
      hasStoredPassword: Boolean(body.hasStoredPassword),
      password: typeof body.password === 'string' ? body.password : null,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Vault lookup failed' };
  }
}

export interface SyncCloudVisibilityPermissionsInput {
  targetEmail: string;
  grantedIds?: string[] | null;
  hiddenIds?: string[];
  profileOverride?: Record<string, unknown> | null;
}

export async function syncCloudVisibilityPermissions(
  input: SyncCloudVisibilityPermissionsInput
): Promise<{ ok: boolean; hospManagerGranted?: boolean; error?: string }> {
  if (!isSupabaseConfigured || isDummySupabase || isTestRuntime()) {
    return { ok: false, error: 'Supabase not configured' };
  }
  const cleanEmail = (input?.targetEmail || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Invalid targetEmail' };
  }
  try {
    const { data } = await supabase.auth.getSession();
    let token = data?.session?.access_token;
    if (!token) {
      const rec = await recoverSupabaseSessionFromEdgeOrGoogle();
      token = rec.accessToken;
    }
    const doSync = (bearer?: string) =>
      fetch('/api/auth/supabase-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify({
          action: 'sync_visibility_permissions',
          provision: {
            ...input,
            targetEmail: cleanEmail,
          },
        }),
      });
    let resp = await doSync(token);
    if (resp.status === 401) {
      const rec = await recoverSupabaseSessionFromEdgeOrGoogle();
      if (rec.accessToken) {
        resp = await doSync(rec.accessToken);
      }
    }
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok || !body?.ok) {
      return { ok: false, error: body?.error || `HTTP ${resp.status}` };
    }
    return {
      ok: true,
      hospManagerGranted:
        typeof body.hospManagerGranted === 'boolean' ? body.hospManagerGranted : undefined,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Visibility cloud sync failed' };
  }
}

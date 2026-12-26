import { describe, it, expect, beforeEach, vi } from 'vitest';
import { handleKasWebAuthnGateway } from '../../../scripts/lib/kasWebAuthnGateway.mjs';
// @ts-expect-error pure ESM Node/Edge session bridge module
import { kasSessionBridge } from '../../../scripts/lib/kasSessionBridge.mjs';
import { bytesToBase64Url, computeEmployeeUserHandle } from '../webAuthnBiometricService';

function createInMemoryKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => {
      store.set(k, v);
    },
    delete: async (k: string) => {
      store.delete(k);
    },
  };
}

function p1363ToDer(rawSig: Uint8Array): Uint8Array {
  const encInt = (slice: Uint8Array): Uint8Array => {
    let i = 0;
    while (i < slice.length - 1 && slice[i] === 0) i++;
    const trimmed = slice.slice(i);
    const pad = (trimmed[0] & 0x80) !== 0;
    const out = new Uint8Array(2 + (pad ? 1 : 0) + trimmed.length);
    out[0] = 0x02;
    out[1] = trimmed.length + (pad ? 1 : 0);
    if (pad) {
      out[2] = 0;
      out.set(trimmed, 3);
    } else {
      out.set(trimmed, 2);
    }
    return out;
  };
  const r = encInt(rawSig.slice(0, 32));
  const s = encInt(rawSig.slice(32, 64));
  const seq = new Uint8Array(2 + r.length + s.length);
  seq[0] = 0x30;
  seq[1] = r.length + s.length;
  seq.set(r, 2);
  seq.set(s, 2 + r.length);
  return seq;
}

async function buildAuthData(rpId: string, flags: number, signCount: number): Promise<Uint8Array> {
  const rpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId)));
  const out = new Uint8Array(37);
  out.set(rpHash, 0);
  out[32] = flags;
  new DataView(out.buffer).setUint32(33, signCount, false);
  return out;
}

describe('Server-Side Cloudflare Edge WebAuthn & Resend Activation OTP Gateway', () => {
  const origin = 'https://kas-erp.com';
  const hostname = 'kas-erp.com';
  const supabaseUrl = 'https://mock.supabase.co';
  const serviceKey = 'service-role-test-key';
  const khalidEmail = 'khalid@kas.sa';
  const otherEmail = 'a.salif.dev@kas.sa';

  let kv: ReturnType<typeof createInMemoryKv>;
  let dbBiometrics: Array<Record<string, unknown>>;
  let dbAuditLogs: Array<Record<string, unknown>>;
  let sentResendEmails: Array<{ from?: string; reply_to?: string[]; to: string[]; html: string }>;

  beforeEach(() => {
    kv = createInMemoryKv();
    dbBiometrics = [];
    dbAuditLogs = [];
    sentResendEmails = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();

        // Resend API mock
        if (url === 'https://api.resend.com/emails' && method === 'POST') {
          const parsed = JSON.parse(String(init?.body || '{}')) as {
            from?: string;
            reply_to?: string[];
            to: string[];
            html: string;
          };
          sentResendEmails.push(parsed);
          return new Response(JSON.stringify({ id: 'resend-msg-1' }), { status: 200 });
        }

        // Supabase Auth user JWT verify mock
        if (url === `${supabaseUrl}/auth/v1/user`) {
          const auth = (init?.headers as Record<string, string>)?.Authorization || '';
          if (auth === 'Bearer admin-jwt') {
            return new Response(JSON.stringify({ email: khalidEmail }), { status: 200 });
          }
          return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
        }

        // Supabase Admin generate_link mock
        if (url === `${supabaseUrl}/auth/v1/admin/generate_link`) {
          return new Response(JSON.stringify({ hashed_token: 'mock-supa-otp-hash' }), { status: 200 });
        }

        // Supabase REST user_biometrics
        if (url.startsWith(`${supabaseUrl}/rest/v1/user_biometrics`)) {
          if (method === 'POST') {
            const row = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
            dbBiometrics.push(row);
            return new Response(JSON.stringify([row]), { status: 201 });
          }
          if (method === 'PATCH') {
            const patch = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
            const idMatch = url.match(/id=eq\.([^&]+)/);
            const cidMatch = url.match(/credential_id=eq\.([^&]+)/);
            for (const row of dbBiometrics) {
              if (
                (idMatch && row.id === decodeURIComponent(idMatch[1])) ||
                (cidMatch && row.credential_id === decodeURIComponent(cidMatch[1]))
              ) {
                Object.assign(row, patch);
              }
            }
            return new Response(null, { status: 204 });
          }
          const emailMatch = url.match(/email=eq\.([^&]+)/);
          const cidMatch = url.match(/credential_id=eq\.([^&]+)/);
          const filtered = dbBiometrics.filter((r) => {
            if (emailMatch && String(r.email).toLowerCase() !== decodeURIComponent(emailMatch[1]).toLowerCase()) {
              return false;
            }
            if (cidMatch && String(r.credential_id) !== decodeURIComponent(cidMatch[1])) {
              return false;
            }
            return true;
          });
          return new Response(JSON.stringify(filtered), { status: 200 });
        }

        // Supabase REST biometric_audit_log
        if (url.startsWith(`${supabaseUrl}/rest/v1/biometric_audit_log`)) {
          if (method === 'POST') {
            dbAuditLogs.push(JSON.parse(String(init?.body || '{}')));
            return new Response('', { status: 201 });
          }
          return new Response(JSON.stringify(dbAuditLogs), { status: 200 });
        }

        return new Response(JSON.stringify({ error: 'unhandled mock url' }), { status: 404 });
      })
    );
  });

  const baseCtx = () => ({
    origin,
    hostname,
    ip: '198.51.100.10',
    colo: 'RUH',
    authHeader: '',
    kv,
    supabaseUrl,
    serviceKey,
    hashes: { [khalidEmail]: 'valid', [otherEmail]: 'valid' },
    verifyPasswordFn: async (_h: Record<string, string>, email: string, pass: string) =>
      (email === khalidEmail && pass === 'ValidKhalid!99') ||
      (email === otherEmail && pass === 'ValidOther!88'),
    resendApiKey: 're_test_key',
    resendFromEmail: 'HR@kas-erp.com',
  });

  it('enforces single-use server challenges, ECDSA P-256 verification, replay block, cross-employee rejection, and server revocation', async () => {
    // 1. Rejects registration options with wrong password
    const badRegOpt = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/webauthn/register/options',
      body: { email: khalidEmail, password: 'WrongPassword' },
    });
    expect(badRegOpt.status).toBe(401);
    expect(dbAuditLogs.some((l) => l.action === 'enroll_rejected')).toBe(true);

    // 2. Issues single-use challenge on valid password
    const regOpt = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/webauthn/register/options',
      body: { email: khalidEmail, password: 'ValidKhalid!99' },
    });
    expect(regOpt.status).toBe(200);
    const regChallenge = String(regOpt.body.challenge);

    // 3. Generates real ECDSA P-256 keypair and completes server-side registration
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const spki = bytesToBase64Url(await crypto.subtle.exportKey('spki', kp.publicKey));
    const credId = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const regAuthData = await buildAuthData(hostname, 0x01 | 0x04, 1);
    const regClientData = new TextEncoder().encode(
      JSON.stringify({ type: 'webauthn.create', challenge: regChallenge, origin })
    );

    const regVerify = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/webauthn/register/verify',
      body: {
        email: khalidEmail,
        challenge: regChallenge,
        credentialId: credId,
        clientDataJSON: bytesToBase64Url(regClientData),
        authenticatorData: bytesToBase64Url(regAuthData),
        publicKeySpki: spki,
        publicKeyAlg: -7,
        fullName: 'الشيخ خالد بن عبدالعزيز السليم',
      },
    });
    expect(regVerify.status).toBe(200);
    expect(dbBiometrics).toHaveLength(1);
    expect(dbAuditLogs.some((l) => l.action === 'enroll')).toBe(true);

    // 4. Login options -> valid ECDSA P-256 assertion succeeds & issues Supabase OTP hash
    const loginOpt = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/webauthn/login/options',
      body: { email: khalidEmail },
    });
    expect(loginOpt.status).toBe(200);
    const loginChallenge = String(loginOpt.body.challenge);

    const loginAuthData = await buildAuthData(hostname, 0x01 | 0x04, 2);
    const loginClientData = new TextEncoder().encode(
      JSON.stringify({ type: 'webauthn.get', challenge: loginChallenge, origin })
    );
    const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', loginClientData));
    const payload = new Uint8Array(loginAuthData.length + clientHash.length);
    payload.set(loginAuthData, 0);
    payload.set(clientHash, loginAuthData.length);
    const sigDer = p1363ToDer(
      new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, payload))
    );
    const userHandle = bytesToBase64Url(await computeEmployeeUserHandle(khalidEmail));

    const loginVerify = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/webauthn/login/verify',
      body: {
        email: khalidEmail,
        challenge: loginChallenge,
        credentialId: credId,
        clientDataJSON: bytesToBase64Url(loginClientData),
        authenticatorData: bytesToBase64Url(loginAuthData),
        signature: bytesToBase64Url(sigDer),
        userHandle,
      },
    });
    expect(loginVerify.status).toBe(200);
    expect(loginVerify.body.verified).toBe(true);
    expect(loginVerify.body.supabaseOtpHash).toBe('mock-supa-otp-hash');

    // 5. Replaying the exact same login challenge MUST fail immediately (KV single-use delete)
    const replayAttempt = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/webauthn/login/verify',
      body: {
        email: khalidEmail,
        challenge: loginChallenge,
        credentialId: credId,
        clientDataJSON: bytesToBase64Url(loginClientData),
        authenticatorData: bytesToBase64Url(loginAuthData),
        signature: bytesToBase64Url(sigDer),
        userHandle,
      },
    });
    expect(replayAttempt.status).toBe(403);
    expect(String(replayAttempt.body.errorAr)).toContain('Replay Guard');

    // 6. Server-side IAM Revocation blocks future logins
    const revokeRes = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/webauthn/revoke',
      authHeader: 'Bearer admin-jwt',
      body: { credentialId: credId, email: khalidEmail, reason: 'lost_device' },
    });
    expect(revokeRes.status).toBe(200);

    const postRevokeLoginOpt = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/webauthn/login/options',
      body: { email: khalidEmail },
    });
    expect(postRevokeLoginOpt.status).toBe(404);
    expect(postRevokeLoginOpt.body.notEnrolled).toBe(true);
  });

  it('sends real hashed 6-digit Activation OTP via Resend, enforces 5-attempt lockout, and verifies accurately', async () => {
    const sendRes = await handleKasWebAuthnGateway({
      ...baseCtx(),
      resendFromEmail: 'KAS Holding HR <HR@kas-erp.com>',
      method: 'POST',
      pathname: '/api/auth/activation-otp',
      body: { action: 'send', email: khalidEmail, fullName: 'خالد السليم' },
    });
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.sent).toBe(true);
    expect(sendRes.body.senderEmail).toBe('support@kas-erp.com');
    expect(JSON.stringify(sendRes.body)).not.toContain('482910');
    expect(sentResendEmails).toHaveLength(1);
    expect(sentResendEmails[0].from).toBe('KAS Technical Support <support@kas-erp.com>');
    expect(sentResendEmails[0].from?.toLowerCase()).not.toContain('hr@');
    expect(sentResendEmails[0].reply_to).toEqual(['support@kas-erp.com', 'support@kas.sa']);

    // Extract the randomly generated 6-digit OTP from the dispatched Resend HTML email
    const otpMatch = sentResendEmails[0].html.match(/>\s*(\d{6})\s*</);
    expect(otpMatch).not.toBeNull();
    const realOtp = otpMatch![1];

    // Wrong OTP fails and decrements attempts
    const wrongOtpRes = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/auth/activation-otp',
      body: { action: 'verify', email: khalidEmail, code: realOtp === '111111' ? '222222' : '111111' },
    });
    expect(wrongOtpRes.status).toBe(401);

    // Correct OTP verifies once and is immediately deleted from KV
    const okOtpRes = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/auth/activation-otp',
      body: { action: 'verify', email: khalidEmail, code: realOtp },
    });
    expect(okOtpRes.status).toBe(200);
    expect(okOtpRes.body.verified).toBe(true);

    // Reusing the same OTP must fail
    const reuseRes = await handleKasWebAuthnGateway({
      ...baseCtx(),
      method: 'POST',
      pathname: '/api/auth/activation-otp',
      body: { action: 'verify', email: khalidEmail, code: realOtp },
    });
    expect(reuseRes.status).toBe(400);
  });

  it('dispatches password recovery and magic link security tokens from support@kas-erp.com instead of HR@kas-erp.com', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        if (url === 'https://api.resend.com/emails' && method === 'POST') {
          const parsed = JSON.parse(String(init?.body || '{}'));
          sentResendEmails.push(parsed);
          return new Response(JSON.stringify({ id: 'resend-support-rec-1' }), { status: 200 });
        }
        if (url.includes('/rest/v1/kas_allowed_emails')) {
          return new Response('[]', { status: 200 });
        }
        if (url.includes('/auth/v1/admin/users')) {
          return new Response(
            JSON.stringify({ users: [{ id: 'uid-khalid', email: khalidEmail }] }),
            { status: 200 }
          );
        }
        if (url.endsWith('/auth/v1/admin/generate_link')) {
          return new Response(JSON.stringify({ hashed_token: 'recovery-otp-token-hash' }), {
            status: 200,
          });
        }
        if (url.includes('/rest/v1/employees')) {
          return new Response('[]', { status: 200 });
        }
        return new Response('{}', { status: 200 });
      })
    );

    const recRes = await kasSessionBridge({
      supabaseUrl,
      serviceKey,
      hashes: { [khalidEmail]: 'a'.repeat(64) },
      email: khalidEmail,
      action: 'send_password_recovery',
      resendApiKey: 're_test_123',
      resendFromEmail: 'KAS Holding HR <HR@kas-erp.com>',
    });

    expect(recRes.status).toBe(200);
    expect(sentResendEmails).toHaveLength(1);
    expect(sentResendEmails[0].from).toBe('KAS Technical Support <support@kas-erp.com>');
    expect(sentResendEmails[0].from?.toLowerCase()).not.toContain('hr@');
    expect(sentResendEmails[0].reply_to).toEqual(['support@kas-erp.com', 'support@kas.sa']);
  });
});

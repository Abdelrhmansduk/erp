/**
 * KAS Enterprise Server-Side WebAuthn / FIDO2 & Real Activation OTP Gateway
 * -------------------------------------------------------------------------
 * Runtime-agnostic pure ESM module (WebCrypto + fetch) that runs inside:
 *  - Cloudflare Edge Worker (`cloudflare/edge-worker.mjs`, inlined at deploy time)
 *  - Node 20+ / Vitest unit tests
 *
 * Security Guarantees:
 *  1. Single-use 32-byte cryptographic challenges stored in Cloudflare KV (120s TTL,
 *     immediately deleted upon first consumption to prevent replay attacks).
 *  2. Server-side ECDSA P-256 (DER->P1363) & RS256 signature verification against
 *     SPKI public keys persisted in Supabase `user_biometrics` (`service_role` only).
 *  3. Strict per-employee identity isolation (`email` + `SHA-256 userHandle` + `rpIdHash` + `origin` + `UV=1`).
 *  4. Server-side monotonic `sign_count` anti-cloning enforcement and revocation checks.
 *  5. Immutable audit trail in Supabase `biometric_audit_log` (enroll / login_success / login_rejected / revoke).
 *  6. Real 6-digit Activation Email OTP via Resend, SHA-256 hashed in KV (600s TTL, max 5 attempts).
 */

const WA_USER_HANDLE_DOMAIN = 'KAS-FIDO2-USER-HANDLE-V1|';
const WA_EXCLUDED_EMAILS = [
  'o.saeed.hospitality@kas.sa',
  'o.saeed.hospitality@kas-erp.com',
  'mustafa.marketing@kas.sa',
  'mustafa.marketing@kas-erp.com',
];
const WA_IAM_ADMINS = [
  'khalid@kas.sa',
  'a.salif.dev@kas.sa',
  'm.alqahtani@kas.sa',
  'm.alshammari@kas.sa',
  'h.alsalim@kas.sa',
  'hani@kas.sa',
];
const WA_MEMORY_RATE_FALLBACK = new Map();

function waEscapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function waIsAllowedEmployeeEmail(email, hashes) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !clean.endsWith('@kas.sa') || WA_EXCLUDED_EMAILS.includes(clean)) {
    return false;
  }
  if (hashes && typeof hashes === 'object' && Object.keys(hashes).length > 0) {
    return Boolean(hashes[clean]);
  }
  return true;
}

async function waResolveAllowedEmployeeRecord(email, hashes, supabaseUrl, serviceKey) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !clean.endsWith('@kas.sa') || WA_EXCLUDED_EMAILS.includes(clean)) {
    return { allowed: false, personalEmail: '' };
  }
  let staticAllowed = waIsAllowedEmployeeEmail(clean, hashes);
  let personalEmail = '';
  if (supabaseUrl && serviceKey) {
    try {
      const resp = await fetch(
        `${supabaseUrl}/rest/v1/kas_allowed_emails?email=eq.${encodeURIComponent(clean)}&select=email,payload&limit=1`,
        {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        }
      );
      if (resp.ok) {
        const rows = await resp.json().catch(() => []);
        if (Array.isArray(rows) && rows[0]) {
          staticAllowed = true;
          const pMail = String(rows[0]?.payload?.personal_email || '').trim().toLowerCase();
          if (pMail && pMail.includes('@') && pMail !== clean) {
            personalEmail = pMail;
          }
        }
      }
    } catch {
      // ignore fallback errors
    }
  }
  return { allowed: staticAllowed, personalEmail };
}

function waBytesToB64Url(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function waB64UrlToBytes(str) {
  const cleaned = String(str || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (cleaned.length % 4)) % 4;
  const bin = atob(cleaned + '='.repeat(pad));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function waConstantTimeEqual(a, b) {
  if (!a || !b || a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function waSha256Bytes(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

async function waSha256Hex(text) {
  const bytes = await waSha256Bytes(text);
  let hex = '';
  for (let i = 0; i < bytes.byteLength; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

async function waComputeUserHandleB64Url(email) {
  const clean = String(email || '').trim().toLowerCase();
  return waBytesToB64Url(await waSha256Bytes(`${WA_USER_HANDLE_DOMAIN}${clean}`));
}

function waDerEcdsaToP1363(derSig, coordBytes = 32) {
  if (derSig.byteLength === coordBytes * 2 && derSig[0] !== 0x30) return derSig;
  if (derSig.byteLength < 8 || derSig[0] !== 0x30) {
    throw new Error('Invalid ASN.1 DER ECDSA signature header');
  }
  let offset = 1;
  let seqLen = derSig[offset++];
  if (seqLen & 0x80) {
    const n = seqLen & 0x7f;
    seqLen = 0;
    for (let i = 0; i < n; i += 1) seqLen = (seqLen << 8) | derSig[offset++];
  }
  const readInt = () => {
    if (derSig[offset++] !== 0x02) throw new Error('Invalid ASN.1 INTEGER tag');
    let len = derSig[offset++];
    if (len & 0x80) {
      const n = len & 0x7f;
      len = 0;
      for (let i = 0; i < n; i += 1) len = (len << 8) | derSig[offset++];
    }
    const val = derSig.slice(offset, offset + len);
    offset += len;
    return val;
  };
  const r = readInt();
  const s = readInt();
  const out = new Uint8Array(coordBytes * 2);
  const place = (src, dstOffset) => {
    let start = 0;
    while (start < src.byteLength && src[start] === 0 && src.byteLength - start > coordBytes) {
      start += 1;
    }
    const slice = src.slice(start);
    if (slice.byteLength > coordBytes) throw new Error('ECDSA coordinate exceeds curve size');
    out.set(slice, dstOffset + (coordBytes - slice.byteLength));
  };
  place(r, 0);
  place(s, coordBytes);
  return out;
}

function waExtractSignCount(authDataBytes) {
  if (!authDataBytes || authDataBytes.byteLength < 37) return 0;
  const view = new DataView(authDataBytes.buffer, authDataBytes.byteOffset, authDataBytes.byteLength);
  return view.getUint32(33, false);
}

async function waCheckRateLimit(kv, key, maxCount, windowSeconds) {
  if (!kv) return { allowed: true, count: 0 };
  try {
    const raw = await kv.get(key);
    const current = raw ? Number(raw) : 0;
    if (Number.isFinite(current) && current >= maxCount) {
      return { allowed: false, count: current };
    }
    await kv.put(key, String((Number.isFinite(current) ? current : 0) + 1), {
      expirationTtl: windowSeconds,
    });
    return { allowed: true, count: current + 1 };
  } catch {
    const now = Date.now();
    const entry = WA_MEMORY_RATE_FALLBACK.get(key);
    if (!entry || entry.expiresAt <= now) {
      WA_MEMORY_RATE_FALLBACK.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
      return { allowed: true, count: 1 };
    }
    if (entry.count >= maxCount) {
      return { allowed: false, count: entry.count };
    }
    entry.count += 1;
    return { allowed: true, count: entry.count };
  }
}

async function waVerifyBearerEmail(supabaseUrl, serviceKey, authHeader) {
  if (!supabaseUrl || !serviceKey || !authHeader || !authHeader.startsWith('Bearer ')) return null;
  const jwt = authHeader.slice(7).trim();
  if (!jwt) return null;
  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${jwt}`,
      },
    });
    if (!resp.ok) return null;
    const user = await resp.json().catch(() => null);
    return user?.email ? String(user.email).trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

function waParsePublicKeyField(row) {
  let meta = {};
  if (typeof row?.public_key === 'string' && row.public_key.startsWith('{')) {
    try {
      meta = JSON.parse(row.public_key);
    } catch {
      meta = { publicKeySpki: row.public_key };
    }
  } else if (typeof row?.public_key === 'string' && row.public_key.length > 0) {
    meta = { publicKeySpki: row.public_key };
  }
  return {
    id: String(row?.id || ''),
    companyId: String(row?.company_id || 'SAF'),
    userId: String(row?.user_id || row?.email || ''),
    email: String(row?.email || '').trim().toLowerCase(),
    credentialId: String(row?.credential_id || ''),
    publicKeySpki: meta.publicKeySpki || '',
    publicKeyAlg: Number(row?.public_key_alg ?? meta.publicKeyAlg ?? -7),
    userHandleB64Url: String(row?.user_handle || meta.userHandleB64Url || ''),
    signCount: Number(row?.sign_count ?? meta.signCount ?? 0),
    rpId: String(row?.rp_id || meta.rpId || ''),
    deviceName: String(row?.device_name || 'مستشعر بيومتري معتمد'),
    fullName: String(meta.fullName || row?.email || ''),
    biometricType: String(row?.biometric_type || meta.biometricType || 'Touch ID (بصمة إصبع)'),
    authenticatorType: String(row?.authenticator_type || meta.authenticatorType || 'generic-biometric'),
    status: String(row?.status || meta.status || 'نشط'),
    revokedAt: row?.revoked_at || null,
    lastUsedAt: row?.last_used_at || null,
    createdAt: row?.created_at || null,
  };
}

async function waWriteAuditLog(supabaseUrl, serviceKey, entry) {
  if (!supabaseUrl || !serviceKey) return;
  try {
    await fetch(`${supabaseUrl}/rest/v1/biometric_audit_log`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        company_id: entry.companyId || 'SAF',
        email: entry.email || '',
        action: entry.action,
        credential_id: entry.credentialId || null,
        device_name: entry.deviceName || null,
        reason: entry.reason || null,
        ip_address: entry.ip || null,
        colo: entry.colo || 'EDGE',
        actor_email: entry.actorEmail || entry.email || null,
        created_at: new Date().toISOString(),
      }),
    });
  } catch {
    // non-blocking audit write
  }
}

async function waSupabaseFetchCredentialsByEmail(supabaseUrl, serviceKey, email) {
  const url = `${supabaseUrl}/rest/v1/user_biometrics?email=eq.${encodeURIComponent(email)}&select=*`;
  const resp = await fetch(url, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
  });
  if (!resp.ok) return [];
  const rows = await resp.json().catch(() => []);
  return Array.isArray(rows) ? rows.map(waParsePublicKeyField) : [];
}

async function waSupabaseFetchCredentialById(supabaseUrl, serviceKey, credentialId) {
  const url = `${supabaseUrl}/rest/v1/user_biometrics?credential_id=eq.${encodeURIComponent(credentialId)}&select=*`;
  const resp = await fetch(url, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
  });
  if (!resp.ok) return null;
  const rows = await resp.json().catch(() => []);
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return waParsePublicKeyField(rows[0]);
}

async function waIssueSupabaseMagicOtpHash(supabaseUrl, serviceKey, email) {
  if (!supabaseUrl || !serviceKey) return null;
  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'magiclink',
        email,
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    return data?.hashed_token || data?.properties?.hashed_token || null;
  } catch {
    return null;
  }
}

function waMaskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return email;
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

/**
 * Main handler for `/api/webauthn/*` and `/api/auth/activation-otp`
 */
export async function handleKasWebAuthnGateway({
  method,
  pathname,
  origin,
  hostname,
  ip,
  colo,
  body,
  authHeader,
  kv,
  supabaseUrl,
  serviceKey,
  hashes,
  verifyPasswordFn,
  resendApiKey,
  resendFromEmail,
}) {
  const cleanHost = String(hostname || 'kas-erp.com').toLowerCase().replace(/:\d+$/, '');
  const cleanOrigin = String(origin || `https://${cleanHost}`).replace(/\/+$/, '');
  const clientIp = String(ip || '0.0.0.0');
  const edgeColo = String(colo || 'EDGE');

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. REAL ACTIVATION EMAIL OTP VIA RESEND (/api/auth/activation-otp)
  // ═══════════════════════════════════════════════════════════════════════════
  if (pathname === '/api/auth/activation-otp' && method === 'POST') {
    const action = String(body?.action || '').trim().toLowerCase();
    const email = String(body?.email || '').trim().toLowerCase();

    const allowedInfo = await waResolveAllowedEmployeeRecord(
      email,
      hashes,
      supabaseUrl,
      serviceKey
    );
    if (!allowedInfo.allowed) {
      return {
        status: 403,
        body: {
          ok: false,
          errorAr: 'رفض أمني: رمز التحقق متاح حصرياً لحسابات الموظفين المصرح لهم (@kas.sa).',
        },
      };
    }

    if (action === 'send') {
      const rlEmail = await waCheckRateLimit(kv, `rl:otp_send:${email}`, 5, 900);
      const rlIp = await waCheckRateLimit(kv, `rl:otp_ip:${clientIp}`, 15, 900);
      if (!rlEmail.allowed || !rlIp.allowed) {
        return {
          status: 429,
          body: {
            ok: false,
            errorAr: 'تم تجاوز الحد المسموح لطلب رموز التفعيل. يرجى الانتظار 15 دقيقة والمحاولة مجدداً.',
          },
        };
      }

      const randomBuf = new Uint32Array(1);
      crypto.getRandomValues(randomBuf);
      const otpCode = String(100000 + (randomBuf[0] % 900000));
      const otpHash = await waSha256Hex(`KAS-OTP-V1|${email}|${otpCode}`);

      if (kv) {
        await kv.put(
          `otp:activation:${email}`,
          JSON.stringify({ hash: otpHash, attempts: 0, createdAt: Date.now() }),
          { expirationTtl: 600 }
        );
      }

      const fullName = waEscapeHtml(String(body?.fullName || email).trim());
      const domainMatch = String(resendFromEmail || '').match(/@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
      const verifiedDomain = domainMatch ? domainMatch[1].toLowerCase() : 'kas-erp.com';
      const supportFromEmail = `support@${verifiedDomain}`;
      const fromAddr = `KAS Technical Support <${supportFromEmail}>`;
      const htmlBody = `
        <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #ffffff; border: 1px solid #e0e0e0; border-radius: 16px; padding: 28px; color: #141414;">
          <h2 style="margin: 0 0 10px; font-size: 18px; color: #141414;">مجموعة خالد السليم القابضة — رمز التحقق والدعم الفني</h2>
          <p style="margin: 0 0 18px; font-size: 14px; color: #707070;">مرحباً <strong>${fullName}</strong>، استخدم رمز التحقق التالي لإتمام تفعيل الحساب أو تسجيل الدخول المؤسسي:</p>
          <div style="background: #f3f3f3; border: 1px solid #e0e0e0; border-radius: 12px; padding: 18px; text-align: center; font-size: 28px; font-weight: 800; letter-spacing: 8px; color: #141414; font-family: monospace;">
            ${otpCode}
          </div>
          <p style="margin: 18px 0 0; font-size: 12px; color: #707070;">هذا الرمز صالح لمدة <strong>10 دقائق</strong> فقط ولمرة واحدة. لا تشارك هذا الرمز مع أي شخص.</p>
          <div style="margin-top: 18px; padding-top: 12px; border-top: 1px solid #efefef; font-size: 11px; color: #707070;">
            الدعم الفني وأمن المعلومات — مجموعة خالد السليم القابضة | support@kas.sa | ${waEscapeHtml(supportFromEmail)}
          </div>
        </div>
      `;

      let emailSent = false;
      if (resendApiKey) {
        const otpRecipients = allowedInfo.personalEmail
          ? [allowedInfo.personalEmail, email]
          : [email];
        for (const targetTo of otpRecipients) {
          try {
            const r = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: fromAddr,
                reply_to: [supportFromEmail, 'support@kas.sa'],
                to: [targetTo],
                subject: 'رمز التحقق الثنائي وتفعيل الحساب (OTP) — الدعم الفني لمجموعة خالد السليم',
                html: htmlBody,
              }),
            });
            if (r.ok) emailSent = true;
          } catch {
            // continue to next recipient
          }
        }
      }

      if (!emailSent && resendApiKey) {
        return {
          status: 502,
          body: {
            ok: false,
            errorAr: 'تعذر إرسال رمز التحقق عبر بريد الدعم الفني حالياً. يرجى المحاولة بعد قليل.',
          },
        };
      }

      return {
        status: 200,
        body: {
          ok: true,
          sent: true,
          senderEmail: supportFromEmail,
          maskedEmail: waMaskEmail(email),
          expiresInSeconds: 600,
        },
      };
    }

    if (action === 'verify') {
      const code = String(body?.code || '').trim();
      if (!/^\d{6}$/.test(code)) {
        return {
          status: 400,
          body: { ok: false, errorAr: 'يرجى إدخال رمز التفعيل المكون من 6 أرقام.' },
        };
      }

      if (!kv) {
        return {
          status: 503,
          body: { ok: false, errorAr: 'مخزن التحقق المؤقت غير متاح حالياً.' },
        };
      }

      const kvKey = `otp:activation:${email}`;
      const raw = await kv.get(kvKey);
      if (!raw) {
        return {
          status: 400,
          body: { ok: false, errorAr: 'انتهت صلاحية رمز التفعيل أو لم يتم طلبه. يرجى طلب رمز جديد.' },
        };
      }

      const record = JSON.parse(raw);
      if (Number(record.attempts || 0) >= 5) {
        await kv.delete(kvKey);
        return {
          status: 429,
          body: { ok: false, errorAr: 'تم استنفاد المحاولات المسموحة (5 محاولات). يرجى طلب رمز تفعيل جديد.' },
        };
      }

      const expectedBytes = new TextEncoder().encode(String(record.hash || ''));
      const actualHash = await waSha256Hex(`KAS-OTP-V1|${email}|${code}`);
      const actualBytes = new TextEncoder().encode(actualHash);

      if (!waConstantTimeEqual(expectedBytes, actualBytes)) {
        const nextAttempts = Number(record.attempts || 0) + 1;
        if (nextAttempts >= 5) {
          await kv.delete(kvKey);
        } else {
          await kv.put(kvKey, JSON.stringify({ ...record, attempts: nextAttempts }), {
            expirationTtl: 600,
          });
        }
        return {
          status: 401,
          body: {
            ok: false,
            errorAr: `رمز التفعيل غير صحيح (المتبقي ${Math.max(0, 5 - nextAttempts)} محاولات).`,
          },
        };
      }

      await kv.delete(kvKey);
      return { status: 200, body: { ok: true, verified: true } };
    }

    return { status: 400, body: { ok: false, errorAr: 'إجراء OTP غير مدعوم.' } };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. WEBAUTHN REGISTRATION OPTIONS (/api/webauthn/register/options)
  // ═══════════════════════════════════════════════════════════════════════════
  if (pathname === '/api/webauthn/register/options' && method === 'POST') {
    if (!supabaseUrl || !serviceKey) {
      return { status: 503, body: { ok: false, errorAr: 'بوابة التحقق السحابية غير مهيأة.' } };
    }
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '').trim();

    if (!waIsAllowedEmployeeEmail(email, hashes)) {
      return {
        status: 403,
        body: { ok: false, errorAr: 'رفض أمني: التسجيل البيومتري مقتصر على موظفي المجموعة المعتمدين (@kas.sa).' },
      };
    }

    const rlEmail = await waCheckRateLimit(kv, `rl:wa_reg:${email}`, 12, 600);
    const rlIp = await waCheckRateLimit(kv, `rl:wa_reg_ip:${clientIp}`, 30, 600);
    if (!rlEmail.allowed || !rlIp.allowed) {
      return { status: 429, body: { ok: false, errorAr: 'محاولات متعددة؛ يرجى الانتظار بضع دقائق.' } };
    }

    // Proof of identity: server-side strong password verification OR valid Supabase JWT
    let identityVerified = false;
    if (password && typeof verifyPasswordFn === 'function') {
      identityVerified = await verifyPasswordFn(hashes || {}, email, password);
    }
    if (!identityVerified && authHeader) {
      const jwtEmail = await waVerifyBearerEmail(supabaseUrl, serviceKey, authHeader);
      if (jwtEmail && (jwtEmail === email || WA_IAM_ADMINS.includes(jwtEmail))) {
        identityVerified = true;
      }
    }

    if (!identityVerified) {
      await waWriteAuditLog(supabaseUrl, serviceKey, {
        email,
        action: 'enroll_rejected',
        reason: 'invalid_password_or_unauthenticated',
        ip: clientIp,
        colo: edgeColo,
      });
      return {
        status: 401,
        body: {
          ok: false,
          errorAr: 'رفض أمني: يجب إثبات هوية صاحب الحساب المخوّل بكلمة المرور المعتمدة قبل تسجيل البصمة.',
        },
      };
    }

    const existing = await waSupabaseFetchCredentialsByEmail(supabaseUrl, serviceKey, email);
    const activeExisting = existing.filter((c) => c.status === 'نشط' && !c.revokedAt);

    const challengeBytes = new Uint8Array(32);
    crypto.getRandomValues(challengeBytes);
    const challenge = waBytesToB64Url(challengeBytes);
    const userHandle = await waComputeUserHandleB64Url(email);

    const challengeKey = `wa:reg:${email}:${challenge}`;
    if (kv) {
      await kv.put(
        challengeKey,
        JSON.stringify({
          email,
          challenge,
          rpId: cleanHost,
          origin: cleanOrigin,
          userHandle,
          createdAt: Date.now(),
        }),
        { expirationTtl: 120 }
      );
    }

    return {
      status: 200,
      body: {
        ok: true,
        challenge,
        rpId: cleanHost,
        userHandle,
        excludeCredentials: activeExisting.map((c) => ({
          id: c.credentialId,
          type: 'public-key',
          transports: ['internal'],
        })),
      },
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. WEBAUTHN REGISTRATION VERIFY (/api/webauthn/register/verify)
  // ═══════════════════════════════════════════════════════════════════════════
  if (pathname === '/api/webauthn/register/verify' && method === 'POST') {
    if (!supabaseUrl || !serviceKey) {
      return { status: 503, body: { ok: false, errorAr: 'بوابة التحقق السحابية غير مهيأة.' } };
    }
    const email = String(body?.email || '').trim().toLowerCase();
    const challenge = String(body?.challenge || '').trim();
    const credentialId = String(body?.credentialId || '').trim();
    const clientDataJSONB64 = String(body?.clientDataJSON || '').trim();
    const authenticatorDataB64 = String(body?.authenticatorData || '').trim();
    const publicKeySpki = String(body?.publicKeySpki || '').trim();
    const publicKeyAlg = Number(body?.publicKeyAlg ?? -7);
    const deviceName = String(body?.deviceName || 'مستشعر بيومتري معتمد');
    const fullName = String(body?.fullName || email);
    const companyId = String(body?.companyId || 'SAF');
    const userId = String(body?.userId || email);
    const biometricType = String(body?.biometricType || 'Touch ID (بصمة إصبع)');
    const authenticatorType = String(body?.authenticatorType || 'generic-biometric');

    if (!waIsAllowedEmployeeEmail(email, hashes)) {
      return {
        status: 403,
        body: { ok: false, errorAr: 'رفض أمني: التسجيل البيومتري مقتصر على موظفي المجموعة المعتمدين (@kas.sa).' },
      };
    }

    if (!email || !challenge || !credentialId || !clientDataJSONB64 || !authenticatorDataB64 || !publicKeySpki) {
      return { status: 400, body: { ok: false, errorAr: 'بيانات تسجيل البصمة غير مكتملة.' } };
    }

    // Consume single-use challenge from KV
    const challengeKey = `wa:reg:${email}:${challenge}`;
    const storedRaw = kv ? await kv.get(challengeKey) : null;
    if (kv) await kv.delete(challengeKey);
    if (!storedRaw) {
      await waWriteAuditLog(supabaseUrl, serviceKey, {
        companyId,
        email,
        action: 'enroll_rejected',
        credentialId,
        deviceName,
        reason: 'challenge_missing_or_expired',
        ip: clientIp,
        colo: edgeColo,
      });
      return {
        status: 400,
        body: { ok: false, errorAr: 'انتهت صلاحية تحدي التسجيل التشفيري أو تم استخدامه مسبقاً.' },
      };
    }

    const stored = JSON.parse(storedRaw);

    // Verify clientDataJSON
    let clientData;
    try {
      clientData = JSON.parse(new TextDecoder().decode(waB64UrlToBytes(clientDataJSONB64)));
    } catch {
      return { status: 400, body: { ok: false, errorAr: 'تعذر قراءة clientDataJSON.' } };
    }
    if (
      clientData?.type !== 'webauthn.create' ||
      clientData?.challenge !== stored.challenge ||
      clientData?.origin !== stored.origin
    ) {
      return {
        status: 403,
        body: { ok: false, errorAr: 'رفض أمني: فشل التحقق من challenge أو origin أثناء التسجيل.' },
      };
    }

    // Verify authenticatorData (rpIdHash + UP + UV=1) — mandatory on all FIDO2 registrations
    const authDataBytes = waB64UrlToBytes(authenticatorDataB64);
    if (authDataBytes.byteLength < 37) {
      return { status: 403, body: { ok: false, errorAr: 'بيانات المصادق العتادي غير مكتملة.' } };
    }
    const expectedRpHash = await waSha256Bytes(stored.rpId);
    if (!waConstantTimeEqual(authDataBytes.slice(0, 32), expectedRpHash)) {
      return { status: 403, body: { ok: false, errorAr: 'رفض أمني: rpIdHash غير مطابق.' } };
    }
    const flags = authDataBytes[32];
    if ((flags & 0x01) === 0 || (flags & 0x04) === 0) {
      return {
        status: 403,
        body: { ok: false, errorAr: 'رفض أمني: لم يتحقق المستشعر من البصمة الحيوية فعلياً (UV=0).' },
      };
    }
    const signCount = waExtractSignCount(authDataBytes);

    // Validate SPKI public key by importing it into WebCrypto
    try {
      const spkiBytes = waB64UrlToBytes(publicKeySpki);
      if (publicKeyAlg === -257) {
        await crypto.subtle.importKey('spki', spkiBytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
      } else {
        await crypto.subtle.importKey('spki', spkiBytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      }
    } catch {
      return { status: 400, body: { ok: false, errorAr: 'المفتاح العام (SPKI) للبصمة غير صالح.' } };
    }

    const recordId = `bio-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    const rowPayload = {
      id: recordId,
      company_id: companyId,
      user_id: userId,
      email,
      credential_id: credentialId,
      public_key: JSON.stringify({
        publicKeySpki,
        publicKeyAlg,
        userHandleB64Url: stored.userHandle,
        signCount,
        rpId: stored.rpId,
        fullName,
        authenticatorType,
        biometricType,
        status: 'نشط',
      }),
      device_name: deviceName,
      sign_count: signCount,
      public_key_alg: publicKeyAlg,
      user_handle: stored.userHandle,
      rp_id: stored.rpId,
      biometric_type: biometricType,
      authenticator_type: authenticatorType,
      status: 'نشط',
      last_used_at: nowIso,
      created_at: nowIso,
    };

    const insertResp = await fetch(`${supabaseUrl}/rest/v1/user_biometrics`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify(rowPayload),
    });

    if (!insertResp.ok) {
      const errText = await insertResp.text().catch(() => '');
      return {
        status: 502,
        body: { ok: false, errorAr: 'تعذر حفظ مفتاح البصمة في قاعدة البيانات السحابية.', detail: errText.slice(0, 160) },
      };
    }

    await waWriteAuditLog(supabaseUrl, serviceKey, {
      companyId,
      email,
      action: 'enroll',
      credentialId,
      deviceName,
      reason: 'server_verified_fido2_enrollment',
      ip: clientIp,
      colo: edgeColo,
    });

    return {
      status: 200,
      body: {
        ok: true,
        credential: {
          id: recordId,
          credentialId,
          email,
          fullName,
          companyId,
          deviceName,
          biometricType,
          authenticatorType,
          publicKeySpki,
          publicKeyAlg,
          userHandleB64Url: stored.userHandle,
          signCount,
          rpId: stored.rpId,
          status: 'نشط',
          enrolledAt: nowIso,
          lastUsedAt: nowIso,
        },
      },
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. WEBAUTHN LOGIN OPTIONS (/api/webauthn/login/options)
  // ═══════════════════════════════════════════════════════════════════════════
  if (pathname === '/api/webauthn/login/options' && method === 'POST') {
    if (!supabaseUrl || !serviceKey) {
      return { status: 503, body: { ok: false, errorAr: 'بوابة التحقق السحابية غير مهيأة.' } };
    }
    const email = String(body?.email || '').trim().toLowerCase();
    if (!waIsAllowedEmployeeEmail(email, hashes)) {
      return {
        status: 403,
        body: { ok: false, errorAr: 'رفض أمني: الدخول بالبصمة متاح حصرياً لحسابات الموظفين المخوّلين (@kas.sa).' },
      };
    }

    const rlEmail = await waCheckRateLimit(kv, `rl:wa_login:${email}`, 15, 600);
    const rlIp = await waCheckRateLimit(kv, `rl:wa_login_ip:${clientIp}`, 40, 600);
    if (!rlEmail.allowed || !rlIp.allowed) {
      return { status: 429, body: { ok: false, errorAr: 'تم تجاوز عدد محاولات الدخول بالبصمة. حاول لاحقاً.' } };
    }

    const creds = (await waSupabaseFetchCredentialsByEmail(supabaseUrl, serviceKey, email)).filter(
      (c) => c.status === 'نشط' && !c.revokedAt && (!c.rpId || c.rpId === cleanHost)
    );

    if (creds.length === 0) {
      return {
        status: 404,
        body: {
          ok: false,
          notEnrolled: true,
          errorAr: `لا توجد بصمة رقمية مسجلة في السحابة لحساب (${email}) بعد. يرجى توثيق الهوية بكلمة المرور لربط بصمتك.`,
        },
      };
    }

    const challengeBytes = new Uint8Array(32);
    crypto.getRandomValues(challengeBytes);
    const challenge = waBytesToB64Url(challengeBytes);
    const challengeKey = `wa:login:${email}:${challenge}`;

    if (kv) {
      await kv.put(
        challengeKey,
        JSON.stringify({
          email,
          challenge,
          rpId: cleanHost,
          origin: cleanOrigin,
          allowedCredentialIds: creds.map((c) => c.credentialId),
          createdAt: Date.now(),
        }),
        { expirationTtl: 120 }
      );
    }

    return {
      status: 200,
      body: {
        ok: true,
        challenge,
        rpId: cleanHost,
        count: creds.length,
        deviceName: creds[0]?.deviceName || 'مستشعر بيومتري معتمد',
        allowCredentials: creds.map((c) => ({
          id: c.credentialId,
          type: 'public-key',
          transports: ['internal'],
        })),
      },
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. WEBAUTHN LOGIN VERIFY (/api/webauthn/login/verify)
  // ═══════════════════════════════════════════════════════════════════════════
  if (pathname === '/api/webauthn/login/verify' && method === 'POST') {
    if (!supabaseUrl || !serviceKey) {
      return { status: 503, body: { ok: false, errorAr: 'بوابة التحقق السحابية غير مهيأة.' } };
    }
    const email = String(body?.email || '').trim().toLowerCase();
    const challenge = String(body?.challenge || '').trim();
    const credentialId = String(body?.credentialId || '').trim();
    const clientDataJSONB64 = String(body?.clientDataJSON || '').trim();
    const authenticatorDataB64 = String(body?.authenticatorData || '').trim();
    const signatureB64 = String(body?.signature || '').trim();
    const userHandleB64 = String(body?.userHandle || '').trim();

    if (!email || !challenge || !credentialId || !clientDataJSONB64 || !authenticatorDataB64 || !signatureB64) {
      return { status: 400, body: { ok: false, errorAr: 'بيانات التحقق البيومتري غير مكتملة.' } };
    }

    // Consume & delete single-use challenge immediately
    const challengeKey = `wa:login:${email}:${challenge}`;
    const storedRaw = kv ? await kv.get(challengeKey) : null;
    if (kv) await kv.delete(challengeKey);
    if (!storedRaw) {
      await waWriteAuditLog(supabaseUrl, serviceKey, {
        email,
        action: 'login_rejected',
        credentialId,
        reason: 'challenge_missing_or_replayed',
        ip: clientIp,
        colo: edgeColo,
      });
      return {
        status: 403,
        body: { ok: false, tamperedOrMismatch: true, errorAr: 'رفض أمني: انتهت صلاحية التحدي أو تم استخدامه مسبقاً (Replay Guard).' },
      };
    }

    const stored = JSON.parse(storedRaw);
    const cred = await waSupabaseFetchCredentialById(supabaseUrl, serviceKey, credentialId);
    if (!cred) {
      await waWriteAuditLog(supabaseUrl, serviceKey, {
        email,
        action: 'login_rejected',
        credentialId,
        reason: 'credential_not_found',
        ip: clientIp,
        colo: edgeColo,
      });
      return {
        status: 403,
        body: { ok: false, tamperedOrMismatch: true, errorAr: 'رفض أمني: مفتاح البصمة غير مسجل في السحابة.' },
      };
    }

    // Check cross-employee ownership
    if (cred.email !== email) {
      await waWriteAuditLog(supabaseUrl, serviceKey, {
        companyId: cred.companyId,
        email,
        action: 'login_rejected',
        credentialId,
        deviceName: cred.deviceName,
        reason: `cross_employee_mismatch:owner=${cred.email}`,
        ip: clientIp,
        colo: edgeColo,
      });
      return {
        status: 403,
        body: {
          ok: false,
          tamperedOrMismatch: true,
          errorAr: `رفض أمني صارم: البصمة الممسوحة تخص موظفاً آخر (${cred.fullName}) ولا تطابق بصمة الموظف المخوّل (${email})!`,
        },
      };
    }

    // Check revocation / active status
    if (cred.status !== 'نشط' || cred.revokedAt) {
      await waWriteAuditLog(supabaseUrl, serviceKey, {
        companyId: cred.companyId,
        email,
        action: 'login_rejected',
        credentialId,
        deviceName: cred.deviceName,
        reason: 'credential_revoked',
        ip: clientIp,
        colo: edgeColo,
      });
      return {
        status: 403,
        body: { ok: false, tamperedOrMismatch: true, errorAr: 'رفض أمني: تم إلغاء أو تعطيل هذه البصمة من قبل الإدارة.' },
      };
    }

    // Verify userHandle if returned by authenticator
    if (userHandleB64) {
      const expectedHandleB64 = cred.userHandleB64Url || (await waComputeUserHandleB64Url(email));
      if (!waConstantTimeEqual(waB64UrlToBytes(userHandleB64), waB64UrlToBytes(expectedHandleB64))) {
        await waWriteAuditLog(supabaseUrl, serviceKey, {
          companyId: cred.companyId,
          email,
          action: 'login_rejected',
          credentialId,
          reason: 'user_handle_mismatch',
          ip: clientIp,
          colo: edgeColo,
        });
        return {
          status: 403,
          body: { ok: false, tamperedOrMismatch: true, errorAr: 'رفض أمني: الهوية المشفرة داخل الشريحة (userHandle) لا تطابق صاحب الحساب.' },
        };
      }
    }

    // Verify clientDataJSON
    const clientDataBytes = waB64UrlToBytes(clientDataJSONB64);
    let clientData;
    try {
      clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
    } catch {
      return { status: 403, body: { ok: false, tamperedOrMismatch: true, errorAr: 'تعذر تحليل clientDataJSON.' } };
    }
    if (
      clientData?.type !== 'webauthn.get' ||
      clientData?.challenge !== stored.challenge ||
      clientData?.origin !== stored.origin
    ) {
      await waWriteAuditLog(supabaseUrl, serviceKey, {
        companyId: cred.companyId,
        email,
        action: 'login_rejected',
        credentialId,
        reason: 'client_data_mismatch',
        ip: clientIp,
        colo: edgeColo,
      });
      return {
        status: 403,
        body: { ok: false, tamperedOrMismatch: true, errorAr: 'رفض أمني: عدم تطابق challenge أو origin.' },
      };
    }

    // Verify authenticatorData (rpIdHash + UP + UV=1)
    const authDataBytes = waB64UrlToBytes(authenticatorDataB64);
    if (authDataBytes.byteLength < 37) {
      return { status: 403, body: { ok: false, tamperedOrMismatch: true, errorAr: 'authenticatorData غير مكتملة.' } };
    }
    const expectedRpHash = await waSha256Bytes(stored.rpId);
    if (!waConstantTimeEqual(authDataBytes.slice(0, 32), expectedRpHash)) {
      return { status: 403, body: { ok: false, tamperedOrMismatch: true, errorAr: 'رفض أمني: rpIdHash غير مطابق.' } };
    }
    const flags = authDataBytes[32];
    if ((flags & 0x01) === 0 || (flags & 0x04) === 0) {
      await waWriteAuditLog(supabaseUrl, serviceKey, {
        companyId: cred.companyId,
        email,
        action: 'login_rejected',
        credentialId,
        reason: 'uv_flag_not_set',
        ip: clientIp,
        colo: edgeColo,
      });
      return {
        status: 403,
        body: { ok: false, tamperedOrMismatch: true, errorAr: 'رفض أمني: لم يؤكد المستشعر التحقق الحيوي الفعلي (UV=0).' },
      };
    }

    // Cryptographic signature verification via WebCrypto
    if (!cred.publicKeySpki) {
      return { status: 403, body: { ok: false, tamperedOrMismatch: true, errorAr: 'المفتاح العام للموظف غير مكتمل؛ يرجى إعادة ربط البصمة.' } };
    }
    try {
      const clientDataHash = await waSha256Bytes(clientDataBytes);
      const signedPayload = new Uint8Array(authDataBytes.byteLength + clientDataHash.byteLength);
      signedPayload.set(authDataBytes, 0);
      signedPayload.set(clientDataHash, authDataBytes.byteLength);

      const spkiBytes = waB64UrlToBytes(cred.publicKeySpki);
      const sigBytes = waB64UrlToBytes(signatureB64);
      let sigValid = false;

      if (cred.publicKeyAlg === -257) {
        const rsaKey = await crypto.subtle.importKey(
          'spki',
          spkiBytes,
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify']
        );
        sigValid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', rsaKey, sigBytes, signedPayload);
      } else {
        const ecKey = await crypto.subtle.importKey(
          'spki',
          spkiBytes,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify']
        );
        const rawP1363 = waDerEcdsaToP1363(sigBytes, 32);
        sigValid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, ecKey, rawP1363, signedPayload);
      }

      if (!sigValid) {
        await waWriteAuditLog(supabaseUrl, serviceKey, {
          companyId: cred.companyId,
          email,
          action: 'login_rejected',
          credentialId,
          deviceName: cred.deviceName,
          reason: 'invalid_cryptographic_signature',
          ip: clientIp,
          colo: edgeColo,
        });
        return {
          status: 403,
          body: { ok: false, tamperedOrMismatch: true, errorAr: 'رفض أمني حاسم: التوقيع التشفيري للبصمة غير مطابق للمفتاح العام للموظف المخوّل!' },
        };
      }
    } catch {
      return { status: 403, body: { ok: false, tamperedOrMismatch: true, errorAr: 'فشل التحقق التشفيري من توقيع البصمة.' } };
    }

    // Monotonic signCount anti-cloning guard
    const newSignCount = waExtractSignCount(authDataBytes);
    if (cred.signCount > 0 && newSignCount > 0 && newSignCount <= cred.signCount) {
      await waWriteAuditLog(supabaseUrl, serviceKey, {
        companyId: cred.companyId,
        email,
        action: 'login_rejected',
        credentialId,
        deviceName: cred.deviceName,
        reason: `cloned_sign_count:prev=${cred.signCount},new=${newSignCount}`,
        ip: clientIp,
        colo: edgeColo,
      });
      return {
        status: 403,
        body: { ok: false, tamperedOrMismatch: true, errorAr: 'رفض أمني: تم رصد شذوذ في عداد التوقيع العتادي (احتمال مفتاح مستنسخ).' },
      };
    }

    // Update sign_count & last_used_at in Supabase
    const nowIso = new Date().toISOString();
    await fetch(`${supabaseUrl}/rest/v1/user_biometrics?id=eq.${encodeURIComponent(cred.id)}`, {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        sign_count: newSignCount || cred.signCount,
        last_used_at: nowIso,
      }),
    }).catch(() => {});

    await waWriteAuditLog(supabaseUrl, serviceKey, {
      companyId: cred.companyId,
      email,
      action: 'login_success',
      credentialId,
      deviceName: cred.deviceName,
      reason: 'server_verified_fido2_uv1',
      ip: clientIp,
      colo: edgeColo,
    });

    const supabaseOtpHash = await waIssueSupabaseMagicOtpHash(supabaseUrl, serviceKey, email);

    return {
      status: 200,
      body: {
        ok: true,
        verified: true,
        email,
        credentialId,
        fullName: cred.fullName,
        deviceName: cred.deviceName,
        authenticatorType: cred.authenticatorType,
        supabaseOtpHash,
      },
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. SERVER-SIDE BIOMETRIC REVOCATION (/api/webauthn/revoke)
  // ═══════════════════════════════════════════════════════════════════════════
  if (pathname === '/api/webauthn/revoke' && method === 'POST') {
    if (!supabaseUrl || !serviceKey) {
      return { status: 503, body: { ok: false, errorAr: 'بوابة التحقق السحابية غير مهيأة.' } };
    }
    const recordId = String(body?.recordId || '').trim();
    const credentialId = String(body?.credentialId || '').trim();
    const targetEmail = String(body?.email || '').trim().toLowerCase();
    const reason = String(body?.reason || 'revoked_by_iam_admin').trim();

    if (!recordId && !credentialId) {
      return { status: 400, body: { ok: false, errorAr: 'يرجى تحديد معرّف البصمة المطلوب إلغاؤها.' } };
    }

    const jwtEmail = await waVerifyBearerEmail(supabaseUrl, serviceKey, authHeader);
    const actorEmail = jwtEmail || String(body?.actorEmail || '').trim().toLowerCase();
    const isJwtAdmin = Boolean(jwtEmail && WA_IAM_ADMINS.includes(jwtEmail));
    const isJwtSelf = Boolean(jwtEmail && (!targetEmail || jwtEmail === targetEmail));

    // Also allow IAM admin with valid verified password if session JWT is absent
    let passwordAuthOk = false;
    if (!isJwtAdmin && body?.adminPassword && actorEmail && WA_IAM_ADMINS.includes(actorEmail) && typeof verifyPasswordFn === 'function') {
      passwordAuthOk = await verifyPasswordFn(hashes || {}, actorEmail, String(body.adminPassword));
    }

    const isAdmin = isJwtAdmin || passwordAuthOk;
    if (!isAdmin && !isJwtSelf) {
      return {
        status: 403,
        body: { ok: false, errorAr: 'رفض أمني: إلغاء البصمة من الخادم يتطلب جلسة موثقة لصاحب الحساب أو مسؤول IAM.' },
      };
    }

    // Strict ownership enforcement (IDOR guard): non-admin callers can only revoke their own credentials
    const effectiveOwnerEmail = isAdmin ? targetEmail : jwtEmail;
    if (!isAdmin) {
      const ownCredentials = await waSupabaseFetchCredentialsByEmail(supabaseUrl, serviceKey, jwtEmail);
      const ownsTarget = ownCredentials.some(
        (c) =>
          (recordId && c.id === recordId) ||
          (credentialId && c.credentialId === credentialId)
      );
      if (!ownsTarget) {
        return {
          status: 403,
          body: { ok: false, errorAr: 'رفض أمني (IDOR): لا تملك صلاحية إلغاء بصمة موظف آخر.' },
        };
      }
    }

    const baseFilter = recordId
      ? `id=eq.${encodeURIComponent(recordId)}`
      : `credential_id=eq.${encodeURIComponent(credentialId)}`;
    const filter = effectiveOwnerEmail
      ? `${baseFilter}&email=eq.${encodeURIComponent(effectiveOwnerEmail)}`
      : baseFilter;

    const patchResp = await fetch(`${supabaseUrl}/rest/v1/user_biometrics?${filter}`, {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        status: 'معطل',
        revoked_at: new Date().toISOString(),
        revoked_by: actorEmail || 'iam_admin',
      }),
    });

    if (!patchResp.ok) {
      return { status: 502, body: { ok: false, errorAr: 'تعذر إلغاء البصمة على الخادم.' } };
    }

    await waWriteAuditLog(supabaseUrl, serviceKey, {
      email: targetEmail || actorEmail,
      action: 'revoke',
      credentialId: credentialId || recordId,
      reason,
      ip: clientIp,
      colo: edgeColo,
      actorEmail: actorEmail || 'iam_admin',
    });

    return { status: 200, body: { ok: true, revoked: true } };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 7. BIOMETRIC AUDIT LOG READER (/api/webauthn/audit)
  // ═══════════════════════════════════════════════════════════════════════════
  if (pathname === '/api/webauthn/audit' && method === 'GET') {
    if (!supabaseUrl || !serviceKey) {
      return { status: 200, body: { ok: true, logs: [] } };
    }
    const jwtEmail = await waVerifyBearerEmail(supabaseUrl, serviceKey, authHeader);
    if (!jwtEmail) {
      return { status: 401, body: { ok: false, errorAr: 'يرجى تسجيل الدخول لعرض سجل تدقيق البصمة.' } };
    }

    const isAdmin = WA_IAM_ADMINS.includes(jwtEmail);
    const filter = isAdmin ? '' : `&email=eq.${encodeURIComponent(jwtEmail)}`;
    const resp = await fetch(
      `${supabaseUrl}/rest/v1/biometric_audit_log?select=*${filter}&order=created_at.desc&limit=50`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      }
    );
    const logs = resp.ok ? await resp.json().catch(() => []) : [];
    return { status: 200, body: { ok: true, logs: Array.isArray(logs) ? logs : [] } };
  }

  return { status: 404, body: { ok: false, error: 'not_found' } };
}

/**
 * KAS Supabase Session Bridge (server-side only)
 * ------------------------------------------------
 * Employees sign in with their issued strong password, which the ERP verifies
 * against the salted digest table in `src/config/kasEmployeePasswordHashes.ts`.
 * That check alone never creates a Supabase Auth session, so every database call
 * ran as `anon` and RLS-protected tables (e.g. all `wms_*` inventory tables)
 * silently rejected writes.
 *
 * This bridge re-verifies the password SERVER-SIDE against the same digest table,
 * then provisions/aligns the matching Supabase Auth user (service_role Admin API)
 * so the browser can call `supabase.auth.signInWithPassword()` and obtain a real
 * JWT. No secret ever reaches the browser.
 *
 * Runtime-agnostic: uses only `fetch` + WebCrypto (`crypto.subtle`), so it runs in
 * Node 18+ (Vite dev middleware) and Cloudflare Workers (inlined by the deployer).
 */

const KAS_PASSWORD_DOMAIN_SALT = 'KAS-ERP-STRONG-AUTH-2026-V2';
const KAS_PBKDF2_SALT_PREFIX = 'KAS-PBKDF2-V1|';
const KAS_PBKDF2_ITERATIONS = 100000;
const KAS_PASSWORD_STRETCH_ROUNDS = 256;
const KAS_BRIDGE_EXCLUDED_EMAILS = [
  'o.saeed.hospitality@kas.sa',
  'o.saeed.hospitality@kas-erp.com',
  'mustafa.marketing@kas.sa',
];
const KAS_BRIDGE_LEGACY_SALT_EMAIL = { 'hani@kas.sa': 'h.alsalim@kas.sa' };

export function resolveKasBridgeEmployeeMeta(email, employeeMetaMap = {}) {
  const clean = String(email || '').trim().toLowerCase();
  const explicit = employeeMetaMap && employeeMetaMap[clean];
  if (explicit && explicit.company_id) {
    return {
      company_id: explicit.company_id,
      department_id: explicit.department_id || 'executive',
      role: explicit.role || 'موظف معتمد',
    };
  }

  if (
    [
      'khalid@kas.sa',
      'h.alsalim@kas.sa',
      'hani@kas.sa',
      'n.alshetwi@kas.sa',
      'm.alqahtani@kas.sa',
      'm.alshammari@kas.sa',
      'a.salif.dev@kas.sa',
    ].includes(clean)
  ) {
    return { company_id: 'all', department_id: 'executive', role: 'الإدارة التنفيذية العليا' };
  }
  if (clean === 'hr@kas.sa' || clean === 'a.alanazi@kas.sa' || clean.includes('hr@kas.sa')) {
    return { company_id: 'all', department_id: 'hr', role: 'مديرة الموارد البشرية' };
  }
  if (clean.endsWith('.marketing@kas.sa')) {
    return { company_id: 'all', department_id: 'crm', role: 'التسويق وإدارة العملاء' };
  }
  if (clean.endsWith('.followup@kas.sa')) {
    return { company_id: 'all', department_id: 'ats', role: 'المتابعة الخارجية' };
  }
  if (clean.endsWith('.trade@kas.sa')) {
    return { company_id: 'KAS', department_id: 'tenders', role: 'شركة كاس للتجارة والمنافسات' };
  }
  if (clean.endsWith('.showroom@kas.sa') || clean.endsWith('.imal@kas.sa')) {
    return { company_id: 'KAS', department_id: 'crm', role: 'المعرض والأميال — كاس' };
  }
  if (clean.endsWith('.yaqoot@kas.sa')) {
    return { company_id: 'YAQ', department_id: 'rental', role: 'شركة ياقوت نجد' };
  }
  if (clean.endsWith('.topaz@kas.sa')) {
    return { company_id: 'TOP', department_id: 'recruitment', role: 'شركة توباز للاستقدام' };
  }
  if (
    clean.endsWith('.housing@kas.sa') ||
    clean.endsWith('.daralrowad@kas.sa') ||
    clean.endsWith('.driver@kas.sa')
  ) {
    return { company_id: 'DAR', department_id: 'shelter', role: 'دار الرواد للإيواء والتسكين' };
  }
  if (clean.endsWith('.acc@kas.sa')) {
    return { company_id: 'all', department_id: 'finance', role: 'الإدارة المالية والمحاسبة' };
  }
  return { company_id: 'SAF', department_id: 'recruitment', role: 'شركة السفير الماسي للاستقدام' };
}

function kasBridgeHex(buf) {
  const bytes = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

async function kasBridgeSha256Hex(text) {
  return kasBridgeHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

async function kasBridgeLegacyDigest(email, password) {
  let digest = await kasBridgeSha256Hex(`${KAS_PASSWORD_DOMAIN_SALT}|${email}|${password}`);
  for (let i = 1; i < KAS_PASSWORD_STRETCH_ROUNDS; i += 1) {
    digest = await kasBridgeSha256Hex(`${digest}|${email}`);
  }
  return digest;
}

async function kasBridgePbkdf2Digest(email, password) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`${KAS_PBKDF2_SALT_PREFIX}${email}`), iterations: KAS_PBKDF2_ITERATIONS },
    key,
    256
  );
  return `pbkdf2:${kasBridgeHex(bits)}`;
}

function kasBridgeTimingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function kasBridgeHexToBytes(hex) {
  const clean = String(hex || '').trim();
  if (!clean || clean.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function kasBridgeDeriveHrVaultKey(serviceKey) {
  const rawHash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${serviceKey}|KAS-HR-CRED-VAULT-AESGCM-V1`)
  );
  return crypto.subtle.importKey('raw', rawHash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function kasBridgeEncryptHrVaultSecret(serviceKey, plainPassword) {
  if (!serviceKey || !plainPassword) return null;
  try {
    const key = await kasBridgeDeriveHrVaultKey(serviceKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(String(plainPassword))
    );
    return `enc_v1:${kasBridgeHex(iv)}:${kasBridgeHex(cipherBuf)}`;
  } catch {
    return null;
  }
}

async function kasBridgeDecryptHrVaultSecret(serviceKey, cipherPayload) {
  if (!serviceKey || typeof cipherPayload !== 'string' || !cipherPayload.startsWith('enc_v1:')) {
    return null;
  }
  try {
    const parts = cipherPayload.split(':');
    if (parts.length !== 3) return null;
    const iv = kasBridgeHexToBytes(parts[1]);
    const data = kasBridgeHexToBytes(parts[2]);
    if (iv.length !== 12 || data.length === 0) return null;
    const key = await kasBridgeDeriveHrVaultKey(serviceKey);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}

async function kasBridgeVerifyPassword(hashes, email, password) {
  const expected = hashes[email];
  if (!expected) return false;
  const legacySalt = KAS_BRIDGE_LEGACY_SALT_EMAIL[email];
  const check = async (saltEmail) => {
    const actual = expected.startsWith('pbkdf2:')
      ? await kasBridgePbkdf2Digest(saltEmail, password)
      : await kasBridgeLegacyDigest(saltEmail, password);
    return kasBridgeTimingSafeEqual(actual, expected);
  };
  if (await check(email)) return true;
  return legacySalt ? check(legacySalt) : false;
}

async function kasBridgeFindAuthUser(supabaseUrl, serviceKey, email) {
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  for (let page = 1; page <= 20; page += 1) {
    const resp = await fetch(`${supabaseUrl}/auth/v1/admin/users?page=${page}&per_page=200`, { headers });
    if (!resp.ok) throw new Error(`Auth admin list HTTP ${resp.status}`);
    const body = await resp.json();
    const users = Array.isArray(body?.users) ? body.users : [];
    const match = users.find((u) => String(u?.email || '').toLowerCase() === email);
    if (match) return match;
    if (users.length < 200) return null;
  }
  return null;
}

async function kasBridgeFindAuthUserByLinkedGoogle(supabaseUrl, serviceKey, googleEmail) {
  const cleanG = String(googleEmail || '').trim().toLowerCase();
  if (!cleanG) return null;
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  for (let page = 1; page <= 20; page += 1) {
    const resp = await fetch(`${supabaseUrl}/auth/v1/admin/users?page=${page}&per_page=200`, { headers });
    if (!resp.ok) return null;
    const body = await resp.json();
    const users = Array.isArray(body?.users) ? body.users : [];
    const match = users.find(
      (u) => String(u?.app_metadata?.linked_google_email || '').trim().toLowerCase() === cleanG
    );
    if (match) return match;
    if (users.length < 200) return null;
  }
  return null;
}

function kasBridgeB64UrlToBytes(b64url) {
  const padLen = (4 - (b64url.length % 4)) % 4;
  const b64 = (b64url + '='.repeat(padLen)).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function kasBridgeVerifyFirebaseIdToken(idToken, expectedProjectId) {
  if (typeof idToken !== 'string' || !expectedProjectId) return null;
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(kasBridgeB64UrlToBytes(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(kasBridgeB64UrlToBytes(parts[1])));
    if (header?.alg !== 'RS256' || !header?.kid) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIss = `https://securetoken.google.com/${expectedProjectId}`;
    if (
      payload?.iss !== expectedIss ||
      payload?.aud !== expectedProjectId ||
      typeof payload?.sub !== 'string' ||
      !payload.sub ||
      typeof payload?.exp !== 'number' ||
      payload.exp <= nowSec - 30 ||
      !payload?.email ||
      payload?.email_verified !== true
    ) {
      return null;
    }

    const jwksResp = await fetch(
      'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
    );
    if (!jwksResp.ok) return null;
    const jwks = await jwksResp.json().catch(() => null);
    const jwk = Array.isArray(jwks?.keys) ? jwks.keys.find((k) => k?.kid === header.kid) : null;
    if (!jwk) return null;

    const pubKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const signedBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sigBytes = kasBridgeB64UrlToBytes(parts[2]);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pubKey, sigBytes, signedBytes);
    if (!valid) return null;

    return {
      email: String(payload.email).trim().toLowerCase(),
      uid: payload.sub,
    };
  } catch {
    return null;
  }
}

async function kasBridgeIssueMagicOtpHash(supabaseUrl, serviceKey, email) {
  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'magiclink', email }),
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    return data?.hashed_token || data?.properties?.hashed_token || null;
  } catch {
    return null;
  }
}

async function kasBridgeFindAllowedEmailRow(supabaseUrl, serviceKey, email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !clean.includes('@')) return null;
  try {
    const resp = await fetch(
      `${supabaseUrl}/rest/v1/kas_allowed_emails?email=ilike.${encodeURIComponent(clean)}&is_active=eq.true&is_excluded=eq.false&select=id,email,username,full_name_ar,full_name_en,job_title_ar,company_id,department_id,default_tab,default_tab_title&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      }
    );
    if (!resp.ok) return null;
    const rows = await resp.json().catch(() => []);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}

async function kasBridgeUpsertAllowedEmailRow(supabaseUrl, serviceKey, adminHeaders, basePayload) {
  const cleanEmail = String(basePayload.email || '').trim().toLowerCase();
  if (!cleanEmail) return false;
  const existingByEmail = await kasBridgeFindAllowedEmailRow(supabaseUrl, serviceKey, cleanEmail);
  let candidateId = String(existingByEmail?.id || basePayload.id || `EMP-${Date.now().toString().slice(-6)}`).trim();

  if (!existingByEmail?.id) {
    try {
      const idCheckResp = await fetch(
        `${supabaseUrl}/rest/v1/kas_allowed_emails?id=eq.${encodeURIComponent(candidateId)}&select=id,email&limit=1`,
        {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        }
      );
      if (idCheckResp.ok) {
        const idRows = await idCheckResp.json().catch(() => []);
        const conflictRow = Array.isArray(idRows) && idRows[0] ? idRows[0] : null;
        if (conflictRow && String(conflictRow.email || '').trim().toLowerCase() !== cleanEmail) {
          const safeUser = String(basePayload.username || cleanEmail.split('@')[0])
            .replace(/[^a-z0-9.-]/gi, '')
            .slice(0, 24);
          candidateId = `${candidateId}-${safeUser || Date.now().toString(36).slice(-4)}`;
        }
      }
    } catch {
      // ignore pre-check errors; fallback retry handles 409 below
    }
  }

  const doUpsert = (idToUse) =>
    fetch(`${supabaseUrl}/rest/v1/kas_allowed_emails?on_conflict=email`, {
      method: 'POST',
      headers: {
        ...adminHeaders,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify([{ ...basePayload, id: idToUse, email: cleanEmail }]),
    });

  try {
    let resp = await doUpsert(candidateId);
    if (resp.status === 409) {
      const fallbackId = `${candidateId}-${Date.now().toString(36).slice(-5)}`;
      resp = await doUpsert(fallbackId);
    }
    return resp.ok;
  } catch {
    return false;
  }
}

function kasBridgeEscapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function kasBridgeSendProvisionedCredentialsEmail({
  resendApiKey,
  resendFromEmail,
  corporateEmail,
  personalEmail,
  password,
  fullNameAr,
  jobTitleAr,
  departmentAr,
  companyNameAr,
  employeeCode,
  branch,
  portalUrl,
}) {
  const apiKey = String(resendApiKey || '').trim();
  if (!apiKey) {
    return { sent: false, deliveredTo: [], messageId: null, error: 'RESEND_API_KEY not configured' };
  }
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const cleanCorp = String(corporateEmail || '').trim().toLowerCase();
  const cleanPersonal = String(personalEmail || '').trim().toLowerCase();
  const targets = [];
  if (cleanPersonal && emailRe.test(cleanPersonal) && !KAS_BRIDGE_EXCLUDED_EMAILS.includes(cleanPersonal)) {
    targets.push(cleanPersonal);
  }
  if (
    cleanCorp &&
    emailRe.test(cleanCorp) &&
    !KAS_BRIDGE_EXCLUDED_EMAILS.includes(cleanCorp) &&
    !targets.includes(cleanCorp)
  ) {
    targets.push(cleanCorp);
  }
  if (targets.length === 0) {
    return { sent: false, deliveredTo: [], messageId: null, error: 'No valid recipient email' };
  }

  const loginUrl = String(portalUrl || 'https://kas-erp.com').trim() || 'https://kas-erp.com';
  const username = cleanCorp.split('@')[0] || employeeCode;
  const compLabel = String(companyNameAr || 'مجموعة خالد السليم القابضة').trim();
  const deptLabel = String(departmentAr || 'الإدارة العامة').trim();
  const roleLabel = String(jobTitleAr || 'موظف').trim();
  const branchLabel = String(branch || 'الفرع الرئيسي - الرياض').trim();
  const subject = `بيانات حسابك الوظيفي وكلمة المرور — ${fullNameAr} (${employeeCode}) | ${compLabel}`;

  const plainText = [
    `مرحباً ${fullNameAr}،`,
    `يسر إدارة الموارد البشرية الترحيب بانضمامك إلى ${compLabel}.`,
    'تم إنشاء بريدك وحسابك الوظيفي الرسمي على منظومة الـ ERP الموحدة، وفيما يلي بيانات الدخول الخاصة بك:',
    '',
    `البريد الوظيفي الرسمي للدخول: ${cleanCorp}`,
    `اسم المستخدم: ${username}`,
    `كلمة المرور المبدئية: ${password}`,
    `الرقم الوظيفي: ${employeeCode}`,
    `المسمى والإدارة: ${roleLabel} — ${deptLabel} (${branchLabel})`,
    `رابط الدخول المباشر للنظام: ${loginUrl}`,
    cleanPersonal && cleanPersonal !== cleanCorp
      ? `البريد الشخصي المربوط للإشعارات: ${cleanPersonal}`
      : '',
    '',
    'يرجى المحافظة على سرية بيانات الدخول وتحديث كلمة المرور من إعدادات ملفك الشخصي بعد تسجيل الدخول الأول.',
    'إدارة الموارد البشرية — مجموعة خالد السليم القابضة (HR@kas.sa)',
  ]
    .filter(Boolean)
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:24px;background-color:#f3f3f3;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#141414;">
  <div style="max-width:620px;margin:0 auto;background-color:#ffffff;border:1px solid #e0e0e0;border-radius:24px;overflow:hidden;">
    <div style="background-color:#141414;color:#ffffff;padding:24px 28px;">
      <div style="font-size:12px;color:#d4d4d4;margin-bottom:6px;">مجموعة خالد السليم القابضة — إدارة الموارد البشرية</div>
      <h1 style="margin:0;font-size:20px;font-weight:700;">ترحيب رسمي وبيانات البريد الوظيفي وكلمة المرور</h1>
    </div>
    <div style="padding:28px;">
      <p style="margin:0 0 12px;font-size:15px;line-height:1.7;">مرحباً <strong>${kasBridgeEscapeHtml(fullNameAr)}</strong>،</p>
      <p style="margin:0 0 20px;font-size:14px;color:#404040;line-height:1.7;">
        يسر إدارة الموارد البشرية الترحيب بانضمامك إلى <strong>${kasBridgeEscapeHtml(compLabel)}</strong> على مسمى
        <strong>${kasBridgeEscapeHtml(roleLabel)}</strong> ضمن <strong>${kasBridgeEscapeHtml(deptLabel)}</strong> (${kasBridgeEscapeHtml(branchLabel)}).
        تم إنشاء حسابك وبريدك الوظيفي الرسمي وتفعيله فوراً على المنظومة:
      </p>
      <div style="background-color:#f3f3f3;border:1px solid #e0e0e0;border-radius:16px;padding:18px 20px;margin-bottom:20px;">
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <tr>
            <td style="padding:7px 0;color:#707070;font-weight:600;">البريد الوظيفي للدخول:</td>
            <td dir="ltr" style="padding:7px 0;text-align:left;font-family:Consolas,monospace;font-weight:700;color:#141414;">${kasBridgeEscapeHtml(cleanCorp)}</td>
          </tr>
          <tr>
            <td style="padding:7px 0;color:#707070;font-weight:600;border-top:1px solid #e5e5e5;">اسم المستخدم:</td>
            <td dir="ltr" style="padding:7px 0;text-align:left;font-family:Consolas,monospace;font-weight:700;color:#141414;border-top:1px solid #e5e5e5;">${kasBridgeEscapeHtml(username)}</td>
          </tr>
          <tr>
            <td style="padding:7px 0;color:#707070;font-weight:600;border-top:1px solid #e5e5e5;">كلمة المرور المبدئية:</td>
            <td dir="ltr" style="padding:7px 0;text-align:left;font-family:Consolas,monospace;font-size:15px;font-weight:700;color:#141414;border-top:1px solid #e5e5e5;">${kasBridgeEscapeHtml(password)}</td>
          </tr>
          <tr>
            <td style="padding:7px 0;color:#707070;font-weight:600;border-top:1px solid #e5e5e5;">الرقم الوظيفي:</td>
            <td dir="ltr" style="padding:7px 0;text-align:left;font-family:Consolas,monospace;font-weight:700;color:#141414;border-top:1px solid #e5e5e5;">${kasBridgeEscapeHtml(employeeCode)}</td>
          </tr>
        </table>
      </div>
      <div style="text-align:center;margin:24px 0;">
        <a href="${kasBridgeEscapeHtml(loginUrl)}" style="display:inline-block;background-color:#141414;color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:999px;font-size:14px;font-weight:700;">
          الدخول المباشر إلى منظومة الـ ERP
        </a>
      </div>
      <p style="margin:16px 0 0;font-size:12px;color:#707070;line-height:1.6;">
        ملاحظة أمنية: يرجى الحفاظ على سرية كلمة المرور وتغييرها من إعدادات الحساب بعد تسجيل الدخول الأول.
      </p>
    </div>
    <div style="background-color:#fafafa;border-top:1px solid #efefef;padding:14px 28px;font-size:11px;color:#707070;">
      إدارة الموارد البشرية — مجموعة خالد السليم القابضة | HR@kas.sa | ${kasBridgeEscapeHtml(loginUrl)}
    </div>
  </div>
</body>
</html>`;

  const fromHeader = String(resendFromEmail || '').trim() || 'KAS Holding HR <HR@kas-erp.com>';
  const deliveredTo = [];
  let firstMessageId = null;
  let lastError = null;

  for (const recipient of targets) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromHeader,
          reply_to: ['HR@kas-erp.com', 'HR@kas.sa'],
          to: [recipient],
          subject,
          html,
          text: plainText,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.id) {
        deliveredTo.push(recipient);
        if (!firstMessageId) firstMessageId = String(data.id);
      } else {
        lastError = data?.message || `Resend HTTP ${resp.status}`;
      }
    } catch (err) {
      lastError = err?.message || 'Resend network failure';
    }
  }

  return {
    sent: deliveredTo.length > 0,
    deliveredTo,
    messageId: firstMessageId,
    error: deliveredTo.length > 0 ? null : lastError,
  };
}

async function kasBridgeSendRecoveryOrMagicLinkEmail({
  resendApiKey,
  resendFromEmail,
  corporateEmail,
  personalEmail,
  fullNameAr,
  actionLink,
  mode,
}) {
  const apiKey = String(resendApiKey || '').trim();
  if (!apiKey) {
    return { sent: false, deliveredTo: [], messageId: null, error: 'RESEND_API_KEY not configured' };
  }
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const cleanCorp = String(corporateEmail || '').trim().toLowerCase();
  const cleanPersonal = String(personalEmail || '').trim().toLowerCase();
  const targets = [];
  if (cleanPersonal && emailRe.test(cleanPersonal) && !KAS_BRIDGE_EXCLUDED_EMAILS.includes(cleanPersonal)) {
    targets.push(cleanPersonal);
  }
  if (
    cleanCorp &&
    emailRe.test(cleanCorp) &&
    !KAS_BRIDGE_EXCLUDED_EMAILS.includes(cleanCorp) &&
    !targets.includes(cleanCorp)
  ) {
    targets.push(cleanCorp);
  }
  if (targets.length === 0) {
    return { sent: false, deliveredTo: [], messageId: null, error: 'No valid recipient email' };
  }

  const isRecovery = mode === 'recovery';
  const displayName = String(fullNameAr || cleanCorp.split('@')[0] || 'الموظف الكريم').trim();
  const subject = isRecovery
    ? `إعادة تعيين كلمة المرور — ${displayName} | منظومة مجموعة خالد السليم (kas-erp.com)`
    : `رابط الدخول المباشر الموثق — ${displayName} | منظومة مجموعة خالد السليم (kas-erp.com)`;
  const headingAr = isRecovery
    ? 'استعادة وإعادة تعيين كلمة المرور لحسابك المؤسسي'
    : 'رابط الدخول المباشر الموثق إلى المنظومة';
  const introAr = isRecovery
    ? `تلقينا طلباً لإعادة تعيين كلمة المرور الخاصة بحسابك الوظيفي (${cleanCorp}) على منظومة مجموعة خالد السليم القابضة. اضغط على الزر أدناه لفتح الدومين الرسمي (kas-erp.com) وتعيين كلمة المرور الجديدة فوراً:`
    : `بناءً على طلبك، تم إصدار رابط دخول مباشر وموثق لحسابك الوظيفي (${cleanCorp}) على الدومين الرسمي لمنظومة مجموعة خالد السليم القابضة:`;
  const ctaLabel = isRecovery
    ? 'تعيين كلمة المرور الجديدة على kas-erp.com'
    : 'الدخول المباشر إلى المنظومة (kas-erp.com)';

  const domainMatch = String(resendFromEmail || '').match(/@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  const verifiedDomain = domainMatch ? domainMatch[1].toLowerCase() : 'kas-erp.com';
  const supportFromEmail = `support@${verifiedDomain}`;
  const fromHeader = `KAS Technical Support <${supportFromEmail}>`;

  const plainText = [
    `مرحباً ${displayName}،`,
    introAr,
    '',
    `الرابط الرسمي المباشر: ${actionLink}`,
    '',
    'ملاحظة أمنية: هذا الرابط مخصص للاستخدام مرة واحدة فقط ومرتبط بالدومين الرسمي https://kas-erp.com. إذا لم تطلب هذا الإجراء يمكنك تجاهل هذه الرسالة بأمان.',
    `الدعم الفني وأمن المعلومات — مجموعة خالد السليم القابضة | support@kas.sa | ${supportFromEmail}`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:24px;background-color:#f3f3f3;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#141414;">
  <div style="max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e0e0e0;border-radius:24px;overflow:hidden;">
    <div style="background-color:#141414;color:#ffffff;padding:22px 28px;">
      <div style="font-size:12px;color:#d4d4d4;margin-bottom:6px;">مجموعة خالد السليم القابضة — الدعم الفني وبوابة النفاذ الموحد</div>
      <h1 style="margin:0;font-size:19px;font-weight:700;">${kasBridgeEscapeHtml(headingAr)}</h1>
    </div>
    <div style="padding:28px;">
      <p style="margin:0 0 12px;font-size:15px;">مرحباً <strong>${kasBridgeEscapeHtml(displayName)}</strong>،</p>
      <p style="margin:0 0 22px;font-size:14px;color:#404040;line-height:1.75;">${kasBridgeEscapeHtml(introAr)}</p>
      <div style="text-align:center;margin:26px 0;">
        <a href="${kasBridgeEscapeHtml(actionLink)}" style="display:inline-block;background-color:#141414;color:#ffffff;text-decoration:none;padding:13px 30px;border-radius:999px;font-size:14px;font-weight:700;">
          ${kasBridgeEscapeHtml(ctaLabel)}
        </a>
      </div>
      <div style="background-color:#f3f3f3;border:1px solid #e0e0e0;border-radius:14px;padding:12px 14px;font-size:11px;color:#555555;word-break:break-all;" dir="ltr">
        ${kasBridgeEscapeHtml(actionLink)}
      </div>
      <p style="margin:18px 0 0;font-size:12px;color:#707070;line-height:1.6;">
        هذا الرابط يعمل لمرة واحدة فقط ويوجّهك مباشرة إلى الدومين الرسمي <strong>https://kas-erp.com</strong>. إذا لم تطلب هذا الإجراء يرجى تجاهل الرسالة.
      </p>
    </div>
    <div style="background-color:#fafafa;border-top:1px solid #efefef;padding:14px 28px;font-size:11px;color:#707070;">
      الدعم الفني وأمن المعلومات — مجموعة خالد السليم القابضة | support@kas.sa | ${kasBridgeEscapeHtml(supportFromEmail)}
    </div>
  </div>
</body>
</html>`;

  const deliveredTo = [];
  let firstMessageId = null;
  let lastError = null;

  for (const recipient of targets) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromHeader,
          reply_to: [supportFromEmail, 'support@kas.sa'],
          to: [recipient],
          subject,
          html,
          text: plainText,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.id) {
        deliveredTo.push(recipient);
        if (!firstMessageId) firstMessageId = String(data.id);
      } else {
        lastError = data?.message || `Resend HTTP ${resp.status}`;
      }
    } catch (err) {
      lastError = err?.message || 'Resend network failure';
    }
  }

  return {
    sent: deliveredTo.length > 0,
    deliveredTo,
    messageId: firstMessageId,
    error: deliveredTo.length > 0 ? null : lastError,
  };
}

function kasBridgeCanCallerProvisionHr(verifiedUser) {
  if (!verifiedUser?.id) return { allowed: false, scopeCompany: null };
  const callerEmail = String(verifiedUser.email || '').trim().toLowerCase();
  const topAdmins = [
    'khalid@kas.sa',
    'hani@kas.sa',
    'h.alsalim@kas.sa',
    'n.alshetwi@kas.sa',
    'a.salif.dev@kas.sa',
    'hr@kas.sa',
    'a.alanazi@kas.sa',
    'm.alqahtani@kas.sa',
    'm.alshammari@kas.sa',
    'admin@alsulaim.sa',
    'khalid@alsulaim.sa',
  ];
  if (topAdmins.includes(callerEmail)) {
    return { allowed: true, scopeCompany: 'all' };
  }
  const appMeta = verifiedUser.app_metadata || {};
  const comp = String(appMeta.company_id || '').trim();
  const dept = String(appMeta.department_id || '').trim().toLowerCase();
  const role = String(appMeta.role || verifiedUser.user_metadata?.role || '').trim();
  if (comp.toLowerCase() === 'all' || comp.toUpperCase() === 'HQ' || comp.toUpperCase() === 'HOLDING') {
    return { allowed: true, scopeCompany: 'all' };
  }
  if (
    dept === 'hr' ||
    dept === 'executive' ||
    /موارد بشرية|توظيف|مدير|HR|Admin/i.test(role)
  ) {
    return { allowed: true, scopeCompany: comp ? comp.toUpperCase() : 'all' };
  }
  return { allowed: false, scopeCompany: null };
}

/**
 * @param {{ supabaseUrl: string, serviceKey: string, anonKey?: string, hashes: Record<string,string>, employeeMeta?: Record<string, {company_id:string, department_id:string, role:string}>, email?: string, password?: string, action?: string, googleEmail?: string, firebaseIdToken?: string, firebaseProjectId?: string, authHeader?: string, allowGoTrueFallback?: boolean }} params
 * @returns {Promise<{ status: number, body: Record<string, unknown> }>}
 */
export async function kasSessionBridge({
  supabaseUrl,
  serviceKey,
  anonKey,
  hashes,
  employeeMeta,
  email,
  password,
  action,
  googleEmail,
  firebaseIdToken,
  firebaseProjectId,
  authHeader,
  provision,
  resendApiKey,
  resendFromEmail,
  verifiedEdgeEmail = null,
  allowGoTrueFallback = false,
  silentProbe = false,
}) {
  const rawCleanEmail = String(email || '').trim().toLowerCase();
  const cleanEmail = rawCleanEmail === 'h.alsalim@kas.sa' ? 'hani@kas.sa' : rawCleanEmail;
  const cleanPass = String(password || '').trim();
  const cleanAction = String(action || 'password').trim().toLowerCase();

  if (!supabaseUrl || !serviceKey) {
    return { status: 503, body: { ok: false, error: 'Session bridge not configured' } };
  }

  const adminHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };

  // 0-logout. Clear cross-subdomain HttpOnly kas_edge_session cookie on explicit sign-out
  if (cleanAction === 'logout_edge_cookie') {
    return { status: 200, body: { ok: true, loggedOut: true } };
  }

  // 0. Cryptographically verified HMAC HttpOnly Edge Session Cookie -> mint fresh Supabase session OTP hash
  if (cleanAction === 'resume_edge_cookie') {
    const trustedCookieEmail = String(verifiedEdgeEmail || '').trim().toLowerCase();
    if (!trustedCookieEmail || !trustedCookieEmail.includes('@')) {
      if (silentProbe) {
        return { status: 200, body: { ok: false, authenticated: false, reason: 'no_edge_cookie' } };
      }
      return { status: 401, body: { ok: false, error: 'Missing or expired edge session cookie' } };
    }
    if (KAS_BRIDGE_EXCLUDED_EMAILS.includes(trustedCookieEmail)) {
      return { status: 403, body: { ok: false, error: 'Account excluded' } };
    }
    const dynamicCookieRow =
      hashes && hashes[trustedCookieEmail]
        ? null
        : await kasBridgeFindAllowedEmailRow(supabaseUrl, serviceKey, trustedCookieEmail);
    const existingUser = await kasBridgeFindAuthUser(supabaseUrl, serviceKey, trustedCookieEmail);
    if (!existingUser) {
      if (silentProbe) {
        return { status: 200, body: { ok: false, authenticated: false, reason: 'user_not_provisioned' } };
      }
      return { status: 401, body: { ok: false, error: 'Auth user not provisioned' } };
    }
    const isHrOnboardedCookieUser =
      existingUser?.app_metadata?.provisioned_by === 'hr-onboarding' ||
      existingUser?.app_metadata?.provisioned_by === 'kas-session-bridge';
    if (!(hashes && hashes[trustedCookieEmail]) && !dynamicCookieRow && !isHrOnboardedCookieUser) {
      return { status: 403, body: { ok: false, error: 'Account not authorized' } };
    }
    const resolvedMeta = dynamicCookieRow
      ? {
          company_id: dynamicCookieRow.company_id || 'SAF',
          department_id: dynamicCookieRow.department_id || 'crm',
          role: dynamicCookieRow.job_title_ar || 'موظف معتمد',
        }
      : isHrOnboardedCookieUser && !(hashes && hashes[trustedCookieEmail])
        ? {
            company_id: existingUser.app_metadata?.company_id || 'SAF',
            department_id: existingUser.app_metadata?.department_id || 'crm',
            role: existingUser.app_metadata?.role || 'موظف معتمد',
          }
        : resolveKasBridgeEmployeeMeta(trustedCookieEmail, employeeMeta);
    const otpHash = await kasBridgeIssueMagicOtpHash(supabaseUrl, serviceKey, trustedCookieEmail);
    if (!otpHash) {
      return { status: 502, body: { ok: false, error: 'Failed to mint session OTP hash' } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        email: trustedCookieEmail,
        company_id: resolvedMeta.company_id,
        department_id: resolvedMeta.department_id,
        supabaseOtpHash: otpHash,
      },
    };
  }

  // 1. Server-verified binding of an employee's approved Google email to their @kas.sa Auth user
  if (cleanAction === 'bind_google') {
    const cleanGoogle = String(googleEmail || '').trim().toLowerCase();
    if (!cleanGoogle || !cleanGoogle.includes('@') || cleanGoogle.length > 160) {
      return { status: 400, body: { ok: false, error: 'Invalid Google email' } };
    }
    if (!authHeader || !String(authHeader).startsWith('Bearer ')) {
      return { status: 401, body: { ok: false, error: 'Missing bearer token' } };
    }
    const bearerJwt = String(authHeader).slice(7).trim();
    const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${bearerJwt}` },
    });
    if (!userResp.ok) {
      return { status: 401, body: { ok: false, error: 'Invalid session token' } };
    }
    const verifiedUser = await userResp.json().catch(() => null);
    const verifiedKasEmail = String(verifiedUser?.email || '').trim().toLowerCase();
    const dynamicBindRow =
      hashes && hashes[verifiedKasEmail]
        ? null
        : await kasBridgeFindAllowedEmailRow(supabaseUrl, serviceKey, verifiedKasEmail);
    if (
      !verifiedUser?.id ||
      !verifiedKasEmail ||
      KAS_BRIDGE_EXCLUDED_EMAILS.includes(verifiedKasEmail) ||
      (!(hashes && hashes[verifiedKasEmail]) && !dynamicBindRow)
    ) {
      return { status: 403, body: { ok: false, error: 'Unauthorized corporate account' } };
    }
    const existingGoogleOwner = await kasBridgeFindAuthUserByLinkedGoogle(
      supabaseUrl,
      serviceKey,
      cleanGoogle
    );
    if (existingGoogleOwner && existingGoogleOwner.id !== verifiedUser.id) {
      return {
        status: 409,
        body: { ok: false, error: 'Google email is already bound to another corporate account' },
      };
    }

    const resolvedMeta = resolveKasBridgeEmployeeMeta(verifiedKasEmail, employeeMeta);
    const mergedAppMeta = {
      ...(verifiedUser.app_metadata || {}),
      provisioned_by: 'kas-session-bridge',
      company_id: resolvedMeta.company_id,
      department_id: resolvedMeta.department_id,
      role: resolvedMeta.role,
      linked_google_email: cleanGoogle,
    };
    const updResp = await fetch(`${supabaseUrl}/auth/v1/admin/users/${verifiedUser.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({ app_metadata: mergedAppMeta }),
    });
    if (!updResp.ok) {
      return { status: 502, body: { ok: false, error: `Auth admin HTTP ${updResp.status}` } };
    }
    return { status: 200, body: { ok: true, bound: true, email: verifiedKasEmail, googleEmail: cleanGoogle } };
  }

  // 2. Cryptographically verified Firebase Google ID Token -> Supabase OTP hash for bound @kas.sa account
  if (cleanAction === 'google_jwt' || cleanAction === 'google_lookup_and_jwt') {
    const verifiedFb = await kasBridgeVerifyFirebaseIdToken(
      firebaseIdToken,
      firebaseProjectId || 'kassr-platform-sa-e3e4a'
    );
    if (!verifiedFb) {
      return { status: 401, body: { ok: false, error: 'Invalid or expired Google ID token' } };
    }

    let existingUser = null;
    let targetKasEmail = cleanEmail;
    if (cleanAction === 'google_lookup_and_jwt' && !targetKasEmail) {
      existingUser = await kasBridgeFindAuthUserByLinkedGoogle(supabaseUrl, serviceKey, verifiedFb.email);
      targetKasEmail = String(existingUser?.email || '').trim().toLowerCase();
    } else if (targetKasEmail) {
      existingUser = await kasBridgeFindAuthUser(supabaseUrl, serviceKey, targetKasEmail);
    }

    if (!targetKasEmail || targetKasEmail.length > 160 || KAS_BRIDGE_EXCLUDED_EMAILS.includes(targetKasEmail)) {
      return { status: 403, body: { ok: false, error: 'Account excluded or not bound' } };
    }
    const dynamicGoogleRow =
      hashes && hashes[targetKasEmail]
        ? null
        : await kasBridgeFindAllowedEmailRow(supabaseUrl, serviceKey, targetKasEmail);
    if (!(hashes && hashes[targetKasEmail]) && !dynamicGoogleRow) {
      return { status: 403, body: { ok: false, error: 'Unlisted corporate account' } };
    }
    if (!existingUser?.id) {
      return {
        status: 403,
        body: { ok: false, error: 'Google account not server-bound yet; verify password once' },
      };
    }
    const serverLinkedGoogle = String(existingUser.app_metadata?.linked_google_email || '')
      .trim()
      .toLowerCase();
    if (verifiedFb.email !== targetKasEmail && (!serverLinkedGoogle || serverLinkedGoogle !== verifiedFb.email)) {
      return {
        status: 403,
        body: { ok: false, error: 'Google account not server-bound yet; verify password once' },
      };
    }

    const resolvedMeta = resolveKasBridgeEmployeeMeta(targetKasEmail, employeeMeta);
    const mergedAppMeta = {
      ...(existingUser.app_metadata || {}),
      provisioned_by: 'kas-session-bridge',
      company_id: resolvedMeta.company_id,
      department_id: resolvedMeta.department_id,
      role: resolvedMeta.role,
    };
    await fetch(`${supabaseUrl}/auth/v1/admin/users/${existingUser.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({ email_confirm: true, app_metadata: mergedAppMeta }),
    }).catch(() => {});

    const supabaseOtpHash = await kasBridgeIssueMagicOtpHash(supabaseUrl, serviceKey, targetKasEmail);
    if (!supabaseOtpHash) {
      return { status: 502, body: { ok: false, error: 'Failed to mint session OTP' } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        email: targetKasEmail,
        googleEmail: verifiedFb.email,
        supabaseOtpHash,
        company_id: resolvedMeta.company_id,
        department_id: resolvedMeta.department_id,
      },
    };
  }

  // 2b. Authenticated HR Admin Provisioning of Newly Hired Employee (Supabase Auth + kas_allowed_emails)
  if (cleanAction === 'provision_hr_employee') {
    if (!authHeader || !String(authHeader).startsWith('Bearer ')) {
      return { status: 401, body: { ok: false, error: 'Missing bearer token' } };
    }
    const bearerJwt = String(authHeader).slice(7).trim();
    const callerResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${bearerJwt}` },
    });
    if (!callerResp.ok) {
      return { status: 401, body: { ok: false, error: 'Invalid or expired HR session token' } };
    }
    const callerUser = await callerResp.json().catch(() => null);
    const perm = kasBridgeCanCallerProvisionHr(callerUser);
    if (!perm.allowed) {
      return { status: 403, body: { ok: false, error: 'Only HR or Group Administrators may provision new employees' } };
    }

    const prov = provision && typeof provision === 'object' ? provision : {};
    const targetEmail = String(prov.email || cleanEmail || '').trim().toLowerCase();
    const initialPass = String(prov.password || cleanPass || '').trim();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail) || targetEmail.length > 160) {
      return { status: 400, body: { ok: false, error: 'Invalid employee email address' } };
    }
    if (KAS_BRIDGE_EXCLUDED_EMAILS.includes(targetEmail)) {
      return { status: 403, body: { ok: false, error: 'Excluded email address' } };
    }
    if (hashes && hashes[targetEmail] && !prov.allowStaticPasswordReset) {
      // Never overwrite one of the 68 static directory employee password digests during automated bulk sync
      return {
        status: 200,
        body: { ok: true, provisioned: false, skippedStaticAccount: true, email: targetEmail },
      };
    }
    const executiveProtectedEmails = [
      'khalid@kas.sa',
      'a.salif.dev@kas.sa',
      'hani@kas.sa',
      'n.alshetwi@kas.sa',
    ];
    const callerEmailLower = String(callerUser?.email || '').trim().toLowerCase();
    const callerIsExecutive =
      executiveProtectedEmails.includes(callerEmailLower) ||
      String(callerUser?.app_metadata?.department_id || '').trim().toLowerCase() === 'executive';
    if (executiveProtectedEmails.includes(targetEmail) && !callerIsExecutive) {
      return {
        status: 403,
        body: { ok: false, error: 'Only Executive Leadership may rotate an Executive account password' },
      };
    }
    if (!initialPass || initialPass.length < 8 || initialPass.length > 256) {
      return { status: 400, body: { ok: false, error: 'Initial password must be at least 8 characters' } };
    }

    const staticCanonicalMeta =
      hashes && hashes[targetEmail] ? resolveKasBridgeEmployeeMeta(targetEmail, employeeMeta) : null;
    const rawComp = String(
      staticCanonicalMeta?.company_id || prov.companyId || 'SAF'
    )
      .trim()
      .toUpperCase();
    const isGroupComp = rawComp === 'ALL' || rawComp === 'HQ' || rawComp === 'HOLDING';
    const validComp = isGroupComp
      ? 'all'
      : ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR'].includes(rawComp)
        ? rawComp
        : 'SAF';
    if (perm.scopeCompany && perm.scopeCompany !== 'all' && perm.scopeCompany !== validComp) {
      return { status: 403, body: { ok: false, error: 'Cannot provision employee outside your authorized company scope' } };
    }

    const validDepts = ['finance', 'recruitment', 'rental', 'ats', 'hr', 'crm', 'shelter', 'logistics', 'tenders', 'executive'];
    const rawDept = String(
      staticCanonicalMeta?.department_id || prov.departmentId || 'crm'
    )
      .trim()
      .toLowerCase();
    const targetDept = validDepts.includes(rawDept) ? rawDept : 'crm';
    const fullNameAr = String(prov.fullNameAr || targetEmail.split('@')[0]).trim().slice(0, 140);
    const fullNameEn = String(prov.fullNameEn || '').trim().slice(0, 140);
    const jobTitleAr = String(prov.jobTitleAr || 'موظف').trim().slice(0, 120);
    const departmentAr = String(prov.departmentAr || 'الإدارة العامة').trim().slice(0, 120);
    const companyNameAr = String(prov.companyNameAr || 'مجموعة خالد السليم القابضة').trim().slice(0, 140);
    const cleanPersonalEmail = String(prov.personalEmail || '').trim().toLowerCase();
    const validPersonalEmail =
      cleanPersonalEmail &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanPersonalEmail) &&
      !KAS_BRIDGE_EXCLUDED_EMAILS.includes(cleanPersonalEmail)
        ? cleanPersonalEmail
        : '';
    const employeeCode = String(prov.employeeCode || `EMP-${validComp}-${Date.now().toString().slice(-4)}`).trim().slice(0, 40);
    const branchName = String(prov.branch || 'الفرع الرئيسي - الرياض').trim().slice(0, 120);
    const username = targetEmail.split('@')[0].slice(0, 80);

    // 1. Upsert into public.kas_allowed_emails so RLS resolve_jwt_company_scope() and dynamic login recognize this employee
    const encryptedHrVaultCipher = await kasBridgeEncryptHrVaultSecret(serviceKey, initialPass);
    const allowedPayload = {
      id: employeeCode,
      email: targetEmail,
      username,
      full_name_ar: fullNameAr,
      full_name_en: fullNameEn || username,
      job_title_ar: jobTitleAr,
      company_id: validComp,
      department_id: targetDept,
      default_tab: String(prov.defaultTab || 'profile').trim().slice(0, 60),
      default_tab_title: String(prov.defaultTabTitle || 'بوابة الخدمة الذاتية للموظف').trim().slice(0, 120),
      suffix_code: validComp.toLowerCase(),
      is_active: true,
      is_excluded: false,
      payload: {
        provisioned_by: callerUser?.email || 'hr-admin',
        provisioned_at: new Date().toISOString(),
        branch: branchName,
        personal_email: validPersonalEmail || undefined,
        ...(encryptedHrVaultCipher ? { hr_vault_cipher: encryptedHrVaultCipher } : {}),
      },
    };
    await kasBridgeUpsertAllowedEmailRow(supabaseUrl, serviceKey, adminHeaders, allowedPayload);

    // 2. Create or update Supabase Auth user
    const existingTargetAuth = await kasBridgeFindAuthUser(supabaseUrl, serviceKey, targetEmail);
    let preboundGoogleEmail = existingTargetAuth?.app_metadata?.linked_google_email || undefined;
    if (validPersonalEmail && validPersonalEmail !== targetEmail) {
      const conflictOwner = await kasBridgeFindAuthUserByLinkedGoogle(supabaseUrl, serviceKey, validPersonalEmail);
      if (!conflictOwner || conflictOwner.id === existingTargetAuth?.id) {
        preboundGoogleEmail = validPersonalEmail;
      }
    }
    const targetAppMeta = {
      ...(existingTargetAuth?.app_metadata || {}),
      provisioned_by: 'hr-onboarding',
      company_id: validComp,
      department_id: targetDept,
      role: jobTitleAr,
      employee_code: employeeCode,
      branch: branchName,
      ...(preboundGoogleEmail ? { linked_google_email: preboundGoogleEmail } : {}),
    };
    const targetUserMeta = {
      ...(existingTargetAuth?.user_metadata || {}),
      full_name: fullNameAr,
      username,
      employee_code: employeeCode,
      email_verified: true,
    };
    const authUpsertResp = existingTargetAuth?.id
      ? await fetch(`${supabaseUrl}/auth/v1/admin/users/${existingTargetAuth.id}`, {
          method: 'PUT',
          headers: adminHeaders,
          body: JSON.stringify({
            password: initialPass,
            email_confirm: true,
            app_metadata: targetAppMeta,
            user_metadata: targetUserMeta,
          }),
        })
      : await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify({
            email: targetEmail,
            password: initialPass,
            email_confirm: true,
            app_metadata: targetAppMeta,
            user_metadata: targetUserMeta,
          }),
        });

    if (!authUpsertResp.ok) {
      const errDetail = await authUpsertResp.text().catch(() => '');
      return {
        status: 502,
        body: { ok: false, error: `Auth provisioning HTTP ${authUpsertResp.status}`, detail: errDetail.slice(0, 200) },
      };
    }

    let emailDispatch = { sent: false, deliveredTo: [], messageId: null, error: null };
    if (prov.sendCredentialsEmail !== false) {
      emailDispatch = await kasBridgeSendProvisionedCredentialsEmail({
        resendApiKey,
        resendFromEmail,
        corporateEmail: targetEmail,
        personalEmail: validPersonalEmail,
        password: initialPass,
        fullNameAr,
        jobTitleAr,
        departmentAr,
        companyNameAr,
        employeeCode,
        branch: branchName,
        portalUrl: prov.portalUrl || 'https://kas-erp.com',
      });
    }

    return {
      status: 200,
      body: {
        ok: true,
        provisioned: true,
        email: targetEmail,
        personal_email: validPersonalEmail || null,
        company_id: validComp,
        department_id: targetDept,
        employee_code: employeeCode,
        email_sent: emailDispatch.sent,
        email_delivered_to: emailDispatch.deliveredTo,
        resend_message_id: emailDispatch.messageId,
        email_error: emailDispatch.error || undefined,
      },
    };
  }

  // 2b-read. Authenticated HR Admin Retrieval of Encrypted HR-Issued Employee Credentials
  if (cleanAction === 'get_hr_employee_credentials') {
    if (!authHeader || !String(authHeader).startsWith('Bearer ')) {
      return { status: 401, body: { ok: false, error: 'Missing bearer token' } };
    }
    const bearerJwt = String(authHeader).slice(7).trim();
    const callerResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${bearerJwt}` },
    });
    if (!callerResp.ok) {
      return { status: 401, body: { ok: false, error: 'Invalid or expired HR session token' } };
    }
    const callerUser = await callerResp.json().catch(() => null);
    const perm = kasBridgeCanCallerProvisionHr(callerUser);
    if (!perm.allowed) {
      return { status: 403, body: { ok: false, error: 'Only HR or Group Administrators may view employee credentials' } };
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { status: 400, body: { ok: false, error: 'Invalid employee email' } };
    }
    const isStaticAccount = Boolean(hashes && hashes[cleanEmail]);
    let row = null;
    try {
      const r = await fetch(
        `${supabaseUrl}/rest/v1/kas_allowed_emails?email=ilike.${encodeURIComponent(cleanEmail)}&select=id,email,company_id,payload&limit=1`,
        { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
      );
      if (r.ok) {
        const rows = await r.json().catch(() => []);
        row = Array.isArray(rows) && rows[0] ? rows[0] : null;
      }
    } catch {
      // ignore
    }
    if (
      row &&
      perm.scopeCompany &&
      perm.scopeCompany !== 'all' &&
      String(row.company_id || '').toUpperCase() !== perm.scopeCompany
    ) {
      return { status: 403, body: { ok: false, error: 'Outside authorized company scope' } };
    }
    const decryptedPass = row?.payload?.hr_vault_cipher
      ? await kasBridgeDecryptHrVaultSecret(serviceKey, row.payload.hr_vault_cipher)
      : null;
    return {
      status: 200,
      body: {
        ok: true,
        email: cleanEmail,
        isStaticAccount,
        personalEmail: row?.payload?.personal_email || null,
        hasStoredPassword: Boolean(decryptedPass),
        password: decryptedPass || null,
      },
    };
  }

  // 2b-sync. Sync Abdulrahman's Module Visibility Grants & Profile Overrides to Cloud RLS (hosp_company_settings + kas_allowed_emails + Auth JWT metadata)
  if (cleanAction === 'sync_visibility_permissions') {
    if (!authHeader || !String(authHeader).startsWith('Bearer ')) {
      return { status: 401, body: { ok: false, error: 'Missing bearer token' } };
    }
    const bearerJwt = String(authHeader).slice(7).trim();
    const callerResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${bearerJwt}` },
    });
    if (!callerResp.ok) {
      return { status: 401, body: { ok: false, error: 'Invalid session token' } };
    }
    const callerUser = await callerResp.json().catch(() => null);
    const callerEmail = String(callerUser?.email || '').trim().toLowerCase();
    const callerDept = String(callerUser?.app_metadata?.department_id || '').trim().toLowerCase();
    const isController =
      [
        'a.salif.dev@kas.sa',
        'khalid@kas.sa',
        'h.alsalim@kas.sa',
        'hani@kas.sa',
        'n.alshetwi@kas.sa',
      ].includes(callerEmail) || callerDept === 'executive';
    if (!isController) {
      return { status: 403, body: { ok: false, error: 'Only Visibility Controllers may sync permissions' } };
    }

    const syncSpec = provision && typeof provision === 'object' ? provision : {};
    const targetEmail = String(syncSpec.targetEmail || cleanEmail || '').trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) {
      return { status: 400, body: { ok: false, error: 'Invalid target employee email' } };
    }

    const grantedIds = Array.isArray(syncSpec.grantedIds)
      ? syncSpec.grantedIds.filter((x) => typeof x === 'string')
      : null;
    const hiddenIds = Array.isArray(syncSpec.hiddenIds)
      ? syncSpec.hiddenIds.filter((x) => typeof x === 'string')
      : [];
    const profileOverride =
      syncSpec.profileOverride && typeof syncSpec.profileOverride === 'object'
        ? syncSpec.profileOverride
        : null;

    let hospSynced = false;
    if (grantedIds !== null) {
      const hasHospitalityGrant =
        (grantedIds.includes('hospitality') ||
          grantedIds.includes('hospitality-admin') ||
          grantedIds.includes('dept-1-executive')) &&
        !hiddenIds.includes('hospitality') &&
        !hiddenIds.includes('hospitality-admin');

      try {
        const hospResp = await fetch(
          `${supabaseUrl}/rest/v1/hosp_company_settings?select=company_id,manager_emails`,
          { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
        );
        if (hospResp.ok) {
          const hospRows = await hospResp.json().catch(() => []);
          for (const row of Array.isArray(hospRows) ? hospRows : []) {
            const currentMgrs = Array.isArray(row.manager_emails)
              ? row.manager_emails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
              : [];
            const alreadyIn = currentMgrs.includes(targetEmail);
            if (hasHospitalityGrant && !alreadyIn) {
              const nextMgrs = [...currentMgrs, targetEmail];
              await fetch(
                `${supabaseUrl}/rest/v1/hosp_company_settings?company_id=eq.${encodeURIComponent(row.company_id)}`,
                {
                  method: 'PATCH',
                  headers: { ...adminHeaders, Prefer: 'return=minimal' },
                  body: JSON.stringify({ manager_emails: nextMgrs }),
                }
              );
            } else if (!hasHospitalityGrant && alreadyIn) {
              const nextMgrs = currentMgrs.filter((e) => e !== targetEmail);
              await fetch(
                `${supabaseUrl}/rest/v1/hosp_company_settings?company_id=eq.${encodeURIComponent(row.company_id)}`,
                {
                  method: 'PATCH',
                  headers: { ...adminHeaders, Prefer: 'return=minimal' },
                  body: JSON.stringify({ manager_emails: nextMgrs }),
                }
              );
            }
          }
          hospSynced = true;
        }
      } catch {
        // ignore optional hospitality sync failure
      }
    }

    let profileSynced = false;
    if (profileOverride || grantedIds !== null) {
      const patchAllowed = {};
      const rawComp = profileOverride?.companyId ? String(profileOverride.companyId).trim().toUpperCase() : '';
      const normComp =
        rawComp === 'ALL' || rawComp === 'HQ' || rawComp === 'HOLDING'
          ? 'all'
          : ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR'].includes(rawComp)
            ? rawComp
            : '';
      const normDept = profileOverride?.departmentId
        ? String(profileOverride.departmentId).trim().toLowerCase()
        : '';
      const normTitle = profileOverride?.titleAr ? String(profileOverride.titleAr).trim() : '';

      if (normComp) patchAllowed.company_id = normComp;
      if (normDept) patchAllowed.department_id = normDept;
      if (normTitle) patchAllowed.job_title_ar = normTitle;

      if (Object.keys(patchAllowed).length > 0) {
        await fetch(
          `${supabaseUrl}/rest/v1/kas_allowed_emails?email=ilike.${encodeURIComponent(targetEmail)}`,
          {
            method: 'PATCH',
            headers: { ...adminHeaders, Prefer: 'return=minimal' },
            body: JSON.stringify(patchAllowed),
          }
        ).catch(() => {});
      }

      const targetAuthUser = await kasBridgeFindAuthUser(supabaseUrl, serviceKey, targetEmail);
      if (targetAuthUser?.id) {
        const nextAppMeta = {
          ...(targetAuthUser.app_metadata || {}),
          ...(normComp ? { company_id: normComp } : {}),
          ...(normDept ? { department_id: normDept } : {}),
          ...(normTitle ? { role: normTitle } : {}),
          ...(grantedIds !== null ? { granted_ids: grantedIds } : {}),
        };
        const updAuth = await fetch(`${supabaseUrl}/auth/v1/admin/users/${targetAuthUser.id}`, {
          method: 'PUT',
          headers: adminHeaders,
          body: JSON.stringify({ app_metadata: nextAppMeta }),
        }).catch(() => null);
        profileSynced = Boolean(updAuth && updAuth.ok);
      }
    }

    return {
      status: 200,
      body: {
        ok: true,
        email: targetEmail,
        hospSynced,
        profileSynced,
      },
    };
  }

  // 2c. Direct Domain Password-Recovery & Magic-Link Dispatch (bypasses Supabase localhost SITE_URL)
  if (cleanAction === 'send_password_recovery' || cleanAction === 'send_magic_link') {
    const isRecovery = cleanAction === 'send_password_recovery';
    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length > 160) {
      return { status: 400, body: { ok: false, error: 'يرجى إدخال البريد الوظيفي الصحيح (@kas.sa).' } };
    }
    if (KAS_BRIDGE_EXCLUDED_EMAILS.includes(cleanEmail)) {
      return { status: 403, body: { ok: false, error: 'هذا الحساب موقوف إدارياً وغير مصرح له بالدخول.' } };
    }

    const isStaticHashAccount = Boolean(hashes && hashes[cleanEmail]);
    let allowedRow = null;
    try {
      const rAllow = await fetch(
        `${supabaseUrl}/rest/v1/kas_allowed_emails?email=ilike.${encodeURIComponent(cleanEmail)}&is_active=eq.true&is_excluded=eq.false&select=id,email,username,full_name_ar,job_title_ar,company_id,department_id,payload&limit=1`,
        { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
      );
      if (rAllow.ok) {
        const rows = await rAllow.json().catch(() => []);
        allowedRow = Array.isArray(rows) && rows[0] ? rows[0] : null;
      }
    } catch {
      // ignore lookup error
    }

    let existingAuthUser = await kasBridgeFindAuthUser(supabaseUrl, serviceKey, cleanEmail);
    const isHrProvisionedAuth =
      existingAuthUser?.app_metadata?.provisioned_by === 'hr-onboarding' ||
      existingAuthUser?.app_metadata?.provisioned_by === 'kas-session-bridge';

    if (!isStaticHashAccount && !allowedRow && !isHrProvisionedAuth) {
      return {
        status: 403,
        body: {
          ok: false,
          error:
            'رفض أمني: هذا البريد الإلكتروني غير مدرج ضمن حسابات موظفي مجموعة خالد السليم المعتمدة (@kas.sa).',
        },
      };
    }

    // Ensure Auth user exists in Supabase GoTrue before generating recovery/magic OTP hash
    if (!existingAuthUser?.id) {
      const resolvedMeta = allowedRow
        ? {
            company_id: allowedRow.company_id || 'SAF',
            department_id: allowedRow.department_id || 'crm',
            role: allowedRow.job_title_ar || 'موظف معتمد',
          }
        : resolveKasBridgeEmployeeMeta(cleanEmail, employeeMeta);
      const bootstrapPass = `Kas#${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}!9A`;
      const createResp = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          email: cleanEmail,
          password: bootstrapPass,
          email_confirm: true,
          app_metadata: {
            provisioned_by: 'kas-session-bridge',
            company_id: resolvedMeta.company_id,
            department_id: resolvedMeta.department_id,
            role: resolvedMeta.role,
          },
          user_metadata: {
            full_name: allowedRow?.full_name_ar || cleanEmail.split('@')[0],
            username: cleanEmail.split('@')[0],
            email_verified: true,
          },
        }),
      });
      if (createResp.ok) {
        existingAuthUser = await createResp.json().catch(() => null);
      }
    }

    const linkResp = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        type: isRecovery ? 'recovery' : 'magiclink',
        email: cleanEmail,
        options: { redirect_to: 'https://kas-erp.com/login' },
      }),
    });
    if (!linkResp.ok) {
      return { status: 502, body: { ok: false, error: 'تعذر توليد رابط التحقق السحابي المؤقت.' } };
    }
    const linkData = await linkResp.json().catch(() => null);
    const otpHash = linkData?.hashed_token || linkData?.properties?.hashed_token || '';
    if (!otpHash) {
      return { status: 502, body: { ok: false, error: 'تعذر استخراج رمز الاستعادة المشفر من الخادم.' } };
    }

    let personalEmail = String(allowedRow?.payload?.personal_email || '').trim().toLowerCase();
    let fullNameAr = String(
      allowedRow?.full_name_ar ||
        existingAuthUser?.user_metadata?.full_name ||
        cleanEmail.split('@')[0]
    ).trim();

    if (!personalEmail) {
      try {
        const empResp = await fetch(
          `${supabaseUrl}/rest/v1/employees?email=ilike.${encodeURIComponent(cleanEmail)}&select=name,payload&limit=1`,
          { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
        );
        if (empResp.ok) {
          const empRows = await empResp.json().catch(() => []);
          const empRow = Array.isArray(empRows) && empRows[0] ? empRows[0] : null;
          if (empRow?.name && (!fullNameAr || fullNameAr === cleanEmail.split('@')[0])) {
            fullNameAr = String(empRow.name).trim();
          }
          if (empRow?.payload?.personal_email) {
            personalEmail = String(empRow.payload.personal_email).trim().toLowerCase();
          }
        }
      } catch {
        // ignore optional employees lookup
      }
    }

    const modeParam = isRecovery ? 'recovery' : 'magiclink';
    const directDomainLink = `https://kas-erp.com/login?token_hash=${encodeURIComponent(otpHash)}&type=${modeParam}&email=${encodeURIComponent(cleanEmail)}`;

    const dispatchRes = await kasBridgeSendRecoveryOrMagicLinkEmail({
      resendApiKey,
      resendFromEmail,
      corporateEmail: cleanEmail,
      personalEmail,
      fullNameAr,
      actionLink: directDomainLink,
      mode: modeParam,
    });

    if (!dispatchRes.sent) {
      return {
        status: 502,
        body: {
          ok: false,
          error: dispatchRes.error || 'تعذر إرسال رسالة الاستعادة عبر بوابة البريد الرسمي.',
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        email: cleanEmail,
        deliveredTo: dispatchRes.deliveredTo,
        messageId: dispatchRes.messageId,
      },
    };
  }

  // 3. Standard Strong Password verification & Auth user alignment (supports static directory & HR-onboarded staff)
  if (!cleanEmail || !cleanPass || cleanEmail.length > 160 || cleanPass.length > 256) {
    return { status: 400, body: { ok: false, error: 'Invalid credentials payload' } };
  }
  if (KAS_BRIDGE_EXCLUDED_EMAILS.includes(cleanEmail)) {
    return { status: 403, body: { ok: false, error: 'Account excluded' } };
  }

  // Check local digest verification FIRST so unauthenticated wrong-password requests NEVER touch /auth/v1/admin/users
  let valid = await kasBridgeVerifyPassword(hashes || {}, cleanEmail, cleanPass);
  let verifiedViaGoTrueCustomPass = false;
  let dynamicAllowedRow = null;

  // Check encrypted HR/Admin vault cipher (`hr_vault_cipher` in public.kas_allowed_emails) when password was issued/rotated in Employee 360 / IAM
  if (!valid) {
    dynamicAllowedRow = await kasBridgeFindAllowedEmailRow(supabaseUrl, serviceKey, cleanEmail);
    if (dynamicAllowedRow?.payload?.hr_vault_cipher) {
      const vaultPlain = await kasBridgeDecryptHrVaultSecret(
        serviceKey,
        dynamicAllowedRow.payload.hr_vault_cipher
      );
      if (vaultPlain && kasBridgeTimingSafeEqual(vaultPlain, cleanPass)) {
        valid = true;
      }
    }
  }

  if (!valid && allowGoTrueFallback === true && hashes && hashes[cleanEmail]) {
    const tokenCheck = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: anonKey || serviceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password: cleanPass }),
    }).catch(() => null);
    if (tokenCheck && tokenCheck.ok) {
      valid = true;
      verifiedViaGoTrueCustomPass = true;
    }
  }

  // Support newly hired employees provisioned by HR in public.kas_allowed_emails + Supabase Auth
  if (!valid && !(hashes && hashes[cleanEmail])) {
    dynamicAllowedRow = await kasBridgeFindAllowedEmailRow(supabaseUrl, serviceKey, cleanEmail);
    if (dynamicAllowedRow || cleanEmail.endsWith('@kas.sa') || cleanEmail.endsWith('@kas-erp.com')) {
      const tokenCheck = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: anonKey || serviceKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password: cleanPass }),
      }).catch(() => null);
      if (tokenCheck && tokenCheck.ok) {
        const tokenBody = await tokenCheck.json().catch(() => null);
        const tokUser = tokenBody?.user;
        const tokAppMeta = tokUser?.app_metadata || {};
        const tokUserMeta = tokUser?.user_metadata || {};
        const isHrProvisioned =
          Boolean(dynamicAllowedRow) ||
          tokAppMeta.provisioned_by === 'hr-onboarding' ||
          tokAppMeta.provisioned_by === 'kas-session-bridge';
        if (isHrProvisioned) {
          valid = true;
          verifiedViaGoTrueCustomPass = true;
          if (!dynamicAllowedRow && tokUser) {
            const healComp = String(tokAppMeta.company_id || 'SAF').trim();
            const healDept = String(tokAppMeta.department_id || 'crm').trim();
            const healRole = String(tokAppMeta.role || 'موظف معتمد').trim();
            const healName = String(tokUserMeta.full_name || cleanEmail.split('@')[0]).trim();
            const healCode = String(tokAppMeta.employee_code || tokUserMeta.employee_code || `EMP-${healComp.toUpperCase()}`).trim();
            const healUser = cleanEmail.split('@')[0].slice(0, 80);
            dynamicAllowedRow = {
              id: healCode,
              email: cleanEmail,
              username: healUser,
              full_name_ar: healName,
              job_title_ar: healRole,
              company_id: healComp,
              department_id: healDept,
            };
            await kasBridgeUpsertAllowedEmailRow(supabaseUrl, serviceKey, adminHeaders, {
              id: healCode,
              email: cleanEmail,
              username: healUser,
              full_name_ar: healName,
              full_name_en: healUser,
              job_title_ar: healRole,
              company_id: healComp,
              department_id: healDept,
              default_tab: 'profile',
              default_tab_title: 'بوابة الخدمة الذاتية للموظف',
              suffix_code: healComp.toLowerCase(),
              is_active: true,
              is_excluded: false,
              payload: {
                provisioned_by: 'kas-session-bridge-selfheal',
                provisioned_at: new Date().toISOString(),
                branch: String(tokAppMeta.branch || 'الفرع الرئيسي - الرياض'),
              },
            });
          }
        }
      }
    }
  }

  if (!valid) {
    // Generic response: never reveal whether the e-mail exists in the directory
    return { status: 401, body: { ok: false, error: 'Invalid credentials' } };
  }

  const existingUser = await kasBridgeFindAuthUser(supabaseUrl, serviceKey, cleanEmail);

  const resolvedMeta = dynamicAllowedRow
    ? {
        company_id: dynamicAllowedRow.company_id || 'SAF',
        department_id: dynamicAllowedRow.department_id || 'crm',
        role: dynamicAllowedRow.job_title_ar || 'موظف معتمد',
      }
    : resolveKasBridgeEmployeeMeta(cleanEmail, employeeMeta);
  const cleanOptionalGoogle = String(googleEmail || '').trim().toLowerCase();
  let safeOptionalGoogle = '';
  if (cleanOptionalGoogle && cleanOptionalGoogle.includes('@') && cleanOptionalGoogle.length <= 160) {
    const existingGoogleOwner = await kasBridgeFindAuthUserByLinkedGoogle(
      supabaseUrl,
      serviceKey,
      cleanOptionalGoogle
    );
    if (!existingGoogleOwner || existingGoogleOwner.id === existingUser?.id) {
      safeOptionalGoogle = cleanOptionalGoogle;
    }
  }
  const appMetadata = {
    ...(existingUser?.app_metadata || {}),
    provisioned_by: 'kas-session-bridge',
    company_id: resolvedMeta.company_id,
    department_id: resolvedMeta.department_id,
    role: resolvedMeta.role,
    ...(safeOptionalGoogle ? { linked_google_email: safeOptionalGoogle } : {}),
  };

  const resp = existingUser?.id
    ? await fetch(`${supabaseUrl}/auth/v1/admin/users/${existingUser.id}`, {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({
          ...(verifiedViaGoTrueCustomPass ? {} : { password: cleanPass }),
          email_confirm: true,
          app_metadata: appMetadata,
        }),
      })
    : await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPass,
          email_confirm: true,
          app_metadata: appMetadata,
        }),
      });

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    return { status: 502, body: { ok: false, error: `Auth admin HTTP ${resp.status}`, detail: text.slice(0, 200) } };
  }
  return {
    status: 200,
    body: {
      ok: true,
      provisioned: !existingUser?.id,
      company_id: resolvedMeta.company_id,
      department_id: resolvedMeta.department_id,
    },
  };
}

/** Extracts the issued-password digest map from the TypeScript source (single source of truth). */
export function extractKasEmployeeHashes(tsSource) {
  const start = tsSource.indexOf('export const KAS_EMPLOYEE_PASSWORD_HASHES');
  if (start < 0) return {};
  const end = tsSource.indexOf('});', start);
  const block = tsSource.slice(start, end > start ? end : undefined);
  const map = {};
  const re = /'([^'\s]+@[^'\s]+)'\s*:\s*'((?:pbkdf2:)?[0-9a-f]{64})'/g;
  let m;
  while ((m = re.exec(block)) !== null) {
    map[m[1].toLowerCase()] = m[2];
  }
  return map;
}

/** Extracts per-employee company_id, department_id, and titleAr from kasAllowedEmails.ts */
export function extractKasEmployeeMetadata(tsSource) {
  const map = {};
  const entryRe = /\{\s*serial:\s*\d+[\s\S]*?\}/g;
  let m;
  while ((m = entryRe.exec(tsSource)) !== null) {
    const chunk = m[0];
    const emailMatch = chunk.match(/email:\s*'([^']+)'/);
    const compMatch = chunk.match(/company_id:\s*'([^']+)'/);
    const deptMatch = chunk.match(/department_id:\s*'([^']+)'/);
    const titleMatch = chunk.match(/titleAr:\s*'([^']+)'/);
    if (emailMatch && compMatch) {
      map[emailMatch[1].trim().toLowerCase()] = {
        company_id: compMatch[1].trim(),
        department_id: deptMatch ? deptMatch[1].trim() : 'executive',
        role: titleMatch ? titleMatch[1].trim() : 'موظف معتمد',
      };
    }
  }
  return map;
}

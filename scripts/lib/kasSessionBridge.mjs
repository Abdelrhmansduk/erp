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
  allowGoTrueFallback = false,
}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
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
    if (
      !verifiedUser?.id ||
      !verifiedKasEmail ||
      KAS_BRIDGE_EXCLUDED_EMAILS.includes(verifiedKasEmail) ||
      !(hashes && hashes[verifiedKasEmail])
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
    if (!(hashes && hashes[targetKasEmail])) {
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

  // 3. Standard Strong Password verification & Auth user alignment (supports cross-device updated passwords in GoTrue)
  if (!cleanEmail || !cleanPass || cleanEmail.length > 160 || cleanPass.length > 256) {
    return { status: 400, body: { ok: false, error: 'Invalid credentials payload' } };
  }
  if (KAS_BRIDGE_EXCLUDED_EMAILS.includes(cleanEmail)) {
    return { status: 403, body: { ok: false, error: 'Account excluded' } };
  }

  // Check local digest verification FIRST so unauthenticated wrong-password requests NEVER touch /auth/v1/admin/users
  let valid = await kasBridgeVerifyPassword(hashes || {}, cleanEmail, cleanPass);
  let verifiedViaGoTrueCustomPass = false;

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

  if (!valid) {
    // Generic response: never reveal whether the e-mail exists in the directory
    return { status: 401, body: { ok: false, error: 'Invalid credentials' } };
  }

  const existingUser = await kasBridgeFindAuthUser(supabaseUrl, serviceKey, cleanEmail);

  const resolvedMeta = resolveKasBridgeEmployeeMeta(cleanEmail, employeeMeta);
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
  const start = tsSource.indexOf('KAS_EMPLOYEE_PASSWORD_HASHES');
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

/**
 * seed_encrypted_employee_vault.mjs
 * ---------------------------------
 * Provisions AES-256-GCM encrypted vault credentials (`payload.hr_vault_cipher`)
 * in `public.kas_allowed_emails` and aligns Supabase Auth (`GoTrue`) for non-executive
 * `@kas.sa` staff rows that do not yet have a stored vault cipher.
 *
 * Security invariants:
 * - Never touches the 4 Executive accounts (`khalid@kas.sa`, `a.salif.dev@kas.sa`, `hani@kas.sa`, `n.alshetwi@kas.sa`).
 * - Never prints, logs, or writes any plaintext password to disk.
 * - Original static hashes in `KAS_EMPLOYEE_PASSWORD_HASHES` remain active alongside the vault cipher.
 */

import fs from 'node:fs';
import crypto from 'node:crypto';
import { extractKasEmployeeMetadata } from './lib/kasSessionBridge.mjs';

function loadEnv() {
  const env = { ...process.env };
  for (const file of ['.env', '.env.local']) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (val) env[key] = val;
    }
  }
  return env;
}

function generateStrongVaultPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*+=';
  const all = upper + lower + digits + symbols;
  const pick = (s) => s[crypto.randomInt(0, s.length)];
  const chars = [
    pick(upper), pick(upper), pick(upper),
    pick(lower), pick(lower), pick(lower),
    pick(digits), pick(digits), pick(digits),
    pick(symbols), pick(symbols), pick(symbols),
    pick(all), pick(all),
  ];
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return `Ks${chars.join('')}`;
}

async function encryptHrVaultSecret(serviceKey, plainPassword) {
  const rawHash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${serviceKey}|KAS-HR-CRED-VAULT-AESGCM-V1`)
  );
  const key = await crypto.subtle.importKey('raw', rawHash, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plainPassword)
  );
  return `enc_v1:${Buffer.from(iv).toString('hex')}:${Buffer.from(new Uint8Array(cipherBuf)).toString('hex')}`;
}

const env = loadEnv();
const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || '';
if (!supabaseUrl || !serviceKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const PROTECTED_EXECS = new Set([
  'khalid@kas.sa',
  'a.salif.dev@kas.sa',
  'hani@kas.sa',
  'n.alshetwi@kas.sa',
]);
const EXCLUDED = new Set([
  'o.saeed.hospitality@kas.sa',
  'mustafa.marketing@kas.sa',
]);

const empMeta = extractKasEmployeeMetadata(fs.readFileSync('src/config/kasAllowedEmails.ts', 'utf8'));
const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  'Content-Type': 'application/json',
};

const authUsersResp = await fetch(`${supabaseUrl}/auth/v1/admin/users?page=1&per_page=200`, { headers });
const authUsersBody = await authUsersResp.json();
const authUserByEmail = new Map(
  (authUsersBody.users || []).map((u) => [String(u.email || '').toLowerCase(), u])
);

const rowsResp = await fetch(
  `${supabaseUrl}/rest/v1/kas_allowed_emails?is_excluded=eq.false&select=id,email,username,full_name_ar,job_title_ar,company_id,department_id,payload&limit=200`,
  { headers }
);
const allowedRows = await rowsResp.json();
const rowByEmail = new Map(
  (Array.isArray(allowedRows) ? allowedRows : []).map((r) => [String(r.email || '').toLowerCase(), r])
);

let seededCount = 0;
let alreadySeededCount = 0;

for (const [email, meta] of Object.entries(empMeta)) {
  if (PROTECTED_EXECS.has(email) || EXCLUDED.has(email)) continue;
  const existingRow = rowByEmail.get(email);
  if (existingRow?.payload?.hr_vault_cipher) {
    alreadySeededCount += 1;
    continue;
  }

  const pwd = generateStrongVaultPassword();
  const cipher = await encryptHrVaultSecret(serviceKey, pwd);
  const nextPayload = {
    ...(existingRow?.payload || {}),
    hr_vault_cipher: cipher,
    vault_ready_at: new Date().toISOString(),
  };

  if (existingRow) {
    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/kas_allowed_emails?email=ilike.${encodeURIComponent(email)}`,
      {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify({
          company_id: meta.company_id,
          department_id: meta.department_id,
          job_title_ar: meta.role,
          payload: nextPayload,
        }),
      }
    );
    if (!patchRes.ok) {
      throw new Error(`Failed PATCH kas_allowed_emails for ${email}: HTTP ${patchRes.status}`);
    }
  }

  const authUser = authUserByEmail.get(email);
  if (authUser?.id) {
    const putAuth = await fetch(`${supabaseUrl}/auth/v1/admin/users/${authUser.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        password: pwd,
        email_confirm: true,
        app_metadata: {
          ...(authUser.app_metadata || {}),
          provisioned_by: 'kas-session-bridge',
          company_id: meta.company_id,
          department_id: meta.department_id,
          role: meta.role,
        },
      }),
    });
    if (!putAuth.ok) {
      throw new Error(`Failed PUT auth user for ${email}: HTTP ${putAuth.status}`);
    }
  } else {
    const postAuth = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email,
        password: pwd,
        email_confirm: true,
        app_metadata: {
          provisioned_by: 'kas-session-bridge',
          company_id: meta.company_id,
          department_id: meta.department_id,
          role: meta.role,
        },
      }),
    });
    if (!postAuth.ok) {
      throw new Error(`Failed POST auth user for ${email}: HTTP ${postAuth.status}`);
    }
  }

  seededCount += 1;
}

console.log(
  `[OK] Encrypted HR/IAM password vault ready: newly seeded=${seededCount}, already active=${alreadySeededCount} (zero plaintext logged).`
);

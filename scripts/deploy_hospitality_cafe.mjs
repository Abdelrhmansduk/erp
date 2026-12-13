#!/usr/bin/env node
/**
 * Deploys the standalone Hospitality Tablet Edge Worker (`kas-hospitality-cafe` -> `cafe.kas-erp.com`)
 * and pushes encrypted runtime secrets (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) from `.env.local`
 * to Cloudflare Workers Secrets API without storing any secret in tracked files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();

function loadLocalEnv() {
  const vars = {};
  for (const file of ['.env', '.env.local']) {
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full)) continue;
    for (const line of fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) vars[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return vars;
}

const env = loadLocalEnv();
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || env.CLOUDFLARE_ACCOUNT_ID || '';
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_API_TOKEN || '';
const SUPABASE_URL = process.env.SUPABASE_URL || env.SUPABASE_URL || env.VITE_SUPABASE_URL || '';
const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY || env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
const JWKS_URL = process.env.SUPABASE_JWKS_URL || env.SUPABASE_JWKS_URL || '';
const SCRIPT_NAME = 'kas-hospitality-cafe';

if (!ACCOUNT_ID || !API_TOKEN) {
  console.error('[FAILED] Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN in environment / .env.local');
  process.exit(1);
}

console.log('[1/3] Building hospitality tablet bundle...');
execSync('npm run hospitality:build', { stdio: 'inherit' });

console.log('[2/3] Deploying kas-hospitality-cafe Worker & static assets to cafe.kas-erp.com...');
execSync('npx wrangler deploy --config cloudflare/hospitality/wrangler.jsonc', {
  stdio: 'inherit',
  env: { ...process.env, CLOUDFLARE_API_TOKEN: API_TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID, WRANGLER_HIDE_BANNER: 'true' },
});

async function putSecret(name, text) {
  if (!text) return;
  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}/secrets`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name, text, type: 'secret_text' }),
    }
  );
  const data = await resp.json().catch(() => ({ success: false }));
  if (!resp.ok || !data.success) {
    throw new Error(`Failed to set secret ${name}: ${JSON.stringify(data.errors || resp.status)}`);
  }
  console.log(`[DONE] Secret encrypted on ${SCRIPT_NAME}: ${name}`);
}

console.log('[3/3] Encrypting runtime secrets on kas-hospitality-cafe...');
await putSecret('SUPABASE_URL', SUPABASE_URL);
await putSecret('SUPABASE_PUBLISHABLE_KEY', PUBLISHABLE_KEY);
await putSecret('SUPABASE_SECRET_KEY', SERVICE_KEY);
await putSecret('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);
await putSecret('SUPABASE_JWKS_URL', JWKS_URL);
console.log('[DONE] cafe.kas-erp.com deployment complete.');

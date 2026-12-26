/**
 * apply_role_and_moath_rls.mjs
 * ----------------------------
 * Applies `supabase/migrations/20261226153000_employee_role_and_moath_customers_rls.sql`
 * to live Supabase PostgreSQL and verifies all 22 `public.rec_*` tables and row counts.
 * Zero hardcoded secrets.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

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

const env = loadEnv();
const dbCandidates = [env.DATABASE_URL, env.DIRECT_DATABASE_URL].filter(Boolean);
const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || '';
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || '';
const migrationPath = path.resolve(
  'supabase',
  'migrations',
  '20261226153000_employee_role_and_moath_customers_rls.sql'
);

let applied = false;
for (const dbUrl of dbCandidates) {
  const host = `${new URL(dbUrl).hostname}:${new URL(dbUrl).port}`;
  try {
    execFileSync('supabase', ['db', 'query', '--db-url', dbUrl, '--file', migrationPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    console.log(`[OK] Employee-role & Moath-only RLS policies applied live on ${host}`);
    applied = true;
    break;
  } catch (err) {
    const msg = String(err?.stderr || err?.message || '').replace(/postgresql:\/\/[^\s"']+/gi, '[REDACTED]');
    console.warn(`[WARN] ${host} notice: ${msg}`);
  }
}

if (!applied) {
  console.error('[ERROR] Failed to apply RLS migration.');
  process.exit(1);
}

const manifest = JSON.parse(
  fs.readFileSync(path.resolve('public', 'data', 'alsafeer-22-tables', 'manifest.json'), 'utf8')
);
const supa = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
let grandTotal = 0;
for (const tbl of manifest.tables) {
  const { count, error } = await supa
    .from(tbl.key)
    .select('*', { count: 'exact', head: true })
    .eq('company_id', 'SAF');
  if (error) {
    console.error(`[ERROR] Verify failed on ${tbl.key}:`, error.message);
    process.exit(1);
  }
  grandTotal += count || 0;
}
console.log(`[OK] Verified all ${manifest.tables.length} live PostgreSQL tables (${grandTotal} SAF rows).`);

/**
 * push_alsafeer_22_tables_to_supabase.mjs
 * ---------------------------------------
 * Applies `supabase/migrations/20261224220000_alsafeer_22_tables_rls.sql` to the live
 * Supabase PostgreSQL database and uploads all 22 Al-Safeer Al-Masi (`SAF` ONLY) tables
 * from `public/data/alsafeer-22-tables/*.json`.
 * Never logs or hardcodes any credentials.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

function loadDotEnvFiles() {
  const env = { ...process.env };
  for (const file of ['.env', '.env.local']) {
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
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

const env = loadDotEnvFiles();
const dbCandidates = [env.DATABASE_URL, env.DIRECT_DATABASE_URL].filter(Boolean);
const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || '';
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || '';

if (dbCandidates.length === 0 || !supabaseUrl || !serviceKey) {
  console.error('Missing DATABASE_URL / SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const MIGRATION_FILE = path.resolve('supabase', 'migrations', '20261224220000_alsafeer_22_tables_rls.sql');
const BUNDLE_DIR = path.resolve('public', 'data', 'alsafeer-22-tables');

console.log('[1/3] Applying 22-table SAF-isolated schema & RLS migration to live PostgreSQL...');
let migrationApplied = false;
for (const candidateUrl of dbCandidates) {
  const hostLabel = new URL(candidateUrl).hostname + ':' + new URL(candidateUrl).port;
  try {
    execFileSync('supabase', ['db', 'query', '--db-url', candidateUrl, '--file', MIGRATION_FILE], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    console.log(`[OK] Schema & RLS policies applied via ${hostLabel}`);
    migrationApplied = true;
    break;
  } catch (err) {
    const safeStdout = String(err?.stdout || '').replace(/postgresql:\/\/[^\s"']+/gi, '[REDACTED_URL]');
    const safeStderr = String(err?.stderr || '').replace(/postgresql:\/\/[^\s"']+/gi, '[REDACTED_URL]');
    console.warn(`[WARN] Connection via ${hostLabel} failed: ${safeStdout} ${safeStderr}`);
  }
}

if (!migrationApplied) {
  console.error('[ERROR] Could not apply DDL migration via available DB endpoints.');
  process.exit(1);
}

const activeDbUrl = dbCandidates[0];
try {
  execFileSync('supabase', ['db', 'query', '--db-url', activeDbUrl, "NOTIFY pgrst, 'reload schema';"], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch {
  // ignore notify warning
}

// Wait briefly for PostgREST schema cache reload
await new Promise((r) => setTimeout(r, 3000));

const TABLE_CONFLICT_KEYS = [
  { key: 'rec_branches', conflict: ['company_id', 'branch_name_ar'] },
  { key: 'rec_foreign_agents', conflict: ['company_id', 'agent_name'] },
  { key: 'rec_mediation_offers', conflict: ['company_id', 'offer_key'] },
  { key: 'rec_employee_productivity', conflict: ['company_id', 'employee_name_ar'] },
  { key: 'rec_housing_shelters', conflict: ['company_id', 'shelter_category_ar'] },
  { key: 'rec_housing_residents', conflict: ['company_id', 'serial_no'] },
  { key: 'rec_mediation_contracts', conflict: ['company_id', 'contract_no'] },
  { key: 'rec_contract_cancellations', conflict: ['company_id', 'contract_no'] },
  { key: 'rec_delay_penalties', conflict: ['company_id', 'row_no'] },
  { key: 'rec_contract_liquidity', conflict: ['company_id', 'row_no'] },
  { key: 'rec_contract_followups', conflict: ['company_id', 'contract_no'] },
  { key: 'rec_contract_warranties', conflict: ['company_id', 'contract_no'] },
  { key: 'rec_contract_alternatives', conflict: ['company_id', 'record_seq'] },
  { key: 'rec_customers', conflict: ['company_id', 'customer_key'] },
  { key: 'rec_customer_contacts', conflict: ['company_id', 'contact_seq'] },
  { key: 'rec_applicants', conflict: ['company_id', 'applicant_key'] },
  { key: 'rec_visas', conflict: ['company_id', 'visa_no', 'contract_no'] },
  { key: 'rec_arrivals', conflict: ['company_id', 'contract_no'] },
  { key: 'rec_complaints', conflict: ['company_id', 'complaint_no'] },
  { key: 'rec_general_vouchers', conflict: ['company_id', 'voucher_no'] },
  { key: 'rec_revenues_expenses', conflict: ['company_id', 'row_no'] },
  { key: 'rec_financial_records', conflict: ['company_id', 'record_key'] },
];

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

console.log('[2/3] Bulk-uploading all 22 tables (SAF ONLY) to live Supabase PostgreSQL...');

let totalUploaded = 0;
const BATCH_SIZE = 500;

for (const spec of TABLE_CONFLICT_KEYS) {
  const jsonPath = path.join(BUNDLE_DIR, `${spec.key}.json`);
  const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const dedupMap = new Map();
  for (const r of parsed.rows) {
    const rowWithCompany = { company_id: 'SAF', ...r };
    const cKey = spec.conflict.map((col) => String(rowWithCompany[col] ?? '')).join('||');
    dedupMap.set(cKey, rowWithCompany);
  }
  const uniqueRows = Array.from(dedupMap.values());

  for (let i = 0; i < uniqueRows.length; i += BATCH_SIZE) {
    const batch = uniqueRows.slice(i, i + BATCH_SIZE);
    const { error } = await supabase
      .from(spec.key)
      .upsert(batch, { onConflict: spec.conflict.join(',') });
    if (error) {
      throw new Error(`Upsert error on ${spec.key} (offset ${i}): ${error.message}`);
    }
  }

  const { count, error: countErr } = await supabase
    .from(spec.key)
    .select('*', { count: 'exact', head: true })
    .eq('company_id', 'SAF');
  if (countErr) {
    throw new Error(`Count verification error on ${spec.key}: ${countErr.message}`);
  }

  totalUploaded += count || 0;
  console.log(`  [LIVE DB] ${spec.key.padEnd(28)} -> ${String(count).padStart(5)} rows verified`);
}

console.log(`[3/3] COMPLETE: All 22 PostgreSQL tables live in Supabase with ${totalUploaded} verified SAF rows.`);

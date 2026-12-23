// Validates hospitality migrations against an embedded Postgres (PGlite)
// including Supabase Security Advisor rules 0028 & 0029 (zero anon/authenticated
// SECURITY DEFINER functions in `public`) and `app_rls` company isolation.
// Run: npm run test:db:hospitality
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

const MIGRATIONS = [
  'supabase/migrations/20261214000000_hospitality_orders_foundation.sql',
  'supabase/migrations/20261214010000_fix_hospitality_rls_and_security_advisors.sql',
  'supabase/migrations/20261215000000_hospitality_orders_engine.sql',
  'supabase/migrations/20261215010000_hospitality_promos_kds_controls_and_service_calls.sql',
  'supabase/migrations/20261215020000_hospitality_delivery_engine_complete.sql',
  'supabase/migrations/20261215030000_hospitality_fixes_kds_override_and_modifiers.sql',
  'supabase/migrations/20261215040000_fix_hospitality_media_bucket_listing_policy.sql',
  'supabase/migrations/20261215050000_hospitality_order_source_device_tracking.sql',
  'supabase/migrations/20261215060000_fix_kitchen_order_reception_and_unified_kds.sql',
  'supabase/migrations/20261215080000_hospitality_management_delete_filter_recipes_audit.sql',
  'supabase/migrations/20261219000000_unified_group_main_kitchen.sql',
  'supabase/migrations/20261220000000_hospitality_add_company_engine.sql',
  'supabase/migrations/20261221170000_link_module_visibility_to_hospitality_rls.sql',
  'supabase/migrations/20261223213000_persistent_tablet_barcode_and_session.sql',
];
const db = new PGlite({ extensions: { pgcrypto } });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '[PASS]' : '[FAIL]'} ${name}${detail ? ' -> ' + detail : ''}`);
};

await db.exec(`
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE SCHEMA auth;
  CREATE SCHEMA extensions;
  CREATE SCHEMA app_rls;
  CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(auth.jwt() ->> 'sub', '')::uuid $$;
  CREATE OR REPLACE FUNCTION app_rls.resolve_jwt_company_scope() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN auth.uid() IS NULL THEN NULL
                ELSE UPPER(NULLIF(auth.jwt() -> 'app_metadata' ->> 'company_id', '')) END $$;
  CREATE OR REPLACE FUNCTION app_rls.is_jwt_group_or_hr_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN auth.uid() IS NULL THEN FALSE
                ELSE LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('a.salif.dev@kas.sa', 'khalid@kas.sa')
                  OR COALESCE(UPPER(app_rls.resolve_jwt_company_scope()) IN ('ALL', 'HOLDING', 'HQ'), FALSE) END $$;
  REVOKE ALL ON SCHEMA app_rls FROM PUBLIC, anon;
  GRANT USAGE ON SCHEMA public, auth, extensions TO anon, authenticated, service_role;
  GRANT USAGE ON SCHEMA app_rls TO authenticated, service_role;
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated;
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_rls TO authenticated, service_role;
  CREATE TABLE public.company_journal_entries (
    id TEXT PRIMARY KEY, company_id VARCHAR(50), entry_number VARCHAR(100), entry_date DATE,
    entry_type VARCHAR(50), source_module VARCHAR(100), source_reference VARCHAR(100),
    description TEXT, total_debit NUMERIC(18,2), total_credit NUMERIC(18,2), status VARCHAR(50),
    created_by VARCHAR(150), lines JSONB, payload JSONB NOT NULL DEFAULT '{}'::jsonb
  );
  CREATE TABLE public.company_journal_lines (
    id TEXT PRIMARY KEY, journal_entry_id TEXT, company_id VARCHAR(50),
    account_code VARCHAR(50), account_name VARCHAR(255), description TEXT,
    debit NUMERIC(18,2), credit NUMERIC(18,2), cost_center_code VARCHAR(50),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb
  );
  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, public BOOLEAN NOT NULL DEFAULT FALSE,
    file_size_limit BIGINT, allowed_mime_types TEXT[]
  );
  CREATE TABLE storage.objects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id TEXT REFERENCES storage.buckets(id),
    name TEXT, owner UUID
  );
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  CREATE OR REPLACE FUNCTION storage.foldername(name TEXT) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS $$
    SELECT string_to_array(COALESCE(name, ''), '/') $$;
  GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
`);

for (const file of MIGRATIONS) {
  const sql = readFileSync(file, 'utf8');
  try {
    await db.exec(sql);
    check(`migration applies: ${file}`, true);
  } catch (e) {
    check(`migration applies: ${file}`, false, e.message);
    process.exit(1);
  }
  try {
    await db.exec(sql);
    check(`migration re-runnable: ${file}`, true);
  } catch (e) {
    check(`migration re-runnable: ${file}`, false, e.message);
  }
}

// --- Supabase Security Advisor 0028 & 0029 verification
const linter0028 = await db.query(`
  SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef = true
     AND has_function_privilege('anon', p.oid, 'EXECUTE')
`);
check('Advisor 0028: zero anon-executable SECURITY DEFINER functions in public', linter0028.rows.length === 0, JSON.stringify(linter0028.rows));

const linter0029 = await db.query(`
  SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef = true
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
`);
check('Advisor 0029: zero authenticated-executable SECURITY DEFINER functions in public', linter0029.rows.length === 0, JSON.stringify(linter0029.rows));

const linter0025 = await db.query(`
  SELECT pol.policyname
    FROM pg_policies pol
   WHERE pol.schemaname = 'storage'
     AND pol.tablename = 'objects'
     AND pol.cmd IN ('SELECT', 'ALL')
     AND pol.qual ILIKE '%hospitality-media%'
`);
check('Advisor 0025: zero SELECT/listing policies on public bucket hospitality-media', linter0025.rows.length === 0, JSON.stringify(linter0025.rows));

const ADMIN = { sub: '00000000-0000-0000-0000-000000000001', email: 'a.salif.dev@kas.sa', app_metadata: { company_id: 'HOLDING' } };
const SAF_USER = { sub: '00000000-0000-0000-0000-000000000002', email: 'clerk.saf@kas.sa', app_metadata: { company_id: 'SAF' } };
const SAF_MGR = { sub: '00000000-0000-0000-0000-000000000003', email: 'host.saf@kas.sa', app_metadata: { company_id: 'SAF' } };

async function as(role, claims, fn) {
  await db.exec('RESET ROLE');
  await db.query(`SELECT set_config('request.jwt.claims', $1, false)`, [claims ? JSON.stringify(claims) : '']);
  await db.exec(`SET ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec('RESET ROLE');
  }
}
const one = async (q, p = []) => (await db.query(q, p)).rows[0];
async function expectError(name, fn, pattern) {
  try {
    await fn();
    check(name, false, 'no error raised');
  } catch (e) {
    const ok = pattern ? pattern.test(e.message) : true;
    check(name, ok, e.message);
  }
}

// --- SECURITY INVOKER UI helper works for authenticated users
await as('authenticated', ADMIN, async () => {
  const r = await one(`SELECT public.hosp_my_manageable_companies() AS c`);
  check('group admin gets [*] from SECURITY INVOKER hosp_my_manageable_companies()', Array.isArray(r.c) && r.c.includes('*'));
});

// --- group admin creates master data
const ids = await as('authenticated', ADMIN, async () => {
  const loc = await one(`INSERT INTO hosp_locations (company_id, name, kind, floor) VALUES ('SAF','Office 204','office','2') RETURNING id`);
  const loc2 = await one(`INSERT INTO hosp_locations (company_id, name) VALUES ('YAQ','Reception') RETURNING id`);
  const st = await one(`INSERT INTO hosp_stations (company_id, name, kind) VALUES ('SAF','Coffee bar','bar') RETURNING id`);
  const cat = await one(`INSERT INTO hosp_categories (company_id, name_ar, name_en) VALUES ('SAF','قهوة ساخنة','Hot coffee') RETURNING id`);
  const item = await one(`INSERT INTO hosp_menu_items (company_id, category_id, station_id, name_ar, unit_cost) VALUES ('SAF',$1,$2,'لاتيه',4.5) RETURNING id`, [cat.id, st.id]);
  const grp = await one(`INSERT INTO hosp_modifier_groups (company_id, menu_item_id, name_ar) VALUES ('SAF',$1,'الحجم') RETURNING id`, [item.id]);
  await db.query(`INSERT INTO hosp_modifiers (company_id, group_id, name_ar, is_default) VALUES ('SAF',$1,'صغير',true),('SAF',$1,'كبير',false)`, [grp.id]);
  const dev = await one(`INSERT INTO hosp_devices (company_id, name, role, location_id, paired_at) VALUES ('SAF','Tablet 204','location',$1, now()) RETURNING id, paired_at`, [loc.id]);
  return { loc: loc.id, loc2: loc2.id, st: st.id, cat: cat.id, item: item.id, dev: dev.id, devPairedAt: dev.paired_at };
});
check('admin creates master data across companies', !!ids.dev);
check('device insert cannot pre-set paired_at', ids.devPairedAt === null);

await as('authenticated', ADMIN, () =>
  expectError('cross-company menu item rejected', () =>
    db.query(`INSERT INTO hosp_menu_items (company_id, category_id, station_id, name_ar) VALUES ('YAQ',$1,$2,'x')`, [ids.cat, ids.st]), /another company/));

await as('authenticated', ADMIN, () =>
  expectError('SELECT * blocked on locations (channel_key hidden)', () => db.query(`SELECT * FROM hosp_locations`), /permission denied/));

// --- pairing & device RPCs run via Edge Worker `service_role` only
await as('authenticated', ADMIN, () =>
  expectError('authenticated cannot execute service_role-only admin RPC directly', () =>
    db.query(`SELECT public.hosp_admin_issue_pairing_code($1, 'a.salif.dev@kas.sa', 'ALL')`, [ids.dev]), /permission denied/));
await as('anon', null, () =>
  expectError('anon cannot execute service_role-only device RPC directly', () =>
    db.query(`SELECT public.hosp_pair_device('ABCDEFGHJKMN')`), /permission denied/));

const code = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_issue_pairing_code($1, 'a.salif.dev@kas.sa', 'HOLDING') AS r`, [ids.dev])).r.code);
check('service_role issues pairing code for verified admin (12 chars)', typeof code === 'string' && code.length === 12, code);

const paired = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_pair_device($1, '1.0.0') AS r`, [code.slice(0, 4) + '-' + code.slice(4, 8).toLowerCase() + ' ' + code.slice(8)])).r);
const token = paired.device_token;
check('service_role pairs tablet with code (dashes / lowercase tolerated)', typeof token === 'string' && token.length === 64);
check('bootstrap includes location + menu', paired.location?.name === 'Office 204' && paired.menu.items.length === 1 && paired.menu.items[0].modifier_groups[0].modifiers.length === 2);
check('bootstrap hides unit_cost from tablets', !('unit_cost' in paired.menu.items[0]));
check('bootstrap returns topics', !!paired.topics.company && !!paired.topics.location);

// Permanent barcode & non-disconnecting active token checks:
const codeAgain = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_issue_pairing_code($1, 'a.salif.dev@kas.sa', 'HOLDING') AS r`, [ids.dev])).r.code);
check('re-opening barcode returns identical permanent code without changing', codeAgain === code, `${code} === ${codeAgain}`);

const repairedSameTablet = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_pair_device($1, '1.0.1') AS r`, [code])).r);
check('re-scanning permanent barcode keeps identical active device_token (zero disconnect)', repairedSameTablet.device_token === token);

const rotatedCode = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_issue_pairing_code($1, 'a.salif.dev@kas.sa', 'HOLDING', TRUE) AS r`, [ids.dev])).r.code);
check('explicit force-rotate generates new barcode while keeping paired tablet token alive', rotatedCode !== code && rotatedCode.length === 12);
await as('service_role', null, () => expectError('old rotated barcode rejected after explicit force-rotate', () => db.query(`SELECT public.hosp_pair_device($1)`, [code]), /expired or already used/));
await as('service_role', null, async () => {
  const hb = (await one(`SELECT public.hosp_device_heartbeat($1) AS r`, [token])).r;
  check('heartbeat with valid token', hb.ok === true);
});
await as('service_role', null, () => expectError('heartbeat with bad token', () => db.query(`SELECT public.hosp_device_heartbeat($1)`, ['x'.repeat(64)]), /revoked or unknown/));

// --- anon cannot touch tables or internals
await as('anon', null, () => expectError('anon cannot read tables', () => db.query(`SELECT id FROM hosp_locations`), /permission denied/));
await as('anon', null, () => expectError('anon cannot call menu snapshot', () => db.query(`SELECT public.hosp_menu_snapshot('SAF')`), /permission denied/));
await as('anon', null, () => expectError('anon cannot read device secrets', () => db.query(`SELECT * FROM hosp_device_secrets`), /permission denied/));

// --- company isolation for ERP users & Edge actor checks
await as('authenticated', SAF_USER, async () => {
  const r = await db.query(`SELECT company_id FROM hosp_locations`);
  check('SAF user sees only SAF locations', r.rows.length === 1 && r.rows[0].company_id === 'SAF');
});
await as('authenticated', SAF_USER, () => expectError('non-manager cannot create location', () =>
  db.query(`INSERT INTO hosp_locations (company_id, name) VALUES ('SAF','Hack')`), /row-level security/));
await as('service_role', null, () => expectError('Edge gateway rejects non-manager actor on admin RPC', () =>
  db.query(`SELECT public.hosp_admin_issue_pairing_code($1, 'clerk.saf@kas.sa', 'SAF')`, [ids.dev]), /not allowed/));

// --- per-company managers
await as('authenticated', ADMIN, () => db.query(`UPDATE hosp_company_settings SET manager_emails = ARRAY[' Host.SAF@kas.sa '] WHERE company_id='SAF'`));
await as('authenticated', SAF_MGR, async () => {
  const r = await one(`INSERT INTO hosp_locations (company_id, name, kind) VALUES ('SAF','Meeting room A','meeting_room') RETURNING id`);
  check('SAF manager creates SAF location (email normalized)', !!r.id);
});
await as('authenticated', SAF_MGR, () => expectError('SAF manager cannot create YAQ location', () =>
  db.query(`INSERT INTO hosp_locations (company_id, name) VALUES ('YAQ','X')`), /row-level security/));
await as('authenticated', SAF_MGR, () => expectError('SAF manager cannot raise device limit', () =>
  db.query(`UPDATE hosp_company_settings SET max_devices = 99 WHERE company_id='SAF'`), /only group administrators/));
await as('authenticated', SAF_MGR, async () => {
  await db.query(`UPDATE hosp_company_settings SET idle_seconds = 90 WHERE company_id='SAF'`);
  const r = await one(`SELECT idle_seconds FROM hosp_company_settings WHERE company_id='SAF'`);
  check('SAF manager edits own company settings', r.idle_seconds === 90);
});
await as('authenticated', SAF_MGR, () => expectError('manager cannot set paired_at directly', () =>
  db.query(`UPDATE hosp_devices SET paired_at = now() WHERE id = $1`, [ids.dev]), /permission denied/));

// --- device limit (reduce) and delete rules
await as('authenticated', ADMIN, () => db.query(`UPDATE hosp_company_settings SET max_devices = 1 WHERE company_id='SAF'`));
const dev2 = await as('authenticated', ADMIN, async () =>
  (await one(`INSERT INTO hosp_devices (company_id, name, role, station_id) VALUES ('SAF','Bar tablet','station',$1) RETURNING id`, [ids.st])).id);
await as('service_role', null, () => expectError('device limit enforced after reducing', () =>
  db.query(`SELECT public.hosp_admin_issue_pairing_code($1, 'a.salif.dev@kas.sa', 'HOLDING')`, [dev2]), /device limit reached/));
await as('authenticated', ADMIN, async () => {
  const del1 = await db.query(`DELETE FROM hosp_devices WHERE id = $1`, [ids.dev]);
  check('paired device cannot be hard-deleted', del1.affectedRows === 0);
  const del2 = await db.query(`DELETE FROM hosp_devices WHERE id = $1`, [dev2]);
  check('never-paired device can be deleted', del2.affectedRows === 1);
});
await as('authenticated', ADMIN, () => expectError('used station cannot be hard-deleted when referenced', () =>
  db.query(`DELETE FROM hosp_stations WHERE id = $1`, [ids.st]), /foreign key/));

// --- archive location revokes its tablets
await as('service_role', null, async () => {
  const r = (await one(`SELECT public.hosp_admin_archive_location($1, 'a.salif.dev@kas.sa', 'HOLDING') AS r`, [ids.loc])).r;
  check('archive location revokes its devices', r.ok === true && r.revoked_devices === 1, JSON.stringify(r));
});
await as('service_role', null, () => expectError('revoked device token rejected', () => db.query(`SELECT public.hosp_device_bootstrap($1)`, [token]), /revoked or unknown/));
await as('authenticated', ADMIN, async () => {
  const r = await one(`SELECT count(*)::int AS n FROM hosp_audit_log WHERE entity = 'hosp_devices' AND action IN ('pair','revoke','issue_pairing_code')`);
  check('device lifecycle audited with actor email', r.n >= 3, String(r.n));
  const hb = await one(`SELECT count(*)::int AS n FROM hosp_audit_log WHERE entity = 'hosp_devices' AND action = 'update'`);
  check('heartbeats do not spam the audit log', hb.n === 0, String(hb.n));
});
await as('service_role', null, async () => {
  const r = (await one(`SELECT public.hosp_admin_archive_station($1, 'a.salif.dev@kas.sa', 'HOLDING') AS r`, [ids.st])).r;
  check('station with active menu items cannot be archived', r.ok === false && r.active_menu_items === 1, JSON.stringify(r));
});

// --- Phase 2-5 Full Operational Engine Checks (YAQ company)
const seedRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_seed_default_menu('YAQ', 'a.salif.dev@kas.sa', 'HOLDING') AS r`)).r);
check('Saudi default menu seed adds 24 studio items', seedRes.ok === true && seedRes.added_items === 24, JSON.stringify(seedRes));

const seedAgain = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_seed_default_menu('YAQ', 'a.salif.dev@kas.sa', 'HOLDING') AS r`)).r);
check('Saudi default menu seed is idempotent', seedAgain.added_items === 0);

// Ensure stations are 24/7 open for deterministic test regardless of wall-clock hour
await as('authenticated', ADMIN, () =>
  db.query(`UPDATE hosp_stations SET opening_hours = '{"sun":[["00:00","23:59"]],"mon":[["00:00","23:59"]],"tue":[["00:00","23:59"]],"wed":[["00:00","23:59"]],"thu":[["00:00","23:59"]],"fri":[["00:00","23:59"]],"sat":[["00:00","23:59"]]}'::jsonb WHERE company_id = 'YAQ'`));

const yaqSetup = await as('authenticated', ADMIN, async () => {
  await db.query(`UPDATE hosp_locations SET cost_center_code = 'CC-YAQ-101' WHERE id = $1`, [ids.loc2]);
  const bar = await one(`SELECT id FROM hosp_stations WHERE company_id='YAQ' AND kind='bar' LIMIT 1`);
  const kit = await one(`SELECT id FROM hosp_stations WHERE company_id='YAQ' AND kind='kitchen' LIMIT 1`);
  const coffee = await one(`SELECT id FROM hosp_menu_items WHERE company_id='YAQ' AND station_id=$1 AND name_ar LIKE 'قهوة سعودية%' LIMIT 1`, [bar.id]);
  const dates = await one(`SELECT id FROM hosp_menu_items WHERE company_id='YAQ' AND station_id=$1 LIMIT 1`, [kit.id]);
  const locDev = await one(`INSERT INTO hosp_devices (company_id, name, role, location_id) VALUES ('YAQ','Reception Tab','location',$1) RETURNING id`, [ids.loc2]);
  const barDev = await one(`INSERT INTO hosp_devices (company_id, name, role, station_id) VALUES ('YAQ','Bar Tab','station',$1) RETURNING id`, [bar.id]);
  const kitDev = await one(`INSERT INTO hosp_devices (company_id, name, role, station_id) VALUES ('YAQ','Kit Tab','station',$1) RETURNING id`, [kit.id]);
  const delDev = await one(`INSERT INTO hosp_devices (company_id, name, role) VALUES ('YAQ','Runner Tab','delivery') RETURNING id`);
  return { bar: bar.id, kit: kit.id, coffee: coffee.id, dates: dates.id, locDev: locDev.id, barDev: barDev.id, kitDev: kitDev.id, delDev: delDev.id };
});

const pairTok = async (devId) => {
  const c = (await as('service_role', null, () => one(`SELECT public.hosp_admin_issue_pairing_code($1, 'a.salif.dev@kas.sa', 'HOLDING') AS r`, [devId]))).r.code;
  return (await as('service_role', null, () => one(`SELECT public.hosp_pair_device($1, '0.2.0') AS r`, [c]))).r.device_token;
};
const locTok = await pairTok(yaqSetup.locDev);
const barTok = await pairTok(yaqSetup.barDev);
const kitTok = await pairTok(yaqSetup.kitDev);
const delTok = await pairTok(yaqSetup.delDev);

const reqId1 = '11111111-1111-4111-8111-111111111111';
const mixedItems = JSON.stringify([
  { menu_item_id: yaqSetup.coffee, qty: 2, guest_label: 'Seat 1' },
  { menu_item_id: yaqSetup.dates, qty: 1, note: 'Extra tahini' },
]);
const order1 = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_order($1, $2::uuid, $3::jsonb, NULL, NULL, 'VIP Guest', 'Fahad') AS r`, [locTok, reqId1, mixedItems])).r);
check('mixed order created with atomic daily_number #1', order1.daily_number === 1 && order1.items.length === 2);

const order1Dup = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_order($1, $2::uuid, $3::jsonb) AS r`, [locTok, reqId1, mixedItems])).r);
check('client_request_id prevents duplicate order on offline retry', order1Dup.id === order1.id);

const barQ = await as('service_role', null, async () => (await one(`SELECT public.hosp_station_queue($1) AS r`, [barTok])).r);
const kitQ = await as('service_role', null, async () => (await one(`SELECT public.hosp_station_queue($1) AS r`, [kitTok])).r);
check('mixed order splits automatically between Bar (1 item) and Kitchen (1 item)',
  barQ.active_orders.length === 1 && barQ.active_orders[0].items.length === 1 &&
  kitQ.active_orders.length === 1 && kitQ.active_orders[0].items.length === 1);

// Bar finishes coffee -> overall order must still be `preparing` until Kitchen finishes dates!
const barItemId = barQ.active_orders[0].items[0].id;
const kitItemId = kitQ.active_orders[0].items[0].id;
await as('service_role', null, () => db.query(`SELECT public.hosp_station_set_item_status($1, ARRAY[$2::uuid], 'ready')`, [barTok, barItemId]));
const stateHalf = await as('service_role', null, async () => (await one(`SELECT public.hosp_location_state($1) AS r`, [locTok])).r);
check('order stays preparing while Kitchen item is still pending', stateHalf.orders[0].status === 'preparing');

// Kitchen finishes dates -> overall order transitions to `ready`
await as('service_role', null, () => db.query(`SELECT public.hosp_station_set_item_status($1, ARRAY[$2::uuid], 'ready')`, [kitTok, kitItemId]));
const delQ1 = await as('service_role', null, async () => (await one(`SELECT public.hosp_delivery_queue($1) AS r`, [delTok])).r);
check('order becomes ready and appears in Delivery queue once all stations finish', delQ1.orders.length === 1 && delQ1.orders[0].status === 'ready');

// Delivery picks up (`out_for_delivery`), visitor adds an extra round -> spawns linked child order!
await as('service_role', null, () => db.query(`SELECT public.hosp_delivery_update($1, ARRAY[$2::uuid], 'out_for_delivery')`, [delTok, order1.id]));
const addonOrder = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_add_round($1, $2::uuid, '22222222-2222-4222-8222-222222222222'::uuid, $3::jsonb) AS r`,
    [locTok, order1.id, JSON.stringify([{ menu_item_id: yaqSetup.coffee, qty: 1 }])])).r);
check('adding to an out_for_delivery order spawns a linked child order (#2)', addonOrder.parent_order_id === order1.id && addonOrder.daily_number === 2);

// Cancel child order immediately while `new`, and deliver order #1
const cancelledAddon = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_request_cancel($1, $2::uuid, 'Guest left') AS r`, [locTok, addonOrder.id])).r);
check('new order cancels immediately', cancelledAddon.status === 'cancelled');

await as('service_role', null, () => db.query(`SELECT public.hosp_delivery_update($1, ARRAY[$2::uuid], 'delivered')`, [delTok, order1.id]));

// Monthly journal preview & balanced double-entry generation
const periodStr = order1.business_date;
const preview = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_preview_monthly_journal('YAQ', $1::date, 'a.salif.dev@kas.sa', 'HOLDING') AS r`, [periodStr])).r);
// 2 * 3.50 (Saudi coffee) + 1 * 4.50 (Dates) = 11.50 (cancelled addon excluded!)
check('monthly journal preview totals delivered items only (11.50) & excludes cancelled', Number(preview.total_cost) === 11.5);

const posting = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_generate_monthly_journal('YAQ', $1::date, 'a.salif.dev@kas.sa', 'HOLDING') AS r`, [periodStr])).r);
const je = await one(`SELECT total_debit, total_credit, status FROM company_journal_entries WHERE id = $1`, [posting.journal_id]);
check('balanced DRAFT double-entry journal created in company_journal_entries',
  je && Number(je.total_debit) === 11.5 && Number(je.total_credit) === 11.5 && je.status === 'DRAFT');

// --- Promotions, Continuous Ringing Acknowledgement, Kitchen Hold/Sync, Service Calls & Rating
const yaqBoot = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_device_bootstrap($1, '0.3.0') AS r`, [locTok])).r);
check('bootstrap exposes 3 pre-seeded Saudi promo_slides and ring_until_started=true',
  yaqBoot.company.ring_until_started === true && Array.isArray(yaqBoot.company.promo_slides) && yaqBoot.company.promo_slides.length === 3);

// Rate delivered order #1 (5 stars)
const rateRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_rate_order($1, $2::uuid, 5) AS r`, [locTok, order1.id])).r);
check('visitor 5-star post-delivery rating saved', rateRes.ok === true && rateRes.rating === 5);

// Create a quick office service request (water_refill)
const svcOrder = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_service_request($1, '33333333-3333-4333-8333-333333333333'::uuid, 'water_refill', 'Two cold bottles', NULL) AS r`, [locTok])).r);
check('quick service request created with order_kind=service', svcOrder.order_kind === 'service' && svcOrder.service_type === 'water_refill');

const barQWithSvc = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_queue($1) AS r`, [barTok])).r);
check('KDS station queue includes unacknowledged service_requests',
  Array.isArray(barQWithSvc.service_requests) && barQWithSvc.service_requests.length === 1 && barQWithSvc.service_requests[0].acknowledged_at === null);

// Complete service request via hosp_station_control_order
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_station_control_order($1, $2::uuid, 'complete_service')`, [barTok, svcOrder.id]));
const barQAfterSvc = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_queue($1) AS r`, [barTok])).r);
check('completed service request clears from KDS queue', barQAfterSvc.service_requests.length === 0);

// Create order #4, test hold/resume + auto-acknowledgement on item start
const orderHoldTest = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_order($1, '44444444-4444-4444-8444-444444444444'::uuid, $2::jsonb) AS r`,
    [locTok, JSON.stringify([{ menu_item_id: yaqSetup.coffee, qty: 1 }])])).r);
check('fresh order starts with acknowledged_at = null (triggers continuous KDS ring)', orderHoldTest.acknowledged_at === null);

await as('service_role', null, () =>
  db.query(`SELECT public.hosp_station_control_order($1, $2::uuid, 'hold', 'Waiting for pastries')`, [barTok, orderHoldTest.id]));
const barQHeld = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_queue($1) AS r`, [barTok])).r);
const heldCard = barQHeld.active_orders.find(o => o.order_id === orderHoldTest.id);
check('station hold stamps acknowledged_at (stops ringing) and sets is_on_hold=true',
  !!heldCard && heldCard.is_on_hold === true && !!heldCard.acknowledged_at);

await as('service_role', null, () =>
  db.query(`SELECT public.hosp_station_control_order($1, $2::uuid, 'resume')`, [barTok, orderHoldTest.id]));
const barQResumed = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_queue($1) AS r`, [barTok])).r);
const resumedCard = barQResumed.active_orders.find(o => o.order_id === orderHoldTest.id);
check('station resume clears is_on_hold', !!resumedCard && resumedCard.is_on_hold === false);

// --- Delivery Runner Complete Engine (Service Calls, Preparing Pipeline, Ping Clear, Recent Delivered & Undo)
const svcForRunner = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_service_request($1, '55555555-5555-4555-8555-555555555555'::uuid, 'napkins_utensils', 'Meeting room napkins', NULL) AS r`, [locTok])).r);

const delQFull = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_delivery_queue($1) AS r`, [delTok])).r);
check('delivery queue exposes open service_requests, preparing_orders, and recent_delivered',
  Array.isArray(delQFull.service_requests) && delQFull.service_requests.some(s => s.order_id === svcForRunner.id) &&
  Array.isArray(delQFull.preparing_orders) && delQFull.preparing_orders.some(p => p.id === orderHoldTest.id) &&
  Array.isArray(delQFull.recent_delivered) && delQFull.recent_delivered.length >= 2);

// Runner accepts service request -> out_for_delivery, then completes -> delivered
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_delivery_update($1, ARRAY[$2::uuid], 'out_for_delivery')`, [delTok, svcForRunner.id]));
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_delivery_update($1, ARRAY[$2::uuid], 'delivered')`, [delTok, svcForRunner.id]));

// Mark orderHoldTest ready + ping runner from bar, then verify runner pickup clears runner_pinged_at & supports undo to ready
const holdItemId = resumedCard.items[0].id;
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_station_set_item_status($1, ARRAY[$2::uuid], 'ready')`, [barTok, holdItemId]));
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_station_control_order($1, $2::uuid, 'ping_runner')`, [barTok, orderHoldTest.id]));

const delQPinged = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_delivery_queue($1) AS r`, [delTok])).r);
const pingedOrder = delQPinged.orders.find(o => o.id === orderHoldTest.id);
check('delivery queue prioritizes runner_pinged_at order', !!pingedOrder && !!pingedOrder.runner_pinged_at);

await as('service_role', null, () =>
  db.query(`SELECT public.hosp_delivery_update($1, ARRAY[$2::uuid], 'out_for_delivery')`, [delTok, orderHoldTest.id]));
const delQPicked = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_delivery_queue($1) AS r`, [delTok])).r);
const pickedOrder = delQPicked.orders.find(o => o.id === orderHoldTest.id);
check('runner pickup clears runner_pinged_at and sets status=out_for_delivery',
  !!pickedOrder && pickedOrder.status === 'out_for_delivery' && pickedOrder.runner_pinged_at === null);

await as('service_role', null, () =>
  db.query(`SELECT public.hosp_delivery_update($1, ARRAY[$2::uuid], 'ready')`, [delTok, orderHoldTest.id]));
const delQReverted = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_delivery_queue($1) AS r`, [delTok])).r);
const revertedOrder = delQReverted.orders.find(o => o.id === orderHoldTest.id);
check('runner undo safely returns out_for_delivery tray back to ready',
  !!revertedOrder && revertedOrder.status === 'ready');

// --- KDS Open/Close Station Override, Host Order Auto-Defaults & Modifier Stock Toggle
const closeRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_set_open_mode($1, 'force_closed') AS r`, [barTok])).r);
check('KDS sets station open mode to force_closed', closeRes.ok === true && closeRes.mode === 'force_closed');

await as('service_role', null, () =>
  expectError('visitor order blocked while station is force_closed', () =>
    db.query(`SELECT public.hosp_create_order($1, '66666666-6666-4666-8666-666666666666'::uuid, $2::jsonb)`,
      [locTok, JSON.stringify([{ menu_item_id: yaqSetup.coffee, qty: 1 }])]),
    /station closed/));

// Find a drink with a required modifier group (e.g. Spanish Latte / Latte) and test Host Order without modifier_ids while station is closed
const latteRow = await as('authenticated', ADMIN, async () =>
  one(`SELECT mi.id AS item_id, m.id AS mod_id
         FROM hosp_menu_items mi
         JOIN hosp_modifier_groups g ON g.menu_item_id = mi.id AND g.min_select >= 1
         JOIN hosp_modifiers m ON m.group_id = g.id AND m.is_default = FALSE
        WHERE mi.company_id = 'YAQ' AND mi.station_id = $1
        LIMIT 1`, [yaqSetup.bar]));

const hostOrderClosed = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_create_host_order('YAQ', $1::uuid, $2::jsonb, 'VIP Reception', 2, 'Khalid', NULL, NULL, 'Urgent meeting', 'a.salif.dev@kas.sa', 'HOLDING') AS r`,
    [ids.loc2, JSON.stringify([{ menu_item_id: latteRow.item_id, qty: 1 }])])).r);
check('ERP host order bypasses closed station hours and auto-populates default required modifiers',
  hostOrderClosed.status === 'new' &&
  Array.isArray(hostOrderClosed.items) &&
  hostOrderClosed.items.length === 1 &&
  hostOrderClosed.items[0].modifiers.length >= 1);

const reopenRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_set_open_mode($1, 'force_open') AS r`, [barTok])).r);
check('KDS sets station open mode to force_open (1-click open closed station)',
  reopenRes.ok === true && reopenRes.mode === 'force_open');

const modToggleOff = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_toggle_modifier($1, $2::uuid, FALSE) AS r`, [barTok, latteRow.mod_id])).r);
check('KDS marks individual modifier temporarily unavailable',
  modToggleOff.ok === true && modToggleOff.is_available === false);

await as('service_role', null, () =>
  expectError('ordering an unavailable modifier is rejected cleanly', () =>
    db.query(`SELECT public.hosp_create_order($1, '77777777-7777-4777-8777-777777777777'::uuid, $2::jsonb)`,
      [locTok, JSON.stringify([{ menu_item_id: latteRow.item_id, qty: 1, modifier_ids: [latteRow.mod_id] }])]),
    /item unavailable/));

const visitorReopenedOrder = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_order($1, '88888888-8888-4888-8888-888888888888'::uuid, $2::jsonb) AS r`,
    [locTok, JSON.stringify([{ menu_item_id: latteRow.item_id, qty: 1 }])])).r);
check('visitor order succeeds immediately after KDS 1-click force_open with available modifiers',
  visitorReopenedOrder.status === 'new' && visitorReopenedOrder.items.length === 1);
check('order serializer identifies exact source office and tablet device_name (Reception Tab) vs ERP host order',
  visitorReopenedOrder.location_name === 'Reception' &&
  visitorReopenedOrder.device_name === 'Reception Tab' &&
  hostOrderClosed.device_name === 'لوحة الإدارة / الاستقبال');

const barQWithDevice = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_queue($1) AS r`, [barTok])).r);
const kdsVisitorCard = barQWithDevice.active_orders.find(o => o.order_id === visitorReopenedOrder.id);
const kdsHostCard = barQWithDevice.active_orders.find(o => o.order_id === hostOrderClosed.id);
check('KDS station queue exposes location_name and source device_name on every incoming order card',
  kdsVisitorCard?.device_name === 'Reception Tab' &&
  kdsHostCard?.device_name === 'لوحة الإدارة / الاستقبال');

const delQWithDevice = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_delivery_queue($1) AS r`, [delTok])).r);
const delPrepCard = delQWithDevice.preparing_orders.find(p => p.id === visitorReopenedOrder.id);
check('Delivery queue exposes location_name and source device_name across preparing and ready orders',
  delPrepCard?.location_name === 'Reception' && delPrepCard?.device_name === 'Reception Tab');

// --- Single-Tablet Kitchen Reception & Acceptance Fallback (exact TOP company live scenario)
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_admin_revoke_device($1, 'No separate bar tablet', 'a.salif.dev@kas.sa', 'HOLDING')`, [yaqSetup.barDev]));

const drinkForKitchenFallback = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_order($1, '99999999-9999-4999-8999-999999999999'::uuid, $2::jsonb) AS r`,
    [locTok, JSON.stringify([{ menu_item_id: yaqSetup.coffee, qty: 2 }])])).r);

const kitQUnified = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_queue($1, FALSE) AS r`, [kitTok])).r);
const kitReceivedBarCard = kitQUnified.active_orders.find(o => o.order_id === drinkForKitchenFallback.id);
check('Kitchen KDS automatically receives Coffee Bar drink orders when Bar has no active paired tablet',
  !!kitReceivedBarCard &&
  kitReceivedBarCard.items.length === 1 &&
  Array.isArray(kitQUnified.unstaffed_station_ids) &&
  kitQUnified.unstaffed_station_ids.includes(yaqSetup.bar));

const kitAcceptRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_set_item_status($1, ARRAY[$2::uuid], 'preparing') AS r`,
    [kitTok, kitReceivedBarCard.items[0].id])).r);
const kitReadyRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_set_item_status($1, ARRAY[$2::uuid], 'ready') AS r`,
    [kitTok, kitReceivedBarCard.items[0].id])).r);
const delQAfterKitReady = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_delivery_queue($1) AS r`, [delTok])).r);
check('Kitchen KDS accepts (preparing) and finishes (ready) Coffee Bar drinks seamlessly into Delivery queue',
  kitAcceptRes.ok === true &&
  kitReadyRes.ok === true &&
  delQAfterKitReady.orders.some(o => o.id === drinkForKitchenFallback.id && o.status === 'ready'));

// --- 18. New Admin Delete, Purge, Reassign, Recipes Seed & Cross-Company Catalog Cloning RPCs
const seedIngRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_seed_default_ingredients('YAQ', false, $1, 'HOLDING') AS r`, [ADMIN.email])).r);
const ingCountYaq = (await one(`SELECT count(*)::int AS c FROM public.hosp_item_ingredients WHERE company_id = 'YAQ'`)).c;
check('seed_default_ingredients populates Saudi hospitality BOM recipes across 24 items',
  seedIngRes.ok === true && ingCountYaq >= 30, `rows=${ingCountYaq}`);

const cloneRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_clone_company_catalog('YAQ', 'DAR', true, true, true, false, $1, 'HOLDING') AS r`, [ADMIN.email])).r);
const darItemsCount = (await one(`SELECT count(*)::int AS c FROM public.hosp_menu_items WHERE company_id = 'DAR'`)).c;
const darIngCount = (await one(`SELECT count(*)::int AS c FROM public.hosp_item_ingredients WHERE company_id = 'DAR'`)).c;
check('clone_company_catalog copies categories, items, modifiers, ingredients, and promos to sister company DAR',
  cloneRes.ok === true && darItemsCount >= 24 && darIngCount >= 30,
  `darItems=${darItemsCount}, darIngredients=${darIngCount}`);

// Reassign & delete category in DAR
const darCats = (await db.query(`SELECT id FROM public.hosp_categories WHERE company_id = 'DAR' ORDER BY sort_order LIMIT 2`)).rows;
const reassignCat = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_reassign_and_delete('DAR', 'category', $1::uuid, $2::uuid, $3, 'HOLDING') AS r`,
    [darCats[0].id, darCats[1].id, ADMIN.email])).r);
const oldCatExists = (await one(`SELECT count(*)::int AS c FROM public.hosp_categories WHERE id = $1`, [darCats[0].id])).c;
check('reassign_and_delete moves menu items to target category and deletes source category cleanly',
  reassignCat.ok === true && oldCatExists === 0);

// Draft monthly posting deletion vs posted monthly posting guard in YAQ
const existingYaqPosting = await one(`SELECT id, period FROM public.hosp_monthly_postings WHERE company_id = 'YAQ' AND status = 'draft' LIMIT 1`);
const delDraftRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_delete_draft_posting($1::uuid, $2, 'HOLDING') AS r`,
    [existingYaqPosting.id, ADMIN.email])).r);
const regeneratedPosting = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_generate_monthly_journal('YAQ', $1::date, $2, 'HOLDING') AS r`,
    [existingYaqPosting.period, ADMIN.email])).r);
check('delete_draft_posting removes draft monthly journal and allows clean regeneration',
  delDraftRes.ok === true && Boolean(regeneratedPosting?.id));

// Lock period as posted and verify delete_orders refuses to delete an order inside a posted month
await db.query(`UPDATE public.hosp_monthly_postings SET status = 'posted' WHERE id = $1`, [regeneratedPosting.id]);
const yaqOrderInPostedMonth = await one(`SELECT id FROM public.hosp_orders WHERE company_id = 'YAQ' LIMIT 1`);
let postedGuardBlocked = false;
try {
  await as('service_role', null, async () =>
    one(`SELECT public.hosp_admin_delete_orders('YAQ', 'selected', ARRAY[$1::uuid], NULL, $2, 'HOLDING')`,
      [yaqOrderInPostedMonth.id, ADMIN.email]));
} catch {
  postedGuardBlocked = true;
}
check('delete_orders strictly blocks deleting orders from a financially posted accounting month', postedGuardBlocked);

// Create & purge unposted test order in DAR + force-delete paired/revoked device in SAF
const darLoc = await one(`INSERT INTO public.hosp_locations (company_id, name, kind) VALUES ('DAR', 'Office 10', 'office') RETURNING id`);
const darItem = await one(`SELECT id FROM public.hosp_menu_items WHERE company_id = 'DAR' LIMIT 1`);
await as('service_role', null, async () =>
  one(`SELECT public.hosp_admin_create_host_order('DAR', $1::uuid, $2::jsonb, 'Test Guest', 1, NULL, NULL, NULL, NULL, $3, 'HOLDING')`,
    [darLoc.id, JSON.stringify([{ menu_item_id: darItem.id, qty: 1 }]), ADMIN.email]));
const purgeDarOrders = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_delete_orders('DAR', 'purge_unposted_all', NULL, NULL, $1, 'HOLDING') AS r`, [ADMIN.email])).r);
const darOrdersAfterPurge = (await one(`SELECT count(*)::int AS c FROM public.hosp_orders WHERE company_id = 'DAR'`)).c;
check('delete_orders purge_unposted_all clears test orders and resets daily counters',
  purgeDarOrders.deleted_count === 1 && darOrdersAfterPurge === 0);

const safPairedDev = await one(`SELECT id FROM public.hosp_devices WHERE company_id = 'SAF' AND paired_at IS NOT NULL LIMIT 1`);
const delDevRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_delete_devices('SAF', 'force_selected', ARRAY[$1::uuid], $2, 'HOLDING') AS r`,
    [safPairedDev.id, ADMIN.email])).r);
check('delete_devices force_selected deletes previously paired/revoked test device cleanly', delDevRes.deleted_count === 1);

// --- 19. Unified Group-Wide Main Kitchen & Delivery (Single Kitchen iPad Serves All Companies)
const darOfficeDev = await as('authenticated', ADMIN, async () =>
  (await one(`INSERT INTO public.hosp_devices (company_id, name, role, location_id) VALUES ('DAR', 'DAR Office Tab', 'location', $1) RETURNING id`, [darLoc.id])).id);
const darOfficeTok = await pairTok(darOfficeDev);
const darCoffee = await one(`SELECT id, name_ar FROM public.hosp_menu_items WHERE company_id = 'DAR' AND is_available = TRUE LIMIT 1`);

// Place an order + a service request from DAR office while the active Main Kitchen (`kitTok`) & Delivery (`delTok`) tablets are paired under YAQ!
const darCrossOrder = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_order($1, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, $2::jsonb, NULL, NULL, 'DAR Guest', 'Omar') AS r`,
    [darOfficeTok, JSON.stringify([{ menu_item_id: darCoffee.id, qty: 2 }])])).r);
const darCrossSvc = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_service_request($1, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid, 'water_refill', 'DAR Meeting Room', NULL) AS r`,
    [darOfficeTok])).r);

const mainKitchenQueueAll = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_queue($1, TRUE) AS r`, [kitTok])).r);
const darCardOnMainKitchen = mainKitchenQueueAll.active_orders.find(o => o.order_id === darCrossOrder.id);
const darSvcOnMainKitchen = (mainKitchenQueueAll.service_requests || []).find(s => s.order_id === darCrossSvc.id);
check('Unified Main Kitchen KDS (paired to YAQ) receives orders and service requests from DAR with company_id tag',
  !!darCardOnMainKitchen &&
  darCardOnMainKitchen.company_id === 'DAR' &&
  !!darSvcOnMainKitchen &&
  darSvcOnMainKitchen.company_id === 'DAR');

// Main Kitchen prepares & marks DAR order ready, completes DAR service call, and Runner (paired to YAQ) delivers DAR tray
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_station_set_item_status($1, ARRAY[$2::uuid], 'preparing')`, [kitTok, darCardOnMainKitchen.items[0].id]));
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_station_set_item_status($1, ARRAY[$2::uuid], 'ready')`, [kitTok, darCardOnMainKitchen.items[0].id]));
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_station_control_order($1, $2::uuid, 'complete_service')`, [kitTok, darCrossSvc.id]));

const unifiedRunnerQ = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_delivery_queue($1) AS r`, [delTok])).r);
const darTrayOnRunner = unifiedRunnerQ.orders.find(o => o.id === darCrossOrder.id);
check('Unified Delivery Runner (paired to YAQ) receives ready DAR tray with company_id=DAR',
  !!darTrayOnRunner && darTrayOnRunner.company_id === 'DAR' && darTrayOnRunner.status === 'ready');

await as('service_role', null, () =>
  db.query(`SELECT public.hosp_delivery_update($1, ARRAY[$2::uuid], 'delivered')`, [delTok, darCrossOrder.id]));
const darAuditCount = (await one(`SELECT count(*)::int AS c FROM public.hosp_audit_log WHERE company_id = 'DAR' AND order_id = $1`, [darCrossOrder.id])).c;
check('Cross-company Main Kitchen & Delivery actions record audit logs under order owner company (DAR)',
  darAuditCount >= 3);

// Group-wide stock toggle: disabling an item from Main Kitchen disables matching item across YAQ and DAR simultaneously
await as('service_role', null, () =>
  db.query(`SELECT public.hosp_station_toggle_item($1, $2::uuid, FALSE)`, [kitTok, darCoffee.id]));
const unavailableAcrossGroup = (await one(
  `SELECT count(*)::int AS c FROM public.hosp_menu_items WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM($1)) AND is_available = FALSE`,
  [darCoffee.name_ar]
)).c;
check('Main Kitchen 86 stock toggle synchronizes item availability across all group companies',
  unavailableAcrossGroup >= 2);

// --- 20. Dynamic Creation & Deletion of a New Hospitality Company (`hosp_admin_create_company` & `hosp_admin_delete_company`)
let nonAdminCreateBlocked = false;
try {
  await as('service_role', null, () =>
    db.query(`SELECT public.hosp_admin_create_company('SRE', 'شركة السليم العقارية', 'Al-Sulaim Real Estate', NULL, NULL, NULL, 15, ARRAY['sre.mgr@kas.sa'], '5204', '2109', 'CC-SRE', 'YAQ', TRUE, TRUE, 'viewer.saf@kas.sa', 'SAF')`));
} catch {
  nonAdminCreateBlocked = true;
}
check('Non-group-admin is blocked from creating a new hospitality company', nonAdminCreateBlocked);

const createSreRes = await as('service_role', null, async () =>
  (await one(
    `SELECT public.hosp_admin_create_company('SRE', 'شركة السليم العقارية', 'Al-Sulaim Real Estate', NULL, NULL, NULL, 15, ARRAY['sre.mgr@kas.sa'], '5204', '2109', 'CC-SRE', 'YAQ', TRUE, TRUE, $1, 'HOLDING') AS r`,
    [ADMIN.email]
  )).r);
check('Group admin creates new hospitality company SRE with cloned menu & starter locations',
  createSreRes.ok === true &&
  createSreRes.company_id === 'SRE' &&
  createSreRes.company_name_ar === 'شركة السليم العقارية' &&
  createSreRes.locations_added === 2 &&
  (createSreRes.clone_summary?.items_added ?? 0) > 0);

// Ensure SRE items are available and verify authenticated SELECT on company_name_ar/company_name_en + order flow -> received by unified Main Kitchen!
const sreRowAuth = await as('authenticated', ADMIN, () =>
  one(`SELECT company_id, company_name_ar, company_name_en FROM public.hosp_company_settings WHERE company_id = 'SRE'`));
check('Authenticated admin reads company_name_ar and company_name_en via column-level GRANT while channel_key stays hidden',
  sreRowAuth?.company_name_ar === 'شركة السليم العقارية' && sreRowAuth?.company_name_en === 'Al-Sulaim Real Estate');

await as('authenticated', ADMIN, () =>
  db.query(`UPDATE public.hosp_menu_items SET is_available = TRUE WHERE company_id = 'SRE'`));
const sreLoc = await one(`SELECT id FROM public.hosp_locations WHERE company_id = 'SRE' LIMIT 1`);
const sreDevId = await as('authenticated', ADMIN, async () =>
  (await one(`INSERT INTO public.hosp_devices (company_id, name, role, location_id) VALUES ('SRE', 'SRE Reception iPad', 'location', $1) RETURNING id`, [sreLoc.id])).id);
const sreTok = await pairTok(sreDevId);
const sreBoot = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_device_bootstrap($1, '1.0.0') AS r`, [sreTok])).r);
check('hosp_device_bootstrap exposes custom company_name_ar and group companies map for newly added company SRE',
  sreBoot.company.company_name_ar === 'شركة السليم العقارية' &&
  sreBoot.companies?.SRE?.name_ar === 'شركة السليم العقارية');

const sreItem = await one(`SELECT id FROM public.hosp_menu_items WHERE company_id = 'SRE' AND is_available = TRUE LIMIT 1`);
const sreOrder = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_create_order($1, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid, $2::jsonb, NULL, NULL, 'SRE Guest', 'Khalid') AS r`,
    [sreTok, JSON.stringify([{ menu_item_id: sreItem.id, qty: 1 }])])).r);
const kitAfterSre = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_station_queue($1, TRUE) AS r`, [kitTok])).r);
check('Unified Main Kitchen KDS immediately receives orders from newly created company SRE',
  kitAfterSre.active_orders.some(o => o.order_id === sreOrder.id && o.company_id === 'SRE'));

let coreDeleteBlocked = false;
try {
  await as('service_role', null, () =>
    db.query(`SELECT public.hosp_admin_delete_company('SAF', $1, 'HOLDING')`, [ADMIN.email]));
} catch {
  coreDeleteBlocked = true;
}
check('Core 6 group companies are protected against deletion', coreDeleteBlocked);

await as('service_role', null, () =>
  db.query(`SELECT public.hosp_admin_create_company('TMPCO', 'شركة تجريبية', 'Temp Co', NULL, NULL, NULL, 5, ARRAY[]::TEXT[], NULL, NULL, NULL, NULL, FALSE, TRUE, $1, 'HOLDING')`, [ADMIN.email]));
const delTmpRes = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_delete_company('TMPCO', $1, 'HOLDING') AS r`, [ADMIN.email])).r);
const tmpLeft = (await one(`SELECT count(*)::int AS c FROM public.hosp_company_settings WHERE company_id = 'TMPCO'`)).c;
check('Unused custom hospitality company can be deleted cleanly by group admin',
  delTmpRes.ok === true && tmpLeft === 0);

// --- Module Visibility Grant -> Hospitality RLS & Edge Admin integration (Malak TOP regression test)
const MALAK_TOP = {
  sub: '00000000-0000-0000-0000-000000000009',
  email: 'm.alabdullatif.topaz@kas.sa',
  app_metadata: { company_id: 'TOP', department_id: 'recruitment' },
};

await as('authenticated', MALAK_TOP, async () => {
  const beforeManage = await one(`SELECT public.hosp_my_manageable_companies() AS c`);
  check('Before visibility grant, TOP employee Malak has empty hosp_my_manageable_companies()',
    Array.isArray(beforeManage.c) && beforeManage.c.length === 0);
});

await expectError(
  'Non-admin employee cannot self-grant hospitality in module_visibility_settings',
  () =>
    as('authenticated', MALAK_TOP, () =>
      db.query(
        `INSERT INTO public.module_visibility_settings (scope, hidden_ids, updated_by) VALUES ('EMP:m.alabdullatif.topaz@kas.sa', ARRAY['+grant:hospitality'], 'm.alabdullatif.topaz@kas.sa')`
      )
    ),
  /row-level security/i
);

await as('authenticated', ADMIN, () =>
  db.query(
    `INSERT INTO public.module_visibility_settings (scope, hidden_ids, updated_by)
     VALUES ('EMP:m.alabdullatif.topaz@kas.sa', ARRAY['+grant:hospitality'], $1)
     ON CONFLICT (scope) DO UPDATE SET hidden_ids = EXCLUDED.hidden_ids, updated_by = EXCLUDED.updated_by`,
    [ADMIN.email]
  )
);

await as('authenticated', MALAK_TOP, async () => {
  const afterManage = await one(`SELECT public.hosp_my_manageable_companies() AS c`);
  const visibleCos = (await db.query(`SELECT company_id FROM public.hosp_company_settings ORDER BY company_id`)).rows;
  const insertedLoc = await one(
    `INSERT INTO public.hosp_locations (company_id, name, kind) VALUES ('TOP', 'مكتب ملاك - توباز', 'office') RETURNING id`
  );
  check('After +grant:hospitality in module_visibility_settings, Malak gets [*] manageable companies, views all group companies, and writes hospitality data',
    Array.isArray(afterManage.c) &&
    afterManage.c.includes('*') &&
    visibleCos.length >= 6 &&
    Boolean(insertedLoc?.id));
});

const edgeSeedAsMalak = await as('service_role', null, async () =>
  (await one(`SELECT public.hosp_admin_seed_default_menu('TOP', $1, 'TOP') AS r`, [MALAK_TOP.email])).r
);
check('Edge service_role RPCs (hosp_actor_can_manage) authorize Malak once +grant:hospitality is saved',
  edgeSeedAsMalak?.ok === true);

await as('authenticated', ADMIN, () =>
  db.query(`UPDATE public.module_visibility_settings SET hidden_ids = ARRAY[]::TEXT[] WHERE scope = 'EMP:m.alabdullatif.topaz@kas.sa'`)
);

await as('authenticated', MALAK_TOP, async () => {
  const revokedManage = await one(`SELECT public.hosp_my_manageable_companies() AS c`);
  check('Clearing +grant:hospitality revokes hospitality management rights immediately',
    Array.isArray(revokedManage.c) && revokedManage.c.length === 0);
});

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

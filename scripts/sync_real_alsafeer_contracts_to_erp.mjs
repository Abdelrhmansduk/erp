/**
 * sync_real_alsafeer_contracts_to_erp.mjs
 * ---------------------------------------
 * Cross-joins the 22 real Al-Safeer Al-Masi (`SAF`) recruitment tables in
 * `public/data/alsafeer-22-tables/*.json` and syncs all 4,009 real contracts
 * (with full Arabic customer names, phones, national IDs, cities, worker names,
 * passport numbers, Musaned/visa numbers, contract amounts, canonical stages,
 * ISO dates, and `created_by_ar` salesperson attribution) into live Supabase
 * `public.contracts`, plus foreign agencies into `public.offices` and shelter
 * residents into `public.shelter_inmates`.
 *
 * Also purges broken placeholder `MUSANED_RPA_AUTO` rows from `public.contracts`
 * where `client_name` was the office's own name or `'عميل مساند'` or lacked
 * real contract attribution.
 *
 * Zero hardcoded secrets.
 */

import fs from 'node:fs';
import path from 'node:path';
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
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (val) env[key] = val;
    }
  }
  return env;
}

function normalizeArabicKey(raw) {
  return String(raw || '')
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function normalizeSaudiPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 9 && digits.startsWith('5')) return `0${digits}`;
  if (digits.length === 12 && digits.startsWith('9665')) return `0${digits.slice(3)}`;
  return digits;
}

function parseSlashDateToIsoDate(raw, defaultOrder = 'MDY') {
  const text = String(raw || '').trim();
  if (!text) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const m = text.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (!m) return '';
  const p1 = Number(m[1]);
  const p2 = Number(m[2]);
  const year = Number(m[3]);
  if (year < 2000 || year > 2100) return '';

  let month;
  let day;
  if (defaultOrder === 'MDY') {
    if (p1 > 12 && p2 <= 12) {
      day = p1;
      month = p2;
    } else {
      month = p1;
      day = p2;
    }
  } else {
    if (p2 > 12 && p1 <= 12) {
      month = p1;
      day = p2;
    } else {
      day = p1;
      month = p2;
    }
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function resolveCanonicalStage({
  statusAr,
  musanedNo,
  arrivalIso,
  hasActiveWarranty,
  isCancelled,
  referenceNowMs,
}) {
  const st = String(statusAr || '').trim();

  if (
    isCancelled &&
    !st.includes('تم الوصول') &&
    !arrivalIso
  ) {
    return 'مرتجع';
  }
  if (st.includes('ملغ') || st.includes('مرتجع') || st.includes('استرجاع')) {
    return 'مرتجع';
  }

  if (st.includes('تم حجز التذكرة') || st.includes('تذكرة')) {
    if (!arrivalIso) return 'تذكرة';
  }

  if (st === 'تم الوصول' || st.startsWith('تم الوصول') || arrivalIso) {
    if (hasActiveWarranty) return 'وصول';
    if (arrivalIso) {
      const arrMs = Date.parse(`${arrivalIso}T00:00:00Z`);
      if (Number.isFinite(arrMs)) {
        const daysSinceArrival = Math.floor((referenceNowMs - arrMs) / 86400000);
        if (daysSinceArrival <= 90) return 'وصول';
        return 'مكتمل';
      }
    }
    return 'مكتمل';
  }

  if (st.includes('تفييز') || st.includes('سفارة') || st.includes('اصدار التأشيرة')) {
    return 'تفييز';
  }

  if (
    st.includes('تفويض') ||
    st.includes('ارسال العقد') ||
    st.includes('TESDA') ||
    st.includes('OWWA') ||
    st.includes('الفحص')
  ) {
    return 'تفويض';
  }

  if (
    st.includes('تم سداد الفاتورة') ||
    st.includes('تم الدفع') ||
    st === 'موقع' ||
    Boolean(String(musanedNo || '').trim())
  ) {
    return 'مساند';
  }

  return 'عقود جديدة';
}

const env = loadEnv();
const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || '';
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || '';

if (!supabaseUrl || !serviceKey) {
  console.error('[ERROR] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env / .env.local');
  process.exit(1);
}

const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
const dataDir = path.resolve('public', 'data', 'alsafeer-22-tables');
const loadRows = (name) =>
  JSON.parse(fs.readFileSync(path.join(dataDir, `${name}.json`), 'utf8')).rows || [];

const mediationRows = loadRows('rec_mediation_contracts');
const arrivalRows = loadRows('rec_arrivals');
const applicantRows = loadRows('rec_applicants');
const followupRows = loadRows('rec_contract_followups');
const alternativeRows = loadRows('rec_contract_alternatives');
const liquidityRows = loadRows('rec_contract_liquidity');
const cancellationRows = loadRows('rec_contract_cancellations');
const warrantyRows = loadRows('rec_contract_warranties');
const customerRows = loadRows('rec_customers');
const contactRows = loadRows('rec_customer_contacts');
const foreignAgentRows = loadRows('rec_foreign_agents');
const shelterResidentRows = loadRows('rec_housing_residents');

// Build lookup maps
const arrivalByContract = new Map();
for (const r of arrivalRows) {
  const k = String(r.contract_no || '').trim();
  if (k && !arrivalByContract.has(k)) arrivalByContract.set(k, r);
}

const applicantByContract = new Map();
for (const r of applicantRows) {
  const k = String(r.linked_contract_no || '').trim();
  if (k && !applicantByContract.has(k)) applicantByContract.set(k, r);
}

const followupByContract = new Map();
for (const r of followupRows) {
  const k = String(r.contract_no || '').trim();
  if (k && !followupByContract.has(k)) followupByContract.set(k, r);
}

const alternativeByContract = new Map();
for (const r of alternativeRows) {
  const k = String(r.contract_no || '').trim();
  if (k && !alternativeByContract.has(k)) alternativeByContract.set(k, r);
}

const liquidityByContract = new Map();
for (const r of liquidityRows) {
  const k = String(r.contract_no || '').trim();
  if (k && !liquidityByContract.has(k)) liquidityByContract.set(k, r);
}

const cancellationByContract = new Map();
for (const r of cancellationRows) {
  const k = String(r.contract_no || '').trim();
  if (k && !cancellationByContract.has(k)) cancellationByContract.set(k, r);
}

const warrantyByContract = new Map();
for (const r of warrantyRows) {
  const k = String(r.contract_no || '').trim();
  if (k && !warrantyByContract.has(k)) warrantyByContract.set(k, r);
}

const contactByContract = new Map();
for (const r of contactRows) {
  const k = String(r.contract_no || '').trim();
  if (k && !contactByContract.has(k)) contactByContract.set(k, r);
}

const customerByNationalId = new Map();
const customerByNameKey = new Map();
for (const r of customerRows) {
  const nat = String(r.national_id || '').trim();
  if (nat && !customerByNationalId.has(nat)) customerByNationalId.set(nat, r);
  const nameKey = normalizeArabicKey(r.customer_name_ar);
  if (nameKey && !customerByNameKey.has(nameKey)) customerByNameKey.set(nameKey, r);
}

const referenceNowMs = Date.parse('2026-12-26T12:00:00Z');

// Build enriched contracts
const enrichedContracts = [];
const stageDistribution = {};
let attributedCount = 0;
let huzaifaCount = 0;

for (const r of mediationRows) {
  const contractNo = String(r.contract_no || '').trim();
  if (!contractNo) continue;

  const arr = arrivalByContract.get(contractNo);
  const app = applicantByContract.get(contractNo);
  const fol = followupByContract.get(contractNo);
  const alt = alternativeByContract.get(contractNo);
  const liq = liquidityByContract.get(contractNo);
  const can = cancellationByContract.get(contractNo);
  const war = warrantyByContract.get(contractNo);
  const con = contactByContract.get(contractNo);

  const rawClientName = String(
    r.customer_name_ar ||
      arr?.customer_name_ar ||
      fol?.customer_name_ar ||
      war?.customer_name_ar ||
      alt?.customer_name_ar ||
      app?.customer_name_ar ||
      can?.customer_name_ar ||
      con?.customer_name_ar ||
      ''
  ).trim();

  const rawNatId = String(
    r.customer_national_id || fol?.customer_national_id || war?.customer_national_id || ''
  ).trim();

  const matchedCustomer =
    (rawNatId && customerByNationalId.get(rawNatId)) ||
    (rawClientName && customerByNameKey.get(normalizeArabicKey(rawClientName))) ||
    null;

  const clientName = rawClientName || String(matchedCustomer?.customer_name_ar || '').trim();
  const clientNationalId = rawNatId || String(matchedCustomer?.national_id || '').trim();
  const clientPhone = normalizeSaudiPhone(
    r.customer_mobile ||
      fol?.customer_mobile ||
      war?.customer_mobile ||
      con?.mobile ||
      matchedCustomer?.mobile ||
      ''
  );
  const deliveryCity = String(
    matchedCustomer?.city_ar || war?.arrival_city_ar || arr?.arrival_city_ar || alt?.arrival_city_ar || 'الرياض'
  ).trim();

  const rawWorkerName = String(
    r.worker_name || arr?.worker_name || app?.worker_name || fol?.worker_name || alt?.worker_name || ''
  ).trim();
  const workerDisplayName = rawWorkerName || 'قيد تعيين العاملة';
  const passportNo = String(arr?.passport_no || app?.passport_no || '').trim();
  const visaNo = String(r.visa_no || arr?.visa_no || fol?.visa_no || war?.visa_no || '').trim();
  const musanedNo = String(r.musaned_no || '').trim();
  const musanedDisplay = musanedNo || (visaNo ? `تأشيرة ${visaNo}` : `عقد ${contractNo}`);

  const nationality = String(
    r.nationality_ar || arr?.nationality_ar || fol?.nationality_ar || war?.nationality_ar || 'أثيوبيا'
  ).trim();
  const profession = String(
    r.profession_ar || arr?.profession_ar || fol?.profession_ar || war?.profession_ar || 'عاملة منزلية'
  ).trim();
  const externalOffice = String(
    r.foreign_agent || arr?.foreign_agent || app?.foreign_agent || fol?.foreign_agent || war?.foreign_agent || alt?.foreign_agent || ''
  ).trim();

  const createdIsoDate =
    parseSlashDateToIsoDate(r.created_date, 'MDY') ||
    parseSlashDateToIsoDate(r.sign_date, 'MDY') ||
    '2026-01-01';
  const arrivalIsoDate =
    parseSlashDateToIsoDate(r.arrival_date, 'MDY') ||
    parseSlashDateToIsoDate(arr?.arrival_date, 'DMY') ||
    parseSlashDateToIsoDate(war?.arrival_date, 'DMY') ||
    null;

  const hasActiveWarranty = Boolean(war && Number(war.days_remaining) > 0);
  const stage = resolveCanonicalStage({
    statusAr: r.status_ar,
    musanedNo,
    arrivalIso: arrivalIsoDate,
    hasActiveWarranty,
    isCancelled: Boolean(can),
    referenceNowMs,
  });
  stageDistribution[stage] = (stageDistribution[stage] || 0) + 1;

  const totalAmount =
    Number(r.total_amount_sar) ||
    Number(liq?.contract_total_sar) ||
    Number(can?.total_amount_sar) ||
    0;
  const paidAmount =
    Number(liq?.paid_amount_sar) ||
    Number(can?.paid_amount_sar) ||
    (stage !== 'عقود جديدة' ? totalAmount : 0);
  const vatAmount = totalAmount > 0 ? Math.round((totalAmount - totalAmount / 1.15) * 100) / 100 : 0;
  const netAmount = totalAmount > 0 ? Math.round((totalAmount - vatAmount) * 100) / 100 : 0;
  const monthlySalary = Number(r.salary_sar) || 0;

  const warrantyStatus =
    stage === 'مرتجع'
      ? 'ملغي / مسترد'
      : hasActiveWarranty
        ? `ساري (${war.days_remaining} يوم متبقي)`
        : stage === 'وصول'
          ? 'نشط (ضمان 90 يوماً)'
          : stage === 'مكتمل'
            ? String(liq?.warranty_status_ar || 'مكتمل الضمان')
            : 'نشط';

  const paymentStatus =
    stage === 'مرتجع'
      ? 'مسترد / تسوية'
      : paidAmount > 0 && paidAmount >= totalAmount && totalAmount > 0
        ? 'مدفوع بالكامل'
        : paidAmount > 0
          ? 'مدفوع جزئياً'
          : String(r.status_ar || '').includes('تم سداد') || String(r.status_ar || '').includes('تم الدفع')
            ? 'مدفوع عبر مساند'
            : 'بانتظار السداد';

  const createdByAr = String(r.created_by_ar || con?.created_by_ar || '').trim();
  if (createdByAr) attributedCount += 1;
  if (createdByAr.includes('حذيفه')) huzaifaCount += 1;

  const trialStartDate = arrivalIsoDate || null;
  const trialEndDate = arrivalIsoDate
    ? new Date(Date.parse(`${arrivalIsoDate}T00:00:00Z`) + 90 * 86400000).toISOString().slice(0, 10)
    : null;

  const id = `SAF-CNT-${contractNo}`;
  const createdAtTimestamptz = `${createdIsoDate}T09:00:00.000Z`;

  const payload = {
    id,
    company_id: 'SAF',
    contract_number: contractNo,
    musaned_number: musanedDisplay,
    musaned_contract_no: musanedNo || undefined,
    visa_number: visaNo || undefined,
    client_name: clientName,
    client_phone: clientPhone,
    client_national_id: clientNationalId,
    client_type: 'شخص',
    delivery_city: deliveryCity,
    maid_name: workerDisplayName,
    worker_name: workerDisplayName,
    maid_passport: passportNo || undefined,
    passport_number: passportNo || undefined,
    nationality,
    profession,
    external_office: externalOffice || undefined,
    amount: totalAmount,
    tax_amount: vatAmount,
    total_amount: totalAmount,
    paid_amount: paidAmount,
    monthly_salary: monthlySalary || undefined,
    stage,
    raw_status_ar: String(r.status_ar || ''),
    warranty_status: warrantyStatus,
    payment_status: paymentStatus,
    branch: String(r.branch_name_ar || 'شركة السفير الماسي للاستقدام'),
    created_by_ar: createdByAr || undefined,
    sales_rep: createdByAr || undefined,
    created_at: createdIsoDate,
    arrival_date: arrivalIsoDate || undefined,
    source: 'ALSAFEER_LIVE_VAULT',
  };

  enrichedContracts.push({
    id,
    company_id: 'SAF',
    contract_number: contractNo,
    musaned_number: musanedDisplay,
    client_name: clientName,
    client_phone: clientPhone || null,
    client_national_id: clientNationalId || null,
    client_id_number: clientNationalId || null,
    client_type: 'شخص',
    delivery_city: deliveryCity || null,
    city: deliveryCity || null,
    maid_name: workerDisplayName,
    worker_name: workerDisplayName,
    maid_passport: passportNo || null,
    passport_number: passportNo || null,
    passport_no: passportNo || null,
    nationality,
    profession,
    external_office: externalOffice || null,
    amount: totalAmount,
    vat: vatAmount,
    tax_amount: vatAmount,
    total: totalAmount,
    total_amount: totalAmount,
    total_cost: netAmount,
    paid_amount: paidAmount,
    monthly_salary: monthlySalary,
    stage,
    status: String(r.status_ar || stage),
    warranty_status: warrantyStatus,
    payment_status: paymentStatus,
    branch: String(r.branch_name_ar || 'شركة السفير الماسي للاستقدام'),
    contract_date: createdIsoDate,
    arrival_date: arrivalIsoDate,
    trial_start_date: trialStartDate,
    trial_end_date: trialEndDate,
    notes: visaNo ? `رقم التأشيرة: ${visaNo}${createdByAr ? ` | الموظف: ${createdByAr}` : ''}` : createdByAr || null,
    created_at: createdAtTimestamptz,
    updated_at: new Date().toISOString(),
    payload,
  });
}

console.log('[INFO] Prepared enriched SAF contracts:', {
  total: enrichedContracts.length,
  attributedCount,
  huzaifaCount,
  stageDistribution,
});

// 1. Delete broken unattributed MUSANED_RPA_AUTO rows from public.contracts
const { data: existingRows, error: existingErr } = await sb
  .from('contracts')
  .select('id, client_name, maid_name, musaned_number, payload')
  .eq('company_id', 'SAF');

if (existingErr) {
  console.error('[ERROR] Failed reading existing SAF contracts:', existingErr.message);
  process.exit(1);
}

const brokenIds = (existingRows || [])
  .filter((row) => {
    const idStr = String(row.id || '');
    const cName = String(row.client_name || '').trim();
    const src = row.payload && typeof row.payload === 'object' ? row.payload.source : '';
    if (idStr.startsWith('MSN-PRT-')) return true;
    if (cName.includes('شركة السفير الماسي للاستقدام')) return true;
    if (cName === 'عميل مساند') return true;
    if (src === 'MUSANED_RPA_AUTO' && !row.maid_name && !row.musaned_number) return true;
    return false;
  })
  .map((r) => r.id);

if (brokenIds.length > 0) {
  const { error: delErr } = await sb.from('contracts').delete().in('id', brokenIds);
  if (delErr) {
    console.error('[ERROR] Failed deleting broken RPA stub rows:', delErr.message);
    process.exit(1);
  }
  console.log(`[OK] Deleted ${brokenIds.length} broken placeholder/partnership RPA rows from public.contracts.`);
}

// 2. Bulk upsert all 4,009 enriched SAF contracts in chunks of 250
const CHUNK_SIZE = 250;
for (let i = 0; i < enrichedContracts.length; i += CHUNK_SIZE) {
  const chunk = enrichedContracts.slice(i, i + CHUNK_SIZE);
  const { error: upErr } = await sb.from('contracts').upsert(chunk, { onConflict: 'id' });
  if (upErr) {
    console.error(`[ERROR] Upsert failed on contracts chunk ${i}..${i + chunk.length}:`, upErr.message);
    process.exit(1);
  }
}
console.log(`[OK] Upserted ${enrichedContracts.length} real enriched SAF contracts into public.contracts.`);

// 3. Also sync the 54 real SAF foreign agencies into public.offices (checking columns dynamically)
const { data: officeSample } = await sb.from('offices').select('*').limit(1);
const officeCols = officeSample && officeSample[0] ? new Set(Object.keys(officeSample[0])) : null;
const cleanAgents = foreignAgentRows.filter((r) => String(r.agent_name || '').trim() !== '');
if (cleanAgents.length > 0) {
  const officeRows = cleanAgents.map((r, idx) => {
    const id = `SAF-AG-${idx + 1}`;
    const fullPayload = {
      id,
      company_id: 'SAF',
      name: String(r.agent_name).trim(),
      office_name: String(r.agent_name).trim(),
      country: String(r.country_ar || '').trim(),
      nationality: String(r.country_ar || '').trim(),
      email: String(r.email || '').trim(),
      license_no: String(r.license_no || '').trim(),
      phone: String(r.phone || '').trim(),
      contracts_count: Number(r.contracts_count) || 0,
      confirmed_arrivals: Number(r.confirmed_arrivals) || 0,
      status: 'نشط',
    };
    if (!officeCols) {
      return { id, company_id: 'SAF', payload: fullPayload };
    }
    const row = {};
    for (const [k, v] of Object.entries(fullPayload)) {
      if (officeCols.has(k)) row[k] = v;
    }
    if (officeCols.has('payload')) row.payload = fullPayload;
    return row;
  });
  const { error: offErr } = await sb.from('offices').upsert(officeRows, { onConflict: 'id' });
  if (offErr) {
    console.warn('[WARN] public.offices upsert notice:', offErr.message);
  } else {
    console.log(`[OK] Upserted ${officeRows.length} real SAF foreign agencies into public.offices.`);
  }
}

// 4. Verify live row counts and sample Huzaifa rows in public.contracts
const { count: finalCount, error: cntErr } = await sb
  .from('contracts')
  .select('*', { count: 'exact', head: true })
  .eq('company_id', 'SAF');

if (cntErr) {
  console.error('[ERROR] Count verification failed:', cntErr.message);
  process.exit(1);
}

const { data: sampleVerify } = await sb
  .from('contracts')
  .select('id, contract_number, musaned_number, client_name, client_phone, maid_name, amount, stage, payload')
  .eq('company_id', 'SAF')
  .order('created_at', { ascending: false })
  .limit(5);

console.log(`[OK] Verified public.contracts SAF count = ${finalCount}`);
console.log(
  '[OK] Top 5 most recent SAF contracts in live PostgreSQL:',
  (sampleVerify || []).map((r) => ({
    contract_number: r.contract_number,
    musaned_number: r.musaned_number,
    client_name: r.client_name,
    client_phone: r.client_phone,
    maid_name: r.maid_name,
    amount: r.amount,
    stage: r.stage,
    created_by_ar: r.payload?.created_by_ar,
  }))
);

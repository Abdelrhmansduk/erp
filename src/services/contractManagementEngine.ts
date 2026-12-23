/**
 * Active Contract Management & Executive Matrix Engine
 * Powers the Contract Management System (`نظام إدارة العقود السارية`) across the 4 recruitment companies:
 *  - SAF: شركة السفير الماسي للاستقدام
 *  - TOP: شركة توباز للاستقدام
 *  - DAR: شركة دار الرواد للاستقدام
 *  - YAQ: شركة ياقوت نجد للاستقدام
 *
 * Classifies contracts dynamically by gender (`رجالي` / `نسائي`) and aging duration:
 *  - `under_60`: أقل من 60 يوم
 *  - `over_60`: أكثر من 60 يوم (60 - 90 يوماً)
 *  - `over_90`: أكثر من 90 يوم (> 90 يوماً)
 *  - `arrival_confirmation_required`: مطلوب تأكيد الوصول
 */
import * as XLSX from 'xlsx';
import { realErpDataStore } from './realErpDataStore';
import { getMusanedTransactions, type MusanedFollowupTransaction } from './externalAgencyMasterService';
import { decryptStoragePayload, encryptStoragePayload, sanitizeHtmlMarkup } from '../utils/securitySanitizers';
import { SAUDI_RIYAL_SYMBOL } from '../utils/saudiRiyal';

export type ContractCompanyCode = 'SAF' | 'TOP' | 'DAR' | 'YAQ';
export type ContractGenderCategory = 'male' | 'female';
export type ContractAgingBucket =
  | 'under_60'
  | 'over_60'
  | 'over_90'
  | 'arrival_confirmation_required';

export type ContractCalculationMode =
  | 'hybrid_baseline_plus_live'
  | 'live_records_only'
  | 'custom_matrix';

export interface BucketCounts {
  under_60: number;
  over_60: number;
  over_90: number;
  arrival_confirmation_required: number;
}

export interface CompanyGenderMatrix {
  male: BucketCounts;
  female: BucketCounts;
}

export type ExecutiveContractsMatrixStore = Record<ContractCompanyCode, CompanyGenderMatrix>;

export interface ManagedActiveContractRecord {
  id: string;
  company_id: ContractCompanyCode;
  contract_number: string;
  musaned_number: string;
  client_name: string;
  client_phone: string;
  worker_name: string;
  nationality: string;
  profession: string;
  gender: ContractGenderCategory;
  contract_date: string;
  days_elapsed: number;
  aging_bucket: ContractAgingBucket;
  stage: string;
  arrival_confirmed: boolean;
  requires_arrival_confirmation: boolean;
  amount: number;
  external_office: string;
  branch: string;
  source: 'contracts' | 'musaned_followup' | 'manual_or_excel';
  include_in_hybrid_delta?: boolean;
  notes?: string;
}

export interface CompanyContractRowSummary {
  companyId: ContractCompanyCode;
  companyNameAr: string;
  shortNameAr: string;
  male: BucketCounts & { total: number };
  female: BucketCounts & { total: number };
  companyTotal: BucketCounts & { total: number };
}

export interface ExecutiveContractsReportSummary {
  periodLabelAr: string;
  mode: ContractCalculationMode;
  grandTotal: number;
  buckets: BucketCounts & {
    under_60_pct: number;
    over_60_pct: number;
    over_90_pct: number;
    arrival_confirmation_pct: number;
  };
  genderTotals: {
    maleCount: number;
    malePct: number;
    femaleCount: number;
    femalePct: number;
  };
  companyRows: CompanyContractRowSummary[];
  chartSortedCompanies: CompanyContractRowSummary[];
}

export const CONTRACT_COMPANIES_META: ReadonlyArray<{
  code: ContractCompanyCode;
  nameAr: string;
  shortNameAr: string;
}> = [
  { code: 'SAF', nameAr: 'شركة السفير الماسي للاستقدام', shortNameAr: 'السفير الماسي' },
  { code: 'TOP', nameAr: 'شركة توباز للاستقدام', shortNameAr: 'توباز للاستقدام' },
  { code: 'DAR', nameAr: 'شركة دار الرواد للاستقدام', shortNameAr: 'دار الرواد' },
  { code: 'YAQ', nameAr: 'شركة ياقوت نجد للاستقدام', shortNameAr: 'ياقوت نجد' },
];

export const AGING_BUCKET_LABELS_AR: Record<ContractAgingBucket, string> = {
  under_60: 'أقل من 60 يوم',
  over_60: 'أكثر من 60 يوم',
  over_90: 'أكثر من 90 يوم',
  arrival_confirmation_required: 'مطلوب تأكيد الوصول',
};

export const GENDER_LABELS_AR: Record<ContractGenderCategory, string> = {
  male: 'رجالي',
  female: 'نسائي',
};

/**
 * Approved Executive Baseline Matrix (2,060 active contracts across SAF, TOP, DAR, YAQ).
 * Sums:
 *  - SAF: Male (218, 54, 32, 2 = 306) + Female (203, 52, 36, 5 = 296) = 602
 *  - TOP: Male (222, 38, 40, 3 = 303) + Female (161, 51, 83, 3 = 298) = 601
 *  - DAR: Male (124, 10, 46, 0 = 180) + Female (50, 19, 57, 0 = 126)  = 306
 *  - YAQ: Male (238, 32, 43, 5 = 318) + Female (139, 54, 35, 5 = 233) = 551
 *  - Total: under_60 = 1,355 | over_60 = 310 | over_90 = 372 | arrival = 23 | Grand Total = 2,060
 */
export const OFFICIAL_REFERENCE_CONTRACTS_MATRIX: ExecutiveContractsMatrixStore = {
  SAF: {
    male: { under_60: 218, over_60: 54, over_90: 32, arrival_confirmation_required: 2 },
    female: { under_60: 203, over_60: 52, over_90: 36, arrival_confirmation_required: 5 },
  },
  TOP: {
    male: { under_60: 222, over_60: 38, over_90: 40, arrival_confirmation_required: 3 },
    female: { under_60: 161, over_60: 51, over_90: 83, arrival_confirmation_required: 3 },
  },
  DAR: {
    male: { under_60: 124, over_60: 10, over_90: 46, arrival_confirmation_required: 0 },
    female: { under_60: 50, over_60: 19, over_90: 57, arrival_confirmation_required: 0 },
  },
  YAQ: {
    male: { under_60: 238, over_60: 32, over_90: 43, arrival_confirmation_required: 5 },
    female: { under_60: 139, over_60: 54, over_90: 35, arrival_confirmation_required: 5 },
  },
};

const MATRIX_STORAGE_KEY = 'ALSULAIM_ACTIVE_CONTRACTS_MATRIX_V1';
const MANAGED_RECORDS_STORAGE_KEY = 'ALSULAIM_MANAGED_ACTIVE_CONTRACTS_V1';
const MODE_STORAGE_KEY = 'ALSULAIM_ACTIVE_CONTRACTS_MODE_V1';
const PERIOD_STORAGE_KEY = 'ALSULAIM_ACTIVE_CONTRACTS_PERIOD_V1';

export function cloneExecutiveMatrix(
  src: ExecutiveContractsMatrixStore = OFFICIAL_REFERENCE_CONTRACTS_MATRIX
): ExecutiveContractsMatrixStore {
  return {
    SAF: {
      male: { ...src.SAF.male },
      female: { ...src.SAF.female },
    },
    TOP: {
      male: { ...src.TOP.male },
      female: { ...src.TOP.female },
    },
    DAR: {
      male: { ...src.DAR.male },
      female: { ...src.DAR.female },
    },
    YAQ: {
      male: { ...src.YAQ.male },
      female: { ...src.YAQ.female },
    },
  };
}

function emptyMatrix(): ExecutiveContractsMatrixStore {
  const zero = (): BucketCounts => ({
    under_60: 0,
    over_60: 0,
    over_90: 0,
    arrival_confirmation_required: 0,
  });
  return {
    SAF: { male: zero(), female: zero() },
    TOP: { male: zero(), female: zero() },
    DAR: { male: zero(), female: zero() },
    YAQ: { male: zero(), female: zero() },
  };
}

export function normalizeContractCompanyCode(raw: unknown): ContractCompanyCode | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  const upper = val.toUpperCase();
  if (upper === 'SAF' || upper === 'MASI' || val.includes('السفير')) return 'SAF';
  if (upper === 'TOP' || upper === 'TOPAZ' || val.includes('توباز')) return 'TOP';
  if (upper === 'DAR' || upper === 'RUWAD' || val.includes('دار الرواد') || val.includes('الرواد')) return 'DAR';
  if (upper === 'YAQ' || upper === 'YAQOOT' || val.includes('ياقوت')) return 'YAQ';
  return null;
}

const MALE_PROFESSION_KEYWORDS = [
  'رجالي',
  'ذكر',
  'male',
  'سائق',
  'عامل منزلي',
  'عامل زراعي',
  'مزارع',
  'حارس',
  'طباخ منزلي',
  'سفرجي',
  'ممرض منزلي',
  'driver',
];

const FEMALE_PROFESSION_KEYWORDS = [
  'نسائي',
  'أنثى',
  'انثى',
  'female',
  'عاملة',
  'خادمة',
  'مربية',
  'طباخة',
  'ممرضة',
  'خياطة',
  'مدبرة',
  'maid',
  'housemaid',
];

export function inferContractGender(rawRecord: Record<string, unknown>): ContractGenderCategory {
  const explicitGender = String(
    rawRecord.gender ?? rawRecord.contract_gender ?? rawRecord.worker_gender ?? rawRecord.worker_type ?? ''
  )
    .trim()
    .toLowerCase();

  if (explicitGender) {
    if (
      explicitGender === 'male' ||
      explicitGender === 'm' ||
      explicitGender.includes('رجال') ||
      explicitGender.includes('ذكر')
    ) {
      return 'male';
    }
    if (
      explicitGender === 'female' ||
      explicitGender === 'f' ||
      explicitGender.includes('نسائ') ||
      explicitGender.includes('أنث') ||
      explicitGender.includes('انث')
    ) {
      return 'female';
    }
  }

  const professionText = String(
    rawRecord.profession ?? rawRecord.job ?? rawRecord.job_title ?? rawRecord.notes ?? ''
  )
    .trim()
    .toLowerCase();

  if (FEMALE_PROFESSION_KEYWORDS.some((kw) => professionText.includes(kw))) {
    return 'female';
  }
  if (MALE_PROFESSION_KEYWORDS.some((kw) => professionText.includes(kw))) {
    return 'male';
  }

  return 'female';
}

export function computeContractDaysElapsed(
  dateStr: string | undefined | null,
  nowMs = Date.now()
): number {
  if (!dateStr) return 0;
  const parsed = Date.parse(String(dateStr).trim());
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.floor((nowMs - parsed) / 86_400_000));
}

export function classifyContractAgingBucket(input: {
  daysElapsed: number;
  requiresArrivalConfirmation?: boolean;
  arrivalConfirmed?: boolean;
  stage?: string;
  explicitBucket?: string;
}): ContractAgingBucket {
  const explicit = String(input.explicitBucket || '').trim();
  if (
    explicit === 'under_60' ||
    explicit === 'over_60' ||
    explicit === 'over_90' ||
    explicit === 'arrival_confirmation_required'
  ) {
    return explicit;
  }
  if (explicit.includes('تأكيد الوصول')) return 'arrival_confirmation_required';
  if (explicit.includes('90')) return 'over_90';
  if (explicit.includes('أكثر من 60') || explicit.includes('60')) {
    if (!explicit.includes('أقل')) return 'over_60';
  }
  if (explicit.includes('أقل من 60')) return 'under_60';

  if (input.requiresArrivalConfirmation && !input.arrivalConfirmed) {
    return 'arrival_confirmation_required';
  }

  const stage = String(input.stage || '').trim();
  if (
    !input.arrivalConfirmed &&
    (stage === 'وصول' || stage === 'مطلوب تأكيد الوصول' || stage === 'ARRIVED_PENDING_CONFIRMATION')
  ) {
    return 'arrival_confirmation_required';
  }

  if (input.daysElapsed > 90) return 'over_90';
  if (input.daysElapsed >= 60) return 'over_60';
  return 'under_60';
}

function isInactiveOrClosedContract(raw: Record<string, unknown>): boolean {
  if (raw.is_deleted === true || raw.is_archive === true) return true;
  const stage = String(raw.stage ?? raw.status ?? '').trim();
  const closedSet = new Set([
    'مكتمل',
    'مرتجع',
    'ملغي',
    'منتهي',
    'COMPLETED',
    'CANCELLED',
    'RETURNED',
    'BACKOUT',
    'RUNAWAY',
  ]);
  return closedSet.has(stage) || closedSet.has(stage.toUpperCase());
}

export function loadSavedBaselineMatrix(): ExecutiveContractsMatrixStore {
  try {
    const raw = decryptStoragePayload(localStorage.getItem(MATRIX_STORAGE_KEY));
    if (!raw) return cloneExecutiveMatrix(OFFICIAL_REFERENCE_CONTRACTS_MATRIX);
    const parsed = JSON.parse(raw) as Partial<ExecutiveContractsMatrixStore>;
    const base = cloneExecutiveMatrix(OFFICIAL_REFERENCE_CONTRACTS_MATRIX);
    for (const comp of ['SAF', 'TOP', 'DAR', 'YAQ'] as ContractCompanyCode[]) {
      if (parsed?.[comp]) {
        for (const g of ['male', 'female'] as ContractGenderCategory[]) {
          const row = parsed[comp]?.[g];
          if (row) {
            base[comp][g] = {
              under_60: Math.max(0, Math.trunc(Number(row.under_60) || 0)),
              over_60: Math.max(0, Math.trunc(Number(row.over_60) || 0)),
              over_90: Math.max(0, Math.trunc(Number(row.over_90) || 0)),
              arrival_confirmation_required: Math.max(
                0,
                Math.trunc(Number(row.arrival_confirmation_required) || 0)
              ),
            };
          }
        }
      }
    }
    return base;
  } catch {
    return cloneExecutiveMatrix(OFFICIAL_REFERENCE_CONTRACTS_MATRIX);
  }
}

export function saveBaselineMatrix(matrix: ExecutiveContractsMatrixStore): void {
  try {
    localStorage.setItem(MATRIX_STORAGE_KEY, encryptStoragePayload(JSON.stringify(matrix)));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('erp-active-contracts-updated'));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function resetToOfficialReferenceMatrix(): ExecutiveContractsMatrixStore {
  const official = cloneExecutiveMatrix(OFFICIAL_REFERENCE_CONTRACTS_MATRIX);
  saveBaselineMatrix(official);
  return official;
}

export function loadContractCalculationMode(): ContractCalculationMode {
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY) as ContractCalculationMode | null;
    if (
      raw === 'hybrid_baseline_plus_live' ||
      raw === 'live_records_only' ||
      raw === 'custom_matrix'
    ) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'hybrid_baseline_plus_live';
}

export function saveContractCalculationMode(mode: ContractCalculationMode): void {
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}

export function loadReportPeriodLabel(): string {
  try {
    return localStorage.getItem(PERIOD_STORAGE_KEY) || 'تقرير العقود السارية | الربع الحالي';
  } catch {
    return 'تقرير العقود السارية | الربع الحالي';
  }
}

export function saveReportPeriodLabel(label: string): void {
  try {
    localStorage.setItem(PERIOD_STORAGE_KEY, label.trim() || 'تقرير العقود السارية | الربع الحالي');
  } catch {
    // ignore
  }
}

export function loadManagedOverlayContracts(): ManagedActiveContractRecord[] {
  try {
    const raw = decryptStoragePayload(localStorage.getItem(MANAGED_RECORDS_STORAGE_KEY));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ManagedActiveContractRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveManagedOverlayContracts(records: ManagedActiveContractRecord[]): void {
  try {
    localStorage.setItem(
      MANAGED_RECORDS_STORAGE_KEY,
      encryptStoragePayload(JSON.stringify(records))
    );
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('erp-active-contracts-updated'));
    }
  } catch {
    // ignore
  }
}

/**
 * Loads and normalizes live active contracts from `contracts`, `musaned_followup_transactions`,
 * and manually added/imported active contract records.
 */
export async function loadUnifiedLiveActiveContracts(
  nowMs = Date.now()
): Promise<ManagedActiveContractRecord[]> {
  const [erpContracts, musanedTxs] = await Promise.all([
    realErpDataStore
      .getRecords<{ id: string | number } & Record<string, unknown>>('contracts', [], 'all')
      .catch(() => []),
    getMusanedTransactions().catch(() => [] as MusanedFollowupTransaction[]),
  ]);
  const overlayRecords = loadManagedOverlayContracts();

  const byRef = new Map<string, ManagedActiveContractRecord>();

  for (const raw of erpContracts) {
    if (isInactiveOrClosedContract(raw)) continue;
    const comp = normalizeContractCompanyCode(raw.company_id) ?? 'SAF';
    const contractNo = String(raw.contract_number || raw.id || '').trim();
    const musanedNo = String(raw.musaned_number || contractNo).trim();
    if (!contractNo && !musanedNo) continue;

    const dateStr = String(
      raw.contract_date || raw.created_at || new Date(nowMs).toISOString()
    ).slice(0, 10);
    const daysElapsed = computeContractDaysElapsed(dateStr, nowMs);
    const stage = String(raw.stage || 'عقود جديدة').trim();
    const arrivalConfirmed = Boolean(raw.arrival_date || raw.trial_start_date);
    const requiresArrival =
      !arrivalConfirmed &&
      (stage === 'وصول' || (stage === 'تذكرة' && daysElapsed >= 45));
    const gender = inferContractGender(raw);
    const bucket = classifyContractAgingBucket({
      daysElapsed,
      requiresArrivalConfirmation: requiresArrival,
      arrivalConfirmed,
      stage,
    });

    const key = (musanedNo || contractNo).toUpperCase();
    byRef.set(key, {
      id: String(raw.id || contractNo),
      company_id: comp,
      contract_number: contractNo || musanedNo,
      musaned_number: musanedNo || contractNo,
      client_name: String(raw.client_name || 'عميل استقدام'),
      client_phone: String(raw.client_phone || ''),
      worker_name: String(raw.maid_name || raw.worker_name || 'حسب المواصفات'),
      nationality: String(raw.nationality || 'غير محدد'),
      profession: String(raw.profession || (gender === 'male' ? 'سائق خاص' : 'عاملة منزلية')),
      gender,
      contract_date: dateStr,
      days_elapsed: daysElapsed,
      aging_bucket: bucket,
      stage,
      arrival_confirmed: arrivalConfirmed,
      requires_arrival_confirmation: bucket === 'arrival_confirmation_required',
      amount: Number(raw.total_amount ?? raw.amount ?? 0) || 0,
      external_office: String(raw.external_office || ''),
      branch: String(raw.branch || 'فرع الرياض الرئيسي'),
      source: 'contracts',
      include_in_hybrid_delta: false,
      notes: String(raw.notes || ''),
    });
  }

  for (const tx of musanedTxs) {
    const rawTx = tx as unknown as Record<string, unknown>;
    if (isInactiveOrClosedContract(rawTx)) continue;
    const txStage = String(tx.stage || '').toUpperCase();
    if (['ARRIVED', 'COMPLETED', 'CANCELLED', 'BACKOUT', 'RUNAWAY'].includes(txStage) && tx.arrival_date) {
      continue;
    }

    const comp = normalizeContractCompanyCode(tx.company_id) ?? 'SAF';
    const musanedNo = String(tx.musaned_contract_no || '').trim();
    const internalNo = String(tx.internal_contract_no || musanedNo || tx.id).trim();
    const key = (musanedNo || internalNo).toUpperCase();
    if (!key || byRef.has(key)) continue;

    const dateStr = String(
      tx.contract_start_date || tx.musaned_link_date || rawTx.created_at || new Date(nowMs).toISOString()
    ).slice(0, 10);
    const daysElapsed = computeContractDaysElapsed(dateStr, nowMs);
    const expectedArrivalMs = tx.expected_arrival_date ? Date.parse(tx.expected_arrival_date) : NaN;
    const arrivalConfirmed = Boolean(tx.arrival_date);
    const requiresArrival =
      !arrivalConfirmed &&
      (txStage === 'TICKET_BOOKED' ||
        (Number.isFinite(expectedArrivalMs) && expectedArrivalMs <= nowMs));
    const gender = inferContractGender(rawTx);
    const bucket = classifyContractAgingBucket({
      daysElapsed,
      requiresArrivalConfirmation: requiresArrival,
      arrivalConfirmed,
      stage: txStage,
    });

    byRef.set(key, {
      id: String(tx.id || key),
      company_id: comp,
      contract_number: internalNo,
      musaned_number: musanedNo || internalNo,
      client_name: String(tx.client_name || 'عميل مساند'),
      client_phone: String(tx.client_phone || ''),
      worker_name: String(tx.maid_name || 'غير محدد'),
      nationality: String(tx.nationality || 'غير محدد'),
      profession: String(tx.profession || (gender === 'male' ? 'سائق خاص' : 'عاملة منزلية')),
      gender,
      contract_date: dateStr,
      days_elapsed: daysElapsed,
      aging_bucket: bucket,
      stage: txStage || 'تحت الإجراء',
      arrival_confirmed: arrivalConfirmed,
      requires_arrival_confirmation: bucket === 'arrival_confirmation_required',
      amount: Number(tx.paid_amount_sar || 0) || 0,
      external_office: String(tx.agency_canonical_name || tx.agency_raw_name || ''),
      branch: String(tx.branch_raw_name || 'فرع الرياض الرئيسي'),
      source: 'musaned_followup',
      include_in_hybrid_delta: false,
      notes: String(tx.notes || ''),
    });
  }

  for (const ov of overlayRecords) {
    const daysElapsed =
      ov.contract_date ? computeContractDaysElapsed(ov.contract_date, nowMs) : ov.days_elapsed;
    const bucket = classifyContractAgingBucket({
      daysElapsed,
      requiresArrivalConfirmation: ov.requires_arrival_confirmation,
      arrivalConfirmed: ov.arrival_confirmed,
      stage: ov.stage,
      explicitBucket: ov.requires_arrival_confirmation && !ov.arrival_confirmed
        ? 'arrival_confirmation_required'
        : undefined,
    });
    const key = (ov.musaned_number || ov.contract_number || ov.id).toUpperCase();
    if (ov.arrival_confirmed && ov.stage === 'مكتمل') {
      byRef.delete(key);
      continue;
    }
    byRef.set(key, {
      ...ov,
      days_elapsed: daysElapsed,
      aging_bucket: bucket,
      requires_arrival_confirmation: bucket === 'arrival_confirmation_required',
    });
  }

  return Array.from(byRef.values()).sort((a, b) => b.days_elapsed - a.days_elapsed);
}

export function aggregateRecordsIntoMatrix(
  records: ReadonlyArray<ManagedActiveContractRecord>
): ExecutiveContractsMatrixStore {
  const matrix = emptyMatrix();
  for (const rec of records) {
    if (rec.stage === 'مكتمل' || rec.stage === 'مرتجع' || rec.stage === 'ملغي') continue;
    const comp = normalizeContractCompanyCode(rec.company_id);
    if (!comp) continue;
    matrix[comp][rec.gender][rec.aging_bucket] += 1;
  }
  return matrix;
}

/**
 * Computes the complete executive report summary (totals, percentages, company rows,
 * sorted bar-chart series, and gender breakdown) from the chosen calculation mode.
 */
export function buildExecutiveContractsReportSummary(options: {
  mode: ContractCalculationMode;
  baselineMatrix: ExecutiveContractsMatrixStore;
  liveRecords: ReadonlyArray<ManagedActiveContractRecord>;
  periodLabelAr?: string;
}): ExecutiveContractsReportSummary {
  const { mode, baselineMatrix, liveRecords } = options;
  const periodLabelAr = options.periodLabelAr || 'تقرير العقود السارية | الربع الحالي';

  let effectiveMatrix: ExecutiveContractsMatrixStore;

  if (mode === 'live_records_only') {
    effectiveMatrix = aggregateRecordsIntoMatrix(liveRecords);
  } else if (mode === 'custom_matrix') {
    effectiveMatrix = cloneExecutiveMatrix(baselineMatrix);
  } else {
    // `hybrid_baseline_plus_live`: calibrated baseline + delta records explicitly added/imported on top
    effectiveMatrix = cloneExecutiveMatrix(baselineMatrix);
    const deltaRecords = liveRecords.filter((r) => r.include_in_hybrid_delta === true);
    for (const rec of deltaRecords) {
      if (rec.stage === 'مكتمل' || rec.stage === 'مرتجع' || rec.stage === 'ملغي') continue;
      effectiveMatrix[rec.company_id][rec.gender][rec.aging_bucket] += 1;
    }
  }

  const sumBuckets = (b: BucketCounts): number =>
    b.under_60 + b.over_60 + b.over_90 + b.arrival_confirmation_required;

  let totalUnder60 = 0;
  let totalOver60 = 0;
  let totalOver90 = 0;
  let totalArrivalReq = 0;
  let totalMale = 0;
  let totalFemale = 0;

  const companyRows: CompanyContractRowSummary[] = CONTRACT_COMPANIES_META.map((meta) => {
    const m = effectiveMatrix[meta.code].male;
    const f = effectiveMatrix[meta.code].female;
    const maleTotal = sumBuckets(m);
    const femaleTotal = sumBuckets(f);
    const compBuckets: BucketCounts = {
      under_60: m.under_60 + f.under_60,
      over_60: m.over_60 + f.over_60,
      over_90: m.over_90 + f.over_90,
      arrival_confirmation_required:
        m.arrival_confirmation_required + f.arrival_confirmation_required,
    };
    const compTotal = maleTotal + femaleTotal;

    totalUnder60 += compBuckets.under_60;
    totalOver60 += compBuckets.over_60;
    totalOver90 += compBuckets.over_90;
    totalArrivalReq += compBuckets.arrival_confirmation_required;
    totalMale += maleTotal;
    totalFemale += femaleTotal;

    return {
      companyId: meta.code,
      companyNameAr: meta.nameAr,
      shortNameAr: meta.shortNameAr,
      male: { ...m, total: maleTotal },
      female: { ...f, total: femaleTotal },
      companyTotal: { ...compBuckets, total: compTotal },
    };
  });

  const grandTotal = totalUnder60 + totalOver60 + totalOver90 + totalArrivalReq;
  const pct = (part: number): number =>
    grandTotal > 0 ? Math.round((part / grandTotal) * 1000) / 10 : 0;

  const chartSortedCompanies = [...companyRows].sort(
    (a, b) => b.companyTotal.total - a.companyTotal.total
  );

  return {
    periodLabelAr,
    mode,
    grandTotal,
    buckets: {
      under_60: totalUnder60,
      over_60: totalOver60,
      over_90: totalOver90,
      arrival_confirmation_required: totalArrivalReq,
      under_60_pct: pct(totalUnder60),
      over_60_pct: pct(totalOver60),
      over_90_pct: pct(totalOver90),
      arrival_confirmation_pct: pct(totalArrivalReq),
    },
    genderTotals: {
      maleCount: totalMale,
      malePct: pct(totalMale),
      femaleCount: totalFemale,
      femalePct: pct(totalFemale),
    },
    companyRows,
    chartSortedCompanies,
  };
}

/**
 * Parses an uploaded Excel/CSV sheet containing either:
 *  - An Executive Summary Matrix (الشركة، الجنس، أقل من 60 يوم، أكثر من 60 يوم، أكثر من 90 يوم، مطلوب تأكيد الوصول)
 *  - OR a Detailed Active Contracts list (رقم العقد، الشركة، العميل، العاملة، الجنس/المهنة، تاريخ العقد/الأيام، المرحلة)
 */
export function parseContractsExcelRows(
  rows: Array<Record<string, unknown>>,
  nowMs = Date.now()
): {
  kind: 'matrix' | 'detailed';
  matrix?: ExecutiveContractsMatrixStore;
  contracts?: ManagedActiveContractRecord[];
  importedCount: number;
} {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { kind: 'detailed', contracts: [], importedCount: 0 };
  }

  const sampleKeys = Object.keys(rows[0] || {}).join(' | ');
  const isMatrixSheet =
    sampleKeys.includes('أقل من 60') ||
    sampleKeys.includes('اكثر من 60') ||
    sampleKeys.includes('أكثر من 60') ||
    sampleKeys.includes('أكثر من 90') ||
    sampleKeys.includes('مطلوب تأكيد الوصول');

  if (isMatrixSheet) {
    const nextMatrix = emptyMatrix();
    let lastCompany: ContractCompanyCode | null = null;
    let matchedRows = 0;

    for (const row of rows) {
      const compVal = row['الشركة'] ?? row['اسم الشركة'] ?? row['company'] ?? row['company_id'];
      const resolvedComp = normalizeContractCompanyCode(compVal) ?? lastCompany;
      if (normalizeContractCompanyCode(compVal)) {
        lastCompany = normalizeContractCompanyCode(compVal);
      }
      if (!resolvedComp) continue;

      const genderRaw = String(row['الجنس'] ?? row['نوع العقد'] ?? row['gender'] ?? '').trim();
      if (
        !genderRaw ||
        genderRaw.includes('إجمالي') ||
        genderRaw.includes('اجمالي') ||
        genderRaw === '—' ||
        genderRaw === '-'
      ) {
        continue;
      }

      const gender: ContractGenderCategory =
        genderRaw.includes('رجال') || genderRaw.includes('ذكر') || genderRaw.toLowerCase() === 'male'
          ? 'male'
          : 'female';

      const readNum = (...candidates: string[]): number => {
        for (const k of Object.keys(row)) {
          const cleanK = k.trim();
          if (candidates.some((c) => cleanK.includes(c))) {
            const rawV = String(row[k] ?? '').replace(/[,،\s—-]/g, '');
            const n = Number(rawV);
            return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
          }
        }
        return 0;
      };

      nextMatrix[resolvedComp][gender] = {
        under_60: readNum('أقل من 60', 'اقل من 60', 'under_60'),
        over_60: readNum('أكثر من 60', 'اكثر من 60', '60-90', 'over_60'),
        over_90: readNum('أكثر من 90', 'اكثر من 90', 'over_90'),
        arrival_confirmation_required: readNum('تأكيد الوصول', 'arrival'),
      };
      matchedRows += 1;
    }

    return {
      kind: 'matrix',
      matrix: nextMatrix,
      importedCount: matchedRows,
    };
  }

  // Detailed contracts list
  const parsedContracts: ManagedActiveContractRecord[] = [];
  rows.forEach((row, idx) => {
    const comp =
      normalizeContractCompanyCode(
        row['الشركة'] ?? row['رمز الشركة'] ?? row['company_id'] ?? row['company']
      ) ?? 'SAF';
    const contractNo = String(
      row['رقم العقد'] ?? row['contract_number'] ?? row['رقم عقد مساند'] ?? `IMP-RC-${idx + 1}`
    ).trim();
    const musanedNo = String(
      row['رقم مساند'] ?? row['رقم عقد مساند'] ?? row['musaned_number'] ?? contractNo
    ).trim();
    const clientName = String(
      row['اسم العميل'] ?? row['العميل'] ?? row['client_name'] ?? 'عميل استقدام'
    ).trim();
    const workerName = String(
      row['اسم العاملة'] ?? row['اسم العامل'] ?? row['العاملة'] ?? row['worker_name'] ?? 'غير محدد'
    ).trim();
    const nationality = String(row['الجنسية'] ?? row['nationality'] ?? 'الفلبين').trim();
    const profession = String(row['المهنة'] ?? row['profession'] ?? '').trim();
    const gender = inferContractGender({
      gender: row['الجنس'] ?? row['نوع العقد'] ?? row['gender'],
      profession,
    });

    const rawDate = String(
      row['تاريخ العقد'] ?? row['contract_date'] ?? new Date(nowMs).toISOString().slice(0, 10)
    )
      .trim()
      .slice(0, 10);
    const explicitDays = Number(row['عدد الأيام'] ?? row['المدة بالأيام'] ?? row['days_elapsed']);
    const daysElapsed =
      Number.isFinite(explicitDays) && explicitDays >= 0
        ? Math.trunc(explicitDays)
        : computeContractDaysElapsed(rawDate, nowMs);

    const stage = String(row['المرحلة'] ?? row['الحالة'] ?? row['stage'] ?? 'تحت الإجراء').trim();
    const reqArrivalRaw = String(row['مطلوب تأكيد الوصول'] ?? row['تأكيد الوصول'] ?? '').trim();
    const requiresArrival =
      reqArrivalRaw === 'نعم' ||
      reqArrivalRaw.toLowerCase() === 'yes' ||
      reqArrivalRaw === '1' ||
      stage.includes('تأكيد الوصول');
    const bucket = classifyContractAgingBucket({
      daysElapsed,
      requiresArrivalConfirmation: requiresArrival,
      arrivalConfirmed: false,
      stage,
      explicitBucket: String(row['تصنيف المدة'] ?? row['الفئة الزمنية'] ?? ''),
    });

    parsedContracts.push({
      id: `MNG-${Date.now()}-${idx + 1}`,
      company_id: comp,
      contract_number: contractNo,
      musaned_number: musanedNo,
      client_name: clientName,
      client_phone: String(row['الجوال'] ?? row['رقم الجوال'] ?? row['client_phone'] ?? ''),
      worker_name: workerName,
      nationality,
      profession: profession || (gender === 'male' ? 'سائق خاص' : 'عاملة منزلية'),
      gender,
      contract_date: rawDate,
      days_elapsed: daysElapsed,
      aging_bucket: bucket,
      stage,
      arrival_confirmed: false,
      requires_arrival_confirmation: bucket === 'arrival_confirmation_required',
      amount: Number(row['القيمة'] ?? row['المبلغ'] ?? row['amount'] ?? 0) || 0,
      external_office: String(row['المكتب الخارجي'] ?? row['external_office'] ?? ''),
      branch: String(row['الفرع'] ?? row['branch'] ?? 'فرع الرياض الرئيسي'),
      source: 'manual_or_excel',
      include_in_hybrid_delta: true,
    });
  });

  return {
    kind: 'detailed',
    contracts: parsedContracts,
    importedCount: parsedContracts.length,
  };
}

/**
 * Generates flat export rows for `ExportDropdown` / `exportService` (`active_contracts_matrix`).
 */
export function buildMatrixFlatExportRows(
  summary: ExecutiveContractsReportSummary
): Array<Record<string, string | number>> {
  const out: Array<Record<string, string | number>> = [];
  for (const comp of summary.companyRows) {
    out.push({
      company_name: comp.companyNameAr,
      gender_label: 'رجالي',
      under_60: comp.male.under_60,
      over_60: comp.male.over_60,
      over_90: comp.male.over_90,
      arrival_confirmation_required: comp.male.arrival_confirmation_required,
      total: comp.male.total,
    });
    out.push({
      company_name: comp.companyNameAr,
      gender_label: 'نسائي',
      under_60: comp.female.under_60,
      over_60: comp.female.over_60,
      over_90: comp.female.over_90,
      arrival_confirmation_required: comp.female.arrival_confirmation_required,
      total: comp.female.total,
    });
    out.push({
      company_name: `${comp.companyNameAr} — إجمالي الشركة`,
      gender_label: 'إجمالي الشركة',
      under_60: comp.companyTotal.under_60,
      over_60: comp.companyTotal.over_60,
      over_90: comp.companyTotal.over_90,
      arrival_confirmation_required: comp.companyTotal.arrival_confirmation_required,
      total: comp.companyTotal.total,
    });
  }
  out.push({
    company_name: 'الإجمالي الكلي للمجموعة',
    gender_label: '—',
    under_60: summary.buckets.under_60,
    over_60: summary.buckets.over_60,
    over_90: summary.buckets.over_90,
    arrival_confirmation_required: summary.buckets.arrival_confirmation_required,
    total: summary.grandTotal,
  });
  return out;
}

/**
 * Exports a comprehensive 3-sheet Arabic Excel workbook (.xlsx) with Zero Emojis.
 */
export function exportExecutiveContractsMatrixExcel(
  summary: ExecutiveContractsReportSummary,
  detailedRecords: ReadonlyArray<ManagedActiveContractRecord>
): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Executive Matrix
  const matrixAoA: Array<Array<string | number>> = [
    ['عدد العقود السارية حسب نوع العقد — تقرير وإحصاءات العقود السارية حسب الشركات والمدد الزمنية'],
    [summary.periodLabelAr, '', '', '', '', '', `تاريخ الإصدار: ${new Date().toLocaleDateString('ar-SA')}`],
    [],
    ['الشركة', 'الجنس', 'أقل من 60 يوم', 'أكثر من 60 يوم', 'أكثر من 90 يوم', 'مطلوب تأكيد الوصول', 'الإجمالي الكلي'],
  ];

  for (const comp of summary.companyRows) {
    matrixAoA.push([
      comp.companyNameAr,
      'رجالي',
      comp.male.under_60,
      comp.male.over_60,
      comp.male.over_90,
      comp.male.arrival_confirmation_required,
      comp.male.total,
    ]);
    matrixAoA.push([
      comp.companyNameAr,
      'نسائي',
      comp.female.under_60,
      comp.female.over_60,
      comp.female.over_90,
      comp.female.arrival_confirmation_required,
      comp.female.total,
    ]);
    matrixAoA.push([
      `${comp.companyNameAr} (إجمالي الشركة)`,
      'إجمالي الشركة',
      comp.companyTotal.under_60,
      comp.companyTotal.over_60,
      comp.companyTotal.over_90,
      comp.companyTotal.arrival_confirmation_required,
      comp.companyTotal.total,
    ]);
  }

  matrixAoA.push([
    'الإجمالي الكلي',
    '—',
    summary.buckets.under_60,
    summary.buckets.over_60,
    summary.buckets.over_90,
    summary.buckets.arrival_confirmation_required,
    summary.grandTotal,
  ]);
  matrixAoA.push([
    'النسبة من الإجمالي',
    '—',
    `${summary.buckets.under_60_pct}%`,
    `${summary.buckets.over_60_pct}%`,
    `${summary.buckets.over_90_pct}%`,
    `${summary.buckets.arrival_confirmation_pct}%`,
    '100%',
  ]);

  const wsMatrix = XLSX.utils.aoa_to_sheet(matrixAoA);
  wsMatrix['!cols'] = [
    { wch: 34 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 20 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMatrix, 'التقرير الإحصائي التنفيذي');

  // Sheet 2: Company & Gender Distribution
  const distAoA: Array<Array<string | number>> = [
    ['توزيع العقود حسب الشركات والجنس'],
    [],
    ['الشركة', 'عقود رجالي', 'عقود نسائي', 'الإجمالي', 'النسبة من المجموعة'],
    ...summary.chartSortedCompanies.map((c) => [
      c.companyNameAr,
      c.male.total,
      c.female.total,
      c.companyTotal.total,
      summary.grandTotal > 0
        ? `${(Math.round((c.companyTotal.total / summary.grandTotal) * 1000) / 10).toFixed(1)}%`
        : '0%',
    ]),
    [],
    ['تحليل الجنس على مستوى المجموعة', 'العدد', 'النسبة'],
    ['رجالي', summary.genderTotals.maleCount, `${summary.genderTotals.malePct}%`],
    ['نسائي', summary.genderTotals.femaleCount, `${summary.genderTotals.femalePct}%`],
    ['الإجمالي الكلي', summary.grandTotal, '100%'],
  ];
  const wsDist = XLSX.utils.aoa_to_sheet(distAoA);
  wsDist['!cols'] = [{ wch: 34 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsDist, 'تحليل الشركات والجنس');

  // Sheet 3: Detailed Active Contracts
  const detailAoA: Array<Array<string | number>> = [
    [
      'رقم العقد',
      'رقم مساند',
      'الشركة',
      'اسم العميل',
      'جوال العميل',
      'اسم العاملة / السائق',
      'الجنسية',
      'المهنة',
      'الجنس',
      'تاريخ العقد',
      'عدد الأيام المنقضية',
      'الفئة الزمنية',
      'المرحلة',
      `قيمة العقد (${SAUDI_RIYAL_SYMBOL})`,
      'المكتب الخارجي',
    ],
    ...detailedRecords.map((r) => {
      const compMeta = CONTRACT_COMPANIES_META.find((c) => c.code === r.company_id);
      return [
        r.contract_number,
        r.musaned_number,
        compMeta?.nameAr || r.company_id,
        r.client_name,
        r.client_phone,
        r.worker_name,
        r.nationality,
        r.profession,
        GENDER_LABELS_AR[r.gender],
        r.contract_date,
        r.days_elapsed,
        AGING_BUCKET_LABELS_AR[r.aging_bucket],
        r.stage,
        r.amount > 0 ? `${SAUDI_RIYAL_SYMBOL} ${r.amount.toLocaleString('en-US')}` : '—',
        r.external_office || '—',
      ];
    }),
  ];
  const wsDetail = XLSX.utils.aoa_to_sheet(detailAoA);
  wsDetail['!cols'] = [
    { wch: 18 },
    { wch: 18 },
    { wch: 28 },
    { wch: 24 },
    { wch: 16 },
    { wch: 22 },
    { wch: 14 },
    { wch: 16 },
    { wch: 12 },
    { wch: 14 },
    { wch: 16 },
    { wch: 22 },
    { wch: 16 },
    { wch: 18 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'سجل العقود التفصيلي');

  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `تقرير_العقود_السارية_التنفيذي_${dateTag}.xlsx`);
}

/**
 * Prints a 1-page Landscape Executive Report PDF matching the executive infographic layout
 * (Zero emojis, clean RTL Arabic typography, 4 KPI cards, 4-company gender/duration matrix,
 * stacked horizontal company bars, and gender ratio bars).
 */
export function printExecutiveContractsReportPdf(summary: ExecutiveContractsReportSummary): void {
  if (typeof window === 'undefined') return;
  const fmt = (n: number, dashZero = false): string =>
    dashZero && n === 0 ? '—' : n.toLocaleString('en-US');

  const maxCompanyTotal = Math.max(
    1,
    ...summary.chartSortedCompanies.map((c) => c.companyTotal.total)
  );

  const tableRowsHtml = summary.companyRows
    .map(
      (comp) => `
      <tr>
        <td rowspan="2" class="comp-cell">${sanitizeHtmlMarkup(comp.companyNameAr)}</td>
        <td>رجالي</td>
        <td>${fmt(comp.male.under_60)}</td>
        <td>${fmt(comp.male.over_60)}</td>
        <td>${fmt(comp.male.over_90)}</td>
        <td>${fmt(comp.male.arrival_confirmation_required, true)}</td>
        <td class="bold">${fmt(comp.male.total)}</td>
      </tr>
      <tr>
        <td>نسائي</td>
        <td>${fmt(comp.female.under_60)}</td>
        <td>${fmt(comp.female.over_60)}</td>
        <td>${fmt(comp.female.over_90)}</td>
        <td>${fmt(comp.female.arrival_confirmation_required, true)}</td>
        <td class="bold">${fmt(comp.female.total)}</td>
      </tr>
      <tr class="subtotal-row">
        <td colspan="2">إجمالي الشركة</td>
        <td>${fmt(comp.companyTotal.under_60)}</td>
        <td>${fmt(comp.companyTotal.over_60)}</td>
        <td>${fmt(comp.companyTotal.over_90)}</td>
        <td>${fmt(comp.companyTotal.arrival_confirmation_required, true)}</td>
        <td>${fmt(comp.companyTotal.total)}</td>
      </tr>`
    )
    .join('');

  const barsHtml = summary.chartSortedCompanies
    .map((comp) => {
      const tot = comp.companyTotal.total;
      const widthPct = Math.max(8, Math.round((tot / maxCompanyTotal) * 100));
      const p1 = tot > 0 ? (comp.companyTotal.under_60 / tot) * 100 : 0;
      const p2 = tot > 0 ? (comp.companyTotal.over_60 / tot) * 100 : 0;
      const p3 = tot > 0 ? (comp.companyTotal.over_90 / tot) * 100 : 0;
      const p4 = tot > 0 ? (comp.companyTotal.arrival_confirmation_required / tot) * 100 : 0;
      return `
        <div class="bar-row">
          <div class="bar-label">${sanitizeHtmlMarkup(comp.shortNameAr)}</div>
          <div class="bar-track-wrap">
            <div class="bar-stack" style="width:${widthPct}%">
              <span style="width:${p1}%;background:#141414"></span>
              <span style="width:${p2}%;background:#525252"></span>
              <span style="width:${p3}%;background:#9e9e9e"></span>
              <span style="width:${p4}%;background:#d4d4d4"></span>
            </div>
            <span class="bar-count">${fmt(tot)} عقد</span>
          </div>
        </div>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>عدد العقود السارية حسب نوع العقد</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; font-family: 'Readex Pro', 'Cairo', 'Segoe UI', Tahoma, sans-serif; }
    body { margin: 0; padding: 0; background: #ffffff; color: #141414; direction: rtl; }
    .sheet { padding: 8px 12px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #141414; padding-bottom: 10px; margin-bottom: 12px; }
    .header h1 { margin: 0; font-size: 22px; font-weight: 700; color: #141414; }
    .header p { margin: 3px 0 0; font-size: 12px; color: #525252; }
    .period-tag { font-size: 12px; font-weight: 700; background: #f3f3f3; border: 1px solid #e0e0e0; border-radius: 999px; padding: 5px 14px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 12px; }
    .kpi { border: 1px solid #e0e0e0; border-radius: 16px; padding: 10px 14px; background: #ffffff; }
    .kpi-featured { background: #141414; color: #ffffff; border-color: #141414; }
    .kpi-title { font-size: 11.5px; font-weight: 600; color: #707070; }
    .kpi-featured .kpi-title { color: #d4d4d4; }
    .kpi-val { font-size: 26px; font-weight: 700; margin: 4px 0; }
    .kpi-sub { font-size: 11px; color: #525252; font-weight: 600; }
    .kpi-featured .kpi-sub { color: #e5e5e5; }
    .main-grid { display: grid; grid-template-columns: 1.65fr 1fr; gap: 12px; align-items: start; }
    .panel { border: 1px solid #e0e0e0; border-radius: 16px; padding: 10px 12px; background: #ffffff; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: center; }
    th { background: #141414; color: #ffffff; padding: 7px 6px; font-weight: 700; }
    td { padding: 5.5px 6px; border-bottom: 1px solid #eaeaea; }
    .comp-cell { font-weight: 700; text-align: right; background: #fafafa; border-left: 1px solid #eaeaea; width: 28%; }
    .subtotal-row td { background: #f3f3f3; font-weight: 700; border-bottom: 1.5px solid #d4d4d4; }
    .grand-row td { background: #141414; color: #ffffff; font-weight: 700; font-size: 12.5px; padding: 8px 6px; }
    .bold { font-weight: 700; }
    .side-stack { display: flex; flex-direction: column; gap: 10px; }
    .panel-title { font-size: 13px; font-weight: 700; margin: 0 0 8px; }
    .legend { display: flex; flex-wrap: wrap; gap: 8px; font-size: 10px; color: #525252; margin-bottom: 10px; }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-left: 4px; vertical-align: middle; }
    .bar-row { display: grid; grid-template-columns: 92px 1fr; align-items: center; gap: 8px; margin-bottom: 9px; font-size: 11px; }
    .bar-label { font-weight: 600; text-align: right; }
    .bar-track-wrap { display: flex; align-items: center; gap: 6px; }
    .bar-stack { height: 18px; border-radius: 6px; overflow: hidden; display: flex; background: #f3f3f3; }
    .bar-stack span { display: block; height: 100%; }
    .bar-count { font-size: 11px; font-weight: 700; white-space: nowrap; }
    .gender-row { margin-bottom: 10px; }
    .gender-head { display: flex; justify-content: space-between; font-size: 11.5px; font-weight: 700; margin-bottom: 4px; }
    .gender-bar { height: 10px; background: #f0f0f0; border-radius: 999px; overflow: hidden; }
    .gender-fill { height: 100%; background: #141414; border-radius: 999px; }
    .footer { display: flex; justify-content: space-between; font-size: 10.5px; color: #707070; margin-top: 10px; padding-top: 6px; border-top: 1px solid #e0e0e0; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <h1>عدد العقود السارية حسب نوع العقد</h1>
        <p>تقرير وإحصاءات العقود السارية حسب الشركات والمدد الزمنية — مجموعة خالد السليم القابضة</p>
      </div>
      <div class="period-tag">${sanitizeHtmlMarkup(summary.periodLabelAr)}</div>
    </div>

    <div class="kpis">
      <div class="kpi kpi-featured">
        <div class="kpi-title">الإجمالي الكلي</div>
        <div class="kpi-val">${fmt(summary.grandTotal)}</div>
        <div class="kpi-sub">عقد ساري معتمد</div>
      </div>
      <div class="kpi">
        <div class="kpi-title">أقل من 60 يوم</div>
        <div class="kpi-val">${fmt(summary.buckets.under_60)}</div>
        <div class="kpi-sub">${summary.buckets.under_60_pct}% من العقود</div>
      </div>
      <div class="kpi">
        <div class="kpi-title">أكثر من 60 يوم</div>
        <div class="kpi-val">${fmt(summary.buckets.over_60)}</div>
        <div class="kpi-sub">${summary.buckets.over_60_pct}% من العقود</div>
      </div>
      <div class="kpi">
        <div class="kpi-title">أكثر من 90 يوم ومطلوب تأكيد الوصول</div>
        <div class="kpi-val">${fmt(summary.buckets.over_90)}</div>
        <div class="kpi-sub">أكثر من 90 يوم (${summary.buckets.over_90_pct}%) | +${fmt(summary.buckets.arrival_confirmation_required)} مطلوب تأكيد الوصول (${summary.buckets.arrival_confirmation_pct}%)</div>
      </div>
    </div>

    <div class="main-grid">
      <div class="panel">
        <table>
          <thead>
            <tr>
              <th>الشركة</th>
              <th>الجنس</th>
              <th>أقل من 60 يوم</th>
              <th>أكثر من 60 يوم</th>
              <th>أكثر من 90 يوم</th>
              <th>مطلوب تأكيد الوصول</th>
              <th>الإجمالي الكلي</th>
            </tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
            <tr class="grand-row">
              <td>الإجمالي الكلي</td>
              <td>—</td>
              <td>${fmt(summary.buckets.under_60)}</td>
              <td>${fmt(summary.buckets.over_60)}</td>
              <td>${fmt(summary.buckets.over_90)}</td>
              <td>${fmt(summary.buckets.arrival_confirmation_required)}</td>
              <td>${fmt(summary.grandTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="side-stack">
        <div class="panel">
          <h3 class="panel-title">توزيع العقود حسب الشركات والمدد</h3>
          <div class="legend">
            <span><i class="dot" style="background:#141414"></i>أقل من 60 يوم</span>
            <span><i class="dot" style="background:#525252"></i>أكثر من 60 يوم</span>
            <span><i class="dot" style="background:#9e9e9e"></i>أكثر من 90 يوم</span>
            <span><i class="dot" style="background:#d4d4d4"></i>مطلوب تأكيد الوصول</span>
          </div>
          ${barsHtml}
        </div>

        <div class="panel">
          <h3 class="panel-title">تحليل العقود حسب الجنس</h3>
          <div class="gender-row">
            <div class="gender-head">
              <span>رجالي</span>
              <span>${fmt(summary.genderTotals.maleCount)} عقد من ${fmt(summary.grandTotal)} (${summary.genderTotals.malePct}%)</span>
            </div>
            <div class="gender-bar"><div class="gender-fill" style="width:${summary.genderTotals.malePct}%"></div></div>
          </div>
          <div class="gender-row" style="margin-bottom:0">
            <div class="gender-head">
              <span>نسائي</span>
              <span>${fmt(summary.genderTotals.femaleCount)} عقد من ${fmt(summary.grandTotal)} (${summary.genderTotals.femalePct}%)</span>
            </div>
            <div class="gender-bar"><div class="gender-fill" style="width:${summary.genderTotals.femalePct}%"></div></div>
          </div>
        </div>
      </div>
    </div>

    <div class="footer">
      <span>المصدر: نظام إدارة عقود الاستقدام | تقرير إحصائي تنفيذي</span>
      <span>صفحة 1 من 1</span>
    </div>
  </div>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 250); };</script>
</body>
</html>`;

  const printWin = window.open('', '_blank', 'width=1240,height=860');
  if (printWin) {
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  }
}

/**
 * alsafeerLive22TablesService.ts
 * ------------------------------
 * High-speed loader, query engine, and live ERP synchronizer for the 22 normalized
 * operational tables (34,400 live records) of Al-Safeer Al-Masi Recruitment Co. (SAF)
 * and sister branches (TOP, YAQ, DAR).
 */

import { realErpDataStore } from './realErpDataStore';
import {
  computeComplaintColorEscalation,
  loadAdvancedRecruitmentSnapshot,
  saveAdvancedRecruitmentSnapshot,
  type AgentAlternativeRecord,
  type ContractClearanceRecord,
  type EscalatedLaborCaseRecord,
  type GranularFollowupRecord,
  type MediationPriceOffer,
  type WarrantyContractRecord,
  type Worker360DossierRecord,
  DEFAULT_AGENT_PAYMENT_SPLIT,
} from './advancedRecruitmentOperationsEngine';

export type AlSafeerTableKey =
  | 'rec_branches'
  | 'rec_foreign_agents'
  | 'rec_mediation_offers'
  | 'rec_employee_productivity'
  | 'rec_housing_shelters'
  | 'rec_housing_residents'
  | 'rec_mediation_contracts'
  | 'rec_contract_cancellations'
  | 'rec_delay_penalties'
  | 'rec_contract_liquidity'
  | 'rec_contract_followups'
  | 'rec_contract_warranties'
  | 'rec_contract_alternatives'
  | 'rec_customers'
  | 'rec_customer_contacts'
  | 'rec_applicants'
  | 'rec_visas'
  | 'rec_arrivals'
  | 'rec_complaints'
  | 'rec_general_vouchers'
  | 'rec_revenues_expenses'
  | 'rec_financial_records';

export interface AlSafeerManifestTableEntry {
  key: AlSafeerTableKey;
  titleAr: string;
  categoryAr: string;
  rowCount: number;
  columns: string[];
}

export interface AlSafeer22Manifest {
  companyId: 'SAF';
  exclusiveToCompany: 'SAF';
  companyCode: string;
  companyNameAr: string;
  companyNameEn: string;
  commercialRegistration: string;
  taxNumber: string;
  licenseNumber: string;
  addressAr: string;
  phone: string;
  mobile: string;
  syncedAt: string;
  totalTables: number;
  totalRows: number;
  executiveMetrics: {
    branchesCount: number;
    mediationContractsTotal: number;
    mediationContractsActive: number;
    contractsUnsigned: number;
    contractsWithoutWorker: number;
    contractsWithoutDispatch: number;
    contractsCancelled: number;
    customersDirectoryTotal: number;
    customersPopulatedRows: number;
    applicantsPoolTotal: number;
    applicantsPopulatedRows: number;
    visasIssuedTotal: number;
    arrivalsTotal: number;
    zatcaInvoicesTotal: number;
    generalVouchersTotal: number;
    foreignAgentsTotal: number;
    complaintsTotal: number;
    housingSheltersTotal: number;
    housingOccupiedTotal: number;
    housingResidentsListed: number;
    liquidityRealizedIncomeSar: number;
    liquidityPaidTotalSar: number;
    vouchersTotalSar: number;
    activeContractsTotalSar: number;
  };
  tables: AlSafeerManifestTableEntry[];
}

export interface AlSafeerTableBundle<T = Record<string, unknown>> {
  tableKey: AlSafeerTableKey;
  titleAr: string;
  categoryAr: string;
  companyId: 'SAF';
  rowCount: number;
  columns: string[];
  rows: T[];
}

export const ALSAFEER_COLUMN_LABELS_AR: Record<string, string> = {
  branch_code: 'رمز الفرع',
  branch_name_ar: 'اسم الشركة / الفرع',
  address_ar: 'العنوان',
  phone: 'الهاتف الثابت',
  mobile: 'الجوال',
  license_no: 'رقم الترخيص',
  cr_number: 'السجل التجاري',
  tax_number: 'الرقم الضريبي',
  is_primary: 'الفرع الرئيسي',
  agent_name: 'اسم الوكيل الخارجي',
  country_ar: 'الدولة',
  email: 'البريد الإلكتروني',
  contracts_count: 'عدد العقود',
  last_dispatch_date: 'آخر إرسالية',
  confirmed_arrivals: 'الوصول المؤكد',
  new_contracts: 'عقود جديدة',
  cancelled_contracts: 'عقود ملغاة',
  offer_key: 'رمز العرض',
  nationality_ar: 'الجنسية',
  profession_ar: 'المهنة',
  worker_type_ar: 'نوع التعيين',
  prior_experience: 'الخبرة السابقة',
  age_range: 'الفئة العمرية',
  religion_ar: 'الديانة',
  monthly_salary_sar: 'الراتب الشهري',
  recruitment_cost_sar: 'تكلفة الاستقدام',
  employee_name_ar: 'اسم الموظف',
  shelter_category_ar: 'فئة السكن والإيواء',
  female_occupancy_pct: 'إشغال النساء %',
  male_occupancy_pct: 'إشغال الرجال %',
  capacity_per_gender: 'الطاقة الاستيعابية',
  daily_cost_sar: 'التكلفة اليومية',
  notes_ar: 'ملاحظات',
  serial_no: 'الرقم التسلسلي',
  worker_name: 'اسم العاملة / العامل',
  shelter_reason_ar: 'سبب التسكين',
  passport_no: 'رقم الجواز',
  contact_phone: 'هاتف التواصل',
  action_taken_ar: 'الإجراء المتخذ',
  kingdom_entry_date: 'تاريخ دخول المملكة',
  days_in_kingdom: 'أيام بالمملكة',
  shelter_entry_date: 'تاريخ دخول السكن',
  days_in_shelter: 'أيام بالسكن',
  contract_no: 'رقم العقد',
  musaned_no: 'رقم عقد مساند',
  customer_name_ar: 'اسم العميل',
  customer_national_id: 'هوية العميل',
  customer_mobile: 'جوال العميل',
  foreign_agent: 'الوكيل الخارجي',
  visa_no: 'رقم التأشيرة',
  created_date: 'تاريخ الإنشاء',
  sign_date: 'تاريخ التوقيع',
  arrival_date: 'تاريخ الوصول',
  status_ar: 'الحالة',
  total_amount_sar: 'إجمالي العقد',
  salary_sar: 'راتب العاملة',
  created_by_ar: 'أنشئ بواسطة',
  cancel_timestamp: 'تاريخ ووقت الإلغاء',
  cancelled_by_ar: 'جهة الإلغاء',
  cancel_reason_ar: 'سبب الإلغاء',
  offer_price_sar: 'سعر العرض',
  other_fees_sar: 'رسوم أخرى',
  paid_amount_sar: 'المبلغ المدفوع',
  penalty_reason_ar: 'قاعدة الغرامة المطبقة',
  penalty_amount_sar: 'مبلغ الغرامة',
  visa_status_ar: 'حالة التأشيرة',
  row_no: 'م',
  end_date: 'تاريخ الانتهاء',
  amount_sar: 'المبلغ',
  contract_type_ar: 'نوع العقد',
  contract_total_sar: 'قيمة العقد',
  remaining_amount_sar: 'الرصيد المتبقي',
  warranty_status_ar: 'حالة الضمان',
  realized_income_sar: 'الدخل المحقق',
  realized_liability_sar: 'الالتزام القائم',
  refunded_amount_sar: 'المبلغ المسترد',
  followup_type: 'نمط المتابعة',
  contract_date: 'تاريخ العقد',
  days_since_created: 'أيام منذ الإنشاء',
  days_since_update: 'أيام بدون تحديث',
  current_status_ar: 'مسار الحالة الحالي',
  arrival_confirmed_date: 'تأكيد الوصول',
  days_remaining: 'أيام الضمان المتبقية',
  arrival_city_ar: 'مدينة / رحلة الوصول',
  agent_cost_sar: 'تكلفة الوكيل',
  record_seq: 'تسلسل السجل',
  customer_key: 'معرف العميل',
  national_id: 'رقم الهوية الوطنية',
  marital_status_ar: 'الحالة الاجتماعية',
  housing_type_ar: 'نوع السكن',
  city_ar: 'المدينة والحي',
  mediation_contracts_count: 'عقود التوسط',
  rent_contracts_count: 'عقود التشغيل',
  complaints_count: 'عدد الشكاوى',
  source_module: 'المصدر',
  contact_seq: 'رقم الاتصال',
  contact_outcome_ar: 'نتيجة الاتصال',
  applicant_key: 'رمز السيرة',
  applicant_no: 'رقم السيرة',
  gender_ar: 'الجنس',
  age_years: 'العمر',
  linked_contract_no: 'العقد المرتبط',
  cv_or_arrival_date: 'تاريخ التسجيل / الوصول',
  issue_date: 'تاريخ الإصدار',
  remaining_balance_sar: 'المتبقي للتحصيل',
  complaint_no: 'رقم البلاغ / القضية',
  seq_no: 'م',
  record_type_ar: 'التصنيف',
  source_ar: 'مصدر البلاغ',
  status_en: 'حالة البلاغ',
  created_at_ar: 'تاريخ البلاغ',
  resolution_updates_ar: 'تحديثات المعالجة والإقفال',
  voucher_no: 'رقم السند',
  voucher_type_ar: 'نوع السند',
  amount_words_ar: 'المبلغ بالحروف (التفقيط)',
  created_at_str: 'تاريخ السند',
  vat_flag_ar: 'الضريبة',
  cash_sar: 'نقدي',
  transfer_sar: 'حوالة بنكية',
  cheque_sar: 'شيك',
  network_sar: 'شبكة / سداد مساند',
  record_key: 'معرف القيد',
  record_category: 'فئة المستند',
  doc_number: 'رقم الإيصال / الفاتورة',
  doc_date: 'تاريخ المستند',
  party_name_ar: 'اسم الطرف / العميل',
  payment_channel_ar: 'قناة السداد',
  base_amount_sar: 'المبلغ قبل الضريبة',
  vat_amount_sar: 'ضريبة القيمة المضافة',
  description_ar: 'البيان المحاسبي',
};

export const ALSAFEER_CURRENCY_COLUMNS = new Set([
  'monthly_salary_sar',
  'recruitment_cost_sar',
  'daily_cost_sar',
  'total_amount_sar',
  'salary_sar',
  'offer_price_sar',
  'other_fees_sar',
  'paid_amount_sar',
  'penalty_amount_sar',
  'amount_sar',
  'contract_total_sar',
  'remaining_amount_sar',
  'realized_income_sar',
  'realized_liability_sar',
  'refunded_amount_sar',
  'agent_cost_sar',
  'remaining_balance_sar',
  'cash_sar',
  'transfer_sar',
  'cheque_sar',
  'network_sar',
  'base_amount_sar',
  'vat_amount_sar',
]);

let cachedManifest: AlSafeer22Manifest | null = null;
const cachedTables = new Map<AlSafeerTableKey, AlSafeerTableBundle>();

export async function fetchAlSafeerManifest(): Promise<AlSafeer22Manifest> {
  if (cachedManifest) return cachedManifest;
  const resp = await fetch('/data/alsafeer-22-tables/manifest.json');
  if (!resp.ok) {
    throw new Error(`تعذر تحميل فهرس بيانات السفير الماسي (${resp.status})`);
  }
  const data = (await resp.json()) as AlSafeer22Manifest;
  cachedManifest = data;
  return data;
}

export async function fetchAlSafeerTable<T = Record<string, unknown>>(
  tableKey: AlSafeerTableKey
): Promise<AlSafeerTableBundle<T>> {
  const hit = cachedTables.get(tableKey);
  if (hit) return hit as AlSafeerTableBundle<T>;
  const resp = await fetch(`/data/alsafeer-22-tables/${tableKey}.json`);
  if (!resp.ok) {
    throw new Error(`تعذر تحميل جدول ${tableKey} (${resp.status})`);
  }
  const data = (await resp.json()) as AlSafeerTableBundle<T>;
  cachedTables.set(tableKey, data as AlSafeerTableBundle);
  return data;
}

/**
 * Resolves any real Al-Safeer contract from `rec_mediation_contracts` (4,009 rows)
 * for unauthenticated customer self-service tracking using last 4 digits of mobile or national ID.
 */
export async function findAlSafeerContractForPublicTracking(
  contractOrMusanedQuery: string,
  verifyLast4Digits: string
): Promise<Record<string, unknown> | null> {
  const q = contractOrMusanedQuery.trim();
  const last4 = verifyLast4Digits.replace(/\D/g, '').slice(-4);
  if (!q || last4.length < 4) return null;

  try {
    const bundle = await fetchAlSafeerTable<Record<string, unknown>>('rec_mediation_contracts');
    const match = bundle.rows.find((r) => {
      const cNo = String(r.contract_no ?? '').trim();
      const mNo = String(r.musaned_no ?? '').trim();
      const ph = String(r.customer_mobile ?? '').replace(/\D/g, '');
      const nid = String(r.customer_national_id ?? '').replace(/\D/g, '');
      return (cNo === q || mNo === q) && (ph.endsWith(last4) || nid.endsWith(last4));
    });
    if (!match) return null;
    return {
      company_id: 'SAF',
      contract_number: String(match.contract_no ?? ''),
      musaned_number: String(match.musaned_no ?? ''),
      client_name: String(match.customer_name_ar ?? ''),
      client_phone: String(match.customer_mobile ?? ''),
      client_national_id: String(match.customer_national_id ?? ''),
      maid_name: String(match.worker_name || 'قيد التعيين'),
      nationality: String(match.nationality_ar ?? ''),
      profession: String(match.profession_ar ?? ''),
      external_office: String(match.foreign_agent ?? ''),
      visa_number: String(match.visa_no ?? ''),
      stage: String(match.status_ar ?? 'نشط'),
      total_amount: Number(match.total_amount_sar) || 0,
    };
  } catch {
    return null;
  }
}

export interface AlSafeerErpSyncResult {
  syncedForeignAgents: number;
  syncedActiveContractsSlice: number;
  syncedCustomersSlice: number;
  syncedFollowups: number;
  syncedWarranties: number;
  syncedAlternatives: number;
  syncedComplaints: number;
  syncedShelterResidents: number;
  syncedClearances: number;
}

/**
 * Hydrates Al-Safeer Al-Masi (`SAF`) operational modules in both `AdvancedRecruitmentStoreSnapshot`
 * and `realErpDataStore` using the live 22-table dataset while keeping `localStorage` footprint lean.
 */
export async function syncAlSafeerOperationalSliceToErp(): Promise<AlSafeerErpSyncResult> {
  const [
    agentsBundle,
    offersBundle,
    followupsBundle,
    warrantiesBundle,
    alternativesBundle,
    liquidityBundle,
    complaintsBundle,
    residentsBundle,
    contractsBundle,
    customersBundle,
  ] = await Promise.all([
    fetchAlSafeerTable<Record<string, unknown>>('rec_foreign_agents'),
    fetchAlSafeerTable<Record<string, unknown>>('rec_mediation_offers'),
    fetchAlSafeerTable<Record<string, unknown>>('rec_contract_followups'),
    fetchAlSafeerTable<Record<string, unknown>>('rec_contract_warranties'),
    fetchAlSafeerTable<Record<string, unknown>>('rec_contract_alternatives'),
    fetchAlSafeerTable<Record<string, unknown>>('rec_contract_liquidity'),
    fetchAlSafeerTable<Record<string, unknown>>('rec_complaints'),
    fetchAlSafeerTable<Record<string, unknown>>('rec_housing_residents'),
    fetchAlSafeerTable<Record<string, unknown>>('rec_mediation_contracts'),
    fetchAlSafeerTable<Record<string, unknown>>('rec_customers'),
  ]);

  const snap = loadAdvancedRecruitmentSnapshot('SAF');

  // 1. Mediation Offers
  const validOffers: MediationPriceOffer[] = offersBundle.rows
    .filter((r) => Number(r.recruitment_cost_sar) > 0 && Number(r.recruitment_cost_sar) < 100000)
    .map((r, idx) => ({
      id: `SAF-REAL-OFF-${idx + 1}`,
      companyId: 'SAF',
      nationality: String(r.nationality_ar || 'الهند'),
      profession: String(r.profession_ar || 'سائق خاص').replace(/\s*-\s*$/, ''),
      workerSelectionType: String(r.worker_type_ar || '').includes('معين') ? 'معينة' : 'حسب المواصفات',
      priorExperience: 'جديدة',
      ageBand: String(r.age_range || '21 - 40 سنة'),
      religion: 'الكل',
      workerMonthlySalarySar: Number(r.monthly_salary_sar) > 100 ? Number(r.monthly_salary_sar) : 1200,
      agentCostUsd: 0,
      offerPriceBeforeVatSar: Number(r.recruitment_cost_sar) || 866,
      govDelegationFeeSar: 133,
      isActive: true,
    }));

  // 2. Follow-ups (top 120 active follow-ups into interactive 11-stage board)
  const granularFollowups: GranularFollowupRecord[] = followupsBundle.rows.slice(0, 120).map((r) => {
    const daysStale = Number(r.days_since_update) || 0;
    const lastUpd = new Date(Date.now() - daysStale * 86_400_000).toISOString();
    return {
      id: `SAF-FU-${r.contract_no}`,
      companyId: 'SAF',
      contractNumber: String(r.contract_no),
      platformContractNumber: String(r.contract_no),
      clientName: String(r.customer_name_ar || 'عميل السفير الماسي'),
      clientPhone: String(r.customer_mobile || '-'),
      clientNationalId: String(r.customer_national_id || '-'),
      workerName: String(r.worker_name || 'قيد التعيين'),
      passportNumber: '-',
      nationality: String(r.nationality_ar || 'أثيوبيا'),
      profession: String(r.profession_ar || 'عاملة منزلية'),
      agentName: String(r.foreign_agent || 'وكيل معتمد'),
      visaNumber: String(r.visa_no || '-'),
      visaDateGregorian: String(r.contract_date || ''),
      visaDateHijri: '1448 هـ',
      comprehensiveRehabVisa: false,
      goSignal: false,
      vaccineDose1: true,
      vaccineDose2: true,
      backoutCount: 0,
      milestones: {
        contract_sent: { done: true, date: String(r.contract_date || ''), updatedBy: 'مزامنة السفير الماسي' },
      },
      lastUpdatedAt: lastUpd,
      marketerName: 'فريق عقود السفير الماسي',
      contractTags: [String(r.followup_type || 'automatic')],
    };
  });

  // 3. Warranties (all 108 active warranty contracts)
  const warranties: WarrantyContractRecord[] = warrantiesBundle.rows.map((r) => {
    const rem = Number(r.days_remaining) || 0;
    const arrStr = String(r.arrival_date || '').replace(/\//g, '-');
    const endIso = new Date(Date.now() + rem * 86_400_000).toISOString().slice(0, 10);
    return {
      id: `SAF-WAR-${r.contract_no}`,
      companyId: 'SAF',
      contractNumber: String(r.contract_no),
      clientName: String(r.customer_name_ar || 'عميل'),
      clientPhone: String(r.customer_mobile || '-'),
      workerName: `عقد ضمان #${r.contract_no}`,
      nationality: String(r.nationality_ar || 'الفلبين'),
      agentName: String(r.foreign_agent || 'وكيل خارجي'),
      arrivalDate: arrStr,
      warrantyEndDate: endIso,
      extendedDays: 0,
      status: rem > 0 ? 'ساري تحت الضمان' : 'منتهي الضمان',
      agentSplit: { ...DEFAULT_AGENT_PAYMENT_SPLIT },
      operationsLog: [
        {
          type: 'extend_warranty',
          date: arrStr,
          actor: 'مزامنة الوصول',
          note: `متبقي بالضمان ${rem} يوماً — مدينة الوصول: ${r.arrival_city_ar || 'الرياض'}`,
        },
      ],
    };
  });

  // 4. Agent Alternatives (top 100 alternative records)
  const agentAlternatives: AgentAlternativeRecord[] = alternativesBundle.rows.slice(0, 100).map((r) => ({
    id: `SAF-ALT-${r.record_seq}`,
    companyId: 'SAF',
    originalContractNumber: String(r.contract_no),
    clientName: String(r.customer_name_ar || 'عميل'),
    backedOutWorkerName: 'عاملة مستبدلة',
    replacementWorkerName: String(r.worker_name || '-'),
    agentName: String(r.foreign_agent || '-'),
    nationality: String(r.nationality_ar || '-'),
    inShelter: true,
    shelterName: 'سكن شركة السفير الماسي - الرياض',
    assignedToNewContract: true,
    statusAr: 'تم التسليم للعميل',
    daysElapsed: 0,
    updatedAt: String(r.sign_date || ''),
  }));

  // 5. Clearances & Realized Profit Slice (top 120 liquidity rows)
  const contractClearances: ContractClearanceRecord[] = liquidityBundle.rows.slice(0, 120).map((r) => {
    const gross = Number(r.contract_total_sar) || 0;
    const realized = Number(r.realized_income_sar) || 0;
    const vat = Math.round((gross - gross / 1.15) * 100) / 100;
    return {
      id: `SAF-LIQ-${r.row_no}`,
      companyId: 'SAF',
      clearanceType: 'مخالصة عقد توسط',
      contractNumber: String(r.contract_no),
      clientName: `عقد سيولة #${r.contract_no}`,
      workerName: String(r.warranty_status_ar || '-'),
      nationality: 'متعدد',
      grossRevenueSar: gross,
      vatAmountSar: vat,
      agentCostSar: 0,
      govAndVisaFeesSar: 133,
      ticketAndShelterCostSar: 0,
      refundOrPenaltySar: Number(r.refunded_amount_sar) || 0,
      netContractProfitSar: realized,
      clearedAt: String(r.sign_date || ''),
      clearedBy: 'سجل السيولة المعتمد',
      status: 'معتمدة ومقفلة مالياً',
    };
  });

  // 6. Complaints & Cases (top 120 complaints)
  const escalatedCases: EscalatedLaborCaseRecord[] = complaintsBundle.rows.slice(0, 120).map((r) => {
    const isClosed = /closed/i.test(String(r.status_en || ''));
    const daysOpen = isClosed ? 0 : 7;
    return {
      id: `SAF-CMP-${r.complaint_no}`,
      companyId: 'SAF',
      caseNumber: String(r.complaint_no),
      parentComplaintNumber: String(r.complaint_no),
      recordCategory: 'شكوى',
      originParty: String(r.source_ar || '').includes('وكيل') ? 'الوكيل الخارجي' : 'العميل',
      submissionAuthority: 'داخلي بالمكتب',
      clientName: String(r.customer_name_ar || '-'),
      workerName: String(r.worker_name || '-'),
      summaryAr: String(r.notes_ar || '-'),
      openedDate: String(r.created_at_ar || ''),
      daysOpen,
      colorAlert: computeComplaintColorEscalation(daysOpen, isClosed),
      status: isClosed ? 'مغلقة ومنتهية' : 'مفتوحة',
    };
  });

  // 7. Shelter Residents -> Worker 360 Dossiers (all 110 housed workers)
  const worker360Dossiers: Worker360DossierRecord[] = residentsBundle.rows.map((r) => ({
    id: `SAF-RES-${r.serial_no}`,
    companyId: 'SAF',
    workerCode: `SHL-${r.serial_no}`,
    nameAr: String(r.worker_name || '-'),
    nameEn: String(r.worker_name || '-'),
    nationality: String(r.nationality_ar || '-'),
    profession: 'عاملة منزلية',
    religion: 'الكل',
    age: 29,
    maritalStatus: 'غير محدد',
    monthlySalarySar: 1200,
    agentName: 'وكيل معتمد',
    passportNumber: String(r.passport_no || '-'),
    passportIssueDate: '-',
    passportExpiryDate: '-',
    passportIssuePlace: '-',
    borderNumber: '-',
    iqamaNumber: '-',
    homeRelativeName: '-',
    homeRelativePhone: String(r.contact_phone || '-'),
    homeRelativeAddress: String(r.nationality_ar || '-'),
    vaccineDose1: true,
    vaccineDose2: true,
    approvedForPublicCatalog: String(r.shelter_reason_ar || '').includes('نقل خدمات'),
    hideSalaryOnPrint: false,
    hidePhoneOnPrint: true,
    priorExperiencesSummary: String(r.shelter_reason_ar || 'مقيمة بالسكن'),
    skillsList: ['التدبير المنزلي'],
    languagesList: ['العربية المبسطة', 'الإنجليزية'],
    contractHistory: [],
    shelterMovements: [
      {
        shelterName: 'دار إيواء السفير الماسي - الرياض',
        action: `${r.shelter_reason_ar || 'تسكين'} (${r.days_in_shelter || 0} يوم بالسكن)`,
        date: String(r.shelter_entry_date || ''),
        staff: String(r.action_taken_ar || 'إدارة الإيواء'),
      },
    ],
    trialAndComplaintsLog: [],
    rationsAndMedicalLog: [],
  }));

  await saveAdvancedRecruitmentSnapshot('SAF', {
    ...snap,
    mediationOffers: validOffers.length > 0 ? [...validOffers, ...snap.mediationOffers.slice(0, 4)] : snap.mediationOffers,
    granularFollowups,
    warranties,
    agentAlternatives,
    contractClearances,
    escalatedCases,
    worker360Dossiers,
  });

  // 8. Sync Foreign Agencies (54), Recent Active Contracts (250), Customers (250), Shelter Residents (110) into realErpDataStore
  const officeRecords = agentsBundle.rows
    .filter((r) => String(r.agent_name || '').trim() !== '')
    .map((r, i) => ({
      id: `SAF-AG-${i + 1}`,
      company_id: 'SAF',
      name: String(r.agent_name),
      country: String(r.country_ar || ''),
      email: String(r.email || ''),
      license_no: String(r.license_no || ''),
      phone: String(r.phone || ''),
      contracts_count: Number(r.contracts_count) || 0,
      confirmed_arrivals: Number(r.confirmed_arrivals) || 0,
      status: 'نشط',
    }));

  const followupByNo = new Map<string, Record<string, unknown>>();
  for (const f of followupsBundle.rows) {
    const k = String(f.contract_no || '').trim();
    if (k && !followupByNo.has(k)) followupByNo.set(k, f);
  }
  const liquidityByNo = new Map<string, Record<string, unknown>>();
  for (const l of liquidityBundle.rows) {
    const k = String(l.contract_no || '').trim();
    if (k && !liquidityByNo.has(k)) liquidityByNo.set(k, l);
  }
  const warrantyByNo = new Map<string, Record<string, unknown>>();
  for (const w of warrantiesBundle.rows) {
    const k = String(w.contract_no || '').trim();
    if (k && !warrantyByNo.has(k)) warrantyByNo.set(k, w);
  }

  const parseMdyToIso = (raw: unknown): string => {
    const s = String(raw || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (!m) return '';
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    const yr = Number(m[3]);
    const mo = p1 > 12 ? p2 : p1;
    const dy = p1 > 12 ? p1 : p2;
    return `${String(yr).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
  };

  const contractRecords = contractsBundle.rows.slice(0, 250).map((r) => {
    const cNo = String(r.contract_no || '').trim();
    const fol = followupByNo.get(cNo);
    const liq = liquidityByNo.get(cNo);
    const war = warrantyByNo.get(cNo);
    const statusAr = String(r.status_ar || '').trim();
    const musanedNo = String(r.musaned_no || '').trim();
    const visaNo = String(r.visa_no || fol?.visa_no || '').trim();
    const arrivalIso = parseMdyToIso(r.arrival_date);
    const hasWarranty = Boolean(war && Number(war.days_remaining) > 0);
    let canonicalStage = 'عقود جديدة';
    if (statusAr.includes('ملغ') || statusAr.includes('مرتجع')) {
      canonicalStage = 'مرتجع';
    } else if (statusAr.includes('تذكرة') && !arrivalIso) {
      canonicalStage = 'تذكرة';
    } else if (statusAr === 'تم الوصول' || statusAr.startsWith('تم الوصول') || arrivalIso) {
      canonicalStage = hasWarranty ? 'وصول' : 'مكتمل';
    } else if (statusAr.includes('تفييز') || statusAr.includes('سفارة')) {
      canonicalStage = 'تفييز';
    } else if (
      statusAr.includes('تفويض') ||
      statusAr.includes('ارسال العقد') ||
      statusAr.includes('TESDA') ||
      statusAr.includes('OWWA') ||
      statusAr.includes('الفحص')
    ) {
      canonicalStage = 'تفويض';
    } else if (
      statusAr.includes('تم سداد') ||
      statusAr.includes('تم الدفع') ||
      statusAr === 'موقع' ||
      Boolean(musanedNo)
    ) {
      canonicalStage = 'مساند';
    }

    const totalAmt = Number(r.total_amount_sar) || Number(liq?.contract_total_sar) || 0;
    const creatorName = String(r.created_by_ar || '').trim();
    const workerLabel = String(r.worker_name || fol?.worker_name || '').trim() || 'قيد تعيين العاملة';

    return {
      id: `SAF-CNT-${cNo}`,
      company_id: 'SAF',
      contract_number: cNo,
      musaned_number: musanedNo || (visaNo ? `تأشيرة ${visaNo}` : `عقد ${cNo}`),
      client_name: String(r.customer_name_ar || fol?.customer_name_ar || ''),
      client_national_id: String(r.customer_national_id || fol?.customer_national_id || ''),
      client_phone: String(r.customer_mobile || fol?.customer_mobile || ''),
      nationality: String(r.nationality_ar || 'أثيوبيا'),
      profession: String(r.profession_ar || 'عاملة منزلية'),
      maid_name: workerLabel,
      worker_name: workerLabel,
      external_office: String(r.foreign_agent || fol?.foreign_agent || ''),
      visa_number: visaNo,
      created_at: parseMdyToIso(r.created_date) || '2026-12-01',
      stage: canonicalStage,
      warranty_status: hasWarranty ? `ساري (${war?.days_remaining} يوم)` : 'نشط',
      payment_status: totalAmt > 0 && canonicalStage !== 'عقود جديدة' ? 'مدفوع' : 'بانتظار السداد',
      amount: totalAmt,
      total_amount: totalAmt,
      created_by_ar: creatorName || undefined,
      sales_rep: creatorName || undefined,
      created_by_name: creatorName,
      branch: 'شركة السفير الماسي للاستقدام',
    };
  });

  const customerRecords = customersBundle.rows.slice(0, 250).map((r) => ({
    id: `SAF-CUS-${r.customer_key}`,
    company_id: 'SAF',
    name: String(r.customer_name_ar || ''),
    national_id: String(r.national_id || ''),
    phone: String(r.mobile || ''),
    city: String(r.city_ar || 'الرياض'),
    marital_status: String(r.marital_status_ar || ''),
    housing_type: String(r.housing_type_ar || ''),
    contracts_count: Number(r.mediation_contracts_count) || 1,
    status: 'نشط',
  }));

  const shelterRecords = residentsBundle.rows.map((r) => ({
    id: `SAF-SHL-${r.serial_no}`,
    company_id: 'SAF',
    worker_name: String(r.worker_name || ''),
    passport_number: String(r.passport_no || ''),
    nationality: String(r.nationality_ar || ''),
    reason: String(r.shelter_reason_ar || ''),
    check_in_date: String(r.shelter_entry_date || ''),
    days_stayed: Number(r.days_in_shelter) || 0,
    status: String(r.action_taken_ar || 'مقيمة بالسكن'),
  }));

  await Promise.all([
    realErpDataStore.importRealRecordsBatch('offices', officeRecords),
    realErpDataStore.importRealRecordsBatch('contracts', contractRecords),
    realErpDataStore.importRealRecordsBatch('clients', customerRecords),
    realErpDataStore.importRealRecordsBatch('shelter_inmates', shelterRecords),
  ]);

  return {
    syncedForeignAgents: officeRecords.length,
    syncedActiveContractsSlice: contractRecords.length,
    syncedCustomersSlice: customerRecords.length,
    syncedFollowups: granularFollowups.length,
    syncedWarranties: warranties.length,
    syncedAlternatives: agentAlternatives.length,
    syncedComplaints: escalatedCases.length,
    syncedShelterResidents: shelterRecords.length,
    syncedClearances: contractClearances.length,
  };
}

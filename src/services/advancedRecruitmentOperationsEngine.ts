/**
 * advancedRecruitmentOperationsEngine.ts
 * --------------------------------------
 * Native Enterprise Engine for Khalid Al-Sulaim Holding Group ERP (`kas-erp.com`)
 * powering all 24 specialized Recruitment, Operating, Print-Template, Custom-Report,
 * Quality/Warranty, Contract-Clearance, Tiered-Commission, SMS-Tracking, Worker-360,
 * and Historical Archive Migration workflows across SAF, TOP, YAQ, and DAR.
 */

import { supabase, isSupabaseConfigured, isDummySupabase } from './supabaseClient';
import { realErpDataStore } from './realErpDataStore';
import { SAUDI_RIYAL_SYMBOL } from '../utils/saudiRiyal';

export type RecruitmentSubsidiaryId = 'SAF' | 'TOP' | 'YAQ' | 'DAR';

export const SUBSIDIARY_META: Record<
  RecruitmentSubsidiaryId,
  {
    nameAr: string;
    nameEn: string;
    crNumber: string;
    licenseNo: string;
    cityAr: string;
    unifiedPhone: string;
    vatNumber: string;
  }
> = {
  SAF: {
    nameAr: 'شركة السفير الماسي للاستقدام',
    nameEn: 'Al-Safeer Al-Masi Recruitment Co.',
    crNumber: '1010377741',
    licenseNo: '149',
    cityAr: 'الرياض - حي المعذر - شارع التخصصي',
    unifiedPhone: '0112813982',
    vatNumber: '300024238600003',
  },
  TOP: {
    nameAr: 'شركة توباز للاستقدام',
    nameEn: 'Topaz Recruitment Co.',
    crNumber: '1010592114',
    licenseNo: '38-214',
    cityAr: 'الرياض',
    unifiedPhone: '920001498',
    vatNumber: '310248911200003',
  },
  YAQ: {
    nameAr: 'شركة ياقوت نجد للاستقدام',
    nameEn: 'Yaqout Najd Recruitment Co.',
    crNumber: '1010621409',
    licenseNo: '38-305',
    cityAr: 'الرياض',
    unifiedPhone: '920001498',
    vatNumber: '310319450100003',
  },
  DAR: {
    nameAr: 'دار الرواد للاستقدام والإيواء',
    nameEn: 'Dar Al-Rowad Recruitment & Housing Co.',
    crNumber: '1010688312',
    licenseNo: '38-412',
    cityAr: 'الرياض',
    unifiedPhone: '920001498',
    vatNumber: '310481120900003',
  },
};

export function normalizeRecCompanyId(companyId?: string | null): RecruitmentSubsidiaryId {
  const up = String(companyId || 'SAF').trim().toUpperCase();
  if (up === 'TOP' || up === 'YAQ' || up === 'DAR' || up === 'SAF') return up;
  return 'SAF';
}

/* ============================================================================
 * 1. ARABIC TAFQEET (تفقيط المبالغ بالحروف العربية في السندات والعقود)
 * ========================================================================== */

const ONES_AR = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const TENS_AR = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS_AR = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function convertUnderThousandAr(n: number): string {
  if (n <= 0) return '';
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(HUNDREDS_AR[h]);
  if (rem > 0) {
    if (rem < 20) {
      parts.push(ONES_AR[rem]);
    } else {
      const o = rem % 10;
      const t = Math.floor(rem / 10);
      if (o > 0) parts.push(`${ONES_AR[o]} و${TENS_AR[t]}`);
      else parts.push(TENS_AR[t]);
    }
  }
  return parts.join(' و');
}

export function tafqeetSarAr(amount: number): string {
  const safe = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100);
  const riyals = Math.floor(safe);
  const halalas = Math.round((safe - riyals) * 100);

  if (riyals === 0 && halalas === 0) {
    return 'صفر ريال سعودي فقط لا غير';
  }

  const chunks: string[] = [];
  const millions = Math.floor(riyals / 1_000_000);
  const thousands = Math.floor((riyals % 1_000_000) / 1_000);
  const rest = riyals % 1_000;

  if (millions > 0) {
    if (millions === 1) chunks.push('مليون');
    else if (millions === 2) chunks.push('مليونان');
    else if (millions <= 10) chunks.push(`${convertUnderThousandAr(millions)} ملايين`);
    else chunks.push(`${convertUnderThousandAr(millions)} مليون`);
  }

  if (thousands > 0) {
    if (thousands === 1) chunks.push('ألف');
    else if (thousands === 2) chunks.push('ألفان');
    else if (thousands <= 10) chunks.push(`${convertUnderThousandAr(thousands)} آلاف`);
    else chunks.push(`${convertUnderThousandAr(thousands)} ألف`);
  }

  if (rest > 0) {
    chunks.push(convertUnderThousandAr(rest));
  }

  const riyalText = chunks.length > 0 ? `${chunks.join(' و')} ريال سعودي` : '';
  const halalaText = halalas > 0 ? `${convertUnderThousandAr(halalas)} هللة` : '';

  if (riyalText && halalaText) return `${riyalText} و${halalaText} فقط لا غير`;
  if (riyalText) return `${riyalText} فقط لا غير`;
  return `${halalaText} فقط لا غير`;
}

/* ============================================================================
 * 2. CONTRACT PRICING, 3 MANAGER DISCOUNT MODES & GATEWAY/GOV FEES
 * ========================================================================== */

export type ManagerDiscountMode =
  | 'none'
  | 'on_gross_total'
  | 'on_base_cost'
  | 'on_office_fee_reducing_vat';

export type PaymentChannelKind =
  | 'platform_sadad'
  | 'platform_visa'
  | 'platform_transfer'
  | 'mada_pos'
  | 'bank_transfer';

export type RevenueRecognitionMode = 'deferred_revenue' | 'direct_revenue';

export interface RecruitmentFinancialConfig {
  vatRatePercent: number; // 15
  usdExchangeRate: number; // 3.75
  madaFeePercent: number; // 0.8
  madaFeeCapSar: number; // 42
  platformVisaFeePercent: number; // 2.4
  platformTransferFeeSar: number; // 2.94
  platformSadadFeeSar: number; // 125.35
  defaultGovDelegationFeeSar: number; // 133 (non-taxable, account 5001003)
  govDelegationExpenseAccountCode: string; // '5001003'
  revenueRecognitionMode: RevenueRecognitionMode;
  requireDualApprovalForRefunds: boolean;
}

export const DEFAULT_RECRUITMENT_FIN_CONFIG: RecruitmentFinancialConfig = {
  vatRatePercent: 15,
  usdExchangeRate: 3.75,
  madaFeePercent: 0.8,
  madaFeeCapSar: 42,
  platformVisaFeePercent: 2.4,
  platformTransferFeeSar: 2.94,
  platformSadadFeeSar: 125.35,
  defaultGovDelegationFeeSar: 133,
  govDelegationExpenseAccountCode: '5001003',
  revenueRecognitionMode: 'deferred_revenue',
  requireDualApprovalForRefunds: true,
};

export interface ContractPricingResult {
  baseOfferPriceSar: number;
  agentCostUsd: number;
  agentCostSar: number;
  officeMarginBeforeDiscountSar: number;
  managerDiscountMode: ManagerDiscountMode;
  managerDiscountSar: number;
  taxableBaseSar: number;
  vatAmountSar: number;
  nonTaxableGovFeesSar: number;
  insuranceFeeSar: number;
  paymentGatewayFeeSar: number;
  netPayableByClientSar: number;
  expectedNetProfitSar: number;
  tafqeetAr: string;
}

export function computeContractPricingWithManagerDiscount(params: {
  baseOfferPriceSar: number;
  agentCostUsd: number;
  managerDiscountMode: ManagerDiscountMode;
  managerDiscountSar: number;
  nonTaxableGovFeesSar?: number;
  insuranceFeeSar?: number;
  paymentChannel?: PaymentChannelKind;
  config?: RecruitmentFinancialConfig;
}): ContractPricingResult {
  const cfg = params.config || DEFAULT_RECRUITMENT_FIN_CONFIG;
  const baseOffer = Math.max(0, Number(params.baseOfferPriceSar) || 0);
  const agentUsd = Math.max(0, Number(params.agentCostUsd) || 0);
  const agentSar = Math.round(agentUsd * cfg.usdExchangeRate * 100) / 100;
  const officeMargin = Math.max(0, baseOffer - agentSar);
  const rawDiscount = Math.max(0, Number(params.managerDiscountSar) || 0);
  const nonTaxGov =
    params.nonTaxableGovFeesSar !== undefined
      ? Math.max(0, Number(params.nonTaxableGovFeesSar) || 0)
      : cfg.defaultGovDelegationFeeSar;
  const insurance = Math.max(0, Number(params.insuranceFeeSar) || 0);
  const vatRate = cfg.vatRatePercent / 100;

  let taxableBase = baseOffer;
  let vatAmount = Math.round(baseOffer * vatRate * 100) / 100;
  let appliedDiscount = 0;
  let grossAfterDiscount = 0;

  if (params.managerDiscountMode === 'on_office_fee_reducing_vat') {
    // Discount applies specifically to office fee portion, reducing VAT proportionally
    appliedDiscount = Math.min(rawDiscount, officeMargin > 0 ? officeMargin : baseOffer);
    taxableBase = Math.max(0, baseOffer - appliedDiscount);
    vatAmount = Math.round(taxableBase * vatRate * 100) / 100;
    grossAfterDiscount = taxableBase + vatAmount + nonTaxGov + insurance;
  } else if (params.managerDiscountMode === 'on_base_cost') {
    appliedDiscount = Math.min(rawDiscount, baseOffer);
    taxableBase = Math.max(0, baseOffer - appliedDiscount);
    vatAmount = Math.round(taxableBase * vatRate * 100) / 100;
    grossAfterDiscount = taxableBase + vatAmount + nonTaxGov + insurance;
  } else if (params.managerDiscountMode === 'on_gross_total') {
    const initialGross = baseOffer + vatAmount + nonTaxGov + insurance;
    appliedDiscount = Math.min(rawDiscount, initialGross);
    grossAfterDiscount = Math.max(0, initialGross - appliedDiscount);
  } else {
    grossAfterDiscount = baseOffer + vatAmount + nonTaxGov + insurance;
  }

  grossAfterDiscount = Math.round(grossAfterDiscount * 100) / 100;

  let gatewayFee = 0;
  const ch = params.paymentChannel || 'platform_sadad';
  if (ch === 'mada_pos') {
    gatewayFee = Math.min(
      cfg.madaFeeCapSar,
      Math.round(grossAfterDiscount * (cfg.madaFeePercent / 100) * 100) / 100
    );
  } else if (ch === 'platform_visa') {
    gatewayFee = Math.round(grossAfterDiscount * (cfg.platformVisaFeePercent / 100) * 100) / 100;
  } else if (ch === 'platform_transfer') {
    gatewayFee = cfg.platformTransferFeeSar;
  } else if (ch === 'platform_sadad') {
    gatewayFee = cfg.platformSadadFeeSar;
  }

  const netRevenueExclVat = Math.max(0, grossAfterDiscount - vatAmount - nonTaxGov - insurance);
  const expectedNetProfit =
    Math.round((netRevenueExclVat - agentSar - gatewayFee) * 100) / 100;

  return {
    baseOfferPriceSar: baseOffer,
    agentCostUsd: agentUsd,
    agentCostSar: agentSar,
    officeMarginBeforeDiscountSar: officeMargin,
    managerDiscountMode: params.managerDiscountMode,
    managerDiscountSar: appliedDiscount,
    taxableBaseSar: taxableBase,
    vatAmountSar: vatAmount,
    nonTaxableGovFeesSar: nonTaxGov,
    insuranceFeeSar: insurance,
    paymentGatewayFeeSar: gatewayFee,
    netPayableByClientSar: grossAfterDiscount,
    expectedNetProfitSar: expectedNetProfit,
    tafqeetAr: tafqeetSarAr(grossAfterDiscount),
  };
}

/* ============================================================================
 * 3. MEDIATION PRICE OFFERS, TRANSMITTALS & 11-STAGE GRANULAR FOLLOW-UP
 * ========================================================================== */

export interface MediationPriceOffer {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  nationality: string;
  profession: string;
  workerSelectionType: 'معينة' | 'معروفة' | 'حسب المواصفات';
  priorExperience: 'سبق لها العمل' | 'جديدة';
  ageBand: string;
  religion: 'مسلم' | 'غير مسلم' | 'الكل';
  workerMonthlySalarySar: number;
  agentCostUsd: number;
  offerPriceBeforeVatSar: number;
  govDelegationFeeSar: number;
  isActive: boolean;
}

export type GranularMilestoneKey =
  | 'contract_sent'
  | 'embassy_contract'
  | 'security_check'
  | 'medical_check'
  | 'training'
  | 'tesda_cert'
  | 'owwa_cert'
  | 'mofa_biometrics'
  | 'visa_stamped'
  | 'travel_permit'
  | 'ticket_booked';

export const GRANULAR_MILESTONE_LABELS_AR: Record<GranularMilestoneKey, string> = {
  contract_sent: 'إرسال العقد للوكيل',
  embassy_contract: 'توثيق عقد السفارة',
  security_check: 'الفحص الأمني',
  medical_check: 'الفحص الطبي المعتمد',
  training: 'مركز التدريب والتأهيل',
  tesda_cert: 'شهادة التدريب المهني (TESDA - الفلبين)',
  owwa_cert: 'مكتب رعاية العمالة (OWWA - الفلبين)',
  mofa_biometrics: 'تبصيم الخارجية (بيوميتريك)',
  visa_stamped: 'التأشير على الجواز',
  travel_permit: 'إصدار تصريح السفر',
  ticket_booked: 'حجز تذكرة الطيران',
};

export function getApplicableMilestonesForNationality(nationality: string): GranularMilestoneKey[] {
  const isPhilippines = /فلبين|philipp/i.test(nationality || '');
  if (isPhilippines) {
    return [
      'contract_sent',
      'embassy_contract',
      'security_check',
      'medical_check',
      'training',
      'tesda_cert',
      'owwa_cert',
      'mofa_biometrics',
      'visa_stamped',
      'travel_permit',
      'ticket_booked',
    ];
  }
  return [
    'contract_sent',
    'embassy_contract',
    'security_check',
    'medical_check',
    'training',
    'mofa_biometrics',
    'visa_stamped',
    'travel_permit',
    'ticket_booked',
  ];
}

export type StaleFollowupTier = 'fresh' | 'blue_10_20' | 'green_21_30' | 'yellow_31_40' | 'red_41_plus';

export function classifyStaleFollowupDays(daysSinceLastUpdate: number): {
  tier: StaleFollowupTier;
  labelAr: string;
} {
  if (daysSinceLastUpdate >= 41) return { tier: 'red_41_plus', labelAr: 'توقف حرج (+41 يوماً - أحمر)' };
  if (daysSinceLastUpdate >= 31) return { tier: 'yellow_31_40', labelAr: 'توقف مرتفع (31-40 يوماً - أصفر)' };
  if (daysSinceLastUpdate >= 21) return { tier: 'green_21_30', labelAr: 'تأخر متوسط (21-30 يوماً - أخضر)' };
  if (daysSinceLastUpdate >= 10) return { tier: 'blue_10_20', labelAr: 'تحتاج متابعة (10-20 يوماً - أزرق)' };
  return { tier: 'fresh', labelAr: 'محدّثة ضمن النطاق الطبيعي' };
}

export interface GranularFollowupRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  contractNumber: string;
  platformContractNumber: string;
  clientName: string;
  clientPhone: string;
  clientNationalId: string;
  sponsorshipTransferClientName?: string;
  sponsorshipTransferNationalId?: string;
  workerName: string;
  passportNumber: string;
  nationality: string;
  profession: string;
  agentName: string;
  visaNumber: string;
  visaDateGregorian: string;
  visaDateHijri: string;
  comprehensiveRehabVisa: boolean;
  goSignal: boolean;
  vaccineDose1: boolean;
  vaccineDose2: boolean;
  backoutCount: number;
  milestones: Partial<Record<GranularMilestoneKey, { done: boolean; date: string; updatedBy: string }>>;
  lastUpdatedAt: string;
  marketerName: string;
  contractTags: string[];
}

export interface AgentTransmittalBatch {
  id: string;
  transmittalNumber: string;
  companyId: RecruitmentSubsidiaryId;
  agentName: string;
  agentEmail: string;
  nationality: string;
  contractNumbers: string[];
  sentCount: number;
  confirmedArrivalsCount: number;
  cancelledCount: number;
  createdAt: string;
  createdBy: string;
  emailSentAt: string | null;
  notes: string;
}

export interface AgentAlternativeRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  originalContractNumber: string;
  clientName: string;
  backedOutWorkerName: string;
  replacementWorkerName: string;
  agentName: string;
  nationality: string;
  inShelter: boolean;
  shelterName: string;
  assignedToNewContract: boolean;
  statusAr: 'بانتظار البديل' | 'وصل البديل للسكن' | 'تم التسليم للعميل' | 'تم الترحيل';
  daysElapsed: number;
  updatedAt: string;
}

export interface CustomerWorkerSelectionLink {
  token: string;
  companyId: RecruitmentSubsidiaryId;
  contractNumber: string;
  clientName: string;
  clientPhone: string;
  nationality: string;
  profession: string;
  createdAt: string;
  expiresAt: string;
  selectedWorkerId: string | null;
  selectedWorkerName: string | null;
  selectedAt: string | null;
  hideWorkerSalary: boolean;
  hideWorkerContact: boolean;
}

/* ============================================================================
 * 4. 7-STAGE AGENT PAYMENT SPLITS, WARRANTY ACTIONS, QUALITY 10/10 & PENALTIES
 * ========================================================================== */

export interface AgentPaymentMilestoneSplit {
  afterSigningPercent: number;
  afterWorkerSelectionPercent: number;
  afterPlatformAcceptancePercent: number;
  afterEmbassyContractPercent: number;
  afterVisaStampingPercent: number;
  afterTravelPermitPercent: number;
  afterArrivalPercent: number;
  alternativeCostUsd: number;
}

export const DEFAULT_AGENT_PAYMENT_SPLIT: AgentPaymentMilestoneSplit = {
  afterSigningPercent: 0,
  afterWorkerSelectionPercent: 0,
  afterPlatformAcceptancePercent: 0,
  afterEmbassyContractPercent: 0,
  afterVisaStampingPercent: 25,
  afterTravelPermitPercent: 0,
  afterArrivalPercent: 75,
  alternativeCostUsd: 0,
};

export type WarrantyOperationType =
  | 'extend_warranty'
  | 'receive_worker_from_client'
  | 'report_worker_absconding';

export interface WarrantyContractRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  contractNumber: string;
  clientName: string;
  clientPhone: string;
  workerName: string;
  nationality: string;
  agentName: string;
  arrivalDate: string;
  warrantyEndDate: string;
  extendedDays: number;
  status: 'ساري تحت الضمان' | 'ممدد الضمان' | 'مستلمة من العميل' | 'بلاغ تغيب عن العمل' | 'منتهي الضمان';
  agentSplit: AgentPaymentMilestoneSplit;
  operationsLog: Array<{
    type: WarrantyOperationType;
    date: string;
    actor: string;
    note: string;
  }>;
}

export interface ContractQualityScorecard {
  efficiencyScore10: number;
  effectivenessScore10: number;
  overallPercent: number;
  criteria: Array<{
    group: 'الكفاءة' | 'الفاعلية';
    labelAr: string;
    score: number;
    maxScore: number;
    passed: boolean;
  }>;
}

export function evaluateContractQualityScorecard(input: {
  executionDays: number;
  internalNonConformityCount: number;
  directCostRatioPercent: number;
  indirectCostRatioPercent: number;
  complaintsCount: number;
  clientSatisfactionPercent: number;
  workerSatisfactionPercent: number;
}): ContractQualityScorecard {
  const c1 = input.executionDays <= 60;
  const c2 = input.internalNonConformityCount === 0;
  const c3 = input.directCostRatioPercent <= 75;
  const c4 = input.indirectCostRatioPercent <= 20;

  const e1 = input.executionDays <= 90;
  const e2 = input.complaintsCount <= 1;
  const e3 = input.clientSatisfactionPercent >= 90;
  const e4 = input.workerSatisfactionPercent >= 90;

  const criteria = [
    { group: 'الكفاءة' as const, labelAr: 'التنفيذ والوصول خلال 60 يوماً', score: c1 ? 2.5 : 0, maxScore: 2.5, passed: c1 },
    { group: 'الكفاءة' as const, labelAr: 'انعدام حالات عدم المطابقة في ضبط الجودة الداخلي', score: c2 ? 2.5 : 0, maxScore: 2.5, passed: c2 },
    { group: 'الكفاءة' as const, labelAr: 'انضباط نسبة التكاليف المباشرة للمشروع', score: c3 ? 2.5 : 0, maxScore: 2.5, passed: c3 },
    { group: 'الكفاءة' as const, labelAr: 'التكاليف غير المباشرة أقل من أو تساوي 20%', score: c4 ? 2.5 : 0, maxScore: 2.5, passed: c4 },
    { group: 'الفاعلية' as const, labelAr: 'التنفيذ ضمن السقف النظامي (90 يوماً)', score: e1 ? 2.5 : 0, maxScore: 2.5, passed: e1 },
    { group: 'الفاعلية' as const, labelAr: 'عدد الشكاوى المسجلة لا يتجاوز شكوى واحدة', score: e2 ? 2.5 : 0, maxScore: 2.5, passed: e2 },
    { group: 'الفاعلية' as const, labelAr: 'نسبة رضا العميل 90% فأعلى', score: e3 ? 2.5 : 0, maxScore: 2.5, passed: e3 },
    { group: 'الفاعلية' as const, labelAr: 'نسبة رضا واستقرار العاملة 90% فأعلى', score: e4 ? 2.5 : 0, maxScore: 2.5, passed: e4 },
  ];

  const eff = criteria.filter((x) => x.group === 'الكفاءة').reduce((s, x) => s + x.score, 0);
  const fct = criteria.filter((x) => x.group === 'الفاعلية').reduce((s, x) => s + x.score, 0);
  return {
    efficiencyScore10: eff,
    effectivenessScore10: fct,
    overallPercent: Math.round(((eff + fct) / 20) * 100),
    criteria,
  };
}

export function calculateDelayAndCancellationPenalty(params: {
  contractTotalSar: number;
  paidAmountSar: number;
  daysSinceSigning: number;
  slaLimitDays?: number; // default 90
  dailyDelayFineSar?: number; // default 100 SAR/day
  isCancelled: boolean;
  cancelledBy?: 'client' | 'office' | 'agent';
  visaIssued?: boolean;
}): {
  delayDays: number;
  delayPenaltySar: number;
  cancellationPenaltySar: number;
  cancellationRuleReasonAr: string;
  netRefundToClientSar: number;
} {
  const sla = params.slaLimitDays ?? 90;
  const dailyFine = params.dailyDelayFineSar ?? 100;
  const delayDays = Math.max(0, params.daysSinceSigning - sla);
  const delayPenaltySar = delayDays * dailyFine;

  let cancellationPenaltySar = 0;
  let cancellationRuleReasonAr = 'العقد سارٍ (غير ملغى)';

  if (params.isCancelled) {
    if (params.daysSinceSigning <= 5) {
      cancellationPenaltySar = 0;
      cancellationRuleReasonAr = 'إعفاء كامل من الغرامة لأن مدة العقد أقل من 6 أيام من التوقيع';
    } else if (params.cancelledBy === 'office' || params.cancelledBy === 'agent') {
      cancellationPenaltySar = 0;
      cancellationRuleReasonAr = 'إلغاء من طرف المكتب/الوكيل — يُرد كامل المبلغ المدفوع للعميل مع غرامة التأخير إن وجدت';
    } else {
      // Client-initiated cancellation after 5 days
      const rate = params.daysSinceSigning > 30 ? 0.15 : 0.08;
      cancellationPenaltySar = Math.round(params.contractTotalSar * rate * 100) / 100;
      cancellationRuleReasonAr =
        params.daysSinceSigning > 30
          ? 'غرامة إلغاء بطلب العميل بعد مضي أكثر من 30 يوماً (15%)'
          : 'غرامة إلغاء بطلب العميل بين اليوم 6 واليوم 30 (8%)';
    }
  }

  const rawRefund =
    params.cancelledBy === 'office' || params.cancelledBy === 'agent'
      ? params.paidAmountSar + delayPenaltySar
      : Math.max(0, params.paidAmountSar - cancellationPenaltySar);

  return {
    delayDays,
    delayPenaltySar,
    cancellationPenaltySar,
    cancellationRuleReasonAr,
    netRefundToClientSar: Math.round(rawRefund * 100) / 100,
  };
}

export interface DualStageRefundRequest {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  contractNumber: string;
  clientName: string;
  clientIban: string;
  paidAmountSar: number;
  penaltyDeductedSar: number;
  netRefundAmountSar: number;
  reasonAr: string;
  requestedBy: string;
  requestedAt: string;
  approvalStatus: 'pending_finance_approval' | 'approved_disbursed' | 'rejected';
  approvedBy: string | null;
  approvedAt: string | null;
}

/* ============================================================================
 * 5. 9 OFFICIAL PRINTABLE FORMS & MUSTACHE TEMPLATE ENGINE + REPORT BUILDER
 * ========================================================================== */

export type OfficialContractFormKey =
  | 'recruitment_order_with_cost'
  | 'recruitment_order_no_cost'
  | 'visa_cancellation_form'
  | 'legal_age_exception_form'
  | 'receive_worker_from_employer'
  | 'philippine_embassy_contract'
  | 'special_power_of_attorney'
  | 'worker_selection_acknowledgement'
  | 'domestic_worker_handover_receipt';

export const OFFICIAL_CONTRACT_FORMS_9: Array<{
  key: OfficialContractFormKey;
  code: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
}> = [
  {
    key: 'recruitment_order_with_cost',
    code: 'FRM-01',
    titleAr: 'طلب استقدام بالتكلفة التفصيلية',
    titleEn: 'Recruitment Application (With Cost Breakdown)',
    descriptionAr: 'نموذج طلب الاستقدام الرسمي شاملاً التكلفة والضريبة والرسوم الحكومية وتفقيط المبلغ.',
  },
  {
    key: 'recruitment_order_no_cost',
    code: 'FRM-02',
    titleAr: 'طلب استقدام بدون التكلفة (نسخة المتابعة)',
    titleEn: 'Recruitment Application (Operations Copy)',
    descriptionAr: 'نسخة تشغيلية لملف المتابعة والوكيل بدون إظهار التفاصيل المالية للعميل.',
  },
  {
    key: 'visa_cancellation_form',
    code: 'FRM-03',
    titleAr: 'نموذج طلب إلغاء تأشيرة',
    titleEn: 'Visa Cancellation Request Form',
    descriptionAr: 'إقرار وطلب رسمي لإلغاء التأشيرة واسترداد الرسوم الحكومية.',
  },
  {
    key: 'legal_age_exception_form',
    code: 'FRM-04',
    titleAr: 'نموذج إقرار تجاوز السن النظامي',
    titleEn: 'Age Requirement Waiver Acknowledgement',
    descriptionAr: 'موافقة خطية من صاحب العمل على استقدام العاملة المعيّنة وفق فئتها العمرية.',
  },
  {
    key: 'receive_worker_from_employer',
    code: 'FRM-05',
    titleAr: 'محضر استلام عاملة منزلية من صاحب العمل',
    titleEn: 'Worker Intake Receipt from Employer',
    descriptionAr: 'محضر استلام العاملة عند إعادتها للمكتب أو مركز الإيواء خلال فترة الضمان أو للتسوية.',
  },
  {
    key: 'philippine_embassy_contract',
    code: 'FRM-06',
    titleAr: 'عقد السفارة الفلبينية القياسي المعبأ آلياً',
    titleEn: 'Standard Philippine Embassy Employment Contract',
    descriptionAr: 'عقد العمل الثنائي المعتمد للتصديق شاملاً بيانات الجواز والوكيل الفلبيني والراتب.',
  },
  {
    key: 'special_power_of_attorney',
    code: 'FRM-07',
    titleAr: 'نموذج التوكيل والتفويض الخاص',
    titleEn: 'Special Recruitment Delegation Form',
    descriptionAr: 'تفويض المكتب بإتمام إجراءات التعاقد والتأشير لدى الجهات المختصة.',
  },
  {
    key: 'worker_selection_acknowledgement',
    code: 'FRM-08',
    titleAr: 'نموذج إقرار اختيار السيرة الذاتية للعامل',
    titleEn: 'Candidate CV Selection Acknowledgement',
    descriptionAr: 'توثيق اطلاع وموافقة العميل على بيانات وخبرات وراتب العاملة المختارة.',
  },
  {
    key: 'domestic_worker_handover_receipt',
    code: 'FRM-09',
    titleAr: 'سند تسليم واستلام عاملة منزلية للعميل',
    titleEn: 'Client Worker Handover & Clearance Receipt',
    descriptionAr: 'سند تسليم العاملة لصاحب العمل مع بدء سريان فترة الضمان النظامية (90 يوماً).',
  },
];

export const MUSTACHE_MERGE_TAG_GROUPS: Array<{
  categoryAr: string;
  tags: Array<{ token: string; labelAr: string }>;
}> = [
  {
    categoryAr: 'حقول العقد والمالية',
    tags: [
      { token: '{{ContractNumber}}', labelAr: 'رقم العقد الداخلي' },
      { token: '{{PlatformContractNo}}', labelAr: 'رقم التوثيق الإلكتروني' },
      { token: '{{SignDateGregorian}}', labelAr: 'تاريخ التوقيع (ميلادي)' },
      { token: '{{SignDateHijri}}', labelAr: 'تاريخ التوقيع (هجري)' },
      { token: '{{ContractDuration}}', labelAr: 'مدة العقد' },
      { token: '{{OfferPrice}}', labelAr: 'سعر العرض قبل الضريبة' },
      { token: '{{ManagerDiscount}}', labelAr: 'خصم المدير' },
      { token: '{{VatAmount}}', labelAr: 'ضريبة القيمة المضافة' },
      { token: '{{GovFees}}', labelAr: 'الرسوم الحكومية غير الخاضعة للضريبة' },
      { token: '{{TotalWithVat}}', labelAr: 'الإجمالي الشامل' },
      { token: '{{TotalTafqeetAr}}', labelAr: 'الإجمالي بالحروف (تفقيط)' },
      { token: '{{MarketerName}}', labelAr: 'اسم المسوق' },
    ],
  },
  {
    categoryAr: 'بيانات العميل',
    tags: [
      { token: '{{CustomerName_Ar}}', labelAr: 'اسم العميل بالعربية' },
      { token: '{{CustomerIdNumber}}', labelAr: 'رقم الهوية الوطنية' },
      { token: '{{CustomerMobile}}', labelAr: 'جوال العميل' },
      { token: '{{CustomerCity_Ar}}', labelAr: 'مدينة العميل' },
      { token: '{{CustomerAddress}}', labelAr: 'عنوان السكن الوطني' },
      { token: '{{CustomerIban}}', labelAr: 'آيبان العميل البنكي' },
    ],
  },
  {
    categoryAr: 'بيانات العاملة / العامل',
    tags: [
      { token: '{{WorkerName}}', labelAr: 'اسم العاملة / العامل' },
      { token: '{{WorkerNationality}}', labelAr: 'الجنسية' },
      { token: '{{WorkerProfession}}', labelAr: 'المهنة' },
      { token: '{{PassportNumber}}', labelAr: 'رقم الجواز' },
      { token: '{{BorderNumber}}', labelAr: 'رقم الحدود' },
      { token: '{{WorkerSalary}}', labelAr: 'الراتب الشهري' },
      { token: '{{RelativeNamePhone}}', labelAr: 'اسم وهاتف القريب ببلدها' },
    ],
  },
  {
    categoryAr: 'بيانات الوكيل والفرع والطباعة',
    tags: [
      { token: '{{AgentName}}', labelAr: 'اسم الوكيل الخارجي' },
      { token: '{{BranchName_Ar}}', labelAr: 'اسم الشركة / الفرع بالعربية' },
      { token: '{{BranchName_En}}', labelAr: 'اسم الشركة بالإنجليزية' },
      { token: '{{BranchTradingId}}', labelAr: 'رقم السجل التجاري' },
      { token: '{{BranchLicenseNo}}', labelAr: 'رقم ترخيص الاستقدام' },
      { token: '{{BranchVatNo}}', labelAr: 'الرقم الضريبي' },
      { token: '{{PrintDate}}', labelAr: 'تاريخ الطباعة' },
      { token: '{{PrintedBy}}', labelAr: 'طُبع بواسطة' },
    ],
  },
];

export function renderMustacheTemplate(
  templateBody: string,
  values: Record<string, string | number | null | undefined>
): string {
  return String(templateBody || '').replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = values[key];
    return val !== undefined && val !== null ? String(val) : '';
  });
}

export interface DynamicDocumentTemplate {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  moduleScope: 'التوسط' | 'التشغيل' | 'نقل الخدمات' | 'عام';
  titleAr: string;
  titleEn: string;
  headerHtml: string;
  bodyTemplate: string;
  footerHtml: string;
  updatedAt: string;
}

export interface CustomSavedReportDefinition {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  moduleScope: 'التوسط' | 'التشغيل' | 'المحاسبة';
  targetScreenAr: string;
  reportTitleAr: string;
  excelHeaderTitle: string;
  selectedColumns: string[];
  createdAt: string;
}

export const REPORT_BUILDER_AVAILABLE_COLUMNS: Array<{ key: string; labelAr: string }> = [
  { key: 'contractNumber', labelAr: 'رقم العقد' },
  { key: 'platformContractNumber', labelAr: 'رقم التوثيق' },
  { key: 'companyId', labelAr: 'الشركة / الفرع' },
  { key: 'clientName', labelAr: 'اسم العميل' },
  { key: 'clientNationalId', labelAr: 'هوية العميل' },
  { key: 'clientPhone', labelAr: 'جوال العميل' },
  { key: 'workerName', labelAr: 'اسم العاملة' },
  { key: 'passportNumber', labelAr: 'رقم الجواز' },
  { key: 'nationality', labelAr: 'الجنسية' },
  { key: 'profession', labelAr: 'المهنة' },
  { key: 'agentName', labelAr: 'الوكيل الخارجي' },
  { key: 'visaNumber', labelAr: 'رقم التأشيرة' },
  { key: 'marketerName', labelAr: 'المسوق' },
  { key: 'offerPriceSar', labelAr: `سعر العرض (${SAUDI_RIYAL_SYMBOL})` },
  { key: 'managerDiscountSar', labelAr: `خصم المدير (${SAUDI_RIYAL_SYMBOL})` },
  { key: 'vatSar', labelAr: `الضريبة (${SAUDI_RIYAL_SYMBOL})` },
  { key: 'govFeeSar', labelAr: `رسوم حكومية غير خاضعة (${SAUDI_RIYAL_SYMBOL})` },
  { key: 'totalSar', labelAr: `الإجمالي (${SAUDI_RIYAL_SYMBOL})` },
  { key: 'paidSar', labelAr: `المدفوع (${SAUDI_RIYAL_SYMBOL})` },
  { key: 'remainingSar', labelAr: `المتبقي (${SAUDI_RIYAL_SYMBOL})` },
  { key: 'agentCostSar', labelAr: `تكلفة الوكيل (${SAUDI_RIYAL_SYMBOL})` },
  { key: 'netProfitSar', labelAr: `صافي ربح العقد (${SAUDI_RIYAL_SYMBOL})` },
  { key: 'goSignal', labelAr: 'إشارة السفر (Go Signal)' },
  { key: 'warrantyStatus', labelAr: 'حالة الضمان' },
  { key: 'lastUpdatedAt', labelAr: 'تاريخ آخر تحديث' },
];

/* ============================================================================
 * 6. OPERATING (RENTAL) 13-STEP ONBOARDING SLA, DAILY CONTRACTS & RULES
 * ========================================================================== */

export interface RentalOnboardingSlaStep {
  stepOrder: number;
  stepKey: string;
  titleAr: string;
  slaDays: number;
  assignedEmployeeName: string;
}

export const DEFAULT_RENTAL_13_STEP_SLA: RentalOnboardingSlaStep[] = [
  { stepOrder: 1, stepKey: 'update_border_no', titleAr: 'تحديث رقم الحدود فور الوصول', slaDays: 1, assignedEmployeeName: 'مسؤول العمليات الميدانية' },
  { stepOrder: 2, stepKey: 'sign_worker_contract', titleAr: 'توقيع عقد العمل مع العاملة', slaDays: 1, assignedEmployeeName: 'مسؤول التعاقدات' },
  { stepOrder: 3, stepKey: 'worker_photo_id', titleAr: 'تصوير العمالة وتوثيق الملف', slaDays: 1, assignedEmployeeName: 'مشرف الاستقبال' },
  { stepOrder: 4, stepKey: 'medical_exam', titleAr: 'إجراء الفحص الطبي للإقامة', slaDays: 3, assignedEmployeeName: 'مندوب الخدمات الطبية' },
  { stepOrder: 5, stepKey: 'medical_insurance_border', titleAr: 'إصدار التأمين الطبي برقم الحدود', slaDays: 1, assignedEmployeeName: 'مسؤول التأمين الطبي' },
  { stepOrder: 6, stepKey: 'request_iqama_fee', titleAr: 'طلب سداد رسوم الإقامة الحكومية', slaDays: 1, assignedEmployeeName: 'منسق العلاقات الحكومية' },
  { stepOrder: 7, stepKey: 'confirm_iqama_fee', titleAr: 'تأكيد سداد رسوم الإقامة من المالية', slaDays: 1, assignedEmployeeName: 'محاسب المدفوعات' },
  { stepOrder: 8, stepKey: 'issue_iqama', titleAr: 'إصدار هوية مقيم (الإقامة)', slaDays: 2, assignedEmployeeName: 'مسؤول مقيم وأبشر الأعمال' },
  { stepOrder: 9, stepKey: 'receive_iqama_card', titleAr: 'استلام وتوثيق بطاقة الإقامة', slaDays: 2, assignedEmployeeName: 'مسؤول مقيم وأبشر الأعمال' },
  { stepOrder: 10, stepKey: 'print_medical_card', titleAr: 'طباعة وثيقة التأمين الطبي المربوطة بالإقامة', slaDays: 1, assignedEmployeeName: 'مسؤول التأمين الطبي' },
  { stepOrder: 11, stepKey: 'open_bank_account', titleAr: 'طلب فتح حساب بنكي للراتب (حماية الأجور)', slaDays: 2, assignedEmployeeName: 'منسق الرواتب والبنوك' },
  { stepOrder: 12, stepKey: 'receive_atm_card', titleAr: 'استلام وتسليم بطاقة الصراف للعاملة', slaDays: 3, assignedEmployeeName: 'منسق الرواتب والبنوك' },
  { stepOrder: 13, stepKey: 'issue_work_permit', titleAr: 'إصدار رخصة / كارت العمل النهائي', slaDays: 1, assignedEmployeeName: 'مسؤول قوى ومقيم' },
];

export interface OperatingGeneralRulesConfig {
  warningPeriodDaysBeforeExpiry: number; // default 10
  monthCalculationMode: 'fixed_30_days' | 'calendar_month_days';
  deductDeliveryDayFromEnd: boolean;
  autoShelterCheckInOnReturn: boolean;
  requireFullPaymentBeforeDispatch: boolean;
  replacementNationalitiesMap: Record<string, string[]>;
  contract15ArticlesAr: string[];
}

export const DEFAULT_OPERATING_RULES_CONFIG: OperatingGeneralRulesConfig = {
  warningPeriodDaysBeforeExpiry: 10,
  monthCalculationMode: 'fixed_30_days',
  deductDeliveryDayFromEnd: true,
  autoShelterCheckInOnReturn: true,
  requireFullPaymentBeforeDispatch: true,
  replacementNationalitiesMap: {
    'الفلبين': ['الفلبين', 'إندونيسيا'],
    'أثيوبيا': ['أثيوبيا', 'أوغندا', 'كينيا', 'بوروندي'],
    'أوغندا': ['أوغندا', 'كينيا', 'أثيوبيا'],
    'بنجلادش': ['بنجلادش', 'سريلانكا', 'الهند'],
  },
  contract15ArticlesAr: [
    'المادة الأولى: التمهيد وتعريف طرفي التعاقد والغرض من الخدمة.',
    'المادة الثانية: مدة عقد التشغيل وتاريخ سريانه وانتهائه.',
    'المادة الثالثة: قيمة العقد وشروط السداد ومبلغ التأمين المسترد.',
    'المادة الرابعة: التزامات ومسؤوليات الطرف الأول (الشركة المشغّلة).',
    'المادة الخامسة: التزامات ومسؤوليات الطرف الثاني (المستفيد) وتوفير السكن اللائق.',
    'المادة السادسة: ضوابط انتهاء العقد أو طلب الإلغاء المبكر.',
    'المادة السابعة: آلية استبدال العمالة والجنسيات البديلة المعتمدة.',
    'المادة الثامنة: حالات سحب العمالة عند مخالفة شروط السلامة أو عدم السداد.',
    'المادة التاسعة: ساعات العمل اليومية والراحة الأسبوعية والإجازات.',
    'المادة العاشرة: الامتثال التام لأنظمة منع الاتجار بالأشخاص وحماية الحقوق.',
    'المادة الحادية عشرة: ضوابط تمديد وتجديد العقد وتحديث الأسعار.',
    'المادة الثانية عشرة: أحكام عامة وإخلاء المسؤولية عن المقتنيات الشخصية.',
    'المادة الثالثة عشرة: تسوية المنازعات والخلافات عبر الجهات القضائية المختصة.',
    'المادة الرابعة عشرة: اللغة المعتمدة وعناوين الإشعارات والمراسلات الرسمية.',
    'المادة الخامسة عشرة: نسخ العقد واعتماد التوقيع الإلكتروني أو الخطي.',
  ],
};

export interface DailyOrFlexibleOperatingContract {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  contractNumber: string;
  contractMode: 'يومي' | 'أسبوعي' | 'شهري';
  clientName: string;
  clientPhone: string;
  clientNationalId: string;
  clientAddressAr: string;
  clientMapCoords: string;
  workerName: string;
  nationality: string;
  profession: string;
  marketerName: string;
  startDate: string;
  endDate: string;
  daysCount: number;
  baseAmountSar: number;
  depositInsuranceSar: number;
  vatSar: number;
  totalSar: number;
  paidSar: number;
  renewalStatus: 'ساري' | 'وشيك الانتهاء - للمتابعة' | 'تم التجديد' | 'منتهي ومقفل';
}

/* ============================================================================
 * 7. CONTRACT CLEARANCES, WORKER SALARIES, INSTALLMENTS & COMMISSION SLICES
 * ========================================================================== */

export interface ContractClearanceRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  clearanceType: 'مخالصة عقد توسط' | 'مخالصة عقد تشغيل' | 'مخالصة نقل خدمات';
  contractNumber: string;
  clientName: string;
  workerName: string;
  nationality: string;
  grossRevenueSar: number;
  vatAmountSar: number;
  agentCostSar: number;
  govAndVisaFeesSar: number;
  ticketAndShelterCostSar: number;
  refundOrPenaltySar: number;
  netContractProfitSar: number;
  clearedAt: string;
  clearedBy: string;
  status: 'معتمدة ومقفلة مالياً' | 'مسودة مراجعة';
}

export interface DomesticWorkerSalaryRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  contractNumber: string;
  workerNumber: string;
  workerName: string;
  nationality: string;
  monthlySalarySar: number;
  paidSalarySar: number;
  deductionsSar: number;
  paymentDate: string;
  paidByEmployee: string;
  paymentMethod: 'بطاقة رواتب العمالة' | 'تحويل بنكي' | 'صرف نقدي بتوقيع';
}

export interface ContractInstallmentPlan {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  contractNumber: string;
  clientName: string;
  clientPhone: string;
  totalContractSar: number;
  monthsCount: number;
  monthlyInstallmentSar: number;
  startDate: string;
  installments: Array<{
    seq: number;
    dueDate: string;
    amountSar: number;
    status: 'مدفوع' | 'مستحق' | 'متأخر';
    paidAt: string | null;
  }>;
}

export interface CommissionSliceRule {
  id: string;
  companyId: RecruitmentSubsidiaryId | 'ALL';
  employeeOrMarketerName: string;
  roleKind: 'موظف استقدام' | 'مسوق';
  nationalityFilter: string; // 'الكل' or specific
  contractsFrom: number;
  contractsTo: number;
  amountPerContractSar: number;
  isActive: boolean;
}

export function computeTieredCommissionPayout(
  completedContractsCount: number,
  slices: CommissionSliceRule[]
): { matchedSlice: CommissionSliceRule | null; totalCommissionSar: number } {
  const active = slices.filter((s) => s.isActive);
  const matched =
    active.find(
      (s) =>
        completedContractsCount >= s.contractsFrom &&
        completedContractsCount <= s.contractsTo
    ) || null;
  if (!matched) return { matchedSlice: null, totalCommissionSar: 0 };
  return {
    matchedSlice: matched,
    totalCommissionSar: completedContractsCount * matched.amountPerContractSar,
  };
}

/* ============================================================================
 * 8. MINISTRY CASES, WORKER 360 (20 SECTIONS), SMS GATEWAYS & ARCHIVE MIGRATION
 * ========================================================================== */

export interface EscalatedLaborCaseRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  caseNumber: string;
  parentComplaintNumber: string;
  recordCategory: 'شكوى' | 'قضية رسمية' | 'معاملة إدارية';
  originParty: 'العميل' | 'الوكيل الخارجي' | 'وحدة الدعم والحماية / الوزارة';
  submissionAuthority: 'وحدة الدعم والحماية' | 'التسوية الودية - مكتب العمل' | 'لجنة الفصل' | 'داخلي بالمكتب';
  clientName: string;
  workerName: string;
  summaryAr: string;
  openedDate: string;
  daysOpen: number;
  colorAlert: 'normal' | 'yellow_5_days' | 'red_10_days';
  status: 'مفتوحة' | 'معلقة للمراجعة' | 'مغلقة ومنتهية';
}

export function computeComplaintColorEscalation(daysOpen: number, isClosed: boolean): 'normal' | 'yellow_5_days' | 'red_10_days' {
  if (isClosed) return 'normal';
  if (daysOpen >= 10) return 'red_10_days';
  if (daysOpen >= 5) return 'yellow_5_days';
  return 'normal';
}

export interface Worker360DossierRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  workerCode: string;
  nameAr: string;
  nameEn: string;
  nationality: string;
  profession: string;
  religion: string;
  age: number;
  maritalStatus: string;
  monthlySalarySar: number;
  agentName: string;
  passportNumber: string;
  passportIssueDate: string;
  passportExpiryDate: string;
  passportIssuePlace: string;
  borderNumber: string;
  iqamaNumber: string;
  homeRelativeName: string;
  homeRelativePhone: string;
  homeRelativeAddress: string;
  vaccineDose1: boolean;
  vaccineDose2: boolean;
  approvedForPublicCatalog: boolean;
  hideSalaryOnPrint: boolean;
  hidePhoneOnPrint: boolean;
  priorExperiencesSummary: string;
  skillsList: string[];
  languagesList: string[];
  contractHistory: Array<{ contractNo: string; clientName: string; period: string; outcome: string }>;
  shelterMovements: Array<{ shelterName: string; action: string; date: string; staff: string }>;
  trialAndComplaintsLog: Array<{ date: string; type: string; summary: string }>;
  rationsAndMedicalLog: Array<{ date: string; mealOrCheckup: string; notes: string }>;
}

export interface ShelterStaffMappingRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  employeeName: string;
  employeeEmail: string;
  assignedShelterName: string;
  canApproveExit: boolean;
  canManageRations: boolean;
}

export interface FacilityDocumentExpiryRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  documentTitleAr: string;
  documentCategory: 'اشتراك أبشر الأعمال' | 'وكالة شرعية' | 'ترخيص استقدام' | 'سجل تجاري' | 'تأمين طبي' | 'عقد إيجار مقر';
  documentNumber: string;
  expiryDate: string;
  reminderMonthsBefore: number;
  daysRemaining: number;
}

export interface DeportationOrDropOffRecord {
  id: string;
  companyId: RecruitmentSubsidiaryId;
  operationKind: 'استلام من المطار/العميل' | 'توصيل للعميل' | 'ترحيل ومغادرة نهائية';
  workerName: string;
  nationality: string;
  passportNumber: string;
  agentName: string;
  airlineName: string;
  flightNumber: string;
  destinationCity: string;
  scheduledDateTime: string;
  status: 'مجدول' | 'تم الاستلام' | 'تم الترحيل والتسليم';
}

export interface SaudiSmsGatewaySettings {
  provider: 'mora' | 'mobile_net_sa';
  enabled: boolean;
  senderId: string;
  username: string;
  apiKeyMasked: string;
  autoSendPreArrival: boolean;
  autoSendPostArrival: boolean;
  autoEmailOnShelterCheckIn: boolean;
  autoEmailOnAgentTransmittal: boolean;
  preArrivalTemplateAr: string;
  postArrivalTemplateAr: string;
}

export const DEFAULT_SAUDI_SMS_SETTINGS: SaudiSmsGatewaySettings = {
  provider: 'mora',
  enabled: true,
  senderId: 'ALSULAIM',
  username: 'kas_holding_sms',
  apiKeyMasked: '',
  autoSendPreArrival: true,
  autoSendPostArrival: true,
  autoEmailOnShelterCheckIn: true,
  autoEmailOnAgentTransmittal: true,
  preArrivalTemplateAr:
    'عميلنا الكريم {{CustomerName}}، تم حجز تذكرة وصول العاملة {{ApplicantName}} للعقد رقم {{ContractId}} على الرحلة {{FlightNumber}} بتاريخ {{ArrivalDate}} إلى {{ArrivalPlace}} - {{BranchName}}.',
  postArrivalTemplateAr:
    'عميلنا الكريم {{CustomerName}}، نود إفادتكم بتأكيد وصول وتسليم العاملة {{ApplicantName}} للعقد {{ContractId}} وبدء سريان فترة الضمان النظامية (90 يوماً) - {{BranchName}}.',
};

/* ============================================================================
 * 9. CLOUD + LOCAL PERSISTENT WORKSPACE STORE (MULTI-COMPANY ISOLATED)
 * ========================================================================== */

export interface AdvancedRecruitmentStoreSnapshot {
  finConfig: RecruitmentFinancialConfig;
  operatingConfig: OperatingGeneralRulesConfig;
  smsConfig: SaudiSmsGatewaySettings;
  mediationOffers: MediationPriceOffer[];
  granularFollowups: GranularFollowupRecord[];
  transmittals: AgentTransmittalBatch[];
  agentAlternatives: AgentAlternativeRecord[];
  selectionLinks: CustomerWorkerSelectionLink[];
  warranties: WarrantyContractRecord[];
  refundRequests: DualStageRefundRequest[];
  dynamicTemplates: DynamicDocumentTemplate[];
  customReports: CustomSavedReportDefinition[];
  rentalOnboardingSla: RentalOnboardingSlaStep[];
  dailyOperatingContracts: DailyOrFlexibleOperatingContract[];
  contractClearances: ContractClearanceRecord[];
  workerSalaries: DomesticWorkerSalaryRecord[];
  contractInstallments: ContractInstallmentPlan[];
  commissionSlices: CommissionSliceRule[];
  escalatedCases: EscalatedLaborCaseRecord[];
  worker360Dossiers: Worker360DossierRecord[];
  shelterStaffMappings: ShelterStaffMappingRecord[];
  facilityDocAlerts: FacilityDocumentExpiryRecord[];
  pickupDropoffRecords: DeportationOrDropOffRecord[];
}

const STORAGE_PREFIX = 'KAS_ADV_RECRUITMENT_SUITE_V1_';
const SELECTION_LINK_GLOBAL_KEY = 'KAS_PUBLIC_SELECTION_LINKS_V1';

function buildInitialSeedForCompany(companyId: RecruitmentSubsidiaryId): AdvancedRecruitmentStoreSnapshot {
  const meta = SUBSIDIARY_META[companyId];
  return {
    finConfig: { ...DEFAULT_RECRUITMENT_FIN_CONFIG },
    operatingConfig: { ...DEFAULT_OPERATING_RULES_CONFIG },
    smsConfig: { ...DEFAULT_SAUDI_SMS_SETTINGS },
    mediationOffers: [
      {
        id: `${companyId}-OFF-01`,
        companyId,
        nationality: 'الفلبين',
        profession: 'عاملة منزلية',
        workerSelectionType: 'حسب المواصفات',
        priorExperience: 'سبق لها العمل',
        ageBand: '25 - 37 سنة',
        religion: 'الكل',
        workerMonthlySalarySar: 1500,
        agentCostUsd: 2900,
        offerPriceBeforeVatSar: 14500,
        govDelegationFeeSar: 133,
        isActive: true,
      },
      {
        id: `${companyId}-OFF-02`,
        companyId,
        nationality: 'أثيوبيا',
        profession: 'عاملة منزلية',
        workerSelectionType: 'معينة',
        priorExperience: 'جديدة',
        ageBand: '21 - 35 سنة',
        religion: 'مسلم',
        workerMonthlySalarySar: 1000,
        agentCostUsd: 900,
        offerPriceBeforeVatSar: 5900,
        govDelegationFeeSar: 133,
        isActive: true,
      },
      {
        id: `${companyId}-OFF-03`,
        companyId,
        nationality: 'أوغندا',
        profession: 'عاملة منزلية',
        workerSelectionType: 'حسب المواصفات',
        priorExperience: 'جديدة',
        ageBand: '22 - 36 سنة',
        religion: 'الكل',
        workerMonthlySalarySar: 950,
        agentCostUsd: 1050,
        offerPriceBeforeVatSar: 6800,
        govDelegationFeeSar: 133,
        isActive: true,
      },
      {
        id: `${companyId}-OFF-04`,
        companyId,
        nationality: 'الهند',
        profession: 'سائق خاص',
        workerSelectionType: 'معينة',
        priorExperience: 'سبق لها العمل',
        ageBand: '26 - 45 سنة',
        religion: 'مسلم',
        workerMonthlySalarySar: 1500,
        agentCostUsd: 850,
        offerPriceBeforeVatSar: 5500,
        govDelegationFeeSar: 133,
        isActive: true,
      },
    ],
    granularFollowups: [],
    transmittals: [],
    agentAlternatives: [],
    selectionLinks: [],
    warranties: [],
    refundRequests: [],
    dynamicTemplates: [
      {
        id: `${companyId}-TPL-01`,
        companyId,
        moduleScope: 'التشغيل',
        titleAr: 'عقد تشغيل وتأجير عمالة منزلية بالملحق',
        titleEn: 'Domestic Operating Agreement & Annex',
        headerHtml: `بسم الله الرحمن الرحيم — ${meta.nameAr} (ترخيص ${meta.licenseNo})`,
        bodyTemplate:
          'تم إبرام هذا العقد بتاريخ {{SignDateGregorian}} الموافق {{SignDateHijri}} بين الطرف الأول: {{BranchName_Ar}} سجل تجاري ({{BranchTradingId}})، والطرف الثاني السيد/ة: {{CustomerName_Ar}} هوية رقم ({{CustomerIdNumber}}) جوال ({{CustomerMobile}}) بمدينة {{CustomerCity_Ar}}، لتشغيل العاملة {{WorkerName}} ({{WorkerNationality}} - جواز {{PassportNumber}}) بقيمة إجمالية {{TotalWithVat}} ({{TotalTafqeetAr}}).',
        footerHtml: `الرقم الموحد: ${meta.unifiedPhone} — الرقم الضريبي: ${meta.vatNumber}`,
        updatedAt: new Date().toISOString(),
      },
    ],
    customReports: [
      {
        id: `${companyId}-REP-01`,
        companyId,
        moduleScope: 'التوسط',
        targetScreenAr: 'عقود الاستقدام والربحية',
        reportTitleAr: 'تقرير العقود والربحية وحالات المتابعة الشامل',
        excelHeaderTitle: `كشف عقود وربحية ${meta.nameAr}`,
        selectedColumns: [
          'contractNumber',
          'platformContractNumber',
          'clientName',
          'clientPhone',
          'workerName',
          'nationality',
          'agentName',
          'totalSar',
          'paidSar',
          'agentCostSar',
          'netProfitSar',
          'goSignal',
        ],
        createdAt: new Date().toISOString(),
      },
    ],
    rentalOnboardingSla: DEFAULT_RENTAL_13_STEP_SLA.map((s) => ({ ...s })),
    dailyOperatingContracts: [],
    contractClearances: [],
    workerSalaries: [],
    contractInstallments: [],
    commissionSlices: [
      {
        id: `${companyId}-COM-01`,
        companyId,
        employeeOrMarketerName: 'الشريحة الأولى (1 إلى 15 عقداً شهرياً)',
        roleKind: 'موظف استقدام',
        nationalityFilter: 'الكل',
        contractsFrom: 1,
        contractsTo: 15,
        amountPerContractSar: 75,
        isActive: true,
      },
      {
        id: `${companyId}-COM-02`,
        companyId,
        employeeOrMarketerName: 'الشريحة الثانية (16 إلى 35 عقداً شهرياً)',
        roleKind: 'موظف استقدام',
        nationalityFilter: 'الكل',
        contractsFrom: 16,
        contractsTo: 35,
        amountPerContractSar: 120,
        isActive: true,
      },
      {
        id: `${companyId}-COM-03`,
        companyId,
        employeeOrMarketerName: 'الشريحة الماسية (+36 عقداً شهرياً)',
        roleKind: 'مسوق',
        nationalityFilter: 'الكل',
        contractsFrom: 36,
        contractsTo: 999,
        amountPerContractSar: 175,
        isActive: true,
      },
    ],
    escalatedCases: [],
    worker360Dossiers: [],
    shelterStaffMappings: [],
    facilityDocAlerts: [
      {
        id: `${companyId}-DOC-01`,
        companyId,
        documentTitleAr: `ترخيص الاستقدام الرئيسي — ${meta.nameAr}`,
        documentCategory: 'ترخيص استقدام',
        documentNumber: meta.licenseNo,
        expiryDate: '2027-09-30',
        reminderMonthsBefore: 3,
        daysRemaining: 280,
      },
      {
        id: `${companyId}-DOC-02`,
        companyId,
        documentTitleAr: `اشتراك أبشر الأعمال ومقيم — ${meta.nameAr}`,
        documentCategory: 'اشتراك أبشر الأعمال',
        documentNumber: meta.crNumber,
        expiryDate: '2027-03-15',
        reminderMonthsBefore: 2,
        daysRemaining: 81,
      },
    ],
    pickupDropoffRecords: [],
  };
}

export function loadAdvancedRecruitmentSnapshot(
  companyId?: string | null
): AdvancedRecruitmentStoreSnapshot {
  const cid = normalizeRecCompanyId(companyId);
  const fallback = buildInitialSeedForCompany(cid);
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${cid}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AdvancedRecruitmentStoreSnapshot>;
    return {
      ...fallback,
      ...parsed,
      finConfig: { ...fallback.finConfig, ...(parsed.finConfig || {}) },
      operatingConfig: { ...fallback.operatingConfig, ...(parsed.operatingConfig || {}) },
      smsConfig: { ...fallback.smsConfig, ...(parsed.smsConfig || {}) },
    };
  } catch {
    return fallback;
  }
}

export async function saveAdvancedRecruitmentSnapshot(
  companyId: string | null | undefined,
  snapshot: AdvancedRecruitmentStoreSnapshot
): Promise<void> {
  const cid = normalizeRecCompanyId(companyId);
  const serialized = JSON.stringify(snapshot);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${cid}`, serialized);
      // Mirror selection links in global index so unauthenticated /select-worker?token=... resolves fast
      const allLinks = readGlobalSelectionLinks();
      const filtered = allLinks.filter((l) => l.companyId !== cid);
      localStorage.setItem(
        SELECTION_LINK_GLOBAL_KEY,
        JSON.stringify([...filtered, ...(snapshot.selectionLinks || [])])
      );
    } catch {
      // ignore storage quota errors
    }
  }

  if (isSupabaseConfigured && !isDummySupabase) {
    try {
      await supabase.from('erp_cloud_kv_store').upsert(
        {
          company_id: cid,
          key: 'ADV_RECRUITMENT_SUITE_V1',
          value: snapshot,
          byte_size: serialized.length,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'company_id,key' }
      );
    } catch {
      // offline fallback handled via localStorage
    }
  }
}

export async function hydrateAdvancedRecruitmentFromCloud(
  companyId?: string | null
): Promise<AdvancedRecruitmentStoreSnapshot> {
  const cid = normalizeRecCompanyId(companyId);
  const local = loadAdvancedRecruitmentSnapshot(cid);
  if (!isSupabaseConfigured || isDummySupabase) return local;
  try {
    const { data } = await supabase
      .from('erp_cloud_kv_store')
      .select('value')
      .eq('company_id', cid)
      .eq('key', 'ADV_RECRUITMENT_SUITE_V1')
      .maybeSingle();
    if (data?.value && typeof data.value === 'object') {
      const merged: AdvancedRecruitmentStoreSnapshot = {
        ...local,
        ...(data.value as Partial<AdvancedRecruitmentStoreSnapshot>),
      };
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`${STORAGE_PREFIX}${cid}`, JSON.stringify(merged));
      }
      return merged;
    }
  } catch {
    // ignore offline error
  }
  return local;
}

export function readGlobalSelectionLinks(): CustomerWorkerSelectionLink[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SELECTION_LINK_GLOBAL_KEY);
    return raw ? (JSON.parse(raw) as CustomerWorkerSelectionLink[]) : [];
  } catch {
    return [];
  }
}

export function issueCustomerWorkerSelectionLink(params: {
  companyId?: string | null;
  contractNumber: string;
  clientName: string;
  clientPhone: string;
  nationality: string;
  profession: string;
  hideWorkerSalary?: boolean;
  hideWorkerContact?: boolean;
}): CustomerWorkerSelectionLink {
  const cid = normalizeRecCompanyId(params.companyId);
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  const token = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const now = Date.now();
  const link: CustomerWorkerSelectionLink = {
    token,
    companyId: cid,
    contractNumber: params.contractNumber.trim(),
    clientName: params.clientName.trim(),
    clientPhone: params.clientPhone.trim(),
    nationality: params.nationality.trim() || 'الفلبين',
    profession: params.profession.trim() || 'عاملة منزلية',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 14 * 86_400_000).toISOString(),
    selectedWorkerId: null,
    selectedWorkerName: null,
    selectedAt: null,
    hideWorkerSalary: Boolean(params.hideWorkerSalary),
    hideWorkerContact: params.hideWorkerContact !== false,
  };

  const snap = loadAdvancedRecruitmentSnapshot(cid);
  const next: AdvancedRecruitmentStoreSnapshot = {
    ...snap,
    selectionLinks: [link, ...snap.selectionLinks.filter((x) => x.contractNumber !== link.contractNumber)],
  };
  void saveAdvancedRecruitmentSnapshot(cid, next);
  return link;
}

/* ============================================================================
 * 10. HISTORICAL ARCHIVE MIGRATION ENGINE (CUSTOMERS, CONTRACTS, AGENTS, CASES)
 * ========================================================================== */

export type ArchiveEntityKind =
  | 'clients'
  | 'contracts'
  | 'external_offices'
  | 'complaints'
  | 'clearances';

export interface ArchiveMigrationSummary {
  entityKind: ArchiveEntityKind;
  companyId: RecruitmentSubsidiaryId;
  parsedRows: number;
  importedNew: number;
  skippedDuplicates: number;
  timestamp: string;
}

/**
 * Parses CSV/TSV or JSON records exported from legacy recruitment tables and imports
 * them cleanly into `realErpDataStore` (or the Advanced Suite store for clearances)
 * with strict deduplication on National ID, Contract Number, or License/Agent Name.
 */
export async function importHistoricalArchiveRecords(params: {
  companyId?: string | null;
  entityKind: ArchiveEntityKind;
  rows: Array<Record<string, unknown>>;
}): Promise<ArchiveMigrationSummary> {
  const cid = normalizeRecCompanyId(params.companyId);
  const inputRows = Array.isArray(params.rows) ? params.rows : [];
  let importedNew = 0;
  let skippedDuplicates = 0;

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    for (const k of keys) {
      const val = row[k];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
    return '';
  };

  if (params.entityKind === 'clearances') {
    const snap = loadAdvancedRecruitmentSnapshot(cid);
    const seen = new Set(snap.contractClearances.map((c) => c.contractNumber));
    const added: ContractClearanceRecord[] = [];
    for (const r of inputRows) {
      const cNo = pick(r, ['contractNumber', 'contract_number', 'رقم العقد', 'عقد']);
      if (!cNo || seen.has(cNo)) {
        skippedDuplicates += 1;
        continue;
      }
      seen.add(cNo);
      const gross = Number(pick(r, ['grossRevenueSar', 'الاجمالى', 'الإجمالي', 'amount'])) || 0;
      const agentSar = Number(pick(r, ['agentCostSar', 'تكلفة الوكيل', 'تكلفةالوكيل'])) || 0;
      const vat = Math.round((gross - gross / 1.15) * 100) / 100;
      added.push({
        id: `${cid}-CLR-${Date.now()}-${importedNew}`,
        companyId: cid,
        clearanceType: 'مخالصة عقد توسط',
        contractNumber: cNo,
        clientName: pick(r, ['clientName', 'client_name', 'اسم العميل']) || 'عميل مستورد',
        workerName: pick(r, ['workerName', 'maid_name', 'اسم العامل']) || '-',
        nationality: pick(r, ['nationality', 'الجنسية']) || 'غير محدد',
        grossRevenueSar: gross,
        vatAmountSar: vat,
        agentCostSar: agentSar,
        govAndVisaFeesSar: 133,
        ticketAndShelterCostSar: 0,
        refundOrPenaltySar: 0,
        netContractProfitSar: Math.round((gross - vat - agentSar - 133) * 100) / 100,
        clearedAt: new Date().toISOString().slice(0, 10),
        clearedBy: 'معالج ترحيل الأرشيف',
        status: 'معتمدة ومقفلة مالياً',
      });
      importedNew += 1;
    }
    await saveAdvancedRecruitmentSnapshot(cid, {
      ...snap,
      contractClearances: [...added, ...snap.contractClearances],
    });
    return {
      entityKind: params.entityKind,
      companyId: cid,
      parsedRows: inputRows.length,
      importedNew,
      skippedDuplicates,
      timestamp: new Date().toISOString(),
    };
  }

  const tableMap: Record<Exclude<ArchiveEntityKind, 'clearances'>, string> = {
    clients: 'clients',
    contracts: 'contracts',
    external_offices: 'external_offices',
    complaints: 'complaints',
  };
  const tableName = tableMap[params.entityKind];
  const existing = await realErpDataStore
    .getRecords<{ id: string | number } & Record<string, unknown>>(tableName, [], cid)
    .catch(() => [] as Array<{ id: string | number } & Record<string, unknown>>);

  const existingKeys = new Set<string>();
  for (const ex of existing) {
    const k =
      pick(ex, ['national_id', 'contract_number', 'musaned_number', 'ticket_no', 'name_en', 'name']) ||
      String(ex.id || '');
    if (k) existingKeys.add(k.toLowerCase());
  }

  for (const r of inputRows) {
    if (params.entityKind === 'clients') {
      const natId = pick(r, ['national_id', 'رقم الهوية', 'الهوية', 'idNumber']);
      const phone = pick(r, ['phone', 'mobile', 'الجوال', 'جوال']);
      const name = pick(r, ['name', 'client_name', 'اسم العميل', 'الاسم']);
      const dedupKey = (natId || phone || name).toLowerCase();
      if (!name || !dedupKey || existingKeys.has(dedupKey)) {
        skippedDuplicates += 1;
        continue;
      }
      existingKeys.add(dedupKey);
      await realErpDataStore.addRecord('clients', {
        id: `${cid}-CLI-ARC-${Date.now()}-${importedNew}`,
        company_id: cid,
        name,
        national_id: natId,
        phone,
        city: pick(r, ['city', 'المدينة']) || 'الرياض',
        client_type: 'شخص',
        status: 'نشط',
      });
      importedNew += 1;
    } else if (params.entityKind === 'contracts') {
      const cNo = pick(r, ['contract_number', 'رقم العقد', 'عقد']);
      const mNo = pick(r, ['musaned_number', 'رقم عقد التوثيق', 'رقم العقد الإلكتروني']);
      const dedupKey = (cNo || mNo).toLowerCase();
      if (!dedupKey || existingKeys.has(dedupKey)) {
        skippedDuplicates += 1;
        continue;
      }
      existingKeys.add(dedupKey);
      const total = Number(pick(r, ['total_amount', 'amount', 'الاجمالى', 'الإجمالي'])) || 0;
      await realErpDataStore.addRecord('contracts', {
        id: `${cid}-CNT-ARC-${Date.now()}-${importedNew}`,
        company_id: cid,
        contract_number: cNo || mNo,
        musaned_number: mNo || cNo,
        client_name: pick(r, ['client_name', 'اسم العميل']) || 'عميل مستورد',
        client_phone: pick(r, ['client_phone', 'الجوال', 'جوال']),
        client_national_id: pick(r, ['client_national_id', 'رقم الهوية']),
        maid_name: pick(r, ['maid_name', 'اسم العامل', 'العاملة']) || 'غير معين',
        maid_passport: pick(r, ['maid_passport', 'رقم جواز السفر', 'الجواز']),
        nationality: pick(r, ['nationality', 'الجنسية']) || 'غير محدد',
        external_office: pick(r, ['external_office', 'اسم الوكيل', 'الوكيل']),
        amount: total,
        total_amount: total,
        stage: pick(r, ['stage', 'حالة العقد']) || 'عقود جديدة',
        payment_status: 'تم السداد',
        warranty_status: '90 يوماً',
        branch: SUBSIDIARY_META[cid].nameAr,
      });
      importedNew += 1;
    } else if (params.entityKind === 'external_offices') {
      const name = pick(r, ['name', 'office_name', 'اسم الوكيل', 'الوكيل']);
      if (!name || existingKeys.has(name.toLowerCase())) {
        skippedDuplicates += 1;
        continue;
      }
      existingKeys.add(name.toLowerCase());
      await realErpDataStore.addRecord('external_offices', {
        id: `${cid}-OFF-ARC-${Date.now()}-${importedNew}`,
        company_id: cid,
        name,
        country: pick(r, ['country', 'nationality', 'الجنسية', 'الدولة']) || 'الفلبين',
        license_no: pick(r, ['license_no', 'رخصة الوكيل', 'الترخيص']),
        email: pick(r, ['email', 'البريد الالكترونى', 'البريد']),
        phone: pick(r, ['phone', 'جوال / الهاتف', 'الهاتف']),
        status: 'نشط',
      });
      importedNew += 1;
    } else if (params.entityKind === 'complaints') {
      const tNo = pick(r, ['ticket_no', 'رقم الشكوى', 'رقم']);
      const client = pick(r, ['client_name', 'اسم العميل']);
      const summary = pick(r, ['notes', 'description', 'الملاحظات', 'تفاصيل الشكوى']);
      const dedupKey = (tNo || `${client}-${summary.slice(0, 24)}`).toLowerCase();
      if (!dedupKey || existingKeys.has(dedupKey)) {
        skippedDuplicates += 1;
        continue;
      }
      existingKeys.add(dedupKey);
      await realErpDataStore.addRecord('complaints', {
        id: `${cid}-CMP-ARC-${Date.now()}-${importedNew}`,
        company_id: cid,
        ticket_no: tNo || `CMP-${Date.now()}-${importedNew}`,
        client_name: client || 'عميل',
        maid_name: pick(r, ['maid_name', 'اسم العامل']),
        category: pick(r, ['category', 'النوع']) || 'شكوى تشغيلية',
        description: summary || 'شكوى مستوردة من الأرشيف',
        status: pick(r, ['status', 'الحالة']) || 'مفتوحة',
      });
      importedNew += 1;
    }
  }

  return {
    entityKind: params.entityKind,
    companyId: cid,
    parsedRows: inputRows.length,
    importedNew,
    skippedDuplicates,
    timestamp: new Date().toISOString(),
  };
}

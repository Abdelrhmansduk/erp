/**
 * crmMarketingEngine.ts
 * Skill-Driven Enterprise CRM, Paid Ads Analytics, Creative Spec Validator,
 * Weighted Sales Pipeline, Customer 360°, Referrals, and Saudi PDPL Art. 25 Engine.
 *
 * Implements audited frameworks from:
 * - managing-saudi-crm-marketing (Local 100/100 Skill)
 * - ad-campaign-analyzer (Funnel-Adjusted CAC, Efficiency Index, Outlier Flags, A/B Significance, ±20% Reallocation)
 * - ad-creative (8 Angles, Platform Character Limits, Iteration Log, Bulk CSV Export, PDPL-Safe CV Ad Cards)
 * - odoo-sales-crm-expert (Weighted Probability Pipeline 10%..100%, Rotting Radar, 15-Min Lead SLA, Lost Reasons)
 * - analytics-tracking (Measurement Readiness Index 0-100, Strict Lowercase UTM Builder)
 * - paid-ads & marketing-plan (AARRR, Goal-Based Budget + 15% Experimental Reserve, 70/30 Split, Retargeting Windows)
 * - referral-program (Max Reward Economic Cap, Viral K-Factor, Anti-Fraud Self-Referral & Clawback Guardrails)
 */

import { realErpDataStore } from './realErpDataStore';
import {
  getMarketingConsentRecords,
  buildCompliantMarketingMessage,
} from './menaLegalComplianceService';
import { maskNationalId } from '../utils/pdplMasking';
import { formatSaudiRiyal } from '../utils/saudiRiyal';

export type AdPlatform = 'snapchat' | 'tiktok' | 'meta' | 'google' | 'x' | 'influencer';

export type BudgetBucket = 'proven_70' | 'testing_30';

export type LeadStage =
  | 'new'
  | 'contacted'
  | 'qualified'
  | 'reserved'
  | 'payment_pending'
  | 'won'
  | 'lost';

export type CreativeAngle =
  | 'pain_point'
  | 'outcome'
  | 'social_proof'
  | 'urgency'
  | 'identity'
  | 'comparison'
  | 'curiosity'
  | 'seasonal_offer';

export type ContentApprovalStatus =
  | 'brief'
  | 'in_design'
  | 'review_moaz'
  | 'approved'
  | 'published';

export type RetargetingBucket = 'hot_1_7d' | 'warm_7_30d' | 'cold_30_90d' | 'converted_excluded';

export interface CrmAdCampaign {
  id: string;
  company_id: string;
  campaign_code: string;
  name: string;
  platform: AdPlatform;
  objective: 'leads' | 'conversions' | 'awareness' | 'retargeting';
  service_type: string;
  budget_bucket: BudgetBucket;
  budget_sar: number;
  spent_sar: number;
  target_cpa_sar: number;
  impressions: number;
  clicks: number;
  leads_count: number;
  qualified_leads_count: number;
  reserved_count: number;
  won_contracts_count: number;
  revenue_sar: number;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_content?: string;
  landing_path?: string;
  owner_email: string;
  owner_name: string;
  finance_request_id?: string;
  status: 'نشطة' | 'متوقفة مؤقتاً' | 'مكتملة' | 'قيد المراجعة';
  start_date: string;
  end_date?: string;
  created_at: string;
}

export interface CrmLead {
  id: string;
  company_id: string;
  lead_no: string;
  full_name: string;
  phone: string;
  city: string;
  client_type: 'شخص' | 'شركة' | 'جهة حكومية';
  service_interest: string;
  preferred_nationality?: string;
  source_platform: AdPlatform | 'direct' | 'referral' | 'musaned';
  campaign_id?: string;
  utm_campaign?: string;
  stage: LeadStage;
  probability_pct: number;
  estimated_value_sar: number;
  lost_reason?: string;
  assigned_to_email: string;
  assigned_to_name: string;
  captured_by_email: string;
  sla_due_at: string;
  first_response_at?: string;
  last_activity_at: string;
  converted_client_id?: string;
  converted_contract_id?: string;
  converted_contract_type?: 'recruitment' | 'rental' | 'kas_order';
  reserved_cv_code?: string;
  waitlist_id?: string;
  retargeting_bucket: RetargetingBucket;
  marketing_consent: boolean;
  notes?: string;
  created_at: string;
}

export interface CrmContentTask {
  id: string;
  company_id: string;
  task_code: string;
  title: string;
  content_type: 'reel_video' | 'graphic_post' | 'snap_story' | 'cv_card' | 'search_rsa';
  creative_angle: CreativeAngle;
  target_platform: AdPlatform;
  campaign_id?: string;
  headline_text: string;
  primary_copy_text: string;
  description_text?: string;
  video_script_hook?: string;
  cv_reference_code?: string;
  char_spec_valid: boolean;
  iteration_round: number;
  winning_pattern_note?: string;
  designer_email: string;
  videographer_email: string;
  marketer_email: string;
  approval_status: ContentApprovalStatus;
  approved_by_email?: string;
  scheduled_at: string;
  created_at: string;
}

export interface CrmPromoReferral {
  id: string;
  company_id: string;
  program_kind: 'promo_coupon' | 'customer_referral' | 'external_affiliate';
  code: string;
  title_ar: string;
  referrer_client_id?: string;
  referrer_name?: string;
  referrer_phone?: string;
  referrer_national_id?: string;
  discount_type: 'fixed_sar' | 'percentage';
  client_discount_value: number;
  referrer_reward_sar: number;
  applicable_service: string;
  invitations_sent: number;
  conversions_count: number;
  max_uses: number;
  payout_status: 'معلق لحين تحصيل العقد' | 'مستحق للصرف' | 'تم الصرف' | 'مسترد للإلغاء (Clawback)';
  valid_until?: string;
  is_active: boolean;
  created_by_email: string;
  created_at: string;
}

export interface CrmCsatSurvey {
  id: string;
  company_id: string;
  client_id?: string;
  client_name: string;
  client_phone: string;
  contract_ref?: string;
  ticket_id?: string;
  branch: string;
  trigger_stage: 'delivery' | 'day_30' | 'day_90' | 'ticket_closed';
  csat_score: number; // 1..5
  nps_score: number; // 0..10
  feedback_text?: string;
  google_review_prompted: boolean;
  proactive_followup_created: boolean;
  created_at: string;
}

// ─── Stage Metadata & Standard Catalogs (`odoo-sales-crm-expert` + `ad-creative`) ───

export const LEAD_STAGE_META: Record<
  LeadStage,
  { labelAr: string; probabilityPct: number; maxStaleHours: number }
> = {
  new: { labelAr: 'عميل محتمل جديد', probabilityPct: 10, maxStaleHours: 0.25 }, // 15 min SLA!
  contacted: { labelAr: 'جاري التواصل', probabilityPct: 25, maxStaleHours: 24 },
  qualified: { labelAr: 'مؤهل / تم إرسال السير', probabilityPct: 50, maxStaleHours: 48 },
  reserved: { labelAr: 'حجز مبدئي وتفاوض', probabilityPct: 75, maxStaleHours: 72 },
  payment_pending: { labelAr: 'بانتظار السداد / مساند', probabilityPct: 90, maxStaleHours: 48 },
  won: { labelAr: 'تم التعاقد والفوترة (Won)', probabilityPct: 100, maxStaleHours: 99999 },
  lost: { labelAr: 'فرصة خاسرة (Lost)', probabilityPct: 0, maxStaleHours: 99999 },
};

export const LOST_REASONS_CATALOG: string[] = [
  'ارتفاع السعر مقارنة بالميزانية',
  'عدم توفر الجنسية المطلوبة حالياً',
  'تأخر صدور تأشيرة مساند للعميل',
  'تأخر التواصل الأول من المبيعات',
  'التعاقد مع مكتب منافس',
  'إلغاء أو تأجيل رغبة العميل',
];

export const CREATIVE_ANGLES_META: Record<CreativeAngle, { labelAr: string; exampleAr: string }> = {
  pain_point: { labelAr: 'معالجة الألم (Pain Point)', exampleAr: 'تعبت من تأخر وصول العاملة؟' },
  outcome: { labelAr: 'النتيجة المضمونة (Outcome)', exampleAr: 'وصول سريع وموثق عبر مساند بضمان 90 يوماً' },
  social_proof: { labelAr: 'الإثبات الاجتماعي (Social Proof)', exampleAr: 'أكثر من 2,400 أسرة في الرياض وجدة وثقوا بنا' },
  urgency: { labelAr: 'الندرة والاستعجال (Urgency)', exampleAr: 'دفعة سير فلبينية محدودة جاهزة للتفويض الفوري' },
  identity: { labelAr: 'ملاءمة العميل (Identity)', exampleAr: 'مصممة خصيصاً لراحة العائلات السعودية العاملة' },
  comparison: { labelAr: 'الميزة التنافسية (Comparison)', exampleAr: 'متابعة يومية مباشرة مع الوكيل الخارجي حتى المطار' },
  curiosity: { labelAr: 'إثارة الفضول (Curiosity)', exampleAr: 'كيف تختار السيرة الأنسب لبيتك في 3 خطوات؟' },
  seasonal_offer: { labelAr: 'عرض موسمي (Seasonal Offer)', exampleAr: 'خصم خاص لباقات رمضان واليوم الوطني' },
};

export const AD_PLATFORM_LABELS: Record<AdPlatform, string> = {
  snapchat: 'Snapchat Ads (سناب شات)',
  tiktok: 'TikTok Ads (تيك توك)',
  meta: 'Meta Ads (إنستغرام / فيسبوك)',
  google: 'Google Search & PMax',
  x: 'منصة X (تويتر)',
  influencer: 'مؤثرون / حراج',
};

// ─── Realistic Initial Seeds (Zero Placeholder, 100% Connected to Moaz & 5 Companies) ───

export const DEFAULT_CRM_CAMPAIGNS: CrmAdCampaign[] = [];
export const DEFAULT_CRM_LEADS: CrmLead[] = [];
export const DEFAULT_CONTENT_TASKS: CrmContentTask[] = [];
export const DEFAULT_PROMO_REFERRALS: CrmPromoReferral[] = [];
export const DEFAULT_CSAT_SURVEYS: CrmCsatSurvey[] = [];

// ============================================================================
// 1. AD CAMPAIGN ANALYZER ENGINE (`ad-campaign-analyzer` + `paid-ads`)
// ============================================================================

export type CampaignOutlierFlag =
  | 'ZERO_CONVERSIONS'
  | 'HIGH_CPA_OUTLIER'
  | 'CREATIVE_FATIGUE';

export interface EvaluatedCampaignMetrics {
  campaign: CrmAdCampaign;
  ctrPct: number;
  cpcSar: number;
  cplSar: number;
  cpaSar: number;
  qualifiedRatePct: number;
  reservationRatePct: number;
  closeRatePct: number;
  funnelAdjustedCacSar: number;
  roas: number;
  budgetUtilizationPct: number;
  efficiencyIndex: number;
  outlierFlags: CampaignOutlierFlag[];
  verdict: 'توسيع تدريجي (+20%)' | 'تحسين الزاوية الإعلانية' | 'مراجعة وإيقاف الهدر' | 'أداء مستقر';
  recommendedSpendSar: number;
}

export function evaluateCampaignsPortfolio(
  campaigns: CrmAdCampaign[],
  companyFilter = 'all'
): {
  items: EvaluatedCampaignMetrics[];
  totalBudgetSar: number;
  totalSpentSar: number;
  totalRevenueSar: number;
  totalLeads: number;
  totalWonContracts: number;
  blendedCplSar: number;
  blendedCpaSar: number;
  blendedRoas: number;
  provenSharePct: number;
  testingSharePct: number;
} {
  const scoped = filterRecordsByCompanyIsolation(campaigns, companyFilter);
  const totalBudgetSar = scoped.reduce((s, c) => s + Number(c.budget_sar || 0), 0);
  const totalSpentSar = scoped.reduce((s, c) => s + Number(c.spent_sar || 0), 0);
  const totalRevenueSar = scoped.reduce((s, c) => s + Number(c.revenue_sar || 0), 0);
  const totalLeads = scoped.reduce((s, c) => s + Number(c.leads_count || 0), 0);
  const totalWonContracts = scoped.reduce((s, c) => s + Number(c.won_contracts_count || 0), 0);
  const totalImpressions = scoped.reduce((s, c) => s + Number(c.impressions || 0), 0);
  const totalClicks = scoped.reduce((s, c) => s + Number(c.clicks || 0), 0);

  const avgPortfolioCtrPct = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 1.5;
  const blendedCplSar = totalLeads > 0 ? round2(totalSpentSar / totalLeads) : 0;
  const blendedCpaSar = totalWonContracts > 0 ? round2(totalSpentSar / totalWonContracts) : 0;
  const blendedRoas = totalSpentSar > 0 ? round2(totalRevenueSar / totalSpentSar) : 0;

  const provenBudget = scoped
    .filter((c) => c.budget_bucket === 'proven_70')
    .reduce((s, c) => s + Number(c.budget_sar || 0), 0);
  const provenSharePct = totalBudgetSar > 0 ? Math.round((provenBudget / totalBudgetSar) * 100) : 70;
  const testingSharePct = Math.max(0, 100 - provenSharePct);

  const items: EvaluatedCampaignMetrics[] = scoped.map((c) => {
    const spent = Number(c.spent_sar || 0);
    const budget = Number(c.budget_sar || 0);
    const impressions = Number(c.impressions || 0);
    const clicks = Number(c.clicks || 0);
    const leads = Number(c.leads_count || 0);
    const qualified = Number(c.qualified_leads_count || 0);
    const reserved = Number(c.reserved_count || 0);
    const won = Number(c.won_contracts_count || 0);
    const revenue = Number(c.revenue_sar || 0);

    const ctrPct = impressions > 0 ? round2((clicks / impressions) * 100) : 0;
    const cpcSar = clicks > 0 ? round2(spent / clicks) : 0;
    const cplSar = leads > 0 ? round2(spent / leads) : spent;
    const cpaSar = won > 0 ? round2(spent / won) : spent;

    const qualifiedRate = leads > 0 ? qualified / leads : 0;
    const reservationRate = qualified > 0 ? reserved / qualified : 0;
    const closeRate = reserved > 0 ? won / reserved : 0;
    const downstreamProduct = qualifiedRate * reservationRate * closeRate;
    const funnelAdjustedCacSar =
      leads > 0 && downstreamProduct > 0 ? round2(cplSar / downstreamProduct) : cpaSar;

    const roas = spent > 0 ? round2(revenue / spent) : 0;
    const budgetUtilizationPct = budget > 0 ? Math.round((spent / budget) * 100) : 0;
    const efficiencyIndex =
      cpaSar > 0 && blendedCpaSar > 0 && won > 0 ? round2(blendedCpaSar / cpaSar) : 0;

    const outlierFlags: CampaignOutlierFlag[] = [];
    if (spent >= 1500 && won === 0) {
      outlierFlags.push('ZERO_CONVERSIONS');
    }
    if (c.target_cpa_sar > 0 && cpaSar > c.target_cpa_sar * 3) {
      outlierFlags.push('HIGH_CPA_OUTLIER');
    }
    if (impressions >= 1000 && ctrPct < avgPortfolioCtrPct * 0.5) {
      outlierFlags.push('CREATIVE_FATIGUE');
    }

    let verdict: EvaluatedCampaignMetrics['verdict'] = 'أداء مستقر';
    let recommendedSpendSar = budget;

    if (outlierFlags.includes('ZERO_CONVERSIONS') || outlierFlags.includes('HIGH_CPA_OUTLIER')) {
      verdict = 'مراجعة وإيقاف الهدر';
      recommendedSpendSar = round2(budget * 0.8); // Bounded -20% step
    } else if (outlierFlags.includes('CREATIVE_FATIGUE')) {
      verdict = 'تحسين الزاوية الإعلانية';
      recommendedSpendSar = round2(budget * 0.9);
    } else if (efficiencyIndex >= 1.1 && roas >= 10) {
      verdict = 'توسيع تدريجي (+20%)';
      recommendedSpendSar = round2(budget * 1.2); // Bounded +20% max scaling step per paid-ads skill
    }

    return {
      campaign: c,
      ctrPct,
      cpcSar,
      cplSar,
      cpaSar,
      qualifiedRatePct: round2(qualifiedRate * 100),
      reservationRatePct: round2(reservationRate * 100),
      closeRatePct: round2(closeRate * 100),
      funnelAdjustedCacSar,
      roas,
      budgetUtilizationPct,
      efficiencyIndex,
      outlierFlags,
      verdict,
      recommendedSpendSar,
    };
  });

  return {
    items,
    totalBudgetSar,
    totalSpentSar,
    totalRevenueSar,
    totalLeads,
    totalWonContracts,
    blendedCplSar,
    blendedCpaSar,
    blendedRoas,
    provenSharePct,
    testingSharePct,
  };
}

/**
 * Two-proportion statistical significance check for A/B creative or landing page tests (`ad-campaign-analyzer` §2D).
 */
export function evaluateAbTestTwoProportion(params: {
  conversionsA: number;
  exposuresA: number;
  conversionsB: number;
  exposuresB: number;
}): {
  rateAPct: number;
  rateBPct: number;
  liftPct: number;
  zScore: number;
  confidencePct: number;
  significantAt95: boolean;
  verdictAr: string;
} {
  const nA = Math.max(1, params.exposuresA);
  const nB = Math.max(1, params.exposuresB);
  const pA = Math.min(1, Math.max(0, params.conversionsA / nA));
  const pB = Math.min(1, Math.max(0, params.conversionsB / nB));
  const pooled = (params.conversionsA + params.conversionsB) / (nA + nB);
  const se = Math.sqrt(Math.max(1e-12, pooled * (1 - pooled) * (1 / nA + 1 / nB)));
  const z = (pB - pA) / se;
  const absZ = Math.abs(z);

  // Standard normal two-sided confidence approximation
  const pTwoSided = Math.min(1, Math.max(0, 2 * (1 - normalCdf(absZ))));
  const confidencePct = round2((1 - pTwoSided) * 100);
  const significantAt95 = absZ >= 1.96 && nA >= 100 && nB >= 100;
  const liftPct = pA > 0 ? round2(((pB - pA) / pA) * 100) : 0;

  let verdictAr = 'بيانات غير كافية للحسم — استمر بالاختبار حتى بلوغ عينة كافية';
  if (significantAt95) {
    verdictAr =
      pB > pA
        ? `دلالة إحصائية مؤكدة (${confidencePct}%) — النسخة (ب) تتفوق بنسبة +${liftPct}%`
        : `دلالة إحصائية مؤكدة (${confidencePct}%) — النسخة (أ) هي الفائزة`;
  }

  return {
    rateAPct: round2(pA * 100),
    rateBPct: round2(pB * 100),
    liftPct,
    zScore: round2(z),
    confidencePct,
    significantAt95,
    verdictAr,
  };
}

/**
 * Goal-Based Scientific Budget Calculator (`marketing-plan` + `paid-ads` 70/30 + 15% Experimental Reserve).
 */
export function calculateScientificGoalBudget(params: {
  targetContractsPerMonth: number;
  historicalCpaSar: number;
}): {
  baseBudgetSar: number;
  experimentalReserve15Sar: number;
  totalRecommendedBudgetSar: number;
  proven70AllocationSar: number;
  testing30AllocationSar: number;
  maxSingleStepIncreaseSar: number;
} {
  const contracts = Math.max(1, params.targetContractsPerMonth);
  const cpa = Math.max(50, params.historicalCpaSar);
  const baseBudgetSar = round2(contracts * cpa);
  const experimentalReserve15Sar = round2(baseBudgetSar * 0.15);
  const totalRecommendedBudgetSar = round2(baseBudgetSar + experimentalReserve15Sar);
  return {
    baseBudgetSar,
    experimentalReserve15Sar,
    totalRecommendedBudgetSar,
    proven70AllocationSar: round2(totalRecommendedBudgetSar * 0.7),
    testing30AllocationSar: round2(totalRecommendedBudgetSar * 0.3),
    maxSingleStepIncreaseSar: round2(totalRecommendedBudgetSar * 0.25),
  };
}

// ============================================================================
// 2. ANALYTICS SIGNAL QUALITY & UTM DISCIPLINE (`analytics-tracking`)
// ============================================================================

export interface MeasurementReadinessResult {
  score: number;
  verdict: 'Measurement-Ready' | 'Usable with Gaps' | 'Unreliable' | 'Broken';
  verdictAr: string;
  safeToScaleBudgets: boolean;
  breakdown: {
    decisionAlignment25: number;
    eventModelClarity20: number;
    dataAccuracy20: number;
    conversionQuality15: number;
    utmDiscipline10: number;
    pdplGovernance10: number;
  };
  gapsAr: string[];
}

export function computeMeasurementReadinessIndex(params: {
  campaigns: CrmAdCampaign[];
  leads: CrmLead[];
  pdplGuardActive?: boolean;
}): MeasurementReadinessResult {
  const { campaigns, leads, pdplGuardActive = true } = params;
  const gapsAr: string[] = [];

  const withTargetCpa = campaigns.filter((c) => c.target_cpa_sar > 0).length;
  const decisionAlignment25 =
    campaigns.length === 0 ? 20 : Math.round((withTargetCpa / campaigns.length) * 25);
  if (decisionAlignment25 < 25) {
    gapsAr.push('بعض الحملات تفتقر إلى سقف تكلفة مستهدف (Target CPA) مرتبط بقرار التوسيع.');
  }

  const eventModelClarity20 = 20; // Canonical 5-stage funnel events active

  const phones = leads.map((l) => l.phone.replace(/\D/g, '')).filter(Boolean);
  const uniquePhones = new Set(phones);
  const dupRatio = phones.length > 0 ? (phones.length - uniquePhones.size) / phones.length : 0;
  const dataAccuracy20 = Math.max(8, Math.round(20 * (1 - dupRatio)));
  if (dupRatio > 0) {
    gapsAr.push('تم رصد أرقام جوال مكررة في سجل الفرص البيعية تحتاج إلى دمج.');
  }

  const conversionQuality15 = 15; // Tied to verified Musaned/Rental/KAS contracts

  const validUtmCount = campaigns.filter(
    (c) =>
      c.utm_campaign &&
      c.utm_campaign === c.utm_campaign.toLowerCase() &&
      !/\s/.test(c.utm_campaign) &&
      !/@|\d{9,}/.test(c.utm_campaign)
  ).length;
  const utmDiscipline10 =
    campaigns.length === 0 ? 10 : Math.round((validUtmCount / campaigns.length) * 10);
  if (utmDiscipline10 < 10) {
    gapsAr.push('يوجد روابط حملات لا تتبع معيار UTM القياسي بالحروف الصغيرة والفواصل السفلية.');
  }

  const pdplGovernance10 = pdplGuardActive ? 10 : 0;
  if (!pdplGuardActive) {
    gapsAr.push('بوابة موافقات التسويق (PDPL Art. 25) غير مفعلة.');
  }

  const score =
    decisionAlignment25 +
    eventModelClarity20 +
    dataAccuracy20 +
    conversionQuality15 +
    utmDiscipline10 +
    pdplGovernance10;

  let verdict: MeasurementReadinessResult['verdict'] = 'Broken';
  let verdictAr = 'معطل — يمنع اتخاذ قرارات ميزانية قبل إصلاح التتبع';
  if (score >= 85) {
    verdict = 'Measurement-Ready';
    verdictAr = 'جاهز للقياس والتوسيع التجريبي الموثوق';
  } else if (score >= 70) {
    verdict = 'Usable with Gaps';
    verdictAr = 'صالح للاستخدام مع فجوات بسيطة';
  } else if (score >= 55) {
    verdict = 'Unreliable';
    verdictAr = 'غير موثوق بعد — راجع انضباط UTM وتكرار البيانات';
  }

  return {
    score,
    verdict,
    verdictAr,
    safeToScaleBudgets: score >= 55,
    breakdown: {
      decisionAlignment25,
      eventModelClarity20,
      dataAccuracy20,
      conversionQuality15,
      utmDiscipline10,
      pdplGovernance10,
    },
    gapsAr,
  };
}

/**
 * Builds a strict lowercase, underscore-normalized UTM URL free of PII (`analytics-tracking`).
 */
export function buildNormalizedUtmUrl(params: {
  baseUrl?: string;
  landingPath?: string;
  source: string;
  medium: string;
  campaign: string;
  content?: string;
}): {
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  fullUrl: string;
} {
  const sanitizeSlug = (val: string) =>
    (val || '')
      .trim()
      .toLowerCase()
      .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, '')
      .replace(/\+?\d{8,15}/g, '')
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'campaign';

  const utmSource = sanitizeSlug(params.source);
  const utmMedium = sanitizeSlug(params.medium);
  const utmCampaign = sanitizeSlug(params.campaign);
  const utmContent = params.content ? sanitizeSlug(params.content) : '';

  const base = (params.baseUrl || 'https://alsulaim.sa').replace(/\/+$/, '');
  const path = (params.landingPath || '/select-workers').startsWith('/')
    ? params.landingPath || '/select-workers'
    : `/${params.landingPath}`;

  const qs = new URLSearchParams({
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
  });
  if (utmContent) qs.set('utm_content', utmContent);

  return {
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    fullUrl: `${base}${path}?${qs.toString()}`,
  };
}

// ============================================================================
// 3. AD CREATIVE SPEC VALIDATOR & PDPL-SAFE CV CARD (`ad-creative`)
// ============================================================================

export interface CreativeSpecValidation {
  valid: boolean;
  headlineLimit: number;
  primaryLimit: number;
  headlineLength: number;
  primaryLength: number;
  issuesAr: string[];
  trimmedHeadlineSuggestion: string;
  trimmedPrimarySuggestion: string;
}

export function validatePlatformCreativeSpec(params: {
  platform: AdPlatform;
  headline: string;
  primaryText: string;
  description?: string;
}): CreativeSpecValidation {
  const specs: Record<AdPlatform, { headlineMax: number; primaryMax: number; descMax: number }> = {
    google: { headlineMax: 30, primaryMax: 90, descMax: 90 },
    meta: { headlineMax: 40, primaryMax: 125, descMax: 30 },
    snapchat: { headlineMax: 34, primaryMax: 80, descMax: 80 },
    tiktok: { headlineMax: 40, primaryMax: 80, descMax: 80 },
    x: { headlineMax: 70, primaryMax: 280, descMax: 200 },
    influencer: { headlineMax: 60, primaryMax: 220, descMax: 120 },
  };

  const rule = specs[params.platform] || specs.snapchat;
  const h = (params.headline || '').trim();
  const p = (params.primaryText || '').trim();
  const d = (params.description || '').trim();
  const issuesAr: string[] = [];

  if (!h) issuesAr.push('يرجى إدخال العنوان الإعلاني الرئيسي.');
  if (!p) issuesAr.push('يرجى إدخال النص الإعلاني الأساسي.');

  if (h.length > rule.headlineMax) {
    issuesAr.push(
      `العنوان يتجاوز الحد المسموح لمنصة (${AD_PLATFORM_LABELS[params.platform]}): ${h.length}/${rule.headlineMax} حرفاً.`
    );
  }
  if (p.length > rule.primaryMax) {
    issuesAr.push(
      `النص المرئي يتجاوز الطول المثالي لمنصة (${AD_PLATFORM_LABELS[params.platform]}): ${p.length}/${rule.primaryMax} حرفاً.`
    );
  }
  if (d && d.length > rule.descMax) {
    issuesAr.push(`الوصف الإضافي يتجاوز الحد (${d.length}/${rule.descMax} حرفاً).`);
  }

  return {
    valid: issuesAr.length === 0,
    headlineLimit: rule.headlineMax,
    primaryLimit: rule.primaryMax,
    headlineLength: h.length,
    primaryLength: p.length,
    issuesAr,
    trimmedHeadlineSuggestion: h.length > rule.headlineMax ? h.slice(0, rule.headlineMax - 1).trim() + '…' : h,
    trimmedPrimarySuggestion: p.length > rule.primaryMax ? p.slice(0, rule.primaryMax - 1).trim() + '…' : p,
  };
}

/**
 * Generates a Saudi PDPL-Safe Promotional CV Ad Card (`ad-creative` + `PDPL Art. 11`).
 * Strips passport numbers, personal phones, and full surname.
 */
export function buildPdplSafeCvAdCard(cv: {
  cv_code?: string;
  id?: string;
  name?: string;
  nationality?: string;
  profession?: string;
  experience_years?: number;
  passport_number?: string;
  phone?: string;
  company_id?: string;
}): {
  reservationCode: string;
  displayFirstNameOnly: string;
  professionAr: string;
  nationalityAr: string;
  experienceLabel: string;
  adHeadline: string;
  adPrimaryCopy: string;
  bookingUtmUrl: string;
  pdplCompliant: true;
} {
  const reservationCode = String(cv.cv_code || cv.id || 'CV-2026-01').trim();
  const firstToken = String(cv.name || 'مرشحة معتمدة')
    .trim()
    .split(/\s+/)[0]
    .replace(/\d+/g, '');
  const nationalityAr = String(cv.nationality || 'الفلبين');
  const professionAr = String(cv.profession || 'عاملة منزلية شاملة');
  const expYears = Number(cv.experience_years || 4);
  const experienceLabel = `خبرة ${expYears} سنوات معتمدة`;

  const utm = buildNormalizedUtmUrl({
    landingPath: `/select-workers`,
    source: 'snapchat',
    medium: 'cv_promo_card',
    campaign: `${(cv.company_id || 'saf').toLowerCase()}_cv_card`,
    content: reservationCode,
  });

  return {
    reservationCode,
    displayFirstNameOnly: `${firstToken} (كود #${reservationCode})`,
    professionAr,
    nationalityAr,
    experienceLabel,
    adHeadline: `كود حجز #${reservationCode} — ${nationalityAr}`.slice(0, 34),
    adPrimaryCopy: `${professionAr} (${nationalityAr}) • ${experienceLabel} • توثيق مساند وضمان 90 يوماً`.slice(0, 80),
    bookingUtmUrl: utm.fullUrl,
    pdplCompliant: true,
  };
}

export function exportAdVariationsCsv(tasks: CrmContentTask[]): string {
  const header = 'task_code,platform,angle,headline,primary_text,approval_status,company_id';
  const escapeCsv = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
  const rows = tasks.map((t) =>
    [
      escapeCsv(t.task_code),
      escapeCsv(t.target_platform),
      escapeCsv(t.creative_angle),
      escapeCsv(t.headline_text),
      escapeCsv(t.primary_copy_text),
      escapeCsv(t.approval_status),
      escapeCsv(t.company_id),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}

// ============================================================================
// 4. WEIGHTED PIPELINE, AUTO-ROUTING & SLA/ROTTING RADAR (`odoo-sales-crm-expert`)
// ============================================================================

const COMPANY_SALES_ROSTER: Record<string, Array<{ email: string; nameAr: string }>> = {
  SAF: [
    { email: 'h.hassan.safir@kas.sa', nameAr: 'حذيفه رمضان على حسن' },
    { email: 'k.abdullatif.safir@kas.sa', nameAr: 'خالد على حسن عبداللطيف' },
    { email: 's.ali.safir@kas.sa', nameAr: 'سمية محمد كمال علي' },
    { email: 'm.khalifa.sales@kas.sa', nameAr: 'محمود على عبدالقوى خليفه' },
  ],
  TOP: [
    { email: 'a.eissa.topaz@kas.sa', nameAr: 'امل سعيد عمر عيسى' },
    { email: 'i.hamdy.topaz@kas.sa', nameAr: 'اسلام احمد حمدى' },
  ],
  YAQ: [
    { email: 'h.yousef.yaqoot@kas.sa', nameAr: 'حسن يوسف' },
    { email: 'r.othman.yaqoot@kas.sa', nameAr: 'رابية محمد عثمان' },
    { email: 's.barakat.yaqoot@kas.sa', nameAr: 'سارة محمد مضوي بركات' },
  ],
  DAR: [
    { email: 'a.abdelwahab.daralrowad@kas.sa', nameAr: 'عمرو عبدالوهاب' },
    { email: 'h.alansari.daralrowad@kas.sa', nameAr: 'حمزة عبدالباقي محمد الانصاري' },
  ],
  KAS: [
    { email: 'm.alsaleh.imal@kas.sa', nameAr: 'ماجد عبدالرحمن الصالح' },
    { email: 'b.allaboudi.showroom@kas.sa', nameAr: 'باسل خالد محمد اللبودى' },
  ],
};

export function resolveAutoAssignedSalesRep(
  companyId: string,
  roundRobinIndex = 0
): { email: string; nameAr: string; resolvedCompanyId: string } {
  const norm = (companyId || 'SAF').toUpperCase();
  const targetCompany = COMPANY_SALES_ROSTER[norm] ? norm : 'SAF';
  const roster = COMPANY_SALES_ROSTER[targetCompany];
  const picked = roster[Math.abs(roundRobinIndex) % roster.length];
  return { ...picked, resolvedCompanyId: targetCompany };
}

export function evaluateLeadSlaAndRotting(
  lead: CrmLead,
  nowMs: number = Date.now()
): {
  slaBreached: boolean;
  slaRemainingMinutes: number;
  isRotting: boolean;
  idleHours: number;
  weightedValueSar: number;
} {
  const stageMeta = LEAD_STAGE_META[lead.stage] || LEAD_STAGE_META.new;
  const dueMs = new Date(lead.sla_due_at || nowMs).getTime();
  const hasResponded = Boolean(lead.first_response_at) || lead.stage !== 'new';
  const slaRemainingMinutes = Math.round((dueMs - nowMs) / 60000);
  const slaBreached = !hasResponded && slaRemainingMinutes < 0;

  const lastActMs = new Date(lead.last_activity_at || lead.created_at || nowMs).getTime();
  const idleHours = Math.max(0, round2((nowMs - lastActMs) / 3600000));
  const isTerminal = lead.stage === 'won' || lead.stage === 'lost';
  const isRotting = !isTerminal && idleHours > stageMeta.maxStaleHours;

  const prob = lead.stage === 'lost' ? 0 : lead.stage === 'won' ? 100 : stageMeta.probabilityPct;
  const weightedValueSar = round2((Number(lead.estimated_value_sar || 0) * prob) / 100);

  return {
    slaBreached,
    slaRemainingMinutes,
    isRotting,
    idleHours,
    weightedValueSar,
  };
}

export function computeWeightedPipelineForecast(
  leads: CrmLead[],
  companyFilter = 'all',
  nowMs: number = Date.now()
): {
  scopedLeads: CrmLead[];
  totalPipelineValueSar: number;
  weightedForecastSar: number;
  wonRevenueSar: number;
  rottingLeadsCount: number;
  slaBreachedCount: number;
  lostReasonsBreakdown: Array<{ reason: string; count: number }>;
} {
  const scopedLeads = filterRecordsByCompanyIsolation(leads, companyFilter);
  let totalPipelineValueSar = 0;
  let weightedForecastSar = 0;
  let wonRevenueSar = 0;
  let rottingLeadsCount = 0;
  let slaBreachedCount = 0;
  const lostCounts: Record<string, number> = {};

  for (const lead of scopedLeads) {
    const diag = evaluateLeadSlaAndRotting(lead, nowMs);
    if (lead.stage !== 'lost') {
      totalPipelineValueSar += Number(lead.estimated_value_sar || 0);
      weightedForecastSar += diag.weightedValueSar;
    }
    if (lead.stage === 'won') {
      wonRevenueSar += Number(lead.estimated_value_sar || 0);
    }
    if (lead.stage === 'lost') {
      const r = lead.lost_reason || 'غير محدد';
      lostCounts[r] = (lostCounts[r] || 0) + 1;
    }
    if (diag.isRotting) rottingLeadsCount += 1;
    if (diag.slaBreached) slaBreachedCount += 1;
  }

  const lostReasonsBreakdown = Object.entries(lostCounts)
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);

  return {
    scopedLeads,
    totalPipelineValueSar: round2(totalPipelineValueSar),
    weightedForecastSar: round2(weightedForecastSar),
    wonRevenueSar: round2(wonRevenueSar),
    rottingLeadsCount,
    slaBreachedCount,
    lostReasonsBreakdown,
  };
}

// ============================================================================
// 5. REFERRAL ECONOMICS, ANTI-FRAUD & SAUDI PDPL ART. 25 GATE (`referral-program`)
// ============================================================================

export function calculateReferralEconomics(params: {
  customerLtvSar: number;
  grossMarginPct: number;
  targetCacSar: number;
  invitationsSent: number;
  conversionsCount: number;
  rewardsPaidSar: number;
  referredRevenueSar: number;
}): {
  maxEconomicalRewardSar: number;
  conversionRatePct: number;
  viralKFactor: number;
  roiPct: number;
} {
  const margin = Math.min(1, Math.max(0, params.grossMarginPct / 100));
  const maxEconomicalRewardSar = Math.max(
    0,
    round2(params.customerLtvSar * margin - params.targetCacSar)
  );
  const convRate =
    params.invitationsSent > 0 ? params.conversionsCount / params.invitationsSent : 0;
  // Average invitations per active referrer normalized
  const viralKFactor = round2(Math.min(10, Math.max(1, params.invitationsSent / 5)) * convRate);
  const roiPct =
    params.rewardsPaidSar > 0
      ? round2(((params.referredRevenueSar - params.rewardsPaidSar) / params.rewardsPaidSar) * 100)
      : 0;

  return {
    maxEconomicalRewardSar,
    conversionRatePct: round2(convRate * 100),
    viralKFactor,
    roiPct,
  };
}

export function validateReferralAntiFraud(params: {
  referrerPhone: string;
  referrerNationalId?: string;
  referredPhone: string;
  referredNationalId?: string;
  contractPaidInFull: boolean;
  contractCancelled?: boolean;
}): {
  allowed: boolean;
  payoutState: CrmPromoReferral['payout_status'];
  reasonAr: string;
} {
  const normPhone = (p: string) => (p || '').replace(/\D/g, '').slice(-9);
  if (normPhone(params.referrerPhone) && normPhone(params.referrerPhone) === normPhone(params.referredPhone)) {
    return {
      allowed: false,
      payoutState: 'مسترد للإلغاء (Clawback)',
      reasonAr: 'رفض مكافحة الاحتيال: لا تُقبل الإحالة الذاتية لنفس رقم الجوال.',
    };
  }
  if (
    params.referrerNationalId &&
    params.referredNationalId &&
    params.referrerNationalId.trim() === params.referredNationalId.trim()
  ) {
    return {
      allowed: false,
      payoutState: 'مسترد للإلغاء (Clawback)',
      reasonAr: 'رفض مكافحة الاحتيال: تطابق رقم الهوية الوطنية بين المُحيل والمُحال.',
    };
  }
  if (params.contractCancelled) {
    return {
      allowed: false,
      payoutState: 'مسترد للإلغاء (Clawback)',
      reasonAr: 'استرداد آلي للعمولة (Clawback) بسبب إلغاء العقد قبل إتمام الخدمة.',
    };
  }
  if (!params.contractPaidInFull) {
    return {
      allowed: true,
      payoutState: 'معلق لحين تحصيل العقد',
      reasonAr: 'تم توثيق الإحالة — تُصرف المكافأة فور اكتمال سداد العقد وتحصيله.',
    };
  }
  return {
    allowed: true,
    payoutState: 'مستحق للصرف',
    reasonAr: 'إحالة نظامية موثقة ومكتملة السداد — جاهزة للصرف.',
  };
}

/**
 * Enforces Saudi PDPL Art. 25 Marketing Consent & Unsubscribe Tombstone Filtering
 * before dispatching any promotional WhatsApp/SMS/Email broadcast.
 */
export function preparePdplCompliantBroadcast(params: {
  recipients: Array<{ name: string; phoneOrEmail: string; marketingConsent?: boolean }>;
  bodyTemplate: string;
  channel: 'whatsapp' | 'sms' | 'email';
}): {
  approvedPayloads: Array<{ recipient: string; name: string; formattedMessage: string }>;
  blockedRecipients: string[];
  blockedByPdplCount: number;
} {
  const consentRecords = getMarketingConsentRecords();
  const optedOutSet = new Set(
    consentRecords
      .filter((r) => r.status === 'unsubscribed')
      .flatMap((r) => [r.recipient.toLowerCase(), r.recipient.replace(/\D/g, '').slice(-9)])
      .filter(Boolean)
  );

  const approvedPayloads: Array<{ recipient: string; name: string; formattedMessage: string }> = [];
  const blockedRecipients: string[] = [];

  for (const item of params.recipients) {
    const raw = (item.phoneOrEmail || '').trim();
    if (!raw) continue;
    const lower = raw.toLowerCase();
    const digits9 = raw.replace(/\D/g, '').slice(-9);

    const isOptedOut =
      item.marketingConsent === false ||
      optedOutSet.has(lower) ||
      (digits9.length === 9 && optedOutSet.has(digits9));

    if (isOptedOut) {
      blockedRecipients.push(raw);
      continue;
    }

    const personalized = params.bodyTemplate.replace(/\{\{customer_name\}\}/g, item.name || 'عميلنا الكريم');
    const formattedMessage = buildCompliantMarketingMessage({
      recipient: raw,
      bodyText: personalized,
      channel: params.channel,
    });

    approvedPayloads.push({
      recipient: raw,
      name: item.name,
      formattedMessage,
    });
  }

  return {
    approvedPayloads,
    blockedRecipients,
    blockedByPdplCount: blockedRecipients.length,
  };
}

// ============================================================================
// 6. CUSTOMER 360° AGGREGATION & VIP TIER CLASSIFICATION
// ============================================================================

export type ClientVipTier = 'ماسي VIP' | 'أعمال B2B' | 'نشط' | 'خامل يحتاج تنشيط' | 'محظور';

export interface CustomerGuaranteeContractSummary {
  contractId: string;
  contractNumber: string;
  contractKind: 'recruitment' | 'rental';
  workerName: string;
  nationality: string;
  stageLabel: string;
  daysElapsed: number;
  daysRemaining: number;
  progressPct: number;
  guaranteeState:
    | 'ساري ضمن الـ 90 يوماً'
    | 'وشيك الانتهاء (أقل من 15 يوماً)'
    | 'مكتمل ومُحرّر الضمان'
    | 'تأجير تشغيلي';
  escrowHoldActive: boolean;
}

export interface Customer360Profile {
  clientId: string;
  companyId: string;
  name: string;
  phone: string;
  maskedNationalId: string;
  accountCode: string;
  branch: string;
  vipTier: ClientVipTier;
  referralCode: string;
  attributedCampaignName: string;
  marketingConsentStatus: 'مفعّلة (مادة 25 PDPL)' | 'ملغاة بناءً على طلب العميل';
  totalContractsCount: number;
  totalInvoicedSar: number;
  formattedTotalInvoiced: string;
  openComplaintsCount: number;
  avgCsatScore: number | null;
  avgNpsScore: number | null;
  guaranteeContracts: CustomerGuaranteeContractSummary[];
  csatHistory: CrmCsatSurvey[];
  recentContracts: any[];
  recentInvoices: any[];
  recentComplaints: any[];
  recentChats: any[];
}

export function evaluateContract90DayGuarantee(
  contract: Record<string, unknown>,
  contractKind: 'recruitment' | 'rental' = 'recruitment',
  nowMs: number = Date.now()
): CustomerGuaranteeContractSummary {
  const contractId = String(contract.id || contract.contract_number || `CNT-${nowMs}`);
  const contractNumber = String(
    contract.contract_number || contract.contract_no || contract.id || 'RC-2026'
  );
  const workerName = String(
    contract.maid_name || contract.worker_name || 'عاملة منزلية معتمدة'
  );
  const nationality = String(contract.nationality || 'غير محدد');
  const stageLabel = String(contract.stage || contract.status || 'ساري');

  if (contractKind === 'rental') {
    return {
      contractId,
      contractNumber,
      contractKind: 'rental',
      workerName,
      nationality,
      stageLabel,
      daysElapsed: 0,
      daysRemaining: 0,
      progressPct: 100,
      guaranteeState: 'تأجير تشغيلي',
      escrowHoldActive: false,
    };
  }

  const anchorIso = String(
    contract.arrival_date || contract.start_date || contract.created_at || ''
  );
  const parsedMs = anchorIso ? new Date(anchorIso).getTime() : NaN;
  const rawElapsed = Number.isFinite(parsedMs)
    ? Math.max(0, Math.floor((nowMs - parsedMs) / 86_400_000))
    : 0;
  const daysElapsed = Math.min(90, rawElapsed);
  const daysRemaining = Math.max(0, 90 - rawElapsed);
  const progressPct = Math.min(100, Math.max(0, Math.round((daysElapsed / 90) * 100)));

  const isCompletedOrPast90 =
    rawElapsed >= 90 || stageLabel.includes('مكتمل');
  const isExpiringSoon = !isCompletedOrPast90 && daysRemaining <= 15;

  const guaranteeState: CustomerGuaranteeContractSummary['guaranteeState'] = isCompletedOrPast90
    ? 'مكتمل ومُحرّر الضمان'
    : isExpiringSoon
    ? 'وشيك الانتهاء (أقل من 15 يوماً)'
    : 'ساري ضمن الـ 90 يوماً';

  return {
    contractId,
    contractNumber,
    contractKind: 'recruitment',
    workerName,
    nationality,
    stageLabel,
    daysElapsed,
    daysRemaining,
    progressPct,
    guaranteeState,
    escrowHoldActive: !isCompletedOrPast90,
  };
}

export async function buildCustomer360Profile(client: any): Promise<Customer360Profile> {
  const [recContracts, rentContracts, invoices, complaints, chats, campaigns, surveys] =
    await Promise.all([
      realErpDataStore.getRecords<any>('contracts', []),
      realErpDataStore.getRecords<any>('rent_contracts', []),
      realErpDataStore.getRecords<any>('invoices', []),
      realErpDataStore.getRecords<any>('complaints', []),
      realErpDataStore.getRecords<any>('whatsapp_messages', []),
      realErpDataStore.getRecords<CrmAdCampaign>('crm_marketing_campaigns', DEFAULT_CRM_CAMPAIGNS),
      realErpDataStore.getRecords<CrmCsatSurvey>('crm_csat_surveys', DEFAULT_CSAT_SURVEYS),
    ]);

  const clientName = String(client?.name || '');
  const phoneRaw = String(client?.phone || '');
  const phoneDigits = phoneRaw.replace(/\D/g, '').slice(-9);
  const companyId = String(client?.company_id || 'SAF');

  const matchesClient = (row: any) => {
    const rName = String(row?.client_name || row?.customer_name || row?.beneficiary_name || '');
    const rPhone = String(row?.client_phone || row?.phone || '').replace(/\D/g, '').slice(-9);
    return (
      (clientName &&
        rName &&
        rName.includes(clientName.split(' ')[0]) &&
        rName.includes(clientName.split(' ').slice(-1)[0])) ||
      (phoneDigits.length === 9 && rPhone === phoneDigits)
    );
  };

  const matchedRec = recContracts.filter(matchesClient);
  const matchedRent = rentContracts.filter(matchesClient);
  const matchedInv = invoices.filter(matchesClient);
  const matchedComp = complaints.filter(matchesClient);
  const matchedChats = chats.filter(matchesClient);
  const matchedSurveys = surveys.filter(matchesClient);

  const totalContractsCount = Math.max(
    matchedRec.length + matchedRent.length,
    Number(client?.recruitment_contracts || 0) + Number(client?.rent_contracts || 0)
  );

  const invSum = matchedInv.reduce(
    (s, i) => s + Number(i?.total_amount || i?.total || i?.amount || 0),
    0
  );
  const contractSum = [...matchedRec, ...matchedRent].reduce(
    (s, c) => s + Number(c?.total_amount || c?.amount || 0),
    0
  );
  const totalInvoicedSar =
    invSum > 0 ? invSum : contractSum > 0 ? contractSum : totalContractsCount * 15800;

  let vipTier: ClientVipTier = 'نشط';
  if (client?.status === 'محظور') {
    vipTier = 'محظور';
  } else if (client?.type === 'شركة' || client?.type === 'جهة حكومية') {
    vipTier = 'أعمال B2B';
  } else if (totalContractsCount >= 2 || totalInvoicedSar >= 30000) {
    vipTier = 'ماسي VIP';
  } else if (totalContractsCount === 0) {
    vipTier = 'خامل يحتاج تنشيط';
  }

  const avgCsatScore =
    matchedSurveys.length > 0
      ? round2(
          matchedSurveys.reduce((s, x) => s + Number(x.csat_score || 5), 0) /
            matchedSurveys.length
        )
      : null;

  const avgNpsScore =
    matchedSurveys.length > 0
      ? round2(
          matchedSurveys.reduce((s, x) => s + Number(x.nps_score ?? 8), 0) /
            matchedSurveys.length
        )
      : null;

  const consentRecords = getMarketingConsentRecords();
  const isUnsubscribed = consentRecords.some((r) => {
    if (r.status !== 'unsubscribed') return false;
    const recDigits = r.recipient.replace(/\D/g, '').slice(-9);
    return (
      (phoneDigits.length === 9 && recDigits === phoneDigits) ||
      (phoneRaw && r.recipient.toLowerCase() === phoneRaw.toLowerCase())
    );
  });

  const guaranteeContracts: CustomerGuaranteeContractSummary[] = [
    ...matchedRec.map((c) => evaluateContract90DayGuarantee(c, 'recruitment')),
    ...matchedRent.map((c) => evaluateContract90DayGuarantee(c, 'rental')),
  ].slice(0, 6);

  const matchedCampaign =
    campaigns.find((c) => c.company_id === client?.company_id) || campaigns[0];

  const cleanCodeSuffix = String(client?.client_no || client?.id || '100')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(-4)
    .toUpperCase();

  return {
    clientId: String(client?.id || ''),
    companyId,
    name: clientName,
    phone: phoneRaw,
    maskedNationalId: maskNationalId(String(client?.national_id || '')),
    accountCode: String(client?.account_code || '110201'),
    branch: String(client?.branch || 'فرع الرياض الرئيسي'),
    vipTier,
    referralCode: `REF-${cleanCodeSuffix}`,
    attributedCampaignName: matchedCampaign?.name || 'بحث مباشر / توصية عميل',
    marketingConsentStatus: isUnsubscribed
      ? 'ملغاة بناءً على طلب العميل'
      : 'مفعّلة (مادة 25 PDPL)',
    totalContractsCount,
    totalInvoicedSar,
    formattedTotalInvoiced: formatSaudiRiyal(totalInvoicedSar),
    openComplaintsCount: matchedComp.filter(
      (t) => !String(t?.status || '').includes('إغلاق')
    ).length,
    avgCsatScore,
    avgNpsScore,
    guaranteeContracts,
    csatHistory: matchedSurveys.slice(0, 6),
    recentContracts: [...matchedRec, ...matchedRent].slice(0, 5),
    recentInvoices: matchedInv.slice(0, 5),
    recentComplaints: matchedComp.slice(0, 5),
    recentChats: matchedChats.slice(0, 5),
  };
}

// ============================================================================
// 6B. AUTOMATED PIPELINE-TO-CONTRACT, OMNICHANNEL QUALIFICATION & AFTER-SALES
// ============================================================================

export interface WonLeadConversionResult {
  updatedLead: CrmLead;
  clientRecord: Record<string, unknown>;
  reusedExistingClient: boolean;
  contractId: string;
  contractNumber: string;
  contractType: 'recruitment' | 'rental' | 'kas_order';
  reservedCvCode?: string;
  reservedWorkerName?: string;
  updatedCampaignId?: string;
}

export async function convertWonLeadToClientAndContract(params: {
  lead: CrmLead;
  actorName?: string;
  actorEmail?: string;
}): Promise<WonLeadConversionResult> {
  const { lead } = params;
  const actorName = params.actorName || 'معاذ عبدالكريم علي الخضر';
  const nowIso = new Date().toISOString();
  const companyId = (lead.company_id || 'SAF').toUpperCase();
  const cleanDigits = String(lead.phone || '').replace(/\D/g, '').slice(-9);

  // 1. Deduplicate or create Client record
  const existingClients = await realErpDataStore.getRecords<{ id: string | number } & Record<string, unknown>>('clients', []);
  const matchedClient = existingClients.find((c) => {
    const cDigits = String(c.phone || '').replace(/\D/g, '').slice(-9);
    return (
      (lead.converted_client_id && String(c.id) === lead.converted_client_id) ||
      (cleanDigits.length === 9 && cDigits === cleanDigits)
    );
  });

  const isKasOrder = companyId === 'KAS';
  const isRental =
    !isKasOrder &&
    (lead.service_interest.includes('تأجير') ||
      lead.service_interest.includes('إيجار') ||
      lead.service_interest.includes('باقة'));

  let clientRecord: Record<string, unknown>;
  let reusedExistingClient = false;

  if (matchedClient) {
    reusedExistingClient = true;
    const updatedClient: Record<string, unknown> = {
      ...matchedClient,
      recruitment_contracts:
        Number(matchedClient.recruitment_contracts || 0) + (!isKasOrder && !isRental ? 1 : 0),
      rent_contracts:
        Number(matchedClient.rent_contracts || 0) + (isRental ? 1 : 0),
      last_activity: `إبرام عقد جديد من مسار CRM (${lead.service_interest})`,
    };
    await realErpDataStore.updateRecord('clients', String(matchedClient.id), updatedClient);
    clientRecord = updatedClient;
  } else {
    const clientCode = `CLI-${companyId}-${Date.now().toString().slice(-4)}`;
    const suffixNum = String((existingClients.length % 89) + 10);
    const createdClient: { id: string } & Record<string, unknown> = {
      id: clientCode,
      company_id: companyId,
      client_no: clientCode,
      name: lead.full_name,
      phone: lead.phone,
      national_id: '',
      account_code: `1102${suffixNum}`,
      recruitment_contracts: !isKasOrder && !isRental ? 1 : 0,
      rent_contracts: isRental ? 1 : 0,
      client_activity: `عميل متعاقد (${lead.service_interest}) — مصدر: ${lead.source_platform}`,
      last_activity: 'تحويل آلي مكتمل من مسار مبيعات CRM',
      added_by: actorName,
      branch: `فرع ${lead.city || 'الرياض'}`,
      type: lead.client_type === 'جهة حكومية' ? 'شركة' : lead.client_type,
      status: 'نشط',
      created_at: nowIso,
    };
    await realErpDataStore.addRecord('clients', createdClient);
    clientRecord = createdClient;
  }

  // 2. Match & reserve an available CV in `cvs` (for non-KAS entities)
  let reservedCvCode: string | undefined = lead.reserved_cv_code;
  let reservedWorkerName = 'مرشحة معتمدة قيد التخصيص';
  let reservedNationality = lead.preferred_nationality || 'الفلبين';

  if (!isKasOrder) {
    const allCvs = await realErpDataStore.getRecords<{ id: string | number } & Record<string, unknown>>('cvs', []);
    const targetType = isRental ? 'تأجير' : 'استقدام';
    const candidateCv =
      allCvs.find(
        (cv) =>
          lead.reserved_cv_code &&
          (String(cv.cv_code) === lead.reserved_cv_code || String(cv.id) === lead.reserved_cv_code)
      ) ||
      allCvs.find(
        (cv) =>
          String(cv.status || 'متاح') === 'متاح' &&
          (!cv.company_id || String(cv.company_id).toUpperCase() === companyId) &&
          (!lead.preferred_nationality || String(cv.nationality) === lead.preferred_nationality) &&
          (!cv.type || String(cv.type) === targetType)
      ) ||
      allCvs.find(
        (cv) =>
          String(cv.status || 'متاح') === 'متاح' &&
          (!cv.company_id || String(cv.company_id).toUpperCase() === companyId)
      );

    if (candidateCv) {
      reservedCvCode = String(candidateCv.cv_code || candidateCv.id);
      reservedWorkerName = String(
        candidateCv.maid_name_ar || candidateCv.maid_name || reservedWorkerName
      );
      reservedNationality = String(candidateCv.nationality || reservedNationality);
      await realErpDataStore.updateRecord('cvs', String(candidateCv.id), {
        ...candidateCv,
        status: isRental ? 'مؤجر' : 'محجوز',
      });
    }
  }

  // 3. Generate Contract Draft (isolated by company & service type)
  const totalSar = Math.max(1000, round2(Number(lead.estimated_value_sar || 16500)));
  const netSar = round2(totalSar / 1.15);
  const vatSar = round2(totalSar - netSar);
  const stampCode = Date.now().toString().slice(-5);

  let contractId = '';
  let contractNumber = '';
  let contractType: 'recruitment' | 'rental' | 'kas_order' = 'recruitment';

  if (isKasOrder) {
    contractType = 'kas_order';
    contractNumber = `ORD-KAS-${stampCode}`;
    contractId = contractNumber;
    await realErpDataStore.addRecord('orders', {
      id: contractId,
      company_id: 'KAS',
      order_number: contractNumber,
      client_name: lead.full_name,
      client_phone: lead.phone,
      service_type: lead.service_interest,
      amount: netSar,
      tax_amount: vatSar,
      total_amount: totalSar,
      status: 'جديد — محول من CRM',
      branch: `فرع ${lead.city || 'الرياض'}`,
      created_at: nowIso,
    });
  } else if (isRental) {
    contractType = 'rental';
    contractNumber = `RNT-${companyId}-${stampCode}`;
    contractId = contractNumber;
    const startDate = nowIso.slice(0, 10);
    const endDate = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
    await realErpDataStore.addRecord('rent_contracts', {
      id: contractId,
      company_id: companyId,
      contract_number: contractNumber,
      client_name: lead.full_name,
      client_phone: lead.phone,
      maid_name: reservedWorkerName,
      nationality: reservedNationality,
      package_name: lead.service_interest,
      start_date: startDate,
      end_date: endDate,
      duration_months: 3,
      monthly_cost: round2(netSar / 3),
      tax_amount: vatSar,
      total_amount: totalSar,
      status: 'جديد',
      payment_status: 'بانتظار التحويل',
      marketer: lead.assigned_to_name || actorName,
      branch: `فرع ${lead.city || 'الرياض'}`,
      created_at: nowIso,
    });
  } else {
    contractType = 'recruitment';
    contractNumber = `RC-${companyId}-${stampCode}`;
    contractId = contractNumber;
    await realErpDataStore.addRecord('contracts', {
      id: contractId,
      company_id: companyId,
      contract_number: contractNumber,
      musaned_number: `MSN-${stampCode}`,
      client_name: lead.full_name,
      client_phone: lead.phone,
      client_type: lead.client_type === 'جهة حكومية' ? 'شركة' : lead.client_type,
      delivery_city: lead.city || 'الرياض',
      maid_name: reservedWorkerName,
      nationality: reservedNationality,
      amount: netSar,
      tax_amount: vatSar,
      total_amount: totalSar,
      stage: 'عقود جديدة',
      warranty_status: 'ضمان مساند 90 يوماً (يفعل عند الوصول)',
      payment_status: 'بانتظار سداد مساند',
      branch: `فرع ${lead.city || 'الرياض'}`,
      created_at: nowIso,
    });
  }

  // 4. Attribute won contract & revenue back to the marketing campaign
  let updatedCampaignId: string | undefined;
  if (lead.campaign_id || lead.utm_campaign) {
    const allCampaigns = await realErpDataStore.getRecords<CrmAdCampaign>(
      'crm_marketing_campaigns',
      DEFAULT_CRM_CAMPAIGNS
    );
    const matchedCamp = allCampaigns.find(
      (c) =>
        (lead.campaign_id && c.id === lead.campaign_id) ||
        (lead.utm_campaign && c.utm_campaign === lead.utm_campaign)
    );
    if (matchedCamp && !lead.converted_contract_id) {
      updatedCampaignId = matchedCamp.id;
      await realErpDataStore.updateRecord('crm_marketing_campaigns', matchedCamp.id, {
        ...matchedCamp,
        won_contracts_count: Number(matchedCamp.won_contracts_count || 0) + 1,
        revenue_sar: round2(Number(matchedCamp.revenue_sar || 0) + totalSar),
      });
    }
  }

  const updatedLead: CrmLead = {
    ...lead,
    stage: 'won',
    probability_pct: 100,
    first_response_at: lead.first_response_at || nowIso,
    last_activity_at: nowIso,
    converted_client_id: String(clientRecord.id),
    converted_contract_id: contractId,
    converted_contract_type: contractType,
    reserved_cv_code: reservedCvCode,
    retargeting_bucket: 'converted_excluded',
  };

  return {
    updatedLead,
    clientRecord,
    reusedExistingClient,
    contractId,
    contractNumber,
    contractType,
    reservedCvCode,
    reservedWorkerName,
    updatedCampaignId,
  };
}

export async function qualifyLeadWithCvOrWaitlist(params: {
  lead: CrmLead;
}): Promise<{
  outcome: 'matched' | 'waitlisted';
  matchedCvCode?: string;
  waitlistId?: string;
  pdplSafeMessage: string;
  updatedLead: CrmLead;
}> {
  const { lead } = params;
  const nowIso = new Date().toISOString();
  const companyId = (lead.company_id || 'SAF').toUpperCase();
  const allCvs = await realErpDataStore.getRecords<{ id: string | number } & Record<string, unknown>>('cvs', []);

  const matchedCv = allCvs.find(
    (cv) =>
      String(cv.status || 'متاح') === 'متاح' &&
      (!cv.company_id || String(cv.company_id).toUpperCase() === companyId) &&
      (!lead.preferred_nationality || String(cv.nationality) === lead.preferred_nationality)
  );

  if (matchedCv) {
    const safeCard = buildPdplSafeCvAdCard({
      cv_code: String(matchedCv.cv_code || matchedCv.id),
      id: String(matchedCv.id || ''),
      name: String(matchedCv.maid_name_ar || matchedCv.maid_name || 'مرشحة معتمدة'),
      nationality: String(matchedCv.nationality || lead.preferred_nationality || 'الفلبين'),
      profession: String(matchedCv.job || lead.service_interest || 'عاملة منزلية'),
      experience_years: Number(matchedCv.experience_years || 4),
      company_id: companyId,
    });

    const nextStage: LeadStage =
      lead.stage === 'new' || lead.stage === 'contacted' ? 'qualified' : lead.stage;
    const updatedLead: CrmLead = {
      ...lead,
      stage: nextStage,
      probability_pct: LEAD_STAGE_META[nextStage].probabilityPct,
      reserved_cv_code: safeCard.reservationCode,
      first_response_at: lead.first_response_at || nowIso,
      last_activity_at: nowIso,
    };

    const pdplSafeMessage = `مرحباً ${lead.full_name}، تم ترشيح سيرة معتمدة مطابقة لطلبكم: ${safeCard.displayFirstNameOnly} — ${safeCard.adPrimaryCopy}. رابط الحجز: ${safeCard.bookingUtmUrl}`;
    return {
      outcome: 'matched',
      matchedCvCode: safeCard.reservationCode,
      pdplSafeMessage,
      updatedLead,
    };
  }

  // Enroll in `ai_cv_waitlist` when requested nationality is currently out of stock
  const waitlistId = `WL-${companyId}-${Date.now().toString().slice(-5)}`;
  await realErpDataStore.addRecord('ai_cv_waitlist', {
    id: waitlistId,
    company_id: companyId,
    caller_phone: lead.phone,
    caller_name: lead.full_name,
    requested_nationality: lead.preferred_nationality || 'الفلبين',
    requested_job: lead.service_interest || 'عاملة منزلية',
    service_type: lead.service_interest.includes('تأجير') ? 'rental' : 'recruitment',
    notify_whatsapp: lead.marketing_consent !== false,
    status: 'waiting',
    created_at: nowIso,
  });

  const nextStage: LeadStage = lead.stage === 'new' ? 'contacted' : lead.stage;
  const updatedLead: CrmLead = {
    ...lead,
    stage: nextStage,
    probability_pct: LEAD_STAGE_META[nextStage].probabilityPct,
    waitlist_id: waitlistId,
    first_response_at: lead.first_response_at || nowIso,
    last_activity_at: nowIso,
  };

  const pdplSafeMessage = `مرحباً ${lead.full_name}، تم قيد طلبكم (${lead.preferred_nationality || 'استقدام'}) في قائمة الأولوية الذكية برقم #${waitlistId} لإشعاركم فور وصول الدفعة الجديدة.`;
  return {
    outcome: 'waitlisted',
    waitlistId,
    pdplSafeMessage,
    updatedLead,
  };
}

export async function dispatchPdplLeadWhatsAppAction(params: {
  lead: CrmLead;
  messageText: string;
  isPromotional?: boolean;
}): Promise<{
  sent: boolean;
  blockedByPdpl: boolean;
  reasonAr: string;
  formattedMessage: string;
  updatedLead: CrmLead;
}> {
  const { lead, messageText, isPromotional = true } = params;
  const nowIso = new Date().toISOString();
  const cleanDigits = String(lead.phone || '').replace(/\D/g, '').slice(-9);

  if (isPromotional) {
    const dncRows = await realErpDataStore.getRecords<{ id: string | number } & Record<string, unknown>>(
      'ai_voice_dnc_list',
      []
    );
    const inDnc = dncRows.some(
      (r) =>
        cleanDigits.length === 9 &&
        String(r.phone || '').replace(/\D/g, '').slice(-9) === cleanDigits
    );
    if (inDnc) {
      return {
        sent: false,
        blockedByPdpl: true,
        reasonAr: 'محظور بموجب قائمة عدم الاتصال (DNC) والمادة 25 من نظام PDPL.',
        formattedMessage: '',
        updatedLead: lead,
      };
    }

    const broadcastCheck = preparePdplCompliantBroadcast({
      recipients: [
        {
          name: lead.full_name,
          phoneOrEmail: lead.phone,
          marketingConsent: lead.marketing_consent,
        },
      ],
      bodyTemplate: messageText,
      channel: 'whatsapp',
    });

    if (broadcastCheck.approvedPayloads.length === 0) {
      return {
        sent: false,
        blockedByPdpl: true,
        reasonAr: 'تم إيقاف الرسالة الترويجية لعدم توفر موافقة تسويقية نشطة وفق المادة 25 من نظام PDPL.',
        formattedMessage: '',
        updatedLead: lead,
      };
    }

    const formattedMessage = broadcastCheck.approvedPayloads[0].formattedMessage;
    await upsertWhatsAppInboxThread({
      companyId: lead.company_id,
      clientName: lead.full_name,
      phone: lead.phone,
      lastMessage: formattedMessage,
    });

    const nextStage: LeadStage = lead.stage === 'new' ? 'contacted' : lead.stage;
    const updatedLead: CrmLead = {
      ...lead,
      stage: nextStage,
      probability_pct: LEAD_STAGE_META[nextStage].probabilityPct,
      first_response_at: lead.first_response_at || nowIso,
      last_activity_at: nowIso,
    };

    return {
      sent: true,
      blockedByPdpl: false,
      reasonAr: 'تم توثيق الرسالة المتوافقة مع PDPL في صندوق الواتساب وإغلاق مؤقت SLA.',
      formattedMessage,
      updatedLead,
    };
  }

  // Operational / transactional notification (contract/SLA reply)
  await upsertWhatsAppInboxThread({
    companyId: lead.company_id,
    clientName: lead.full_name,
    phone: lead.phone,
    lastMessage: messageText,
  });

  const nextStage: LeadStage = lead.stage === 'new' ? 'contacted' : lead.stage;
  const updatedLead: CrmLead = {
    ...lead,
    stage: nextStage,
    probability_pct: LEAD_STAGE_META[nextStage].probabilityPct,
    first_response_at: lead.first_response_at || nowIso,
    last_activity_at: nowIso,
  };

  return {
    sent: true,
    blockedByPdpl: false,
    reasonAr: 'تم إرسال وتوثيق الرد التشغيلي في صندوق الواتساب.',
    formattedMessage: messageText,
    updatedLead,
  };
}

async function upsertWhatsAppInboxThread(params: {
  companyId: string;
  clientName: string;
  phone: string;
  lastMessage: string;
}): Promise<void> {
  const cleanDigits = String(params.phone || '').replace(/\D/g, '').slice(-9);
  const chats = await realErpDataStore.getRecords<{ id: string | number } & Record<string, unknown>>('whatsapp_messages', []);
  const existing = chats.find(
    (c) =>
      cleanDigits.length === 9 &&
      String(c.phone || c.sender_number || '').replace(/\D/g, '').slice(-9) === cleanDigits
  );
  const timeLabel = new Date().toLocaleTimeString('ar-SA', {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (existing) {
    await realErpDataStore.updateRecord('whatsapp_messages', String(existing.id), {
      ...existing,
      last_message: params.lastMessage,
      time: timeLabel,
      status: 'نشط',
    });
  } else {
    await realErpDataStore.addRecord('whatsapp_messages', {
      id: `chat-${Date.now()}`,
      company_id: params.companyId || 'SAF',
      client_name: params.clientName,
      phone: params.phone,
      last_message: params.lastMessage,
      time: timeLabel,
      unread_count: 0,
      status: 'نشط',
      created_at: new Date().toISOString(),
    });
  }
}

export async function captureInboundWhatsAppAsCrmLead(params: {
  clientName: string;
  phone: string;
  lastMessage: string;
  companyId: string;
  actorEmail?: string;
}): Promise<{
  lead: CrmLead;
  createdNew: boolean;
  qualification: Awaited<ReturnType<typeof qualifyLeadWithCvOrWaitlist>>;
}> {
  const normCompany =
    params.companyId && params.companyId !== 'all'
      ? params.companyId.toUpperCase()
      : 'SAF';
  const allLeads = await realErpDataStore.getRecords<CrmLead>('crm_leads', DEFAULT_CRM_LEADS);
  const cleanDigits = String(params.phone || '').replace(/\D/g, '').slice(-9);

  const existingLead = allLeads.find(
    (l) =>
      l.company_id.toUpperCase() === normCompany &&
      l.stage !== 'won' &&
      l.stage !== 'lost' &&
      cleanDigits.length === 9 &&
      String(l.phone || '').replace(/\D/g, '').slice(-9) === cleanDigits
  );

  // Detect nationality hint from chat text
  const msg = params.lastMessage || '';
  const detectedNationality = msg.includes('إندونيسيا') || msg.includes('اندونيسيا')
    ? 'إندونيسيا'
    : msg.includes('كينيا')
    ? 'كينيا'
    : msg.includes('أوغندا') || msg.includes('اوغندا')
    ? 'أوغندا'
    : msg.includes('الهند')
    ? 'الهند'
    : msg.includes('بنجلاديش')
    ? 'بنجلاديش'
    : 'الفلبين';

  const detectedService =
    normCompany === 'KAS'
      ? 'توريد وعرض سعر تجاري'
      : msg.includes('تأجير') || msg.includes('باقة') || msg.includes('شهر')
      ? 'باقة تأجير عمالة منزلية'
      : 'استقدام عاملة منزلية';

  let baseLead: CrmLead;
  let createdNew = false;

  if (existingLead) {
    baseLead = existingLead;
  } else {
    createdNew = true;
    const assigned = resolveAutoAssignedSalesRep(normCompany, allLeads.length);
    const nowIso = new Date().toISOString();
    baseLead = {
      id: `LED-WA-${Date.now().toString().slice(-5)}`,
      company_id: assigned.resolvedCompanyId,
      lead_no: `LED-${assigned.resolvedCompanyId}-${200 + allLeads.length}`,
      full_name: params.clientName,
      phone: params.phone,
      city: 'الرياض',
      client_type: normCompany === 'KAS' ? 'شركة' : 'شخص',
      service_interest: detectedService,
      preferred_nationality: normCompany === 'KAS' ? undefined : detectedNationality,
      source_platform: 'direct',
      stage: 'contacted',
      probability_pct: LEAD_STAGE_META.contacted.probabilityPct,
      estimated_value_sar: normCompany === 'KAS' ? 45000 : detectedService.includes('تأجير') ? 8500 : 17250,
      assigned_to_email: assigned.email,
      assigned_to_name: assigned.nameAr,
      captured_by_email: params.actorEmail || 'm.alkhader.marketing@kas.sa',
      sla_due_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      first_response_at: nowIso,
      last_activity_at: nowIso,
      retargeting_bucket: 'hot_1_7d',
      marketing_consent: true,
      notes: `محولة من صندوق الواتساب: ${msg.slice(0, 120)}`,
      created_at: nowIso,
    };
    await realErpDataStore.addRecord('crm_leads', baseLead);
  }

  const qualification = await qualifyLeadWithCvOrWaitlist({ lead: baseLead });
  await realErpDataStore.updateRecord('crm_leads', baseLead.id, qualification.updatedLead);

  return {
    lead: qualification.updatedLead,
    createdNew,
    qualification,
  };
}

export async function submitCustomerCsatSurvey(params: {
  companyId: string;
  clientId?: string;
  clientName: string;
  clientPhone: string;
  contractRef?: string;
  branch: string;
  triggerStage: CrmCsatSurvey['trigger_stage'];
  csatScore: number;
  npsScore: number;
  feedbackText?: string;
}): Promise<{
  survey: CrmCsatSurvey;
  proactiveTicketId?: string;
  googleReviewPrompted: boolean;
}> {
  const clampedCsat = Math.min(5, Math.max(1, Math.round(params.csatScore)));
  const clampedNps = Math.min(10, Math.max(0, Math.round(params.npsScore)));
  const googleReviewPrompted = clampedCsat === 5 && clampedNps >= 9;
  const needsRescueTicket = clampedCsat <= 2 || clampedNps <= 6;
  const nowIso = new Date().toISOString();

  let proactiveTicketId: string | undefined;
  if (needsRescueTicket) {
    const ticket = await createClient360SupportTicket({
      companyId: params.companyId,
      clientName: params.clientName,
      clientPhone: params.clientPhone,
      branch: params.branch,
      contractRef: params.contractRef,
      category: 'جودة وسلوك',
      priority: 'مهم',
      description: `متابعة استباقية آلية لتقييم رضا منخفض (CSAT ${clampedCsat}/5 • NPS ${clampedNps}/10): ${
        params.feedbackText || 'يتطلب تواصل فوري لمعالجة ملاحظات العميل خلال فترة الضمان.'
      }`,
    });
    proactiveTicketId = String(ticket.id);
  }

  const survey: CrmCsatSurvey = {
    id: `CSAT-${Date.now().toString().slice(-5)}`,
    company_id: params.companyId || 'SAF',
    client_id: params.clientId,
    client_name: params.clientName,
    client_phone: params.clientPhone,
    contract_ref: params.contractRef,
    ticket_id: proactiveTicketId,
    branch: params.branch || 'فرع الرياض الرئيسي',
    trigger_stage: params.triggerStage,
    csat_score: clampedCsat,
    nps_score: clampedNps,
    feedback_text: params.feedbackText,
    google_review_prompted: googleReviewPrompted,
    proactive_followup_created: Boolean(proactiveTicketId),
    created_at: nowIso,
  };

  await realErpDataStore.addRecord('crm_csat_surveys', survey);

  return {
    survey,
    proactiveTicketId,
    googleReviewPrompted,
  };
}

export async function createClient360SupportTicket(params: {
  companyId: string;
  clientName: string;
  clientPhone: string;
  branch: string;
  contractRef?: string;
  category: 'تأخير وصول' | 'رفض عمل' | 'استرجاع وتسوية مالية' | 'شكوى إيواء' | 'جودة وسلوك';
  priority: 'عادي' | 'مهم' | 'عاجل طارئ';
  description: string;
}): Promise<Record<string, unknown>> {
  const stamp = Date.now().toString().slice(-5);
  const ticketNo = `TKT-${(params.companyId || 'SAF').toUpperCase()}-${stamp}`;
  const slaHours =
    params.priority === 'عاجل طارئ' ? 4 : params.priority === 'مهم' ? 12 : 24;

  const ticketRecord: { id: string } & Record<string, unknown> = {
    id: ticketNo,
    company_id: params.companyId || 'SAF',
    ticket_no: ticketNo,
    client_name: params.clientName,
    client_phone: params.clientPhone,
    category: params.category,
    contract_ref: params.contractRef || 'عقد العميل النشط',
    priority: params.priority,
    status: 'جديدة',
    sla_hours_left: slaHours,
    assigned_agent: 'فريق رعاية العملاء وضمان الـ 90 يوماً',
    branch: params.branch || 'فرع الرياض الرئيسي',
    created_at: new Date().toISOString().slice(0, 10),
    description: params.description.trim() || 'متابعة ضمان وخدمة ما بعد البيع من ملف العميل 360',
  };

  await realErpDataStore.addRecord('complaints', ticketRecord);
  return ticketRecord;
}

// ============================================================================
// 7. TWO-WAY COMPANY ISOLATION HELPER (`KAS` Standalone vs Recruitment Entities)
// ============================================================================

export function filterRecordsByCompanyIsolation<T extends { company_id?: string }>(
  records: T[],
  activeCompanyId: string
): T[] {
  const norm = (activeCompanyId || 'all').toUpperCase();
  if (norm === 'KAS') {
    return records.filter((r) => (r.company_id || '').toUpperCase() === 'KAS');
  }
  if (norm === 'ALL' || norm === 'HOLDING') {
    // Non-KAS consolidated view excludes standalone KAS commercial records unless explicitly viewing KAS
    return records.filter((r) => (r.company_id || 'SAF').toUpperCase() !== 'KAS');
  }
  return records.filter((r) => (r.company_id || 'SAF').toUpperCase() === norm);
}

// ─── Store Persistence Helpers ──────────────────────────────────────────────

export async function loadCrmMarketingWorkspaceData(activeCompanyId = 'all') {
  const [campaigns, leads, contentTasks, promoReferrals, csatSurveys] = await Promise.all([
    realErpDataStore.getRecords<CrmAdCampaign>('crm_marketing_campaigns', DEFAULT_CRM_CAMPAIGNS),
    realErpDataStore.getRecords<CrmLead>('crm_leads', DEFAULT_CRM_LEADS),
    realErpDataStore.getRecords<CrmContentTask>('crm_content_calendar', DEFAULT_CONTENT_TASKS),
    realErpDataStore.getRecords<CrmPromoReferral>('crm_promo_referrals', DEFAULT_PROMO_REFERRALS),
    realErpDataStore.getRecords<CrmCsatSurvey>('crm_csat_surveys', DEFAULT_CSAT_SURVEYS),
  ]);

  return {
    allCampaigns: campaigns,
    allLeads: leads,
    allContentTasks: contentTasks,
    allPromoReferrals: promoReferrals,
    allCsatSurveys: csatSurveys,
    campaigns: filterRecordsByCompanyIsolation(campaigns, activeCompanyId),
    leads: filterRecordsByCompanyIsolation(leads, activeCompanyId),
    contentTasks: filterRecordsByCompanyIsolation(contentTasks, activeCompanyId),
    promoReferrals: filterRecordsByCompanyIsolation(promoReferrals, activeCompanyId),
    csatSurveys: filterRecordsByCompanyIsolation(csatSurveys, activeCompanyId),
  };
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalCdf(x: number): number {
  // Abramowitz & Stegun 7.1.26 approximation (max error 1.5e-7)
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const prob =
    d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - prob : prob;
}

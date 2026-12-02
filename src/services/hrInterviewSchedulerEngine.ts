/**
 * HR Interview & Multi-Stage Qualification Schedule Engine
 * (محرك رفع وجدولة المعاينات وتأهيل المرشحين للمرحلة الثانية وما بعدها وإشعارات القدوم الدقيقة)
 *
 * Capabilities:
 * 1. Parse uploaded Excel (.xlsx / .xls), CSV, TSV, or pasted tabular data with smart Arabic/English header detection.
 * 2. Calculate exact interview start/end times and exact arrival times (زمن القدوم للمعاينة بالضبط)
 *    strictly derived from the total session duration (إجمالي زمن المعاينة الكلي), optional breaks,
 *    optional early arrival lead minutes, and optional per-candidate duration overrides.
 * 3. Manage multi-stage qualification pipelines (Stage 1 -> Qualified Section Stage 2 -> Stage 3 -> ...):
 *    mark candidates as qualified/waitlist/rejected with scores, promote qualified candidates into
 *    a new stage with independent date, total duration, venue, committee, and congratulatory templates.
 * 4. Dispatch exact arrival-time notifications via WhatsApp (Cloud API + wa.me instant link) and
 *    Official HR Email (HR@kas.sa via /api/hr-email-send + Outlook fallback) per stage with full audit logging.
 */

import * as XLSX from 'xlsx';
import { composeReemHrOfficialEmail, REEM_HR_SIGNATORY } from './reemHrEmailTemplatesEngine';
import { dispatchComposedHrEmailDirect } from './hrDirectEmailDispatchService';
import { realErpDataStore } from './realErpDataStore';
import { downloadThemedXlsxWorkbook } from './excelThemeEngine';
import { cryptoRandomInt } from '../utils/securitySanitizers';
import type { CandidateInterviewEvaluation } from './hrInterviewCvAndEvaluationEngine';

export type CandidateChannelStatus = 'idle' | 'sending' | 'sent' | 'opened' | 'failed';

export type InterviewQualificationStatus = 'pending' | 'qualified' | 'waitlist' | 'rejected';

export type InterviewMessageLanguageMode = 'bilingual' | 'by_nationality' | 'ar' | 'en';

export interface HrInterviewCandidateRow {
  id: string;
  orderIndex: number;
  candidateName: string;
  phone: string;
  email: string;
  jobTitle: string;
  department: string;
  nationality?: string;
  nationalId: string;
  location: string;
  interviewer: string;
  /** Optional per-candidate company name override if sheet has multiple entities */
  companyNameOverride?: string;
  /** Worksheet / source list name when importing multi-sheet or merged lists */
  sourceSheetName?: string;
  /** Matched or manually attached CV metadata (binary stored in IndexedDB) */
  cvStorageId?: string;
  cvFileName?: string;
  cvMimeType?: string;
  cvFileSize?: number;
  cvMatchConfidence?: number;
  cvMatchReasonAr?: string;
  cvExtractedSummary?: string;
  /** Structured per-question & competency evaluation scorecard */
  evaluationCard?: CandidateInterviewEvaluation;
  notes: string;
  included: boolean;
  /** Qualification & evaluation state for multi-stage progression */
  qualificationStatus?: InterviewQualificationStatus;
  evaluationScore?: number;
  evaluationNotes?: string;
  promotedToStageId?: string;
  /** Optional custom interview duration override in minutes (when > 0, locks this candidate's duration) */
  customDurationMinutes?: number;
  /** Computed fields populated by scheduleInterviewsByTotalDuration */
  slotDurationMinutes: number;
  startTime24: string;
  endTime24: string;
  startTimeAr: string;
  endTimeAr: string;
  exactArrivalTime24: string;
  exactArrivalTimeAr: string;
  exactArrivalTimeEn: string;
  /** Notification tracking */
  whatsappStatus: CandidateChannelStatus;
  whatsappSentAt?: string;
  emailStatus: CandidateChannelStatus;
  emailSentAt?: string;
  emailReferenceNo?: string;
}

export interface HrInterviewScheduleConfig {
  interviewDate: string;
  sessionStartTime: string;
  totalDurationMinutes: number;
  bufferMinutesBetween: number;
  arrivalLeadMinutes: number;
  /** Editable company name (Arabic) injected into outgoing WhatsApp & Email messages */
  senderCompanyNameAr?: string;
  /** Editable company name (English) injected into outgoing bilingual Email messages */
  senderCompanyNameEn?: string;
  /** Outgoing message language strategy: bilingual (AR+EN), auto by nationality, Arabic only, or English only */
  messageLanguageMode?: InterviewMessageLanguageMode;
  defaultLocation: string;
  defaultInterviewer: string;
  whatsappTemplate: string;
  whatsappTemplateEn?: string;
  emailSubjectTemplate: string;
  emailBodyArTemplate: string;
  emailBodyEnTemplate: string;
}

export interface HrInterviewStage {
  id: string;
  stageNumber: number;
  stageNameAr: string;
  parentStageId?: string;
  fileName?: string;
  config: HrInterviewScheduleConfig;
  candidates: HrInterviewCandidateRow[];
  createdAt: string;
}

export type InterviewCanonicalField =
  | 'candidateName'
  | 'phone'
  | 'email'
  | 'jobTitle'
  | 'department'
  | 'nationality'
  | 'nationalId'
  | 'location'
  | 'interviewer'
  | 'notes'
  | 'customDurationMinutes';

export interface DetectedSheetPreview {
  fileName: string;
  sheetName?: string;
  headers: string[];
  rawRows: Record<string, unknown>[];
  columnMapping: Record<InterviewCanonicalField, string>;
}

export interface DetectedWorkbookSheetPreview extends DetectedSheetPreview {
  sheetName: string;
  sheetIndex: number;
  rowCount: number;
}

export interface ScheduleComputationSummary {
  candidates: HrInterviewCandidateRow[];
  includedCount: number;
  qualifiedCount: number;
  waitlistCount: number;
  rejectedCount: number;
  pendingEvaluationCount: number;
  totalDurationMinutes: number;
  totalBreakMinutes: number;
  netInterviewMinutes: number;
  averageSlotMinutes: number;
  sessionStart24: string;
  sessionEnd24: string;
  sessionStartAr: string;
  sessionEndAr: string;
  hasDurationOverflowWarning: boolean;
  overflowWarningAr?: string;
}

export interface StoredHrInterviewBatch {
  id: string;
  company_id: string;
  title: string;
  fileName: string;
  config: HrInterviewScheduleConfig;
  candidates: HrInterviewCandidateRow[];
  stages?: HrInterviewStage[];
  activeStageId?: string;
  updated_at: string;
  created_at: string;
}

export interface CreateNextStageOptions {
  stageNameAr?: string;
  interviewDate?: string;
  sessionStartTime?: string;
  totalDurationMinutes?: number;
  bufferMinutesBetween?: number;
  arrivalLeadMinutes?: number;
  senderCompanyNameAr?: string;
  senderCompanyNameEn?: string;
  messageLanguageMode?: InterviewMessageLanguageMode;
  defaultLocation?: string;
  defaultInterviewer?: string;
  /** Optional explicit candidate IDs to promote; defaults to all included candidates with qualificationStatus === 'qualified' */
  candidateIds?: string[];
  includeWaitlist?: boolean;
}

export const COMPANY_MESSAGE_NAME_PRESETS: Array<{
  code: string;
  shortLabel: string;
  nameAr: string;
  nameEn: string;
}> = [
  {
    code: 'GROUP',
    shortLabel: 'مجموعة خالد السليم',
    nameAr: 'مجموعة خالد السليم التجارية',
    nameEn: 'Khalid Al-Sulaim Commercial Group',
  },
  {
    code: 'SAF',
    shortLabel: 'السفير الماسي',
    nameAr: 'شركة السفير الماسي للاستقدام',
    nameEn: 'Alsafeer Almassy Recruitment Company',
  },
  {
    code: 'YAQ',
    shortLabel: 'ياقوت نجد',
    nameAr: 'شركة ياقوت نجد لتشغيل الكوادر والتأجير',
    nameEn: 'Yaqout Najed Operations & Staffing Company',
  },
  {
    code: 'TOP',
    shortLabel: 'توباز للاستقدام',
    nameAr: 'شركة توباز للاستقدام',
    nameEn: 'Topaz Recruitment Company',
  },
  {
    code: 'KAS',
    shortLabel: 'كاس للتجارة',
    nameAr: 'شركة كاس للتجارة والمنافسات',
    nameEn: 'KAS Trading & Commercial Tenders Company',
  },
  {
    code: 'DAR',
    shortLabel: 'دار الرواد',
    nameAr: 'دار الرواد لمراكز الإيواء والخدمات اللوجستية',
    nameEn: 'Dar Al-Ruwad Shelter & Logistics Company',
  },
];

export const STAGE_NAME_PRESETS: Array<{ stageNumber: number; labelAr: string }> = [
  { stageNumber: 1, labelAr: 'المرحلة الأولى: المعاينة والفرز الأولي' },
  { stageNumber: 2, labelAr: 'المرحلة الثانية: المقابلة الفنية والعملية' },
  { stageNumber: 3, labelAr: 'المرحلة الثالثة: المقابلة النهائية مع الإدارة' },
  { stageNumber: 4, labelAr: 'المرحلة الرابعة: المطابقة والعرض الوظيفي' },
  { stageNumber: 5, labelAr: 'المرحلة الخامسة: الاعتماد النهائي والمباشرة' },
];

export function getSuggestedStageNameAr(stageNumber: number): string {
  const preset = STAGE_NAME_PRESETS.find((p) => p.stageNumber === stageNumber);
  if (preset) return preset.labelAr;
  return `المرحلة ${stageNumber}: جولة معاينة متقدمة للمتأهلين`;
}

// ─── Stage 1 Default Templates ───────────────────────────────────────────────

export const DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE = [
  'السلام عليكم ورحمة الله وبركاته أ. {name}،',
  'تهديكم إدارة الموارد البشرية في *{company}* أطيب التحيات.',
  '',
  'نفيدكم بتحديد موعد *{stage_name}* لوظيفة ({job_title}) وفق التفاصيل الدقيقة التالية:',
  '• *تاريخ المعاينة:* {date_ar} ({date})',
  '• *زمن القدوم للمعاينة بالضبط:* *{arrival_time}*',
  '• *فترة المعاينة:* من {start_time} إلى {end_time} (المدة: {duration} دقيقة)',
  '• *مقر المعاينة:* {location}',
  '• *اللجنة المختصة:* {interviewer}',
  '',
  'نرجو الالتزام التام بالحضور في *زمن القدوم المحدد بالضبط ({arrival_time})* وإحضار أصل الهوية الوطنية / الإقامة والسيرة الذاتية المحدثة.',
  'للاستفسار أو التأكيد يرجى الرد على هذه الرسالة.',
].join('\n');

export const DEFAULT_EMAIL_SUBJECT_TEMPLATE =
  'إشعار موعد المعاينة وزمن القدوم المحدد ({stage_name}) — {name}';

export const DEFAULT_EMAIL_BODY_AR_TEMPLATE = [
  'يسر إدارة الموارد البشرية في {company} إبلاغكم بتحديد موعد ({stage_name}) الخاصة بكم لوظيفة ({job_title}).',
  'نأمل منكم التكرم بالالتزام بالحضور في زمن القدوم المحدد أدناه بالضبط لضمان انسيابية جدول المعاينات:',
  '• المرحلة: {stage_name}',
  '• تاريخ المعاينة: {date_ar} ({date})',
  '• زمن القدوم للمعاينة بالضبط: {arrival_time}',
  '• وقت بدء وانتهاء المعاينة: من {start_time} إلى {end_time} ({duration} دقيقة)',
  '• مقر المعاينة: {location}',
  '• لجنة المعاينة: {interviewer}',
  'يرجى إحضار أصل الهوية الوطنية أو الإقامة وأي مسوغات مهنية ذات صلة عند الحضور.',
].join('\n');

export const DEFAULT_EMAIL_BODY_EN_TEMPLATE = [
  'The Human Resources Department at {company_en} is pleased to confirm your scheduled appointment ({stage_name}) for the position of ({job_title}).',
  '• Interview Date: {date}',
  '• Exact Arrival Time: {arrival_time_en}',
  '• Interview Slot: {start_time_en} – {end_time_en} ({duration} mins)',
  '• Location / Venue: {location}',
  'Please ensure you arrive strictly at the exact arrival time ({arrival_time_en}) with your original ID and updated CV.',
].join('\n');

// ─── Qualified Stages (Stage 2+) Congratulatory Templates ────────────────────

export const DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE = [
  'السلام عليكم ورحمة الله وبركاته أ. {name}،',
  'تهديكم إدارة الموارد البشرية في *{company}* أطيب التحيات، ويسعدنا تهنئتكم *بالتأهل والترشح إلى ({stage_name})* لوظيفة ({job_title}).',
  '',
  'تم تنسيق موعدكم في هذه المرحلة وفق التفاصيل الدقيقة التالية:',
  '• *المرحلة:* {stage_name}',
  '• *تاريخ الموعد:* {date_ar} ({date})',
  '• *زمن القدوم للمعاينة بالضبط:* *{arrival_time}*',
  '• *فترة المعاينة:* من {start_time} إلى {end_time} (المدة: {duration} دقيقة)',
  '• *مقر الانعقاد:* {location}',
  '• *اللجنة المختصة:* {interviewer}',
  '',
  'نرجو الالتزام بالحضور في *زمن القدوم المحدد بالضبط ({arrival_time})*، مع تمنياتنا لكم بالتوفيق والنجاح.',
].join('\n');

export const DEFAULT_QUALIFIED_STAGE_EMAIL_SUBJECT_TEMPLATE =
  'تهنئة بالتأهل إلى ({stage_name}) وتحديد زمن القدوم الدقيق — {name}';

export const DEFAULT_QUALIFIED_STAGE_EMAIL_BODY_AR_TEMPLATE = [
  'تهديكم إدارة الموارد البشرية في {company} أطيب التحيات، ويسرنا تهنئتكم باجتياز المرحلة السابقة والتأهل رسمياً إلى ({stage_name}) لوظيفة ({job_title}).',
  'تم تنسيق جدول المرحلة الجديدة وتحديد زمن قدومكم الدقيق على النحو التالي:',
  '• المرحلة الحالية: {stage_name}',
  '• تاريخ الموعد: {date_ar} ({date})',
  '• زمن القدوم للمعاينة بالضبط: {arrival_time}',
  '• وقت بدء وانتهاء المعاينة: من {start_time} إلى {end_time} ({duration} دقيقة)',
  '• مقر المعاينة: {location}',
  '• اللجنة المختصة: {interviewer}',
  'نأمل الالتزام التام بزمن القدوم المحدد أعلاه بالضبط، مع خالص تمنياتنا لكم بالتوفيق.',
].join('\n');

export const DEFAULT_QUALIFIED_STAGE_EMAIL_BODY_EN_TEMPLATE = [
  'Congratulations! The Human Resources Department at {company_en} is pleased to inform you that you have qualified for the next evaluation stage ({stage_name}) for the position of ({job_title}).',
  '• Stage: {stage_name}',
  '• Date: {date}',
  '• Exact Arrival Time: {arrival_time_en}',
  '• Scheduled Slot: {start_time_en} – {end_time_en} ({duration} mins)',
  '• Location / Venue: {location}',
  'Please arrive strictly at your exact scheduled arrival time ({arrival_time_en}). We wish you continued success.',
].join('\n');

export const DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE_EN = [
  'Hello {name},',
  'Greetings from the Human Resources Department at *{company_en}*.',
  '',
  'Your interview appointment (*Stage {stage_number}*) for the position of ({job_title}) has been scheduled with the following exact details:',
  '• *Interview Date:* {date}',
  '• *Exact Arrival Time:* *{arrival_time_en}*',
  '• *Interview Slot:* {start_time_en} – {end_time_en} ({duration} mins)',
  '• *Location:* {location}',
  '• *Committee:* {interviewer}',
  '',
  'Please arrive strictly at your *exact arrival time ({arrival_time_en})* and bring your original ID / Iqama and updated CV.',
  'Reply to this message to confirm attendance.',
].join('\n');

export const DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE_EN = [
  'Congratulations {name}!',
  'The Human Resources Department at *{company_en}* is pleased to inform you that you have *qualified for Stage {stage_number}* for the position of ({job_title}).',
  '',
  'Your next-stage interview details are:',
  '• *Stage:* Stage {stage_number}',
  '• *Date:* {date}',
  '• *Exact Arrival Time:* *{arrival_time_en}*',
  '• *Interview Slot:* {start_time_en} – {end_time_en} ({duration} mins)',
  '• *Location:* {location}',
  '• *Committee:* {interviewer}',
  '',
  'Please arrive strictly at your *exact arrival time ({arrival_time_en})*. We wish you continued success.',
].join('\n');

export function createDefaultInterviewScheduleConfig(
  todayIso?: string,
  isQualifiedNextStage = false
): HrInterviewScheduleConfig {
  const defaultDate =
    todayIso ||
    (() => {
      const d = new Date();
      d.setDate(d.getDate() + (isQualifiedNextStage ? 2 : 1));
      return d.toISOString().slice(0, 10);
    })();

  return {
    interviewDate: defaultDate,
    sessionStartTime: '09:00',
    totalDurationMinutes: isQualifiedNextStage ? 90 : 120,
    bufferMinutesBetween: 0,
    arrivalLeadMinutes: 0,
    messageLanguageMode: 'bilingual',
    defaultLocation: 'المقر الرئيسي لمجموعة خالد السليم — الرياض (قاعة الموارد البشرية)',
    defaultInterviewer: isQualifiedNextStage
      ? 'اللجنة الفنية والإدارة التنفيذية'
      : 'لجنة الموارد البشرية والاستقطاب',
    whatsappTemplate: isQualifiedNextStage
      ? DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE
      : DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE,
    whatsappTemplateEn: isQualifiedNextStage
      ? DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE_EN
      : DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE_EN,
    emailSubjectTemplate: isQualifiedNextStage
      ? DEFAULT_QUALIFIED_STAGE_EMAIL_SUBJECT_TEMPLATE
      : DEFAULT_EMAIL_SUBJECT_TEMPLATE,
    emailBodyArTemplate: isQualifiedNextStage
      ? DEFAULT_QUALIFIED_STAGE_EMAIL_BODY_AR_TEMPLATE
      : DEFAULT_EMAIL_BODY_AR_TEMPLATE,
    emailBodyEnTemplate: isQualifiedNextStage
      ? DEFAULT_QUALIFIED_STAGE_EMAIL_BODY_EN_TEMPLATE
      : DEFAULT_EMAIL_BODY_EN_TEMPLATE,
  };
}

export function createInitialInterviewStage(
  configOverride?: Partial<HrInterviewScheduleConfig>,
  candidates: HrInterviewCandidateRow[] = [],
  fileName = ''
): HrInterviewStage {
  const baseConfig = {
    ...createDefaultInterviewScheduleConfig(undefined, false),
    ...(configOverride || {}),
  };
  const scheduled = scheduleInterviewsByTotalDuration(candidates, baseConfig).candidates;
  return {
    id: `STAGE-1-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    stageNumber: 1,
    stageNameAr: getSuggestedStageNameAr(1),
    fileName,
    config: baseConfig,
    candidates: scheduled,
    createdAt: new Date().toISOString(),
  };
}

export function normalizeStoredBatchToStages(batch: StoredHrInterviewBatch): {
  stages: HrInterviewStage[];
  activeStageId: string;
} {
  if (Array.isArray(batch.stages) && batch.stages.length > 0) {
    const normalizedStages = batch.stages.map((st, idx) => ({
      ...st,
      stageNumber: st.stageNumber || idx + 1,
      stageNameAr: st.stageNameAr || getSuggestedStageNameAr(idx + 1),
      candidates: (st.candidates || []).map((c) => ({
        ...c,
        qualificationStatus: c.qualificationStatus || 'pending',
      })),
    }));
    const validActive = normalizedStages.some((s) => s.id === batch.activeStageId)
      ? (batch.activeStageId as string)
      : normalizedStages[0].id;
    return { stages: normalizedStages, activeStageId: validActive };
  }

  const stage1: HrInterviewStage = {
    id: `STAGE-1-${batch.id || Date.now()}`,
    stageNumber: 1,
    stageNameAr: getSuggestedStageNameAr(1),
    fileName: batch.fileName || '',
    config: batch.config || createDefaultInterviewScheduleConfig(),
    candidates: (batch.candidates || []).map((c) => ({
      ...c,
      qualificationStatus: c.qualificationStatus || 'pending',
    })),
    createdAt: batch.created_at || new Date().toISOString(),
  };

  return { stages: [stage1], activeStageId: stage1.id };
}

/**
 * Creates a new subsequent stage (Stage 2, Stage 3, Stage 4, ...) populated with
 * the qualified candidates from `sourceStage`, resetting notification states and
 * computing exact arrival times according to the new stage's `totalDurationMinutes`.
 */
export function createNextStageFromQualified(
  sourceStage: HrInterviewStage,
  nextStageNumber: number,
  options: CreateNextStageOptions = {}
): {
  newStage: HrInterviewStage;
  updatedSourceStage: HrInterviewStage;
  promotedCount: number;
} {
  const explicitSet = options.candidateIds ? new Set(options.candidateIds) : null;

  const eligibleSourceRows = sourceStage.candidates.filter((c) => {
    if (c.included === false) return false;
    if (explicitSet) return explicitSet.has(c.id);
    if (c.qualificationStatus === 'qualified') return true;
    if (options.includeWaitlist && c.qualificationStatus === 'waitlist') return true;
    return false;
  });

  const nextDefaultDate = (() => {
    const baseStr = sourceStage.config.interviewDate;
    if (baseStr && /^\d{4}-\d{2}-\d{2}$/.test(baseStr)) {
      const [y, m, d] = baseStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + 2));
      if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
    }
    return undefined;
  })();

  const baseNextConfig = createDefaultInterviewScheduleConfig(nextDefaultDate, true);
  const autoSuggestedDuration = Math.max(
    15,
    eligibleSourceRows.length > 0 ? eligibleSourceRows.length * 20 : 60
  );

  const nextConfig: HrInterviewScheduleConfig = {
    ...baseNextConfig,
    interviewDate: options.interviewDate || baseNextConfig.interviewDate,
    sessionStartTime: options.sessionStartTime || sourceStage.config.sessionStartTime || '09:00',
    totalDurationMinutes:
      options.totalDurationMinutes && options.totalDurationMinutes > 0
        ? options.totalDurationMinutes
        : autoSuggestedDuration,
    bufferMinutesBetween:
      options.bufferMinutesBetween !== undefined
        ? options.bufferMinutesBetween
        : sourceStage.config.bufferMinutesBetween,
    arrivalLeadMinutes:
      options.arrivalLeadMinutes !== undefined
        ? options.arrivalLeadMinutes
        : sourceStage.config.arrivalLeadMinutes,
    senderCompanyNameAr:
      options.senderCompanyNameAr !== undefined
        ? options.senderCompanyNameAr
        : sourceStage.config.senderCompanyNameAr,
    senderCompanyNameEn:
      options.senderCompanyNameEn !== undefined
        ? options.senderCompanyNameEn
        : sourceStage.config.senderCompanyNameEn,
    messageLanguageMode:
      options.messageLanguageMode !== undefined
        ? options.messageLanguageMode
        : sourceStage.config.messageLanguageMode || 'bilingual',
    defaultLocation:
      options.defaultLocation?.trim() || sourceStage.config.defaultLocation,
    defaultInterviewer:
      options.defaultInterviewer?.trim() || baseNextConfig.defaultInterviewer,
  };

  const newStageId = `STAGE-${nextStageNumber}-${Date.now()}-${cryptoRandomInt(100, 999)}`;
  const stageNameAr =
    options.stageNameAr?.trim() || getSuggestedStageNameAr(nextStageNumber);

  const clonedCandidates: HrInterviewCandidateRow[] = eligibleSourceRows.map((src, idx) => {
    const prevEvalTag =
      src.evaluationScore !== undefined
        ? `تقييم المرحلة ${sourceStage.stageNumber}: ${src.evaluationScore}%`
        : '';
    const mergedNotes = [prevEvalTag, src.evaluationNotes, src.notes]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join(' • ');

    return {
      ...src,
      id: `INTV-S${nextStageNumber}-${Date.now()}-${idx + 1}-${cryptoRandomInt(100, 999)}`,
      orderIndex: idx + 1,
      location: nextConfig.defaultLocation,
      interviewer: nextConfig.defaultInterviewer,
      notes: mergedNotes,
      included: true,
      qualificationStatus: 'pending',
      evaluationScore: undefined,
      evaluationNotes: '',
      promotedToStageId: undefined,
      customDurationMinutes: undefined,
      whatsappStatus: 'idle',
      whatsappSentAt: undefined,
      emailStatus: 'idle',
      emailSentAt: undefined,
      emailReferenceNo: undefined,
    };
  });

  const scheduledClones = scheduleInterviewsByTotalDuration(clonedCandidates, nextConfig).candidates;

  const promotedSourceIds = new Set(eligibleSourceRows.map((r) => r.id));
  const updatedSourceCandidates = sourceStage.candidates.map((c) =>
    promotedSourceIds.has(c.id)
      ? {
          ...c,
          qualificationStatus: (c.qualificationStatus === 'waitlist'
            ? 'qualified'
            : c.qualificationStatus || 'qualified') as InterviewQualificationStatus,
          promotedToStageId: newStageId,
        }
      : c
  );

  const newStage: HrInterviewStage = {
    id: newStageId,
    stageNumber: nextStageNumber,
    stageNameAr,
    parentStageId: sourceStage.id,
    fileName: `متأهلو المرحلة ${sourceStage.stageNumber}`,
    config: nextConfig,
    candidates: scheduledClones,
    createdAt: new Date().toISOString(),
  };

  const updatedSourceStage: HrInterviewStage = {
    ...sourceStage,
    candidates: updatedSourceCandidates,
  };

  return {
    newStage,
    updatedSourceStage,
    promotedCount: scheduledClones.length,
  };
}

// ─── Time & Date Formatting Helpers ──────────────────────────────────────────

export function parseTime24ToMinutes(time24: string): number {
  const clean = String(time24 || '09:00').trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return 9 * 60;
  const h = Math.max(0, Math.min(23, Number(match[1]) || 0));
  const m = Math.max(0, Math.min(59, Number(match[2]) || 0));
  return h * 60 + m;
}

export function formatMinutesToTime24(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTime24ToArabic12(time24: string): string {
  const mins = parseTime24ToMinutes(time24);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'مساءً' : 'صباحاً';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatTime24ToEnglish12(time24: string): string {
  const mins = parseTime24ToMinutes(time24);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

const ARABIC_WEEKDAYS = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

export function formatDateWithArabicDay(dateIso: string): string {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return dateIso || '—';
  const [y, mo, da] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, da));
  if (Number.isNaN(dt.getTime())) return dateIso;
  const dayName = ARABIC_WEEKDAYS[dt.getUTCDay()] || '';
  return dayName ? `${dayName} ${dateIso}` : dateIso;
}

// ─── Phone Normalization for Saudi & International WhatsApp ──────────────────

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_ARABIC_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeDigitsToAscii(raw: string): string {
  let out = String(raw ?? '');
  for (let i = 0; i < 10; i += 1) {
    out = out.split(ARABIC_INDIC_DIGITS[i]).join(String(i));
    out = out.split(EASTERN_ARABIC_DIGITS[i]).join(String(i));
  }
  return out;
}

export function normalizePhoneForWhatsApp(rawPhone: string): string {
  const ascii = normalizeDigitsToAscii(rawPhone).trim();
  if (!ascii) return '';
  const hasPlus = ascii.startsWith('+');
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('00') && digits.length > 6) {
    return digits.slice(2);
  }
  if (digits.startsWith('96605') && digits.length === 13) {
    return `966${digits.slice(4)}`;
  }
  if (digits.startsWith('966') && digits.length >= 11) {
    return digits;
  }
  if (digits.startsWith('05') && digits.length === 10) {
    return `966${digits.slice(1)}`;
  }
  if (digits.startsWith('5') && digits.length === 9) {
    return `966${digits}`;
  }
  if (hasPlus && digits.length >= 8) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length >= 10) {
    return `966${digits.slice(1)}`;
  }
  return digits;
}

// ─── Column Auto-Detection & Spreadsheet Parsing ─────────────────────────────

const FIELD_HEADER_SYNONYMS: Record<InterviewCanonicalField, string[]> = {
  candidateName: [
    'الاسم',
    'اسم المرشح',
    'اسم المتقدم',
    'اسم المعاينة',
    'المرشح',
    'المتقدم',
    'الاسم الكامل',
    'الاسم الرباعي',
    'اسم الموظف',
    'اسم العاملة',
    'name',
    'candidate',
    'candidate_name',
    'applicant',
    'applicant_name',
    'full_name',
    'employee_name',
  ],
  phone: [
    'الجوال',
    'رقم الجوال',
    'الهاتف',
    'رقم الهاتف',
    'الواتس',
    'الواتساب',
    'واتساب',
    'رقم الواتس',
    'رقم الواتساب',
    'موبايل',
    'رقم التواصل',
    'phone',
    'mobile',
    'whatsapp',
    'phone_number',
    'mobile_number',
    'tel',
    'contact',
  ],
  email: [
    'البريد',
    'البريد الإلكتروني',
    'البريد الالكتروني',
    'الايميل',
    'الإيميل',
    'ايميل',
    'إيميل',
    'عنوان البريد',
    'email',
    'e-mail',
    'mail',
    'email_address',
  ],
  jobTitle: [
    'المسمى الوظيفي',
    'الوظيفة',
    'المهنة',
    'المنصب',
    'التخصص',
    'الشاغر',
    'المسمى',
    'الوظيفة المتقدم لها',
    'job',
    'job_title',
    'position',
    'role',
    'title',
    'vacancy',
    'profession',
  ],
  department: [
    'القسم',
    'الإدارة',
    'الادارة',
    'القطاع',
    'الوحدة',
    'department',
    'dept',
    'division',
    'section',
  ],
  nationality: [
    'الجنسية',
    'جنسية',
    'جنسيه',
    'الدولة',
    'البلد',
    'nationality',
    'country',
    'citizenship',
    'nat',
  ],
  nationalId: [
    'رقم الهوية',
    'الهوية',
    'الهوية الوطنية',
    'الإقامة',
    'رقم الإقامة',
    'رقم الاقامة',
    'الجواز',
    'رقم الجواز',
    'السجل المدني',
    'national_id',
    'id_number',
    'iqama',
    'passport',
    'passport_number',
    'identity',
  ],
  location: [
    'موقع المعاينة',
    'مقر المعاينة',
    'الموقع',
    'المقر',
    'الفرع',
    'القاعة',
    'المكان',
    'العنوان',
    'رابط المعاينة',
    'رابط الاجتماع',
    'location',
    'venue',
    'branch',
    'room',
    'address',
    'meeting_link',
  ],
  interviewer: [
    'اللجنة',
    'لجنة المعاينة',
    'مسؤول المعاينة',
    'المعاين',
    'المُعاين',
    'المحاور',
    'مدير التوظيف',
    'interviewer',
    'committee',
    'panel',
    'reviewer',
    'evaluator',
  ],
  notes: [
    'ملاحظات',
    'ملاحظة',
    'تفاصيل',
    'تفاصيل المعاينة',
    'بيانات إضافية',
    'notes',
    'note',
    'remarks',
    'comments',
    'details',
  ],
  customDurationMinutes: [
    'مدة خاصة',
    'مدة المعاينة',
    'زمن المعاينة الفردي',
    'الدقائق',
    'duration',
    'minutes',
    'custom_duration',
    'slot_minutes',
  ],
};

function normalizeHeaderToken(header: string): string {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[_\-./\\()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function autoDetectInterviewColumns(
  headers: string[]
): Record<InterviewCanonicalField, string> {
  const result: Record<InterviewCanonicalField, string> = {
    candidateName: '',
    phone: '',
    email: '',
    jobTitle: '',
    department: '',
    nationality: '',
    nationalId: '',
    location: '',
    interviewer: '',
    notes: '',
    customDurationMinutes: '',
  };

  const usedHeaders = new Set<string>();
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: normalizeHeaderToken(h),
  }));

  const fieldsOrder: InterviewCanonicalField[] = [
    'candidateName',
    'phone',
    'email',
    'jobTitle',
    'department',
    'nationality',
    'nationalId',
    'location',
    'interviewer',
    'customDurationMinutes',
    'notes',
  ];

  // Pass 1: exact normalized match
  for (const field of fieldsOrder) {
    const synonyms = FIELD_HEADER_SYNONYMS[field].map(normalizeHeaderToken);
    const exactHit = normalizedHeaders.find(
      (h) => !usedHeaders.has(h.raw) && synonyms.includes(h.norm)
    );
    if (exactHit) {
      result[field] = exactHit.raw;
      usedHeaders.add(exactHit.raw);
    }
  }

  // Pass 2: substring match
  for (const field of fieldsOrder) {
    if (result[field]) continue;
    const synonyms = FIELD_HEADER_SYNONYMS[field].map(normalizeHeaderToken);
    const partialHit = normalizedHeaders.find(
      (h) =>
        !usedHeaders.has(h.raw) &&
        h.norm.length >= 2 &&
        synonyms.some((syn) => syn.length >= 3 && (h.norm.includes(syn) || syn.includes(h.norm)))
    );
    if (partialHit) {
      result[field] = partialHit.raw;
      usedHeaders.add(partialHit.raw);
    }
  }

  // Fallback for candidateName if still empty: pick first unused column
  if (!result.candidateName && headers.length > 0) {
    const firstUnused = headers.find((h) => !usedHeaders.has(h));
    if (firstUnused) {
      result.candidateName = firstUnused;
    }
  }

  return result;
}

function parseWorksheetMatrixToPreview(
  fileName: string,
  sheetName: string,
  sheetIndex: number,
  matrix: unknown[][]
): DetectedWorkbookSheetPreview {
  let headerRowIdx = 0;
  for (let r = 0; r < Math.min(matrix.length, 10); r += 1) {
    const rowCells = Array.isArray(matrix[r]) ? matrix[r] : [];
    const nonEmptyCount = rowCells.filter((c) => String(c ?? '').trim() !== '').length;
    if (nonEmptyCount >= 2) {
      headerRowIdx = r;
      break;
    }
  }

  const rawHeaderRow = Array.isArray(matrix[headerRowIdx]) ? matrix[headerRowIdx] : [];
  const headers = rawHeaderRow.map((cell, idx) => {
    const text = String(cell ?? '').trim();
    return text || `عمود_${idx + 1}`;
  });

  const rawRows: Record<string, unknown>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r += 1) {
    const cells = Array.isArray(matrix[r]) ? matrix[r] : [];
    const hasAnyValue = cells.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, cIdx) => {
      obj[h] = cells[cIdx] ?? '';
    });
    rawRows.push(obj);
  }

  return {
    fileName,
    sheetName,
    sheetIndex,
    rowCount: rawRows.length,
    headers,
    rawRows,
    columnMapping: autoDetectInterviewColumns(headers),
  };
}

/**
 * Parses ALL worksheets inside an uploaded Excel (.xlsx/.xls), CSV, or JSON file
 * so HR can import multiple sheets at once or pick specific sheets.
 */
export async function parseInterviewWorkbookAllSheets(
  file: File
): Promise<DetectedWorkbookSheetPreview[]> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();

  if (ext === 'json') {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const arr: Record<string, unknown>[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.data)
        ? parsed.data
        : [];
    const headers = arr.length > 0 ? Object.keys(arr[0]) : [];
    return [
      {
        fileName: file.name,
        sheetName: file.name,
        sheetIndex: 0,
        rowCount: arr.length,
        headers,
        rawRows: arr,
        columnMapping: autoDetectInterviewColumns(headers),
      },
    ];
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const results: DetectedWorkbookSheetPreview[] = [];

  workbook.SheetNames.forEach((sheetName, idx) => {
    const ws = workbook.Sheets[sheetName];
    if (!ws) return;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    const parsedSheet = parseWorksheetMatrixToPreview(file.name, sheetName, idx, matrix);
    if (parsedSheet.rowCount > 0) {
      results.push(parsedSheet);
    }
  });

  if (results.length === 0 && workbook.SheetNames[0]) {
    const first = workbook.SheetNames[0];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[first], {
      header: 1,
      defval: '',
    });
    results.push(parseWorksheetMatrixToPreview(file.name, first, 0, matrix));
  }

  return results;
}

export async function parseInterviewSpreadsheetFile(file: File): Promise<DetectedSheetPreview> {
  const sheets = await parseInterviewWorkbookAllSheets(file);
  if (sheets.length === 0) {
    return {
      fileName: file.name,
      headers: [],
      rawRows: [],
      columnMapping: autoDetectInterviewColumns([]),
    };
  }
  return sheets[0];
}

export function parsePastedTabularText(pastedText: string): DetectedSheetPreview {
  const lines = String(pastedText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      fileName: 'بيانات_ملصقة.tsv',
      headers: [],
      rawRows: [],
      columnMapping: autoDetectInterviewColumns([]),
    };
  }

  const delimiter = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const splitLine = (line: string) =>
    line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));

  const firstCells = splitLine(lines[0]);
  const probeMapping = autoDetectInterviewColumns(firstCells);
  const looksLikeHeader =
    lines.length > 1 &&
    (Boolean(probeMapping.phone) ||
      Boolean(probeMapping.email) ||
      Boolean(probeMapping.jobTitle) ||
      firstCells.some((c) => /اسم|مرشح|جوال|بريد|وظيف|name|phone|email/i.test(c)));

  const headers = looksLikeHeader
    ? firstCells.map((c, idx) => c || `عمود_${idx + 1}`)
    : firstCells.map((_, idx) => {
        if (idx === 0) return 'اسم المرشح';
        if (idx === 1) return 'رقم الجوال';
        if (idx === 2) return 'البريد الإلكتروني';
        if (idx === 3) return 'المسمى الوظيفي';
        if (idx === 4) return 'مقر المعاينة';
        return `عمود_${idx + 1}`;
      });

  const startIdx = looksLikeHeader ? 1 : 0;
  const rawRows: Record<string, unknown>[] = [];
  for (let i = startIdx; i < lines.length; i += 1) {
    const cells = splitLine(lines[i]);
    if (!cells.some(Boolean)) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = cells[idx] ?? '';
    });
    rawRows.push(obj);
  }

  return {
    fileName: 'جدول_ملصق_مباشر',
    headers,
    rawRows,
    columnMapping: autoDetectInterviewColumns(headers),
  };
}

export function buildCandidatesFromSheetPreview(
  preview: DetectedSheetPreview,
  config: HrInterviewScheduleConfig,
  customMapping?: Partial<Record<InterviewCanonicalField, string>>,
  sourceLabelOverride?: string
): HrInterviewCandidateRow[] {
  const mapping: Record<InterviewCanonicalField, string> = {
    ...preview.columnMapping,
    ...(customMapping || {}),
  };
  const effectiveSourceSheet =
    sourceLabelOverride ||
    (preview.sheetName && preview.sheetName !== preview.fileName
      ? `${preview.fileName} (${preview.sheetName})`
      : preview.fileName);

  const readField = (row: Record<string, unknown>, field: InterviewCanonicalField): string => {
    const col = mapping[field];
    if (!col) return '';
    const val = row[col];
    if (val === undefined || val === null) return '';
    return String(val).trim();
  };

  const candidates: HrInterviewCandidateRow[] = [];

  preview.rawRows.forEach((row, idx) => {
    const name = readField(row, 'candidateName');
    const phone = normalizeDigitsToAscii(readField(row, 'phone'));
    const email = readField(row, 'email');
    const jobTitle = readField(row, 'jobTitle') || 'مرشح للمعاينة الوظيفية';
    const department = readField(row, 'department') || 'الموارد البشرية';
    const nationality = readField(row, 'nationality');
    const nationalId = normalizeDigitsToAscii(readField(row, 'nationalId'));
    const location = readField(row, 'location') || config.defaultLocation;
    const interviewer = readField(row, 'interviewer') || config.defaultInterviewer;
    const notes = readField(row, 'notes');
    const customDurRaw = Number(normalizeDigitsToAscii(readField(row, 'customDurationMinutes')));
    const customDurationMinutes =
      Number.isFinite(customDurRaw) && customDurRaw > 0 ? Math.round(customDurRaw) : undefined;

    if (!name && !phone && !email) {
      return;
    }

    candidates.push({
      id: `INTV-${Date.now()}-${idx + 1}-${cryptoRandomInt(100, 999)}`,
      orderIndex: candidates.length + 1,
      candidateName: name || `مرشح #${candidates.length + 1}`,
      phone,
      email,
      jobTitle,
      department,
      nationality,
      nationalId,
      location,
      interviewer,
      sourceSheetName: effectiveSourceSheet,
      notes,
      included: true,
      qualificationStatus: 'pending',
      customDurationMinutes,
      slotDurationMinutes: 15,
      startTime24: config.sessionStartTime,
      endTime24: config.sessionStartTime,
      startTimeAr: formatTime24ToArabic12(config.sessionStartTime),
      endTimeAr: formatTime24ToArabic12(config.sessionStartTime),
      exactArrivalTime24: config.sessionStartTime,
      exactArrivalTimeAr: formatTime24ToArabic12(config.sessionStartTime),
      exactArrivalTimeEn: formatTime24ToEnglish12(config.sessionStartTime),
      whatsappStatus: 'idle',
      emailStatus: 'idle',
    });
  });

  return scheduleInterviewsByTotalDuration(candidates, config).candidates;
}

/**
 * Appends/merges an incoming list of candidates into an existing candidate list,
 * optionally deduplicating by normalized WhatsApp phone or email and enriching missing fields.
 */
export function mergeCandidateListsDeduplicated(
  existingRows: HrInterviewCandidateRow[],
  incomingRows: HrInterviewCandidateRow[],
  deduplicate = true
): {
  merged: HrInterviewCandidateRow[];
  addedCount: number;
  updatedDuplicatesCount: number;
} {
  if (!deduplicate) {
    const mergedAll = [...existingRows, ...incomingRows].map((r, idx) => ({
      ...r,
      orderIndex: idx + 1,
    }));
    return {
      merged: mergedAll,
      addedCount: incomingRows.length,
      updatedDuplicatesCount: 0,
    };
  }

  const out = existingRows.map((r) => ({ ...r }));
  let addedCount = 0;
  let updatedDuplicatesCount = 0;

  for (const inc of incomingRows) {
    const incPhone = normalizePhoneForWhatsApp(inc.phone);
    const incEmail = String(inc.email || '').trim().toLowerCase();
    const incName = String(inc.candidateName || '').trim().toLowerCase();

    const dupIdx = out.findIndex((ex) => {
      const exPhone = normalizePhoneForWhatsApp(ex.phone);
      if (incPhone && exPhone && incPhone === exPhone) return true;
      const exEmail = String(ex.email || '').trim().toLowerCase();
      if (incEmail && exEmail && incEmail.includes('@') && !incEmail.startsWith('email@') && incEmail === exEmail) {
        return true;
      }
      if (!incPhone && !incEmail && incName && String(ex.candidateName || '').trim().toLowerCase() === incName) {
        return true;
      }
      return false;
    });

    if (dupIdx >= 0) {
      const existing = out[dupIdx];
      out[dupIdx] = {
        ...existing,
        phone: existing.phone || inc.phone,
        email: existing.email || inc.email,
        nationality: existing.nationality || inc.nationality,
        nationalId: existing.nationalId || inc.nationalId,
        jobTitle:
          existing.jobTitle === 'مرشح للمعاينة الوظيفية' && inc.jobTitle
            ? inc.jobTitle
            : existing.jobTitle,
        notes: [existing.notes, inc.notes].filter(Boolean).join(' • '),
      };
      updatedDuplicatesCount += 1;
    } else {
      out.push({ ...inc, orderIndex: out.length + 1 });
      addedCount += 1;
    }
  }

  return {
    merged: out.map((r, idx) => ({ ...r, orderIndex: idx + 1 })),
    addedCount,
    updatedDuplicatesCount,
  };
}

// ─── Core Time Allocation Engine Based on Total Duration ─────────────────────

export function scheduleInterviewsByTotalDuration(
  rows: HrInterviewCandidateRow[],
  config: HrInterviewScheduleConfig
): ScheduleComputationSummary {
  const startBaseMins = parseTime24ToMinutes(config.sessionStartTime);
  const totalConfiguredMins = Math.max(1, Math.round(Number(config.totalDurationMinutes) || 60));
  const bufferMins = Math.max(0, Math.round(Number(config.bufferMinutesBetween) || 0));
  const arrivalLeadMins = Math.max(0, Math.round(Number(config.arrivalLeadMinutes) || 0));

  const includedIndices: number[] = [];
  let qualifiedCount = 0;
  let waitlistCount = 0;
  let rejectedCount = 0;
  let pendingEvaluationCount = 0;

  rows.forEach((r, idx) => {
    if (r.included !== false) {
      includedIndices.push(idx);
      const qStatus = r.qualificationStatus || 'pending';
      if (qStatus === 'qualified') qualifiedCount += 1;
      else if (qStatus === 'waitlist') waitlistCount += 1;
      else if (qStatus === 'rejected') rejectedCount += 1;
      else pendingEvaluationCount += 1;
    }
  });

  const N = includedIndices.length;
  if (N === 0) {
    const end24 = formatMinutesToTime24(startBaseMins + totalConfiguredMins);
    return {
      candidates: rows.map((r, i) => ({
        ...r,
        orderIndex: i + 1,
        qualificationStatus: r.qualificationStatus || 'pending',
      })),
      includedCount: 0,
      qualifiedCount: 0,
      waitlistCount: 0,
      rejectedCount: 0,
      pendingEvaluationCount: 0,
      totalDurationMinutes: totalConfiguredMins,
      totalBreakMinutes: 0,
      netInterviewMinutes: 0,
      averageSlotMinutes: 0,
      sessionStart24: formatMinutesToTime24(startBaseMins),
      sessionEnd24: end24,
      sessionStartAr: formatTime24ToArabic12(formatMinutesToTime24(startBaseMins)),
      sessionEndAr: formatTime24ToArabic12(end24),
      hasDurationOverflowWarning: false,
    };
  }

  const totalBreakMinutes = N > 1 ? (N - 1) * bufferMins : 0;

  let lockedMinutesSum = 0;
  let autoCount = 0;
  for (const rowIdx of includedIndices) {
    const customDur = rows[rowIdx].customDurationMinutes;
    if (typeof customDur === 'number' && customDur > 0) {
      lockedMinutesSum += Math.round(customDur);
    } else {
      autoCount += 1;
    }
  }

  const minRequiredForAuto = autoCount;
  const minimumFeasibleTotal = totalBreakMinutes + lockedMinutesSum + minRequiredForAuto;
  const hasDurationOverflowWarning = minimumFeasibleTotal > totalConfiguredMins;

  const availableForAuto = Math.max(
    minRequiredForAuto,
    totalConfiguredMins - totalBreakMinutes - lockedMinutesSum
  );

  const assignedDurations = new Map<number, number>();
  let autoSeen = 0;
  for (const rowIdx of includedIndices) {
    const customDur = rows[rowIdx].customDurationMinutes;
    if (typeof customDur === 'number' && customDur > 0) {
      assignedDurations.set(rowIdx, Math.round(customDur));
    } else {
      const prevCumulative = Math.round((autoSeen * availableForAuto) / Math.max(1, autoCount));
      const nextCumulative = Math.round(
        ((autoSeen + 1) * availableForAuto) / Math.max(1, autoCount)
      );
      const slotMins = Math.max(1, nextCumulative - prevCumulative);
      assignedDurations.set(rowIdx, slotMins);
      autoSeen += 1;
    }
  }

  let cursorMins = startBaseMins;
  let activeOrder = 0;
  let netInterviewMinutes = 0;

  const updatedCandidates = rows.map((row, idx) => {
    const effectiveLocation = row.location?.trim() || config.defaultLocation;
    const effectiveInterviewer = row.interviewer?.trim() || config.defaultInterviewer;
    const qualificationStatus = row.qualificationStatus || 'pending';

    if (row.included === false) {
      return {
        ...row,
        orderIndex: idx + 1,
        location: effectiveLocation,
        interviewer: effectiveInterviewer,
        qualificationStatus,
      };
    }

    const slotDuration = assignedDurations.get(idx) ?? 15;
    const slotStartMins = cursorMins;
    const slotEndMins = slotStartMins + slotDuration;
    const arrivalMins = slotStartMins - arrivalLeadMins;

    cursorMins = slotEndMins + (activeOrder < N - 1 ? bufferMins : 0);
    activeOrder += 1;
    netInterviewMinutes += slotDuration;

    const startTime24 = formatMinutesToTime24(slotStartMins);
    const endTime24 = formatMinutesToTime24(slotEndMins);
    const exactArrivalTime24 = formatMinutesToTime24(arrivalMins);

    return {
      ...row,
      orderIndex: activeOrder,
      location: effectiveLocation,
      interviewer: effectiveInterviewer,
      qualificationStatus,
      slotDurationMinutes: slotDuration,
      startTime24,
      endTime24,
      startTimeAr: formatTime24ToArabic12(startTime24),
      endTimeAr: formatTime24ToArabic12(endTime24),
      exactArrivalTime24,
      exactArrivalTimeAr: formatTime24ToArabic12(exactArrivalTime24),
      exactArrivalTimeEn: formatTime24ToEnglish12(exactArrivalTime24),
    };
  });

  const actualTotalSpan = netInterviewMinutes + totalBreakMinutes;
  const sessionStart24 = formatMinutesToTime24(startBaseMins);
  const sessionEnd24 = formatMinutesToTime24(startBaseMins + actualTotalSpan);
  const averageSlotMinutes = Number((netInterviewMinutes / N).toFixed(1));

  return {
    candidates: updatedCandidates,
    includedCount: N,
    qualifiedCount,
    waitlistCount,
    rejectedCount,
    pendingEvaluationCount,
    totalDurationMinutes: actualTotalSpan,
    totalBreakMinutes,
    netInterviewMinutes,
    averageSlotMinutes,
    sessionStart24,
    sessionEnd24,
    sessionStartAr: formatTime24ToArabic12(sessionStart24),
    sessionEndAr: formatTime24ToArabic12(sessionEnd24),
    hasDurationOverflowWarning,
    overflowWarningAr: hasDurationOverflowWarning
      ? `مجموع الفواصل والمدد المخصصة (${minimumFeasibleTotal} دقيقة) يتجاوز الإجمالي المدخل (${totalConfiguredMins} دقيقة)؛ تم ضبط الحد الأدنى الآمن تلقائياً.`
      : undefined,
  };
}

// ─── Template Interpolation & Dispatchers ────────────────────────────────────

export function resolveEffectiveMessageCompanyNames(
  candidate: Pick<HrInterviewCandidateRow, 'companyNameOverride'> | null | undefined,
  config: Pick<HrInterviewScheduleConfig, 'senderCompanyNameAr' | 'senderCompanyNameEn'>,
  fallbackCompanyAr = 'مجموعة خالد السليم',
  fallbackCompanyEn = 'Khalid Al-Sulaim Group'
): { companyAr: string; companyEn: string } {
  const companyAr =
    candidate?.companyNameOverride?.trim() ||
    config.senderCompanyNameAr?.trim() ||
    fallbackCompanyAr ||
    'مجموعة خالد السليم';

  const matchedPreset = COMPANY_MESSAGE_NAME_PRESETS.find(
    (p) => p.nameAr === companyAr || p.shortLabel === companyAr
  );

  const companyEn =
    config.senderCompanyNameEn?.trim() ||
    matchedPreset?.nameEn ||
    fallbackCompanyEn ||
    companyAr;

  return { companyAr, companyEn };
}

export function interpolateInterviewTemplate(
  template: string,
  candidate: HrInterviewCandidateRow,
  config: HrInterviewScheduleConfig,
  companyNameAr = 'مجموعة خالد السليم',
  companyNameEn = 'Khalid Al-Sulaim Group',
  stageMeta?: { stageNameAr?: string; stageNumber?: number }
): string {
  const stageNumber = stageMeta?.stageNumber || 1;
  const stageNameAr = stageMeta?.stageNameAr || getSuggestedStageNameAr(stageNumber);
  const { companyAr: effectiveCompanyAr, companyEn: effectiveCompanyEn } =
    resolveEffectiveMessageCompanyNames(candidate, config, companyNameAr, companyNameEn);

  const vars: Record<string, string> = {
    name: candidate.candidateName || 'المرشح الكريم',
    job_title: candidate.jobTitle || 'الشاغر الوظيفي',
    department: candidate.department || 'الموارد البشرية',
    national_id: candidate.nationalId || '—',
    stage_name: stageNameAr,
    stage_number: String(stageNumber),
    date: config.interviewDate,
    date_ar: formatDateWithArabicDay(config.interviewDate),
    arrival_time: candidate.exactArrivalTimeAr,
    arrival_time_24: candidate.exactArrivalTime24,
    arrival_time_en: candidate.exactArrivalTimeEn,
    start_time: candidate.startTimeAr,
    start_time_24: candidate.startTime24,
    start_time_en: formatTime24ToEnglish12(candidate.startTime24),
    end_time: candidate.endTimeAr,
    end_time_24: candidate.endTime24,
    end_time_en: formatTime24ToEnglish12(candidate.endTime24),
    duration: String(candidate.slotDurationMinutes),
    location: candidate.location || config.defaultLocation,
    interviewer: candidate.interviewer || config.defaultInterviewer,
    company: effectiveCompanyAr,
    company_en: effectiveCompanyEn,
    notes: candidate.notes || '',
  };

  return String(template || '').replace(/\{([a-z0-9_]+)\}/gi, (full, key: string) => {
    const k = key.toLowerCase();
    return k in vars ? vars[k] : full;
  });
}

// ─── Language & Nationality Resolution (Bilingual / By Nationality / AR / EN) ─

const ARAB_NATIONALITY_KEYWORDS = [
  'سعودي', 'سعوديه', 'السعودي', 'السعوديه', 'saudi', 'ksa',
  'مصري', 'مصريه', 'مصر', 'egypt', 'egyptian',
  'سوداني', 'سودانيه', 'السودان', 'سودان', 'sudan', 'sudanese',
  'اردني', 'اردنيه', 'الاردن', 'اردن', 'jordan', 'jordanian',
  'يمني', 'يمنيه', 'اليمن', 'يمن', 'yemen', 'yemeni',
  'سوري', 'سوريه', 'سوريا', 'syria', 'syrian',
  'لبناني', 'لبنانيه', 'لبنان', 'lebanon', 'lebanese',
  'فلسطيني', 'فلسطينيه', 'فلسطين', 'palestine', 'palestinian',
  'كويتي', 'كويتيه', 'الكويت', 'kuwait', 'kuwaiti',
  'اماراتي', 'اماراتيه', 'الامارات', 'emirati', 'uae',
  'بحريني', 'بحرينيه', 'البحرين', 'bahrain', 'bahraini',
  'قطري', 'قطريه', 'قطر', 'qatar', 'qatari',
  'عماني', 'عمانيه', 'عمان', 'oman', 'omani',
  'عراقي', 'عراقيه', 'العراق', 'عراق', 'iraq', 'iraqi',
  'مغربي', 'مغربيه', 'المغرب', 'morocco', 'moroccan',
  'تونسي', 'تونسيه', 'تونس', 'tunisia', 'tunisian',
  'جزائري', 'جزائريه', 'الجزائر', 'algeria', 'algerian',
  'ليبي', 'ليبيه', 'ليبيا', 'libya', 'libyan',
  'موريتاني', 'موريتانيا', 'mauritania',
  'صومالي', 'الصومال', 'somalia',
  'جيبوتي', 'djibouti',
  'عربي', 'عربيه', 'arab',
];

export function isArabicNationality(nationality?: string, candidateName?: string): boolean {
  const normNat = normalizeHeaderToken(nationality || '');
  if (normNat) {
    return ARAB_NATIONALITY_KEYWORDS.some((kw) => normNat.includes(kw));
  }
  const cleanName = String(candidateName || '').trim();
  if (cleanName && /[\u0600-\u06FF]/.test(cleanName)) {
    return true;
  }
  return false;
}

export function resolveCandidateMessageLanguage(
  candidate: Pick<HrInterviewCandidateRow, 'nationality' | 'candidateName'> | null | undefined,
  config: Pick<HrInterviewScheduleConfig, 'messageLanguageMode'>
): 'bilingual' | 'ar' | 'en' {
  const mode = config.messageLanguageMode || 'bilingual';
  if (mode === 'ar') return 'ar';
  if (mode === 'en') return 'en';
  if (mode === 'by_nationality') {
    const hasNat = Boolean(candidate?.nationality && candidate.nationality.trim());
    if (hasNat) {
      return isArabicNationality(candidate?.nationality, candidate?.candidateName) ? 'ar' : 'en';
    }
    const cleanName = String(candidate?.candidateName || '').trim();
    if (cleanName && /[\u0600-\u06FF]/.test(cleanName)) return 'ar';
    if (cleanName && /[A-Za-z]/.test(cleanName)) return 'en';
    return 'bilingual';
  }
  return 'bilingual';
}

export function getCandidateLanguageBadgeLabelAr(lang: 'bilingual' | 'ar' | 'en'): string {
  if (lang === 'ar') return 'عربي';
  if (lang === 'en') return 'English';
  return 'عربي + EN';
}

export function buildInterviewWhatsAppLink(
  candidate: HrInterviewCandidateRow,
  config: HrInterviewScheduleConfig,
  companyNameAr = 'مجموعة خالد السليم',
  stageMeta?: { stageNameAr?: string; stageNumber?: number }
): { waUrl: string; normalizedPhone: string; messageText: string; effectiveLanguage: 'bilingual' | 'ar' | 'en' } {
  const normalizedPhone = normalizePhoneForWhatsApp(candidate.phone);
  const effectiveLanguage = resolveCandidateMessageLanguage(candidate, config);
  const isNextStage = (stageMeta?.stageNumber || 1) > 1;
  const arTemplate =
    config.whatsappTemplate ||
    (isNextStage ? DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE : DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE);
  const enTemplate =
    config.whatsappTemplateEn ||
    (isNextStage ? DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE_EN : DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE_EN);

  const arText = interpolateInterviewTemplate(
    arTemplate,
    candidate,
    config,
    companyNameAr,
    'Khalid Al-Sulaim Group',
    stageMeta
  );
  const enText = interpolateInterviewTemplate(
    enTemplate,
    candidate,
    config,
    companyNameAr,
    'Khalid Al-Sulaim Group',
    stageMeta
  );

  const messageText =
    effectiveLanguage === 'ar'
      ? arText
      : effectiveLanguage === 'en'
        ? enText
        : `${arText}\n\n━━━━━━━━━━━━━━\n\n${enText}`;

  const encoded = encodeURIComponent(messageText);
  const waUrl = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;

  return { waUrl, normalizedPhone, messageText, effectiveLanguage };
}

export async function dispatchCandidateWhatsAppInvite(params: {
  candidate: HrInterviewCandidateRow;
  config: HrInterviewScheduleConfig;
  companyId: string;
  companyNameAr: string;
  stageNameAr?: string;
  stageNumber?: number;
  openWaWindow?: boolean;
}): Promise<{
  ok: boolean;
  mode: 'cloud_api' | 'wa_web';
  waUrl: string;
  normalizedPhone: string;
  messageText: string;
  errorAr?: string;
}> {
  const {
    candidate,
    config,
    companyId,
    companyNameAr,
    stageNameAr,
    stageNumber,
    openWaWindow = true,
  } = params;
  const effectiveStageLabel = stageNameAr || getSuggestedStageNameAr(stageNumber || 1);

  const { waUrl, normalizedPhone, messageText } = buildInterviewWhatsAppLink(
    candidate,
    config,
    companyNameAr,
    { stageNameAr: effectiveStageLabel, stageNumber }
  );

  if (!normalizedPhone) {
    return {
      ok: false,
      mode: 'wa_web',
      waUrl,
      normalizedPhone: '',
      messageText,
      errorAr: `لا يوجد رقم جوال صالح للمرشح (${candidate.candidateName}).`,
    };
  }

  let cloudDelivered = false;
  if (typeof fetch === 'function') {
    try {
      const resp = await fetch('/api/voice-agent/whatsapp/send-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId: companyId || 'SAF',
          phone: normalizedPhone,
          messageText,
        }),
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => ({}));
        cloudDelivered = Boolean(data?.ok);
      }
    } catch {
      cloudDelivered = false;
    }
  }

  if (!cloudDelivered && openWaWindow && typeof window !== 'undefined') {
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }

  const nowIso = new Date().toISOString();
  await realErpDataStore.addRecord('sent_messages', {
    id: `MSG-INTV-WA-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    company_id: companyId || 'SAF',
    recipient: `${candidate.candidateName} (+${normalizedPhone})`,
    recipient_name: candidate.candidateName,
    recipient_contact: `+${normalizedPhone}`,
    phone: `+${normalizedPhone}`,
    channel: cloudDelivered ? 'واتساب الرسمي (Cloud API)' : 'واتساب المؤسسي (إشعار قدوم معاينة)',
    template: `${effectiveStageLabel} — قدوم ${candidate.exactArrivalTimeAr}`,
    subject: `${effectiveStageLabel} • زمن القدوم (${candidate.exactArrivalTimeAr})`,
    content: messageText,
    module: `الموارد البشرية — ${effectiveStageLabel}`,
    status: cloudDelivered ? 'تم التسليم' : 'تم الفتح والإرسال عبر واتساب',
    cost_sar: 0,
    sent_at: nowIso.replace('T', ' ').slice(0, 16),
    created_at: nowIso,
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('erp-data-updated'));
  }

  return {
    ok: true,
    mode: cloudDelivered ? 'cloud_api' : 'wa_web',
    waUrl,
    normalizedPhone,
    messageText,
  };
}

export async function dispatchCandidateEmailInvite(params: {
  candidate: HrInterviewCandidateRow;
  config: HrInterviewScheduleConfig;
  companyId: string;
  companyNameAr: string;
  stageNameAr?: string;
  stageNumber?: number;
  openFallbackIfUnconfigured?: boolean;
}): Promise<{
  ok: boolean;
  deliveredDirect: boolean;
  openedFallback: boolean;
  referenceNo?: string;
  errorAr?: string;
}> {
  const {
    candidate,
    config,
    companyId,
    companyNameAr,
    stageNameAr,
    stageNumber,
    openFallbackIfUnconfigured = true,
  } = params;

  const cleanEmail = String(candidate.email || '').trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      deliveredDirect: false,
      openedFallback: false,
      errorAr: `لا يوجد بريد إلكتروني صالح للمرشح (${candidate.candidateName}).`,
    };
  }

  const stageMeta = {
    stageNameAr: stageNameAr || getSuggestedStageNameAr(stageNumber || 1),
    stageNumber: stageNumber || 1,
  };
  const { companyAr: effectiveCompanyAr, companyEn: effectiveCompanyEn } =
    resolveEffectiveMessageCompanyNames(
      candidate,
      config,
      companyNameAr,
      'Khalid Al-Sulaim Trading Group'
    );

  const subjectAr = interpolateInterviewTemplate(
    config.emailSubjectTemplate || DEFAULT_EMAIL_SUBJECT_TEMPLATE,
    candidate,
    config,
    effectiveCompanyAr,
    effectiveCompanyEn,
    stageMeta
  );
  const bodyAr = interpolateInterviewTemplate(
    config.emailBodyArTemplate || DEFAULT_EMAIL_BODY_AR_TEMPLATE,
    candidate,
    config,
    effectiveCompanyAr,
    effectiveCompanyEn,
    stageMeta
  );
  const bodyEn = interpolateInterviewTemplate(
    config.emailBodyEnTemplate || DEFAULT_EMAIL_BODY_EN_TEMPLATE,
    candidate,
    config,
    effectiveCompanyAr,
    effectiveCompanyEn,
    stageMeta
  );

  const effectiveLanguage = resolveCandidateMessageLanguage(candidate, config);
  const resolvedSubjectAr = subjectAr.includes(effectiveCompanyAr)
    ? subjectAr
    : `${effectiveCompanyAr} — ${subjectAr}`;
  const resolvedSubjectEn = `${effectiveCompanyEn} — Stage ${stageMeta.stageNumber} Interview (${candidate.exactArrivalTimeEn})`;

  const composed = composeReemHrOfficialEmail({
    templateId: 'CUSTOM_OFFICIAL_CORRESPONDENCE',
    recipientEmails: [cleanEmail],
    ccEmails: [...REEM_HR_SIGNATORY.defaultCc],
    recipientNameAr: candidate.candidateName,
    recipientNameEn: candidate.candidateName,
    customSubjectAr: effectiveLanguage === 'en' ? resolvedSubjectEn : resolvedSubjectAr,
    customSubjectEn: effectiveLanguage === 'ar' ? resolvedSubjectAr : resolvedSubjectEn,
    customBodyAr: effectiveLanguage === 'en' ? '' : bodyAr,
    customBodyEn: effectiveLanguage === 'ar' ? '' : bodyEn,
    includeReemSignature: true,
  });

  const referenceNo = `KAS-INTV-S${stageMeta.stageNumber}-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const dispatchResult = await dispatchComposedHrEmailDirect({
    composed,
    companyId: companyId || 'SAF',
    categoryAr: `الموارد البشرية — ${stageMeta.stageNameAr}`,
    templateTitleAr: subjectAr,
    recipientNameAr: candidate.candidateName,
    recipientNameEn: candidate.candidateName,
    customBodyAr: bodyAr,
    customBodyEn: bodyEn,
    referenceNo,
    moduleName: `الموارد البشرية — ${stageMeta.stageNameAr}`,
    openOutlookWebFallbackIfUnconfigured: openFallbackIfUnconfigured,
  });

  return {
    ok: dispatchResult.ok || dispatchResult.openedInOutlookWeb,
    deliveredDirect: dispatchResult.ok,
    openedFallback: Boolean(dispatchResult.openedInOutlookWeb),
    referenceNo: dispatchResult.referenceNo || referenceNo,
    errorAr:
      dispatchResult.ok || dispatchResult.openedInOutlookWeb ? undefined : dispatchResult.errorAr,
  };
}

// ─── Excel Template Download & Multi-Stage Scheduled Sheet Export ─────────────

export function downloadInterviewUploadTemplateXlsx(entityCode = 'SAF'): Uint8Array {
  const headers = [
    'اسم المرشح',
    'رقم الجوال',
    'البريد الإلكتروني',
    'الجنسية',
    'المسمى الوظيفي',
    'القسم',
    'رقم الهوية / الإقامة',
    'مقر المعاينة',
    'لجنة المعاينة',
    'مدة خاصة (اختياري بالدقائق)',
    'ملاحظات',
  ];

  const sampleRows = [
    [
      'عبدالله محمد القحطاني',
      '0551234567',
      'abdullah.candidate@example.com',
      'سعودي',
      'أخصائي موارد بشرية',
      'الموارد البشرية',
      '1098765432',
      'المقر الرئيسي — الرياض (قاعة الاجتماعات 1)',
      'لجنة الموارد البشرية',
      '',
      'خبرة 4 سنوات في نظام العمل السعودي',
    ],
    [
      'Maria Santos',
      '0509876543',
      'maria.candidate@example.com',
      'الفلبين',
      'Operations Coordinator',
      'Operations',
      '2087654321',
      'المقر الرئيسي — الرياض (قاعة الاجتماعات 1)',
      'لجنة الموارد البشرية',
      '',
      'Bilingual candidate sample',
    ],
    [
      'فيصل خالد الدوسري',
      '0543219876',
      'faisal.candidate@example.com',
      'سعودي',
      'مشرف عمليات وتشغيل',
      'التشغيل والاستقدام',
      '1076543210',
      'المقر الرئيسي — الرياض (قاعة الاجتماعات 1)',
      'لجنة الموارد البشرية',
      '',
      '',
    ],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(18, h.length + 6) }));
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'جدول المعاينات');

  return downloadThemedXlsxWorkbook(wb, 'قالب_رفع_جدول_المعاينات_HR.xlsx', {
    uiTheme: 'monochrome',
    entityCode,
  });
}

function buildStageWorksheet(
  candidates: HrInterviewCandidateRow[],
  config: HrInterviewScheduleConfig,
  stageNameAr: string
): XLSX.WorkSheet {
  const headers = [
    'م',
    'المرحلة',
    'اسم المرشح',
    'المسمى الوظيفي',
    'القسم',
    'رقم الجوال',
    'البريد الإلكتروني',
    'حالة التأهل',
    'درجة التقييم',
    'تاريخ المعاينة',
    'زمن القدوم بالضبط',
    'بداية المعاينة',
    'نهاية المعاينة',
    'مدة المعاينة (دقيقة)',
    'مقر المعاينة',
    'لجنة المعاينة',
    'حالة إشعار الواتساب',
    'حالة إشعار البريد',
    'ملاحظات',
  ];

  const statusLabel = (s: CandidateChannelStatus) => {
    if (s === 'sent') return 'تم الإرسال';
    if (s === 'opened') return 'فُتح للإرسال';
    if (s === 'failed') return 'تعذر الإرسال';
    return 'لم يُرسل بعد';
  };

  const qualLabel = (q?: InterviewQualificationStatus) => {
    if (q === 'qualified') return 'متأهل للمرحلة التالية';
    if (q === 'waitlist') return 'قائمة انتظار (احتياط)';
    if (q === 'rejected') return 'غير متأهل';
    return 'قيد التقييم';
  };

  const rows = candidates
    .filter((c) => c.included !== false)
    .map((c) => [
      c.orderIndex,
      stageNameAr,
      c.candidateName,
      c.jobTitle,
      c.department,
      c.phone,
      c.email,
      qualLabel(c.qualificationStatus),
      c.evaluationScore !== undefined ? `${c.evaluationScore}%` : '—',
      `${config.interviewDate} (${formatDateWithArabicDay(config.interviewDate)})`,
      c.exactArrivalTimeAr,
      c.startTimeAr,
      c.endTimeAr,
      c.slotDurationMinutes,
      c.location,
      c.interviewer,
      statusLabel(c.whatsappStatus),
      statusLabel(c.emailStatus),
      [c.evaluationNotes, c.notes].filter(Boolean).join(' — '),
    ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(16, h.length + 5) }));
  return ws;
}

export function exportScheduledInterviewsXlsx(
  candidates: HrInterviewCandidateRow[],
  config: HrInterviewScheduleConfig,
  companyNameAr: string,
  entityCode = 'SAF',
  stageNameAr = 'مواعيد المعاينات المنسقة'
): Uint8Array {
  const ws = buildStageWorksheet(candidates, config, stageNameAr);
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const safeSheetName = stageNameAr.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'مواعيد المعاينات';
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);

  return downloadThemedXlsxWorkbook(
    wb,
    `جدول_${safeSheetName.replace(/\s+/g, '_')}_${config.interviewDate}_${companyNameAr.slice(0, 16)}.xlsx`,
    {
      uiTheme: 'monochrome',
      entityCode,
    }
  );
}

export function exportAllStagesWorkbookXlsx(
  stages: HrInterviewStage[],
  companyNameAr: string,
  entityCode = 'SAF'
): Uint8Array {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  const usedNames = new Set<string>();
  stages.forEach((st, idx) => {
    const computed = scheduleInterviewsByTotalDuration(st.candidates, st.config).candidates;
    const ws = buildStageWorksheet(computed, st.config, st.stageNameAr);
    let baseName = `${idx + 1}_${st.stageNameAr}`
      .replace(/[\\/?*[\]:]/g, ' ')
      .trim()
      .slice(0, 28);
    if (!baseName) baseName = `المرحلة_${idx + 1}`;
    let uniqueName = baseName;
    let suffix = 2;
    while (usedNames.has(uniqueName)) {
      uniqueName = `${baseName.slice(0, 25)}_${suffix}`;
      suffix += 1;
    }
    usedNames.add(uniqueName);
    XLSX.utils.book_append_sheet(wb, ws, uniqueName);
  });

  const dateTag = stages[0]?.config.interviewDate || new Date().toISOString().slice(0, 10);
  return downloadThemedXlsxWorkbook(
    wb,
    `سجل_جميع_مراحل_المعاينات_والمتأهلين_${dateTag}_${companyNameAr.slice(0, 16)}.xlsx`,
    {
      uiTheme: 'monochrome',
      entityCode,
    }
  );
}

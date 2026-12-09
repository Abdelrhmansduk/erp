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
import {
  decodeTextBytesSmartArabic,
  detectFileMagicKind,
  isCorruptedGibberishText,
  ole2IsEncryptedOfficePackage,
  zipContainsWordDocument,
} from './pdfAndTextCleanExtractor';
import type { CandidateInterviewEvaluation } from './hrInterviewCvAndEvaluationEngine';

export type CandidateChannelStatus = 'idle' | 'sending' | 'sent' | 'opened' | 'failed';

export type InterviewQualificationStatus = 'pending' | 'qualified' | 'waitlist' | 'rejected';

export type CandidateMessageIntent = 'auto' | 'invite' | 'qualified' | 'rejected';

export type ResolvedCandidateMessageKind = 'invite' | 'qualified' | 'rejected';

export type InterviewMessageLanguageMode = 'bilingual' | 'by_nationality' | 'ar' | 'en';

export type InterviewWorkspaceScope = 'hr' | 'executive';

export interface HrInterviewCandidateRow {
  id: string;
  orderIndex: number;
  /** Optional locked order index preserved across recomputations (e.g. when Executive hands off exact numbering to HR) */
  lockedOrderIndex?: number;
  /** Reference to original Executive order number when renumbered 1..N on handoff */
  executiveOriginalOrderIndex?: number;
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
  /** Optional explicit interview date override (YYYY-MM-DD) for custom subset scheduling */
  scheduledDate?: string;
  /** When true, preserves this candidate's custom scheduled start time & duration across stage recomputations */
  customScheduleLocked?: boolean;
  /** Custom start time (HH:MM 24h) used when customScheduleLocked is true */
  customStartTime24?: string;
  /** Optional custom early-arrival lead minutes override when customScheduleLocked is true */
  customArrivalLeadMinutes?: number;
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
  /** Outcome templates for Qualified AND Waitlist candidates (waitlist is always addressed as Qualified) */
  qualifiedWhatsappTemplate?: string;
  qualifiedWhatsappTemplateEn?: string;
  qualifiedEmailSubjectTemplate?: string;
  qualifiedEmailBodyArTemplate?: string;
  qualifiedEmailBodyEnTemplate?: string;
  /** Courteous apology & talent-bank appreciation templates for Rejected/Excluded candidates */
  rejectedWhatsappTemplate?: string;
  rejectedWhatsappTemplateEn?: string;
  rejectedEmailSubjectTemplate?: string;
  rejectedEmailBodyArTemplate?: string;
  rejectedEmailBodyEnTemplate?: string;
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

export type WorkbookSheetRole = 'candidates' | 'questions' | 'summary_ignore';

export interface DetectedSheetPreview {
  fileName: string;
  sheetName?: string;
  headers: string[];
  rawRows: Record<string, unknown>[];
  columnMapping: Record<InterviewCanonicalField, string>;
  sheetRole?: WorkbookSheetRole;
  extractedQuestionsCount?: number;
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
  /** Populated on HR batches received via optional ordered handoff from the Executive Committee */
  handoffSource?: {
    fromWorkspace: 'executive';
    handoffId: string;
    referenceNo: string;
    sentByName: string;
    sentByEmail: string;
    executiveBatchTitle: string;
    executiveStageName: string;
    orderMode: 'keep_original' | 'renumber_1_to_n';
    sentAt: string;
    executiveNotes?: string;
  };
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

// ─── Outcome Templates: Qualified (Also Sent to Waitlist as Qualified!) ──────

export const DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE = [
  'السلام عليكم ورحمة الله وبركاته أ. {name}،',
  'تهديكم إدارة الموارد البشرية في *{company}* أطيب التحيات وخالص التقدير.',
  '',
  'يسعدنا تهنئتكم *بالتأهل بنجاح* في ({stage_name}) لوظيفة ({job_title}).',
  'نثمن حضوركم المميز وما أظهرتموه من كفاءة مهنية عالية خلال المعاينة، ونفيدكم باعتماد *تأهلكم للمرحلة التالية*، وسيتم موافاتكم بتفاصيل الخطوة القادمة قريباً بإذن الله.',
  '',
  'مع خالص تمنياتنا لكم بدوام التوفيق والنجاح.',
].join('\n');

export const DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE_EN = [
  'Congratulations {name}!',
  'Warm greetings from the Human Resources Department at *{company_en}*.',
  '',
  'We are delighted to inform you that you have *successfully qualified* in (*Stage {stage_number}*) for the position of ({job_title}).',
  'We sincerely appreciate your professionalism during the interview, and our team will reach out shortly with the next-step details.',
  '',
  'Wishing you continued success.',
].join('\n');

export const DEFAULT_QUALIFIED_OUTCOME_EMAIL_SUBJECT_TEMPLATE =
  'تهنئة بالتأهل في المعاينة الوظيفية ({job_title}) — {name}';

export const DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_AR_TEMPLATE = [
  'تهديكم إدارة الموارد البشرية في {company} أطيب التحيات، ويسعدنا إبلاغكم وتهنئتكم بالتأهل بنجاح في ({stage_name}) الخاصة بوظيفة ({job_title}).',
  'لقد أثنت اللجنة المختصة على خبراتكم وما قدمتموه من أداء متميز خلال المعاينة، ونود تأكيد اعتماد تأهلكم للمرحلة المتقدمة، على أن يتم التواصل معكم قريباً لاستكمال الإجراءات التالية.',
  'نبارك لكم هذا التأهل ونتمنى لكم دوام التوفيق والسداد.',
].join('\n');

export const DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_EN_TEMPLATE = [
  'Congratulations! The Human Resources Department at {company_en} is pleased to inform you that you have successfully qualified following your evaluation for the position of ({job_title}).',
  'Our selection committee was impressed by your qualifications and interview performance. Our HR team will contact you shortly regarding the upcoming steps.',
  'We congratulate you on qualifying and wish you every success.',
].join('\n');

// ─── Outcome Templates: Courteous & Appreciative Apology (المستبعدون) ────────

export const DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE = [
  'السلام عليكم ورحمة الله وبركاته أ. {name}،',
  'تهديكم إدارة الموارد البشرية في *{company}* أطيب التحيات وفائق الاحترام والتقدير.',
  '',
  'نتقدم لكم بجزيل الشكر والامتنان على وقتكم الثمين واهتمامكم الكريم بالانضمام إلينا ومشاركتكم في معاينة وظيفة ({job_title}).',
  'لقد سرّنا كثيراً التعرف على مسيرتكم المهنية وخبراتكم القيّمة؛ ونود إفادتكم بكل تقدير بأنه قد تم استكمال المفاضلة لهذه المرحلة باختيار مرشحين تتوافق خبراتهم بصورة أدق مع المتطلبات التشغيلية الحالية للشاغر.',
  '',
  'واعتزازاً بكفاءتكم، فقد تم حفظ ملفكم وسيرتكم الذاتية في *بنك الكفاءات المعتمد* لدينا للتواصل معكم بإذن الله فور توفر شواغر مستقبلية تليق بخبراتكم وتطلعاتكم.',
  'نسأل الله لكم دوام التوفيق والتميز والنجاح في مسيرتكم المهنية.',
].join('\n');

export const DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE_EN = [
  'Dear {name},',
  'Warmest greetings and sincere appreciation from the Human Resources Department at *{company_en}*.',
  '',
  'Thank you sincerely for taking the time to interview with us for the position of ({job_title}) and for sharing your valuable experience.',
  'While we were truly impressed by your background, we have decided to move forward at this stage with candidates whose profiles align more closely with the immediate operational needs of this specific role.',
  '',
  'With great respect for your qualifications, we have saved your profile in our *Approved Talent Bank* for priority consideration as suitable future opportunities arise.',
  'We wish you all the very best and continued success in your career journey.',
].join('\n');

export const DEFAULT_REJECTED_APOLOGY_EMAIL_SUBJECT_TEMPLATE =
  'شكر وتقدير على مشاركتكم في معاينة ({job_title}) — {name}';

export const DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_AR_TEMPLATE = [
  'تهديكم إدارة الموارد البشرية في {company} أطيب التحيات وخالص التقدير والاحترام.',
  'نتقدم لكم بوافر الشكر والامتنان على وقتكم الثمين وحضوركم الكريم لإجراء المعاينة الخاصة بوظيفة ({job_title})، ولما لمسناه من مهنية واهتمام بالانضمام إلى فريق عملنا.',
  'وبعد دراسة متأنية لكافة طلبات الترشح، نود إفادتكم بكل لباقة وتقدير بأنه قد وقع الاختيار في هذه المرحلة على مرشحين تتطابق خبراتهم التفصيلية بشكل أقرب مع الاحتياج التشغيلي الآني للوظيفة.',
  'وتقديراً لكفاءتكم وسيرتكم المهنية المميزة، فقد تم إدراج وحفظ بياناتكم رسمياً في بنك الكفاءات المعتمد لدى {company} لترشيحكم في الفرص الوظيفية القادمة التي تتناسب مع مؤهلاتكم.',
  'نشكر لكم مرة أخرى ثقتكم واهتمامكم، مع خالص دعواتنا لكم بدوام التوفيق والنجاح.',
].join('\n');

export const DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_EN_TEMPLATE = [
  'The Human Resources Department at {company_en} extends its sincere gratitude and appreciation for the time and effort you invested in interviewing for the position of ({job_title}).',
  'It was a genuine pleasure learning about your professional accomplishments. After careful consideration, we have proceeded at this stage with candidates whose specific experience most closely matches the current operational requirements of this role.',
  'In recognition of your strong profile, we have retained your CV and credentials in our Approved Talent Bank at {company_en} so we may reach out to you for future openings aligned with your expertise.',
  'Thank you once again for your interest, and we wish you continued excellence and success in all your future endeavors.',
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
    qualifiedWhatsappTemplate: DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE,
    qualifiedWhatsappTemplateEn: DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE_EN,
    qualifiedEmailSubjectTemplate: DEFAULT_QUALIFIED_OUTCOME_EMAIL_SUBJECT_TEMPLATE,
    qualifiedEmailBodyArTemplate: DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_AR_TEMPLATE,
    qualifiedEmailBodyEnTemplate: DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_EN_TEMPLATE,
    rejectedWhatsappTemplate: DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE,
    rejectedWhatsappTemplateEn: DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE_EN,
    rejectedEmailSubjectTemplate: DEFAULT_REJECTED_APOLOGY_EMAIL_SUBJECT_TEMPLATE,
    rejectedEmailBodyArTemplate: DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_AR_TEMPLATE,
    rejectedEmailBodyEnTemplate: DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_EN_TEMPLATE,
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

export function isCleanValidCandidateRow(c: Partial<HrInterviewCandidateRow> | null | undefined): boolean {
  if (!c) return false;
  const name = String(c.candidateName || '').trim();
  const phone = String(c.phone || '').trim();
  const email = String(c.email || '').trim();
  if (!name && !phone && !email) return false;

  // Reject binary/font gibberish rows (e.g. `@ c TX C'BYYYYYYY`, `:QX# E d @PX|Yh`, `J J J J~J } J %`)
  if (name && isCorruptedGibberishText(name) && !phone && (!email || email.startsWith('email@'))) {
    return false;
  }
  if (name && isCorruptedGibberishText(name) && /[@%#?[\]~}|\\^`]{2,}/.test(name)) {
    return false;
  }
  return true;
}

export function normalizeStoredBatchToStages(batch: StoredHrInterviewBatch): {
  stages: HrInterviewStage[];
  activeStageId: string;
} {
  const cleanStageCandidates = (list: HrInterviewCandidateRow[] | undefined) =>
    (list || [])
      .filter((c) => isCleanValidCandidateRow(c))
      .map((c, i) => ({
        ...c,
        orderIndex: i + 1,
        qualificationStatus: c.qualificationStatus || 'pending',
      }));

  if (Array.isArray(batch.stages) && batch.stages.length > 0) {
    const normalizedStages = batch.stages.map((st, idx) => ({
      ...st,
      stageNumber: st.stageNumber || idx + 1,
      stageNameAr: st.stageNameAr || getSuggestedStageNameAr(idx + 1),
      candidates: cleanStageCandidates(st.candidates),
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
    candidates: cleanStageCandidates(batch.candidates),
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

  // Fallback for candidateName if still empty: pick first unused non-serial, non-KPI column
  if (!result.candidateName && headers.length > 0) {
    const ignoredFallbackNorms = new Set([
      'م',
      'ت',
      '#',
      'رقم',
      'الرقم',
      'التسلسل',
      'مسلسل',
      'المؤشر',
      'الموشر',
      'القيمه',
      'القيمة',
      'المحور',
      'السؤال',
      'السوال',
      'no',
      'id',
      'sn',
      'index',
      'kpi',
      'metric',
    ]);
    const firstUnused = normalizedHeaders.find(
      (h) =>
        !usedHeaders.has(h.raw) &&
        !ignoredFallbackNorms.has(h.norm) &&
        !/^عمود\s*\d+$/.test(h.norm)
    );
    if (firstUnused) {
      result.candidateName = firstUnused.raw;
    }
  }

  return result;
}

function scorePotentialHeaderRow(cells: unknown[]): number {
  const nonEmpty = cells
    .map((c) => String(c ?? '').trim())
    .filter((s) => s.length > 0 && s.length <= 80);
  if (nonEmpty.length < 2) return -1;

  let score = 0;
  const candidateHeaderRegex =
    /(اسم|مرشح|متقدم|جوال|هاتف|واتس|بريد|ايميل|إيميل|وظيف|مسمى|مهنة|تخصص|قسم|إدارة|جنسي|هوية|إقامة|اقامة|جواز|مقر|لجنة|تقييم|درجة|قرار|ملاحظ|name|candidate|applicant|phone|mobile|whatsapp|email|position|job|role|department|nationality|score|status|notes)/i;
  const questionHeaderRegex =
    /(السؤال|سؤال|المحور|الإجابة النموذجية|الاجابة النموذجية|الإجابة المتوقعة|علامة الخطر|خطر|red\s*flag|question|expected\s*answer|category|criteria|max\s*score)/i;
  const summaryHeaderRegex = /(المؤشر|القيمة|النسبة|الإجمالي|kpi|metric|value|summary)/i;

  for (const text of nonEmpty) {
    // Penalize rows that contain actual data values (emails or Saudi mobile numbers)
    if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(text)) {
      score -= 12;
      continue;
    }
    const digits = normalizeDigitsToAscii(text).replace(/\D/g, '');
    if (/^(?:9665\d{8}|05\d{8}|5\d{8})$/.test(digits)) {
      score -= 12;
      continue;
    }
    if (candidateHeaderRegex.test(text)) score += 9;
    if (questionHeaderRegex.test(text)) score += 9;
    if (summaryHeaderRegex.test(text)) score += 6;
    if (/^(م|#|ت|رقم|no\.?|id)$/i.test(text)) score += 3;
  }

  return score + Math.min(nonEmpty.length, 6);
}

export function classifyWorkbookSheetRole(
  sheetName: string,
  headers: string[],
  rawRows: Record<string, unknown>[]
): { sheetRole: WorkbookSheetRole; extractedQuestionsCount?: number } {
  const cleanSheetName = String(sheetName || '').trim();
  const normHeaders = headers.map(normalizeHeaderToken);
  const joinedHeaders = normHeaders.join(' | ');

  const hasQuestionSheetTitle =
    /(بنك الاسئله|بنك الأسئلة|الاسئله العمليه|الأسئلة العملية|اسئله المقابله|أسئلة المقابلة|اسئله المعاينه|أسئلة المعاينة|question\s*bank|interview\s*questions)/i.test(
      cleanSheetName
    ) || /^(الأسئلة|الاسئله|اسئلة|أسئلة|questions)$/i.test(cleanSheetName);

  const hasExplicitQuestionColumns =
    /(السوال العملي|السؤال العملي|الاجابه النموذجيه|الإجابة النموذجية|الاجابه المتوقعه|علامه الخطر|red\s*flag|expected\s*answer)/i.test(
      joinedHeaders
    ) ||
    (normHeaders.some((h) => h.includes('سوال') || h.includes('question')) &&
      !normHeaders.some((h) => h.includes('جوال') || h.includes('phone') || h.includes('اسم المرشح')));

  if (hasQuestionSheetTitle || hasExplicitQuestionColumns) {
    const qCol =
      headers.find((h) => /سؤال|سوال|question/i.test(normalizeHeaderToken(h))) ||
      headers[1] ||
      headers[0];
    const validQCount = rawRows.filter((r) => {
      const val = String((qCol ? r[qCol] : '') ?? '').trim();
      return val.length >= 6 && !isCorruptedGibberishText(val);
    }).length;
    return {
      sheetRole: 'questions',
      extractedQuestionsCount: validQCount || rawRows.length,
    };
  }

  const hasSummaryTitle =
    /(لوحه الملخص|لوحة الملخص|الملخص والقرار|ملخص تنفيذي|احصائيات|إحصائيات|داشبورد|مؤشرات الاداء|تعليمات|ارشادات|إرشادات|dashboard|kpi|summary|overview|instructions|readme)/i.test(
      cleanSheetName
    );
  const hasKpiColumnsOnly =
    normHeaders.some((h) => h === 'الموشر' || h.includes('الموشر') || h === 'metric' || h === 'kpi') &&
    normHeaders.some((h) => h === 'القيمه' || h.includes('القيمه') || h === 'value') &&
    !normHeaders.some((h) => h.includes('جوال') || h.includes('هاتف') || h.includes('بريد') || h.includes('phone') || h.includes('email'));

  if (hasSummaryTitle || hasKpiColumnsOnly) {
    return { sheetRole: 'summary_ignore' };
  }

  return { sheetRole: 'candidates' };
}

function refineMappingFromSampleRows(
  headers: string[],
  rawRows: Record<string, unknown>[],
  initialMapping: Record<InterviewCanonicalField, string>
): Record<InterviewCanonicalField, string> {
  const sample = rawRows.slice(0, 15);
  if (sample.length === 0 || headers.length === 0) return initialMapping;

  const refined = { ...initialMapping };
  const phoneCellRegex = /^(?:\+?966\s*0?5\d{8}|00966\s*5\d{8}|05\d{8}|5\d{8}|\+\d{8,14})$/;
  const emailCellRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

  const countMatchesInCol = (col: string, predicate: (v: string) => boolean): number => {
    let hits = 0;
    for (const row of sample) {
      const val = normalizeDigitsToAscii(String(row[col] ?? '')).trim();
      if (val && predicate(val)) hits += 1;
    }
    return hits;
  };

  // 1. Verify or discover Phone column from cell values
  const currentPhoneHits = refined.phone
    ? countMatchesInCol(refined.phone, (v) => phoneCellRegex.test(v.replace(/[\s\-()]/g, '')))
    : 0;
  if (currentPhoneHits === 0) {
    for (const h of headers) {
      const hits = countMatchesInCol(h, (v) => phoneCellRegex.test(v.replace(/[\s\-()]/g, '')));
      if (hits >= 1 && hits >= Math.ceil(sample.length * 0.25)) {
        refined.phone = h;
        break;
      }
    }
  }

  // 2. Verify or discover Email column from cell values
  const currentEmailHits = refined.email
    ? countMatchesInCol(refined.email, (v) => emailCellRegex.test(v))
    : 0;
  if (currentEmailHits === 0) {
    for (const h of headers) {
      if (h === refined.phone) continue;
      const hits = countMatchesInCol(h, (v) => emailCellRegex.test(v));
      if (hits >= 1 && hits >= Math.ceil(sample.length * 0.2)) {
        refined.email = h;
        break;
      }
    }
  }

  // 3. Ensure candidateName is not pointing to a pure numeric/serial column when a human-name column exists
  const isHumanNameLike = (v: string) =>
    v.length >= 4 &&
    v.length <= 65 &&
    !emailCellRegex.test(v) &&
    !/^\d+$/.test(v.replace(/\s+/g, '')) &&
    !isCorruptedGibberishText(v) &&
    (/[\u0600-\u06FF]{2,}\s+[\u0600-\u06FF]{2,}/.test(v) || /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(v));

  const currentNameHits = refined.candidateName
    ? countMatchesInCol(refined.candidateName, isHumanNameLike)
    : 0;
  if (currentNameHits === 0) {
    for (const h of headers) {
      if (h === refined.phone || h === refined.email || h === refined.nationalId) continue;
      const hits = countMatchesInCol(h, isHumanNameLike);
      if (hits >= 1 && hits >= Math.ceil(sample.length * 0.3)) {
        refined.candidateName = h;
        break;
      }
    }
  }

  return refined;
}

function parseWorksheetMatrixToPreview(
  fileName: string,
  sheetName: string,
  sheetIndex: number,
  matrix: unknown[][]
): DetectedWorkbookSheetPreview {
  let headerRowIdx = -1;
  let bestScore = 0;
  const maxScan = Math.min(matrix.length, 25);

  for (let r = 0; r < maxScan; r += 1) {
    const rowCells = Array.isArray(matrix[r]) ? matrix[r] : [];
    const sc = scorePotentialHeaderRow(rowCells);
    if (sc > bestScore && sc >= 8) {
      bestScore = sc;
      headerRowIdx = r;
    }
  }

  if (headerRowIdx < 0) {
    headerRowIdx = 0;
    for (let r = 0; r < Math.min(matrix.length, 15); r += 1) {
      const rowCells = Array.isArray(matrix[r]) ? matrix[r] : [];
      const nonEmptyCount = rowCells.filter((c) => String(c ?? '').trim() !== '').length;
      if (nonEmptyCount >= 2) {
        headerRowIdx = r;
        break;
      }
    }
  }

  const rawHeaderRow = Array.isArray(matrix[headerRowIdx]) ? matrix[headerRowIdx] : [];
  // Include trailing columns if data rows are wider than the header row
  let maxCols = rawHeaderRow.length;
  for (let r = headerRowIdx + 1; r < Math.min(matrix.length, headerRowIdx + 20); r += 1) {
    const rowLen = Array.isArray(matrix[r]) ? matrix[r].length : 0;
    if (rowLen > maxCols) maxCols = rowLen;
  }

  const usedHeaderNames = new Set<string>();
  const headers = Array.from({ length: maxCols }, (_, idx) => {
    const baseText = String(rawHeaderRow[idx] ?? '').replace(/\s+/g, ' ').trim();
    const candidate = baseText || `عمود_${idx + 1}`;
    if (!usedHeaderNames.has(candidate)) {
      usedHeaderNames.add(candidate);
      return candidate;
    }
    const dedup = `${candidate}_${idx + 1}`;
    usedHeaderNames.add(dedup);
    return dedup;
  });

  const rawRows: Record<string, unknown>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r += 1) {
    const cells = Array.isArray(matrix[r]) ? matrix[r] : [];
    const nonEmptyCells = cells.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (nonEmptyCells.length === 0) continue;
    // Skip pure gibberish binary noise lines
    if (nonEmptyCells.length === 1 && isCorruptedGibberishText(nonEmptyCells[0])) continue;

    const obj: Record<string, unknown> = {};
    headers.forEach((h, cIdx) => {
      obj[h] = cells[cIdx] ?? '';
    });
    rawRows.push(obj);
  }

  const initialMap = autoDetectInterviewColumns(headers);
  const refinedMap = refineMappingFromSampleRows(headers, rawRows, initialMap);
  const roleInfo = classifyWorkbookSheetRole(sheetName, headers, rawRows);

  return {
    fileName,
    sheetName,
    sheetIndex,
    rowCount: rawRows.length,
    headers,
    rawRows,
    columnMapping: refinedMap,
    sheetRole: roleInfo.sheetRole,
    extractedQuestionsCount: roleInfo.extractedQuestionsCount,
  };
}

/**
 * Parses ALL worksheets inside an uploaded Excel (.xlsx/.xls), CSV, TSV, or JSON file
 * with magic-byte validation, Windows-1256 Arabic CSV decoding, and multi-role classification.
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
    const baseMap = refineMappingFromSampleRows(headers, arr, autoDetectInterviewColumns(headers));
    const roleInfo = classifyWorkbookSheetRole(file.name, headers, arr);
    return [
      {
        fileName: file.name,
        sheetName: file.name,
        sheetIndex: 0,
        rowCount: arr.length,
        headers,
        rawRows: arr,
        columnMapping: baseMap,
        sheetRole: roleInfo.sheetRole,
        extractedQuestionsCount: roleInfo.extractedQuestionsCount,
      },
    ];
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const magic = detectFileMagicKind(bytes);

  // Guard against encrypted / password-protected Excel or Word files
  if (magic === 'ole2' && ole2IsEncryptedOfficePackage(bytes)) {
    throw new Error(
      `الملف (${file.name}) محمي بكلمة مرور أو مشفر (Sensitivity Label) — يرجى حفظ نسخة غير مشفرة ثم إعادة الرفع.`
    );
  }

  // Guard against PDF / Word / Image binary files misrouted to SheetJS (prevents binary gibberish rows!)
  if (
    magic === 'pdf' ||
    magic === 'png' ||
    magic === 'jpeg' ||
    magic === 'webp' ||
    (magic === 'zip' && zipContainsWordDocument(bytes))
  ) {
    return [];
  }

  let workbook: XLSX.WorkBook;
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const decodedText = decodeTextBytesSmartArabic(bytes);
    workbook = XLSX.read(decodedText, { type: 'string', cellDates: true });
  } else {
    workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  }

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
  const preferredCandidateSheet =
    sheets.find((s) => s.sheetRole === 'candidates') || sheets[0];
  return preferredCandidateSheet;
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
  if (!customMapping && (preview.sheetRole === 'summary_ignore' || preview.sheetRole === 'questions')) {
    return [];
  }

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

  const formatDisplayPhone = (rawPhone: string): string => {
    const clean = normalizeDigitsToAscii(rawPhone).trim();
    if (!clean) return '';
    const digits = clean.replace(/\D/g, '');
    if (/^5\d{8}$/.test(digits)) return `0${digits}`;
    if (/^9665\d{8}$/.test(digits)) return `0${digits.slice(3)}`;
    if (/^96605\d{8}$/.test(digits)) return digits.slice(3);
    return clean;
  };

  const summaryRowNameRegex =
    /^(?:الإجمالي|الاجمالي|المجموع|إجمالي|مجموع|المتوسط|عدد المرشحين|ملخص|المؤشر|total|subtotal|average|summary|count)(?:$|\s|[:\-–—(])/i;

  const candidates: HrInterviewCandidateRow[] = [];

  preview.rawRows.forEach((row, idx) => {
    const name = readField(row, 'candidateName');
    const phone = formatDisplayPhone(readField(row, 'phone'));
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

    // Skip footer summary/total rows (when no phone or email is present)
    if (name && summaryRowNameRegex.test(name) && !phone && !email) {
      return;
    }

    // Skip pure serial numbers or binary/font gibberish rows
    if (name && /^\d+$/.test(name) && !phone && !email) {
      return;
    }
    if (name && isCorruptedGibberishText(name) && !phone && !email) {
      return;
    }

    candidates.push({
      id: `INTV-${Date.now()}-${idx + 1}-${cryptoRandomInt(100, 999)}`,
      orderIndex: candidates.length + 1,
      candidateName: name && !isCorruptedGibberishText(name) ? name : `مرشح #${candidates.length + 1}`,
      phone,
      email,
      jobTitle: isCorruptedGibberishText(jobTitle) ? 'مرشح للمعاينة الوظيفية' : jobTitle,
      department: isCorruptedGibberishText(department) ? 'الموارد البشرية' : department,
      nationality: nationality && !isCorruptedGibberishText(nationality) ? nationality : '',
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
  const autoIndices: number[] = [];
  const lockedIndices: number[] = [];
  let qualifiedCount = 0;
  let waitlistCount = 0;
  let rejectedCount = 0;
  let pendingEvaluationCount = 0;

  rows.forEach((r, idx) => {
    if (r.included !== false) {
      includedIndices.push(idx);
      if (r.customScheduleLocked && r.customStartTime24) {
        lockedIndices.push(idx);
      } else {
        autoIndices.push(idx);
      }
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
        orderIndex:
          typeof r.lockedOrderIndex === 'number' && r.lockedOrderIndex > 0
            ? r.lockedOrderIndex
            : i + 1,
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

  const autoTotalCount = autoIndices.length;
  const totalBreakMinutes = autoTotalCount > 1 ? (autoTotalCount - 1) * bufferMins : 0;

  let lockedMinutesSum = 0;
  let autoCount = 0;
  for (const rowIdx of autoIndices) {
    const customDur = rows[rowIdx].customDurationMinutes;
    if (typeof customDur === 'number' && customDur > 0) {
      lockedMinutesSum += Math.round(customDur);
    } else {
      autoCount += 1;
    }
  }

  const minRequiredForAuto = autoCount;
  const minimumFeasibleTotal = totalBreakMinutes + lockedMinutesSum + minRequiredForAuto;
  const hasDurationOverflowWarning =
    autoTotalCount > 0 && minimumFeasibleTotal > totalConfiguredMins;

  const availableForAuto = Math.max(
    minRequiredForAuto,
    totalConfiguredMins - totalBreakMinutes - lockedMinutesSum
  );

  const assignedDurations = new Map<number, number>();
  let autoSeen = 0;
  for (const rowIdx of autoIndices) {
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
  let autoOrderSeen = 0;
  let netInterviewMinutes = 0;
  let autoNetMinutes = 0;
  let minLockedStart = Number.POSITIVE_INFINITY;
  let maxLockedEnd = Number.NEGATIVE_INFINITY;

  const updatedCandidates = rows.map((row, idx) => {
    const effectiveLocation = row.location?.trim() || config.defaultLocation;
    const effectiveInterviewer = row.interviewer?.trim() || config.defaultInterviewer;
    const qualificationStatus = row.qualificationStatus || 'pending';

    if (row.included === false) {
      return {
        ...row,
        orderIndex:
          typeof row.lockedOrderIndex === 'number' && row.lockedOrderIndex > 0
            ? row.lockedOrderIndex
            : idx + 1,
        location: effectiveLocation,
        interviewer: effectiveInterviewer,
        qualificationStatus,
      };
    }

    activeOrder += 1;
    const resolvedOrderIndex =
      typeof row.lockedOrderIndex === 'number' && row.lockedOrderIndex > 0
        ? row.lockedOrderIndex
        : activeOrder;

    if (row.customScheduleLocked && row.customStartTime24) {
      const slotDuration = Math.max(
        1,
        Math.round(Number(row.customDurationMinutes || row.slotDurationMinutes || 15))
      );
      const slotStartMins = parseTime24ToMinutes(row.customStartTime24);
      const slotEndMins = slotStartMins + slotDuration;
      const customLead =
        typeof row.customArrivalLeadMinutes === 'number' && row.customArrivalLeadMinutes >= 0
          ? Math.round(row.customArrivalLeadMinutes)
          : arrivalLeadMins;
      const arrivalMins = slotStartMins - customLead;

      netInterviewMinutes += slotDuration;
      minLockedStart = Math.min(minLockedStart, slotStartMins);
      maxLockedEnd = Math.max(maxLockedEnd, slotEndMins);

      const startTime24 = formatMinutesToTime24(slotStartMins);
      const endTime24 = formatMinutesToTime24(slotEndMins);
      const exactArrivalTime24 = formatMinutesToTime24(arrivalMins);

      return {
        ...row,
        orderIndex: resolvedOrderIndex,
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
    }

    const slotDuration = assignedDurations.get(idx) ?? 15;
    const slotStartMins = cursorMins;
    const slotEndMins = slotStartMins + slotDuration;
    const arrivalMins = slotStartMins - arrivalLeadMins;

    cursorMins = slotEndMins + (autoOrderSeen < autoTotalCount - 1 ? bufferMins : 0);
    autoOrderSeen += 1;
    autoNetMinutes += slotDuration;
    netInterviewMinutes += slotDuration;

    const startTime24 = formatMinutesToTime24(slotStartMins);
    const endTime24 = formatMinutesToTime24(slotEndMins);
    const exactArrivalTime24 = formatMinutesToTime24(arrivalMins);

    return {
      ...row,
      orderIndex: resolvedOrderIndex,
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

  const allLockedOnly = autoTotalCount === 0 && lockedIndices.length > 0;
  const actualTotalSpan = allLockedOnly
    ? Math.max(netInterviewMinutes, Math.max(0, maxLockedEnd - minLockedStart))
    : autoNetMinutes + totalBreakMinutes;
  const effectiveSessionStartMins = allLockedOnly && Number.isFinite(minLockedStart)
    ? minLockedStart
    : startBaseMins;
  const effectiveSessionEndMins = allLockedOnly && Number.isFinite(maxLockedEnd)
    ? maxLockedEnd
    : startBaseMins + actualTotalSpan;
  const sessionStart24 = formatMinutesToTime24(effectiveSessionStartMins);
  const sessionEnd24 = formatMinutesToTime24(effectiveSessionEndMins);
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

  const effectiveDate = candidate.scheduledDate || config.interviewDate;
  const vars: Record<string, string> = {
    name: candidate.candidateName || 'المرشح الكريم',
    job_title: candidate.jobTitle || 'الشاغر الوظيفي',
    department: candidate.department || 'الموارد البشرية',
    national_id: candidate.nationalId || '—',
    stage_name: stageNameAr,
    stage_number: String(stageNumber),
    date: effectiveDate,
    date_ar: formatDateWithArabicDay(effectiveDate),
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

/**
 * Resolves which message kind should be prepared/dispatched for a candidate:
 * - 'rejected' (استبعاد) -> courteous & appreciative apology message
 * - 'qualified' OR 'waitlist' (متأهل أو احتياط) -> congratulatory qualification message
 *   (Waitlist candidates are ALWAYS addressed as Qualified and NEVER told they are waitlist!)
 * - 'pending' -> scheduled interview arrival-time invite
 */
export function resolveCandidateMessageKind(
  candidate: Pick<HrInterviewCandidateRow, 'qualificationStatus'> | null | undefined,
  intent: CandidateMessageIntent = 'auto'
): ResolvedCandidateMessageKind {
  if (intent === 'invite' || intent === 'qualified' || intent === 'rejected') {
    return intent;
  }
  const q = candidate?.qualificationStatus || 'pending';
  if (q === 'rejected') return 'rejected';
  if (q === 'qualified' || q === 'waitlist') return 'qualified';
  return 'invite';
}

export function getCandidateMessageKindLabelAr(
  kind: ResolvedCandidateMessageKind,
  qualificationStatus?: InterviewQualificationStatus
): string {
  if (kind === 'rejected') return 'رسالة شكر واعتذار راقية';
  if (kind === 'qualified') {
    return qualificationStatus === 'waitlist'
      ? 'رسالة تأهل (الاحتياط يُبلّغ كمتأهل)'
      : 'رسالة تهنئة بالتأهل';
  }
  return 'رسالة موعد القدوم';
}

/**
 * Strict safeguard ensuring no outward WhatsApp or Email message sent to a candidate
 * ever reveals "احتياط / قائمة انتظار / waitlist / reserve". Waitlist candidates
 * are strictly addressed as Qualified ("متأهل").
 */
export function sanitizeCandidateOutwardMessage(
  rawText: string,
  kind: ResolvedCandidateMessageKind
): string {
  if (kind === 'rejected') return rawText;
  return String(rawText || '')
    .replace(/قائمة\s*انتظار\s*\(\s*احتياط\s*\)/gi, 'المتأهلين')
    .replace(/قائمة\s*(?:ال)?احتياط/gi, 'قائمة المتأهلين')
    .replace(/قائمة\s*(?:ال)?انتظار/gi, 'قائمة المتأهلين')
    .replace(/\(\s*احتياط(?:ي)?\s*\)/gi, '(متأهل)')
    .replace(/مرشح\s*احتياط(?:ي)?/gi, 'مرشح متأهل')
    .replace(/(^|[\s،,:•\-(])احتياط(?:ي)?(?=[\s،,.:•\-)]|$)/gm, '$1متأهل')
    .replace(/\b(?:on\s+the\s+)?wait[-\s]?list(?:ed)?\b/gi, 'qualified')
    .replace(/\bwaiting\s+list\b/gi, 'qualified list')
    .replace(/\breserve\s+(?:list|candidate)\b/gi, 'qualified candidate')
    .replace(/\bbackup\s+candidate\b/gi, 'qualified candidate');
}

export function buildInterviewWhatsAppLink(
  candidate: HrInterviewCandidateRow,
  config: HrInterviewScheduleConfig,
  companyNameAr = 'مجموعة خالد السليم',
  stageMeta?: { stageNameAr?: string; stageNumber?: number; messageKind?: CandidateMessageIntent }
): {
  waUrl: string;
  normalizedPhone: string;
  messageText: string;
  effectiveLanguage: 'bilingual' | 'ar' | 'en';
  resolvedMessageKind: ResolvedCandidateMessageKind;
} {
  const normalizedPhone = normalizePhoneForWhatsApp(candidate.phone);
  const effectiveLanguage = resolveCandidateMessageLanguage(candidate, config);
  const resolvedMessageKind = resolveCandidateMessageKind(
    candidate,
    stageMeta?.messageKind || 'auto'
  );
  const isNextStage = (stageMeta?.stageNumber || 1) > 1;

  let arTemplate: string;
  let enTemplate: string;

  if (resolvedMessageKind === 'rejected') {
    arTemplate = config.rejectedWhatsappTemplate || DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE;
    enTemplate = config.rejectedWhatsappTemplateEn || DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE_EN;
  } else if (resolvedMessageKind === 'qualified') {
    arTemplate = config.qualifiedWhatsappTemplate || DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE;
    enTemplate =
      config.qualifiedWhatsappTemplateEn || DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE_EN;
  } else {
    arTemplate =
      config.whatsappTemplate ||
      (isNextStage ? DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE : DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE);
    enTemplate =
      config.whatsappTemplateEn ||
      (isNextStage
        ? DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE_EN
        : DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE_EN);
  }

  const rawArText = interpolateInterviewTemplate(
    arTemplate,
    candidate,
    config,
    companyNameAr,
    'Khalid Al-Sulaim Group',
    stageMeta
  );
  const rawEnText = interpolateInterviewTemplate(
    enTemplate,
    candidate,
    config,
    companyNameAr,
    'Khalid Al-Sulaim Group',
    stageMeta
  );

  const arText = sanitizeCandidateOutwardMessage(rawArText, resolvedMessageKind);
  const enText = sanitizeCandidateOutwardMessage(rawEnText, resolvedMessageKind);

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

  return { waUrl, normalizedPhone, messageText, effectiveLanguage, resolvedMessageKind };
}

export function buildCandidateEmailPreview(
  candidate: HrInterviewCandidateRow,
  config: HrInterviewScheduleConfig,
  companyNameAr = 'مجموعة خالد السليم',
  stageMeta?: { stageNameAr?: string; stageNumber?: number; messageKind?: CandidateMessageIntent }
): {
  subjectAr: string;
  subjectEn: string;
  bodyAr: string;
  bodyEn: string;
  effectiveLanguage: 'bilingual' | 'ar' | 'en';
  resolvedMessageKind: ResolvedCandidateMessageKind;
} {
  const resolvedStageMeta = {
    stageNameAr: stageMeta?.stageNameAr || getSuggestedStageNameAr(stageMeta?.stageNumber || 1),
    stageNumber: stageMeta?.stageNumber || 1,
  };
  const resolvedMessageKind = resolveCandidateMessageKind(
    candidate,
    stageMeta?.messageKind || 'auto'
  );
  const { companyAr: effectiveCompanyAr, companyEn: effectiveCompanyEn } =
    resolveEffectiveMessageCompanyNames(
      candidate,
      config,
      companyNameAr,
      'Khalid Al-Sulaim Trading Group'
    );

  let subjTpl: string;
  let bodyArTpl: string;
  let bodyEnTpl: string;
  let defaultSubjEn: string;

  if (resolvedMessageKind === 'rejected') {
    subjTpl =
      config.rejectedEmailSubjectTemplate || DEFAULT_REJECTED_APOLOGY_EMAIL_SUBJECT_TEMPLATE;
    bodyArTpl = config.rejectedEmailBodyArTemplate || DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_AR_TEMPLATE;
    bodyEnTpl = config.rejectedEmailBodyEnTemplate || DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_EN_TEMPLATE;
    defaultSubjEn = `${effectiveCompanyEn} — Thank You for Interviewing (${candidate.jobTitle || 'Position'})`;
  } else if (resolvedMessageKind === 'qualified') {
    subjTpl =
      config.qualifiedEmailSubjectTemplate || DEFAULT_QUALIFIED_OUTCOME_EMAIL_SUBJECT_TEMPLATE;
    bodyArTpl =
      config.qualifiedEmailBodyArTemplate || DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_AR_TEMPLATE;
    bodyEnTpl =
      config.qualifiedEmailBodyEnTemplate || DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_EN_TEMPLATE;
    defaultSubjEn = `${effectiveCompanyEn} — Congratulations on Qualifying (${candidate.jobTitle || 'Position'})`;
  } else {
    subjTpl = config.emailSubjectTemplate || DEFAULT_EMAIL_SUBJECT_TEMPLATE;
    bodyArTpl = config.emailBodyArTemplate || DEFAULT_EMAIL_BODY_AR_TEMPLATE;
    bodyEnTpl = config.emailBodyEnTemplate || DEFAULT_EMAIL_BODY_EN_TEMPLATE;
    defaultSubjEn = `${effectiveCompanyEn} — Stage ${resolvedStageMeta.stageNumber} Interview (${candidate.exactArrivalTimeEn})`;
  }

  const rawSubjectAr = interpolateInterviewTemplate(
    subjTpl,
    candidate,
    config,
    effectiveCompanyAr,
    effectiveCompanyEn,
    resolvedStageMeta
  );
  const rawBodyAr = interpolateInterviewTemplate(
    bodyArTpl,
    candidate,
    config,
    effectiveCompanyAr,
    effectiveCompanyEn,
    resolvedStageMeta
  );
  const rawBodyEn = interpolateInterviewTemplate(
    bodyEnTpl,
    candidate,
    config,
    effectiveCompanyAr,
    effectiveCompanyEn,
    resolvedStageMeta
  );

  const cleanSubjectAr = sanitizeCandidateOutwardMessage(rawSubjectAr, resolvedMessageKind);
  const resolvedSubjectAr = cleanSubjectAr.includes(effectiveCompanyAr)
    ? cleanSubjectAr
    : `${effectiveCompanyAr} — ${cleanSubjectAr}`;
  const resolvedSubjectEn = sanitizeCandidateOutwardMessage(defaultSubjEn, resolvedMessageKind);
  const bodyAr = sanitizeCandidateOutwardMessage(rawBodyAr, resolvedMessageKind);
  const bodyEn = sanitizeCandidateOutwardMessage(rawBodyEn, resolvedMessageKind);
  const effectiveLanguage = resolveCandidateMessageLanguage(candidate, config);

  return {
    subjectAr: resolvedSubjectAr,
    subjectEn: resolvedSubjectEn,
    bodyAr,
    bodyEn,
    effectiveLanguage,
    resolvedMessageKind,
  };
}

let whatsappCloudUnavailableUntil = 0;

export async function dispatchCandidateWhatsAppInvite(params: {
  candidate: HrInterviewCandidateRow;
  config: HrInterviewScheduleConfig;
  companyId: string;
  companyNameAr: string;
  stageNameAr?: string;
  stageNumber?: number;
  messageKind?: CandidateMessageIntent;
  openWaWindow?: boolean;
}): Promise<{
  ok: boolean;
  mode: 'cloud_api' | 'wa_web';
  waUrl: string;
  normalizedPhone: string;
  messageText: string;
  resolvedMessageKind: ResolvedCandidateMessageKind;
  errorAr?: string;
}> {
  const {
    candidate,
    config,
    companyId,
    companyNameAr,
    stageNameAr,
    stageNumber,
    messageKind = 'auto',
    openWaWindow = true,
  } = params;
  const effectiveStageLabel = stageNameAr || getSuggestedStageNameAr(stageNumber || 1);

  const { waUrl, normalizedPhone, messageText, resolvedMessageKind } = buildInterviewWhatsAppLink(
    candidate,
    config,
    companyNameAr,
    { stageNameAr: effectiveStageLabel, stageNumber, messageKind }
  );

  if (!normalizedPhone) {
    return {
      ok: false,
      mode: 'wa_web',
      waUrl,
      normalizedPhone: '',
      messageText,
      resolvedMessageKind,
      errorAr: `لا يوجد رقم جوال صالح للمرشح (${candidate.candidateName}).`,
    };
  }

  let cloudDelivered = false;
  const isTestMode = import.meta.env?.MODE === 'test';
  const skipCloudAttempt = !isTestMode && Date.now() < whatsappCloudUnavailableUntil;
  if (typeof fetch === 'function' && !skipCloudAttempt) {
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
      const data = await resp.json().catch(() => ({}));
      if (resp.ok) {
        cloudDelivered = Boolean(data?.ok);
      }
      if (!isTestMode && (resp.status === 503 || data?.code === 'WHATSAPP_NOT_CONFIGURED')) {
        whatsappCloudUnavailableUntil = Date.now() + 5 * 60_000;
      }
    } catch {
      cloudDelivered = false;
    }
  }

  if (!cloudDelivered && openWaWindow && typeof window !== 'undefined') {
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }

  const kindSubjectTag =
    resolvedMessageKind === 'rejected'
      ? 'رسالة شكر واعتذار راقية'
      : resolvedMessageKind === 'qualified'
        ? 'تهنئة بالتأهل'
        : `زمن القدوم (${candidate.exactArrivalTimeAr})`;

  const nowIso = new Date().toISOString();
  await realErpDataStore.addRecord('sent_messages', {
    id: `MSG-INTV-WA-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    company_id: companyId || 'SAF',
    recipient: `${candidate.candidateName} (+${normalizedPhone})`,
    recipient_name: candidate.candidateName,
    recipient_contact: `+${normalizedPhone}`,
    phone: `+${normalizedPhone}`,
    channel: cloudDelivered
      ? 'واتساب الرسمي (Cloud API)'
      : `واتساب المؤسسي (${kindSubjectTag})`,
    template: `${effectiveStageLabel} — ${kindSubjectTag}`,
    subject: `${effectiveStageLabel} • ${kindSubjectTag}`,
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
    resolvedMessageKind,
  };
}

export async function dispatchCandidateEmailInvite(params: {
  candidate: HrInterviewCandidateRow;
  config: HrInterviewScheduleConfig;
  companyId: string;
  companyNameAr: string;
  stageNameAr?: string;
  stageNumber?: number;
  messageKind?: CandidateMessageIntent;
  openFallbackIfUnconfigured?: boolean;
  workspaceScope?: InterviewWorkspaceScope;
  executiveSenderEmail?: string;
  executiveSenderName?: string;
}): Promise<{
  ok: boolean;
  deliveredDirect: boolean;
  openedFallback: boolean;
  referenceNo?: string;
  resolvedMessageKind: ResolvedCandidateMessageKind;
  errorAr?: string;
}> {
  const {
    candidate,
    config,
    companyId,
    companyNameAr,
    stageNameAr,
    stageNumber,
    messageKind = 'auto',
    openFallbackIfUnconfigured = true,
    workspaceScope = 'hr',
    executiveSenderEmail,
    executiveSenderName,
  } = params;

  const resolvedMessageKind = resolveCandidateMessageKind(candidate, messageKind);
  const cleanEmail = String(candidate.email || '').trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      deliveredDirect: false,
      openedFallback: false,
      resolvedMessageKind,
      errorAr: `لا يوجد بريد إلكتروني صالح للمرشح (${candidate.candidateName}).`,
    };
  }

  const stageMeta = {
    stageNameAr: stageNameAr || getSuggestedStageNameAr(stageNumber || 1),
    stageNumber: stageNumber || 1,
    messageKind,
  };

  const preview = buildCandidateEmailPreview(candidate, config, companyNameAr, stageMeta);

  if (workspaceScope === 'executive') {
    const execRef = `KAS-EXEC-INTV-S${stageMeta.stageNumber}-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
    const senderAddr = executiveSenderEmail || 'n.alshetwi@kas.sa';
    const senderLabel =
      executiveSenderName || 'Executive Interview Committee - KAS Group';
    try {
      const resp = await fetch('/api/hr-email-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mailScope: 'outbound_external',
          senderName: senderLabel,
          senderEmail: senderAddr,
          skipHrSignature: true,
          subject: `${preview.subjectEn} - ${preview.subjectAr}`,
          toEmails: [cleanEmail],
          ccEmails: [],
          plainTextBody: [preview.bodyAr, '', '---', '', preview.bodyEn]
            .filter(Boolean)
            .join('\n'),
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (resp.ok && json?.ok) {
        return {
          ok: true,
          deliveredDirect: true,
          openedFallback: false,
          referenceNo: execRef,
          resolvedMessageKind: preview.resolvedMessageKind,
        };
      }
    } catch {
      // Fall through to standard composer below if offline
    }
  }

  const composed = composeReemHrOfficialEmail({
    templateId: 'CUSTOM_OFFICIAL_CORRESPONDENCE',
    recipientEmails: [cleanEmail],
    ccEmails: [...REEM_HR_SIGNATORY.defaultCc],
    recipientNameAr: candidate.candidateName,
    recipientNameEn: candidate.candidateName,
    customSubjectAr: preview.effectiveLanguage === 'en' ? preview.subjectEn : preview.subjectAr,
    customSubjectEn: preview.effectiveLanguage === 'ar' ? preview.subjectAr : preview.subjectEn,
    customBodyAr: preview.effectiveLanguage === 'en' ? '' : preview.bodyAr,
    customBodyEn: preview.effectiveLanguage === 'ar' ? '' : preview.bodyEn,
    includeReemSignature: workspaceScope !== 'executive',
  });

  const referenceNo = `KAS-INTV-S${stageMeta.stageNumber}-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const dispatchResult = await dispatchComposedHrEmailDirect({
    composed,
    companyId: companyId || 'SAF',
    categoryAr: `الموارد البشرية — ${stageMeta.stageNameAr}`,
    templateTitleAr: preview.subjectAr,
    recipientNameAr: candidate.candidateName,
    recipientNameEn: candidate.candidateName,
    customBodyAr: preview.bodyAr,
    customBodyEn: preview.bodyEn,
    referenceNo,
    moduleName: `الموارد البشرية — ${stageMeta.stageNameAr}`,
    openOutlookWebFallbackIfUnconfigured: openFallbackIfUnconfigured,
  });

  return {
    ok: dispatchResult.ok || dispatchResult.openedInOutlookWeb,
    deliveredDirect: dispatchResult.ok,
    openedFallback: Boolean(dispatchResult.openedInOutlookWeb),
    referenceNo: dispatchResult.referenceNo || referenceNo,
    resolvedMessageKind: preview.resolvedMessageKind,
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
    .map((c) => {
      const effectiveDate = c.scheduledDate || config.interviewDate;
      return [
        c.orderIndex,
        stageNameAr,
        c.candidateName,
        c.jobTitle,
        c.department,
        c.phone,
        c.email,
        qualLabel(c.qualificationStatus),
        c.evaluationScore !== undefined ? `${c.evaluationScore}%` : '—',
        `${effectiveDate} (${formatDateWithArabicDay(effectiveDate)})`,
        c.exactArrivalTimeAr,
        c.startTimeAr,
        c.endTimeAr,
        c.slotDurationMinutes,
        c.location,
        c.interviewer,
        statusLabel(c.whatsappStatus),
        statusLabel(c.emailStatus),
        [c.evaluationNotes, c.notes].filter(Boolean).join(' — '),
      ];
    });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(16, h.length + 5) }));
  return ws;
}

export type InterviewExportStatusScope =
  | 'MATCH_ACTIVE_VIEW'
  | 'SELECTED_ONLY'
  | 'ALL_STAGE'
  | 'QUALIFIED'
  | 'QUALIFIED_AND_WAITLIST'
  | 'WAITLIST'
  | 'PENDING'
  | 'REJECTED'
  | 'SENT_ANY'
  | 'SENT_BOTH'
  | 'NOT_SENT'
  | 'WITH_CV'
  | 'WITHOUT_CV'
  | 'EVALUATED'
  | 'NOT_EVALUATED';

export function formatInterviewQualificationLabelAr(q?: InterviewQualificationStatus): string {
  if (q === 'qualified') return 'متأهل للمرحلة التالية';
  if (q === 'waitlist') return 'قائمة انتظار (احتياط)';
  if (q === 'rejected') return 'مستبعد (غير متأهل)';
  return 'قيد التقييم';
}

export function formatInterviewChannelStatusLabelAr(s?: CandidateChannelStatus): string {
  if (s === 'sent') return 'تم الإرسال';
  if (s === 'opened') return 'فُتح للإرسال';
  if (s === 'failed') return 'تعذر الإرسال';
  return 'بانتظار الإرسال';
}

/**
 * Resolves the exact candidate list & Arabic status title matching the user's chosen export scope
 * or active UI filters/checkbox selection (`مطابقة الحالة بالتصدير`).
 */
export function resolveCandidatesForStatusExport(params: {
  scope: InterviewExportStatusScope;
  scheduledCandidates: HrInterviewCandidateRow[];
  visibleCandidates: HrInterviewCandidateRow[];
  selectedRowIds?: Set<string>;
  activeFilterSummaryAr?: string;
}): {
  rows: HrInterviewCandidateRow[];
  statusBadgeAr: string;
} {
  const included = params.scheduledCandidates.filter((c) => c.included !== false);
  const selectedIds = params.selectedRowIds;

  switch (params.scope) {
    case 'MATCH_ACTIVE_VIEW': {
      if (selectedIds && selectedIds.size > 0) {
        const picked = params.scheduledCandidates.filter((c) => selectedIds.has(c.id));
        return {
          rows: picked,
          statusBadgeAr: `المرشحون المحددون (${picked.length})`,
        };
      }
      return {
        rows: params.visibleCandidates,
        statusBadgeAr:
          params.activeFilterSummaryAr || `المطابق للفلتر الحالي (${params.visibleCandidates.length})`,
      };
    }
    case 'SELECTED_ONLY': {
      const picked =
        selectedIds && selectedIds.size > 0
          ? params.scheduledCandidates.filter((c) => selectedIds.has(c.id))
          : [];
      return {
        rows: picked,
        statusBadgeAr: `المرشحون المحددون لوحدهم (${picked.length})`,
      };
    }
    case 'ALL_STAGE':
      return { rows: included, statusBadgeAr: `كامل المرحلة (${included.length})` };
    case 'QUALIFIED': {
      const rows = included.filter((c) => c.qualificationStatus === 'qualified');
      return { rows, statusBadgeAr: `المتأهلون (${rows.length})` };
    }
    case 'QUALIFIED_AND_WAITLIST': {
      const rows = included.filter(
        (c) => c.qualificationStatus === 'qualified' || c.qualificationStatus === 'waitlist'
      );
      return { rows, statusBadgeAr: `المتأهلون والاحتياط (${rows.length})` };
    }
    case 'WAITLIST': {
      const rows = included.filter((c) => c.qualificationStatus === 'waitlist');
      return { rows, statusBadgeAr: `قائمة الاحتياط (${rows.length})` };
    }
    case 'PENDING': {
      const rows = included.filter((c) => (c.qualificationStatus || 'pending') === 'pending');
      return { rows, statusBadgeAr: `قيد التقييم (${rows.length})` };
    }
    case 'REJECTED': {
      const rows = included.filter((c) => c.qualificationStatus === 'rejected');
      return { rows, statusBadgeAr: `المستبعدون (${rows.length})` };
    }
    case 'SENT_ANY': {
      const rows = included.filter(
        (c) =>
          c.whatsappStatus === 'sent' ||
          c.whatsappStatus === 'opened' ||
          c.emailStatus === 'sent' ||
          c.emailStatus === 'opened'
      );
      return { rows, statusBadgeAr: `تم الإرسال لهم (${rows.length})` };
    }
    case 'SENT_BOTH': {
      const rows = included.filter(
        (c) =>
          (c.whatsappStatus === 'sent' || c.whatsappStatus === 'opened') &&
          (c.emailStatus === 'sent' || c.emailStatus === 'opened')
      );
      return { rows, statusBadgeAr: `مكتمل الإرسال واتس وبريد (${rows.length})` };
    }
    case 'NOT_SENT': {
      const rows = included.filter(
        (c) =>
          c.whatsappStatus !== 'sent' &&
          c.whatsappStatus !== 'opened' &&
          c.emailStatus !== 'sent' &&
          c.emailStatus !== 'opened'
      );
      return { rows, statusBadgeAr: `بانتظار الإرسال (${rows.length})` };
    }
    case 'WITH_CV': {
      const rows = included.filter((c) => Boolean(c.cvStorageId || c.cvFileName));
      return { rows, statusBadgeAr: `المرفق لهم CV (${rows.length})` };
    }
    case 'WITHOUT_CV': {
      const rows = included.filter((c) => !c.cvStorageId && !c.cvFileName);
      return { rows, statusBadgeAr: `بدون CV (${rows.length})` };
    }
    case 'EVALUATED': {
      const rows = included.filter((c) => Boolean(c.evaluationCard || c.evaluationScore !== undefined));
      return { rows, statusBadgeAr: `المقيّمون (${rows.length})` };
    }
    case 'NOT_EVALUATED': {
      const rows = included.filter((c) => !c.evaluationCard && c.evaluationScore === undefined);
      return { rows, statusBadgeAr: `بانتظار التقييم (${rows.length})` };
    }
    default:
      return { rows: params.visibleCandidates, statusBadgeAr: `الكل (${params.visibleCandidates.length})` };
  }
}

/**
 * Maps candidate rows into enriched export records recognized by `exportService` (`hr_interview_schedule`)
 * across all 12 formats (Excel, PDF, Word, Print, CSV, TSV, HTML, XML, JSON, Markdown, PNG, WhatsApp).
 */
export function mapInterviewCandidatesForUniversalExport(
  candidates: HrInterviewCandidateRow[],
  config: HrInterviewScheduleConfig,
  stageNameAr: string,
  options?: { renumberSequentially?: boolean }
): Array<Record<string, unknown>> {
  const renumber = Boolean(options?.renumberSequentially);
  return candidates.map((c, idx) => {
    const effectiveDate = c.scheduledDate || config.interviewDate;
    const dateFormatted = `${effectiveDate} (${formatDateWithArabicDay(effectiveDate)})`;
    return {
      ...c,
      orderIndex: renumber ? idx + 1 : c.orderIndex,
      exportSeq: idx + 1,
      stageNameAr,
      qualificationLabelAr: formatInterviewQualificationLabelAr(c.qualificationStatus),
      evaluationScoreLabel: c.evaluationScore !== undefined ? `${c.evaluationScore}%` : '—',
      cvStatusLabelAr: c.cvFileName ? `مرفق (${c.cvFileName})` : c.cvStorageId ? 'مرفق ✓' : 'بدون CV',
      interviewDateLabel: dateFormatted,
      slotRangeLabelAr: `${c.startTimeAr} – ${c.endTimeAr}`,
      whatsappStatusLabelAr: formatInterviewChannelStatusLabelAr(c.whatsappStatus),
      emailStatusLabelAr: formatInterviewChannelStatusLabelAr(c.emailStatus),
      combinedNotes: [c.evaluationNotes, c.notes].filter(Boolean).join(' — '),
    };
  });
}

export function exportScheduledInterviewsXlsx(
  candidates: HrInterviewCandidateRow[],
  config: HrInterviewScheduleConfig,
  companyNameAr: string,
  entityCode = 'SAF',
  stageNameAr = 'مواعيد المعاينات المنسقة',
  statusTagAr = ''
): Uint8Array {
  const ws = buildStageWorksheet(candidates, config, stageNameAr);
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const rawTitle = statusTagAr ? `${stageNameAr} - ${statusTagAr}` : stageNameAr;
  const safeSheetName = rawTitle.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'مواعيد المعاينات';
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);

  const fileSlug = rawTitle.replace(/[\\/?*[\]:()]+/g, ' ').trim().replace(/\s+/g, '_').slice(0, 48);
  return downloadThemedXlsxWorkbook(
    wb,
    `جدول_${fileSlug}_${config.interviewDate}_${companyNameAr.slice(0, 16)}.xlsx`,
    {
      uiTheme: 'monochrome',
      entityCode,
    }
  );
}

/**
 * Exports a single multi-sheet `.xlsx` workbook where EVERY candidate status has its own dedicated worksheet:
 *  - `١_المتأهلون`
 *  - `٢_الاحتياط`
 *  - `٣_قيد_التقييم`
 *  - `٤_المستبعدون`
 *  - `٥_كامل_المرحلة`
 */
export function exportStageSegmentedByStatusWorkbookXlsx(
  candidates: HrInterviewCandidateRow[],
  config: HrInterviewScheduleConfig,
  companyNameAr: string,
  entityCode = 'SAF',
  stageNameAr = 'المرحلة الأولى'
): Uint8Array {
  const included = candidates.filter((c) => c.included !== false);
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  const segments: Array<{ sheetTitle: string; rows: HrInterviewCandidateRow[] }> = [
    {
      sheetTitle: `١_المتأهلون_${included.filter((c) => c.qualificationStatus === 'qualified').length}`,
      rows: included.filter((c) => c.qualificationStatus === 'qualified'),
    },
    {
      sheetTitle: `٢_الاحتياط_${included.filter((c) => c.qualificationStatus === 'waitlist').length}`,
      rows: included.filter((c) => c.qualificationStatus === 'waitlist'),
    },
    {
      sheetTitle: `٣_قيد_التقييم_${included.filter((c) => (c.qualificationStatus || 'pending') === 'pending').length}`,
      rows: included.filter((c) => (c.qualificationStatus || 'pending') === 'pending'),
    },
    {
      sheetTitle: `٤_المستبعدون_${included.filter((c) => c.qualificationStatus === 'rejected').length}`,
      rows: included.filter((c) => c.qualificationStatus === 'rejected'),
    },
    {
      sheetTitle: `٥_كامل_المرحلة_${included.length}`,
      rows: included,
    },
  ];

  let appended = 0;
  for (const seg of segments) {
    if (seg.rows.length === 0 && seg.sheetTitle !== `٥_كامل_المرحلة_${included.length}`) {
      continue;
    }
    const ws = buildStageWorksheet(seg.rows, config, `${stageNameAr} (${seg.sheetTitle})`);
    const safeName = seg.sheetTitle.replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
    appended += 1;
  }

  if (appended === 0) {
    const ws = buildStageWorksheet([], config, stageNameAr);
    XLSX.utils.book_append_sheet(wb, ws, 'المرحلة');
  }

  const safeStageSlug = stageNameAr.replace(/[\\/?*[\]:()]+/g, ' ').trim().replace(/\s+/g, '_').slice(0, 28);
  return downloadThemedXlsxWorkbook(
    wb,
    `مصنف_الحالات_المفصل_${safeStageSlug}_${config.interviewDate}_${companyNameAr.slice(0, 16)}.xlsx`,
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

/**
 * Counts the maximum/primary candidate count inside a stored interview batch
 * across both `stages` and top-level `candidates`.
 */
export function countStoredBatchCandidates(batch?: Partial<StoredHrInterviewBatch> | null): number {
  if (!batch) return 0;
  const topCount = Array.isArray(batch.candidates) ? batch.candidates.length : 0;
  const stageMax = Array.isArray(batch.stages)
    ? batch.stages.reduce(
        (max, st) => Math.max(max, Array.isArray(st?.candidates) ? st.candidates.length : 0),
        0
      )
    : 0;
  return Math.max(topCount, stageMax);
}

/**
 * Selects the best interview batch to display during initial or cross-device cloud hydration:
 * - Never lets an empty `0-candidate` placeholder batch hide populated batches (`> 0` candidates)
 *   on initial load or when switching devices, unless the user explicitly created/selected
 *   an empty batch in the current session (`explicitEmptyBatchSelected === true`).
 */
export function selectBestInitialInterviewBatch(
  sortedBatches: StoredHrInterviewBatch[],
  currentBatchId?: string,
  explicitEmptyBatchSelected = false
): StoredHrInterviewBatch | null {
  if (!Array.isArray(sortedBatches) || sortedBatches.length === 0) {
    return null;
  }
  const latestPopulated = sortedBatches.find((b) => countStoredBatchCandidates(b) > 0) || null;
  if (currentBatchId) {
    const matching = sortedBatches.find((b) => b.id === currentBatchId);
    if (matching) {
      if (
        countStoredBatchCandidates(matching) > 0 ||
        !latestPopulated ||
        explicitEmptyBatchSelected
      ) {
        return matching;
      }
      return latestPopulated;
    }
  }
  return latestPopulated || sortedBatches[0];
}

export type InterviewDateFilterMode =
  | 'ALL'
  | 'TODAY'
  | 'TOMORROW'
  | 'YESTERDAY'
  | 'THIS_WEEK'
  | 'CUSTOM';

export type InterviewTimePeriodFilterMode = 'ALL' | 'MORNING' | 'AFTERNOON' | 'EVENING';

export type InterviewContactFilterMode =
  | 'ALL'
  | 'COMPLETE'
  | 'HAS_PHONE'
  | 'HAS_EMAIL'
  | 'MISSING_ANY'
  | 'MISSING_BOTH';

export type InterviewStageFlowFilterMode =
  | 'ALL'
  | 'INCLUDED'
  | 'EXCLUDED'
  | 'PROMOTED'
  | 'NOT_PROMOTED';

export type InterviewLanguageFilterMode = 'ALL' | 'bilingual' | 'ar' | 'en';

export function getLocalIsoDate(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function shiftIsoDate(baseIso: string, deltaDays: number): string {
  const m = String(baseIso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m
    ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    : new Date();
  d.setDate(d.getDate() + deltaDays);
  return getLocalIsoDate(d);
}

export function extractIsoDateFromText(text?: string): string | null {
  if (!text) return null;
  const m = String(text).match(/(20\d{2})[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12]\d|3[01])/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function resolveCandidateFilterDateIso(
  candidate: Partial<HrInterviewCandidateRow> & {
    scheduledDate?: string;
    interviewDate?: string;
  },
  stageInterviewDate: string,
  hasMultipleSourceSheets = false
): string {
  const rowExplicit =
    extractIsoDateFromText(candidate.scheduledDate) ||
    extractIsoDateFromText(candidate.interviewDate);
  if (rowExplicit) return rowExplicit;
  if (hasMultipleSourceSheets) {
    const sheetDate = extractIsoDateFromText(candidate.sourceSheetName);
    if (sheetDate) return sheetDate;
  }
  return extractIsoDateFromText(stageInterviewDate) || stageInterviewDate;
}

export function matchesInterviewDateFilter(
  candidateDateIso: string,
  dateFilter: InterviewDateFilterMode,
  customDate = '',
  referenceTodayIso: string = getLocalIsoDate()
): boolean {
  if (dateFilter === 'ALL') return true;
  const normDate = extractIsoDateFromText(candidateDateIso) || candidateDateIso;
  if (!normDate) return false;
  if (dateFilter === 'TODAY') return normDate === referenceTodayIso;
  if (dateFilter === 'YESTERDAY') return normDate === shiftIsoDate(referenceTodayIso, -1);
  if (dateFilter === 'TOMORROW') return normDate === shiftIsoDate(referenceTodayIso, 1);
  if (dateFilter === 'THIS_WEEK') {
    const m = referenceTodayIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const refDate = m
      ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
      : new Date();
    const dayOfWeek = refDate.getDay(); // 0=Sun..6=Sat (Saudi calendar week)
    const weekStartIso = shiftIsoDate(referenceTodayIso, -dayOfWeek);
    const weekEndIso = shiftIsoDate(weekStartIso, 6);
    return normDate >= weekStartIso && normDate <= weekEndIso;
  }
  if (dateFilter === 'CUSTOM') {
    const targetCustom = extractIsoDateFromText(customDate) || customDate;
    return !targetCustom || normDate === targetCustom;
  }
  return true;
}

export function matchesInterviewTimePeriodFilter(
  time24: string | undefined,
  filter: InterviewTimePeriodFilterMode
): boolean {
  if (filter === 'ALL') return true;
  const mins = parseTime24ToMinutes(time24 || '09:00');
  if (filter === 'MORNING') return mins < 12 * 60;
  if (filter === 'AFTERNOON') return mins >= 12 * 60 && mins < 17 * 60;
  if (filter === 'EVENING') return mins >= 17 * 60;
  return true;
}

// ─── Selected Candidates Separation, Custom Scheduling & Reordering ───────────

export type SelectedTimeScheduleMode =
  | 'total_duration'
  | 'per_candidate_duration'
  | 'stage_duration_only';

export interface CoordinateSelectedTimeOptions {
  mode: SelectedTimeScheduleMode;
  interviewDate?: string;
  sessionStartTime?: string;
  totalDurationMinutes?: number;
  perCandidateMinutes?: number;
  bufferMinutesBetween?: number;
  arrivalLeadMinutes?: number;
  location?: string;
  interviewer?: string;
  applyLocation?: boolean;
  applyInterviewer?: boolean;
}

export interface SelectedSchedulePreviewResult {
  rows: HrInterviewCandidateRow[];
  totalSpanMinutes: number;
  endTime24: string;
  endTimeAr: string;
  averageSlotMinutes: number;
}

/**
 * Previews custom time coordination for a selected subset of candidates without mutating
 * the rest of the stage. Supports dividing a total session duration, assigning a fixed
 * duration per candidate, or overriding duration inside the current sequential stage flow.
 */
export function previewSelectedCandidatesSchedule(
  selectedRows: HrInterviewCandidateRow[],
  baseConfig: HrInterviewScheduleConfig,
  options: CoordinateSelectedTimeOptions
): SelectedSchedulePreviewResult {
  if (selectedRows.length === 0) {
    const start24 = options.sessionStartTime || baseConfig.sessionStartTime || '09:00';
    return {
      rows: [],
      totalSpanMinutes: 0,
      endTime24: start24,
      endTimeAr: formatTime24ToArabic12(start24),
      averageSlotMinutes: 0,
    };
  }

  const targetDate = options.interviewDate?.trim() || baseConfig.interviewDate;
  const start24 = options.sessionStartTime?.trim() || baseConfig.sessionStartTime || '09:00';
  const startMins = parseTime24ToMinutes(start24);
  const bufferMins = Math.max(
    0,
    Math.round(
      options.bufferMinutesBetween !== undefined
        ? options.bufferMinutesBetween
        : baseConfig.bufferMinutesBetween
    )
  );
  const leadMins = Math.max(
    0,
    Math.round(
      options.arrivalLeadMinutes !== undefined
        ? options.arrivalLeadMinutes
        : baseConfig.arrivalLeadMinutes
    )
  );
  const N = selectedRows.length;

  if (options.mode === 'stage_duration_only') {
    const fixedMins = Math.max(1, Math.round(Number(options.perCandidateMinutes) || 15));
    const updated = selectedRows.map((row) => ({
      ...row,
      included: true,
      customDurationMinutes: fixedMins,
      customScheduleLocked: false,
      customStartTime24: undefined,
      customArrivalLeadMinutes: undefined,
      scheduledDate: undefined,
      location: options.applyLocation && options.location?.trim() ? options.location.trim() : row.location,
      interviewer:
        options.applyInterviewer && options.interviewer?.trim()
          ? options.interviewer.trim()
          : row.interviewer,
    }));
    return {
      rows: updated,
      totalSpanMinutes: N * fixedMins,
      endTime24: start24,
      endTimeAr: formatTime24ToArabic12(start24),
      averageSlotMinutes: fixedMins,
    };
  }

  const totalBreaks = N > 1 ? (N - 1) * bufferMins : 0;
  const durations: number[] = [];

  if (options.mode === 'per_candidate_duration') {
    const perMins = Math.max(1, Math.round(Number(options.perCandidateMinutes) || 15));
    for (let i = 0; i < N; i += 1) {
      durations.push(perMins);
    }
  } else {
    const configuredTotal = Math.max(N, Math.round(Number(options.totalDurationMinutes) || 60));
    const availableNet = Math.max(N, configuredTotal - totalBreaks);
    for (let i = 0; i < N; i += 1) {
      const prevCum = Math.round((i * availableNet) / N);
      const nextCum = Math.round(((i + 1) * availableNet) / N);
      durations.push(Math.max(1, nextCum - prevCum));
    }
  }

  let cursor = startMins;
  let netSum = 0;
  const scheduledRows: HrInterviewCandidateRow[] = selectedRows.map((row, idx) => {
    const dur = durations[idx];
    const slotStart = cursor;
    const slotEnd = slotStart + dur;
    const arrival = slotStart - leadMins;
    cursor = slotEnd + (idx < N - 1 ? bufferMins : 0);
    netSum += dur;

    const slotStart24 = formatMinutesToTime24(slotStart);
    const slotEnd24 = formatMinutesToTime24(slotEnd);
    const arr24 = formatMinutesToTime24(arrival);

    return {
      ...row,
      included: true,
      scheduledDate: targetDate !== baseConfig.interviewDate ? targetDate : undefined,
      customScheduleLocked: true,
      customStartTime24: slotStart24,
      customDurationMinutes: dur,
      customArrivalLeadMinutes: leadMins,
      slotDurationMinutes: dur,
      startTime24: slotStart24,
      endTime24: slotEnd24,
      startTimeAr: formatTime24ToArabic12(slotStart24),
      endTimeAr: formatTime24ToArabic12(slotEnd24),
      exactArrivalTime24: arr24,
      exactArrivalTimeAr: formatTime24ToArabic12(arr24),
      exactArrivalTimeEn: formatTime24ToEnglish12(arr24),
      location: options.applyLocation && options.location?.trim() ? options.location.trim() : row.location,
      interviewer:
        options.applyInterviewer && options.interviewer?.trim()
          ? options.interviewer.trim()
          : row.interviewer,
    };
  });

  const totalSpanMinutes = netSum + totalBreaks;
  const endTime24 = formatMinutesToTime24(startMins + totalSpanMinutes);

  return {
    rows: scheduledRows,
    totalSpanMinutes,
    endTime24,
    endTimeAr: formatTime24ToArabic12(endTime24),
    averageSlotMinutes: Number((netSum / N).toFixed(1)),
  };
}

/**
 * Applies custom time coordination exclusively to the selected candidate IDs within a stage
 * and recomputes the stage schedule while keeping unlocked candidates untouched.
 */
export function coordinateTimeForSelectedCandidates(
  stageCandidates: HrInterviewCandidateRow[],
  selectedIds: ReadonlySet<string>,
  baseConfig: HrInterviewScheduleConfig,
  options: CoordinateSelectedTimeOptions
): HrInterviewCandidateRow[] {
  const picked = stageCandidates.filter((c) => selectedIds.has(c.id));
  if (picked.length === 0) {
    return scheduleInterviewsByTotalDuration(stageCandidates, baseConfig).candidates;
  }
  const preview = previewSelectedCandidatesSchedule(picked, baseConfig, options);
  const byId = new Map(preview.rows.map((r) => [r.id, r]));
  const updated = stageCandidates.map((c) => byId.get(c.id) || c);
  return scheduleInterviewsByTotalDuration(updated, baseConfig).candidates;
}

/**
 * Clears custom locked schedules and custom durations for the selected candidate IDs,
 * returning them to the stage's automatic sequential time allocation.
 */
export function unlockSelectedCandidatesSchedule(
  stageCandidates: HrInterviewCandidateRow[],
  selectedIds: ReadonlySet<string>,
  baseConfig: HrInterviewScheduleConfig
): HrInterviewCandidateRow[] {
  const updated = stageCandidates.map((c) =>
    selectedIds.has(c.id)
      ? {
          ...c,
          customScheduleLocked: false,
          customStartTime24: undefined,
          customArrivalLeadMinutes: undefined,
          customDurationMinutes: undefined,
          scheduledDate: undefined,
        }
      : c
  );
  return scheduleInterviewsByTotalDuration(updated, baseConfig).candidates;
}

/**
 * Moves all selected candidates together either to the top (`start`) or bottom (`end`)
 * of the candidate array while preserving their relative internal order.
 */
export function reorderSelectedCandidatesBlock(
  stageCandidates: HrInterviewCandidateRow[],
  selectedIds: ReadonlySet<string>,
  position: 'top' | 'bottom'
): HrInterviewCandidateRow[] {
  if (selectedIds.size === 0 || stageCandidates.length <= 1) return stageCandidates;
  const selected = stageCandidates.filter((c) => selectedIds.has(c.id));
  const others = stageCandidates.filter((c) => !selectedIds.has(c.id));
  if (selected.length === 0 || others.length === 0) return stageCandidates;
  return position === 'top' ? [...selected, ...others] : [...others, ...selected];
}

export interface SeparatedListOptions {
  listTitle: string;
  stageNameAr?: string;
  interviewDate: string;
  sessionStartTime: string;
  totalDurationMinutes: number;
  bufferMinutesBetween: number;
  arrivalLeadMinutes: number;
  defaultLocation: string;
  defaultInterviewer: string;
  senderCompanyNameAr?: string;
  senderCompanyNameEn?: string;
  messageLanguageMode?: InterviewMessageLanguageMode;
  sourceHandling: 'move' | 'copy';
  preserveStatusAndEvaluations: boolean;
  renumberSequentially: boolean;
  applyVenueToRows?: boolean;
}

/**
 * Separates selected candidates from `sourceStage` into an independent `HrInterviewStage`
 * with its own coordinated schedule, optionally removing them from `sourceStage` (`move`).
 */
export function buildSeparatedStageFromSelection(
  sourceStage: HrInterviewStage,
  selectedIds: ReadonlySet<string>,
  nextStageNumber: number,
  options: SeparatedListOptions
): {
  newStage: HrInterviewStage;
  updatedSourceStage: HrInterviewStage;
  separatedCount: number;
} {
  const selectedRows = sourceStage.candidates.filter((c) => selectedIds.has(c.id));
  const newStageId = `STAGE-${nextStageNumber}-SEP-${Date.now()}-${cryptoRandomInt(100, 999)}`;
  const stageNameAr =
    options.stageNameAr?.trim() ||
    options.listTitle.trim() ||
    `قائمة مفصولة (${selectedRows.length} مرشح)`;

  const nextConfig: HrInterviewScheduleConfig = {
    ...sourceStage.config,
    interviewDate: options.interviewDate || sourceStage.config.interviewDate,
    sessionStartTime: options.sessionStartTime || sourceStage.config.sessionStartTime || '09:00',
    totalDurationMinutes: Math.max(
      5,
      Math.round(Number(options.totalDurationMinutes) || Math.max(30, selectedRows.length * 15))
    ),
    bufferMinutesBetween: Math.max(0, Math.round(Number(options.bufferMinutesBetween) || 0)),
    arrivalLeadMinutes: Math.max(0, Math.round(Number(options.arrivalLeadMinutes) || 0)),
    defaultLocation: options.defaultLocation?.trim() || sourceStage.config.defaultLocation,
    defaultInterviewer: options.defaultInterviewer?.trim() || sourceStage.config.defaultInterviewer,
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
  };

  const clonedCandidates: HrInterviewCandidateRow[] = selectedRows.map((src, idx) => ({
    ...src,
    id: `INTV-SEP-${Date.now()}-${idx + 1}-${cryptoRandomInt(100, 999)}`,
    orderIndex: idx + 1,
    lockedOrderIndex: options.renumberSequentially ? undefined : src.lockedOrderIndex,
    included: true,
    scheduledDate: undefined,
    customScheduleLocked: false,
    customStartTime24: undefined,
    customArrivalLeadMinutes: undefined,
    customDurationMinutes: undefined,
    location:
      options.applyVenueToRows || options.defaultLocation?.trim() !== sourceStage.config.defaultLocation
        ? nextConfig.defaultLocation
        : src.location || nextConfig.defaultLocation,
    interviewer:
      options.applyVenueToRows || options.defaultInterviewer?.trim() !== sourceStage.config.defaultInterviewer
        ? nextConfig.defaultInterviewer
        : src.interviewer || nextConfig.defaultInterviewer,
    sourceSheetName: src.sourceSheetName || sourceStage.stageNameAr,
    qualificationStatus: options.preserveStatusAndEvaluations
      ? src.qualificationStatus || 'pending'
      : 'pending',
    evaluationScore: options.preserveStatusAndEvaluations ? src.evaluationScore : undefined,
    evaluationNotes: options.preserveStatusAndEvaluations ? src.evaluationNotes : '',
    evaluationCard: options.preserveStatusAndEvaluations ? src.evaluationCard : undefined,
    promotedToStageId: undefined,
    whatsappStatus: options.preserveStatusAndEvaluations ? src.whatsappStatus : 'idle',
    whatsappSentAt: options.preserveStatusAndEvaluations ? src.whatsappSentAt : undefined,
    emailStatus: options.preserveStatusAndEvaluations ? src.emailStatus : 'idle',
    emailSentAt: options.preserveStatusAndEvaluations ? src.emailSentAt : undefined,
    emailReferenceNo: options.preserveStatusAndEvaluations ? src.emailReferenceNo : undefined,
  }));

  const scheduledCandidates = scheduleInterviewsByTotalDuration(clonedCandidates, nextConfig).candidates;

  const newStage: HrInterviewStage = {
    id: newStageId,
    stageNumber: nextStageNumber,
    stageNameAr,
    parentStageId: sourceStage.id,
    fileName: options.listTitle.trim() || `مفصول من ${sourceStage.stageNameAr}`,
    config: nextConfig,
    candidates: scheduledCandidates,
    createdAt: new Date().toISOString(),
  };

  const remainingSourceCandidates =
    options.sourceHandling === 'move'
      ? scheduleInterviewsByTotalDuration(
          sourceStage.candidates.filter((c) => !selectedIds.has(c.id)),
          sourceStage.config
        ).candidates
      : sourceStage.candidates;

  const updatedSourceStage: HrInterviewStage = {
    ...sourceStage,
    candidates: remainingSourceCandidates,
  };

  return {
    newStage,
    updatedSourceStage,
    separatedCount: scheduledCandidates.length,
  };
}

/**
 * Separates selected candidates into a completely standalone `StoredHrInterviewBatch`
 * (`قائمة محفوظة مستقلة`) with its own stage, schedule configuration, and saved batch record.
 */
export function buildSeparatedBatchFromSelection(
  companyId: string,
  sourceStage: HrInterviewStage,
  selectedIds: ReadonlySet<string>,
  options: SeparatedListOptions,
  workspaceScope: InterviewWorkspaceScope = 'hr'
): {
  newBatch: StoredHrInterviewBatch;
  updatedSourceStage: HrInterviewStage;
  separatedCount: number;
} {
  const { newStage, updatedSourceStage, separatedCount } = buildSeparatedStageFromSelection(
    sourceStage,
    selectedIds,
    1,
    {
      ...options,
      stageNameAr: options.stageNameAr?.trim() || getSuggestedStageNameAr(1),
    }
  );

  const nowIso = new Date().toISOString();
  const prefix = workspaceScope === 'executive' ? 'EXEC' : 'HR';
  const batchId = `${prefix}-INTV-BATCH-${companyId || 'SAF'}-${Date.now()}-${cryptoRandomInt(100, 999)}`;
  const batchTitle =
    options.listTitle.trim() ||
    `قائمة منفصلة — ${sourceStage.stageNameAr} (${separatedCount} مرشح)`;

  const newBatch: StoredHrInterviewBatch = {
    id: batchId,
    company_id: companyId || 'SAF',
    title: batchTitle,
    fileName: batchTitle,
    config: newStage.config,
    candidates: newStage.candidates,
    stages: [newStage],
    activeStageId: newStage.id,
    updated_at: nowIso,
    created_at: nowIso,
  };

  return {
    newBatch,
    updatedSourceStage,
    separatedCount,
  };
}

/**
 * Clones and merges selected candidates into an existing target stage (within the same batch
 * or another saved batch), deduplicating safely and recomputing target stage times.
 */
export function mergeSelectedCandidatesIntoStage(
  targetStage: HrInterviewStage,
  selectedRows: HrInterviewCandidateRow[],
  options: {
    preserveStatusAndEvaluations: boolean;
    sourceLabel?: string;
    deduplicate?: boolean;
  }
): {
  updatedTargetStage: HrInterviewStage;
  addedCount: number;
  updatedDuplicatesCount: number;
} {
  const incomingClones: HrInterviewCandidateRow[] = selectedRows.map((src, idx) => ({
    ...src,
    id: `INTV-XFER-${Date.now()}-${idx + 1}-${cryptoRandomInt(100, 999)}`,
    lockedOrderIndex: undefined,
    included: true,
    scheduledDate: undefined,
    customScheduleLocked: false,
    customStartTime24: undefined,
    customArrivalLeadMinutes: undefined,
    customDurationMinutes: undefined,
    sourceSheetName: src.sourceSheetName || options.sourceLabel || targetStage.fileName,
    qualificationStatus: options.preserveStatusAndEvaluations
      ? src.qualificationStatus || 'pending'
      : 'pending',
    evaluationScore: options.preserveStatusAndEvaluations ? src.evaluationScore : undefined,
    evaluationNotes: options.preserveStatusAndEvaluations ? src.evaluationNotes : '',
    evaluationCard: options.preserveStatusAndEvaluations ? src.evaluationCard : undefined,
    promotedToStageId: undefined,
    whatsappStatus: options.preserveStatusAndEvaluations ? src.whatsappStatus : 'idle',
    whatsappSentAt: options.preserveStatusAndEvaluations ? src.whatsappSentAt : undefined,
    emailStatus: options.preserveStatusAndEvaluations ? src.emailStatus : 'idle',
    emailSentAt: options.preserveStatusAndEvaluations ? src.emailSentAt : undefined,
    emailReferenceNo: options.preserveStatusAndEvaluations ? src.emailReferenceNo : undefined,
  }));

  const { merged, addedCount, updatedDuplicatesCount } = mergeCandidateListsDeduplicated(
    targetStage.candidates,
    incomingClones,
    options.deduplicate !== false
  );

  const scheduledMerged = scheduleInterviewsByTotalDuration(merged, targetStage.config).candidates;
  return {
    updatedTargetStage: {
      ...targetStage,
      candidates: scheduledMerged,
    },
    addedCount,
    updatedDuplicatesCount,
  };
}

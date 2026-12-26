/**
 * Unified Ewaa Housing Operations & Bi-Directional Real-Time Sync Engine
 * Powers BOTH:
 *  1. `kas-erp.com` (Main KAS Enterprise ERP — Shelter & Ewaa Suite)
 *  2. `ewaa.kas-erp.com` & `housing.kas-erp.com` (Standalone Ewaa Housing Portal)
 *
 * Enforces all `ewaa-workflow-engine-guard` invariants with instantaneous 2-way sync.
 */

import * as XLSX from 'xlsx';
import { supabase, isDummySupabase, isSupabaseRealtimeAvailable, hasActiveSupabaseAuthSession } from './supabaseClient';
import { realErpDataStore } from './realErpDataStore';
import { shelterTransferStore } from './shelterTransferStore';
import {
  type BelongingInput,
  belongingKinds,
  parseIntakeBelongings,
  reconcileExitBelongings,
} from './ewaaHousingEngine';
import { cryptoRandomInt } from '../utils/securitySanitizers';
import { authService } from './authService';
import type { GroupOfficeId, WorkerProfile } from '../types/shelterTransferSuite';

export type EwaaEvidenceVerificationStatus =
  | 'missing'
  | 'uploaded_pending_review'
  | 'verified';

export interface EwaaJourneyEvidenceRecord {
  id: string;
  company_id: string;
  worker_id: string;
  worker_name: string;
  passport_number: string;
  journey_number: number;
  stage_key: string;
  requirement_key: string;
  requirement_label_ar: string;
  verification_status: EwaaEvidenceVerificationStatus;
  official_reference_no: string;
  file_name: string;
  file_mime_type: string;
  file_size_bytes: number;
  uploaded_by: string;
  verified_by?: string;
  verified_at?: string;
  notes: string;
  source_portal: string;
  created_at: string;
  updated_at: string;
}

export interface EwaaBelongingsAndSlaRecord {
  id: string;
  company_id: string;
  worker_id: string;
  worker_name: string;
  passport_number: string;
  journey_number: number;
  belongings_json: BelongingInput[];
  handed_over_keys: string[];
  cash_amount_sar: number;
  passport_custody_holder: string;
  health_priority_flag: boolean;
  health_priority_note: string;
  stage_entered_at: string;
  housing_entered_at: string;
  sla_paused: boolean;
  sla_pause_reason: string;
  sla_paused_by?: string;
  sla_paused_at?: string;
  closed_housing_verified: boolean;
  departure_confirmed: boolean;
  departure_flight_no: string;
  departure_date: string;
  return_report_ref: string;
  source_portal: string;
  created_at: string;
  updated_at: string;
}

export interface EwaaAzhelhaCaseRecord {
  id: string;
  case_code: string;
  company_id: string;
  office_code: GroupOfficeId;
  worker_id: string;
  worker_name: string;
  passport_number: string;
  customer_name: string;
  customer_phone: string;
  contract_ref_no: string;
  confirmed_handover_date: string;
  guarantee_90_ends_at: string;
  relationship_24m_ends_at: string;
  service_category: string;
  insurer_name: string;
  claim_status: string;
  specialist_name: string;
  status: string;
  notes: string;
  source_portal: string;
  created_at: string;
  updated_at: string;
}

export interface EwaaAuditLogRecord {
  id: string;
  company_id: string;
  worker_id: string;
  worker_name: string;
  action_type: string;
  stage_from: string;
  stage_to: string;
  actor_name: string;
  actor_email: string;
  source_portal: string;
  summary_ar: string;
  created_at: string;
}

export type EwaaWorkerScopeTab = 'inside' | 'exited' | 'never_entered' | 'all';

export const EWAA_STAY_ALERT_THRESHOLD_DAYS = 20;

export function detectCurrentPortalLabel(): string {
  if (typeof window === 'undefined' || !window.location?.hostname) {
    return 'kas-erp.com';
  }
  return window.location.hostname.toLowerCase();
}

function broadcastLocalCrossTabChange(table: string): void {
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const bc = new BroadcastChannel('kas-ewaa-sync-v1');
      bc.postMessage({ table, ts: Date.now(), portal: detectCurrentPortalLabel() });
      bc.close();
    } catch {
      // ignore unsupported contexts
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('ewaa-realtime-sync-update', {
        detail: { table, ts: Date.now(), portal: detectCurrentPortalLabel() },
      })
    );
  }
}

export async function appendEwaaAuditLog(params: {
  workerId: string;
  workerName: string;
  actionType: string;
  stageFrom?: string;
  stageTo?: string;
  actorName: string;
  actorEmail?: string;
  summaryAr: string;
}): Promise<EwaaAuditLogRecord> {
  const nowIso = new Date().toISOString();
  const entry: EwaaAuditLogRecord = {
    id: `EWAA-AUD-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    company_id: 'DAR',
    worker_id: params.workerId,
    worker_name: params.workerName,
    action_type: params.actionType,
    stage_from: params.stageFrom || '',
    stage_to: params.stageTo || '',
    actor_name: params.actorName || 'مشرف العمليات',
    actor_email: params.actorEmail || '',
    source_portal: detectCurrentPortalLabel(),
    summary_ar: params.summaryAr,
    created_at: nowIso,
  };
  await realErpDataStore.addRecord<EwaaAuditLogRecord>('ewaa_audit_logs', entry);
  broadcastLocalCrossTabChange('ewaa_audit_logs');
  return entry;
}

export async function loadAllEwaaUnifiedRecords(): Promise<{
  evidences: EwaaJourneyEvidenceRecord[];
  ledgers: EwaaBelongingsAndSlaRecord[];
  azhelhaCases: EwaaAzhelhaCaseRecord[];
  auditLogs: EwaaAuditLogRecord[];
}> {
  const [evidences, ledgers, azhelhaCases, auditLogs] = await Promise.all([
    realErpDataStore.getRecords<EwaaJourneyEvidenceRecord>('ewaa_journey_evidences', [], 'all'),
    realErpDataStore.getRecords<EwaaBelongingsAndSlaRecord>(
      'ewaa_belongings_and_sla_ledger',
      [],
      'all'
    ),
    realErpDataStore.getRecords<EwaaAzhelhaCaseRecord>('ewaa_azhelha_cases', [], 'all'),
    realErpDataStore.getRecords<EwaaAuditLogRecord>('ewaa_audit_logs', [], 'all'),
  ]);
  return {
    evidences: Array.isArray(evidences) ? evidences : [],
    ledgers: Array.isArray(ledgers) ? ledgers : [],
    azhelhaCases: Array.isArray(azhelhaCases) ? azhelhaCases : [],
    auditLogs: Array.isArray(auditLogs) ? auditLogs : [],
  };
}

/**
 * Guardrail #2: `register_journey_evidence`
 * Uploading an attachment sets status strictly to `uploaded_pending_review` (NEVER auto-verified)
 * and requires an official document reference number.
 */
export async function registerJourneyEvidence(params: {
  workerId: string;
  workerName: string;
  passportNumber: string;
  journeyNumber?: number;
  stageKey: string;
  requirementKey: string;
  requirementLabelAr: string;
  officialReferenceNo: string;
  fileName: string;
  fileMimeType?: string;
  fileSizeBytes?: number;
  uploadedBy: string;
  notes?: string;
}): Promise<EwaaJourneyEvidenceRecord> {
  const cleanRef = String(params.officialReferenceNo || '').trim();
  if (!cleanRef) {
    throw new Error('الرقم المرجعي الرسمي للمستند إلزامي لتسجيل الإثبات في المرحلة.');
  }
  const cleanFile = String(params.fileName || '').trim();
  if (!cleanFile) {
    throw new Error('يجب إرفاق ملف المستند الفعلي قبل تسجيل الإثبات.');
  }

  const nowIso = new Date().toISOString();
  const record: EwaaJourneyEvidenceRecord = {
    id: `EWAA-EV-${params.workerId}-${params.requirementKey}-${params.journeyNumber || 1}`,
    company_id: 'DAR',
    worker_id: params.workerId,
    worker_name: params.workerName,
    passport_number: params.passportNumber,
    journey_number: params.journeyNumber || 1,
    stage_key: params.stageKey,
    requirement_key: params.requirementKey,
    requirement_label_ar: params.requirementLabelAr,
    verification_status: 'uploaded_pending_review',
    official_reference_no: cleanRef,
    file_name: cleanFile,
    file_mime_type: params.fileMimeType || 'application/pdf',
    file_size_bytes: params.fileSizeBytes || 0,
    uploaded_by: params.uploadedBy || 'موظف الإيواء',
    notes: String(params.notes || '').trim(),
    source_portal: detectCurrentPortalLabel(),
    created_at: nowIso,
    updated_at: nowIso,
  };

  await realErpDataStore.addRecord<EwaaJourneyEvidenceRecord>('ewaa_journey_evidences', record);
  await appendEwaaAuditLog({
    workerId: params.workerId,
    workerName: params.workerName,
    actionType: 'REGISTER_JOURNEY_EVIDENCE',
    stageFrom: params.stageKey,
    stageTo: params.stageKey,
    actorName: params.uploadedBy,
    summaryAr: `رفع إثبات (${params.requirementLabelAr}) برقم مرجعي (${cleanRef}) — الحالة: مرفوع بانتظار المراجعة.`,
  });
  broadcastLocalCrossTabChange('ewaa_journey_evidences');
  return record;
}

/**
 * Guardrail #2b: Explicit reviewer/supervisor verification of uploaded evidence (`مؤكد`).
 */
export async function verifyJourneyEvidence(params: {
  evidence: EwaaJourneyEvidenceRecord;
  verifiedBy: string;
}): Promise<EwaaJourneyEvidenceRecord> {
  if (params.evidence.verification_status === 'missing' || !params.evidence.file_name) {
    throw new Error('لا يمكن اعتماد مستند غير مرفق فعلياً.');
  }
  const nowIso = new Date().toISOString();
  const updated: EwaaJourneyEvidenceRecord = {
    ...params.evidence,
    verification_status: 'verified',
    verified_by: params.verifiedBy || 'مشرف الإيواء والتدقيق',
    verified_at: nowIso,
    source_portal: detectCurrentPortalLabel(),
    updated_at: nowIso,
  };
  await realErpDataStore.addRecord<EwaaJourneyEvidenceRecord>('ewaa_journey_evidences', updated);
  await appendEwaaAuditLog({
    workerId: updated.worker_id,
    workerName: updated.worker_name,
    actionType: 'VERIFY_JOURNEY_EVIDENCE',
    stageFrom: updated.stage_key,
    stageTo: updated.stage_key,
    actorName: params.verifiedBy,
    summaryAr: `تأكيد واعتماد صحة مستند (${updated.requirement_label_ar}) المرجع (${updated.official_reference_no}).`,
  });
  broadcastLocalCrossTabChange('ewaa_journey_evidences');
  return updated;
}

/**
 * Guardrail #3: Fact edits preserve `stage_entered_at` & `housing_entered_at` (timers NEVER reset on fact edit).
 */
export async function upsertWorkerBelongingsAndHealthLedger(params: {
  existing?: EwaaBelongingsAndSlaRecord;
  workerId: string;
  workerName: string;
  passportNumber: string;
  belongingsInput: BelongingInput[];
  handedOverKeys?: string[];
  healthPriorityFlag: boolean;
  healthPriorityNote?: string;
  actorName: string;
}): Promise<EwaaBelongingsAndSlaRecord> {
  const validatedBelongings = parseIntakeBelongings(params.belongingsInput);
  const cashRow = validatedBelongings.find((b) => b.item_key === 'cash');
  const passportRow = validatedBelongings.find((b) => b.item_key === 'passport');
  const nowIso = new Date().toISOString();
  const prev = params.existing;

  const next: EwaaBelongingsAndSlaRecord = {
    id: prev?.id || `EWAA-LEDGER-${params.workerId}`,
    company_id: 'DAR',
    worker_id: params.workerId,
    worker_name: params.workerName,
    passport_number: params.passportNumber,
    journey_number: prev?.journey_number || 1,
    belongings_json: validatedBelongings,
    handed_over_keys: params.handedOverKeys ?? prev?.handed_over_keys ?? [],
    cash_amount_sar: Number(cashRow?.amount || 0),
    passport_custody_holder: passportRow?.custody || 'unknown',
    health_priority_flag: Boolean(params.healthPriorityFlag),
    health_priority_note: String(params.healthPriorityNote || '').trim(),
    // Invariant: NEVER reset stage_entered_at or housing_entered_at when editing facts/belongings!
    stage_entered_at: prev?.stage_entered_at || nowIso,
    housing_entered_at: prev?.housing_entered_at || nowIso,
    sla_paused: prev?.sla_paused || false,
    sla_pause_reason: prev?.sla_pause_reason || '',
    sla_paused_by: prev?.sla_paused_by,
    sla_paused_at: prev?.sla_paused_at,
    closed_housing_verified: prev?.closed_housing_verified || false,
    departure_confirmed: prev?.departure_confirmed || false,
    departure_flight_no: prev?.departure_flight_no || '',
    departure_date: prev?.departure_date || '',
    return_report_ref: prev?.return_report_ref || '',
    source_portal: detectCurrentPortalLabel(),
    created_at: prev?.created_at || nowIso,
    updated_at: nowIso,
  };

  await realErpDataStore.addRecord<EwaaBelongingsAndSlaRecord>(
    'ewaa_belongings_and_sla_ledger',
    next
  );
  await appendEwaaAuditLog({
    workerId: params.workerId,
    workerName: params.workerName,
    actionType: 'UPDATE_BELONGINGS_AND_HEALTH_PRIORITY',
    actorName: params.actorName,
    summaryAr: `تحديث جرد العهد والجواز (${passportRow?.custody || 'غير محدد'})${
      next.health_priority_flag ? ` • تفعيل أولوية صحية غير معطلة للمسار (${next.health_priority_note || 'متابعة طبية'})` : ''
    }.`,
  });
  broadcastLocalCrossTabChange('ewaa_belongings_and_sla_ledger');
  return next;
}

/**
 * Guardrail #3b: Supervisor-only SLA Pause/Resume with mandatory reason while 20-day housing stay keeps ticking.
 */
export async function toggleSupervisorSlaPause(params: {
  ledger: EwaaBelongingsAndSlaRecord;
  pause: boolean;
  reason: string;
  supervisorName: string;
}): Promise<EwaaBelongingsAndSlaRecord> {
  const cleanReason = String(params.reason || '').trim();
  if (params.pause && cleanReason.length < 4) {
    throw new Error('سبب الإيقاف المؤقت إلزامي (استثناء إشرافي موثق)؛ عداد الإقامة الداخلية يستمر.');
  }
  const nowIso = new Date().toISOString();
  const updated: EwaaBelongingsAndSlaRecord = {
    ...params.ledger,
    sla_paused: params.pause,
    sla_pause_reason: params.pause ? cleanReason : '',
    sla_paused_by: params.pause ? params.supervisorName : undefined,
    sla_paused_at: params.pause ? nowIso : undefined,
    source_portal: detectCurrentPortalLabel(),
    updated_at: nowIso,
  };
  await realErpDataStore.addRecord<EwaaBelongingsAndSlaRecord>(
    'ewaa_belongings_and_sla_ledger',
    updated
  );
  await appendEwaaAuditLog({
    workerId: updated.worker_id,
    workerName: updated.worker_name,
    actionType: params.pause ? 'SUPERVISOR_PAUSE_SLA' : 'SUPERVISOR_RESUME_SLA',
    actorName: params.supervisorName,
    summaryAr: params.pause
      ? `استثناء إشرافي: إيقاف مؤقت لمهلة المرحلة بسبب (${cleanReason}) مع استمرار عداد المكوث بالسكن.`
      : `استئناف مهلة المرحلة الإجرائية بواسطة (${params.supervisorName}).`,
  });
  broadcastLocalCrossTabChange('ewaa_belongings_and_sla_ledger');
  return updated;
}

/**
 * Guardrail #4: Enforce closed housing & belongings reconciliation BEFORE confirming departure.
 */
export async function confirmClosedHousingAndDeparture(params: {
  ledger: EwaaBelongingsAndSlaRecord;
  handedOverKeys: string[];
  closeHousingVerified: boolean;
  confirmActualDeparture: boolean;
  flightNo: string;
  departureDate: string;
  actorName: string;
}): Promise<EwaaBelongingsAndSlaRecord> {
  const belongingsCheck = reconcileExitBelongings(
    params.ledger.belongings_json || [],
    params.handedOverKeys
  );
  if (!belongingsCheck.canExitCleanly) {
    throw new Error(belongingsCheck.summaryAr);
  }
  if (params.confirmActualDeparture && !params.closeHousingVerified) {
    throw new Error('ممنوع تأكيد المغادرة النهائية قبل إغلاق ملف السكن وتوثيق تسليم العهد أولاً.');
  }
  if (params.confirmActualDeparture && !String(params.flightNo || '').trim()) {
    throw new Error('رقم الرحلة وتاريخ المغادرة إلزاميان لتأكيد المغادرة من المطار.');
  }

  const nowIso = new Date().toISOString();
  const updated: EwaaBelongingsAndSlaRecord = {
    ...params.ledger,
    handed_over_keys: params.handedOverKeys,
    closed_housing_verified: params.closeHousingVerified,
    departure_confirmed: params.confirmActualDeparture,
    departure_flight_no: String(params.flightNo || '').trim(),
    departure_date: params.departureDate || nowIso.slice(0, 10),
    source_portal: detectCurrentPortalLabel(),
    updated_at: nowIso,
  };
  await realErpDataStore.addRecord<EwaaBelongingsAndSlaRecord>(
    'ewaa_belongings_and_sla_ledger',
    updated
  );
  await appendEwaaAuditLog({
    workerId: updated.worker_id,
    workerName: updated.worker_name,
    actionType: params.confirmActualDeparture ? 'CONFIRM_AIRPORT_DEPARTURE' : 'CLOSE_HOUSING_GATE',
    actorName: params.actorName,
    summaryAr: params.confirmActualDeparture
      ? `تأكيد المغادرة الفعلية عبر الرحلة (${updated.departure_flight_no}) بعد إغلاق السكن وتسليم كافة الأمانات.`
      : `إغلاق ملف الإقامة بالسكن وتوثيق تسليم الأمانات استعداداً للمطار (الرحلة تبقى نشطة حتى إثبات المغادرة).`,
  });
  broadcastLocalCrossTabChange('ewaa_belongings_and_sla_ledger');
  return updated;
}

/**
 * Guardrail #4b: Returning from airport OR from service-transfer trial requires an official return report
 * and starts a NEW journey (`journey_number + 1`) while preserving historical journeys.
 */
export async function recordOfficialReturnAndStartNewJourney(params: {
  ledger: EwaaBelongingsAndSlaRecord;
  returnSource: 'airport' | 'transfer_trial';
  officialReturnReportNo: string;
  returnReasonAr: string;
  actorName: string;
}): Promise<EwaaBelongingsAndSlaRecord> {
  const reportNo = String(params.officialReturnReportNo || '').trim();
  if (!reportNo) {
    throw new Error('رقم محضر العودة الرسمي إلزامي لإعادة استلام العاملة وبدء رحلة إيواء جديدة.');
  }
  const nowIso = new Date().toISOString();
  const nextJourneyNo = (params.ledger.journey_number || 1) + 1;

  const updated: EwaaBelongingsAndSlaRecord = {
    ...params.ledger,
    journey_number: nextJourneyNo,
    stage_entered_at: nowIso,
    housing_entered_at: nowIso,
    closed_housing_verified: false,
    departure_confirmed: false,
    return_report_ref: reportNo,
    source_portal: detectCurrentPortalLabel(),
    updated_at: nowIso,
  };

  await realErpDataStore.addRecord<EwaaBelongingsAndSlaRecord>(
    'ewaa_belongings_and_sla_ledger',
    updated
  );
  await appendEwaaAuditLog({
    workerId: updated.worker_id,
    workerName: updated.worker_name,
    actionType: 'RETURN_NEW_JOURNEY_STARTED',
    stageFrom: params.returnSource === 'airport' ? 'المطار' : 'تجربة نقل الخدمات',
    stageTo: `رحلة إيواء جديدة رقم #${nextJourneyNo}`,
    actorName: params.actorName,
    summaryAr: `بدء رحلة جديدة (#${nextJourneyNo}) بموجب محضر عودة رسمي (${reportNo}) من (${
      params.returnSource === 'airport' ? 'المطار' : 'فترة تجربة نقل الخدمات'
    }) — السبب: ${params.returnReasonAr || 'إعادة تقييم'} (مع حفظ سجل الرحلة السابقة #${nextJourneyNo - 1}).`,
  });
  broadcastLocalCrossTabChange('ewaa_belongings_and_sla_ledger');
  return updated;
}

/**
 * Azhelha Post-Recruitment Service Contract:
 * Strictly anchored to a confirmed actual customer handover date (`confirmedHandoverDate`).
 */
export async function createAzhelhaPostHandoverCase(params: {
  officeCode: GroupOfficeId;
  workerId: string;
  workerName: string;
  passportNumber: string;
  customerName: string;
  customerPhone: string;
  contractRefNo: string;
  confirmedHandoverDate: string;
  serviceCategory: string;
  insurerName?: string;
  claimStatus?: string;
  specialistName: string;
  notes?: string;
}): Promise<EwaaAzhelhaCaseRecord> {
  if (!params.confirmedHandoverDate) {
    throw new Error(
      'تاريخ التسليم الفعلي المؤكد للعميل إلزامي لبدء متابعة ضمان الـ 90 يوماً وعلاقة الـ 24 شهراً (لا يُفترض تلقائياً من تاريخ العقد أو المطار).'
    );
  }
  const baseDate = new Date(params.confirmedHandoverDate);
  if (Number.isNaN(baseDate.getTime())) {
    throw new Error('تاريخ التسليم الفعلي غير صالح.');
  }
  const d90 = new Date(baseDate.getTime() + 90 * 86400_000).toISOString().slice(0, 10);
  const d24m = new Date(baseDate.getTime() + 730 * 86400_000).toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  const caseCode = `AZH-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;

  const record: EwaaAzhelhaCaseRecord = {
    id: `EWAA-AZH-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    case_code: caseCode,
    company_id: 'DAR',
    office_code: params.officeCode || 'SAF',
    worker_id: params.workerId,
    worker_name: params.workerName,
    passport_number: params.passportNumber,
    customer_name: params.customerName,
    customer_phone: params.customerPhone,
    contract_ref_no: params.contractRefNo,
    confirmed_handover_date: params.confirmedHandoverDate,
    guarantee_90_ends_at: d90,
    relationship_24m_ends_at: d24m,
    service_category: params.serviceCategory || 'متابعة تجربة وتوجيه',
    insurer_name: String(params.insurerName || '').trim(),
    claim_status: params.claimStatus || 'لا توجد مطالبة تأمينية',
    specialist_name: params.specialistName || 'أخصائي خدمات أزهلها',
    status: 'نشطة تحت المتابعة',
    notes: String(params.notes || '').trim(),
    source_portal: detectCurrentPortalLabel(),
    created_at: nowIso,
    updated_at: nowIso,
  };

  await realErpDataStore.addRecord<EwaaAzhelhaCaseRecord>('ewaa_azhelha_cases', record);
  await appendEwaaAuditLog({
    workerId: params.workerId,
    workerName: params.workerName,
    actionType: 'OPEN_AZHELHA_CASE',
    actorName: params.specialistName,
    summaryAr: `فتح ملف خدمات ما بعد الاستقدام «أزهلها» (${caseCode}) للعميل (${params.customerName}) استناداً لتسليم فعلي بتاريخ (${params.confirmedHandoverDate}) • نهاية ضمان 90 يوماً: ${d90}.`,
  });
  broadcastLocalCrossTabChange('ewaa_azhelha_cases');
  return record;
}

/**
 * Classifies a worker into one of the 4 canonical `ewaa` `/workers` scope tabs:
 * `inside` (`داخل السكن`), `exited` (`خارج السكن`), `never_entered` (`لم يدخلن السكن`), `all` (`جميع الملفات`).
 */
export function classifyWorkerHousingScope(
  worker: WorkerProfile,
  hasAnyAccommodationRecord: boolean
): 'inside' | 'exited' | 'never_entered' {
  const status = String(worker.operationalStatus || '');
  if (
    status === 'داخل السكن' ||
    status === 'تحت التقييم' ||
    status === 'متاحة لنقل الخدمات' ||
    status === 'محجوزة' ||
    status === 'بانتظار الاتفاقية' ||
    status === 'جاهزة للتسليم' ||
    status === 'عادت من العميل' ||
    status === 'مرحلة الترحيل'
  ) {
    return 'inside';
  }
  if (
    status === 'خرجت للعميل' ||
    status === 'بانتظار نقل الخدمات' ||
    status === 'تم نقل الخدمات' ||
    status === 'مغلق' ||
    hasAnyAccommodationRecord
  ) {
    return 'exited';
  }
  return 'never_entered';
}

export function calculateHousingStayDays(housingEnteredAtIso?: string): number {
  if (!housingEnteredAtIso) return 0;
  const ms = Date.now() - new Date(housingEnteredAtIso).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

/**
 * Auto-Passport-Deduplicated Spreadsheet Roster Import (`auto_passport_dedupe`).
 */
export async function importEwaaWorkersFromFileDeduplicated(
  file: File,
  defaultOffice: GroupOfficeId = 'SAF',
  actorName = 'مشرف الإيواء'
): Promise<{ imported: number; skippedDuplicates: number }> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const existingPassports = new Set(
    shelterTransferStore
      .getWorkers()
      .map((w) => String(w.passportNumber || '').trim().toUpperCase())
      .filter(Boolean)
  );

  let imported = 0;
  let skippedDuplicates = 0;

  for (const r of rawRows) {
    const name = String(
      r['اسم العاملة'] || r['الاسم'] || r['full_name'] || r['worker_name'] || r['Name'] || ''
    ).trim();
    const passport = String(
      r['رقم الجواز'] || r['الجواز'] || r['passport_number'] || r['Passport'] || ''
    )
      .trim()
      .toUpperCase();
    const nationality = String(
      r['الجنسية'] || r['nationality'] || r['Nationality'] || 'غير محدد'
    ).trim();
    const shelterBranch = String(
      r['المقر'] || r['مقر الإيواء'] || r['shelter_location'] || ''
    ).trim() || 'غير محدد';

    if (!name) continue;
    if (passport && existingPassports.has(passport)) {
      skippedDuplicates += 1;
      continue;
    }
    if (passport) existingPassports.add(passport);

    const intakeRes = shelterTransferStore.intakeWorkerWithEwaaFacts({
      fullNameAr: name,
      nationality,
      passportNumber: passport,
      originalOfficeId: defaultOffice,
      shelterBranch,
      sponsorName: String(r['الكفيل'] || r['اسم الكفيل'] || '') || undefined,
      receivingEmployee: actorName,
      observationInput: {
        source: 'employer',
        worker_intent: 'undecided',
        employer_intent: 'undecided',
        reported_refusal: 'unknown',
        refusing_party: 'unknown',
        unpaid_wages: 'unknown',
        salary_amount: '',
        passport_available: passport ? 'yes' : 'unknown',
        passport_valid: passport ? 'yes' : 'unknown',
        residency_issue: 'unknown',
        medical_concern: 'no',
        belongings: belongingKinds.map((k) => ({
          item_key: k.key,
          custody: k.key === 'passport' && passport ? 'office_deposit' : 'unknown',
          description: '',
          amount: null,
        })),
      },
    });

    if (intakeRes.success && intakeRes.worker) {
      await upsertWorkerBelongingsAndHealthLedger({
        workerId: intakeRes.worker.id,
        workerName: intakeRes.worker.fullNameAr,
        passportNumber: intakeRes.worker.passportNumber,
        belongingsInput: belongingKinds.map((k) => ({
          item_key: k.key,
          custody: k.key === 'passport' && passport ? 'office_deposit' : 'unknown',
          description: '',
          amount: null,
        })),
        healthPriorityFlag: false,
        actorName,
      });
      imported += 1;
    }
  }

  broadcastLocalCrossTabChange('shelter_workers');
  return { imported, skippedDuplicates };
}

export async function dispatchDailyEwaaStagesEmailReport(params: {
  recipientEmail: string;
  senderEmail?: string;
  senderName?: string;
}): Promise<{ ok: boolean; messageId?: string; errorAr?: string }> {
  const workers = shelterTransferStore.getWorkers();
  const { ledgers, evidences } = await loadAllEwaaUnifiedRecords();
  const ledgerByWorker = new Map(ledgers.map((l) => [l.worker_id, l]));

  const insideWorkers = workers.filter(
    (w) => classifyWorkerHousingScope(w, true) === 'inside'
  );
  const over20Days = insideWorkers.filter((w) => {
    const l = ledgerByWorker.get(w.id);
    return calculateHousingStayDays(l?.housing_entered_at || w.initialShelterEntryDate) >=
      EWAA_STAY_ALERT_THRESHOLD_DAYS;
  });
  const pendingEvidences = evidences.filter(
    (e) => e.verification_status === 'uploaded_pending_review'
  );

  const lines = [
    'التقرير التشغيلي اليومي لمنظومة الإيواء والتسكين ونقل الخدمات (Ewaa Unified Operations)',
    `تاريخ التقرير: ${new Date().toLocaleString('ar-SA')}`,
    `البوابة المُصدِرة: ${detectCurrentPortalLabel()}`,
    '------------------------------------------------------------',
    `• إجمالي ملفات العاملات بالسجل الموحد: ${workers.length}`,
    `• داخل السكن حالياً: ${insideWorkers.length}`,
    `• تجاوزن حد الإقامة الداخلي (${EWAA_STAY_ALERT_THRESHOLD_DAYS} يوماً): ${over20Days.length}`,
    `• مستندات إثبات مرفوعة بانتظار المراجعة والتأكيد: ${pendingEvidences.length}`,
    '',
    'أهم الحالات النشطة داخل السكن والمطلوب الآن (Next Best Action):',
    ...insideWorkers.slice(0, 20).map((w, idx) => {
      const l = ledgerByWorker.get(w.id);
      const stay = calculateHousingStayDays(l?.housing_entered_at || w.initialShelterEntryDate);
      return `${idx + 1}. ${w.fullNameAr} (${w.passportNumber}) — المرحلة/الحالة: ${w.operationalStatus} | المطلوب الآن: ${w.requiredAction || 'مراجعة'} | مدة المكوث: ${stay} يوم`;
    }),
  ].join('\n');

  try {
    const activeShelterEmp = authService.getCurrentUser();
    const effectiveShelterEmail =
      params.senderEmail || activeShelterEmp?.email || 'shelter@kas.sa';
    const effectiveShelterName =
      params.senderName ||
      (activeShelterEmp?.full_name
        ? `${activeShelterEmp.full_name} - Ewaa Housing`
        : 'Ewaa Housing Operations - KAS Group');
    let authHeaders: Record<string, string> = {};
    if (!isDummySupabase) {
      try {
        const { data: sData } = await supabase.auth.getSession();
        if (sData?.session?.access_token) {
          authHeaders = { Authorization: `Bearer ${sData.session.access_token}` };
        }
      } catch {
        // proceed with cookie
      }
    }
    const resp = await fetch('/api/hr-email-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        mailScope: 'internal_employees',
        senderName: effectiveShelterName,
        senderEmail: effectiveShelterEmail,
        skipHrSignature: true,
        subject: `التقرير اليومي الفعلي لمراحل السكن والإيواء (${insideWorkers.length} داخل السكن • ${over20Days.length} تنبيه مكوث)`,
        toEmails: [params.recipientEmail],
        ccEmails: [],
        plainTextBody: lines,
      }),
    });
    const json = await resp.json().catch(() => ({}));
    return {
      ok: Boolean(resp.ok && json?.ok),
      messageId: json?.messageId,
      errorAr: json?.errorAr,
    };
  } catch (err) {
    return { ok: false, errorAr: String(err) };
  }
}

/**
 * Subscribes to live Bi-Directional Supabase Realtime (`postgres_changes`) + Cross-Tab BroadcastChannel
 * so ANY edit on `ewaa.kas-erp.com` / `housing.kas-erp.com` reflects automatically on `kas-erp.com` and vice versa!
 */
export function subscribeToEwaaBiDirectionalRealtime(
  onSyncCallback: (meta: { sourceTable: string; timestamp: string }) => void
): () => void {
  const watchedTables = [
    'shelter_workers',
    'shelter_accommodation_cases',
    'shelter_transfer_cases',
    'shelter_client_followups',
    'shelter_worker_movement_timeline',
    'shelter_worker_first_sponsors',
    'ewaa_journey_evidences',
    'ewaa_belongings_and_sla_ledger',
    'ewaa_azhelha_cases',
    'ewaa_audit_logs',
    'ewaa_housing_exit_register',
    'ewaa_work_assignments',
    'ewaa_escalations',
    'ewaa_system_settings',
    'ewaa_system_health_runs',
  ];

  let unsubscribed = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  const triggerRefresh = (sourceTable: string) => {
    if (unsubscribed) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (unsubscribed) return;
      void shelterTransferStore.syncFromSupabaseCloud().finally(() => {
        if (!unsubscribed) {
          onSyncCallback({ sourceTable, timestamp: new Date().toISOString() });
        }
      });
    }, 150);
  };

  const onDomSync = (ev: Event) => {
    if (unsubscribed) return;
    const detail = (ev as CustomEvent)?.detail;
    onSyncCallback({
      sourceTable: detail?.table || 'local',
      timestamp: new Date().toISOString(),
    });
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('ewaa-realtime-sync-update', onDomSync);
    window.addEventListener('ewaa-store-cloud-refreshed', onDomSync);
  }

  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel('kas-ewaa-sync-v1');
      bc.onmessage = (msg) => {
        triggerRefresh(msg?.data?.table || 'broadcast');
      };
    } catch {
      bc = null;
    }
  }

  let supaChannel: ReturnType<typeof supabase.channel> | null = null;
  if (!isDummySupabase && isSupabaseRealtimeAvailable() && hasActiveSupabaseAuthSession()) {
    let ch = supabase.channel(`ewaa-bidirectional-sync-${Date.now()}`);
    for (const tbl of watchedTables) {
      ch = ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: tbl },
        () => {
          triggerRefresh(tbl);
        }
      );
    }
    supaChannel = ch.subscribe();
  }

  return () => {
    unsubscribed = true;
    if (debounceTimer) clearTimeout(debounceTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('ewaa-realtime-sync-update', onDomSync);
      window.removeEventListener('ewaa-store-cloud-refreshed', onDomSync);
    }
    if (bc) {
      try {
        bc.close();
      } catch {
        // ignore
      }
    }
    if (supaChannel) {
      void supabase.removeChannel(supaChannel);
    }
  };
}

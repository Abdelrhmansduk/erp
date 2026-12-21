/**
 * Complete Ewaa Housing Operations System Engine
 * ===============================================
 * Completes 100% feature parity with the standalone `ewaa` Housing Operations platform
 * across all 14 operational modules and 5 navigation groups:
 *   1. Daily Operations: Dashboard (`/`), Workers (`/workers`), My Tasks & Alerts (`/alerts`), Work Center (`/followups`)
 *   2. Records & Details: Housing (`/housing`), Readmission (`/workers/readmit`), Service Transfers (`/transfers`),
 *      Final Exit Queues (`/final-exit`), Housing Exit Register (`/exits`), Azhelha (`/azhelha`)
 *   3. Management: Team & Workload (`/workload`), Comprehensive Reports (`/reports`)
 *   4. System: Data Import (`/imports`), System Administration & Health QA (`/settings`)
 *   5. Account: My Settings & Bilingual Language Switcher (`/my-settings`)
 */

import { KAS_ALLOWED_EMPLOYEES } from '../config/kasAllowedEmails';
import { realErpDataStore } from './realErpDataStore';
import { shelterTransferStore } from './shelterTransferStore';
import {
  EWAA_WORKFLOW_STATES,
  type EwaaWorkflowStateKey,
  intakeObservation,
  isIssuedVisaAwaitingTicket,
  reconcileWageClaimPayments,
  ticketBookingOwner,
  verifyDepartureGate,
} from './ewaaHousingEngine';
import {
  EWAA_STAY_ALERT_THRESHOLD_DAYS,
  appendEwaaAuditLog,
  calculateHousingStayDays,
  classifyWorkerHousingScope,
  detectCurrentPortalLabel,
  loadAllEwaaUnifiedRecords,
} from './ewaaUnifiedSyncService';
import { cryptoRandomInt } from '../utils/securitySanitizers';
import {
  GROUP_OFFICES,
  type GroupOfficeId,
  type TransferCase,
  type WorkerProfile,
} from '../types/shelterTransferSuite';

export type EwaaModuleGroupKey = 'operations' | 'records' | 'management' | 'system' | 'account';

export type EwaaModuleKey =
  | 'dashboard'
  | 'workers'
  | 'alerts'
  | 'followups'
  | 'housing'
  | 'readmission'
  | 'transfers'
  | 'final-exit'
  | 'exits'
  | 'azhelha'
  | 'workload'
  | 'reports'
  | 'imports'
  | 'settings'
  | 'my-settings';

export interface EwaaSidebarModuleDef {
  key: EwaaModuleKey;
  group: EwaaModuleGroupKey;
  path: string;
  labelAr: string;
  labelEn: string;
  subtitleAr: string;
  iconKey: string;
}

export const EWAA_MODULE_GROUPS: Record<EwaaModuleGroupKey, { labelAr: string; labelEn: string }> = {
  operations: { labelAr: 'التشغيل اليومي', labelEn: 'Daily Operations' },
  records: { labelAr: 'السجلات والتفاصيل', labelEn: 'Records & Details' },
  management: { labelAr: 'الإدارة', labelEn: 'Management' },
  system: { labelAr: 'النظام', labelEn: 'System' },
  account: { labelAr: 'الحساب', labelEn: 'Account' },
};

export const EWAA_SIDEBAR_MODULES: EwaaSidebarModuleDef[] = [
  {
    key: 'dashboard',
    group: 'operations',
    path: '/',
    labelAr: 'واجهة التشغيل',
    labelEn: 'Operations Home',
    subtitleAr: 'المؤشرات الحية، توزيع حالات السكن، والإجراء التالي (Next Best Action)',
    iconKey: 'layout-dashboard',
  },
  {
    key: 'workers',
    group: 'operations',
    path: '/workers',
    labelAr: 'سجل العاملات',
    labelEn: 'Worker Registry',
    subtitleAr: 'السجل الموحد، تبويبات السياق، بطاقة العاملة، وطباعة السيرة الذاتية',
    iconKey: 'users',
  },
  {
    key: 'alerts',
    group: 'operations',
    path: '/alerts',
    labelAr: 'مهامي وتنبيهاتي',
    labelEn: 'My Tasks & Alerts',
    subtitleAr: 'وش المطلوب مني اليوم؟ الإجراءات المسندة مرتبة حسب الاستعجال والمهل',
    iconKey: 'bell-ring',
  },
  {
    key: 'followups',
    group: 'operations',
    path: '/followups',
    labelAr: 'مركز العمل والمهام',
    labelEn: 'Work Center',
    subtitleAr: 'كل عاملة مرة واحدة مع الإجراء الحالي والمانع والمسؤول والتصعيدات الإشرافية',
    iconKey: 'messages-square',
  },
  {
    key: 'housing',
    group: 'records',
    path: '/housing',
    labelAr: 'العاملات داخل السكن',
    labelEn: 'Housing Residents',
    subtitleAr: 'استلام الوقائع، المقتنيات الـ 6، الإثباتات، الغرف والإعاشة، والـ SLA',
    iconKey: 'building-2',
  },
  {
    key: 'readmission',
    group: 'records',
    path: '/workers/readmit',
    labelAr: 'عودة عاملة للسكن',
    labelEn: 'Worker Readmission',
    subtitleAr: 'إعادة إدخال عاملة سابقة مع حفظ تاريخها الكامل وفتح إقامة ورحلة جديدة',
    iconKey: 'rotate-ccw',
  },
  {
    key: 'transfers',
    group: 'records',
    path: '/transfers',
    labelAr: 'نقل الخدمات',
    labelEn: 'Service Transfers',
    subtitleAr: 'كتالوج المرشحات، الحجز والتسعير اليدوي، متابعة التجربة، واعتماد النقل',
    iconKey: 'arrow-right-left',
  },
  {
    key: 'final-exit',
    group: 'records',
    path: '/final-exit',
    labelAr: 'الخروج النهائي',
    labelEn: 'Final Exit Operations',
    subtitleAr: 'فصل قوائم انتظار التذكرة، وثائق السفر، تسوية الأجور، وتأكيد المغادرة',
    iconKey: 'file-text',
  },
  {
    key: 'exits',
    group: 'records',
    path: '/exits',
    labelAr: 'سجل الخروج من السكن',
    labelEn: 'Housing Exit Register',
    subtitleAr: 'السجل التدقيقي للخروج الفعلي من السكن وفحص بيانات الطرف المستلم',
    iconKey: 'door-open',
  },
  {
    key: 'azhelha',
    group: 'records',
    path: '/azhelha',
    labelAr: 'ما بعد الاستقدام (أزهلها)',
    labelEn: 'Azhelha Post-Handover',
    subtitleAr: 'متابعة ضمان الـ 90 يوماً وعلاقة الـ 24 شهراً بعد التسليم المؤكد',
    iconKey: 'heart-pulse',
  },
  {
    key: 'workload',
    group: 'management',
    path: '/workload',
    labelAr: 'فريق العمل والأحمال',
    labelEn: 'Team & Workload',
    subtitleAr: 'توزيع الأحمال والمهل وطاقة الفريق وإعادة إسناد الملفات والمهام',
    iconKey: 'briefcase-business',
  },
  {
    key: 'reports',
    group: 'management',
    path: '/reports',
    labelAr: 'التقارير التشغيلية',
    labelEn: 'Operations Reports',
    subtitleAr: 'تقارير المراحل والسكن والنقل ومصادر الاستلام والاختناقات وتصدير Excel',
    iconKey: 'bar-chart-3',
  },
  {
    key: 'imports',
    group: 'system',
    path: '/imports',
    labelAr: 'استيراد البيانات',
    labelEn: 'Data Import',
    subtitleAr: 'استيراد كشوف العاملات ووصول المطار مع منع تكرار الجواز وسجل التدقيق',
    iconKey: 'upload',
  },
  {
    key: 'settings',
    group: 'system',
    path: '/settings',
    labelAr: 'إدارة وإعدادات النظام',
    labelEn: 'System Administration',
    subtitleAr: 'إعدادات المهل والـ SLA، قواعد الحقول، المكاتب والأدوار، وفحص صحة النظام QA',
    iconKey: 'settings',
  },
  {
    key: 'my-settings',
    group: 'account',
    path: '/my-settings',
    labelAr: 'إعداداتي',
    labelEn: 'My Settings',
    subtitleAr: 'بيانات حساب العمل، المكتب والقسم، بريد التنبيهات، ولغة الواجهة',
    iconKey: 'user-cog',
  },
];

// ─── 1. Physical Housing Exit Register (`/exits`) ─────────────────────────────

export type EwaaPhysicalExitCategory = 'airport' | 'return_employer' | 'transfer' | 'other';

export interface EwaaPhysicalHousingExitRecord {
  id: string;
  company_id: string;
  worker_id: string;
  worker_code: string;
  worker_name: string;
  passport_number: string;
  office_code: GroupOfficeId;
  office_name: string;
  exit_category: EwaaPhysicalExitCategory;
  exit_type_label_ar: string;
  destination: string;
  recipient_party_name: string;
  recipient_party_id: string;
  recipient_party_phone: string;
  operation_ref: string;
  belongings_cleared: boolean;
  authorized_by: string;
  exited_at: string;
  notes: string;
  source_portal: string;
}

function broadcastEwaaTableUpdate(table: string): void {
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

export function getExitCategoryLabelAr(cat: EwaaPhysicalExitCategory): string {
  switch (cat) {
    case 'airport':
      return 'خروج من السكن إلى المطار';
    case 'return_employer':
      return 'عودة لصاحب العمل';
    case 'transfer':
      return 'خروج لنقل خدمات / تجربة عميل';
    default:
      return 'خروج تشغيلي آخر (مستشفى / جهة رسمية)';
  }
}

export async function loadPhysicalHousingExitRegister(
  officeFilter?: GroupOfficeId | 'ALL'
): Promise<EwaaPhysicalHousingExitRecord[]> {
  const stored = await realErpDataStore.getRecords<EwaaPhysicalHousingExitRecord>(
    'ewaa_housing_exit_register',
    [],
    'all'
  );
  const byId = new Map<string, EwaaPhysicalHousingExitRecord>();
  for (const r of Array.isArray(stored) ? stored : []) {
    byId.set(r.id, r);
  }

  // Also synthesize physical exits recorded on accommodationCases / transferCases so historical exits appear
  const workers = new Map(shelterTransferStore.getWorkers().map((w) => [w.id, w]));
  for (const acc of shelterTransferStore.getAccommodationCases()) {
    if (!acc.exitDateTime) continue;
    const synId = `SYN-ACC-EXIT-${acc.id}`;
    if (byId.has(synId)) continue;
    const w = workers.get(acc.workerId);
    const cat: EwaaPhysicalExitCategory =
      acc.exitType === 'خروج نهائي وسفر'
        ? 'airport'
        : acc.exitType === 'تسليم كفيل'
        ? 'return_employer'
        : 'transfer';
    const officeCode = acc.originalOfficeId || w?.originalOfficeId || 'SAF';
    byId.set(synId, {
      id: synId,
      company_id: officeCode,
      worker_id: acc.workerId,
      worker_code: w?.workerCode || acc.workerId,
      worker_name: w?.fullNameAr || 'عاملة بالسجل',
      passport_number: w?.passportNumber || '',
      office_code: officeCode,
      office_name: GROUP_OFFICES[officeCode]?.shortName || officeCode,
      exit_category: cat,
      exit_type_label_ar: acc.exitType || getExitCategoryLabelAr(cat),
      destination:
        cat === 'airport'
          ? 'صالة المغادرة — المطار الدولي'
          : cat === 'return_employer'
          ? 'استلام صاحب العمل'
          : 'استلام عميل نقل الخدمات',
      recipient_party_name: acc.responsibleEmployee || 'مستلم موثق',
      recipient_party_id: 'موثق بالملف',
      recipient_party_phone: '',
      operation_ref: acc.caseCode,
      belongings_cleared: true,
      authorized_by: acc.receivingEmployee || 'مشرف السكن',
      exited_at: acc.exitDateTime,
      notes: acc.notes || '',
      source_portal: 'kas-erp.com',
    });
  }

  for (const tr of shelterTransferStore.getTransferCases()) {
    if (!tr.deliveryDateTime) continue;
    const synId = `SYN-TRF-EXIT-${tr.id}`;
    if (byId.has(synId)) continue;
    const w = workers.get(tr.workerId);
    const officeCode = tr.originalOfficeId || w?.originalOfficeId || 'SAF';
    byId.set(synId, {
      id: synId,
      company_id: officeCode,
      worker_id: tr.workerId,
      worker_code: w?.workerCode || tr.workerId,
      worker_name: w?.fullNameAr || 'عاملة بالسجل',
      passport_number: w?.passportNumber || '',
      office_code: officeCode,
      office_name: GROUP_OFFICES[officeCode]?.shortName || officeCode,
      exit_category: 'transfer',
      exit_type_label_ar: 'خروج لنقل خدمات / تجربة عميل',
      destination: `${tr.newClientName} (${tr.newClientCity || 'الرياض'})`,
      recipient_party_name: tr.newClientName,
      recipient_party_id: tr.newClientNationalId,
      recipient_party_phone: tr.newClientPhone,
      operation_ref: tr.transferCode,
      belongings_cleared: true,
      authorized_by: tr.responsibleEmployee || 'مشرف السكن',
      exited_at: tr.deliveryDateTime,
      notes: tr.notes || '',
      source_portal: 'kas-erp.com',
    });
  }

  const all = Array.from(byId.values()).sort((a, b) =>
    String(b.exited_at).localeCompare(String(a.exited_at))
  );
  if (officeFilter && officeFilter !== 'ALL') {
    return all.filter((r) => r.office_code === officeFilter);
  }
  return all;
}

export async function recordPhysicalHousingExit(params: {
  workerId: string;
  exitCategory: EwaaPhysicalExitCategory;
  destination: string;
  recipientPartyName: string;
  recipientPartyId: string;
  recipientPartyPhone?: string;
  operationRef: string;
  belongingsCleared: boolean;
  authorizedBy: string;
  notes?: string;
}): Promise<EwaaPhysicalHousingExitRecord> {
  const worker = shelterTransferStore.getWorkerById(params.workerId);
  if (!worker) {
    throw new Error('لم يتم العثور على ملف العاملة لتوثيق الخروج الفعلي.');
  }
  if (!params.recipientPartyName.trim() || !params.recipientPartyId.trim()) {
    throw new Error('يلزم التحقق من اسم وهوية الطرف المستلم (Handover Party Check) قبل الخروج من السكن.');
  }
  if (!params.operationRef.trim()) {
    throw new Error('يلزم إدخال رقم مرجع العملية أو محضر التسليم.');
  }
  if (!params.belongingsCleared) {
    throw new Error('يلزم تأكيد مطابقة وتسليم مقتنيات العاملة قبل الخروج الفعلي من السكن.');
  }

  const nowIso = new Date().toISOString();
  const officeCode = worker.originalOfficeId || 'SAF';
  const entry: EwaaPhysicalHousingExitRecord = {
    id: `EWAA-EXT-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    company_id: officeCode,
    worker_id: worker.id,
    worker_code: worker.workerCode,
    worker_name: worker.fullNameAr,
    passport_number: worker.passportNumber,
    office_code: officeCode,
    office_name: GROUP_OFFICES[officeCode]?.shortName || officeCode,
    exit_category: params.exitCategory,
    exit_type_label_ar: getExitCategoryLabelAr(params.exitCategory),
    destination: params.destination.trim() || getExitCategoryLabelAr(params.exitCategory),
    recipient_party_name: params.recipientPartyName.trim(),
    recipient_party_id: params.recipientPartyId.trim(),
    recipient_party_phone: (params.recipientPartyPhone || '').trim(),
    operation_ref: params.operationRef.trim(),
    belongings_cleared: true,
    authorized_by: params.authorizedBy.trim() || 'مشرف السكن',
    exited_at: nowIso,
    notes: (params.notes || '').trim(),
    source_portal: detectCurrentPortalLabel(),
  };

  await realErpDataStore.addRecord<EwaaPhysicalHousingExitRecord>(
    'ewaa_housing_exit_register',
    entry
  );

  // Transition journey state when moving to airport or direct return
  const nextState: EwaaWorkflowStateKey =
    params.exitCategory === 'airport'
      ? 'airport_transit'
      : params.exitCategory === 'return_employer'
      ? 'closed_returned'
      : params.exitCategory === 'transfer'
      ? 'transfer_trial'
      : (worker.ewaaJourneyStage as EwaaWorkflowStateKey) || 'intake_review';

  try {
    shelterTransferStore.updateWorkerJourneyState({
      workerId: worker.id,
      nextStateKey: nextState,
      actorEmployee: entry.authorized_by,
    });
  } catch {
    // Keep audit exit record even if worker is already in target state
  }

  await appendEwaaAuditLog({
    workerId: worker.id,
    workerName: worker.fullNameAr,
    actionType: 'PHYSICAL_HOUSING_EXIT',
    stageFrom: worker.ewaaJourneyStage || worker.operationalStatus,
    stageTo: nextState,
    actorName: entry.authorized_by,
    summaryAr: `خروج فعلي من السكن (${entry.exit_type_label_ar}) إلى (${entry.destination}) — المستلم: ${entry.recipient_party_name} (${entry.recipient_party_id}) — المرجع: ${entry.operation_ref}`,
  });

  broadcastEwaaTableUpdate('ewaa_housing_exit_register');
  return entry;
}

// ─── 2. Worker Readmission to Housing (`/workers/readmit`) ────────────────────

export const EWAA_READMISSION_ENTRY_REASONS = [
  { value: 'employer_return_dispute', labelAr: 'عودة من صاحب العمل لتسوية أو توجيه جديد' },
  { value: 'post_transfer_return', labelAr: 'عودة بعد انتهاء/تعذر إجراء خارجي سابق' },
  { value: 'embassy_or_official_referral', labelAr: 'إحالة من جهة رسمية / سفارة / مكتب العمل' },
  { value: 'medical_recovery_return', labelAr: 'عودة للسكن بعد إخلاء طبي أو مراجعة علاجية' },
] as const;

/**
 * Guardrail (`ewaa/app/workers/readmit/page.tsx`):
 * Workers who currently have an open housing stay (`inside`) do NOT appear in readmission;
 * only workers who previously exited / closed their stay can be readmitted for a brand-new stay
 * while preserving 100% of their historical cases and timeline.
 */
export function listReadmissionEligibleWorkers(
  officeFilter?: GroupOfficeId | 'ALL'
): WorkerProfile[] {
  const workers = shelterTransferStore.getWorkers(
    officeFilter && officeFilter !== 'ALL' ? officeFilter : undefined
  );
  const openAccWorkerIds = new Set(
    shelterTransferStore
      .getAccommodationCases()
      .filter((c) => c.caseStatus === 'نشطة بالسكن' || c.caseStatus === 'تحت التقييم')
      .map((c) => c.workerId)
  );
  return workers.filter((w) => {
    const scope = classifyWorkerHousingScope(w, openAccWorkerIds.has(w.id));
    return scope !== 'inside';
  });
}

export async function readmitExistingWorkerToHousing(params: {
  workerId: string;
  entryReasonLabelAr: string;
  workerIntent: 'transfer' | 'final_exit' | 'return_employer' | 'undecided';
  employerIntent: 'transfer' | 'final_exit' | 'return_worker' | 'undecided';
  roomNumber?: string;
  bedNumber?: string;
  returnReportRef: string;
  actorName: string;
  notes?: string;
}): Promise<{ ok: boolean; caseCode: string; nextStateKey: EwaaWorkflowStateKey }> {
  const worker = shelterTransferStore.getWorkerById(params.workerId);
  if (!worker) {
    throw new Error('اختر عاملة مسجلة مسبقاً لإعادة إدخالها للسكن.');
  }
  if (!params.returnReportRef.trim()) {
    throw new Error('يلزم إدخال رقم محضر العودة الرسمي لفتح إقامة ورحلة جديدة.');
  }
  const eligible = listReadmissionEligibleWorkers('ALL');
  if (!eligible.some((w) => w.id === worker.id)) {
    throw new Error(
      'هذه العاملة لديها إيواء مفتوح حالياً داخل السكن؛ تُعالج حالتها من رحلتها الحالية وليس كإعادة إدخال جديدة.'
    );
  }

  const accRes = shelterTransferStore.createAccommodationCase({
    workerId: worker.id,
    entryReason: params.entryReasonLabelAr.trim() || 'عودة للسكن بإقامة جديدة',
    receivingEmployee: params.actorName || 'مشرف السكن',
    receivedDocuments: [`محضر عودة: ${params.returnReportRef.trim()}`],
    iqamaStatus: worker.iqamaNumber ? 'سارية' : 'بلا إقامة (تأشيرة فقط)',
    requiredAction:
      params.workerIntent === 'transfer'
        ? 'تقييم جاهزية نقل الخدمات'
        : params.workerIntent === 'final_exit'
        ? 'تجهيز مسار الخروج النهائي'
        : 'مراجعة الوقائع وتحديد المسار',
    priority: 'عاجلة',
    roomNumber: params.roomNumber,
    bedNumber: params.bedNumber,
    notes: params.notes,
  });

  if (!accRes.success || !accRes.accommodation) {
    throw new Error(accRes.error || 'تعذر فتح ملف الإقامة الجديد للعاملة.');
  }

  const obs = intakeObservation({
    source: 'employer',
    worker_intent: params.workerIntent,
    employer_intent: params.employerIntent,
    in_housing_receipt: true,
    belongings: (worker.belongings as any) || [],
  });

  const nextStateKey: EwaaWorkflowStateKey =
    obs.decision_route === 'transfer'
      ? 'transfer_eligible'
      : obs.decision_route === 'final_exit'
      ? 'final_exit_Prep'
      : obs.needs_intent_alignment
      ? 'intent_alignment'
      : 'intake_review';

  shelterTransferStore.updateWorkerJourneyState({
    workerId: worker.id,
    nextStateKey,
    actorEmployee: params.actorName || 'مشرف السكن',
  });

  await appendEwaaAuditLog({
    workerId: worker.id,
    workerName: worker.fullNameAr,
    actionType: 'WORKER_READMITTED_NEW_STAY',
    stageFrom: 'خارج السكن',
    stageTo: nextStateKey,
    actorName: params.actorName || 'مشرف السكن',
    summaryAr: `عودة عاملة للسكن بإقامة جديدة (${accRes.accommodation.caseCode}) ومحضر (${params.returnReportRef.trim()}) مع الاحتفاظ بكامل التاريخ السابق.`,
  });

  broadcastEwaaTableUpdate('shelter_accommodation_cases');
  return {
    ok: true,
    caseCode: accRes.accommodation.caseCode,
    nextStateKey,
  };
}

// ─── 3. Work Assignments, Escalations & Team Workload (`/workload`, `/alerts`, `/followups`) ─

export interface EwaaStaffMember {
  id: string;
  nameAr: string;
  email: string;
  titleAr: string;
  officeCode: GroupOfficeId | 'ALL';
}

export interface EwaaWorkOwnerAssignment {
  id: string; // worker_id
  worker_id: string;
  responsible_email: string;
  responsible_name: string;
  due_at: string;
  waiting_on: string;
  escalation_level: number;
  updated_by: string;
  updated_at: string;
}

export interface EwaaEscalationEventRecord {
  id: string;
  worker_id: string;
  worker_code: string;
  worker_name: string;
  stage_label_ar: string;
  level: number;
  waiting_type: 'internal' | 'external';
  reason_ar: string;
  routed_to_name: string;
  routed_to_email: string;
  acknowledged_at?: string;
  resolved_at?: string;
  created_at: string;
}

export function getEwaaStaffDirectory(): EwaaStaffMember[] {
  const shelterStaff = KAS_ALLOWED_EMPLOYEES.filter(
    (e) => e.department_id === 'shelter' || e.department_id === 'recruitment'
  );
  return shelterStaff.map((e) => ({
    id: e.id,
    nameAr: e.nameAr,
    email: e.email,
    titleAr: e.titleAr,
    officeCode:
      e.company_id === 'SAF' || e.company_id === 'YAQ' || e.company_id === 'TOP' || e.company_id === 'DAR'
        ? e.company_id
        : 'DAR',
  }));
}

export async function loadEwaaOwnerAssignments(): Promise<Map<string, EwaaWorkOwnerAssignment>> {
  const rows = await realErpDataStore.getRecords<EwaaWorkOwnerAssignment>(
    'ewaa_work_assignments',
    [],
    'all'
  );
  const map = new Map<string, EwaaWorkOwnerAssignment>();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (r && r.worker_id) map.set(r.worker_id, r);
  }
  return map;
}

export async function reassignEwaaWorkerOwner(params: {
  workerId: string;
  responsibleEmail: string;
  responsibleName: string;
  dueHoursFromNow?: number;
  waitingOn?: string;
  actorName: string;
}): Promise<EwaaWorkOwnerAssignment> {
  const worker = shelterTransferStore.getWorkerById(params.workerId);
  if (!worker) throw new Error('لم يتم العثور على ملف العاملة للإسناد.');
  const existing = await realErpDataStore.getRecords<EwaaWorkOwnerAssignment>(
    'ewaa_work_assignments',
    [],
    'all'
  );
  const prev = (Array.isArray(existing) ? existing : []).find((x) => x.worker_id === params.workerId);
  const dueAt =
    prev?.due_at && !params.dueHoursFromNow
      ? prev.due_at
      : new Date(Date.now() + (params.dueHoursFromNow || 24) * 3_600_000).toISOString();

  const updated: EwaaWorkOwnerAssignment = {
    id: params.workerId,
    worker_id: params.workerId,
    responsible_email: params.responsibleEmail.trim().toLowerCase(),
    responsible_name: params.responsibleName.trim() || 'موظف السكن',
    due_at: dueAt,
    waiting_on: params.waitingOn ?? prev?.waiting_on ?? '',
    escalation_level: prev?.escalation_level || 0,
    updated_by: params.actorName || 'مشرف العمليات',
    updated_at: new Date().toISOString(),
  };

  const filtered = (Array.isArray(existing) ? existing : []).filter(
    (x) => x.worker_id !== params.workerId
  );
  await realErpDataStore.saveRecords('ewaa_work_assignments', [updated, ...filtered]);

  await appendEwaaAuditLog({
    workerId: worker.id,
    workerName: worker.fullNameAr,
    actionType: 'WORK_OWNER_REASSIGNED',
    stageFrom: prev?.responsible_name || worker.responsibleEmployee || 'غير مسند',
    stageTo: updated.responsible_name,
    actorName: params.actorName,
    summaryAr: `تم إسناد مسؤولية متابعة العاملة (${worker.fullNameAr}) إلى (${updated.responsible_name}) بمهلة حتى ${new Date(updated.due_at).toLocaleDateString('ar-SA')}.`,
  });

  broadcastEwaaTableUpdate('ewaa_work_assignments');
  return updated;
}

export async function loadEwaaEscalations(): Promise<EwaaEscalationEventRecord[]> {
  const rows = await realErpDataStore.getRecords<EwaaEscalationEventRecord>(
    'ewaa_escalations',
    [],
    'all'
  );
  return Array.isArray(rows) ? rows : [];
}

export async function raiseEwaaEscalation(params: {
  workerId: string;
  level?: number;
  waitingType?: 'internal' | 'external';
  reasonAr: string;
  routedToName: string;
  routedToEmail: string;
  actorName: string;
}): Promise<EwaaEscalationEventRecord> {
  const worker = shelterTransferStore.getWorkerById(params.workerId);
  if (!worker) throw new Error('اختر ملف العاملة أولاً للتصعيد.');
  if (!params.reasonAr.trim()) throw new Error('سبب التصعيد الإشرافي إلزامي.');

  const stageDef = EWAA_WORKFLOW_STATES.find((s) => s.state_key === worker.ewaaJourneyStage);
  const event: EwaaEscalationEventRecord = {
    id: `EWAA-ESC-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    worker_id: worker.id,
    worker_code: worker.workerCode,
    worker_name: worker.fullNameAr,
    stage_label_ar: stageDef?.label_ar || worker.operationalStatus,
    level: params.level || 2,
    waiting_type: params.waitingType || 'internal',
    reason_ar: params.reasonAr.trim(),
    routed_to_name: params.routedToName.trim() || 'مشرف السكن',
    routed_to_email: params.routedToEmail.trim().toLowerCase(),
    created_at: new Date().toISOString(),
  };

  await realErpDataStore.addRecord<EwaaEscalationEventRecord>('ewaa_escalations', event);

  // Reflect escalation level on owner assignment
  const existing = await realErpDataStore.getRecords<EwaaWorkOwnerAssignment>(
    'ewaa_work_assignments',
    [],
    'all'
  );
  const prev = (Array.isArray(existing) ? existing : []).find((x) => x.worker_id === worker.id);
  const nextAssign: EwaaWorkOwnerAssignment = {
    id: worker.id,
    worker_id: worker.id,
    responsible_email: event.routed_to_email || prev?.responsible_email || '',
    responsible_name: event.routed_to_name || prev?.responsible_name || worker.responsibleEmployee,
    due_at: prev?.due_at || new Date(Date.now() + 12 * 3_600_000).toISOString(),
    waiting_on: prev?.waiting_on || '',
    escalation_level: Math.max(prev?.escalation_level || 0, event.level),
    updated_by: params.actorName,
    updated_at: new Date().toISOString(),
  };
  await realErpDataStore.saveRecords('ewaa_work_assignments', [
    nextAssign,
    ...(Array.isArray(existing) ? existing : []).filter((x) => x.worker_id !== worker.id),
  ]);

  await appendEwaaAuditLog({
    workerId: worker.id,
    workerName: worker.fullNameAr,
    actionType: 'SUPERVISOR_ESCALATION_RAISED',
    stageFrom: event.stage_label_ar,
    stageTo: `تصعيد مستوى ${event.level}`,
    actorName: params.actorName,
    summaryAr: `تصعيد إشرافي (مستوى ${event.level}) إلى (${event.routed_to_name}): ${event.reason_ar}`,
  });

  broadcastEwaaTableUpdate('ewaa_escalations');
  return event;
}

export async function acknowledgeOrResolveEwaaEscalation(
  escalationId: string,
  action: 'acknowledge' | 'resolve',
  actorName: string
): Promise<void> {
  const rows = await loadEwaaEscalations();
  const nowIso = new Date().toISOString();
  const target = rows.find((r) => r.id === escalationId);
  if (!target) return;

  const updated = rows.map((r) =>
    r.id === escalationId
      ? {
          ...r,
          acknowledged_at: r.acknowledged_at || nowIso,
          resolved_at: action === 'resolve' ? nowIso : r.resolved_at,
        }
      : r
  );
  await realErpDataStore.saveRecords('ewaa_escalations', updated);

  await appendEwaaAuditLog({
    workerId: target.worker_id,
    workerName: target.worker_name,
    actionType: action === 'resolve' ? 'ESCALATION_RESOLVED' : 'ESCALATION_ACKNOWLEDGED',
    actorName,
    summaryAr:
      action === 'resolve'
        ? `تم إغلاق وحل التصعيد الإشرافي للعاملة (${target.worker_name}).`
        : `تم تأكيد استلام التصعيد الإشرافي للعاملة (${target.worker_name}).`,
  });

  broadcastEwaaTableUpdate('ewaa_escalations');
}

export type EwaaUrgencyBucket = 'critical' | 'overdue' | 'today' | 'soon' | 'external' | 'open';

export interface EwaaActionQueueItem {
  id: string;
  workerId: string;
  workerCode: string;
  workerName: string;
  nationality: string;
  passportNumber: string;
  officeCode: GroupOfficeId;
  officeName: string;
  routeKey: string;
  stateKey: string;
  stageLabelAr: string;
  requiredActionAr: string;
  blockerSummaryAr: string;
  progressText: string;
  missingCount: number;
  inHousing: boolean;
  residenceDays: number;
  residenceOverLimit: boolean;
  responsibleName: string;
  responsibleEmail: string;
  unassigned: boolean;
  waitingOn: string;
  waitingType: 'internal' | 'external';
  dueAt: string;
  overdue: boolean;
  dueToday: boolean;
  dueSoon48h: boolean;
  escalationLevel: number;
  bucket: EwaaUrgencyBucket;
  targetModule: EwaaModuleKey;
}

export async function buildEwaaUnifiedWorkQueue(
  officeFilter: GroupOfficeId | 'ALL' = 'ALL',
  stayThresholdDays: number = EWAA_STAY_ALERT_THRESHOLD_DAYS
): Promise<EwaaActionQueueItem[]> {
  const board = shelterTransferStore.getHousingOperationalBoard();
  const [assignments, unified, escalations] = await Promise.all([
    loadEwaaOwnerAssignments(),
    loadAllEwaaUnifiedRecords(),
    loadEwaaEscalations(),
  ]);
  const ledgerByWorker = new Map(unified.ledgers.map((l) => [l.worker_id, l]));
  const openEscByWorker = new Map<string, number>();
  for (const esc of escalations) {
    if (!esc.resolved_at) {
      openEscByWorker.set(
        esc.worker_id,
        Math.max(openEscByWorker.get(esc.worker_id) || 0, esc.level)
      );
    }
  }

  const now = Date.now();
  const todayIso = new Date().toISOString().slice(0, 10);

  const items: EwaaActionQueueItem[] = [];
  for (const row of board.rows) {
    const w = row.worker;
    if (!w) continue;
    if (officeFilter !== 'ALL' && w.originalOfficeId !== officeFilter) continue;
    if (w.operationalStatus === 'مغلق' && !row.inHousing) continue;

    const assign = assignments.get(w.id);
    const ledger = ledgerByWorker.get(w.id);
    const stateDef = EWAA_WORKFLOW_STATES.find((s) => s.state_key === row.currentStateKey);
    const defaultSlaHrs = stateDef?.sla_hours || 48;
    const baseEntered = ledger?.stage_entered_at || w.updatedAt || w.createdAt || new Date().toISOString();
    const dueAt =
      assign?.due_at ||
      new Date(new Date(baseEntered).getTime() + defaultSlaHrs * 3_600_000).toISOString();
    const dueMs = new Date(dueAt).getTime();
    const isPaused = Boolean(ledger?.sla_paused);
    const overdue = !isPaused && (row.slaOverdue || (Number.isFinite(dueMs) && dueMs < now));
    const dueToday = !isPaused && dueAt.slice(0, 10) === todayIso;
    const dueSoon48h =
      !isPaused && Number.isFinite(dueMs) && dueMs >= now && dueMs <= now + 48 * 3_600_000;

    const respName = (assign?.responsible_name || w.responsibleEmployee || '').trim();
    const respEmail = (assign?.responsible_email || '').trim();
    const unassigned = !respName || respName === 'غير مسند';
    const waitingOn =
      assign?.waiting_on ||
      (row.routeKey === 'legal' || row.routeKey === 'labor_dispute' ? 'جهة خارجية / مكتب العمل' : '');
    const waitingType: 'internal' | 'external' = waitingOn ? 'external' : 'internal';
    const escalationLevel = Math.max(
      assign?.escalation_level || 0,
      openEscByWorker.get(w.id) || 0
    );

    const residenceDays = calculateHousingStayDays(
      ledger?.housing_entered_at || w.initialShelterEntryDate
    );
    const residenceOverLimit = row.inHousing && residenceDays >= stayThresholdDays;

    const bucket: EwaaUrgencyBucket =
      escalationLevel >= 2
        ? 'critical'
        : overdue
        ? 'overdue'
        : dueToday
        ? 'today'
        : dueSoon48h
        ? 'soon'
        : waitingType === 'external'
        ? 'external'
        : 'open';

    const targetModule: EwaaModuleKey =
      row.routeKey === 'transfer'
        ? 'transfers'
        : row.routeKey === 'final_exit'
        ? 'final-exit'
        : 'housing';

    const totalReqs = Math.max(1, (stateDef?.required_evidence_keys?.length || 1) + 1);
    const completedReqs = Math.max(0, totalReqs - row.missingCount);

    items.push({
      id: `ACT-${w.id}`,
      workerId: w.id,
      workerCode: w.workerCode,
      workerName: w.fullNameAr,
      nationality: w.nationality,
      passportNumber: w.passportNumber,
      officeCode: w.originalOfficeId,
      officeName: GROUP_OFFICES[w.originalOfficeId]?.shortName || w.originalOfficeId,
      routeKey: row.routeKey,
      stateKey: row.currentStateKey,
      stageLabelAr: row.stateLabelAr,
      requiredActionAr: row.requiredNowAr || stateDef?.description_ar || 'مراجعة ملف العاملة واستكمال المرحلة',
      blockerSummaryAr:
        row.missingCount > 0
          ? `${row.missingCount} متطلبات إلزامية بانتظار التوثيق`
          : isPaused
          ? `SLA موقوف إشرافياً: ${ledger?.sla_pause_reason || ''}`
          : 'جاهزة للانتقال للمرحلة التالية',
      progressText: `${completedReqs}/${totalReqs}`,
      missingCount: row.missingCount,
      inHousing: row.inHousing,
      residenceDays,
      residenceOverLimit,
      responsibleName: unassigned ? 'يحتاج إسناداً' : respName,
      responsibleEmail: respEmail,
      unassigned,
      waitingOn,
      waitingType,
      dueAt,
      overdue,
      dueToday,
      dueSoon48h,
      escalationLevel,
      bucket,
      targetModule,
    });
  }

  const rank = (b: EwaaUrgencyBucket): number =>
    b === 'critical' ? 0 : b === 'overdue' ? 1 : b === 'today' ? 2 : b === 'soon' ? 3 : b === 'external' ? 4 : 5;

  return items.sort(
    (a, b) =>
      rank(a.bucket) - rank(b.bucket) ||
      new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()
  );
}

// ─── 4. Final Exit Operations Queue Split (`/final-exit`) ─────────────────────

export type EwaaFinalExitQueueKey = 'awaiting_ticket' | 'other' | 'history' | 'all';

export interface EwaaFinalExitRow {
  workerId: string;
  workerCode: string;
  workerName: string;
  nationality: string;
  passportNumber: string;
  iqamaNumber: string;
  officeCode: GroupOfficeId;
  officeName: string;
  inHousing: boolean;
  residenceDays: number;
  stageKey: string;
  stageLabelAr: string;
  operationCategory: 'documents' | 'visa' | 'waiting_ticket' | 'ticket_booked' | 'airport' | 'departed';
  visaIssued: boolean;
  ticketBooked: boolean;
  issuedAwaitingTicket: boolean;
  ticketOwner: 'office' | 'worker' | 'employer' | 'unknown';
  ticketOwnerLabelAr: string;
  flightAt: string;
  wageRemainingSar: number;
  departed: boolean;
  responsibleName: string;
}

export function buildEwaaFinalExitQueues(officeFilter: GroupOfficeId | 'ALL' = 'ALL') {
  const workers = shelterTransferStore.getWorkers(
    officeFilter === 'ALL' ? undefined : officeFilter
  );
  const openAccSet = new Set(
    shelterTransferStore
      .getAccommodationCases()
      .filter((c) => c.caseStatus === 'نشطة بالسكن' || c.caseStatus === 'تحت التقييم')
      .map((c) => c.workerId)
  );

  const rows: EwaaFinalExitRow[] = [];
  for (const w of workers) {
    const isFinalExitWorker =
      w.requiredAction === 'سفر / خروج نهائي' ||
      w.operationalStatus === 'مرحلة الترحيل' ||
      w.decisionRoute === 'final_exit' ||
      Boolean(w.finalExitVisaIssuedAt) ||
      Boolean(w.departureEvidenceRef) ||
      (w.ewaaJourneyStage || '').includes('final_exit') ||
      (w.ewaaJourneyStage || '').includes('ticket') ||
      (w.ewaaJourneyStage || '').includes('airport') ||
      w.ewaaJourneyStage === 'travel_document' ||
      w.ewaaJourneyStage === 'closed_departed';

    if (!isFinalExitWorker) continue;

    const scope = classifyWorkerHousingScope(w, openAccSet.has(w.id));
    const inHousing = scope === 'inside';
    const visaIssued = Boolean(w.finalExitVisaIssuedAt) ||
      ['final_exit_issued', 'ticket_office', 'ticket_worker', 'ticket_booked', 'airport_transit', 'at_airport', 'closed_departed'].includes(
        w.ewaaJourneyStage || ''
      );
    const ticketBooked =
      Boolean(w.flightAt) ||
      ['ticket_booked', 'airport_transit', 'at_airport', 'closed_departed'].includes(
        w.ewaaJourneyStage || ''
      );
    const departed =
      Boolean(w.departureEvidenceRef) ||
      w.ewaaJourneyStage === 'closed_departed' ||
      w.physicalPresence === 'departed_verified';

    const awaiting =
      !departed &&
      isIssuedVisaAwaitingTicket({
        visa_status: visaIssued ? 'issued' : 'pending',
        facts: { ticket_status: ticketBooked ? 'booked' : 'pending' },
        journey_status: departed ? 'completed' : 'active',
      });

    const ownerRaw = ticketBookingOwner({
      ticket_responsibility: w.ticketResponsibility,
      current_state_key: w.ewaaJourneyStage,
    });
    const ownerLabel =
      ownerRaw === 'office'
        ? 'المكتب'
        : ownerRaw === 'worker'
        ? 'العاملة'
        : ownerRaw === 'employer'
        ? 'صاحب العمل'
        : 'المكتب (افتراضي)';

    const opCat: EwaaFinalExitRow['operationCategory'] = departed
      ? 'departed'
      : ['airport_transit', 'at_airport'].includes(w.ewaaJourneyStage || '')
      ? 'airport'
      : ticketBooked
      ? 'ticket_booked'
      : awaiting
      ? 'waiting_ticket'
      : w.ewaaJourneyStage === 'travel_document'
      ? 'documents'
      : 'visa';

    const wageRec = reconcileWageClaimPayments(w.wageClaimTotal || 0, w.wageClaimPayments || []);
    const stDef = EWAA_WORKFLOW_STATES.find((s) => s.state_key === w.ewaaJourneyStage);

    rows.push({
      workerId: w.id,
      workerCode: w.workerCode,
      workerName: w.fullNameAr,
      nationality: w.nationality,
      passportNumber: w.passportNumber,
      iqamaNumber: w.iqamaNumber || '—',
      officeCode: w.originalOfficeId,
      officeName: GROUP_OFFICES[w.originalOfficeId]?.shortName || w.originalOfficeId,
      inHousing,
      residenceDays: calculateHousingStayDays(w.initialShelterEntryDate),
      stageKey: w.ewaaJourneyStage || 'final_exit_Prep',
      stageLabelAr: stDef?.label_ar || w.operationalStatus,
      operationCategory: opCat,
      visaIssued,
      ticketBooked,
      issuedAwaitingTicket: awaiting,
      ticketOwner: (ownerRaw as EwaaFinalExitRow['ticketOwner']) || 'office',
      ticketOwnerLabelAr: ownerLabel,
      flightAt: w.flightAt || '',
      wageRemainingSar: wageRec.remainingUnverifiedBalance,
      departed,
      responsibleName: w.responsibleEmployee || 'مختص الخروج النهائي',
    });
  }

  const activeRows = rows.filter((r) => !r.departed);
  const awaitingRows = activeRows.filter((r) => r.issuedAwaitingTicket);
  const otherActiveRows = activeRows.filter((r) => !r.issuedAwaitingTicket);
  const historyRows = rows.filter((r) => r.departed);

  return {
    all: rows,
    active: activeRows,
    awaiting_ticket: awaitingRows,
    other: otherActiveRows,
    history: historyRows,
    counts: {
      activeTotal: activeRows.length,
      documents: activeRows.filter((r) => r.operationCategory === 'documents').length,
      visaIssuance: activeRows.filter((r) => r.operationCategory === 'visa').length,
      awaitingTicket: awaitingRows.length,
      waitingOffice: awaitingRows.filter((r) => r.ticketOwner === 'office' || r.ticketOwner === 'unknown').length,
      waitingWorker: awaitingRows.filter((r) => r.ticketOwner === 'worker').length,
      ticketBooked: activeRows.filter((r) => r.operationCategory === 'ticket_booked').length,
      airport: activeRows.filter((r) => r.operationCategory === 'airport').length,
      departedHistory: historyRows.length,
    },
  };
}

export async function recordFinalExitVisaOrTicket(params: {
  workerId: string;
  action: 'issue_visa' | 'book_ticket';
  ticketResponsibility?: 'office' | 'worker' | 'employer';
  flightAt?: string;
  referenceNo: string;
  actorName: string;
}): Promise<void> {
  const worker = shelterTransferStore.getWorkerById(params.workerId);
  if (!worker) throw new Error('لم يتم العثور على ملف العاملة.');
  if (!params.referenceNo.trim()) {
    throw new Error('يرجى إدخال رقم تأشيرة الخروج النهائي أو رقم حجز التذكرة (PNR).');
  }

  const nowIso = new Date().toISOString();
  if (params.action === 'issue_visa') {
    worker.finalExitVisaIssuedAt = nowIso;
    worker.ticketResponsibility = params.ticketResponsibility || 'office';
    worker.decisionRoute = 'final_exit';
    worker.requiredAction = 'سفر / خروج نهائي';
    const nextKey: EwaaWorkflowStateKey =
      worker.ticketResponsibility === 'worker' ? 'ticket_worker' : 'ticket_office';
    shelterTransferStore.updateWorkerJourneyState({
      workerId: worker.id,
      nextStateKey: nextKey,
      actorEmployee: params.actorName,
    });
    await appendEwaaAuditLog({
      workerId: worker.id,
      workerName: worker.fullNameAr,
      actionType: 'FINAL_EXIT_VISA_ISSUED',
      stageTo: nextKey,
      actorName: params.actorName,
      summaryAr: `توثيق صدور تأشيرة الخروج النهائي (${params.referenceNo.trim()}) — مسؤولية التذكرة: ${
        worker.ticketResponsibility === 'worker' ? 'العاملة' : 'المكتب'
      }`,
    });
  } else {
    if (!params.flightAt) {
      throw new Error('يرجى تحديد تاريخ وموعد الرحلة الجوية المؤكدة.');
    }
    worker.flightAt = params.flightAt;
    if (!worker.finalExitVisaIssuedAt) worker.finalExitVisaIssuedAt = nowIso;
    shelterTransferStore.updateWorkerJourneyState({
      workerId: worker.id,
      nextStateKey: 'ticket_booked',
      actorEmployee: params.actorName,
    });
    await appendEwaaAuditLog({
      workerId: worker.id,
      workerName: worker.fullNameAr,
      actionType: 'FINAL_EXIT_TICKET_BOOKED',
      stageTo: 'ticket_booked',
      actorName: params.actorName,
      summaryAr: `تأكيد حجز تذكرة المغادرة (${params.referenceNo.trim()}) لموعد الرحلة (${params.flightAt}) — خُرجت تلقائياً من طابور انتظار التذكرة.`,
    });
  }

  broadcastEwaaTableUpdate('shelter_workers');
}

// ─── 5. System Administration Settings & 5-Suite Health QA (`/settings`) ─────

export interface EwaaSystemSettingsConfig {
  id: string;
  stayAlertThresholdDays: number;
  defaultTrialDays: number;
  maxClientTrials: number;
  dailyReportEmail: string;
  autoAssignmentEnabled: boolean;
  strictPassportFormatValidation: boolean;
  requireOfficialRefOnEvidence: boolean;
  requireSupervisorReasonOnSlaPause: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface EwaaHealthQaRunResult {
  id: string;
  ranAt: string;
  ranBy: string;
  passed: boolean;
  totalSuites: number;
  passedSuites: number;
  suites: Array<{
    key: string;
    titleAr: string;
    passed: boolean;
    detailAr: string;
  }>;
}

export const DEFAULT_EWAA_SYSTEM_SETTINGS: EwaaSystemSettingsConfig = {
  id: 'EWAA-SYS-CFG-MAIN',
  stayAlertThresholdDays: EWAA_STAY_ALERT_THRESHOLD_DAYS,
  defaultTrialDays: 7,
  maxClientTrials: 3,
  dailyReportEmail: 'HR@kas.sa',
  autoAssignmentEnabled: true,
  strictPassportFormatValidation: true,
  requireOfficialRefOnEvidence: true,
  requireSupervisorReasonOnSlaPause: true,
  updatedBy: 'النظام',
  updatedAt: '2026-12-01T08:00:00.000Z',
};

export async function loadEwaaSystemSettings(): Promise<EwaaSystemSettingsConfig> {
  const rows = await realErpDataStore.getRecords<EwaaSystemSettingsConfig>(
    'ewaa_system_settings',
    [],
    'all'
  );
  const found = (Array.isArray(rows) ? rows : []).find((r) => r.id === 'EWAA-SYS-CFG-MAIN');
  return found ? { ...DEFAULT_EWAA_SYSTEM_SETTINGS, ...found } : DEFAULT_EWAA_SYSTEM_SETTINGS;
}

export async function saveEwaaSystemSettings(
  patch: Partial<EwaaSystemSettingsConfig>,
  actorName: string
): Promise<EwaaSystemSettingsConfig> {
  const current = await loadEwaaSystemSettings();
  const next: EwaaSystemSettingsConfig = {
    ...current,
    ...patch,
    id: 'EWAA-SYS-CFG-MAIN',
    stayAlertThresholdDays: Math.max(1, Number(patch.stayAlertThresholdDays ?? current.stayAlertThresholdDays) || 20),
    defaultTrialDays: Math.max(1, Number(patch.defaultTrialDays ?? current.defaultTrialDays) || 7),
    maxClientTrials: Math.max(1, Number(patch.maxClientTrials ?? current.maxClientTrials) || 3),
    updatedBy: actorName || 'مدير النظام',
    updatedAt: new Date().toISOString(),
  };
  await realErpDataStore.saveRecords('ewaa_system_settings', [next]);
  await appendEwaaAuditLog({
    workerId: 'SYSTEM',
    workerName: 'إعدادات نظام الإيواء',
    actionType: 'EWAA_SETTINGS_UPDATED',
    actorName: next.updatedBy,
    summaryAr: `تحديث إعدادات نظام الإيواء: حد تنبيه البقاء (${next.stayAlertThresholdDays} يوماً)، التجربة (${next.defaultTrialDays} أيام)، أقصى تجارب (${next.maxClientTrials}).`,
  });
  broadcastEwaaTableUpdate('ewaa_system_settings');
  return next;
}

export async function loadEwaaHealthQaRuns(): Promise<EwaaHealthQaRunResult[]> {
  const rows = await realErpDataStore.getRecords<EwaaHealthQaRunResult>(
    'ewaa_system_health_runs',
    [],
    'all'
  );
  return (Array.isArray(rows) ? rows : []).sort((a, b) =>
    String(b.ranAt).localeCompare(String(a.ranAt))
  );
}

/**
 * Non-destructive 5-Suite Self-Diagnostic QA Harness (`run_system_health_check` parity with `ewaa/docs/ARCHITECTURE.md`):
 * Verifies Departure Gate, Service Transfer Eligibility, Return/Readmission Guardrails, SLA/Stay Thresholds, and Wage/Evidence Blockers
 * purely in-memory without polluting live worker records, then persists only the QA summary run.
 */
export async function runEwaaSystemHealthCheck(actorName: string): Promise<EwaaHealthQaRunResult> {
  const suites: EwaaHealthQaRunResult['suites'] = [];

  // Suite 1: Departure & Wage Settlement Gate
  const blockedDep = verifyDepartureGate({
    wageClaimTotal: 2500,
    payments: [{ id: 'p1', amount: 2500, status: 'reported_unverified', paidAt: new Date().toISOString(), recordedBy: 'QA' }],
    hasFinalExitVisa: true,
    hasConfirmedFlight: true,
    departureEvidenceRef: 'DEP-QA-01',
  });
  const allowedDep = verifyDepartureGate({
    wageClaimTotal: 2500,
    payments: [{ id: 'p2', amount: 2500, status: 'verified_with_evidence', evidenceRef: 'BANK-01', paidAt: new Date().toISOString(), recordedBy: 'QA' }],
    hasFinalExitVisa: true,
    hasConfirmedFlight: true,
    departureEvidenceRef: 'DEP-QA-01',
  });
  suites.push({
    key: 'departure_gate',
    titleAr: '1. بوابة المغادرة وتسوية مستحقات الأجور الموثقة',
    passed: !blockedDep.canCloseDeparture && allowedDep.canCloseDeparture,
    detailAr:
      !blockedDep.canCloseDeparture && allowedDep.canCloseDeparture
        ? 'نجح منع إغلاق المغادرة بدفعة غير موثقة، ونجح الاعتماد بعد إرفاق إثبات السداد البنكي وبوليصة المغادرة.'
        : 'خلل في فحص بوابة المغادرة.',
  });

  // Suite 2: Fact-Driven Intake & Intent Mismatch Guard
  const mismatchObs = intakeObservation({
    source: 'employer',
    worker_intent: 'transfer',
    employer_intent: 'final_exit',
    in_housing_receipt: true,
    belongings: [],
  });
  suites.push({
    key: 'intake_intent_guard',
    titleAr: '2. محرك الوقائع وكشف تعارض رغبة العاملة مع صاحب العمل',
    passed: Boolean(mismatchObs.needs_intent_alignment) && mismatchObs.decision_route === null,
    detailAr:
      Boolean(mismatchObs.needs_intent_alignment) && mismatchObs.decision_route === null
        ? 'نجح رصد تعارض الرغبات ومنع القفز المباشر للنقل قبل حسم التوافق.'
        : 'خلل في فحص تعارض الرغبات.',
  });

  // Suite 3: Final-Exit Issued Visa Awaiting Ticket Queue Separation
  const awaitingCheck = isIssuedVisaAwaitingTicket({
    visa_status: 'issued',
    facts: { ticket_status: 'pending' },
    journey_status: 'active',
  });
  const bookedExcluded = isIssuedVisaAwaitingTicket({
    visa_status: 'issued',
    facts: { ticket_status: 'booked' },
    journey_status: 'active',
  });
  suites.push({
    key: 'final_exit_ticket_queue',
    titleAr: '3. فصل طابور «خروج نهائي صادر — بانتظار التذكرة» عن المحجوز لهن',
    passed: awaitingCheck === true && bookedExcluded === false,
    detailAr:
      awaitingCheck && !bookedExcluded
        ? 'تظهر الصادر لهن تأشيرة بدون تذكرة في الطابور وتخرج منه تلقائياً فور تأكيد الحجز.'
        : 'خلل في فصل طابور التذاكر.',
  });

  // Suite 4: 28-State Workflow Catalog & SLA Integrity
  const hasAll28 = EWAA_WORKFLOW_STATES.length >= 28 && EWAA_WORKFLOW_STATES.every((s) => s.sla_hours > 0);
  suites.push({
    key: 'workflow_sla_catalog',
    titleAr: '4. تكامل مصفوفة المراحل النظامية (28 مرحلة) ومهل الـ SLA',
    passed: hasAll28,
    detailAr: hasAll28
      ? `تم التحقق من ${EWAA_WORKFLOW_STATES.length} مرحلة نظامية ومهل SLA المعتمدة.`
      : 'نقص في تعريف المراحل النظامية.',
  });

  // Suite 5: Multi-Office Isolation & 15-Module Registry Integrity
  const hasAllModules = EWAA_SIDEBAR_MODULES.length === 15 && Object.keys(GROUP_OFFICES).length === 4;
  suites.push({
    key: 'modules_and_offices',
    titleAr: '5. اكتمال وحدات نظام الإيواء (15 وحدة / 5 مجموعات) والمكاتب الأربعة',
    passed: hasAllModules,
    detailAr: hasAllModules
      ? 'جميع وحدات التشغيل والسجلات والإدارة والنظام والحساب مربوطة بالمكاتب الأربعة (SAF, YAQ, TOP, DAR).'
      : 'نقص في سجل الوحدات أو المكاتب.',
  });

  const passedSuites = suites.filter((s) => s.passed).length;
  const runResult: EwaaHealthQaRunResult = {
    id: `EWAA-QA-${Date.now()}`,
    ranAt: new Date().toISOString(),
    ranBy: actorName || 'مدير النظام',
    passed: passedSuites === suites.length,
    totalSuites: suites.length,
    passedSuites,
    suites,
  };

  await realErpDataStore.addRecord<EwaaHealthQaRunResult>('ewaa_system_health_runs', runResult);
  broadcastEwaaTableUpdate('ewaa_system_health_runs');
  return runResult;
}

export function buildTransferSummarySnapshot(officeFilter: GroupOfficeId | 'ALL' = 'ALL') {
  const allTransfers: TransferCase[] = shelterTransferStore.getTransferCases();
  const scoped =
    officeFilter === 'ALL'
      ? allTransfers
      : allTransfers.filter(
          (t) => t.originalOfficeId === officeFilter || t.executingOfficeId === officeFilter
        );
  const workers = shelterTransferStore.getWorkers(
    officeFilter === 'ALL' ? undefined : officeFilter
  );

  const active = scoped.filter(
    (t) => !['تم نقل الخدمات', 'عادت من العميل', 'ملغاة'].includes(t.transferStatus)
  );
  const preparation = active.filter((t) =>
    ['محجوزة', 'بانتظار الاتفاقية', 'جاهزة للتسليم'].includes(t.transferStatus)
  );
  const inTrial = active.filter((t) => t.transferStatus === 'خرجت للعميل');
  const readyToConfirm = active.filter(
    (t) =>
      t.transferStatus === 'بانتظار نقل الخدمات' ||
      t.clientDecision === 'موافق على نقل الخدمات'
  );
  const agreementMissing = active.filter((t) => !t.agreementRefNo && !t.agreementFileUrl);
  const paymentMissing = active.filter((t) => Number(t.remainingAmount || 0) > 0);
  const trialOverdue = inTrial.filter((t) => {
    const st = shelterTransferStore.calculateFollowupStatus(t);
    return st.isOverdue;
  });
  const returned = scoped.filter((t) => t.transferStatus === 'عادت من العميل');
  const completed = scoped.filter((t) => t.transferStatus === 'تم نقل الخدمات');
  const eligibleCandidates = workers.filter(
    (w) => w.operationalStatus === 'متاحة لنقل الخدمات'
  );

  return {
    scoped,
    active,
    eligibleCandidates,
    counts: {
      activeTotal: active.length,
      preparation: preparation.length,
      inTrial: inTrial.length,
      readyToConfirm: readyToConfirm.length,
      candidates: eligibleCandidates.length,
      agreementMissing: agreementMissing.length,
      paymentMissing: paymentMissing.length,
      trialOverdue: trialOverdue.length,
      returned: returned.length,
      completed: completed.length,
    },
  };
}

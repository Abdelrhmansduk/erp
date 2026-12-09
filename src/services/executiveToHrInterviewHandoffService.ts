/**
 * Executive Interview Committee -> HR Optional Ordered Handoff Service
 * (محرك إحالة نتائج مقابلات قسم الشيخ خالد وأ. ناصر والمستشار هاني اختيارياً إلى قسم الموارد البشرية بنفس الترتيب 100%)
 */

import * as XLSX from 'xlsx';
import {
  type HrInterviewCandidateRow,
  type HrInterviewScheduleConfig,
  type HrInterviewStage,
  type InterviewExportStatusScope,
  type StoredHrInterviewBatch,
  resolveCandidatesForStatusExport,
  formatInterviewQualificationLabelAr,
  scheduleInterviewsByTotalDuration,
} from './hrInterviewSchedulerEngine';
import { applyThemedGenericWorkbookStyles } from './excelThemeEngine';
import { realErpDataStore } from './realErpDataStore';
import { cryptoRandomInt } from '../utils/securitySanitizers';

export type ExecutiveHandoffScope = InterviewExportStatusScope | 'SELECTED_ROWS';

export type ExecutiveHandoffOrderMode = 'keep_original' | 'renumber_1_to_n';

export interface ExecutiveToHrHandoffRecord {
  id: string;
  reference_no: string;
  company_id: string;
  executive_batch_id: string;
  executive_batch_title: string;
  executive_stage_name: string;
  hr_target_batch_id: string;
  sent_by_name: string;
  sent_by_email: string;
  status_scope: ExecutiveHandoffScope;
  order_mode: ExecutiveHandoffOrderMode;
  candidates_count: number;
  qualified_count: number;
  waitlist_count: number;
  rejected_count: number;
  pending_count: number;
  delivered_to_hr_portal: boolean;
  delivered_via_email: boolean;
  executive_notes: string;
  ordered_candidates: HrInterviewCandidateRow[];
  hr_status: string;
  created_at: string;
  updated_at: string;
}

export interface PrepareOrderedHandoffOptions {
  stageCandidates: HrInterviewCandidateRow[];
  filteredViewCandidates?: HrInterviewCandidateRow[];
  selectedRowIds?: ReadonlySet<string>;
  scope: ExecutiveHandoffScope;
  orderMode: ExecutiveHandoffOrderMode;
}

export function getExecutiveHandoffScopeLabelAr(scope: ExecutiveHandoffScope): string {
  switch (scope) {
    case 'MATCH_ACTIVE_VIEW':
      return 'مطابق للعرض/الفلتر النشط حالياً';
    case 'SELECTED_ROWS':
      return 'المرشحون المحددون يدوياً بالجدول';
    case 'QUALIFIED':
      return 'المتأهلون فقط';
    case 'QUALIFIED_AND_WAITLIST':
      return 'المتأهلون + قائمة الاحتياط';
    case 'WAITLIST':
      return 'قائمة الاحتياط فقط';
    case 'PENDING':
      return 'قيد التقييم فقط';
    case 'REJECTED':
      return 'المستبعدون فقط';
    case 'ALL_STAGE':
    default:
      return 'جميع المرشحين بكافة الحالات';
  }
}

/**
 * Deep-clones and filters Executive candidates for HR handoff while strictly preserving
 * 100% of their relative order (`index 0..K-1`) with zero re-sorting.
 */
export function prepareOrderedExecutiveCandidatesForHr(
  options: PrepareOrderedHandoffOptions
): HrInterviewCandidateRow[] {
  const {
    stageCandidates,
    filteredViewCandidates,
    selectedRowIds,
    scope,
    orderMode,
  } = options;

  let sourceOrdered: HrInterviewCandidateRow[];

  if (scope === 'SELECTED_ROWS') {
    const idSet = selectedRowIds || new Set<string>();
    // Iterate strictly over stageCandidates in their exact current sequence
    sourceOrdered = stageCandidates.filter((c) => idSet.has(c.id));
  } else {
    sourceOrdered = resolveCandidatesForStatusExport({
      scope,
      scheduledCandidates: stageCandidates,
      visibleCandidates:
        filteredViewCandidates && filteredViewCandidates.length > 0
          ? filteredViewCandidates
          : stageCandidates.filter((c) => c.included !== false),
    }).rows;
  }

  return sourceOrdered.map((orig, idx) => {
    const clonedCard = orig.evaluationCard
      ? JSON.parse(JSON.stringify(orig.evaluationCard))
      : undefined;
    const origNumber = Number(orig.orderIndex) > 0 ? Number(orig.orderIndex) : idx + 1;
    const nextOrderNumber = orderMode === 'keep_original' ? origNumber : idx + 1;

    return {
      ...orig,
      id: `HR-EXEC-CAND-${Date.now()}-${idx + 1}-${cryptoRandomInt(100, 999)}`,
      orderIndex: nextOrderNumber,
      lockedOrderIndex: orderMode === 'keep_original' ? origNumber : undefined,
      executiveOriginalOrderIndex: origNumber,
      included: true,
      evaluationCard: clonedCard,
      // Reset HR notification delivery flags so HR starts clean with its own notifications
      whatsappStatus: 'idle',
      whatsappSentAt: undefined,
      emailStatus: 'idle',
      emailSentAt: undefined,
      emailReferenceNo: undefined,
    };
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    for (let j = 0; j < sub.length; j += 1) {
      binary += String.fromCharCode(sub[j]);
    }
  }
  return typeof btoa === 'function'
    ? btoa(binary)
    : (globalThis as unknown as { Buffer: { from(b: Uint8Array): { toString(e: string): string } } }).Buffer.from(
        bytes
      ).toString('base64');
}

export function buildExecutiveOrderedHandoffXlsx(params: {
  candidates: HrInterviewCandidateRow[];
  batchTitle: string;
  stageNameAr: string;
  sentByName: string;
  executiveNotes?: string;
  entityCode?: string;
}): { bytes: Uint8Array; base64: string; fileName: string } {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  const headers = [
    'رقم الترتيب المعتمد',
    'الترتيب الأصلي بالقسم التنفيذي',
    'اسم المرشح',
    'المسمى الوظيفي',
    'القسم المستهدف',
    'رقم الجوال',
    'البريد الإلكتروني',
    'الجنسية',
    'قرار لجنة القيادة التنفيذية',
    'نسبة التقييم (%)',
    'توصية وملاحظات اللجنة التنفيذية',
    'ملف السيرة الذاتية (CV)',
  ];

  const rows = params.candidates.map((c, idx) => [
    c.orderIndex || idx + 1,
    c.executiveOriginalOrderIndex ?? c.orderIndex ?? idx + 1,
    c.candidateName,
    c.jobTitle || 'مرشح معتمد',
    c.department || '—',
    c.phone || '—',
    c.email || '—',
    c.nationality || '—',
    formatInterviewQualificationLabelAr(c.qualificationStatus),
    c.evaluationScore !== undefined
      ? Number(c.evaluationScore)
      : c.evaluationCard?.overallScorePercent !== undefined
      ? Number(c.evaluationCard.overallScorePercent)
      : '—',
    [c.evaluationNotes, c.notes, params.executiveNotes].filter(Boolean).join(' | ') || '—',
    c.cvFileName || '—',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(16, h.length + 6) }));
  XLSX.utils.book_append_sheet(wb, ws, 'نتائج المقابلات بنفس الترتيب');

  const bytes = applyThemedGenericWorkbookStyles(wb, {
    uiTheme: 'monochrome',
    entityCode: params.entityCode || 'HQ',
  });
  const safeSlug = String(params.batchTitle || 'مقابلات_القيادة')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '_')
    .slice(0, 36);
  const fileName = `نتائج_مقابلات_القيادة_للموارد_البشرية_${safeSlug}_${new Date().toISOString().slice(0, 10)}.xlsx`;

  return {
    bytes,
    base64: uint8ToBase64(bytes),
    fileName,
  };
}

export interface ExecuteExecutiveToHrHandoffParams {
  companyId: string;
  executiveBatchId: string;
  executiveBatchTitle: string;
  executiveStage: HrInterviewStage;
  filteredViewCandidates?: HrInterviewCandidateRow[];
  selectedRowIds?: ReadonlySet<string>;
  scope: ExecutiveHandoffScope;
  orderMode: ExecutiveHandoffOrderMode;
  deliverToHrPortal: boolean;
  deliverViaEmail: boolean;
  ccExecutiveOptional?: boolean;
  executiveNotes?: string;
  senderName: string;
  senderEmail: string;
}

export interface ExecuteExecutiveToHrHandoffResult {
  ok: boolean;
  referenceNo: string;
  candidatesCount: number;
  hrBatchId?: string;
  emailSentOk: boolean;
  handoffRecord: ExecutiveToHrHandoffRecord;
  orderedCandidates: HrInterviewCandidateRow[];
  errorAr?: string;
}

export async function executeExecutiveToHrOrderedHandoff(
  params: ExecuteExecutiveToHrHandoffParams
): Promise<ExecuteExecutiveToHrHandoffResult> {
  const orderedCandidates = prepareOrderedExecutiveCandidatesForHr({
    stageCandidates: params.executiveStage.candidates,
    filteredViewCandidates: params.filteredViewCandidates,
    selectedRowIds: params.selectedRowIds,
    scope: params.scope,
    orderMode: params.orderMode,
  });

  if (orderedCandidates.length === 0) {
    throw new Error('لا يوجد مرشحون ضمن النطاق المحدد لإرسالهم إلى قسم الموارد البشرية.');
  }

  const nowIso = new Date().toISOString();
  const referenceNo = `EXEC-HR-${new Date().getFullYear()}-${Date.now().toString().slice(-5)}`;
  const targetCompany =
    params.companyId && params.companyId !== 'all' && params.companyId !== 'HQ'
      ? params.companyId
      : 'SAF';

  let hrBatchId = '';

  // Option A: Direct in-system handoff into HR's `hr_interview_schedules` preserving 100% order
  if (params.deliverToHrPortal) {
    hrBatchId = `HR-FROM-EXEC-${Date.now()}-${cryptoRandomInt(100, 999)}`;
    const hrStageId = `STAGE-EXEC-HND-${Date.now()}`;
    const clonedConfig: HrInterviewScheduleConfig = {
      ...JSON.parse(JSON.stringify(params.executiveStage.config)),
    };

    const scheduledForHr = scheduleInterviewsByTotalDuration(
      orderedCandidates,
      clonedConfig
    ).candidates;

    const hrStage: HrInterviewStage = {
      id: hrStageId,
      stageNumber: 1,
      stageNameAr: `نتائج معتمدة من القيادة التنفيذية (${getExecutiveHandoffScopeLabelAr(params.scope)})`,
      fileName: params.executiveStage.fileName || params.executiveBatchTitle,
      config: clonedConfig,
      candidates: scheduledForHr,
      createdAt: nowIso,
    };

    const hrBatch: StoredHrInterviewBatch = {
      id: hrBatchId,
      company_id: targetCompany,
      title: `[إحالة القيادة التنفيذية • ${referenceNo}] ${params.executiveBatchTitle}`,
      fileName: params.executiveStage.fileName || `${referenceNo}.xlsx`,
      config: clonedConfig,
      candidates: scheduledForHr,
      stages: [hrStage],
      activeStageId: hrStageId,
      handoffSource: {
        fromWorkspace: 'executive',
        handoffId: referenceNo,
        referenceNo,
        sentByName: params.senderName,
        sentByEmail: params.senderEmail,
        executiveBatchTitle: params.executiveBatchTitle,
        executiveStageName: params.executiveStage.stageNameAr,
        orderMode: params.orderMode,
        sentAt: nowIso,
        executiveNotes: params.executiveNotes?.trim() || undefined,
      },
      created_at: nowIso,
      updated_at: nowIso,
    };

    await realErpDataStore.addRecord<StoredHrInterviewBatch>('hr_interview_schedules', hrBatch);

    // Notify HR inside the shared Corporate Internal Mailbox
    await realErpDataStore.addRecord('corporate_internal_mailbox', {
      id: `MAIL-HND-${Date.now()}`,
      reference_no: referenceNo,
      company_id: 'ALL',
      direction: 'INTERNAL_EMPLOYEES',
      sender_name: params.senderName,
      sender_title: 'لجنة المقابلات التنفيذية',
      sender_email: params.senderEmail,
      resend_envelope_from: `${params.senderEmail.split('@')[0].toLowerCase()}@kas-erp.com`,
      to_emails: ['HR@kas.sa'],
      cc_emails: params.ccExecutiveOptional ? ['Khalid@kas.sa'] : [],
      recipient_label: 'إدارة الموارد البشرية (HR@kas.sa)',
      subject: `إحالة نتائج مقابلات معتمدة بنفس الترتيب (${orderedCandidates.length} مرشح) — ${params.executiveBatchTitle}`,
      body_text: [
        `تمت إحالة نتائج المقابلات المعتمدة من قسم القيادة التنفيذية (${params.senderName}) إلى قسم الموارد البشرية بنفس الترتيب المعتمد (${orderedCandidates.length} مرشح).`,
        `• رقم المرجع: ${referenceNo}`,
        `• الدفعة والمرحلة: ${params.executiveBatchTitle} — ${params.executiveStage.stageNameAr}`,
        `• نطاق الإحالة: ${getExecutiveHandoffScopeLabelAr(params.scope)}`,
        params.executiveNotes?.trim() ? `• توجيه وملاحظات اللجنة: ${params.executiveNotes.trim()}` : '',
        `ستجدون الدفعة جاهزة ومرتبة تلقائياً داخل شاشة (رفع جدول المعاينات وتنسيق أوقات القدوم).`,
      ]
        .filter(Boolean)
        .join('\n'),
      attachment_names: [],
      provider: 'erp-internal-handoff',
      message_id: `handoff-${referenceNo}`,
      status: 'تم الإرسال والتسليم',
      created_at: nowIso,
    });
  }

  // Option B: Direct Email with Ordered `.xlsx` Attachment to HR@kas.sa via Resend
  let emailSentOk = false;
  if (params.deliverViaEmail) {
    const excelAttachment = buildExecutiveOrderedHandoffXlsx({
      candidates: orderedCandidates,
      batchTitle: params.executiveBatchTitle,
      stageNameAr: params.executiveStage.stageNameAr,
      sentByName: params.senderName,
      executiveNotes: params.executiveNotes,
      entityCode: targetCompany,
    });

    const summaryPreviewLines = orderedCandidates
      .slice(0, 25)
      .map(
        (c, i) =>
          `${i + 1}. [ترتيب #${c.orderIndex}] ${c.candidateName} — ${c.jobTitle || 'مرشح'} (${formatInterviewQualificationLabelAr(c.qualificationStatus)}${
            c.evaluationScore !== undefined ? ` • ${c.evaluationScore}%` : ''
          })`
      )
      .join('\n');

    try {
      const resp = await fetch('/api/hr-email-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mailScope: 'internal_employees',
          senderName: `${params.senderName} - Executive Committee`,
          senderEmail: params.senderEmail,
          skipHrSignature: true,
          subject: `[${referenceNo}] نتائج مقابلات القيادة التنفيذية المعتمدة بنفس الترتيب (${orderedCandidates.length} مرشح) — ${params.executiveBatchTitle}`,
          toEmails: ['HR@kas.sa', 'hr@kas-erp.com'],
          ccEmails: params.ccExecutiveOptional ? ['Khalid@kas.sa'] : [],
          plainTextBody: [
            'إلى / إدارة الموارد البشرية المحترمين (أ. ريم احمد بن حسين)،',
            'السلام عليكم ورحمة الله وبركاته،،،',
            '',
            `مرفق لكم كشف نتائج المقابلات المعتمدة من قسم القيادة التنفيذية (${params.senderName}) مرتباً بنفس التسلسل والأولوية المعتمدة (${orderedCandidates.length} مرشح):`,
            `• رقم مرجع الإحالة: ${referenceNo}`,
            `• اسم الدفعة: ${params.executiveBatchTitle} (${params.executiveStage.stageNameAr})`,
            `• الفئة المُحالة: ${getExecutiveHandoffScopeLabelAr(params.scope)}`,
            params.executiveNotes?.trim() ? `• توجيهات اللجنة التنفيذية: ${params.executiveNotes.trim()}` : '',
            '',
            'أولوية وترتيب المرشحين المعتمد:',
            summaryPreviewLines,
            orderedCandidates.length > 25 ? `... وبقية المرشحين (${orderedCandidates.length}) بالكامل في شيت Excel المرفق.` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          attachments: [
            {
              fileName: excelAttachment.fileName,
              mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              sizeBytes: excelAttachment.bytes.length,
              base64Content: excelAttachment.base64,
            },
          ],
        }),
      });
      const json = await resp.json().catch(() => ({}));
      emailSentOk = Boolean(resp.ok && json?.ok);
    } catch {
      emailSentOk = false;
    }
  }

  const qualifiedCount = orderedCandidates.filter((c) => c.qualificationStatus === 'qualified').length;
  const waitlistCount = orderedCandidates.filter((c) => c.qualificationStatus === 'waitlist').length;
  const rejectedCount = orderedCandidates.filter((c) => c.qualificationStatus === 'rejected').length;
  const pendingCount = orderedCandidates.filter(
    (c) => !c.qualificationStatus || c.qualificationStatus === 'pending'
  ).length;

  const handoffRecord: ExecutiveToHrHandoffRecord = {
    id: `EXEC-HND-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    reference_no: referenceNo,
    company_id: 'ALL',
    executive_batch_id: params.executiveBatchId,
    executive_batch_title: params.executiveBatchTitle,
    executive_stage_name: params.executiveStage.stageNameAr,
    hr_target_batch_id: hrBatchId,
    sent_by_name: params.senderName,
    sent_by_email: params.senderEmail,
    status_scope: params.scope,
    order_mode: params.orderMode,
    candidates_count: orderedCandidates.length,
    qualified_count: qualifiedCount,
    waitlist_count: waitlistCount,
    rejected_count: rejectedCount,
    pending_count: pendingCount,
    delivered_to_hr_portal: params.deliverToHrPortal,
    delivered_via_email: emailSentOk,
    executive_notes: String(params.executiveNotes || '').trim(),
    ordered_candidates: orderedCandidates,
    hr_status: 'تم الإرسال لقسم الموارد البشرية',
    created_at: nowIso,
    updated_at: nowIso,
  };

  await realErpDataStore.addRecord<ExecutiveToHrHandoffRecord>(
    'executive_to_hr_interview_handoffs',
    handoffRecord
  );

  return {
    ok: params.deliverToHrPortal || emailSentOk,
    referenceNo,
    candidatesCount: orderedCandidates.length,
    hrBatchId: hrBatchId || undefined,
    emailSentOk,
    handoffRecord,
    orderedCandidates,
  };
}

export async function loadExecutiveToHrHandoffs(): Promise<ExecutiveToHrHandoffRecord[]> {
  const rows = await realErpDataStore.getRecords<ExecutiveToHrHandoffRecord>(
    'executive_to_hr_interview_handoffs',
    [],
    'all'
  );
  return Array.isArray(rows)
    ? [...rows].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    : [];
}

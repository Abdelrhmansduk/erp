import { describe, it, expect, beforeEach } from 'vitest';
import { authService } from '../authService';
import { findAllowedKasEmployee } from '../../config/kasAllowedEmails';
import { canAccessExecutiveInterviews } from '../../config/executiveAnalyticsAccess';
import {
  createInitialInterviewStage,
  type HrInterviewCandidateRow,
  type StoredHrInterviewBatch,
} from '../hrInterviewSchedulerEngine';
import {
  buildExecutiveOrderedHandoffXlsx,
  executeExecutiveToHrOrderedHandoff,
  prepareOrderedExecutiveCandidatesForHr,
} from '../executiveToHrInterviewHandoffService';
import { realErpDataStore } from '../realErpDataStore';
import { SIDEBAR_MENU } from '../../data/sidebarMenu';
import { resolveUserVisibilityAccess } from '../moduleVisibility';

function buildUserProfile(email: string) {
  const emp = findAllowedKasEmployee(email);
  expect(emp).not.toBeNull();
  return {
    id: emp!.id,
    email: emp!.email,
    username: emp!.username,
    full_name: emp!.nameAr,
    role: emp!.titleAr,
    company_id: emp!.company_id,
    department_id: emp!.department_id,
    default_tab: emp!.defaultTab,
    allowed_tabs_override: emp!.allowedTabsOverride,
    extra_allowed_departments: emp!.extraAllowedDepartments,
  };
}

function makeCandidate(
  id: string,
  orderIndex: number,
  name: string,
  qualificationStatus: HrInterviewCandidateRow['qualificationStatus'],
  score: number
): HrInterviewCandidateRow {
  return {
    id,
    orderIndex,
    candidateName: name,
    phone: '0501234567',
    email: `${id.toLowerCase()}@example.com`,
    jobTitle: 'مهندس برمجيات',
    department: 'التطوير',
    nationality: 'سعودي',
    nationalId: '1012345678',
    location: 'المقر الرئيسي',
    interviewer: 'لجنة المقابلات التنفيذية',
    notes: `ملاحظة ${name}`,
    included: true,
    qualificationStatus,
    evaluationScore: score,
    slotDurationMinutes: 15,
    startTime24: '09:00',
    endTime24: '09:15',
    startTimeAr: '09:00 صباحاً',
    endTimeAr: '09:15 صباحاً',
    exactArrivalTime24: '08:55',
    exactArrivalTimeAr: '08:55 صباحاً',
    exactArrivalTimeEn: '08:55 AM',
    whatsappStatus: 'idle',
    emailStatus: 'idle',
  };
}

describe('Isolated Executive Interview System & Exact-Order Optional HR Handoff', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('grants executive-interview-scheduler strictly to Khalid, Nasser, Hani, and Dev while blocking HR (Reem) and other departments', () => {
    for (const allowedEmail of [
      'khalid@kas.sa',
      'n.alshetwi@kas.sa',
      'hani@kas.sa',
      'a.salif.dev@kas.sa',
    ]) {
      expect(canAccessExecutiveInterviews(allowedEmail)).toBe(true);
      const profile = buildUserProfile(allowedEmail);
      expect(authService.isTabAuthorizedForUser(profile as any, 'executive-interview-scheduler')).toBe(
        true
      );
    }

    // Strictly blocked for HR Manager (hr@kas.sa) and Finance
    for (const blockedEmail of ['hr@kas.sa', 'a.alkinani.acc@kas.sa']) {
      expect(canAccessExecutiveInterviews(blockedEmail)).toBe(false);
      const profile = buildUserProfile(blockedEmail);
      expect(authService.isTabAuthorizedForUser(profile as any, 'executive-interview-scheduler')).toBe(
        false
      );
      const vis = resolveUserVisibilityAccess(SIDEBAR_MENU, profile);
      const flatHrefs = (vis.visibleMenu || []).flatMap((s) => [
        s.href,
        ...(s.children || []).map((c) => c.href),
      ]);
      expect(flatHrefs).not.toContain('executive-interview-scheduler');
    }
  });

  it('keeps executive_interview_schedules 100% isolated from hr_interview_schedules until optional handoff is triggered', async () => {
    const stage = createInitialInterviewStage();
    stage.candidates = [
      makeCandidate('C-1', 1, 'عبدالرحمن الأول', 'qualified', 95),
      makeCandidate('C-2', 16, 'عامر الثاني', 'qualified', 89),
      makeCandidate('C-3', 20, 'محمد الثالث', 'rejected', 50),
      makeCandidate('C-4', 25, 'ناصر الرابع', 'qualified', 92),
    ];

    const execBatch: StoredHrInterviewBatch = {
      id: 'EXEC-BATCH-001',
      company_id: 'SAF',
      title: 'مقابلات تطوير الأعمال — الدفعة الأولى',
      fileName: 'exec_sheet.xlsx',
      config: stage.config,
      candidates: stage.candidates,
      stages: [stage],
      activeStageId: stage.id,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    await realErpDataStore.addRecord('executive_interview_schedules', execBatch);

    // Before handoff: HR table is completely empty
    const hrBefore = await realErpDataStore.getRecords<StoredHrInterviewBatch>(
      'hr_interview_schedules',
      [],
      'SAF'
    );
    expect(hrBefore).toHaveLength(0);

    // Trigger optional handoff for QUALIFIED candidates with keep_original order numbers ([1, 16, 25])
    const handoffRes = await executeExecutiveToHrOrderedHandoff({
      companyId: 'SAF',
      executiveBatchId: execBatch.id,
      executiveBatchTitle: execBatch.title,
      executiveStage: stage,
      scope: 'QUALIFIED',
      orderMode: 'keep_original',
      deliverToHrPortal: true,
      deliverViaEmail: false,
      executiveNotes: 'اعتماد التعيين حسب الترتيب المرفق تماماً',
      senderName: 'أ. ناصر شتوى الشتوى',
      senderEmail: 'n.alshetwi@kas.sa',
    });

    expect(handoffRes.ok).toBe(true);
    expect(handoffRes.candidatesCount).toBe(3);

    const hrAfter = await realErpDataStore.getRecords<StoredHrInterviewBatch>(
      'hr_interview_schedules',
      [],
      'SAF'
    );
    expect(hrAfter).toHaveLength(1);
    const deliveredCands = hrAfter[0].stages?.[0]?.candidates || hrAfter[0].candidates;

    // Exact candidate sequence & exact original order numbers preserved!
    expect(deliveredCands.map((c) => c.candidateName)).toEqual([
      'عبدالرحمن الأول',
      'عامر الثاني',
      'ناصر الرابع',
    ]);
    expect(deliveredCands.map((c) => c.orderIndex)).toEqual([1, 16, 25]);
    expect(deliveredCands.map((c) => c.evaluationScore)).toEqual([95, 89, 92]);

    // Also test sequential 1..N renumbering while keeping exact relative order
    const renumbered = prepareOrderedExecutiveCandidatesForHr({
      stageCandidates: stage.candidates,
      scope: 'QUALIFIED',
      orderMode: 'renumber_1_to_n',
    });
    expect(renumbered.map((c) => c.candidateName)).toEqual([
      'عبدالرحمن الأول',
      'عامر الثاني',
      'ناصر الرابع',
    ]);
    expect(renumbered.map((c) => c.orderIndex)).toEqual([1, 2, 3]);
    expect(renumbered.map((c) => c.executiveOriginalOrderIndex)).toEqual([1, 16, 25]);

    // Verify Excel workbook generation succeeds cleanly
    const xlsxOut = buildExecutiveOrderedHandoffXlsx({
      candidates: deliveredCands,
      batchTitle: execBatch.title,
      stageNameAr: stage.stageNameAr,
      sentByName: 'الشيخ خالد السليم',
    });
    expect(xlsxOut.bytes.byteLength).toBeGreaterThan(1000);
    expect(xlsxOut.base64.length).toBeGreaterThan(500);
  });
});

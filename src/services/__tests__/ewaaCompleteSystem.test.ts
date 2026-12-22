import { beforeEach, describe, expect, it } from 'vitest';
import { shelterTransferStore } from '../shelterTransferStore';
import {
  EWAA_MODULE_GROUPS,
  EWAA_SIDEBAR_MODULES,
  acknowledgeOrResolveEwaaEscalation,
  buildEwaaFinalExitQueues,
  buildEwaaUnifiedWorkQueue,
  listReadmissionEligibleWorkers,
  loadEwaaEscalations,
  loadPhysicalHousingExitRegister,
  raiseEwaaEscalation,
  readmitExistingWorkerToHousing,
  reassignEwaaWorkerOwner,
  recordFinalExitVisaOrTicket,
  recordPhysicalHousingExit,
  runEwaaSystemHealthCheck,
  saveEwaaSystemSettings,
  loadEwaaSystemSettings,
} from '../ewaaCompleteSystemService';

describe('Complete Ewaa 15-Module Housing Operations Engine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('registers all 16 canonical Ewaa modules (including /pilot) across the 5 sidebar groups', () => {
    expect(Object.keys(EWAA_MODULE_GROUPS)).toEqual([
      'operations',
      'records',
      'management',
      'system',
      'account',
    ]);
    expect(EWAA_SIDEBAR_MODULES).toHaveLength(16);

    const keys = EWAA_SIDEBAR_MODULES.map((m) => m.key);
    expect(keys).toEqual([
      'dashboard',
      'workers',
      'alerts',
      'followups',
      'pilot',
      'housing',
      'readmission',
      'transfers',
      'final-exit',
      'exits',
      'azhelha',
      'workload',
      'reports',
      'imports',
      'settings',
      'my-settings',
    ]);
  });

  it('enforces HandoverPartyCheck on physical housing exits (/exits)', async () => {
    const added = shelterTransferStore.addWorker({
      fullNameAr: 'آنا رييس',
      fullNameEn: 'Ana Reyes',
      nationality: 'الفلبين',
      passportNumber: 'P7711001',
      originalOfficeId: 'SAF',
      initialEntryReason: 'استلام للسكن',
      operationalStatus: 'داخل السكن',
      responsibleEmployee: 'مشرف الإيواء',
    });
    expect(added.worker).toBeDefined();
    const workerId = added.worker!.id;

    // Blocks exit when belongings are not cleared
    await expect(
      recordPhysicalHousingExit({
        workerId,
        exitCategory: 'airport',
        destination: 'مطار الملك خالد الدولي',
        recipientPartyName: 'فهد المرافق',
        recipientPartyId: '1088776655',
        operationRef: 'EX-2026-01',
        belongingsCleared: false,
        authorizedBy: 'مشرف السكن',
      })
    ).rejects.toThrow();

    // Blocks exit without recipient party details
    await expect(
      recordPhysicalHousingExit({
        workerId,
        exitCategory: 'airport',
        destination: 'مطار الملك خالد الدولي',
        recipientPartyName: '',
        recipientPartyId: '',
        operationRef: 'EX-2026-01',
        belongingsCleared: true,
        authorizedBy: 'مشرف السكن',
      })
    ).rejects.toThrow();

    // Succeeds when HandoverPartyCheck + operationRef + belongingsCleared are satisfied
    const exitRec = await recordPhysicalHousingExit({
      workerId,
      exitCategory: 'airport',
      destination: 'مطار الملك خالد الدولي - صالة 2',
      recipientPartyName: 'فهد المرافق الرسمي',
      recipientPartyId: '1088776655',
      operationRef: 'EX-2026-01',
      belongingsCleared: true,
      authorizedBy: 'مشرف السكن',
    });

    expect(exitRec.exit_category).toBe('airport');
    expect(exitRec.belongings_cleared).toBe(true);
    const allExits = await loadPhysicalHousingExitRegister();
    expect(allExits.some((r) => r.id === exitRec.id)).toBe(true);
  });

  it('excludes active-stay workers from readmission and opens a new stay for exited workers (/workers/readmit)', async () => {
    const insideAdded = shelterTransferStore.addWorker({
      fullNameAr: 'ماريا داخل السكن',
      fullNameEn: 'Maria Inside',
      nationality: 'الفلبين',
      passportNumber: 'P7711002',
      originalOfficeId: 'SAF',
      initialEntryReason: 'استلام حالي',
      operationalStatus: 'داخل السكن',
    });
    const exitedAdded = shelterTransferStore.addWorker({
      fullNameAr: 'جريس خارج السكن',
      fullNameEn: 'Grace Exited',
      nationality: 'كينيا',
      passportNumber: 'P7711003',
      originalOfficeId: 'YAQ',
      initialEntryReason: 'إقامة سابقة مغلقة',
      operationalStatus: 'مغلق',
    });
    exitedAdded.worker!.physicalPresence = 'departed';

    const eligible = listReadmissionEligibleWorkers('ALL');
    expect(eligible.some((w) => w.id === insideAdded.worker!.id)).toBe(false);
    expect(eligible.some((w) => w.id === exitedAdded.worker!.id)).toBe(true);

    await expect(
      readmitExistingWorkerToHousing({
        workerId: insideAdded.worker!.id,
        entryReasonLabelAr: 'عودة للسكن',
        workerIntent: 'transfer',
        employerIntent: 'transfer',
        returnReportRef: 'RET-901',
        actorName: 'مشرف السكن',
      })
    ).rejects.toThrow();

    const readmitRes = await readmitExistingWorkerToHousing({
      workerId: exitedAdded.worker!.id,
      entryReasonLabelAr: 'عودة من صاحب العمل لتسوية أو توجيه جديد',
      workerIntent: 'transfer',
      employerIntent: 'transfer',
      returnReportRef: 'RET-902',
      actorName: 'مشرف السكن',
    });

    expect(readmitRes.ok).toBe(true);
    expect(readmitRes.caseCode).toBeTruthy();
  });

  it('separates final-exit issued-awaiting-ticket queue and auto-removes worker upon ticket booking (/final-exit)', async () => {
    const added = shelterTransferStore.addWorker({
      fullNameAr: 'سارة ترحيل',
      fullNameEn: 'Sara Exit',
      nationality: 'أوغندا',
      passportNumber: 'P7711004',
      originalOfficeId: 'DAR',
      initialEntryReason: 'طلب خروج نهائي',
      operationalStatus: 'مرحلة الترحيل',
      requiredAction: 'سفر / خروج نهائي',
    });
    const workerId = added.worker!.id;

    // Issue final exit visa with office ticket responsibility -> enters awaiting_ticket
    await recordFinalExitVisaOrTicket({
      workerId,
      action: 'issue_visa',
      ticketResponsibility: 'office',
      referenceNo: 'VISA-2026-881',
      actorName: 'مختص الخروج النهائي',
    });

    const afterVisa = buildEwaaFinalExitQueues('ALL');
    expect(afterVisa.awaiting_ticket.some((r) => r.workerId === workerId)).toBe(true);
    expect(afterVisa.counts.waitingOffice).toBeGreaterThanOrEqual(1);

    // Book flight ticket -> exits awaiting_ticket queue automatically
    await recordFinalExitVisaOrTicket({
      workerId,
      action: 'book_ticket',
      flightAt: '2026-12-28T22:30',
      referenceNo: 'PNR-SV774',
      actorName: 'مختص الخروج النهائي',
    });

    const afterTicket = buildEwaaFinalExitQueues('ALL');
    expect(afterTicket.awaiting_ticket.some((r) => r.workerId === workerId)).toBe(false);
    expect(afterTicket.other.some((r) => r.workerId === workerId)).toBe(true);
  });

  it('handles owner reassignment, supervisory escalations, settings persistence, and 5-suite QA health check', async () => {
    const added = shelterTransferStore.addWorker({
      fullNameAr: 'لينا متابعة',
      fullNameEn: 'Lina Followup',
      nationality: 'إثيوبيا',
      passportNumber: 'P7711005',
      originalOfficeId: 'TOP',
      initialEntryReason: 'تقييم',
      operationalStatus: 'تحت التقييم',
    });
    const workerId = added.worker!.id;

    await reassignEwaaWorkerOwner({
      workerId,
      staffName: 'مختص نقل الخدمات والمتابعة',
      staffEmail: 'transfer.ops@kas.sa',
      waitingOn: 'مكتب العمل',
      actorName: 'المشرف',
    });

    const esc = await raiseEwaaEscalation({
      workerId,
      level: 2,
      reasonAr: 'تأخر رد الجهة الخارجية لأكثر من 48 ساعة',
      actorName: 'المشرف',
    });
    expect(esc.level).toBe(2);

    const wq = await buildEwaaUnifiedWorkQueue('ALL');
    const foundItem = wq.items.find((i) => i.workerId === workerId);
    expect(foundItem).toBeDefined();
    expect(foundItem?.urgencyBucket).toBe('critical');

    await acknowledgeOrResolveEwaaEscalation({
      escalationId: esc.id,
      action: 'resolve',
      resolutionNote: 'تم استلام إفادة مكتب العمل واستئناف المسار',
      actorName: 'مدير العمليات',
    });
    const escalationsAfter = await loadEwaaEscalations();
    expect(escalationsAfter.find((e) => e.id === esc.id)?.resolved_at).toBeTruthy();

    const savedSettings = await saveEwaaSystemSettings(
      { stayAlertThresholdDays: 18, defaultTrialDays: 10 },
      'مدير النظام'
    );
    expect(savedSettings.stayAlertThresholdDays).toBe(18);
    const loadedSettings = await loadEwaaSystemSettings();
    expect(loadedSettings.stayAlertThresholdDays).toBe(18);

    const qaResult = await runEwaaSystemHealthCheck('مدير النظام');
    expect(qaResult.passed).toBe(true);
    expect(qaResult.passedSuites).toBe(5);
    expect(qaResult.totalSuites).toBe(5);
  });
});

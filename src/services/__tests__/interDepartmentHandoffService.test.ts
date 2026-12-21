import { describe, it, expect, beforeEach } from 'vitest';
import {
  interDepartmentHandoffService,
  mapAuthDepartmentToHandoffKey,
} from '../interDepartmentHandoffService';

describe('InterDepartmentHandoffService & Unified Case Timeline', () => {
  beforeEach(() => {
    interDepartmentHandoffService.resetForTests();
  });

  it('creates stage handoffs, enforces multi-company isolation, and records timeline events', async () => {
    const safHandoff = await interDepartmentHandoffService.recordContractStageHandoff({
      companyId: 'SAF',
      contractNumber: 'SAF-CNT-101',
      clientName: 'عبدالله السالم',
      workerName: 'MARIA SANTOS',
      newStage: 'مساند',
      actorName: 'موظف التعاقد',
    });

    await interDepartmentHandoffService.recordContractStageHandoff({
      companyId: 'YAQ',
      contractNumber: 'YAQ-CNT-202',
      clientName: 'فهد العتيبي',
      workerName: 'ANA REYES',
      newStage: 'تذكرة',
      actorName: 'موظف التفويج',
    });

    expect(safHandoff.from_department).toBe('contracting_musaned');
    expect(safHandoff.to_department).toBe('external_dispatch');
    expect(safHandoff.status).toBe('PENDING_RECEIPT');

    const safQueue = await interDepartmentHandoffService.listHandoffs({
      companyId: 'SAF',
    });
    expect(safQueue).toHaveLength(1);
    expect(safQueue[0].case_reference).toBe('SAF-CNT-101');

    const yaqAirportQueue = await interDepartmentHandoffService.listHandoffs({
      companyId: 'YAQ',
      toDepartment: 'airport_ewaa',
    });
    expect(yaqAirportQueue).toHaveLength(1);
    expect(yaqAirportQueue[0].case_reference).toBe('YAQ-CNT-202');
  });

  it('supports one-click claim, completion, and shared internal department notes in unified timeline', async () => {
    const created = await interDepartmentHandoffService.createHandoff({
      companyId: 'SAF',
      caseReference: 'SAF-CNT-777',
      clientName: 'سعود الدوسري',
      workerName: 'GRACE CRUZ',
      stageLabel: 'وصول',
      fromDepartment: 'airport_ewaa',
      toDepartment: 'warranty_aftersales',
      actionRequiredAr: 'تأكيد تسليم العاملة برمز OTP وبدء متابعة الـ 90 يوماً',
      priority: 'urgent',
      createdBy: 'مشرف الإيواء',
    });

    const claimed = await interDepartmentHandoffService.claimAndStartHandoff({
      handoffId: created.id,
      actorName: 'أخصائي الضمان',
    });
    expect(claimed?.status).toBe('IN_PROGRESS');
    expect(claimed?.claimed_by).toBe('أخصائي الضمان');

    await interDepartmentHandoffService.addCaseInternalNote({
      companyId: 'SAF',
      caseReference: 'SAF-CNT-777',
      clientName: 'سعود الدوسري',
      authorName: 'أخصائي الضمان',
      authorDepartment: 'warranty_aftersales',
      targetDepartment: 'finance_zatca',
      messageAr: 'تم استلام العاملة بنجاح ولا توجد ملاحظات مالية معلقة.',
      createHandoffPing: false,
    });

    const completed = await interDepartmentHandoffService.completeHandoff({
      handoffId: created.id,
      actorName: 'أخصائي الضمان',
      resolutionNoteAr: 'تم توثيق محضر الاستلام الرقمي.',
    });
    expect(completed?.status).toBe('COMPLETED');

    const activeLeft = await interDepartmentHandoffService.listHandoffs({
      companyId: 'SAF',
      includeCompleted: false,
    });
    expect(activeLeft.filter((i) => i.case_reference === 'SAF-CNT-777')).toHaveLength(0);

    const timeline = await interDepartmentHandoffService.buildUnifiedCaseTimeline({
      caseReference: 'SAF-CNT-777',
      companyId: 'SAF',
    });

    expect(timeline.entries.length).toBeGreaterThanOrEqual(4);
    expect(timeline.touchedDepartments).toContain('airport_ewaa');
    expect(timeline.touchedDepartments).toContain('warranty_aftersales');
    expect(timeline.touchedDepartments).toContain('finance_zatca');
  });

  it('maps authentication department IDs cleanly to handoff department keys', () => {
    expect(mapAuthDepartmentToHandoffKey('sales_crm')).toBe('sales_crm');
    expect(mapAuthDepartmentToHandoffKey('finance')).toBe('finance_zatca');
    expect(mapAuthDepartmentToHandoffKey('ewaa_shelter')).toBe('airport_ewaa');
    expect(mapAuthDepartmentToHandoffKey('operations_musaned')).toBe('contracting_musaned');
    expect(mapAuthDepartmentToHandoffKey(undefined)).toBe('all');
  });
});

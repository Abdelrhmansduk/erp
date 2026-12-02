import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import {
  autoDetectInterviewColumns,
  parsePastedTabularText,
  parseInterviewSpreadsheetFile,
  buildCandidatesFromSheetPreview,
  scheduleInterviewsByTotalDuration,
  createDefaultInterviewScheduleConfig,
  createInitialInterviewStage,
  createNextStageFromQualified,
  normalizeStoredBatchToStages,
  normalizePhoneForWhatsApp,
  buildInterviewWhatsAppLink,
  dispatchCandidateWhatsAppInvite,
  dispatchCandidateEmailInvite,
} from '../hrInterviewSchedulerEngine';

describe('HR Interview Scheduler, Multi-Stage Qualification & Exact Arrival Notification Engine', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-detects Arabic and English interview spreadsheet headers accurately', () => {
    const arabicMapping = autoDetectInterviewColumns([
      'اسم المرشح',
      'رقم الجوال',
      'البريد الإلكتروني',
      'المسمى الوظيفي',
      'مقر المعاينة',
    ]);

    expect(arabicMapping.candidateName).toBe('اسم المرشح');
    expect(arabicMapping.phone).toBe('رقم الجوال');
    expect(arabicMapping.email).toBe('البريد الإلكتروني');
    expect(arabicMapping.jobTitle).toBe('المسمى الوظيفي');
    expect(arabicMapping.location).toBe('مقر المعاينة');

    const englishMapping = autoDetectInterviewColumns([
      'Candidate Name',
      'WhatsApp Number',
      'Email Address',
      'Position',
      'Venue',
    ]);
    expect(englishMapping.candidateName).toBe('Candidate Name');
    expect(englishMapping.phone).toBe('WhatsApp Number');
    expect(englishMapping.email).toBe('Email Address');
    expect(englishMapping.jobTitle).toBe('Position');
    expect(englishMapping.location).toBe('Venue');
  });

  it('distributes total interview duration evenly and computes exact arrival times', () => {
    const config = {
      ...createDefaultInterviewScheduleConfig('2026-12-10'),
      sessionStartTime: '09:00',
      totalDurationMinutes: 120,
      bufferMinutesBetween: 0,
      arrivalLeadMinutes: 0,
    };

    const pasted = parsePastedTabularText(
      [
        'اسم المرشح\tرقم الجوال\tالبريد الإلكتروني\tالمسمى الوظيفي',
        'أحمد العتيبي\t0551112233\tahmed@example.com\tمحاسب',
        'سارة القحطاني\t0502223344\tsara@example.com\tأخصائية موارد بشرية',
        'خالد الدوسري\t0543334455\tkhalid@example.com\tمشرف تشغيل',
        'نورة السبيعي\t0564445566\tnoura@example.com\tمنسقة توظيف',
      ].join('\n')
    );

    const candidates = buildCandidatesFromSheetPreview(pasted, config);
    const summary = scheduleInterviewsByTotalDuration(candidates, config);

    expect(summary.includedCount).toBe(4);
    expect(summary.averageSlotMinutes).toBe(30);
    expect(summary.sessionStart24).toBe('09:00');
    expect(summary.sessionEnd24).toBe('11:00');

    expect(summary.candidates[0].exactArrivalTime24).toBe('09:00');
    expect(summary.candidates[0].exactArrivalTimeAr).toBe('09:00 صباحاً');
    expect(summary.candidates[1].exactArrivalTime24).toBe('09:30');
    expect(summary.candidates[2].exactArrivalTime24).toBe('10:00');
    expect(summary.candidates[3].exactArrivalTime24).toBe('10:30');
    expect(summary.candidates[3].endTime24).toBe('11:00');
  });

  it('handles breaks, early arrival lead offset, and non-even minute division without drift', () => {
    const config = {
      ...createDefaultInterviewScheduleConfig('2026-12-10'),
      sessionStartTime: '10:00',
      totalDurationMinutes: 70,
      bufferMinutesBetween: 5,
      arrivalLeadMinutes: 10,
    };

    const pasted = parsePastedTabularText(
      [
        'اسم المرشح,رقم الجوال,البريد الإلكتروني',
        'مرشح 1,0550000001,c1@example.com',
        'مرشح 2,0550000002,c2@example.com',
        'مرشح 3,0550000003,c3@example.com',
      ].join('\n')
    );

    const candidates = buildCandidatesFromSheetPreview(pasted, config);
    const summary = scheduleInterviewsByTotalDuration(candidates, config);

    expect(summary.totalBreakMinutes).toBe(10);
    expect(summary.netInterviewMinutes).toBe(60);
    expect(summary.sessionEnd24).toBe('11:10');

    expect(summary.candidates[0].startTime24).toBe('10:00');
    expect(summary.candidates[0].exactArrivalTime24).toBe('09:50');
    expect(summary.candidates[1].startTime24).toBe('10:25');
    expect(summary.candidates[1].exactArrivalTime24).toBe('10:15');
    expect(summary.candidates[2].startTime24).toBe('10:50');
    expect(summary.candidates[2].endTime24).toBe('11:10');
    expect(summary.candidates[2].exactArrivalTime24).toBe('10:40');
  });

  it('parses an uploaded .xlsx binary workbook properly', async () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['اسم المرشح', 'رقم الجوال', 'البريد الإلكتروني', 'المسمى الوظيفي'],
      ['فهد الشمري', '٠٥٥١٢٣٤٥٦٧', 'fahad@example.com', 'مدير مبيعات'],
      ['ريم المالكي', '+966509998877', 'reem.cand@example.com', 'محللة بيانات'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Candidates');
    const xlsxBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const fakeFile = {
      name: 'interviews.xlsx',
      arrayBuffer: async () => xlsxBuf,
      text: async () => '',
    } as unknown as File;

    const preview = await parseInterviewSpreadsheetFile(fakeFile);
    expect(preview.rawRows).toHaveLength(2);

    const config = createDefaultInterviewScheduleConfig('2026-12-12');
    const scheduled = buildCandidatesFromSheetPreview(preview, config);
    expect(scheduled).toHaveLength(2);
    expect(normalizePhoneForWhatsApp(scheduled[0].phone)).toBe('966551234567');
    expect(normalizePhoneForWhatsApp(scheduled[1].phone)).toBe('966509998877');
  });

  it('promotes qualified candidates across Stage 1 -> Stage 2 -> Stage 3 with independent durations and congratulatory arrival messages', () => {
    const stage1Config = {
      ...createDefaultInterviewScheduleConfig('2026-12-10'),
      sessionStartTime: '08:00',
      totalDurationMinutes: 100,
    };
    const pasted = parsePastedTabularText(
      [
        'اسم المرشح\tرقم الجوال\tالبريد الإلكتروني\tالمسمى الوظيفي',
        'مرشح أ\t0551000001\ta@example.com\tمهندس نظم',
        'مرشح ب\t0551000002\tb@example.com\tمهندس نظم',
        'مرشح ج\t0551000003\tc@example.com\tمهندس نظم',
        'مرشح د\t0551000004\td@example.com\tمهندس نظم',
        'مرشح هـ\t0551000005\te@example.com\tمهندس نظم',
      ].join('\n')
    );

    const stage1Candidates = buildCandidatesFromSheetPreview(pasted, stage1Config).map(
      (cand, idx) => ({
        ...cand,
        whatsappStatus: 'sent' as const,
        emailStatus: 'sent' as const,
        qualificationStatus: (idx < 3 ? 'qualified' : 'rejected') as 'qualified' | 'rejected',
        evaluationScore: idx < 3 ? 90 - idx * 5 : 50,
      })
    );

    const stage1 = createInitialInterviewStage(stage1Config, stage1Candidates, 'batch1.xlsx');

    // Promote 3 qualified candidates to Stage 2 (90 mins total starting 10:00 => 30 mins each)
    const promo2 = createNextStageFromQualified(stage1, 2, {
      stageNameAr: 'المرحلة الثانية: المقابلة الفنية والعملية',
      interviewDate: '2026-12-12',
      sessionStartTime: '10:00',
      totalDurationMinutes: 90,
      bufferMinutesBetween: 0,
      arrivalLeadMinutes: 0,
    });

    expect(promo2.promotedCount).toBe(3);
    expect(promo2.newStage.stageNumber).toBe(2);
    expect(promo2.newStage.candidates).toHaveLength(3);
    // Notification states must be reset to idle for the new stage
    expect(promo2.newStage.candidates[0].whatsappStatus).toBe('idle');
    expect(promo2.newStage.candidates[0].emailStatus).toBe('idle');
    expect(promo2.newStage.candidates[0].qualificationStatus).toBe('pending');
    expect(promo2.newStage.candidates[0].exactArrivalTime24).toBe('10:00');
    expect(promo2.newStage.candidates[1].exactArrivalTime24).toBe('10:30');
    expect(promo2.newStage.candidates[2].exactArrivalTime24).toBe('11:00');
    expect(promo2.newStage.candidates[0].notes).toContain('90%');

    // Verify WhatsApp message for Stage 2 includes congratulatory stage name + exact arrival time
    const waStage2 = buildInterviewWhatsAppLink(
      promo2.newStage.candidates[1],
      promo2.newStage.config,
      'مجموعة خالد السليم',
      { stageNameAr: promo2.newStage.stageNameAr, stageNumber: 2 }
    );
    expect(waStage2.messageText).toContain('المرحلة الثانية: المقابلة الفنية والعملية');
    expect(waStage2.messageText).toContain('10:30 صباحاً');

    // Now qualify 2 candidates from Stage 2 -> Stage 3 (60 mins starting 14:00 => 30 mins each)
    const stage2Evaluated = {
      ...promo2.newStage,
      candidates: promo2.newStage.candidates.map((c, idx) => ({
        ...c,
        qualificationStatus: (idx < 2 ? 'qualified' : 'waitlist') as 'qualified' | 'waitlist',
      })),
    };

    const promo3 = createNextStageFromQualified(stage2Evaluated, 3, {
      stageNameAr: 'المرحلة الثالثة: المقابلة النهائية مع الإدارة',
      interviewDate: '2026-12-15',
      sessionStartTime: '14:00',
      totalDurationMinutes: 60,
    });

    expect(promo3.promotedCount).toBe(2);
    expect(promo3.newStage.stageNumber).toBe(3);
    expect(promo3.newStage.candidates[0].exactArrivalTimeAr).toBe('02:00 مساءً');
    expect(promo3.newStage.candidates[1].exactArrivalTimeAr).toBe('02:30 مساءً');

    // Legacy batch normalization check
    const normalizedLegacy = normalizeStoredBatchToStages({
      id: 'OLD-1',
      company_id: 'SAF',
      title: 'Old',
      fileName: 'old.xlsx',
      config: stage1Config,
      candidates: stage1Candidates,
      updated_at: '2026-12-01',
      created_at: '2026-12-01',
    });
    expect(normalizedLegacy.stages).toHaveLength(1);
    expect(normalizedLegacy.stages[0].stageNumber).toBe(1);
  });

  it('dispatches WhatsApp & Official HR Email invites with stage metadata', async () => {
    const config = {
      ...createDefaultInterviewScheduleConfig('2026-12-15', true),
      sessionStartTime: '13:30',
      totalDurationMinutes: 60,
    };

    const preview = parsePastedTabularText(
      'اسم المرشح\tرقم الجوال\tالبريد الإلكتروني\tالمسمى الوظيفي\nسلطان الحربي\t0558887766\tsultan@example.com\tمهندس برمجيات'
    );
    const [cand] = buildCandidatesFromSheetPreview(preview, config);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/voice-agent/whatsapp/send-cards')) {
        return new Response(JSON.stringify({ ok: true, messageId: 'wa-123' }), { status: 200 });
      }
      if (url.includes('/api/hr-email-send')) {
        return new Response(
          JSON.stringify({ ok: true, provider: 'resend', messageId: 'mail-456' }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const waRes = await dispatchCandidateWhatsAppInvite({
      candidate: cand,
      config,
      companyId: 'SAF',
      companyNameAr: 'مجموعة خالد السليم',
      stageNameAr: 'المرحلة الثانية: المقابلة الفنية والعملية',
      stageNumber: 2,
      openWaWindow: false,
    });
    expect(waRes.ok).toBe(true);
    expect(waRes.messageText).toContain('المرحلة الثانية: المقابلة الفنية والعملية');

    const emailRes = await dispatchCandidateEmailInvite({
      candidate: cand,
      config,
      companyId: 'SAF',
      companyNameAr: 'مجموعة خالد السليم',
      stageNameAr: 'المرحلة الثانية: المقابلة الفنية والعملية',
      stageNumber: 2,
      openFallbackIfUnconfigured: false,
    });
    expect(emailRes.ok).toBe(true);
    expect(emailRes.deliveredDirect).toBe(true);
  });

  it('allows customizing Arabic and English sender company name in WhatsApp & Email invitations', async () => {
    const config = {
      ...createDefaultInterviewScheduleConfig('2026-12-20', false),
      senderCompanyNameAr: 'شركة سافير للاستقدام والخدمات العمالية',
      senderCompanyNameEn: 'Safir Recruitment & Labor Services Co.',
    };
    const preview = parsePastedTabularText(
      'اسم المرشح\tرقم الجوال\tالبريد الإلكتروني\tالمسمى الوظيفي\nنورة الشهري\t0551122334\tnoura@example.com\tأخصائية موارد بشرية'
    );
    const [cand] = buildCandidatesFromSheetPreview(preview, config);

    const wa = buildInterviewWhatsAppLink(cand, config, 'مجموعة خالد السليم القابضة');
    expect(wa.messageText).toContain('شركة سافير للاستقدام والخدمات العمالية');
    expect(wa.messageText).not.toContain('مجموعة خالد السليم القابضة');

    let capturedEmailSubject = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/hr-email-send')) {
        const parsed = init?.body ? JSON.parse(String(init.body)) : {};
        capturedEmailSubject = String(parsed.subject || '');
        return new Response(
          JSON.stringify({ ok: true, provider: 'resend', messageId: 'mail-custom-co' }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 200 });
    });

    const emailRes = await dispatchCandidateEmailInvite({
      candidate: cand,
      config,
      companyId: 'SAF',
      companyNameAr: 'مجموعة خالد السليم القابضة',
      openFallbackIfUnconfigured: false,
    });
    expect(emailRes.ok).toBe(true);
    expect(capturedEmailSubject).toContain('شركة سافير للاستقدام والخدمات العمالية');
    expect(capturedEmailSubject).toContain('Safir Recruitment & Labor Services Co.');
  });

  it('supports bilingual (AR+EN) messages by default and auto-switches language by candidate nationality', () => {
    const pasted = parsePastedTabularText(
      [
        'اسم المرشح\tرقم الجوال\tالبريد الإلكتروني\tالجنسية\tالمسمى الوظيفي',
        'سعد القحطاني\t0551001122\tsaad@example.com\tسعودي\tمحاسب',
        'Maria Santos\t0502233445\tmaria@example.com\tالفلبين\tOperations Coordinator',
      ].join('\n')
    );

    const bilingualConfig = createDefaultInterviewScheduleConfig('2026-12-22', false);
    const candidates = buildCandidatesFromSheetPreview(pasted, bilingualConfig);
    expect(candidates[0].nationality).toBe('سعودي');
    expect(candidates[1].nationality).toBe('الفلبين');

    // 1. Default Bilingual mode -> contains both Arabic and English sections
    const biWa = buildInterviewWhatsAppLink(candidates[1], bilingualConfig, 'مجموعة خالد السليم');
    expect(biWa.effectiveLanguage).toBe('bilingual');
    expect(biWa.messageText).toContain('زمن القدوم للمعاينة بالضبط');
    expect(biWa.messageText).toContain('Exact Arrival Time');

    // 2. Auto by nationality -> Saudi gets Arabic only, Filipino gets English only
    const byNatConfig = { ...bilingualConfig, messageLanguageMode: 'by_nationality' as const };
    const saudiWa = buildInterviewWhatsAppLink(candidates[0], byNatConfig, 'مجموعة خالد السليم');
    const filipinoWa = buildInterviewWhatsAppLink(candidates[1], byNatConfig, 'مجموعة خالد السليم');

    expect(saudiWa.effectiveLanguage).toBe('ar');
    expect(saudiWa.messageText).toContain('السلام عليكم');
    expect(saudiWa.messageText).not.toContain('Exact Arrival Time');

    expect(filipinoWa.effectiveLanguage).toBe('en');
    expect(filipinoWa.messageText).toContain('Exact Arrival Time');
    expect(filipinoWa.messageText).not.toContain('السلام عليكم');
  });
});

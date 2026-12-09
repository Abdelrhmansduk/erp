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
  getLocalIsoDate,
  shiftIsoDate,
  extractIsoDateFromText,
  resolveCandidateFilterDateIso,
  matchesInterviewDateFilter,
  matchesInterviewTimePeriodFilter,
  previewSelectedCandidatesSchedule,
  coordinateTimeForSelectedCandidates,
  unlockSelectedCandidatesSchedule,
  reorderSelectedCandidatesBlock,
  buildSeparatedStageFromSelection,
  buildSeparatedBatchFromSelection,
  mergeSelectedCandidatesIntoStage,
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

  it('supports Today, Tomorrow, Yesterday, This Week, Custom Date and Time-Period multi-facet filtering', () => {
    const refToday = '2026-12-06'; // Sunday (start of Saudi week 2026-12-06..2026-12-12)
    expect(shiftIsoDate(refToday, -1)).toBe('2026-12-05');
    expect(shiftIsoDate(refToday, 1)).toBe('2026-12-07');
    expect(extractIsoDateFromText('...CARD_2026-12-03.xlsx')).toBe('2026-12-03');
    expect(getLocalIsoDate(new Date(2026, 11, 6))).toBe('2026-12-06');

    const resolvedMulti = resolveCandidateFilterDateIso(
      { sourceSheetName: 'Sheet_2026-12-03.xlsx' },
      '2026-12-06',
      true
    );
    expect(resolvedMulti).toBe('2026-12-03');

    const resolvedSingle = resolveCandidateFilterDateIso(
      { sourceSheetName: 'Sheet_2026-12-03.xlsx' },
      '2026-12-06',
      false
    );
    expect(resolvedSingle).toBe('2026-12-06');

    expect(matchesInterviewDateFilter('2026-12-06', 'TODAY', '', refToday)).toBe(true);
    expect(matchesInterviewDateFilter('2026-12-05', 'TODAY', '', refToday)).toBe(false);
    expect(matchesInterviewDateFilter('2026-12-05', 'YESTERDAY', '', refToday)).toBe(true);
    expect(matchesInterviewDateFilter('2026-12-07', 'TOMORROW', '', refToday)).toBe(true);
    expect(matchesInterviewDateFilter('2026-12-10', 'THIS_WEEK', '', refToday)).toBe(true);
    expect(matchesInterviewDateFilter('2026-12-03', 'THIS_WEEK', '', refToday)).toBe(false);
    expect(matchesInterviewDateFilter('2026-12-03', 'CUSTOM', '2026-12-03', refToday)).toBe(true);

    expect(matchesInterviewTimePeriodFilter('09:30', 'MORNING')).toBe(true);
    expect(matchesInterviewTimePeriodFilter('14:01', 'AFTERNOON')).toBe(true);
    expect(matchesInterviewTimePeriodFilter('18:15', 'EVENING')).toBe(true);
    expect(matchesInterviewTimePeriodFilter('18:15', 'MORNING')).toBe(false);
  });

  it('separates selected candidates into a standalone batch or stage (move & copy) with independent scheduling', () => {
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
        'مرشح 1\t0550000001\tc1@example.com\tمحاسب',
        'مرشح 2\t0550000002\tc2@example.com\tمهندس',
        'مرشح 3\t0550000003\tc3@example.com\tإداري',
        'مرشح 4\t0550000004\tc4@example.com\tمطور',
      ].join('\n')
    );
    const candidates = buildCandidatesFromSheetPreview(pasted, config).map((c, idx) => ({
      ...c,
      qualificationStatus: (idx === 1 ? 'qualified' : 'pending') as 'qualified' | 'pending',
      evaluationScore: idx === 1 ? 91 : undefined,
      whatsappStatus: (idx === 1 ? 'sent' : 'idle') as 'sent' | 'idle',
    }));
    const sourceStage = createInitialInterviewStage(config, candidates, 'master.xlsx');

    // 1. Move 2 selected candidates (#2 and #4) into a brand-new standalone Saved Batch
    const pickedIds = new Set([sourceStage.candidates[1].id, sourceStage.candidates[3].id]);
    const batchRes = buildSeparatedBatchFromSelection('SAF', sourceStage, pickedIds, {
      listTitle: 'قائمة المهندسين المفصولة',
      interviewDate: '2026-12-15',
      sessionStartTime: '14:00',
      totalDurationMinutes: 60,
      bufferMinutesBetween: 0,
      arrivalLeadMinutes: 10,
      defaultLocation: 'قاعة الاجتماعات ب',
      defaultInterviewer: 'اللجنة الفنية',
      sourceHandling: 'move',
      preserveStatusAndEvaluations: true,
      renumberSequentially: true,
      applyVenueToRows: true,
    });

    expect(batchRes.separatedCount).toBe(2);
    expect(batchRes.newBatch.title).toBe('قائمة المهندسين المفصولة');
    expect(batchRes.newBatch.stages).toHaveLength(1);
    const sepCandidates = batchRes.newBatch.stages![0].candidates;
    expect(sepCandidates).toHaveLength(2);
    expect(sepCandidates[0].candidateName).toBe('مرشح 2');
    expect(sepCandidates[0].orderIndex).toBe(1);
    expect(sepCandidates[0].startTime24).toBe('14:00');
    expect(sepCandidates[0].exactArrivalTime24).toBe('13:50');
    expect(sepCandidates[1].candidateName).toBe('مرشح 4');
    expect(sepCandidates[1].startTime24).toBe('14:30');
    expect(sepCandidates[0].qualificationStatus).toBe('qualified');
    expect(sepCandidates[0].evaluationScore).toBe(91);
    expect(sepCandidates[0].whatsappStatus).toBe('sent');
    expect(sepCandidates[0].location).toBe('قاعة الاجتماعات ب');

    // Source stage should now contain only the remaining 2 candidates, re-scheduled across 120 mins (60 each)
    expect(batchRes.updatedSourceStage.candidates).toHaveLength(2);
    expect(batchRes.updatedSourceStage.candidates.map((c) => c.candidateName)).toEqual([
      'مرشح 1',
      'مرشح 3',
    ]);
    expect(batchRes.updatedSourceStage.candidates[0].slotDurationMinutes).toBe(60);
    expect(batchRes.updatedSourceStage.candidates[1].startTime24).toBe('10:00');

    // 2. Copy 1 selected candidate into a new Stage within the same batch & reset status
    const stageCopyRes = buildSeparatedStageFromSelection(
      sourceStage,
      new Set([sourceStage.candidates[1].id]),
      2,
      {
        listTitle: 'قسم المتابعة الخاصة',
        stageNameAr: 'قسم المتابعة الخاصة',
        interviewDate: '2026-12-16',
        sessionStartTime: '11:00',
        totalDurationMinutes: 30,
        bufferMinutesBetween: 0,
        arrivalLeadMinutes: 0,
        defaultLocation: 'القاعة الرئيسية',
        defaultInterviewer: 'لجنة التوظيف',
        sourceHandling: 'copy',
        preserveStatusAndEvaluations: false,
        renumberSequentially: true,
      }
    );
    expect(stageCopyRes.separatedCount).toBe(1);
    expect(stageCopyRes.updatedSourceStage.candidates).toHaveLength(4);
    expect(stageCopyRes.newStage.candidates[0].qualificationStatus).toBe('pending');
    expect(stageCopyRes.newStage.candidates[0].whatsappStatus).toBe('idle');

    // 3. Merge selected row into an existing stage with deduplication
    const mergedRes = mergeSelectedCandidatesIntoStage(
      stageCopyRes.newStage,
      [sourceStage.candidates[1], sourceStage.candidates[2]],
      { preserveStatusAndEvaluations: true, deduplicate: true }
    );
    expect(mergedRes.addedCount).toBe(1);
    expect(mergedRes.updatedDuplicatesCount).toBe(1);
    expect(mergedRes.updatedTargetStage.candidates).toHaveLength(2);
  });

  it('coordinates custom time exclusively for selected candidates without shifting unselected rows, and supports unlock and block reorder', () => {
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
        'الأول\t0550000011\ta1@example.com\tوظيفة أ',
        'الثاني\t0550000012\ta2@example.com\tوظيفة ب',
        'الثالث\t0550000013\ta3@example.com\tوظيفة ج',
        'الرابع\t0550000014\ta4@example.com\tوظيفة د',
      ].join('\n')
    );
    const initial = buildCandidatesFromSheetPreview(pasted, config);
    const picked = new Set([initial[1].id, initial[3].id]);

    const preview = previewSelectedCandidatesSchedule(
      [initial[1], initial[3]],
      config,
      {
        mode: 'per_candidate_duration',
        interviewDate: '2026-12-14',
        sessionStartTime: '16:00',
        perCandidateMinutes: 25,
        bufferMinutesBetween: 5,
        arrivalLeadMinutes: 10,
      }
    );
    expect(preview.totalSpanMinutes).toBe(55);
    expect(preview.endTime24).toBe('16:55');
    expect(preview.rows[0].exactArrivalTime24).toBe('15:50');
    expect(preview.rows[1].startTime24).toBe('16:30');

    const coordinated = coordinateTimeForSelectedCandidates(initial, picked, config, {
      mode: 'per_candidate_duration',
      interviewDate: '2026-12-14',
      sessionStartTime: '16:00',
      perCandidateMinutes: 25,
      bufferMinutesBetween: 5,
      arrivalLeadMinutes: 10,
      location: 'قاعة كبار الشخصيات',
      applyLocation: true,
    });

    // Selected candidates (#2 & #4) keep locked custom date, time, arrival & venue
    expect(coordinated[1].customScheduleLocked).toBe(true);
    expect(coordinated[1].scheduledDate).toBe('2026-12-14');
    expect(coordinated[1].startTime24).toBe('16:00');
    expect(coordinated[1].endTime24).toBe('16:25');
    expect(coordinated[1].exactArrivalTime24).toBe('15:50');
    expect(coordinated[1].location).toBe('قاعة كبار الشخصيات');

    expect(coordinated[3].startTime24).toBe('16:30');
    expect(coordinated[3].exactArrivalTime24).toBe('16:20');

    // Unselected candidates (#1 & #3) follow stage schedule (120 mins split across 2 auto rows => 60 mins each)
    expect(coordinated[0].customScheduleLocked).toBeFalsy();
    expect(coordinated[0].startTime24).toBe('09:00');
    expect(coordinated[0].slotDurationMinutes).toBe(60);
    expect(coordinated[2].startTime24).toBe('10:00');
    expect(coordinated[2].slotDurationMinutes).toBe(60);

    // WhatsApp template reflects candidate's custom scheduledDate + custom arrival time
    const waCustom = buildInterviewWhatsAppLink(coordinated[1], config, 'مجموعة خالد السليم');
    expect(waCustom.messageText).toContain('2026-12-14');
    expect(waCustom.messageText).toContain('03:50 مساءً');

    // Reorder selected block to top
    const movedTop = reorderSelectedCandidatesBlock(coordinated, picked, 'top');
    expect(movedTop.map((c) => c.candidateName)).toEqual(['الثاني', 'الرابع', 'الأول', 'الثالث']);

    // Unlock selected candidates restores equal 4-way stage distribution (30 mins each)
    const unlocked = unlockSelectedCandidatesSchedule(coordinated, picked, config);
    expect(unlocked.every((c) => !c.customScheduleLocked && c.slotDurationMinutes === 30)).toBe(
      true
    );
    expect(unlocked[0].startTime24).toBe('09:00');
    expect(unlocked[1].startTime24).toBe('09:30');
  });
});

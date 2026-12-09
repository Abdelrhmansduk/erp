import * as XLSX from 'xlsx';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createDefaultInterviewScheduleConfig,
  createInitialInterviewStage,
  normalizeStoredBatchToStages,
  parseInterviewWorkbookAllSheets,
  parsePastedTabularText,
  buildCandidatesFromSheetPreview,
  buildInterviewWhatsAppLink,
  buildCandidateEmailPreview,
  sanitizeCandidateOutwardMessage,
} from '../hrInterviewSchedulerEngine';
import {
  extractTablesFromDocxXml,
  extractCandidatesFromUnstructuredText,
  parseInterviewUniversalFiles,
  saveCompletedInterviewsToBank,
  loadInterviewArchiveBank,
  pushToInterviewTrashBin,
  loadInterviewTrashBin,
  removeTrashBinEntryPermanently,
} from '../hrInterviewArchiveTrashAndExtractorEngine';
import {
  buildInitialCandidateEvaluation,
  createDefaultEvaluationTemplates,
  extractQuestionsFromWorksheetPreview,
  parseAndMatchUploadedCvs,
} from '../hrInterviewCvAndEvaluationEngine';
import { isCorruptedGibberishText } from '../pdfAndTextCleanExtractor';

describe('HR Interview Outcome Messaging (Apology & Waitlist-as-Qualified)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('prepares a courteous apology WhatsApp & Email message when candidate is marked rejected (استبعاد)', () => {
    const config = createDefaultInterviewScheduleConfig('2026-12-15');
    const pasted = parsePastedTabularText(
      'اسم المرشح\tرقم الجوال\tالبريد الإلكتروني\tالمسمى الوظيفي\nماجد السبيعي\t0551234567\tmajed@example.com\tمحاسب مالي'
    );
    const [baseCand] = buildCandidatesFromSheetPreview(pasted, config);
    const rejectedCand = { ...baseCand, qualificationStatus: 'rejected' as const };

    const wa = buildInterviewWhatsAppLink(rejectedCand, config, 'مجموعة خالد السليم');
    const email = buildCandidateEmailPreview(rejectedCand, config, 'مجموعة خالد السليم');

    expect(wa.resolvedMessageKind).toBe('rejected');
    expect(wa.messageText).toContain('ماجد السبيعي');
    expect(wa.messageText).toContain('بنك الكفاءات');
    expect(wa.messageText).toContain('Approved Talent Bank');
    expect(wa.messageText).not.toContain('زمن القدوم للمعاينة بالضبط');

    expect(email.resolvedMessageKind).toBe('rejected');
    expect(email.subjectAr).toContain('شكر وتقدير');
    expect(email.bodyAr).toContain('بنك الكفاءات المعتمد');
  });

  it('sends congratulatory qualification messages to BOTH qualified and waitlist candidates without ever mentioning waitlist/احتياط', () => {
    const config = createDefaultInterviewScheduleConfig('2026-12-15');
    const pasted = parsePastedTabularText(
      [
        'اسم المرشح\tرقم الجوال\tالبريد الإلكتروني\tالمسمى الوظيفي',
        'ريم القحطاني\t0552223344\treem@example.com\tأخصائية توظيف',
        'طارق الدوسري\t0503334455\ttariq@example.com\tأخصائي توظيف',
      ].join('\n')
    );
    const [candQualified, candWaitlist] = buildCandidatesFromSheetPreview(pasted, config);

    const qRow = { ...candQualified, qualificationStatus: 'qualified' as const };
    const wRow = { ...candWaitlist, qualificationStatus: 'waitlist' as const };

    const waQual = buildInterviewWhatsAppLink(qRow, config, 'مجموعة خالد السليم');
    const waWait = buildInterviewWhatsAppLink(wRow, config, 'مجموعة خالد السليم');
    const emailWait = buildCandidateEmailPreview(wRow, config, 'مجموعة خالد السليم');

    expect(waQual.resolvedMessageKind).toBe('qualified');
    expect(waWait.resolvedMessageKind).toBe('qualified');

    // Waitlist candidate must receive qualification congratulations and ZERO mention of reserve/waitlist
    expect(waWait.messageText).toContain('بالتأهل بنجاح');
    expect(waWait.messageText).toContain('successfully qualified');
    expect(waWait.messageText).not.toMatch(/احتياط|انتظار|waitlist|reserve/i);

    expect(emailWait.subjectAr).toContain('تهنئة بالتأهل');
    expect(emailWait.bodyAr).not.toMatch(/احتياط|انتظار/i);
    expect(emailWait.bodyEn).not.toMatch(/waitlist|waiting list|reserve/i);

    // Even if custom template accidentally contains internal words, sanitizer strips them
    const sanitized = sanitizeCandidateOutwardMessage(
      'تم قبولك في قائمة انتظار (احتياط) كمرشح احتياطي على waitlist',
      'qualified'
    );
    expect(sanitized).not.toMatch(/احتياط|waitlist/i);
    expect(sanitized).toContain('متأهل');
  });
});

describe('Word (.docx) Tables, Unstructured Text & Vision Image Candidate Extraction', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts candidate rows accurately from Word <w:tbl> XML tables', () => {
    const fakeDocxXml = `
      <w:document>
        <w:body>
          <w:tbl>
            <w:tr>
              <w:tc><w:p><w:r><w:t>اسم المرشح</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>رقم الجوال</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>البريد الإلكتروني</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>المسمى الوظيفي</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>عبدالرحمن الشمري</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>0559988776</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>abdulrahman@kas.sa</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>مدير مشاريع</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:r><w:t>هند العتيبي</w:t></w:r></w:tc>
              <w:tc><w:r><w:t>0501122334</w:t></w:r></w:tc>
              <w:tc><w:r><w:t>hind@kas.sa</w:t></w:r></w:tc>
              <w:tc><w:r><w:t>محللة أعمال</w:t></w:r></w:tc>
            </w:tr>
          </w:tbl>
        </w:body>
      </w:document>
    `;

    const sheets = extractTablesFromDocxXml(fakeDocxXml, 'candidates_list.docx');
    expect(sheets).toHaveLength(1);
    expect(sheets[0].rowCount).toBe(2);
    expect(sheets[0].columnMapping.candidateName).toBe('اسم المرشح');
    expect(sheets[0].rawRows[0]['اسم المرشح']).toBe('عبدالرحمن الشمري');
    expect(sheets[0].rawRows[1]['رقم الجوال']).toBe('0501122334');
  });

  it('extracts candidates from unstructured Word/WhatsApp text blocks and Vision image OCR', async () => {
    const freeText = `
      الاسم: سلطان الحربي
      رقم الجوال: 0554433221
      البريد الإلكتروني: sultan@kas.sa
      المسمى الوظيفي: مهندس شبكات

      الاسم: منى المالكي
      رقم الجوال: 0567788990
      البريد: mona@kas.sa
      الوظيفة: أخصائية موارد بشرية
    `;

    const parsedKv = extractCandidatesFromUnstructuredText(freeText, 'applicants.docx');
    expect(parsedKv.rowCount).toBe(2);
    expect(parsedKv.rawRows[0]['اسم المرشح']).toBe('سلطان الحربي');
    expect(parsedKv.rawRows[1]['البريد الإلكتروني']).toBe('mona@kas.sa');

    // Mock Vision OCR endpoint for uploaded PNG screenshot
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/api/hr-extract-candidates-vision')) {
        return new Response(
          JSON.stringify({
            ok: true,
            content: JSON.stringify({
              candidates: [
                {
                  candidateName: 'فيصل الزهراني',
                  phone: '0556677889',
                  email: 'faisal@kas.sa',
                  jobTitle: 'مشرف مبيعات',
                  nationality: 'سعودي',
                },
              ],
            }),
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const imageFile = new File([pngBytes], 'whatsapp_candidates.png', { type: 'image/png' });
    const result = await parseInterviewUniversalFiles([imageFile]);

    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0].rowCount).toBe(1);
    expect(result.sheets[0].rawRows[0]['اسم المرشح']).toBe('فيصل الزهراني');
    expect(result.sheets[0].rawRows[0]['رقم الجوال']).toBe('0556677889');
  });
});

describe('Completed Interviews Archive Bank & Persistent Trash Bin with Undo/Restore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves completed interview stages into Archive Bank and manages Trash Bin restore/delete', async () => {
    const config = createDefaultInterviewScheduleConfig('2026-12-20');
    const pasted = parsePastedTabularText(
      [
        'اسم المرشح\tرقم الجوال\tالبريد الإلكتروني\tالمسمى الوظيفي',
        'نواف السليم\t0551002001\tnawaf@kas.sa\tمدير تشغيل',
        'لمى الشهري\t0551002002\tlama@kas.sa\tمنسقة مشاريع',
        'بدر العنزي\t0551002003\tbadr@kas.sa\tمحاسب',
      ].join('\n')
    );

    const rows = buildCandidatesFromSheetPreview(pasted, config).map((c, idx) => ({
      ...c,
      qualificationStatus: (idx === 0 ? 'qualified' : idx === 1 ? 'waitlist' : 'rejected') as
        | 'qualified'
        | 'waitlist'
        | 'rejected',
      evaluationScore: idx === 0 ? 92 : idx === 1 ? 84 : 58,
    }));

    const stage1 = createInitialInterviewStage(config, rows, 'december_batch.xlsx');

    const savedBank = await saveCompletedInterviewsToBank({
      companyId: 'SAF',
      title: 'دفعة معاينات ديسمبر 2026',
      stages: [stage1],
      closingNotes: 'تم اعتماد المتأهلين وحفظ الاحتياط والمستبعدين في البنك',
    });

    expect(savedBank.totalCandidatesCount).toBe(3);
    expect(savedBank.qualifiedCount).toBe(1);
    expect(savedBank.waitlistCount).toBe(1);
    expect(savedBank.rejectedCount).toBe(1);

    const loadedBank = await loadInterviewArchiveBank('SAF');
    expect(loadedBank).toHaveLength(1);
    expect(loadedBank[0].title).toBe('دفعة معاينات ديسمبر 2026');

    // Push a deleted candidate to Trash Bin and verify load + restore cleanup
    const trashed = await pushToInterviewTrashBin('SAF', {
      kind: 'single_candidate',
      titleAr: 'بدر العنزي (محاسب)',
      subtitleAr: 'من المرحلة الأولى',
      deletedCount: 1,
      candidatesPayload: [rows[2]],
    });

    const trashList = await loadInterviewTrashBin('SAF');
    expect(trashList).toHaveLength(1);
    expect(trashList[0].id).toBe(trashed.id);
    expect(trashList[0].candidatesPayload?.[0].candidateName).toBe('بدر العنزي');

    const afterRestoreRemove = await removeTrashBinEntryPermanently('SAF', trashed.id);
    expect(afterRestoreRemove).toHaveLength(0);
  });
});

describe('Smart Multi-Sheet Excel (KASSR_INTERVIEWS_SCORECARD), Question Bank & CV Merging + Gibberish Guard', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('classifies KASSR_INTERVIEWS_SCORECARD sheets (candidates vs summary_ignore vs questions), detects banner-offset headers, and merges CVs', async () => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Candidate Scorecard with a title banner at Row 0, subtitle at Row 1, and actual headers at Row 2
    const candidatesAoa = [
      ['بطاقة تقييم وجدولة مقابلات مرشحي KASSR — ديسمبر 2026', '', '', '', ''],
      ['القسم: العمليات والمالية', 'التاريخ: 2026-12-03', '', '', ''],
      ['م', 'اسم المرشح', 'الجوال', 'البريد الإلكتروني', 'الوظيفة'],
      [1, 'عبد الرحمن محمد السليم', 551234567, 'abdulrahman@kassr.sa', 'محاسب أول'],
      [2, 'سارة خالد القحطاني', '0509876543', 'sara@kassr.sa', 'أخصائية موارد بشرية'],
      ['', 'الإجمالي', '', '', ''],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(candidatesAoa), 'قائمة المرشحين');

    // Sheet 2: KPI Dashboard (`لوحة الملخص والقرار`) — MUST be classified as `summary_ignore`
    const summaryAoa = [
      ['المؤشر', 'القيمة', 'ملاحظة', ''],
      ['إجمالي المرشحين', 12, 'جميع المتقدمين', ''],
      ['نسبة الاجتياز المستهدفة', '35%', 'المرحلة الأولى', ''],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryAoa), 'لوحة الملخص والقرار');

    // Sheet 3: Practical Question Bank (`بنك الأسئلة العملية`) — MUST be classified as `questions`
    const questionsAoa = [
      ['المحور', 'السؤال العملي للمرشح', 'الإجابة النموذجية المتوقعة', 'علامة الخطر (Red Flag)'],
      [
        'المحاسبة والضريبة',
        'كيف تعالج فرق التسوية البنكية مع إقرار ضريبة القيمة المضافة؟',
        'مطابقة كشف البنك مع الأستاذ العام وتوثيق القيود التصحيحية قبل الإقفال',
        'إقفال الفترة دون تسوية المعلقات أو تجاهل الفواتير الضريبية',
      ],
      [
        'السلوك المهني',
        'صف موقفاً اكتشفت فيه خطأً مالياً قبل رفع التقرير للإدارة التنفيذية؟',
        'الإفصاح الفوري مع تقديم الحل الجذري لمنع التكرار',
        'إخفاء الخطأ أو إلقاء اللوم على الزملاء',
      ],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(questionsAoa), 'بنك الأسئلة العملية');

    const xlsxBytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const scorecardFile = new File(
      [xlsxBytes],
      'KASSR_INTERVIEWS_SCORECARD_2026-12-03.xlsx',
      { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
    );

    const parsedSheets = await parseInterviewWorkbookAllSheets(scorecardFile);
    expect(parsedSheets).toHaveLength(3);

    const candSheet = parsedSheets.find((s) => s.sheetName === 'قائمة المرشحين')!;
    const sumSheet = parsedSheets.find((s) => s.sheetName === 'لوحة الملخص والقرار')!;
    const qSheet = parsedSheets.find((s) => s.sheetName === 'بنك الأسئلة العملية')!;

    expect(candSheet.sheetRole).toBe('candidates');
    expect(sumSheet.sheetRole).toBe('summary_ignore');
    expect(qSheet.sheetRole).toBe('questions');
    expect(qSheet.extractedQuestionsCount).toBe(2);

    const config = createDefaultInterviewScheduleConfig('2026-12-03');
    // Summary & Question sheets must produce 0 fake candidates
    expect(buildCandidatesFromSheetPreview(sumSheet, config)).toHaveLength(0);
    expect(buildCandidatesFromSheetPreview(qSheet, config)).toHaveLength(0);

    // Candidate sheet skips banner rows AND skips footer 'الإجمالي' row, and formats 551234567 -> 0551234567!
    const builtCandidates = buildCandidatesFromSheetPreview(candSheet, config);
    expect(builtCandidates).toHaveLength(2);
    expect(builtCandidates[0].candidateName).toBe('عبد الرحمن محمد السليم');
    expect(builtCandidates[0].phone).toBe('0551234567');
    expect(builtCandidates[0].email).toBe('abdulrahman@kassr.sa');

    // Question extraction preserves المحور, الإجابة النموذجية المتوقعة, and علامة الخطر (Red Flag)
    const extractedQs = extractQuestionsFromWorksheetPreview(qSheet);
    expect(extractedQs).toHaveLength(2);
    expect(extractedQs[0].categoryLabel).toBe('المحاسبة والضريبة');
    expect(extractedQs[0].expectedHint).toContain('مطابقة كشف البنك');
    expect(extractedQs[0].redFlagWarning).toContain('إقفال الفترة دون تسوية');

    const customTpl = {
      ...createDefaultEvaluationTemplates()[0],
      questions: extractedQs,
    };
    const evalCard = buildInitialCandidateEvaluation(builtCandidates[0], customTpl);
    expect(evalCard.questionScores[0].categoryLabel).toBe('المحاسبة والضريبة');
    expect(evalCard.questionScores[0].expectedHint).toContain('مطابقة كشف البنك');
    expect(evalCard.questionScores[0].redFlagWarning).toContain('إقفال الفترة دون تسوية');

    // Companion CV uploaded with compound Arabic name variation ("عبدالرحمن السليم") matches accurately
    const cvFile = new File(
      ['السيرة الذاتية\nالاسم: عبدالرحمن محمد السليم\nالجوال: +966 55 123 4567\nمحاسب أول'],
      'عبدالرحمن_السليم_CV.txt',
      { type: 'text/plain' }
    );
    const matchedCvs = await parseAndMatchUploadedCvs([cvFile], builtCandidates);
    expect(matchedCvs[0].matchedCandidateId).toBe(builtCandidates[0].id);
    expect(matchedCvs[0].confidence).toBeGreaterThanOrEqual(85);
  });

  it('rejects binary/font gibberish rows like those from corrupted streams and purges them from stored batches', () => {
    const corruptedSamples = [
      "@ c TX C'BYYYYYYY CTX ,-",
      ":QX# E d @PX|Yh 'YD @ @ @",
      '\\X!Y % H#: &X Y &X %,/Y #2#',
      'J J J J~J } J % % % % %',
      '[ ? [ [ [ [ a b b f f U E 6 ~ 6 } a',
    ];
    for (const sample of corruptedSamples) {
      expect(isCorruptedGibberishText(sample)).toBe(true);
    }

    expect(isCorruptedGibberishText('ريم أحمد بن حسين')).toBe(false);
    expect(isCorruptedGibberishText('Maria Santos')).toBe(false);

    const config = createDefaultInterviewScheduleConfig('2026-12-03');
    const cleanRow = buildCandidatesFromSheetPreview(
      parsePastedTabularText('اسم المرشح\tرقم الجوال\nفهد العتيبي\t0551112233'),
      config
    )[0];
    const dirtyRow = {
      ...cleanRow,
      id: 'DIRTY-1',
      candidateName: "@ c TX C'BYYYYYYY CTX ,-",
      phone: '',
      email: '',
    };

    const normalized = normalizeStoredBatchToStages({
      id: 'BATCH-CLEANUP-TEST',
      company_id: 'SAF',
      title: 'اختبار تنظيف الرموز التالفة',
      fileName: 'test.xlsx',
      config,
      candidates: [cleanRow, dirtyRow],
      updated_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });

    expect(normalized.stages[0].candidates).toHaveLength(1);
    expect(normalized.stages[0].candidates[0].candidateName).toBe('فهد العتيبي');
  });
});

import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  parseInterviewWorkbookAllSheets,
  mergeCandidateListsDeduplicated,
  createDefaultInterviewScheduleConfig,
  buildCandidatesFromSheetPreview,
} from '../hrInterviewSchedulerEngine';
import {
  extractQuestionsFromRawText,
  parseAndMatchUploadedCvs,
  createDefaultEvaluationTemplates,
  buildInitialCandidateEvaluation,
  recalculateCandidateEvaluation,
  mapRecommendationToQualificationStatus,
} from '../hrInterviewCvAndEvaluationEngine';

describe('Multi-Sheet Workbook Parser & List Merging', () => {
  it('parses multiple worksheets from a single Excel workbook', async () => {
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet([
      ['اسم المرشح', 'رقم الجوال', 'البريد الإلكتروني', 'المسمى الوظيفي'],
      ['حسن العطاس', '0503389438', 'hassan@example.com', 'مشرف تشغيل'],
      ['صفاء دفع الله', '0579454475', 'safaa@example.com', 'أخصائية موارد بشرية'],
    ]);
    const ws2 = XLSX.utils.aoa_to_sheet([
      ['Candidate Name', 'Mobile', 'Email', 'Position', 'Nationality'],
      ['Muhammad Zahid', '+966582863628', 'zahid@example.com', 'Accountant', 'Pakistan'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws1, 'شيت_الإدارة');
    XLSX.utils.book_append_sheet(wb, ws2, 'Sheet_Finance');

    const outBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const file = new File([outBuffer], 'multi_batch.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const sheets = await parseInterviewWorkbookAllSheets(file);
    expect(sheets).toHaveLength(2);
    expect(sheets[0].sheetName).toBe('شيت_الإدارة');
    expect(sheets[0].rowCount).toBe(2);
    expect(sheets[1].sheetName).toBe('Sheet_Finance');
    expect(sheets[1].rowCount).toBe(1);
  });

  it('merges incoming list into existing list while deduplicating by normalized phone/email', () => {
    const cfg = createDefaultInterviewScheduleConfig();
    const existing = buildCandidatesFromSheetPreview(
      {
        fileName: 'batch1.xlsx',
        headers: ['اسم المرشح', 'رقم الجوال', 'البريد الإلكتروني'],
        rawRows: [
          { 'اسم المرشح': 'أحمد السليم', 'رقم الجوال': '0551112233', 'البريد الإلكتروني': '' },
          { 'اسم المرشح': 'سارة الحربي', 'رقم الجوال': '0554445566', 'البريد الإلكتروني': 'sara@kas.sa' },
        ],
        columnMapping: {
          candidateName: 'اسم المرشح',
          phone: 'رقم الجوال',
          email: 'البريد الإلكتروني',
          jobTitle: '',
          department: '',
          nationality: '',
          nationalId: '',
          location: '',
          interviewer: '',
          customDurationMinutes: '',
          notes: '',
        },
      },
      cfg
    );

    const incoming = buildCandidatesFromSheetPreview(
      {
        fileName: 'batch2.xlsx',
        headers: ['اسم المرشح', 'رقم الجوال', 'البريد الإلكتروني'],
        rawRows: [
          // Same phone in +966 format -> should enrich email instead of duplicating
          { 'اسم المرشح': 'أحمد السليم', 'رقم الجوال': '+966551112233', 'البريد الإلكتروني': 'ahmed@kas.sa' },
          // Brand new candidate -> should be appended
          { 'اسم المرشح': 'خالد العتيبي', 'رقم الجوال': '0509998877', 'البريد الإلكتروني': 'khalid@kas.sa' },
        ],
        columnMapping: {
          candidateName: 'اسم المرشح',
          phone: 'رقم الجوال',
          email: 'البريد الإلكتروني',
          jobTitle: '',
          department: '',
          nationality: '',
          nationalId: '',
          location: '',
          interviewer: '',
          customDurationMinutes: '',
          notes: '',
        },
      },
      cfg
    );

    const { merged, addedCount, updatedDuplicatesCount } = mergeCandidateListsDeduplicated(
      existing,
      incoming,
      true
    );

    expect(addedCount).toBe(1);
    expect(updatedDuplicatesCount).toBe(1);
    expect(merged).toHaveLength(3);
    expect(merged[0].email).toBe('ahmed@kas.sa');
    expect(merged[2].candidateName).toBe('خالد العتيبي');
  });
});

describe('Document Question Extractor & Candidate CV Matcher & Scorecard', () => {
  it('extracts numbered, bulleted, and inline-scored questions from raw document text', () => {
    const rawDoc = `
أولاً: الأسئلة التخصصية:
1. اشرح آلية مطابقة كشوف حماية الأجور WPS في منصة مدد؟ (15 درجات)
2. كيف تتعامل مع فروقات التسوية البنكية في نهاية الشهر؟ [20 درجة]
• ما هي خبرتك في تطبيق ضريبة القيمة المضافة والفوترة الإلكترونية ZATCA؟ (10 نقاط)
    `;

    const questions = extractQuestionsFromRawText(rawDoc);
    expect(questions).toHaveLength(3);
    expect(questions[0].maxScore).toBe(15);
    expect(questions[0].categoryLabel).toContain('الأسئلة التخصصية');
    expect(questions[1].maxScore).toBe(20);
    expect(questions[2].maxScore).toBe(10);
  });

  it('matches uploaded CV files to candidates by phone, email, and name', async () => {
    const candidates = [
      {
        id: 'C1',
        candidateName: 'حسن العطاس',
        phone: '+966503389438',
        email: 'hassan@kas.sa',
        nationalId: '1099887766',
      },
      {
        id: 'C2',
        candidateName: 'Muhammad Zahid',
        phone: '+966582863628',
        email: 'zahid@example.com',
        nationalId: '',
      },
    ];

    const cvFile1 = new File(
      ['السيرة الذاتية - حسن العطاس\nجوال: 0503389438\nخبرة 6 سنوات في التشغيل والموارد البشرية'],
      'CV_Hassan_Resume.txt',
      { type: 'text/plain' }
    );
    const cvFile2 = new File(
      ['Curriculum Vitae\nName: Muhammad Zahid\nAccountant ERP Specialist'],
      'Muhammad_Zahid_CV.txt',
      { type: 'text/plain' }
    );

    const matched = await parseAndMatchUploadedCvs([cvFile1, cvFile2], candidates);
    expect(matched).toHaveLength(2);
    expect(matched[0].matchedCandidateId).toBe('C1');
    expect(matched[0].confidence).toBeGreaterThanOrEqual(80);
    expect(matched[1].matchedCandidateId).toBe('C2');
    expect(matched[1].confidence).toBeGreaterThanOrEqual(80);
  });

  it('computes weighted candidate interview evaluation score and qualification mapping', () => {
    const templates = createDefaultEvaluationTemplates();
    const financeTpl = templates.find((t) => t.typeCode === 'FINANCE_ACCOUNTING') || templates[0];

    const initialEval = buildInitialCandidateEvaluation(
      { id: 'C1', candidateName: 'حسن العطاس' },
      financeTpl
    );

    // Give full marks on questions and 50% on general criteria with 60/40 weight -> 60 + 20 = 80%
    const customized = recalculateCandidateEvaluation(
      {
        ...initialEval,
        questionScores: initialEval.questionScores.map((q) => ({ ...q, score: q.maxScore })),
        generalScores: initialEval.generalScores.map((g) => ({ ...g, score: g.maxScore / 2 })),
        recommendation: 'hire_immediately',
      },
      60
    );

    expect(customized.overallScorePercent).toBe(80);
    expect(mapRecommendationToQualificationStatus(customized.recommendation)).toBe('qualified');
    expect(mapRecommendationToQualificationStatus('waitlist')).toBe('waitlist');
    expect(mapRecommendationToQualificationStatus('reject')).toBe('rejected');
  });
});

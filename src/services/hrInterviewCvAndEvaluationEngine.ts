/**
 * HR Interview CV Vault, Smart Bulk CV-to-Candidate Matcher,
 * Document Question Extractor (.docx / .pdf / .xlsx / .txt) & Per-Candidate Evaluation Scorecard Engine
 *
 * Khalid Al-Sulaim Holding Group ERP
 */

import * as XLSX from 'xlsx';
import { decompressPdfFlateStreams } from './cvSmartExtractorService';
import { erpIndexedStorage } from './storage/erpIndexedStorage';
import { realErpDataStore } from './realErpDataStore';
import { downloadThemedXlsxWorkbook } from './excelThemeEngine';
import { cryptoRandomInt } from '../utils/securitySanitizers';
import {
  decodeTextBytesSmartArabic,
  detectFileMagicKind,
  extractCleanPdfText,
  extractLegacyDocText,
  isCorruptedGibberishText,
} from './pdfAndTextCleanExtractor';
import {
  normalizeDigitsToAscii,
  parseInterviewWorkbookAllSheets,
  type DetectedSheetPreview,
  type InterviewQualificationStatus,
} from './hrInterviewSchedulerEngine';

// ─── Types & Interfaces ──────────────────────────────────────────────────────

export type InterviewEvaluationTypeCode =
  | 'GENERAL_HR'
  | 'TECHNICAL_SPECIALIST'
  | 'SALES_CRM'
  | 'FINANCE_ACCOUNTING'
  | 'LEADERSHIP_EXEC'
  | 'OPERATIONS_FIELD'
  | 'CUSTOM';

export interface InterviewQuestionItem {
  id: string;
  questionText: string;
  categoryLabel: string;
  maxScore: number;
  expectedHint?: string;
  redFlagWarning?: string;
}

export interface GeneralEvaluationCriterion {
  id: string;
  labelAr: string;
  maxScore: number;
}

export interface InterviewEvaluationTemplate {
  id: string;
  typeCode: InterviewEvaluationTypeCode;
  titleAr: string;
  sourceDocumentName?: string;
  questionsWeightPercent: number; // e.g. 60% questions + 40% general criteria
  questions: InterviewQuestionItem[];
  generalCriteria: GeneralEvaluationCriterion[];
  updatedAt: string;
}

export interface CandidateQuestionScoreEntry {
  questionId: string;
  questionText: string;
  categoryLabel?: string;
  expectedHint?: string;
  redFlagWarning?: string;
  score: number;
  maxScore: number;
  answerNotes: string;
}

export interface CandidateGeneralCriterionEntry {
  criterionId: string;
  labelAr: string;
  score: number;
  maxScore: number;
  notes?: string;
}

export type EvaluationFinalRecommendation =
  | 'hire_immediately'
  | 'qualify_next_stage'
  | 'waitlist'
  | 'reject';

export interface CandidateInterviewEvaluation {
  candidateId: string;
  candidateName: string;
  interviewTypeCode: InterviewEvaluationTypeCode;
  interviewTypeTitleAr: string;
  sourceQuestionDocName?: string;
  questionScores: CandidateQuestionScoreEntry[];
  generalScores: CandidateGeneralCriterionEntry[];
  // Operational & compensation fields ("وباقي الأشياء")
  currentSalarySar?: number;
  expectedSalarySar?: number;
  noticePeriodDays?: string;
  englishProficiency?: 'ممتاز' | 'جيد جداً' | 'متوسط' | 'مبتدئ';
  computerProficiency?: 'ممتاز' | 'جيد جداً' | 'متوسط' | 'مبتدئ';
  strengthsNotes: string;
  concernsNotes: string;
  evaluatorName: string;
  recommendation: EvaluationFinalRecommendation;
  // Computed totals
  questionsEarned: number;
  questionsMax: number;
  generalEarned: number;
  generalMax: number;
  overallScorePercent: number;
  evaluatedAt: string;
}

export interface StoredCvBinaryPayload {
  cvStorageId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
  extractedText: string;
  uploadedAt: string;
}

export interface MatchedCvUploadItem {
  cvStorageId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
  extractedText: string;
  extractedSummary: string;
  matchedCandidateId: string | null;
  matchedCandidateName?: string;
  confidence: number; // 0..100
  matchReasonAr: string;
}

// ─── Presets: Interview Types & General Criteria ─────────────────────────────

export const DEFAULT_GENERAL_EVALUATION_CRITERIA: GeneralEvaluationCriterion[] = [
  { id: 'GEN-PUNCTUALITY', labelAr: 'الالتزام بزمن القدوم والمظهر المهني العام', maxScore: 10 },
  { id: 'GEN-COMMUNICATION', labelAr: 'مهارات التواصل والحوار واللباقة والثقة', maxScore: 10 },
  { id: 'GEN-EXPERIENCE', labelAr: 'عمق الخبرة العملية والملاءمة للمهام الوظيفية', maxScore: 10 },
  { id: 'GEN-LANG-TECH', labelAr: 'إجادة اللغة ومهارات الحاسب والأنظمة', maxScore: 10 },
  { id: 'GEN-CULTURE', labelAr: 'الانسجام مع بيئة العمل والمرونة وروح الفريق', maxScore: 10 },
];

export const INTERVIEW_TYPE_PRESETS: Array<{
  code: InterviewEvaluationTypeCode;
  labelAr: string;
  defaultQuestions: Array<{ text: string; category: string; maxScore: number; hint?: string }>;
}> = [
  {
    code: 'GENERAL_HR',
    labelAr: 'معاينة موارد بشرية وفرز عام',
    defaultQuestions: [
      {
        text: 'عرّفنا بنفسك وبأبرز محطات مسيرتك المهنية وإنجازاتك السابقة.',
        category: 'الخبرة والتعريف',
        maxScore: 10,
      },
      {
        text: 'ما الدافع الرئيسي لتقديمك على هذه الوظيفة، وما القيمة المضافة التي ستقدمها للشركة؟',
        category: 'الدافعية والملاءمة',
        maxScore: 10,
      },
      {
        text: 'صف موقفاً واجهت فيه ضغط عمل عالٍ أو تعارضاً في الأولويات وكيف تعاملت معه.',
        category: 'السلوك المهني',
        maxScore: 10,
      },
      {
        text: 'ما هي تطلعاتك المهنية خلال العامين القادمين ومدى جاهزيتك للمباشرة؟',
        category: 'الاستقرار الوظيفي',
        maxScore: 10,
      },
    ],
  },
  {
    code: 'TECHNICAL_SPECIALIST',
    labelAr: 'معاينة فنية وتخصصية',
    defaultQuestions: [
      {
        text: 'اشرح بالتفصيل أهم مشروع أو نظام تخصصي عملت عليه وما كان دورك المباشر فيه.',
        category: 'التمكن الفني',
        maxScore: 15,
      },
      {
        text: 'ما هي الأدوات والأنظمة والمعايير المهنية التي تتقن استخدامها في مجال تخصصك؟',
        category: 'الأدوات والتقنيات',
        maxScore: 15,
      },
      {
        text: 'كيف تشخّص وتعالج مشكلة فنية معقدة أو طارئة أثناء التشغيل الفعلي؟',
        category: 'حل المشكلات',
        maxScore: 10,
      },
      {
        text: 'كيف تضمن جودة وموثوقية مخرجات عملك والالتزام باللوائح المعتمدة؟',
        category: 'الجودة والامتثال',
        maxScore: 10,
      },
    ],
  },
  {
    code: 'SALES_CRM',
    labelAr: 'معاينة مبيعات وخدمة عملاء واستقطاب',
    defaultQuestions: [
      {
        text: 'كيف تدير رحلة العميل من أول اتصال حتى إغلاق العقد وتحقيق المستهدف البيعي؟',
        category: 'مهارات البيع',
        maxScore: 15,
      },
      {
        text: 'كيف تتعامل مع عميل غاضب أو متردد لديه اعتراض على السعر أو مدة التنفيذ؟',
        category: 'معالجة الاعتراضات',
        maxScore: 15,
      },
      {
        text: 'ما هي خبرتك في أنظمة CRM، متابعة العملاء المحتملين، وتحقيق مؤشرات SLA؟',
        category: 'أنظمة CRM',
        maxScore: 10,
      },
      {
        text: 'اذكر مثالاً لصفقة أو مستهدف صعب نجحت في تحقيقه بالأرقام.',
        category: 'تحقيق المستهدفات',
        maxScore: 10,
      },
    ],
  },
  {
    code: 'FINANCE_ACCOUNTING',
    labelAr: 'معاينة محاسبية ومالية',
    defaultQuestions: [
      {
        text: 'ما مدى إلمامك بمعايير المحاسبة (IFRS/SOCPA)، قيود اليومية، وإقفال الفترات المالية؟',
        category: 'المحاسبة المالية',
        maxScore: 15,
      },
      {
        text: 'اشرح خبرتك في الفوترة الإلكترونية (ZATCA) وإقرارات ضريبة القيمة المضافة والتسويات البنكية.',
        category: 'الزكاة والضريبة',
        maxScore: 15,
      },
      {
        text: 'كيف تراقب مراكز التكلفة، العهد، ومسيرات الرواتب وحماية الأجور (WPS)؟',
        category: 'الرقابة المالية',
        maxScore: 10,
      },
      {
        text: 'ما مستوى مهارتك في Excel المتقدم والأنظمة المحاسبية السحابية (ERP)؟',
        category: 'أنظمة المحاسبة',
        maxScore: 10,
      },
    ],
  },
  {
    code: 'LEADERSHIP_EXEC',
    labelAr: 'معاينة قيادية وإشرافية',
    defaultQuestions: [
      {
        text: 'كيف تبني خطة تشغيلية لفريقك وتتابع مؤشرات الأداء الرئيسية (KPIs)؟',
        category: 'التخطيط والقيادة',
        maxScore: 15,
      },
      {
        text: 'كيف تتعامل مع تراجع أداء أحد أعضاء الفريق أو نشوء خلاف داخلي؟',
        category: 'إدارة الفرق',
        maxScore: 15,
      },
      {
        text: 'اذكر قراراً إدارياً أو تحولاً تنظيمياً قدته وحقق أثراً ملموساً في الكفاءة أو الربحية.',
        category: 'اتخاذ القرار',
        maxScore: 10,
      },
      {
        text: 'كيف توازن بين سرعة الإنجاز والالتزام بالحوكمة والامتثال النظامي؟',
        category: 'الحوكمة',
        maxScore: 10,
      },
    ],
  },
  {
    code: 'OPERATIONS_FIELD',
    labelAr: 'معاينة تشغيلية وميدانية',
    defaultQuestions: [
      {
        text: 'ما هي خبرتك في متابعة العمليات التشغيلية اليومية، الجدولة، والتنسيق بين الفروع؟',
        category: 'التشغيل والمتابعة',
        maxScore: 15,
      },
      {
        text: 'كيف تتصرف عند حدوث تأخير تشغيلي مفاجئ أو نقص في الموارد المتاحة؟',
        category: 'إدارة الطوارئ',
        maxScore: 15,
      },
      {
        text: 'ما مدى معرفتك بالمنصات الحكومية والتنظيمية ذات الصلة (مساند / قوى / مقيم / إيجار)؟',
        category: 'المنصات التنظيمية',
        maxScore: 10,
      },
    ],
  },
  {
    code: 'CUSTOM',
    labelAr: 'نوع معاينة مخصص (مستند أسئلة خارجي)',
    defaultQuestions: [
      {
        text: 'السؤال الأول: ارفع مستند الأسئلة لاستخراج كافة أسئلة المعاينة تلقائياً.',
        category: 'سؤال مخصص',
        maxScore: 10,
      },
    ],
  },
];

export function createDefaultEvaluationTemplates(): InterviewEvaluationTemplate[] {
  const now = new Date().toISOString();
  return INTERVIEW_TYPE_PRESETS.map((preset) => ({
    id: `EVAL-TPL-${preset.code}`,
    typeCode: preset.code,
    titleAr: preset.labelAr,
    questionsWeightPercent: 60,
    questions: preset.defaultQuestions.map((q, idx) => ({
      id: `Q-${preset.code}-${idx + 1}`,
      questionText: q.text,
      categoryLabel: q.category,
      maxScore: q.maxScore,
      expectedHint: q.hint,
    })),
    generalCriteria: DEFAULT_GENERAL_EVALUATION_CRITERIA.map((c) => ({ ...c })),
    updatedAt: now,
  }));
}

export async function loadInterviewQuestionTemplates(
  companyId: string,
  workspaceScope: 'hr' | 'executive' = 'hr'
): Promise<InterviewEvaluationTemplate[]> {
  const defaults = createDefaultEvaluationTemplates();
  const entityName =
    workspaceScope === 'executive'
      ? 'executive_interview_eval_templates'
      : 'hr_interview_eval_templates';
  try {
    const stored = await realErpDataStore.getRecords<InterviewEvaluationTemplate>(
      entityName,
      [],
      companyId || 'SAF'
    );
    if (!Array.isArray(stored) || stored.length === 0) return defaults;
    const byCode = new Map<string, InterviewEvaluationTemplate>();
    defaults.forEach((d) => byCode.set(d.typeCode, d));
    stored.forEach((s) => {
      if (s && s.typeCode) byCode.set(s.typeCode, s);
    });
    return Array.from(byCode.values());
  } catch {
    return defaults;
  }
}

export async function saveInterviewQuestionTemplate(
  companyId: string,
  template: InterviewEvaluationTemplate,
  workspaceScope: 'hr' | 'executive' = 'hr'
): Promise<void> {
  const scopeKey = companyId || 'SAF';
  const entityName =
    workspaceScope === 'executive'
      ? 'executive_interview_eval_templates'
      : 'hr_interview_eval_templates';
  const nowIso = new Date().toISOString();
  const clean = {
    ...template,
    company_id: scopeKey,
    updatedAt: nowIso,
    updated_at: nowIso,
  };
  await realErpDataStore.addRecord<InterviewEvaluationTemplate>(
    entityName,
    clean
  );
}

// ─── Universal Document Text Extractor (.docx / .pdf / .xlsx / .txt / images) ─

function uint8ToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    for (let j = 0; j < sub.length; j += 1) {
      binary += String.fromCharCode(sub[j]);
    }
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : (globalThis as any).Buffer?.from(bytes).toString('base64') || '';
  return `data:${mime};base64,${b64}`;
}

async function inflateRawZipEntry(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(compressed.byteLength);
      copy.set(compressed);
      writer.write(copy).catch(() => {});
      writer.close().catch(() => {});
      const reader = ds.readable.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (total < 4_000_000) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
        }
      }
      if (total > 0) {
        const out = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          out.set(c, offset);
          offset += c.byteLength;
        }
        return out;
      }
    } catch {
      // Fallback below
    }
  }
  return null;
}

/**
 * Extracts UTF-8 text from a Word `.docx` archive by reading `word/document.xml`.
 */
export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  const decoder = new TextDecoder('utf-8', { fatal: false });

  // Scan Central Directory at the end of the ZIP first for exact compressed sizes (handles data-descriptor DOCX files)
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  const decodeXmlToPlainText = (xmlBytes: Uint8Array): string => {
    const xml = decoder.decode(xmlBytes);
    return xml
      .replace(/<\/w:p>/gi, '\n')
      .replace(/<\/w:tr>/gi, '\n')
      .replace(/<w:tab\s*\/>/gi, '\t')
      .replace(/<w:br[^>]*\/>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  if (eocdOffset >= 0 && eocdOffset + 20 <= bytes.length) {
    const cdCount = view.getUint16(eocdOffset + 10, true);
    let cdPtr = view.getUint32(eocdOffset + 16, true);
    for (let entry = 0; entry < cdCount && cdPtr + 46 <= bytes.length; entry += 1) {
      if (view.getUint32(cdPtr, true) !== 0x02014b50) break;
      const compression = view.getUint16(cdPtr + 10, true);
      const compSize = view.getUint32(cdPtr + 20, true);
      const nameLen = view.getUint16(cdPtr + 28, true);
      const extraLen = view.getUint16(cdPtr + 30, true);
      const commentLen = view.getUint16(cdPtr + 32, true);
      const localHeaderOffset = view.getUint32(cdPtr + 42, true);
      const fileName = decoder.decode(bytes.subarray(cdPtr + 46, cdPtr + 46 + nameLen));

      if (fileName === 'word/document.xml' && localHeaderOffset + 30 <= bytes.length) {
        const lNameLen = view.getUint16(localHeaderOffset + 26, true);
        const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const payload = bytes.subarray(dataStart, dataStart + compSize);
        if (compression === 0) {
          return decodeXmlToPlainText(payload);
        }
        if (compression === 8) {
          const inflated = await inflateRawZipEntry(payload);
          if (inflated) return decodeXmlToPlainText(inflated);
        }
      }

      cdPtr += 46 + nameLen + extraLen + commentLen;
    }
  }

  // Fallback Local File Header scan
  while (offset + 30 <= bytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break;
    const compression = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const fileName = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    if (fileName === 'word/document.xml' && compSize > 0 && dataStart + compSize <= bytes.length) {
      const payload = bytes.subarray(dataStart, dataStart + compSize);
      if (compression === 0) return decodeXmlToPlainText(payload);
      if (compression === 8) {
        const inflated = await inflateRawZipEntry(payload);
        if (inflated) return decodeXmlToPlainText(inflated);
      }
    }
    if (compSize === 0) break;
    offset = dataStart + compSize;
  }

  return '';
}

function decodePdfUnicodeHexBlocks(raw: string): string {
  const matches = raw.match(/<(?:FEFF)?[0-9A-Fa-f]{4,400}>/g) || [];
  if (matches.length === 0) return '';
  const decodedParts: string[] = [];
  for (const hexToken of matches.slice(0, 800)) {
    const clean = hexToken.slice(1, -1).replace(/^FEFF/i, '');
    if (clean.length % 4 !== 0) continue;
    let word = '';
    for (let i = 0; i < clean.length; i += 4) {
      const code = parseInt(clean.slice(i, i + 4), 16);
      if (code >= 32 && code <= 0xd7ff) {
        word += String.fromCharCode(code);
      }
    }
    if (word.trim()) decodedParts.push(word);
  }
  return decodedParts.join(' ');
}

export async function extractDocumentTextUniversal(file: File): Promise<{
  rawText: string;
  mimeType: string;
  dataUrl: string;
}> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const magic = detectFileMagicKind(bytes);

  const mimeType =
    file.type ||
    (magic === 'pdf' || ext === 'pdf'
      ? 'application/pdf'
      : ext === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === 'doc'
          ? 'application/msword'
          : magic === 'png' || ext === 'png'
            ? 'image/png'
            : magic === 'jpeg' || ext === 'jpg' || ext === 'jpeg'
              ? 'image/jpeg'
              : magic === 'webp' || ext === 'webp'
                ? 'image/webp'
                : 'text/plain');

  const dataUrl = uint8ToDataUrl(bytes, mimeType);

  if (ext === 'txt' || ext === 'md' || ext === 'csv' || ext === 'tsv') {
    const text = decodeTextBytesSmartArabic(bytes);
    return { rawText: text, mimeType, dataUrl };
  }

  if (ext === 'docx') {
    const docxText = await extractDocxText(bytes);
    return { rawText: docxText, mimeType, dataUrl };
  }

  if (ext === 'doc' || (magic === 'ole2' && ext !== 'xls')) {
    const legacyDoc = extractLegacyDocText(bytes);
    return { rawText: legacyDoc, mimeType, dataUrl };
  }

  if (ext === 'xlsx' || ext === 'xls') {
    const wb = XLSX.read(arrayBuffer, { type: 'array' });
    const lines: string[] = [];
    wb.SheetNames.forEach((sheetName) => {
      const ws = wb.Sheets[sheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      matrix.forEach((row) => {
        const joined = (row || [])
          .map((c) => String(c ?? '').trim())
          .filter((v) => v && !isCorruptedGibberishText(v))
          .join(' | ');
        if (joined) lines.push(joined);
      });
    });
    return { rawText: lines.join('\n'), mimeType, dataUrl };
  }

  if (ext === 'pdf' || magic === 'pdf') {
    const cleanPdfText = await extractCleanPdfText(bytes);
    if (cleanPdfText && cleanPdfText.trim().length >= 12) {
      return { rawText: cleanPdfText, mimeType: 'application/pdf', dataUrl };
    }
    // Secondary safe fallback if PDF had plain uncompressed text literals
    const flate = await decompressPdfFlateStreams(bytes);
    const unicodeHex = decodePdfUnicodeHexBlocks(flate);
    const safeLines = [cleanPdfText, unicodeHex, flate]
      .join('\n')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 3 && !isCorruptedGibberishText(l));
    return {
      rawText: safeLines.join('\n'),
      mimeType: 'application/pdf',
      dataUrl,
    };
  }

  // For images (PNG/JPG/WEBP), never dump raw compressed pixel bytes as UTF-8 text!
  if (
    magic === 'png' ||
    magic === 'jpeg' ||
    magic === 'webp' ||
    mimeType.startsWith('image/')
  ) {
    return {
      rawText: '',
      mimeType,
      dataUrl,
    };
  }

  const fallbackText = decodeTextBytesSmartArabic(bytes.subarray(0, Math.min(bytes.length, 250_000)))
    .split(/\r?\n/)
    .filter((l) => !isCorruptedGibberishText(l))
    .join('\n');
  return {
    rawText: fallbackText,
    mimeType,
    dataUrl,
  };
}

// ─── IndexedDB CV Binary Storage Vault ───────────────────────────────────────

const CV_IDB_KEY_PREFIX = 'HR_INTV_CV_BIN_';
const CV_CLOUD_ENTITY = 'hr_candidate_cv_vault';
const MAX_CLOUD_SYNC_CV_BYTES = 1_800_000;

export async function saveCandidateCvBinary(payload: StoredCvBinaryPayload): Promise<void> {
  await erpIndexedStorage.setAsync(`${CV_IDB_KEY_PREFIX}${payload.cvStorageId}`, payload);
  if ((payload.dataUrl?.length || 0) <= MAX_CLOUD_SYNC_CV_BYTES) {
    try {
      await realErpDataStore.addRecord<StoredCvBinaryPayload & { id: string }>(
        CV_CLOUD_ENTITY,
        {
          ...payload,
          id: payload.cvStorageId,
        },
        []
      );
    } catch {
      // ignore cloud sync fallback errors
    }
  }
}

export async function loadCandidateCvBinary(
  cvStorageId?: string
): Promise<StoredCvBinaryPayload | null> {
  if (!cvStorageId) return null;
  const res = await erpIndexedStorage.getAsync<StoredCvBinaryPayload>(
    `${CV_IDB_KEY_PREFIX}${cvStorageId}`
  );
  if (res) return res;
  try {
    const cloudRows = await realErpDataStore.getRecords<StoredCvBinaryPayload & { id: string }>(
      CV_CLOUD_ENTITY,
      []
    );
    const matched = (cloudRows || []).find(
      (r) => r && (r.cvStorageId === cvStorageId || r.id === cvStorageId)
    );
    if (matched && matched.cvStorageId) {
      await erpIndexedStorage.setAsync(`${CV_IDB_KEY_PREFIX}${cvStorageId}`, matched);
      return matched;
    }
  } catch {
    // ignore cloud fallback errors
  }
  return null;
}

export async function deleteCandidateCvBinary(cvStorageId?: string): Promise<void> {
  if (!cvStorageId) return;
  await erpIndexedStorage.removeAsync(`${CV_IDB_KEY_PREFIX}${cvStorageId}`);
  try {
    await realErpDataStore.deleteRecord(CV_CLOUD_ENTITY, cvStorageId, []);
  } catch {
    // ignore cloud delete fallback errors
  }
}

// ─── Smart Bulk CV-to-Candidate Matching Engine ──────────────────────────────

function normalizeMatchText(s: string): string {
  return String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[_\-./\\()[\],;:]+/g, ' ')
    // Unify compound Arabic names ("عبد الرحمن" -> "عبدالرحمن", "أبو بكر" -> "ابوبكر")
    .replace(/(^|\s)عبد\s+ال/g, '$1عبدال')
    .replace(/(^|\s)ابو\s+/g, '$1ابو')
    .replace(/(^|\s)بن(?=\s|$)/g, ' ')
    .replace(
      /(?:^|\s)(cv|resume|curriculum|vitae|سيره|ذاتيه|السيره|الذاتيه|ملف|مرشح|pdf|docx|doc)(?=\s|$)/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

const AR_TO_LATIN_PHONETIC: Record<string, string> = {
  ا: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh', د: 'd', ذ: 'dh',
  ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a',
  غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w', ي: 'y',
};

function transliterateArabicRough(text: string): string {
  let out = '';
  const norm = normalizeMatchText(text).replace(/^ال/g, '').replace(/\sال/g, ' ');
  for (const ch of norm) {
    out += AR_TO_LATIN_PHONETIC[ch] ?? ch;
  }
  return out.replace(/[^a-z0-9\s]/g, '').replace(/(.)\1+/g, '$1').trim();
}

function normalizeLast9Phone(phone: string): string {
  const digits = normalizeDigitsToAscii(String(phone || '')).replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : '';
}

function summarizeCvText(rawText: string, fileName: string): string {
  const cleanLines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/[^\u0600-\u06FFa-zA-Z0-9@.+:\-/\s()،]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(
      (l) =>
        l.length >= 4 &&
        !isCorruptedGibberishText(l) &&
        !/^(obj|endobj|stream|endstream|xref)/i.test(l)
    );

  if (cleanLines.length === 0) {
    return `ملف سيرة ذاتية مرفق (${fileName})`;
  }
  return cleanLines.slice(0, 12).join('\n').slice(0, 900);
}

export async function parseAndMatchUploadedCvs(
  files: File[],
  candidates: Array<{
    id: string;
    candidateName: string;
    phone: string;
    email: string;
    nationalId: string;
  }>
): Promise<MatchedCvUploadItem[]> {
  const results: MatchedCvUploadItem[] = [];
  const assignedCandidateIds = new Set<string>();

  for (const file of files) {
    const extractedDoc = await extractDocumentTextUniversal(file);
    let rawText = extractedDoc.rawText;
    const { mimeType, dataUrl } = extractedDoc;

    // If image CV or scanned PDF with empty text, attempt Vision OCR for accurate matching
    if (
      rawText.trim().length < 15 &&
      mimeType.startsWith('image/') &&
      typeof fetch === 'function'
    ) {
      try {
        const visionResp = await fetch('/api/hr-extract-candidates-vision', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageDataUrl: dataUrl, fileName: file.name }),
        });
        if (visionResp.ok) {
          const vJson = await visionResp.json().catch(() => ({}));
          if (vJson?.content) {
            rawText = String(vJson.content);
          }
        }
      } catch {
        // continue with filename matching
      }
    }

    const cvStorageId = `CV-${Date.now()}-${cryptoRandomInt(1000, 9999)}`;
    const baseFileNameNoExt = file.name.replace(/\.[^.]+$/, '');
    const normFileName = normalizeMatchText(baseFileNameNoExt);
    const asciiRawText = normalizeDigitsToAscii(rawText.slice(0, 80_000));
    const normBody = normalizeMatchText(asciiRawText);
    const digitsInCv = normalizeDigitsToAscii(`${file.name} ${asciiRawText.slice(0, 45_000)}`).replace(
      /\D/g,
      ''
    );

    let bestCandidate: (typeof candidates)[number] | null = null;
    let bestScore = 0;
    let bestReason = 'لم يتم العثور على تطابق تلقائي — اختر المرشح يدوياً';

    for (const cand of candidates) {
      let score = 0;
      const reasons: string[] = [];

      // 1. Exact Email Match
      const cleanEmail = String(cand.email || '').trim().toLowerCase();
      if (
        cleanEmail &&
        cleanEmail.includes('@') &&
        !cleanEmail.startsWith('email@') &&
        asciiRawText.toLowerCase().includes(cleanEmail)
      ) {
        score += 95;
        reasons.push('تطابق البريد الإلكتروني');
      }

      // 2. Phone Last-9-Digits Match (works across 055..., +966 55..., 96655..., Arabic digits)
      const phone9 = normalizeLast9Phone(cand.phone);
      if (phone9 && digitsInCv.includes(phone9)) {
        score += 92;
        reasons.push('تطابق رقم الجوال');
      }

      // 3. National ID / Passport Match
      const cleanId = normalizeDigitsToAscii(String(cand.nationalId || '')).trim();
      if (cleanId.length >= 6 && (asciiRawText.includes(cleanId) || digitsInCv.includes(cleanId))) {
        score += 90;
        reasons.push('تطابق رقم الهوية/الإقامة');
      }

      // 4. Candidate Name Match against Filename & Body
      const normCandName = normalizeMatchText(cand.candidateName);
      const stripDefArticle = (w: string) => (w.startsWith('ال') && w.length >= 5 ? w.slice(2) : w);
      const nameTokens = normCandName.split(' ').filter((t) => t.length >= 2);

      if (normCandName && normFileName) {
        if (normFileName.includes(normCandName) || (normFileName.length >= 5 && normCandName.includes(normFileName))) {
          score += 88;
          reasons.push('تطابق الاسم مع اسم ملف السيرة الذاتية');
        } else if (nameTokens.length > 0) {
          const matchedFileTokens = nameTokens.filter(
            (t) => normFileName.includes(t) || normFileName.includes(stripDefArticle(t))
          );
          if (matchedFileTokens.length >= 2) {
            score += 80;
            reasons.push(`تطابق الاسم في عنوان الملف (${matchedFileTokens.join(' ')})`);
          } else if (matchedFileTokens.length === 1 && (nameTokens.length === 1 || matchedFileTokens[0] === nameTokens[0])) {
            score += 68;
            reasons.push('تطابق الاسم الأول في عنوان الملف');
          } else {
            // Cross-script rough transliteration check (e.g. Arabic list name vs English CV filename)
            const candLatin = transliterateArabicRough(cand.candidateName);
            const fileLatin = transliterateArabicRough(baseFileNameNoExt);
            const latinTokens = candLatin.split(' ').filter((t) => t.length >= 3);
            const latinHits = latinTokens.filter((lt) => fileLatin.includes(lt));
            if (latinHits.length >= 2) {
              score += 75;
              reasons.push('تطابق صوتي للاسم بين العربية والإنجليزية');
            } else if (latinHits.length === 1 && latinTokens.length >= 1 && fileLatin.startsWith(latinHits[0])) {
              score += 66;
              reasons.push('تطابق صوتي للاسم الأول في عنوان الملف');
            }
          }
        }
      }

      if (score < 78 && nameTokens.length >= 2 && normBody) {
        if (normBody.includes(normCandName)) {
          score += 84;
          reasons.push('تطابق الاسم الكامل داخل نص السيرة الذاتية');
        } else {
          const bodyHits = nameTokens.filter(
            (t) => normBody.includes(t) || normBody.includes(stripDefArticle(t))
          );
          if (bodyHits.length >= Math.min(3, nameTokens.length)) {
            score += 72;
            reasons.push('تطابق مقاطع الاسم داخل محتوى السيرة الذاتية');
          } else if (bodyHits.length >= 2 && bodyHits.includes(nameTokens[0])) {
            score += 66;
            reasons.push('تطابق الاسم الأول والعائلة داخل نص السيرة الذاتية');
          }
        }
      }

      // Slight tie-breaker preference for candidates not yet assigned in this batch
      if (score > 0 && !assignedCandidateIds.has(cand.id)) {
        score += 2;
      }

      if (score > bestScore) {
        bestScore = score;
        bestCandidate = cand;
        bestReason = reasons.join(' + ');
      }
    }

    const acceptedMatch = bestScore >= 65 && bestCandidate ? bestCandidate : null;
    if (acceptedMatch) {
      assignedCandidateIds.add(acceptedMatch.id);
    }

    const summary = summarizeCvText(rawText, file.name);
    await saveCandidateCvBinary({
      cvStorageId,
      fileName: file.name,
      mimeType,
      fileSize: file.size,
      dataUrl,
      extractedText: rawText.slice(0, 60_000),
      uploadedAt: new Date().toISOString(),
    });

    results.push({
      cvStorageId,
      fileName: file.name,
      mimeType,
      fileSize: file.size,
      dataUrl,
      extractedText: rawText.slice(0, 60_000),
      extractedSummary: summary,
      matchedCandidateId: acceptedMatch ? acceptedMatch.id : null,
      matchedCandidateName: acceptedMatch?.candidateName,
      confidence: Math.min(100, bestScore),
      matchReasonAr: acceptedMatch ? bestReason : 'يتطلب اختيار المرشح يدوياً من القائمة',
    });
  }

  return results;
}

// ─── Smart Structured Question Bank Extractor (Excel Sheets + Word + PDF) ────

export function extractQuestionsFromWorksheetPreview(
  sheet: DetectedSheetPreview,
  defaultCategory = 'أسئلة عملية وتخصصية'
): InterviewQuestionItem[] {
  const headers = sheet.headers || [];
  if (headers.length === 0 || !Array.isArray(sheet.rawRows) || sheet.rawRows.length === 0) {
    return [];
  }

  const normHeader = (h: string) =>
    String(h || '')
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .trim();

  const findHeader = (regex: RegExp): string | undefined =>
    headers.find((h) => regex.test(normHeader(h)) || regex.test(h));

  const questionCol =
    findHeader(/(السوال العملي|السؤال العملي|نص السوال|السوال|سوال|question|prompt)/i) ||
    headers[1] ||
    headers[0];
  const categoryCol = findHeader(/(المحور|التصنيف|المجال|القسم|النوع|category|axis|pillar|topic)/i);
  const expectedCol = findHeader(
    /(الاجابه النموذجيه|الإجابة النموذجية|الاجابه المتوقعه|معيار الاجابه|التلميح|expected|model\s*answer|ideal\s*answer|hint)/i
  );
  const redFlagCol = findHeader(
    /(علامه الخطر|علامة الخطر|مؤشر الخطر|تحذير|محاذير|red\s*flag|warning|disqualifier)/i
  );
  const maxScoreCol = findHeader(/(الدرجه|الوزن|النقاط|العلامه|max\s*score|score|points|marks|weight)/i);

  const items: InterviewQuestionItem[] = [];
  const seen = new Set<string>();

  sheet.rawRows.forEach((row, idx) => {
    const qRaw = String((questionCol ? row[questionCol] : '') ?? '').replace(/\s+/g, ' ').trim();
    if (!qRaw || qRaw.length < 5 || isCorruptedGibberishText(qRaw)) return;
    if (/^(السؤال|السؤال العملي|سؤال|question|#)$/i.test(qRaw)) return;

    const normKey = qRaw.toLowerCase();
    if (seen.has(normKey)) return;
    seen.add(normKey);

    const catRaw = categoryCol ? String(row[categoryCol] ?? '').replace(/\s+/g, ' ').trim() : '';
    const expRaw = expectedCol ? String(row[expectedCol] ?? '').replace(/\s+/g, ' ').trim() : '';
    const flagRaw = redFlagCol ? String(row[redFlagCol] ?? '').replace(/\s+/g, ' ').trim() : '';
    const scoreNum = maxScoreCol
      ? Number(normalizeDigitsToAscii(String(row[maxScoreCol] ?? '')).replace(/[^\d.]/g, ''))
      : NaN;
    const maxScore =
      Number.isFinite(scoreNum) && scoreNum > 0 && scoreNum <= 100 ? Math.round(scoreNum) : 10;

    items.push({
      id: `Q-XLS-${Date.now()}-${idx + 1}-${cryptoRandomInt(10, 99)}`,
      questionText: qRaw,
      categoryLabel: catRaw && !isCorruptedGibberishText(catRaw) ? catRaw : defaultCategory,
      maxScore,
      expectedHint: expRaw && !isCorruptedGibberishText(expRaw) ? expRaw : undefined,
      redFlagWarning: flagRaw && !isCorruptedGibberishText(flagRaw) ? flagRaw : undefined,
    });
  });

  return items;
}

export function extractQuestionsFromRawText(
  rawText: string,
  defaultCategory = 'أسئلة المستند المرفوع'
): InterviewQuestionItem[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => Boolean(l) && !isCorruptedGibberishText(l));

  const extracted: InterviewQuestionItem[] = [];
  const seenNormalized = new Set<string>();
  let currentSection = defaultCategory;

  for (const rawLine of lines) {
    // Detect section headers like "أولاً: الأسئلة الفنية" or "## Technical Questions"
    if (
      rawLine.length <= 55 &&
      !rawLine.includes('؟') &&
      !rawLine.includes('?') &&
      !rawLine.includes(' | ') &&
      (/^(أولا|ثانيا|ثالثا|رابعا|خامسا|القسم|المحور|section|part|category)\b/i.test(rawLine) ||
        rawLine.endsWith(':')) &&
      !/^(س\s*\d|سؤال\s*\d|q\s*\d|\d+[.)-])/i.test(rawLine)
    ) {
      currentSection = rawLine.replace(/[:#\-*]+$/g, '').trim() || currentSection;
      continue;
    }

    // Check pipe-separated Excel/Table rows:
    // Supports BOTH [المحور | السؤال العملي | الإجابة النموذجية | علامة الخطر] AND [السؤال | المحور | الدرجة | التلميح]
    if (rawLine.includes(' | ')) {
      const parts = rawLine.split(' | ').map((p) => p.trim());
      if (parts.some((p) => /^(السؤال|السؤال العملي للمرشح|المؤشر|اسم المرشح|question)$/i.test(p))) {
        continue;
      }
      // Detect if column 0 is short category (`المحور`) and column 1 is the longer question (`السؤال العملي للمرشح`)
      const col0 = parts[0] || '';
      const col1 = parts[1] || '';
      const isAxisFirstLayout =
        parts.length >= 2 &&
        col0.length >= 2 &&
        col0.length <= 40 &&
        !col0.includes('؟') &&
        !col0.includes('?') &&
        (col1.length > col0.length + 6 || col1.includes('؟') || col1.includes('?'));

      const qText = isAxisFirstLayout ? col1 : col0;
      const catText = isAxisFirstLayout
        ? col0
        : parts[1] && Number.isNaN(Number(parts[1]))
          ? parts[1]
          : currentSection;
      const hintText = isAxisFirstLayout ? parts[2] : parts[3];
      const redFlagText = isAxisFirstLayout ? parts[3] : parts[4];

      if (qText.length >= 8 && !isCorruptedGibberishText(qText)) {
        const maybeScore = Number(isAxisFirstLayout ? parts[4] : parts[2] || parts[1]);
        const maxScore =
          Number.isFinite(maybeScore) && maybeScore > 0 && maybeScore <= 100 ? maybeScore : 10;
        const normKey = qText.toLowerCase();
        if (!seenNormalized.has(normKey)) {
          seenNormalized.add(normKey);
          extracted.push({
            id: `Q-DOC-${Date.now()}-${extracted.length + 1}-${cryptoRandomInt(10, 99)}`,
            questionText: qText,
            categoryLabel: catText || currentSection,
            maxScore,
            expectedHint: hintText || undefined,
            redFlagWarning: redFlagText || undefined,
          });
        }
        continue;
      }
    }

    // Match numbered, bulleted, Q1/س1 prefixed, or question-mark-terminated lines
    const numberedMatch = rawLine.match(
      /^(?:س\s*\d+[:.\-)]?|سؤال\s*\d+[:.\-)]?|Q\s*\d+[:.\-)]?|Question\s*\d+[:.\-)]?|\d+\s*[.\-):]|[•\-*▪◦])\s*(.+)$/i
    );
    const endsWithQuestionMark = rawLine.endsWith('؟') || rawLine.endsWith('?');

    if (!numberedMatch && !endsWithQuestionMark) continue;

    let body = (numberedMatch ? numberedMatch[1] : rawLine).trim();
    if (body.length < 8 || isCorruptedGibberishText(body)) continue;

    let maxScore = 10;
    const scoreTag = body.match(
      /[([]\s*(\d{1,3})\s*(?:درجة|درجات|نقطة|نقاط|علامة|علامات|pts?|points?|marks?)\s*[)\]]/i
    );
    if (scoreTag) {
      const parsedScore = Number(scoreTag[1]);
      if (parsedScore > 0 && parsedScore <= 100) {
        maxScore = parsedScore;
      }
      body = body.replace(scoreTag[0], '').trim();
    }

    const normKey = body.toLowerCase();
    if (seenNormalized.has(normKey)) continue;
    seenNormalized.add(normKey);

    extracted.push({
      id: `Q-DOC-${Date.now()}-${extracted.length + 1}-${cryptoRandomInt(10, 99)}`,
      questionText: body,
      categoryLabel: currentSection,
      maxScore,
    });
  }

  // Fallback if document had plain unnumbered paragraphs (each line is a question)
  if (extracted.length === 0) {
    lines
      .filter((l) => l.length >= 12 && l.length <= 350 && !isCorruptedGibberishText(l))
      .slice(0, 25)
      .forEach((line, idx) => {
        extracted.push({
          id: `Q-DOC-${Date.now()}-${idx + 1}-${cryptoRandomInt(10, 99)}`,
          questionText: line,
          categoryLabel: defaultCategory,
          maxScore: 10,
        });
      });
  }

  return extracted;
}

export async function extractQuestionsFromDocumentFile(file: File): Promise<{
  fileName: string;
  questions: InterviewQuestionItem[];
  rawText: string;
}> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'tsv') {
    const sheets = await parseInterviewWorkbookAllSheets(file);
    const questionSheets = sheets.filter((s) => s.sheetRole === 'questions');
    const targetSheets = questionSheets.length > 0 ? questionSheets : sheets.filter((s) => s.sheetRole !== 'summary_ignore');
    const structuredQuestions: InterviewQuestionItem[] = [];
    for (const sh of targetSheets) {
      structuredQuestions.push(
        ...extractQuestionsFromWorksheetPreview(sh, sh.sheetName || `مستند: ${file.name}`)
      );
    }
    if (structuredQuestions.length > 0) {
      return {
        fileName:
          questionSheets.length > 0
            ? `${file.name} (${questionSheets.map((q) => q.sheetName).join(' + ')})`
            : file.name,
        questions: structuredQuestions,
        rawText: structuredQuestions.map((q) => `${q.categoryLabel} | ${q.questionText}`).join('\n'),
      };
    }
  }

  const { rawText } = await extractDocumentTextUniversal(file);
  const questions = extractQuestionsFromRawText(rawText, `مستند: ${file.name}`);
  return {
    fileName: file.name,
    questions,
    rawText,
  };
}

// ─── Scorecard Calculation & Status Mapping ──────────────────────────────────

export function buildInitialCandidateEvaluation(
  candidate: { id: string; candidateName: string },
  template: InterviewEvaluationTemplate,
  evaluatorName = 'لجنة الموارد البشرية'
): CandidateInterviewEvaluation {
  const questionScores: CandidateQuestionScoreEntry[] = template.questions.map((q) => ({
    questionId: q.id,
    questionText: q.questionText,
    categoryLabel: q.categoryLabel,
    expectedHint: q.expectedHint,
    redFlagWarning: q.redFlagWarning,
    score: Math.round(q.maxScore * 0.8),
    maxScore: q.maxScore,
    answerNotes: '',
  }));

  const generalScores: CandidateGeneralCriterionEntry[] = template.generalCriteria.map((c) => ({
    criterionId: c.id,
    labelAr: c.labelAr,
    score: Math.round(c.maxScore * 0.8),
    maxScore: c.maxScore,
    notes: '',
  }));

  return recalculateCandidateEvaluation(
    {
      candidateId: candidate.id,
      candidateName: candidate.candidateName,
      interviewTypeCode: template.typeCode,
      interviewTypeTitleAr: template.titleAr,
      sourceQuestionDocName: template.sourceDocumentName,
      questionScores,
      generalScores,
      englishProficiency: 'جيد جداً',
      computerProficiency: 'جيد جداً',
      noticePeriodDays: 'جاهز للمباشرة الفورية',
      strengthsNotes: '',
      concernsNotes: '',
      evaluatorName,
      recommendation: 'qualify_next_stage',
      questionsEarned: 0,
      questionsMax: 0,
      generalEarned: 0,
      generalMax: 0,
      overallScorePercent: 80,
      evaluatedAt: new Date().toISOString(),
    },
    template.questionsWeightPercent
  );
}

export function recalculateCandidateEvaluation(
  evalRecord: CandidateInterviewEvaluation,
  questionsWeightPercent = 60
): CandidateInterviewEvaluation {
  const questionsEarned = evalRecord.questionScores.reduce(
    (sum, q) => sum + Math.max(0, Math.min(q.maxScore, Number(q.score) || 0)),
    0
  );
  const questionsMax = evalRecord.questionScores.reduce(
    (sum, q) => sum + Math.max(1, Number(q.maxScore) || 10),
    0
  );

  const generalEarned = evalRecord.generalScores.reduce(
    (sum, g) => sum + Math.max(0, Math.min(g.maxScore, Number(g.score) || 0)),
    0
  );
  const generalMax = evalRecord.generalScores.reduce(
    (sum, g) => sum + Math.max(1, Number(g.maxScore) || 10),
    0
  );

  const qRatio = questionsMax > 0 ? questionsEarned / questionsMax : 0;
  const gRatio = generalMax > 0 ? generalEarned / generalMax : 0;

  const qWeight = questionsMax > 0 && generalMax > 0 ? questionsWeightPercent / 100 : questionsMax > 0 ? 1 : 0;
  const gWeight = generalMax > 0 ? 1 - qWeight : 0;

  const overallScorePercent = Math.round((qRatio * qWeight + gRatio * gWeight) * 100);

  return {
    ...evalRecord,
    questionsEarned,
    questionsMax,
    generalEarned,
    generalMax,
    overallScorePercent: Math.max(0, Math.min(100, overallScorePercent)),
  };
}

export function mapRecommendationToQualificationStatus(
  rec: EvaluationFinalRecommendation
): InterviewQualificationStatus {
  if (rec === 'hire_immediately' || rec === 'qualify_next_stage') return 'qualified';
  if (rec === 'waitlist') return 'waitlist';
  return 'rejected';
}

export function exportCandidateEvaluationsXlsx(
  evaluations: CandidateInterviewEvaluation[],
  stageNameAr: string,
  entityCode = 'SAF'
): Uint8Array {
  const headers = [
    'اسم المرشح',
    'نوع المعاينة',
    'درجة الأسئلة',
    'درجة المعايير العامة',
    'النسبة النهائية (%)',
    'التوصية النهائية',
    'الراتب المتوقع (⃁)',
    'جاهزية المباشرة',
    'إجادة الإنجليزية',
    'مهارة الحاسب',
    'نقاط القوة',
    'الملاحظات والتحفظات',
    'اسم المُقيّم',
    'تاريخ التقييم',
  ];

  const recLabelMap: Record<EvaluationFinalRecommendation, string> = {
    hire_immediately: 'تعيين فوري',
    qualify_next_stage: 'تأهيل للمرحلة التالية',
    waitlist: 'قائمة احتياط',
    reject: 'استبعاد / اعتذار',
  };

  const rows = evaluations.map((ev) => [
    ev.candidateName,
    ev.interviewTypeTitleAr,
    `${ev.questionsEarned} / ${ev.questionsMax}`,
    `${ev.generalEarned} / ${ev.generalMax}`,
    `${ev.overallScorePercent}%`,
    recLabelMap[ev.recommendation] || ev.recommendation,
    ev.expectedSalarySar ? `${ev.expectedSalarySar.toLocaleString()} ⃁` : '—',
    ev.noticePeriodDays || '—',
    ev.englishProficiency || '—',
    ev.computerProficiency || '—',
    ev.strengthsNotes || '—',
    ev.concernsNotes || '—',
    ev.evaluatorName || '—',
    ev.evaluatedAt ? ev.evaluatedAt.slice(0, 16).replace('T', ' ') : '—',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(16, h.length + 6) }));
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'تقييمات المقابلات');

  return downloadThemedXlsxWorkbook(
    wb,
    `بطاقات_تقييم_المعاينات_${stageNameAr.replace(/[\\/?*[\]:\s]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`,
    {
      uiTheme: 'monochrome',
      entityCode,
    }
  );
}

/**
 * HR Interview Universal Document/Image Candidate Extractor (.docx / .pdf / Images),
 * Final Completed-Interviews Archive Bank (`بنك الحفظ المعتمد`),
 * and Persistent Recycle/Trash Bin with Instant Undo & Restore (`سلة المحذوفات`).
 *
 * Khalid Al-Sulaim Holding Group ERP
 */

import * as XLSX from 'xlsx';
import {
  type HrInterviewCandidateRow,
  type HrInterviewStage,
  type StoredHrInterviewBatch,
  type DetectedWorkbookSheetPreview,
  type InterviewQualificationStatus,
  autoDetectInterviewColumns,
  classifyWorkbookSheetRole,
  parseInterviewWorkbookAllSheets,
  normalizeDigitsToAscii,
  normalizePhoneForWhatsApp,
  scheduleInterviewsByTotalDuration,
} from './hrInterviewSchedulerEngine';
import {
  type CandidateInterviewEvaluation,
  type InterviewQuestionItem,
  extractDocumentTextUniversal,
  extractQuestionsFromRawText,
  extractQuestionsFromWorksheetPreview,
  saveCandidateCvBinary,
} from './hrInterviewCvAndEvaluationEngine';
import { detectFileMagicKind, isCorruptedGibberishText } from './pdfAndTextCleanExtractor';
import { extractSmartCvFromFile } from './cvSmartExtractorService';
import { realErpDataStore } from './realErpDataStore';
import { downloadThemedXlsxWorkbook } from './excelThemeEngine';
import { cryptoRandomInt } from '../utils/securitySanitizers';

// ============================================================================
// 1. Types: Universal Document/Vision Extraction, Archive Bank & Trash Bin
// ============================================================================

export interface RichExtractedSheetResult {
  sheets: DetectedWorkbookSheetPreview[];
  /** Optional auto-saved CV binary attachments keyed by row index when single-CV files are uploaded */
  autoAttachedCvByRowKey?: Record<
    string,
    {
      cvStorageId: string;
      cvFileName: string;
      cvMimeType: string;
      cvFileSize: number;
      cvExtractedSummary: string;
    }
  >;
  /** Extracted interview questions when a Question Bank document/sheet is uploaded alongside or standalone */
  extractedQuestions?: InterviewQuestionItem[];
  questionSourceNames?: string[];
  /** Single-person CV files uploaded alongside an Excel/multi-candidate list so they auto-bind to candidates */
  companionCvFiles?: File[];
  /** Populated when an image is uploaded offline and no cloud/browser OCR text could be read */
  visualAssistFallback?: {
    fileName: string;
    mimeType: string;
    dataUrl: string;
    fileSize: number;
  }[];
  extractionMethodAr: string;
}

export interface BankedInterviewCandidateRecord {
  id: string;
  bankEntryId: string;
  company_id: string;
  candidateName: string;
  phone: string;
  email: string;
  jobTitle: string;
  department: string;
  nationality?: string;
  nationalId: string;
  location: string;
  interviewer: string;
  finalStatus: InterviewQualificationStatus;
  evaluationScore?: number;
  evaluationNotes?: string;
  evaluationCard?: CandidateInterviewEvaluation;
  cvStorageId?: string;
  cvFileName?: string;
  cvMimeType?: string;
  cvFileSize?: number;
  cvExtractedSummary?: string;
  highestStageNumber: number;
  highestStageNameAr: string;
  whatsappStatus: HrInterviewCandidateRow['whatsappStatus'];
  emailStatus: HrInterviewCandidateRow['emailStatus'];
  batchTitle: string;
  interviewDate: string;
  archivedAt: string;
}

export interface ArchivedInterviewBankEntry {
  id: string;
  company_id: string;
  title: string;
  sourceBatchId?: string;
  fileName: string;
  interviewDate: string;
  stagesCount: number;
  totalCandidatesCount: number;
  qualifiedCount: number;
  waitlistCount: number;
  rejectedCount: number;
  pendingCount: number;
  evaluatedCount: number;
  cvAttachedCount: number;
  closingNotes: string;
  stages: HrInterviewStage[];
  bankedCandidates: BankedInterviewCandidateRecord[];
  archivedAt: string;
  updated_at: string;
  created_at: string;
}

export type InterviewTrashItemKind =
  | 'single_candidate'
  | 'multiple_candidates'
  | 'stage_cleared'
  | 'stage_deleted'
  | 'saved_batch'
  | 'bank_entry';

export interface InterviewTrashBinEntry {
  id: string;
  company_id: string;
  kind: InterviewTrashItemKind;
  titleAr: string;
  subtitleAr: string;
  deletedCount: number;
  sourceBatchId?: string;
  sourceBatchTitle?: string;
  sourceStageId?: string;
  sourceStageNameAr?: string;
  candidatesPayload?: HrInterviewCandidateRow[];
  stagePayload?: HrInterviewStage;
  batchPayload?: StoredHrInterviewBatch;
  bankEntryPayload?: ArchivedInterviewBankEntry;
  deletedAt: string;
  created_at: string;
}

// ============================================================================
// 2. Word (.docx) XML Table + Unstructured Document & Vision Image Extractor
// ============================================================================

async function inflateRawZipBytes(compressed: Uint8Array): Promise<Uint8Array | null> {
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
      while (total < 5_000_000) {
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
      return null;
    }
  }
  return null;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export async function extractDocxDocumentXmlString(bytes: Uint8Array): Promise<string> {
  if (bytes.length < 30) return '';
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8', { fatal: false });

  // Central Directory lookup first (handles streaming data descriptors reliably)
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
      const entryName = decoder.decode(bytes.subarray(cdPtr + 46, cdPtr + 46 + nameLen));

      if (entryName === 'word/document.xml' && localHeaderOffset + 30 <= bytes.length) {
        const lNameLen = view.getUint16(localHeaderOffset + 26, true);
        const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const payload = bytes.subarray(dataStart, dataStart + compSize);
        if (compression === 0) return decoder.decode(payload);
        if (compression === 8) {
          const inflated = await inflateRawZipBytes(payload);
          if (inflated) return decoder.decode(inflated);
        }
      }
      cdPtr += 46 + nameLen + extraLen + commentLen;
    }
  }

  // Fallback Local File Header scan
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break;
    const compression = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const entryName = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    if (entryName === 'word/document.xml' && compSize > 0 && dataStart + compSize <= bytes.length) {
      const payload = bytes.subarray(dataStart, dataStart + compSize);
      if (compression === 0) return decoder.decode(payload);
      if (compression === 8) {
        const inflated = await inflateRawZipBytes(payload);
        if (inflated) return decoder.decode(inflated);
      }
    }
    if (compSize === 0) break;
    offset = dataStart + compSize;
  }

  return '';
}

/**
 * Extracts structured `<w:tbl>` tables directly from `word/document.xml`
 * and converts each valid table into a `DetectedWorkbookSheetPreview`.
 */
export function extractTablesFromDocxXml(
  documentXml: string,
  fileName: string
): DetectedWorkbookSheetPreview[] {
  if (!documentXml || !documentXml.includes('<w:tbl')) return [];
  const tables = documentXml.match(/<w:tbl[\s>][\s\S]*?<\/w:tbl>/gi) || [];
  const previews: DetectedWorkbookSheetPreview[] = [];

  tables.forEach((tblXml, tIdx) => {
    const trMatches = tblXml.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/gi) || [];
    const matrix: string[][] = [];

    for (const trXml of trMatches) {
      const tcMatches = trXml.match(/<w:tc[\s>][\s\S]*?<\/w:tc>/gi) || [];
      if (tcMatches.length === 0) continue;
      const rowCells = tcMatches.map((tcXml) =>
        decodeXmlEntities(
          tcXml
            .replace(/<\/w:p>/gi, ' ')
            .replace(/<w:br[^>]*\/>/gi, ' ')
            .replace(/<w:tab\s*\/>/gi, ' ')
            .replace(/<[^>]+>/g, '')
        )
          .replace(/\s+/g, ' ')
          .trim()
      );
      if (rowCells.some(Boolean)) {
        matrix.push(rowCells);
      }
    }

    if (matrix.length === 0) return;

    // Check if row 0 looks like headers or data (including Question Bank headers!)
    const firstRow = matrix[0];
    const probeMap = autoDetectInterviewColumns(firstRow);
    const hasHeaderWords =
      matrix.length >= 2 &&
      (Boolean(probeMap.phone) ||
        Boolean(probeMap.email) ||
        Boolean(probeMap.jobTitle) ||
        firstRow.some((c) =>
          /اسم|مرشح|جوال|هاتف|بريد|وظيف|قسم|جنسي|السؤال|المحور|الإجابة|علامة الخطر|name|phone|mobile|email|position|question|red\s*flag/i.test(
            c
          )
        ));

    if (hasHeaderWords) {
      const headers = firstRow.map((h, cIdx) => h || `عمود_${cIdx + 1}`);
      const rawRows: Record<string, unknown>[] = matrix.slice(1).map((cells) => {
        const obj: Record<string, unknown> = {};
        headers.forEach((h, cIdx) => {
          obj[h] = cells[cIdx] ?? '';
        });
        return obj;
      });
      if (rawRows.length > 0) {
        const sheetName = tables.length > 1 ? `جدول وورد ${tIdx + 1}` : 'جدول مستند Word';
        const roleInfo = classifyWorkbookSheetRole(`${fileName} ${sheetName}`, headers, rawRows);
        previews.push({
          fileName,
          sheetName,
          sheetIndex: tIdx,
          rowCount: rawRows.length,
          headers,
          rawRows,
          columnMapping: autoDetectInterviewColumns(headers),
          sheetRole: roleInfo.sheetRole,
          extractedQuestionsCount: roleInfo.extractedQuestionsCount,
        });
      }
    } else if (matrix.length >= 2 && matrix.every((r) => r.length === 2)) {
      // 2-column Key-Value form table in Word (e.g. [الاسم | أحمد], [الجوال | 055...])
      const kvText = matrix.map((r) => `${r[0]}: ${r[1]}`).join('\n');
      const parsedKv = extractCandidatesFromUnstructuredText(kvText, fileName);
      if (parsedKv.rawRows.length > 0) {
        previews.push({
          ...parsedKv,
          sheetName: `بيانات مستند Word ${tIdx + 1}`,
          sheetIndex: tIdx,
          rowCount: parsedKv.rawRows.length,
        });
      }
    } else {
      // Headerless multi-column table -> synthesize canonical headers
      const maxCols = Math.max(...matrix.map((r) => r.length));
      const headers = Array.from({ length: maxCols }, (_, idx) => {
        if (idx === 0) return 'اسم المرشح';
        if (idx === 1) return 'رقم الجوال';
        if (idx === 2) return 'البريد الإلكتروني';
        if (idx === 3) return 'المسمى الوظيفي';
        if (idx === 4) return 'الجنسية';
        return `عمود_${idx + 1}`;
      });
      const rawRows = matrix.map((cells) => {
        const obj: Record<string, unknown> = {};
        headers.forEach((h, cIdx) => {
          obj[h] = cells[cIdx] ?? '';
        });
        return obj;
      });
      previews.push({
        fileName,
        sheetName: tables.length > 1 ? `جدول وورد ${tIdx + 1}` : 'جدول مستند Word',
        sheetIndex: tIdx,
        rowCount: rawRows.length,
        headers,
        rawRows,
        columnMapping: autoDetectInterviewColumns(headers),
      });
    }
  });

  return previews;
}

const STANDARD_EXTRACTED_HEADERS = [
  'اسم المرشح',
  'رقم الجوال',
  'البريد الإلكتروني',
  'المسمى الوظيفي',
  'القسم',
  'الجنسية',
  'رقم الهوية',
  'ملاحظات',
];

function buildPreviewFromStructuredCandidates(
  fileName: string,
  sheetName: string,
  items: Array<{
    candidateName?: string;
    phone?: string;
    email?: string;
    jobTitle?: string;
    department?: string;
    nationality?: string;
    nationalId?: string;
    notes?: string;
  }>
): DetectedWorkbookSheetPreview {
  const validItems = items.filter(
    (it) =>
      String(it.candidateName || '').trim() ||
      String(it.phone || '').trim() ||
      String(it.email || '').trim()
  );

  const rawRows: Record<string, unknown>[] = validItems.map((it, idx) => ({
    'اسم المرشح': String(it.candidateName || '').trim() || `مرشح مستخرج #${idx + 1}`,
    'رقم الجوال': normalizeDigitsToAscii(String(it.phone || '').trim()),
    'البريد الإلكتروني': String(it.email || '').trim(),
    'المسمى الوظيفي': String(it.jobTitle || '').trim() || 'مرشح للمعاينة الوظيفية',
    القسم: String(it.department || '').trim() || 'الموارد البشرية',
    الجنسية: String(it.nationality || '').trim(),
    'رقم الهوية': normalizeDigitsToAscii(String(it.nationalId || '').trim()),
    ملاحظات: String(it.notes || '').trim(),
  }));

  return {
    fileName,
    sheetName,
    sheetIndex: 0,
    rowCount: rawRows.length,
    headers: [...STANDARD_EXTRACTED_HEADERS],
    rawRows,
    columnMapping: autoDetectInterviewColumns(STANDARD_EXTRACTED_HEADERS),
  };
}

/**
 * Parses JSON output from Vision / LLM endpoint if present (`{"candidates":[...]}` or `[...]`).
 */
export function tryParseJsonCandidatesPayload(
  rawResponse: string,
  fileName: string,
  sheetName = 'استخراج ذكي'
): DetectedWorkbookSheetPreview | null {
  const text = String(rawResponse || '').trim();
  if (!text) return null;

  const cleanedFence = text
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();

  const jsonStartObj = cleanedFence.indexOf('{');
  const jsonStartArr = cleanedFence.indexOf('[');
  const candidatesToTry: string[] = [cleanedFence];
  if (jsonStartObj >= 0) {
    const lastBrace = cleanedFence.lastIndexOf('}');
    if (lastBrace > jsonStartObj) {
      candidatesToTry.push(cleanedFence.slice(jsonStartObj, lastBrace + 1));
    }
  }
  if (jsonStartArr >= 0) {
    const lastBracket = cleanedFence.lastIndexOf(']');
    if (lastBracket > jsonStartArr) {
      candidatesToTry.push(cleanedFence.slice(jsonStartArr, lastBracket + 1));
    }
  }

  for (const snippet of candidatesToTry) {
    try {
      const parsed = JSON.parse(snippet);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.candidates)
          ? parsed.candidates
          : Array.isArray(parsed?.rows)
            ? parsed.rows
            : null;
      if (arr && arr.length > 0) {
        const mapped = arr.map((row: Record<string, unknown>) => ({
          candidateName: String(
            row.candidateName ?? row.name ?? row.full_name ?? row['اسم المرشح'] ?? row['الاسم'] ?? ''
          ),
          phone: String(
            row.phone ?? row.mobile ?? row.whatsapp ?? row['رقم الجوال'] ?? row['الجوال'] ?? ''
          ),
          email: String(row.email ?? row['البريد الإلكتروني'] ?? row['البريد'] ?? ''),
          jobTitle: String(
            row.jobTitle ?? row.position ?? row.job ?? row['المسمى الوظيفي'] ?? row['الوظيفة'] ?? ''
          ),
          department: String(row.department ?? row['القسم'] ?? ''),
          nationality: String(row.nationality ?? row['الجنسية'] ?? ''),
          nationalId: String(row.nationalId ?? row.id_number ?? row['رقم الهوية'] ?? ''),
          notes: String(row.notes ?? row['ملاحظات'] ?? ''),
        }));
        const preview = buildPreviewFromStructuredCandidates(fileName, sheetName, mapped);
        if (preview.rowCount > 0) return preview;
      }
    } catch {
      // continue
    }
  }

  return null;
}

const COMMON_JOB_KEYWORDS_REGEX =
  /(محاسب(?:\s+\w+)?|أخصائي(?:\s+\w+){0,2}|اخصائي(?:\s+\w+){0,2}|مدير(?:\s+\w+){0,2}|مشرف(?:\s+\w+){0,2}|منسق(?:\s+\w+){0,2}|مهندس(?:\s+\w+){0,2}|مندوب(?:\s+\w+){0,2}|موظف(?:\s+\w+){0,2}|سكرتير(?:\s+\w+)?|مستشار(?:\s+\w+)?|فني(?:\s+\w+)?|سائق(?:\s+\w+)?|حارس(?:\s+\w+)?|عامل(?:\s+\w+)?|عاملة(?:\s+\w+)?|مسوق(?:\s+\w+)?|مطور(?:\s+\w+)?|موارد بشرية|خدمة عملاء|مبيعات|تسويق|تشغيل|accountant|hr\s+specialist|engineer|manager|supervisor|coordinator|sales|developer|receptionist|driver|nurse|technician)/i;

const COMMON_NATIONALITY_REGEX =
  /\b(سعودي|سعودية|مصري|مصرية|سوداني|سودانية|أردني|اردني|يمني|سوري|لبناني|فلسطيني|مغربي|تونسي|جزائري|فلبيني|فلبينية|الفلبين|هندي|الهند|باكستاني|باكستان|بنجلادش|إثيوبيا|اثيوبيا|أوغندا|اوغندا|كينيا|سريلانكا|نيبال|saudi|egyptian|sudanese|jordanian|yemeni|syrian|filipino|philippines|indian|pakistani|ethiopian|kenyan|ugandan)\b/i;

/**
 * Extracts structured candidate rows from unstructured Word / PDF / OCR text:
 * Supports:
 *  1) Key-Value blocks ("الاسم: ... الجوال: ... البريد: ... الوظيفة: ...")
 *  2) Line-per-candidate lists ("1. أحمد السليم - 0551234567 - ahmed@kas.sa - محاسب")
 *  3) Single-person CV document (extracts the candidate's name, phone, email, job, nationality, ID)
 */
export function extractCandidatesFromUnstructuredText(
  rawText: string,
  fileName: string
): DetectedWorkbookSheetPreview {
  const normalizedText = normalizeDigitsToAscii(String(rawText || ''))
    .replace(/\u200f|\u200e/g, '')
    .trim();

  if (!normalizedText) {
    return buildPreviewFromStructuredCandidates(fileName, 'نص مستخرج', []);
  }

  const lines = normalizedText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => Boolean(l) && !isCorruptedGibberishText(l));

  // Strategy 1: Delimited multi-column table lines (tabs, pipes, or >= 2 commas/semicolons)
  const pipeOrTabLines = lines.filter(
    (l) => l.includes('\t') || l.includes(' | ') || (l.match(/[,;]/g) || []).length >= 2
  );
  if (pipeOrTabLines.length >= 2) {
    const delim = pipeOrTabLines[0].includes('\t')
      ? '\t'
      : pipeOrTabLines[0].includes(' | ')
        ? ' | '
        : pipeOrTabLines[0].includes(';')
          ? ';'
          : ',';
    const matrix = pipeOrTabLines.map((l) => l.split(delim).map((c) => c.trim()));
    const first = matrix[0];
    const probe = autoDetectInterviewColumns(first);
    const hasHeader =
      Boolean(probe.phone) ||
      Boolean(probe.email) ||
      first.some((c) => /اسم|مرشح|جوال|بريد|وظيف|name|phone|email/i.test(c));
    const headers = hasHeader
      ? first.map((h, i) => h || `عمود_${i + 1}`)
      : first.map((_, i) => STANDARD_EXTRACTED_HEADERS[i] || `عمود_${i + 1}`);
    const dataRows = (hasHeader ? matrix.slice(1) : matrix).map((cells) => {
      const obj: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        obj[h] = cells[i] ?? '';
      });
      return obj;
    });
    if (dataRows.length > 0) {
      return {
        fileName,
        sheetName: 'جدول مستخرج',
        sheetIndex: 0,
        rowCount: dataRows.length,
        headers,
        rawRows: dataRows,
        columnMapping: autoDetectInterviewColumns(headers),
      };
    }
  }

  // Strategy 2: Key-Value Candidate Blocks (supports 1 or many candidates in a Word/PDF file)
  const kvRegex =
    /^(?:[-•*\d.)\s]*)(الاسم(?:\s+الكامل|\s+الرباعي)?|اسم\s+المرشح|اسم\s+المتقدم|المرشح|full\s*name|candidate\s*name|name|الجوال|رقم\s+الجوال|الهاتف|رقم\s+الهاتف|الواتساب|واتساب|phone|mobile|whatsapp|البريد(?:\s+الإلكتروني|\s+الالكتروني)?|الايميل|الإيميل|email|e-mail|الوظيفة|المسمى\s+الوظيفي|المهنة|التخصص|المنصب|job\s*title|position|role|القسم|الإدارة|department|الجنسية|nationality|رقم\s+الهوية|الهوية|الإقامة|رقم\s+الإقامة|الجواز|national\s*id|iqama|passport|ملاحظات|notes)\s*[:：\-–]\s*(.+)$/i;

  const kvCandidates: Array<{
    candidateName?: string;
    phone?: string;
    email?: string;
    jobTitle?: string;
    department?: string;
    nationality?: string;
    nationalId?: string;
    notes?: string;
  }> = [];
  let currentKv: (typeof kvCandidates)[number] | null = null;
  let kvMatchedLines = 0;

  for (const line of lines) {
    const m = line.match(kvRegex);
    if (!m) continue;
    kvMatchedLines += 1;
    const keyRaw = m[1].toLowerCase();
    const val = m[2].trim();
    if (!val) continue;

    const isNameKey = /اسم|المرشح|name/i.test(keyRaw);
    if (isNameKey) {
      if (currentKv && (currentKv.candidateName || currentKv.phone || currentKv.email)) {
        kvCandidates.push(currentKv);
      }
      currentKv = { candidateName: val };
      continue;
    }

    if (!currentKv) currentKv = {};
    if (/جوال|هاتف|واتس|phone|mobile|whatsapp/i.test(keyRaw)) {
      if (currentKv.phone && currentKv.candidateName) {
        kvCandidates.push(currentKv);
        currentKv = { phone: val };
      } else {
        currentKv.phone = val;
      }
    } else if (/بريد|ايميل|إيميل|email|e-mail/i.test(keyRaw)) {
      currentKv.email = val;
    } else if (/وظيف|مسمى|مهنة|تخصص|منصب|position|job|role/i.test(keyRaw)) {
      currentKv.jobTitle = val;
    } else if (/قسم|إدارة|ادارة|department/i.test(keyRaw)) {
      currentKv.department = val;
    } else if (/جنسي|nationality/i.test(keyRaw)) {
      currentKv.nationality = val;
    } else if (/هوية|إقامة|اقامة|جواز|iqama|passport|national/i.test(keyRaw)) {
      currentKv.nationalId = val;
    } else if (/ملاحظ|notes/i.test(keyRaw)) {
      currentKv.notes = val;
    }
  }
  if (currentKv && (currentKv.candidateName || currentKv.phone || currentKv.email)) {
    kvCandidates.push(currentKv);
  }

  if (kvMatchedLines >= 2 && kvCandidates.length > 0) {
    return buildPreviewFromStructuredCandidates(fileName, 'بيانات مستند مستخرجة', kvCandidates);
  }

  // Strategy 3: Line-by-line Candidate List (each line has a phone number or email + name!)
  const phonePattern = /(?:\+?966\s*0?5\d{8}|00966\s*5\d{8}|05\d{8}|\b5\d{8}\b|\+\d{9,14})/;
  const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
  const lineCandidates: typeof kvCandidates = [];

  for (const line of lines) {
    const phoneMatch = line.match(phonePattern);
    const emailMatch = line.match(emailPattern);
    if (!phoneMatch && !emailMatch) continue;

    const phone = phoneMatch ? phoneMatch[0].replace(/\s+/g, '') : '';
    const email = emailMatch ? emailMatch[0] : '';

    let remainder = line;
    if (phoneMatch) remainder = remainder.replace(phoneMatch[0], ' ');
    if (emailMatch) remainder = remainder.replace(emailMatch[0], ' ');
    remainder = remainder
      .replace(/^(?:\d+\s*[.\-):]|[•\-*▪])\s*/, '')
      .replace(/\b(جوال|رقم الجوال|هاتف|واتساب|بريد|ايميل|الإيميل|phone|mobile|email)\s*[:：]?\s*/gi, ' ');

    const natMatch = remainder.match(COMMON_NATIONALITY_REGEX);
    const nationality = natMatch ? natMatch[1] : '';
    if (natMatch) remainder = remainder.replace(natMatch[0], ' ');

    const idMatch = remainder.match(/\b([1-9]\d{9})\b/);
    const nationalId = idMatch && idMatch[1] !== phone ? idMatch[1] : '';
    if (nationalId) remainder = remainder.replace(nationalId, ' ');

    const segments = remainder
      .split(/\s*[-–—|/،,]+\s*/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 2);

    let candidateName = '';
    let jobTitle = '';

    if (segments.length >= 2) {
      const jobSegIdx = segments.findIndex((s, idx) => idx > 0 && COMMON_JOB_KEYWORDS_REGEX.test(s));
      if (jobSegIdx > 0) {
        candidateName = segments[0];
        jobTitle = segments[jobSegIdx];
      } else {
        candidateName = segments[0];
        jobTitle = segments[1];
      }
    } else if (segments.length === 1) {
      const jobHit = segments[0].match(COMMON_JOB_KEYWORDS_REGEX);
      if (jobHit && segments[0].length > jobHit[0].length + 4) {
        jobTitle = jobHit[0];
        candidateName = segments[0].replace(jobHit[0], '').replace(/\s+/g, ' ').trim();
      } else {
        candidateName = segments[0];
      }
    }

    if (candidateName || phone || email) {
      lineCandidates.push({
        candidateName: candidateName || (email ? email.split('@')[0] : ''),
        phone,
        email,
        jobTitle,
        nationality,
        nationalId,
      });
    }
  }

  if (lineCandidates.length >= 2) {
    return buildPreviewFromStructuredCandidates(fileName, 'قائمة مرشحين مستخرجة', lineCandidates);
  }

  // Strategy 4: Single-Candidate CV Document (Word CV / PDF CV / OCR CV)
  const allPhones = normalizedText.match(phonePattern);
  const allEmails = normalizedText.match(emailPattern);
  const allIds = normalizedText.match(/\b([1-9]\d{9}|[A-Z]{1,2}\d{7,8})\b/);
  const natHit = normalizedText.match(COMMON_NATIONALITY_REGEX);
  const jobHit = normalizedText.match(COMMON_JOB_KEYWORDS_REGEX);

  const cleanFileNameBase = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/\b(cv|resume|سيرة|ذاتية|السيرة|الذاتية|ملف)\b/gi, ' ')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Pick first clean human-name-like heading line
  const candidateHeadingLine = lines.find(
    (l) =>
      l.length >= 4 &&
      l.length <= 55 &&
      !/^(سيرة ذاتية|السيرة الذاتية|curriculum vitae|resume|cv|البيانات الشخصية|personal info)/i.test(l) &&
      !l.includes('@') &&
      !/\d{5,}/.test(l) &&
      (/[\u0600-\u06FF]{2,}\s+[\u0600-\u06FF]{2,}/.test(l) || /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(l))
  );

  const singleName =
    lineCandidates[0]?.candidateName ||
    candidateHeadingLine ||
    (cleanFileNameBase.length >= 3 ? cleanFileNameBase : '');
  const singlePhone = lineCandidates[0]?.phone || (allPhones ? allPhones[0].replace(/\s+/g, '') : '');
  const singleEmail = lineCandidates[0]?.email || (allEmails ? allEmails[0] : '');

  if (singleName || singlePhone || singleEmail) {
    return buildPreviewFromStructuredCandidates(fileName, 'بطاقة مرشح مستخرجة', [
      {
        candidateName: singleName || 'مرشح مستخرج',
        phone: singlePhone,
        email: singleEmail,
        jobTitle: lineCandidates[0]?.jobTitle || (jobHit ? jobHit[0] : 'مرشح للمعاينة الوظيفية'),
        nationality: natHit ? natHit[1] : '',
        nationalId: allIds ? allIds[1] : '',
        notes: `مستخرج تلقائياً من (${fileName})`,
      },
    ]);
  }

  return buildPreviewFromStructuredCandidates(fileName, 'نص مستخرج', []);
}

/**
 * Attempts browser-native `TextDetector` OCR on an image File if supported by Chromium/Edge,
 * plus embedded PNG tEXt / XMP / EXIF UTF-8 strings.
 */
async function extractLocalImageTextFallback(file: File, bytes: Uint8Array): Promise<string> {
  const parts: string[] = [];

  // 1. Browser Shape Detection API (`TextDetector`) when available
  if (typeof window !== 'undefined' && 'TextDetector' in window && typeof createImageBitmap === 'function') {
    try {
      const DetectorCtor = (window as unknown as { TextDetector: new () => { detect: (img: ImageBitmap) => Promise<Array<{ rawValue?: string }>> } }).TextDetector;
      const detector = new DetectorCtor();
      const bitmap = await createImageBitmap(file);
      const blocks = await detector.detect(bitmap);
      if (typeof bitmap.close === 'function') bitmap.close();
      const detectedLines = (blocks || [])
        .map((b) => String(b?.rawValue || '').trim())
        .filter(Boolean);
      if (detectedLines.length > 0) {
        parts.push(detectedLines.join('\n'));
      }
    } catch {
      // ignore if unsupported on current OS
    }
  }

  // 2. Scan embedded UTF-8 printable strings (e.g. XMP/EXIF/PNG iTXt metadata)
  const rawUtf8 = new TextDecoder('utf-8', { fatal: false }).decode(
    bytes.subarray(0, Math.min(bytes.length, 200_000))
  );
  const meaningfulHits =
    rawUtf8.match(
      /(?:[\u0600-\u06FF]{3,}[\u0600-\u06FF\s0-9:@.\-+]{4,}|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|(?:\+?966|05)\d{8,9})/g
    ) || [];
  if (meaningfulHits.length > 0) {
    parts.push(meaningfulHits.join('\n'));
  }

  return parts.join('\n').trim();
}

/**
 * Master Universal Importer for HR Interview Schedules:
 * Accepts Excel (.xlsx/.xls), CSV, TSV, JSON, Word (.docx/.doc), PDF (.pdf),
 * and Images (.png/.jpg/.jpeg/.webp) — extracting structured candidate rows
 * and automatically linking single-CV files to IndexedDB CV storage!
 */
export async function parseInterviewUniversalFiles(
  files: File[]
): Promise<RichExtractedSheetResult> {
  const sheets: DetectedWorkbookSheetPreview[] = [];
  const autoAttachedCvByRowKey: NonNullable<RichExtractedSheetResult['autoAttachedCvByRowKey']> = {};
  const extractedQuestions: InterviewQuestionItem[] = [];
  const questionSourceNames: string[] = [];
  const companionCvFiles: File[] = [];
  const visualAssistFallback: NonNullable<RichExtractedSheetResult['visualAssistFallback']> = [];
  const methodsUsed = new Set<string>();

  const questionFileNameRegex =
    /(بنك.?الأسئلة|بنك.?الاسئله|الأسئلة.?العملية|الاسئله.?العمليه|أسئلة.?المقابلة|اسئله.?المقابله|أسئلة.?المعاينة|اسئله.?المعاينه|نماذج.?أسئلة|question.?bank|interview.?questions)/i;

  const isQuestionDocumentText = (fileName: string, rawText: string): boolean => {
    if (questionFileNameRegex.test(fileName)) return true;
    const ascii = normalizeDigitsToAscii(rawText);
    const phoneHits = ascii.match(/(?:\+?966\s*0?5\d{8}|05\d{8}|\b5\d{8}\b)/g) || [];
    if (phoneHits.length >= 2) return false;
    const qLines = ascii
      .split(/\r?\n/)
      .filter((l) => l.includes('؟') || l.includes('?') || /^(?:س\s*\d+|سؤال\s*\d+|Q\s*\d+)/i.test(l.trim()));
    return qLines.length >= 3 && phoneHits.length === 0;
  };

  // Pass 1: Spreadsheets (.xlsx / .xls / .csv / .tsv / .json) first so we know if a master candidate table exists
  const nonSpreadsheetFiles: File[] = [];
  for (const file of files) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (['xlsx', 'xls', 'csv', 'tsv', 'json'].includes(ext)) {
      const wbSheets = await parseInterviewWorkbookAllSheets(file);
      wbSheets.forEach((sh) => {
        if (sh.rowCount > 0) sheets.push(sh);
      });
      methodsUsed.add('جدول Excel/CSV');
    } else {
      nonSpreadsheetFiles.push(file);
    }
  }

  const hasMasterCandidateSheet = sheets.some(
    (s) => s.sheetRole !== 'summary_ignore' && s.sheetRole !== 'questions' && s.rowCount >= 1
  );

  // Pass 2: Word (.docx/.doc), PDF (.pdf), Images (.png/.jpg/.webp), and TXT
  for (const file of nonSpreadsheetFiles) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const arrayBuf = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    const magic = detectFileMagicKind(bytes);

    const isWord = ext === 'docx' || ext === 'doc' || (magic === 'zip' && ext !== 'xlsx');
    const isPdf = ext === 'pdf' || magic === 'pdf' || file.type === 'application/pdf';
    const isImage =
      ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ||
      magic === 'png' ||
      magic === 'jpeg' ||
      magic === 'webp' ||
      file.type.startsWith('image/');

    if (isWord) {
      const docXml = ext === 'docx' ? await extractDocxDocumentXmlString(bytes) : '';
      const tableSheets = docXml ? extractTablesFromDocxXml(docXml, file.name) : [];

      if (tableSheets.length > 0) {
        const questionTbls = tableSheets.filter((t) => t.sheetRole === 'questions');
        const candidateTbls = tableSheets.filter((t) => t.sheetRole !== 'questions');
        if (questionTbls.length > 0) {
          questionTbls.forEach((qt) => {
            extractedQuestions.push(...extractQuestionsFromWorksheetPreview(qt, file.name));
          });
          questionSourceNames.push(file.name);
          methodsUsed.add('استخراج بنك الأسئلة من Word');
        }
        if (candidateTbls.length > 0) {
          sheets.push(...candidateTbls);
          methodsUsed.add('جداول مستند Word');
        }
        continue;
      }

      const { rawText, mimeType, dataUrl } = await extractDocumentTextUniversal(file);
      if (isQuestionDocumentText(file.name, rawText)) {
        const qs = extractQuestionsFromRawText(rawText, `مستند: ${file.name}`);
        if (qs.length > 0) {
          extractedQuestions.push(...qs);
          questionSourceNames.push(file.name);
          methodsUsed.add('استخراج بنك الأسئلة');
          continue;
        }
      }

      let extractedPreview = extractCandidatesFromUnstructuredText(rawText, file.name);

      // If uploaded alongside an Excel candidate sheet and this Word doc is a single CV, route to companionCvFiles!
      if (hasMasterCandidateSheet && extractedPreview.rowCount <= 1) {
        companionCvFiles.push(file);
        methodsUsed.add('مطابقة السير الذاتية المرفقة');
        continue;
      }

      if (extractedPreview.rowCount === 0 && rawText.trim().length > 20 && typeof fetch === 'function') {
        try {
          const { buildAuthenticatedAiHeaders } = await import('./aiGatewayClientService');
          const authHeaders = await buildAuthenticatedAiHeaders();
          const aiResp = await fetch('/api/ai-chat', {
            method: 'POST',
            credentials: 'same-origin',
            headers: authHeaders,
            body: JSON.stringify({
              module: 'document_ocr',
              preferJson: true,
              messages: [
                {
                  role: 'system',
                  content:
                    'أنت مستخرج بيانات موارد بشرية دقيق. حول النص التالي إلى JSON فقط بالصيغة {"candidates":[{"candidateName":"","phone":"","email":"","jobTitle":"","department":"","nationality":"","nationalId":"","notes":""}]}',
                },
                { role: 'user', content: rawText.slice(0, 5500) },
              ],
            }),
          });
          if (aiResp.ok) {
            const aiData = await aiResp.json().catch(() => ({}));
            const aiParsed = tryParseJsonCandidatesPayload(
              String(aiData?.content || ''),
              file.name,
              `مستند Word (${file.name})`
            );
            if (aiParsed && aiParsed.rowCount > 0) {
              extractedPreview = aiParsed;
            }
          }
        } catch {
          // keep local deterministic extraction
        }
      }

      if (extractedPreview.rowCount === 1) {
        const cvStorageId = `CV-${Date.now()}-${cryptoRandomInt(1000, 9999)}`;
        await saveCandidateCvBinary({
          cvStorageId,
          fileName: file.name,
          mimeType,
          fileSize: file.size,
          dataUrl,
          extractedText: rawText.slice(0, 60_000),
          uploadedAt: new Date().toISOString(),
        });
        const candName = String(extractedPreview.rawRows[0]?.['اسم المرشح'] || '').trim();
        if (candName) {
          autoAttachedCvByRowKey[candName.toLowerCase()] = {
            cvStorageId,
            cvFileName: file.name,
            cvMimeType: mimeType,
            cvFileSize: file.size,
            cvExtractedSummary: rawText.slice(0, 650),
          };
        }
      }

      if (extractedPreview.rowCount > 0) {
        sheets.push({
          ...extractedPreview,
          sheetName: `مستند Word: ${file.name}`,
        });
        methodsUsed.add('استخراج مستند Word');
      }
      continue;
    }

    if (isPdf) {
      const { rawText, mimeType, dataUrl } = await extractDocumentTextUniversal(file);
      if (isQuestionDocumentText(file.name, rawText)) {
        const qs = extractQuestionsFromRawText(rawText, `مستند: ${file.name}`);
        if (qs.length > 0) {
          extractedQuestions.push(...qs);
          questionSourceNames.push(file.name);
          methodsUsed.add('استخراج بنك الأسئلة من PDF');
          continue;
        }
      }

      let pdfPreview = extractCandidatesFromUnstructuredText(rawText, file.name);

      // If uploaded alongside an Excel candidate sheet and this PDF is a single CV, route to companionCvFiles!
      if (hasMasterCandidateSheet && pdfPreview.rowCount <= 1) {
        companionCvFiles.push(file);
        methodsUsed.add('مطابقة السير الذاتية المرفقة');
        continue;
      }

      if (pdfPreview.rowCount <= 1) {
        try {
          const smartCv = await extractSmartCvFromFile(file, rawText);
          if (smartCv.fullNameAr || smartCv.fullNameEn || smartCv.passportNumber) {
            const existingRow = (pdfPreview.rawRows[0] || {}) as Record<string, unknown>;
            const candidateNameCandidate =
              smartCv.fullNameAr ||
              smartCv.fullNameEn ||
              String(existingRow['اسم المرشح'] || '');
            if (candidateNameCandidate && !isCorruptedGibberishText(candidateNameCandidate)) {
              const enriched = buildPreviewFromStructuredCandidates(
                file.name,
                `ملف PDF: ${file.name}`,
                [
                  {
                    candidateName: candidateNameCandidate,
                    phone: String(existingRow['رقم الجوال'] || ''),
                    email: String(existingRow['البريد الإلكتروني'] || ''),
                    jobTitle:
                      smartCv.positionAr ||
                      smartCv.positionEn ||
                      String(existingRow['المسمى الوظيفي'] || 'مرشح للمعاينة الوظيفية'),
                    nationality:
                      smartCv.nationalityAr || String(existingRow['الجنسية'] || ''),
                    nationalId:
                      smartCv.passportNumber || String(existingRow['رقم الهوية'] || ''),
                    notes: `مستخرج من PDF (${file.name})`,
                  },
                ]
              );
              if (enriched.rowCount > 0) pdfPreview = enriched;
            }
          }
        } catch {
          // keep pdfPreview
        }
      }

      if (pdfPreview.rowCount === 1) {
        const cvStorageId = `CV-${Date.now()}-${cryptoRandomInt(1000, 9999)}`;
        await saveCandidateCvBinary({
          cvStorageId,
          fileName: file.name,
          mimeType,
          fileSize: file.size,
          dataUrl,
          extractedText: rawText.slice(0, 60_000),
          uploadedAt: new Date().toISOString(),
        });
        const candName = String(pdfPreview.rawRows[0]?.['اسم المرشح'] || '').trim();
        if (candName) {
          autoAttachedCvByRowKey[candName.toLowerCase()] = {
            cvStorageId,
            cvFileName: file.name,
            cvMimeType: mimeType,
            cvFileSize: file.size,
            cvExtractedSummary: rawText.slice(0, 650),
          };
        }
      }

      if (pdfPreview.rowCount > 0) {
        sheets.push({
          ...pdfPreview,
          sheetName: `ملف PDF: ${file.name}`,
        });
        methodsUsed.add('استخراج PDF');
      }
      continue;
    }

    if (isImage) {
      if (hasMasterCandidateSheet) {
        companionCvFiles.push(file);
        methodsUsed.add('مطابقة صور السير الذاتية المرفقة');
        continue;
      }

      const { mimeType, dataUrl } = await extractDocumentTextUniversal(file);
      let imagePreview: DetectedWorkbookSheetPreview | null = null;

      // 1. Try Cloud / Dev Vision AI OCR (`/api/hr-extract-candidates-vision` via Unified AI Gateway)
      if (typeof fetch === 'function') {
        try {
          const { buildAuthenticatedAiHeaders } = await import('./aiGatewayClientService');
          const authHeaders = await buildAuthenticatedAiHeaders();
          const visionResp = await fetch('/api/hr-extract-candidates-vision', {
            method: 'POST',
            credentials: 'same-origin',
            headers: authHeaders,
            body: JSON.stringify({ imageDataUrl: dataUrl, fileName: file.name }),
          });
          if (visionResp.ok) {
            const visionData = await visionResp.json().catch(() => ({}));
            const rawVisionText = String(visionData?.content || '').trim();
            if (rawVisionText) {
              imagePreview =
                tryParseJsonCandidatesPayload(
                  rawVisionText,
                  file.name,
                  `صورة مستخرجة بالذكاء البصري (${file.name})`
                ) || extractCandidatesFromUnstructuredText(rawVisionText, file.name);
              if (imagePreview && imagePreview.rowCount > 0) {
                methodsUsed.add('الاستخراج البصري الذكي من الصور (Vision OCR)');
              }
            }
          }
        } catch {
          // proceed to local fallback
        }
      }

      // 2. Try Browser Native `TextDetector` + Embedded Metadata / MRZ
      if (!imagePreview || imagePreview.rowCount === 0) {
        const localOcrText = await extractLocalImageTextFallback(file, bytes);
        if (localOcrText) {
          const parsedLocal = extractCandidatesFromUnstructuredText(localOcrText, file.name);
          if (parsedLocal.rowCount > 0) {
            imagePreview = parsedLocal;
            methodsUsed.add('قراءة النصوص البصرية من الصورة');
          }
        }
      }

      if (imagePreview && imagePreview.rowCount > 0) {
        if (imagePreview.rowCount === 1) {
          const cvStorageId = `CV-${Date.now()}-${cryptoRandomInt(1000, 9999)}`;
          await saveCandidateCvBinary({
            cvStorageId,
            fileName: file.name,
            mimeType,
            fileSize: file.size,
            dataUrl,
            extractedText: `صورة مرفقة (${file.name})`,
            uploadedAt: new Date().toISOString(),
          });
          const candName = String(imagePreview.rawRows[0]?.['اسم المرشح'] || '').trim();
          if (candName) {
            autoAttachedCvByRowKey[candName.toLowerCase()] = {
              cvStorageId,
              cvFileName: file.name,
              cvMimeType: mimeType,
              cvFileSize: file.size,
              cvExtractedSummary: `صورة مرشح مرفقة (${file.name})`,
            };
          }
        }
        sheets.push({
          ...imagePreview,
          sheetName: `صورة: ${file.name}`,
        });
      } else {
        visualAssistFallback.push({
          fileName: file.name,
          mimeType,
          dataUrl,
          fileSize: file.size,
        });
        methodsUsed.add('معاينة الصورة للاستخراج المباشر');
      }
      continue;
    }

    // Plain text fallback (.txt / .md)
    const { rawText } = await extractDocumentTextUniversal(file);
    if (isQuestionDocumentText(file.name, rawText)) {
      const qs = extractQuestionsFromRawText(rawText, `مستند: ${file.name}`);
      if (qs.length > 0) {
        extractedQuestions.push(...qs);
        questionSourceNames.push(file.name);
        methodsUsed.add('استخراج بنك الأسئلة');
        continue;
      }
    }
    const txtPreview = extractCandidatesFromUnstructuredText(rawText, file.name);
    if (txtPreview.rowCount > 0) {
      sheets.push(txtPreview);
      methodsUsed.add('استخراج ملف نصي');
    }
  }

  return {
    sheets,
    autoAttachedCvByRowKey,
    extractedQuestions: extractedQuestions.length > 0 ? extractedQuestions : undefined,
    questionSourceNames: questionSourceNames.length > 0 ? questionSourceNames : undefined,
    companionCvFiles: companionCvFiles.length > 0 ? companionCvFiles : undefined,
    visualAssistFallback: visualAssistFallback.length > 0 ? visualAssistFallback : undefined,
    extractionMethodAr: Array.from(methodsUsed).join(' + ') || 'استيراد ملفات المعاينة',
  };
}

// ============================================================================
// 3. Final Archive Bank Engine (`بنك الحفظ المعتمد` — hr_interview_archive_bank)
// ============================================================================

const ARCHIVE_BANK_ENTITY = 'hr_interview_archive_bank';
const EXEC_ARCHIVE_BANK_ENTITY = 'executive_interview_archive_bank';
const TRASH_BIN_ENTITY = 'hr_interview_trash_bin';
const EXEC_TRASH_BIN_ENTITY = 'executive_interview_trash_bin';

function getBankEntity(workspaceScope: 'hr' | 'executive' = 'hr'): string {
  return workspaceScope === 'executive' ? EXEC_ARCHIVE_BANK_ENTITY : ARCHIVE_BANK_ENTITY;
}

function getTrashEntity(workspaceScope: 'hr' | 'executive' = 'hr'): string {
  return workspaceScope === 'executive' ? EXEC_TRASH_BIN_ENTITY : TRASH_BIN_ENTITY;
}

export async function loadInterviewArchiveBank(
  companyId: string,
  workspaceScope: 'hr' | 'executive' = 'hr'
): Promise<ArchivedInterviewBankEntry[]> {
  const scopeKey = companyId || 'SAF';
  const rows = await realErpDataStore.getRecords<ArchivedInterviewBankEntry>(
    getBankEntity(workspaceScope),
    [],
    scopeKey
  );
  return Array.isArray(rows)
    ? [...rows].sort((a, b) =>
        String(b.archivedAt || b.updated_at || '').localeCompare(
          String(a.archivedAt || a.updated_at || '')
        )
      )
    : [];
}

/**
 * Consolidates all candidates across all stages of a completed interview campaign
 * (keeping each candidate's latest stage, highest evaluation scorecard, CV, and final decision)
 * and saves the permanent snapshot into `hr_interview_archive_bank`.
 */
export async function saveCompletedInterviewsToBank(params: {
  companyId: string;
  title: string;
  sourceBatchId?: string;
  stages: HrInterviewStage[];
  closingNotes?: string;
  workspaceScope?: 'hr' | 'executive';
}): Promise<ArchivedInterviewBankEntry> {
  const scopeKey = params.companyId || 'SAF';
  const nowIso = new Date().toISOString();
  const prefix = params.workspaceScope === 'executive' ? 'EXEC-BANK' : 'HR-BANK';
  const bankEntryId = `${prefix}-${scopeKey}-${Date.now()}-${cryptoRandomInt(100, 999)}`;

  const normalizedStages = params.stages.map((st) => ({
    ...st,
    candidates: scheduleInterviewsByTotalDuration(st.candidates, st.config).candidates,
  }));

  // Consolidate unique candidates across stages (later stages override earlier stage status while preserving CV/scorecard)
  const candidateMap = new Map<string, BankedInterviewCandidateRecord>();

  for (const st of normalizedStages) {
    for (const c of st.candidates) {
      if (c.included === false && !c.qualificationStatus) continue;
      const dedupKey =
        normalizePhoneForWhatsApp(c.phone) ||
        (c.email && c.email.includes('@') ? c.email.trim().toLowerCase() : '') ||
        `${c.candidateName.trim().toLowerCase()}::${c.id}`;

      const prev = candidateMap.get(dedupKey);
      const effectiveStatus: InterviewQualificationStatus =
        c.qualificationStatus && c.qualificationStatus !== 'pending'
          ? c.qualificationStatus
          : prev?.finalStatus || c.qualificationStatus || 'pending';

      candidateMap.set(dedupKey, {
        id: `BANK-CAND-${Date.now()}-${cryptoRandomInt(1000, 9999)}`,
        bankEntryId,
        company_id: scopeKey,
        candidateName: c.candidateName,
        phone: c.phone || prev?.phone || '',
        email: c.email || prev?.email || '',
        jobTitle: c.jobTitle || prev?.jobTitle || 'مرشح للمعاينة الوظيفية',
        department: c.department || prev?.department || 'الموارد البشرية',
        nationality: c.nationality || prev?.nationality,
        nationalId: c.nationalId || prev?.nationalId || '',
        location: c.location || st.config.defaultLocation,
        interviewer: c.interviewer || st.config.defaultInterviewer,
        finalStatus: effectiveStatus,
        evaluationScore: c.evaluationScore ?? prev?.evaluationScore,
        evaluationNotes: c.evaluationNotes || prev?.evaluationNotes || c.notes,
        evaluationCard: c.evaluationCard || prev?.evaluationCard,
        cvStorageId: c.cvStorageId || prev?.cvStorageId,
        cvFileName: c.cvFileName || prev?.cvFileName,
        cvMimeType: c.cvMimeType || prev?.cvMimeType,
        cvFileSize: c.cvFileSize ?? prev?.cvFileSize,
        cvExtractedSummary: c.cvExtractedSummary || prev?.cvExtractedSummary,
        highestStageNumber: st.stageNumber,
        highestStageNameAr: st.stageNameAr,
        whatsappStatus:
          c.whatsappStatus !== 'idle' ? c.whatsappStatus : prev?.whatsappStatus || 'idle',
        emailStatus: c.emailStatus !== 'idle' ? c.emailStatus : prev?.emailStatus || 'idle',
        batchTitle: params.title,
        interviewDate: st.config.interviewDate,
        archivedAt: nowIso,
      });
    }
  }

  const bankedCandidates = Array.from(candidateMap.values());
  const qualifiedCount = bankedCandidates.filter((c) => c.finalStatus === 'qualified').length;
  const waitlistCount = bankedCandidates.filter((c) => c.finalStatus === 'waitlist').length;
  const rejectedCount = bankedCandidates.filter((c) => c.finalStatus === 'rejected').length;
  const pendingCount = bankedCandidates.filter((c) => c.finalStatus === 'pending').length;
  const evaluatedCount = bankedCandidates.filter(
    (c) => Boolean(c.evaluationCard || c.evaluationScore !== undefined)
  ).length;
  const cvAttachedCount = bankedCandidates.filter((c) =>
    Boolean(c.cvStorageId || c.cvFileName)
  ).length;

  const primaryStage = normalizedStages[0];
  const entry: ArchivedInterviewBankEntry = {
    id: bankEntryId,
    company_id: scopeKey,
    title:
      params.title.trim() ||
      `بنك معاينات (${primaryStage?.fileName || primaryStage?.config.interviewDate || nowIso.slice(0, 10)})`,
    sourceBatchId: params.sourceBatchId,
    fileName: primaryStage?.fileName || '',
    interviewDate: primaryStage?.config.interviewDate || nowIso.slice(0, 10),
    stagesCount: normalizedStages.length,
    totalCandidatesCount: bankedCandidates.length,
    qualifiedCount,
    waitlistCount,
    rejectedCount,
    pendingCount,
    evaluatedCount,
    cvAttachedCount,
    closingNotes: String(params.closingNotes || '').trim(),
    stages: normalizedStages,
    bankedCandidates,
    archivedAt: nowIso,
    updated_at: nowIso,
    created_at: nowIso,
  };

  await realErpDataStore.addRecord<ArchivedInterviewBankEntry>(
    getBankEntity(params.workspaceScope),
    entry
  );
  return entry;
}

export async function removeArchiveBankEntry(
  companyId: string,
  bankEntryId: string,
  workspaceScope: 'hr' | 'executive' = 'hr'
): Promise<void> {
  const scopeKey = companyId || 'SAF';
  await realErpDataStore.deleteRecord<ArchivedInterviewBankEntry>(
    getBankEntity(workspaceScope),
    bankEntryId,
    []
  );
  // Ensure scope refresh
  await loadInterviewArchiveBank(scopeKey, workspaceScope);
}

export function exportInterviewBankWorkbookXlsx(
  entries: ArchivedInterviewBankEntry[],
  companyNameAr: string,
  entityCode = 'SAF'
): Uint8Array {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  const summaryHeaders = [
    'عنوان الدفعة المحفوظة',
    'تاريخ المعاينة',
    'عدد المراحل',
    'إجمالي المرشحين',
    'المتأهلون',
    'الاحتياط',
    'المستبعدون',
    'المُقيَّمون',
    'السير المرفقة (CV)',
    'ملاحظات الإغلاق والحفظ',
    'تاريخ الحفظ في البنك',
  ];

  const summaryRows = entries.map((e) => [
    e.title,
    e.interviewDate,
    e.stagesCount,
    e.totalCandidatesCount,
    e.qualifiedCount,
    e.waitlistCount,
    e.rejectedCount,
    e.evaluatedCount,
    e.cvAttachedCount,
    e.closingNotes || '—',
    e.archivedAt.slice(0, 16).replace('T', ' '),
  ]);

  const wsSummary = XLSX.utils.aoa_to_sheet([summaryHeaders, ...summaryRows]);
  wsSummary['!cols'] = summaryHeaders.map((h) => ({ wch: Math.max(16, h.length + 6) }));
  XLSX.utils.book_append_sheet(wb, wsSummary, 'ملخص بنك المعاينات');

  const candHeaders = [
    'الدفعة',
    'اسم المرشح',
    'المسمى الوظيفي',
    'القسم',
    'رقم الجوال',
    'البريد الإلكتروني',
    'الجنسية',
    'التصنيف النهائي في البنك',
    'نسبة التقييم (%)',
    'أعلى مرحلة وصل إليها',
    'ملف السيرة الذاتية (CV)',
    'ملاحظات التقييم واللجنة',
    'تاريخ الأرشفة',
  ];

  const statusMap: Record<InterviewQualificationStatus, string> = {
    qualified: 'متأهل معتمد',
    waitlist: 'قائمة احتياط (أولوية استدعاء)',
    rejected: 'مستبعد (محفوظ ببنك الكفاءات)',
    pending: 'قيد المراجعة',
  };

  const allBanked = entries.flatMap((e) => e.bankedCandidates || []);
  const candRows = allBanked.map((c) => [
    c.batchTitle,
    c.candidateName,
    c.jobTitle,
    c.department,
    c.phone,
    c.email,
    c.nationality || '—',
    statusMap[c.finalStatus] || c.finalStatus,
    c.evaluationScore !== undefined ? `${c.evaluationScore}%` : '—',
    c.highestStageNameAr,
    c.cvFileName || '—',
    c.evaluationNotes || '—',
    c.archivedAt.slice(0, 10),
  ]);

  const wsCands = XLSX.utils.aoa_to_sheet([candHeaders, ...candRows]);
  wsCands['!cols'] = candHeaders.map((h) => ({ wch: Math.max(16, h.length + 6) }));
  XLSX.utils.book_append_sheet(wb, wsCands, 'سجل المرشحين في البنك');

  return downloadThemedXlsxWorkbook(
    wb,
    `بنك_حفظ_المعاينات_والمرشحين_${new Date().toISOString().slice(0, 10)}_${companyNameAr.slice(0, 16)}.xlsx`,
    {
      uiTheme: 'monochrome',
      entityCode,
    }
  );
}

// ============================================================================
// 4. Persistent Recycle / Trash Bin Engine (`سلة المحذوفات` — hr_interview_trash_bin)
// ============================================================================

export async function loadInterviewTrashBin(
  companyId: string,
  workspaceScope: 'hr' | 'executive' = 'hr'
): Promise<InterviewTrashBinEntry[]> {
  const scopeKey = companyId || 'SAF';
  const rows = await realErpDataStore.getRecords<InterviewTrashBinEntry>(
    getTrashEntity(workspaceScope),
    [],
    scopeKey
  );
  return Array.isArray(rows)
    ? [...rows].sort((a, b) =>
        String(b.deletedAt || b.created_at || '').localeCompare(
          String(a.deletedAt || a.created_at || '')
        )
      )
    : [];
}

export async function pushToInterviewTrashBin(
  companyId: string,
  payload: Omit<InterviewTrashBinEntry, 'id' | 'company_id' | 'deletedAt' | 'created_at'>,
  workspaceScope: 'hr' | 'executive' = 'hr'
): Promise<InterviewTrashBinEntry> {
  const scopeKey = companyId || 'SAF';
  const nowIso = new Date().toISOString();
  const prefix = workspaceScope === 'executive' ? 'EXEC-TRASH' : 'HR-TRASH';
  const entry: InterviewTrashBinEntry = {
    ...payload,
    id: `${prefix}-${scopeKey}-${Date.now()}-${cryptoRandomInt(100, 999)}`,
    company_id: scopeKey,
    deletedAt: nowIso,
    created_at: nowIso,
  };
  await realErpDataStore.addRecord<InterviewTrashBinEntry>(getTrashEntity(workspaceScope), entry);
  return entry;
}

export async function removeTrashBinEntryPermanently(
  companyId: string,
  trashId: string,
  workspaceScope: 'hr' | 'executive' = 'hr'
): Promise<InterviewTrashBinEntry[]> {
  const scopeKey = companyId || 'SAF';
  await realErpDataStore.deleteRecord<InterviewTrashBinEntry>(
    getTrashEntity(workspaceScope),
    trashId,
    []
  );
  return loadInterviewTrashBin(scopeKey, workspaceScope);
}

export async function emptyInterviewTrashBin(
  companyId: string,
  workspaceScope: 'hr' | 'executive' = 'hr'
): Promise<void> {
  const scopeKey = companyId || 'SAF';
  const current = await loadInterviewTrashBin(scopeKey, workspaceScope);
  for (const item of current) {
    await realErpDataStore.deleteRecord<InterviewTrashBinEntry>(
      getTrashEntity(workspaceScope),
      item.id,
      []
    );
  }
}

export async function restoreBankEntryFromTrash(
  entry: ArchivedInterviewBankEntry,
  workspaceScope: 'hr' | 'executive' = 'hr'
): Promise<void> {
  await realErpDataStore.addRecord<ArchivedInterviewBankEntry>(getBankEntity(workspaceScope), entry);
}

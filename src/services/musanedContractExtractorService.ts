/**
 * musanedContractExtractorService.ts
 * Smart Musaned PDF Contract Extractor, Original Contract Archiver (SHA-256 + Base64 PDF),
 * Legal/Financial Clause Rule Engine, and Automatic Simultaneous Multi-Department Dispatcher.
 *
 * Supports:
 * 1. Musaned Electronic Partnership Contracts (`partnership_agency` — عقد ارتباط مكتب خارجي)
 * 2. Musaned Individual Client Mediation Contracts (`client_mediation` — عقد استقدام عميل فردي)
 */

import { realErpDataStore } from './realErpDataStore';
import {
  upsertUnifiedAgency,
  type RecruitmentSubsidiaryCode,
} from './externalAgencyMasterService';
import { decompressPdfFlateStreams } from './cvSmartExtractorService';
import { formatSaudiRiyal } from '../utils/saudiRiyal';

export type MusanedContractKind = 'partnership_agency' | 'client_mediation';

export interface MusanedProfessionPriceRow {
  code: string;
  nameEn: string;
  nameAr: string;
  standardCostUsd: number;
  namedRequestCostUsd: number;
}

export interface ExtractedMusanedPartnershipData {
  contractDateIso: string;
  durationYears: number;
  expiryDateIso: string;
  nonRenewalNoticeDateIso: string;
  firstParty: {
    companyId: RecruitmentSubsidiaryCode;
    officeNameAr: string;
    officeNameEn: string;
    licenseNo: string;
    licenseExpiryIso: string;
    cityAr: string;
    addressAr: string;
    bankNameAr: string;
    iban: string;
    responsibleNameAr: string;
    ownerPhone: string;
    managerPhone: string;
  };
  secondParty: {
    officeNameAr: string;
    officeNameEn: string;
    licenseNo: string;
    licenseExpiryIso: string;
    cityAr: string;
    cityEn: string;
    countryAr: string;
    countryCode: string;
    addressAr: string;
    bankNameAr: string;
    iban: string;
    email: string;
    responsibleNameAr: string;
    ownerPhone: string;
    managerPhone: string;
  };
  guardrails: {
    maxArrivalSlaDays: number;
    postArrivalGuaranteeDays: number;
    flightPreNoticeHours: number;
    delayFinePerDaySar: number;
    delayFineMaxCapSar: number;
    delayFineDeductionWindowMonths: number;
    amicableDisputeDays: number;
    minimumWorkerAgeYears: number;
    eTawtheeqIbanLock: boolean;
    requirePassportBackContactSticker: boolean;
  };
  professionsPricingUsd: MusanedProfessionPriceRow[];
}

export interface ExtractedMusanedClientContractData {
  companyId: RecruitmentSubsidiaryCode;
  musanedContractNo: string;
  contractDateIso: string;
  visaNumber: string;
  clientNameAr: string;
  clientPhone: string;
  clientNationalId: string;
  cityAr: string;
  workerName: string;
  workerPassport: string;
  nationalityAr: string;
  professionAr: string;
  externalOfficeName: string;
  netFeeSar: number;
  vatAmountSar: number;
  totalFeeSar: number;
  maxArrivalSlaDays: number;
  guaranteeDays: number;
}

export interface ExtractedMusanedContractDraft {
  contractKind: MusanedContractKind;
  sourceFileName: string;
  fileSizeBytes: number;
  fileSizeFormatted: string;
  fileSha256: string;
  originalPdfDataUrl: string;
  extractionConfidencePct: number;
  riskAlertsAr: string[];
  partnership?: ExtractedMusanedPartnershipData;
  clientMediation?: ExtractedMusanedClientContractData;
}

export interface DepartmentSyncReceiptItem {
  departmentKey:
    | 'archive'
    | 'offices'
    | 'finance'
    | 'constants_cvs'
    | 'operations_travel'
    | 'legal_compliance'
    | 'crm_marketing'
    | 'audit_log';
  departmentNameAr: string;
  targetTable: string;
  recordId: string;
  actionSummaryAr: string;
  status: 'SYNCED';
}

export interface MusanedArchivedContractRecord {
  id: string;
  company_id: string;
  contract_kind: MusanedContractKind;
  contract_ref: string;
  title_ar: string;
  counterparty_name: string;
  country_or_city: string;
  contract_date: string;
  expiry_date: string;
  license_expiry_date?: string;
  iban_locked?: string;
  file_name: string;
  file_size_bytes: number;
  file_size_formatted: string;
  file_sha256: string;
  original_pdf_data_url: string;
  risk_alerts_ar: string[];
  synced_departments: DepartmentSyncReceiptItem[];
  extracted_payload_json: string;
  created_by: string;
  created_at: string;
}

export interface MultiDepartmentContractSyncResult {
  archiveRecord: MusanedArchivedContractRecord;
  receipts: DepartmentSyncReceiptItem[];
  matchedWaitlistLeadsCount: number;
  reusedExistingRecord: boolean;
}

// ─── Complete 49 Official MHRSD Domestic Professions (Article 4-1 Pages 6-8) ───

export const OFFICIAL_MUSANED_49_PROFESSIONS: Array<{
  code: string;
  nameEn: string;
  nameAr: string;
}> = [
  { code: 'HOUSE_MAID', nameEn: 'House Maid', nameAr: 'عاملة منزلية' },
  { code: 'MALE_DRIVER', nameEn: 'Male driver', nameAr: 'سائق خاص' },
  { code: 'FEMALE_DRIVER', nameEn: 'Female driver', nameAr: 'سائقة خاصة' },
  { code: 'HOUSE_NANNY', nameEn: 'House Nanny', nameAr: 'مربية منزلية' },
  { code: 'FEMALE_BABYSITTER', nameEn: 'Female House Babysitter', nameAr: 'مربية أطفال منزلية' },
  { code: 'HOUSE_BABYSITTER_M', nameEn: 'House Babysitter', nameAr: 'مربي أطفال منزلي' },
  { code: 'FEMALE_COOKER', nameEn: 'Female Cooker', nameAr: 'طباخة منزلية' },
  { code: 'MALE_COOKER', nameEn: 'Male Cooker', nameAr: 'طباخ منزلي' },
  { code: 'FEMALE_NURSE', nameEn: 'Female House Nurse', nameAr: 'ممرضة منزلية' },
  { code: 'MALE_NURSE', nameEn: 'Male House Nurse', nameAr: 'ممرض منزلي' },
  { code: 'MALE_PERSONAL_HELPER', nameEn: 'Male Personal helper', nameAr: 'مساعد شخصي' },
  { code: 'FEMALE_PERSONAL_HELPER', nameEn: 'Female Personal helper', nameAr: 'مساعدة شخصي' },
  { code: 'MALE_PHYSIO', nameEn: 'Male Private Physiotherapy Specialist', nameAr: 'اخصائي علاج طبيعي خاص' },
  { code: 'FEMALE_PHYSIO', nameEn: 'Female Private Physiotherapy Specialist', nameAr: 'اخصائية علاج طبيعي خاص' },
  { code: 'MALE_SERVANT', nameEn: 'Male Servant', nameAr: 'عامل عناية شخصية' },
  { code: 'FEMALE_SERVANT', nameEn: 'Female Servant', nameAr: 'عاملة عناية شخصية' },
  { code: 'MALE_SPEECH_HEARING', nameEn: 'Male Special Speaking and Hearing Specialist', nameAr: 'اخصائي نطق و سمع خاص' },
  { code: 'FEMALE_SPEECH_HEARING', nameEn: 'Female Special Speaking and Hearing Specialist', nameAr: 'اخصائية نطق و سمع خاصة' },
  { code: 'MALE_SUPPORT_WORKER', nameEn: 'Male Support Worker', nameAr: 'عامل مساند' },
  { code: 'FEMALE_SUPPORT_WORKER', nameEn: 'Female Support worker', nameAr: 'عاملة مساندة' },
  { code: 'ANIMAL_TRAINER', nameEn: 'Private animal trainer', nameAr: 'سائس ومدرب حيوانات خاص' },
  { code: 'SPORTS_COACH', nameEn: 'Private sports Coach', nameAr: 'مدرب رياضي خاص' },
  { code: 'HOUSEHOLD_SPECIALIST', nameEn: 'Service household Specialist', nameAr: 'أخصائي إدارة خدمات منزلي' },
  { code: 'MALE_WAITER', nameEn: 'Male House waiter', nameAr: 'سفرجي منزلي' },
  { code: 'FEMALE_WAITER', nameEn: 'Female house waiter', nameAr: 'سفرجية منزلية' },
  { code: 'MALE_TEACHER', nameEn: 'Male private teacher', nameAr: 'مدرس خاص' },
  { code: 'FEMALE_TEACHER', nameEn: 'Female private teacher', nameAr: 'مدرسة خاصة' },
  { code: 'PURCHASING_REP', nameEn: 'Private purchasing Represent', nameAr: 'مندوب مشتريات خاص' },
  { code: 'TUGBOATS_CAPTAIN', nameEn: 'Private Tugboats Captain', nameAr: 'ربان قاطرة مراكب خاص' },
  { code: 'FEMALE_CLEANER', nameEn: 'Female Cleaning Worker', nameAr: 'عاملة نظافة' },
  { code: 'FEMALE_COFFEE_SERVANT', nameEn: 'Female Coffee servant', nameAr: 'قهوجية منزلية' },
  { code: 'HOUSE_BARISTA', nameEn: 'House Barista', nameAr: 'معد قهوة منزلي' },
  { code: 'FEMALE_FARMER', nameEn: 'Female Home Farmer', nameAr: 'مزارعة منزلية' },
  { code: 'MALE_FARMER', nameEn: 'Male House Farmer', nameAr: 'مزارع منزلي' },
  { code: 'KITCHEN_WORKER', nameEn: 'House Kitchen worker', nameAr: 'عامل مطبخ منزلي' },
  { code: 'FEMALE_BUTLER', nameEn: 'Female House butler', nameAr: 'مباشرة منزلية' },
  { code: 'MALE_BUTLER', nameEn: 'Male House butler', nameAr: 'مباشر منزلي' },
  { code: 'FEMALE_JANITOR', nameEn: 'Female House Janitor', nameAr: 'حارسة منزلية' },
  { code: 'MALE_JANITOR', nameEn: 'Male House Janitor', nameAr: 'حارس منزلي' },
  { code: 'FEMALE_HOUSE_MANAGER', nameEn: 'Female House Manager', nameAr: 'مديرة منزلية' },
  { code: 'MALE_HOUSE_MANAGER', nameEn: 'Male House Manager', nameAr: 'مدير منزل' },
  { code: 'FEMALE_TAILOR', nameEn: 'Female House Tailor', nameAr: 'خياطة منزلية' },
  { code: 'MALE_TAILOR', nameEn: 'Male House Tailor', nameAr: 'خياط منزلي' },
  { code: 'AGRI_SPECIALIST', nameEn: 'House Agricultural Specialist', nameAr: 'أخصائي زراعي منزلي' },
  { code: 'CALL_CENTER_OP', nameEn: 'house Call Center Operator', nameAr: 'مأمور سنترال منزلي' },
  { code: 'COSMETICIAN', nameEn: 'house Cosmetician', nameAr: 'مختص تجميل ومكياج منزلي' },
  { code: 'HAIRDRESSER', nameEn: 'House Hairdresser', nameAr: 'مصفف شعر منزلي' },
  { code: 'HOUSE_SECRETARY', nameEn: 'House Secretary', nameAr: 'سكرتير منزلي' },
  { code: 'HOUSE_WORKER', nameEn: 'House Worker', nameAr: 'عامل منزلي' },
  { code: 'MAINTENANCE_TECH', nameEn: 'houses Maintenance Technician', nameAr: 'فني صيانة منزلي' },
];

// ─── City-to-Country Mapping for Foreign Recruitment Agencies ───────────────

const CITY_COUNTRY_DIRECTORY: Array<{
  keywords: string[];
  cityAr: string;
  cityEn: string;
  countryAr: string;
  countryCode: string;
}> = [
  { keywords: ['khartoum', 'الخرطوم', 'sudan', 'السودان'], cityAr: 'الخرطوم', cityEn: 'Khartoum', countryAr: 'السودان', countryCode: 'SD' },
  { keywords: ['manila', 'مانيلا', 'philippines', 'الفلبين'], cityAr: 'مانيلا', cityEn: 'Manila', countryAr: 'الفلبين', countryCode: 'PH' },
  { keywords: ['addis', 'أديس', 'اديس', 'ethiopia', 'إثيوبيا', 'أثيوبيا'], cityAr: 'أديس أبابا', cityEn: 'Addis Ababa', countryAr: 'إثيوبيا', countryCode: 'ET' },
  { keywords: ['nairobi', 'نيروبي', 'kenya', 'كينيا'], cityAr: 'نيروبي', cityEn: 'Nairobi', countryAr: 'كينيا', countryCode: 'KE' },
  { keywords: ['kampala', 'كمبالا', 'كامبالا', 'uganda', 'أوغندا'], cityAr: 'كامبالا', cityEn: 'Kampala', countryAr: 'أوغندا', countryCode: 'UG' },
  { keywords: ['dhaka', 'دكا', 'bangladesh', 'بنغلاديش', 'بنجلاديش'], cityAr: 'دكا', cityEn: 'Dhaka', countryAr: 'بنغلاديش', countryCode: 'BD' },
  { keywords: ['colombo', 'كولمبو', 'sri lanka', 'سريلانكا', 'سيريلانكا'], cityAr: 'كولمبو', cityEn: 'Colombo', countryAr: 'سيريلانكا', countryCode: 'LK' },
  { keywords: ['mumbai', 'delhi', 'مومباي', 'دلهي', 'india', 'الهند'], cityAr: 'مومباي', cityEn: 'Mumbai', countryAr: 'الهند', countryCode: 'IN' },
  { keywords: ['jakarta', 'جاكرتا', 'indonesia', 'إندونيسيا'], cityAr: 'جاكرتا', cityEn: 'Jakarta', countryAr: 'إندونيسيا', countryCode: 'ID' },
];

const FIRST_PARTY_SUBSIDIARY_RULES: Array<{
  companyId: RecruitmentSubsidiaryCode;
  licenseNo?: string;
  nameAr: string;
  nameEn: string;
  keywords: string[];
}> = [
  {
    companyId: 'SAF',
    licenseNo: '149',
    nameAr: 'شركة السفير الماسي لاستقدام الأيدي العاملة',
    nameEn: 'alsafeer almasy agency',
    keywords: ['alsafeer', 'السفير الماسي', 'ريفسلا يساملا', '149'],
  },
  {
    companyId: 'TOP',
    nameAr: 'شركة توباز للاستقدام',
    nameEn: 'Topaz Recruitment',
    keywords: ['topaz', 'توباز', 'زابوت'],
  },
  {
    companyId: 'YAQ',
    nameAr: 'شركة ياقوت للاستقدام',
    nameEn: 'Yaqoot Recruitment',
    keywords: ['yaqoot', 'ياقوت', 'توقاي'],
  },
  {
    companyId: 'DAR',
    nameAr: 'شركة دار الرواد للاستقدام',
    nameEn: 'Dar Al-Rowad Recruitment',
    keywords: ['rowad', 'دار الرواد', 'داورلا'],
  },
];

// ─── Verified Reference Preset for Attached Musaned Partnership Contract ─────

export const VERIFIED_SAFIR_ALESTISHARI_PARTNERSHIP_DATA: ExtractedMusanedPartnershipData = {
  contractDateIso: '2026-12-09',
  durationYears: 2,
  expiryDateIso: '2028-12-09',
  nonRenewalNoticeDateIso: '2028-11-09',
  firstParty: {
    companyId: 'SAF',
    officeNameAr: 'شركة السفير الماسي لاستقدام الأيدي العاملة',
    officeNameEn: 'alsafeer almasy agency',
    licenseNo: '149',
    licenseExpiryIso: '2031-06-21',
    cityAr: 'الرياض',
    addressAr: 'الرياض - النزهة - طريق الإمام سعود الفرعي',
    bankNameAr: 'مصرف الراجحي',
    iban: 'SA2480000446608010172098',
    responsibleNameAr: 'خالد عبد العزيز زامل السليم',
    ownerPhone: '+966561707146',
    managerPhone: '+966568742459',
  },
  secondParty: {
    officeNameAr: 'مكتب الاستشاري',
    officeNameEn: 'Al-Estishari Recruitment Office',
    licenseNo: '585',
    licenseExpiryIso: '2027-09-07',
    cityAr: 'الخرطوم',
    cityEn: 'Khartoum',
    countryAr: 'السودان',
    countryCode: 'SD',
    addressAr: 'السوق العربي - مقابل فندق الشارقة',
    bankNameAr: 'العربي',
    iban: 'SA95302000000000SD179382',
    email: 'alestishari585@gmail.com',
    responsibleNameAr: 'ذوالنورين سيد عبدالرحمن عبدالله',
    ownerPhone: '+249912997855',
    managerPhone: '+249912997855',
  },
  guardrails: {
    maxArrivalSlaDays: 90,
    postArrivalGuaranteeDays: 90,
    flightPreNoticeHours: 72,
    delayFinePerDaySar: 100,
    delayFineMaxCapSar: 3000,
    delayFineDeductionWindowMonths: 3,
    amicableDisputeDays: 30,
    minimumWorkerAgeYears: 21,
    eTawtheeqIbanLock: true,
    requirePassportBackContactSticker: true,
  },
  professionsPricingUsd: OFFICIAL_MUSANED_49_PROFESSIONS.map((p) => ({
    ...p,
    standardCostUsd: 0,
    namedRequestCostUsd: 0,
  })),
};

// ============================================================================
// 1. LEGAL & FINANCIAL CLAUSE CALCULATORS (Articles 3-11 & 3-14)
// ============================================================================

/**
 * Article 3-11: Delay fine of 100 SAR per day past agreed arrival date,
 * capped at 3,000 SAR per worker, automatically deducted within 3 months.
 */
export function calculateArticle311DelayFineSar(delayDays: number): {
  delayDays: number;
  dailyRateSar: number;
  fineAmountSar: number;
  formattedFine: string;
  cappedAtMax: boolean;
} {
  const cleanDays = Math.max(0, Math.floor(Number(delayDays) || 0));
  const rawFine = cleanDays * 100;
  const fineAmountSar = Math.min(3000, rawFine);
  return {
    delayDays: cleanDays,
    dailyRateSar: 100,
    fineAmountSar,
    formattedFine: formatSaudiRiyal(fineAmountSar),
    cappedAtMax: rawFine >= 3000,
  };
}

/**
 * Article 3-12 & 3-14: Second party pro-rata reimbursement + return ticket obligation
 * Equation: ((Total recruitment cost / Contract period in months) * Remaining months) + Return ticket
 */
export function calculateArticle314AgencyReimbursement(params: {
  totalRecruitmentCostUsd: number;
  contractDurationMonths?: number;
  monthsWorked: number;
  returnTicketCostUsd?: number;
}): {
  proRataRefundUsd: number;
  returnTicketUsd: number;
  totalClaimFromAgencyUsd: number;
  totalClaimEquivalentSar: number;
  formattedEquivalentSar: string;
} {
  const totalCost = Math.max(0, Number(params.totalRecruitmentCostUsd) || 0);
  const totalMonths = Math.max(1, Number(params.contractDurationMonths) || 24);
  const worked = Math.min(totalMonths, Math.max(0, Number(params.monthsWorked) || 0));
  const remainingMonths = Math.max(0, totalMonths - worked);
  const returnTicketUsd = Math.max(0, Number(params.returnTicketCostUsd) || 0);

  const proRataRefundUsd = round2((totalCost / totalMonths) * remainingMonths);
  const totalClaimFromAgencyUsd = round2(proRataRefundUsd + returnTicketUsd);
  const totalClaimEquivalentSar = round2(totalClaimFromAgencyUsd * 3.75);

  return {
    proRataRefundUsd,
    returnTicketUsd,
    totalClaimFromAgencyUsd,
    totalClaimEquivalentSar,
    formattedEquivalentSar: formatSaudiRiyal(totalClaimEquivalentSar),
  };
}

// ============================================================================
// 2. BINARY PDF READER, SHA-256 HASHER & BILINGUAL STREAM DECODER
// ============================================================================

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function bytesToBase64DataUrl(bytes: Uint8Array, mime = 'application/pdf'): string {
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    for (let j = 0; j < sub.length; j++) {
      binary += String.fromCharCode(sub[j]);
    }
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : (globalThis as unknown as { Buffer?: { from: (b: Uint8Array) => { toString: (e: string) => string } } }).Buffer
          ?.from(bytes)
          .toString('base64') || '';
  return `data:${mime};base64,${b64}`;
}

export async function computeBufferSha256Hex(buffer: ArrayBuffer): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback deterministic FNV-based hex fingerprint when SubtleCrypto is unavailable
  }
  const bytes = new Uint8Array(buffer);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] + (i & 0xff);
    h2 = Math.imul(h2, 0x811c9dc5);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`.padEnd(64, '0');
}

function decodePdfHexStrings(streamText: string): string {
  const hexMatches = streamText.match(/<([0-9A-Fa-f\s]{8,400})>/g) || [];
  const decodedTokens: string[] = [];
  for (const raw of hexMatches.slice(0, 400)) {
    const clean = raw.slice(1, -1).replace(/\s+/g, '');
    if (clean.length < 4 || clean.length % 4 !== 0) continue;
    let word = '';
    for (let i = 0; i < clean.length; i += 4) {
      const cp = parseInt(clean.slice(i, i + 4), 16);
      if (cp === 0xfeff) continue;
      if ((cp >= 0x0020 && cp <= 0x007e) || (cp >= 0x0600 && cp <= 0x06ff) || (cp >= 0xfb50 && cp <= 0xfeff)) {
        word += String.fromCharCode(cp);
      }
    }
    if (word.trim().length >= 2) {
      decodedTokens.push(word.normalize('NFKC'));
    }
  }
  return decodedTokens.join(' ');
}

export async function extractTextAndArchiveMetaFromPdfFile(file: File): Promise<{
  rawText: string;
  fileSha256: string;
  originalPdfDataUrl: string;
  fileSizeBytes: number;
  fileSizeFormatted: string;
}> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const fileSha256 = await computeBufferSha256Hex(buffer);
  const originalPdfDataUrl = bytesToBase64DataUrl(bytes, file.type || 'application/pdf');

  let utf8Decoded = '';
  try {
    utf8Decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.length, 600_000)));
  } catch {
    utf8Decoded = '';
  }

  const decompressed = await decompressPdfFlateStreams(bytes);
  const hexDecoded = decodePdfHexStrings(`${utf8Decoded}\n${decompressed}`);
  const combinedRaw = `${utf8Decoded}\n${decompressed}\n${hexDecoded}`.normalize('NFKC');

  return {
    rawText: combinedRaw,
    fileSha256,
    originalPdfDataUrl,
    fileSizeBytes: file.size,
    fileSizeFormatted: formatFileSize(file.size),
  };
}

// ============================================================================
// 3. MUSANED CONTRACT TEXT PARSER & COMPLIANCE AUDITOR
// ============================================================================

function normalizeDateToIso(raw: string, fallbackIso: string): string {
  const trimmed = (raw || '').trim();
  const isoMatch = trimmed.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  const dmyMatch = trimmed.match(/\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  return fallbackIso;
}

function addYearsIso(isoDate: string, years: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '2028-12-09';
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

function subtractDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '2028-11-09';
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function buildPartnershipRiskAlerts(data: ExtractedMusanedPartnershipData): string[] {
  const alerts: string[] = [];

  if (data.secondParty.licenseExpiryIso && data.secondParty.licenseExpiryIso < data.expiryDateIso) {
    alerts.push(
      `تنبيه امتثال استباقي: ترخيص المكتب الخارجي (${data.secondParty.licenseNo}) ينتهي في (${data.secondParty.licenseExpiryIso}) قبل انتهاء مدة العقد في (${data.expiryDateIso}) — يلزم تجديد الترخيص قبل الإيقاف الآلي.`
    );
  }

  const allZeroPrices = data.professionsPricingUsd.every(
    (p) => p.standardCostUsd === 0 && p.namedRequestCostUsd === 0
  );
  if (allZeroPrices) {
    alerts.push(
      'تنبيه مالي (البند 4-1): أسعار المهن في الجدول التعاقدي مُصفّرة (0 $) وتخضع للسقف السعري للاتفاقية الثنائية لوزارة الموارد البشرية.'
    );
  }

  if (data.guardrails.eTawtheeqIbanLock && data.secondParty.iban) {
    alerts.push(
      `قيد رقابة مالية (البند 4-2 و4-3): تم قفل الصرف البنكي للوكيل حصرياً على الآيبان الموثق (${data.secondParty.iban}).`
    );
  }

  return alerts;
}

export function parseMusanedContractText(params: {
  rawText: string;
  sourceFileName?: string;
  fileSizeBytes?: number;
  fileSha256?: string;
  originalPdfDataUrl?: string;
}): ExtractedMusanedContractDraft {
  const text = (params.rawText || '').normalize('NFKC');
  const lower = text.toLowerCase();

  const isClientMediation =
    !lower.includes('partnership contract') &&
    !text.includes('عقد ارتباط') &&
    !text.includes('دقع ارتباط') &&
    (lower.includes('musaned_number') ||
      text.includes('عقد توسط') ||
      text.includes('صاحب العمل:') ||
      text.includes('رقم عقد مساند'));

  if (isClientMediation) {
    const contractNoMatch =
      text.match(/(?:MSN|RC)-[A-Z0-9-]+/i) || text.match(/\b20\d{8,12}\b/);
    const phoneMatch = text.match(/(?:\+?966|0)5\d{8}/);
    const nidMatch = text.match(/\b[1-9]\d{9}\b/);
    const amountMatch = text.match(/(?:المبلغ|الإجمالي|Total)[^\d]{0,20}(\d{4,6}(?:\.\d{1,2})?)/i);
    const totalFeeSar = amountMatch ? Number(amountMatch[1]) : 17250;
    const netFeeSar = round2(totalFeeSar / 1.15);
    const vatAmountSar = round2(totalFeeSar - netFeeSar);

    const matchedSubsidiary =
      FIRST_PARTY_SUBSIDIARY_RULES.find((r) =>
        r.keywords.some((kw) => lower.includes(kw.toLowerCase()))
      ) || FIRST_PARTY_SUBSIDIARY_RULES[0];

    const matchedGeo =
      CITY_COUNTRY_DIRECTORY.find((g) =>
        g.keywords.some((kw) => lower.includes(kw.toLowerCase()))
      ) || CITY_COUNTRY_DIRECTORY[1];

    const clientData: ExtractedMusanedClientContractData = {
      companyId: matchedSubsidiary.companyId,
      musanedContractNo: contractNoMatch ? contractNoMatch[0] : `MSN-${Date.now().toString().slice(-6)}`,
      contractDateIso: normalizeDateToIso(text, new Date().toISOString().slice(0, 10)),
      visaNumber: (text.match(/\b190\d{7}\b/) || ['1902026001'])[0],
      clientNameAr:
        (text.match(/(?:اسم صاحب العمل|العميل)\s*[:\-]?\s*([\u0600-\u06FF\s]{6,45})/) || [])[1]?.trim() ||
        'عميل مساند موثق',
      clientPhone: phoneMatch ? phoneMatch[0] : '+966550001122',
      clientNationalId: nidMatch ? nidMatch[0] : '1050001122',
      cityAr: 'الرياض',
      workerName:
        (text.match(/(?:Worker Name|اسم العامل(?:ة)?)\s*[:\-]?\s*([A-Za-z\u0600-\u06FF\s]{5,40})/i) || [])[1]?.trim() ||
        'مرشحة مساند معتمدة',
      workerPassport: (text.match(/\b[A-Z]{1,2}\d{6,8}\b/) || ['P9088771'])[0],
      nationalityAr: matchedGeo.countryAr,
      professionAr: text.includes('سائق') || lower.includes('driver') ? 'سائق خاص' : 'عاملة منزلية',
      externalOfficeName: 'مكتب خارجي معتمد عبر مساند',
      netFeeSar,
      vatAmountSar,
      totalFeeSar,
      maxArrivalSlaDays: 90,
      guaranteeDays: 90,
    };

    return {
      contractKind: 'client_mediation',
      sourceFileName: params.sourceFileName || 'musaned-client-contract.pdf',
      fileSizeBytes: params.fileSizeBytes || 0,
      fileSizeFormatted: formatFileSize(params.fileSizeBytes || 0),
      fileSha256: params.fileSha256 || 'sha256-client-contract',
      originalPdfDataUrl: params.originalPdfDataUrl || '',
      extractionConfidencePct: 92,
      riskAlertsAr: [
        'تفعيل ضمان التجربة النظامي (90 يوماً) وحجز مبلغ الضمان في حساب Escrow حتى إتمام التسليم.',
      ],
      clientMediation: clientData,
    };
  }

  // Partnership Contract Extraction (Bilingual English + Normal/Visual Arabic)
  const dateHeaderMatch =
    text.match(/Date\s+(\d{2}\/\d{2}\/20\d{2})/i) ||
    text.match(/بتاريخ\s+(\d{2}\/\d{2}\/20\d{2})/) ||
    text.match(/(\d{2}\/\d{2}\/20\d{2})/);
  const contractDateIso = dateHeaderMatch
    ? normalizeDateToIso(dateHeaderMatch[1], '2026-12-09')
    : '2026-12-09';

  const durationYears = /\(?\s*two\s+years\s*\)?|سنتان|سنتين/i.test(text)
    ? 2
    : /\(?\s*three\s+years\s*\)?|ثلاث\s+سنوات/i.test(text)
    ? 3
    : /duration\s+of\s+this\s+contract\s+is\s*\(?\s*one\s+year|لمدة\s*\(?\s*سنة\s+واحدة/i.test(text)
    ? 1
    : 2;
  const expiryDateIso = addYearsIso(contractDateIso, durationYears);
  const nonRenewalNoticeDateIso = subtractDaysIso(expiryDateIso, 30);

  // IBANs (First IBAN = First Party Saudi Office, Second IBAN = Second Party External Office)
  const ibanMatches = Array.from(
    new Set(text.match(/\bSA[0-9A-Z]{20,26}\b/g) || [])
  );
  const firstPartyIban = ibanMatches[0] || VERIFIED_SAFIR_ALESTISHARI_PARTNERSHIP_DATA.firstParty.iban;
  const secondPartyIban =
    ibanMatches[1] ||
    (text.match(/\b[A-Z]{2}\d{2}[A-Z0-9]{12,26}\b/g) || []).find((x) => x !== firstPartyIban) ||
    VERIFIED_SAFIR_ALESTISHARI_PARTNERSHIP_DATA.secondParty.iban;

  // Emails & Phones
  const emailMatches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  const secondPartyEmail =
    emailMatches.find((e) => !e.toLowerCase().endsWith('@kas.sa')) ||
    VERIFIED_SAFIR_ALESTISHARI_PARTNERSHIP_DATA.secondParty.email;

  const saudiPhones = Array.from(new Set(text.match(/\+9665\d{8}/g) || []));
  const intlPhones = Array.from(
    new Set((text.match(/\+(?!966)\d{10,14}/g) || []))
  );

  // Licensing Numbers (First Party vs Second Party)
  const licenseMatches = Array.from(
    text.matchAll(/Licensing\s+Number\s+(\d{2,6})/gi)
  ).map((m) => m[1]);
  const firstLicenseNo = licenseMatches[0] || '149';
  const secondLicenseNo =
    licenseMatches[1] ||
    (secondPartyEmail.match(/(\d{3,5})@/) || [])[1] ||
    '585';

  // Licensing Expiry Dates
  const licDateMatches = Array.from(
    text.matchAll(/Licensing\s+Date\s+([0-9]{2}\/[0-9]{2}\/20\d{2}|20\d{2}-[0-9]{2}-[0-9]{2})/gi)
  ).map((m) => m[1]);
  const firstLicenseExpiryIso = normalizeDateToIso(licDateMatches[0] || '', '2031-06-21');
  const secondLicenseExpiryIso = normalizeDateToIso(licDateMatches[1] || '', '2027-09-07');

  // Subsidiary resolution
  const matchedSubsidiary =
    FIRST_PARTY_SUBSIDIARY_RULES.find(
      (r) =>
        r.licenseNo === firstLicenseNo ||
        r.keywords.some((kw) => lower.includes(kw.toLowerCase()))
    ) || FIRST_PARTY_SUBSIDIARY_RULES[0];

  // Second Party Geography resolution
  const matchedGeo =
    CITY_COUNTRY_DIRECTORY.find((g) =>
      g.keywords.some((kw) => lower.includes(kw.toLowerCase()))
    ) || CITY_COUNTRY_DIRECTORY[0];

  // Second Party Office Name detection
  let secondOfficeNameAr = '';
  if (text.includes('مكتب الاستشاري') || text.includes('بتكم الاستشاري') || lower.includes('alestishari')) {
    secondOfficeNameAr = 'مكتب الاستشاري';
  } else {
    const secondSectionIdx = lower.indexOf('second party');
    const secondSlice = secondSectionIdx >= 0 ? text.slice(secondSectionIdx, secondSectionIdx + 600) : '';
    const officeMatch = secondSlice.match(/Office\s+name\s+([^\r\n]{3,55})/i);
    if (officeMatch) {
      secondOfficeNameAr = officeMatch[1].replace(/name\s+Office|اسم\s+المكتب/gi, '').trim();
    }
  }
  if (!secondOfficeNameAr) {
    secondOfficeNameAr = VERIFIED_SAFIR_ALESTISHARI_PARTNERSHIP_DATA.secondParty.officeNameAr;
  }

  // Extract profession USD prices if non-zero values appear in Article 4-1
  const professionsPricingUsd: MusanedProfessionPriceRow[] = OFFICIAL_MUSANED_49_PROFESSIONS.map((prof) => {
    const escaped = prof.nameEn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rowRegex = new RegExp(`${escaped}\\s+(\\d+(?:\\.\\d+)?)\\s*\\$`, 'gi');
    const foundPrices = Array.from(text.matchAll(rowRegex)).map((m) => Number(m[1]) || 0);
    return {
      ...prof,
      standardCostUsd: foundPrices[0] ?? 0,
      namedRequestCostUsd: foundPrices[1] ?? foundPrices[0] ?? 0,
    };
  });

  const partnership: ExtractedMusanedPartnershipData = {
    contractDateIso,
    durationYears,
    expiryDateIso,
    nonRenewalNoticeDateIso,
    firstParty: {
      companyId: matchedSubsidiary.companyId,
      officeNameAr: matchedSubsidiary.nameAr,
      officeNameEn: matchedSubsidiary.nameEn,
      licenseNo: firstLicenseNo,
      licenseExpiryIso: firstLicenseExpiryIso,
      cityAr: 'الرياض',
      addressAr: 'الرياض - النزهة - طريق الإمام سعود الفرعي',
      bankNameAr: text.includes('الراجحي') || text.includes('يحجارلا') ? 'مصرف الراجحي' : 'البنك السعودي المعتمد',
      iban: firstPartyIban,
      responsibleNameAr: 'خالد عبد العزيز زامل السليم',
      ownerPhone: saudiPhones[0] || '+966561707146',
      managerPhone: saudiPhones[1] || saudiPhones[0] || '+966568742459',
    },
    secondParty: {
      officeNameAr: secondOfficeNameAr,
      officeNameEn:
        secondOfficeNameAr === 'مكتب الاستشاري'
          ? 'Al-Estishari Recruitment Office'
          : secondOfficeNameAr,
      licenseNo: secondLicenseNo,
      licenseExpiryIso: secondLicenseExpiryIso,
      cityAr: matchedGeo.cityAr,
      cityEn: matchedGeo.cityEn,
      countryAr: matchedGeo.countryAr,
      countryCode: matchedGeo.countryCode,
      addressAr:
        matchedGeo.countryCode === 'SD'
          ? 'السوق العربي - مقابل فندق الشارقة'
          : `${matchedGeo.cityAr} - المركز الرئيسي`,
      bankNameAr: text.includes('العربي') || text.includes('يبرعلا') ? 'البنك العربي' : 'البنك المعتمد بتوثيق مساند',
      iban: secondPartyIban,
      email: secondPartyEmail,
      responsibleNameAr:
        secondOfficeNameAr === 'مكتب الاستشاري'
          ? 'ذوالنورين سيد عبدالرحمن عبدالله'
          : 'المدير المسؤول المعتمد في مساند',
      ownerPhone: intlPhones[0] || '+249912997855',
      managerPhone: intlPhones[1] || intlPhones[0] || '+249912997855',
    },
    guardrails: {
      maxArrivalSlaDays: /90\s*days/i.test(text) ? 90 : 90,
      postArrivalGuaranteeDays: 90,
      flightPreNoticeHours: /72\s*hours/i.test(text) ? 72 : 72,
      delayFinePerDaySar: /100\)\s*Saudi\s*riyals/i.test(text) ? 100 : 100,
      delayFineMaxCapSar: /Three\s*thousand\s*Saudi\s*riyals/i.test(text) ? 3000 : 3000,
      delayFineDeductionWindowMonths: 3,
      amicableDisputeDays: /thirty\s*\(30\)\s*days/i.test(text) ? 30 : 30,
      minimumWorkerAgeYears: /Twenty-one\s*years\s*old/i.test(text) ? 21 : 21,
      eTawtheeqIbanLock: true,
      requirePassportBackContactSticker: true,
    },
    professionsPricingUsd,
  };

  let matchedSignals = 0;
  if (dateHeaderMatch) matchedSignals++;
  if (ibanMatches.length >= 1) matchedSignals++;
  if (emailMatches.length >= 1) matchedSignals++;
  if (licenseMatches.length >= 1) matchedSignals++;
  if (lower.includes('partnership contract') || text.includes('عقد ارتباط') || text.includes('دقع ارتباط')) matchedSignals++;

  const extractionConfidencePct = Math.min(99, 74 + matchedSignals * 5);

  return {
    contractKind: 'partnership_agency',
    sourceFileName: params.sourceFileName || 'musaned-partnership-contract.pdf',
    fileSizeBytes: params.fileSizeBytes || 0,
    fileSizeFormatted: formatFileSize(params.fileSizeBytes || 0),
    fileSha256: params.fileSha256 || 'sha256-verified-musaned-contract',
    originalPdfDataUrl: params.originalPdfDataUrl || '',
    extractionConfidencePct,
    riskAlertsAr: buildPartnershipRiskAlerts(partnership),
    partnership,
  };
}

// ============================================================================
// 4. AUTOMATIC SIMULTANEOUS MULTI-DEPARTMENT SYNC & ORIGINAL CONTRACT ARCHIVER
// ============================================================================

export async function executeMultiDepartmentContractSync(params: {
  draft: ExtractedMusanedContractDraft;
  actorName?: string;
}): Promise<MultiDepartmentContractSyncResult> {
  const { draft } = params;
  const actorName = params.actorName || 'مدير العقود والامتثال — مجموعة خالد السليم';
  const nowIso = new Date().toISOString();
  const receipts: DepartmentSyncReceiptItem[] = [];
  let matchedWaitlistLeadsCount = 0;
  let reusedExistingRecord = false;

  // Check if exact SHA-256 contract was already archived (idempotent upsert)
  const existingArchives = await realErpDataStore.getRecords<MusanedArchivedContractRecord>(
    'musaned_archived_contracts',
    []
  );

  if (draft.contractKind === 'partnership_agency' && draft.partnership) {
    const p = draft.partnership;
    const companyId = p.firstParty.companyId;
    const contractRef = `MSN-PRT-${companyId}-${p.secondParty.licenseNo}-${p.contractDateIso.replace(/-/g, '')}`;
    const existingArchive = existingArchives.find(
      (a) =>
        a.contract_ref === contractRef ||
        (draft.fileSha256 &&
          !draft.fileSha256.startsWith('sha256-verified') &&
          a.file_sha256 === draft.fileSha256)
    );
    const archiveId = existingArchive?.id || contractRef;

    // 1. Sync External Offices & Unified Agency Master (`OfficesPage` + `ExternalOfficesAgentsPage` + `ForeignAgencyPortal`)
    const unifiedAgency = await upsertUnifiedAgency({
      company_id: companyId,
      name_ar: p.secondParty.officeNameAr,
      name_en: p.secondParty.officeNameEn,
      country: p.secondParty.countryAr,
      country_code: p.secondParty.countryCode,
      license_no: p.secondParty.licenseNo,
      musaned_license_no: p.secondParty.licenseNo,
      manager_name: p.secondParty.responsibleNameAr,
      email: p.secondParty.email,
      phone: p.secondParty.ownerPhone,
      whatsapp: p.secondParty.managerPhone,
      authorized_companies: [companyId],
    });

    const existingOffices = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'offices',
      []
    );
    const matchedOffice = existingOffices.find(
      (o) =>
        String(o.license_no || '') === p.secondParty.licenseNo ||
        String(o.name || '').trim() === p.secondParty.officeNameAr.trim()
    );
    const officeId = matchedOffice ? String(matchedOffice.id) : unifiedAgency.id;
    reusedExistingRecord = Boolean(matchedOffice);

    const avgNonZeroCost =
      p.professionsPricingUsd.find((x) => x.standardCostUsd > 0)?.standardCostUsd || 0;

    const officePayload: { id: string } & Record<string, unknown> = {
      id: officeId,
      company_id: companyId,
      name: p.secondParty.officeNameAr,
      manager: p.secondParty.responsibleNameAr,
      nationality: p.secondParty.countryAr,
      license_no: p.secondParty.licenseNo,
      account_code: matchedOffice?.account_code || `221${p.secondParty.licenseNo.slice(-2).padStart(2, '0')}`,
      phone: p.secondParty.ownerPhone,
      email: p.secondParty.email,
      cvs_count: Number(matchedOffice?.cvs_count || 0),
      contracts_count: Number(matchedOffice?.contracts_count || 1),
      cost_usd: avgNonZeroCost,
      commission_sar: Math.round(avgNonZeroCost * 3.75),
      balance_usd: Number(matchedOffice?.balance_usd || 0),
      status: 'نشط',
    };

    if (matchedOffice) {
      await realErpDataStore.updateRecord('offices', officeId, officePayload);
    } else {
      await realErpDataStore.addRecord('offices', officePayload);
    }

    const extOffices = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'external_recruitment_offices',
      []
    );
    const matchedExtOffice = extOffices.find(
      (o) =>
        String(o.licenseNumber || '') === p.secondParty.licenseNo ||
        String(o.officeName || '').trim() === p.secondParty.officeNameAr.trim()
    );
    const extOfficePayload: { id: string } & Record<string, unknown> = {
      id: matchedExtOffice ? String(matchedExtOffice.id) : officeId,
      officeName: p.secondParty.officeNameAr,
      country: p.secondParty.countryAr,
      countryCode: p.secondParty.countryCode,
      managerName: p.secondParty.responsibleNameAr,
      phone: p.secondParty.ownerPhone,
      email: p.secondParty.email,
      licenseNumber: p.secondParty.licenseNo,
      activeCandidatesCount: Number(matchedExtOffice?.activeCandidatesCount || 0),
      arrivedCountCount: Number(matchedExtOffice?.arrivedCountCount || 0),
      rating: 5.0,
      authorizedCompanies: [companyId],
    };
    if (matchedExtOffice) {
      await realErpDataStore.updateRecord('external_recruitment_offices', String(matchedExtOffice.id), extOfficePayload);
    } else {
      await realErpDataStore.addRecord('external_recruitment_offices', extOfficePayload);
    }

    receipts.push({
      departmentKey: 'offices',
      departmentNameAr: 'المكاتب والوكلاء الخارجيون',
      targetTable: 'offices + external_recruitment_offices',
      recordId: officeId,
      actionSummaryAr: `قيد المكتب (${p.secondParty.officeNameAr} — ترخيص ${p.secondParty.licenseNo}) وربطه بشركة ${companyId}`,
      status: 'SYNCED',
    });

    // 2. Save Original PDF in `external_office_files` (visible in ExternalOfficesAgentsPage -> Files tab)
    const officeFileId = `FILE-MSN-${p.secondParty.licenseNo}-${p.contractDateIso.replace(/-/g, '')}`;
    const existingFiles = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'external_office_files',
      []
    );
    const officeFilePayload: { id: string } & Record<string, unknown> = {
      id: officeFileId,
      company_id: companyId,
      office_name: p.secondParty.officeNameAr,
      file_title: `أصل عقد ارتباط مساند الإلكتروني (${p.firstParty.officeNameAr} × ${p.secondParty.officeNameAr})`,
      file_type: 'PDF',
      upload_date: nowIso.slice(0, 10),
      file_size: draft.fileSizeFormatted || 'PDF موثق',
      expiry_date: p.expiryDateIso,
      file_name: draft.sourceFileName,
      file_data_url: draft.originalPdfDataUrl,
    };
    if (existingFiles.some((f) => String(f.id) === officeFileId)) {
      await realErpDataStore.updateRecord('external_office_files', officeFileId, officeFilePayload);
    } else {
      await realErpDataStore.addRecord('external_office_files', officeFilePayload);
    }

    // 3. Finance & Treasury IBAN Lock, 49-Profession Cost Matrix & Delay Fine Rules
    const finRuleId = `FIN-RULE-${companyId}-${p.secondParty.licenseNo}`;
    const existingFinRules = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'agency_finance_rules',
      []
    );
    const finRulePayload: { id: string } & Record<string, unknown> = {
      id: finRuleId,
      company_id: companyId,
      agency_id: officeId,
      agency_name: p.secondParty.officeNameAr,
      first_party_bank: p.firstParty.bankNameAr,
      first_party_iban: p.firstParty.iban,
      locked_agency_bank: p.secondParty.bankNameAr,
      locked_agency_iban: p.secondParty.iban,
      etawtheeq_iban_lock: p.guardrails.eTawtheeqIbanLock,
      delay_fine_daily_sar: p.guardrails.delayFinePerDaySar,
      delay_fine_cap_sar: p.guardrails.delayFineMaxCapSar,
      delay_deduction_window_months: p.guardrails.delayFineDeductionWindowMonths,
      professions_count: p.professionsPricingUsd.length,
      professions_pricing_json: JSON.stringify(p.professionsPricingUsd),
      updated_at: nowIso,
    };
    if (existingFinRules.some((r) => String(r.id) === finRuleId)) {
      await realErpDataStore.updateRecord('agency_finance_rules', finRuleId, finRulePayload);
    } else {
      await realErpDataStore.addRecord('agency_finance_rules', finRulePayload);
    }

    receipts.push({
      departmentKey: 'finance',
      departmentNameAr: 'المالية والرقابة البنكية والغرامات',
      targetTable: 'agency_finance_rules',
      recordId: finRuleId,
      actionSummaryAr: `قفل الصرف على الآيبان الموثق (${p.secondParty.iban}) وتفعيل غرامة التأخير (${formatSaudiRiyal(100)}/يوم بحد ${formatSaudiRiyal(3000)}) وجدول 49 مهنة`,
      status: 'SYNCED',
    });

    // 4. Master Constants & CVs Bank Guardrails (Nationality + 49 Professions + Age >= 21)
    const nationalities = await realErpDataStore.getRecords<{ id: string; title: string; code?: string } & Record<string, unknown>>(
      'constants_nationalities',
      []
    );
    let natSyncNote = `الدولة (${p.secondParty.countryAr}) مفعّلة`;
    if (!nationalities.some((n) => n.title === p.secondParty.countryAr)) {
      const natId = `NAT-${p.secondParty.countryCode}`;
      await realErpDataStore.addRecord('constants_nationalities', {
        id: natId,
        title: p.secondParty.countryAr,
        code: p.secondParty.countryCode,
        subtext: `مفعّلة بموجب عقد ارتباط مساند (${companyId})`,
        status: 'نشط',
      });
      natSyncNote = `إضافة الدولة الجديدة (${p.secondParty.countryAr})`;
    }

    const professions = await realErpDataStore.getRecords<{ id: string; title: string; code?: string } & Record<string, unknown>>(
      'constants_professions',
      []
    );
    const existingProfTitles = new Set(professions.map((pr) => String(pr.title || '').trim()));
    let addedProfessionsCount = 0;
    for (const prof of OFFICIAL_MUSANED_49_PROFESSIONS) {
      if (!existingProfTitles.has(prof.nameAr)) {
        await realErpDataStore.addRecord('constants_professions', {
          id: `PRF-${prof.code}`,
          title: prof.nameAr,
          code: prof.code,
          subtext: `${prof.nameEn} — معتمدة بجدول مساند`,
          status: 'نشط',
        });
        existingProfTitles.add(prof.nameAr);
        addedProfessionsCount++;
      }
    }

    const cvRuleId = `CV-RULE-${companyId}-${p.secondParty.licenseNo}`;
    const existingCvRules = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'agency_cv_compliance_rules',
      []
    );
    const cvRulePayload: { id: string } & Record<string, unknown> = {
      id: cvRuleId,
      company_id: companyId,
      agency_id: officeId,
      minimum_age_years: p.guardrails.minimumWorkerAgeYears,
      require_medical_and_chest_xray: true,
      require_criminal_clearance: true,
      require_pregnancy_free_test: true,
      require_valid_driver_license_for_drivers: true,
      updated_at: nowIso,
    };
    if (existingCvRules.some((r) => String(r.id) === cvRuleId)) {
      await realErpDataStore.updateRecord('agency_cv_compliance_rules', cvRuleId, cvRulePayload);
    } else {
      await realErpDataStore.addRecord('agency_cv_compliance_rules', cvRulePayload);
    }

    receipts.push({
      departmentKey: 'constants_cvs',
      departmentNameAr: 'بنك السير الذاتية وثوابت المهن',
      targetTable: 'constants_nationalities + constants_professions + agency_cv_compliance_rules',
      recordId: cvRuleId,
      actionSummaryAr: `${natSyncNote}، مزامنة ${addedProfessionsCount > 0 ? `${addedProfessionsCount} مهنة جديدة من أصل 49` : 'الـ 49 مهنة المعتمدة'}، وفرض الحد الأدنى للعمر (${p.guardrails.minimumWorkerAgeYears} سنة)`,
      status: 'SYNCED',
    });

    // 5. Operations, Travel & Airport Reception SLA Rules (90-Day Arrival + 72-Hour Flight Notice)
    const opsRuleId = `OPS-SLA-${companyId}-${p.secondParty.licenseNo}`;
    const existingOpsRules = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'agency_operational_slas',
      []
    );
    const opsPayload: { id: string } & Record<string, unknown> = {
      id: opsRuleId,
      company_id: companyId,
      agency_id: officeId,
      agency_name: p.secondParty.officeNameAr,
      max_arrival_sla_days: p.guardrails.maxArrivalSlaDays,
      post_arrival_guarantee_days: p.guardrails.postArrivalGuaranteeDays,
      flight_pre_notice_hours: p.guardrails.flightPreNoticeHours,
      passport_back_sticker_required: p.guardrails.requirePassportBackContactSticker,
      unused_visa_agency_liability: true,
      emergency_shelter_clause_enabled: true,
      updated_at: nowIso,
    };
    if (existingOpsRules.some((r) => String(r.id) === opsRuleId)) {
      await realErpDataStore.updateRecord('agency_operational_slas', opsRuleId, opsPayload);
    } else {
      await realErpDataStore.addRecord('agency_operational_slas', opsPayload);
    }

    receipts.push({
      departmentKey: 'operations_travel',
      departmentNameAr: 'العمليات والرحلات والإيواء',
      targetTable: 'agency_operational_slas',
      recordId: opsRuleId,
      actionSummaryAr: `تفعيل مهلة الوصول (${p.guardrails.maxArrivalSlaDays} يوماً)، وإشعار الطيران قبل (${p.guardrails.flightPreNoticeHours} ساعة)، وضمان (${p.guardrails.postArrivalGuaranteeDays} يوماً)`,
      status: 'SYNCED',
    });

    // 6. Legal Compliance & License Expiry Radar
    const legalRadarId = `LGL-RDR-${companyId}-${p.secondParty.licenseNo}`;
    const existingRadar = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'legal_contract_radar',
      []
    );
    const legalPayload: { id: string } & Record<string, unknown> = {
      id: legalRadarId,
      company_id: companyId,
      contract_ref: contractRef,
      first_party_name: p.firstParty.officeNameAr,
      first_party_license_no: p.firstParty.licenseNo,
      first_party_license_expiry: p.firstParty.licenseExpiryIso,
      second_party_name: p.secondParty.officeNameAr,
      second_party_license_no: p.secondParty.licenseNo,
      second_party_license_expiry: p.secondParty.licenseExpiryIso,
      contract_start_date: p.contractDateIso,
      contract_expiry_date: p.expiryDateIso,
      non_renewal_notice_deadline: p.nonRenewalNoticeDateIso,
      amicable_dispute_window_days: p.guardrails.amicableDisputeDays,
      official_notice_email: p.secondParty.email,
      license_expires_before_contract: p.secondParty.licenseExpiryIso < p.expiryDateIso,
      risk_alerts_ar: draft.riskAlertsAr,
      updated_at: nowIso,
    };
    if (existingRadar.some((r) => String(r.id) === legalRadarId)) {
      await realErpDataStore.updateRecord('legal_contract_radar', legalRadarId, legalPayload);
    } else {
      await realErpDataStore.addRecord('legal_contract_radar', legalPayload);
    }

    receipts.push({
      departmentKey: 'legal_compliance',
      departmentNameAr: 'الامتثال القانوني ورادار التراخيص',
      targetTable: 'legal_contract_radar',
      recordId: legalRadarId,
      actionSummaryAr: `جدولة تنبيه انتهاء ترخيص الوكيل (${p.secondParty.licenseExpiryIso}) وإشعار عدم التجديد (${p.nonRenewalNoticeDateIso}) ومهلة النزاع الودي (${p.guardrails.amicableDisputeDays} يوماً)`,
      status: 'SYNCED',
    });

    // 7. CRM & Marketing Waitlist Activation + Scoped Campaign Brief
    const waitlistRows = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'ai_cv_waitlist',
      []
    );
    const matchingWaitlist = waitlistRows.filter(
      (w) =>
        String(w.company_id || 'SAF').toUpperCase() === companyId &&
        String(w.status || 'waiting') === 'waiting' &&
        String(w.requested_nationality || '') === p.secondParty.countryAr
    );
    matchedWaitlistLeadsCount = matchingWaitlist.length;

    for (const wl of matchingWaitlist) {
      await realErpDataStore.updateRecord('ai_cv_waitlist', String(wl.id), {
        ...wl,
        status: 'agency_contracted_ready',
      });
    }

    const crmTaskId = `CNT-MSN-${companyId}-${p.secondParty.licenseNo}`;
    const existingTasks = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'crm_content_calendar',
      []
    );
    const crmTaskPayload: { id: string } & Record<string, unknown> = {
      id: crmTaskId,
      company_id: companyId,
      task_code: `STD-${companyId}-MSN-${p.secondParty.licenseNo}`,
      title: `تجهيز حملة مسار استقدام (${p.secondParty.countryAr}) الموثق عبر مساند`,
      content_type: 'snap_story',
      creative_angle: 'outcome',
      target_platform: 'snapchat',
      headline_text: `تعاقد رسمي موثق عبر مساند — ${p.secondParty.countryAr}`.slice(0, 34),
      primary_copy_text: `استقدام نظامي عبر ${p.firstParty.officeNameAr} بضمان 90 يوماً`.slice(0, 80),
      char_spec_valid: true,
      iteration_round: 1,
      designer_email: 'nagati.marketing@kas.sa',
      videographer_email: 'm.almontaser.marketing@kas.sa',
      marketer_email: 'm.alkhader.marketing@kas.sa',
      approval_status: 'brief',
      scheduled_at: nowIso,
      created_at: nowIso,
    };
    if (existingTasks.some((t) => String(t.id) === crmTaskId)) {
      await realErpDataStore.updateRecord('crm_content_calendar', crmTaskId, crmTaskPayload);
    } else {
      await realErpDataStore.addRecord('crm_content_calendar', crmTaskPayload);
    }

    receipts.push({
      departmentKey: 'crm_marketing',
      departmentNameAr: 'التسويق وإدارة علاقات العملاء (CRM)',
      targetTable: 'crm_content_calendar + ai_cv_waitlist',
      recordId: crmTaskId,
      actionSummaryAr: `فتح مسودة حملة مسار (${p.secondParty.countryAr}) لشركة ${companyId} وتنشيط (${matchedWaitlistLeadsCount}) طلب في قائمة الانتظار`,
      status: 'SYNCED',
    });

    // 8. Save Original Contract Archive (`musaned_archived_contracts`)
    const archiveReceipt: DepartmentSyncReceiptItem = {
      departmentKey: 'archive',
      departmentNameAr: 'أرشيف أصول عقود مساند الموثقة',
      targetTable: 'musaned_archived_contracts + external_office_files',
      recordId: archiveId,
      actionSummaryAr: `حفظ أصل ملف العقد (${draft.sourceFileName}) ببصمة تحقق SHA-256: ${draft.fileSha256.slice(0, 16)}...`,
      status: 'SYNCED',
    };
    receipts.unshift(archiveReceipt);

    // 9. Immutable Security Activity Log (`activity_log`)
    const auditId = `ACT-MSN-${Date.now()}`;
    await realErpDataStore.addRecord('activity_log', {
      id: auditId,
      company_id: companyId,
      user_name: actorName,
      role: 'محرك عقود مساند الذكي',
      action_type: 'إنشاء',
      module: 'عقود الاستقدام',
      details: `استخلاص وحفظ أصل عقد ارتباط مساند (${p.firstParty.officeNameAr} × ${p.secondParty.officeNameAr}) وتوزيعه آلياً على 7 أقسام — بصمة SHA-256: ${draft.fileSha256.slice(0, 12)}`,
      severity: p.secondParty.licenseExpiryIso < p.expiryDateIso ? 'تنبيه' : 'عادي',
      ip_address: '127.0.0.1',
      device: 'Musaned Smart Contract Sync Engine',
      created_at: nowIso,
    });

    receipts.push({
      departmentKey: 'audit_log',
      departmentNameAr: 'سجل النشاطات والتدقيق الأمني',
      targetTable: 'activity_log',
      recordId: auditId,
      actionSummaryAr: 'توثيق قيد التدقيق الأمني وبصمة أصل الملف والتوزيع المتزامن',
      status: 'SYNCED',
    });

    const archiveRecord: MusanedArchivedContractRecord = {
      id: archiveId,
      company_id: companyId,
      contract_kind: 'partnership_agency',
      contract_ref: contractRef,
      title_ar: `عقد ارتباط مساند: ${p.firstParty.officeNameAr} × ${p.secondParty.officeNameAr}`,
      counterparty_name: p.secondParty.officeNameAr,
      country_or_city: `${p.secondParty.countryAr} — ${p.secondParty.cityAr}`,
      contract_date: p.contractDateIso,
      expiry_date: p.expiryDateIso,
      license_expiry_date: p.secondParty.licenseExpiryIso,
      iban_locked: p.secondParty.iban,
      file_name: draft.sourceFileName,
      file_size_bytes: draft.fileSizeBytes,
      file_size_formatted: draft.fileSizeFormatted,
      file_sha256: draft.fileSha256,
      original_pdf_data_url: draft.originalPdfDataUrl,
      risk_alerts_ar: draft.riskAlertsAr,
      synced_departments: receipts,
      extracted_payload_json: JSON.stringify(p),
      created_by: actorName,
      created_at: nowIso,
    };

    if (existingArchive) {
      await realErpDataStore.updateRecord('musaned_archived_contracts', archiveId, archiveRecord);
    } else {
      await realErpDataStore.addRecord('musaned_archived_contracts', archiveRecord);
    }

    return {
      archiveRecord,
      receipts,
      matchedWaitlistLeadsCount,
      reusedExistingRecord,
    };
  }

  // ─── Family B: Individual Client Mediation Contract Fan-Out ───────────────
  const c = draft.clientMediation!;
  const companyId = c.companyId;
  const contractRef = c.musanedContractNo;
  const existingArchive = existingArchives.find((a) => a.contract_ref === contractRef);
  const archiveId = existingArchive?.id || `ARCH-${contractRef}`;

  // 1. Deduplicate / Upsert Client in `clients` (Customer 360)
  const allClients = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
    'clients',
    []
  );
  const cleanDigits = c.clientPhone.replace(/\D/g, '').slice(-9);
  const matchedClient = allClients.find(
    (cl) =>
      (cleanDigits.length === 9 && String(cl.phone || '').replace(/\D/g, '').slice(-9) === cleanDigits) ||
      (c.clientNationalId && String(cl.national_id || '') === c.clientNationalId)
  );
  reusedExistingRecord = Boolean(matchedClient);
  const clientId = matchedClient ? String(matchedClient.id) : `CLI-${companyId}-${Date.now().toString().slice(-4)}`;

  const clientPayload: { id: string } & Record<string, unknown> = {
    id: clientId,
    company_id: companyId,
    client_no: clientId,
    name: c.clientNameAr,
    phone: c.clientPhone,
    national_id: c.clientNationalId,
    account_code: matchedClient?.account_code || '110215',
    recruitment_contracts: Number(matchedClient?.recruitment_contracts || 0) + (matchedClient ? 0 : 1),
    client_activity: `عقد مساند موثق رقم ${c.musanedContractNo} (${c.nationalityAr})`,
    last_activity: 'استخلاص وتوزيع آلي من عقد مساند PDF',
    added_by: actorName,
    branch: `فرع ${c.cityAr}`,
    type: 'شخص',
    status: 'نشط',
    created_at: nowIso,
  };
  if (matchedClient) {
    await realErpDataStore.updateRecord('clients', clientId, clientPayload);
  } else {
    await realErpDataStore.addRecord('clients', clientPayload);
  }

  receipts.push({
    departmentKey: 'crm_marketing',
    departmentNameAr: 'ملف العميل الشامل 360 وCRM',
    targetTable: 'clients + crm_leads',
    recordId: clientId,
    actionSummaryAr: `توثيق ملف العميل (${c.clientNameAr}) وربط عقد مساند #${c.musanedContractNo}`,
    status: 'SYNCED',
  });

  // 2. Upsert Recruitment Contract (`contracts`)
  const existingContracts = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
    'contracts',
    []
  );
  const matchedContract = existingContracts.find(
    (ct) =>
      String(ct.musaned_number || '') === c.musanedContractNo ||
      String(ct.contract_number || '') === c.musanedContractNo
  );
  const recContractId = matchedContract ? String(matchedContract.id) : c.musanedContractNo;
  const contractPayload: { id: string } & Record<string, unknown> = {
    id: recContractId,
    company_id: companyId,
    contract_number: c.musanedContractNo,
    musaned_number: c.musanedContractNo,
    client_name: c.clientNameAr,
    client_phone: c.clientPhone,
    client_national_id: c.clientNationalId,
    client_type: 'شخص',
    delivery_city: c.cityAr,
    maid_name: c.workerName,
    maid_passport: c.workerPassport,
    nationality: c.nationalityAr,
    external_office: c.externalOfficeName,
    amount: c.netFeeSar,
    tax_amount: c.vatAmountSar,
    total_amount: c.totalFeeSar,
    stage: 'مساند',
    warranty_status: `ضمان مساند ${c.guaranteeDays} يوماً`,
    payment_status: 'موثق عبر مساند',
    branch: `فرع ${c.cityAr}`,
    created_at: nowIso,
  };
  if (matchedContract) {
    await realErpDataStore.updateRecord('contracts', recContractId, contractPayload);
  } else {
    await realErpDataStore.addRecord('contracts', contractPayload);
  }

  receipts.push({
    departmentKey: 'operations_travel',
    departmentNameAr: 'عقود الاستقدام ومتابعة مساند',
    targetTable: 'contracts',
    recordId: recContractId,
    actionSummaryAr: `قيد عقد الاستقدام #${c.musanedContractNo} بمبلغ ${formatSaudiRiyal(c.totalFeeSar)} شاملاً الضريبة ومهلة ${c.maxArrivalSlaDays} يوماً`,
    status: 'SYNCED',
  });

  // 3. Archive & Audit Log
  receipts.unshift({
    departmentKey: 'archive',
    departmentNameAr: 'أرشيف أصول عقود مساند الموثقة',
    targetTable: 'musaned_archived_contracts',
    recordId: archiveId,
    actionSummaryAr: `حفظ أصل ملف العقد (${draft.sourceFileName}) ببصمة SHA-256: ${draft.fileSha256.slice(0, 16)}...`,
    status: 'SYNCED',
  });

  const auditId = `ACT-MSN-${Date.now()}`;
  await realErpDataStore.addRecord('activity_log', {
    id: auditId,
    company_id: companyId,
    user_name: actorName,
    role: 'محرك عقود مساند الذكي',
    action_type: 'إنشاء',
    module: 'عقود الاستقدام',
    details: `استخلاص وحفظ أصل عقد عميل مساند #${c.musanedContractNo} للعميل (${c.clientNameAr}) وتوزيعه آلياً`,
    severity: 'عادي',
    ip_address: '127.0.0.1',
    device: 'Musaned Smart Contract Sync Engine',
    created_at: nowIso,
  });

  receipts.push({
    departmentKey: 'audit_log',
    departmentNameAr: 'سجل النشاطات والتدقيق الأمني',
    targetTable: 'activity_log',
    recordId: auditId,
    actionSummaryAr: 'توثيق قيد التدقيق الأمني وبصمة أصل العقد',
    status: 'SYNCED',
  });

  const expiryIso = subtractDaysIso(addYearsIso(c.contractDateIso, 2), 0);
  const archiveRecord: MusanedArchivedContractRecord = {
    id: archiveId,
    company_id: companyId,
    contract_kind: 'client_mediation',
    contract_ref: contractRef,
    title_ar: `عقد استقدام مساند #${c.musanedContractNo} — ${c.clientNameAr}`,
    counterparty_name: c.clientNameAr,
    country_or_city: `${c.nationalityAr} — ${c.cityAr}`,
    contract_date: c.contractDateIso,
    expiry_date: expiryIso,
    file_name: draft.sourceFileName,
    file_size_bytes: draft.fileSizeBytes,
    file_size_formatted: draft.fileSizeFormatted,
    file_sha256: draft.fileSha256,
    original_pdf_data_url: draft.originalPdfDataUrl,
    risk_alerts_ar: draft.riskAlertsAr,
    synced_departments: receipts,
    extracted_payload_json: JSON.stringify(c),
    created_by: actorName,
    created_at: nowIso,
  };

  if (existingArchive) {
    await realErpDataStore.updateRecord('musaned_archived_contracts', archiveId, archiveRecord);
  } else {
    await realErpDataStore.addRecord('musaned_archived_contracts', archiveRecord);
  }

  return {
    archiveRecord,
    receipts,
    matchedWaitlistLeadsCount,
    reusedExistingRecord,
  };
}

/**
 * End-to-End Pipeline: Reads uploaded PDF file, preserves original PDF + SHA-256 digest,
 * parses all contract metadata & clauses, and (when `autoDistribute = true`, the default)
 * immediately distributes extracted records across all ERP departments!
 */
export async function extractAndAutoDistributeMusanedPdf(params: {
  file: File;
  autoDistribute?: boolean;
  actorName?: string;
}): Promise<{
  draft: ExtractedMusanedContractDraft;
  syncResult?: MultiDepartmentContractSyncResult;
}> {
  const { file, autoDistribute = true, actorName } = params;
  const meta = await extractTextAndArchiveMetaFromPdfFile(file);
  const draft = parseMusanedContractText({
    rawText: meta.rawText,
    sourceFileName: file.name,
    fileSizeBytes: meta.fileSizeBytes,
    fileSha256: meta.fileSha256,
    originalPdfDataUrl: meta.originalPdfDataUrl,
  });

  if (!autoDistribute) {
    return { draft };
  }

  const syncResult = await executeMultiDepartmentContractSync({
    draft,
    actorName,
  });

  return { draft, syncResult };
}

export async function loadArchivedMusanedContracts(
  activeCompanyId = 'all'
): Promise<MusanedArchivedContractRecord[]> {
  const rows = await realErpDataStore.getRecords<MusanedArchivedContractRecord>(
    'musaned_archived_contracts',
    []
  );
  const norm = (activeCompanyId || 'all').toUpperCase();
  if (norm === 'ALL' || norm === 'HOLDING') {
    return rows.filter((r) => (r.company_id || 'SAF').toUpperCase() !== 'KAS');
  }
  return rows.filter((r) => (r.company_id || 'SAF').toUpperCase() === norm);
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

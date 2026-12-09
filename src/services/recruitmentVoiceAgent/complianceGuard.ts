import {
  maskIban,
  maskNationalId,
  maskPassport,
  maskPhone,
} from '../../utils/pdplMasking';
import { normalizeAr, toAsciiDigits } from './arabicNormalize';

export const DISCLOSURE_AR =
  'هلا بك، معك المساعد الذكي لقسم الاستقدام، ونفيدك بأن المكالمة مسجلة لضمان الجودة وفق نظام حماية البيانات الشخصية.';

export const MAX_OUTBOUND_ATTEMPTS = 2;

export interface OutboundWindowVerdict {
  allowed: boolean;
  riyadhDayOfWeek: number;
  riyadhHour: number;
  reasonAr: string;
}

/**
 * Evaluates Saudi CST (هيئة الاتصالات والفضاء والتقنية) telemarketing outbound hours:
 * - Timezone: Asia/Riyadh (UTC+3 fixed, no DST)
 * - Allowed days: Saturday (6) through Thursday (4); Friday (5) is strictly blocked
 * - Allowed hours: 09:00 through 20:59 Riyadh time
 */
export function evaluateOutboundWindow(now: Date | number = new Date()): OutboundWindowVerdict {
  const utcMs = typeof now === 'number' ? now : now.getTime();
  // Shift UTC timestamp by +3 hours so UTC getters represent exact Asia/Riyadh wall-clock
  const riyadhDate = new Date(utcMs + 3 * 3600 * 1000);
  const riyadhDayOfWeek = riyadhDate.getUTCDay(); // 0=Sun ... 5=Fri, 6=Sat
  const riyadhHour = riyadhDate.getUTCHours();

  if (riyadhDayOfWeek === 5) {
    return {
      allowed: false,
      riyadhDayOfWeek,
      riyadhHour,
      reasonAr: 'الاتصال التسويقي الصادر موقوف يوم الجمعة التزاماً بضوابط هيئة الاتصالات (CST).',
    };
  }

  if (riyadhHour < 9 || riyadhHour >= 21) {
    return {
      allowed: false,
      riyadhDayOfWeek,
      riyadhHour,
      reasonAr:
        'الاتصال الصادر مسموح فقط بين 09:00 صباحاً و09:00 مساءً بتوقيت الرياض التزاماً بضوابط هيئة الاتصالات.',
    };
  }

  return {
    allowed: true,
    riyadhDayOfWeek,
    riyadhHour,
    reasonAr: 'ضمن نافذة الاتصال النظامية المعتمدة (السبت–الخميس 09:00 ص – 09:00 م).',
  };
}

const OPT_OUT_PHRASES = [
  'لا تتصلون',
  'لا تتصل',
  'لاتتصلون',
  'لاتتصل',
  'غير مهتم',
  'مو مهتم',
  'ماني مهتم',
  'امسحوا رقمي',
  'امسح رقمي',
  'شيلوا رقمي',
  'احذفوا رقمي',
  'الغاء الاشتراك',
  'عدم الازعاج',
  'لا تزعجوني',
  'stop',
  'unsubscribe',
  'do not call',
];

/**
 * Detects immediate caller opt-out / Do-Not-Call intent in Arabic or English.
 */
export function detectOptOutIntent(text: string | null | undefined): boolean {
  const norm = normalizeAr(text);
  if (!norm) return false;
  return OPT_OUT_PHRASES.some((phrase) => {
    const p = normalizeAr(phrase);
    if (p === 'stop') {
      return /\bstop\b/.test(norm);
    }
    return norm.includes(p);
  });
}

export function isDncBlocked(phoneHash: string, dncHashes: Set<string>): boolean {
  if (!phoneHash) return false;
  return dncHashes.has(phoneHash);
}

/**
 * Scrubs sensitive PII from transcripts and logs per Saudi PDPL:
 * - Saudi 24-char IBAN (`SA...`)
 * - Saudi 10-digit National ID / Iqama (`[12]xxxxxxxxx`)
 * - Passport numbers (`[A-Z]{1,2}\d{6,8}`)
 * - Saudi mobile numbers (`+9665...`, `009665...`, `9665...`, `05...`)
 */
export function sanitizeForLog(text: string | null | undefined): string {
  if (!text) return '';
  let out = toAsciiDigits(String(text));

  // 1. Saudi IBAN
  out = out.replace(/\bSA\d{22}\b/gi, (m) => maskIban(m.toUpperCase()));

  // 2. Saudi Phone Numbers (+9665..., 009665..., 9665..., 05...)
  out = out.replace(
    /(?:\+966|00966|966)[\s-]?0?5\d(?:[\s-]?\d){7}\b|\b05\d(?:[\s-]?\d){7}\b/g,
    (m) => maskPhone(m.replace(/[\s-]/g, ''))
  );

  // 3. Saudi 10-digit National ID / Iqama
  out = out.replace(/\b[12]\d{9}\b/g, (m) => maskNationalId(m));

  // 4. Passport Numbers (1-2 letters followed by 6-8 digits, excluding CV- codes)
  out = out.replace(/\b(?!CV)[A-Z]{1,2}\d{6,8}\b/gi, (m) => maskPassport(m.toUpperCase()));

  return out;
}

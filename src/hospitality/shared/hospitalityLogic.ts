/**
 * Pure, framework-free logic shared by the hospitality tablet app and the ERP admin page.
 * Kept side-effect free so it can be unit tested directly.
 */
import type {
  HospClientMenuConfig,
  HospDevice,
  HospDeviceRole,
  HospLocationKind,
  HospOpeningHours,
  HospPromoSlide,
  HospStationKind,
  HospStationOpenMode,
  HospWeekday,
} from '../../types/hospitality';

export const HOSP_PUBLIC_ORIGIN = 'https://cafe.kas-erp.com';
export const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PAIRING_CODE_LENGTH = 12;
export const CLAIM_CODE_LENGTH = 6;
export const CLAIM_QR_PREFIX = 'KAS-HOSP-IPAD:';
/** A device is considered online when it pinged within this window. */
export const DEVICE_ONLINE_WINDOW_MS = 90_000;

export function normalizePairingCode(raw: string | null | undefined): string {
  return (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidPairingCode(raw: string | null | undefined): boolean {
  const code = normalizePairingCode(raw);
  if (code.length !== PAIRING_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!PAIRING_CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
}

/** "ABCD-EFGH-JKMN" for display and manual typing. */
export function formatPairingCode(raw: string): string {
  const code = normalizePairingCode(raw);
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}

export function buildPairingUrl(code: string, origin: string = HOSP_PUBLIC_ORIGIN): string {
  return `${origin.replace(/\/+$/, '')}/?pair=${normalizePairingCode(code)}`;
}

/** Reads a pairing code from "?pair=" or "#pair=" in a URL. */
export function extractPairingCodeFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const fromQuery = parsed.searchParams.get('pair');
    const fromHash = new URLSearchParams(parsed.hash.replace(/^#/, '')).get('pair');
    const code = normalizePairingCode(fromQuery || fromHash);
    return isValidPairingCode(code) ? code : null;
  } catch {
    return null;
  }
}

/** Extracts a valid 12-char pairing code from a URL, embedded link, or raw typed/pasted code. */
export function extractPairingCodeFromInput(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  const fromUrl = extractPairingCodeFromUrl(trimmed);
  if (fromUrl) return fromUrl;
  const urlMatch = /https?:\/\/[^\s]+/i.exec(trimmed);
  if (urlMatch) {
    const embedded = extractPairingCodeFromUrl(urlMatch[0]);
    if (embedded) return embedded;
  }
  const pairParamMatch = /[?#&]pair=([A-Za-z0-9-]+)/i.exec(trimmed);
  if (pairParamMatch) {
    const paramCode = normalizePairingCode(pairParamMatch[1]);
    if (isValidPairingCode(paramCode)) return paramCode;
  }
  const norm = normalizePairingCode(trimmed);
  return isValidPairingCode(norm) ? norm : null;
}

export function normalizeClaimCode(raw: string | null | undefined): string {
  return (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidClaimCode(raw: string | null | undefined): boolean {
  const code = normalizeClaimCode(raw);
  if (code.length !== CLAIM_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!PAIRING_CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
}

/** "ABC-DEF" for iPad self-claim display and admin manual entry. */
export function formatClaimCode(raw: string): string {
  const code = normalizeClaimCode(raw).slice(0, CLAIM_CODE_LENGTH);
  return code.match(/.{1,3}/g)?.join('-') ?? code;
}

export function buildClaimQrPayload(code: string): string {
  return `${CLAIM_QR_PREFIX}${normalizeClaimCode(code)}`;
}

/** Extracts a 6-char iPad self-claim code from a QR payload, URL, or raw code. */
export function extractClaimCode(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.toUpperCase().startsWith(CLAIM_QR_PREFIX)) {
    const payloadCode = normalizeClaimCode(trimmed.slice(CLAIM_QR_PREFIX.length));
    return isValidClaimCode(payloadCode) ? payloadCode : null;
  }
  try {
    const parsed = new URL(trimmed);
    const fromQuery = parsed.searchParams.get('hosp_claim') || parsed.searchParams.get('claim');
    const fromHash =
      new URLSearchParams(parsed.hash.replace(/^#/, '')).get('hosp_claim') ||
      new URLSearchParams(parsed.hash.replace(/^#/, '')).get('claim');
    const code = normalizeClaimCode(fromQuery || fromHash);
    if (isValidClaimCode(code)) return code;
  } catch {
    // Fall through to raw code check
  }
  const norm = normalizeClaimCode(trimmed);
  return isValidClaimCode(norm) ? norm : null;
}

export type HospDeviceStatus = 'revoked' | 'unpaired' | 'online' | 'offline';

export function getDeviceStatus(
  device: Pick<HospDevice, 'revoked_at' | 'paired_at' | 'last_seen_at'>,
  now: number = Date.now()
): HospDeviceStatus {
  if (device.revoked_at) return 'revoked';
  if (!device.paired_at) return 'unpaired';
  if (!device.last_seen_at) return 'offline';
  const seen = Date.parse(device.last_seen_at);
  if (Number.isNaN(seen)) return 'offline';
  return now - seen <= DEVICE_ONLINE_WINDOW_MS ? 'online' : 'offline';
}

export function validateDeviceDraft(draft: {
  name: string;
  role: HospDeviceRole;
  location_id?: string | null;
  station_id?: string | null;
}): string | null {
  if (!draft.name.trim()) return 'اسم الجهاز مطلوب';
  if (draft.role === 'location' && !draft.location_id) return 'اختر المكان المرتبط بالجهاز';
  if (draft.role === 'station' && !draft.station_id) return 'اختر القسم (البار أو المطبخ)';
  return null;
}

/** Normalizes the device payload so it always satisfies the DB role CHECK constraint. */
export function toDeviceInsert(draft: {
  company_id: string;
  name: string;
  role: HospDeviceRole;
  location_id?: string | null;
  station_id?: string | null;
}) {
  return {
    company_id: draft.company_id,
    name: draft.name.trim(),
    role: draft.role,
    location_id: draft.role === 'location' ? draft.location_id ?? null : null,
    station_id: draft.role === 'station' ? draft.station_id ?? null : null,
  };
}

const WEEKDAYS: HospWeekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function zonedParts(date: Date, timeZone: string): { weekday: HospWeekday; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  const weekday = get('weekday').slice(0, 3).toLowerCase() as HospWeekday;
  const minutes = Number(get('hour')) * 60 + Number(get('minute'));
  return { weekday: WEEKDAYS.includes(weekday) ? weekday : 'sun', minutes };
}

function toMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

export function getStationOpenMode(hours: HospOpeningHours | null | undefined): HospStationOpenMode {
  if (!hours) return 'schedule';
  if (hours._mode === 'force_open' || hours._mode === 'force_closed') return hours._mode;
  return 'schedule';
}

export function extractCleanSchedule(
  hours: HospOpeningHours | null | undefined
): Partial<Record<HospWeekday, Array<[string, string]>>> {
  const source = hours?._saved_hours ?? hours ?? {};
  const clean: Partial<Record<HospWeekday, Array<[string, string]>>> = {};
  for (const d of WEEKDAYS) {
    clean[d] = Array.isArray(source[d]) ? source[d] : [];
  }
  return clean;
}

/**
 * Builds an updated `opening_hours` JSONB object that works immediately with
 * both client `isStationOpen` and Postgres `hosp_is_station_open_at` while
 * preserving the station's underlying weekly schedule in `_saved_hours`.
 */
export function buildStationHoursWithMode(
  currentHours: HospOpeningHours | null | undefined,
  action: 'force_open' | 'open_today' | 'force_closed' | 'schedule' | 'open_24_7',
  timeZone = 'Asia/Riyadh',
  now: Date = new Date()
): HospOpeningHours {
  if (action === 'open_24_7') {
    const allOpen: HospOpeningHours = {};
    for (const d of WEEKDAYS) allOpen[d] = [['00:00', '24:00']];
    return allOpen;
  }

  const baseSchedule = extractCleanSchedule(currentHours);

  if (action === 'schedule') {
    return { ...baseSchedule };
  }

  if (action === 'open_today') {
    const { weekday } = zonedParts(now, timeZone);
    return {
      ...baseSchedule,
      [weekday]: [['00:00', '24:00']],
    };
  }

  if (action === 'force_open') {
    const forced: HospOpeningHours = {
      _mode: 'force_open',
      _saved_hours: baseSchedule,
    };
    for (const d of WEEKDAYS) forced[d] = [['00:00', '24:00']];
    return forced;
  }

  // force_closed
  const closed: HospOpeningHours = {
    _mode: 'force_closed',
    _saved_hours: baseSchedule,
  };
  for (const d of WEEKDAYS) closed[d] = [];
  return closed;
}

export function isStationOpen(
  hours: HospOpeningHours | null | undefined,
  at: Date = new Date(),
  timeZone = 'Asia/Riyadh'
): boolean {
  if (!hours) return false;
  if (hours._mode === 'force_open') return true;
  if (hours._mode === 'force_closed') return false;
  const { weekday, minutes } = zonedParts(at, timeZone);
  const ranges = hours[weekday] ?? [];
  return ranges.some(([open, close]) => {
    const o = toMinutes(open);
    const c = toMinutes(close);
    if (o === null || c === null) return false;
    // Overnight range (e.g. 20:00 - 02:00) is treated as open after `open` on this day.
    return c > o ? minutes >= o && minutes < c : minutes >= o || minutes < c;
  });
}

/**
 * Finds the next timestamp (rounded to 15-minute intervals within the next 7 days,
 * at least 20 minutes from `fromDate`) where ALL specified stations are open.
 */
export function findNextCommonOpenSlot(
  stations: Array<{ id: string; opening_hours: HospOpeningHours }>,
  requiredStationIds: string[],
  timeZone = 'Asia/Riyadh',
  fromDate: Date = new Date()
): { date: Date; hhmm: string; isTomorrowOrLater: boolean } | null {
  const relevant =
    requiredStationIds.length > 0
      ? stations.filter(s => requiredStationIds.includes(s.id))
      : stations;
  const stepMs = 15 * 60_000;
  const startMs = Math.ceil((fromDate.getTime() + 20 * 60_000) / stepMs) * stepMs;
  const startDay = zonedParts(fromDate, timeZone).weekday;

  // Scan up to 7 days in 15-minute steps (672 steps max — < 1ms)
  for (let i = 0; i < 672; i++) {
    const candidate = new Date(startMs + i * stepMs);
    if (relevant.length === 0 || relevant.every(s => isStationOpen(s.opening_hours, candidate, timeZone))) {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(candidate);
      const hh = parts.find(p => p.type === 'hour')?.value ?? '09';
      const mm = parts.find(p => p.type === 'minute')?.value ?? '00';
      const candDay = (parts.find(p => p.type === 'weekday')?.value ?? '').slice(0, 3).toLowerCase();
      return {
        date: candidate,
        hhmm: `${hh.padStart(2, '0')}:${mm.padStart(2, '0')}`,
        isTomorrowOrLater: candDay !== startDay || i * 15 > 24 * 60,
      };
    }
  }
  return null;
}

export function validateOpeningHours(hours: HospOpeningHours): string | null {
  for (const day of WEEKDAYS) {
    for (const range of hours[day] ?? []) {
      if (toMinutes(range[0]) === null || toMinutes(range[1]) === null) {
        return `صيغة الوقت غير صحيحة في يوم ${WEEKDAY_LABELS_AR[day]} (استخدم HH:MM)`;
      }
    }
  }
  return null;
}

/** "08:00-12:00, 13:00-17:00" -> [["08:00","12:00"],["13:00","17:00"]]. Empty text = closed. */
export function parseHoursText(text: string): Array<[string, string]> | null {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const ranges: Array<[string, string]> = [];
  for (const part of trimmed.split(/[,،]/)) {
    const m = /^\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s*$/.exec(part);
    if (!m) return null;
    const pad = (v: string) => v.padStart(5, '0');
    if (toMinutes(m[1]) === null || toMinutes(m[2]) === null) return null;
    ranges.push([pad(m[1]), pad(m[2])]);
  }
  return ranges;
}

export function hoursToText(ranges: Array<[string, string]> | undefined): string {
  return (ranges ?? []).map(([o, c]) => `${o}-${c}`).join(', ');
}

/** Splits a free-text list of emails, lowercases, validates and de-duplicates. */
export function parseEmailList(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(/[\s,;،]+/)
        .map(e => e.trim().toLowerCase())
        .filter(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
    )
  );
}

export type HospErrorKind =
  | 'revoked'
  | 'pairing_invalid'
  | 'limit'
  | 'forbidden'
  | 'session_expired'
  | 'disabled'
  | 'station_closed'
  | 'item_unavailable'
  | 'invalid_modifiers'
  | 'order_limit'
  | 'session_limit'
  | 'rate_limit'
  | 'open_orders'
  | 'network'
  | 'unknown';

export function classifyHospError(error: unknown): HospErrorKind {
  const msg = (error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error ?? ''))
    .toLowerCase();
  if (msg.includes('revoked or unknown') || msg.includes('invalid device token')) return 'revoked';
  if (msg.includes('pairing code') || msg.includes('claim code') || msg.includes('device revoked')) return 'pairing_invalid';
  if (msg.includes('device limit')) return 'limit';
  if (
    msg.includes('invalid_or_expired_jwt') ||
    msg.includes('unauthorized_kas_session') ||
    msg.includes('jwt expired') ||
    msg.includes('cloud_session_reauth_required')
  ) {
    return 'session_expired';
  }
  if (msg.includes('not allowed') || msg.includes('row-level security') || msg.includes('permission denied') || msg.includes('only group administrators')) return 'forbidden';
  if (msg.includes('disabled')) return 'disabled';
  if (msg.includes('station closed') || msg.includes('station archived')) return 'station_closed';
  if (msg.includes('item unavailable') || msg.includes('menu item not found')) return 'item_unavailable';
  if (msg.includes('invalid modifiers')) return 'invalid_modifiers';
  if (msg.includes('max_items_per_order') || msg.includes('invalid item quantity')) return 'order_limit';
  if (msg.includes('session item limit') || msg.includes('session limit') || msg.includes('max_items_per_session')) return 'session_limit';
  if (msg.includes('hourly order rate limit') || msg.includes('rate limit')) return 'rate_limit';
  if (msg.includes('open orders') || msg.includes('foreign key')) return 'open_orders';
  if (msg.includes('failed to fetch') || msg.includes('network') || msg.includes('timeout')) return 'network';
  return 'unknown';
}

export const HOSP_ERROR_MESSAGES_AR: Record<HospErrorKind, string> = {
  revoked: 'تم إلغاء هذا الجهاز. اطلب رمز ربط جديدا من مسؤول الضيافة.',
  pairing_invalid: 'رمز الربط غير صحيح أو انتهت صلاحيته أو استُخدم من قبل.',
  limit: 'تم الوصول إلى الحد الأقصى لعدد الأجهزة لهذه الشركة.',
  forbidden: 'لا تملك صلاحية إدارة الضيافة لهذه الشركة.',
  session_expired:
    'انتهت صلاحية الجلسة السحابية (بسبب تحديث كلمات المرور للمرحلة الأولى أو انتهاء وقت الجلسة). يرجى تفعيل الجلسة السحابية بكلمة المرور الجديدة أو إعادة تسجيل الدخول.',
  disabled: 'خدمة الضيافة متوقفة لهذه الشركة.',
  station_closed: 'القسم المسؤول مغلق في هذا التوقيت. اختر جدولة الطلب لوقت عمل القسم أو افتح القسم من شاشة الإدارة/البار.',
  item_unavailable: 'أحد الأصناف المختارة أصبح غير متوفر حاليا. يرجى تحديث القائمة أو استبداله.',
  invalid_modifiers: 'يرجى استكمال خيارات التخصيص المطلوبة للصنف قبل إرسال الطلب.',
  order_limit: 'تجاوز الطلب الحد الأقصى لعدد الأصناف المسموح في الطلب الواحد.',
  session_limit: 'تم الوصول إلى الحد الأقصى لأصناف الضيافة المسموحة في هذه الجلسة.',
  rate_limit: 'تم الوصول إلى الحد الأقصى لعدد الطلبات في الساعة لهذا المكتب.',
  open_orders: 'لا يمكن الحذف لوجود طلبات أو بيانات مرتبطة. استخدم الأرشفة بدلا من الحذف.',
  network: 'تعذر الاتصال بالخادم. تحقق من الإنترنت.',
  unknown: 'حدث خطأ غير متوقع.',
};

export function hospErrorMessage(error: unknown): string {
  const kind = classifyHospError(error);
  if (kind !== 'unknown') return HOSP_ERROR_MESSAGES_AR[kind];
  const raw = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? '');
  if (/^hosp:\s*/i.test(raw) && /[\u0600-\u06FF]/.test(raw)) {
    return raw.replace(/^hosp:\s*/i, '').trim();
  }
  return raw ? `${HOSP_ERROR_MESSAGES_AR.unknown} (${raw})` : HOSP_ERROR_MESSAGES_AR.unknown;
}

/** Auto-suggests an uppercase ASCII company code (2-12 chars) from an English or Arabic company name. */
export function suggestHospitalityCompanyCode(nameEn?: string | null, nameAr?: string | null): string {
  const cleanEn = (nameEn ?? '').trim();
  if (cleanEn) {
    const stop = new Set(['AL', 'EL', 'THE', 'AND', 'OF', 'FOR', 'CO', 'COMPANY', 'GROUP', 'HOLDING', 'LTD', 'LLC']);
    const words = cleanEn
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 0 && !stop.has(w));
    if (words.length >= 2) {
      const initials = words.map(w => w[0]).join('').slice(0, 6);
      if (initials.length >= 3) return initials;
      return (words[0].slice(0, 3) + words[1].slice(0, 2)).slice(0, 6);
    }
    if (words.length === 1) {
      return words[0].slice(0, 6);
    }
  }
  const arMap: Record<string, string> = {
    ا: 'A', أ: 'A', إ: 'A', آ: 'A', ب: 'B', ت: 'T', ث: 'T', ج: 'J', ح: 'H', خ: 'K',
    د: 'D', ذ: 'Z', ر: 'R', ز: 'Z', س: 'S', ش: 'S', ص: 'S', ض: 'D', ط: 'T', ظ: 'Z',
    ع: 'A', غ: 'G', ف: 'F', ق: 'Q', ك: 'K', ل: 'L', م: 'M', ن: 'N', ه: 'H', و: 'W', ي: 'Y', ى: 'A',
  };
  const arStop = new Set(['شركة', 'شركه', 'مؤسسة', 'موسسه', 'مجموعة', 'مجموعه', 'فرع', 'قسم', 'وكالة', 'وكاله']);
  const arWords = (nameAr ?? '')
    .trim()
    .split(/\s+/)
    .map(w => w.replace(/^ال/, ''))
    .filter(w => w.length > 0 && !arStop.has(w));
  if (arWords.length >= 2) {
    const code = arWords
      .map(w => arMap[w[0]] || '')
      .join('')
      .slice(0, 6);
    if (code.length >= 2) return code.length === 2 ? `${code}C` : code;
  }
  if (arWords.length === 1) {
    const letters = Array.from(arWords[0])
      .map(ch => arMap[ch] || '')
      .join('')
      .slice(0, 4);
    if (letters.length >= 2) return letters;
  }
  return '';
}

export const WEEKDAY_ORDER = WEEKDAYS;

export const WEEKDAY_LABELS_AR: Record<HospWeekday, string> = {
  sun: 'الأحد',
  mon: 'الاثنين',
  tue: 'الثلاثاء',
  wed: 'الأربعاء',
  thu: 'الخميس',
  fri: 'الجمعة',
  sat: 'السبت',
};

export const LOCATION_KIND_LABELS_AR: Record<HospLocationKind, string> = {
  office: 'مكتب',
  meeting_room: 'قاعة اجتماعات',
  reception: 'استقبال',
  other: 'أخرى',
};

export const STATION_KIND_LABELS_AR: Record<HospStationKind, string> = {
  bar: 'كوفي بار',
  kitchen: 'مطبخ',
  other: 'أخرى',
};

export const DEVICE_ROLE_LABELS_AR: Record<HospDeviceRole, string> = {
  location: 'تابلت مكان (للزوار)',
  station: 'تابلت قسم (بار / مطبخ)',
  delivery: 'تابلت توصيل',
};

export const DEVICE_STATUS_LABELS_AR: Record<HospDeviceStatus, string> = {
  online: 'متصل',
  offline: 'غير متصل',
  unpaired: 'بانتظار الربط',
  revoked: 'ملغى',
};

/* ---------------- Menu Reordering & Supervisor Client Category Visibility ---------------- */

export const HOSP_CLIENT_MENU_CONFIG_SLIDE_ID = '__hosp_client_menu_config__';

export function normalizeHospNameKey(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function createDefaultClientMenuConfig(): HospClientMenuConfig {
  return {
    hidden_category_names_ar: [],
    hidden_category_ids: [],
    show_all_tab: true,
    default_category_name_ar: null,
    location_allowed_categories: {},
  };
}

export function stripInternalPromoConfigSlides(
  promoSlides: HospPromoSlide[] | null | undefined
): HospPromoSlide[] {
  return (promoSlides ?? []).filter(s => s && s.id !== HOSP_CLIENT_MENU_CONFIG_SLIDE_ID);
}

export function extractClientMenuConfig(
  promoSlides: HospPromoSlide[] | null | undefined
): HospClientMenuConfig {
  const defaults = createDefaultClientMenuConfig();
  const sentinel = (promoSlides ?? []).find(s => s && s.id === HOSP_CLIENT_MENU_CONFIG_SLIDE_ID);
  const raw = sentinel?.client_menu_config;
  if (!raw || typeof raw !== 'object') return defaults;

  const hiddenNames = Array.isArray(raw.hidden_category_names_ar)
    ? Array.from(
        new Set(
          raw.hidden_category_names_ar
            .filter((v): v is string => typeof v === 'string')
            .map(v => normalizeHospNameKey(v))
            .filter(Boolean)
        )
      )
    : [];

  const hiddenIds = Array.isArray(raw.hidden_category_ids)
    ? Array.from(new Set(raw.hidden_category_ids.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)))
    : [];

  const locMap: Record<string, string[]> = {};
  if (raw.location_allowed_categories && typeof raw.location_allowed_categories === 'object') {
    for (const [locId, catIds] of Object.entries(raw.location_allowed_categories)) {
      if (locId && Array.isArray(catIds)) {
        const cleanIds = Array.from(new Set(catIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)));
        if (cleanIds.length > 0) {
          locMap[locId] = cleanIds;
        }
      }
    }
  }

  return {
    hidden_category_names_ar: hiddenNames,
    hidden_category_ids: hiddenIds,
    show_all_tab: raw.show_all_tab !== false,
    default_category_name_ar:
      typeof raw.default_category_name_ar === 'string' && raw.default_category_name_ar.trim()
        ? raw.default_category_name_ar.trim()
        : null,
    location_allowed_categories: locMap,
  };
}

export function mergeClientMenuConfigIntoPromoSlides(
  promoSlides: HospPromoSlide[] | null | undefined,
  patch: Partial<HospClientMenuConfig>
): HospPromoSlide[] {
  const existing = extractClientMenuConfig(promoSlides);
  const cleanSlides = stripInternalPromoConfigSlides(promoSlides);
  const merged: HospClientMenuConfig = {
    hidden_category_names_ar: Array.from(
      new Set((patch.hidden_category_names_ar ?? existing.hidden_category_names_ar).map(normalizeHospNameKey).filter(Boolean))
    ),
    hidden_category_ids: Array.from(
      new Set((patch.hidden_category_ids ?? existing.hidden_category_ids).filter(Boolean))
    ),
    show_all_tab: patch.show_all_tab !== undefined ? Boolean(patch.show_all_tab) : existing.show_all_tab,
    default_category_name_ar:
      patch.default_category_name_ar !== undefined
        ? patch.default_category_name_ar?.trim() || null
        : existing.default_category_name_ar,
    location_allowed_categories:
      patch.location_allowed_categories !== undefined
        ? patch.location_allowed_categories
        : existing.location_allowed_categories,
  };

  const isDefaultConfig =
    merged.hidden_category_names_ar.length === 0 &&
    merged.hidden_category_ids.length === 0 &&
    merged.show_all_tab === true &&
    merged.default_category_name_ar === null &&
    Object.keys(merged.location_allowed_categories).length === 0;

  if (isDefaultConfig) {
    return cleanSlides;
  }

  const sentinelSlide: HospPromoSlide = {
    id: HOSP_CLIENT_MENU_CONFIG_SLIDE_ID,
    badge_ar: '',
    title_ar: '',
    placement: 'menu',
    is_active: false,
    client_menu_config: merged,
  };

  return [...cleanSlides, sentinelSlide];
}

export function isCategoryVisibleToClient(
  category: { id: string; name_ar: string },
  config: HospClientMenuConfig,
  locationId?: string | null
): boolean {
  const nameKey = normalizeHospNameKey(category.name_ar);
  if (config.hidden_category_ids.includes(category.id)) return false;
  if (nameKey && config.hidden_category_names_ar.includes(nameKey)) return false;
  if (locationId) {
    const allowedForLoc = config.location_allowed_categories[locationId];
    if (Array.isArray(allowedForLoc) && allowedForLoc.length > 0) {
      return allowedForLoc.includes(category.id);
    }
  }
  return true;
}

export function filterAndSortClientCategories<
  T extends { id: string; name_ar: string; sort_order: number }
>(categories: T[], config: HospClientMenuConfig, locationId?: string | null): T[] {
  return [...(categories ?? [])]
    .filter(cat => isCategoryVisibleToClient(cat, config, locationId))
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name_ar.localeCompare(b.name_ar, 'ar'));
}

export function filterAndSortClientItems<
  T extends { id: string; category_id: string; name_ar: string; sort_order?: number }
>(
  items: T[],
  visibleCategories: Set<string> | ReadonlyArray<{ id: string; sort_order?: number }>
): T[] {
  const categoryRank = new Map<string, number>();
  if (visibleCategories instanceof Set) {
    for (const id of visibleCategories) {
      categoryRank.set(id, 0);
    }
  } else {
    visibleCategories.forEach((cat, idx) => {
      categoryRank.set(cat.id, idx);
    });
  }

  return [...(items ?? [])]
    .filter(it => categoryRank.has(it.category_id))
    .sort(
      (a, b) =>
        (categoryRank.get(a.category_id) ?? 0) - (categoryRank.get(b.category_id) ?? 0) ||
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        a.name_ar.localeCompare(b.name_ar, 'ar')
    );
}

export function resolveInitialClientCategoryId(
  visibleCategories: Array<{ id: string; name_ar: string }>,
  config: HospClientMenuConfig
): string {
  if (config.default_category_name_ar) {
    const targetKey = normalizeHospNameKey(config.default_category_name_ar);
    const matched = visibleCategories.find(c => normalizeHospNameKey(c.name_ar) === targetKey);
    if (matched) return matched.id;
  }
  if (config.show_all_tab) return 'ALL';
  return visibleCategories[0]?.id ?? 'ALL';
}

/**
 * Moves an item within an ordered array ('up', 'down', or to an explicit target index)
 * and normalizes `sort_order` sequentially (0, 1, 2, ...).
 */
export function moveOrderableItem<T extends { id: string; sort_order: number }>(
  list: T[],
  targetId: string,
  target: 'up' | 'down' | number
): T[] {
  const fromIdx = list.findIndex(item => item.id === targetId);
  if (fromIdx < 0) return list.map((item, idx) => ({ ...item, sort_order: idx }));

  let toIdx: number;
  if (target === 'up') {
    toIdx = Math.max(0, fromIdx - 1);
  } else if (target === 'down') {
    toIdx = Math.min(list.length - 1, fromIdx + 1);
  } else {
    toIdx = Math.max(0, Math.min(list.length - 1, Math.trunc(target)));
  }

  const copy = [...list];
  if (fromIdx !== toIdx) {
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
  }
  return copy.map((item, idx) => ({ ...item, sort_order: idx }));
}

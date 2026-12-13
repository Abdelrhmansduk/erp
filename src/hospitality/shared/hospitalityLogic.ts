/**
 * Pure, framework-free logic shared by the hospitality tablet app and the ERP admin page.
 * Kept side-effect free so it can be unit tested directly.
 */
import type {
  HospDevice,
  HospDeviceRole,
  HospLocationKind,
  HospOpeningHours,
  HospStationKind,
  HospStationOpenMode,
  HospWeekday,
} from '../../types/hospitality';

export const HOSP_PUBLIC_ORIGIN = 'https://cafe.kas-erp.com';
export const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PAIRING_CODE_LENGTH = 12;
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
  if (msg.includes('pairing code') || msg.includes('device revoked')) return 'pairing_invalid';
  if (msg.includes('device limit')) return 'limit';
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
  return raw ? `${HOSP_ERROR_MESSAGES_AR.unknown} (${raw})` : HOSP_ERROR_MESSAGES_AR.unknown;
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

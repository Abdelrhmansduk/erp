/**
 * Unified Hospitality Detailed Date, Time, Hijri/Gregorian, and Duration Formatter.
 *
 * Ensures every hospitality timestamp across ERP Live Operations, Devices, Menu,
 * Locations, Stations, Monthly Postings, Audit Logs, and Excel/Print Reports
 * displays:
 *  - Day name + full Gregorian date (`الثلاثاء، 15 ديسمبر 2026 م`)
 *  - Corresponding Umm al-Qura Hijri date (`6 رجب 1448 هـ`)
 *  - Exact 12-hour time with minutes & seconds (`04:58:12 م`)
 *  - Relative age (`منذ 4 د 15 ث`) or exact stage duration (`3 د 25 ث`)
 */

const DEFAULT_TZ = 'Asia/Riyadh';

export interface FormattedHospitalityTimestamp {
  valid: boolean;
  iso: string;
  gregorianFull: string;
  gregorianShort: string;
  hijriDate: string;
  timeWithSeconds: string;
  exportStamp: string;
}

function safeFormat(locales: string | string[], options: Intl.DateTimeFormatOptions, date: Date): string {
  try {
    return new Intl.DateTimeFormat(locales, options).format(date);
  } catch {
    return date.toISOString().slice(0, 19).replace('T', ' ');
  }
}

export function formatHospitalityTimestamp(
  input: string | Date | number | null | undefined,
  timeZone = DEFAULT_TZ
): FormattedHospitalityTimestamp {
  if (input === null || input === undefined || input === '') {
    return {
      valid: false,
      iso: '',
      gregorianFull: '-',
      gregorianShort: '-',
      hijriDate: '',
      timeWithSeconds: '-',
      exportStamp: '-',
    };
  }

  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    const raw = String(input);
    return {
      valid: false,
      iso: raw,
      gregorianFull: raw,
      gregorianShort: raw,
      hijriDate: '',
      timeWithSeconds: '',
      exportStamp: raw,
    };
  }

  const gregorianRaw = safeFormat(
    ['ar-SA-u-ca-gregory-nu-latn', 'ar-u-ca-gregory'],
    {
      timeZone,
      weekday: 'long',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    },
    d
  );
  const gregorianFull = gregorianRaw.includes('م') ? gregorianRaw : `${gregorianRaw} م`;

  const gregorianShort = safeFormat(
    ['en-CA'],
    {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    },
    d
  );

  const hijriRaw = safeFormat(
    ['ar-SA-u-ca-islamic-umalqura-nu-latn', 'ar-SA'],
    {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    },
    d
  );
  const hijriDate = hijriRaw.includes('هـ') ? hijriRaw : `${hijriRaw} هـ`;

  const timeWithSeconds = safeFormat(
    ['ar-SA-u-ca-gregory-nu-latn', 'ar-SA'],
    {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    },
    d
  );

  const hms24 = safeFormat(
    ['en-GB'],
    {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    },
    d
  );

  return {
    valid: true,
    iso: d.toISOString(),
    gregorianFull,
    gregorianShort,
    hijriDate,
    timeWithSeconds,
    exportStamp: `${gregorianShort} ${hms24} (${hijriDate})`,
  };
}

export function formatDurationBetweenAr(
  startIso: string | null | undefined,
  endIso: string | number | Date | null | undefined
): string {
  if (!startIso || endIso === null || endIso === undefined || endIso === '') return '-';
  const startMs = Date.parse(startIso);
  const endMs = typeof endIso === 'number' ? endIso : endIso instanceof Date ? endIso.getTime() : Date.parse(endIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return '-';
  const totalSec = Math.max(0, Math.round((endMs - startMs) / 1000));
  if (totalSec < 60) return `${totalSec} ث`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) {
    return secs > 0 ? `${mins} د ${secs} ث` : `${mins} د`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours} س ${remMins} د` : `${hours} س`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} يوم ${remHours} س` : `${days} يوم`;
}

export function formatRelativeAgeAr(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.round((nowMs - ts) / 1000);
  if (diffSec < 0) {
    return `بعد ${formatDurationBetweenAr(new Date(nowMs).toISOString(), iso)}`;
  }
  if (diffSec < 10) return 'الآن';
  return `منذ ${formatDurationBetweenAr(iso, nowMs)}`;
}

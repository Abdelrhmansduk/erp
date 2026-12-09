const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_ARABIC_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function toAsciiDigits(input: string): string {
  let out = '';
  for (const ch of String(input || '')) {
    const arIdx = ARABIC_INDIC_DIGITS.indexOf(ch);
    if (arIdx !== -1) {
      out += String(arIdx);
      continue;
    }
    const faIdx = EASTERN_ARABIC_DIGITS.indexOf(ch);
    if (faIdx !== -1) {
      out += String(faIdx);
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Normalizes Arabic text for dialect-tolerant matching:
 * - Strips tashkeel (harakat) and tatweel
 * - Maps أ / إ / آ / ٱ -> ا, ة -> ه, ى -> ي, ؤ -> و, ئ -> ي
 * - Converts Arabic-Indic / Eastern digits to ASCII 0-9
 * - Lowercases Latin chars and collapses whitespace
 */
export function normalizeAr(input: string | null | undefined): string {
  if (!input) return '';
  return toAsciiDigits(String(input))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes Saudi mobile phone variants to E.164 `+9665XXXXXXXX`.
 * Accepts: `05XXXXXXXX`, `5XXXXXXXX`, `9665XXXXXXXX`, `+9665XXXXXXXX`, `009665XXXXXXXX`.
 * Returns `null` if not a valid 9-digit Saudi mobile starting with `5`.
 */
export function normalizeSaudiMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const ascii = toAsciiDigits(String(raw)).trim();
  const cleaned = ascii.replace(/[\s\-().]/g, '');

  let digits = cleaned;
  if (digits.startsWith('+')) {
    digits = digits.slice(1);
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  if (!/^\d+$/.test(digits)) return null;

  if (digits.startsWith('96605') && digits.length === 13) {
    digits = `966${digits.slice(4)}`;
  }

  if (digits.startsWith('9665') && digits.length === 12) {
    return `+${digits}`;
  }
  if (digits.startsWith('05') && digits.length === 10) {
    return `+966${digits.slice(1)}`;
  }
  if (digits.startsWith('5') && digits.length === 9) {
    return `+966${digits}`;
  }

  return null;
}

/**
 * Formats a phone number into PDPL-safe masked display `+9665•••••123`.
 */
export function maskVoicePhone(raw: string | null | undefined): string {
  const normalized = normalizeSaudiMobile(raw);
  if (normalized) {
    return `${normalized.slice(0, 5)}•••••${normalized.slice(-3)}`;
  }
  const digits = toAsciiDigits(String(raw || '')).replace(/\D/g, '');
  if (digits.length >= 6) {
    return `+${digits.slice(0, 3)}•••••${digits.slice(-3)}`;
  }
  return '•••••••';
}

function fallbackDeterministicHash256(text: string): string {
  // Deterministic 256-bit (64-hex) fallback using 8 independent FNV-1a 32-bit lanes
  const seeds = [
    0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b,
    0xc2b2ae35, 0x27d4eb2f, 0x165667b1, 0xd3a2646c,
  ];
  const parts: string[] = [];
  for (let lane = 0; lane < seeds.length; lane += 1) {
    let h = seeds[lane] >>> 0;
    for (let i = 0; i < text.length; i += 1) {
      h ^= (text.charCodeAt(i) + lane * 31) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    parts.push(h.toString(16).padStart(8, '0'));
  }
  return parts.join('');
}

/**
 * Computes SHA-256 hex digest of normalized phone (falls back deterministically if SubtleCrypto is unavailable).
 */
export async function hashPhone(raw: string | null | undefined): Promise<string> {
  const canonical = normalizeSaudiMobile(raw) || toAsciiDigits(String(raw || '')).replace(/\s+/g, '').trim();
  const payload = `kas-voice-dnc:v1:${canonical}`;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
      const bytes = new TextEncoder().encode(payload);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  return fallbackDeterministicHash256(payload);
}

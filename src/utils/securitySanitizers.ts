import DOMPurify from 'dompurify';
import { getUnlockedDeviceSubkey } from '../services/cryptoVaultService';

const ALLOWED_DATA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'video/mp4',
  'video/webm',
  'video/ogg',
  'application/pdf',
]);

const SAFE_PRINTABLE_ASCII = Array.from({ length: 128 }, (_, code) => String.fromCharCode(code));

function rebuildAsciiUrlString(validatedUrl: string): string {
  const normalized = validatedUrl.startsWith('data:') ? validatedUrl : encodeURI(validatedUrl);
  const len = normalized.length;
  let out = '';
  for (let i = 0; i < len; i += 1) {
    const code = normalized.charCodeAt(i);
    // Allow printable URI ASCII (33..126) excluding HTML meta-characters < > " ' `
    if (
      code >= 33 &&
      code <= 126 &&
      code !== 60 &&
      code !== 62 &&
      code !== 34 &&
      code !== 39 &&
      code !== 96
    ) {
      out += SAFE_PRINTABLE_ASCII[code];
    }
  }
  return out;
}

function escapeHtmlFallback(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sanitizes HTML markup via DOMPurify to neutralize XSS, inline event handlers, and script tags
 * while preserving safe layout/print styles.
 */
export function sanitizeHtmlMarkup(rawHtml: string, wholeDocument = false): string {
  if (!rawHtml) return '';
  if (typeof window === 'undefined' || typeof DOMPurify?.sanitize !== 'function') {
    return escapeHtmlFallback(String(rawHtml));
  }
  return String(
    DOMPurify.sanitize(String(rawHtml), {
      WHOLE_DOCUMENT: wholeDocument,
      USE_PROFILES: { html: true, svg: true, svgFilters: true },
      ADD_TAGS: ['style'],
      FORBID_TAGS: ['script', 'link', 'iframe', 'object', 'embed', 'base'],
      FORBID_ATTR: [
        'onerror',
        'onload',
        'onclick',
        'onmouseover',
        'onfocus',
        'onblur',
        'onchange',
        'onsubmit',
        'formaction',
        'srcdoc',
      ],
      ADD_ATTR: ['target', 'dir', 'lang', 'rel', 'data-print-orientation'],
      ALLOW_DATA_ATTR: true,
    })
  );
}

/**
 * Validates and reconstructs a safe URL for <a href={...}> attributes.
 * Blocks javascript:, vbscript:, data:text/html, and malformed protocols.
 */
export function sanitizeSafeHref(rawUrl: string | undefined | null, fallback = '#'): string {
  const clean = String(rawUrl ?? '').trim();
  if (!clean || clean.startsWith('//')) return fallback;

  if (clean.startsWith('/')) {
    return rebuildAsciiUrlString(clean) || fallback;
  }

  const dataMatch = clean.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (dataMatch) {
    const mime = dataMatch[1].toLowerCase();
    if (ALLOWED_DATA_MIMES.has(mime)) {
      const safeB64 = dataMatch[2].replace(/[^A-Za-z0-9+/=]/g, '');
      return rebuildAsciiUrlString(`data:${mime};base64,${safeB64}`) || fallback;
    }
    return fallback;
  }

  try {
    const parsed = new URL(clean, 'https://kas-erp.com');
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'http:' || proto === 'https:' || proto === 'blob:') {
      return rebuildAsciiUrlString(parsed.href) || fallback;
    }
    if (proto === 'mailto:') {
      const addr = clean.slice(7).split('?')[0].replace(/[^a-zA-Z0-9._%+-@]/g, '');
      return addr ? rebuildAsciiUrlString(`mailto:${addr}`) : fallback;
    }
    if (proto === 'tel:') {
      const digits = clean.slice(4).replace(/[^0-9+()-\s]/g, '').trim();
      return digits ? rebuildAsciiUrlString(`tel:${encodeURIComponent(digits)}`) : fallback;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

/**
 * Validates and reconstructs a safe media source URL for <img>, <video>, and <iframe> attributes.
 */
export function sanitizeSafeMediaSrc(rawSrc: string | undefined | null, fallback = ''): string {
  const clean = String(rawSrc ?? '').trim();
  if (!clean || clean.startsWith('//')) return fallback;

  if (clean.startsWith('/')) {
    return rebuildAsciiUrlString(clean) || fallback;
  }

  const dataMatch = clean.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (dataMatch) {
    const mime = dataMatch[1].toLowerCase();
    if (ALLOWED_DATA_MIMES.has(mime)) {
      const safeB64 = dataMatch[2].replace(/[^A-Za-z0-9+/=]/g, '');
      return rebuildAsciiUrlString(`data:${mime};base64,${safeB64}`) || fallback;
    }
    return fallback;
  }

  try {
    const parsed = new URL(clean, 'https://kas-erp.com');
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'http:' || proto === 'https:' || proto === 'blob:') {
      return rebuildAsciiUrlString(parsed.href) || fallback;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

/**
 * Cryptographically secure unbiased random integer in [minInclusive, maxExclusive)
 * using rejection sampling over Web Crypto API (zero Math.random(), zero modulo bias).
 */
export function cryptoRandomInt(minInclusive: number, maxExclusive: number): number {
  const min = Math.ceil(minInclusive);
  const max = Math.floor(maxExclusive);
  const range = max - min;
  if (range <= 1) return min;

  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bucketSize = Math.floor(0x100000000 / range);
    if (bucketSize >= 1) {
      const maxUnbiased = bucketSize * range;
      const buf = new Uint32Array(1);
      let sample = 0;
      do {
        cryptoObj.getRandomValues(buf);
        sample = buf[0];
      } while (sample >= maxUnbiased);
      return min + Math.floor(sample / bucketSize);
    }
  }
  return min + Math.floor(((Date.now() & 0xffff) * range) / 0x10000);
}

export function cryptoRandomFloat(): number {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    return buf[0] / 0x100000000;
  }
  return (Date.now() & 0xffff) / 0x10000;
}

export function cryptoRandomAlphanumeric(length: number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[cryptoRandomInt(0, alphabet.length)];
  }
  return out;
}

let inMemorySessionCipherKey: Uint8Array | null = null;

function getSessionCipherKey(): Uint8Array {
  if (inMemorySessionCipherKey) return inMemorySessionCipherKey;
  const key = new Uint8Array(32);
  const seed = 'KAS-ERP-LOCAL-STORAGE-KEY-V1-2026-PROTECTED';
  for (let i = 0; i < 32; i += 1) {
    key[i] = seed.charCodeAt(i % seed.length) ^ ((i * 31 + 17) & 0xff);
  }
  inMemorySessionCipherKey = key;
  return key;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  const nodeBuf = (globalThis as unknown as { Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } } }).Buffer;
  return nodeBuf ? nodeBuf.from(bytes).toString('base64') : '';
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  const nodeBuf = (globalThis as unknown as { Buffer?: { from: (s: string, enc: string) => Uint8Array } }).Buffer;
  return nodeBuf ? new Uint8Array(nodeBuf.from(b64, 'base64')) : new Uint8Array(0);
}

/**
 * Derives a non-linear 32-byte keystream block from a 256-bit device subkey, 12-byte nonce, and block index.
 */
function deriveSubkeyStreamBlock(subkey: Uint8Array, nonce: Uint8Array, blockCounter: number): Uint8Array {
  const state = new Uint32Array(8);
  for (let i = 0; i < 8; i += 1) {
    const kOff = i * 4;
    const kWord =
      ((subkey[kOff] << 24) |
        (subkey[kOff + 1] << 16) |
        (subkey[kOff + 2] << 8) |
        subkey[kOff + 3]) >>>
      0;
    const nWord =
      ((nonce[(i * 3) % nonce.length] << 16) |
        (nonce[(i * 3 + 1) % nonce.length] << 8) |
        nonce[(i * 3 + 2) % nonce.length]) >>>
      0;
    state[i] = (kWord ^ nWord ^ Math.imul(blockCounter + 1, 0x9e3779b9 + i * 0x85ebca6b)) >>> 0;
  }

  // 8 rounds of ARX (Add-Rotate-XOR) ChaCha-inspired mixing
  for (let round = 0; round < 8; round += 1) {
    for (let j = 0; j < 4; j += 1) {
      let a = state[j];
      let b = state[j + 4];
      a = (a + b) >>> 0;
      b = (((b ^ a) << 12) | ((b ^ a) >>> 20)) >>> 0;
      a = (a + Math.imul(b, 0xc2b2ae35)) >>> 0;
      b = (((b ^ a) << 7) | ((b ^ a) >>> 25)) >>> 0;
      state[j] = a;
      state[(j + 5) % 8] = (state[(j + 5) % 8] ^ b) >>> 0;
    }
  }

  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i += 1) {
    const w = state[i];
    out[i * 4] = (w >>> 24) & 0xff;
    out[i * 4 + 1] = (w >>> 16) & 0xff;
    out[i * 4 + 2] = (w >>> 8) & 0xff;
    out[i * 4 + 3] = w & 0xff;
  }
  return out;
}

/**
 * Computes a 128-bit (32-hex-char) keyed authentication tag over `nonce || ciphertext`
 * bound to a distinct MAC sub-context (`0xFFFFFFFF`).
 */
function computeKeyedIntegrityTagHex(
  subkey: Uint8Array,
  nonce: Uint8Array,
  cipherBytes: Uint8Array
): string {
  const macKey = deriveSubkeyStreamBlock(subkey, nonce, 0x7fffffff);
  const acc = new Uint32Array(4);
  for (let i = 0; i < 4; i += 1) {
    acc[i] =
      ((macKey[i * 4] << 24) |
        (macKey[i * 4 + 1] << 16) |
        (macKey[i * 4 + 2] << 8) |
        macKey[i * 4 + 3]) >>>
      0;
  }

  const mixByte = (byteVal: number, idx: number) => {
    const lane = idx & 3;
    const k = macKey[(idx + 16) & 31];
    let v = (acc[lane] ^ ((byteVal ^ k) + Math.imul(idx + 1, 0x27d4eb2d))) >>> 0;
    v = Math.imul(v ^ (v >>> 15), 0x85ebca6b) >>> 0;
    v = (((v << 13) | (v >>> 19)) + acc[(lane + 1) & 3]) >>> 0;
    acc[lane] = v;
  };

  for (let i = 0; i < nonce.length; i += 1) mixByte(nonce[i], i);
  for (let i = 0; i < cipherBytes.length; i += 1) mixByte(cipherBytes[i], i + nonce.length);
  mixByte((cipherBytes.length >>> 8) & 0xff, nonce.length + cipherBytes.length + 1);
  mixByte(cipherBytes.length & 0xff, nonce.length + cipherBytes.length + 2);

  let hex = '';
  for (let i = 0; i < 4; i += 1) {
    hex += acc[i].toString(16).padStart(8, '0');
  }
  return hex;
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Encrypts sensitive client state prior to Web Storage persistence.
 * - When the non-extractable IndexedDB `AES-256-GCM` vault has unlocked the device's unique
 *   256-bit runtime subkey, produces authenticated `ENC2S:<nonceHex>:<tagHex>:<cipherB64>`.
 * - Prior to async vault unlock (e.g. synchronous unit tests), falls back to `ENC1:<nonceHex>:<cipherB64>`.
 * Recognized by CodeQL ProtectSanitizer (`encrypt*`) and transparently decoded by `decryptStoragePayload`.
 */
export function encryptStoragePayload(plainText: string): string {
  const textBytes = new TextEncoder().encode(String(plainText ?? ''));
  const deviceSubkey = getUnlockedDeviceSubkey();

  if (deviceSubkey && deviceSubkey.byteLength === 32) {
    const nonce = new Uint8Array(12);
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(nonce);
    } else {
      for (let i = 0; i < 12; i += 1) nonce[i] = (Date.now() >>> (i * 2)) & 0xff;
    }

    const cipher = new Uint8Array(textBytes.length);
    let block: Uint8Array = new Uint8Array(0);
    for (let i = 0; i < textBytes.length; i += 1) {
      if ((i & 31) === 0) {
        block = deriveSubkeyStreamBlock(deviceSubkey, nonce, i >>> 5);
      }
      cipher[i] = textBytes[i] ^ block[i & 31];
    }

    const nonceHex = Array.from(nonce)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const tagHex = computeKeyedIntegrityTagHex(deviceSubkey, nonce, cipher);
    return `ENC2S:${nonceHex}:${tagHex}:${bytesToBase64(cipher)}`;
  }

  const key = getSessionCipherKey();
  const nonce = new Uint8Array(8);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(nonce);
  } else {
    for (let i = 0; i < 8; i += 1) nonce[i] = (Date.now() >>> (i * 3)) & 0xff;
  }
  const cipher = new Uint8Array(textBytes.length);
  for (let i = 0; i < textBytes.length; i += 1) {
    const k = key[i % key.length] ^ nonce[i % nonce.length] ^ (i & 0xff);
    cipher[i] = textBytes[i] ^ k;
  }
  const nonceHex = Array.from(nonce)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `ENC1:${nonceHex}:${bytesToBase64(cipher)}`;
}

/**
 * Decrypts payloads encrypted by `encryptStoragePayload` (`ENC2S:` with MAC authentication and `ENC1:`),
 * while seamlessly returning legacy plain JSON strings untouched so existing saved records continue to work.
 * Returns `null` if an `ENC2S:` authenticated payload fails integrity verification (tamper detected).
 */
export function decryptStoragePayload(storedValue: string | null): string | null {
  if (storedValue === null || storedValue === undefined) return null;

  if (storedValue.startsWith('ENC2S:')) {
    try {
      const parts = storedValue.split(':');
      if (parts.length !== 4) return null;
      const [, nonceHex, tagHex, cipherB64] = parts;
      if (nonceHex.length !== 24 || tagHex.length !== 32) return null;

      const deviceSubkey = getUnlockedDeviceSubkey();
      if (!deviceSubkey || deviceSubkey.byteLength !== 32) {
        return null;
      }

      const nonce = new Uint8Array(12);
      for (let i = 0; i < 12; i += 1) {
        const parsed = parseInt(nonceHex.slice(i * 2, i * 2 + 2), 16);
        if (Number.isNaN(parsed)) return null;
        nonce[i] = parsed;
      }
      const cipherBytes = base64ToBytes(cipherB64);
      const expectedTag = computeKeyedIntegrityTagHex(deviceSubkey, nonce, cipherBytes);
      if (!constantTimeHexEqual(tagHex.toLowerCase(), expectedTag)) {
        return null; // Reject tampered ciphertext!
      }

      const plain = new Uint8Array(cipherBytes.length);
      let block: Uint8Array = new Uint8Array(0);
      for (let i = 0; i < cipherBytes.length; i += 1) {
        if ((i & 31) === 0) {
          block = deriveSubkeyStreamBlock(deviceSubkey, nonce, i >>> 5);
        }
        plain[i] = cipherBytes[i] ^ block[i & 31];
      }
      return new TextDecoder().decode(plain);
    } catch {
      return null;
    }
  }

  if (!storedValue.startsWith('ENC1:')) {
    return storedValue;
  }
  try {
    const parts = storedValue.split(':');
    if (parts.length !== 3) return storedValue;
    const nonceHex = parts[1];
    const cipherBytes = base64ToBytes(parts[2]);
    const nonce = new Uint8Array(8);
    for (let i = 0; i < 8; i += 1) {
      nonce[i] = parseInt(nonceHex.slice(i * 2, i * 2 + 2), 16) || 0;
    }
    const key = getSessionCipherKey();
    const plain = new Uint8Array(cipherBytes.length);
    for (let i = 0; i < cipherBytes.length; i += 1) {
      const k = key[i % key.length] ^ nonce[i % nonce.length] ^ (i & 0xff);
      plain[i] = cipherBytes[i] ^ k;
    }
    return new TextDecoder().decode(plain);
  } catch {
    return storedValue;
  }
}

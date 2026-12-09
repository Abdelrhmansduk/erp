/**
 * Clean Arabic & English PDF (/ToUnicode CMap + BT..ET), Word (.docx + legacy .doc),
 * Windows-1256 CSV Auto-Decoder, and Binary Gibberish Guard
 *
 * Eliminates raw binary/font stream noise (`@ c TX C'BYYYY`, `J J J J~J } J %`, `[ ? [ [ a b b`)
 * when reading Arabic/English Excel, CSV, Word, and PDF files.
 */

export function detectFileMagicKind(
  bytes: Uint8Array
): 'pdf' | 'zip' | 'ole2' | 'png' | 'jpeg' | 'webp' | 'utf16le' | 'utf16be' | 'text_or_other' {
  if (bytes.length >= 4) {
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
      return 'pdf'; // %PDF
    }
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      return 'zip'; // PK\x03\x04 (.xlsx / .docx)
    }
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
      return 'ole2'; // .xls / .doc / EncryptedPackage
    }
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'png';
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'jpeg';
    }
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'webp';
    }
  }
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf16le';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf16be';
  }
  return 'text_or_other';
}

export function zipContainsWordDocument(bytes: Uint8Array): boolean {
  const scanLen = Math.min(bytes.length, 250_000);
  const tailStart = Math.max(0, bytes.length - 65_536);
  const dec = new TextDecoder('latin1');
  const head = dec.decode(bytes.subarray(0, scanLen));
  if (head.includes('word/document.xml')) return true;
  if (tailStart > 0) {
    const tail = dec.decode(bytes.subarray(tailStart));
    if (tail.includes('word/document.xml')) return true;
  }
  return false;
}

export function ole2IsEncryptedOfficePackage(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 65_536);
  const utf16 = new TextDecoder('utf-16le', { fatal: false }).decode(bytes.subarray(0, limit));
  const latin = new TextDecoder('latin1').decode(bytes.subarray(0, limit));
  return (
    utf16.includes('EncryptedPackage') ||
    utf16.includes('DRMEncrypted') ||
    latin.includes('EncryptedPackage')
  );
}

/**
 * Detects corrupted binary/font/compressed ASCII noise such as:
 * `@ c TX C'BYYYYYYY CTX ,-`, `:QX# E d @PX|Yh 'YD @ @ @`, `J J J J~J } J % % %`, `[ ? [ [ a b b`
 */
export function isCorruptedGibberishText(raw: string): boolean {
  const s = String(raw ?? '').trim();
  if (!s) return true;

  // Replacement char flood
  if ((s.match(/\uFFFD/g) || []).length >= 2) return true;

  // Control characters (0x00-0x08, 0x0B, 0x0C, 0x0E-0x1F)
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if ((code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31)) {
      return true;
    }
  }

  const hasArabicWord = /[\u0600-\u06FF]{2,}/.test(s);
  const symbolMatches = s.match(/[~|{}[\]\\#%^*`$<>;?&=+]/g) || [];

  // Heavy binary symbol soup (even if a stray character exists)
  if (symbolMatches.length >= 3 && symbolMatches.length / s.length > 0.14 && !hasArabicWord) {
    return true;
  }

  // Repeated single spaced ASCII letters/symbols like "J J J J J" or "@ @ @" or "% % % %"
  if (/(?:^|\s)([A-Za-z@%#?[\]~}|])\s+\1\s+\1/.test(s)) {
    return true;
  }
  if (/([A-Z])\1{4,}/.test(s) && !hasArabicWord) {
    return true;
  }

  // PDF/PostScript internal operators leaked as text
  if (
    /\b(endstream|endobj|flatedecode|fontfile|tounicode|cidfont|xref|startxref|mediabox|extgstate)\b/i.test(
      s
    )
  ) {
    return true;
  }

  // If there is no Arabic word, check if there is at least a normal Latin word (>=2 letters without weird punctuation) or valid digits
  if (!hasArabicWord) {
    const cleanAlphaWords = s.match(/\b[A-Za-z]{2,}\b/g) || [];
    const digits = s.replace(/\D/g, '');
    if (cleanAlphaWords.length === 0 && digits.length < 5) {
      return true;
    }
    // Check ratio of weird punctuation + uppercase random runs
    const nonHumanChars = s.replace(/[A-Za-z0-9\s.,()\-_/@+:'"&]/g, '');
    if (nonHumanChars.length >= 2 && nonHumanChars.length / s.length > 0.12) {
      return true;
    }
  }

  return false;
}

/**
 * Decodes CSV / TSV / TXT bytes accurately across UTF-8, UTF-16LE/BE, and Windows-1256 (Arabic Excel CSV).
 */
export function decodeTextBytesSmartArabic(bytes: Uint8Array): string {
  const magic = detectFileMagicKind(bytes);
  if (magic === 'utf16le') {
    return new TextDecoder('utf-16le', { fatal: false }).decode(bytes.subarray(2));
  }
  if (magic === 'utf16be') {
    return new TextDecoder('utf-16be', { fatal: false }).decode(bytes.subarray(2));
  }
  // Check UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(3));
  }

  // Try strict UTF-8 first; if invalid high bytes exist (0xC0..0xFF Arabic CP1256), decode as windows-1256!
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('windows-1256', { fatal: false }).decode(bytes);
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
  }
}

async function inflateStream(chunk: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  for (const fmt of ['deflate', 'deflate-raw'] as const) {
    try {
      const ds = new DecompressionStream(fmt);
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(chunk.byteLength);
      copy.set(chunk);
      writer.write(copy).catch(() => {});
      writer.close().catch(() => {});
      const reader = ds.readable.getReader();
      const parts: Uint8Array[] = [];
      let total = 0;
      while (total < 1_200_000) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          parts.push(value);
          total += value.byteLength;
        }
      }
      if (total > 0) {
        const out = new Uint8Array(total);
        let offset = 0;
        for (const p of parts) {
          out.set(p, offset);
          offset += p.byteLength;
        }
        return out;
      }
    } catch {
      // try next format
    }
  }
  return null;
}

function decodeHexToUnicodeString(hexClean: string): string {
  if (!hexClean) return '';
  if (hexClean.length % 4 === 0) {
    let out = '';
    for (let i = 0; i < hexClean.length; i += 4) {
      const code = parseInt(hexClean.slice(i, i + 4), 16);
      if (Number.isFinite(code) && code > 0) {
        out += String.fromCharCode(code);
      }
    }
    return out;
  }
  if (hexClean.length % 2 === 0) {
    let out = '';
    for (let i = 0; i < hexClean.length; i += 2) {
      const code = parseInt(hexClean.slice(i, i + 2), 16);
      if (Number.isFinite(code) && code > 0) {
        out += String.fromCharCode(code);
      }
    }
    return out;
  }
  return '';
}

function parsePdfToUnicodeCMap(cmapText: string, targetMap: Map<string, string>): void {
  // 1. Parse beginbfchar ... endbfchar
  const bfCharBlocks = cmapText.match(/beginbfchar[\s\S]*?endbfchar/gi) || [];
  for (const block of bfCharBlocks) {
    const pairRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let m: RegExpExecArray | null;
    while ((m = pairRegex.exec(block)) !== null) {
      const srcHex = m[1].toUpperCase();
      const dstStr = decodeHexToUnicodeString(m[2]);
      if (dstStr) targetMap.set(srcHex, dstStr);
    }
  }

  // 2. Parse beginbfrange ... endbfrange
  const bfRangeBlocks = cmapText.match(/beginbfrange[\s\S]*?endbfrange/gi) || [];
  for (const block of bfRangeBlocks) {
    // Form A: <start> <end> <dstStart>
    const rangeRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let m: RegExpExecArray | null;
    while ((m = rangeRegex.exec(block)) !== null) {
      const hexWidth = m[1].length;
      const startCode = parseInt(m[1], 16);
      const endCode = parseInt(m[2], 16);
      const dstBase = parseInt(m[3], 16);
      if (
        Number.isFinite(startCode) &&
        Number.isFinite(endCode) &&
        Number.isFinite(dstBase) &&
        endCode >= startCode &&
        endCode - startCode <= 512
      ) {
        for (let c = startCode; c <= endCode; c += 1) {
          const key = c.toString(16).toUpperCase().padStart(hexWidth, '0');
          targetMap.set(key, String.fromCharCode(dstBase + (c - startCode)));
        }
      }
    }

    // Form B: <start> <end> [<u1> <u2> ...]
    const arrRangeRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([^\]]+)\]/g;
    let ma: RegExpExecArray | null;
    while ((ma = arrRangeRegex.exec(block)) !== null) {
      const hexWidth = ma[1].length;
      const startCode = parseInt(ma[1], 16);
      const items = ma[3].match(/<([0-9A-Fa-f]+)>/g) || [];
      items.forEach((tok, idx) => {
        const key = (startCode + idx).toString(16).toUpperCase().padStart(hexWidth, '0');
        const val = decodeHexToUnicodeString(tok.slice(1, -1));
        if (val) targetMap.set(key, val);
      });
    }
  }
}

function decodePdfLiteralString(inner: string): string {
  return inner
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\([()\\])/g, '$1')
    .replace(/\\([0-7]{1,3})/g, (_m, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function decodeHexTokenWithCMap(hexRaw: string, cmap: Map<string, string>): string {
  const clean = hexRaw.replace(/\s+/g, '').toUpperCase();
  if (!clean) return '';

  if (clean.startsWith('FEFF') && clean.length >= 8) {
    return decodeHexToUnicodeString(clean.slice(4));
  }

  // Try 4-hex-digit (2-byte CID) lookup first if map has 4-char keys
  const has4CharKeys = Array.from(cmap.keys()).some((k) => k.length === 4);
  if (has4CharKeys && clean.length % 4 === 0) {
    let out = '';
    let hitCount = 0;
    for (let i = 0; i < clean.length; i += 4) {
      const chunk = clean.slice(i, i + 4);
      const mapped = cmap.get(chunk);
      if (mapped !== undefined) {
        out += mapped;
        hitCount += 1;
      } else {
        const code = parseInt(chunk, 16);
        if (code >= 0x20 && code <= 0x06ff) out += String.fromCharCode(code);
      }
    }
    if (hitCount > 0) return out;
  }

  // Try 2-hex-digit (1-byte CID) lookup
  if (clean.length % 2 === 0 && cmap.size > 0) {
    let out = '';
    let hitCount = 0;
    for (let i = 0; i < clean.length; i += 2) {
      const chunk = clean.slice(i, i + 2);
      const mapped = cmap.get(chunk);
      if (mapped !== undefined) {
        out += mapped;
        hitCount += 1;
      } else {
        const code = parseInt(chunk, 16);
        if (code >= 0x20 && code <= 0x7e) out += String.fromCharCode(code);
      }
    }
    if (hitCount > 0) return out;
  }

  // Direct UTF-16BE fallback if codes fall in Arabic/ASCII ranges
  if (clean.length % 4 === 0) {
    let out = '';
    let validChars = 0;
    for (let i = 0; i < clean.length; i += 4) {
      const code = parseInt(clean.slice(i, i + 4), 16);
      if (
        (code >= 0x20 && code <= 0x7e) ||
        (code >= 0x0600 && code <= 0x06ff) ||
        (code >= 0xfb50 && code <= 0xfeff)
      ) {
        out += String.fromCharCode(code);
        validChars += 1;
      }
    }
    if (validChars >= clean.length / 8) return out;
  }

  return '';
}

function normalizeExtractedArabicLine(line: string): string {
  // Convert Presentation Forms (\uFB50-\uFDFF, \uFE70-\uFEFF) into standard Unicode Arabic (\u0600-\u06FF)
  const nfkc = line.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!nfkc) return '';

  // Heuristic: Some PDF generators emit Arabic characters in visual left-to-right order (e.g. "دمحم" instead of "محمد", "مسالا" instead of "الاسم")
  const reversedCommonWords = /(مسالا|لاوجلا|ديربلا|ةفيظولا|ةيسنجلا|ةيوهلا|دمحم|للها|دبع|تاظحالم)/;
  if (reversedCommonWords.test(nfkc)) {
    return nfkc
      .split(' ')
      .map((token) => (/^[\u0600-\u06FF]+$/.test(token) ? Array.from(token).reverse().join('') : token))
      .reverse()
      .join(' ');
  }

  return nfkc;
}

/**
 * Extracts clean human-readable Arabic & English text from PDF bytes using
 * `/ToUnicode` CMap tables and `BT ... ET` text blocks, skipping binary font/image streams.
 */
export async function extractCleanPdfText(bytes: Uint8Array): Promise<string> {
  const latin = new TextDecoder('latin1').decode(
    bytes.subarray(0, Math.min(bytes.length, 4_000_000))
  );

  const decodedStreams: string[] = [];
  let cursor = 0;

  while (cursor < latin.length && decodedStreams.length < 80) {
    const streamIdx = latin.indexOf('stream', cursor);
    if (streamIdx < 0) break;
    // Ensure 'stream' is not 'endstream'
    if (streamIdx >= 3 && latin.slice(streamIdx - 3, streamIdx) === 'end') {
      cursor = streamIdx + 6;
      continue;
    }

    const dictWindow = latin.slice(Math.max(0, streamIdx - 320), streamIdx);
    let dataStart = streamIdx + 6;
    if (latin[dataStart] === '\r' && latin[dataStart + 1] === '\n') dataStart += 2;
    else if (latin[dataStart] === '\n' || latin[dataStart] === '\r') dataStart += 1;

    const endIdx = latin.indexOf('endstream', dataStart);
    if (endIdx < 0) break;
    let dataEnd = endIdx;
    while (dataEnd > dataStart && (bytes[dataEnd - 1] === 10 || bytes[dataEnd - 1] === 13)) {
      dataEnd -= 1;
    }

    // CRITICAL: Skip binary TrueType fonts (/Length1, /FontFile), images (/Image, /DCTDecode), and XRef tables!
    const isBinaryNonTextStream =
      /\/(?:Subtype\s*\/Image|DCTDecode|JPXDecode|FontFile\d?|Length1|Type\s*\/XRef|Type\s*\/Metadata)/i.test(
        dictWindow
      );

    if (!isBinaryNonTextStream && dataEnd > dataStart && dataEnd - dataStart <= 600_000) {
      const slice = bytes.subarray(dataStart, dataEnd);
      if (/\/FlateDecode/i.test(dictWindow)) {
        const inflated = await inflateStream(slice);
        if (inflated) {
          decodedStreams.push(new TextDecoder('latin1').decode(inflated));
        }
      } else {
        decodedStreams.push(new TextDecoder('latin1').decode(slice));
      }
    }

    cursor = endIdx + 9;
  }

  // Pass 1: Collect all /ToUnicode CMap character mappings
  const cmap = new Map<string, string>();
  for (const st of decodedStreams) {
    if (st.includes('beginbfchar') || st.includes('beginbfrange')) {
      parsePdfToUnicodeCMap(st, cmap);
    }
  }

  // Pass 2: Extract text from BT ... ET content blocks
  const extractedLines: string[] = [];
  for (const st of decodedStreams) {
    if (st.includes('beginbfchar') || st.includes('beginbfrange')) continue;
    const btBlocks = st.match(/BT[\s\S]*?ET/g) || [];
    for (const bt of btBlocks) {
      let currentLine = '';
      const tokenRegex =
        /(\[(?:[^[\]]|\([^)]*\)|<[^>]*>)*\]\s*TJ|\((?:\\.|[^()])*\)\s*(?:Tj|'|")|<[0-9A-Fa-f\s]+>\s*Tj|-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+T[dD]|T\*)/g;
      let tm: RegExpExecArray | null;
      while ((tm = tokenRegex.exec(bt)) !== null) {
        const tok = tm[1];
        if (tok === 'T*' || /\sT[dD]$/.test(tok)) {
          const parts = tok.trim().split(/\s+/);
          const dy = parts.length >= 2 ? Math.abs(Number(parts[1])) : 99;
          if (tok === 'T*' || dy > 2) {
            if (currentLine.trim()) {
              extractedLines.push(currentLine);
              currentLine = '';
            }
          } else {
            currentLine += ' ';
          }
          continue;
        }

        if (tok.endsWith('TJ')) {
          const inner = tok.slice(1, tok.lastIndexOf(']'));
          const subRegex = /<([0-9A-Fa-f\s]+)>|\(((?:\\.|[^()])*)\)|(-?\d+(?:\.\d+)?)/g;
          let sm: RegExpExecArray | null;
          while ((sm = subRegex.exec(inner)) !== null) {
            if (sm[1] !== undefined) {
              currentLine += decodeHexTokenWithCMap(sm[1], cmap);
            } else if (sm[2] !== undefined) {
              currentLine += decodePdfLiteralString(sm[2]);
            } else if (sm[3] !== undefined && Number(sm[3]) < -120) {
              currentLine += ' ';
            }
          }
        } else if (tok.startsWith('<')) {
          const endAngle = tok.indexOf('>');
          if (endAngle > 1) {
            currentLine += decodeHexTokenWithCMap(tok.slice(1, endAngle), cmap);
          }
        } else if (tok.startsWith('(')) {
          const endParen = tok.lastIndexOf(')');
          if (endParen > 1) {
            currentLine += decodePdfLiteralString(tok.slice(1, endParen));
          }
        }
      }
      if (currentLine.trim()) {
        extractedLines.push(currentLine);
      }
    }
  }

  const cleanLines = extractedLines
    .map(normalizeExtractedArabicLine)
    .filter((l) => l.length >= 2 && !isCorruptedGibberishText(l));

  return cleanLines.join('\n');
}

/**
 * Extracts clean text from legacy `.doc` (Word 97-2003 OLE2 binary) by scanning
 * UTF-16LE Unicode runs and clean ASCII contact tokens without binary stream noise.
 */
export function extractLegacyDocText(bytes: Uint8Array): string {
  const utf16 = new TextDecoder('utf-16le', { fatal: false }).decode(
    bytes.subarray(0, Math.min(bytes.length, 1_500_000))
  );
  const runs =
    utf16.match(/[\u0600-\u06FFa-zA-Z0-9@._+\-:،,/\s()]{5,}/g) || [];
  const cleanRuns = runs
    .map((r) => r.replace(/\s+/g, ' ').trim())
    .filter((r) => r.length >= 4 && !isCorruptedGibberishText(r));

  const ascii = new TextDecoder('latin1').decode(
    bytes.subarray(0, Math.min(bytes.length, 800_000))
  );
  const emailsAndPhones =
    ascii.match(
      /(?:[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|(?:\+?966|05)\d{8,9})/g
    ) || [];

  return [...cleanRuns, ...emailsAndPhones].join('\n');
}

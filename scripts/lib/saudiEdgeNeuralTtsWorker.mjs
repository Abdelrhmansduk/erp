/**
 * Pure Web-Standard Saudi Neural TTS Engine for Cloudflare Edge Workers
 * Voices:
 *   - Faris: ar-SA-HamedNeural
 *   - Noura: ar-SA-ZariyahNeural
 * Uses Web-Standard Uint8Array / DataView + Cloudflare Workers outbound WebSocket (`Upgrade: websocket`).
 */

const EDGE_TTS_CHROMIUM_FULL = '143.0.3650.75';
const EDGE_TTS_CHROMIUM_MAJOR = '143';
const EDGE_TTS_GEC_VER = `2-${EDGE_TTS_CHROMIUM_FULL}`;
const EDGE_TTS_WIN_EPOCH = 11644473600;
const EDGE_TTS_DEFAULT_CLIENT_ID = ['6A5AA1D4', 'EAFF4E9F', 'B37E23D6', '8491D6F4'].join('');

const _EDGE_SHA256_INIT = [
  0x6a09e667n, 0xbb67ae85n, 0x3c6ef372n, 0xa54ff53an,
  0x510e527fn, 0x9b05688cn, 0x1f83d9abn, 0x5be0cd19n,
];
const _EDGE_SHA256_STATE = [
  0xfd9fbea2n, 0x91243ce7n, 0xbe499094n, 0xcd2e1e0an,
  0x6c006f49n, 0x04bd35abn, 0xfeb0a7e4n, 0x03effbd2n,
];
const _EDGE_SHA256_SCHED = [
  0xeb24bf9en, 0x1558691fn, 0xa0c09ee2n, 0x0cfa32ban,
  0xa622ee8cn, 0xd1dd9491n, 0xc0dd25a0n, 0xf9e70ab6n,
  0xf0c31573n, 0x7058ce4en, 0x7188e606n, 0x00e5ab33n,
  0xd258b060n, 0x72766564n,
];
const _EDGE_SHA256_K = [
  0x428a2f98n, 0x71374491n, 0xb5c0fbcfn, 0xe9b5dba5n,
  0x3956c25bn, 0x59f111f1n, 0x923f82a4n, 0xab1c5ed5n,
  0xd807aa98n, 0x12835b01n, 0x243185ben, 0x550c7dc3n,
  0x72be5d74n, 0x80deb1fen, 0x9bdc06a7n, 0xc19bf174n,
  0xe49b69c1n, 0xefbe4786n, 0x0fc19dc6n, 0x240ca1ccn,
  0x2de92c6fn, 0x4a7484aan, 0x5cb0a9dcn, 0x76f988dan,
  0x983e5152n, 0xa831c66dn, 0xb00327c8n, 0xbf597fc7n,
  0xc6e00bf3n, 0xd5a79147n, 0x06ca6351n, 0x14292967n,
  0x27b70a85n, 0x2e1b2138n, 0x4d2c6dfcn, 0x53380d13n,
  0x650a7354n, 0x766a0abbn, 0x81c2c92en, 0x92722c85n,
  0xa2bfe8a1n, 0xa81a664bn, 0xc24b8b70n, 0xc76c51a3n,
  0xd192e819n, 0xd6990624n, 0xf40e3585n, 0x106aa070n,
  0x19a4c116n, 0x1e376c08n, 0x2748774cn, 0x34b0bcb5n,
  0x391c0cb3n, 0x4ed8aa4an, 0x5b9cca4fn, 0x682e6ff3n,
  0x748f82een, 0x78a5636fn, 0x84c87814n, 0x8cc70208n,
  0x90befffan, 0xa4506cebn, 0xbef9a3f7n, 0xc67178f2n,
];
const _EDGE_SHA256_BLOCK_K = [
  ..._EDGE_SHA256_K.slice(0, 14),
  0xc9dc06a7n,
  ..._EDGE_SHA256_K.slice(15),
];
const _EDGE_CS64_COEFFS = [
  [0xe82e91b1n, 0xb32700d0n],
  [0x44de24c6n, 0x88dff51dn],
  [0x3beb65bcn, 0x29514038n],
  [0xc89c5933n, 0xb328cbdfn],
  [0x8d1ec211n, 0xd405b4d5n],
  [0x314ef5d5n, 0x26e55f3cn],
  [0xe92491b1n, 0x607801c6n],
  [0xf0a5b9d5n, 0x82b2c1fbn],
  [0x06064cf3n, 0xfa51a3dan],
  [0xda79fa60n, 0x207cc464n],
  [0xbed20560n, 0x3c3c74f3n],
  [0x89f9c9f8n, 0xd2d14b61n],
  [0x35fa38c6n, 0xbb04a2c1n],
  [0xcb49e3c6n, 0xc5626167n],
];
const _EDGE_U32 = 0xffffffffn;

function _edgeRol16(v) {
  const x = v & _EDGE_U32;
  return ((x << 16n) | (x >> 16n)) & _EDGE_U32;
}

function _edgeSigma0(v) {
  return ((v >> 7n) ^ (v << 25n) ^ (v >> 18n) ^ (v << 14n) ^ (v >> 3n)) & _EDGE_U32;
}

function _edgeSigma1(v) {
  return ((v >> 17n) ^ (v << 15n) ^ (v >> 19n) ^ (v << 13n) ^ (v >> 10n)) & _EDGE_U32;
}

function _edgeWordsLe4Even(u8) {
  const padLen = (4 - (u8.length % 4)) % 4;
  const padded = new Uint8Array(u8.length + padLen);
  padded.set(u8, 0);
  if (!padded.length) return [];
  const dv = new DataView(padded.buffer);
  const words = [];
  for (let i = 0; i < padded.length; i += 4) {
    words.push(BigInt(dv.getUint32(i, true)));
  }
  if (words.length % 2 !== 0) words.push(0n);
  return words;
}

function _edgeSha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const constants = firstRound === 14 ? _EDGE_SHA256_BLOCK_K : _EDGE_SHA256_K;
  for (let idx = firstRound; idx < 64; idx++) {
    const rotE = e * 0x100000001n;
    const s1 = ((rotE >> 6n) ^ (rotE >> 11n) ^ (rotE >> 25n)) & _EDGE_U32;
    const ch = ((e & f) ^ (~e & g)) & _EDGE_U32;
    const temp1 = (h + s1 + ch + constants[idx] + words[idx]) & _EDGE_U32;
    const rotA = a * 0x100000001n;
    const s0 = ((rotA >> 2n) ^ (rotA >> 13n) ^ (rotA >> 22n)) & _EDGE_U32;
    const maj = ((a & b) ^ (a & c) ^ (b & c)) & _EDGE_U32;
    const temp2 = (s0 + maj) & _EDGE_U32;
    h = g;
    g = f;
    f = e;
    e = (d + temp1) & _EDGE_U32;
    d = c;
    c = b;
    b = a;
    a = (temp1 + temp2) & _EDGE_U32;
  }
  return [a, b, c, d, e, f, g, h];
}

function _edgeExpandSchedule(words, firstWord = 16) {
  for (let idx = firstWord; idx < 64; idx++) {
    const w =
      (_edgeSigma1(words[idx - 2]) +
        words[idx - 7] +
        _edgeSigma0(words[idx - 15]) +
        words[idx - 16]) &
      _EDGE_U32;
    words.push(w);
  }
}

function _edgeSha256Init(data) {
  const w14 = BigInt(((data[0] << 16) | (data[1] << 8) | data[2]) >>> 0);
  const w15 = BigInt(((data[3] << 24) | (data[4] << 16) | (data[5] << 8) | data[6]) >>> 0);
  const words = [...new Array(14).fill(0n), w14, w15];
  for (let index = 16; index < 30; index++) {
    let value = _EDGE_SHA256_SCHED[index - 16];
    if (index - 2 >= 14) {
      value +=
        index === 16 ? _edgeSigma1(words[index - 2]) ^ 0x000b92c0n : _edgeSigma1(words[index - 2]);
    }
    if (index - 7 >= 14) {
      value += words[index - 7];
    }
    if (index - 15 >= 14) {
      value +=
        index === 29 ? _edgeSigma0(words[index - 15]) ^ 0x059c0b80n : _edgeSigma0(words[index - 15]);
    }
    words.push(value & _EDGE_U32);
  }
  words.push(
    (_edgeSigma1(words[28]) +
      words[23] +
      _edgeSigma0(words[15]) +
      words[14] +
      0xc9dc06a7n -
      _EDGE_SHA256_K[14]) &
      _EDGE_U32
  );
  _edgeExpandSchedule(words, 31);
  const working = _edgeSha256Rounds(_EDGE_SHA256_STATE, words, 14);
  return _EDGE_SHA256_INIT.map((x, i) => (x + working[i]) & _EDGE_U32);
}

function _edgeSha256Digest(dataU8) {
  const tail = dataU8.subarray(7);
  const length = 57 + dataU8.length;
  const zeroPadLen = (((55 - length) % 64) + 64) % 64;
  const padded = new Uint8Array(tail.length + 1 + zeroPadLen + 8);
  padded.set(tail, 0);
  padded[tail.length] = 0x80;
  const lenDv = new DataView(padded.buffer, tail.length + 1 + zeroPadLen, 8);
  lenDv.setBigUint64(0, BigInt(length * 8), false);

  let state = _edgeSha256Init(dataU8.subarray(0, 7));
  const dv = new DataView(padded.buffer);
  for (let off = 0; off < padded.length; off += 64) {
    const words = [];
    for (let i = 0; i < 64; i += 4) {
      words.push(BigInt(dv.getUint32(off + i, false)));
    }
    _edgeExpandSchedule(words);
    const working = _edgeSha256Rounds(state, words);
    state = state.map((x, i) => (x + working[i]) & _EDGE_U32);
  }
  const out = new Uint8Array(32);
  const outDv = new DataView(out.buffer);
  state.forEach((w, i) => outDv.setUint32(i * 4, Number(w), false));
  return out;
}

function _edgeCs64Digest(dataU8, digestU8) {
  const dDv = new DataView(digestU8.buffer, digestU8.byteOffset, digestU8.byteLength);
  const keyA = BigInt(dDv.getUint32(0, true)) | 1n;
  const keyB = BigInt(dDv.getUint32(4, true)) | 1n;
  const factors = [(keyA * 0x82893933n) & _EDGE_U32, (keyB * 0x82893933n) & _EDGE_U32];
  const terms = _EDGE_CS64_COEFFS.map(([c], idx) => (c * factors[idx % 2]) & _EDGE_U32);
  const offsets = _EDGE_CS64_COEFFS.map(([, o]) => o);
  const prefixed = new Uint8Array(1 + dataU8.length);
  prefixed.set(dataU8, 1);
  const words = _edgeWordsLe4Even(prefixed);
  words.forEach((w, idx) => {
    let term = w * (idx % 2 === 0 ? keyA : keyB);
    let offset = _edgeRol16(w) * (idx % 2 === 0 ? 0xef0569fbn : 0xc31713dbn);
    if (idx === 0) {
      term += 0xf2f90b1an * factors[0];
      offset += 0x0b1a0000n;
    }
    terms.push(term & _EDGE_U32);
    offsets.push(offset & _EDGE_U32);
  });

  let swapAcc = 0n;
  let swapLast = 0n;
  let state = 0n;
  let acc = 0n;
  for (let idx = 0; idx < terms.length; idx += 2) {
    const x = terms[idx];
    const y = terms[idx + 1];
    let t = _edgeRol16((offsets[idx] + x) & _EDGE_U32);
    let q = (t * 0x76f50f34n) & _EDGE_U32;
    swapAcc += (_edgeRol16(q) * 0xc3efea97n + q) & _EDGE_U32;
    t = _edgeRol16((offsets[idx + 1] + y) & _EDGE_U32);
    q = (t * 0x1881ce3cn) & _EDGE_U32;
    swapLast = (_edgeRol16(q) * 0x35bd1ec9n + q) & _EDGE_U32;
    swapAcc = (swapAcc + swapLast) & _EDGE_U32;

    state = (state * keyA + x) & _EDGE_U32;
    state = (_edgeRol16(state) * 0xcf98b111n) & _EDGE_U32;
    state = (_edgeRol16(state) * 0x87085b9fn) & _EDGE_U32;
    state = (_edgeRol16(state) * 0x12ceb96dn) & _EDGE_U32;
    state = (_edgeRol16(state) * 0x257e1d83n) & _EDGE_U32;
    acc += state;
    t = (state * keyB + y) & _EDGE_U32;
    t = (_edgeRol16(t) * 0xa27416f5n) & _EDGE_U32;
    t = (_edgeRol16(t) * 0xd38396ffn) & _EDGE_U32;
    state = (_edgeRol16((_edgeRol16(t) * 0x7c932b89n) & _EDGE_U32) * 0xbfa49f69n) & _EDGE_U32;
    acc = (acc + state) & _EDGE_U32;
  }
  return [(swapLast ^ state) & _EDGE_U32, (swapAcc ^ acc) & _EDGE_U32];
}

function _bytesToHexUpper(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i++) {
    s += u8[i].toString(16).padStart(2, '0');
  }
  return s.toUpperCase();
}

function _randomHex(byteLen = 16) {
  const b = new Uint8Array(byteLen);
  crypto.getRandomValues(b);
  let s = '';
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0');
  return s;
}

export function buildEdgeSecMsGecToken(clientId) {
  let ticks = Math.floor(Date.now() / 1000) + EDGE_TTS_WIN_EPOCH;
  ticks -= ticks % 300;
  const ticks100ns = BigInt(ticks) * 10000000n;
  const strBytes = new TextEncoder().encode(`${ticks100ns.toString()}${clientId}`);
  const digest = _edgeSha256Digest(strBytes);
  const [cs0, cs1] = _edgeCs64Digest(strBytes, digest);
  const csBytes = new Uint8Array(8);
  const csDv = new DataView(csBytes.buffer);
  csDv.setUint32(0, Number(cs0), true);
  csDv.setUint32(4, Number(cs1), true);
  return `${_bytesToHexUpper(csBytes)}-${_bytesToHexUpper(digest)}`;
}

function _escapeSsml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function synthesizeSaudiNeuralOnEdge(text, persona = 'faris', env = {}) {
  const clientId = String(env?.EDGE_TTS_TRUSTED_CLIENT_TOKEN || EDGE_TTS_DEFAULT_CLIENT_ID).trim();
  const gec = buildEdgeSecMsGecToken(clientId);
  const connId = _randomHex(16);
  const muid = _randomHex(16).toUpperCase();
  const httpsWsUrl =
    `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
    `?TrustedClientToken=${encodeURIComponent(clientId)}` +
    `&Sec-MS-GEC=${encodeURIComponent(gec)}` +
    `&Sec-MS-GEC-Version=${encodeURIComponent(EDGE_TTS_GEC_VER)}` +
    `&ConnectionId=${connId}`;

  const wsRes = await fetch(httpsWsUrl, {
    headers: {
      Upgrade: 'websocket',
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${EDGE_TTS_CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${EDGE_TTS_CHROMIUM_MAJOR}.0.0.0`,
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: `muid=${muid};`,
    },
  }).catch(() => null);

  const ws = wsRes?.webSocket;
  if (!ws || typeof ws.accept !== 'function') {
    return null;
  }

  ws.accept();
  const voice = persona === 'faris' ? 'ar-SA-HamedNeural' : 'ar-SA-ZariyahNeural';
  const pitch = persona === 'faris' ? '+0Hz' : '+2Hz';
  const rate = persona === 'faris' ? '+4%' : '+3%';

  return new Promise((resolve) => {
    let settled = false;
    const chunks = [];
    let totalLen = 0;
    const decoder = new TextDecoder();

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // ignore
      }
      resolve(result);
    };

    const timer = setTimeout(() => finish(null), 5200);

    ws.addEventListener('message', (evt) => {
      const data = evt.data;
      if (typeof data === 'string') {
        if (data.includes('Path:turn.end')) {
          if (totalLen < 400) {
            finish(null);
            return;
          }
          const merged = new Uint8Array(totalLen);
          let off = 0;
          for (const c of chunks) {
            merged.set(c, off);
            off += c.byteLength;
          }
          finish(merged.buffer);
        }
      } else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
        const u8 =
          data instanceof ArrayBuffer
            ? new Uint8Array(data)
            : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (u8.byteLength >= 2) {
          const hLen = (u8[0] << 8) | u8[1];
          if (2 + hLen <= u8.byteLength) {
            const hStr = decoder.decode(u8.subarray(2, 2 + hLen));
            if (hStr.includes('Path:audio')) {
              const bodyPart = u8.subarray(2 + hLen);
              if (bodyPart.byteLength > 0) {
                chunks.push(bodyPart);
                totalLen += bodyPart.byteLength;
              }
            }
          }
        }
      }
    });

    ws.addEventListener('error', () => finish(null));
    ws.addEventListener('close', () => {
      if (!settled) finish(null);
    });

    try {
      const reqId = _randomHex(16);
      const nowIso = new Date().toISOString();
      ws.send(
        `X-Timestamp:${nowIso}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`
      );
      const ssml =
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='ar-SA'>` +
        `<voice name='${voice}'><prosody pitch='${pitch}' rate='${rate}' volume='+0%'>${_escapeSsml(text)}</prosody></voice>` +
        `</speak>`;
      ws.send(
        `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${nowIso}\r\nPath:ssml\r\n\r\n${ssml}`
      );
    } catch {
      finish(null);
    }
  });
}

/**
 * RFC 9449 Device-Bound Proof-of-Possession (`DPoP`) Session Binding Service
 * ============================================================================
 * Protects corporate ERP sessions against token theft / infostealer malware:
 * - Generates an asymmetric `ECDSA P-256` (`ES256`) keypair with `extractable: false`
 *   on the private key and stores the handle inside IndexedDB (`kas_erp_crypto_keystore_v1`).
 * - Signs every sensitive API call with a single-use `dpop+jwt` proof binding:
 *     `htm` (HTTP method), `htu` (HTTP URI without query/fragment), `iat`, `jti`,
 *     and optional `ath` (SHA-256 base64url hash of the Bearer access token).
 * - Even if an attacker steals a session cookie or Bearer JWT, they CANNOT sign valid
 *   DPoP proofs from another computer!
 */

import {
  bytesToBase64Url,
  idbGetCryptoObject,
  idbPutCryptoObject,
} from './cryptoVaultService';

const DPOP_KEYPAIR_ID = 'dpop_es256_keypair_v1';

interface StoredDpopKeyRecord {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicJwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string };
  jkt: string;
}

let memoryDpopRecord: StoredDpopKeyRecord | null = null;
let keyInitPromise: Promise<StoredDpopKeyRecord | null> | null = null;

function utf8ToBase64Url(str: string): string {
  return bytesToBase64Url(new TextEncoder().encode(str));
}

async function sha256Base64Url(input: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input)
  );
  return bytesToBase64Url(new Uint8Array(buf));
}

/**
 * Computes RFC 7638 JWK Thumbprint (`jkt`) for a P-256 EC public key:
 * Lexicographical JSON keys: `{"crv":"P-256","kty":"EC","x":"...","y":"..."}`
 */
export async function computeEcJwkThumbprint(jwk: {
  crv: string;
  kty: string;
  x: string;
  y: string;
}): Promise<string> {
  const canonicalJson = `{"crv":"${jwk.crv}","kty":"${jwk.kty}","x":"${jwk.x}","y":"${jwk.y}"}`;
  return sha256Base64Url(canonicalJson);
}

/**
 * Loads or generates the device's non-extractable `ECDSA P-256` DPoP keypair.
 */
export async function getOrCreateDeviceDpopIdentity(): Promise<StoredDpopKeyRecord | null> {
  if (memoryDpopRecord) return memoryDpopRecord;
  if (keyInitPromise) return keyInitPromise;
  if (!globalThis.crypto?.subtle) return null;

  keyInitPromise = (async () => {
    try {
      const existing = await idbGetCryptoObject<StoredDpopKeyRecord>(DPOP_KEYPAIR_ID);
      if (
        existing &&
        existing.privateKey &&
        existing.publicJwk?.x &&
        existing.publicJwk?.y &&
        existing.jkt
      ) {
        memoryDpopRecord = existing;
        return existing;
      }

      // Generate keypair; note Web Crypto generateKey sets extractable on BOTH keys if boolean passed.
      // Wait: if extractable=false on generateKey('ECDSA'), privateKey is non-extractable AND publicKey IS extractable in Web Crypto!
      const pair = await globalThis.crypto.subtle.generateKey(
        { name: 'ECDSA', namedCurve: 'P-256' },
        false, // privateKey.extractable === false, publicKey.extractable === true per W3C WebCrypto spec!
        ['sign', 'verify']
      );

      const exportedPub = await globalThis.crypto.subtle.exportKey('jwk', pair.publicKey);
      if (!exportedPub.x || !exportedPub.y) {
        return null;
      }

      const publicJwk = {
        kty: 'EC' as const,
        crv: 'P-256' as const,
        x: exportedPub.x,
        y: exportedPub.y,
      };
      const jkt = await computeEcJwkThumbprint(publicJwk);

      const record: StoredDpopKeyRecord = {
        privateKey: pair.privateKey,
        publicKey: pair.publicKey,
        publicJwk,
        jkt,
      };

      await idbPutCryptoObject(DPOP_KEYPAIR_ID, record);
      memoryDpopRecord = record;
      return record;
    } catch {
      return null;
    } finally {
      keyInitPromise = null;
    }
  })();

  return keyInitPromise;
}

function normalizeHtuUrl(rawUrl: string): string {
  try {
    const base =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://kas-erp.com';
    const u = new URL(rawUrl, base);
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return rawUrl.split('?')[0].split('#')[0];
  }
}

/**
 * Generates a fresh single-use RFC 9449 `DPoP` JWT proof (`typ: "dpop+jwt"`, `alg: "ES256"`).
 */
export async function createDpopProof(params: {
  method: string;
  url: string;
  accessToken?: string;
  nowEpochSeconds?: number;
}): Promise<{ proof: string; jkt: string } | null> {
  const identity = await getOrCreateDeviceDpopIdentity();
  if (!identity) return null;

  const header = {
    typ: 'dpop+jwt',
    alg: 'ES256',
    jwk: identity.publicJwk,
  };

  const randBytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(randBytes);
  const jti = bytesToBase64Url(randBytes);
  const iat = params.nowEpochSeconds ?? Math.floor(Date.now() / 1000);

  const payload: Record<string, unknown> = {
    jti,
    htm: params.method.toUpperCase(),
    htu: normalizeHtuUrl(params.url),
    iat,
  };

  if (params.accessToken) {
    payload.ath = await sha256Base64Url(params.accessToken);
  }

  const encodedHeader = utf8ToBase64Url(JSON.stringify(header));
  const encodedPayload = utf8ToBase64Url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signatureBuf = await globalThis.crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    identity.privateKey,
    new TextEncoder().encode(signingInput)
  );

  const encodedSig = bytesToBase64Url(new Uint8Array(signatureBuf));
  return {
    proof: `${signingInput}.${encodedSig}`,
    jkt: identity.jkt,
  };
}

/**
 * Drop-in `fetch` wrapper that attaches `DPoP` and `X-Device-Jkt` cryptographic headers.
 */
export async function fetchWithDeviceBoundDpop(
  input: string | URL,
  init: RequestInit = {},
  options?: { accessToken?: string; fetchImpl?: typeof fetch }
): Promise<Response> {
  const urlStr = typeof input === 'string' ? input : input.toString();
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers || {});

  const dpop = await createDpopProof({
    method,
    url: urlStr,
    accessToken: options?.accessToken,
  });

  if (dpop) {
    headers.set('DPoP', dpop.proof);
    headers.set('X-Device-Jkt', dpop.jkt);
  }
  if (options?.accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `DPoP ${options.accessToken}`);
  }

  const fn = options?.fetchImpl ?? fetch;
  return fn(urlStr, { ...init, headers });
}

export function resetDpopIdentityForTests(): void {
  memoryDpopRecord = null;
  keyInitPromise = null;
}

if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
  void getOrCreateDeviceDpopIdentity();
}

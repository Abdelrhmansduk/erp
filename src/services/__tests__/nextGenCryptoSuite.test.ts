import { beforeEach, describe, expect, it } from 'vitest';
import {
  decryptAes256Gcm,
  encryptAes256Gcm,
  getMasterCryptoKeyForInspection,
  initBrowserCryptoVault,
  loadEncryptedVaultItem,
  resetCryptoVaultForTests,
  saveEncryptedVaultItem,
} from '../cryptoVaultService';
import {
  createDpopProof,
  getOrCreateDeviceDpopIdentity,
  resetDpopIdentityForTests,
} from '../dpopSessionBindingService';
import {
  computeSearchBlindIndex,
  isBlindIndexToken,
  isEncryptedVaultField,
  protectSensitiveFields,
  revealSensitiveFields,
  verifyDeviceDpopBindingWithEdge,
} from '../fieldEncryptionVaultClient';
import { decryptStoragePayload, encryptStoragePayload } from '../../utils/securitySanitizers';
import {
  buildKasEdgeSessionCookie,
  handleEdgeFieldVaultAction,
  requireAuthorizedKasSession,
  verifyEdgeDpopProof,
  // @ts-expect-error - Pure ESM Cloudflare Worker module has no .mjs ambient module entry in tsconfig
} from '../../../cloudflare/edge-worker.mjs';

describe('Next-Gen Cryptography Suite (AES-256-GCM Vault + DPoP ES256 + HKDF Field Vault + Blind Index)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetCryptoVaultForTests();
    resetDpopIdentityForTests();
  });

  it('provisions a non-extractable 256-bit AES-GCM master key that forbids exportKey()', async () => {
    const masterKey = await getMasterCryptoKeyForInspection();
    expect(masterKey).not.toBeNull();
    expect(masterKey!.extractable).toBe(false);
    expect(masterKey!.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });

    // Any XSS attempt to export raw key material must throw InvalidAccessError
    await expect(globalThis.crypto.subtle.exportKey('raw', masterKey!)).rejects.toThrow();
  });

  it('encrypts & decrypts with AES-256-GCM (ENC2:GCM:) and rejects ciphertext or AAD tampering', async () => {
    const secretJson = JSON.stringify({
      iban: 'SA4420000001234567891234',
      nationalId: '1098765432',
      salary: '18500 ⃁',
    });
    const cipher = await encryptAes256Gcm(secretJson, 'kas-hr-payroll');
    expect(cipher.startsWith('ENC2:GCM:')).toBe(true);
    expect(cipher).not.toContain('SA4420000001234567891234');

    const roundtrip = await decryptAes256Gcm(cipher, 'kas-hr-payroll');
    expect(roundtrip).toBe(secretJson);

    // Wrong AAD context must fail GCM tag verification
    await expect(decryptAes256Gcm(cipher, 'wrong-context')).rejects.toThrow();

    // Flipping a byte inside the ciphertext/GCM auth tag must fail GCM authentication
    const midIdx = cipher.length - 6;
    const replacementChar = cipher[midIdx] === 'A' ? 'Z' : 'A';
    const tampered = cipher.slice(0, midIdx) + replacementChar + cipher.slice(midIdx + 1);
    await expect(decryptAes256Gcm(tampered, 'kas-hr-payroll')).rejects.toThrow();

    await saveEncryptedVaultItem('kas_test_secret_item', 'TOP_SECRET_VALUE');
    expect(localStorage.getItem('kas_test_secret_item')?.startsWith('ENC2:GCM:')).toBe(true);
    expect(await loadEncryptedVaultItem('kas_test_secret_item')).toBe('TOP_SECRET_VALUE');
  });

  it('upgrades synchronous encryptStoragePayload to authenticated ENC2S: once vault unlocks while preserving ENC1: compatibility', async () => {
    // 1. Capture a legacy ENC1: payload before vault initialization
    const legacyPlain = JSON.stringify({ legacyUser: 'hr@kas.sa', company_id: 'HQ' });
    const legacyEnc1 = encryptStoragePayload(legacyPlain);
    expect(legacyEnc1.startsWith('ENC1:')).toBe(true);

    // 2. Unlock the non-extractable AES-256-GCM device subkey
    const ready = await initBrowserCryptoVault();
    expect(ready).toBe(true);

    // 3. New payloads now automatically upgrade to ENC2S:<nonceHex>:<tagHex>:<cipherB64>
    const modernPlain = JSON.stringify({ token: 'jwt-bound-secret', company_id: 'SAF' });
    const modernEnc2 = encryptStoragePayload(modernPlain);
    expect(modernEnc2.startsWith('ENC2S:')).toBe(true);
    expect(modernEnc2).not.toContain('jwt-bound-secret');
    expect(decryptStoragePayload(modernEnc2)).toBe(modernPlain);

    // 4. Tampering with the ciphertext or MAC tag is strictly rejected (returns null)
    const parts = modernEnc2.split(':');
    const badTag = (parts[2][0] === '0' ? 'f' : '0') + parts[2].slice(1);
    const forged = `${parts[0]}:${parts[1]}:${badTag}:${parts[3]}`;
    expect(decryptStoragePayload(forged)).toBeNull();

    // 5. Legacy ENC1: and plain JSON remain 100% readable without data loss
    expect(decryptStoragePayload(legacyEnc1)).toBe(legacyPlain);
    expect(decryptStoragePayload('{"plain":true}')).toBe('{"plain":true}');
  });

  it('generates non-extractable ECDSA P-256 DPoP proofs (RFC 9449), verifies signatures on Edge, and blocks replay attacks', async () => {
    const identity = await getOrCreateDeviceDpopIdentity();
    expect(identity).not.toBeNull();
    expect(identity!.privateKey.extractable).toBe(false);

    // Exporting private key must be blocked by WebCrypto
    await expect(globalThis.crypto.subtle.exportKey('jwk', identity!.privateKey)).rejects.toThrow();

    const proofObj = await createDpopProof({
      method: 'POST',
      url: 'https://kas-erp.com/api/crypto/verify-dpop',
      accessToken: 'sample-jwt-access-token',
    });
    expect(proofObj).not.toBeNull();

    // First verification succeeds and returns matching RFC 7638 JWK thumbprint
    const verified1 = await verifyEdgeDpopProof({
      dpopHeader: proofObj!.proof,
      method: 'POST',
      requestUrl: 'https://kas-erp.com/api/crypto/verify-dpop',
      expectedAccessToken: 'sample-jwt-access-token',
    });
    expect(verified1.ok).toBe(true);
    expect(verified1.jkt).toBe(proofObj!.jkt);

    // Replaying the EXACT same proof (`jti`) must be rejected immediately
    const replayAttempt = await verifyEdgeDpopProof({
      dpopHeader: proofObj!.proof,
      method: 'POST',
      requestUrl: 'https://kas-erp.com/api/crypto/verify-dpop',
      expectedAccessToken: 'sample-jwt-access-token',
    });
    expect(replayAttempt.ok).toBe(false);
    expect(replayAttempt.error).toBe('dpop_replay_detected');
  });

  it('protects PII fields via DPoP-bound Edge HKDF + AES-256-GCM, enforces strict tenant isolation, and computes searchable Blind Indexes', async () => {
    const testMasterSecret = 'unit-test-ephemeral-256bit-master-secret-key-2026-only';

    // Wire mock fetch directly into the real Edge Worker DPoP + Field Vault handlers
    const edgeMockFetch: typeof fetch = async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const fullUrl = new URL(urlStr, 'https://kas-erp.com').toString();
      const headers = new Headers(init?.headers || {});
      const dpopRes = await verifyEdgeDpopProof({
        dpopHeader: headers.get('DPoP') || '',
        method: init?.method || 'POST',
        requestUrl: fullUrl,
      });
      if (!dpopRes.ok) {
        return new Response(JSON.stringify({ ok: false, error: dpopRes.error }), { status: 401 });
      }
      if (fullUrl.endsWith('/api/crypto/verify-dpop')) {
        return new Response(
          JSON.stringify({ ok: true, verified: true, jkt: dpopRes.jkt, replayProtected: true }),
          { status: 200 }
        );
      }
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const out = await handleEdgeFieldVaultAction({
        masterSecret: testMasterSecret,
        action: body.action,
        companyId: body.companyId,
        fields: body.fields,
      });
      const { status, ...json } = out;
      return new Response(JSON.stringify({ ...json, dpopJkt: dpopRes.jkt }), { status });
    };

    const dpopCheck = await verifyDeviceDpopBindingWithEdge({ fetchImpl: edgeMockFetch });
    expect(dpopCheck.ok).toBe(true);
    expect(dpopCheck.jkt).toBeTruthy();

    const protectedSaf = await protectSensitiveFields({
      companyId: 'SAF',
      fields: {
        national_id: '1098-765-432',
        iban: 'SA44 2000 0001 2345 6789 1234',
      },
      fetchImpl: edgeMockFetch,
    });
    expect(protectedSaf.ok).toBe(true);
    const nidCipher = protectedSaf.results!.national_id.ciphertext;
    const nidBlindIdx = protectedSaf.results!.national_id.blindIndex;

    expect(isEncryptedVaultField(nidCipher)).toBe(true);
    expect(nidCipher.startsWith('KASV2:GCM:SAF:')).toBe(true);
    expect(isBlindIndexToken(nidBlindIdx)).toBe(true);

    // Blind index normalizes hyphens/spaces so exact search finds the encrypted record
    const searchIdx = await computeSearchBlindIndex({
      companyId: 'SAF',
      fieldName: 'national_id',
      searchValue: '1098765432',
      fetchImpl: edgeMockFetch,
    });
    expect(searchIdx.ok).toBe(true);
    expect(searchIdx.blindIndex).toBe(nidBlindIdx);

    // Authorized tenant ('SAF') reveals plaintext cleanly
    const revealedSaf = await revealSensitiveFields({
      companyId: 'SAF',
      fields: {
        national_id: nidCipher,
        iban: protectedSaf.results!.iban.ciphertext,
      },
      fetchImpl: edgeMockFetch,
    });
    expect(revealedSaf.ok).toBe(true);
    expect(revealedSaf.results!.national_id.plaintext).toBe('1098-765-432');
    expect(revealedSaf.results!.iban.plaintext).toBe('SA44 2000 0001 2345 6789 1234');

    // Cross-tenant isolation: Company 'YAQ' attempting to decrypt Company 'SAF' ciphertext MUST fail (403)!
    const crossTenantAttempt = await revealSensitiveFields({
      companyId: 'YAQ',
      fields: { national_id: nidCipher },
      fetchImpl: edgeMockFetch,
    });
    expect(crossTenantAttempt.ok).toBe(false);
    expect(crossTenantAttempt.error).toContain('cross_tenant_decryption_denied');
  });

  it('falls back to HMAC-signed kas_edge_session cookie when Authorization Bearer JWT is expired or rotated', async () => {
    const mockEnv = {
      ERP_FIELD_MASTER_KEY: 'test-edge-hmac-secret-key-2026-32bytes!',
      SUPABASE_URL: 'https://mock.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'svc-key',
    };
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: 'Invalid JWT' }), { status: 401 })) as typeof fetch;

    try {
      // 1. Stale Bearer JWT WITHOUT Edge cookie -> strictly 401 invalid_or_expired_jwt
      const reqNoCookie = new Request('https://kas-erp.com/api/hospitality-admin', {
        method: 'POST',
        headers: { Authorization: 'Bearer staleHeader.stalePayload.staleSig' },
      });
      const denied = await requireAuthorizedKasSession(reqNoCookie, mockEnv);
      expect(denied.authorized).toBe(false);
      expect(denied.status).toBe(401);
      expect(denied.error).toBe('invalid_or_expired_jwt');

      // 2. Stale Bearer JWT WITH valid HMAC kas_edge_session cookie -> falls through and authorizes cleanly!
      const setCookieHeader = await buildKasEdgeSessionCookie(
        mockEnv,
        'https://kas-erp.com/api/auth/supabase-session',
        { email: 'a.salif.dev@kas.sa', companyId: 'all' }
      );
      const cookiePair = setCookieHeader.split(';')[0];
      const reqWithCookie = new Request('https://kas-erp.com/api/hospitality-admin', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer staleHeader.stalePayload.staleSig',
          Cookie: cookiePair,
        },
      });
      const allowed = await requireAuthorizedKasSession(reqWithCookie, mockEnv);
      expect(allowed.authorized).toBe(true);
      expect(allowed.method).toBe('edge_session_cookie');
      expect(allowed.email).toBe('a.salif.dev@kas.sa');
      expect(allowed.companyId).toBe('all');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

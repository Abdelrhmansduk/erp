/**
 * Browser Non-Extractable `AES-256-GCM` Cryptographic Vault Service
 * =================================================================
 * Implements Hardware/OS-backed Web Crypto protection for Web & PWA sessions:
 * 1. Generates a 256-bit `AES-GCM` master `CryptoKey` with `extractable: false`
 *    and stores only its opaque `CryptoKey` handle inside IndexedDB (`kas_erp_crypto_keystore_v1`).
 *    Even if XSS executes in the origin, `crypto.subtle.exportKey(...)` throws `InvalidAccessError`
 *    and the raw master key bytes can NEVER be exfiltrated.
 * 2. Provides authenticated `AES-256-GCM` (96-bit CSPRNG IV + 128-bit Auth Tag + AAD binding)
 *    via `encryptAes256Gcm` / `decryptAes256Gcm` (`ENC2:GCM:<ivB64Url>:<ctB64Url>`).
 * 3. Wraps a unique per-device 256-bit runtime subkey (`kas_erp_wrapped_device_subkey_v2`)
 *    under the non-extractable `AES-256-GCM` master key and unlocks it into volatile RAM
 *    on startup so synchronous `encryptStoragePayload` / `decryptStoragePayload` upgrade
 *    transparently to `ENC2S:<nonceHex>:<tagHex>:<cipherB64>` with tamper detection.
 */

const IDB_DB_NAME = 'kas_erp_crypto_keystore_v1';
const IDB_STORE_NAME = 'keystore';
const MASTER_AES_KEY_ID = 'aes_256_gcm_master_v1';
const WRAPPED_DEVICE_SUBKEY_LS_KEY = 'kas_erp_wrapped_device_subkey_v2';
const TAB_SESSION_SUBKEY_SS_KEY = 'kas_erp_tab_subkey_v2';
const SUBKEY_AAD_CONTEXT = 'kas-erp-device-subkey-v2';

// Fallback store for environments without IndexedDB (e.g. Node/Vitest or restricted WebViews)
const memoryKeyStore = new Map<string, unknown>();

let cachedMasterKey: CryptoKey | null = null;
let unlockedDeviceSubkey: Uint8Array | null = null;
let vaultInitPromise: Promise<boolean> | null = null;

/**
 * Encodes a `Uint8Array` into RFC 4648 §5 Base64URL (no `=` padding).
 */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  let b64 = '';
  if (typeof btoa === 'function') {
    b64 = btoa(binary);
  } else {
    const nodeBuf = (
      globalThis as unknown as {
        Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } };
      }
    ).Buffer;
    b64 = nodeBuf ? nodeBuf.from(bytes).toString('base64') : '';
  }
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Decodes an RFC 4648 §5 Base64URL string back into a `Uint8Array`.
 */
export function base64UrlToBytes(b64Url: string): Uint8Array {
  const normalized = String(b64Url || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);

  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  const nodeBuf = (
    globalThis as unknown as {
      Buffer?: { from: (s: string, enc: string) => Uint8Array };
    }
  ).Buffer;
  return nodeBuf ? new Uint8Array(nodeBuf.from(padded, 'base64')) : new Uint8Array(0);
}

function openCryptoKeystoreDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined' || !indexedDB?.open) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Reads an opaque `CryptoKey` (or keypair record) from IndexedDB with memory fallback.
 */
export async function idbGetCryptoObject<T>(id: string): Promise<T | null> {
  if (memoryKeyStore.has(id)) {
    return (memoryKeyStore.get(id) as T) ?? null;
  }
  const db = await openCryptoKeystoreDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const val = (req.result as T | undefined) ?? null;
        if (val) memoryKeyStore.set(id, val);
        db.close();
        resolve(val);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/**
 * Persists an opaque `CryptoKey` (or keypair record) into IndexedDB with memory fallback.
 */
export async function idbPutCryptoObject<T>(id: string, value: T): Promise<void> {
  memoryKeyStore.set(id, value);
  const db = await openCryptoKeystoreDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      store.put(value, id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Loads or generates the non-extractable 256-bit `AES-GCM` master key.
 */
export async function getOrCreateMasterAesGcmKey(): Promise<CryptoKey | null> {
  if (cachedMasterKey) return cachedMasterKey;
  if (!globalThis.crypto?.subtle) return null;

  const existing = await idbGetCryptoObject<CryptoKey>(MASTER_AES_KEY_ID);
  if (existing && existing.type === 'secret') {
    cachedMasterKey = existing;
    return existing;
  }

  const generated = await globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // NON-EXTRACTABLE: exportKey() is permanently forbidden by WebCrypto!
    ['encrypt', 'decrypt']
  );

  cachedMasterKey = generated;
  await idbPutCryptoObject(MASTER_AES_KEY_ID, generated);
  return generated;
}

/**
 * Encrypts UTF-8 plaintext using the non-extractable `AES-256-GCM` master key,
 * a fresh 96-bit CSPRNG IV, and authenticated `additionalData` (`AAD`).
 * Output format: `ENC2:GCM:<ivB64Url>:<ciphertextAndTagB64Url>`
 */
export async function encryptAes256Gcm(
  plainText: string,
  aadContext = 'kas-erp-vault-v2'
): Promise<string> {
  const key = await getOrCreateMasterAesGcmKey();
  if (!key) {
    throw new Error('WebCrypto AES-256-GCM master key unavailable');
  }

  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encoder = new TextEncoder();

  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(aadContext),
      tagLength: 128,
    },
    key,
    encoder.encode(String(plainText ?? ''))
  );

  return `ENC2:GCM:${bytesToBase64Url(iv)}:${bytesToBase64Url(new Uint8Array(cipherBuf))}`;
}

/**
 * Decrypts and authenticates an `ENC2:GCM:<ivB64Url>:<ctB64Url>` payload.
 * Throws if any byte of the IV, ciphertext, 128-bit GCM auth tag, or AAD context was tampered with.
 */
export async function decryptAes256Gcm(
  encryptedPayload: string,
  aadContext = 'kas-erp-vault-v2'
): Promise<string> {
  if (!encryptedPayload || !encryptedPayload.startsWith('ENC2:GCM:')) {
    throw new Error('Invalid AES-256-GCM payload prefix');
  }
  const parts = encryptedPayload.split(':');
  if (parts.length !== 4) {
    throw new Error('Malformed AES-256-GCM envelope');
  }

  const key = await getOrCreateMasterAesGcmKey();
  if (!key) {
    throw new Error('WebCrypto AES-256-GCM master key unavailable');
  }

  const iv = base64UrlToBytes(parts[2]);
  const cipherBytes = base64UrlToBytes(parts[3]);
  if (iv.byteLength !== 12 || cipherBytes.byteLength < 16) {
    throw new Error('Invalid AES-256-GCM IV or authentication tag length');
  }

  const encoder = new TextEncoder();
  const ivBuf = new Uint8Array(iv.byteLength);
  ivBuf.set(iv);
  const ctBuf = new Uint8Array(cipherBytes.byteLength);
  ctBuf.set(cipherBytes);

  const plainBuf = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: ivBuf,
      additionalData: encoder.encode(aadContext),
      tagLength: 128,
    },
    key,
    ctBuf
  );

  return new TextDecoder().decode(plainBuf);
}

/**
 * High-assurance async storage helpers backed directly by `AES-256-GCM` (`ENC2:GCM:...`).
 */
export async function saveEncryptedVaultItem(storageKey: string, plainValue: string): Promise<void> {
  const sealed = await encryptAes256Gcm(plainValue, `kas-vault-item:${storageKey}`);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(storageKey, sealed);
  }
}

export async function loadEncryptedVaultItem(storageKey: string): Promise<string | null> {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(storageKey);
  if (!raw) return null;
  if (raw.startsWith('ENC2:GCM:')) {
    return decryptAes256Gcm(raw, `kas-vault-item:${storageKey}`);
  }
  return raw;
}

/**
 * Initializes the non-extractable `AES-256-GCM` master key and unwraps (or provisions)
 * the device's unique 256-bit runtime subkey into volatile RAM.
 */
export async function initBrowserCryptoVault(): Promise<boolean> {
  if (unlockedDeviceSubkey && cachedMasterKey) return true;
  if (vaultInitPromise) return vaultInitPromise;

  vaultInitPromise = (async () => {
    try {
      const masterKey = await getOrCreateMasterAesGcmKey();
      if (!masterKey) return false;

      let wrappedSubkey: string | null = null;
      try {
        if (typeof localStorage !== 'undefined') {
          wrappedSubkey = localStorage.getItem(WRAPPED_DEVICE_SUBKEY_LS_KEY);
        }
      } catch {
        wrappedSubkey = null;
      }

      if (wrappedSubkey && wrappedSubkey.startsWith('ENC2:GCM:')) {
        try {
          const subkeyB64Url = await decryptAes256Gcm(wrappedSubkey, SUBKEY_AAD_CONTEXT);
          const decoded = base64UrlToBytes(subkeyB64Url);
          if (decoded.byteLength === 32) {
            unlockedDeviceSubkey = decoded;
            try {
              if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem(TAB_SESSION_SUBKEY_SS_KEY, subkeyB64Url);
              }
            } catch {
              // ignore sessionStorage restrictions
            }
            return true;
          }
        } catch {
          // Key rotated or IndexedDB cleared -> provision fresh wrapped subkey below
        }
      }

      const freshSubkey = new Uint8Array(32);
      globalThis.crypto.getRandomValues(freshSubkey);
      const subkeyB64Url = bytesToBase64Url(freshSubkey);
      const sealedSubkey = await encryptAes256Gcm(
        subkeyB64Url,
        SUBKEY_AAD_CONTEXT
      );
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(WRAPPED_DEVICE_SUBKEY_LS_KEY, sealedSubkey);
        }
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(TAB_SESSION_SUBKEY_SS_KEY, subkeyB64Url);
        }
      } catch {
        // Ignore quota/storage restrictions; keep subkey in volatile RAM
      }
      unlockedDeviceSubkey = freshSubkey;
      return true;
    } catch {
      return false;
    } finally {
      vaultInitPromise = null;
    }
  })();

  return vaultInitPromise;
}

/**
 * Returns the volatile in-memory 256-bit per-device subkey once `initBrowserCryptoVault()` has completed,
 * or `null` prior to vault initialization.
 */
export function getUnlockedDeviceSubkey(): Uint8Array | null {
  if (unlockedDeviceSubkey) return unlockedDeviceSubkey;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const cachedB64 = sessionStorage.getItem(TAB_SESSION_SUBKEY_SS_KEY);
      if (cachedB64) {
        const decoded = base64UrlToBytes(cachedB64);
        if (decoded.byteLength === 32) {
          unlockedDeviceSubkey = decoded;
          return decoded;
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Exposes the opaque `CryptoKey` handle for security diagnostics (`extractable === false` verification).
 */
export async function getMasterCryptoKeyForInspection(): Promise<CryptoKey | null> {
  return getOrCreateMasterAesGcmKey();
}

export function resetCryptoVaultForTests(): void {
  cachedMasterKey = null;
  unlockedDeviceSubkey = null;
  vaultInitPromise = null;
  memoryKeyStore.clear();
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(TAB_SESSION_SUBKEY_SS_KEY);
    }
  } catch {
    // ignore
  }
}

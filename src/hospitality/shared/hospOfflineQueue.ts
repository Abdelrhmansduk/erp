/**
 * IndexedDB offline queue (`kas_hosp_offline_v1`) for Hospitality tablets.
 *
 * When Wi-Fi / internet drops in an office, order creations, add-on rounds,
 * KDS item updates, and delivery updates are stored sequentially with their
 * idempotent `client_request_id` and flushed automatically upon reconnection.
 */

export interface HospQueuedAction {
  id: string;
  createdAt: number;
  payload: Record<string, unknown>;
}

const DB_NAME = 'kas_hosp_offline_v1';
const STORE_NAME = 'actions';
const FALLBACK_KEY = 'kas_hosp_offline_fallback_v1';

type Listener = (count: number) => void;
const listeners = new Set<Listener>();
let flushing = false;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readFallback(): HospQueuedAction[] {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    return raw ? (JSON.parse(raw) as HospQueuedAction[]) : [];
  } catch {
    return [];
  }
}

function writeFallback(rows: HospQueuedAction[]): void {
  try {
    if (rows.length === 0) localStorage.removeItem(FALLBACK_KEY);
    else localStorage.setItem(FALLBACK_KEY, JSON.stringify(rows));
  } catch {
    // ignore
  }
}

export async function listQueuedHospitalityActions(): Promise<HospQueuedAction[]> {
  const db = await openDb();
  if (!db) return readFallback().sort((a, b) => a.createdAt - b.createdAt);
  return new Promise(resolve => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      db.close();
      const rows = (req.result as HospQueuedAction[]) ?? [];
      resolve(rows.sort((a, b) => a.createdAt - b.createdAt));
    };
    req.onerror = () => {
      db.close();
      resolve([]);
    };
  });
}

async function notifyCount(): Promise<number> {
  const rows = await listQueuedHospitalityActions();
  listeners.forEach(fn => fn(rows.length));
  return rows.length;
}

export function subscribeOfflineQueueCount(fn: Listener): () => void {
  listeners.add(fn);
  void listQueuedHospitalityActions().then(rows => fn(rows.length));
  return () => {
    listeners.delete(fn);
  };
}

export async function enqueueHospitalityAction(payload: Record<string, unknown>, id?: string): Promise<HospQueuedAction> {
  const entry: HospQueuedAction = {
    id: id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`),
    createdAt: Date.now(),
    payload,
  };
  const db = await openDb();
  if (!db) {
    const rows = readFallback().filter(r => r.id !== entry.id);
    rows.push(entry);
    writeFallback(rows);
    await notifyCount();
    return entry;
  }
  await new Promise<void>(resolve => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
  await notifyCount();
  return entry;
}

export async function removeQueuedHospitalityAction(id: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    writeFallback(readFallback().filter(r => r.id !== id));
    await notifyCount();
    return;
  }
  await new Promise<void>(resolve => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
  await notifyCount();
}

export async function flushHospitalityOfflineQueue(
  sender: (payload: Record<string, unknown>) => Promise<unknown>,
  isNetworkError: (err: unknown) => boolean
): Promise<{ sent: number; remaining: number }> {
  if (flushing) {
    const rows = await listQueuedHospitalityActions();
    return { sent: 0, remaining: rows.length };
  }
  flushing = true;
  let sent = 0;
  try {
    const rows = await listQueuedHospitalityActions();
    for (const row of rows) {
      try {
        await sender(row.payload);
        await removeQueuedHospitalityAction(row.id);
        sent += 1;
      } catch (err) {
        if (isNetworkError(err)) {
          break; // Still offline; preserve order and retry later
        }
        // Business validation failure (e.g. item became unavailable); drop so queue doesn't jam
        await removeQueuedHospitalityAction(row.id);
      }
    }
    const remaining = await notifyCount();
    return { sent, remaining };
  } finally {
    flushing = false;
  }
}

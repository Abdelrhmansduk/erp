/**
 * Tablet-side Edge Gateway & Realtime client for `cafe.kas-erp.com`.
 *
 * Tablets never hold a Supabase Auth session. Every mutation/query runs through
 * `/api/hospitality-device` with the device's secret token, and failed network
 * mutations enqueue automatically into IndexedDB (`hospOfflineQueue.ts`).
 */
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type {
  HospBootstrap,
  HospDeliveryQueue,
  HospGuestSessionSummary,
  HospLocationState,
  HospOrderDraftItem,
  HospOrderItemStatus,
  HospOrderSerialized,
  HospPairResult,
  HospServiceRequestType,
  HospStationQueue,
} from '../../types/hospitality';
import { classifyHospError, normalizeClaimCode, normalizePairingCode } from './hospitalityLogic';
import { enqueueHospitalityAction, flushHospitalityOfflineQueue } from './hospOfflineQueue';

export const HOSP_APP_VERSION = '0.2.0';
const TOKEN_STORAGE_KEY = 'kas-hosp-device-token';
const SESSION_STORAGE_KEY = 'kas-hosp-guest-session-id';

export class HospDeviceRevokedError extends Error {
  constructor(message = 'hosp: device revoked or unknown') {
    super(message);
    this.name = 'HospDeviceRevokedError';
  }
}

let client: SupabaseClient | null = null;

export function getHospClient(): SupabaseClient {
  if (client) return client;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) {
    throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not configured for the hospitality app.');
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'kas-hosp-anon' },
    realtime: { params: { eventsPerSecond: 8 } },
  });
  return client;
}

export function readDeviceToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeDeviceToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function readStoredSessionId(): string | null {
  try {
    return sessionStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeStoredSessionId(sessionId: string | null): void {
  try {
    if (sessionId) sessionStorage.setItem(SESSION_STORAGE_KEY, sessionId);
    else sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function forgetDevice(): void {
  writeDeviceToken(null);
  writeStoredSessionId(null);
}

function requireToken(): string {
  const token = readDeviceToken();
  if (!token) throw new HospDeviceRevokedError('hosp: no device token');
  return token;
}

function isNetworkFailure(err: unknown): boolean {
  return classifyHospError(err) === 'network';
}

async function callDeviceGateway<T>(body: Record<string, unknown>): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch('/api/hospitality-device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(`network: ${err instanceof Error ? err.message : String(err)}`);
  }

  const payload = (await resp.json().catch(() => null)) as { ok?: boolean; data?: T; error?: string } | null;
  if (!resp.ok || !payload || payload.ok === false) {
    const message = payload?.error || (resp.status >= 502 ? `network: HTTP ${resp.status}` : `HTTP ${resp.status}`);
    if (classifyHospError(message) === 'revoked') {
      writeDeviceToken(null);
      throw new HospDeviceRevokedError(message);
    }
    throw new Error(message);
  }
  return payload.data as T;
}

export async function flushDeviceOfflineQueue(): Promise<{ sent: number; remaining: number }> {
  const token = readDeviceToken();
  if (!token) return { sent: 0, remaining: 0 };
  return flushHospitalityOfflineQueue(
    payload => callDeviceGateway({ ...payload, token }),
    isNetworkFailure
  );
}

/* ---------- Device lifecycle ---------- */

export interface HospDeviceClaimSession {
  code: string;
  claimSecret: string;
  expires_at: string;
}

export interface HospDeviceClaimPollResult {
  status: 'waiting' | 'approved' | 'expired';
  pairing_code?: string;
  expires_at?: string;
}

function generateClaimSecretHex(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function startDeviceClaim(): Promise<HospDeviceClaimSession> {
  const claimSecret = generateClaimSecretHex();
  const res = await callDeviceGateway<{ code: string; expires_at: string }>({
    action: 'start_claim',
    claimSecret,
    appVersion: HOSP_APP_VERSION,
  });
  return {
    code: normalizeClaimCode(res.code),
    claimSecret,
    expires_at: res.expires_at,
  };
}

export async function pollDeviceClaim(code: string, claimSecret: string): Promise<HospDeviceClaimPollResult> {
  return callDeviceGateway<HospDeviceClaimPollResult>({
    action: 'poll_claim',
    code: normalizeClaimCode(code),
    claimSecret,
  });
}

export async function pairDevice(code: string): Promise<HospBootstrap> {
  const result = await callDeviceGateway<HospPairResult>({
    action: 'pair',
    code: normalizePairingCode(code),
    appVersion: HOSP_APP_VERSION,
  });
  writeDeviceToken(result.device_token);
  writeStoredSessionId(null);
  const { device_token: _omit, ...bootstrap } = result;
  void _omit;
  return bootstrap;
}

export async function bootstrapDevice(): Promise<HospBootstrap> {
  const token = requireToken();
  return callDeviceGateway<HospBootstrap>({ action: 'bootstrap', token, appVersion: HOSP_APP_VERSION });
}

export async function sendHeartbeat(): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'heartbeat', token, appVersion: HOSP_APP_VERSION });
}

/* ---------- Location (Visitor) Tablet ---------- */

export async function startGuestSession(guestName?: string | null, guestCount = 1): Promise<HospGuestSessionSummary> {
  const token = requireToken();
  const session = await callDeviceGateway<HospGuestSessionSummary>({
    action: 'start_session',
    token,
    guestName: guestName ?? null,
    guestCount,
  });
  writeStoredSessionId(session.id);
  return session;
}

export async function endGuestSession(sessionId: string): Promise<{ ok: boolean; open_orders?: number }> {
  const token = requireToken();
  const res = await callDeviceGateway<{ ok: boolean; open_orders?: number }>({
    action: 'end_session',
    token,
    sessionId,
  });
  if (res.ok) writeStoredSessionId(null);
  return res;
}

export async function fetchLocationState(sessionId?: string | null): Promise<HospLocationState> {
  const token = requireToken();
  const state = await callDeviceGateway<HospLocationState>({
    action: 'location_state',
    token,
    sessionId: sessionId ?? readStoredSessionId(),
  });
  if (state.session?.id) writeStoredSessionId(state.session.id);
  return state;
}

export async function submitVisitorOrder(input: {
  items: HospOrderDraftItem[];
  sessionId?: string | null;
  scheduledFor?: string | null;
  note?: string | null;
  guestName?: string | null;
}): Promise<{ order: HospOrderSerialized | null; queuedOffline: boolean; clientRequestId: string }> {
  const token = requireToken();
  const clientRequestId = crypto.randomUUID();
  const payload = {
    action: 'create_order',
    clientRequestId,
    items: input.items,
    sessionId: input.sessionId ?? readStoredSessionId(),
    scheduledFor: input.scheduledFor ?? null,
    note: input.note ?? null,
    guestName: input.guestName ?? null,
  };
  try {
    const order = await callDeviceGateway<HospOrderSerialized>({ ...payload, token });
    if (order.session_id) writeStoredSessionId(order.session_id);
    return { order, queuedOffline: false, clientRequestId };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload, clientRequestId);
      return { order: null, queuedOffline: true, clientRequestId };
    }
    throw err;
  }
}

export async function submitOrderRound(input: {
  orderId: string;
  items: HospOrderDraftItem[];
}): Promise<{ order: HospOrderSerialized | null; queuedOffline: boolean }> {
  const token = requireToken();
  const clientRequestId = crypto.randomUUID();
  const payload = {
    action: 'add_round',
    orderId: input.orderId,
    clientRequestId,
    items: input.items,
  };
  try {
    const order = await callDeviceGateway<HospOrderSerialized>({ ...payload, token });
    return { order, queuedOffline: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload, clientRequestId);
      return { order: null, queuedOffline: true };
    }
    throw err;
  }
}

export async function requestOrderCancel(orderId: string, reason?: string): Promise<HospOrderSerialized> {
  const token = requireToken();
  return callDeviceGateway<HospOrderSerialized>({ action: 'request_cancel', token, orderId, reason: reason ?? null });
}

export async function acknowledgeApology(orderId: string): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'ack_apology', token, orderId });
}

export async function submitServiceRequest(input: {
  serviceType: HospServiceRequestType;
  note?: string | null;
  sessionId?: string | null;
}): Promise<{ queuedOffline: boolean }> {
  const token = requireToken();
  const clientRequestId = crypto.randomUUID();
  const payload = {
    action: 'create_service_request',
    clientRequestId,
    serviceType: input.serviceType,
    note: input.note ?? null,
    sessionId: input.sessionId ?? readStoredSessionId(),
  };
  try {
    await callDeviceGateway({ ...payload, token });
    return { queuedOffline: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload, clientRequestId);
      return { queuedOffline: true };
    }
    throw err;
  }
}

export async function rateDeliveredOrder(orderId: string, rating: number): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'rate_order', token, orderId, rating });
}

/* ---------- KDS (Barista & Kitchen) ---------- */

export async function fetchStationQueue(includeAll = true): Promise<HospStationQueue> {
  const token = requireToken();
  return callDeviceGateway<HospStationQueue>({ action: 'station_queue', token, includeAll });
}

export async function setStationItemsStatus(input: {
  itemIds: string[];
  status: HospOrderItemStatus;
  reason?: string | null;
  alsoMarkUnavailable?: boolean;
}): Promise<{ queuedOffline: boolean }> {
  const token = requireToken();
  const payload = {
    action: 'station_set_item_status',
    itemIds: input.itemIds,
    status: input.status,
    reason: input.reason ?? null,
    alsoMarkUnavailable: Boolean(input.alsoMarkUnavailable),
  };
  try {
    await callDeviceGateway({ ...payload, token });
    return { queuedOffline: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload);
      return { queuedOffline: true };
    }
    throw err;
  }
}

export async function resolveStationCancel(orderId: string, approve: boolean): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_resolve_cancel', token, orderId, approve });
}

export async function toggleStationMenuItem(menuItemId: string, isAvailable: boolean): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_toggle_item', token, menuItemId, isAvailable });
}

export async function toggleStationModifier(modifierId: string, isAvailable: boolean): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_toggle_modifier', token, modifierId, isAvailable });
}

export async function setStationOpenModeFromKds(
  mode: 'force_open' | 'open_today' | 'force_closed' | 'schedule'
): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_set_open_mode', token, mode });
}

export type HospStationControlAction =
  | 'acknowledge'
  | 'hold'
  | 'resume'
  | 'ping_runner'
  | 'start_service'
  | 'complete_service';

export async function controlStationOrder(
  orderId: string,
  control: HospStationControlAction,
  reason?: string | null
): Promise<void> {
  const token = requireToken();
  await callDeviceGateway({ action: 'station_control_order', token, orderId, control, reason: reason ?? null });
}

/* ---------- Delivery Runner ---------- */

export async function fetchDeliveryQueue(): Promise<HospDeliveryQueue> {
  const token = requireToken();
  return callDeviceGateway<HospDeliveryQueue>({ action: 'delivery_queue', token });
}

export async function updateDeliveryOrders(
  orderIds: string[],
  status: 'ready' | 'out_for_delivery' | 'delivered'
): Promise<{ queuedOffline: boolean }> {
  const token = requireToken();
  const payload = { action: 'delivery_update', orderIds, status };
  try {
    await callDeviceGateway({ ...payload, token });
    return { queuedOffline: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueHospitalityAction(payload);
      return { queuedOffline: true };
    }
    throw err;
  }
}

/* ---------- Realtime ---------- */

export type HospRealtimeStatus = 'connecting' | 'connected' | 'disconnected';

export function subscribeToTopics(
  topics: string[],
  onEvent: (event: string, payload: Record<string, unknown>) => void,
  onStatus: (status: HospRealtimeStatus) => void
): () => void {
  const supabase = getHospClient();
  const channels: RealtimeChannel[] = [];
  const statuses = new Map<string, HospRealtimeStatus>();

  const report = () => {
    const all = [...statuses.values()];
    if (all.length && all.every(s => s === 'connected')) onStatus('connected');
    else if (all.some(s => s === 'disconnected')) onStatus('disconnected');
    else onStatus('connecting');
  };

  for (const topic of topics) {
    statuses.set(topic, 'connecting');
    const channel = supabase
      .channel(topic, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: '*' }, msg => onEvent(String(msg.event), (msg.payload ?? {}) as Record<string, unknown>))
      .subscribe(status => {
        statuses.set(
          topic,
          status === 'SUBSCRIBED'
            ? 'connected'
            : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED'
              ? 'disconnected'
              : 'connecting'
        );
        report();
      });
    channels.push(channel);
  }
  report();

  return () => {
    for (const channel of channels) void supabase.removeChannel(channel);
  };
}

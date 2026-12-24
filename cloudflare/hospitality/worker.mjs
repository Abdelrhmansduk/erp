/**
 * KAS Hospitality Tablet Edge Worker — cafe.kas-erp.com
 *
 * Serves the static Capacitor / Web tablet bundle via `env.ASSETS` and brokers
 * all tablet RPC calls over `POST /api/hospitality-device` using the encrypted
 * Edge `SUPABASE_SERVICE_ROLE_KEY` secret so zero `SECURITY DEFINER` functions
 * are exposed to `anon` or `authenticated` in PostgREST (0 Advisor warnings).
 */

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function jsonResponse(payload, status = 200, corsOrigin = '') {
  const corsHeaders = corsOrigin
    ? {
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        Vary: 'Origin',
      }
    : {};
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      ...SECURITY_HEADERS,
      ...corsHeaders,
    },
  });
}

function resolveAllowedCorsOrigin(request) {
  const origin = String(request?.headers?.get?.('Origin') || '').trim();
  if (!origin) return '';
  try {
    const u = new URL(origin);
    if (
      u.hostname === 'kas-erp.com' ||
      u.hostname.endsWith('.kas-erp.com') ||
      u.hostname === 'localhost' ||
      u.hostname === '127.0.0.1'
    ) {
      return origin;
    }
  } catch {
    // ignore
  }
  return '';
}

const isUuid = (v) =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());

const CLAIM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CLAIM_COMPANY_ID = '__HOSP_CLAIM__';
const CLAIM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const APK_HANDOFF_TTL_MS = 45 * 60 * 1000;

function isValidPairingCodeServer(code) {
  if (!code || code.length !== 12) return false;
  for (const ch of code) {
    if (!CLAIM_ALPHABET.includes(ch)) return false;
  }
  return true;
}

function normalizeClaimCodeServer(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function isValidClaimCodeServer(code) {
  if (!code || code.length !== 6) return false;
  for (const ch of code) {
    if (!CLAIM_ALPHABET.includes(ch)) return false;
  }
  return true;
}

function generateRandomClaimCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += CLAIM_ALPHABET[bytes[i] % CLAIM_ALPHABET.length];
  }
  return out;
}

async function sha256HexServer(input) {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function handleDeviceClaimAction(body, supabaseUrl, serviceKey, clientIp = 'local') {
  const action = String(body?.action || '').trim();
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };

  if (action === 'start_claim') {
    const claimSecret = typeof body.claimSecret === 'string' ? body.claimSecret.trim().toLowerCase() : '';
    if (!/^[0-9a-f]{64}$/.test(claimSecret)) {
      return { status: 400, payload: { ok: false, error: 'hosp: invalid claim secret' } };
    }
    const appVersion = typeof body.appVersion === 'string' ? body.appVersion.slice(0, 40) : null;
    const preferredCode = normalizeClaimCodeServer(body.preferredCode);
    const secretHash = await sha256HexServer(`VERIFY:${claimSecret}`);
    const now = Date.now();
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(now + CLAIM_TTL_MS).toISOString();

    // If the tablet already displayed a self-claim barcode, renew and preserve the exact same barcode!
    if (isValidClaimCodeServer(preferredCode)) {
      const keyParam = encodeURIComponent(`CLAIM:${preferredCode}`);
      const rowUrl = `${supabaseUrl}/rest/v1/erp_cloud_kv_store?company_id=eq.${CLAIM_COMPANY_ID}&key=eq.${keyParam}&select=value`;
      const existingRes = await fetch(rowUrl, { method: 'GET', headers }).catch(() => null);
      if (existingRes?.ok) {
        const rows = await existingRes.json().catch(() => []);
        const existingVal = Array.isArray(rows) && rows[0] ? rows[0].value : null;
        if (existingVal && existingVal.secret_hash === secretHash && existingVal.status !== 'approved') {
          const renewedVal = { ...existingVal, expires_at: expiresAt, app_version: appVersion };
          const serialized = JSON.stringify(renewedVal);
          const patchRes = await fetch(
            `${supabaseUrl}/rest/v1/erp_cloud_kv_store?company_id=eq.${CLAIM_COMPANY_ID}&key=eq.${keyParam}`,
            {
              method: 'PATCH',
              headers: { ...headers, Prefer: 'return=minimal' },
              body: JSON.stringify({
                value: renewedVal,
                byte_size: serialized.length,
                updated_by: 'hosp-ipad-claim',
                updated_at: createdAt,
              }),
            }
          ).catch(() => null);
          if (patchRes?.ok) {
            return { status: 200, payload: { ok: true, data: { code: preferredCode, expires_at: expiresAt } } };
          }
        }
      }
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = attempt === 0 && isValidClaimCodeServer(preferredCode) ? preferredCode : generateRandomClaimCode();
      const key = `CLAIM:${code}`;
      const value = {
        code,
        secret_hash: secretHash,
        status: 'waiting',
        app_version: appVersion,
        created_at: createdAt,
        expires_at: expiresAt,
      };
      const serialized = JSON.stringify(value);
      const insertRes = await fetch(`${supabaseUrl}/rest/v1/erp_cloud_kv_store`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify({
          company_id: CLAIM_COMPANY_ID,
          key,
          value,
          byte_size: serialized.length,
          updated_by: 'hosp-ipad-claim',
          updated_at: createdAt,
        }),
      });
      if (insertRes.ok) {
        return { status: 200, payload: { ok: true, data: { code, expires_at: expiresAt } } };
      }
      if (insertRes.status !== 409) {
        const errPayload = await insertRes.json().catch(() => null);
        const msg = (errPayload && errPayload.message) || `Upstream HTTP ${insertRes.status}`;
        return { status: insertRes.status, payload: { ok: false, error: msg } };
      }
    }
    return { status: 503, payload: { ok: false, error: 'hosp: unable to allocate claim code' } };
  }

  if (action === 'poll_claim') {
    const code = normalizeClaimCodeServer(body.code);
    const claimSecret = typeof body.claimSecret === 'string' ? body.claimSecret.trim().toLowerCase() : '';
    if (!isValidClaimCodeServer(code) || !/^[0-9a-f]{64}$/.test(claimSecret)) {
      return { status: 400, payload: { ok: false, error: 'hosp: invalid claim code' } };
    }
    const keyParam = encodeURIComponent(`CLAIM:${code}`);
    const rowUrl = `${supabaseUrl}/rest/v1/erp_cloud_kv_store?company_id=eq.${CLAIM_COMPANY_ID}&key=eq.${keyParam}&select=value`;
    const getRes = await fetch(rowUrl, { method: 'GET', headers });
    if (!getRes.ok) {
      return { status: getRes.status, payload: { ok: false, error: `Upstream HTTP ${getRes.status}` } };
    }
    const rows = await getRes.json().catch(() => []);
    const val = Array.isArray(rows) && rows[0] ? rows[0].value : null;
    if (!val || typeof val !== 'object') {
      return { status: 200, payload: { ok: true, data: { status: 'expired' } } };
    }
    if (!val.expires_at || Date.parse(val.expires_at) <= Date.now()) {
      await fetch(`${supabaseUrl}/rest/v1/erp_cloud_kv_store?company_id=eq.${CLAIM_COMPANY_ID}&key=eq.${keyParam}`, {
        method: 'DELETE',
        headers,
      }).catch(() => {});
      return { status: 200, payload: { ok: true, data: { status: 'expired' } } };
    }
    const expectedHash = await sha256HexServer(`VERIFY:${claimSecret}`);
    if (expectedHash !== val.secret_hash) {
      return { status: 403, payload: { ok: false, error: 'hosp: invalid claim secret' } };
    }
    if (val.status === 'approved' && typeof val.pairing_code === 'string' && val.pairing_code) {
      await fetch(`${supabaseUrl}/rest/v1/erp_cloud_kv_store?company_id=eq.${CLAIM_COMPANY_ID}&key=eq.${keyParam}`, {
        method: 'DELETE',
        headers,
      }).catch(() => {});
      return {
        status: 200,
        payload: { ok: true, data: { status: 'approved', pairing_code: val.pairing_code } },
      };
    }
    return {
      status: 200,
      payload: { ok: true, data: { status: 'waiting', expires_at: val.expires_at } },
    };
  }

  if (action === 'register_apk_handoff') {
    const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
    const rawCode = normalizeClaimCodeServer(body.code);
    const targetLabel = typeof body.targetLabel === 'string' ? body.targetLabel.trim().slice(0, 120) : '';

    let verifiedToken = null;
    if (rawToken.length >= 32 && rawToken.length <= 256 && !/\s/.test(rawToken)) {
      const hbRes = await fetch(`${supabaseUrl}/rest/v1/rpc/hosp_device_heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ p_token: rawToken, p_app_version: 'apk-handoff-1.2' }),
      }).catch(() => null);
      if (hbRes?.ok) {
        verifiedToken = rawToken;
      }
    }

    const validCode = isValidPairingCodeServer(rawCode) ? rawCode : null;
    if (!verifiedToken && !validCode) {
      return { status: 400, payload: { ok: false, error: 'hosp: valid token or pairing code required for APK handoff' } };
    }

    const ipKey = String(clientIp || 'local').trim() || 'local';
    const ipHash = (await sha256HexServer(`KAS_APK_HANDOFF_V1:${ipKey}`)).slice(0, 32);
    const key = `APK_HANDOFF:${ipHash}`;
    const keyParam = encodeURIComponent(key);
    const now = Date.now();
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(now + APK_HANDOFF_TTL_MS).toISOString();
    const value = {
      device_token: verifiedToken,
      pairing_code: validCode,
      target_label: targetLabel || null,
      created_at: createdAt,
      expires_at: expiresAt,
    };
    const serialized = JSON.stringify(value);

    // Upsert into erp_cloud_kv_store (DELETE existing + POST fresh)
    await fetch(`${supabaseUrl}/rest/v1/erp_cloud_kv_store?company_id=eq.${CLAIM_COMPANY_ID}&key=eq.${keyParam}`, {
      method: 'DELETE',
      headers,
    }).catch(() => {});

    const insertRes = await fetch(`${supabaseUrl}/rest/v1/erp_cloud_kv_store`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'return=minimal' },
      body: JSON.stringify({
        company_id: CLAIM_COMPANY_ID,
        key,
        value,
        byte_size: serialized.length,
        updated_by: 'hosp-apk-handoff',
        updated_at: createdAt,
      }),
    });
    if (!insertRes.ok) {
      return { status: insertRes.status, payload: { ok: false, error: `Upstream HTTP ${insertRes.status}` } };
    }
    return { status: 200, payload: { ok: true, data: { registered: true, expires_at: expiresAt } } };
  }

  if (action === 'claim_apk_handoff') {
    const ipKey = String(clientIp || 'local').trim() || 'local';
    const ipHash = (await sha256HexServer(`KAS_APK_HANDOFF_V1:${ipKey}`)).slice(0, 32);
    const keyParam = encodeURIComponent(`APK_HANDOFF:${ipHash}`);
    const rowUrl = `${supabaseUrl}/rest/v1/erp_cloud_kv_store?company_id=eq.${CLAIM_COMPANY_ID}&key=eq.${keyParam}&select=value`;
    const getRes = await fetch(rowUrl, { method: 'GET', headers });
    if (!getRes.ok) {
      return { status: 200, payload: { ok: true, data: { status: 'none' } } };
    }
    const rows = await getRes.json().catch(() => []);
    const val = Array.isArray(rows) && rows[0] ? rows[0].value : null;
    if (!val || typeof val !== 'object') {
      return { status: 200, payload: { ok: true, data: { status: 'none' } } };
    }
    if (!val.expires_at || Date.parse(val.expires_at) <= Date.now()) {
      await fetch(`${supabaseUrl}/rest/v1/erp_cloud_kv_store?company_id=eq.${CLAIM_COMPANY_ID}&key=eq.${keyParam}`, {
        method: 'DELETE',
        headers,
      }).catch(() => {});
      return { status: 200, payload: { ok: true, data: { status: 'none' } } };
    }
    return {
      status: 200,
      payload: {
        ok: true,
        data: {
          status: 'ready',
          device_token: typeof val.device_token === 'string' ? val.device_token : null,
          pairing_code: typeof val.pairing_code === 'string' ? val.pairing_code : null,
          target_label: typeof val.target_label === 'string' ? val.target_label : null,
        },
      },
    };
  }

  return null;
}

export function buildDeviceRpc(body) {
  const action = String(body.action || '').trim();
  const appVersion = typeof body.appVersion === 'string' ? body.appVersion.slice(0, 40) : null;

  if (action === 'pair') {
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code || code.length > 32) return { error: 'hosp: invalid pairing code', status: 400 };
    return { rpcName: 'hosp_pair_device', rpcArgs: { p_code: code, p_app_version: appVersion } };
  }

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (token.length < 32 || token.length > 256) {
    return { error: 'hosp: invalid device token', status: 401 };
  }

  switch (action) {
    case 'bootstrap':
      return { rpcName: 'hosp_device_bootstrap', rpcArgs: { p_token: token, p_app_version: appVersion } };
    case 'heartbeat':
      return { rpcName: 'hosp_device_heartbeat', rpcArgs: { p_token: token, p_app_version: appVersion } };
    case 'start_session':
      return {
        rpcName: 'hosp_start_session',
        rpcArgs: {
          p_token: token,
          p_guest_name: typeof body.guestName === 'string' ? body.guestName.slice(0, 80) : null,
          p_guest_count: Number(body.guestCount) > 0 ? Math.min(200, Number(body.guestCount)) : 1,
        },
      };
    case 'end_session':
      if (!isUuid(body.sessionId)) return { error: 'Invalid sessionId', status: 400 };
      return { rpcName: 'hosp_end_session', rpcArgs: { p_token: token, p_session_id: body.sessionId.trim() } };
    case 'location_state':
      return {
        rpcName: 'hosp_location_state',
        rpcArgs: {
          p_token: token,
          p_session_id: isUuid(body.sessionId) ? body.sessionId.trim() : null,
        },
      };
    case 'create_order':
      if (!isUuid(body.clientRequestId)) return { error: 'Invalid clientRequestId', status: 400 };
      if (!Array.isArray(body.items) || body.items.length === 0) return { error: 'hosp: order must contain at least one item', status: 400 };
      return {
        rpcName: 'hosp_create_order',
        rpcArgs: {
          p_token: token,
          p_client_request_id: body.clientRequestId.trim(),
          p_items: body.items,
          p_session_id: isUuid(body.sessionId) ? body.sessionId.trim() : null,
          p_scheduled_for: typeof body.scheduledFor === 'string' && body.scheduledFor ? body.scheduledFor : null,
          p_note: typeof body.note === 'string' ? body.note.slice(0, 240) : null,
          p_guest_name: typeof body.guestName === 'string' ? body.guestName.slice(0, 80) : null,
        },
      };
    case 'add_round':
      if (!isUuid(body.orderId) || !isUuid(body.clientRequestId)) return { error: 'Invalid orderId/clientRequestId', status: 400 };
      if (!Array.isArray(body.items) || body.items.length === 0) return { error: 'hosp: order must contain at least one item', status: 400 };
      return {
        rpcName: 'hosp_add_round',
        rpcArgs: {
          p_token: token,
          p_order_id: body.orderId.trim(),
          p_client_request_id: body.clientRequestId.trim(),
          p_items: body.items,
        },
      };
    case 'request_cancel':
      if (!isUuid(body.orderId)) return { error: 'Invalid orderId', status: 400 };
      return {
        rpcName: 'hosp_request_cancel',
        rpcArgs: {
          p_token: token,
          p_order_id: body.orderId.trim(),
          p_reason: typeof body.reason === 'string' ? body.reason.slice(0, 200) : null,
        },
      };
    case 'ack_apology':
      if (!isUuid(body.orderId)) return { error: 'Invalid orderId', status: 400 };
      return { rpcName: 'hosp_ack_apology', rpcArgs: { p_token: token, p_order_id: body.orderId.trim() } };
    case 'create_service_request':
      if (!isUuid(body.clientRequestId)) return { error: 'Invalid clientRequestId', status: 400 };
      return {
        rpcName: 'hosp_create_service_request',
        rpcArgs: {
          p_token: token,
          p_client_request_id: body.clientRequestId.trim(),
          p_service_type: String(body.serviceType || ''),
          p_note: typeof body.note === 'string' ? body.note.slice(0, 200) : null,
          p_session_id: isUuid(body.sessionId) ? body.sessionId.trim() : null,
        },
      };
    case 'rate_order':
      if (!isUuid(body.orderId)) return { error: 'Invalid orderId', status: 400 };
      return {
        rpcName: 'hosp_rate_order',
        rpcArgs: {
          p_token: token,
          p_order_id: body.orderId.trim(),
          p_rating: Math.max(1, Math.min(5, Number(body.rating) || 5)),
        },
      };
    case 'station_control_order':
      if (!isUuid(body.orderId)) return { error: 'Invalid orderId', status: 400 };
      return {
        rpcName: 'hosp_station_control_order',
        rpcArgs: {
          p_token: token,
          p_order_id: body.orderId.trim(),
          p_control: String(body.control || ''),
          p_reason: typeof body.reason === 'string' ? body.reason.slice(0, 160) : null,
        },
      };
    case 'station_queue':
      return {
        rpcName: 'hosp_station_queue',
        rpcArgs: { p_token: token, p_include_all: Boolean(body.includeAll) },
      };
    case 'station_set_item_status': {
      const ids = Array.isArray(body.itemIds) ? body.itemIds.filter(isUuid).map((x) => x.trim()) : [];
      if (ids.length === 0) return { error: 'Invalid itemIds', status: 400 };
      return {
        rpcName: 'hosp_station_set_item_status',
        rpcArgs: {
          p_token: token,
          p_item_ids: ids,
          p_status: String(body.status || ''),
          p_reason: typeof body.reason === 'string' ? body.reason.slice(0, 200) : null,
          p_also_mark_unavailable: Boolean(body.alsoMarkUnavailable),
        },
      };
    }
    case 'station_resolve_cancel':
      if (!isUuid(body.orderId)) return { error: 'Invalid orderId', status: 400 };
      return {
        rpcName: 'hosp_station_resolve_cancel',
        rpcArgs: { p_token: token, p_order_id: body.orderId.trim(), p_approve: Boolean(body.approve) },
      };
    case 'station_toggle_item':
      if (!isUuid(body.menuItemId)) return { error: 'Invalid menuItemId', status: 400 };
      return {
        rpcName: 'hosp_station_toggle_item',
        rpcArgs: { p_token: token, p_menu_item_id: body.menuItemId.trim(), p_is_available: Boolean(body.isAvailable) },
      };
    case 'station_toggle_modifier':
      if (!isUuid(body.modifierId)) return { error: 'Invalid modifierId', status: 400 };
      return {
        rpcName: 'hosp_station_toggle_modifier',
        rpcArgs: { p_token: token, p_modifier_id: body.modifierId.trim(), p_is_available: Boolean(body.isAvailable) },
      };
    case 'station_set_open_mode':
      return {
        rpcName: 'hosp_station_set_open_mode',
        rpcArgs: { p_token: token, p_mode: String(body.mode || '') },
      };
    case 'delivery_queue':
      return { rpcName: 'hosp_delivery_queue', rpcArgs: { p_token: token } };
    case 'delivery_update': {
      const ids = Array.isArray(body.orderIds) ? body.orderIds.filter(isUuid).map((x) => x.trim()) : [];
      if (ids.length === 0) return { error: 'Invalid orderIds', status: 400 };
      return {
        rpcName: 'hosp_delivery_update',
        rpcArgs: { p_token: token, p_order_ids: ids, p_status: String(body.status || '') },
      };
    }
    default:
      return { error: 'Unsupported hospitality device action', status: 400 };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsOrigin = resolveAllowedCorsOrigin(request);

    if (url.pathname === '/kas-hospitality.apk' || url.pathname === '/hospitality/downloads/kas-hospitality.apk') {
      const apkReq =
        url.pathname === '/kas-hospitality.apk'
          ? new Request(new URL('/hospitality/downloads/kas-hospitality.apk', url.origin).toString(), request)
          : request;
      const assetResp = await env.ASSETS.fetch(apkReq);
      if (assetResp.ok) {
        const headers = new Headers(assetResp.headers);
        headers.set('Content-Type', 'application/vnd.android.package-archive');
        headers.set('Content-Disposition', 'attachment; filename="kas-hospitality.apk"');
        headers.set('Cache-Control', 'public, max-age=300');
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(assetResp.body, { status: 200, headers });
      }
    }

    if (url.pathname === '/api/hospitality-device') {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: corsOrigin
            ? {
                'Access-Control-Allow-Origin': corsOrigin,
                'Access-Control-Allow-Methods': 'POST, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type',
                'Access-Control-Max-Age': '86400',
              }
            : {},
        });
      }
      if (request.method !== 'POST') {
        return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405, corsOrigin);
      }

      const supabaseUrl = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
      const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || '').trim();
      if (!supabaseUrl || !serviceKey) {
        return jsonResponse({ ok: false, error: 'Hospitality edge gateway not configured' }, 503, corsOrigin);
      }

      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400, corsOrigin);
      }

      if (
        body.action === 'start_claim' ||
        body.action === 'poll_claim' ||
        body.action === 'register_apk_handoff' ||
        body.action === 'claim_apk_handoff'
      ) {
        try {
          const clientIp =
            request.headers.get('CF-Connecting-IP') ||
            (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
            'local';
          const claimRes = await handleDeviceClaimAction(body, supabaseUrl, serviceKey, clientIp);
          if (claimRes) return jsonResponse(claimRes.payload, claimRes.status, corsOrigin);
        } catch (err) {
          return jsonResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }, 502, corsOrigin);
        }
      }

      const resolved = buildDeviceRpc(body);
      if (resolved.error) {
        return jsonResponse({ ok: false, error: resolved.error }, resolved.status || 400, corsOrigin);
      }

      try {
        const upstream = await fetch(`${supabaseUrl}/rest/v1/rpc/${resolved.rpcName}`, {
          method: 'POST',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(resolved.rpcArgs),
        });

        const payload = await upstream.json().catch(() => null);
        if (!upstream.ok) {
          const msg =
            (payload && typeof payload.message === 'string' && payload.message) ||
            `Upstream HTTP ${upstream.status}`;
          return jsonResponse({ ok: false, error: msg }, upstream.status, corsOrigin);
        }

        return jsonResponse({ ok: true, data: payload }, 200, corsOrigin);
      } catch (err) {
        return jsonResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }, 502, corsOrigin);
      }
    }

    return env.ASSETS.fetch(request);
  },
};

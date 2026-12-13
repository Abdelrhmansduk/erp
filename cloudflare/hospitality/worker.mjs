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

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      ...SECURITY_HEADERS,
    },
  });
}

const isUuid = (v) =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());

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

    if (url.pathname === '/api/hospitality-device') {
      if (request.method !== 'POST') {
        return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      }

      const supabaseUrl = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
      const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || '').trim();
      if (!supabaseUrl || !serviceKey) {
        return jsonResponse({ ok: false, error: 'Hospitality edge gateway not configured' }, 503);
      }

      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
      }

      const resolved = buildDeviceRpc(body);
      if (resolved.error) {
        return jsonResponse({ ok: false, error: resolved.error }, resolved.status || 400);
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
          return jsonResponse({ ok: false, error: msg }, upstream.status);
        }

        return jsonResponse({ ok: true, data: payload });
      } catch (err) {
        return jsonResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }, 502);
      }
    }

    return env.ASSETS.fetch(request);
  },
};

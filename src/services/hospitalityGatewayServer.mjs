/**
 * Local Vite dev-server middleware for `/api/hospitality-device` and `/api/hospitality-admin`.
 * Mirrors the Cloudflare Edge Workers (`cloudflare/hospitality/worker.mjs` and `cloudflare/edge-worker.mjs`)
 * so local development works against `service_role`-only Postgres RPCs.
 */
import { buildDeviceRpc } from '../../cloudflare/hospitality/worker.mjs';

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

const isUuid = (v) =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());

export function buildAdminRpc(body, actorArgs) {
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const companyId = typeof body.companyId === 'string' ? body.companyId.trim().toUpperCase() : '';

  switch (action) {
    case 'issue_pairing_code':
      if (!isUuid(body.deviceId)) return { error: 'Invalid deviceId', status: 400 };
      return { rpcName: 'hosp_admin_issue_pairing_code', rpcArgs: { p_device_id: body.deviceId.trim(), ...actorArgs } };
    case 'revoke_device':
      if (!isUuid(body.deviceId)) return { error: 'Invalid deviceId', status: 400 };
      return {
        rpcName: 'hosp_admin_revoke_device',
        rpcArgs: {
          p_device_id: body.deviceId.trim(),
          p_reason: typeof body.reason === 'string' ? body.reason.slice(0, 300) : null,
          ...actorArgs,
        },
      };
    case 'archive_location':
      if (!isUuid(body.locationId)) return { error: 'Invalid locationId', status: 400 };
      return { rpcName: 'hosp_admin_archive_location', rpcArgs: { p_location_id: body.locationId.trim(), ...actorArgs } };
    case 'archive_station':
      if (!isUuid(body.stationId)) return { error: 'Invalid stationId', status: 400 };
      return { rpcName: 'hosp_admin_archive_station', rpcArgs: { p_station_id: body.stationId.trim(), ...actorArgs } };
    case 'seed_default_menu':
      if (!companyId) return { error: 'Invalid companyId', status: 400 };
      return { rpcName: 'hosp_admin_seed_default_menu', rpcArgs: { p_company_id: companyId, ...actorArgs } };
    case 'create_host_order':
      if (!companyId || !isUuid(body.locationId) || !Array.isArray(body.items) || body.items.length === 0) {
        return { error: 'Invalid host order payload', status: 400 };
      }
      return {
        rpcName: 'hosp_admin_create_host_order',
        rpcArgs: {
          p_company_id: companyId,
          p_location_id: body.locationId.trim(),
          p_items: body.items,
          p_guest_name: typeof body.guestName === 'string' ? body.guestName.slice(0, 80) : null,
          p_guest_count: Number(body.guestCount) > 0 ? Math.min(200, Number(body.guestCount)) : 1,
          p_host_employee_name: typeof body.hostEmployeeName === 'string' ? body.hostEmployeeName.slice(0, 120) : null,
          p_crm_client_id: typeof body.crmClientId === 'string' ? body.crmClientId.slice(0, 80) : null,
          p_scheduled_for: typeof body.scheduledFor === 'string' && body.scheduledFor ? body.scheduledFor : null,
          p_note: typeof body.note === 'string' ? body.note.slice(0, 240) : null,
          ...actorArgs,
        },
      };
    case 'force_close_order':
      if (!isUuid(body.orderId)) return { error: 'Invalid orderId', status: 400 };
      return {
        rpcName: 'hosp_admin_force_close_order',
        rpcArgs: {
          p_order_id: body.orderId.trim(),
          p_action: String(body.closeAction || ''),
          p_reason: typeof body.reason === 'string' ? body.reason.slice(0, 200) : null,
          ...actorArgs,
        },
      };
    case 'preview_monthly_journal':
      if (!companyId || typeof body.period !== 'string') return { error: 'Invalid period/companyId', status: 400 };
      return {
        rpcName: 'hosp_admin_preview_monthly_journal',
        rpcArgs: { p_company_id: companyId, p_period: body.period.trim(), ...actorArgs },
      };
    case 'generate_monthly_journal':
      if (!companyId || typeof body.period !== 'string') return { error: 'Invalid period/companyId', status: 400 };
      return {
        rpcName: 'hosp_admin_generate_monthly_journal',
        rpcArgs: { p_company_id: companyId, p_period: body.period.trim(), ...actorArgs },
      };
    case 'delete_draft_posting':
      if (!isUuid(body.postingId)) return { error: 'Invalid postingId', status: 400 };
      return {
        rpcName: 'hosp_admin_delete_draft_posting',
        rpcArgs: { p_posting_id: body.postingId.trim(), ...actorArgs },
      };
    case 'delete_orders': {
      if (!companyId) return { error: 'Invalid companyId', status: 400 };
      const ids = Array.isArray(body.orderIds) ? body.orderIds.filter(isUuid).map((x) => x.trim()) : null;
      return {
        rpcName: 'hosp_admin_delete_orders',
        rpcArgs: {
          p_company_id: companyId,
          p_mode: typeof body.mode === 'string' ? body.mode.trim() : 'selected',
          p_order_ids: ids && ids.length > 0 ? ids : null,
          p_before_date:
            typeof body.beforeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.beforeDate) ? body.beforeDate : null,
          ...actorArgs,
        },
      };
    }
    case 'delete_devices': {
      if (!companyId) return { error: 'Invalid companyId', status: 400 };
      const ids = Array.isArray(body.deviceIds) ? body.deviceIds.filter(isUuid).map((x) => x.trim()) : null;
      return {
        rpcName: 'hosp_admin_delete_devices',
        rpcArgs: {
          p_company_id: companyId,
          p_mode: typeof body.mode === 'string' ? body.mode.trim() : 'selected',
          p_device_ids: ids && ids.length > 0 ? ids : null,
          ...actorArgs,
        },
      };
    }
    case 'reassign_and_delete':
      if (!companyId || typeof body.entity !== 'string' || !isUuid(body.sourceId)) {
        return { error: 'Invalid reassign_and_delete payload', status: 400 };
      }
      return {
        rpcName: 'hosp_admin_reassign_and_delete',
        rpcArgs: {
          p_company_id: companyId,
          p_entity: body.entity.trim(),
          p_source_id: body.sourceId.trim(),
          p_target_id: isUuid(body.targetId) ? body.targetId.trim() : null,
          ...actorArgs,
        },
      };
    case 'seed_default_ingredients':
      if (!companyId) return { error: 'Invalid companyId', status: 400 };
      return {
        rpcName: 'hosp_admin_seed_default_ingredients',
        rpcArgs: {
          p_company_id: companyId,
          p_overwrite: Boolean(body.overwrite),
          ...actorArgs,
        },
      };
    case 'clone_company_catalog': {
      const sourceCompanyId = typeof body.sourceCompanyId === 'string' ? body.sourceCompanyId.trim().toUpperCase() : '';
      if (!sourceCompanyId || !companyId) return { error: 'Invalid source/target companyId', status: 400 };
      return {
        rpcName: 'hosp_admin_clone_company_catalog',
        rpcArgs: {
          p_source_company_id: sourceCompanyId,
          p_target_company_id: companyId,
          p_include_menu: body.includeMenu !== false,
          p_include_ingredients: body.includeIngredients !== false,
          p_include_promos: body.includePromos !== false,
          p_overwrite_prices: Boolean(body.overwritePrices),
          ...actorArgs,
        },
      };
    }
    case 'run_maintenance':
      return { rpcName: 'hosp_run_maintenance', rpcArgs: {} };
    default:
      return { error: 'Unsupported hospitality admin action', status: 400 };
  }
}

export async function handleHospitalityHttpRequest(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  }

  const supabaseUrl = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return sendJson(res, 503, { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY is missing in .env.local' });
  }

  const body = await readJsonBody(req);
  if (!body || typeof body !== 'object') {
    return sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
  }

  const isDevice = String(req.url || '').startsWith('/api/hospitality-device');
  let resolved;

  if (isDevice) {
    resolved = buildDeviceRpc(body);
  } else {
    const authHeader = String(req.headers.authorization || '').trim();
    const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
    if (!match) return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${match[1]}`, apikey: serviceKey },
    });
    if (!userRes.ok) return sendJson(res, 401, { ok: false, error: 'invalid_or_expired_jwt' });
    const user = await userRes.json().catch(() => null);
    const email = String(user?.email || '').trim().toLowerCase();
    if (!email) return sendJson(res, 403, { ok: false, error: 'unauthorized_corporate_account' });
    resolved = buildAdminRpc(body, {
      p_actor_email: email,
      p_actor_company: user?.app_metadata?.company_id ? String(user.app_metadata.company_id) : '',
    });
  }

  if (resolved.error) {
    return sendJson(res, resolved.status || 400, { ok: false, error: resolved.error });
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
        (payload && typeof payload.message === 'string' && payload.message) || `Upstream HTTP ${upstream.status}`;
      return sendJson(res, upstream.status, { ok: false, error: msg });
    }
    return sendJson(res, 200, { ok: true, data: payload });
  } catch (err) {
    return sendJson(res, 502, { ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}

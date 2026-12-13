-- =============================================================================
-- Migration: 20261215020000_hospitality_delivery_engine_complete.sql
-- Purpose  :
--   1. Upgrade `hosp_ping_order_channels` so delivery runner tablets
--      (`hosp:d:<channel_key>`) receive instant Realtime events for quick
--      office service calls, preparing orders, ready trays, and deliveries.
--   2. Upgrade `hosp_delivery_queue` to expose:
--      - `orders` (`ready` + `out_for_delivery` regular orders)
--      - `service_requests` (open office hospitality service requests)
--      - `preparing_addons` & `preparing_orders` (kitchen/bar pipeline for
--        smart tray consolidation across stations and upcoming workload)
--      - `recent_delivered` (today's delivered log with timestamps & ratings)
--   3. Upgrade `hosp_delivery_update` to support:
--      - `'out_for_delivery'` (pickup tray / accept service call, clears
--        `runner_pinged_at` and stamps `acknowledged_at` + `picked_up_at`)
--      - `'delivered'` (complete tray or service call)
--      - `'ready'` (undo accidental pickup or recent delivery within 15 mins)
--   4. Maintain zero Supabase Advisor 0028 / 0029 warnings (`service_role` only).
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.hosp_ping_order_channels(
  p_order_id UUID,
  p_event TEXT,
  p_station_ids UUID[] DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order       public.hosp_orders;
  v_loc_key     TEXT;
  v_company_key TEXT;
  v_st_key      TEXT;
BEGIN
  SELECT * INTO v_order FROM public.hosp_orders WHERE id = p_order_id;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT channel_key INTO v_loc_key FROM public.hosp_locations WHERE id = v_order.location_id;
  SELECT channel_key INTO v_company_key FROM public.hosp_company_settings WHERE company_id = v_order.company_id;

  IF v_loc_key IS NOT NULL THEN
    PERFORM public.hosp_broadcast(
      'hosp:l:' || v_loc_key,
      p_event,
      jsonb_build_object('order_id', v_order.id, 'status', v_order.status)
    );
  END IF;

  IF v_company_key IS NOT NULL AND (
    v_order.order_kind = 'service'
    OR v_order.status IN ('new', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled')
  ) THEN
    PERFORM public.hosp_broadcast(
      'hosp:d:' || v_company_key,
      p_event,
      jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'kind', v_order.order_kind)
    );
  END IF;

  FOR v_st_key IN
    SELECT DISTINCT s.channel_key
      FROM public.hosp_stations s
     WHERE (p_station_ids IS NOT NULL AND s.id = ANY (p_station_ids))
        OR (p_station_ids IS NULL AND EXISTS (
             SELECT 1 FROM public.hosp_order_items oi WHERE oi.order_id = v_order.id AND oi.station_id = s.id
           ))
  LOOP
    PERFORM public.hosp_broadcast(
      'hosp:s:' || v_st_key,
      p_event,
      jsonb_build_object('order_id', v_order.id, 'status', v_order.status)
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_delivery_queue(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device public.hosp_devices;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role NOT IN ('delivery', 'station') THEN
    RAISE EXCEPTION 'hosp: delivery or station device required' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'orders', COALESCE((
      SELECT jsonb_agg(
               public.hosp_serialize_order(o.id)
               ORDER BY
                 (CASE WHEN o.runner_pinged_at IS NOT NULL THEN 0 ELSE 1 END),
                 COALESCE(l.floor, '0'),
                 COALESCE(l.zone, ''),
                 l.name,
                 o.daily_number
             )
        FROM public.hosp_orders o
        JOIN public.hosp_locations l ON l.id = o.location_id
       WHERE o.company_id = v_device.company_id
         AND COALESCE(o.order_kind, 'order') = 'order'
         AND o.status IN ('ready', 'out_for_delivery')
    ), '[]'::jsonb),
    'service_requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'order_id', o.id,
               'daily_number', o.daily_number,
               'service_type', o.service_type,
               'order_status', o.status,
               'location_id', o.location_id,
               'location_name', l.name,
               'location_kind', l.kind,
               'floor', l.floor,
               'zone', l.zone,
               'guest_name', COALESCE(o.guest_name_snapshot, gs.guest_name),
               'host_employee_name', COALESCE(gs.host_employee_name, l.owner_employee_name),
               'note', o.note,
               'acknowledged_at', o.acknowledged_at,
               'picked_up_at', o.picked_up_at,
               'runner_pinged_at', o.runner_pinged_at,
               'created_at', o.created_at
             ) ORDER BY o.created_at ASC)
        FROM public.hosp_orders o
        JOIN public.hosp_locations l ON l.id = o.location_id
        LEFT JOIN public.hosp_guest_sessions gs ON gs.id = o.session_id
       WHERE o.company_id = v_device.company_id
         AND o.order_kind = 'service'
         AND o.status IN ('new', 'preparing', 'out_for_delivery')
    ), '[]'::jsonb),
    'preparing_addons', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', c.id,
               'parent_order_id', c.parent_order_id,
               'location_id', c.location_id,
               'daily_number', c.daily_number,
               'status', c.status
             ))
        FROM public.hosp_orders c
       WHERE c.company_id = v_device.company_id
         AND COALESCE(c.order_kind, 'order') = 'order'
         AND c.status IN ('new', 'preparing')
         AND c.parent_order_id IS NOT NULL
    ), '[]'::jsonb),
    'preparing_orders', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', p.id,
               'parent_order_id', p.parent_order_id,
               'location_id', p.location_id,
               'location_name', l.name,
               'location_kind', l.kind,
               'floor', l.floor,
               'zone', l.zone,
               'daily_number', p.daily_number,
               'status', p.status,
               'is_on_hold', COALESCE(p.is_on_hold, FALSE),
               'created_at', p.created_at,
               'total_qty', COALESCE((
                 SELECT sum(oi.qty)::int
                   FROM public.hosp_order_items oi
                  WHERE oi.order_id = p.id AND oi.status NOT IN ('cancelled', 'unavailable')
               ), 0),
               'ready_qty', COALESCE((
                 SELECT sum(oi.qty)::int
                   FROM public.hosp_order_items oi
                  WHERE oi.order_id = p.id AND oi.status = 'ready'
               ), 0)
             ) ORDER BY p.created_at ASC)
        FROM public.hosp_orders p
        JOIN public.hosp_locations l ON l.id = p.location_id
       WHERE p.company_id = v_device.company_id
         AND COALESCE(p.order_kind, 'order') = 'order'
         AND p.status IN ('new', 'preparing')
    ), '[]'::jsonb),
    'recent_delivered', COALESCE((
      SELECT jsonb_agg(d.serialized)
        FROM (
          SELECT public.hosp_serialize_order(o.id) AS serialized
            FROM public.hosp_orders o
           WHERE o.company_id = v_device.company_id
             AND o.status = 'delivered'
             AND o.delivered_at > now() - interval '14 hours'
           ORDER BY o.delivered_at DESC
           LIMIT 20
        ) d
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_delivery_update(
  p_token TEXT,
  p_order_ids UUID[],
  p_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device  public.hosp_devices;
  v_updated UUID[];
  v_oid     UUID;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role NOT IN ('delivery', 'station') THEN
    RAISE EXCEPTION 'hosp: delivery or station device required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('ready', 'out_for_delivery', 'delivered') THEN
    RAISE EXCEPTION 'hosp: invalid delivery status' USING ERRCODE = '22023';
  END IF;

  WITH upd AS (
    UPDATE public.hosp_orders
       SET status = CASE
             WHEN p_status = 'ready' AND order_kind = 'service' THEN 'new'
             ELSE p_status
           END,
           acknowledged_at = CASE
             WHEN p_status IN ('out_for_delivery', 'delivered') THEN COALESCE(acknowledged_at, now())
             ELSE acknowledged_at
           END,
           runner_pinged_at = CASE
             WHEN p_status IN ('out_for_delivery', 'delivered') THEN NULL
             ELSE runner_pinged_at
           END,
           picked_up_at = CASE
             WHEN p_status = 'out_for_delivery' THEN COALESCE(picked_up_at, now())
             WHEN p_status = 'ready' THEN NULL
             ELSE picked_up_at
           END,
           delivered_at = CASE
             WHEN p_status = 'delivered' THEN now()
             ELSE NULL
           END,
           delivered_by_device_id = CASE
             WHEN p_status = 'delivered' THEN v_device.id
             ELSE delivered_by_device_id
           END
     WHERE id = ANY (p_order_ids)
       AND company_id = v_device.company_id
       AND (
         (p_status = 'out_for_delivery' AND (
           status = 'ready'
           OR (order_kind = 'service' AND status IN ('new', 'preparing'))
           OR (status = 'delivered' AND delivered_at > now() - interval '15 minutes')
         ))
         OR (p_status = 'delivered' AND (
           status IN ('ready', 'out_for_delivery')
           OR (order_kind = 'service' AND status IN ('new', 'preparing', 'out_for_delivery'))
         ))
         OR (p_status = 'ready' AND (
           status = 'out_for_delivery'
           OR (status = 'delivered' AND delivered_at > now() - interval '15 minutes')
         ))
       )
     RETURNING id
  )
  SELECT COALESCE(array_agg(id), ARRAY[]::UUID[]) INTO v_updated FROM upd;

  FOREACH v_oid IN ARRAY v_updated LOOP
    PERFORM public.hosp_write_audit(
      v_device.company_id, 'hosp_orders', v_oid, 'delivery_' || p_status,
      NULL, '{}'::jsonb, v_device.id, v_oid
    );
    PERFORM public.hosp_ping_order_channels(v_oid, 'order_delivery');
  END LOOP;

  RETURN jsonb_build_object('ok', TRUE, 'updated', v_updated);
END;
$$;

-- Enforce zero Advisor 0028 / 0029 warnings across all `public.hosp_*` SECURITY DEFINER functions
DO $$
DECLARE
  fn RECORD;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname LIKE 'hosp_%'
       AND p.prosecdef = TRUE
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.sig);
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;

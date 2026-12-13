-- =============================================================================
-- Migration: 20261215060000_fix_kitchen_order_reception_and_unified_kds.sql
-- Purpose  :
--   Fix Kitchen KDS order reception & acceptance across single-tablet and
--   multi-station office setups:
--   1. Add `hosp_device_serves_station`: any active Kitchen/Bar KDS tablet
--      automatically receives & manages orders for its assigned station PLUS
--      any sibling station in the same company that has no active paired online
--      tablet (e.g. when one office kitchen prepares both Coffee Bar drinks and
--      Kitchen snacks), and supports explicit unified mode (`p_include_all`).
--   2. Upgrade `hosp_ping_order_channels` to broadcast order events to all
--      active station channels in the company so unified/fallback Kitchen KDS
--      tablets wake up and ring in real time (< 250ms).
--   3. Upgrade `hosp_station_queue(p_token, p_include_all)` to include item
--      `station_id` / `station_name`, `unstaffed_station_ids`, and unified/
--      fallback station filtering across active, scheduled, and batch queues.
--   4. Upgrade `hosp_station_set_item_status`, `hosp_station_resolve_cancel`,
--      `hosp_station_toggle_item`, `hosp_station_toggle_modifier`, and
--      `hosp_station_set_open_mode` so a Kitchen tablet can accept, prepare,
--      mark ready, apologize, toggle stock, and open/close unstaffed sibling
--      stations in the same company without `station_id` mismatch blocks.
--   5. Maintain zero Supabase Security Advisor 0028/0029 warnings.
-- =============================================================================

BEGIN;

-- 1. Helper: determines whether a KDS device serves a given station
CREATE OR REPLACE FUNCTION public.hosp_device_serves_station(
  p_company_id TEXT,
  p_device_station_id UUID,
  p_target_station_id UUID,
  p_include_all BOOLEAN DEFAULT FALSE
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    p_target_station_id = p_device_station_id
    OR COALESCE(p_include_all, FALSE)
    OR NOT EXISTS (
      SELECT 1
        FROM public.hosp_devices d
       WHERE d.company_id = p_company_id
         AND d.role = 'station'
         AND d.station_id = p_target_station_id
         AND d.paired_at IS NOT NULL
         AND d.revoked_at IS NULL
         AND COALESCE(d.last_seen_at, d.paired_at) > now() - interval '15 minutes'
    );
$$;

-- 2. Broadcast order events to all active station channels of the company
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

  -- Ping all active station channels in this company so unified & fallback KDS screens wake immediately
  FOR v_st_key IN
    SELECT DISTINCT s.channel_key
      FROM public.hosp_stations s
     WHERE s.company_id = v_order.company_id
       AND s.archived_at IS NULL
  LOOP
    PERFORM public.hosp_broadcast(
      'hosp:s:' || v_st_key,
      p_event,
      jsonb_build_object('order_id', v_order.id, 'status', v_order.status)
    );
  END LOOP;
END;
$$;

-- 3. Upgrade `hosp_station_queue` with automatic unstaffed-station fallback & optional full-company scope
DROP FUNCTION IF EXISTS public.hosp_station_queue(TEXT);

CREATE OR REPLACE FUNCTION public.hosp_station_queue(
  p_token TEXT,
  p_include_all BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device public.hosp_devices;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;

  PERFORM public.hosp_release_due_scheduled_orders(v_device.company_id);

  RETURN jsonb_build_object(
    'unstaffed_station_ids', COALESCE((
      SELECT jsonb_agg(s.id)
        FROM public.hosp_stations s
       WHERE s.company_id = v_device.company_id
         AND s.archived_at IS NULL
         AND s.id <> v_device.station_id
         AND NOT EXISTS (
           SELECT 1
             FROM public.hosp_devices d
            WHERE d.company_id = v_device.company_id
              AND d.role = 'station'
              AND d.station_id = s.id
              AND d.paired_at IS NOT NULL
              AND d.revoked_at IS NULL
              AND COALESCE(d.last_seen_at, d.paired_at) > now() - interval '15 minutes'
         )
    ), '[]'::jsonb),
    'active_orders', COALESCE((
      SELECT jsonb_agg(card ORDER BY sort_ts ASC)
        FROM (
          SELECT
            MIN(oi.created_at) AS sort_ts,
            jsonb_build_object(
              'order_id', o.id,
              'daily_number', o.daily_number,
              'order_kind', o.order_kind,
              'service_type', o.service_type,
              'order_status', o.status,
              'location_name', l.name,
              'location_kind', l.kind,
              'floor', l.floor,
              'zone', l.zone,
              'device_id', COALESCE(o.source_device_id, gs.device_id),
              'device_name', public.hosp_resolve_order_device_name(o.source_device_id, o.session_id, o.location_id),
              'guest_name', COALESCE(o.guest_name_snapshot, gs.guest_name),
              'host_employee_name', COALESCE(gs.host_employee_name, l.owner_employee_name),
              'order_note', o.note,
              'acknowledged_at', o.acknowledged_at,
              'is_on_hold', o.is_on_hold,
              'hold_reason', o.hold_reason,
              'runner_pinged_at', o.runner_pinged_at,
              'cancel_requested_at', o.cancel_requested_at,
              'oldest_item_at', MIN(oi.created_at),
              'other_stations_pending', (
                SELECT count(*)::int
                  FROM public.hosp_order_items x
                 WHERE x.order_id = o.id
                   AND NOT public.hosp_device_serves_station(v_device.company_id, v_device.station_id, x.station_id, p_include_all)
                   AND x.status IN ('new', 'preparing')
              ),
              'items', jsonb_agg(jsonb_build_object(
                'id', oi.id,
                'round_no', r.round_no,
                'menu_item_id', oi.menu_item_id,
                'station_id', oi.station_id,
                'station_name', st.name,
                'name_ar', oi.name_snapshot,
                'icon_key', COALESCE(mi.icon_key, cat.icon_key),
                'qty', oi.qty,
                'note', oi.note,
                'guest_label', oi.guest_label,
                'status', oi.status,
                'started_at', oi.started_at,
                'ready_at', oi.ready_at,
                'updated_at', oi.updated_at,
                'modifiers', COALESCE((
                  SELECT jsonb_agg(jsonb_build_object(
                           'name_ar', oim.name_snapshot,
                           'icon_key', md.icon_key
                         ))
                    FROM public.hosp_order_item_modifiers oim
                    LEFT JOIN public.hosp_modifiers md ON md.id = oim.modifier_id
                   WHERE oim.order_item_id = oi.id
                ), '[]'::jsonb)
              ) ORDER BY r.round_no, oi.created_at)
            ) AS card
          FROM public.hosp_order_items oi
          JOIN public.hosp_orders o ON o.id = oi.order_id
          JOIN public.hosp_order_rounds r ON r.id = oi.round_id
          JOIN public.hosp_locations l ON l.id = o.location_id
          LEFT JOIN public.hosp_stations st ON st.id = oi.station_id
          LEFT JOIN public.hosp_guest_sessions gs ON gs.id = o.session_id
          LEFT JOIN public.hosp_menu_items mi ON mi.id = oi.menu_item_id
          LEFT JOIN public.hosp_categories cat ON cat.id = mi.category_id
         WHERE o.company_id = v_device.company_id
           AND public.hosp_device_serves_station(v_device.company_id, v_device.station_id, oi.station_id, p_include_all)
           AND o.status IN ('new', 'preparing', 'ready', 'cancel_requested')
           AND (
             oi.status IN ('new', 'preparing')
             OR (oi.status = 'ready' AND oi.ready_at > now() - interval '25 seconds')
           )
         GROUP BY o.id, l.id, gs.id
        ) sub
    ), '[]'::jsonb),
    'service_requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'order_id', o.id,
               'daily_number', o.daily_number,
               'service_type', o.service_type,
               'order_status', o.status,
               'location_name', l.name,
               'location_kind', l.kind,
               'floor', l.floor,
               'zone', l.zone,
               'device_id', COALESCE(o.source_device_id, gs.device_id),
               'device_name', public.hosp_resolve_order_device_name(o.source_device_id, o.session_id, o.location_id),
               'guest_name', COALESCE(o.guest_name_snapshot, gs.guest_name),
               'host_employee_name', COALESCE(gs.host_employee_name, l.owner_employee_name),
               'note', o.note,
               'acknowledged_at', o.acknowledged_at,
               'created_at', o.created_at
             ) ORDER BY o.created_at ASC)
        FROM public.hosp_orders o
        JOIN public.hosp_locations l ON l.id = o.location_id
        LEFT JOIN public.hosp_guest_sessions gs ON gs.id = o.session_id
       WHERE o.company_id = v_device.company_id
         AND o.order_kind = 'service'
         AND o.status IN ('new', 'preparing')
    ), '[]'::jsonb),
    'scheduled_orders', COALESCE((
      SELECT jsonb_agg(card ORDER BY scheduled_for ASC)
        FROM (
          SELECT
            o.scheduled_for,
            jsonb_build_object(
              'order_id', o.id,
              'daily_number', o.daily_number,
              'scheduled_for', o.scheduled_for,
              'location_name', l.name,
              'location_kind', l.kind,
              'floor', l.floor,
              'zone', l.zone,
              'device_id', COALESCE(o.source_device_id, gs.device_id),
              'device_name', public.hosp_resolve_order_device_name(o.source_device_id, o.session_id, o.location_id),
              'guest_name', COALESCE(o.guest_name_snapshot, gs.guest_name),
              'host_employee_name', COALESCE(gs.host_employee_name, l.owner_employee_name),
              'order_note', o.note,
              'items', jsonb_agg(jsonb_build_object(
                'id', oi.id,
                'station_id', oi.station_id,
                'station_name', st.name,
                'name_ar', oi.name_snapshot,
                'qty', oi.qty,
                'guest_label', oi.guest_label,
                'note', oi.note
              ) ORDER BY oi.created_at)
            ) AS card
          FROM public.hosp_order_items oi
          JOIN public.hosp_orders o ON o.id = oi.order_id
          JOIN public.hosp_locations l ON l.id = o.location_id
          LEFT JOIN public.hosp_stations st ON st.id = oi.station_id
          LEFT JOIN public.hosp_guest_sessions gs ON gs.id = o.session_id
         WHERE o.company_id = v_device.company_id
           AND public.hosp_device_serves_station(v_device.company_id, v_device.station_id, oi.station_id, p_include_all)
           AND o.status = 'scheduled'
           AND oi.status = 'new'
         GROUP BY o.id, l.id, gs.id
        ) sub
    ), '[]'::jsonb),
    'batch_summary', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'menu_item_id', t.menu_item_id,
               'name_ar', t.name_snapshot,
               'icon_key', t.icon_key,
               'modifiers_label', t.mods_label,
               'total_qty', t.total_qty
             ) ORDER BY t.total_qty DESC, t.name_snapshot)
        FROM (
          SELECT
            oi.menu_item_id,
            oi.name_snapshot,
            COALESCE(mi.icon_key, cat.icon_key) AS icon_key,
            COALESCE((
              SELECT string_agg(oim.name_snapshot, ' + ' ORDER BY oim.name_snapshot)
                FROM public.hosp_order_item_modifiers oim
               WHERE oim.order_item_id = oi.id
            ), '') AS mods_label,
            sum(oi.qty)::int AS total_qty
          FROM public.hosp_order_items oi
          JOIN public.hosp_orders o ON o.id = oi.order_id
          LEFT JOIN public.hosp_menu_items mi ON mi.id = oi.menu_item_id
          LEFT JOIN public.hosp_categories cat ON cat.id = mi.category_id
         WHERE o.company_id = v_device.company_id
           AND public.hosp_device_serves_station(v_device.company_id, v_device.station_id, oi.station_id, p_include_all)
           AND o.status IN ('new', 'preparing', 'cancel_requested')
           AND oi.status IN ('new', 'preparing')
         GROUP BY oi.menu_item_id, oi.name_snapshot, COALESCE(mi.icon_key, cat.icon_key), mods_label
        ) t
    ), '[]'::jsonb)
  );
END;
$$;

-- 4. Allow KDS tablet to accept / prepare / ready / apologize any item in its company
CREATE OR REPLACE FUNCTION public.hosp_station_set_item_status(
  p_token TEXT,
  p_item_ids UUID[],
  p_status TEXT,
  p_reason TEXT DEFAULT NULL,
  p_also_mark_unavailable BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device      public.hosp_devices;
  v_order_ids   UUID[];
  v_menu_ids    UUID[];
  v_oid         UUID;
  v_company_key TEXT;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('new', 'preparing', 'ready', 'unavailable') THEN
    RAISE EXCEPTION 'hosp: invalid item target status' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT oi.order_id), ARRAY[]::UUID[]),
         COALESCE(array_agg(DISTINCT oi.menu_item_id), ARRAY[]::UUID[])
    INTO v_order_ids, v_menu_ids
    FROM public.hosp_order_items oi
    JOIN public.hosp_orders o ON o.id = oi.order_id
   WHERE oi.id = ANY (p_item_ids)
     AND o.company_id = v_device.company_id
     AND o.status NOT IN ('delivered', 'cancelled');

  IF array_length(v_order_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'updated', 0);
  END IF;

  -- Promote scheduled order to preparing when kitchen clicks "start early", and stamp acknowledgement
  UPDATE public.hosp_orders
     SET status = CASE WHEN status = 'scheduled' THEN 'preparing' ELSE status END,
         acknowledged_at = CASE
           WHEN p_status IN ('preparing', 'ready', 'unavailable') THEN COALESCE(acknowledged_at, now())
           ELSE acknowledged_at
         END,
         is_on_hold = CASE WHEN p_status IN ('preparing', 'ready') THEN FALSE ELSE is_on_hold END
   WHERE id = ANY (v_order_ids);

  UPDATE public.hosp_order_items
     SET status = p_status,
         unavailable_reason = CASE
           WHEN p_status = 'unavailable' THEN COALESCE(NULLIF(LEFT(TRIM(p_reason), 200), ''), 'نفد الصنف حاليا')
           ELSE NULL
         END,
         started_at = CASE
           WHEN p_status = 'preparing' THEN COALESCE(started_at, now())
           WHEN p_status = 'new' THEN NULL
           ELSE started_at
         END,
         ready_at = CASE
           WHEN p_status = 'ready' THEN now()
           ELSE NULL
         END
   WHERE id = ANY (p_item_ids)
     AND company_id = v_device.company_id;

  IF p_status = 'unavailable' THEN
    UPDATE public.hosp_orders SET apology_ack_at = NULL WHERE id = ANY (v_order_ids);
    IF COALESCE(p_also_mark_unavailable, FALSE) AND array_length(v_menu_ids, 1) > 0 THEN
      UPDATE public.hosp_menu_items
         SET is_available = FALSE
       WHERE id = ANY (v_menu_ids) AND company_id = v_device.company_id;
      SELECT channel_key INTO v_company_key FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
      IF v_company_key IS NOT NULL THEN
        PERFORM public.hosp_broadcast('hosp:c:' || v_company_key, 'menu_changed', jsonb_build_object('source', 'kds_86'));
      END IF;
    END IF;
  END IF;

  FOREACH v_oid IN ARRAY v_order_ids LOOP
    PERFORM public.hosp_recompute_order_status(v_oid);
    PERFORM public.hosp_write_audit(
      v_device.company_id, 'hosp_orders', v_oid, 'item_status_' || p_status,
      LEFT(p_reason, 200), jsonb_build_object('item_ids', p_item_ids), v_device.id, v_oid
    );
    PERFORM public.hosp_ping_order_channels(
      v_oid,
      CASE WHEN p_status = 'unavailable' THEN 'item_unavailable' ELSE 'order_updated' END
    );
  END LOOP;

  RETURN jsonb_build_object('ok', TRUE, 'orders', v_order_ids);
END;
$$;

-- 5. Upgrade cancel resolution, item/modifier stock toggles, and open-mode sync for unstaffed stations
CREATE OR REPLACE FUNCTION public.hosp_station_resolve_cancel(
  p_token TEXT,
  p_order_id UUID,
  p_approve BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device    public.hosp_devices;
  v_order     public.hosp_orders;
  v_remaining INT;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order
    FROM public.hosp_orders
   WHERE id = p_order_id AND company_id = v_device.company_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: order not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_approve THEN
    UPDATE public.hosp_order_items
       SET status = 'cancelled'
     WHERE order_id = v_order.id
       AND company_id = v_device.company_id
       AND public.hosp_device_serves_station(v_device.company_id, v_device.station_id, station_id, TRUE)
       AND status NOT IN ('cancelled', 'unavailable');

    SELECT count(*) INTO v_remaining
      FROM public.hosp_order_items
     WHERE order_id = v_order.id
       AND status NOT IN ('cancelled', 'unavailable');

    IF v_remaining = 0 THEN
      UPDATE public.hosp_orders SET status = 'cancelled', cancelled_at = now() WHERE id = v_order.id;
    END IF;
  ELSE
    UPDATE public.hosp_orders
       SET status = 'preparing',
           cancel_requested_at = NULL,
           acknowledged_at = COALESCE(acknowledged_at, now())
     WHERE id = v_order.id;
    PERFORM public.hosp_recompute_order_status(v_order.id);
  END IF;

  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_orders', v_order.id,
    CASE WHEN p_approve THEN 'cancel_approved' ELSE 'cancel_rejected' END,
    NULL, '{}'::jsonb, v_device.id, v_order.id
  );
  PERFORM public.hosp_ping_order_channels(v_order.id, 'order_updated');

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_station_toggle_item(
  p_token TEXT,
  p_menu_item_id UUID,
  p_is_available BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device      public.hosp_devices;
  v_item        public.hosp_menu_items;
  v_company_key TEXT;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.hosp_menu_items
     SET is_available = COALESCE(p_is_available, FALSE)
   WHERE id = p_menu_item_id
     AND company_id = v_device.company_id
   RETURNING * INTO v_item;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: menu item does not belong to this company' USING ERRCODE = '42501';
  END IF;

  SELECT channel_key INTO v_company_key FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
  IF v_company_key IS NOT NULL THEN
    PERFORM public.hosp_broadcast('hosp:c:' || v_company_key, 'menu_changed', jsonb_build_object('item_id', v_item.id));
  END IF;

  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_menu_items', v_item.id,
    CASE WHEN v_item.is_available THEN 'kds_item_enable' ELSE 'kds_item_disable' END,
    NULL, '{}'::jsonb, v_device.id
  );

  RETURN jsonb_build_object('ok', TRUE, 'is_available', v_item.is_available);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_station_toggle_modifier(
  p_token TEXT,
  p_modifier_id UUID,
  p_is_available BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device      public.hosp_devices;
  v_mod         public.hosp_modifiers;
  v_company_key TEXT;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.hosp_modifiers m
     SET is_available = COALESCE(p_is_available, FALSE)
   WHERE m.id = p_modifier_id
     AND m.company_id = v_device.company_id
   RETURNING m.* INTO v_mod;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: modifier does not belong to this company' USING ERRCODE = '42501';
  END IF;

  SELECT channel_key INTO v_company_key FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
  IF v_company_key IS NOT NULL THEN
    PERFORM public.hosp_broadcast('hosp:c:' || v_company_key, 'menu_changed', jsonb_build_object('modifier_id', v_mod.id));
  END IF;

  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_modifiers', v_mod.id,
    CASE WHEN v_mod.is_available THEN 'kds_modifier_enable' ELSE 'kds_modifier_disable' END,
    NULL, '{}'::jsonb, v_device.id
  );

  RETURN jsonb_build_object('ok', TRUE, 'is_available', v_mod.is_available);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_station_set_open_mode(
  p_token TEXT,
  p_mode TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device      public.hosp_devices;
  v_settings    public.hosp_company_settings;
  v_station     public.hosp_stations;
  v_base        JSONB;
  v_next        JSONB;
  v_day_key     TEXT;
  v_dow         INT;
  v_updated_ids UUID[] := ARRAY[]::UUID[];
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;
  IF p_mode NOT IN ('force_open', 'open_today', 'force_closed', 'schedule') THEN
    RAISE EXCEPTION 'hosp: invalid station open mode' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_device.company_id;

  FOR v_station IN
    SELECT *
      FROM public.hosp_stations s
     WHERE s.company_id = v_device.company_id
       AND s.archived_at IS NULL
       AND public.hosp_device_serves_station(v_device.company_id, v_device.station_id, s.id, FALSE)
     FOR UPDATE
  LOOP
    v_base := COALESCE(v_station.opening_hours -> '_saved_hours', v_station.opening_hours - '_mode' - '_saved_hours');

    IF p_mode = 'schedule' THEN
      v_next := v_base;
    ELSIF p_mode = 'open_today' THEN
      v_dow := EXTRACT(DOW FROM (now() AT TIME ZONE COALESCE(NULLIF(v_settings.timezone, ''), 'Asia/Riyadh')))::int;
      v_day_key := (ARRAY['sun','mon','tue','wed','thu','fri','sat'])[v_dow + 1];
      v_next := jsonb_set(v_base, ARRAY[v_day_key], '[["00:00","24:00"]]'::jsonb, TRUE);
    ELSIF p_mode = 'force_open' THEN
      v_next := jsonb_build_object(
        '_mode', 'force_open',
        '_saved_hours', v_base,
        'sun', '[["00:00","24:00"]]'::jsonb,
        'mon', '[["00:00","24:00"]]'::jsonb,
        'tue', '[["00:00","24:00"]]'::jsonb,
        'wed', '[["00:00","24:00"]]'::jsonb,
        'thu', '[["00:00","24:00"]]'::jsonb,
        'fri', '[["00:00","24:00"]]'::jsonb,
        'sat', '[["00:00","24:00"]]'::jsonb
      );
    ELSE
      v_next := jsonb_build_object(
        '_mode', 'force_closed',
        '_saved_hours', v_base,
        'sun', '[]'::jsonb,
        'mon', '[]'::jsonb,
        'tue', '[]'::jsonb,
        'wed', '[]'::jsonb,
        'thu', '[]'::jsonb,
        'fri', '[]'::jsonb,
        'sat', '[]'::jsonb
      );
    END IF;

    UPDATE public.hosp_stations SET opening_hours = v_next WHERE id = v_station.id;
    v_updated_ids := array_append(v_updated_ids, v_station.id);

    PERFORM public.hosp_write_audit(
      v_device.company_id, 'hosp_stations', v_station.id, 'kds_set_open_mode_' || p_mode,
      NULL, '{}'::jsonb, v_device.id
    );
  END LOOP;

  IF array_length(v_updated_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'hosp: station not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'mode', p_mode, 'updated_stations', v_updated_ids);
END;
$$;

-- 6. Strict Function Privileges (0 Advisor 0028 / 0029 Warnings)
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

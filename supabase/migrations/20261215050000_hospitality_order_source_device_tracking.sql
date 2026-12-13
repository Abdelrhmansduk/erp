-- =============================================================================
-- Migration: 20261215050000_hospitality_order_source_device_tracking.sql
-- Purpose  :
--   1. Track exact `source_device_id` on `public.hosp_orders` so Kitchen/Bar KDS,
--      Delivery Runner screens, and ERP Live Operations identify both the exact
--      Office/Room AND the exact sending Tablet Device (or ERP Reception Host).
--   2. Backfill existing orders' `source_device_id` from `hosp_audit_log` /
--      `hosp_guest_sessions`.
--   3. Upgrade `hosp_create_service_request`, `hosp_serialize_order`,
--      `hosp_station_queue`, and `hosp_delivery_queue` to expose `device_id` &
--      `device_name` while preserving zero Supabase Advisor 0028/0029 warnings.
-- =============================================================================

BEGIN;

ALTER TABLE public.hosp_orders
  ADD COLUMN IF NOT EXISTS source_device_id UUID REFERENCES public.hosp_devices(id) ON DELETE SET NULL;

-- Backfill any existing orders from audit log or guest session
UPDATE public.hosp_orders o
   SET source_device_id = sub.actor_device_id
  FROM (
    SELECT DISTINCT ON (al.order_id) al.order_id, al.actor_device_id
      FROM public.hosp_audit_log al
     WHERE al.entity = 'hosp_orders'
       AND al.order_id IS NOT NULL
       AND al.actor_device_id IS NOT NULL
     ORDER BY al.order_id
  ) sub
 WHERE o.id = sub.order_id
   AND o.source_device_id IS NULL;

UPDATE public.hosp_orders o
   SET source_device_id = gs.device_id
  FROM public.hosp_guest_sessions gs
 WHERE o.session_id = gs.id
   AND gs.device_id IS NOT NULL
   AND o.source_device_id IS NULL;

CREATE OR REPLACE FUNCTION public.hosp_populate_order_source_device()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.source_device_id IS NULL AND NEW.session_id IS NOT NULL THEN
    SELECT gs.device_id
      INTO NEW.source_device_id
      FROM public.hosp_guest_sessions gs
     WHERE gs.id = NEW.session_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hosp_orders_populate_source_device ON public.hosp_orders;
CREATE TRIGGER hosp_orders_populate_source_device
  BEFORE INSERT ON public.hosp_orders
  FOR EACH ROW EXECUTE FUNCTION public.hosp_populate_order_source_device();

CREATE OR REPLACE FUNCTION public.hosp_sync_order_device_from_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.entity = 'hosp_orders'
     AND NEW.actor_device_id IS NOT NULL
     AND NEW.order_id IS NOT NULL
     AND NEW.action IN ('create_order', 'add_round') THEN
    UPDATE public.hosp_orders
       SET source_device_id = COALESCE(source_device_id, NEW.actor_device_id)
     WHERE id = NEW.order_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hosp_audit_sync_order_device ON public.hosp_audit_log;
CREATE TRIGGER hosp_audit_sync_order_device
  AFTER INSERT ON public.hosp_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.hosp_sync_order_device_from_audit();

CREATE OR REPLACE FUNCTION public.hosp_resolve_order_device_name(
  p_source_device_id UUID,
  p_session_id UUID,
  p_location_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name          TEXT;
  v_sess_dev_id   UUID;
  v_has_session   BOOLEAN := FALSE;
BEGIN
  IF p_source_device_id IS NOT NULL THEN
    SELECT d.name INTO v_name FROM public.hosp_devices d WHERE d.id = p_source_device_id;
    IF v_name IS NOT NULL THEN
      RETURN v_name;
    END IF;
  END IF;

  IF p_session_id IS NOT NULL THEN
    SELECT TRUE, gs.device_id
      INTO v_has_session, v_sess_dev_id
      FROM public.hosp_guest_sessions gs
     WHERE gs.id = p_session_id;

    IF v_sess_dev_id IS NOT NULL THEN
      SELECT d.name INTO v_name FROM public.hosp_devices d WHERE d.id = v_sess_dev_id;
      IF v_name IS NOT NULL THEN
        RETURN v_name;
      END IF;
    ELSIF v_has_session THEN
      RETURN 'لوحة الإدارة / الاستقبال';
    END IF;
  END IF;

  IF p_location_id IS NOT NULL THEN
    SELECT d.name
      INTO v_name
      FROM public.hosp_devices d
     WHERE d.location_id = p_location_id
       AND d.revoked_at IS NULL
     ORDER BY d.paired_at DESC NULLS LAST, d.created_at DESC
     LIMIT 1;
    IF v_name IS NOT NULL THEN
      RETURN v_name;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_create_service_request(
  p_token TEXT,
  p_client_request_id UUID,
  p_service_type TEXT,
  p_note TEXT DEFAULT NULL,
  p_session_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device     public.hosp_devices;
  v_settings   public.hosp_company_settings;
  v_existing   UUID;
  v_bdate      DATE;
  v_daily_no   INT;
  v_order_id   UUID;
  v_st_ids     UUID[];
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'location' OR v_device.location_id IS NULL THEN
    RAISE EXCEPTION 'hosp: only location tablets can request hospitality service' USING ERRCODE = '42501';
  END IF;
  IF p_service_type NOT IN ('water_refill', 'napkins_utensils', 'clear_table', 'call_attendant') THEN
    RAISE EXCEPTION 'hosp: unsupported service request type' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_existing
    FROM public.hosp_orders
   WHERE company_id = v_device.company_id AND client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN public.hosp_serialize_order(v_existing);
  END IF;

  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
  v_bdate := (now() AT TIME ZONE COALESCE(NULLIF(v_settings.timezone, ''), 'Asia/Riyadh'))::date;
  v_daily_no := public.hosp_next_daily_number(v_device.company_id, v_bdate);

  INSERT INTO public.hosp_orders (
    company_id, business_date, daily_number, location_id, session_id, source_device_id,
    client_request_id, order_kind, service_type, status, note
  ) VALUES (
    v_device.company_id, v_bdate, v_daily_no, v_device.location_id, p_session_id, v_device.id,
    p_client_request_id, 'service', p_service_type, 'new',
    NULLIF(LEFT(TRIM(COALESCE(p_note, '')), 200), '')
  )
  RETURNING id INTO v_order_id;

  SELECT COALESCE(array_agg(id), ARRAY[]::UUID[])
    INTO v_st_ids
    FROM public.hosp_stations
   WHERE company_id = v_device.company_id AND archived_at IS NULL;

  PERFORM public.hosp_ping_order_channels(v_order_id, 'service_requested', v_st_ids);

  RETURN public.hosp_serialize_order(v_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_serialize_order(p_order_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', o.id,
    'company_id', o.company_id,
    'business_date', o.business_date,
    'daily_number', o.daily_number,
    'order_kind', o.order_kind,
    'service_type', o.service_type,
    'location_id', o.location_id,
    'location_name', l.name,
    'location_kind', l.kind,
    'floor', l.floor,
    'zone', l.zone,
    'device_id', COALESCE(o.source_device_id, gs.device_id),
    'device_name', public.hosp_resolve_order_device_name(o.source_device_id, o.session_id, o.location_id),
    'session_id', o.session_id,
    'parent_order_id', o.parent_order_id,
    'status', o.status,
    'scheduled_for', o.scheduled_for,
    'guest_name', COALESCE(o.guest_name_snapshot, gs.guest_name),
    'host_employee_name', COALESCE(gs.host_employee_name, l.owner_employee_name),
    'note', o.note,
    'acknowledged_at', o.acknowledged_at,
    'is_on_hold', o.is_on_hold,
    'hold_reason', o.hold_reason,
    'runner_pinged_at', o.runner_pinged_at,
    'guest_rating', o.guest_rating,
    'apology_ack_at', o.apology_ack_at,
    'ready_at', o.ready_at,
    'picked_up_at', o.picked_up_at,
    'delivered_at', o.delivered_at,
    'created_at', o.created_at,
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', oi.id,
               'round_no', r.round_no,
               'menu_item_id', oi.menu_item_id,
               'station_id', oi.station_id,
               'station_name', st.name,
               'name_ar', oi.name_snapshot,
               'name_en', mi.name_en,
               'icon_key', COALESCE(mi.icon_key, cat.icon_key),
               'image_url', mi.image_url,
               'prep_minutes', COALESCE(mi.prep_minutes, 5),
               'qty', oi.qty,
               'note', oi.note,
               'guest_label', oi.guest_label,
               'status', oi.status,
               'unavailable_reason', oi.unavailable_reason,
               'started_at', oi.started_at,
               'ready_at', oi.ready_at,
               'updated_at', oi.updated_at,
               'modifiers', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                          'id', oim.id,
                          'modifier_id', oim.modifier_id,
                          'name_ar', oim.name_snapshot,
                          'name_en', md.name_en,
                          'icon_key', md.icon_key
                        ))
                   FROM public.hosp_order_item_modifiers oim
                   LEFT JOIN public.hosp_modifiers md ON md.id = oim.modifier_id
                  WHERE oim.order_item_id = oi.id
               ), '[]'::jsonb)
             ) ORDER BY r.round_no, oi.created_at)
        FROM public.hosp_order_items oi
        JOIN public.hosp_order_rounds r ON r.id = oi.round_id
        LEFT JOIN public.hosp_stations st ON st.id = oi.station_id
        LEFT JOIN public.hosp_menu_items mi ON mi.id = oi.menu_item_id
        LEFT JOIN public.hosp_categories cat ON cat.id = mi.category_id
       WHERE oi.order_id = o.id
    ), '[]'::jsonb)
  )
  FROM public.hosp_orders o
  JOIN public.hosp_locations l ON l.id = o.location_id
  LEFT JOIN public.hosp_guest_sessions gs ON gs.id = o.session_id
  WHERE o.id = p_order_id;
$$;

CREATE OR REPLACE FUNCTION public.hosp_station_queue(p_token TEXT)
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
                   AND x.station_id <> v_device.station_id
                   AND x.status IN ('new', 'preparing')
              ),
              'items', jsonb_agg(jsonb_build_object(
                'id', oi.id,
                'round_no', r.round_no,
                'menu_item_id', oi.menu_item_id,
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
          LEFT JOIN public.hosp_guest_sessions gs ON gs.id = o.session_id
          LEFT JOIN public.hosp_menu_items mi ON mi.id = oi.menu_item_id
          LEFT JOIN public.hosp_categories cat ON cat.id = mi.category_id
         WHERE oi.station_id = v_device.station_id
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
                'name_ar', oi.name_snapshot,
                'qty', oi.qty,
                'guest_label', oi.guest_label,
                'note', oi.note
              ) ORDER BY oi.created_at)
            ) AS card
          FROM public.hosp_order_items oi
          JOIN public.hosp_orders o ON o.id = oi.order_id
          JOIN public.hosp_locations l ON l.id = o.location_id
          LEFT JOIN public.hosp_guest_sessions gs ON gs.id = o.session_id
         WHERE oi.station_id = v_device.station_id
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
         WHERE oi.station_id = v_device.station_id
           AND o.status IN ('new', 'preparing', 'cancel_requested')
           AND oi.status IN ('new', 'preparing')
         GROUP BY oi.menu_item_id, oi.name_snapshot, COALESCE(mi.icon_key, cat.icon_key), mods_label
        ) t
    ), '[]'::jsonb)
  );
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
               'device_id', COALESCE(o.source_device_id, gs.device_id),
               'device_name', public.hosp_resolve_order_device_name(o.source_device_id, o.session_id, o.location_id),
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
               'device_id', COALESCE(p.source_device_id, gs.device_id),
               'device_name', public.hosp_resolve_order_device_name(p.source_device_id, p.session_id, p.location_id),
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
        LEFT JOIN public.hosp_guest_sessions gs ON gs.id = p.session_id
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

-- Strict Function Privileges (0 Advisor 0028 / 0029 Warnings)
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

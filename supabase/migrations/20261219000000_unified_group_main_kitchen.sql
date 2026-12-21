-- =============================================================================
-- Migration: 20261219000000_unified_group_main_kitchen.sql
-- Purpose  :
--   Unify the Hospitality Main Kitchen & Coffee Bar (`role = 'station'`) and
--   Hospitality Delivery Runner (`role = 'delivery'`) into ONE shared central
--   operation serving ALL companies in Khalid Al-Sulaim Holding Group
--   (`SAF`, `YAQ`, `TOP`, `KAS`, `DAR`, `HOLDING`), while keeping each office's
--   locations, visitor tablets (`role = 'location'`), order ownership, and
--   monthly accounting postings (`hosp_monthly_postings`) accurately attributed
--   to each company's own `company_id` and cost centers:
--
--   1. Synchronize active `hosp_stations` opening hours & open/close overrides
--      across all companies by `kind` (`bar`, `kitchen`, `other`) + automatic
--      trigger `hosp_sync_group_station_hours` so opening/closing or updating
--      Main Kitchen hours in any company applies group-wide immediately.
--   2. Upgrade `hosp_device_serves_station`, `hosp_station_queue`,
--      `hosp_delivery_queue`, `hosp_ping_order_channels`, and
--      `hosp_device_bootstrap` so a single Main Kitchen KDS or Delivery iPad
--      (regardless of which `company_id` it was paired under) receives instant
--      Realtime broadcasts and live orders/service requests from ALL companies,
--      tagging every card with `company_id`.
--   3. Upgrade `hosp_station_set_item_status`, `hosp_station_control_order`,
--      `hosp_station_resolve_cancel`, `hosp_station_toggle_item`,
--      `hosp_station_toggle_modifier`, `hosp_station_set_open_mode`, and
--      `hosp_delivery_update` to operate seamlessly across all companies while
--      recording audit entries under each order's true `company_id` and
--      synchronizing 86'd stock / modifier availability across the entire group.
--   4. Allow authorized hospitality viewers/managers of any company to view
--      shared `station` and `delivery` devices in `hosp_devices` (`SELECT` RLS)
--      so ERP admins see the active shared Main Kitchen tablet from every tab.
--   5. Maintain zero Supabase Security Advisor 0025 / 0028 / 0029 warnings.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Align existing station opening hours & open modes across all companies
--    and keep them synchronized automatically via trigger
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_kind  TEXT;
  v_hours JSONB;
  v_warn  INT;
  v_late  INT;
BEGIN
  FOR v_kind IN SELECT DISTINCT kind FROM public.hosp_stations WHERE archived_at IS NULL LOOP
    SELECT s.opening_hours, s.warn_minutes, s.late_minutes
      INTO v_hours, v_warn, v_late
      FROM public.hosp_stations s
     WHERE s.kind = v_kind
       AND s.archived_at IS NULL
     ORDER BY
       CASE
         WHEN COALESCE(s.opening_hours ->> '_mode', '') = 'force_open' THEN 0
         WHEN s.company_id = 'HOLDING' THEN 1
         WHEN s.company_id = 'SAF' THEN 2
         ELSE 3
       END,
       s.updated_at DESC NULLS LAST
     LIMIT 1;

    IF v_hours IS NOT NULL THEN
      UPDATE public.hosp_stations
         SET opening_hours = v_hours,
             warn_minutes  = COALESCE(v_warn, warn_minutes),
             late_minutes  = COALESCE(v_late, late_minutes)
       WHERE kind = v_kind
         AND archived_at IS NULL;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_broadcast_all_companies_menu_changed(p_payload JSONB DEFAULT '{}'::jsonb)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ckey TEXT;
BEGIN
  FOR v_ckey IN
    SELECT DISTINCT cs.channel_key
      FROM public.hosp_company_settings cs
     WHERE cs.channel_key IS NOT NULL
  LOOP
    PERFORM public.hosp_broadcast('hosp:c:' || v_ckey, 'menu_changed', COALESCE(p_payload, '{}'::jsonb));
  END LOOP;
  PERFORM public.hosp_broadcast('hosp:kitchen:group', 'menu_changed', COALESCE(p_payload, '{}'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_inherit_group_station_hours()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing RECORD;
BEGIN
  IF NEW.archived_at IS NULL THEN
    SELECT s.opening_hours, s.warn_minutes, s.late_minutes
      INTO v_existing
      FROM public.hosp_stations s
     WHERE s.kind = NEW.kind
       AND s.archived_at IS NULL
     ORDER BY
       CASE WHEN COALESCE(s.opening_hours ->> '_mode', '') = 'force_open' THEN 0 ELSE 1 END,
       s.updated_at DESC NULLS LAST
     LIMIT 1;

    IF FOUND AND v_existing.opening_hours IS NOT NULL THEN
      NEW.opening_hours := v_existing.opening_hours;
      NEW.warn_minutes  := COALESCE(v_existing.warn_minutes, NEW.warn_minutes);
      NEW.late_minutes  := COALESCE(v_existing.late_minutes, NEW.late_minutes);
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hosp_stations_inherit_group_hours ON public.hosp_stations;
CREATE TRIGGER hosp_stations_inherit_group_hours
  BEFORE INSERT ON public.hosp_stations
  FOR EACH ROW
  EXECUTE FUNCTION public.hosp_inherit_group_station_hours();

CREATE OR REPLACE FUNCTION public.hosp_sync_group_station_hours()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF NEW.archived_at IS NULL THEN
    UPDATE public.hosp_stations
       SET opening_hours = NEW.opening_hours,
           warn_minutes  = NEW.warn_minutes,
           late_minutes  = NEW.late_minutes
     WHERE kind = NEW.kind
       AND archived_at IS NULL
       AND id <> NEW.id;

    PERFORM public.hosp_broadcast_all_companies_menu_changed(
      jsonb_build_object('source', 'group_station_sync', 'kind', NEW.kind)
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hosp_stations_sync_group_hours ON public.hosp_stations;
CREATE TRIGGER hosp_stations_sync_group_hours
  AFTER UPDATE OF opening_hours, warn_minutes, late_minutes ON public.hosp_stations
  FOR EACH ROW
  EXECUTE FUNCTION public.hosp_sync_group_station_hours();

-- -----------------------------------------------------------------------------
-- 2. Allow all authorized hospitality managers/viewers to see shared
--    `station` (Main Kitchen / Bar) and `delivery` tablets in ERP DevicesPanel
--    while keeping `location` (office/room) tablets strictly per-company
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS hosp_devices_select ON public.hosp_devices;
CREATE POLICY hosp_devices_select
  ON public.hosp_devices
  FOR SELECT
  TO authenticated
  USING (
    ARRAY[company_id, '*'] && (SELECT app_rls.hosp_viewable_companies())
    OR (
      role IN ('station', 'delivery')
      AND cardinality((SELECT app_rls.hosp_viewable_companies())) > 0
    )
  );

-- -----------------------------------------------------------------------------
-- 3. Group-wide station serving predicate & deduplicated Main Kitchen catalog
-- -----------------------------------------------------------------------------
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
    COALESCE(p_include_all, FALSE)
    OR p_target_station_id = p_device_station_id
    OR EXISTS (
      SELECT 1
        FROM public.hosp_stations ds
        JOIN public.hosp_stations ts ON ts.id = p_target_station_id
       WHERE ds.id = p_device_station_id
         AND ds.kind = ts.kind
    )
    OR NOT EXISTS (
      SELECT 1
        FROM public.hosp_devices d
        JOIN public.hosp_stations ds ON ds.id = d.station_id
        JOIN public.hosp_stations ts ON ts.id = p_target_station_id
       WHERE d.role = 'station'
         AND ds.kind = ts.kind
         AND d.paired_at IS NOT NULL
         AND d.revoked_at IS NULL
         AND COALESCE(d.last_seen_at, d.paired_at) > now() - interval '15 minutes'
    );
$$;

CREATE OR REPLACE FUNCTION public.hosp_kitchen_menu_snapshot(
  p_anchor_company_id TEXT,
  p_anchor_station_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH rep_stations AS (
    SELECT DISTINCT ON (s.kind)
      s.id,
      s.name,
      s.kind,
      s.opening_hours,
      s.warn_minutes,
      s.late_minutes
    FROM public.hosp_stations s
    JOIN public.hosp_company_settings cs ON cs.company_id = s.company_id
    WHERE s.archived_at IS NULL
    ORDER BY
      s.kind,
      (CASE WHEN p_anchor_station_id IS NOT NULL AND s.id = p_anchor_station_id THEN 0
            WHEN s.company_id = p_anchor_company_id THEN 1
            WHEN s.company_id = 'HOLDING' THEN 2
            ELSE 3 END),
      s.created_at ASC
  ),
  rep_categories AS (
    SELECT DISTINCT ON (LOWER(TRIM(c.name_ar)))
      c.id,
      c.name_ar,
      c.name_en,
      c.icon_key,
      c.sort_order,
      LOWER(TRIM(c.name_ar)) AS norm_name
    FROM public.hosp_categories c
    JOIN public.hosp_company_settings cs ON cs.company_id = c.company_id
    WHERE c.archived_at IS NULL
    ORDER BY
      LOWER(TRIM(c.name_ar)),
      (CASE WHEN c.company_id = p_anchor_company_id THEN 0
            WHEN c.company_id = 'HOLDING' THEN 1
            ELSE 2 END),
      c.sort_order ASC
  ),
  rep_items AS (
    SELECT DISTINCT ON (LOWER(TRIM(i.name_ar)))
      i.id,
      COALESCE(rc.id, i.category_id) AS category_id,
      COALESCE(rs.id, i.station_id) AS station_id,
      i.name_ar,
      i.name_en,
      i.description,
      i.image_url,
      COALESCE(i.icon_key, c.icon_key) AS icon_key,
      i.prep_minutes,
      EXISTS (
        SELECT 1
          FROM public.hosp_menu_items i2
         WHERE i2.archived_at IS NULL
           AND LOWER(TRIM(i2.name_ar)) = LOWER(TRIM(i.name_ar))
           AND i2.is_available = TRUE
      ) AS is_available,
      i.sort_order
    FROM public.hosp_menu_items i
    JOIN public.hosp_categories c ON c.id = i.category_id AND c.archived_at IS NULL
    JOIN public.hosp_stations s ON s.id = i.station_id AND s.archived_at IS NULL
    LEFT JOIN rep_categories rc ON rc.norm_name = LOWER(TRIM(c.name_ar))
    LEFT JOIN rep_stations rs ON rs.kind = s.kind
    WHERE i.archived_at IS NULL
    ORDER BY
      LOWER(TRIM(i.name_ar)),
      (CASE WHEN i.company_id = p_anchor_company_id THEN 0
            WHEN i.company_id = 'HOLDING' THEN 1
            ELSE 2 END),
      i.sort_order ASC
  )
  SELECT jsonb_build_object(
    'categories', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', rc.id,
               'name_ar', rc.name_ar,
               'name_en', rc.name_en,
               'icon_key', rc.icon_key,
               'sort_order', rc.sort_order
             ) ORDER BY rc.sort_order, rc.name_ar)
        FROM rep_categories rc
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', ri.id,
               'category_id', ri.category_id,
               'station_id', ri.station_id,
               'name_ar', ri.name_ar,
               'name_en', ri.name_en,
               'description', ri.description,
               'image_url', ri.image_url,
               'icon_key', ri.icon_key,
               'prep_minutes', ri.prep_minutes,
               'is_available', ri.is_available,
               'sort_order', ri.sort_order,
               'modifier_groups', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                          'id', g.id,
                          'name_ar', g.name_ar,
                          'name_en', g.name_en,
                          'min_select', g.min_select,
                          'max_select', g.max_select,
                          'modifiers', COALESCE((
                            SELECT jsonb_agg(jsonb_build_object(
                                     'id', m.id,
                                     'name_ar', m.name_ar,
                                     'name_en', m.name_en,
                                     'icon_key', m.icon_key,
                                     'is_default', m.is_default,
                                     'is_available', EXISTS (
                                       SELECT 1
                                         FROM public.hosp_modifiers m2
                                        WHERE m2.archived_at IS NULL
                                          AND LOWER(TRIM(m2.name_ar)) = LOWER(TRIM(m.name_ar))
                                          AND COALESCE(m2.is_available, TRUE) = TRUE
                                     ),
                                     'extra_cost', m.extra_cost
                                   ) ORDER BY m.sort_order, m.name_ar)
                              FROM public.hosp_modifiers m
                             WHERE m.group_id = g.id AND m.archived_at IS NULL
                          ), '[]'::jsonb)
                        ) ORDER BY g.sort_order, g.name_ar)
                   FROM public.hosp_modifier_groups g
                  WHERE g.menu_item_id = ri.id
               ), '[]'::jsonb)
             ) ORDER BY ri.sort_order, ri.name_ar)
        FROM rep_items ri
    ), '[]'::jsonb),
    'stations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', rs.id,
               'name', rs.name,
               'kind', rs.kind,
               'opening_hours', rs.opening_hours,
               'warn_minutes', rs.warn_minutes,
               'late_minutes', rs.late_minutes
             ) ORDER BY rs.name)
        FROM rep_stations rs
    ), '[]'::jsonb)
  );
$$;

-- -----------------------------------------------------------------------------
-- 4. Upgrade `hosp_device_bootstrap` & `hosp_ping_order_channels` for instant
--    group-wide Main Kitchen & Delivery Realtime notifications
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_device_bootstrap(p_token TEXT, p_app_version TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device        public.hosp_devices;
  v_settings      public.hosp_company_settings;
  v_location      public.hosp_locations;
  v_station       public.hosp_stations;
  v_topics        JSONB;
  v_group_enabled BOOLEAN;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_device.company_id;

  PERFORM set_config('hosp.internal', 'on', TRUE);
  UPDATE public.hosp_devices
     SET last_seen_at = now(),
         app_version = COALESCE(LEFT(p_app_version, 40), app_version)
   WHERE id = v_device.id;
  PERFORM set_config('hosp.internal', 'off', TRUE);

  v_topics := jsonb_build_object('company', 'hosp:c:' || v_settings.channel_key);

  IF v_device.location_id IS NOT NULL THEN
    SELECT * INTO v_location FROM public.hosp_locations WHERE id = v_device.location_id;
    v_topics := v_topics || jsonb_build_object('location', 'hosp:l:' || v_location.channel_key);
  END IF;
  IF v_device.station_id IS NOT NULL THEN
    SELECT * INTO v_station FROM public.hosp_stations WHERE id = v_device.station_id;
    v_topics := v_topics || jsonb_build_object(
      'station', 'hosp:s:' || v_station.channel_key,
      'group_kitchen', 'hosp:kitchen:group'
    );
  END IF;
  IF v_device.role = 'delivery' THEN
    v_topics := v_topics || jsonb_build_object(
      'delivery', 'hosp:d:' || v_settings.channel_key,
      'group_kitchen', 'hosp:kitchen:group'
    );
  END IF;

  IF v_device.role IN ('station', 'delivery') THEN
    SELECT EXISTS (SELECT 1 FROM public.hosp_company_settings WHERE enabled = TRUE)
      INTO v_group_enabled;
  ELSE
    v_group_enabled := v_settings.enabled;
  END IF;

  RETURN jsonb_build_object(
    'device', jsonb_build_object(
      'id', v_device.id, 'name', v_device.name, 'role', v_device.role, 'company_id', v_device.company_id
    ),
    'company', jsonb_build_object(
      'company_id', v_settings.company_id,
      'enabled', COALESCE(v_group_enabled, TRUE),
      'languages', v_settings.languages,
      'idle_seconds', v_settings.idle_seconds,
      'session_idle_minutes', v_settings.session_idle_minutes,
      'max_items_per_order', v_settings.max_items_per_order,
      'max_items_per_session', v_settings.max_items_per_session,
      'timezone', v_settings.timezone,
      'logo_url', v_settings.logo_url,
      'welcome_title_ar', v_settings.welcome_title_ar,
      'welcome_title_en', v_settings.welcome_title_en,
      'has_admin_pin', (v_settings.admin_pin IS NOT NULL AND length(trim(v_settings.admin_pin)) > 0),
      'admin_pin', v_settings.admin_pin,
      'ring_until_started', v_settings.ring_until_started,
      'promo_slides', COALESCE(v_settings.promo_slides, '[]'::jsonb)
    ),
    'location', CASE WHEN v_location.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_location.id,
      'name', v_location.name,
      'kind', v_location.kind,
      'floor', v_location.floor,
      'zone', v_location.zone,
      'owner_employee_name', v_location.owner_employee_name,
      'archived', v_location.archived_at IS NOT NULL
    ) END,
    'station', CASE WHEN v_station.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_station.id,
      'name', v_station.name,
      'kind', v_station.kind,
      'warn_minutes', v_station.warn_minutes,
      'late_minutes', v_station.late_minutes,
      'archived', v_station.archived_at IS NOT NULL
    ) END,
    'topics', v_topics,
    'menu', CASE
      WHEN v_device.role IN ('station', 'delivery') THEN public.hosp_kitchen_menu_snapshot(v_device.company_id, v_device.station_id)
      ELSE public.hosp_menu_snapshot(v_device.company_id)
    END,
    'server_time', now()
  );
END;
$$;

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
  v_order   public.hosp_orders;
  v_loc_key TEXT;
  v_d_key   TEXT;
  v_st_key  TEXT;
BEGIN
  SELECT * INTO v_order FROM public.hosp_orders WHERE id = p_order_id;
  IF NOT FOUND THEN RETURN; END IF;

  -- 1. Notify the originating office/room visitor tablet exclusively
  SELECT channel_key INTO v_loc_key FROM public.hosp_locations WHERE id = v_order.location_id;
  IF v_loc_key IS NOT NULL THEN
    PERFORM public.hosp_broadcast(
      'hosp:l:' || v_loc_key,
      p_event,
      jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'company_id', v_order.company_id)
    );
  END IF;

  -- 2. Notify the unified group-wide Main Kitchen & Delivery channel
  PERFORM public.hosp_broadcast(
    'hosp:kitchen:group',
    p_event,
    jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'kind', v_order.order_kind, 'company_id', v_order.company_id)
  );

  -- 3. Also notify existing station & delivery channels across all active companies
  --    so any already-open iPad wakes up immediately before its next bootstrap refresh
  IF v_order.order_kind = 'service'
     OR v_order.status IN ('new', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled') THEN
    FOR v_d_key IN
      SELECT DISTINCT cs.channel_key
        FROM public.hosp_company_settings cs
       WHERE cs.channel_key IS NOT NULL
    LOOP
      PERFORM public.hosp_broadcast(
        'hosp:d:' || v_d_key,
        p_event,
        jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'kind', v_order.order_kind, 'company_id', v_order.company_id)
      );
    END LOOP;
  END IF;

  FOR v_st_key IN
    SELECT DISTINCT s.channel_key
      FROM public.hosp_stations s
     WHERE s.archived_at IS NULL
       AND s.channel_key IS NOT NULL
  LOOP
    PERFORM public.hosp_broadcast(
      'hosp:s:' || v_st_key,
      p_event,
      jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'company_id', v_order.company_id)
    );
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Unified Main Kitchen Queue (`hosp_station_queue`) across all companies
-- -----------------------------------------------------------------------------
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

  -- Release due scheduled meeting orders across all companies
  PERFORM public.hosp_release_due_scheduled_orders(NULL);

  RETURN jsonb_build_object(
    'unstaffed_station_ids', COALESCE((
      SELECT jsonb_agg(s.id)
        FROM public.hosp_stations s
       WHERE s.archived_at IS NULL
         AND s.id <> v_device.station_id
         AND NOT EXISTS (
           SELECT 1
             FROM public.hosp_devices d
             JOIN public.hosp_stations ds ON ds.id = d.station_id
            WHERE d.role = 'station'
              AND ds.kind = s.kind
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
              'company_id', o.company_id,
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
         WHERE public.hosp_device_serves_station(v_device.company_id, v_device.station_id, oi.station_id, p_include_all)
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
               'company_id', o.company_id,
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
       WHERE o.order_kind = 'service'
         AND o.status IN ('new', 'preparing')
    ), '[]'::jsonb),
    'scheduled_orders', COALESCE((
      SELECT jsonb_agg(card ORDER BY scheduled_for ASC)
        FROM (
          SELECT
            o.scheduled_for,
            jsonb_build_object(
              'order_id', o.id,
              'company_id', o.company_id,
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
         WHERE public.hosp_device_serves_station(v_device.company_id, v_device.station_id, oi.station_id, p_include_all)
           AND o.status = 'scheduled'
           AND oi.status = 'new'
         GROUP BY o.id, l.id, gs.id
        ) sub
    ), '[]'::jsonb),
    'batch_summary', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'menu_item_id', t.sample_menu_item_id,
               'name_ar', t.name_snapshot,
               'icon_key', t.icon_key,
               'modifiers_label', t.mods_label,
               'total_qty', t.total_qty
             ) ORDER BY t.total_qty DESC, t.name_snapshot)
        FROM (
          SELECT
            (array_agg(oi.menu_item_id))[1] AS sample_menu_item_id,
            MIN(oi.name_snapshot) AS name_snapshot,
            MAX(COALESCE(mi.icon_key, cat.icon_key)) AS icon_key,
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
         WHERE public.hosp_device_serves_station(v_device.company_id, v_device.station_id, oi.station_id, p_include_all)
           AND o.status IN ('new', 'preparing', 'cancel_requested')
           AND oi.status IN ('new', 'preparing')
         GROUP BY LOWER(TRIM(oi.name_snapshot)), mods_label
        ) t
    ), '[]'::jsonb)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Cross-Company KDS Actions (Accept, Ready, Apologize, Hold, Cancel, Stock, Hours)
-- -----------------------------------------------------------------------------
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
  v_device     public.hosp_devices;
  v_order_ids  UUID[];
  v_menu_ids   UUID[];
  v_oid        UUID;
  v_order_comp TEXT;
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
     AND o.status NOT IN ('delivered', 'cancelled');

  IF array_length(v_order_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'updated', 0);
  END IF;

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
   WHERE id = ANY (p_item_ids);

  IF p_status = 'unavailable' THEN
    UPDATE public.hosp_orders SET apology_ack_at = NULL WHERE id = ANY (v_order_ids);
    IF COALESCE(p_also_mark_unavailable, FALSE) AND array_length(v_menu_ids, 1) > 0 THEN
      UPDATE public.hosp_menu_items target
         SET is_available = FALSE
       WHERE target.id = ANY (v_menu_ids)
          OR LOWER(TRIM(target.name_ar)) IN (
            SELECT LOWER(TRIM(src.name_ar))
              FROM public.hosp_menu_items src
             WHERE src.id = ANY (v_menu_ids)
          );
      PERFORM public.hosp_broadcast_all_companies_menu_changed(jsonb_build_object('source', 'kds_86'));
    END IF;
  END IF;

  FOREACH v_oid IN ARRAY v_order_ids LOOP
    SELECT company_id INTO v_order_comp FROM public.hosp_orders WHERE id = v_oid;
    PERFORM public.hosp_recompute_order_status(v_oid);
    PERFORM public.hosp_write_audit(
      COALESCE(v_order_comp, v_device.company_id),
      'hosp_orders',
      v_oid,
      'item_status_' || p_status,
      LEFT(p_reason, 200),
      jsonb_build_object('item_ids', p_item_ids),
      v_device.id,
      v_oid
    );
    PERFORM public.hosp_ping_order_channels(
      v_oid,
      CASE WHEN p_status = 'unavailable' THEN 'item_unavailable' ELSE 'order_updated' END
    );
  END LOOP;

  RETURN jsonb_build_object('ok', TRUE, 'orders', v_order_ids);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_station_control_order(
  p_token TEXT,
  p_order_id UUID,
  p_control TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device public.hosp_devices;
  v_order  public.hosp_orders;
  v_d_key  TEXT;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role NOT IN ('station', 'delivery') THEN
    RAISE EXCEPTION 'hosp: station or delivery device required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order
    FROM public.hosp_orders
   WHERE id = p_order_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: order not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_control = 'acknowledge' THEN
    UPDATE public.hosp_orders SET acknowledged_at = COALESCE(acknowledged_at, now()) WHERE id = v_order.id;
  ELSIF p_control = 'hold' THEN
    UPDATE public.hosp_orders
       SET is_on_hold = TRUE,
           acknowledged_at = COALESCE(acknowledged_at, now()),
           hold_reason = COALESCE(NULLIF(LEFT(TRIM(p_reason), 160), ''), 'بانتظار مزامنة القسم الآخر')
     WHERE id = v_order.id;
  ELSIF p_control = 'resume' THEN
    UPDATE public.hosp_orders SET is_on_hold = FALSE, hold_reason = NULL WHERE id = v_order.id;
  ELSIF p_control = 'ping_runner' THEN
    UPDATE public.hosp_orders SET runner_pinged_at = now() WHERE id = v_order.id;
    PERFORM public.hosp_broadcast(
      'hosp:kitchen:group',
      'runner_pinged',
      jsonb_build_object('order_id', v_order.id, 'daily_number', v_order.daily_number, 'company_id', v_order.company_id)
    );
    FOR v_d_key IN
      SELECT DISTINCT cs.channel_key FROM public.hosp_company_settings cs WHERE cs.channel_key IS NOT NULL
    LOOP
      PERFORM public.hosp_broadcast(
        'hosp:d:' || v_d_key,
        'runner_pinged',
        jsonb_build_object('order_id', v_order.id, 'daily_number', v_order.daily_number, 'company_id', v_order.company_id)
      );
    END LOOP;
  ELSIF p_control = 'start_service' THEN
    UPDATE public.hosp_orders
       SET status = 'preparing', acknowledged_at = COALESCE(acknowledged_at, now())
     WHERE id = v_order.id AND order_kind = 'service';
  ELSIF p_control = 'complete_service' THEN
    UPDATE public.hosp_orders
       SET status = 'delivered',
           acknowledged_at = COALESCE(acknowledged_at, now()),
           delivered_at = now(),
           delivered_by_device_id = v_device.id
     WHERE id = v_order.id AND order_kind = 'service';
  ELSE
    RAISE EXCEPTION 'hosp: unsupported station control action' USING ERRCODE = '22023';
  END IF;

  PERFORM public.hosp_ping_order_channels(v_order.id, 'order_updated');
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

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
   WHERE id = p_order_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: order not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_approve THEN
    UPDATE public.hosp_order_items
       SET status = 'cancelled'
     WHERE order_id = v_order.id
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
    v_order.company_id, 'hosp_orders', v_order.id,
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
  v_device public.hosp_devices;
  v_item   public.hosp_menu_items;
  v_next   BOOLEAN := COALESCE(p_is_available, FALSE);
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_item FROM public.hosp_menu_items WHERE id = p_menu_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: menu item not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.hosp_menu_items
     SET is_available = v_next
   WHERE id = v_item.id
      OR (archived_at IS NULL AND LOWER(TRIM(name_ar)) = LOWER(TRIM(v_item.name_ar)));

  PERFORM public.hosp_broadcast_all_companies_menu_changed(
    jsonb_build_object('item_id', v_item.id, 'name_ar', v_item.name_ar, 'is_available', v_next)
  );

  PERFORM public.hosp_write_audit(
    v_item.company_id, 'hosp_menu_items', v_item.id,
    CASE WHEN v_next THEN 'kds_item_enable' ELSE 'kds_item_disable' END,
    NULL, jsonb_build_object('group_wide', TRUE), v_device.id
  );

  RETURN jsonb_build_object('ok', TRUE, 'is_available', v_next);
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
  v_device public.hosp_devices;
  v_mod    public.hosp_modifiers;
  v_next   BOOLEAN := COALESCE(p_is_available, FALSE);
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_mod FROM public.hosp_modifiers WHERE id = p_modifier_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: modifier not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.hosp_modifiers
     SET is_available = v_next
   WHERE id = v_mod.id
      OR (archived_at IS NULL AND LOWER(TRIM(name_ar)) = LOWER(TRIM(v_mod.name_ar)));

  PERFORM public.hosp_broadcast_all_companies_menu_changed(
    jsonb_build_object('modifier_id', v_mod.id, 'name_ar', v_mod.name_ar, 'is_available', v_next)
  );

  PERFORM public.hosp_write_audit(
    v_mod.company_id, 'hosp_modifiers', v_mod.id,
    CASE WHEN v_next THEN 'kds_modifier_enable' ELSE 'kds_modifier_disable' END,
    NULL, jsonb_build_object('group_wide', TRUE), v_device.id
  );

  RETURN jsonb_build_object('ok', TRUE, 'is_available', v_next);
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
     WHERE s.archived_at IS NULL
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
  END LOOP;

  IF array_length(v_updated_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'hosp: station not found' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.hosp_broadcast_all_companies_menu_changed(
    jsonb_build_object('source', 'kds_open_mode', 'mode', p_mode)
  );
  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_stations', v_device.station_id, 'kds_set_open_mode_' || p_mode,
    NULL, jsonb_build_object('updated_stations_count', array_length(v_updated_ids, 1)), v_device.id
  );

  RETURN jsonb_build_object('ok', TRUE, 'mode', p_mode, 'updated_stations', v_updated_ids);
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Unified Group-Wide Delivery Queue & Delivery Update (`hosp_delivery_*`)
-- -----------------------------------------------------------------------------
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
       WHERE COALESCE(o.order_kind, 'order') = 'order'
         AND o.status IN ('ready', 'out_for_delivery')
    ), '[]'::jsonb),
    'service_requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'order_id', o.id,
               'company_id', o.company_id,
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
       WHERE o.order_kind = 'service'
         AND o.status IN ('new', 'preparing', 'out_for_delivery')
    ), '[]'::jsonb),
    'preparing_addons', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', c.id,
               'company_id', c.company_id,
               'parent_order_id', c.parent_order_id,
               'location_id', c.location_id,
               'daily_number', c.daily_number,
               'status', c.status
             ))
        FROM public.hosp_orders c
       WHERE COALESCE(c.order_kind, 'order') = 'order'
         AND c.status IN ('new', 'preparing')
         AND c.parent_order_id IS NOT NULL
    ), '[]'::jsonb),
    'preparing_orders', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', p.id,
               'company_id', p.company_id,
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
       WHERE COALESCE(p.order_kind, 'order') = 'order'
         AND p.status IN ('new', 'preparing')
    ), '[]'::jsonb),
    'recent_delivered', COALESCE((
      SELECT jsonb_agg(d.serialized)
        FROM (
          SELECT public.hosp_serialize_order(o.id) AS serialized
            FROM public.hosp_orders o
           WHERE o.status = 'delivered'
             AND o.delivered_at > now() - interval '14 hours'
           ORDER BY o.delivered_at DESC
           LIMIT 30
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
  v_device     public.hosp_devices;
  v_updated    UUID[];
  v_oid        UUID;
  v_order_comp TEXT;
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
    SELECT company_id INTO v_order_comp FROM public.hosp_orders WHERE id = v_oid;
    PERFORM public.hosp_write_audit(
      COALESCE(v_order_comp, v_device.company_id),
      'hosp_orders',
      v_oid,
      'delivery_' || p_status,
      NULL,
      '{}'::jsonb,
      v_device.id,
      v_oid
    );
    PERFORM public.hosp_ping_order_channels(
      v_oid,
      CASE WHEN p_status = 'delivered' THEN 'order_delivered' ELSE 'order_updated' END
    );
  END LOOP;

  RETURN jsonb_build_object('ok', TRUE, 'updated', COALESCE(array_length(v_updated, 1), 0), 'orders', v_updated);
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Strict Function Privileges (0 Supabase Security Advisor 0028 / 0029 Warnings)
-- -----------------------------------------------------------------------------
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
       AND p.proname <> 'hosp_my_manageable_companies'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.sig);
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;

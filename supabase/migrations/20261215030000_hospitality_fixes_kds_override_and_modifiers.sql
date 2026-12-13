-- =============================================================================
-- Migration: 20261215030000_hospitality_fixes_kds_override_and_modifiers.sql
-- Purpose  :
--   1. Add `is_available BOOLEAN NOT NULL DEFAULT TRUE` on `public.hosp_modifiers`
--      so individual customization options (e.g. oat milk, almond milk, extra shot)
--      can be marked temporarily out-of-stock from ERP or KDS without archiving.
--   2. Expose `is_available` & `extra_cost` on modifiers inside `hosp_menu_snapshot`.
--   3. Harden `hosp_insert_round_items` & `hosp_admin_create_host_order`:
--      - Clamp effective `min_select` to available modifiers count so empty/exhausted
--        required groups never deadlock ordering.
--      - Auto-populate default/first available modifiers when a host/quick order
--        omits `modifier_ids` for a required group.
--      - Reject unavailable modifiers cleanly.
--      - Allow ERP Admin Host Orders (`p_bypass_hours := TRUE`) to submit VIP orders
--        even outside scheduled station hours.
--   4. Add `hosp_station_toggle_modifier` & `hosp_station_set_open_mode` (`service_role`
--      only, 0 Advisor 0028/0029 warnings) so Barista/Kitchen KDS tablets can open
--      a closed station (`force_open` / `open_today`) or toggle modifier stock live.
-- =============================================================================

BEGIN;

-- 1. Individual modifier availability flag
ALTER TABLE public.hosp_modifiers
  ADD COLUMN IF NOT EXISTS is_available BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Upgrade `hosp_menu_snapshot` to include modifier `is_available` & `extra_cost`
CREATE OR REPLACE FUNCTION public.hosp_menu_snapshot(p_company_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'categories', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', c.id,
               'name_ar', c.name_ar,
               'name_en', c.name_en,
               'icon_key', c.icon_key,
               'sort_order', c.sort_order
             ) ORDER BY c.sort_order, c.name_ar)
        FROM public.hosp_categories c
       WHERE c.company_id = p_company_id AND c.archived_at IS NULL
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', i.id,
               'category_id', i.category_id,
               'station_id', i.station_id,
               'name_ar', i.name_ar,
               'name_en', i.name_en,
               'description', i.description,
               'image_url', i.image_url,
               'icon_key', COALESCE(i.icon_key, c.icon_key),
               'prep_minutes', i.prep_minutes,
               'is_available', i.is_available,
               'sort_order', i.sort_order,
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
                                     'is_available', m.is_available,
                                     'extra_cost', m.extra_cost
                                   ) ORDER BY m.sort_order, m.name_ar)
                              FROM public.hosp_modifiers m
                             WHERE m.group_id = g.id AND m.archived_at IS NULL
                          ), '[]'::jsonb)
                        ) ORDER BY g.sort_order, g.name_ar)
                   FROM public.hosp_modifier_groups g
                  WHERE g.menu_item_id = i.id
               ), '[]'::jsonb)
             ) ORDER BY i.sort_order, i.name_ar)
        FROM public.hosp_menu_items i
        JOIN public.hosp_categories c ON c.id = i.category_id AND c.archived_at IS NULL
        JOIN public.hosp_stations s ON s.id = i.station_id AND s.archived_at IS NULL
       WHERE i.company_id = p_company_id AND i.archived_at IS NULL
    ), '[]'::jsonb),
    'stations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', s.id,
               'name', s.name,
               'kind', s.kind,
               'opening_hours', s.opening_hours,
               'warn_minutes', s.warn_minutes,
               'late_minutes', s.late_minutes
             ) ORDER BY s.name)
        FROM public.hosp_stations s
       WHERE s.company_id = p_company_id AND s.archived_at IS NULL
    ), '[]'::jsonb)
  );
$$;

-- 3. Upgrade `hosp_is_station_open_at` to also honor `_mode` override in `opening_hours` JSONB
CREATE OR REPLACE FUNCTION public.hosp_is_station_open_at(
  p_hours JSONB,
  p_at TIMESTAMPTZ,
  p_timezone TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mode    TEXT;
  v_local   TIMESTAMP;
  v_dow     INT;
  v_day_key TEXT;
  v_mins    INT;
  v_ranges  JSONB;
  v_range   JSONB;
  v_open_s  TEXT;
  v_close_s TEXT;
  v_open_m  INT;
  v_close_m INT;
BEGIN
  IF p_hours IS NULL THEN
    RETURN FALSE;
  END IF;
  v_mode := COALESCE(p_hours ->> '_mode', 'schedule');
  IF v_mode = 'force_open' THEN
    RETURN TRUE;
  ELSIF v_mode = 'force_closed' THEN
    RETURN FALSE;
  END IF;

  v_local := p_at AT TIME ZONE COALESCE(NULLIF(p_timezone, ''), 'Asia/Riyadh');
  v_dow := EXTRACT(DOW FROM v_local)::int;
  v_day_key := (ARRAY['sun','mon','tue','wed','thu','fri','sat'])[v_dow + 1];
  v_mins := EXTRACT(HOUR FROM v_local)::int * 60 + EXTRACT(MINUTE FROM v_local)::int;
  v_ranges := COALESCE(p_hours -> v_day_key, '[]'::jsonb);

  IF jsonb_typeof(v_ranges) <> 'array' THEN
    RETURN FALSE;
  END IF;

  FOR v_range IN SELECT * FROM jsonb_array_elements(v_ranges) LOOP
    IF jsonb_typeof(v_range) = 'array' AND jsonb_array_length(v_range) >= 2 THEN
      v_open_s := v_range ->> 0;
      v_close_s := v_range ->> 1;
      IF v_open_s ~ '^\d{1,2}:\d{2}$' AND v_close_s ~ '^\d{1,2}:\d{2}$' THEN
        v_open_m := split_part(v_open_s, ':', 1)::int * 60 + split_part(v_open_s, ':', 2)::int;
        v_close_m := split_part(v_close_s, ':', 1)::int * 60 + split_part(v_close_s, ':', 2)::int;
        IF v_close_m > v_open_m THEN
          IF v_mins >= v_open_m AND v_mins < v_close_m THEN RETURN TRUE; END IF;
        ELSE
          IF v_mins >= v_open_m OR v_mins < v_close_m THEN RETURN TRUE; END IF;
        END IF;
      END IF;
    END IF;
  END LOOP;

  RETURN FALSE;
END;
$$;

-- 4. Harden `hosp_insert_round_items` (smart default modifiers + unavailable modifier guard + optional hours bypass)
DROP FUNCTION IF EXISTS public.hosp_insert_round_items(TEXT, UUID, UUID, JSONB, TIMESTAMPTZ, TEXT);

CREATE OR REPLACE FUNCTION public.hosp_insert_round_items(
  p_company_id TEXT,
  p_order_id UUID,
  p_round_id UUID,
  p_items JSONB,
  p_target_time TIMESTAMPTZ,
  p_initial_status TEXT DEFAULT 'new',
  p_bypass_hours BOOLEAN DEFAULT FALSE
)
RETURNS UUID[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_settings       public.hosp_company_settings;
  v_entry          JSONB;
  v_item           public.hosp_menu_items;
  v_station        public.hosp_stations;
  v_qty            INT;
  v_total_qty      INT := 0;
  v_mod_ids        UUID[];
  v_auto_mods      UUID[];
  v_group          RECORD;
  v_avail_in_group INT;
  v_eff_min        INT;
  v_mod_count      INT;
  v_unavail_name   TEXT;
  v_extra_cost     NUMERIC(12, 2);
  v_order_item     UUID;
  v_stations       UUID[] := ARRAY[]::UUID[];
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'hosp: order must contain at least one item' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = p_company_id;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := COALESCE((v_entry ->> 'qty')::int, 1);
    IF v_qty < 1 OR v_qty > 100 THEN
      RAISE EXCEPTION 'hosp: invalid item quantity' USING ERRCODE = '22023';
    END IF;
    v_total_qty := v_total_qty + v_qty;
    IF v_total_qty > v_settings.max_items_per_order THEN
      RAISE EXCEPTION 'hosp: order exceeds max_items_per_order (%)' , v_settings.max_items_per_order
        USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_item
      FROM public.hosp_menu_items
     WHERE id = (v_entry ->> 'menu_item_id')::uuid
       AND company_id = p_company_id
       AND archived_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'hosp: menu item not found' USING ERRCODE = 'P0002';
    END IF;
    IF NOT v_item.is_available THEN
      RAISE EXCEPTION 'hosp: item unavailable: %', v_item.name_ar USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_station
      FROM public.hosp_stations
     WHERE id = v_item.station_id AND company_id = p_company_id AND archived_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'hosp: station archived' USING ERRCODE = '22023';
    END IF;

    IF NOT COALESCE(p_bypass_hours, FALSE)
       AND NOT public.hosp_is_station_open_at(v_station.opening_hours, p_target_time, v_settings.timezone) THEN
      RAISE EXCEPTION 'hosp: station closed: %', v_station.name USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(array_agg(DISTINCT (x)::uuid), ARRAY[]::UUID[])
      INTO v_mod_ids
      FROM jsonb_array_elements_text(COALESCE(v_entry -> 'modifier_ids', '[]'::jsonb)) x
     WHERE x ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

    -- Reject explicitly chosen modifiers that were marked unavailable
    SELECT m.name_ar INTO v_unavail_name
      FROM public.hosp_modifiers m
      JOIN public.hosp_modifier_groups g ON g.id = m.group_id
     WHERE g.menu_item_id = v_item.id
       AND m.id = ANY (v_mod_ids)
       AND (NOT m.is_available OR m.archived_at IS NOT NULL)
     LIMIT 1;
    IF v_unavail_name IS NOT NULL THEN
      RAISE EXCEPTION 'hosp: item unavailable: %', v_unavail_name USING ERRCODE = '22023';
    END IF;

    -- Validate (and auto-fill defaults if omitted) on every modifier group of this item
    FOR v_group IN
      SELECT id, name_ar, min_select, max_select
        FROM public.hosp_modifier_groups
       WHERE menu_item_id = v_item.id
       ORDER BY sort_order
    LOOP
      SELECT count(*) INTO v_avail_in_group
        FROM public.hosp_modifiers m
       WHERE m.group_id = v_group.id
         AND m.archived_at IS NULL
         AND m.is_available = TRUE;

      v_eff_min := LEAST(v_group.min_select, v_avail_in_group);

      SELECT count(*) INTO v_mod_count
        FROM public.hosp_modifiers m
       WHERE m.group_id = v_group.id
         AND m.archived_at IS NULL
         AND m.is_available = TRUE
         AND m.id = ANY (v_mod_ids);

      -- Auto-select default/first available modifiers when caller omitted selection for a required group
      IF v_mod_count = 0 AND v_eff_min > 0 THEN
        SELECT COALESCE(array_agg(sub.id), ARRAY[]::UUID[])
          INTO v_auto_mods
          FROM (
            SELECT m.id
              FROM public.hosp_modifiers m
             WHERE m.group_id = v_group.id
               AND m.archived_at IS NULL
               AND m.is_available = TRUE
             ORDER BY m.is_default DESC, m.sort_order ASC, m.name_ar ASC
             LIMIT v_eff_min
          ) sub;
        v_mod_ids := v_mod_ids || v_auto_mods;
        v_mod_count := COALESCE(array_length(v_auto_mods, 1), 0);
      END IF;

      IF v_mod_count < v_eff_min OR v_mod_count > v_group.max_select THEN
        RAISE EXCEPTION 'hosp: invalid modifiers for group %', v_group.name_ar USING ERRCODE = '22023';
      END IF;
    END LOOP;

    SELECT COALESCE(sum(m.extra_cost), 0)
      INTO v_extra_cost
      FROM public.hosp_modifiers m
      JOIN public.hosp_modifier_groups g ON g.id = m.group_id
     WHERE g.menu_item_id = v_item.id
       AND m.archived_at IS NULL
       AND m.is_available = TRUE
       AND m.id = ANY (v_mod_ids);

    INSERT INTO public.hosp_order_items (
      company_id, order_id, round_id, menu_item_id, station_id,
      name_snapshot, qty, unit_cost, note, guest_label, status
    ) VALUES (
      p_company_id,
      p_order_id,
      p_round_id,
      v_item.id,
      v_item.station_id,
      v_item.name_ar,
      v_qty,
      v_item.unit_cost + v_extra_cost,
      NULLIF(LEFT(TRIM(COALESCE(v_entry ->> 'note', '')), 160), ''),
      NULLIF(LEFT(TRIM(COALESCE(v_entry ->> 'guest_label', '')), 60), ''),
      p_initial_status
    )
    RETURNING id INTO v_order_item;

    INSERT INTO public.hosp_order_item_modifiers (
      company_id, order_item_id, modifier_id, name_snapshot, extra_cost
    )
    SELECT p_company_id, v_order_item, m.id, m.name_ar, m.extra_cost
      FROM public.hosp_modifiers m
      JOIN public.hosp_modifier_groups g ON g.id = m.group_id
     WHERE g.menu_item_id = v_item.id
       AND m.archived_at IS NULL
       AND m.is_available = TRUE
       AND m.id = ANY (v_mod_ids);

    IF NOT (v_item.station_id = ANY (v_stations)) THEN
      v_stations := array_append(v_stations, v_item.station_id);
    END IF;
  END LOOP;

  RETURN v_stations;
END;
$$;

-- 5. Allow ERP Admin Host Orders to bypass closed station hours for VIP / reception service
CREATE OR REPLACE FUNCTION public.hosp_admin_create_host_order(
  p_company_id TEXT,
  p_location_id UUID,
  p_items JSONB,
  p_guest_name TEXT DEFAULT NULL,
  p_guest_count INT DEFAULT 1,
  p_host_employee_name TEXT DEFAULT NULL,
  p_crm_client_id TEXT DEFAULT NULL,
  p_scheduled_for TIMESTAMPTZ DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company     TEXT := UPPER(TRIM(COALESCE(p_company_id, '')));
  v_settings    public.hosp_company_settings;
  v_location    public.hosp_locations;
  v_session_id  UUID;
  v_status      TEXT;
  v_target_time TIMESTAMPTZ;
  v_bdate       DATE;
  v_daily_no    INT;
  v_req_id      UUID := gen_random_uuid();
  v_order_id    UUID;
  v_round_id    UUID;
  v_stations    UUID[];
BEGIN
  IF NOT app_rls.hosp_actor_can_manage(v_company, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_company USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_company;
  IF NOT v_settings.enabled THEN
    RAISE EXCEPTION 'hosp: hospitality service is disabled for this company' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_location
    FROM public.hosp_locations
   WHERE id = p_location_id AND company_id = v_company AND archived_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: location not found or archived' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.hosp_guest_sessions (
    company_id, location_id, guest_name, guest_count, host_employee_name, crm_client_id
  ) VALUES (
    v_company,
    v_location.id,
    NULLIF(LEFT(TRIM(COALESCE(p_guest_name, '')), 80), ''),
    GREATEST(1, LEAST(200, COALESCE(p_guest_count, 1))),
    NULLIF(LEFT(TRIM(COALESCE(p_host_employee_name, '')), 120), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_crm_client_id, '')), 80), '')
  )
  RETURNING id INTO v_session_id;

  IF p_scheduled_for IS NOT NULL AND p_scheduled_for > now() + interval '15 minutes' THEN
    v_status := 'scheduled';
    v_target_time := p_scheduled_for;
  ELSE
    v_status := 'new';
    v_target_time := now();
  END IF;

  v_bdate := (v_target_time AT TIME ZONE COALESCE(NULLIF(v_settings.timezone, ''), 'Asia/Riyadh'))::date;
  v_daily_no := public.hosp_next_daily_number(v_company, v_bdate);

  INSERT INTO public.hosp_orders (
    company_id, business_date, daily_number, location_id, session_id,
    client_request_id, status, scheduled_for, guest_name_snapshot, note
  ) VALUES (
    v_company, v_bdate, v_daily_no, v_location.id, v_session_id,
    v_req_id, v_status,
    CASE WHEN v_status = 'scheduled' THEN p_scheduled_for ELSE NULL END,
    NULLIF(LEFT(TRIM(COALESCE(p_guest_name, '')), 80), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_note, '')), 240), '')
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.hosp_order_rounds (company_id, order_id, round_no, client_request_id)
  VALUES (v_company, v_order_id, 1, v_req_id)
  RETURNING id INTO v_round_id;

  v_stations := public.hosp_insert_round_items(
    v_company, v_order_id, v_round_id, p_items, v_target_time, 'new', TRUE
  );

  PERFORM public.hosp_write_audit(
    v_company, 'hosp_orders', v_order_id, 'host_create_order',
    NULL, jsonb_build_object('daily_number', v_daily_no), NULL, v_order_id, p_actor_email
  );
  PERFORM public.hosp_ping_order_channels(v_order_id, 'order_created', v_stations);

  RETURN public.hosp_serialize_order(v_order_id);
END;
$$;

-- 6. KDS Station RPCs: toggle modifier availability + open/close station mode live from KDS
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
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.hosp_modifiers m
     SET is_available = COALESCE(p_is_available, FALSE)
    FROM public.hosp_modifier_groups g
    JOIN public.hosp_menu_items mi ON mi.id = g.menu_item_id
   WHERE m.id = p_modifier_id
     AND m.group_id = g.id
     AND mi.station_id = v_device.station_id
     AND m.company_id = v_device.company_id
   RETURNING m.* INTO v_mod;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: modifier does not belong to this station' USING ERRCODE = '42501';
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
  v_device   public.hosp_devices;
  v_settings public.hosp_company_settings;
  v_station  public.hosp_stations;
  v_base     JSONB;
  v_next     JSONB;
  v_day_key  TEXT;
  v_dow      INT;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;
  IF p_mode NOT IN ('force_open', 'open_today', 'force_closed', 'schedule') THEN
    RAISE EXCEPTION 'hosp: invalid station open mode' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
  SELECT * INTO v_station
    FROM public.hosp_stations
   WHERE id = v_device.station_id AND company_id = v_device.company_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: station not found' USING ERRCODE = 'P0002';
  END IF;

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

  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_stations', v_station.id, 'kds_set_open_mode_' || p_mode,
    NULL, '{}'::jsonb, v_device.id
  );

  RETURN jsonb_build_object('ok', TRUE, 'mode', p_mode, 'opening_hours', v_next);
END;
$$;

-- 8. Strict Function Privileges (0 Advisor 0028 / 0029 Warnings)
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

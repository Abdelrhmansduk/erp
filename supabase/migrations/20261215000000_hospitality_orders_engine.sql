-- =============================================================================
-- Migration: 20261215000000_hospitality_orders_engine.sql
-- Module   : Office hospitality complete operational, media, KDS, delivery,
--            Saudi catalog seed, PDPL maintenance, and monthly journal engine.
-- Plan     : docs/office-orders-completion-plan.md (Phases 2, 3, 4, and 5)
--
-- Security Invariant:
--   Every SECURITY DEFINER function in `public` has EXECUTE revoked from
--   `PUBLIC, anon, authenticated` and granted strictly to `service_role`
--   so Supabase Security Advisor rules 0028 & 0029 remain at ZERO warnings.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Schema extensions for icons, branding, PIN, atomic counters, favorites,
--    ingredients, and live ERP text IDs (`employees.id`, `company_journal_entries.id`)
-- -----------------------------------------------------------------------------
ALTER TABLE public.hosp_company_settings
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS welcome_title_ar TEXT,
  ADD COLUMN IF NOT EXISTS welcome_title_en TEXT,
  ADD COLUMN IF NOT EXISTS admin_pin TEXT,
  ADD COLUMN IF NOT EXISTS stuck_order_minutes INT NOT NULL DEFAULT 15 CHECK (stuck_order_minutes BETWEEN 5 AND 180);

ALTER TABLE public.hosp_categories
  ADD COLUMN IF NOT EXISTS icon_key TEXT;

ALTER TABLE public.hosp_menu_items
  ADD COLUMN IF NOT EXISTS icon_key TEXT,
  ADD COLUMN IF NOT EXISTS prep_minutes INT NOT NULL DEFAULT 5 CHECK (prep_minutes BETWEEN 1 AND 120);

ALTER TABLE public.hosp_modifiers
  ADD COLUMN IF NOT EXISTS icon_key TEXT;

ALTER TABLE public.hosp_locations
  ALTER COLUMN owner_employee_id TYPE TEXT USING owner_employee_id::text;
ALTER TABLE public.hosp_locations
  ADD COLUMN IF NOT EXISTS owner_employee_name TEXT;

ALTER TABLE public.hosp_guest_sessions
  ALTER COLUMN host_employee_id TYPE TEXT USING host_employee_id::text;
ALTER TABLE public.hosp_guest_sessions
  ADD COLUMN IF NOT EXISTS host_employee_name TEXT,
  ADD COLUMN IF NOT EXISTS crm_client_id TEXT;

ALTER TABLE public.hosp_orders
  ADD COLUMN IF NOT EXISTS guest_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS prep_lead_minutes INT NOT NULL DEFAULT 15 CHECK (prep_lead_minutes BETWEEN 5 AND 180),
  ADD COLUMN IF NOT EXISTS delivered_by_device_id UUID REFERENCES public.hosp_devices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS apology_ack_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS hosp_orders_delivered_by_idx
  ON public.hosp_orders (delivered_by_device_id) WHERE delivered_by_device_id IS NOT NULL;

ALTER TABLE public.hosp_monthly_postings
  ALTER COLUMN journal_id TYPE TEXT USING journal_id::text;

-- Refresh explicit column grants on tables that hide `channel_key`
REVOKE SELECT ON public.hosp_company_settings FROM authenticated;
GRANT SELECT (
  company_id, enabled, max_devices, manager_emails, expense_account_code, clearing_account_code,
  default_cost_center_code, max_items_per_order, max_items_per_session, idle_seconds,
  session_idle_minutes, languages, timezone, logo_url, welcome_title_ar, welcome_title_en,
  admin_pin, stuck_order_minutes, created_at, updated_at
) ON public.hosp_company_settings TO authenticated;

REVOKE SELECT, UPDATE ON public.hosp_locations FROM authenticated;
GRANT SELECT (
  id, company_id, name, kind, floor, zone, cost_center_code, owner_employee_id,
  owner_employee_name, archived_at, created_at, updated_at
) ON public.hosp_locations TO authenticated;
GRANT UPDATE (
  name, kind, floor, zone, cost_center_code, owner_employee_id, owner_employee_name, archived_at
) ON public.hosp_locations TO authenticated;

-- Atomic daily order counter per company & business date
CREATE TABLE IF NOT EXISTS public.hosp_daily_counters (
  company_id    TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  last_number   INT NOT NULL DEFAULT 0,
  PRIMARY KEY (company_id, business_date)
);
ALTER TABLE public.hosp_daily_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hosp_daily_counters FROM PUBLIC, anon, authenticated;

-- Per-office favorite items
CREATE TABLE IF NOT EXISTS public.hosp_location_favorites (
  company_id   TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE CASCADE,
  location_id  UUID NOT NULL REFERENCES public.hosp_locations(id) ON DELETE CASCADE,
  menu_item_id UUID NOT NULL REFERENCES public.hosp_menu_items(id) ON DELETE CASCADE,
  sort_order   INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (location_id, menu_item_id)
);
CREATE INDEX IF NOT EXISTS hosp_location_favorites_company_idx ON public.hosp_location_favorites (company_id);
CREATE INDEX IF NOT EXISTS hosp_location_favorites_item_idx ON public.hosp_location_favorites (menu_item_id);

-- Estimated raw material consumption per menu item (for reports; no warehouse deduction)
CREATE TABLE IF NOT EXISTS public.hosp_item_ingredients (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE CASCADE,
  menu_item_id     UUID NOT NULL REFERENCES public.hosp_menu_items(id) ON DELETE CASCADE,
  material_name_ar TEXT NOT NULL CHECK (length(trim(material_name_ar)) > 0),
  unit             TEXT NOT NULL CHECK (length(trim(unit)) > 0),
  qty_per_unit     NUMERIC(10, 3) NOT NULL CHECK (qty_per_unit > 0),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hosp_item_ingredients_company_idx ON public.hosp_item_ingredients (company_id);
CREATE INDEX IF NOT EXISTS hosp_item_ingredients_item_idx ON public.hosp_item_ingredients (menu_item_id);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['hosp_location_favorites', 'hosp_item_ingredients'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (ARRAY[company_id, ''*''] && (SELECT app_rls.hosp_viewable_companies()))',
      t || '_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (ARRAY[company_id, ''*''] && (SELECT app_rls.hosp_manageable_companies()))',
      t || '_insert', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (ARRAY[company_id, ''*''] && (SELECT app_rls.hosp_manageable_companies())) WITH CHECK (ARRAY[company_id, ''*''] && (SELECT app_rls.hosp_manageable_companies()))',
      t || '_update', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (ARRAY[company_id, ''*''] && (SELECT app_rls.hosp_manageable_companies()))',
      t || '_delete', t
    );
  END LOOP;
END;
$$;

-- Create Supabase Storage bucket `hospitality-media` when running on Supabase
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'hospitality-media',
      'hospitality-media',
      TRUE,
      2097152,
      ARRAY['image/webp', 'image/jpeg', 'image/png', 'image/svg+xml']
    )
    ON CONFLICT (id) DO UPDATE
      SET public = EXCLUDED.public,
          file_size_limit = EXCLUDED.file_size_limit,
          allowed_mime_types = EXCLUDED.allowed_mime_types;

    EXECUTE 'DROP POLICY IF EXISTS hosp_media_public_read ON storage.objects';
    EXECUTE 'CREATE POLICY hosp_media_public_read ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = ''hospitality-media'')';

    EXECUTE 'DROP POLICY IF EXISTS hosp_media_manager_insert ON storage.objects';
    EXECUTE $p$
      CREATE POLICY hosp_media_manager_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'hospitality-media'
        AND ARRAY[UPPER(COALESCE((storage.foldername(name))[1], '')), '*'] && (SELECT app_rls.hosp_manageable_companies())
      )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS hosp_media_manager_update ON storage.objects';
    EXECUTE $p$
      CREATE POLICY hosp_media_manager_update ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'hospitality-media'
        AND ARRAY[UPPER(COALESCE((storage.foldername(name))[1], '')), '*'] && (SELECT app_rls.hosp_manageable_companies())
      )
      WITH CHECK (
        bucket_id = 'hospitality-media'
        AND ARRAY[UPPER(COALESCE((storage.foldername(name))[1], '')), '*'] && (SELECT app_rls.hosp_manageable_companies())
      )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS hosp_media_manager_delete ON storage.objects';
    EXECUTE $p$
      CREATE POLICY hosp_media_manager_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'hospitality-media'
        AND ARRAY[UPPER(COALESCE((storage.foldername(name))[1], '')), '*'] && (SELECT app_rls.hosp_manageable_companies())
      )
    $p$;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Upgrade menu snapshot & device bootstrap with icons, branding & admin PIN
-- -----------------------------------------------------------------------------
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
                                     'is_default', m.is_default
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

CREATE OR REPLACE FUNCTION public.hosp_device_bootstrap(p_token TEXT, p_app_version TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device   public.hosp_devices;
  v_settings public.hosp_company_settings;
  v_location public.hosp_locations;
  v_station  public.hosp_stations;
  v_topics   JSONB;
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
    v_topics := v_topics || jsonb_build_object('station', 'hosp:s:' || v_station.channel_key);
  END IF;
  IF v_device.role = 'delivery' THEN
    v_topics := v_topics || jsonb_build_object('delivery', 'hosp:d:' || v_settings.channel_key);
  END IF;

  RETURN jsonb_build_object(
    'device', jsonb_build_object(
      'id', v_device.id, 'name', v_device.name, 'role', v_device.role, 'company_id', v_device.company_id
    ),
    'company', jsonb_build_object(
      'company_id', v_settings.company_id,
      'enabled', v_settings.enabled,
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
      'admin_pin', v_settings.admin_pin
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
    'menu', public.hosp_menu_snapshot(v_device.company_id),
    'server_time', now()
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Internal helpers: atomic daily number, station hours check, order status
--    derivation, order JSON serializer, and realtime ping dispatcher
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_next_daily_number(p_company_id TEXT, p_date DATE)
RETURNS INT
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.hosp_daily_counters (company_id, business_date, last_number)
  VALUES (p_company_id, p_date, 1)
  ON CONFLICT (company_id, business_date)
  DO UPDATE SET last_number = public.hosp_daily_counters.last_number + 1
  RETURNING last_number;
$$;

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
  v_local    TIMESTAMP;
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
    PERFORM public.hosp_broadcast('hosp:l:' || v_loc_key, p_event, jsonb_build_object('order_id', v_order.id, 'status', v_order.status));
  END IF;

  IF v_company_key IS NOT NULL AND v_order.status IN ('ready', 'out_for_delivery', 'delivered', 'cancelled') THEN
    PERFORM public.hosp_broadcast('hosp:d:' || v_company_key, p_event, jsonb_build_object('order_id', v_order.id, 'status', v_order.status));
  END IF;

  FOR v_st_key IN
    SELECT DISTINCT s.channel_key
      FROM public.hosp_stations s
     WHERE (p_station_ids IS NOT NULL AND s.id = ANY (p_station_ids))
        OR (p_station_ids IS NULL AND EXISTS (
             SELECT 1 FROM public.hosp_order_items oi WHERE oi.order_id = v_order.id AND oi.station_id = s.id
           ))
  LOOP
    PERFORM public.hosp_broadcast('hosp:s:' || v_st_key, p_event, jsonb_build_object('order_id', v_order.id, 'status', v_order.status));
  END LOOP;
END;
$$;

-- Deterministic order status derivation from its items
CREATE OR REPLACE FUNCTION public.hosp_recompute_order_status(p_order_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order       public.hosp_orders;
  v_total       INT;
  v_cancelled   INT;
  v_unavailable INT;
  v_active      INT;
  v_ready       INT;
  v_preparing   INT;
  v_next        TEXT;
BEGIN
  SELECT * INTO v_order FROM public.hosp_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF v_order.status IN ('delivered', 'cancelled') THEN
    RETURN v_order.status;
  END IF;

  SELECT
    count(*),
    count(*) FILTER (WHERE status = 'cancelled'),
    count(*) FILTER (WHERE status = 'unavailable'),
    count(*) FILTER (WHERE status NOT IN ('cancelled', 'unavailable')),
    count(*) FILTER (WHERE status = 'ready'),
    count(*) FILTER (WHERE status = 'preparing')
  INTO v_total, v_cancelled, v_unavailable, v_active, v_ready, v_preparing
  FROM public.hosp_order_items
  WHERE order_id = v_order.id;

  IF v_total = 0 OR v_cancelled = v_total OR v_active = 0 THEN
    v_next := 'cancelled';
    UPDATE public.hosp_orders
       SET status = 'cancelled',
           cancelled_at = COALESCE(cancelled_at, now())
     WHERE id = v_order.id;
    RETURN v_next;
  END IF;

  IF v_order.status = 'out_for_delivery' THEN
    RETURN v_order.status;
  END IF;

  IF v_order.status = 'scheduled' AND v_ready = 0 AND v_preparing = 0 THEN
    RETURN 'scheduled';
  END IF;

  IF v_order.status = 'cancel_requested' THEN
    RETURN 'cancel_requested';
  END IF;

  IF v_ready = v_active THEN
    v_next := 'ready';
    UPDATE public.hosp_orders
       SET status = 'ready',
           ready_at = COALESCE(ready_at, now())
     WHERE id = v_order.id;
  ELSIF v_preparing > 0 OR v_ready > 0 THEN
    v_next := 'preparing';
    UPDATE public.hosp_orders
       SET status = 'preparing',
           ready_at = NULL
     WHERE id = v_order.id;
  ELSE
    v_next := 'new';
    UPDATE public.hosp_orders
       SET status = 'new',
           ready_at = NULL
     WHERE id = v_order.id;
  END IF;

  RETURN v_next;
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
    'location_id', o.location_id,
    'location_name', l.name,
    'location_kind', l.kind,
    'floor', l.floor,
    'zone', l.zone,
    'session_id', o.session_id,
    'parent_order_id', o.parent_order_id,
    'status', o.status,
    'scheduled_for', o.scheduled_for,
    'guest_name', COALESCE(o.guest_name_snapshot, gs.guest_name),
    'host_employee_name', COALESCE(gs.host_employee_name, l.owner_employee_name),
    'note', o.note,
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

-- Shared item inserter + validator for `create_order`, `add_round`, and `host_order`
CREATE OR REPLACE FUNCTION public.hosp_insert_round_items(
  p_company_id TEXT,
  p_order_id UUID,
  p_round_id UUID,
  p_items JSONB,
  p_target_time TIMESTAMPTZ,
  p_initial_status TEXT DEFAULT 'new'
)
RETURNS UUID[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_settings    public.hosp_company_settings;
  v_entry       JSONB;
  v_item        public.hosp_menu_items;
  v_station     public.hosp_stations;
  v_qty         INT;
  v_total_qty   INT := 0;
  v_mod_ids     UUID[];
  v_group       RECORD;
  v_mod_count   INT;
  v_extra_cost  NUMERIC(12, 2);
  v_order_item  UUID;
  v_stations    UUID[] := ARRAY[]::UUID[];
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

    IF NOT public.hosp_is_station_open_at(v_station.opening_hours, p_target_time, v_settings.timezone) THEN
      RAISE EXCEPTION 'hosp: station closed: %', v_station.name USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(array_agg(DISTINCT (x)::uuid), ARRAY[]::UUID[])
      INTO v_mod_ids
      FROM jsonb_array_elements_text(COALESCE(v_entry -> 'modifier_ids', '[]'::jsonb)) x
     WHERE x ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

    -- Validate min_select / max_select on every modifier group of this item
    FOR v_group IN
      SELECT id, name_ar, min_select, max_select
        FROM public.hosp_modifier_groups
       WHERE menu_item_id = v_item.id
    LOOP
      SELECT count(*) INTO v_mod_count
        FROM public.hosp_modifiers m
       WHERE m.group_id = v_group.id
         AND m.archived_at IS NULL
         AND m.id = ANY (v_mod_ids);
      IF v_mod_count < v_group.min_select OR v_mod_count > v_group.max_select THEN
        RAISE EXCEPTION 'hosp: invalid modifiers for group %', v_group.name_ar USING ERRCODE = '22023';
      END IF;
    END LOOP;

    SELECT COALESCE(sum(m.extra_cost), 0)
      INTO v_extra_cost
      FROM public.hosp_modifiers m
      JOIN public.hosp_modifier_groups g ON g.id = m.group_id
     WHERE g.menu_item_id = v_item.id
       AND m.archived_at IS NULL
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
       AND m.id = ANY (v_mod_ids);

    IF NOT (v_item.station_id = ANY (v_stations)) THEN
      v_stations := array_append(v_stations, v_item.station_id);
    END IF;
  END LOOP;

  RETURN v_stations;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Visitor / Location Tablet RPCs (`service_role` via `/api/hospitality-device`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_start_session(
  p_token TEXT,
  p_guest_name TEXT DEFAULT NULL,
  p_guest_count INT DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device  public.hosp_devices;
  v_session public.hosp_guest_sessions;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'location' OR v_device.location_id IS NULL THEN
    RAISE EXCEPTION 'hosp: only location tablets can start guest sessions' USING ERRCODE = '42501';
  END IF;

  -- Reuse an open session on this location if it already has an undelivered order
  SELECT gs.* INTO v_session
    FROM public.hosp_guest_sessions gs
   WHERE gs.location_id = v_device.location_id
     AND gs.ended_at IS NULL
     AND EXISTS (
       SELECT 1 FROM public.hosp_orders o
        WHERE o.session_id = gs.id AND o.status NOT IN ('delivered', 'cancelled')
     )
   ORDER BY gs.started_at DESC
   LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.hosp_guest_sessions (
      company_id, location_id, device_id, guest_name, guest_count
    ) VALUES (
      v_device.company_id,
      v_device.location_id,
      v_device.id,
      NULLIF(LEFT(TRIM(COALESCE(p_guest_name, '')), 80), ''),
      GREATEST(1, LEAST(200, COALESCE(p_guest_count, 1)))
    )
    RETURNING * INTO v_session;
  ELSE
    UPDATE public.hosp_guest_sessions
       SET last_activity_at = now(),
           guest_name = COALESCE(NULLIF(LEFT(TRIM(COALESCE(p_guest_name, '')), 80), ''), guest_name)
     WHERE id = v_session.id
     RETURNING * INTO v_session;
  END IF;

  RETURN jsonb_build_object(
    'id', v_session.id,
    'guest_name', v_session.guest_name,
    'guest_count', v_session.guest_count,
    'host_employee_name', v_session.host_employee_name,
    'started_at', v_session.started_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_end_session(p_token TEXT, p_session_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device public.hosp_devices;
  v_open   INT;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  SELECT count(*) INTO v_open
    FROM public.hosp_orders
   WHERE session_id = p_session_id
     AND location_id = v_device.location_id
     AND status NOT IN ('delivered', 'cancelled');
  IF v_open > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'open_orders', v_open);
  END IF;

  UPDATE public.hosp_guest_sessions
     SET ended_at = COALESCE(ended_at, now())
   WHERE id = p_session_id AND location_id = v_device.location_id;

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_location_state(p_token TEXT, p_session_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device  public.hosp_devices;
  v_session public.hosp_guest_sessions;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'location' OR v_device.location_id IS NULL THEN
    RAISE EXCEPTION 'hosp: location device required' USING ERRCODE = '42501';
  END IF;

  IF p_session_id IS NOT NULL THEN
    SELECT * INTO v_session
      FROM public.hosp_guest_sessions
     WHERE id = p_session_id AND location_id = v_device.location_id AND ended_at IS NULL;
  END IF;

  -- Also adopt a host-started or active session with open orders on this location
  IF v_session.id IS NULL THEN
    SELECT gs.* INTO v_session
      FROM public.hosp_guest_sessions gs
     WHERE gs.location_id = v_device.location_id
       AND gs.ended_at IS NULL
       AND EXISTS (
         SELECT 1 FROM public.hosp_orders o
          WHERE o.session_id = gs.id AND o.status NOT IN ('delivered', 'cancelled')
       )
     ORDER BY gs.started_at DESC
     LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'session', CASE WHEN v_session.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_session.id,
      'guest_name', v_session.guest_name,
      'guest_count', v_session.guest_count,
      'host_employee_name', v_session.host_employee_name,
      'started_at', v_session.started_at
    ) END,
    'orders', COALESCE((
      SELECT jsonb_agg(public.hosp_serialize_order(o.id) ORDER BY o.created_at DESC)
        FROM public.hosp_orders o
       WHERE o.location_id = v_device.location_id
         AND (
           (v_session.id IS NOT NULL AND o.session_id = v_session.id)
           OR (o.status NOT IN ('delivered', 'cancelled'))
         )
         AND (o.status NOT IN ('delivered', 'cancelled') OR o.updated_at > now() - interval '10 minutes')
    ), '[]'::jsonb),
    'favorite_item_ids', COALESCE((
      SELECT jsonb_agg(f.menu_item_id ORDER BY f.sort_order)
        FROM public.hosp_location_favorites f
        JOIN public.hosp_menu_items mi ON mi.id = f.menu_item_id AND mi.archived_at IS NULL
       WHERE f.location_id = v_device.location_id
    ), '[]'::jsonb),
    'popular_item_ids', COALESCE((
      SELECT jsonb_agg(t.menu_item_id)
        FROM (
          SELECT oi.menu_item_id, sum(oi.qty) AS total_qty
            FROM public.hosp_order_items oi
            JOIN public.hosp_menu_items mi ON mi.id = oi.menu_item_id AND mi.archived_at IS NULL
           WHERE oi.company_id = v_device.company_id
             AND oi.status <> 'cancelled'
             AND oi.created_at > now() - interval '30 days'
           GROUP BY oi.menu_item_id
           ORDER BY total_qty DESC
           LIMIT 6
        ) t
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_create_order(
  p_token TEXT,
  p_client_request_id UUID,
  p_items JSONB,
  p_session_id UUID DEFAULT NULL,
  p_scheduled_for TIMESTAMPTZ DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_guest_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device       public.hosp_devices;
  v_settings     public.hosp_company_settings;
  v_location     public.hosp_locations;
  v_existing     UUID;
  v_session_id   UUID;
  v_session_qty  INT := 0;
  v_req_qty      INT := 0;
  v_hourly_count INT := 0;
  v_bdate        DATE;
  v_daily_no     INT;
  v_status       TEXT;
  v_target_time  TIMESTAMPTZ;
  v_lead_mins    INT := 15;
  v_order_id     UUID;
  v_round_id     UUID;
  v_stations     UUID[];
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'location' OR v_device.location_id IS NULL THEN
    RAISE EXCEPTION 'hosp: only location tablets can create orders' USING ERRCODE = '42501';
  END IF;
  IF p_client_request_id IS NULL THEN
    RAISE EXCEPTION 'hosp: client_request_id is required' USING ERRCODE = '22023';
  END IF;

  -- Idempotency: if this client_request_id was already processed, return the existing order
  SELECT id INTO v_existing
    FROM public.hosp_orders
   WHERE company_id = v_device.company_id AND client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN public.hosp_serialize_order(v_existing);
  END IF;

  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
  IF NOT v_settings.enabled THEN
    RAISE EXCEPTION 'hosp: hospitality service is disabled for this company' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_location FROM public.hosp_locations WHERE id = v_device.location_id;
  IF v_location.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'hosp: location is archived' USING ERRCODE = '22023';
  END IF;

  -- Device hourly anti-abuse rate limit (40 orders / hour per tablet)
  SELECT count(*) INTO v_hourly_count
    FROM public.hosp_orders
   WHERE location_id = v_location.id AND created_at > now() - interval '1 hour';
  IF v_hourly_count >= 40 THEN
    RAISE EXCEPTION 'hosp: hourly order rate limit reached for this location' USING ERRCODE = '22023';
  END IF;

  -- Resolve or start guest session
  IF p_session_id IS NOT NULL THEN
    SELECT id INTO v_session_id
      FROM public.hosp_guest_sessions
     WHERE id = p_session_id AND location_id = v_location.id AND ended_at IS NULL;
  END IF;
  IF v_session_id IS NULL THEN
    v_session_id := (public.hosp_start_session(p_token, p_guest_name, 1) ->> 'id')::uuid;
  ELSIF NULLIF(TRIM(COALESCE(p_guest_name, '')), '') IS NOT NULL THEN
    UPDATE public.hosp_guest_sessions
       SET guest_name = LEFT(TRIM(p_guest_name), 80), last_activity_at = now()
     WHERE id = v_session_id;
  ELSE
    UPDATE public.hosp_guest_sessions SET last_activity_at = now() WHERE id = v_session_id;
  END IF;

  -- Enforce per-session item limit
  SELECT COALESCE(sum(oi.qty), 0) INTO v_session_qty
    FROM public.hosp_order_items oi
    JOIN public.hosp_orders o ON o.id = oi.order_id
   WHERE o.session_id = v_session_id AND oi.status <> 'cancelled';
  SELECT COALESCE(sum(COALESCE((e ->> 'qty')::int, 1)), 0) INTO v_req_qty
    FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) e;
  IF v_session_qty + v_req_qty > v_settings.max_items_per_session THEN
    RAISE EXCEPTION 'hosp: session item limit reached (%)' , v_settings.max_items_per_session
      USING ERRCODE = '22023';
  END IF;

  IF p_scheduled_for IS NOT NULL AND p_scheduled_for > now() + interval '15 minutes' THEN
    v_status := 'scheduled';
    v_target_time := p_scheduled_for;
  ELSE
    v_status := 'new';
    v_target_time := now();
  END IF;

  v_bdate := (v_target_time AT TIME ZONE COALESCE(NULLIF(v_settings.timezone, ''), 'Asia/Riyadh'))::date;
  v_daily_no := public.hosp_next_daily_number(v_device.company_id, v_bdate);

  INSERT INTO public.hosp_orders (
    company_id, business_date, daily_number, location_id, session_id,
    client_request_id, status, scheduled_for, prep_lead_minutes,
    guest_name_snapshot, note
  ) VALUES (
    v_device.company_id,
    v_bdate,
    v_daily_no,
    v_location.id,
    v_session_id,
    p_client_request_id,
    v_status,
    CASE WHEN v_status = 'scheduled' THEN p_scheduled_for ELSE NULL END,
    v_lead_mins,
    NULLIF(LEFT(TRIM(COALESCE(p_guest_name, '')), 80), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_note, '')), 240), '')
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.hosp_order_rounds (company_id, order_id, round_no, client_request_id)
  VALUES (v_device.company_id, v_order_id, 1, p_client_request_id)
  RETURNING id INTO v_round_id;

  v_stations := public.hosp_insert_round_items(
    v_device.company_id, v_order_id, v_round_id, p_items, v_target_time, 'new'
  );

  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_orders', v_order_id, 'create_order',
    NULL, jsonb_build_object('daily_number', v_daily_no, 'status', v_status), v_device.id, v_order_id
  );

  PERFORM public.hosp_ping_order_channels(v_order_id, 'order_created', v_stations);

  RETURN public.hosp_serialize_order(v_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_add_round(
  p_token TEXT,
  p_order_id UUID,
  p_client_request_id UUID,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device        public.hosp_devices;
  v_order         public.hosp_orders;
  v_existing_ord  UUID;
  v_next_round    INT;
  v_round_id      UUID;
  v_stations      UUID[];
  v_child_order   JSONB;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'location' OR v_device.location_id IS NULL THEN
    RAISE EXCEPTION 'hosp: only location tablets can add to orders' USING ERRCODE = '42501';
  END IF;

  -- Idempotency check across rounds AND child orders
  SELECT order_id INTO v_existing_ord
    FROM public.hosp_order_rounds
   WHERE company_id = v_device.company_id AND client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN public.hosp_serialize_order(v_existing_ord);
  END IF;

  SELECT * INTO v_order
    FROM public.hosp_orders
   WHERE id = p_order_id AND location_id = v_device.location_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: order not found' USING ERRCODE = 'P0002';
  END IF;

  -- If original order is already picked up / delivered / cancelled, spawn a linked follow-up order
  IF v_order.status IN ('out_for_delivery', 'delivered', 'cancelled') THEN
    v_child_order := public.hosp_create_order(
      p_token, p_client_request_id, p_items, v_order.session_id, NULL, NULL, v_order.guest_name_snapshot
    );
    UPDATE public.hosp_orders
       SET parent_order_id = v_order.id
     WHERE id = (v_child_order ->> 'id')::uuid;
    RETURN public.hosp_serialize_order((v_child_order ->> 'id')::uuid);
  END IF;

  SELECT COALESCE(max(round_no), 0) + 1 INTO v_next_round
    FROM public.hosp_order_rounds WHERE order_id = v_order.id;

  INSERT INTO public.hosp_order_rounds (company_id, order_id, round_no, client_request_id)
  VALUES (v_device.company_id, v_order.id, v_next_round, p_client_request_id)
  RETURNING id INTO v_round_id;

  v_stations := public.hosp_insert_round_items(
    v_device.company_id, v_order.id, v_round_id, p_items, COALESCE(v_order.scheduled_for, now()), 'new'
  );

  PERFORM public.hosp_recompute_order_status(v_order.id);
  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_orders', v_order.id, 'add_round',
    NULL, jsonb_build_object('round_no', v_next_round), v_device.id, v_order.id
  );
  PERFORM public.hosp_ping_order_channels(v_order.id, 'round_added', v_stations);

  RETURN public.hosp_serialize_order(v_order.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_request_cancel(
  p_token TEXT,
  p_order_id UUID,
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
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  SELECT * INTO v_order
    FROM public.hosp_orders
   WHERE id = p_order_id AND location_id = v_device.location_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: order not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status IN ('out_for_delivery', 'delivered') THEN
    RAISE EXCEPTION 'hosp: order already on the way and cannot be cancelled' USING ERRCODE = '22023';
  END IF;

  IF v_order.status = 'cancelled' THEN
    RETURN public.hosp_serialize_order(v_order.id);
  END IF;

  IF v_order.status IN ('scheduled', 'new') THEN
    UPDATE public.hosp_order_items
       SET status = 'cancelled'
     WHERE order_id = v_order.id AND status NOT IN ('cancelled', 'unavailable');
    UPDATE public.hosp_orders
       SET status = 'cancelled', cancelled_at = now()
     WHERE id = v_order.id;
    PERFORM public.hosp_write_audit(
      v_order.company_id, 'hosp_orders', v_order.id, 'cancel_immediate',
      LEFT(p_reason, 200), '{}'::jsonb, v_device.id, v_order.id
    );
    PERFORM public.hosp_ping_order_channels(v_order.id, 'order_cancelled');
  ELSE
    UPDATE public.hosp_orders
       SET status = 'cancel_requested', cancel_requested_at = now()
     WHERE id = v_order.id;
    PERFORM public.hosp_write_audit(
      v_order.company_id, 'hosp_orders', v_order.id, 'cancel_requested',
      LEFT(p_reason, 200), '{}'::jsonb, v_device.id, v_order.id
    );
    PERFORM public.hosp_ping_order_channels(v_order.id, 'cancel_requested');
  END IF;

  RETURN public.hosp_serialize_order(v_order.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_ack_apology(p_token TEXT, p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device public.hosp_devices;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  UPDATE public.hosp_orders
     SET apology_ack_at = now()
   WHERE id = p_order_id AND location_id = v_device.location_id;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. KDS Station RPCs (Barista & Kitchen)
-- -----------------------------------------------------------------------------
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

  -- Promote any scheduled orders whose prep window has arrived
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
              'order_status', o.status,
              'location_name', l.name,
              'location_kind', l.kind,
              'floor', l.floor,
              'zone', l.zone,
              'guest_name', COALESCE(o.guest_name_snapshot, gs.guest_name),
              'host_employee_name', COALESCE(gs.host_employee_name, l.owner_employee_name),
              'order_note', o.note,
              'cancel_requested_at', o.cancel_requested_at,
              'oldest_item_at', MIN(oi.created_at),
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
             OR (oi.status = 'ready' AND oi.ready_at > now() - interval '20 seconds')
           )
         GROUP BY o.id, l.id, gs.id
        ) sub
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
              'floor', l.floor,
              'guest_name', COALESCE(o.guest_name_snapshot, gs.guest_name),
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
     AND oi.station_id = v_device.station_id
     AND o.status NOT IN ('delivered', 'cancelled');

  IF array_length(v_order_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'updated', 0);
  END IF;

  -- Promote scheduled order to preparing when barista clicks "start early"
  UPDATE public.hosp_orders
     SET status = 'preparing'
   WHERE id = ANY (v_order_ids) AND status = 'scheduled';

  UPDATE public.hosp_order_items
     SET status = p_status,
         unavailable_reason = CASE WHEN p_status = 'unavailable' THEN COALESCE(NULLIF(LEFT(TRIM(p_reason), 200), ''), 'نفد الصنف حاليا') ELSE NULL END,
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
     AND station_id = v_device.station_id;

  IF p_status = 'unavailable' THEN
    -- Reset apology_ack_at so visitor tablet displays the new apology modal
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
    PERFORM public.hosp_ping_order_channels(v_oid, CASE WHEN p_status = 'unavailable' THEN 'item_unavailable' ELSE 'order_updated' END);
  END LOOP;

  RETURN jsonb_build_object('ok', TRUE, 'orders', v_order_ids);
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
   WHERE id = p_order_id AND company_id = v_device.company_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: order not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_approve THEN
    UPDATE public.hosp_order_items
       SET status = 'cancelled'
     WHERE order_id = v_order.id
       AND station_id = v_device.station_id
       AND status NOT IN ('cancelled', 'unavailable');

    SELECT count(*) INTO v_remaining
      FROM public.hosp_order_items
     WHERE order_id = v_order.id
       AND status NOT IN ('cancelled', 'unavailable');

    IF v_remaining = 0 THEN
      UPDATE public.hosp_orders SET status = 'cancelled', cancelled_at = now() WHERE id = v_order.id;
    END IF;
  ELSE
    UPDATE public.hosp_orders SET status = 'preparing', cancel_requested_at = NULL WHERE id = v_order.id;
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
  v_device public.hosp_devices;
  v_item   public.hosp_menu_items;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role <> 'station' OR v_device.station_id IS NULL THEN
    RAISE EXCEPTION 'hosp: station device required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.hosp_menu_items
     SET is_available = COALESCE(p_is_available, FALSE)
   WHERE id = p_menu_item_id
     AND station_id = v_device.station_id
     AND company_id = v_device.company_id
   RETURNING * INTO v_item;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: menu item does not belong to this station' USING ERRCODE = '42501';
  END IF;

  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_menu_items', v_item.id,
    CASE WHEN v_item.is_available THEN 'kds_item_enable' ELSE 'kds_item_disable' END,
    NULL, '{}'::jsonb, v_device.id
  );

  RETURN jsonb_build_object('ok', TRUE, 'is_available', v_item.is_available);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Delivery Runner RPCs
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
      SELECT jsonb_agg(public.hosp_serialize_order(o.id) ORDER BY COALESCE(l.floor, '0'), COALESCE(l.zone, ''), l.name, o.daily_number)
        FROM public.hosp_orders o
        JOIN public.hosp_locations l ON l.id = o.location_id
       WHERE o.company_id = v_device.company_id
         AND o.status IN ('ready', 'out_for_delivery')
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
         AND c.status IN ('new', 'preparing')
         AND c.parent_order_id IS NOT NULL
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
  IF p_status NOT IN ('out_for_delivery', 'delivered') THEN
    RAISE EXCEPTION 'hosp: invalid delivery status' USING ERRCODE = '22023';
  END IF;

  WITH upd AS (
    UPDATE public.hosp_orders
       SET status = p_status,
           picked_up_at = CASE WHEN p_status = 'out_for_delivery' THEN COALESCE(picked_up_at, now()) ELSE picked_up_at END,
           delivered_at = CASE WHEN p_status = 'delivered' THEN now() ELSE delivered_at END,
           delivered_by_device_id = v_device.id
     WHERE id = ANY (p_order_ids)
       AND company_id = v_device.company_id
       AND (
         (p_status = 'out_for_delivery' AND status = 'ready')
         OR (p_status = 'delivered' AND status IN ('ready', 'out_for_delivery'))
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

-- -----------------------------------------------------------------------------
-- 7. Maintenance, Scheduled Order Promotion & PDPL 30-day Name Anonymization
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_release_due_scheduled_orders(p_company_id TEXT DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_released UUID[];
  v_oid      UUID;
BEGIN
  WITH due AS (
    UPDATE public.hosp_orders
       SET status = 'new'
     WHERE status = 'scheduled'
       AND (p_company_id IS NULL OR company_id = p_company_id)
       AND scheduled_for <= now() + make_interval(mins => COALESCE(prep_lead_minutes, 15))
     RETURNING id
  )
  SELECT COALESCE(array_agg(id), ARRAY[]::UUID[]) INTO v_released FROM due;

  FOREACH v_oid IN ARRAY v_released LOOP
    PERFORM public.hosp_ping_order_channels(v_oid, 'order_created');
  END LOOP;

  RETURN COALESCE(array_length(v_released, 1), 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_run_maintenance()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_released     INT;
  v_closed_sess  INT;
  v_purged_names INT;
BEGIN
  v_released := public.hosp_release_due_scheduled_orders(NULL);

  -- Close idle guest sessions that have no open orders
  WITH closed AS (
    UPDATE public.hosp_guest_sessions gs
       SET ended_at = now()
      FROM public.hosp_company_settings s
     WHERE gs.company_id = s.company_id
       AND gs.ended_at IS NULL
       AND gs.last_activity_at < now() - make_interval(mins => s.session_idle_minutes)
       AND NOT EXISTS (
         SELECT 1 FROM public.hosp_orders o
          WHERE o.session_id = gs.id AND o.status NOT IN ('delivered', 'cancelled')
       )
     RETURNING gs.id
  )
  SELECT count(*) INTO v_closed_sess FROM closed;

  -- Saudi PDPL data minimization: purge visitor names older than 30 days
  WITH p1 AS (
    UPDATE public.hosp_guest_sessions
       SET guest_name = NULL, name_purged_at = now()
     WHERE started_at < now() - interval '30 days'
       AND (guest_name IS NOT NULL OR name_purged_at IS NULL)
     RETURNING id
  )
  SELECT count(*) INTO v_purged_names FROM p1;

  UPDATE public.hosp_orders
     SET guest_name_snapshot = NULL, guest_label = NULL
   WHERE created_at < now() - interval '30 days'
     AND (guest_name_snapshot IS NOT NULL OR guest_label IS NOT NULL);

  UPDATE public.hosp_order_items
     SET guest_label = NULL
   WHERE created_at < now() - interval '30 days'
     AND guest_label IS NOT NULL;

  RETURN jsonb_build_object(
    'released_scheduled', v_released,
    'closed_sessions', v_closed_sess,
    'pdpl_purged_sessions', v_purged_names
  );
END;
$$;

-- Register pg_cron schedules when pg_cron is installed on the host
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
    PERFORM cron.schedule(
      'hosp-minute-maintenance',
      '* * * * *',
      'SELECT public.hosp_run_maintenance();'
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'hosp pg_cron registration skipped: %', SQLERRM;
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Admin Operational RPCs: Saudi Default Menu Seed, Host Order, Force-Close,
--    Monthly Cost Allocation Preview & Balanced Double-Entry Draft Journal
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_admin_seed_default_menu(
  p_company_id TEXT,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company   TEXT := UPPER(TRIM(COALESCE(p_company_id, '')));
  v_bar_id    UUID;
  v_kit_id    UUID;
  v_cat_hot   UUID;
  v_cat_iced  UUID;
  v_cat_tea   UUID;
  v_cat_water UUID;
  v_cat_sweet UUID;
  v_cat_bites UUID;
  v_added     INT := 0;
  v_rec       RECORD;
  v_item_id   UUID;
  v_grp_id    UUID;
BEGIN
  IF NOT app_rls.hosp_actor_can_manage(v_company, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_company USING ERRCODE = '42501';
  END IF;

  -- Ensure Bar & Kitchen stations exist
  SELECT id INTO v_bar_id FROM public.hosp_stations
   WHERE company_id = v_company AND kind = 'bar' AND archived_at IS NULL ORDER BY created_at LIMIT 1;
  IF v_bar_id IS NULL THEN
    INSERT INTO public.hosp_stations (company_id, name, kind, warn_minutes, late_minutes)
    VALUES (v_company, 'الكوفي بار الرئيسي', 'bar', 5, 10) RETURNING id INTO v_bar_id;
  END IF;

  SELECT id INTO v_kit_id FROM public.hosp_stations
   WHERE company_id = v_company AND kind = 'kitchen' AND archived_at IS NULL ORDER BY created_at LIMIT 1;
  IF v_kit_id IS NULL THEN
    INSERT INTO public.hosp_stations (company_id, name, kind, warn_minutes, late_minutes)
    VALUES (v_company, 'مطبخ الضيافة والبوفيه', 'kitchen', 7, 14) RETURNING id INTO v_kit_id;
  END IF;

  -- Helper: ensure 6 categories
  SELECT id INTO v_cat_hot FROM public.hosp_categories WHERE company_id = v_company AND name_ar = 'قهوة ساخنة' AND archived_at IS NULL LIMIT 1;
  IF v_cat_hot IS NULL THEN
    INSERT INTO public.hosp_categories (company_id, name_ar, name_en, icon_key, sort_order)
    VALUES (v_company, 'قهوة ساخنة', 'Hot Coffee', 'hot_coffee', 1) RETURNING id INTO v_cat_hot;
  END IF;

  SELECT id INTO v_cat_iced FROM public.hosp_categories WHERE company_id = v_company AND name_ar = 'مشروبات باردة' AND archived_at IS NULL LIMIT 1;
  IF v_cat_iced IS NULL THEN
    INSERT INTO public.hosp_categories (company_id, name_ar, name_en, icon_key, sort_order)
    VALUES (v_company, 'مشروبات باردة', 'Iced Drinks', 'iced_drink', 2) RETURNING id INTO v_cat_iced;
  END IF;

  SELECT id INTO v_cat_tea FROM public.hosp_categories WHERE company_id = v_company AND name_ar = 'شاي وأعشاب' AND archived_at IS NULL LIMIT 1;
  IF v_cat_tea IS NULL THEN
    INSERT INTO public.hosp_categories (company_id, name_ar, name_en, icon_key, sort_order)
    VALUES (v_company, 'شاي وأعشاب', 'Tea & Infusions', 'tea_herbs', 3) RETURNING id INTO v_cat_tea;
  END IF;

  SELECT id INTO v_cat_water FROM public.hosp_categories WHERE company_id = v_company AND name_ar = 'ماء وعصائر' AND archived_at IS NULL LIMIT 1;
  IF v_cat_water IS NULL THEN
    INSERT INTO public.hosp_categories (company_id, name_ar, name_en, icon_key, sort_order)
    VALUES (v_company, 'ماء وعصائر', 'Water & Juices', 'water_juice', 4) RETURNING id INTO v_cat_water;
  END IF;

  SELECT id INTO v_cat_sweet FROM public.hosp_categories WHERE company_id = v_company AND name_ar = 'ضيافة سعودية وحلويات' AND archived_at IS NULL LIMIT 1;
  IF v_cat_sweet IS NULL THEN
    INSERT INTO public.hosp_categories (company_id, name_ar, name_en, icon_key, sort_order)
    VALUES (v_company, 'ضيافة سعودية وحلويات', 'Saudi Hospitality & Sweets', 'sweets_dates', 5) RETURNING id INTO v_cat_sweet;
  END IF;

  SELECT id INTO v_cat_bites FROM public.hosp_categories WHERE company_id = v_company AND name_ar = 'مأكولات خفيفة وسناكات' AND archived_at IS NULL LIMIT 1;
  IF v_cat_bites IS NULL THEN
    INSERT INTO public.hosp_categories (company_id, name_ar, name_en, icon_key, sort_order)
    VALUES (v_company, 'مأكولات خفيفة وسناكات', 'Light Bites & Snacks', 'light_bites', 6) RETURNING id INTO v_cat_bites;
  END IF;

  -- Seed the 24 Saudi hospitality items (idempotent by name_ar)
  FOR v_rec IN
    SELECT * FROM (VALUES
      (v_cat_hot,   v_bar_id, 'قهوة سعودية بالهيل والزعفران', 'Saudi Coffee (Cardamom & Saffron)', 'تقدم بالدلة والفنجان مع الهيل الفاخر', '/hospitality/catalog/saudi-coffee-dallah.svg', 'saudi_coffee', 3.50, 1, 'none',   15.0, 'بن قهوة شقراء (جم)', 0.0, NULL),
      (v_cat_hot,   v_bar_id, 'إسبريسو',                      'Espresso',                          'شوت إسبريسو مختص غني بالكريمة',       '/hospitality/catalog/espresso-single.svg',     'hot_coffee',   3.00, 2, 'sugar',  18.0, 'بن إسبريسو مختص (جم)', 0.0, NULL),
      (v_cat_hot,   v_bar_id, 'أمريكانو ساخن',                'Hot Americano',                     'إسبريسو مزدوج مع ماء ساخن',          '/hospitality/catalog/americano-hot.svg',       'hot_coffee',   3.50, 3, 'coffee', 18.0, 'بن إسبريسو مختص (جم)', 0.0, NULL),
      (v_cat_hot,   v_bar_id, 'كابتشينو',                     'Cappuccino',                        'إسبريسو مع حليب مبخر ورغوة كثيفة',    '/hospitality/catalog/cappuccino-foam.svg',     'hot_coffee',   4.75, 4, 'milk',   18.0, 'بن إسبريسو مختص (جم)', 180.0, 'حليب طازج (مل)'),
      (v_cat_hot,   v_bar_id, 'كافيه لاتيه',                  'Caffe Latte',                       'إسبريسو ناعم مع حليب مبخر مخملي',     '/hospitality/catalog/caffe-latte-hot.svg',     'hot_coffee',   4.75, 5, 'milk',   18.0, 'بن إسبريسو مختص (جم)', 220.0, 'حليب طازج (مل)'),
      (v_cat_hot,   v_bar_id, 'فلات وايت',                    'Flat White',                        'ريستريتو مزدوج مع طبقة حليب دقيقة',   '/hospitality/catalog/flat-white.svg',          'hot_coffee',   5.00, 6, 'milk',   19.0, 'بن إسبريسو مختص (جم)', 150.0, 'حليب طازج (مل)'),
      (v_cat_hot,   v_bar_id, 'سبانيش لاتيه ساخن',            'Hot Spanish Latte',                 'إسبريسو وحليب مبخر محلى باعتدال',     '/hospitality/catalog/spanish-latte-hot.svg',   'hot_coffee',   5.50, 7, 'milk',   18.0, 'بن إسبريسو مختص (جم)', 200.0, 'حليب طازج (مل)'),
      (v_cat_hot,   v_bar_id, 'قهوة مقطرة V60',               'V60 Pour Over',                     'قهوة مختصة محضرة بالتقطير اليدوي',    '/hospitality/catalog/v60-pour-over.svg',       'hot_coffee',   6.00, 8, 'none',   20.0, 'بن مختص مقطر (جم)',    0.0, NULL),
      (v_cat_iced,  v_bar_id, 'آيس لاتيه',                    'Iced Latte',                        'إسبريسو بارد مع حليب طازج وثلج',      '/hospitality/catalog/iced-latte.svg',          'iced_drink',   5.00, 1, 'milk',   18.0, 'بن إسبريسو مختص (جم)', 220.0, 'حليب طازج (مل)'),
      (v_cat_iced,  v_bar_id, 'آيس سبانيش لاتيه',             'Iced Spanish Latte',                'إسبريسو مثلج بطبقات الحليب المحلى',   '/hospitality/catalog/iced-spanish-latte.svg',  'iced_drink',   5.75, 2, 'milk',   18.0, 'بن إسبريسو مختص (جم)', 200.0, 'حليب طازج (مل)'),
      (v_cat_iced,  v_bar_id, 'آيس أمريكانو',                 'Iced Americano',                    'إسبريسو منعش فوق مكعبات الثلج',       '/hospitality/catalog/iced-americano.svg',      'iced_drink',   3.75, 3, 'sugar',  18.0, 'بن إسبريسو مختص (جم)', 0.0, NULL),
      (v_cat_iced,  v_bar_id, 'كولد برو',                     'Cold Brew',                         'قهوة منقوعة على البارد لمدة 16 ساعة', '/hospitality/catalog/cold-brew.svg',           'iced_drink',   6.00, 4, 'none',   25.0, 'بن مختص مقطر (جم)',    0.0, NULL),
      (v_cat_iced,  v_bar_id, 'آيس ماتشا لاتيه',              'Iced Matcha Latte',                 'ماتشا يابانية فاخرة مع الحليب والثلج', '/hospitality/catalog/iced-matcha.svg',        'iced_drink',   6.50, 5, 'milk',   4.0,  'بودرة ماتشا (جم)',     220.0, 'حليب طازج (مل)'),
      (v_cat_tea,   v_bar_id, 'شاي أحمر مخدر',                'Brewed Red Tea',                    'شاي سيلاني مخدر يقدم في بيالة ضيافة', '/hospitality/catalog/red-tea-glass.svg',       'tea_herbs',    2.00, 1, 'sugar',  3.0,  'شاي سيلاني (جم)',      0.0, NULL),
      (v_cat_tea,   v_bar_id, 'شاي بالنعناع الطازج',          'Fresh Mint Tea',                    'شاي مخدر مع أوراق النعناع المدني',    '/hospitality/catalog/mint-tea.svg',            'tea_herbs',    2.25, 2, 'sugar',  3.0,  'شاي سيلاني (جم)',      0.0, NULL),
      (v_cat_tea,   v_bar_id, 'شاي كرك بالهيل',               'Cardamom Karak Tea',                'شاي مطبوخ بالحليب والهيل والزعفران',  '/hospitality/catalog/karak-tea.svg',           'tea_herbs',    3.25, 3, 'sugar',  4.0,  'شاي سيلاني (جم)',      140.0, 'حليب طازج (مل)'),
      (v_cat_tea,   v_bar_id, 'شاي أخضر',                     'Green Tea',                         'شاي أخضر طبيعي خفيف',                 '/hospitality/catalog/green-tea.svg',           'tea_herbs',    2.25, 4, 'sugar',  2.5,  'شاي أخضر (جم)',        0.0, NULL),
      (v_cat_tea,   v_bar_id, 'زنجبيل وليمون دافئ',           'Warm Ginger & Lemon',               'مشروب زنجبيل طازج مع الليمون والعسل', '/hospitality/catalog/ginger-herbal.svg',       'tea_herbs',    3.00, 5, 'sugar',  0.0,  NULL,                   0.0, NULL),
      (v_cat_water, v_bar_id, 'ماء ضيافة معدني',              'Mineral Water',                     'قارورة ماء ضيافة بارد أو معتدل',      '/hospitality/catalog/mineral-water.svg',       'water_juice',  1.25, 1, 'water',  1.0,  'قارورة ماء (عدد)',     0.0, NULL),
      (v_cat_water, v_bar_id, 'عصير برتقال طازج',             'Fresh Orange Juice',                'عصير برتقال طبيعي 100% محضر فورا',    '/hospitality/catalog/fresh-orange-juice.svg',  'water_juice',  5.50, 2, 'none',   0.0,  NULL,                   0.0, NULL),
      (v_cat_water, v_bar_id, 'عصير ليمون بالنعناع',          'Lemon Mint Juice',                  'ليمون طازج مخفوق مع أوراق النعناع',   '/hospitality/catalog/lemon-mint-juice.svg',    'water_juice',  5.00, 3, 'sugar',  0.0,  NULL,                   0.0, NULL),
      (v_cat_sweet, v_kit_id, 'تمر سكري وخلاص مع طحينة',      'Saudi Dates with Tahini',           'طبق ضيافة تمر فاخر مع طحينة سمسم',    '/hospitality/catalog/saudi-dates-tahini.svg',  'sweets_dates', 4.50, 1, 'none',   80.0, 'تمر ضيافة فاخر (جم)',  0.0, NULL),
      (v_cat_sweet, v_kit_id, 'ميني كرواسون زبدة طازج',       'Fresh Butter Mini Croissant',       'مخبوز يوميا ويقدم دافئا (قطعتان)',    '/hospitality/catalog/mini-croissant-plate.svg','sweets_dates', 5.00, 2, 'none',   2.0,  'ميني كرواسون (قطعة)',  0.0, NULL),
      (v_cat_bites, v_kit_id, 'تشكيلة ميني ساندوتش اجتماعات', 'Meeting Mini Sandwiches',           'تشكيلة جبن وديك رومي وخضار طازجة',   '/hospitality/catalog/meeting-mini-sandwiches.svg', 'light_bites', 8.50, 1, 'none', 3.0, 'ميني ساندوتش (قطعة)',  0.0, NULL)
    ) AS t(cat_id, st_id, name_ar, name_en, descr, img, icon, cost, ord, mod_profile, mat1_qty, mat1_name, mat2_qty, mat2_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.hosp_menu_items WHERE company_id = v_company AND name_ar = v_rec.name_ar
    ) THEN
      INSERT INTO public.hosp_menu_items (
        company_id, category_id, station_id, name_ar, name_en, description,
        image_url, icon_key, unit_cost, is_available, sort_order
      ) VALUES (
        v_company, v_rec.cat_id, v_rec.st_id, v_rec.name_ar, v_rec.name_en, v_rec.descr,
        v_rec.img, v_rec.icon, v_rec.cost, TRUE, v_rec.ord
      )
      RETURNING id INTO v_item_id;
      v_added := v_added + 1;

      -- Raw material estimates
      IF v_rec.mat1_name IS NOT NULL AND v_rec.mat1_qty > 0 THEN
        INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit)
        VALUES (v_company, v_item_id, v_rec.mat1_name, 'وحدة', v_rec.mat1_qty);
      END IF;
      IF v_rec.mat2_name IS NOT NULL AND v_rec.mat2_qty > 0 THEN
        INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit)
        VALUES (v_company, v_item_id, v_rec.mat2_name, 'مل', v_rec.mat2_qty);
      END IF;

      -- Modifier profiles
      IF v_rec.mod_profile IN ('milk', 'coffee') THEN
        INSERT INTO public.hosp_modifier_groups (company_id, menu_item_id, name_ar, name_en, min_select, max_select, sort_order)
        VALUES (v_company, v_item_id, 'الحجم', 'Size', 1, 1, 1) RETURNING id INTO v_grp_id;
        INSERT INTO public.hosp_modifiers (company_id, group_id, name_ar, name_en, icon_key, is_default, sort_order)
        VALUES
          (v_company, v_grp_id, 'صغير', 'Small',  'size_s', FALSE, 1),
          (v_company, v_grp_id, 'وسط',  'Medium', 'size_m', TRUE,  2),
          (v_company, v_grp_id, 'كبير', 'Large',  'size_l', FALSE, 3);
      END IF;

      IF v_rec.mod_profile = 'milk' THEN
        INSERT INTO public.hosp_modifier_groups (company_id, menu_item_id, name_ar, name_en, min_select, max_select, sort_order)
        VALUES (v_company, v_item_id, 'نوع الحليب', 'Milk Type', 1, 1, 2) RETURNING id INTO v_grp_id;
        INSERT INTO public.hosp_modifiers (company_id, group_id, name_ar, name_en, icon_key, extra_cost, is_default, sort_order)
        VALUES
          (v_company, v_grp_id, 'كامل الدسم', 'Full Cream', 'milk_dairy', 0.00, TRUE,  1),
          (v_company, v_grp_id, 'قليل الدسم', 'Low Fat',    'milk_dairy', 0.00, FALSE, 2),
          (v_company, v_grp_id, 'حليب شوفان', 'Oat Milk',   'milk_plant', 1.50, FALSE, 3),
          (v_company, v_grp_id, 'حليب لوز',   'Almond Milk','milk_plant', 1.50, FALSE, 4);
      END IF;

      IF v_rec.mod_profile IN ('milk', 'coffee', 'sugar') THEN
        INSERT INTO public.hosp_modifier_groups (company_id, menu_item_id, name_ar, name_en, min_select, max_select, sort_order)
        VALUES (v_company, v_item_id, 'مستوى السكر', 'Sugar Level', 1, 1, 3) RETURNING id INTO v_grp_id;
        INSERT INTO public.hosp_modifiers (company_id, group_id, name_ar, name_en, icon_key, is_default, sort_order)
        VALUES
          (v_company, v_grp_id, 'بدون سكر', 'No Sugar',     'sugar_none',  TRUE,  1),
          (v_company, v_grp_id, 'سكر خفيف', 'Light Sugar',  'sugar_level', FALSE, 2),
          (v_company, v_grp_id, 'سكر وسط',  'Medium Sugar', 'sugar_level', FALSE, 3),
          (v_company, v_grp_id, 'بديل ستيفيا', 'Stevia',    'sugar_level', FALSE, 4);
      END IF;

      IF v_rec.mod_profile = 'water' THEN
        INSERT INTO public.hosp_modifier_groups (company_id, menu_item_id, name_ar, name_en, min_select, max_select, sort_order)
        VALUES (v_company, v_item_id, 'البرودة', 'Temperature', 1, 1, 1) RETURNING id INTO v_grp_id;
        INSERT INTO public.hosp_modifiers (company_id, group_id, name_ar, name_en, icon_key, is_default, sort_order)
        VALUES
          (v_company, v_grp_id, 'معتدل (غرفة)', 'Room Temp', 'temp_hot',  TRUE,  1),
          (v_company, v_grp_id, 'بارد',         'Chilled',   'temp_iced', FALSE, 2);
      END IF;
    END IF;
  END LOOP;

  PERFORM public.hosp_write_audit(
    v_company, 'hosp_menu_items', NULL, 'seed_default_saudi_menu',
    NULL, jsonb_build_object('added_items', v_added), NULL, NULL, p_actor_email
  );

  RETURN jsonb_build_object('ok', TRUE, 'added_items', v_added);
END;
$$;

-- Host / Receptionist creates an order on behalf of an office visitor from inside ERP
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
    v_company, v_order_id, v_round_id, p_items, v_target_time, 'new'
  );

  PERFORM public.hosp_write_audit(
    v_company, 'hosp_orders', v_order_id, 'host_create_order',
    NULL, jsonb_build_object('daily_number', v_daily_no), NULL, v_order_id, p_actor_email
  );
  PERFORM public.hosp_ping_order_channels(v_order_id, 'order_created', v_stations);

  RETURN public.hosp_serialize_order(v_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_admin_force_close_order(
  p_order_id UUID,
  p_action TEXT,
  p_reason TEXT DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.hosp_orders;
BEGIN
  SELECT * INTO v_order FROM public.hosp_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: order not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT app_rls.hosp_actor_can_manage(v_order.company_id, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_order.company_id USING ERRCODE = '42501';
  END IF;

  IF p_action = 'cancel' THEN
    UPDATE public.hosp_order_items SET status = 'cancelled'
     WHERE order_id = v_order.id AND status NOT IN ('cancelled', 'unavailable');
    UPDATE public.hosp_orders SET status = 'cancelled', cancelled_at = now() WHERE id = v_order.id;
  ELSIF p_action = 'deliver' THEN
    UPDATE public.hosp_order_items SET status = 'ready', ready_at = COALESCE(ready_at, now())
     WHERE order_id = v_order.id AND status IN ('new', 'preparing');
    UPDATE public.hosp_orders
       SET status = 'delivered',
           ready_at = COALESCE(ready_at, now()),
           picked_up_at = COALESCE(picked_up_at, now()),
           delivered_at = now()
     WHERE id = v_order.id;
  ELSE
    RAISE EXCEPTION 'hosp: unsupported force_close action' USING ERRCODE = '22023';
  END IF;

  PERFORM public.hosp_write_audit(
    v_order.company_id, 'hosp_orders', v_order.id, 'admin_force_' || p_action,
    LEFT(p_reason, 200), '{}'::jsonb, NULL, v_order.id, p_actor_email
  );
  PERFORM public.hosp_ping_order_channels(v_order.id, 'order_updated');

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- Preview monthly cost allocation by cost center before generating the draft journal
CREATE OR REPLACE FUNCTION public.hosp_admin_preview_monthly_journal(
  p_company_id TEXT,
  p_period DATE,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company    TEXT := UPPER(TRIM(COALESCE(p_company_id, '')));
  v_month      DATE := date_trunc('month', p_period)::date;
  v_next_month DATE := (date_trunc('month', p_period) + interval '1 month')::date;
  v_settings   public.hosp_company_settings;
  v_existing   public.hosp_monthly_postings;
  v_lines      JSONB;
  v_total      NUMERIC(14, 2);
  v_unmapped   INT;
BEGIN
  IF NOT app_rls.hosp_actor_can_manage(v_company, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_company USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_company;
  SELECT * INTO v_existing FROM public.hosp_monthly_postings WHERE company_id = v_company AND period = v_month;

  SELECT
    COALESCE(jsonb_agg(jsonb_build_object(
      'cost_center_code', t.cc,
      'is_fallback', t.is_fallback,
      'locations_count', t.loc_count,
      'items_qty', t.items_qty,
      'amount', round(t.amount, 2)
    ) ORDER BY t.amount DESC), '[]'::jsonb),
    COALESCE(round(sum(t.amount), 2), 0),
    COALESCE(sum(CASE WHEN t.is_fallback THEN t.loc_count ELSE 0 END)::int, 0)
  INTO v_lines, v_total, v_unmapped
  FROM (
    SELECT
      COALESCE(NULLIF(TRIM(l.cost_center_code), ''), NULLIF(TRIM(v_settings.default_cost_center_code), ''), 'CC-HOSP-DEFAULT') AS cc,
      (NULLIF(TRIM(l.cost_center_code), '') IS NULL) AS is_fallback,
      count(DISTINCT l.id)::int AS loc_count,
      sum(oi.qty)::int AS items_qty,
      sum(oi.qty * oi.unit_cost) AS amount
    FROM public.hosp_order_items oi
    JOIN public.hosp_orders o ON o.id = oi.order_id
    JOIN public.hosp_locations l ON l.id = o.location_id
    WHERE o.company_id = v_company
      AND o.status = 'delivered'
      AND oi.status = 'ready'
      AND o.business_date >= v_month
      AND o.business_date < v_next_month
    GROUP BY 1, 2
    HAVING sum(oi.qty * oi.unit_cost) > 0
  ) t;

  RETURN jsonb_build_object(
    'company_id', v_company,
    'period', v_month,
    'expense_account_code', COALESCE(NULLIF(v_settings.expense_account_code, ''), '520401'),
    'clearing_account_code', COALESCE(NULLIF(v_settings.clearing_account_code, ''), '210509'),
    'default_cost_center_code', COALESCE(NULLIF(v_settings.default_cost_center_code, ''), 'CC-HOSP-DEFAULT'),
    'total_cost', v_total,
    'unmapped_locations_count', v_unmapped,
    'lines', v_lines,
    'existing_posting', CASE WHEN v_existing.id IS NULL THEN NULL ELSE to_jsonb(v_existing) END
  );
END;
$$;

-- Generates the balanced DRAFT double-entry journal for the month (idempotent per company+period)
CREATE OR REPLACE FUNCTION public.hosp_admin_generate_monthly_journal(
  p_company_id TEXT,
  p_period DATE,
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
  v_month       DATE := date_trunc('month', p_period)::date;
  v_preview     JSONB;
  v_total       NUMERIC(14, 2);
  v_exp_acc     TEXT;
  v_clr_acc     TEXT;
  v_journal_id  TEXT;
  v_entry_no    TEXT;
  v_desc        TEXT;
  v_line        JSONB;
  v_lines_json  JSONB := '[]'::jsonb;
  v_posting     public.hosp_monthly_postings;
BEGIN
  IF NOT app_rls.hosp_actor_can_manage(v_company, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_company USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_posting
    FROM public.hosp_monthly_postings
   WHERE company_id = v_company AND period = v_month
   FOR UPDATE;
  IF FOUND AND v_posting.status IN ('draft', 'posted') THEN
    RAISE EXCEPTION 'hosp: monthly journal already exists for % (%)' , v_company, to_char(v_month, 'YYYY-MM')
      USING ERRCODE = '23505';
  END IF;

  v_preview := public.hosp_admin_preview_monthly_journal(v_company, v_month, p_actor_email, p_actor_company);
  v_total := COALESCE((v_preview ->> 'total_cost')::numeric, 0);
  IF v_total <= 0 THEN
    RAISE EXCEPTION 'hosp: zero delivered hospitality cost for this period' USING ERRCODE = '22023';
  END IF;

  v_exp_acc := v_preview ->> 'expense_account_code';
  v_clr_acc := v_preview ->> 'clearing_account_code';
  v_journal_id := gen_random_uuid()::text;
  v_entry_no := 'HOSP-' || v_company || '-' || to_char(v_month, 'YYYYMM');
  v_desc := 'توزيع مصروفات ضيافة المكاتب والزوار لشهر ' || to_char(v_month, 'YYYY-MM');

  -- Build JSON lines array + insert into ERP `company_journal_entries` & `company_journal_lines` when present
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_preview -> 'lines') LOOP
    v_lines_json := v_lines_json || jsonb_build_array(jsonb_build_object(
      'account_code', v_exp_acc,
      'account_name', 'مصروفات الضيافة والاستقبال',
      'cost_center_code', v_line ->> 'cost_center_code',
      'debit', (v_line ->> 'amount')::numeric,
      'credit', 0,
      'description', v_desc || ' - ' || (v_line ->> 'cost_center_code')
    ));
  END LOOP;

  v_lines_json := v_lines_json || jsonb_build_array(jsonb_build_object(
    'account_code', v_clr_acc,
    'account_name', 'حساب تسوية مشتريات الضيافة الوسيط',
    'cost_center_code', v_preview ->> 'default_cost_center_code',
    'debit', 0,
    'credit', v_total,
    'description', v_desc
  ));

  IF EXISTS (
    SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'company_journal_entries'
  ) THEN
    INSERT INTO public.company_journal_entries (
      id, company_id, entry_number, entry_date, entry_type, source_module,
      source_reference, description, total_debit, total_credit, status,
      created_by, lines, payload
    ) VALUES (
      v_journal_id,
      v_company,
      v_entry_no,
      (v_month + interval '1 month - 1 day')::date,
      'AUTOMATIC',
      'HOSPITALITY',
      v_entry_no,
      v_desc,
      v_total,
      v_total,
      'DRAFT',
      COALESCE(NULLIF(p_actor_email, ''), 'system@kas.sa'),
      v_lines_json,
      jsonb_build_object('period', v_month, 'module', 'HOSPITALITY', 'lines', v_lines_json)
    );

    IF EXISTS (
      SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'company_journal_lines'
    ) THEN
      INSERT INTO public.company_journal_lines (
        id, journal_entry_id, company_id, account_code, account_name,
        description, debit, credit, cost_center_code, payload
      )
      SELECT
        gen_random_uuid()::text,
        v_journal_id,
        v_company,
        l ->> 'account_code',
        l ->> 'account_name',
        l ->> 'description',
        (l ->> 'debit')::numeric,
        (l ->> 'credit')::numeric,
        l ->> 'cost_center_code',
        l
      FROM jsonb_array_elements(v_lines_json) l;
    END IF;
  END IF;

  INSERT INTO public.hosp_monthly_postings (company_id, period, journal_id, total_cost, status, details)
  VALUES (v_company, v_month, v_journal_id, v_total, 'draft', v_preview || jsonb_build_object('entry_number', v_entry_no))
  ON CONFLICT (company_id, period) DO UPDATE
    SET journal_id = EXCLUDED.journal_id,
        total_cost = EXCLUDED.total_cost,
        status = 'draft',
        details = EXCLUDED.details
  RETURNING * INTO v_posting;

  PERFORM public.hosp_write_audit(
    v_company, 'hosp_monthly_postings', v_posting.id, 'generate_monthly_journal',
    NULL, jsonb_build_object('entry_number', v_entry_no, 'total_cost', v_total), NULL, NULL, p_actor_email
  );

  RETURN to_jsonb(v_posting);
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. Strict Function Privileges (Zero Advisor 0028 / 0029 Warnings Guaranteed)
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
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.sig);
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;

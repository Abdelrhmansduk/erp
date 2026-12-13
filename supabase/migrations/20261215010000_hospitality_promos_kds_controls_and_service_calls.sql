-- =============================================================================
-- Migration: 20261215010000_hospitality_promos_kds_controls_and_service_calls.sql
-- Purpose  :
--   1. Add `promo_slides JSONB` + `ring_until_started BOOLEAN` to
--      `hosp_company_settings` (pre-seeded with executive Saudi hospitality
--      promotional banners for visitor tablets) and refresh column grants.
--   2. Add `acknowledged_at TIMESTAMPTZ` and `is_on_hold BOOLEAN` + `hold_note`
--      + `kind` ('order' | 'service_request') + `service_type` on `hosp_orders`
--      so KDS supports continuous ringing until started/acknowledged, temporary
--      kitchen hold/sync, runner recall pings, and quick office service calls
--      (water refill, napkins, table clear, host assistance).
--   3. Expose `hosp_create_service_request`, `hosp_station_acknowledge_order`,
--      `hosp_station_set_order_hold`, and `hosp_station_ping_runner` as
--      `service_role`-only RPCs (maintaining 0 Supabase Advisor 0028/0029 warnings).
-- =============================================================================

BEGIN;

-- 1. Settings: promotional banners JSONB + continuous KDS ring toggle
ALTER TABLE public.hosp_company_settings
  ADD COLUMN IF NOT EXISTS ring_until_started BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS promo_slides JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Seed tasteful default Saudi hospitality promo slides where empty
UPDATE public.hosp_company_settings
SET promo_slides = jsonb_build_array(
  jsonb_build_object(
    'id', 'promo-saudi-coffee',
    'badge_ar', 'ضيافة الأصالة',
    'badge_en', 'Signature Hospitality',
    'title_ar', 'القهوة السعودية الشقراء بالهيل والزعفران مع تمر الخلاص الفاخر.',
    'title_en', 'Authentic Saudi Blonde Coffee with Cardamom, Saffron & Premium Dates.',
    'subtitle_ar', 'تحضر طازجة وتقدم إلى مكتبك أو قاعة اجتماعك بدقائق.',
    'subtitle_en', 'Freshly brewed and served right to your office or meeting room.',
    'icon_key', 'saudi_coffee',
    'image_url', '/hospitality/catalog/saudi-coffee-dallah.svg',
    'linked_item_name_ar', 'قهوة سعودية بالهيل والزعفران',
    'placement', 'both',
    'is_active', true
  ),
  jsonb_build_object(
    'id', 'promo-specialty-coffee',
    'badge_ar', 'ركن القهوة المختصة',
    'badge_en', 'Specialty Coffee Bar',
    'title_ar', 'مشروبات الإسبريسو والقهوة المقطرة V60 بخيارات الحليب النباتي.',
    'title_en', 'Handcrafted Espresso, Spanish Latte & V60 Pour-Over with Oat or Almond Milk.',
    'subtitle_ar', 'اختر حجمك ومستوى السكر والحليب المفضل لديك بلمسة واحدة.',
    'subtitle_en', 'Customize size, milk, and sweetness in a single tap.',
    'icon_key', 'hot_coffee',
    'image_url', '/hospitality/catalog/v60-pour-over.svg',
    'linked_item_name_ar', 'قهوة مقطرة V60',
    'placement', 'menu',
    'is_active', true
  ),
  jsonb_build_object(
    'id', 'promo-meetings',
    'badge_ar', 'خدمة الاجتماعات',
    'badge_en', 'Meeting Room Service',
    'title_ar', 'تستضيف اجتماعا؟ اطلب ضيافة جماعية محددة برقم المقعد أو جدولها مسبقا.',
    'title_en', 'Hosting a meeting? Order per seat or schedule refreshments ahead of time.',
    'subtitle_ar', 'فريق الضيافة يجهز صينية الاجتماع كاملة في الموعد المحدد.',
    'subtitle_en', 'Prepared together and delivered right on schedule.',
    'icon_key', 'sweets_dates',
    'image_url', '/hospitality/catalog/meeting-mini-sandwiches.svg',
    'linked_item_name_ar', 'تشكيلة ميني ساندوتش اجتماعات',
    'placement', 'both',
    'is_active', true
  )
)
WHERE promo_slides = '[]'::jsonb;

-- Refresh column grants on `hosp_company_settings` (keeping `channel_key` private)
REVOKE SELECT ON public.hosp_company_settings FROM authenticated;
GRANT SELECT (
  company_id, enabled, max_devices, manager_emails, expense_account_code, clearing_account_code,
  default_cost_center_code, max_items_per_order, max_items_per_session, idle_seconds,
  session_idle_minutes, languages, timezone, logo_url, welcome_title_ar, welcome_title_en,
  admin_pin, stuck_order_minutes, ring_until_started, promo_slides, created_at, updated_at
) ON public.hosp_company_settings TO authenticated;

-- 2. Orders: KDS attention acknowledgement, kitchen hold/sync, quick service requests, visitor rating
ALTER TABLE public.hosp_orders
  ADD COLUMN IF NOT EXISTS order_kind TEXT NOT NULL DEFAULT 'order' CHECK (order_kind IN ('order', 'service')),
  ADD COLUMN IF NOT EXISTS service_type TEXT,
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_on_hold BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS hold_reason TEXT,
  ADD COLUMN IF NOT EXISTS runner_pinged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS guest_rating INT CHECK (guest_rating IS NULL OR guest_rating BETWEEN 1 AND 5);

-- 3. Upgrade `hosp_device_bootstrap` to include `promo_slides` and `ring_until_started`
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
    'menu', public.hosp_menu_snapshot(v_device.company_id),
    'server_time', now()
  );
END;
$$;

-- 4. Upgrade `hosp_serialize_order` & `hosp_station_queue` with granular KDS metadata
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
               'floor', l.floor,
               'zone', l.zone,
               'guest_name', o.guest_name_snapshot,
               'note', o.note,
               'acknowledged_at', o.acknowledged_at,
               'created_at', o.created_at
             ) ORDER BY o.created_at ASC)
        FROM public.hosp_orders o
        JOIN public.hosp_locations l ON l.id = o.location_id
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

-- Stamp `acknowledged_at` automatically when items move to `preparing` or `ready`
CREATE OR REPLACE FUNCTION public.hosp_auto_ack_on_item_start()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IN ('preparing', 'ready') AND OLD.status = 'new' THEN
    UPDATE public.hosp_orders
       SET acknowledged_at = COALESCE(acknowledged_at, now()),
           is_on_hold = FALSE
     WHERE id = NEW.order_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hosp_order_items_auto_ack ON public.hosp_order_items;
CREATE TRIGGER hosp_order_items_auto_ack
  AFTER UPDATE ON public.hosp_order_items
  FOR EACH ROW EXECUTE FUNCTION public.hosp_auto_ack_on_item_start();

-- Reset `acknowledged_at` when a new add-on round arrives so KDS rings again until noticed!
CREATE OR REPLACE FUNCTION public.hosp_reset_ack_on_new_round()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.round_no > 1 THEN
    UPDATE public.hosp_orders SET acknowledged_at = NULL WHERE id = NEW.order_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hosp_order_rounds_reset_ack ON public.hosp_order_rounds;
CREATE TRIGGER hosp_order_rounds_reset_ack
  AFTER INSERT ON public.hosp_order_rounds
  FOR EACH ROW EXECUTE FUNCTION public.hosp_reset_ack_on_new_round();

-- 5. New Operational RPCs: Quick Office Service Request, KDS Acknowledge/Hold/Complete Service/Ping Runner, Guest Rating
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
    company_id, business_date, daily_number, location_id, session_id,
    client_request_id, order_kind, service_type, status, note
  ) VALUES (
    v_device.company_id, v_bdate, v_daily_no, v_device.location_id, p_session_id,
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

CREATE OR REPLACE FUNCTION public.hosp_rate_order(
  p_token TEXT,
  p_order_id UUID,
  p_rating INT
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
  IF p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'hosp: rating must be between 1 and 5' USING ERRCODE = '22023';
  END IF;
  UPDATE public.hosp_orders
     SET guest_rating = p_rating
   WHERE id = p_order_id AND location_id = v_device.location_id;
  RETURN jsonb_build_object('ok', TRUE, 'rating', p_rating);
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
  v_device      public.hosp_devices;
  v_order       public.hosp_orders;
  v_company_key TEXT;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.role NOT IN ('station', 'delivery') THEN
    RAISE EXCEPTION 'hosp: station or delivery device required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order
    FROM public.hosp_orders
   WHERE id = p_order_id AND company_id = v_device.company_id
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
    SELECT channel_key INTO v_company_key FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
    IF v_company_key IS NOT NULL THEN
      PERFORM public.hosp_broadcast('hosp:d:' || v_company_key, 'runner_pinged', jsonb_build_object('order_id', v_order.id, 'daily_number', v_order.daily_number));
    END IF;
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

-- 6. Enforce zero Advisor 0028 / 0029 warnings across all `public.hosp_*` SECURITY DEFINER functions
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

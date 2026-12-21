-- =============================================================================
-- Migration: 20261220000000_hospitality_add_company_engine.sql
-- Purpose  :
--   Enable creating and managing new companies dynamically in the Hospitality
--   module (`hosp_company_settings`), automatically connected to the unified
--   group-wide Main Kitchen & Delivery operation:
--     1. Add `company_name_ar` and `company_name_en` columns to
--        `public.hosp_company_settings` and backfill existing group companies.
--     2. Upgrade `public.hosp_device_bootstrap` to expose `company_name_ar`,
--        `company_name_en`, and a group-wide `companies` directory map so
--        Visitor, Main Kitchen KDS, and Delivery iPads immediately display
--        newly added companies' Arabic/English names and logos.
--     3. Add `service_role`-only `public.hosp_admin_create_company` RPC to
--        create a new hospitality company, link its stations to the unified
--        group working hours, optionally seed starter locations, and either
--        clone an existing company's menu/recipes/promos or seed the default
--        Saudi hospitality menu in one atomic transaction.
--     4. Add `service_role`-only `public.hosp_admin_delete_company` RPC to
--        safely remove unused custom-added companies while protecting the 6
--        core group companies and any company with posted accounting periods.
--     5. Maintain zero Supabase Security Advisor 0025 / 0028 / 0029 warnings.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Add bilingual company display names to `hosp_company_settings`
-- -----------------------------------------------------------------------------
ALTER TABLE public.hosp_company_settings
  ADD COLUMN IF NOT EXISTS company_name_ar TEXT,
  ADD COLUMN IF NOT EXISTS company_name_en TEXT;

UPDATE public.hosp_company_settings
   SET company_name_ar = CASE company_id
         WHEN 'SAF'     THEN COALESCE(NULLIF(TRIM(company_name_ar), ''), 'السفير الماسي')
         WHEN 'YAQ'     THEN COALESCE(NULLIF(TRIM(company_name_ar), ''), 'ياقوت نجد')
         WHEN 'TOP'     THEN COALESCE(NULLIF(TRIM(company_name_ar), ''), 'توباز')
         WHEN 'KAS'     THEN COALESCE(NULLIF(TRIM(company_name_ar), ''), 'كاس التجارية')
         WHEN 'DAR'     THEN COALESCE(NULLIF(TRIM(company_name_ar), ''), 'دار الرواد')
         WHEN 'HOLDING' THEN COALESCE(NULLIF(TRIM(company_name_ar), ''), 'القابضة')
         ELSE COALESCE(NULLIF(TRIM(company_name_ar), ''), company_id)
       END,
       company_name_en = CASE company_id
         WHEN 'SAF'     THEN COALESCE(NULLIF(TRIM(company_name_en), ''), 'Al-Safir Al-Masi')
         WHEN 'YAQ'     THEN COALESCE(NULLIF(TRIM(company_name_en), ''), 'Yaqoot Najd')
         WHEN 'TOP'     THEN COALESCE(NULLIF(TRIM(company_name_en), ''), 'Topaz')
         WHEN 'KAS'     THEN COALESCE(NULLIF(TRIM(company_name_en), ''), 'KAS Trading')
         WHEN 'DAR'     THEN COALESCE(NULLIF(TRIM(company_name_en), ''), 'Dar Al-Ruwad')
         WHEN 'HOLDING' THEN COALESCE(NULLIF(TRIM(company_name_en), ''), 'Al-Sulaim Holding')
         ELSE COALESCE(NULLIF(TRIM(company_name_en), ''), company_id)
       END
 WHERE company_name_ar IS NULL
    OR TRIM(company_name_ar) = ''
    OR company_name_en IS NULL
    OR TRIM(company_name_en) = '';

-- Refresh column grants on `hosp_company_settings` (exposing `company_name_ar` & `company_name_en` while keeping `channel_key` private)
REVOKE SELECT ON public.hosp_company_settings FROM authenticated;
GRANT SELECT (
  company_id, company_name_ar, company_name_en, enabled, max_devices, manager_emails,
  expense_account_code, clearing_account_code, default_cost_center_code,
  max_items_per_order, max_items_per_session, idle_seconds, session_idle_minutes,
  languages, timezone, logo_url, welcome_title_ar, welcome_title_en,
  admin_pin, stuck_order_minutes, ring_until_started, promo_slides, created_at, updated_at
) ON public.hosp_company_settings TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Upgrade `hosp_device_bootstrap` to include `company_name_ar`,
--    `company_name_en`, and the live `companies` map for KDS/Delivery/Tablets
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
      'company_name_ar', v_settings.company_name_ar,
      'company_name_en', v_settings.company_name_en,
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
    'companies', COALESCE((
      SELECT jsonb_object_agg(
        cs.company_id,
        jsonb_build_object(
          'name_ar', COALESCE(NULLIF(TRIM(cs.company_name_ar), ''), cs.company_id),
          'name_en', COALESCE(NULLIF(TRIM(cs.company_name_en), ''), COALESCE(NULLIF(TRIM(cs.company_name_ar), ''), cs.company_id)),
          'logo_url', cs.logo_url
        )
      )
      FROM public.hosp_company_settings cs
    ), '{}'::jsonb),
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

-- -----------------------------------------------------------------------------
-- 3. `hosp_admin_create_company`: Atomic creation of a new Hospitality company
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_admin_create_company(
  p_company_id TEXT,
  p_company_name_ar TEXT,
  p_company_name_en TEXT DEFAULT NULL,
  p_logo_url TEXT DEFAULT NULL,
  p_welcome_title_ar TEXT DEFAULT NULL,
  p_welcome_title_en TEXT DEFAULT NULL,
  p_max_devices INT DEFAULT 20,
  p_manager_emails TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_expense_account_code TEXT DEFAULT NULL,
  p_clearing_account_code TEXT DEFAULT NULL,
  p_default_cost_center_code TEXT DEFAULT NULL,
  p_clone_from_company_id TEXT DEFAULT NULL,
  p_seed_default_menu BOOLEAN DEFAULT TRUE,
  p_seed_default_locations BOOLEAN DEFAULT TRUE,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code          TEXT := UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_company_id, '')), '[^A-Za-z0-9_-]', '', 'g'));
  v_name_ar       TEXT := TRIM(COALESCE(p_company_name_ar, ''));
  v_name_en       TEXT := NULLIF(TRIM(COALESCE(p_company_name_en, '')), '');
  v_clone_src     TEXT := NULLIF(UPPER(TRIM(COALESCE(p_clone_from_company_id, ''))), '');
  v_max_dev       INT  := LEAST(500, GREATEST(0, COALESCE(p_max_devices, 20)));
  v_clean_emails  TEXT[] := ARRAY[]::TEXT[];
  v_em            TEXT;
  v_clone_result  JSONB := NULL;
  v_seed_result   JSONB := NULL;
  v_locs_added    INT := 0;
  v_created       public.hosp_company_settings;
BEGIN
  IF NOT app_rls.hosp_actor_can_manage('HOLDING', p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: only group administrators may create a new hospitality company'
      USING ERRCODE = '42501';
  END IF;

  IF length(v_code) < 2 OR length(v_code) > 24 OR v_code !~ '^[A-Z0-9][A-Z0-9_-]*$' THEN
    RAISE EXCEPTION 'hosp: رمز الشركة غير صالح — استخدم من 2 إلى 24 حرفا أو رقما إنجليزيا (مثال: SRE أو JED)'
      USING ERRCODE = '22023';
  END IF;

  IF v_code IN ('ALL', 'ALL_COMPANIES', '__HOSP_CLAIM__', 'NULL', 'UNDEFINED') THEN
    RAISE EXCEPTION 'hosp: رمز الشركة المدخل محجوز للنظام — اختر رمزا آخر'
      USING ERRCODE = '22023';
  END IF;

  IF v_name_ar = '' THEN
    RAISE EXCEPTION 'hosp: يرجى إدخال اسم الشركة بالعربية'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.hosp_company_settings WHERE company_id = v_code) THEN
    RAISE EXCEPTION 'hosp: رمز الشركة (%) مسجل مسبقا في قسم الضيافة', v_code
      USING ERRCODE = '23505';
  END IF;

  IF p_manager_emails IS NOT NULL THEN
    FOREACH v_em IN ARRAY p_manager_emails LOOP
      v_em := LOWER(TRIM(COALESCE(v_em, '')));
      IF v_em <> '' AND position('@' IN v_em) > 1 AND NOT (v_em = ANY (v_clean_emails)) THEN
        v_clean_emails := array_append(v_clean_emails, v_em);
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.hosp_company_settings (
    company_id,
    company_name_ar,
    company_name_en,
    enabled,
    max_devices,
    manager_emails,
    logo_url,
    welcome_title_ar,
    welcome_title_en,
    expense_account_code,
    clearing_account_code,
    default_cost_center_code
  ) VALUES (
    v_code,
    v_name_ar,
    COALESCE(v_name_en, v_code),
    TRUE,
    v_max_dev,
    v_clean_emails,
    NULLIF(TRIM(COALESCE(p_logo_url, '')), ''),
    NULLIF(TRIM(COALESCE(p_welcome_title_ar, '')), ''),
    NULLIF(TRIM(COALESCE(p_welcome_title_en, '')), ''),
    COALESCE(NULLIF(TRIM(COALESCE(p_expense_account_code, '')), ''), '5204'),
    COALESCE(NULLIF(TRIM(COALESCE(p_clearing_account_code, '')), ''), '2109'),
    NULLIF(TRIM(COALESCE(p_default_cost_center_code, '')), '')
  )
  RETURNING * INTO v_created;

  -- Ensure Main Coffee Bar & Main Kitchen stations exist (inheriting unified group hours via trigger)
  INSERT INTO public.hosp_stations (company_id, name, kind)
  VALUES
    (v_code, 'الكوفي بار الرئيسي', 'bar'),
    (v_code, 'المطبخ الرئيسي', 'kitchen')
  ON CONFLICT DO NOTHING;

  -- Optionally seed starter locations so iPads can be paired immediately
  IF COALESCE(p_seed_default_locations, TRUE) THEN
    INSERT INTO public.hosp_locations (company_id, name, kind, floor, zone)
    VALUES
      (v_code, 'مكتب الاستقبال الرئيسي', 'reception', 'الدور الأرضي', 'الاستقبال'),
      (v_code, 'قاعة الاجتماعات الرئيسية', 'meeting_room', 'الدور الأول', 'الاجتماعات')
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_locs_added = ROW_COUNT;
  END IF;

  -- Clone menu/recipes/promos from an existing company OR seed default Saudi menu
  IF v_clone_src IS NOT NULL AND v_clone_src <> v_code AND EXISTS (
    SELECT 1 FROM public.hosp_company_settings WHERE company_id = v_clone_src
  ) THEN
    v_clone_result := public.hosp_admin_clone_company_catalog(
      v_clone_src,
      v_code,
      TRUE,
      TRUE,
      TRUE,
      FALSE,
      p_actor_email,
      p_actor_company
    );
  ELSIF COALESCE(p_seed_default_menu, TRUE) THEN
    v_seed_result := public.hosp_admin_seed_default_menu(v_code, p_actor_email, p_actor_company);
    PERFORM public.hosp_admin_seed_default_ingredients(v_code, FALSE, p_actor_email, p_actor_company);
  END IF;

  SELECT * INTO v_created FROM public.hosp_company_settings WHERE company_id = v_code;

  PERFORM public.hosp_write_audit(
    v_code,
    'hosp_company_settings',
    NULL,
    'create_company',
    NULL,
    jsonb_build_object(
      'company_id', v_code,
      'company_name_ar', v_name_ar,
      'company_name_en', COALESCE(v_name_en, v_code),
      'cloned_from', v_clone_src,
      'locations_added', v_locs_added
    ),
    NULL,
    NULL,
    p_actor_email
  );

  PERFORM public.hosp_broadcast_all_companies_menu_changed(
    jsonb_build_object('source', 'create_company', 'company_id', v_code)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'company_id', v_created.company_id,
    'company_name_ar', v_created.company_name_ar,
    'company_name_en', v_created.company_name_en,
    'locations_added', v_locs_added,
    'clone_summary', v_clone_result,
    'seed_summary', v_seed_result,
    'settings', to_jsonb(v_created) - 'channel_key'
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. `hosp_admin_delete_company`: Safe deletion of unused custom companies
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_admin_delete_company(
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
  v_code       TEXT := UPPER(TRIM(COALESCE(p_company_id, '')));
  v_posted_cnt INT := 0;
  v_active_ord INT := 0;
BEGIN
  IF NOT app_rls.hosp_actor_can_manage('HOLDING', p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: only group administrators may delete a hospitality company'
      USING ERRCODE = '42501';
  END IF;

  IF v_code IN ('SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING') THEN
    RAISE EXCEPTION 'hosp: لا يمكن حذف الشركات الأساسية الست للمجموعة — يمكنك إيقاف تفعيل الخدمة لها من الإعدادات'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.hosp_company_settings WHERE company_id = v_code) THEN
    RAISE EXCEPTION 'hosp: الشركة المطلوبة غير موجودة'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*)::int INTO v_posted_cnt
    FROM public.hosp_monthly_postings
   WHERE company_id = v_code AND status = 'posted';

  IF v_posted_cnt > 0 THEN
    RAISE EXCEPTION 'hosp: لا يمكن حذف شركة لها قيود محاسبية شهرية معتمدة'
      USING ERRCODE = '22023';
  END IF;

  SELECT count(*)::int INTO v_active_ord
    FROM public.hosp_orders
   WHERE company_id = v_code AND status NOT IN ('cancelled');

  IF v_active_ord > 0 THEN
    RAISE EXCEPTION 'hosp: لا يمكن حذف الشركة لوجود طلبات مسجلة عليها — قم بتصفية الطلبات أو إيقاف تفعيل الشركة'
      USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('hosp.internal', 'on', TRUE);

  DELETE FROM public.hosp_order_item_modifiers
   WHERE order_item_id IN (
     SELECT oi.id FROM public.hosp_order_items oi
     JOIN public.hosp_orders o ON o.id = oi.order_id
     WHERE o.company_id = v_code
   );
  DELETE FROM public.hosp_order_items
   WHERE order_id IN (SELECT id FROM public.hosp_orders WHERE company_id = v_code);
  DELETE FROM public.hosp_order_rounds
   WHERE order_id IN (SELECT id FROM public.hosp_orders WHERE company_id = v_code);
  DELETE FROM public.hosp_orders WHERE company_id = v_code;
  DELETE FROM public.hosp_guest_sessions WHERE company_id = v_code;
  DELETE FROM public.hosp_pairing_codes
   WHERE device_id IN (SELECT id FROM public.hosp_devices WHERE company_id = v_code);
  DELETE FROM public.hosp_device_secrets
   WHERE device_id IN (SELECT id FROM public.hosp_devices WHERE company_id = v_code);
  DELETE FROM public.hosp_devices WHERE company_id = v_code;
  DELETE FROM public.hosp_item_ingredients WHERE company_id = v_code;
  DELETE FROM public.hosp_modifiers WHERE company_id = v_code;
  DELETE FROM public.hosp_modifier_groups WHERE company_id = v_code;
  DELETE FROM public.hosp_menu_items WHERE company_id = v_code;
  DELETE FROM public.hosp_categories WHERE company_id = v_code;
  DELETE FROM public.hosp_locations WHERE company_id = v_code;
  DELETE FROM public.hosp_stations WHERE company_id = v_code;
  DELETE FROM public.hosp_monthly_postings WHERE company_id = v_code;
  DELETE FROM public.hosp_audit_log WHERE company_id = v_code;
  DELETE FROM public.hosp_company_settings WHERE company_id = v_code;

  PERFORM set_config('hosp.internal', 'off', TRUE);

  IF EXISTS (SELECT 1 FROM public.hosp_company_settings WHERE company_id = 'HOLDING') THEN
    PERFORM public.hosp_write_audit(
      'HOLDING',
      'hosp_company_settings',
      NULL,
      'delete_company',
      v_code,
      jsonb_build_object('deleted_company_id', v_code),
      NULL,
      NULL,
      p_actor_email
    );
  END IF;

  PERFORM public.hosp_broadcast_all_companies_menu_changed(
    jsonb_build_object('source', 'delete_company', 'company_id', v_code)
  );

  RETURN jsonb_build_object('ok', TRUE, 'deleted_company_id', v_code);
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Strict Function Privileges (Zero Advisor 0028 / 0029 Warnings Guaranteed)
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

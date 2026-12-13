-- =============================================================================
-- Migration: 20261214010000_fix_hospitality_rls_and_security_advisors.sql
-- Purpose:
--   1. Fix `function public.resolve_jwt_company_scope() does not exist` in
--      hospitality RLS helpers by referencing `app_rls.resolve_jwt_company_scope()`
--      and `app_rls.is_jwt_group_or_hr_admin()` (introduced in 20261205221500).
--   2. Move internal RLS helpers (`hosp_viewable_companies`,
--      `hosp_manageable_companies`, `hosp_actor_can_manage`) into the private
--      non-API `app_rls` schema and drop the `public` SECURITY DEFINER copies,
--      exposing only a `SECURITY INVOKER` wrapper `public.hosp_my_manageable_companies()`
--      for the ERP admin UI.
--   3. Eliminate all 12 Supabase Security Advisor warnings (`0028` & `0029`:
--      `anon_security_definer_function_executable` and
--      `authenticated_security_definer_function_executable`) by revoking `anon`
--      and `authenticated` EXECUTE on all `public.hosp_*` SECURITY DEFINER RPCs
--      and restricting them strictly to `service_role` via the first-party
--      Cloudflare Edge Workers (`kas-erp` and `kas-hospitality-cafe`).
-- =============================================================================

BEGIN;

-- 1. Ensure private non-API schema `app_rls` exists with hardened grants
CREATE SCHEMA IF NOT EXISTS app_rls;
REVOKE ALL ON SCHEMA app_rls FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA app_rls TO authenticated, service_role;

-- Fallback-safe check in case running inside an isolated local PGlite test
-- where `app_rls.resolve_jwt_company_scope` was not pre-seeded.
DO $$
BEGIN
  IF to_regprocedure('app_rls.resolve_jwt_company_scope()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION app_rls.resolve_jwt_company_scope()
      RETURNS TEXT
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = ''
      AS $body$
        SELECT CASE
          WHEN (SELECT auth.uid()) IS NULL THEN NULL
          ELSE UPPER(NULLIF(TRIM(COALESCE(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id',
            (SELECT auth.jwt()) ->> 'company_id',
            ''
          )), ''))
        END;
      $body$;
    $fn$;
  END IF;

  IF to_regprocedure('app_rls.is_jwt_group_or_hr_admin()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION app_rls.is_jwt_group_or_hr_admin()
      RETURNS BOOLEAN
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = ''
      AS $body$
        SELECT COALESCE(UPPER(app_rls.resolve_jwt_company_scope()) IN ('ALL', 'HOLDING', 'HQ'), FALSE);
      $body$;
    $fn$;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION app_rls.resolve_jwt_company_scope() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_rls.resolve_jwt_company_scope() TO authenticated, service_role;
REVOKE ALL ON FUNCTION app_rls.is_jwt_group_or_hr_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_rls.is_jwt_group_or_hr_admin() TO authenticated, service_role;

-- 2. Define hospitality RLS helpers inside private `app_rls` schema
CREATE OR REPLACE FUNCTION app_rls.hosp_viewable_companies()
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_scope   TEXT;
  v_email   TEXT;
  v_managed TEXT[];
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN ARRAY[]::TEXT[];
  END IF;

  IF app_rls.is_jwt_group_or_hr_admin() THEN
    RETURN ARRAY['*'];
  END IF;

  v_scope := UPPER(COALESCE(app_rls.resolve_jwt_company_scope(), ''));
  IF v_scope IN ('ALL', 'HOLDING', 'HQ') THEN
    RETURN ARRAY['*'];
  END IF;

  v_email := LOWER(TRIM(COALESCE((SELECT auth.jwt()) ->> 'email', '')));
  IF v_email <> '' THEN
    SELECT COALESCE(array_agg(s.company_id), ARRAY[]::TEXT[])
      INTO v_managed
      FROM public.hosp_company_settings s
     WHERE v_email = ANY (s.manager_emails);
  ELSE
    v_managed := ARRAY[]::TEXT[];
  END IF;

  IF v_scope <> '' AND NOT (v_scope = ANY (v_managed)) THEN
    v_managed := array_append(v_managed, v_scope);
  END IF;

  RETURN v_managed;
END;
$$;

CREATE OR REPLACE FUNCTION app_rls.hosp_manageable_companies()
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_scope  TEXT;
  v_email  TEXT;
  v_result TEXT[];
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN ARRAY[]::TEXT[];
  END IF;

  IF app_rls.is_jwt_group_or_hr_admin() THEN
    RETURN ARRAY['*'];
  END IF;

  v_scope := UPPER(COALESCE(app_rls.resolve_jwt_company_scope(), ''));
  IF v_scope IN ('ALL', 'HOLDING', 'HQ') THEN
    RETURN ARRAY['*'];
  END IF;

  v_email := LOWER(TRIM(COALESCE((SELECT auth.jwt()) ->> 'email', '')));
  IF v_email = '' THEN
    RETURN ARRAY[]::TEXT[];
  END IF;

  SELECT COALESCE(array_agg(s.company_id), ARRAY[]::TEXT[])
    INTO v_result
    FROM public.hosp_company_settings s
   WHERE v_email = ANY (s.manager_emails);

  RETURN v_result;
END;
$$;

-- Verifies management rights for both JWT callers and Edge Worker `service_role` callers
CREATE OR REPLACE FUNCTION app_rls.hosp_actor_can_manage(
  p_company_id TEXT,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company         TEXT := UPPER(TRIM(COALESCE(p_company_id, '')));
  v_email           TEXT := LOWER(TRIM(COALESCE(p_actor_email, '')));
  v_scope           TEXT := UPPER(TRIM(COALESCE(p_actor_company, '')));
  v_allowed_company TEXT;
BEGIN
  IF v_company = '' THEN
    RETURN FALSE;
  END IF;

  -- Direct authenticated JWT path
  IF (SELECT auth.uid()) IS NOT NULL THEN
    RETURN ARRAY[v_company, '*'] && app_rls.hosp_manageable_companies();
  END IF;

  -- Edge Worker service_role path: must supply verified corporate email
  IF v_email = '' THEN
    RETURN FALSE;
  END IF;

  IF v_email IN (
    'a.salif.dev@kas.sa',
    'khalid@kas.sa',
    'hr@kas.sa',
    'hr.mgr@kas.sa',
    'nasser@kas.sa',
    'hani@kas.sa',
    'h.alsalim@kas.sa'
  ) THEN
    RETURN TRUE;
  END IF;

  IF v_scope IN ('ALL', 'HOLDING', 'HQ') THEN
    RETURN TRUE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'kas_allowed_emails'
  ) THEN
    SELECT UPPER(TRIM(company_id))
      INTO v_allowed_company
      FROM public.kas_allowed_emails
     WHERE LOWER(email) = v_email
       AND COALESCE(is_active, TRUE) = TRUE
       AND COALESCE(is_excluded, FALSE) = FALSE
     LIMIT 1;

    IF v_allowed_company IN ('ALL', 'HOLDING', 'HQ') THEN
      RETURN TRUE;
    END IF;
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public.hosp_company_settings s
     WHERE s.company_id = v_company
       AND v_email = ANY (s.manager_emails)
  );
END;
$$;

REVOKE ALL ON FUNCTION app_rls.hosp_viewable_companies() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_rls.hosp_viewable_companies() TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_rls.hosp_manageable_companies() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_rls.hosp_manageable_companies() TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_rls.hosp_actor_can_manage(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_rls.hosp_actor_can_manage(TEXT, TEXT, TEXT) TO service_role;

-- 3. Expose a SECURITY INVOKER wrapper in `public` for UI permission display (0 linter warnings)
CREATE OR REPLACE FUNCTION public.hosp_my_manageable_companies()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT app_rls.hosp_manageable_companies();
$$;

REVOKE ALL ON FUNCTION public.hosp_my_manageable_companies() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hosp_my_manageable_companies() TO authenticated, service_role;

-- 4. Re-point all `hosp_*` RLS policies & settings trigger to `app_rls.*`
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hosp_company_settings', 'hosp_locations', 'hosp_stations', 'hosp_categories',
    'hosp_menu_items', 'hosp_modifier_groups', 'hosp_modifiers', 'hosp_devices',
    'hosp_guest_sessions', 'hosp_orders', 'hosp_order_rounds', 'hosp_order_items',
    'hosp_order_item_modifiers', 'hosp_audit_log', 'hosp_monthly_postings'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (ARRAY[company_id, ''*''] && (SELECT app_rls.hosp_viewable_companies()))',
      t || '_select', t
    );
  END LOOP;

  FOREACH t IN ARRAY ARRAY[
    'hosp_locations', 'hosp_stations', 'hosp_categories', 'hosp_menu_items',
    'hosp_modifier_groups', 'hosp_modifiers'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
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

DROP POLICY IF EXISTS hosp_devices_insert ON public.hosp_devices;
DROP POLICY IF EXISTS hosp_devices_update ON public.hosp_devices;
DROP POLICY IF EXISTS hosp_devices_delete ON public.hosp_devices;
CREATE POLICY hosp_devices_insert ON public.hosp_devices FOR INSERT TO authenticated
  WITH CHECK (ARRAY[company_id, '*'] && (SELECT app_rls.hosp_manageable_companies()));
CREATE POLICY hosp_devices_update ON public.hosp_devices FOR UPDATE TO authenticated
  USING (ARRAY[company_id, '*'] && (SELECT app_rls.hosp_manageable_companies()) AND revoked_at IS NULL)
  WITH CHECK (ARRAY[company_id, '*'] && (SELECT app_rls.hosp_manageable_companies()));
CREATE POLICY hosp_devices_delete ON public.hosp_devices FOR DELETE TO authenticated
  USING (ARRAY[company_id, '*'] && (SELECT app_rls.hosp_manageable_companies()) AND paired_at IS NULL);

DROP POLICY IF EXISTS hosp_company_settings_insert ON public.hosp_company_settings;
DROP POLICY IF EXISTS hosp_company_settings_update ON public.hosp_company_settings;
CREATE POLICY hosp_company_settings_insert ON public.hosp_company_settings FOR INSERT TO authenticated
  WITH CHECK (ARRAY['*'] && (SELECT app_rls.hosp_manageable_companies()));
CREATE POLICY hosp_company_settings_update ON public.hosp_company_settings FOR UPDATE TO authenticated
  USING (ARRAY[company_id, '*'] && (SELECT app_rls.hosp_manageable_companies()))
  WITH CHECK (ARRAY[company_id, '*'] && (SELECT app_rls.hosp_manageable_companies()));

CREATE OR REPLACE FUNCTION public.hosp_guard_settings_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.channel_key IS DISTINCT FROM OLD.channel_key THEN
    RAISE EXCEPTION 'hosp: company_id and channel_key are immutable' USING ERRCODE = '42501';
  END IF;
  IF (NEW.manager_emails IS DISTINCT FROM OLD.manager_emails OR NEW.enabled IS DISTINCT FROM OLD.enabled
      OR NEW.max_devices IS DISTINCT FROM OLD.max_devices)
     AND (SELECT auth.uid()) IS NOT NULL
     AND NOT ('*' = ANY (app_rls.hosp_manageable_companies())) THEN
    RAISE EXCEPTION 'hosp: only group administrators can change managers, device limit, or enable the service'
      USING ERRCODE = '42501';
  END IF;
  NEW.manager_emails := ARRAY(SELECT DISTINCT LOWER(TRIM(e)) FROM unnest(NEW.manager_emails) e WHERE TRIM(e) <> '');
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.hosp_guard_settings_update() FROM PUBLIC, anon, authenticated;

-- Drop old `public` SECURITY DEFINER RLS helpers now that nothing references them
DROP FUNCTION IF EXISTS public.hosp_viewable_companies();
DROP FUNCTION IF EXISTS public.hosp_manageable_companies();
DROP FUNCTION IF EXISTS public.hosp_assert_can_manage(TEXT);

-- 5. Upgrade audit writer + admin RPCs to accept verified Edge actor context and restrict to `service_role`
DROP FUNCTION IF EXISTS public.hosp_write_audit(TEXT, TEXT, UUID, TEXT, TEXT, JSONB, UUID, UUID);
CREATE OR REPLACE FUNCTION public.hosp_write_audit(
  p_company_id TEXT,
  p_entity TEXT,
  p_entity_id UUID,
  p_action TEXT,
  p_reason TEXT DEFAULT NULL,
  p_details JSONB DEFAULT '{}'::jsonb,
  p_device_id UUID DEFAULT NULL,
  p_order_id UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.hosp_audit_log (
    company_id, entity, entity_id, order_id, action, reason, details,
    actor_device_id, actor_user_id, actor_email
  ) VALUES (
    p_company_id,
    p_entity,
    p_entity_id,
    p_order_id,
    p_action,
    p_reason,
    COALESCE(p_details, '{}'::jsonb),
    p_device_id,
    (SELECT auth.uid()),
    COALESCE(NULLIF(LOWER(TRIM(p_actor_email)), ''), NULLIF(LOWER((SELECT auth.jwt()) ->> 'email'), ''))
  );
END;
$$;
REVOKE ALL ON FUNCTION public.hosp_write_audit(TEXT, TEXT, UUID, TEXT, TEXT, JSONB, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.hosp_admin_issue_pairing_code(UUID);
CREATE OR REPLACE FUNCTION public.hosp_admin_issue_pairing_code(
  p_device_id UUID,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device   public.hosp_devices;
  v_settings public.hosp_company_settings;
  v_active   INT;
  v_alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes    BYTEA;
  v_code     TEXT := '';
  v_expires  TIMESTAMPTZ := now() + interval '10 minutes';
  i          INT;
BEGIN
  SELECT * INTO v_device FROM public.hosp_devices WHERE id = p_device_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: device not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT app_rls.hosp_actor_can_manage(v_device.company_id, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_device.company_id
      USING ERRCODE = '42501';
  END IF;
  IF v_device.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'hosp: device is revoked; create a new device instead' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
  IF NOT v_settings.enabled THEN
    RAISE EXCEPTION 'hosp: hospitality service is disabled for this company' USING ERRCODE = '22023';
  END IF;

  IF v_device.paired_at IS NULL THEN
    SELECT count(*) INTO v_active
      FROM public.hosp_devices
     WHERE company_id = v_device.company_id AND paired_at IS NOT NULL AND revoked_at IS NULL;
    IF v_active >= v_settings.max_devices THEN
      RAISE EXCEPTION 'hosp: device limit reached (% of %)', v_active, v_settings.max_devices
        USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.hosp_pairing_codes SET expires_at = now()
   WHERE device_id = v_device.id AND used_at IS NULL AND expires_at > now();

  v_bytes := extensions.gen_random_bytes(12);
  FOR i IN 0..11 LOOP
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
  END LOOP;

  INSERT INTO public.hosp_pairing_codes (device_id, code_hash, expires_at)
  VALUES (v_device.id, public.hosp_hash_secret(v_code), v_expires);

  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_devices', v_device.id, 'issue_pairing_code',
    NULL, '{}'::jsonb, NULL, NULL, p_actor_email
  );

  RETURN jsonb_build_object('code', v_code, 'expires_at', v_expires);
END;
$$;

DROP FUNCTION IF EXISTS public.hosp_admin_revoke_device(UUID, TEXT);
CREATE OR REPLACE FUNCTION public.hosp_admin_revoke_device(
  p_device_id UUID,
  p_reason TEXT DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device public.hosp_devices;
BEGIN
  SELECT * INTO v_device FROM public.hosp_devices WHERE id = p_device_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: device not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT app_rls.hosp_actor_can_manage(v_device.company_id, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_device.company_id
      USING ERRCODE = '42501';
  END IF;
  IF v_device.revoked_at IS NOT NULL THEN
    RETURN;
  END IF;

  DELETE FROM public.hosp_device_secrets WHERE device_id = v_device.id;
  UPDATE public.hosp_pairing_codes SET expires_at = now()
   WHERE device_id = v_device.id AND used_at IS NULL AND expires_at > now();

  PERFORM set_config('hosp.internal', 'on', TRUE);
  UPDATE public.hosp_devices
     SET revoked_at = now(), revoke_reason = LEFT(p_reason, 300)
   WHERE id = v_device.id;
  PERFORM set_config('hosp.internal', 'off', TRUE);

  PERFORM public.hosp_write_audit(
    v_device.company_id, 'hosp_devices', v_device.id, 'revoke',
    LEFT(p_reason, 300), '{}'::jsonb, NULL, NULL, p_actor_email
  );
END;
$$;

DROP FUNCTION IF EXISTS public.hosp_admin_archive_location(UUID);
CREATE OR REPLACE FUNCTION public.hosp_admin_archive_location(
  p_location_id UUID,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_location public.hosp_locations;
  v_open     INT;
  v_device   RECORD;
  v_revoked  INT := 0;
BEGIN
  SELECT * INTO v_location FROM public.hosp_locations WHERE id = p_location_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: location not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT app_rls.hosp_actor_can_manage(v_location.company_id, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_location.company_id
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_open
    FROM public.hosp_orders
   WHERE location_id = v_location.id
     AND status NOT IN ('delivered', 'cancelled');
  IF v_open > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'open_orders', v_open);
  END IF;

  FOR v_device IN
    SELECT id FROM public.hosp_devices WHERE location_id = v_location.id AND revoked_at IS NULL
  LOOP
    PERFORM public.hosp_admin_revoke_device(v_device.id, 'location archived', p_actor_email, p_actor_company);
    v_revoked := v_revoked + 1;
  END LOOP;

  UPDATE public.hosp_locations SET archived_at = now() WHERE id = v_location.id;
  RETURN jsonb_build_object('ok', TRUE, 'open_orders', 0, 'revoked_devices', v_revoked);
END;
$$;

DROP FUNCTION IF EXISTS public.hosp_admin_archive_station(UUID);
CREATE OR REPLACE FUNCTION public.hosp_admin_archive_station(
  p_station_id UUID,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_station public.hosp_stations;
  v_open    INT;
  v_items   INT;
  v_device  RECORD;
  v_revoked INT := 0;
BEGIN
  SELECT * INTO v_station FROM public.hosp_stations WHERE id = p_station_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: station not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT app_rls.hosp_actor_can_manage(v_station.company_id, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_station.company_id
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_open
    FROM public.hosp_order_items
   WHERE station_id = v_station.id AND status IN ('new', 'preparing');
  IF v_open > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'open_items', v_open);
  END IF;

  SELECT count(*) INTO v_items
    FROM public.hosp_menu_items
   WHERE station_id = v_station.id AND archived_at IS NULL;
  IF v_items > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'open_items', 0, 'active_menu_items', v_items);
  END IF;

  FOR v_device IN
    SELECT id FROM public.hosp_devices WHERE station_id = v_station.id AND revoked_at IS NULL
  LOOP
    PERFORM public.hosp_admin_revoke_device(v_device.id, 'station archived', p_actor_email, p_actor_company);
    v_revoked := v_revoked + 1;
  END LOOP;

  UPDATE public.hosp_stations SET archived_at = now() WHERE id = v_station.id;
  RETURN jsonb_build_object('ok', TRUE, 'revoked_devices', v_revoked);
END;
$$;

-- 6. Revoke `anon` and `authenticated` EXECUTE on ALL `public.hosp_*` SECURITY DEFINER RPCs
--    Only `service_role` (via Cloudflare Edge Workers) may execute them -> 0 Advisor 0028/0029 warnings.
REVOKE ALL ON FUNCTION public.hosp_pair_device(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_device_bootstrap(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_device_heartbeat(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_pair_device(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.hosp_device_bootstrap(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.hosp_device_heartbeat(TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.hosp_admin_issue_pairing_code(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_admin_revoke_device(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_admin_archive_location(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_admin_archive_station(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_admin_issue_pairing_code(UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.hosp_admin_revoke_device(UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.hosp_admin_archive_location(UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.hosp_admin_archive_station(UUID, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

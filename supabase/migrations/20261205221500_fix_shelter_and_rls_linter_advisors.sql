-- =============================================================================
-- Migration: 20261205221500_fix_shelter_and_rls_linter_advisors.sql
-- Purpose:
--   1. Fix `multiple_permissive_policies` & `anon` exposure on the 6 Shelter /
--      Ewaa tables (`shelter_workers`, `shelter_accommodation_cases`,
--      `shelter_transfer_cases`, `shelter_client_followups`,
--      `shelter_worker_movement_timeline`, `shelter_worker_first_sponsors`) by
--      removing duplicate `{erp_operational_access_policy, ewaa_unified_cross_portal_sync_policy}`
--      and replacing with a single `TO authenticated` company-scoped policy.
--   2. Harden `public.iam_tenants` (close the last remaining `anon`-readable
--      non-empty corporate table).
--   3. Eliminate `anon_security_definer_function_executable` (0028) &
--      `authenticated_security_definer_function_executable` (0029) Advisor
--      warnings by moving internal RLS helpers (`resolve_jwt_company_scope`,
--      `is_jwt_group_or_hr_admin`, `is_jwt_executive_interview_member`) out of
--      PostgREST-exposed `public` into a private `app_rls` schema, migrating all
--      referencing RLS policies atomically, and dropping the `public` copies.
-- =============================================================================

BEGIN;

-- 1. Create private non-API schema `app_rls`
CREATE SCHEMA IF NOT EXISTS app_rls;
REVOKE ALL ON SCHEMA app_rls FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA app_rls TO authenticated, service_role;

-- 2. Define internal RLS helper functions inside `app_rls` (NOT in `public` API)
CREATE OR REPLACE FUNCTION app_rls.resolve_jwt_company_scope()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_jwt JSONB;
  v_company TEXT;
  v_email TEXT;
  v_allowed_company TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  v_jwt := (SELECT auth.jwt());
  v_company := COALESCE(
    NULLIF(TRIM(v_jwt -> 'app_metadata' ->> 'company_id'), ''),
    NULLIF(TRIM(v_jwt -> 'user_metadata' ->> 'company_id'), ''),
    NULLIF(TRIM(v_jwt ->> 'company_id'), '')
  );

  IF v_company IS NOT NULL THEN
    RETURN UPPER(v_company);
  END IF;

  v_email := LOWER(TRIM(COALESCE(v_jwt ->> 'email', '')));
  IF v_email <> '' AND EXISTS (
    SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'kas_allowed_emails'
  ) THEN
    SELECT UPPER(TRIM(company_id))
      INTO v_allowed_company
      FROM public.kas_allowed_emails
     WHERE LOWER(email) = v_email
       AND COALESCE(is_active, TRUE) = TRUE
       AND COALESCE(is_excluded, FALSE) = FALSE
     LIMIT 1;

    IF v_allowed_company IS NOT NULL AND v_allowed_company <> '' THEN
      RETURN v_allowed_company;
    END IF;
  END IF;

  IF v_email ~ '\.(safir|saf)@kas\.sa$' THEN RETURN 'SAF'; END IF;
  IF v_email ~ '\.(yaqoot|yaq)@kas\.sa$' THEN RETURN 'YAQ'; END IF;
  IF v_email ~ '\.(topaz|top)@kas\.sa$' THEN RETURN 'TOP'; END IF;
  IF v_email ~ '\.(trade|imal|showroom|warehouses)@kas\.sa$' THEN RETURN 'KAS'; END IF;
  IF v_email ~ '\.(dar|ewaa)@kas\.sa$' THEN RETURN 'DAR'; END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION app_rls.is_jwt_group_or_hr_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_jwt JSONB;
  v_scope TEXT;
  v_role TEXT;
  v_email TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  v_jwt := (SELECT auth.jwt());
  v_scope := UPPER(COALESCE(app_rls.resolve_jwt_company_scope(), ''));
  v_role := TRIM(COALESCE(
    v_jwt -> 'app_metadata' ->> 'role',
    v_jwt -> 'user_metadata' ->> 'role',
    ''
  ));
  v_email := LOWER(TRIM(COALESCE(v_jwt ->> 'email', '')));

  IF v_email IN ('a.salif.dev@kas.sa', 'khalid@kas.sa', 'hr@kas.sa', 'hr.mgr@kas.sa', 'nasser@kas.sa', 'hani@kas.sa') THEN
    RETURN TRUE;
  END IF;

  IF v_scope IN ('ALL', 'HOLDING', 'HQ') THEN
    RETURN TRUE;
  END IF;

  IF v_role IN (
    'رئيس مجلس الإدارة',
    'المالك — رئيس مجلس الإدارة',
    'رئيس المجموعة',
    'مدير نظام',
    'مدير تنفيذي',
    'مطور النظام',
    'مدير الموارد البشرية',
    'مديرة الموارد البشرية'
  ) THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION app_rls.is_jwt_executive_interview_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) = ANY (
    ARRAY[
      'khalid@kas.sa',
      'n.alshetwi@kas.sa',
      'hani@kas.sa',
      'a.salif.dev@kas.sa',
      'khalid@kas-erp.com',
      'n.alshetwi@kas-erp.com',
      'hani@kas-erp.com',
      'a.salif.dev@kas-erp.com'
    ]
  );
$$;

REVOKE ALL ON FUNCTION app_rls.resolve_jwt_company_scope() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_rls.is_jwt_group_or_hr_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_rls.is_jwt_executive_interview_member() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_rls.resolve_jwt_company_scope() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_rls.is_jwt_group_or_hr_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_rls.is_jwt_executive_interview_member() TO authenticated, service_role;

-- 3. Consolidate & harden all 6 `shelter_*` tables (fix `multiple_permissive_policies` + `anon` access)
DO $$
DECLARE
  t TEXT;
  pol RECORD;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'shelter_workers',
    'shelter_accommodation_cases',
    'shelter_transfer_cases',
    'shelter_client_followups',
    'shelter_worker_movement_timeline',
    'shelter_worker_first_sponsors'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon;', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated, service_role;', t);
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);

      FOR pol IN
        SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, t);
      END LOOP;

      EXECUTE format($pol$
        CREATE POLICY hardened_authenticated_tenant_policy ON public.%I
        FOR ALL TO authenticated
        USING (
          (SELECT auth.uid()) IS NOT NULL
          AND (SELECT public.current_external_agency_id()) IS NULL
          AND (
            (SELECT app_rls.is_jwt_group_or_hr_admin())
            OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ', 'DAR')
            OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT app_rls.resolve_jwt_company_scope()), ''))
          )
        )
        WITH CHECK (
          (SELECT auth.uid()) IS NOT NULL
          AND (SELECT public.current_external_agency_id()) IS NULL
          AND (
            (SELECT app_rls.is_jwt_group_or_hr_admin())
            OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ', 'DAR')
            OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT app_rls.resolve_jwt_company_scope()), ''))
          )
        );
      $pol$, t);
    END IF;
  END LOOP;
END $$;

-- 4. Harden `public.iam_tenants` (close last non-empty `anon`-readable table)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'iam_tenants') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.iam_tenants FROM PUBLIC, anon;';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.iam_tenants TO authenticated, service_role;';
    EXECUTE 'ALTER TABLE public.iam_tenants ENABLE ROW LEVEL SECURITY;';
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'iam_tenants'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.iam_tenants;', pol.policyname);
    END LOOP;
    EXECUTE $pol$
      CREATE POLICY hardened_iam_tenants_authenticated ON public.iam_tenants
      FOR ALL TO authenticated
      USING ((SELECT auth.uid()) IS NOT NULL)
      WITH CHECK ((SELECT auth.uid()) IS NOT NULL);
    $pol$;
  END IF;
END $$;

-- 5. Migrate ALL remaining policies in `public` referencing `public.resolve_jwt_company_scope()`,
--    `public.is_jwt_group_or_hr_admin()`, or `public.is_jwt_executive_interview_member()` to `app_rls.*`
DO $$
DECLARE
  pol RECORD;
  v_roles_sql TEXT;
  v_using TEXT;
  v_check TEXT;
  v_stmt TEXT;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
      FROM pg_policies
     WHERE schemaname = 'public'
       AND (
         COALESCE(qual, '') ~ '(^|[^a-zA-Z0-9_.])(public\.)?(resolve_jwt_company_scope|is_jwt_group_or_hr_admin|is_jwt_executive_interview_member)\('
         OR COALESCE(with_check, '') ~ '(^|[^a-zA-Z0-9_.])(public\.)?(resolve_jwt_company_scope|is_jwt_group_or_hr_admin|is_jwt_executive_interview_member)\('
       )
  LOOP
    SELECT string_agg(
      CASE WHEN r = 'public' THEN 'PUBLIC' ELSE quote_ident(r) END,
      ', '
    ) INTO v_roles_sql
    FROM unnest(pol.roles) AS r;

    IF v_roles_sql IS NULL OR v_roles_sql = '' THEN
      v_roles_sql := 'authenticated';
    END IF;

    v_using := pol.qual;
    IF v_using IS NOT NULL THEN
      v_using := regexp_replace(v_using, '(^|[^a-zA-Z0-9_.])(public\.)?resolve_jwt_company_scope\(\)', '\1app_rls.resolve_jwt_company_scope()', 'g');
      v_using := regexp_replace(v_using, '(^|[^a-zA-Z0-9_.])(public\.)?is_jwt_group_or_hr_admin\(\)', '\1app_rls.is_jwt_group_or_hr_admin()', 'g');
      v_using := regexp_replace(v_using, '(^|[^a-zA-Z0-9_.])(public\.)?is_jwt_executive_interview_member\(\)', '\1app_rls.is_jwt_executive_interview_member()', 'g');
    END IF;

    v_check := pol.with_check;
    IF v_check IS NOT NULL THEN
      v_check := regexp_replace(v_check, '(^|[^a-zA-Z0-9_.])(public\.)?resolve_jwt_company_scope\(\)', '\1app_rls.resolve_jwt_company_scope()', 'g');
      v_check := regexp_replace(v_check, '(^|[^a-zA-Z0-9_.])(public\.)?is_jwt_group_or_hr_admin\(\)', '\1app_rls.is_jwt_group_or_hr_admin()', 'g');
      v_check := regexp_replace(v_check, '(^|[^a-zA-Z0-9_.])(public\.)?is_jwt_executive_interview_member\(\)', '\1app_rls.is_jwt_executive_interview_member()', 'g');
    END IF;

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, pol.tablename);

    v_stmt := format(
      'CREATE POLICY %I ON public.%I AS %s FOR %s TO %s',
      pol.policyname,
      pol.tablename,
      pol.permissive,
      pol.cmd,
      v_roles_sql
    );
    IF v_using IS NOT NULL THEN
      v_stmt := v_stmt || ' USING (' || v_using || ')';
    END IF;
    IF v_check IS NOT NULL THEN
      v_stmt := v_stmt || ' WITH CHECK (' || v_check || ')';
    END IF;
    v_stmt := v_stmt || ';';

    EXECUTE v_stmt;
  END LOOP;
END $$;

-- 6. Drop the now-unused `public.*` SECURITY DEFINER helper functions (zero cascading!)
DROP FUNCTION IF EXISTS public.is_jwt_executive_interview_member();
DROP FUNCTION IF EXISTS public.is_jwt_group_or_hr_admin();
DROP FUNCTION IF EXISTS public.resolve_jwt_company_scope();

COMMIT;

-- Reload PostgREST schema cache so `/rest/v1/rpc/...` drops the removed helpers immediately
SELECT pg_notify('pgrst', 'reload schema');

-- =============================================================================
-- Migration: 20261221170000_link_module_visibility_to_hospitality_rls.sql
-- Purpose  :
--   1. Link `public.module_visibility_settings` (`+grant:hospitality`,
--      `+grant:hospitality-admin`, `+grant:dept-1-executive`, and `PROFILE:`
--      overrides) directly to Hospitality RLS & Edge Admin authorization
--      (`app_rls.hosp_viewable_companies`, `app_rls.hosp_manageable_companies`,
--      and `app_rls.hosp_actor_can_manage`).
--      Previously, granting an employee (such as Malak in Topaz `TOP`) access
--      to `hospitality` via `ModuleVisibilityManager` unlocked the UI route
--      but left `hosp_my_manageable_companies()` empty (`[]`), locking her in
--      Read-Only mode ("عرض فقط - لست مسؤول ضيافة لهذه الشركة") and hiding the
--      remaining group companies.
--   2. Harden `public.module_visibility_settings` RLS policies so all
--      authenticated corporate staff can SELECT visibility rules while only
--      authorized visibility controllers / group admins can modify `EMP:`,
--      `DEPT:`, `PROFILE:`, or company visibility scopes (and employees may
--      save only their own `PERSONAL:` menu declutter list).
--   3. Keep all SECURITY DEFINER helpers strictly inside private non-API
--      schema `app_rls` so Supabase Security Advisors 0028 & 0029 report zero
--      warnings.
-- =============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS app_rls;
REVOKE ALL ON SCHEMA app_rls FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA app_rls TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 1. Ensure `public.module_visibility_settings` exists with full scope check
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.module_visibility_settings (
  scope       TEXT PRIMARY KEY,
  hidden_ids  TEXT[] NOT NULL DEFAULT '{}',
  updated_by  TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.module_visibility_settings
  DROP CONSTRAINT IF EXISTS module_visibility_settings_scope_check;

ALTER TABLE public.module_visibility_settings
  ADD CONSTRAINT module_visibility_settings_scope_check
  CHECK (
    length(btrim(scope)) BETWEEN 2 AND 180
    AND (
      UPPER(btrim(scope)) IN (
        'ALL', 'HOLDING', 'HQ', 'SAF', 'YAQ', 'TOP', 'KAS', 'DAR',
        'SHELTER', 'EWAA', 'HOSPITALITY', 'EXTERNAL_AGENCIES'
      )
      OR btrim(scope) ~* '^(DEPT|EMP|PROFILE|PERSONAL|ROLE):[a-z0-9_.@+-]+$'
    )
  );

ALTER TABLE public.module_visibility_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.module_visibility_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.module_visibility_settings TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Private `app_rls` helper: who can write organization/employee permissions
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_rls.can_manage_module_visibility()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email TEXT;
  v_dept  TEXT;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN FALSE;
  END IF;

  IF app_rls.is_jwt_group_or_hr_admin() THEN
    RETURN TRUE;
  END IF;

  v_email := LOWER(TRIM(COALESCE((SELECT auth.jwt()) ->> 'email', '')));
  IF v_email IN (
    'a.salif.dev@kas.sa',
    'khalid@kas.sa',
    'hani@kas.sa',
    'h.alsalim@kas.sa',
    'n.alshetwi@kas.sa',
    'nasser@kas.sa',
    'hr@kas.sa',
    'hr.mgr@kas.sa'
  ) THEN
    RETURN TRUE;
  END IF;

  v_dept := LOWER(TRIM(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')));
  IF v_dept = 'executive' THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION app_rls.can_manage_module_visibility() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_rls.can_manage_module_visibility() TO authenticated, service_role;

-- Replace any legacy/permissive policies on `public.module_visibility_settings`
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'module_visibility_settings'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.module_visibility_settings;', pol.policyname);
  END LOOP;
END;
$$;

CREATE POLICY module_visibility_select_authenticated
  ON public.module_visibility_settings
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL);

CREATE POLICY module_visibility_insert_authorized
  ON public.module_visibility_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT app_rls.can_manage_module_visibility())
    OR (
      (SELECT auth.uid()) IS NOT NULL
      AND UPPER(LEFT(btrim(scope), 9)) = 'PERSONAL:'
      AND LOWER(SUBSTRING(btrim(scope) FROM 10)) IN (
        LOWER((SELECT auth.uid())::text),
        LOWER(COALESCE((SELECT auth.jwt()) ->> 'email', ''))
      )
    )
  );

CREATE POLICY module_visibility_update_authorized
  ON public.module_visibility_settings
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT app_rls.can_manage_module_visibility())
    OR (
      (SELECT auth.uid()) IS NOT NULL
      AND UPPER(LEFT(btrim(scope), 9)) = 'PERSONAL:'
      AND LOWER(SUBSTRING(btrim(scope) FROM 10)) IN (
        LOWER((SELECT auth.uid())::text),
        LOWER(COALESCE((SELECT auth.jwt()) ->> 'email', ''))
      )
    )
  )
  WITH CHECK (
    (SELECT app_rls.can_manage_module_visibility())
    OR (
      (SELECT auth.uid()) IS NOT NULL
      AND UPPER(LEFT(btrim(scope), 9)) = 'PERSONAL:'
      AND LOWER(SUBSTRING(btrim(scope) FROM 10)) IN (
        LOWER((SELECT auth.uid())::text),
        LOWER(COALESCE((SELECT auth.jwt()) ->> 'email', ''))
      )
    )
  );

CREATE POLICY module_visibility_delete_authorized
  ON public.module_visibility_settings
  FOR DELETE
  TO authenticated
  USING ((SELECT app_rls.can_manage_module_visibility()));

-- -----------------------------------------------------------------------------
-- 3. Private `app_rls` helper: resolve Hospitality grant from module visibility
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_rls.hosp_has_visibility_grant(
  p_email TEXT DEFAULT NULL,
  p_department TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email       TEXT := LOWER(TRIM(COALESCE(NULLIF(p_email, ''), (SELECT auth.jwt()) ->> 'email', '')));
  v_dept        TEXT := LOWER(TRIM(COALESCE(NULLIF(p_department, ''), (SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')));
  v_emp_tokens  TEXT[];
  v_prof_tokens TEXT[];
  v_dept_tokens TEXT[];
  v_tok         TEXT;
BEGIN
  IF v_email = '' AND v_dept = '' THEN
    RETURN FALSE;
  END IF;

  -- 1. Check employee-level rule `EMP:<email>`
  IF v_email <> '' THEN
    SELECT m.hidden_ids
      INTO v_emp_tokens
      FROM public.module_visibility_settings m
     WHERE LOWER(btrim(m.scope)) = 'emp:' || v_email
     LIMIT 1;

    IF v_emp_tokens IS NOT NULL THEN
      -- Explicit employee hide takes precedence
      IF 'hospitality' = ANY (v_emp_tokens)
         OR 'hospitality-admin' = ANY (v_emp_tokens) THEN
        RETURN FALSE;
      END IF;

      IF '+grant:hospitality' = ANY (v_emp_tokens)
         OR '+grant:hospitality-admin' = ANY (v_emp_tokens)
         OR '+grant:dept-1-executive' = ANY (v_emp_tokens) THEN
        RETURN TRUE;
      END IF;

      IF 'dept-1-executive' = ANY (v_emp_tokens) THEN
        RETURN FALSE;
      END IF;
    END IF;

    -- 2. Check synced profile override `PROFILE:<email>` (e.g. promoted to executive or ALL company scope)
    SELECT m.hidden_ids
      INTO v_prof_tokens
      FROM public.module_visibility_settings m
     WHERE LOWER(btrim(m.scope)) = 'profile:' || v_email
     LIMIT 1;

    IF v_prof_tokens IS NOT NULL THEN
      FOREACH v_tok IN ARRAY v_prof_tokens LOOP
        IF LOWER(v_tok) IN ('+profile:dept:executive', '+profile:company:all', '+profile:company:holding', '+profile:company:hq') THEN
          RETURN TRUE;
        ELSIF LOWER(v_tok) LIKE '+profile:dept:%' THEN
          v_dept := LOWER(SUBSTRING(v_tok FROM 15));
        END IF;
      END LOOP;
    END IF;

    -- Enrich department from `kas_allowed_emails` if not present in JWT/profile override
    IF v_dept = '' AND EXISTS (
      SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'kas_allowed_emails'
    ) THEN
      SELECT LOWER(TRIM(COALESCE(department_id, '')))
        INTO v_dept
        FROM public.kas_allowed_emails
       WHERE LOWER(email) = v_email
         AND COALESCE(is_active, TRUE) = TRUE
         AND COALESCE(is_excluded, FALSE) = FALSE
       LIMIT 1;
    END IF;
  END IF;

  -- 3. Check department-level rule `DEPT:<department_id>`
  IF v_dept = 'executive' THEN
    RETURN TRUE;
  END IF;

  IF v_dept <> '' THEN
    SELECT m.hidden_ids
      INTO v_dept_tokens
      FROM public.module_visibility_settings m
     WHERE LOWER(btrim(m.scope)) = 'dept:' || v_dept
     LIMIT 1;

    IF v_dept_tokens IS NOT NULL THEN
      IF 'hospitality' = ANY (v_dept_tokens)
         OR 'hospitality-admin' = ANY (v_dept_tokens) THEN
        RETURN FALSE;
      END IF;

      IF '+grant:hospitality' = ANY (v_dept_tokens)
         OR '+grant:hospitality-admin' = ANY (v_dept_tokens)
         OR '+grant:dept-1-executive' = ANY (v_dept_tokens) THEN
        RETURN TRUE;
      END IF;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION app_rls.hosp_has_visibility_grant(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_rls.hosp_has_visibility_grant(TEXT, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Upgrade Hospitality RLS & Edge Admin helpers to honor visibility grants
-- -----------------------------------------------------------------------------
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
  IF app_rls.hosp_has_visibility_grant(v_email, NULL) THEN
    RETURN ARRAY['*'];
  END IF;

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
  IF app_rls.hosp_has_visibility_grant(v_email, NULL) THEN
    RETURN ARRAY['*'];
  END IF;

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
    'n.alshetwi@kas.sa',
    'nasser@kas.sa',
    'hani@kas.sa',
    'h.alsalim@kas.sa'
  ) THEN
    RETURN TRUE;
  END IF;

  IF v_scope IN ('ALL', 'HOLDING', 'HQ') THEN
    RETURN TRUE;
  END IF;

  IF app_rls.hosp_has_visibility_grant(v_email, NULL) THEN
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

NOTIFY pgrst, 'reload schema';

COMMIT;

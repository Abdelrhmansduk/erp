-- =============================================================================
-- Migration: 20261206163500_deploy_housing_harden_remaining_rls_and_cleanup.sql
-- Purpose:
--   1. Create missing Employee Housing Management (`hr_housing_*`) tables and
--      covering indexes on live database with hardened `TO authenticated` RLS
--      via private `app_rls.*` helpers, plus Realtime publication membership.
--   2. Eliminate deprecated `erp_operational_access_policy` (`auth.role()`)
--      across all remaining legacy `public` tables (`137` tables) and remove
--      anonymous bypass on `crm_group_websites`.
--   3. Revoke all `anon` table privileges on all non-public ERP tables while
--      preserving only `hr_career_job_postings` (SELECT) and
--      `hr_career_applications` (INSERT) for the public Career Portal.
--   4. Drop the 4 redundant non-constraint duplicate indexes identified by
--      Postgres index inspection (`kas_tenders`, `kas_invoices`,
--      `iam_memberships`, `external_agencies_master`).
--   5. Reload PostgREST schema cache (`NOTIFY pgrst, 'reload schema'`).
-- =============================================================================

BEGIN;

-- 1. Employee Housing Management tables (if missing on remote)
CREATE TABLE IF NOT EXISTS public.hr_housing_properties (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  property_code TEXT NOT NULL DEFAULT '',
  name_ar TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT 'الرياض',
  district TEXT DEFAULT '',
  branch_name TEXT DEFAULT 'المقر الرئيسي - الرياض',
  ownership_type TEXT NOT NULL DEFAULT 'LEASED',
  ejar_contract_no TEXT DEFAULT '',
  landlord_name TEXT DEFAULT '',
  landlord_phone TEXT DEFAULT '',
  lease_start_date DATE,
  lease_end_date DATE,
  annual_rent NUMERIC(14,2) NOT NULL DEFAULT 0,
  payment_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
  cost_center_code TEXT DEFAULT 'CC-HR-HOUSING',
  electricity_meter TEXT DEFAULT '',
  water_meter TEXT DEFAULT '',
  total_capacity INTEGER NOT NULL DEFAULT 0,
  is_same_building_as_office BOOLEAN NOT NULL DEFAULT false,
  accounting_mode TEXT NOT NULL DEFAULT 'PREPAID_RENT',
  status TEXT NOT NULL DEFAULT 'نشط',
  notes TEXT DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hr_housing_rooms (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  property_id TEXT NOT NULL REFERENCES public.hr_housing_properties(id) ON DELETE CASCADE,
  unit_code TEXT NOT NULL DEFAULT '',
  floor_label TEXT DEFAULT 'الدور الأول',
  room_number TEXT NOT NULL DEFAULT '',
  room_type TEXT NOT NULL DEFAULT 'مزدوجة',
  gender_scope TEXT NOT NULL DEFAULT 'موظفين',
  bed_capacity INTEGER NOT NULL DEFAULT 2,
  occupied_beds INTEGER NOT NULL DEFAULT 0,
  monthly_cost_per_bed NUMERIC(12,2) NOT NULL DEFAULT 0,
  amenities JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'متاحة',
  notes TEXT DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hr_housing_assignments (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  property_id TEXT NOT NULL REFERENCES public.hr_housing_properties(id) ON DELETE CASCADE,
  room_id TEXT NOT NULL REFERENCES public.hr_housing_rooms(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL DEFAULT '',
  employee_code TEXT DEFAULT '',
  employee_name TEXT NOT NULL DEFAULT '',
  employee_email TEXT DEFAULT '',
  department TEXT DEFAULT '',
  bed_label TEXT DEFAULT '',
  check_in_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_check_out_date DATE,
  actual_check_out_date DATE,
  allowance_mode TEXT NOT NULL DEFAULT 'REPLACE_ALLOWANCE',
  monthly_deduction_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  original_housing_allowance_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  key_card_no TEXT DEFAULT '',
  handover_condition TEXT DEFAULT 'سليم وجاهز للسكن',
  clearance_status TEXT NOT NULL DEFAULT 'قيد الإقامة',
  status TEXT NOT NULL DEFAULT 'نشط',
  notes TEXT DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hr_housing_maintenance_tickets (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  property_id TEXT NOT NULL REFERENCES public.hr_housing_properties(id) ON DELETE CASCADE,
  room_id TEXT,
  ticket_no TEXT NOT NULL DEFAULT '',
  reported_by_employee_id TEXT DEFAULT '',
  reported_by_name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'تكييف وتبريد',
  priority TEXT NOT NULL DEFAULT 'متوسطة',
  title_ar TEXT NOT NULL DEFAULT '',
  description_ar TEXT DEFAULT '',
  assigned_vendor TEXT DEFAULT '',
  estimated_cost_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  actual_cost_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'جديد',
  resolved_at TIMESTAMPTZ,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hr_housing_utility_and_safety_logs (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  property_id TEXT NOT NULL REFERENCES public.hr_housing_properties(id) ON DELETE CASCADE,
  record_type TEXT NOT NULL DEFAULT 'UTILITY_BILL',
  reference_no TEXT DEFAULT '',
  billing_month TEXT DEFAULT '',
  amount_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  inspector_or_host TEXT DEFAULT '',
  result_status TEXT NOT NULL DEFAULT 'معتمد',
  due_date DATE,
  notes TEXT DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_housing_properties_company_created
  ON public.hr_housing_properties (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hr_housing_rooms_property
  ON public.hr_housing_rooms (company_id, property_id);
CREATE INDEX IF NOT EXISTS idx_hr_housing_assignments_emp_status
  ON public.hr_housing_assignments (company_id, employee_id, status);
CREATE INDEX IF NOT EXISTS idx_hr_housing_assignments_room
  ON public.hr_housing_assignments (property_id, room_id);
CREATE INDEX IF NOT EXISTS idx_hr_housing_maintenance_property_status
  ON public.hr_housing_maintenance_tickets (company_id, property_id, status);
CREATE INDEX IF NOT EXISTS idx_hr_housing_logs_property_type
  ON public.hr_housing_utility_and_safety_logs (company_id, property_id, record_type);

DO $housing_rls$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'hr_housing_properties',
      'hr_housing_rooms',
      'hr_housing_assignments',
      'hr_housing_maintenance_tickets',
      'hr_housing_utility_and_safety_logs'
    ])
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated, service_role;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS hardened_authenticated_tenant_policy ON public.%I;', tbl);
    EXECUTE format($pol$
      CREATE POLICY hardened_authenticated_tenant_policy
        ON public.%I
        FOR ALL
        TO authenticated
        USING (
          (SELECT auth.uid()) IS NOT NULL
          AND (SELECT public.current_external_agency_id()) IS NULL
          AND (
            (SELECT app_rls.is_jwt_group_or_hr_admin())
            OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
            OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER(COALESCE((SELECT app_rls.resolve_jwt_company_scope()), ''))
          )
        )
        WITH CHECK (
          (SELECT auth.uid()) IS NOT NULL
          AND (SELECT public.current_external_agency_id()) IS NULL
          AND (
            (SELECT app_rls.is_jwt_group_or_hr_admin())
            OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
            OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER(COALESCE((SELECT app_rls.resolve_jwt_company_scope()), ''))
          )
        )
    $pol$, tbl);

    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
         SELECT 1 FROM pg_publication_tables
         WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
       )
    THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', tbl);
    END IF;
  END LOOP;
END
$housing_rls$;

-- 2. Harden all remaining legacy `erp_operational_access_policy` tables + `crm_group_websites`
DO $harden_legacy$
DECLARE
  rec RECORD;
  pol RECORD;
  col_type TEXT;
BEGIN
  FOR rec IN
    SELECT DISTINCT tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        policyname = 'erp_operational_access_policy'
        OR tablename = 'crm_group_websites'
      )
    ORDER BY tablename
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', rec.tablename);
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = rec.tablename
        AND policyname IN ('erp_operational_access_policy', 'optimal_tenant_isolation_policy', 'hardened_authenticated_tenant_policy', 'hardened_authenticated_access_policy')
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, rec.tablename);
    END LOOP;

    SELECT c.data_type
    INTO col_type
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = rec.tablename
      AND c.column_name = 'company_id';

    IF col_type = 'uuid' THEN
      EXECUTE format($pol$
        CREATE POLICY hardened_authenticated_tenant_policy
          ON public.%I
          FOR ALL
          TO authenticated
          USING (
            (SELECT auth.uid()) IS NOT NULL
            AND (SELECT public.current_external_agency_id()) IS NULL
            AND (
              (SELECT app_rls.is_jwt_group_or_hr_admin())
              OR company_id IS NULL
              OR EXISTS (
                SELECT 1 FROM public.iam_companies ic
                WHERE ic.id = company_id
                  AND UPPER(ic.code) = UPPER(COALESCE((SELECT app_rls.resolve_jwt_company_scope()), ''))
              )
            )
          )
          WITH CHECK (
            (SELECT auth.uid()) IS NOT NULL
            AND (SELECT public.current_external_agency_id()) IS NULL
            AND (
              (SELECT app_rls.is_jwt_group_or_hr_admin())
              OR company_id IS NULL
              OR EXISTS (
                SELECT 1 FROM public.iam_companies ic
                WHERE ic.id = company_id
                  AND UPPER(ic.code) = UPPER(COALESCE((SELECT app_rls.resolve_jwt_company_scope()), ''))
              )
            )
          )
      $pol$, rec.tablename);
    ELSIF col_type IS NOT NULL THEN
      EXECUTE format($pol$
        CREATE POLICY hardened_authenticated_tenant_policy
          ON public.%I
          FOR ALL
          TO authenticated
          USING (
            (SELECT auth.uid()) IS NOT NULL
            AND (SELECT public.current_external_agency_id()) IS NULL
            AND (
              (SELECT app_rls.is_jwt_group_or_hr_admin())
              OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
              OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER(COALESCE((SELECT app_rls.resolve_jwt_company_scope()), ''))
            )
          )
          WITH CHECK (
            (SELECT auth.uid()) IS NOT NULL
            AND (SELECT public.current_external_agency_id()) IS NULL
            AND (
              (SELECT app_rls.is_jwt_group_or_hr_admin())
              OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
              OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER(COALESCE((SELECT app_rls.resolve_jwt_company_scope()), ''))
            )
          )
      $pol$, rec.tablename);
    ELSE
      EXECUTE format($pol$
        CREATE POLICY hardened_authenticated_access_policy
          ON public.%I
          FOR ALL
          TO authenticated
          USING (
            (SELECT auth.uid()) IS NOT NULL
            AND (SELECT public.current_external_agency_id()) IS NULL
          )
          WITH CHECK (
            (SELECT auth.uid()) IS NOT NULL
            AND (SELECT public.current_external_agency_id()) IS NULL
          )
      $pol$, rec.tablename);
    END IF;
  END LOOP;
END
$harden_legacy$;

-- 3. Revoke all `anon` table privileges on non-public ERP tables (keep only Career Portal SELECT/INSERT)
DO $revoke_anon$
DECLARE
  t RECORD;
BEGIN
  FOR t IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT IN ('hr_career_job_postings', 'hr_career_applications')
    ORDER BY tablename
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon;', t.tablename);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated, service_role;', t.tablename);
  END LOOP;

  IF to_regclass('public.hr_career_job_postings') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.hr_career_job_postings FROM PUBLIC, anon;
    GRANT SELECT ON TABLE public.hr_career_job_postings TO anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hr_career_job_postings TO authenticated, service_role;
  END IF;

  IF to_regclass('public.hr_career_applications') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.hr_career_applications FROM PUBLIC, anon;
    GRANT INSERT ON TABLE public.hr_career_applications TO anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hr_career_applications TO authenticated, service_role;
  END IF;
END
$revoke_anon$;

-- 4. Drop the 4 redundant non-constraint duplicate indexes (constraint UNIQUE indexes remain intact)
DROP INDEX IF EXISTS public.idx_kas_tenders_ref;
DROP INDEX IF EXISTS public.idx_kas_invoices_num;
DROP INDEX IF EXISTS public.idx_iam_memberships_user_company;
DROP INDEX IF EXISTS public.idx_ext_agencies_canonical;

COMMIT;

NOTIFY pgrst, 'reload schema';

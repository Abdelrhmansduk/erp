-- ============================================================================
-- KAS Enterprise ERP — Employee Housing & Staff Accommodation Management
-- Migration: 20261205203000_create_employee_housing_management.sql
-- Strictly isolated from Ewaa/Dar Al-Rowad domestic worker shelter (`dept-8-shelter`).
-- ============================================================================

-- 1. Housing Properties & Leases (`hr_housing_properties`)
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

-- 2. Housing Units, Rooms & Beds (`hr_housing_rooms`)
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

-- 3. Staff Housing Assignments & Check-In/Out (`hr_housing_assignments`)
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

-- 4. Housing Maintenance & Housekeeping Tickets (`hr_housing_maintenance_tickets`)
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

-- 5. Housing Utility Bills, Safety Inspections, Visitor Permits & Rules (`hr_housing_utility_and_safety_logs`)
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

-- Indexes for fast tenant-scoped queries & FK lookups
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

-- Enable RLS + apply hardened authenticated InitPlan tenant isolation policy
-- Automatically uses `app_rls.*` helpers (post-20261205221500) or creates `app_rls.*`
-- / falls back cleanly so the migration succeeds regardless of migration order.
DO $mig$
DECLARE
  tbl TEXT;
  v_admin_fn TEXT;
  v_scope_fn TEXT;
  v_agency_guard TEXT := '';
  v_expr TEXT;
BEGIN
  IF to_regprocedure('app_rls.is_jwt_group_or_hr_admin()') IS NOT NULL
     AND to_regprocedure('app_rls.resolve_jwt_company_scope()') IS NOT NULL THEN
    v_admin_fn := 'app_rls.is_jwt_group_or_hr_admin()';
    v_scope_fn := 'app_rls.resolve_jwt_company_scope()';
  ELSIF to_regprocedure('public.is_jwt_group_or_hr_admin()') IS NOT NULL
        AND to_regprocedure('public.resolve_jwt_company_scope()') IS NOT NULL THEN
    v_admin_fn := 'public.is_jwt_group_or_hr_admin()';
    v_scope_fn := 'public.resolve_jwt_company_scope()';
  ELSE
    EXECUTE 'CREATE SCHEMA IF NOT EXISTS app_rls';
    EXECUTE 'REVOKE ALL ON SCHEMA app_rls FROM PUBLIC, anon';
    EXECUTE 'GRANT USAGE ON SCHEMA app_rls TO authenticated, service_role';

    EXECUTE $ddl$
      CREATE OR REPLACE FUNCTION app_rls.resolve_jwt_company_scope()
      RETURNS TEXT
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = ''
      AS $fn$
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
        RETURN NULL;
      END;
      $fn$;
    $ddl$;

    EXECUTE $ddl$
      CREATE OR REPLACE FUNCTION app_rls.is_jwt_group_or_hr_admin()
      RETURNS BOOLEAN
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = ''
      AS $fn$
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
      $fn$;
    $ddl$;

    EXECUTE 'REVOKE ALL ON FUNCTION app_rls.resolve_jwt_company_scope() FROM PUBLIC, anon';
    EXECUTE 'REVOKE ALL ON FUNCTION app_rls.is_jwt_group_or_hr_admin() FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION app_rls.resolve_jwt_company_scope() TO authenticated, service_role';
    EXECUTE 'GRANT EXECUTE ON FUNCTION app_rls.is_jwt_group_or_hr_admin() TO authenticated, service_role';

    v_admin_fn := 'app_rls.is_jwt_group_or_hr_admin()';
    v_scope_fn := 'app_rls.resolve_jwt_company_scope()';
  END IF;

  IF to_regprocedure('public.current_external_agency_id()') IS NOT NULL THEN
    v_agency_guard := ' AND (SELECT public.current_external_agency_id()) IS NULL';
  END IF;

  v_expr := format(
    '(SELECT auth.uid()) IS NOT NULL%s AND ((SELECT %s) OR UPPER(COALESCE(company_id::text, '''')) IN (''ALL'', ''HOLDING'', ''HQ'') OR UPPER(COALESCE(company_id::text, ''SAF'')) = UPPER(COALESCE((SELECT %s), '''')))',
    v_agency_guard,
    v_admin_fn,
    v_scope_fn
  );

  FOR tbl IN
    SELECT unnest(ARRAY[
      'hr_housing_properties',
      'hr_housing_rooms',
      'hr_housing_assignments',
      'hr_housing_maintenance_tickets',
      'hr_housing_utility_and_safety_logs'
    ])
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated, service_role;', tbl);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS hardened_authenticated_tenant_policy ON public.%I;', tbl);
    EXECUTE format(
      'CREATE POLICY hardened_authenticated_tenant_policy ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s);',
      tbl,
      v_expr,
      v_expr
    );
  END LOOP;

  PERFORM pg_notify('pgrst', 'reload schema');
END
$mig$;

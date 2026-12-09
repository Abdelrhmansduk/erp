-- ============================================================================
-- Migration: 20261203110000_universal_cross_device_sync_and_hr_complete.sql
-- Purpose:
--   1. Create missing HR Interview Archive Bank (`hr_interview_archive_bank`),
--      HR Interview Trash Bin (`hr_interview_trash_bin`), Probation Evaluations
--      (`hr_probation_evaluations`), Employee Executed Ops (`employee_executed_ops`),
--      and Tenant-Scoped Cloud KV Store (`erp_cloud_kv_store`) for cross-device /
--      cross-browser synchronization (Desktop <-> Mobile <-> Multi-Browser).
--   2. Extend `public.employees` with all frontend HR fields (`phone`, `email`,
--      `notes`, `custom_fields`, `bank_name`, `medical_insurance_class`,
--      `iqama_expiry`, `role`, `allowances`, `is_new_gosi_subscriber`, `payload`,
--      `updated_at`), widen legacy VARCHAR columns to TEXT, scope unique
--      `employee_code` per `(company_id, employee_code)`, and refresh the
--      `security_invoker` view `public.hr_employees`.
--   3. Convert `payroll_runs.id`, `branch_communications.id`, and
--      `branch_departments.id` from UUID to TEXT so frontend string IDs
--      (`PR-2026-...`, etc.) persist without 22P02 UUID errors.
--   4. Add `payload JSONB NOT NULL DEFAULT '{}'::jsonb` across all operational
--      tables in `public` so extended/camelCase UI fields round-trip losslessly
--      across devices without PostgREST PGRST204 errors.
--   5. Provide deterministic `@kas.sa` JWT tenant-resolution functions with
--      scalar InitPlan `(SELECT ...)` optimization and align RLS policies.
-- ============================================================================

-- ============================================================================
-- PART 1: DETERMINISTIC JWT TENANT & ROLE RESOLUTION HELPERS (SECURITY INVOKER)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.resolve_jwt_company_scope()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(TRIM((SELECT auth.jwt() -> 'app_metadata' ->> 'company_id')), ''),
    CASE
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) IN (
        'khalid@kas.sa',
        'hr@kas.sa',
        'a.alanazi@kas.sa',
        'h.alsalim@kas.sa',
        'hani@kas.sa',
        'n.alshetwi@kas.sa',
        'm.alqahtani@kas.sa',
        'm.alshammari@kas.sa',
        'a.salif.dev@kas.sa'
      ) THEN 'all'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.dev@kas.sa' THEN 'all'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.marketing@kas.sa' THEN 'all'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.followup@kas.sa' THEN 'all'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%hr%@kas.sa' THEN 'all'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.trade@kas.sa' THEN 'KAS'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.showroom@kas.sa' THEN 'KAS'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.imal@kas.sa' THEN 'KAS'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.yaqoot@kas.sa' THEN 'YAQ'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.topaz@kas.sa' THEN 'TOP'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.housing@kas.sa' THEN 'DAR'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.daralrowad@kas.sa' THEN 'DAR'
      WHEN LOWER(COALESCE((SELECT auth.jwt() ->> 'email'), '')) LIKE '%.driver@kas.sa' THEN 'DAR'
      ELSE 'SAF'
    END
  );
$$;

CREATE OR REPLACE FUNCTION public.is_jwt_group_or_hr_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT (
    (SELECT public.resolve_jwt_company_scope()) IN ('all', 'ALL', 'HOLDING')
    OR COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '') IN (
      'رئيس مجلس الإدارة',
      'المالك — رئيس مجلس الإدارة',
      'رئيس المجموعة',
      'مدير نظام',
      'مدير تنفيذي',
      'مطور النظام',
      'مدير الموارد البشرية',
      'مديرة الموارد البشرية'
    )
  );
$$;

-- ============================================================================
-- PART 2: CREATE MISSING HR & CLOUD KV SYNC TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.hr_interview_archive_bank (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  title TEXT NOT NULL DEFAULT '',
  source_batch_id TEXT,
  file_name TEXT NOT NULL DEFAULT '',
  interview_date TEXT NOT NULL DEFAULT '',
  stages_count INTEGER NOT NULL DEFAULT 1,
  total_candidates_count INTEGER NOT NULL DEFAULT 0,
  qualified_count INTEGER NOT NULL DEFAULT 0,
  waitlist_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  pending_count INTEGER NOT NULL DEFAULT 0,
  evaluated_count INTEGER NOT NULL DEFAULT 0,
  cv_attached_count INTEGER NOT NULL DEFAULT 0,
  closing_notes TEXT NOT NULL DEFAULT '',
  stages JSONB NOT NULL DEFAULT '[]'::jsonb,
  banked_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_interview_archive_bank_company_created
  ON public.hr_interview_archive_bank (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.hr_interview_trash_bin (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  kind TEXT NOT NULL DEFAULT 'single_candidate',
  title_ar TEXT NOT NULL DEFAULT '',
  subtitle_ar TEXT NOT NULL DEFAULT '',
  deleted_count INTEGER NOT NULL DEFAULT 1,
  source_batch_id TEXT,
  source_batch_title TEXT,
  source_stage_id TEXT,
  source_stage_name_ar TEXT,
  candidates_payload JSONB,
  stage_payload JSONB,
  batch_payload JSONB,
  bank_entry_payload JSONB,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_interview_trash_bin_company_created
  ON public.hr_interview_trash_bin (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.hr_probation_evaluations (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  employee_id TEXT NOT NULL DEFAULT '',
  employee_name TEXT NOT NULL DEFAULT '',
  department TEXT DEFAULT '',
  evaluation_date TEXT,
  overall_score NUMERIC(6,2) DEFAULT 0,
  recommendation TEXT DEFAULT 'تثبيت على رأس العمل',
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'معتمد',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_probation_evaluations_company_created
  ON public.hr_probation_evaluations (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.employee_executed_ops (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  employee_email TEXT,
  employee_name TEXT,
  operation_type TEXT,
  module_name TEXT,
  summary TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_employee_executed_ops_company_created
  ON public.employee_executed_ops (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.erp_cloud_kv_store (
  company_id TEXT NOT NULL DEFAULT 'SAF',
  key TEXT NOT NULL,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  byte_size INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, key)
);

CREATE INDEX IF NOT EXISTS idx_erp_cloud_kv_store_updated
  ON public.erp_cloud_kv_store (company_id, updated_at DESC);

-- ============================================================================
-- PART 3: EXTEND `public.employees` & REFRESH `public.hr_employees` VIEW
-- ============================================================================

DROP VIEW IF EXISTS public.hr_employees;

ALTER TABLE public.employees
  ALTER COLUMN company_id TYPE TEXT,
  ALTER COLUMN employee_code TYPE TEXT,
  ALTER COLUMN name TYPE TEXT,
  ALTER COLUMN national_id TYPE TEXT,
  ALTER COLUMN job_title TYPE TEXT,
  ALTER COLUMN department TYPE TEXT,
  ALTER COLUMN branch TYPE TEXT,
  ALTER COLUMN status TYPE TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS bank_name TEXT,
  ADD COLUMN IF NOT EXISTS medical_insurance_class TEXT,
  ADD COLUMN IF NOT EXISTS iqama_expiry TEXT,
  ADD COLUMN IF NOT EXISTS role TEXT,
  ADD COLUMN IF NOT EXISTS allowances NUMERIC(14,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_new_gosi_subscriber BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.employees
  DROP CONSTRAINT IF EXISTS employees_employee_code_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_company_code_uniq
  ON public.employees (company_id, employee_code)
  WHERE employee_code IS NOT NULL AND employee_code <> '';

CREATE INDEX IF NOT EXISTS idx_employees_company_created
  ON public.employees (company_id, created_at DESC);

CREATE OR REPLACE VIEW public.hr_employees
  WITH (security_invoker = true)
AS
  SELECT * FROM public.employees;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_employees TO anon, authenticated, service_role;

-- ============================================================================
-- PART 4: CONVERT NON-REFERENCED UUID PRIMARY KEYS TO TEXT FOR FRONTEND IDS
-- ============================================================================

DO $$
DECLARE
  u_tbl TEXT;
BEGIN
  FOREACH u_tbl IN ARRAY ARRAY['payroll_runs', 'branch_communications', 'branch_departments']
  LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = u_tbl
        AND column_name = 'id'
        AND data_type = 'uuid'
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN id TYPE TEXT USING id::text, ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;',
        u_tbl
      );
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- PART 5: ADD LOSSLESS `payload JSONB` COLUMN TO ALL OPERATIONAL BASE TABLES
-- ============================================================================

DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT IN ('spatial_ref_sys')
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = rec.tablename
        AND column_name = 'payload'
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT ''{}''::jsonb;',
        rec.tablename
      );
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- PART 6: GRANTS & TENANT-ISOLATED RLS POLICIES (INITPLAN OPTIMIZED)
-- ============================================================================

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.hr_interview_schedules,
  public.hr_interview_eval_templates,
  public.hr_interview_archive_bank,
  public.hr_interview_trash_bin,
  public.hr_probation_evaluations,
  public.employee_executed_ops,
  public.erp_cloud_kv_store
TO authenticated;

GRANT SELECT ON
  public.hr_interview_schedules,
  public.hr_interview_eval_templates,
  public.hr_interview_archive_bank,
  public.hr_interview_trash_bin,
  public.hr_probation_evaluations,
  public.erp_cloud_kv_store
TO anon;

DO $$
DECLARE
  sync_tbl TEXT;
BEGIN
  FOREACH sync_tbl IN ARRAY ARRAY[
    'hr_interview_schedules',
    'hr_interview_eval_templates',
    'hr_interview_archive_bank',
    'hr_interview_trash_bin',
    'hr_probation_evaluations',
    'employee_executed_ops',
    'erp_cloud_kv_store',
    'crm_marketing_campaigns',
    'crm_leads',
    'crm_lead_activities',
    'crm_content_calendar',
    'crm_promo_referrals',
    'crm_csat_surveys',
    'crm_group_websites',
    'crm_site_analytics_events',
    'crm_site_seo_audits',
    'crm_ai_usage_ledger',
    'ai_voice_calls',
    'ai_call_cv_matches',
    'ai_cv_waitlist',
    'ai_voice_dnc_list'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = sync_tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', sync_tbl);
      EXECUTE format('DROP POLICY IF EXISTS erp_operational_access_policy ON public.%I;', sync_tbl);
      EXECUTE format('DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.%I;', sync_tbl);

      EXECUTE format(
        $pol$
        CREATE POLICY optimal_tenant_isolation_policy ON public.%I
          FOR ALL TO authenticated
          USING (
            (SELECT auth.uid()) IS NOT NULL
            AND (
              (SELECT public.is_jwt_group_or_hr_admin())
              OR company_id::text = (SELECT public.resolve_jwt_company_scope())
              OR company_id::text IN ('all', 'ALL')
            )
          )
          WITH CHECK (
            (SELECT auth.uid()) IS NOT NULL
            AND (
              (SELECT public.is_jwt_group_or_hr_admin())
              OR company_id::text = (SELECT public.resolve_jwt_company_scope())
              OR company_id::text IN ('all', 'ALL')
            )
          );
        $pol$,
        sync_tbl
      );
    END IF;
  END LOOP;
END $$;

-- Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Migration: 20261203061022_hr_interviews_and_attendance_schema_fix.sql
-- Purpose:
--   1. Create missing HR Interview Scheduler & Evaluation Template tables
--      (`public.hr_interview_schedules`, `public.hr_interview_eval_templates`)
--      to eliminate PostgREST PGRST205 (HTTP 404) errors on /kas-erp.com.
--   2. Extend `public.attendances`, `public.activity_logs`, and
--      `public.sent_messages` with all operational columns & safe text widths
--      to eliminate PostgREST PGRST204 / 22001 / 23502 (HTTP 400) errors.
--   3. Apply strict tenant-aware RLS with scalar InitPlan `(SELECT ...)`
--      and reload PostgREST schema cache immediately.
-- ============================================================================

-- ============================================================================
-- PART 1: HR INTERVIEW SCHEDULES & EVALUATION QUESTION TEMPLATES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.hr_interview_schedules (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  title TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  stages JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_stage_id TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hr_interview_eval_templates (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  type_code TEXT NOT NULL DEFAULT 'GENERAL_HR',
  title_ar TEXT NOT NULL DEFAULT '',
  source_document_name TEXT,
  questions_weight_percent NUMERIC(5,2) NOT NULL DEFAULT 60,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  general_criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_interview_schedules_company_created
  ON public.hr_interview_schedules (company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_hr_interview_eval_templates_company_created
  ON public.hr_interview_eval_templates (company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_hr_interview_eval_templates_company_type
  ON public.hr_interview_eval_templates (company_id, type_code);

REVOKE ALL ON
  public.hr_interview_schedules,
  public.hr_interview_eval_templates
FROM PUBLIC, anon;

GRANT SELECT ON
  public.hr_interview_schedules,
  public.hr_interview_eval_templates
TO anon, authenticated;

GRANT INSERT, UPDATE, DELETE ON
  public.hr_interview_schedules,
  public.hr_interview_eval_templates
TO authenticated;

DO $$
DECLARE
  intv_tbl TEXT;
BEGIN
  FOREACH intv_tbl IN ARRAY ARRAY[
    'hr_interview_schedules',
    'hr_interview_eval_templates'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', intv_tbl);
    EXECUTE format('DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.%I;', intv_tbl);

    EXECUTE format(
      $pol$
      CREATE POLICY optimal_tenant_isolation_policy ON public.%I
        FOR ALL TO authenticated
        USING (
          (SELECT auth.uid()) IS NOT NULL
          AND (
            (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id')) IS NULL
            OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id')) IN ('all', 'ALL', 'HOLDING')
            OR company_id::text = (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id'))
            OR lower(coalesce(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%%hr%%@kas.sa'
            OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'role')) IN (
              'رئيس مجلس الإدارة',
              'رئيس المجموعة',
              'مدير نظام',
              'مدير تنفيذي',
              'مطور النظام',
              'مدير الموارد البشرية'
            )
          )
        )
        WITH CHECK (
          (SELECT auth.uid()) IS NOT NULL
          AND (
            (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id')) IS NULL
            OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id')) IN ('all', 'ALL', 'HOLDING')
            OR company_id::text = (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id'))
            OR lower(coalesce(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%%hr%%@kas.sa'
            OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'role')) IN (
              'رئيس مجلس الإدارة',
              'رئيس المجموعة',
              'مدير نظام',
              'مدير تنفيذي',
              'مطور النظام',
              'مدير الموارد البشرية'
            )
          )
        );
      $pol$,
      intv_tbl
    );
  END LOOP;
END $$;

-- ============================================================================
-- PART 2: EXTEND ATTENDANCES, ACTIVITY_LOGS, AND SENT_MESSAGES SCHEMA
-- ============================================================================

ALTER TABLE IF EXISTS public.attendances
  ALTER COLUMN emp_name TYPE TEXT,
  ALTER COLUMN department TYPE TEXT,
  ALTER COLUMN check_in TYPE TEXT,
  ALTER COLUMN check_out TYPE TEXT,
  ALTER COLUMN status TYPE TEXT,
  ADD COLUMN IF NOT EXISTS employee_key TEXT,
  ADD COLUMN IF NOT EXISTS badge_code TEXT,
  ADD COLUMN IF NOT EXISTS shift_name TEXT,
  ADD COLUMN IF NOT EXISTS check_in_channel TEXT,
  ADD COLUMN IF NOT EXISTS check_out_channel TEXT,
  ADD COLUMN IF NOT EXISTS is_holiday_work BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS check_in_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS check_out_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS check_out_photo_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_attendances_company_date
  ON public.attendances (company_id, date DESC);

ALTER TABLE IF EXISTS public.activity_logs
  ALTER COLUMN user_name TYPE TEXT,
  ALTER COLUMN action_type TYPE TEXT,
  ALTER COLUMN action_type SET DEFAULT 'عملية نظام',
  ALTER COLUMN action_type DROP NOT NULL,
  ALTER COLUMN module_name TYPE TEXT,
  ALTER COLUMN module_name SET DEFAULT 'النظام العام',
  ALTER COLUMN module_name DROP NOT NULL,
  ALTER COLUMN details SET DEFAULT '',
  ALTER COLUMN details DROP NOT NULL,
  ALTER COLUMN ip_address TYPE TEXT,
  ADD COLUMN IF NOT EXISTS module TEXT DEFAULT 'النظام العام',
  ADD COLUMN IF NOT EXISTS role TEXT,
  ADD COLUMN IF NOT EXISTS severity TEXT DEFAULT 'عادي';

ALTER TABLE IF EXISTS public.sent_messages
  ALTER COLUMN recipient_name TYPE TEXT,
  ALTER COLUMN recipient_name SET DEFAULT '',
  ALTER COLUMN recipient_name DROP NOT NULL,
  ALTER COLUMN recipient_phone TYPE TEXT,
  ALTER COLUMN recipient_phone SET DEFAULT '',
  ALTER COLUMN recipient_phone DROP NOT NULL,
  ALTER COLUMN channel TYPE TEXT,
  ALTER COLUMN message_body SET DEFAULT '',
  ALTER COLUMN message_body DROP NOT NULL,
  ALTER COLUMN status TYPE TEXT,
  ADD COLUMN IF NOT EXISTS recipient TEXT,
  ADD COLUMN IF NOT EXISTS recipient_contact TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS template TEXT,
  ADD COLUMN IF NOT EXISTS subject TEXT,
  ADD COLUMN IF NOT EXISTS content TEXT,
  ADD COLUMN IF NOT EXISTS module TEXT,
  ADD COLUMN IF NOT EXISTS cost_sar NUMERIC(10,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sent_at TEXT;

CREATE INDEX IF NOT EXISTS idx_sent_messages_company_created
  ON public.sent_messages (company_id, created_at DESC);

-- Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';

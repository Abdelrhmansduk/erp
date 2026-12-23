-- =============================================================================
-- Migration: 20261221202000_create_ewaa_complete_5_tables_rls.sql
-- Purpose  :
--   1. Create the 5 missing Ewaa operational tables in PostgreSQL so every
--      module of the 15-module Ewaa Housing Operations suite syncs cleanly
--      across devices and between `kas-erp.com` and `ewaa.kas-erp.com`:
--        - public.ewaa_housing_exit_register
--        - public.ewaa_work_assignments
--        - public.ewaa_escalations
--        - public.ewaa_system_settings
--        - public.ewaa_system_health_runs
--   2. Enforce authenticated Row Level Security (`TO authenticated`, revoking
--      `PUBLIC` and `anon`, wrapping `(SELECT auth.uid())` for initPlan
--      evaluation) with B-tree indexes on lookup and sort columns.
--   3. Register all 5 tables in `supabase_realtime` publication for live
--      bi-directional updates.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.ewaa_housing_exit_register (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  worker_id text NOT NULL,
  worker_code text NOT NULL DEFAULT ''::text,
  worker_name text NOT NULL DEFAULT ''::text,
  passport_number text NOT NULL DEFAULT ''::text,
  office_code text NOT NULL DEFAULT 'SAF'::text,
  office_name text NOT NULL DEFAULT ''::text,
  exit_category text NOT NULL DEFAULT 'airport'::text,
  exit_type_label_ar text NOT NULL DEFAULT ''::text,
  destination text NOT NULL DEFAULT ''::text,
  recipient_party_name text NOT NULL DEFAULT ''::text,
  recipient_party_id text NOT NULL DEFAULT ''::text,
  recipient_party_phone text NOT NULL DEFAULT ''::text,
  operation_ref text NOT NULL DEFAULT ''::text,
  belongings_cleared boolean NOT NULL DEFAULT true,
  authorized_by text NOT NULL DEFAULT ''::text,
  exited_at timestamptz NOT NULL DEFAULT now(),
  notes text NOT NULL DEFAULT ''::text,
  source_portal text NOT NULL DEFAULT 'kas-erp.com'::text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ewaa_housing_exit_register_worker_id
  ON public.ewaa_housing_exit_register (worker_id);
CREATE INDEX IF NOT EXISTS idx_ewaa_housing_exit_register_office_exited_at
  ON public.ewaa_housing_exit_register (office_code, exited_at DESC);

CREATE TABLE IF NOT EXISTS public.ewaa_work_assignments (
  id text PRIMARY KEY,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  worker_id text NOT NULL,
  responsible_email text NOT NULL DEFAULT ''::text,
  responsible_name text NOT NULL DEFAULT ''::text,
  due_at timestamptz NOT NULL DEFAULT now(),
  waiting_on text NOT NULL DEFAULT ''::text,
  escalation_level integer NOT NULL DEFAULT 0,
  updated_by text NOT NULL DEFAULT ''::text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_ewaa_work_assignments_worker_id
  ON public.ewaa_work_assignments (worker_id);
CREATE INDEX IF NOT EXISTS idx_ewaa_work_assignments_responsible_email
  ON public.ewaa_work_assignments (responsible_email);

CREATE TABLE IF NOT EXISTS public.ewaa_escalations (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  worker_id text NOT NULL,
  worker_code text NOT NULL DEFAULT ''::text,
  worker_name text NOT NULL DEFAULT ''::text,
  office_code text NOT NULL DEFAULT 'SAF'::text,
  stage_label_ar text NOT NULL DEFAULT ''::text,
  level integer NOT NULL DEFAULT 2,
  waiting_type text NOT NULL DEFAULT 'internal'::text,
  reason_ar text NOT NULL DEFAULT ''::text,
  routed_to_name text NOT NULL DEFAULT ''::text,
  routed_to_email text NOT NULL DEFAULT ''::text,
  acknowledged_at timestamptz,
  acknowledged_by text,
  resolved_at timestamptz,
  resolved_by text,
  resolution_note text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ewaa_escalations_worker_id
  ON public.ewaa_escalations (worker_id);
CREATE INDEX IF NOT EXISTS idx_ewaa_escalations_created_at
  ON public.ewaa_escalations (created_at DESC);

CREATE TABLE IF NOT EXISTS public.ewaa_system_settings (
  id text PRIMARY KEY,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  stay_alert_threshold_days integer NOT NULL DEFAULT 20,
  default_trial_days integer NOT NULL DEFAULT 10,
  max_client_trials integer NOT NULL DEFAULT 3,
  daily_report_email text NOT NULL DEFAULT 'HR@kas.sa'::text,
  auto_assignment_enabled boolean NOT NULL DEFAULT true,
  strict_passport_format_validation boolean NOT NULL DEFAULT true,
  require_official_ref_on_evidence boolean NOT NULL DEFAULT true,
  require_supervisor_reason_on_sla_pause boolean NOT NULL DEFAULT true,
  updated_by text NOT NULL DEFAULT ''::text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.ewaa_system_health_runs (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  ran_at timestamptz NOT NULL DEFAULT now(),
  ran_by text NOT NULL DEFAULT ''::text,
  passed boolean NOT NULL DEFAULT true,
  total_suites integer NOT NULL DEFAULT 5,
  passed_suites integer NOT NULL DEFAULT 5,
  suites jsonb NOT NULL DEFAULT '[]'::jsonb,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ewaa_system_health_runs_ran_at
  ON public.ewaa_system_health_runs (ran_at DESC);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ewaa_housing_exit_register',
    'ewaa_work_assignments',
    'ewaa_escalations',
    'ewaa_system_settings',
    'ewaa_system_health_runs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated, service_role', t);

    EXECUTE format('DROP POLICY IF EXISTS "ewaa_authenticated_sync_policy" ON public.%I', t);
    EXECUTE format(
      $pol$
      CREATE POLICY "ewaa_authenticated_sync_policy"
      ON public.%I
      FOR ALL
      TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'DAR')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'DAR')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
      )
      $pol$,
      t
    );

    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

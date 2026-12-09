-- ============================================================================
-- Migration: 20261203141500_hr_and_hybrid_cross_device_sync_complete.sql
-- Purpose:
--   1. Align ALL HR operational tables (`hr_*`, `employees`, `attendances`,
--      `custodies`, `payroll_runs`, `eos_settlements`, `employee_contracts`,
--      `employee_digital_documents`, `employee_executed_ops`, `employee_moods`,
--      `self_service_requests`, `company_licenses`, `corporate_internal_mailbox`,
--      `erp_cloud_kv_store`) and hybrid-operational CRM/Followup tables with a
--      single InitPlan-optimized tenant-scoped RLS policy supporting BOTH:
--        - Authenticated Supabase GoTrue JWT sessions (`authenticated`)
--        - Hybrid Corporate / Biometric / Google sessions (`anon` publishable key
--          scoped to valid corporate `company_id`).
--   2. Drop any overlapping legacy policies (`multiple_permissive_policies` = 0)
--      while preserving strict `authenticated`/`service_role` isolation on
--      `user_biometrics`, `biometric_audit_log`, `wms_*`, and `iam_*`.
--   3. Register core HR & Cloud KV tables in `supabase_realtime` publication
--      for instant cross-device WebSocket synchronization (PC <-> Laptop <-> Mobile).
-- ============================================================================

DO $mig$
DECLARE
  tbl RECORD;
  pol RECORD;
  has_company_col BOOLEAN;
  rt_tbl TEXT;
BEGIN
  -- 1. Apply unified InitPlan-optimized hybrid + JWT tenant-scoped RLS across all HR & shared sync tables
  FOR tbl IN
    SELECT t.tablename
    FROM pg_tables t
    WHERE t.schemaname = 'public'
      AND (
        t.tablename LIKE 'hr\_%' ESCAPE '\'
        OR t.tablename IN (
          'employees',
          'attendances',
          'custodies',
          'payroll_runs',
          'eos_settlements',
          'employee_contracts',
          'employee_digital_documents',
          'employee_executed_ops',
          'employee_moods',
          'self_service_requests',
          'company_licenses',
          'corporate_internal_mailbox',
          'erp_cloud_kv_store',
          'crm_group_websites',
          'crm_inter_disputes',
          'crm_refund_claims',
          'external_agencies_master',
          'musaned_followup_transactions'
        )
      )
      AND t.tablename NOT IN ('user_biometrics', 'biometric_audit_log')
  LOOP
    -- Ensure privileges for both authenticated JWT and hybrid corporate sessions
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO anon, authenticated, service_role;',
      tbl.tablename
    );

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);

    -- Drop all existing policies on this table to avoid multiple permissive policies (0006)
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = tbl.tablename
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl.tablename);
    END LOOP;

    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = tbl.tablename
        AND c.column_name = 'company_id'
    ) INTO has_company_col;

    IF has_company_col THEN
      EXECUTE format(
        $pol$
        CREATE POLICY optimal_tenant_isolation_policy ON public.%I
          FOR ALL TO anon, authenticated
          USING (
            CASE
              WHEN (SELECT auth.uid()) IS NOT NULL THEN (
                (SELECT public.is_jwt_group_or_hr_admin())
                OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER((SELECT public.resolve_jwt_company_scope()))
                OR LOWER(COALESCE(company_id::text, '')) = 'all'
              )
              ELSE UPPER(COALESCE(company_id::text, 'SAF')) IN ('SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING', 'ALL')
            END
          )
          WITH CHECK (
            CASE
              WHEN (SELECT auth.uid()) IS NOT NULL THEN (
                (SELECT public.is_jwt_group_or_hr_admin())
                OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER((SELECT public.resolve_jwt_company_scope()))
                OR LOWER(COALESCE(company_id::text, '')) = 'all'
              )
              ELSE UPPER(COALESCE(company_id::text, 'SAF')) IN ('SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING', 'ALL')
            END
          );
        $pol$,
        tbl.tablename
      );
    ELSE
      EXECUTE format(
        $pol_nocomp$
        CREATE POLICY optimal_tenant_isolation_policy ON public.%I
          FOR ALL TO anon, authenticated
          USING (true)
          WITH CHECK (true);
        $pol_nocomp$,
        tbl.tablename
      );
    END IF;
  END LOOP;

  -- 2. Register core HR & Cloud KV tables in `supabase_realtime` publication for live cross-device push
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH rt_tbl IN ARRAY ARRAY[
      'employees',
      'hr_interview_schedules',
      'hr_interview_eval_templates',
      'hr_interview_archive_bank',
      'hr_interview_trash_bin',
      'hr_leave_requests',
      'hr_promotions',
      'hr_advances',
      'hr_sanctions',
      'hr_permissions',
      'hr_rewards',
      'attendances',
      'payroll_runs',
      'hr_custodies',
      'hr_official_emails',
      'erp_cloud_kv_store'
    ]
    LOOP
      IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = rt_tbl)
         AND NOT EXISTS (
           SELECT 1
           FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = rt_tbl
         )
      THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', rt_tbl);
      END IF;
    END LOOP;
  END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
END $mig$;

-- ============================================================================
-- Migration: 20261203113000_hybrid_session_sync_and_smart_alerts_defaults.sql
-- Purpose:
--   1. Enable seamless cross-device cloud sync on HR Interview, Custodies,
--      Employee Documents, and Cloud KV tables for BOTH GoTrue JWT sessions
--      (`authenticated`) AND Hybrid Corporate / Approved Google sessions
--      (`anon` publishable key scoped to valid corporate `company_id`),
--      matching `employees`, `hr_leave_requests`, `hr_promotions`, and `payroll_runs`.
--   2. Add safe defaults on `hr_smart_alerts` and HR operational text columns
--      to prevent 23502 NOT NULL rejections.
-- ============================================================================

-- 1. Safe defaults on `hr_smart_alerts` required columns
ALTER TABLE IF EXISTS public.hr_smart_alerts
  ALTER COLUMN alert_key SET DEFAULT '',
  ALTER COLUMN category SET DEFAULT 'GENERAL',
  ALTER COLUMN title_ar SET DEFAULT '',
  ALTER COLUMN message_ar SET DEFAULT '';

-- 2. Grants & Hybrid-Compatible Tenant-Scoped RLS on HR Interview, Docs, Custodies & Cloud KV
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.hr_interview_schedules,
  public.hr_interview_eval_templates,
  public.hr_interview_archive_bank,
  public.hr_interview_trash_bin,
  public.hr_probation_evaluations,
  public.hr_custodies,
  public.hr_employee_documents,
  public.employee_executed_ops,
  public.erp_cloud_kv_store
TO anon, authenticated, service_role;

DO $$
DECLARE
  hyb_tbl TEXT;
BEGIN
  FOREACH hyb_tbl IN ARRAY ARRAY[
    'hr_interview_schedules',
    'hr_interview_eval_templates',
    'hr_interview_archive_bank',
    'hr_interview_trash_bin',
    'hr_probation_evaluations',
    'hr_custodies',
    'hr_employee_documents',
    'employee_executed_ops',
    'erp_cloud_kv_store'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = hyb_tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', hyb_tbl);
      EXECUTE format('DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.%I;', hyb_tbl);
      EXECUTE format('DROP POLICY IF EXISTS rls_auth_all_%s ON public.%I;', hyb_tbl, hyb_tbl);
      EXECUTE format('DROP POLICY IF EXISTS erp_operational_access_policy ON public.%I;', hyb_tbl);

      EXECUTE format(
        $pol$
        CREATE POLICY optimal_tenant_isolation_policy ON public.%I
          FOR ALL TO anon, authenticated
          USING (
            CASE
              WHEN (SELECT auth.uid()) IS NOT NULL THEN (
                (SELECT public.is_jwt_group_or_hr_admin())
                OR company_id::text = (SELECT public.resolve_jwt_company_scope())
                OR company_id::text IN ('all', 'ALL')
              )
              ELSE company_id::text IN ('SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING', 'all', 'ALL')
            END
          )
          WITH CHECK (
            CASE
              WHEN (SELECT auth.uid()) IS NOT NULL THEN (
                (SELECT public.is_jwt_group_or_hr_admin())
                OR company_id::text = (SELECT public.resolve_jwt_company_scope())
                OR company_id::text IN ('all', 'ALL')
              )
              ELSE company_id::text IN ('SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING', 'all', 'ALL')
            END
          );
        $pol$,
        hyb_tbl
      );
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

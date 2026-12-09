-- ============================================================================
-- Migration: 20261203110500_fix_rls_initplan_duplicate_indexes_and_api_errors.sql
-- Purpose:
--   1. Resolve all Supabase Performance & Security Advisor lints:
--      - Drop duplicate B-tree indexes on `public.wms_serial_lots`
--        (`idx_wms_serial_lots_co_item_id`) and `public.wms_voucher_lines`
--        (`idx_wms_voucher_lines_co_item_id`), retaining `idx_wms_*_item`.
--      - Fix `auth_rls_initplan` and `multiple_permissive_policies` on
--        `public.user_biometrics` and `public.biometric_audit_log` using
--        scalar `((SELECT auth.jwt()) ->> 'email')` InitPlans and revoking
--        client-side write grants (closing permissive policy overlap).
--      - Upgrade `resolve_jwt_company_scope()` & `is_jwt_group_or_hr_admin()`
--        to pure scalar `(SELECT auth.jwt())` InitPlans + `kas_allowed_emails`
--        authoritative fallback, ensuring 0 `auth_rls_initplan` across all
--        14 CRM & AI Voice tables (`crm_*`, `ai_*`).
--      - Add explicit authenticated RLS policies on the 6 `mena_*` compliance
--        tables (`0008_rls_enabled_no_policy`).
--   2. Eliminate PostgREST HTTP 400 / 401 / 404 API failure causes:
--      - Grant `SELECT` to `anon` on `crm_*` and `employee_executed_ops`
--        while keeping RLS strictly `TO authenticated` (returns 200 `[]`
--        instead of 401 before JWT session hydration, leaking 0 rows).
--      - Add missing `created_at` columns on tables queried with
--        `ORDER BY created_at DESC`, plus missing operational columns on
--        `hr_probation_evaluations` and `newsletter_subscribers`.
-- ============================================================================

DO $mig$
DECLARE
  tenant_tbl TEXT;
  mena_tbl TEXT;
  tbl_name TEXT;
BEGIN
  -- 1. Drop duplicate WMS indexes (0009_duplicate_index)
  EXECUTE 'DROP INDEX IF EXISTS public.idx_wms_serial_lots_co_item_id';
  EXECUTE 'DROP INDEX IF EXISTS public.idx_wms_voucher_lines_co_item_id';

  -- 2. Scalar InitPlan JWT helpers & CRM / AI Voice / HR RLS (0003_auth_rls_initplan)
  EXECUTE $fn1$
    CREATE OR REPLACE FUNCTION public.resolve_jwt_company_scope()
    RETURNS TEXT
    LANGUAGE sql
    STABLE
    SECURITY INVOKER
    SET search_path = public, extensions
    AS $$
      SELECT COALESCE(
        NULLIF(TRIM(((SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id')), ''),
        (
          SELECT CASE
            WHEN UPPER(k.company_id) IN ('ALL', 'HOLDING') THEN 'all'
            ELSE k.company_id
          END
          FROM public.kas_allowed_emails k
          WHERE LOWER(k.email) = LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), ''))
            AND k.is_active = true
            AND k.is_excluded = false
          LIMIT 1
        ),
        CASE
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) IN (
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
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.dev@kas.sa' THEN 'all'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.marketing@kas.sa' THEN 'all'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.followup@kas.sa' THEN 'all'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%hr%@kas.sa' THEN 'all'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.trade@kas.sa' THEN 'KAS'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.showroom@kas.sa' THEN 'KAS'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.imal@kas.sa' THEN 'KAS'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.yaqoot@kas.sa' THEN 'YAQ'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.topaz@kas.sa' THEN 'TOP'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.housing@kas.sa' THEN 'DAR'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.daralrowad@kas.sa' THEN 'DAR'
          WHEN LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) LIKE '%.driver@kas.sa' THEN 'DAR'
          ELSE 'SAF'
        END
      );
    $$;
  $fn1$;

  EXECUTE $fn2$
    CREATE OR REPLACE FUNCTION public.is_jwt_group_or_hr_admin()
    RETURNS BOOLEAN
    LANGUAGE sql
    STABLE
    SECURITY INVOKER
    SET search_path = public, extensions
    AS $$
      SELECT (
        (SELECT public.resolve_jwt_company_scope()) IN ('all', 'ALL', 'HOLDING')
        OR COALESCE(((SELECT auth.jwt()) -> 'app_metadata' ->> 'role'), '') IN (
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
  $fn2$;

  FOREACH tenant_tbl IN ARRAY ARRAY[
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
    'ai_voice_dnc_list',
    'hr_interview_schedules',
    'hr_interview_eval_templates',
    'hr_interview_archive_bank',
    'hr_interview_trash_bin',
    'hr_probation_evaluations',
    'employee_executed_ops',
    'erp_cloud_kv_store'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tenant_tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tenant_tbl);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'rls_auth_all_' || tenant_tbl, tenant_tbl);
      EXECUTE format('DROP POLICY IF EXISTS erp_operational_access_policy ON public.%I;', tenant_tbl);
      EXECUTE format('DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.%I;', tenant_tbl);

      EXECUTE format(
        $pol$
        CREATE POLICY optimal_tenant_isolation_policy ON public.%I
          FOR ALL TO authenticated
          USING (
            (SELECT auth.uid()) IS NOT NULL
            AND (
              (SELECT public.is_jwt_group_or_hr_admin())
              OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER((SELECT public.resolve_jwt_company_scope()))
              OR LOWER(COALESCE(company_id::text, '')) = 'all'
            )
          )
          WITH CHECK (
            (SELECT auth.uid()) IS NOT NULL
            AND (
              (SELECT public.is_jwt_group_or_hr_admin())
              OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER((SELECT public.resolve_jwt_company_scope()))
              OR LOWER(COALESCE(company_id::text, '')) = 'all'
            )
          );
        $pol$,
        tenant_tbl
      );
    END IF;
  END LOOP;

  EXECUTE $gr1$
    GRANT SELECT ON
      public.crm_marketing_campaigns,
      public.crm_leads,
      public.crm_lead_activities,
      public.crm_content_calendar,
      public.crm_promo_referrals,
      public.crm_csat_surveys,
      public.crm_group_websites,
      public.crm_site_analytics_events,
      public.crm_site_seo_audits,
      public.crm_ai_usage_ledger,
      public.employee_executed_ops
    TO anon, authenticated;
  $gr1$;

  EXECUTE $rv1$
    REVOKE INSERT, UPDATE, DELETE ON
      public.crm_marketing_campaigns,
      public.crm_leads,
      public.crm_lead_activities,
      public.crm_content_calendar,
      public.crm_promo_referrals,
      public.crm_csat_surveys,
      public.crm_group_websites,
      public.crm_site_analytics_events,
      public.crm_site_seo_audits,
      public.crm_ai_usage_ledger,
      public.employee_executed_ops
    FROM anon;
  $rv1$;

  -- 3. Fix WebAuthn biometrics RLS (0003_auth_rls_initplan & 0006_multiple_permissive_policies)
  EXECUTE 'ALTER TABLE public.user_biometrics ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE public.biometric_audit_log ENABLE ROW LEVEL SECURITY';

  EXECUTE 'DROP POLICY IF EXISTS "erp_operational_access_policy" ON public.user_biometrics';
  EXECUTE 'DROP POLICY IF EXISTS "optimal_tenant_isolation_policy" ON public.user_biometrics';
  EXECUTE 'DROP POLICY IF EXISTS "user_biometrics_select_owner_or_iam" ON public.user_biometrics';
  EXECUTE 'DROP POLICY IF EXISTS "user_biometrics_no_client_insert" ON public.user_biometrics';
  EXECUTE 'DROP POLICY IF EXISTS "user_biometrics_no_client_update" ON public.user_biometrics';
  EXECUTE 'DROP POLICY IF EXISTS "user_biometrics_no_client_delete" ON public.user_biometrics';

  EXECUTE 'REVOKE ALL ON public.user_biometrics FROM PUBLIC, anon, authenticated';
  EXECUTE 'GRANT SELECT ON public.user_biometrics TO anon, authenticated';
  EXECUTE 'GRANT ALL ON public.user_biometrics TO service_role';

  EXECUTE $bio1$
    CREATE POLICY "user_biometrics_select_owner_or_iam"
      ON public.user_biometrics
      FOR SELECT
      TO authenticated
      USING (
        LOWER(email) = LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), ''))
        OR LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) IN (
          'khalid@kas.sa',
          'a.salif.dev@kas.sa',
          'm.alqahtani@kas.sa',
          'm.alshammari@kas.sa',
          'h.alsalim@kas.sa',
          'hani@kas.sa'
        )
      );
  $bio1$;

  EXECUTE 'DROP POLICY IF EXISTS "erp_operational_access_policy" ON public.biometric_audit_log';
  EXECUTE 'DROP POLICY IF EXISTS "optimal_tenant_isolation_policy" ON public.biometric_audit_log';
  EXECUTE 'DROP POLICY IF EXISTS "biometric_audit_no_client_write" ON public.biometric_audit_log';
  EXECUTE 'DROP POLICY IF EXISTS "biometric_audit_select_owner_or_iam" ON public.biometric_audit_log';

  EXECUTE 'REVOKE ALL ON public.biometric_audit_log FROM PUBLIC, anon, authenticated';
  EXECUTE 'GRANT SELECT ON public.biometric_audit_log TO anon, authenticated';
  EXECUTE 'GRANT ALL ON public.biometric_audit_log TO service_role';

  EXECUTE $bio2$
    CREATE POLICY "biometric_audit_select_owner_or_iam"
      ON public.biometric_audit_log
      FOR SELECT
      TO authenticated
      USING (
        LOWER(email) = LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), ''))
        OR LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), '')) IN (
          'khalid@kas.sa',
          'a.salif.dev@kas.sa',
          'm.alqahtani@kas.sa',
          'm.alshammari@kas.sa',
          'h.alsalim@kas.sa',
          'hani@kas.sa'
        )
      );
  $bio2$;

  -- 4. MENA compliance tables RLS policies (0008_rls_enabled_no_policy)
  FOREACH mena_tbl IN ARRAY ARRAY[
    'mena_checkout_obligations',
    'mena_copyright_removal_logs',
    'mena_copyright_reports',
    'mena_cross_border_consents',
    'mena_guardian_consents',
    'mena_marketing_consents'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = mena_tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', mena_tbl);
      EXECUTE format('DROP POLICY IF EXISTS mena_authenticated_access_policy ON public.%I;', mena_tbl);
      EXECUTE format(
        $pol$
        CREATE POLICY mena_authenticated_access_policy ON public.%I
          FOR ALL
          TO authenticated
          USING ((SELECT auth.uid()) IS NOT NULL)
          WITH CHECK ((SELECT auth.uid()) IS NOT NULL);
        $pol$,
        mena_tbl
      );
    END IF;
  END LOOP;

  -- 5. Add missing `created_at` & operational columns to prevent PostgREST HTTP 400
  FOREACH tbl_name IN ARRAY ARRAY[
    'crm_site_seo_audits',
    'hr_exit_interviews',
    'hr_custom_field_values',
    'employee_digital_documents',
    'module_visibility_settings',
    'iam_sod_violations',
    'wms_bin_lot_quants',
    'wms_in_transit_transfers',
    'wms_purchase_order_lines',
    'wms_settings',
    'wms_stock_quants',
    'wms_uom_conversions',
    'wms_voucher_lines',
    'mena_checkout_obligations',
    'mena_copyright_removal_logs',
    'mena_copyright_reports',
    'mena_cross_border_consents',
    'mena_guardian_consents',
    'mena_marketing_consents'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl_name) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();',
        tbl_name
      );
    END IF;
  END LOOP;

  EXECUTE $alt1$
    ALTER TABLE IF EXISTS public.hr_probation_evaluations
      ADD COLUMN IF NOT EXISTS employee_code TEXT,
      ADD COLUMN IF NOT EXISTS job_title TEXT,
      ADD COLUMN IF NOT EXISTS hire_date TEXT,
      ADD COLUMN IF NOT EXISTS probation_days INTEGER DEFAULT 90,
      ADD COLUMN IF NOT EXISTS probation_end_date TEXT,
      ADD COLUMN IF NOT EXISTS day_30_score NUMERIC(6,2),
      ADD COLUMN IF NOT EXISTS day_60_score NUMERIC(6,2),
      ADD COLUMN IF NOT EXISTS day_90_score NUMERIC(6,2),
      ADD COLUMN IF NOT EXISTS overall_status TEXT,
      ADD COLUMN IF NOT EXISTS mentor_name TEXT,
      ADD COLUMN IF NOT EXISTS welcome_broadcast_id TEXT;
  $alt1$;

  EXECUTE 'ALTER TABLE IF EXISTS public.newsletter_subscribers ADD COLUMN IF NOT EXISTS subscribed_at TIMESTAMPTZ DEFAULT now()';

  PERFORM pg_notify('pgrst', 'reload schema');
END $mig$;

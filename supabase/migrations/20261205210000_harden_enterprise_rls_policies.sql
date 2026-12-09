-- =============================================================================
-- Migration: 20261205210000_harden_enterprise_rls_policies.sql
-- Purpose:
--   1. Drop overly permissive `FOR ALL TO anon, authenticated` and `(auth.uid() IS NULL)`
--      RLS policies across sensitive corporate HR, Auth, Biometric, Attendance,
--      KV Store, Messaging, Audit Log, CRM Refund, Musaned, Executive Interview,
--      and Shelter operational tables.
--   2. Revoke anonymous write/read table privileges (`anon`) on protected internal
--      corporate tables while keeping `authenticated` ERP users and Edge Worker
--      `service_role` full operational access.
--   3. Replace dropped policies with InitPlan-optimized `TO authenticated`
--      company-scoped & external-agency-isolated policies (`(SELECT auth.uid()) IS NOT NULL`).
--   4. Safely handle `public.hr_employees` whether defined as a security-invoker
--      VIEW over `public.employees` or a base TABLE.
--   5. Preserve public career portal read (`hr_career_job_postings` published only)
--      and application submission (`hr_career_applications` INSERT stage='APPLIED')
--      while blocking unauthenticated applicant data reads.
-- =============================================================================

-- 1. Harden JWT Tenant Scope Helper (returns NULL when unauthenticated; InitPlan-friendly)
CREATE OR REPLACE FUNCTION public.resolve_jwt_company_scope()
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

-- 2. Harden Group / HR Admin Helper (strictly requires authenticated JWT)
CREATE OR REPLACE FUNCTION public.is_jwt_group_or_hr_admin()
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
  v_scope := UPPER(COALESCE(public.resolve_jwt_company_scope(), ''));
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

-- 3. Safely harden `public.hr_employees` (VIEW or TABLE)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'hr_employees') THEN
    EXECUTE 'ALTER VIEW public.hr_employees SET (security_invoker = true);';
    EXECUTE 'REVOKE ALL ON public.hr_employees FROM PUBLIC, anon;';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_employees TO authenticated, service_role;';
  ELSIF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'hr_employees') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.hr_employees FROM PUBLIC, anon;';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hr_employees TO authenticated, service_role;';
    EXECUTE 'ALTER TABLE public.hr_employees ENABLE ROW LEVEL SECURITY;';
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hr_employees'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.hr_employees;', pol.policyname);
    END LOOP;
    EXECUTE $pol$
      CREATE POLICY hardened_authenticated_tenant_policy ON public.hr_employees
      FOR ALL TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_group_or_hr_admin())
          OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_group_or_hr_admin())
          OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      );
    $pol$;
  END IF;
END $$;

-- 4. Harden `kas_allowed_emails` (authenticated non-agency directory read; admin-only writes; NO anon access)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'kas_allowed_emails') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.kas_allowed_emails FROM PUBLIC, anon;';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.kas_allowed_emails TO authenticated, service_role;';
    EXECUTE 'ALTER TABLE public.kas_allowed_emails ENABLE ROW LEVEL SECURITY;';
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'kas_allowed_emails'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.kas_allowed_emails;', pol.policyname);
    END LOOP;

    EXECUTE $pol$
      CREATE POLICY hardened_kas_allowed_emails_read ON public.kas_allowed_emails
      FOR SELECT TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_group_or_hr_admin())
          OR LOWER(COALESCE(email, '')) = LOWER(COALESCE(((SELECT auth.jwt()) ->> 'email'), ''))
          OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      );
    $pol$;

    EXECUTE $pol$
      CREATE POLICY hardened_kas_allowed_emails_insert ON public.kas_allowed_emails
      FOR INSERT TO authenticated
      WITH CHECK ((SELECT public.is_jwt_group_or_hr_admin()));
    $pol$;

    EXECUTE $pol$
      CREATE POLICY hardened_kas_allowed_emails_update ON public.kas_allowed_emails
      FOR UPDATE TO authenticated
      USING ((SELECT public.is_jwt_group_or_hr_admin()))
      WITH CHECK ((SELECT public.is_jwt_group_or_hr_admin()));
    $pol$;

    EXECUTE $pol$
      CREATE POLICY hardened_kas_allowed_emails_delete ON public.kas_allowed_emails
      FOR DELETE TO authenticated
      USING ((SELECT public.is_jwt_group_or_hr_admin()));
    $pol$;
  END IF;
END $$;

-- 5. Harden Sensitive Corporate Tables & Sibling HR / Auth / Operational / Shelter Tables
DO $$
DECLARE
  tbl RECORD;
  pol RECORD;
  v_has_company_id BOOLEAN;
  v_has_agency_id BOOLEAN;
  v_scope_expr TEXT;
BEGIN
  FOR tbl IN
    SELECT t.tablename
      FROM pg_tables t
     WHERE t.schemaname = 'public'
       AND t.tablename NOT IN (
         'hr_employees',
         'kas_allowed_emails',
         'hr_career_job_postings',
         'hr_career_applications',
         'user_biometrics',
         'biometric_audit_log',
         'executive_interview_schedules',
         'executive_interview_eval_templates',
         'executive_interview_archive_bank',
         'executive_interview_trash_bin',
         'executive_to_hr_interview_handoffs',
         'corporate_internal_mailbox'
       )
       AND (
         t.tablename LIKE 'hr\_%' ESCAPE '\'
         OR t.tablename IN (
           'employees',
           'hr_employee_biometric_profiles',
           'hr_desktop_qr_attendance_challenges',
           'hr_office_ip_anchors',
           'hr_official_emails',
           'attendances',
           'erp_cloud_kv_store',
           'sent_messages',
           'activity_logs',
           'musaned_followup_transactions',
           'crm_refund_claims',
           'crm_inter_disputes',
           'custodies',
           'payroll_runs',
           'eos_settlements',
           'employee_contracts',
           'employee_digital_documents',
           'employee_executed_ops',
           'employee_moods',
           'self_service_requests',
           'company_licenses',
           'external_agencies_master',
           'ewaa_journey_evidences',
           'ewaa_belongings_and_sla_ledger',
           'ewaa_azhelha_cases',
           'ewaa_audit_logs'
         )
       )
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon;', tbl.tablename);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated, service_role;', tbl.tablename);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);

    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl.tablename
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl.tablename);
    END LOOP;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = tbl.tablename AND column_name = 'company_id'
    ) INTO v_has_company_id;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = tbl.tablename AND column_name = 'agency_id'
    ) INTO v_has_agency_id;

    IF tbl.tablename = 'musaned_followup_transactions' AND v_has_agency_id THEN
      v_scope_expr := $expr$
        (SELECT auth.uid()) IS NOT NULL
        AND (
          (
            (SELECT public.current_external_agency_id()) IS NOT NULL
            AND COALESCE(agency_id::text, '') = (SELECT public.current_external_agency_id())::text
          )
          OR (
            (SELECT public.current_external_agency_id()) IS NULL
            AND (
              (SELECT public.is_jwt_group_or_hr_admin())
              OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
              OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
            )
          )
        )
      $expr$;
    ELSIF v_has_company_id THEN
      v_scope_expr := $expr$
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_group_or_hr_admin())
          OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      $expr$;
    ELSE
      v_scope_expr := $expr$
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_group_or_hr_admin())
          OR (SELECT public.resolve_jwt_company_scope()) IS NOT NULL
        )
      $expr$;
    END IF;

    EXECUTE format(
      'CREATE POLICY hardened_authenticated_tenant_policy ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s);',
      tbl.tablename,
      v_scope_expr,
      v_scope_expr
    );
  END LOOP;
END $$;

-- 6. Harden `corporate_internal_mailbox` (cross-employee internal mail, strictly TO authenticated non-agency)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'corporate_internal_mailbox') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.corporate_internal_mailbox FROM PUBLIC, anon;';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.corporate_internal_mailbox TO authenticated, service_role;';
    EXECUTE 'ALTER TABLE public.corporate_internal_mailbox ENABLE ROW LEVEL SECURITY;';
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'corporate_internal_mailbox'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.corporate_internal_mailbox;', pol.policyname);
    END LOOP;
    EXECUTE $pol$
      CREATE POLICY hardened_mailbox_authenticated_policy ON public.corporate_internal_mailbox
      FOR ALL TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
      );
    $pol$;
  END IF;
END $$;

-- 7. Harden Executive Interview Isolation & Handoffs (remove `anon` / `auth.uid() IS NULL`)
DO $$
DECLARE
  t TEXT;
  pol RECORD;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'executive_interview_schedules',
    'executive_interview_eval_templates',
    'executive_interview_archive_bank',
    'executive_interview_trash_bin'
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
        CREATE POLICY hardened_executive_interview_only_policy ON public.%I
        FOR ALL TO authenticated
        USING (
          (SELECT auth.uid()) IS NOT NULL
          AND (SELECT public.is_jwt_executive_interview_member())
        )
        WITH CHECK (
          (SELECT auth.uid()) IS NOT NULL
          AND (SELECT public.is_jwt_executive_interview_member())
        );
      $pol$, t);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'executive_to_hr_interview_handoffs') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.executive_to_hr_interview_handoffs FROM PUBLIC, anon;';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.executive_to_hr_interview_handoffs TO authenticated, service_role;';
    EXECUTE 'ALTER TABLE public.executive_to_hr_interview_handoffs ENABLE ROW LEVEL SECURITY;';
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'executive_to_hr_interview_handoffs'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.executive_to_hr_interview_handoffs;', pol.policyname);
    END LOOP;
    EXECUTE $pol$
      CREATE POLICY hardened_executive_hr_handoff_policy ON public.executive_to_hr_interview_handoffs
      FOR ALL TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_executive_interview_member())
          OR (SELECT public.is_jwt_group_or_hr_admin())
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_executive_interview_member())
          OR (SELECT public.is_jwt_group_or_hr_admin())
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      );
    $pol$;
  END IF;
END $$;

-- 8. Harden WebAuthn Biometric Credential & Audit Log Grants (NO `anon` read/write)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['user_biometrics', 'biometric_audit_log']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon;', t);
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated, service_role;', t);
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    END IF;
  END LOOP;
END $$;

-- 9. Preserve Public Career Portal Explicitly (`hr_career_job_postings` published SELECT, `hr_career_applications` INSERT ONLY)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'hr_career_job_postings') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.hr_career_job_postings FROM PUBLIC, anon;';
    EXECUTE 'GRANT SELECT ON TABLE public.hr_career_job_postings TO anon;';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hr_career_job_postings TO authenticated, service_role;';
    EXECUTE 'ALTER TABLE public.hr_career_job_postings ENABLE ROW LEVEL SECURITY;';
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hr_career_job_postings'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.hr_career_job_postings;', pol.policyname);
    END LOOP;
    EXECUTE $pol$
      CREATE POLICY career_job_postings_anon_published_read ON public.hr_career_job_postings
      FOR SELECT TO anon
      USING (is_published = TRUE);
    $pol$;
    EXECUTE $pol$
      CREATE POLICY career_job_postings_auth_tenant_all ON public.hr_career_job_postings
      FOR ALL TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_group_or_hr_admin())
          OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_group_or_hr_admin())
          OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      );
    $pol$;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'hr_career_applications') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.hr_career_applications FROM PUBLIC, anon;';
    EXECUTE 'GRANT INSERT ON TABLE public.hr_career_applications TO anon;';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hr_career_applications TO authenticated, service_role;';
    EXECUTE 'ALTER TABLE public.hr_career_applications ENABLE ROW LEVEL SECURITY;';
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hr_career_applications'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.hr_career_applications;', pol.policyname);
    END LOOP;
    EXECUTE $pol$
      CREATE POLICY career_applications_anon_apply_only ON public.hr_career_applications
      FOR INSERT TO anon
      WITH CHECK (stage = 'APPLIED');
    $pol$;
    EXECUTE $pol$
      CREATE POLICY career_applications_auth_tenant_all ON public.hr_career_applications
      FOR ALL TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_group_or_hr_admin())
          OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT public.current_external_agency_id()) IS NULL
        AND (
          (SELECT public.is_jwt_group_or_hr_admin())
          OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
          OR UPPER(COALESCE(company_id::text, '')) = UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), ''))
        )
      );
    $pol$;
  END IF;
END $$;

-- Reload PostgREST schema & privilege cache
SELECT pg_notify('pgrst', 'reload schema');

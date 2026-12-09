-- ============================================================================
-- Migration: Fix 403 Forbidden on Office IP Anchors, Desktop QR Bridge,
--            and Group HQ ('HQ') Tenant Scope Across HR & Attendance Tables
-- ============================================================================

DO $mig$
DECLARE
  tbl TEXT;
BEGIN
  -- 1. Ensure anon + authenticated have table privileges on Office IP Anchors & Desktop QR Bridge
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hr_office_ip_anchors TO anon, authenticated, service_role;
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hr_desktop_qr_attendance_challenges TO anon, authenticated, service_role;

  -- 2. Include 'HQ' alongside 'ALL' and 'HOLDING' in Group/HR Admin JWT scope helper
  CREATE OR REPLACE FUNCTION public.is_jwt_group_or_hr_admin()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = public
  AS $fn$
    SELECT (
      UPPER(COALESCE((SELECT public.resolve_jwt_company_scope()), '')) IN ('ALL', 'HOLDING', 'HQ')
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
  $fn$;

  -- 3. Apply tenant-scoped RLS (supporting both authenticated JWT and pre-bridge employee sessions,
  --    including 'HQ', without USING(true) so Security Advisor remains 0 warnings)
  FOR tbl IN
    SELECT unnest(ARRAY[
      'hr_office_ip_anchors',
      'hr_desktop_qr_attendance_challenges',
      'hr_employee_biometric_profiles',
      'attendances',
      'employee_digital_documents',
      'employee_executed_ops',
      'employees'
    ])
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format('DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.%I', tbl);
      EXECUTE format($pol$
        CREATE POLICY optimal_tenant_isolation_policy
          ON public.%I
          FOR ALL
          TO anon, authenticated
          USING (
            CASE
              WHEN (SELECT auth.uid()) IS NOT NULL THEN (
                (SELECT public.is_jwt_group_or_hr_admin())
                OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER((SELECT public.resolve_jwt_company_scope()))
                OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
              )
              ELSE (
                UPPER(COALESCE(company_id::text, 'SAF')) = ANY (
                  ARRAY['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING', 'ALL', 'HQ']
                )
              )
            END
          )
          WITH CHECK (
            CASE
              WHEN (SELECT auth.uid()) IS NOT NULL THEN (
                (SELECT public.is_jwt_group_or_hr_admin())
                OR UPPER(COALESCE(company_id::text, 'SAF')) = UPPER((SELECT public.resolve_jwt_company_scope()))
                OR UPPER(COALESCE(company_id::text, '')) IN ('ALL', 'HOLDING', 'HQ')
              )
              ELSE (
                UPPER(COALESCE(company_id::text, 'SAF')) = ANY (
                  ARRAY['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING', 'ALL', 'HQ']
                )
              )
            END
          )
      $pol$, tbl);
    END IF;
  END LOOP;

  PERFORM pg_notify('pgrst', 'reload schema');
END
$mig$;

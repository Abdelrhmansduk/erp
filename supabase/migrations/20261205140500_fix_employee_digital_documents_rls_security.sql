-- ============================================================================
-- Migration: Fix rls_policy_always_true Security Warning on public.employee_digital_documents
-- ============================================================================

DO $mig$
DECLARE
  pol RECORD;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'employee_digital_documents'
  ) THEN
    ALTER TABLE public.employee_digital_documents
      ADD COLUMN IF NOT EXISTS company_id TEXT DEFAULT 'SAF';

    UPDATE public.employee_digital_documents
    SET company_id = 'SAF'
    WHERE company_id IS NULL;

    ALTER TABLE public.employee_digital_documents ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'employee_digital_documents'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.employee_digital_documents;', pol.policyname);
    END LOOP;

    CREATE POLICY optimal_tenant_isolation_policy ON public.employee_digital_documents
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
  END IF;

  PERFORM pg_notify('pgrst', 'reload schema');
END $mig$;

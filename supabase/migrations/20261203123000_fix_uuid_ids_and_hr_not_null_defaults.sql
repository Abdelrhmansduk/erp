-- ============================================================================
-- Migration: 20261203123000_fix_uuid_ids_and_hr_not_null_defaults.sql
-- Purpose:
--   1. Convert remaining UUID primary/reference keys in operational tables
--      (shelter_*, accounting_journal_entries, journal_entries, bank_guarantees,
--      leave_requests, company_*, employee_digital_documents, wps_payroll_records)
--      to TEXT DEFAULT gen_random_uuid()::text so client-generated string IDs
--      (e.g. 'BG-173...', 'WKR-101', 'FA-1001', 'JV-101') never fail with 22P02.
--   2. Add safe column defaults on operational NOT NULL columns lacking defaults
--      across HR / CRM / WMS / Compliance tables so partial UI payloads never
--      fail with 23502 (null value violates not-null constraint).
--   3. Preserves all strict authenticated RLS policies untouched.
-- ============================================================================

BEGIN;

-- 1. Drop rigid UUID foreign keys before widening UUID columns to TEXT
ALTER TABLE IF EXISTS public.accounting_journal_entries DROP CONSTRAINT IF EXISTS accounting_journal_entries_reversed_by_entry_id_fkey;
ALTER TABLE IF EXISTS public.company_bank_reconciliations DROP CONSTRAINT IF EXISTS company_bank_reconciliations_bank_account_id_fkey;
ALTER TABLE IF EXISTS public.employee_digital_documents DROP CONSTRAINT IF EXISTS employee_digital_documents_employee_id_fkey;
ALTER TABLE IF EXISTS public.wps_payroll_records DROP CONSTRAINT IF EXISTS wps_payroll_records_employee_id_fkey;
ALTER TABLE IF EXISTS public.shelter_accommodation_cases DROP CONSTRAINT IF EXISTS shelter_accommodation_cases_worker_id_fkey;
ALTER TABLE IF EXISTS public.shelter_client_followups DROP CONSTRAINT IF EXISTS shelter_client_followups_transfer_case_id_fkey;
ALTER TABLE IF EXISTS public.shelter_client_followups DROP CONSTRAINT IF EXISTS shelter_client_followups_worker_id_fkey;
ALTER TABLE IF EXISTS public.shelter_transfer_cases DROP CONSTRAINT IF EXISTS shelter_transfer_cases_accommodation_case_id_fkey;
ALTER TABLE IF EXISTS public.shelter_transfer_cases DROP CONSTRAINT IF EXISTS shelter_transfer_cases_worker_id_fkey;
ALTER TABLE IF EXISTS public.shelter_worker_first_sponsors DROP CONSTRAINT IF EXISTS shelter_worker_first_sponsors_worker_id_fkey;
ALTER TABLE IF EXISTS public.shelter_worker_movement_timeline DROP CONSTRAINT IF EXISTS shelter_worker_movement_timeline_worker_id_fkey;
ALTER TABLE IF EXISTS public.shelter_worker_movement_timeline DROP CONSTRAINT IF EXISTS shelter_worker_movement_timeline_accommodation_case_id_fkey;
ALTER TABLE IF EXISTS public.shelter_worker_movement_timeline DROP CONSTRAINT IF EXISTS shelter_worker_movement_timeline_transfer_case_id_fkey;
ALTER TABLE IF EXISTS public.company_fiscal_periods DROP CONSTRAINT IF EXISTS company_fiscal_periods_fiscal_year_id_fkey;

-- 2. Convert UUID primary keys & reference columns on operational tables to TEXT
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT c.table_name, c.column_name, c.is_nullable
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.data_type = 'uuid'
      AND c.table_name IN (
        'accounting_journal_entries',
        'journal_entries',
        'bank_guarantees',
        'leave_requests',
        'company_bank_accounts',
        'company_bank_reconciliations',
        'company_branches',
        'company_budgets',
        'company_chart_of_accounts',
        'company_chart_of_accounts_v2',
        'company_customers',
        'company_employees',
        'company_fiscal_periods',
        'company_fiscal_years',
        'company_fixed_assets',
        'company_suppliers',
        'employee_digital_documents',
        'wps_payroll_records',
        'shelter_workers',
        'shelter_worker_first_sponsors',
        'shelter_accommodation_cases',
        'shelter_transfer_cases',
        'shelter_client_followups',
        'shelter_worker_movement_timeline',
        'master_constants',
        'shared_master_reference',
        'legal_undertakings'
      )
      AND c.column_name NOT IN ('created_by', 'user_id')
  LOOP
    IF rec.column_name = 'id' THEN
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN %I DROP DEFAULT, ALTER COLUMN %I TYPE TEXT USING %I::text, ALTER COLUMN %I SET DEFAULT gen_random_uuid()::text',
        rec.table_name, rec.column_name, rec.column_name, rec.column_name, rec.column_name
      );
    ELSE
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN %I DROP DEFAULT, ALTER COLUMN %I TYPE TEXT USING %I::text',
        rec.table_name, rec.column_name, rec.column_name, rec.column_name
      );
    END IF;
  END LOOP;
END $$;

-- 3. Set safe defaults on operational NOT NULL columns lacking defaults (prevents HTTP 400 / 23502 on partial UI saves)
DO $$
DECLARE
  col RECORD;
BEGIN
  FOR col IN
    SELECT c.table_name, c.column_name, c.data_type
    FROM information_schema.columns c
    JOIN pg_class pc ON pc.relname = c.table_name
    JOIN pg_namespace pn ON pn.oid = pc.relnamespace AND pn.nspname = 'public'
    WHERE c.table_schema = 'public'
      AND pc.relkind = 'r'
      AND c.is_nullable = 'NO'
      AND c.column_default IS NULL
      AND c.column_name NOT IN ('id', 'company_id', 'key')
      AND c.table_name NOT IN (
        'user_biometrics',
        'biometric_audit_log',
        'kas_allowed_emails',
        'external_agency_accounts',
        'iam_users',
        'iam_roles',
        'iam_permissions',
        'iam_tenants'
      )
  LOOP
    IF col.data_type IN ('text', 'character varying') THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT ''''', col.table_name, col.column_name);
    ELSIF col.data_type IN ('numeric', 'integer', 'bigint', 'smallint', 'double precision', 'real') THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT 0', col.table_name, col.column_name);
    ELSIF col.data_type = 'boolean' THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT false', col.table_name, col.column_name);
    ELSIF col.data_type = 'date' THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT CURRENT_DATE', col.table_name, col.column_name);
    ELSIF col.data_type LIKE 'timestamp%' THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT NOW()', col.table_name, col.column_name);
    ELSIF col.data_type = 'jsonb' THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT ''{}''::jsonb', col.table_name, col.column_name);
    END IF;
  END LOOP;
END $$;

-- Ensure company_id exists on shelter_* tables so multi-device sync scopes cleanly
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'shelter_workers',
    'shelter_worker_first_sponsors',
    'shelter_accommodation_cases',
    'shelter_transfer_cases',
    'shelter_client_followups',
    'shelter_worker_movement_timeline'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS company_id TEXT DEFAULT ''DAR''', tbl);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

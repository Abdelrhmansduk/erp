-- ============================================================================
-- Migration: 20261221153000_anonymize_hr_account_and_signatures.sql
-- Purpose: Remove Reem's personal name from the HR@kas.sa account and HR
--          signatures/defaults while preserving the HR@kas.sa account active.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'kas_allowed_emails' AND column_name = 'full_name_ar'
  ) THEN
    UPDATE public.kas_allowed_emails
    SET
      full_name_ar = 'إدارة الموارد البشرية',
      full_name_en = 'Human Resources Department'
    WHERE LOWER(email) = 'hr@kas.sa' OR id = 'KAS-EMP-004';
  ELSIF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'kas_allowed_emails' AND column_name = 'name_ar'
  ) THEN
    EXECUTE $sql$
      UPDATE public.kas_allowed_emails
      SET
        name_ar = 'إدارة الموارد البشرية',
        name_en = 'Human Resources Department'
      WHERE LOWER(email) = 'hr@kas.sa' OR id = 'KAS-EMP-004'
    $sql$;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'employees'
  ) THEN
    UPDATE public.employees
    SET name = 'إدارة الموارد البشرية'
    WHERE id = 'KAS-EMP-004' OR LOWER(COALESCE(email, '')) = 'hr@kas.sa';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'hr_official_emails'
  ) THEN
    ALTER TABLE public.hr_official_emails
      ALTER COLUMN signatory_name_ar SET DEFAULT 'إدارة الموارد البشرية',
      ALTER COLUMN sent_by SET DEFAULT 'إدارة الموارد البشرية (HR@kas.sa)';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'hr_helpdesk_tickets'
  ) THEN
    ALTER TABLE public.hr_helpdesk_tickets
      ALTER COLUMN assigned_to_name SET DEFAULT 'إدارة الموارد البشرية',
      ALTER COLUMN assigned_to_email SET DEFAULT 'hr@kas.sa';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'hr_official_circulars'
  ) THEN
    ALTER TABLE public.hr_official_circulars
      ALTER COLUMN published_by_email SET DEFAULT 'hr@kas.sa';
  END IF;
END $$;

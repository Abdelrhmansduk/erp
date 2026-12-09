-- ============================================================================
-- Migration: Add Registered Device IP, Browser, OS & Fingerprint Columns
-- Target Tables: public.attendances, public.hr_employee_biometric_profiles, public.activity_logs
-- ============================================================================

DO $mig$
BEGIN
  -- 1. public.attendances: store real client IP, browser, device & network location per punch
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'attendances') THEN
    ALTER TABLE public.attendances
      ADD COLUMN IF NOT EXISTS ip_address TEXT,
      ADD COLUMN IF NOT EXISTS browser_info TEXT,
      ADD COLUMN IF NOT EXISTS device_info TEXT,
      ADD COLUMN IF NOT EXISTS device_fingerprint TEXT,
      ADD COLUMN IF NOT EXISTS network_location TEXT;
  END IF;

  -- 2. public.hr_employee_biometric_profiles: store registered device fingerprint & last IP/browser
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'hr_employee_biometric_profiles') THEN
    ALTER TABLE public.hr_employee_biometric_profiles
      ADD COLUMN IF NOT EXISTS last_ip_address TEXT,
      ADD COLUMN IF NOT EXISTS last_browser_info TEXT,
      ADD COLUMN IF NOT EXISTS last_device_info TEXT,
      ADD COLUMN IF NOT EXISTS registered_device_fingerprint TEXT;
  END IF;

  -- 3. public.activity_logs: store browser, device & fingerprint alongside ip_address
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'activity_logs') THEN
    ALTER TABLE public.activity_logs
      ADD COLUMN IF NOT EXISTS browser_info TEXT,
      ADD COLUMN IF NOT EXISTS device_info TEXT,
      ADD COLUMN IF NOT EXISTS device_fingerprint TEXT;
  END IF;

  PERFORM pg_notify('pgrst', 'reload schema');
END
$mig$;

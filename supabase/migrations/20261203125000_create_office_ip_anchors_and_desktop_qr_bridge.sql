-- ============================================================================
-- Migration: Trusted Office Desktop IP Anchors, Wide-Angle AI Office Scene Columns,
--            and Desktop-to-Phone Rolling QR Attendance Bridge
-- ============================================================================

DO $mig$
BEGIN
  -- 1. Trusted Office Desktop IP Anchors (1st Desktop PC Reference per Company/Branch)
  CREATE TABLE IF NOT EXISTS public.hr_office_ip_anchors (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    branch_name TEXT NOT NULL DEFAULT 'الفرع الرئيسي',
    office_ip_address TEXT NOT NULL,
    desktop_fingerprint TEXT,
    desktop_os_browser TEXT,
    registered_by_email TEXT,
    registered_by_name TEXT,
    strict_same_building_mode BOOLEAN NOT NULL DEFAULT true,
    disable_auto_overtime_same_building BOOLEAN NOT NULL DEFAULT true,
    is_active BOOLEAN NOT NULL DEFAULT true,
    payload JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS idx_hr_office_ip_anchors_company
    ON public.hr_office_ip_anchors (company_id, is_active);

  ALTER TABLE public.hr_office_ip_anchors ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.hr_office_ip_anchors;
  CREATE POLICY optimal_tenant_isolation_policy
    ON public.hr_office_ip_anchors
    FOR ALL
    TO authenticated
    USING ((SELECT auth.role()) = 'authenticated')
    WITH CHECK ((SELECT auth.role()) = 'authenticated');

  -- 2. Real-Time Desktop-to-Phone Rolling QR Attendance Bridge
  CREATE TABLE IF NOT EXISTS public.hr_desktop_qr_attendance_challenges (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    employee_key TEXT NOT NULL,
    employee_email TEXT NOT NULL,
    employee_name TEXT NOT NULL,
    direction TEXT NOT NULL DEFAULT 'CHECK_IN',
    desktop_ip TEXT NOT NULL,
    desktop_fingerprint TEXT,
    desktop_browser TEXT,
    challenge_secret TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    verified_at TIMESTAMPTZ,
    phone_ip TEXT,
    phone_device_info TEXT,
    phone_fingerprint TEXT,
    office_snapshot_hash TEXT,
    office_snapshot_data_url TEXT,
    office_scene_verdict_ar TEXT,
    office_scene_objects JSONB DEFAULT '[]'::jsonb,
    expires_at TIMESTAMPTZ NOT NULL,
    payload JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS idx_hr_desktop_qr_challenges_emp
    ON public.hr_desktop_qr_attendance_challenges (employee_key, status, created_at DESC);

  ALTER TABLE public.hr_desktop_qr_attendance_challenges ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.hr_desktop_qr_attendance_challenges;
  CREATE POLICY optimal_tenant_isolation_policy
    ON public.hr_desktop_qr_attendance_challenges
    FOR ALL
    TO authenticated
    USING ((SELECT auth.role()) = 'authenticated')
    WITH CHECK ((SELECT auth.role()) = 'authenticated');

  -- Enable Realtime notifications on hr_desktop_qr_attendance_challenges safely
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'hr_desktop_qr_attendance_challenges'
     )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.hr_desktop_qr_attendance_challenges;
  END IF;

  -- 3. Add Office IP Match & AI Office Scene Verification columns to public.attendances
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'attendances') THEN
    ALTER TABLE public.attendances
      ADD COLUMN IF NOT EXISTS office_ip_matched BOOLEAN,
      ADD COLUMN IF NOT EXISTS office_scene_verified BOOLEAN,
      ADD COLUMN IF NOT EXISTS office_scene_verdict TEXT,
      ADD COLUMN IF NOT EXISTS office_scene_objects JSONB;
  END IF;

  PERFORM pg_notify('pgrst', 'reload schema');
END
$mig$;

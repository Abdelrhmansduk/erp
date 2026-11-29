-- ============================================================================
-- KAS Enterprise ERP — Hardened Server-Side WebAuthn Biometrics & Audit Log
-- Migration: 20261129000000_webauthn_biometrics_rls_and_audit.sql
-- ============================================================================

-- 1. Ensure `public.user_biometrics` exists & extend with full FIDO2 cryptographic & revocation columns
CREATE TABLE IF NOT EXISTS public.user_biometrics (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  user_id TEXT,
  email TEXT NOT NULL,
  credential_id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  device_name TEXT DEFAULT 'Windows Hello / TouchID',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_biometrics
  ADD COLUMN IF NOT EXISTS sign_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS public_key_alg INTEGER NOT NULL DEFAULT -7,
  ADD COLUMN IF NOT EXISTS user_handle TEXT,
  ADD COLUMN IF NOT EXISTS rp_id TEXT,
  ADD COLUMN IF NOT EXISTS biometric_type TEXT DEFAULT 'Touch ID (بصمة إصبع)',
  ADD COLUMN IF NOT EXISTS authenticator_type TEXT DEFAULT 'generic-biometric',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'نشط',
  ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_by TEXT;

-- Enforce globally unique WebAuthn credential_id across all employees
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_biometrics_credential_id_uniq
  ON public.user_biometrics (credential_id)
  WHERE credential_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_biometrics_email_active
  ON public.user_biometrics (lower(email), status)
  WHERE revoked_at IS NULL;

-- 2. Strict Row Level Security on `public.user_biometrics`
--    - SELECT: Only the credential owner (`auth.jwt() ->> 'email'`) or designated IAM Admins
--    - INSERT / UPDATE / DELETE: DENIED for `anon` and `authenticated` roles
--      (ALL writes/revocations happen exclusively via Cloudflare Edge Worker using `service_role`)
ALTER TABLE public.user_biometrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_biometrics_select_owner_or_iam" ON public.user_biometrics;
DROP POLICY IF EXISTS "user_biometrics_no_client_insert" ON public.user_biometrics;
DROP POLICY IF EXISTS "user_biometrics_no_client_update" ON public.user_biometrics;
DROP POLICY IF EXISTS "user_biometrics_no_client_delete" ON public.user_biometrics;

CREATE POLICY "user_biometrics_select_owner_or_iam"
  ON public.user_biometrics
  FOR SELECT
  TO authenticated
  USING (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN (
      'khalid@kas.sa',
      'a.salif.dev@kas.sa',
      'm.alqahtani@kas.sa',
      'm.alshammari@kas.sa',
      'h.alsalim@kas.sa',
      'hani@kas.sa'
    )
  );

-- Explicitly block client-side mutation (service_role bypasses RLS safely on Edge Worker)
CREATE POLICY "user_biometrics_no_client_insert"
  ON public.user_biometrics
  FOR INSERT
  TO authenticated, anon
  WITH CHECK (false);

CREATE POLICY "user_biometrics_no_client_update"
  ON public.user_biometrics
  FOR UPDATE
  TO authenticated, anon
  USING (false)
  WITH CHECK (false);

CREATE POLICY "user_biometrics_no_client_delete"
  ON public.user_biometrics
  FOR DELETE
  TO authenticated, anon
  USING (false);

-- 3. Immutable Server-Side Biometric Audit Log (`public.biometric_audit_log`)
CREATE TABLE IF NOT EXISTS public.biometric_audit_log (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  email TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('enroll', 'enroll_rejected', 'login_success', 'login_rejected', 'revoke')),
  credential_id TEXT,
  device_name TEXT,
  reason TEXT,
  ip_address TEXT,
  colo TEXT DEFAULT 'EDGE',
  actor_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_biometric_audit_log_email_created
  ON public.biometric_audit_log (lower(email), created_at DESC);

ALTER TABLE public.biometric_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "biometric_audit_select_owner_or_iam" ON public.biometric_audit_log;
DROP POLICY IF EXISTS "biometric_audit_no_client_write" ON public.biometric_audit_log;

CREATE POLICY "biometric_audit_select_owner_or_iam"
  ON public.biometric_audit_log
  FOR SELECT
  TO authenticated
  USING (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN (
      'khalid@kas.sa',
      'a.salif.dev@kas.sa',
      'm.alqahtani@kas.sa',
      'm.alshammari@kas.sa',
      'h.alsalim@kas.sa',
      'hani@kas.sa'
    )
  );

CREATE POLICY "biometric_audit_no_client_write"
  ON public.biometric_audit_log
  FOR ALL
  TO authenticated, anon
  USING (false)
  WITH CHECK (false);

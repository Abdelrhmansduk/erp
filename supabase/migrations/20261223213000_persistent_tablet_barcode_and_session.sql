-- =============================================================================
-- Migration: 20261223213000_persistent_tablet_barcode_and_session.sql
-- Purpose:
--   1. Guarantee permanent, non-changing QR barcodes (`permanent_code`) for
--      each Hospitality Tablet (`hosp_devices`) so viewing, printing, or
--      re-scanning a tablet's barcode NEVER rotates the code or invalidates
--      printed QR cards unless an administrator explicitly requests rotation
--      (`p_force_rotate = TRUE`) or revokes the device.
--   2. Guarantee zero-disconnect persistent tablet sessions (`active_token` on
--      `service_role`-only `hosp_device_secrets`) so re-scanning the barcode,
--      reloading a Home-Screen PWA shortcut with `?pair=...`, or opening across
--      Safari and iPadOS standalone WebApp shares the same active device token
--      without kicking off or disconnecting the live tablet.
--   3. Preserve zero Supabase Security Advisor warnings (0025 / 0028 / 0029):
--      every `SECURITY DEFINER` RPC in `public` has `EXECUTE` revoked from
--      `PUBLIC, anon, authenticated` and granted strictly to `service_role`.
-- =============================================================================

BEGIN;

-- 1. Extend internal `service_role`-only `hosp_device_secrets` table
ALTER TABLE public.hosp_device_secrets
  ADD COLUMN IF NOT EXISTS active_token TEXT,
  ADD COLUMN IF NOT EXISTS permanent_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS hosp_device_secrets_permanent_code_uidx
  ON public.hosp_device_secrets (permanent_code)
  WHERE permanent_code IS NOT NULL;

-- Ensure `hosp_device_secrets` remains completely hidden from `anon` & `authenticated`
ALTER TABLE public.hosp_device_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hosp_device_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.hosp_device_secrets TO service_role;

-- 2. Upgrade `hosp_admin_issue_pairing_code` to return a stable permanent 10-year barcode
--    by default (`p_force_rotate = FALSE`), preserving any active connected tablet session.
DROP FUNCTION IF EXISTS public.hosp_admin_issue_pairing_code(UUID);
DROP FUNCTION IF EXISTS public.hosp_admin_issue_pairing_code(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.hosp_admin_issue_pairing_code(UUID, TEXT, TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.hosp_admin_issue_pairing_code(
  p_device_id UUID,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL,
  p_force_rotate BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device        public.hosp_devices;
  v_settings      public.hosp_company_settings;
  v_secret        public.hosp_device_secrets;
  v_active        INT;
  v_alphabet      CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes         BYTEA;
  v_code          TEXT := '';
  v_expires       TIMESTAMPTZ := now() + interval '10 years';
  i               INT;
BEGIN
  SELECT * INTO v_device FROM public.hosp_devices WHERE id = p_device_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: device not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT app_rls.hosp_actor_can_manage(v_device.company_id, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_device.company_id
      USING ERRCODE = '42501';
  END IF;

  IF v_device.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'hosp: device is revoked; create a new device instead' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
  IF NOT v_settings.enabled THEN
    RAISE EXCEPTION 'hosp: hospitality service is disabled for this company' USING ERRCODE = '22023';
  END IF;

  IF v_device.paired_at IS NULL THEN
    SELECT count(*) INTO v_active
      FROM public.hosp_devices
     WHERE company_id = v_device.company_id AND paired_at IS NOT NULL AND revoked_at IS NULL;
    IF v_active >= v_settings.max_devices THEN
      RAISE EXCEPTION 'hosp: device limit reached (% of %)', v_active, v_settings.max_devices
        USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT * INTO v_secret FROM public.hosp_device_secrets WHERE device_id = v_device.id FOR UPDATE;

  -- Reuse existing permanent barcode when not explicitly rotating
  IF NOT COALESCE(p_force_rotate, FALSE) AND v_secret.permanent_code IS NOT NULL AND length(v_secret.permanent_code) = 12 THEN
    INSERT INTO public.hosp_pairing_codes (device_id, code_hash, expires_at)
    VALUES (v_device.id, public.hosp_hash_secret(v_secret.permanent_code), v_expires)
    ON CONFLICT (code_hash) DO UPDATE
      SET expires_at = EXCLUDED.expires_at;

    RETURN jsonb_build_object(
      'code', v_secret.permanent_code,
      'expires_at', v_expires,
      'is_permanent', TRUE
    );
  END IF;

  -- If force-rotating, expire any old pairing codes for this device without dropping active_token
  IF COALESCE(p_force_rotate, FALSE) THEN
    UPDATE public.hosp_pairing_codes
       SET expires_at = now() - interval '1 second'
     WHERE device_id = v_device.id AND expires_at > now();
  END IF;

  -- Allocate a fresh 12-char permanent barcode
  LOOP
    v_code := '';
    v_bytes := extensions.gen_random_bytes(12);
    FOR i IN 0..11 LOOP
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.hosp_device_secrets WHERE permanent_code = v_code
    ) AND NOT EXISTS (
      SELECT 1 FROM public.hosp_pairing_codes WHERE code_hash = public.hosp_hash_secret(v_code)
    );
  END LOOP;

  -- Persist permanent_code while keeping any existing active_token intact (never disconnects a live tablet!)
  IF v_secret.device_id IS NOT NULL THEN
    UPDATE public.hosp_device_secrets
       SET permanent_code = v_code
     WHERE device_id = v_device.id;
  ELSE
    v_secret.active_token := public.hosp_random_key(32);
    INSERT INTO public.hosp_device_secrets (device_id, token_hash, active_token, permanent_code)
    VALUES (v_device.id, public.hosp_hash_secret(v_secret.active_token), v_secret.active_token, v_code);
  END IF;

  INSERT INTO public.hosp_pairing_codes (device_id, code_hash, expires_at)
  VALUES (v_device.id, public.hosp_hash_secret(v_code), v_expires)
  ON CONFLICT (code_hash) DO UPDATE
    SET expires_at = EXCLUDED.expires_at;

  PERFORM public.hosp_write_audit(
    v_device.company_id,
    'hosp_devices',
    v_device.id,
    CASE WHEN COALESCE(p_force_rotate, FALSE) THEN 'rotate_pairing_code' ELSE 'issue_pairing_code' END,
    NULL,
    jsonb_build_object('is_permanent', TRUE, 'force_rotate', COALESCE(p_force_rotate, FALSE)),
    NULL,
    NULL,
    p_actor_email
  );

  RETURN jsonb_build_object(
    'code', v_code,
    'expires_at', v_expires,
    'is_permanent', TRUE
  );
END;
$$;

REVOKE ALL ON FUNCTION public.hosp_admin_issue_pairing_code(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_admin_issue_pairing_code(UUID, TEXT, TEXT, BOOLEAN) TO service_role;

-- 3. Upgrade `hosp_pair_device` so scanning/re-opening the permanent barcode NEVER expires
--    and REUSES `active_token` so connected tablets never disconnect.
CREATE OR REPLACE FUNCTION public.hosp_pair_device(
  p_code TEXT,
  p_app_version TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code       public.hosp_pairing_codes;
  v_secret     public.hosp_device_secrets;
  v_device     public.hosp_devices;
  v_settings   public.hosp_company_settings;
  v_active     INT;
  v_token      TEXT;
  v_norm       TEXT;
  v_device_id  UUID;
BEGIN
  v_norm := public.hosp_normalize_pairing_code(p_code);
  IF length(v_norm) <> 12 THEN
    RAISE EXCEPTION 'hosp: invalid pairing code' USING ERRCODE = '28000';
  END IF;

  -- Check permanent barcode on hosp_device_secrets first, or valid non-expired hosp_pairing_codes
  SELECT * INTO v_secret
    FROM public.hosp_device_secrets
   WHERE permanent_code = v_norm
   FOR UPDATE;

  IF FOUND THEN
    v_device_id := v_secret.device_id;
    UPDATE public.hosp_pairing_codes
       SET used_at = COALESCE(used_at, now())
     WHERE device_id = v_device_id
       AND code_hash = public.hosp_hash_secret(v_norm);
  ELSE
    SELECT * INTO v_code
      FROM public.hosp_pairing_codes
     WHERE code_hash = public.hosp_hash_secret(v_norm)
     FOR UPDATE;

    IF NOT FOUND OR v_code.expires_at < now() THEN
      RAISE EXCEPTION 'hosp: pairing code expired or already used' USING ERRCODE = '28000';
    END IF;

    v_device_id := v_code.device_id;
    UPDATE public.hosp_pairing_codes
       SET used_at = COALESCE(used_at, now())
     WHERE id = v_code.id;

    SELECT * INTO v_secret
      FROM public.hosp_device_secrets
     WHERE device_id = v_device_id
     FOR UPDATE;
  END IF;

  SELECT * INTO v_device FROM public.hosp_devices WHERE id = v_device_id FOR UPDATE;
  IF NOT FOUND OR v_device.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'hosp: device revoked' USING ERRCODE = '28000';
  END IF;

  -- Enforce company max_devices when pairing an unpaired device for the first time
  IF v_device.paired_at IS NULL THEN
    SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_device.company_id;
    SELECT count(*) INTO v_active
      FROM public.hosp_devices
     WHERE company_id = v_device.company_id AND paired_at IS NOT NULL AND revoked_at IS NULL;
    IF v_settings.company_id IS NOT NULL AND v_active >= v_settings.max_devices THEN
      RAISE EXCEPTION 'hosp: device limit reached (% of %)', v_active, v_settings.max_devices
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Reuse active_token when valid so already-connected tablets/PWA containers NEVER disconnect!
  IF v_secret.active_token IS NOT NULL
     AND length(v_secret.active_token) >= 32
     AND v_secret.token_hash = public.hosp_hash_secret(v_secret.active_token) THEN
    v_token := v_secret.active_token;
  ELSE
    v_token := public.hosp_random_key(32);
  END IF;

  INSERT INTO public.hosp_device_secrets (device_id, token_hash, active_token, permanent_code)
  VALUES (
    v_device.id,
    public.hosp_hash_secret(v_token),
    v_token,
    COALESCE(v_secret.permanent_code, v_norm)
  )
  ON CONFLICT (device_id) DO UPDATE
    SET token_hash = EXCLUDED.token_hash,
        active_token = EXCLUDED.active_token,
        permanent_code = COALESCE(public.hosp_device_secrets.permanent_code, EXCLUDED.permanent_code);

  PERFORM set_config('hosp.internal', 'on', TRUE);
  UPDATE public.hosp_devices
     SET paired_at = COALESCE(paired_at, now()),
         last_seen_at = now(),
         app_version = COALESCE(LEFT(p_app_version, 40), app_version)
   WHERE id = v_device.id;
  PERFORM set_config('hosp.internal', 'off', TRUE);

  PERFORM public.hosp_write_audit(
    v_device.company_id,
    'hosp_devices',
    v_device.id,
    'pair',
    NULL,
    jsonb_build_object('app_version', LEFT(p_app_version, 40), 'persistent_barcode', TRUE),
    v_device.id
  );

  RETURN jsonb_build_object(
    'device_token', v_token,
    'permanent_code', COALESCE(v_secret.permanent_code, v_norm)
  ) || public.hosp_device_bootstrap(v_token, p_app_version);
END;
$$;

REVOKE ALL ON FUNCTION public.hosp_pair_device(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_pair_device(TEXT, TEXT) TO service_role;

-- 4. Ensure `hosp_admin_revoke_device` invalidates all permanent & temporary codes immediately
CREATE OR REPLACE FUNCTION public.hosp_admin_revoke_device(
  p_device_id UUID,
  p_reason TEXT DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device public.hosp_devices;
BEGIN
  SELECT * INTO v_device FROM public.hosp_devices WHERE id = p_device_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: device not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT app_rls.hosp_actor_can_manage(v_device.company_id, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_device.company_id
      USING ERRCODE = '42501';
  END IF;
  IF v_device.revoked_at IS NOT NULL THEN
    RETURN;
  END IF;

  DELETE FROM public.hosp_device_secrets WHERE device_id = v_device.id;
  UPDATE public.hosp_pairing_codes
     SET expires_at = now() - interval '1 second'
   WHERE device_id = v_device.id AND expires_at > now();

  PERFORM set_config('hosp.internal', 'on', TRUE);
  UPDATE public.hosp_devices
     SET revoked_at = now(), revoke_reason = LEFT(p_reason, 300)
   WHERE id = v_device.id;
  PERFORM set_config('hosp.internal', 'off', TRUE);

  PERFORM public.hosp_write_audit(
    v_device.company_id,
    'hosp_devices',
    v_device.id,
    'revoke',
    LEFT(p_reason, 300),
    '{}'::jsonb,
    NULL,
    NULL,
    p_actor_email
  );
END;
$$;

REVOKE ALL ON FUNCTION public.hosp_admin_revoke_device(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_admin_revoke_device(UUID, TEXT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- =============================================================================
-- Migration: 20261215040000_fix_hospitality_media_bucket_listing_policy.sql
-- Purpose  : Resolve Supabase Security Advisor `0025_public_bucket_allows_listing`
--            (`public_bucket_allows_listing` on `hospitality-media`).
-- Details  :
--   - Public buckets (`storage.buckets.public = TRUE`) serve direct object URLs
--     (`/storage/v1/object/public/hospitality-media/<COMPANY>/<uuid>.webp`)
--     natively without any `SELECT` policy on `storage.objects`.
--   - Image uploads in `uploadHospitalityImage` use unique UUID paths with
--     `upsert: false`, which requires only the `INSERT` policy
--     (`hosp_media_manager_insert`).
--   - Dropping `hosp_media_public_read` blocks bucket directory enumeration
--     (`.list()`) completely and eliminates Advisor warning `0025`.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS hosp_media_public_read ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS hosp_media_manager_select ON storage.objects';
  END IF;
END;
$$;

COMMIT;

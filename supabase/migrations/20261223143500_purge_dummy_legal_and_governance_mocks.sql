-- =============================================================================
-- Migration: 20261223143500_purge_dummy_legal_and_governance_mocks.sql
-- Purpose  :
--   Permanently remove legacy demo/mock simulation records from
--   `public.legal_undertakings` (`SIGN-2026-001`..`SIGN-2026-005`,
--   `SA-COMPLIANCE-*`, fake usernames `admin`, `abdelfattah_ops`,
--   `fahad_shelter`, `mohammed`, `sara_crm`) and legacy governance demo IDs,
--   preserving 100% of real `@kas.sa` employee undertakings and real operations.
-- =============================================================================

BEGIN;

DELETE FROM public.legal_undertakings
WHERE id IN (
  'SIGN-2026-001',
  'SIGN-2026-002',
  'SIGN-2026-003',
  'SIGN-2026-004',
  'SIGN-2026-005'
)
OR compliance_hash IN (
  'SA-COMPLIANCE-ADMIN-8821',
  'SA-COMPLIANCE-OPS-9932',
  'SA-COMPLIANCE-SHL-4102',
  'SA-COMPLIANCE-FIN-7719',
  'SA-COMPLIANCE-CRM-5520'
)
OR COALESCE(signature_data_url, '') LIKE 'BIOMETRIC_TOUCH_ID_AUTHORIZED_177219%'
OR LOWER(COALESCE(payload->>'username', '')) IN (
  'admin',
  'abdelfattah_ops',
  'fahad_shelter',
  'mohammed',
  'sara_crm'
);

DELETE FROM public.activity_logs
WHERE id IN ('LOG-9001', 'LOG-9002', 'LOG-9003', 'LOG-9004', 'LOG-9005', 'LOG-9006');

DELETE FROM public.branch_communications
WHERE id IN ('m-1', 'm-2', 'm-3', 'tr-101', 'tr-102');

DELETE FROM public.group_dispatches
WHERE id IN ('d-1', 'd-2', 'd-3');

DELETE FROM public.unified_correspondence
WHERE id IN ('MEMO-101', 'MEMO-102', 'MEMO-103', 'MEMO-104');

DELETE FROM public.website_visitors
WHERE id IN ('VIS-101', 'VIS-102', 'VIS-103', 'VIS-104', 'VIS-105');

COMMIT;

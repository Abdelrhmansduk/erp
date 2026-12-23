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

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'legal_undertakings'
  ) THEN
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
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'activity_logs'
  ) THEN
    DELETE FROM public.activity_logs
    WHERE id IN ('LOG-9001', 'LOG-9002', 'LOG-9003', 'LOG-9004', 'LOG-9005', 'LOG-9006');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'branch_communications'
  ) THEN
    DELETE FROM public.branch_communications
    WHERE id IN ('m-1', 'm-2', 'm-3', 'tr-101', 'tr-102');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'group_dispatches'
  ) THEN
    DELETE FROM public.group_dispatches
    WHERE id IN ('d-1', 'd-2', 'd-3');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'unified_correspondence'
  ) THEN
    DELETE FROM public.unified_correspondence
    WHERE id IN ('MEMO-101', 'MEMO-102', 'MEMO-103', 'MEMO-104');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'website_visitors'
  ) THEN
    DELETE FROM public.website_visitors
    WHERE id IN ('VIS-101', 'VIS-102', 'VIS-103', 'VIS-104', 'VIS-105');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'visitor_cv_requests'
  ) THEN
    DELETE FROM public.visitor_cv_requests
    WHERE id IN ('CV-1', 'CV-2', 'CV-3');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'external_recruitment_offices'
  ) THEN
    DELETE FROM public.external_recruitment_offices
    WHERE id IN ('OFF-PH-01', 'OFF-ET-02', 'OFF-IN-03', 'OFF-101', 'OFF-102', 'OFF-103', 'OFF-104', 'OFF-105', 'OFF-106');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'external_office_users'
  ) THEN
    DELETE FROM public.external_office_users
    WHERE id IN ('OU-01', 'OU-02');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'external_office_files'
  ) THEN
    DELETE FROM public.external_office_files
    WHERE id IN ('OF-01', 'OF-02');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'dispatches'
  ) THEN
    DELETE FROM public.dispatches
    WHERE id IN ('DISP-01', 'DISP-02', 'disp-1');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'contract_extensions'
  ) THEN
    DELETE FROM public.contract_extensions WHERE id IN ('EXT-01');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'contract_returns'
  ) THEN
    DELETE FROM public.contract_returns WHERE id IN ('RET-01');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'contract_insurance'
  ) THEN
    DELETE FROM public.contract_insurance WHERE id IN ('INS-01', 'INS-02', 'INS-03');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'rent_packages'
  ) THEN
    DELETE FROM public.rent_packages WHERE id IN ('PKG-01', 'PKG-02', 'PKG-03', 'PKG-04');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'rent_contracts'
  ) THEN
    DELETE FROM public.rent_contracts WHERE id IN ('rent-1', 'rent-2');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'sent_messages'
  ) THEN
    DELETE FROM public.sent_messages
    WHERE id IN ('MSG-901', 'MSG-902', 'MSG-903', 'MSG-904', 'MSG-905', 'KAS-MSG-901', 'KAS-MSG-902', 'KAS-MSG-903');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'shelter_records'
  ) THEN
    DELETE FROM public.shelter_records WHERE id IN ('SH-2026-001', 'SH-2026-002', 'SH-2026-003');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'shelter_medical_checks'
  ) THEN
    DELETE FROM public.shelter_medical_checks WHERE id IN ('MED-01', 'MED-02', 'MED-03');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'shelter_catering_logs'
  ) THEN
    DELETE FROM public.shelter_catering_logs WHERE id IN ('CAT-01', 'CAT-02');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ecommerce_stores'
  ) THEN
    DELETE FROM public.ecommerce_stores
    WHERE id IN ('STR-SALLA-01', 'STR-ZID-02', 'STR-SHOPIFY-03', 'STR-WOO-04', 'STR-MOYASAR-05');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ecommerce_orders'
  ) THEN
    DELETE FROM public.ecommerce_orders
    WHERE id IN ('EORD-9912', 'EORD-9911', 'EORD-9910', 'EORD-9909');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'travel_flights'
  ) THEN
    DELETE FROM public.travel_flights WHERE id IN ('FL-801', 'FL-802', 'FL-803');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'travel_airport_receptions'
  ) THEN
    DELETE FROM public.travel_airport_receptions
    WHERE id IN ('REC-RUH-01', 'REC-JED-02', 'REC-RUH-03', 'REC-DMM-04');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ms_project_tasks'
  ) THEN
    DELETE FROM public.ms_project_tasks WHERE id IN ('MSP-101', 'MSP-102', 'MSP-103');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'hr_custodies'
  ) THEN
    DELETE FROM public.hr_custodies WHERE id IN ('CUST-01', 'CUST-02', 'CUST-03', 'CUST-04');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'financial_requests'
  ) THEN
    DELETE FROM public.financial_requests WHERE id IN ('FIN-01', 'FIN-02', 'FIN-03');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ats_candidates'
  ) THEN
    DELETE FROM public.ats_candidates
    WHERE id IN ('CND-8801', 'CND-8802', 'CND-8803', 'CND-8804', 'cand-1', 'cand-2', 'cand-3');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'cost_centers'
  ) THEN
    UPDATE public.cost_centers
    SET manager_name = 'إدارة القسم المختص'
    WHERE manager_name IN ('فهد العتيبي', 'محمد مصطفى', 'سهام الشاذلي');
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

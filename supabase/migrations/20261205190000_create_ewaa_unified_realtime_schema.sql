-- =====================================================================================
-- Unified Ewaa Housing Operations Schema + Real-Time Bi-Directional Sync Publication
-- Powers both `kas-erp.com` (Main ERP Shelter Suite) and `ewaa.kas-erp.com` / `housing.kas-erp.com`
-- so ANY edit in either portal reflects automatically and instantaneously in the other.
-- =====================================================================================

CREATE TABLE IF NOT EXISTS public.ewaa_journey_evidences (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text DEFAULT 'DAR'::text,
  worker_id text NOT NULL,
  worker_name text DEFAULT ''::text,
  passport_number text DEFAULT ''::text,
  journey_number integer DEFAULT 1,
  stage_key text DEFAULT ''::text,
  requirement_key text DEFAULT ''::text,
  requirement_label_ar text DEFAULT ''::text,
  verification_status text DEFAULT 'uploaded_pending_review'::text, -- missing | uploaded_pending_review | verified
  official_reference_no text DEFAULT ''::text,
  file_name text DEFAULT ''::text,
  file_mime_type text DEFAULT ''::text,
  file_size_bytes integer DEFAULT 0,
  uploaded_by text DEFAULT ''::text,
  verified_by text,
  verified_at timestamptz,
  notes text DEFAULT ''::text,
  source_portal text DEFAULT 'kas-erp.com'::text,
  payload jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ewaa_Belongings_and_sla_ledger (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text DEFAULT 'DAR'::text,
  worker_id text NOT NULL,
  worker_name text DEFAULT ''::text,
  passport_number text DEFAULT ''::text,
  journey_number integer DEFAULT 1,
  belongings_json jsonb DEFAULT '[]'::jsonb,
  handed_over_keys text[] DEFAULT ARRAY[]::text[],
  cash_amount_sar numeric DEFAULT 0,
  passport_custody_holder text DEFAULT 'unknown'::text,
  health_priority_flag boolean DEFAULT false,
  health_priority_note text DEFAULT ''::text,
  stage_entered_at timestamptz DEFAULT now(),
  housing_entered_at timestamptz DEFAULT now(),
  sla_paused boolean DEFAULT false,
  sla_pause_reason text DEFAULT ''::text,
  sla_paused_by text,
  sla_paused_at timestamptz,
  closed_housing_verified boolean DEFAULT false,
  departure_confirmed boolean DEFAULT false,
  departure_flight_no text DEFAULT ''::text,
  departure_date text DEFAULT ''::text,
  return_report_ref text DEFAULT ''::text,
  source_portal text DEFAULT 'kas-erp.com'::text,
  payload jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ewaa_azhelha_cases (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  case_code text DEFAULT ''::text,
  company_id text DEFAULT 'DAR'::text,
  office_code text DEFAULT 'SAF'::text,
  worker_id text NOT NULL,
  worker_name text DEFAULT ''::text,
  passport_number text DEFAULT ''::text,
  customer_name text DEFAULT ''::text,
  customer_phone text DEFAULT ''::text,
  contract_ref_no text DEFAULT ''::text,
  confirmed_handover_date text NOT NULL,
  guarantee_90_ends_at text DEFAULT ''::text,
  relationship_24m_ends_at text DEFAULT ''::text,
  service_category text DEFAULT 'متابعة تجربة وتوجيه'::text,
  insurer_name text DEFAULT ''::text,
  claim_status text DEFAULT 'لا توجد مطالبة تأمينية'::text,
  specialist_name text DEFAULT ''::text,
  status text DEFAULT 'نشطة تحت المتابعة'::text,
  notes text DEFAULT ''::text,
  source_portal text DEFAULT 'kas-erp.com'::text,
  payload jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ewaa_audit_logs (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text DEFAULT 'DAR'::text,
  worker_id text DEFAULT ''::text,
  worker_name text DEFAULT ''::text,
  action_type text NOT NULL,
  stage_from text DEFAULT ''::text,
  stage_to text DEFAULT ''::text,
  actor_name text DEFAULT ''::text,
  actor_email text DEFAULT ''::text,
  source_portal text DEFAULT 'kas-erp.com'::text,
  summary_ar text DEFAULT ''::text,
  payload jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

-- Normalize lowercase table name if PostgreSQL folded identifier
ALTER TABLE public.ewaa_journey_evidences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ewaa_belongings_and_sla_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ewaa_azhelha_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ewaa_audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
BEGIN
  -- Shared group-wide shelter/ewaa policy so both `kas-erp.com` and `ewaa.kas-erp.com` sync seamlessly
  FOREACH t IN ARRAY ARRAY[
    'ewaa_journey_evidences',
    'ewaa_belongings_and_sla_ledger',
    'ewaa_azhelha_cases',
    'ewaa_audit_logs',
    'shelter_workers',
    'shelter_accommodation_cases',
    'shelter_transfer_cases',
    'shelter_client_followups',
    'shelter_worker_movement_timeline',
    'shelter_worker_first_sponsors'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "ewaa_unified_cross_portal_sync_policy" ON public.%I', t);
    EXECUTE format(
      $pol$
      CREATE POLICY "ewaa_unified_cross_portal_sync_policy"
      ON public.%I
      FOR ALL
      TO anon, authenticated
      USING (
        upper(COALESCE(company_id, 'DAR')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
      )
      WITH CHECK (
        upper(COALESCE(company_id, 'DAR')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
      )
      $pol$,
      t
    );

    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END $$;

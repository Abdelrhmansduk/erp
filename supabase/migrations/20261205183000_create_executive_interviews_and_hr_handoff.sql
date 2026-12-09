-- =====================================================================================
-- Isolated Executive Interview System (Khalid, Nasser, Hani) + Optional Ordered HR Handoff
-- Strictly separated from HR (`hr@kas.sa` cannot read or modify `executive_interview_*`).
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.is_jwt_executive_interview_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')) = ANY (
    ARRAY[
      'khalid@kas.sa',
      'n.alshetwi@kas.sa',
      'hani@kas.sa',
      'a.salif.dev@kas.sa',
      'khalid@kas-erp.com',
      'n.alshetwi@kas-erp.com',
      'hani@kas-erp.com',
      'a.salif.dev@kas-erp.com'
    ]
  );
$$;

CREATE TABLE IF NOT EXISTS public.executive_interview_schedules (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text DEFAULT 'HQ'::text,
  title text DEFAULT ''::text,
  file_name text DEFAULT ''::text,
  config jsonb DEFAULT '{}'::jsonb,
  candidates jsonb DEFAULT '[]'::jsonb,
  stages jsonb DEFAULT '[]'::jsonb,
  active_stage_id text DEFAULT ''::text,
  payload jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.executive_interview_eval_templates (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text DEFAULT 'HQ'::text,
  type_code text DEFAULT 'EXECUTIVE_COMMITTEE'::text,
  title_ar text DEFAULT ''::text,
  source_document_name text,
  questions_weight_percent numeric DEFAULT 60,
  questions jsonb DEFAULT '[]'::jsonb,
  general_criteria jsonb DEFAULT '[]'::jsonb,
  payload jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.executive_interview_archive_bank (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text DEFAULT 'HQ'::text,
  title text DEFAULT ''::text,
  source_batch_id text,
  file_name text DEFAULT ''::text,
  interview_date text DEFAULT ''::text,
  stages_count integer DEFAULT 1,
  total_candidates_count integer DEFAULT 0,
  qualified_count integer DEFAULT 0,
  waitlist_count integer DEFAULT 0,
  rejected_count integer DEFAULT 0,
  pending_count integer DEFAULT 0,
  evaluated_count integer DEFAULT 0,
  cv_attached_count integer DEFAULT 0,
  closing_notes text DEFAULT ''::text,
  stages jsonb DEFAULT '[]'::jsonb,
  banked_candidates jsonb DEFAULT '[]'::jsonb,
  archived_at timestamptz DEFAULT now(),
  payload jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.executive_interview_trash_bin (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text DEFAULT 'HQ'::text,
  kind text DEFAULT 'single_candidate'::text,
  title_ar text DEFAULT ''::text,
  subtitle_ar text DEFAULT ''::text,
  deleted_count integer DEFAULT 1,
  source_batch_id text,
  source_batch_title text,
  source_stage_id text,
  source_stage_name_ar text,
  candidates_payload jsonb,
  stage_payload jsonb,
  batch_payload jsonb,
  bank_entry_payload jsonb,
  deleted_at timestamptz DEFAULT now(),
  payload jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.executive_to_hr_interview_handoffs (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  reference_no text DEFAULT ''::text,
  company_id text DEFAULT 'ALL'::text,
  executive_batch_id text DEFAULT ''::text,
  executive_batch_title text DEFAULT ''::text,
  executive_stage_name text DEFAULT ''::text,
  hr_target_batch_id text DEFAULT ''::text,
  sent_by_name text DEFAULT ''::text,
  sent_by_email text DEFAULT ''::text,
  status_scope text DEFAULT 'MATCH_ACTIVE_VIEW'::text,
  order_mode text DEFAULT 'keep_original'::text,
  candidates_count integer DEFAULT 0,
  qualified_count integer DEFAULT 0,
  waitlist_count integer DEFAULT 0,
  rejected_count integer DEFAULT 0,
  pending_count integer DEFAULT 0,
  delivered_to_hr_portal boolean DEFAULT true,
  delivered_via_email boolean DEFAULT false,
  executive_notes text DEFAULT ''::text,
  ordered_candidates jsonb DEFAULT '[]'::jsonb,
  hr_status text DEFAULT 'واردة بانتظار المراجعة'::text,
  payload jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.executive_interview_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executive_interview_eval_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executive_interview_archive_bank ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executive_interview_trash_bin ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executive_to_hr_interview_handoffs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'executive_interview_schedules',
    'executive_interview_eval_templates',
    'executive_interview_archive_bank',
    'executive_interview_trash_bin'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "strict_executive_interview_isolation_policy" ON public.%I', t);
    EXECUTE format(
      $pol$
      CREATE POLICY "strict_executive_interview_isolation_policy"
      ON public.%I
      FOR ALL
      TO anon, authenticated
      USING (
        CASE
          WHEN (SELECT auth.uid()) IS NOT NULL THEN (SELECT public.is_jwt_executive_interview_member())
          ELSE upper(COALESCE(company_id, 'HQ')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
        END
      )
      WITH CHECK (
        CASE
          WHEN (SELECT auth.uid()) IS NOT NULL THEN (SELECT public.is_jwt_executive_interview_member())
          ELSE upper(COALESCE(company_id, 'HQ')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
        END
      )
      $pol$,
      t
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS "executive_hr_handoff_shared_policy" ON public.executive_to_hr_interview_handoffs;
CREATE POLICY "executive_hr_handoff_shared_policy"
ON public.executive_to_hr_interview_handoffs
FOR ALL
TO anon, authenticated
USING (
  CASE
    WHEN (SELECT auth.uid()) IS NOT NULL THEN (
      (SELECT public.is_jwt_executive_interview_member())
      OR (SELECT public.is_jwt_group_or_hr_admin())
    )
    ELSE upper(COALESCE(company_id, 'ALL')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
  END
)
WITH CHECK (
  CASE
    WHEN (SELECT auth.uid()) IS NOT NULL THEN (
      (SELECT public.is_jwt_executive_interview_member())
      OR (SELECT public.is_jwt_group_or_hr_admin())
    )
    ELSE upper(COALESCE(company_id, 'ALL')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
  END
);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.executive_to_hr_interview_handoffs;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

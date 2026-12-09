-- ============================================================================
-- Migration: 20261130000000_ai_recruitment_voice_agent_and_crm_rls_fix.sql
-- Purpose:
--   1. Security Fix: Remove permissive `rls_auth_all_*` policies and `anon`
--      grants introduced on the 10 CRM & Marketing tables in migrations
--      20261122000000 and 20261122020000, restoring strict InitPlan-optimized
--      `optimal_tenant_isolation_policy` (preserving `company_id = 'all'`
--      access for corporate marketing & group executives).
--   2. Recruitment AI Voice Agent Schema:
--      - public.ai_voice_calls
--      - public.ai_call_cv_matches
--      - public.ai_cv_waitlist
--      - public.ai_voice_dnc_list
--      with covering indexes, FK indexes, and strict tenant-isolated RLS.
-- ============================================================================

-- ============================================================================
-- PART A: FIX PERMISSIVE CRM RLS POLICIES & REVOKE ANON ACCESS
-- ============================================================================

REVOKE ALL ON
  public.crm_marketing_campaigns,
  public.crm_leads,
  public.crm_lead_activities,
  public.crm_content_calendar,
  public.crm_promo_referrals,
  public.crm_csat_surveys,
  public.crm_group_websites,
  public.crm_site_analytics_events,
  public.crm_site_seo_audits,
  public.crm_ai_usage_ledger
FROM anon;

DO $$
DECLARE
  crm_tbl TEXT;
BEGIN
  FOREACH crm_tbl IN ARRAY ARRAY[
    'crm_marketing_campaigns',
    'crm_leads',
    'crm_lead_activities',
    'crm_content_calendar',
    'crm_promo_referrals',
    'crm_csat_surveys',
    'crm_group_websites',
    'crm_site_analytics_events',
    'crm_site_seo_audits',
    'crm_ai_usage_ledger'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', crm_tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'rls_auth_all_' || crm_tbl, crm_tbl);
    EXECUTE format('DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.%I;', crm_tbl);

    EXECUTE format(
      $pol$
      CREATE POLICY optimal_tenant_isolation_policy ON public.%I
        FOR ALL TO authenticated
        USING (
          company_id::text = (SELECT COALESCE(auth.jwt() -> 'app_metadata' ->> 'company_id', 'SAF'))
          OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id')) = 'all'
          OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'role')) IN (
            'رئيس مجلس الإدارة',
            'رئيس المجموعة',
            'مدير نظام',
            'مدير تنفيذي',
            'مطور النظام'
          )
        )
        WITH CHECK (
          company_id::text = (SELECT COALESCE(auth.jwt() -> 'app_metadata' ->> 'company_id', 'SAF'))
          OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id')) = 'all'
          OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'role')) IN (
            'رئيس مجلس الإدارة',
            'رئيس المجموعة',
            'مدير نظام',
            'مدير تنفيذي',
            'مطور النظام'
          )
        );
      $pol$,
      crm_tbl
    );
  END LOOP;
END $$;

-- ============================================================================
-- PART B: RECRUITMENT AI VOICE AGENT TABLES
-- ============================================================================

-- 1. AI Voice Calls Audit & Transcript Ledger
CREATE TABLE IF NOT EXISTS public.ai_voice_calls (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  direction TEXT NOT NULL DEFAULT 'inbound' CHECK (direction IN ('inbound', 'outbound')),
  caller_phone_masked TEXT NOT NULL,
  caller_phone_hash TEXT NOT NULL,
  client_id TEXT,
  lead_id TEXT REFERENCES public.crm_leads(id) ON DELETE SET NULL,
  persona TEXT NOT NULL DEFAULT 'noura' CHECK (persona IN ('faris', 'noura')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL DEFAULT 'info_only' CHECK (
    outcome IN (
      'matched',
      'soft_hold',
      'transferred',
      'info_only',
      'opt_out',
      'no_match_waitlist',
      'abandoned'
    )
  ),
  sentiment_score NUMERIC(5,2),
  extracted_requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
  transcript_ar TEXT NOT NULL DEFAULT '',
  ai_summary TEXT NOT NULL DEFAULT '',
  transferred_to_email TEXT,
  disclosure_played BOOLEAN NOT NULL DEFAULT true,
  cost_sar NUMERIC(10,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Per-Call Matched CVs & Conversion Attribution
CREATE TABLE IF NOT EXISTS public.ai_call_cv_matches (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  call_id TEXT NOT NULL REFERENCES public.ai_voice_calls(id) ON DELETE CASCADE,
  cv_id TEXT NOT NULL,
  cv_code TEXT,
  match_score INTEGER NOT NULL DEFAULT 0,
  rank INTEGER NOT NULL DEFAULT 1,
  relaxed_filters TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  sent_via_whatsapp BOOLEAN NOT NULL DEFAULT false,
  soft_held BOOLEAN NOT NULL DEFAULT false,
  converted_order_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Smart Back-in-Stock CV Waitlist
CREATE TABLE IF NOT EXISTS public.ai_cv_waitlist (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  lead_id TEXT REFERENCES public.crm_leads(id) ON DELETE SET NULL,
  phone_masked TEXT NOT NULL,
  phone_hash TEXT,
  requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'notified', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. CST & PDPL Do-Not-Call (DNC) Hash Registry
CREATE TABLE IF NOT EXISTS public.ai_voice_dnc_list (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  phone_hash TEXT NOT NULL,
  reason TEXT,
  source TEXT NOT NULL DEFAULT 'voice_opt_out' CHECK (
    source IN ('voice_opt_out', 'manual', 'consent_revoked')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_ai_voice_dnc_company_phone UNIQUE (company_id, phone_hash)
);

-- ============================================================================
-- PART C: COMPOSITE & FOREIGN-KEY COVERING INDEXES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_ai_voice_calls_company_created
  ON public.ai_voice_calls (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_voice_calls_lead_id
  ON public.ai_voice_calls (lead_id);
CREATE INDEX IF NOT EXISTS idx_ai_voice_calls_client_id
  ON public.ai_voice_calls (client_id);
CREATE INDEX IF NOT EXISTS idx_ai_voice_calls_phone_hash
  ON public.ai_voice_calls (company_id, caller_phone_hash);

CREATE INDEX IF NOT EXISTS idx_ai_call_cv_matches_company_created
  ON public.ai_call_cv_matches (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_call_cv_matches_call_id
  ON public.ai_call_cv_matches (call_id, rank ASC);
CREATE INDEX IF NOT EXISTS idx_ai_call_cv_matches_cv_id
  ON public.ai_call_cv_matches (cv_id);

CREATE INDEX IF NOT EXISTS idx_ai_cv_waitlist_company_created
  ON public.ai_cv_waitlist (company_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_cv_waitlist_lead_id
  ON public.ai_cv_waitlist (lead_id);

CREATE INDEX IF NOT EXISTS idx_ai_voice_dnc_company_created
  ON public.ai_voice_dnc_list (company_id, created_at DESC);

-- ============================================================================
-- PART D: STRICT TENANT RLS & AUTHENTICATED-ONLY GRANTS
-- ============================================================================

REVOKE ALL ON
  public.ai_voice_calls,
  public.ai_call_cv_matches,
  public.ai_cv_waitlist,
  public.ai_voice_dnc_list
FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.ai_voice_calls,
  public.ai_call_cv_matches,
  public.ai_cv_waitlist,
  public.ai_voice_dnc_list
TO authenticated;

DO $$
DECLARE
  voice_tbl TEXT;
BEGIN
  FOREACH voice_tbl IN ARRAY ARRAY[
    'ai_voice_calls',
    'ai_call_cv_matches',
    'ai_cv_waitlist',
    'ai_voice_dnc_list'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', voice_tbl);
    EXECUTE format('DROP POLICY IF EXISTS optimal_tenant_isolation_policy ON public.%I;', voice_tbl);

    EXECUTE format(
      $pol$
      CREATE POLICY optimal_tenant_isolation_policy ON public.%I
        FOR ALL TO authenticated
        USING (
          company_id::text = (SELECT COALESCE(auth.jwt() -> 'app_metadata' ->> 'company_id', 'SAF'))
          OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id')) = 'all'
          OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'role')) IN (
            'رئيس مجلس الإدارة',
            'رئيس المجموعة',
            'مدير نظام',
            'مدير تنفيذي',
            'مطور النظام'
          )
        )
        WITH CHECK (
          company_id::text = (SELECT COALESCE(auth.jwt() -> 'app_metadata' ->> 'company_id', 'SAF'))
          OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'company_id')) = 'all'
          OR (SELECT (auth.jwt() -> 'app_metadata' ->> 'role')) IN (
            'رئيس مجلس الإدارة',
            'رئيس المجموعة',
            'مدير نظام',
            'مدير تنفيذي',
            'مطور النظام'
          )
        );
      $pol$,
      voice_tbl
    );
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

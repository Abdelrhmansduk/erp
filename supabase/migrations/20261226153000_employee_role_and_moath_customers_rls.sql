-- ============================================================================
-- 20261226153000_employee_role_and_moath_customers_rls.sql
-- Strict PostgreSQL Row-Level Security (RLS) by Employee Classification:
--  1. Company Isolation: Al-Safeer 22 tables strictly isolated to SAF / Group Executive.
--  2. Moath-Only Marketing & Customers: rec_customers, rec_customer_contacts,
--     rec_complaints (and CRM customer/campaign tables if present) strictly restricted
--     to Moath Abdulkarim Al-Khader (m.alkhader.marketing@kas.sa) + Executive Admins.
--  3. Job-Role Table Isolation: Financial tables restricted to SAF Finance + Executives;
--     Recruitment/ATS tables restricted to SAF Recruitment/ATS + Executives;
--     Shelter tables restricted to Shelter + Executives.
-- ============================================================================

DO $role_rls_migration$
DECLARE
  fin_tbl TEXT;
  moath_tbl TEXT;
  rec_tbl TEXT;
  shl_tbl TEXT;
  crm_tbl TEXT;
BEGIN
  -- 1. Moath-Exclusive Customer & Complaints Tables in Al-Safeer 22-Table Vault
  FOREACH moath_tbl IN ARRAY ARRAY[
    'rec_customers',
    'rec_customer_contacts',
    'rec_complaints'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "alsafeer_saf_only_rls_policy" ON public.%I;', moath_tbl);
    EXECUTE format('DROP POLICY IF EXISTS "alsafeer_moath_and_exec_only_rls" ON public.%I;', moath_tbl);
    EXECUTE format(
      $pol$
      CREATE POLICY "alsafeer_moath_and_exec_only_rls"
      ON public.%I
      FOR ALL
      TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND (
          lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')) IN (
            'm.alkhader.marketing@kas.sa',
            'khalid@kas.sa',
            'hani@kas.sa',
            'n.alshetwi@kas.sa',
            'a.salif.dev@kas.sa'
          )
          OR lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) = 'executive'
        )
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND (
          lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')) IN (
            'm.alkhader.marketing@kas.sa',
            'khalid@kas.sa',
            'hani@kas.sa',
            'n.alshetwi@kas.sa',
            'a.salif.dev@kas.sa'
          )
          OR lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) = 'executive'
        )
      )
      $pol$,
      moath_tbl
    );
  END LOOP;

  -- 2. SAF Financial & Accounting Tables (SAF Finance Accountants + Executive Admins ONLY)
  FOREACH fin_tbl IN ARRAY ARRAY[
    'rec_contract_liquidity',
    'rec_general_vouchers',
    'rec_revenues_expenses',
    'rec_financial_records',
    'rec_contract_cancellations',
    'rec_delay_penalties'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "alsafeer_saf_only_rls_policy" ON public.%I;', fin_tbl);
    EXECUTE format('DROP POLICY IF EXISTS "alsafeer_saf_finance_role_rls" ON public.%I;', fin_tbl);
    EXECUTE format(
      $pol$
      CREATE POLICY "alsafeer_saf_finance_role_rls"
      ON public.%I
      FOR ALL
      TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND (
          lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')) IN (
            'khalid@kas.sa',
            'hani@kas.sa',
            'n.alshetwi@kas.sa',
            'a.salif.dev@kas.sa'
          )
          OR lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) = 'executive'
          OR (
            COALESCE(
              UPPER(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id', '')),
              UPPER(NULLIF((SELECT auth.jwt()) -> 'user_metadata' ->> 'company_id', '')),
              ''
            ) = 'SAF'
            AND lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) = 'finance'
          )
        )
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND (
          lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')) IN (
            'khalid@kas.sa',
            'hani@kas.sa',
            'n.alshetwi@kas.sa',
            'a.salif.dev@kas.sa'
          )
          OR lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) = 'executive'
          OR (
            COALESCE(
              UPPER(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id', '')),
              UPPER(NULLIF((SELECT auth.jwt()) -> 'user_metadata' ->> 'company_id', '')),
              ''
            ) = 'SAF'
            AND lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) = 'finance'
          )
        )
      )
      $pol$,
      fin_tbl
    );
  END LOOP;

  -- 3. SAF Shelter & Residents Tables (Group Shelter / Executive Admins ONLY)
  FOREACH shl_tbl IN ARRAY ARRAY[
    'rec_housing_shelters',
    'rec_housing_residents'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "alsafeer_saf_only_rls_policy" ON public.%I;', shl_tbl);
    EXECUTE format('DROP POLICY IF EXISTS "alsafeer_saf_shelter_role_rls" ON public.%I;', shl_tbl);
    EXECUTE format(
      $pol$
      CREATE POLICY "alsafeer_saf_shelter_role_rls"
      ON public.%I
      FOR ALL
      TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND COALESCE(
          UPPER(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id', '')),
          UPPER(NULLIF((SELECT auth.jwt()) -> 'user_metadata' ->> 'company_id', '')),
          ''
        ) IN ('SAF', 'ALL', 'HOLDING', 'HQ')
        AND lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) IN ('executive', 'shelter')
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND COALESCE(
          UPPER(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id', '')),
          UPPER(NULLIF((SELECT auth.jwt()) -> 'user_metadata' ->> 'company_id', '')),
          ''
        ) IN ('SAF', 'ALL', 'HOLDING', 'HQ')
        AND lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) IN ('executive', 'shelter')
      )
      $pol$,
      shl_tbl
    );
  END LOOP;

  -- 4. Remaining SAF Operational / Recruitment / ATS / HR Tables (Strict SAF/ALL + Department Gate)
  FOREACH rec_tbl IN ARRAY ARRAY[
    'rec_branches',
    'rec_foreign_agents',
    'rec_mediation_offers',
    'rec_employee_productivity',
    'rec_mediation_contracts',
    'rec_contract_followups',
    'rec_contract_warranties',
    'rec_contract_alternatives',
    'rec_applicants',
    'rec_visas',
    'rec_arrivals'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "alsafeer_saf_only_rls_policy" ON public.%I;', rec_tbl);
    EXECUTE format('DROP POLICY IF EXISTS "alsafeer_saf_ops_role_rls" ON public.%I;', rec_tbl);
    EXECUTE format(
      $pol$
      CREATE POLICY "alsafeer_saf_ops_role_rls"
      ON public.%I
      FOR ALL
      TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND COALESCE(
          UPPER(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id', '')),
          UPPER(NULLIF((SELECT auth.jwt()) -> 'user_metadata' ->> 'company_id', '')),
          ''
        ) IN ('SAF', 'ALL', 'HOLDING', 'HQ')
        AND (
          lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')) = 'm.alkhader.marketing@kas.sa'
          OR lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) IN (
            'executive', 'recruitment', 'ats', 'hr', 'shelter'
          )
        )
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND COALESCE(
          UPPER(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id', '')),
          UPPER(NULLIF((SELECT auth.jwt()) -> 'user_metadata' ->> 'company_id', '')),
          ''
        ) IN ('SAF', 'ALL', 'HOLDING', 'HQ')
        AND (
          lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')) = 'm.alkhader.marketing@kas.sa'
          OR lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) IN (
            'executive', 'recruitment', 'ats', 'hr', 'shelter'
          )
        )
      )
      $pol$,
      rec_tbl
    );
  END LOOP;

  -- 5. Also restrict general ERP CRM / Clients tables (if present in public schema) strictly to Moath + Executive Admins
  FOREACH crm_tbl IN ARRAY ARRAY[
    'clients',
    'crm_leads',
    'crm_marketing_campaigns',
    'crm_promo_referrals',
    'crm_csat_surveys'
  ]
  LOOP
    IF to_regclass('public.' || crm_tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', crm_tbl);
      EXECUTE format('DROP POLICY IF EXISTS "moath_and_exec_only_crm_rls" ON public.%I;', crm_tbl);
      EXECUTE format(
        $pol$
        CREATE POLICY "moath_and_exec_only_crm_rls"
        ON public.%I
        AS RESTRICTIVE
        FOR ALL
        TO authenticated
        USING (
          lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')) IN (
            'm.alkhader.marketing@kas.sa',
            'khalid@kas.sa',
            'hani@kas.sa',
            'n.alshetwi@kas.sa',
            'a.salif.dev@kas.sa'
          )
          OR lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) = 'executive'
        )
        WITH CHECK (
          lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')) IN (
            'm.alkhader.marketing@kas.sa',
            'khalid@kas.sa',
            'hani@kas.sa',
            'n.alshetwi@kas.sa',
            'a.salif.dev@kas.sa'
          )
          OR lower(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'department_id', '')) = 'executive'
        )
        $pol$,
        crm_tbl
      );
    END IF;
  END LOOP;

  PERFORM pg_notify('pgrst', 'reload schema');
END
$role_rls_migration$;

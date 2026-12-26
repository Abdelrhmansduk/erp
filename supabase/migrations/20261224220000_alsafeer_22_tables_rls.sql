-- ============================================================================
-- 20261224220000_alsafeer_22_tables_rls.sql
-- Dedicated Normalized 22-Table Recruitment & Financial Vault Schema
-- Company Scope: SAF ONLY (Al-Safeer Al-Masi Recruitment Co. — Strictly Isolated)
-- Purely Additive (CREATE TABLE IF NOT EXISTS, Zero DROP/DELETE, Strict RLS)
-- ============================================================================

DO $alsafeer_migration$
DECLARE
  tbl TEXT;
BEGIN

CREATE TABLE IF NOT EXISTS public.rec_branches (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  branch_code TEXT NOT NULL,
  branch_name_ar TEXT NOT NULL,
  address_ar TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  mobile TEXT NOT NULL DEFAULT '',
  license_no TEXT NOT NULL DEFAULT '',
  cr_number TEXT NOT NULL DEFAULT '',
  tax_number TEXT NOT NULL DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, branch_name_ar)
);

CREATE TABLE IF NOT EXISTS rec_foreign_agents (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  agent_name TEXT NOT NULL,
  country_ar TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  license_no TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  contracts_count INT NOT NULL DEFAULT 0,
  last_dispatch_date TEXT NOT NULL DEFAULT '',
  confirmed_arrivals INT NOT NULL DEFAULT 0,
  new_contracts INT NOT NULL DEFAULT 0,
  cancelled_contracts INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, agent_name)
);

CREATE TABLE IF NOT EXISTS rec_mediation_offers (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  offer_key TEXT NOT NULL,
  branch_name_ar TEXT NOT NULL DEFAULT 'شركة السفير الماسي للاستقدام',
  nationality_ar TEXT NOT NULL DEFAULT '',
  profession_ar TEXT NOT NULL DEFAULT '',
  worker_type_ar TEXT NOT NULL DEFAULT '',
  prior_experience TEXT NOT NULL DEFAULT '',
  age_range TEXT NOT NULL DEFAULT '',
  religion_ar TEXT NOT NULL DEFAULT '',
  monthly_salary_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  recruitment_cost_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  UNIQUE (company_id, offer_key)
);

CREATE TABLE IF NOT EXISTS rec_employee_productivity (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  employee_name_ar TEXT NOT NULL,
  branch_name_ar TEXT NOT NULL DEFAULT 'شركة السفير الماسي للاستقدام',
  contracts_count INT NOT NULL DEFAULT 0,
  UNIQUE (company_id, employee_name_ar)
);

CREATE TABLE IF NOT EXISTS rec_housing_shelters (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  shelter_category_ar TEXT NOT NULL,
  female_occupancy_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
  male_occupancy_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
  capacity_per_gender INT NOT NULL DEFAULT 100,
  daily_cost_sar NUMERIC(10,2) NOT NULL DEFAULT 0,
  notes_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, shelter_category_ar)
);

CREATE TABLE IF NOT EXISTS rec_housing_residents (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  serial_no TEXT NOT NULL,
  branch_name_ar TEXT NOT NULL DEFAULT 'شركة السفير الماسي للاستقدام',
  worker_name TEXT NOT NULL DEFAULT '',
  shelter_reason_ar TEXT NOT NULL DEFAULT '',
  passport_no TEXT NOT NULL DEFAULT '',
  nationality_ar TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  action_taken_ar TEXT NOT NULL DEFAULT '',
  kingdom_entry_date TEXT NOT NULL DEFAULT '',
  days_in_kingdom INT NOT NULL DEFAULT 0,
  shelter_entry_date TEXT NOT NULL DEFAULT '',
  days_in_shelter INT NOT NULL DEFAULT 0,
  UNIQUE (company_id, serial_no)
);

CREATE TABLE IF NOT EXISTS rec_mediation_contracts (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  contract_no INT NOT NULL,
  musaned_no TEXT NOT NULL DEFAULT '',
  customer_name_ar TEXT NOT NULL DEFAULT '',
  customer_national_id TEXT NOT NULL DEFAULT '',
  customer_mobile TEXT NOT NULL DEFAULT '',
  branch_name_ar TEXT NOT NULL DEFAULT 'شركة السفير الماسي للاستقدام',
  nationality_ar TEXT NOT NULL DEFAULT '',
  profession_ar TEXT NOT NULL DEFAULT '',
  worker_name TEXT NOT NULL DEFAULT '',
  foreign_agent TEXT NOT NULL DEFAULT '',
  visa_no TEXT NOT NULL DEFAULT '',
  created_date TEXT NOT NULL DEFAULT '',
  sign_date TEXT NOT NULL DEFAULT '',
  arrival_date TEXT NOT NULL DEFAULT '',
  status_ar TEXT NOT NULL DEFAULT 'نشط',
  total_amount_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  salary_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_by_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, contract_no)
);
CREATE INDEX IF NOT EXISTS idx_rec_mediation_contracts_company_nat
  ON rec_mediation_contracts (company_id, nationality_ar);

CREATE TABLE IF NOT EXISTS rec_contract_cancellations (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  contract_no INT NOT NULL,
  cancel_timestamp TEXT NOT NULL DEFAULT '',
  customer_name_ar TEXT NOT NULL DEFAULT '',
  cancelled_by_ar TEXT NOT NULL DEFAULT '',
  cancel_reason_ar TEXT NOT NULL DEFAULT '',
  sign_date TEXT NOT NULL DEFAULT '',
  offer_price_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  other_fees_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_amount_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  paid_amount_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  penalty_reason_ar TEXT NOT NULL DEFAULT '',
  penalty_amount_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  visa_status_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, contract_no)
);

CREATE TABLE IF NOT EXISTS rec_delay_penalties (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  row_no INT NOT NULL,
  contract_no INT NOT NULL DEFAULT 0,
  customer_name_ar TEXT NOT NULL DEFAULT '',
  nationality_ar TEXT NOT NULL DEFAULT '',
  worker_type_ar TEXT NOT NULL DEFAULT '',
  sign_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  amount_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  status_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, row_no)
);

CREATE TABLE IF NOT EXISTS rec_contract_liquidity (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  row_no INT NOT NULL,
  contract_no INT NOT NULL DEFAULT 0,
  branch_name_ar TEXT NOT NULL DEFAULT 'شركة السفير الماسي للاستقدام',
  sign_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  contract_type_ar TEXT NOT NULL DEFAULT 'توسط',
  contract_total_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_amount_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  remaining_amount_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  warranty_status_ar TEXT NOT NULL DEFAULT '',
  realized_income_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  realized_liability_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  refunded_amount_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  UNIQUE (company_id, row_no)
);

CREATE TABLE IF NOT EXISTS rec_contract_followups (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  contract_no INT NOT NULL,
  followup_type TEXT NOT NULL DEFAULT 'automatic',
  contract_date TEXT NOT NULL DEFAULT '',
  days_since_created INT NOT NULL DEFAULT 0,
  days_since_update INT NOT NULL DEFAULT 0,
  customer_name_ar TEXT NOT NULL DEFAULT '',
  customer_mobile TEXT NOT NULL DEFAULT '',
  customer_national_id TEXT NOT NULL DEFAULT '',
  visa_no TEXT NOT NULL DEFAULT '',
  nationality_ar TEXT NOT NULL DEFAULT '',
  profession_ar TEXT NOT NULL DEFAULT '',
  worker_name TEXT NOT NULL DEFAULT '',
  foreign_agent TEXT NOT NULL DEFAULT '',
  current_status_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, contract_no)
);

CREATE TABLE IF NOT EXISTS rec_contract_warranties (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  contract_no INT NOT NULL,
  arrival_date TEXT NOT NULL DEFAULT '',
  arrival_confirmed_date TEXT NOT NULL DEFAULT '',
  days_remaining INT NOT NULL DEFAULT 0,
  customer_name_ar TEXT NOT NULL DEFAULT '',
  customer_mobile TEXT NOT NULL DEFAULT '',
  customer_national_id TEXT NOT NULL DEFAULT '',
  visa_no TEXT NOT NULL DEFAULT '',
  nationality_ar TEXT NOT NULL DEFAULT '',
  profession_ar TEXT NOT NULL DEFAULT '',
  arrival_city_ar TEXT NOT NULL DEFAULT '',
  foreign_agent TEXT NOT NULL DEFAULT '',
  agent_cost_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  UNIQUE (company_id, contract_no)
);

CREATE TABLE IF NOT EXISTS rec_contract_alternatives (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  record_seq INT NOT NULL,
  contract_no INT NOT NULL DEFAULT 0,
  customer_name_ar TEXT NOT NULL DEFAULT '',
  worker_name TEXT NOT NULL DEFAULT '',
  foreign_agent TEXT NOT NULL DEFAULT '',
  nationality_ar TEXT NOT NULL DEFAULT '',
  sign_date TEXT NOT NULL DEFAULT '',
  arrival_city_ar TEXT NOT NULL DEFAULT '',
  notes_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, record_seq)
);

CREATE TABLE IF NOT EXISTS rec_customers (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  customer_key TEXT NOT NULL,
  customer_name_ar TEXT NOT NULL,
  national_id TEXT NOT NULL DEFAULT '',
  mobile TEXT NOT NULL DEFAULT '',
  marital_status_ar TEXT NOT NULL DEFAULT '',
  housing_type_ar TEXT NOT NULL DEFAULT '',
  nationality_ar TEXT NOT NULL DEFAULT 'السعودية',
  city_ar TEXT NOT NULL DEFAULT '',
  mediation_contracts_count INT NOT NULL DEFAULT 1,
  rent_contracts_count INT NOT NULL DEFAULT 0,
  complaints_count INT NOT NULL DEFAULT 0,
  source_module TEXT NOT NULL DEFAULT 'AllCustomer',
  UNIQUE (company_id, customer_key)
);
CREATE INDEX IF NOT EXISTS idx_rec_customers_company_nid
  ON rec_customers (company_id, national_id);

CREATE TABLE IF NOT EXISTS rec_customer_contacts (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  contact_seq INT NOT NULL,
  branch_name_ar TEXT NOT NULL DEFAULT 'شركة السفير الماسي للاستقدام',
  customer_name_ar TEXT NOT NULL DEFAULT '',
  contract_no TEXT NOT NULL DEFAULT '',
  contract_type_ar TEXT NOT NULL DEFAULT 'التوسط',
  mobile TEXT NOT NULL DEFAULT '',
  contact_outcome_ar TEXT NOT NULL DEFAULT '',
  created_by_ar TEXT NOT NULL DEFAULT '',
  created_date TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, contact_seq)
);

CREATE TABLE IF NOT EXISTS rec_applicants (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  applicant_key TEXT NOT NULL,
  applicant_no TEXT NOT NULL DEFAULT '',
  worker_name TEXT NOT NULL,
  nationality_ar TEXT NOT NULL DEFAULT '',
  passport_no TEXT NOT NULL DEFAULT '',
  profession_ar TEXT NOT NULL DEFAULT '',
  gender_ar TEXT NOT NULL DEFAULT '',
  age_years INT NOT NULL DEFAULT 0,
  marital_status_ar TEXT NOT NULL DEFAULT '',
  religion_ar TEXT NOT NULL DEFAULT '',
  foreign_agent TEXT NOT NULL DEFAULT '',
  linked_contract_no TEXT NOT NULL DEFAULT '',
  customer_name_ar TEXT NOT NULL DEFAULT '',
  cv_or_arrival_date TEXT NOT NULL DEFAULT '',
  status_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, applicant_key)
);

CREATE TABLE IF NOT EXISTS rec_visas (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  visa_no TEXT NOT NULL,
  contract_no INT NOT NULL DEFAULT 0,
  customer_name_ar TEXT NOT NULL DEFAULT '',
  nationality_ar TEXT NOT NULL DEFAULT '',
  profession_ar TEXT NOT NULL DEFAULT '',
  issue_date TEXT NOT NULL DEFAULT '',
  branch_name_ar TEXT NOT NULL DEFAULT 'شركة السفير الماسي للاستقدام',
  status_ar TEXT NOT NULL DEFAULT 'تم الاصدار',
  UNIQUE (company_id, visa_no, contract_no)
);

CREATE TABLE IF NOT EXISTS rec_arrivals (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  contract_no INT NOT NULL,
  customer_name_ar TEXT NOT NULL DEFAULT '',
  worker_name TEXT NOT NULL DEFAULT '',
  passport_no TEXT NOT NULL DEFAULT '',
  visa_no TEXT NOT NULL DEFAULT '',
  nationality_ar TEXT NOT NULL DEFAULT '',
  profession_ar TEXT NOT NULL DEFAULT '',
  foreign_agent TEXT NOT NULL DEFAULT '',
  arrival_date TEXT NOT NULL DEFAULT '',
  arrival_city_ar TEXT NOT NULL DEFAULT 'الرياض',
  remaining_balance_sar NUMERIC(12,2) NOT NULL DEFAULT 0,
  UNIQUE (company_id, contract_no)
);

CREATE TABLE IF NOT EXISTS rec_complaints (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  complaint_no INT NOT NULL,
  seq_no INT NOT NULL DEFAULT 0,
  record_type_ar TEXT NOT NULL DEFAULT 'شكوى',
  source_ar TEXT NOT NULL DEFAULT '',
  status_en TEXT NOT NULL DEFAULT '',
  created_at_ar TEXT NOT NULL DEFAULT '',
  customer_name_ar TEXT NOT NULL DEFAULT '',
  worker_name TEXT NOT NULL DEFAULT '',
  notes_ar TEXT NOT NULL DEFAULT '',
  resolution_updates_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, complaint_no)
);

CREATE TABLE IF NOT EXISTS rec_general_vouchers (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  voucher_no TEXT NOT NULL,
  branch_name_ar TEXT NOT NULL DEFAULT 'شركة السفير الماسي للاستقدام',
  voucher_type_ar TEXT NOT NULL DEFAULT '',
  amount_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  amount_words_ar TEXT NOT NULL DEFAULT '',
  created_at_str TEXT NOT NULL DEFAULT '',
  contract_no TEXT NOT NULL DEFAULT '',
  notes_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, voucher_no)
);

CREATE TABLE IF NOT EXISTS rec_revenues_expenses (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  row_no INT NOT NULL,
  voucher_no TEXT NOT NULL DEFAULT '',
  voucher_type_ar TEXT NOT NULL DEFAULT '',
  contract_no TEXT NOT NULL DEFAULT '',
  customer_name_ar TEXT NOT NULL DEFAULT '',
  branch_name_ar TEXT NOT NULL DEFAULT 'شركة السفير الماسي للاستقدام',
  vat_flag_ar TEXT NOT NULL DEFAULT '',
  created_at_str TEXT NOT NULL DEFAULT '',
  notes_ar TEXT NOT NULL DEFAULT '',
  cash_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  transfer_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  cheque_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  network_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  UNIQUE (company_id, row_no)
);

CREATE TABLE IF NOT EXISTS rec_financial_records (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL DEFAULT 'SAF',
  record_key TEXT NOT NULL,
  record_category TEXT NOT NULL,
  doc_number TEXT NOT NULL,
  contract_no TEXT NOT NULL DEFAULT '',
  doc_date TEXT NOT NULL DEFAULT '',
  party_name_ar TEXT NOT NULL DEFAULT '',
  payment_channel_ar TEXT NOT NULL DEFAULT '',
  base_amount_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  vat_amount_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_amount_sar NUMERIC(14,2) NOT NULL DEFAULT 0,
  description_ar TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, record_key)
);

  FOREACH tbl IN ARRAY ARRAY[
    'rec_branches',
    'rec_foreign_agents',
    'rec_mediation_offers',
    'rec_employee_productivity',
    'rec_housing_shelters',
    'rec_housing_residents',
    'rec_mediation_contracts',
    'rec_contract_cancellations',
    'rec_delay_penalties',
    'rec_contract_liquidity',
    'rec_contract_followups',
    'rec_contract_warranties',
    'rec_contract_alternatives',
    'rec_customers',
    'rec_customer_contacts',
    'rec_applicants',
    'rec_visas',
    'rec_arrivals',
    'rec_complaints',
    'rec_general_vouchers',
    'rec_revenues_expenses',
    'rec_financial_records'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated, service_role;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "alsafeer_saf_only_rls_policy" ON public.%I;', tbl);
    EXECUTE format(
      $pol$
      CREATE POLICY "alsafeer_saf_only_rls_policy"
      ON public.%I
      FOR ALL
      TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND COALESCE(
          UPPER(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id', '')),
          UPPER(NULLIF((SELECT auth.jwt()) -> 'user_metadata' ->> 'company_id', '')),
          'SAF'
        ) IN ('SAF', 'ALL', 'HOLDING', 'HQ')
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'SAF')) = 'SAF'
        AND COALESCE(
          UPPER(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'company_id', '')),
          UPPER(NULLIF((SELECT auth.jwt()) -> 'user_metadata' ->> 'company_id', '')),
          'SAF'
        ) IN ('SAF', 'ALL', 'HOLDING', 'HQ')
      )
      $pol$,
      tbl
    );
  END LOOP;

  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
  PERFORM pg_notify('pgrst', 'reload schema');
END
$alsafeer_migration$;

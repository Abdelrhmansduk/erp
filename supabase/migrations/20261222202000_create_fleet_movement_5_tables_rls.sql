-- =============================================================================
-- Migration: 20261222202000_create_fleet_movement_5_tables_rls.sql
-- Purpose  :
--   1. Create the 5 operational tables for the Movement, Ansam Al-Raheel
--      Intercity Transport, Amyal Travel Tickets, and 4-Tier Vehicle Fleet
--      Maintenance & Waaie Smart Chip Suite:
--        - public.fleet_vehicles_registry
--        - public.fleet_maintenance_logs
--        - public.movement_worker_schedules
--        - public.movement_ansam_intercity
--        - public.movement_amyal_tickets
--   2. Enforce authenticated Row Level Security (`TO authenticated`, revoking
--      `PUBLIC` and `anon`, wrapping `(SELECT auth.uid())` for initPlan
--      evaluation) with B-tree indexes on lookup and sort columns.
--   3. Register all 5 tables in `supabase_realtime` publication.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.fleet_vehicles_registry (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  vehicle_code text NOT NULL DEFAULT ''::text,
  plate_number text NOT NULL DEFAULT ''::text,
  vin_number text NOT NULL DEFAULT ''::text,
  make_model text NOT NULL DEFAULT ''::text,
  model_year integer NOT NULL DEFAULT 2026,
  vehicle_type text NOT NULL DEFAULT 'فان نقل'::text,
  ownership_category text NOT NULL DEFAULT 'COMPANY'::text,
  maintenance_scope text NOT NULL DEFAULT 'PETROMIN'::text,
  bank_name text NOT NULL DEFAULT ''::text,
  bank_contract_no text NOT NULL DEFAULT ''::text,
  petromin_contract_no text NOT NULL DEFAULT ''::text,
  insurance_company text NOT NULL DEFAULT ''::text,
  insurance_policy_no text NOT NULL DEFAULT ''::text,
  insurance_type text NOT NULL DEFAULT 'شامل'::text,
  insurance_expiry text NOT NULL DEFAULT ''::text,
  mvpi_certificate_no text NOT NULL DEFAULT ''::text,
  mvpi_last_date text NOT NULL DEFAULT ''::text,
  mvpi_expiry text NOT NULL DEFAULT ''::text,
  license_serial_no text NOT NULL DEFAULT ''::text,
  registration_type text NOT NULL DEFAULT 'نقل خاص'::text,
  license_expiry text NOT NULL DEFAULT ''::text,
  waaie_chip_number text NOT NULL DEFAULT ''::text,
  waaie_chip_status text NOT NULL DEFAULT 'نشطة'::text,
  waaie_fuel_type text NOT NULL DEFAULT 'بنزين 91'::text,
  waaie_monthly_limit_sar numeric(12,2) NOT NULL DEFAULT 0,
  waaie_consumed_month_sar numeric(12,2) NOT NULL DEFAULT 0,
  current_odometer_km integer NOT NULL DEFAULT 0,
  next_service_km integer NOT NULL DEFAULT 10000,
  assigned_driver_email text NOT NULL DEFAULT ''::text,
  assigned_driver_name text NOT NULL DEFAULT ''::text,
  assigned_driver_phone text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'نشطة بالخدمة'::text,
  notes text NOT NULL DEFAULT ''::text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fleet_vehicles_registry_company_plate
  ON public.fleet_vehicles_registry (company_id, plate_number);
CREATE INDEX IF NOT EXISTS idx_fleet_vehicles_registry_ownership_maint
  ON public.fleet_vehicles_registry (ownership_category, maintenance_scope);

CREATE TABLE IF NOT EXISTS public.fleet_maintenance_logs (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  order_no text NOT NULL DEFAULT ''::text,
  vehicle_id text NOT NULL DEFAULT ''::text,
  plate_number text NOT NULL DEFAULT ''::text,
  make_model text NOT NULL DEFAULT ''::text,
  maintenance_channel text NOT NULL DEFAULT 'مركز بترومين المعتمد'::text,
  service_type text NOT NULL DEFAULT 'غيار زيت وفلاتر دورية'::text,
  workshop_or_branch_name text NOT NULL DEFAULT ''::text,
  work_order_or_invoice_no text NOT NULL DEFAULT ''::text,
  odometer_km integer NOT NULL DEFAULT 0,
  next_due_km integer NOT NULL DEFAULT 0,
  cost_before_vat numeric(12,2) NOT NULL DEFAULT 0,
  vat_amount numeric(12,2) NOT NULL DEFAULT 0,
  total_cost_sar numeric(12,2) NOT NULL DEFAULT 0,
  driver_name text NOT NULL DEFAULT ''::text,
  service_date text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'مكتمل'::text,
  notes text NOT NULL DEFAULT ''::text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fleet_maintenance_logs_vehicle_date
  ON public.fleet_maintenance_logs (vehicle_id, service_date DESC);

CREATE TABLE IF NOT EXISTS public.movement_worker_schedules (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  schedule_code text NOT NULL DEFAULT ''::text,
  movement_type text NOT NULL DEFAULT 'خروج من السكن -> تسليم عميل'::text,
  recruitment_office_code text NOT NULL DEFAULT 'SAF'::text,
  recruitment_office_name text NOT NULL DEFAULT ''::text,
  worker_name text NOT NULL DEFAULT ''::text,
  nationality text NOT NULL DEFAULT ''::text,
  passport_number text NOT NULL DEFAULT ''::text,
  room_or_file_no text NOT NULL DEFAULT ''::text,
  flight_or_ticket_no text NOT NULL DEFAULT ''::text,
  scheduled_date text NOT NULL DEFAULT ''::text,
  scheduled_time text NOT NULL DEFAULT ''::text,
  origin_location text NOT NULL DEFAULT 'سكن الإيواء الرئيسي - الرياض'::text,
  destination_location text NOT NULL DEFAULT ''::text,
  client_or_recipient_name text NOT NULL DEFAULT ''::text,
  client_or_recipient_phone text NOT NULL DEFAULT ''::text,
  driver_email text NOT NULL DEFAULT ''::text,
  driver_name text NOT NULL DEFAULT ''::text,
  driver_phone text NOT NULL DEFAULT ''::text,
  vehicle_plate text NOT NULL DEFAULT ''::text,
  shelter_supervisor_name text NOT NULL DEFAULT 'مشرفة سكن الإيواء'::text,
  shelter_supervisor_phone text NOT NULL DEFAULT ''::text,
  shelter_prep_status text NOT NULL DEFAULT 'بانتظار الإشعار'::text,
  shelter_alert_sent boolean NOT NULL DEFAULT false,
  shelter_alert_sent_at text NOT NULL DEFAULT ''::text,
  driver_alert_sent boolean NOT NULL DEFAULT false,
  driver_alert_sent_at text NOT NULL DEFAULT ''::text,
  shelter_whatsapp_text text NOT NULL DEFAULT ''::text,
  driver_whatsapp_text text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'مجدول'::text,
  notes text NOT NULL DEFAULT ''::text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_movement_worker_schedules_date_driver
  ON public.movement_worker_schedules (scheduled_date DESC, driver_email);

CREATE TABLE IF NOT EXISTS public.movement_ansam_intercity (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  receipt_no text NOT NULL DEFAULT ''::text,
  worker_name text NOT NULL DEFAULT ''::text,
  nationality text NOT NULL DEFAULT ''::text,
  passport_number text NOT NULL DEFAULT ''::text,
  recruitment_office_code text NOT NULL DEFAULT 'SAF'::text,
  recruitment_office_name text NOT NULL DEFAULT ''::text,
  handed_to_ansam_date text NOT NULL DEFAULT ''::text,
  handed_to_ansam_time text NOT NULL DEFAULT ''::text,
  delivering_driver_name text NOT NULL DEFAULT ''::text,
  departure_city text NOT NULL DEFAULT 'الرياض'::text,
  destination_city text NOT NULL DEFAULT ''::text,
  client_name text NOT NULL DEFAULT ''::text,
  client_phone text NOT NULL DEFAULT ''::text,
  ticket_cost_sar numeric(12,2) NOT NULL DEFAULT 0,
  ansam_status text NOT NULL DEFAULT 'استلمها مكتب أنسام الرحيل (بالطريق)'::text,
  delivered_to_client_at text NOT NULL DEFAULT ''::text,
  linked_schedule_id text NOT NULL DEFAULT ''::text,
  notes text NOT NULL DEFAULT ''::text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_movement_ansam_intercity_office_status
  ON public.movement_ansam_intercity (recruitment_office_code, ansam_status);

CREATE TABLE IF NOT EXISTS public.movement_amyal_tickets (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  ticket_ref text NOT NULL DEFAULT ''::text,
  pnr_code text NOT NULL DEFAULT ''::text,
  ticket_number text NOT NULL DEFAULT ''::text,
  ticket_scope text NOT NULL DEFAULT 'قدوم دولي'::text,
  worker_name text NOT NULL DEFAULT ''::text,
  nationality text NOT NULL DEFAULT ''::text,
  passport_number text NOT NULL DEFAULT ''::text,
  recruitment_office_code text NOT NULL DEFAULT 'SAF'::text,
  recruitment_office_name text NOT NULL DEFAULT ''::text,
  airline text NOT NULL DEFAULT ''::text,
  from_city text NOT NULL DEFAULT ''::text,
  to_city text NOT NULL DEFAULT ''::text,
  flight_date text NOT NULL DEFAULT ''::text,
  flight_time text NOT NULL DEFAULT ''::text,
  ticket_cost_sar numeric(12,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'صادرة ومؤكدة'::text,
  linked_schedule_id text NOT NULL DEFAULT ''::text,
  notes text NOT NULL DEFAULT ''::text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_movement_amyal_tickets_office_date
  ON public.movement_amyal_tickets (recruitment_office_code, flight_date DESC);

CREATE TABLE IF NOT EXISTS public.movement_arrival_flights_matrix (
  id text PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  company_id text NOT NULL DEFAULT 'DAR'::text,
  arrival_date text NOT NULL DEFAULT ''::text,
  day_label text NOT NULL DEFAULT ''::text,
  arrival_time text NOT NULL DEFAULT ''::text,
  airport text NOT NULL DEFAULT 'الرياض'::text,
  flight_number text NOT NULL DEFAULT ''::text,
  nationality text NOT NULL DEFAULT ''::text,
  safir_count integer NOT NULL DEFAULT 0,
  topaz_count integer NOT NULL DEFAULT 0,
  yaqoot_count integer NOT NULL DEFAULT 0,
  rowad_count integer NOT NULL DEFAULT 0,
  total_count integer NOT NULL DEFAULT 0,
  delegate_name text NOT NULL DEFAULT ''::text,
  delegate_email text NOT NULL DEFAULT ''::text,
  delegate_phone text NOT NULL DEFAULT ''::text,
  alert_sent boolean NOT NULL DEFAULT false,
  alert_sent_at text NOT NULL DEFAULT ''::text,
  reception_status text NOT NULL DEFAULT 'مجدولة'::text,
  notes text NOT NULL DEFAULT ''::text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_movement_arrival_matrix_date_airport
  ON public.movement_arrival_flights_matrix (arrival_date ASC, airport);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'fleet_vehicles_registry',
    'fleet_maintenance_logs',
    'movement_worker_schedules',
    'movement_ansam_intercity',
    'movement_amyal_tickets',
    'movement_arrival_flights_matrix'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated, service_role', t);

    EXECUTE format('DROP POLICY IF EXISTS "fleet_movement_authenticated_sync_policy" ON public.%I', t);
    EXECUTE format(
      $pol$
      CREATE POLICY "fleet_movement_authenticated_sync_policy"
      ON public.%I
      FOR ALL
      TO authenticated
      USING (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'DAR')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
      )
      WITH CHECK (
        (SELECT auth.uid()) IS NOT NULL
        AND upper(COALESCE(company_id, 'DAR')) = ANY (ARRAY['SAF','YAQ','TOP','KAS','DAR','HOLDING','ALL','HQ'])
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

NOTIFY pgrst, 'reload schema';

COMMIT;

-- =============================================================================
-- Migration: 20261214000000_hospitality_orders_foundation.sql
-- Module   : Office hospitality orders (coffee bar + kitchen) for office visitors
-- Plan     : docs/office-orders-plan.md (Phase 1 - foundation)
--
-- Contents:
--   1. Per-company settings (hosp_company_settings) seeded for all group companies
--   2. Locations, stations, menu (categories, items, modifier groups, modifiers)
--   3. Devices + secrets + one-time pairing codes (tablets are NOT auth users)
--   4. Order schema (sessions, orders, rounds, items, modifiers) - RPCs in Phase 2
--   5. Audit log + monthly posting tracker
--   6. RLS: ERP users read their company, managers write their company,
--      HOLDING / HQ / ALL scope sees and manages every company
--   7. Device RPCs (anon): pair, bootstrap, heartbeat - token validated per call
--   8. Admin RPCs (authenticated): issue pairing code, revoke device,
--      archive location / station (blocked while orders are open)
--   9. Realtime "ping" broadcasts on menu changes (no sensitive payload)
--
-- Security model for tablets:
--   Tablets never receive a Supabase Auth session. Giving them an authenticated
--   JWT would expose every ERP table whose policy only checks auth.uid().
--   Instead each tablet holds a random 256-bit device token (stored hashed in
--   hosp_device_secrets) and talks to the database only through SECURITY DEFINER
--   RPCs that validate the token on every call. Revocation is immediate.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- -----------------------------------------------------------------------------
-- 0. Helpers: company scope for ERP users
-- -----------------------------------------------------------------------------

-- Companies the current ERP user may READ hospitality data for.
-- '*' means every company (HOLDING / HQ / ALL scope).
CREATE OR REPLACE FUNCTION public.hosp_viewable_companies()
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_scope TEXT;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN ARRAY[]::TEXT[];
  END IF;
  v_scope := UPPER(COALESCE(public.resolve_jwt_company_scope(), ''));
  IF v_scope IN ('ALL', 'HOLDING', 'HQ') THEN
    RETURN ARRAY['*'];
  END IF;
  IF v_scope = '' THEN
    RETURN ARRAY[]::TEXT[];
  END IF;
  RETURN ARRAY[v_scope];
END;
$$;

-- Companies the current ERP user may MANAGE (create / edit / archive).
-- Group scope manages all; otherwise the user's email must be listed in
-- hosp_company_settings.manager_emails of that company.
CREATE OR REPLACE FUNCTION public.hosp_manageable_companies()
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_scope TEXT;
  v_email TEXT;
  v_result TEXT[];
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN ARRAY[]::TEXT[];
  END IF;
  v_scope := UPPER(COALESCE(public.resolve_jwt_company_scope(), ''));
  IF v_scope IN ('ALL', 'HOLDING', 'HQ') THEN
    RETURN ARRAY['*'];
  END IF;
  v_email := LOWER(TRIM(COALESCE((SELECT auth.jwt()) ->> 'email', '')));
  IF v_email = '' THEN
    RETURN ARRAY[]::TEXT[];
  END IF;
  SELECT COALESCE(array_agg(s.company_id), ARRAY[]::TEXT[])
    INTO v_result
    FROM public.hosp_company_settings s
   WHERE v_email = ANY (s.manager_emails);
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_random_key(p_bytes INT DEFAULT 16)
RETURNS TEXT
LANGUAGE sql
VOLATILE
SET search_path = ''
AS $$
  SELECT encode(extensions.gen_random_bytes(p_bytes), 'hex');
$$;

-- -----------------------------------------------------------------------------
-- 1. Per-company settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hosp_company_settings (
  company_id               TEXT PRIMARY KEY CHECK (company_id = UPPER(company_id) AND company_id <> ''),
  enabled                  BOOLEAN NOT NULL DEFAULT TRUE,
  max_devices              INT NOT NULL DEFAULT 20 CHECK (max_devices >= 0 AND max_devices <= 500),
  manager_emails           TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  expense_account_code     TEXT,
  clearing_account_code    TEXT,
  default_cost_center_code TEXT,
  max_items_per_order      INT NOT NULL DEFAULT 12 CHECK (max_items_per_order BETWEEN 1 AND 200),
  max_items_per_session    INT NOT NULL DEFAULT 40 CHECK (max_items_per_session BETWEEN 1 AND 1000),
  idle_seconds             INT NOT NULL DEFAULT 60 CHECK (idle_seconds BETWEEN 15 AND 3600),
  session_idle_minutes     INT NOT NULL DEFAULT 15 CHECK (session_idle_minutes BETWEEN 1 AND 240),
  languages                TEXT[] NOT NULL DEFAULT ARRAY['ar', 'en'],
  timezone                 TEXT NOT NULL DEFAULT 'Asia/Riyadh',
  channel_key              TEXT NOT NULL DEFAULT public.hosp_random_key(16),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.hosp_company_settings (company_id)
VALUES ('SAF'), ('YAQ'), ('TOP'), ('KAS'), ('DAR'), ('HOLDING')
ON CONFLICT (company_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Locations, stations, menu
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hosp_locations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  name              TEXT NOT NULL CHECK (length(trim(name)) > 0),
  kind              TEXT NOT NULL DEFAULT 'office' CHECK (kind IN ('office', 'meeting_room', 'reception', 'other')),
  floor             TEXT,
  zone              TEXT,
  cost_center_code  TEXT,
  owner_employee_id UUID,
  channel_key       TEXT NOT NULL DEFAULT public.hosp_random_key(16),
  archived_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS hosp_locations_company_name_active_uidx
  ON public.hosp_locations (company_id, lower(name)) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS hosp_locations_company_idx ON public.hosp_locations (company_id);

CREATE TABLE IF NOT EXISTS public.hosp_stations (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  name          TEXT NOT NULL CHECK (length(trim(name)) > 0),
  kind          TEXT NOT NULL DEFAULT 'bar' CHECK (kind IN ('bar', 'kitchen', 'other')),
  -- {"sun":[["08:00","17:00"]], ...}; empty array = closed that day
  opening_hours JSONB NOT NULL DEFAULT '{"sun":[["08:00","17:00"]],"mon":[["08:00","17:00"]],"tue":[["08:00","17:00"]],"wed":[["08:00","17:00"]],"thu":[["08:00","17:00"]],"fri":[],"sat":[]}'::jsonb,
  warn_minutes  INT NOT NULL DEFAULT 5 CHECK (warn_minutes BETWEEN 1 AND 240),
  late_minutes  INT NOT NULL DEFAULT 10 CHECK (late_minutes BETWEEN 1 AND 480),
  channel_key   TEXT NOT NULL DEFAULT public.hosp_random_key(16),
  archived_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (late_minutes >= warn_minutes)
);
CREATE INDEX IF NOT EXISTS hosp_stations_company_idx ON public.hosp_stations (company_id);

CREATE TABLE IF NOT EXISTS public.hosp_categories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  name_ar     TEXT NOT NULL CHECK (length(trim(name_ar)) > 0),
  name_en     TEXT,
  sort_order  INT NOT NULL DEFAULT 0,
  archived_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hosp_categories_company_idx ON public.hosp_categories (company_id, sort_order);

CREATE TABLE IF NOT EXISTS public.hosp_menu_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  category_id  UUID NOT NULL REFERENCES public.hosp_categories(id) ON DELETE RESTRICT,
  station_id   UUID NOT NULL REFERENCES public.hosp_stations(id) ON DELETE RESTRICT,
  name_ar      TEXT NOT NULL CHECK (length(trim(name_ar)) > 0),
  name_en      TEXT,
  description  TEXT,
  image_url    TEXT,
  unit_cost    NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order   INT NOT NULL DEFAULT 0,
  archived_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hosp_menu_items_company_idx ON public.hosp_menu_items (company_id, category_id, sort_order);
CREATE INDEX IF NOT EXISTS hosp_menu_items_category_idx ON public.hosp_menu_items (category_id);
CREATE INDEX IF NOT EXISTS hosp_menu_items_station_idx ON public.hosp_menu_items (station_id);

CREATE TABLE IF NOT EXISTS public.hosp_modifier_groups (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  menu_item_id UUID NOT NULL REFERENCES public.hosp_menu_items(id) ON DELETE CASCADE,
  name_ar      TEXT NOT NULL CHECK (length(trim(name_ar)) > 0),
  name_en      TEXT,
  min_select   INT NOT NULL DEFAULT 0 CHECK (min_select >= 0),
  max_select   INT NOT NULL DEFAULT 1 CHECK (max_select >= 1),
  sort_order   INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (max_select >= min_select)
);
CREATE INDEX IF NOT EXISTS hosp_modifier_groups_item_idx ON public.hosp_modifier_groups (menu_item_id, sort_order);
CREATE INDEX IF NOT EXISTS hosp_modifier_groups_company_idx ON public.hosp_modifier_groups (company_id);

CREATE TABLE IF NOT EXISTS public.hosp_modifiers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  group_id    UUID NOT NULL REFERENCES public.hosp_modifier_groups(id) ON DELETE CASCADE,
  name_ar     TEXT NOT NULL CHECK (length(trim(name_ar)) > 0),
  name_en     TEXT,
  extra_cost  NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (extra_cost >= 0),
  is_default  BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order  INT NOT NULL DEFAULT 0,
  archived_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hosp_modifiers_group_idx ON public.hosp_modifiers (group_id, sort_order);
CREATE INDEX IF NOT EXISTS hosp_modifiers_company_idx ON public.hosp_modifiers (company_id);

-- -----------------------------------------------------------------------------
-- 3. Devices, secrets, pairing codes
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hosp_devices (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  name         TEXT NOT NULL CHECK (length(trim(name)) > 0),
  role         TEXT NOT NULL CHECK (role IN ('location', 'station', 'delivery')),
  location_id  UUID REFERENCES public.hosp_locations(id) ON DELETE RESTRICT,
  station_id   UUID REFERENCES public.hosp_stations(id) ON DELETE RESTRICT,
  paired_at    TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  app_version  TEXT,
  revoked_at   TIMESTAMPTZ,
  revoke_reason TEXT,
  created_by   UUID DEFAULT auth.uid(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (role = 'location' AND location_id IS NOT NULL AND station_id IS NULL) OR
    (role = 'station'  AND station_id  IS NOT NULL AND location_id IS NULL) OR
    (role = 'delivery' AND location_id IS NULL AND station_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS hosp_devices_company_idx ON public.hosp_devices (company_id);
CREATE INDEX IF NOT EXISTS hosp_devices_location_idx ON public.hosp_devices (location_id) WHERE location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS hosp_devices_station_idx ON public.hosp_devices (station_id) WHERE station_id IS NOT NULL;

-- Never exposed to any client role (RLS enabled, no policies, no grants).
CREATE TABLE IF NOT EXISTS public.hosp_device_secrets (
  device_id  UUID PRIMARY KEY REFERENCES public.hosp_devices(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hosp_pairing_codes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id  UUID NOT NULL REFERENCES public.hosp_devices(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hosp_pairing_codes_device_idx ON public.hosp_pairing_codes (device_id);

-- -----------------------------------------------------------------------------
-- 4. Orders (written only through RPCs added in Phase 2)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hosp_guest_sessions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  location_id      UUID NOT NULL REFERENCES public.hosp_locations(id) ON DELETE RESTRICT,
  device_id        UUID REFERENCES public.hosp_devices(id) ON DELETE SET NULL,
  guest_name       TEXT,
  guest_count      INT NOT NULL DEFAULT 1 CHECK (guest_count BETWEEN 1 AND 200),
  host_employee_id UUID,
  started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at         TIMESTAMPTZ,
  name_purged_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS hosp_guest_sessions_location_idx ON public.hosp_guest_sessions (location_id, started_at DESC);
CREATE INDEX IF NOT EXISTS hosp_guest_sessions_company_idx ON public.hosp_guest_sessions (company_id, started_at DESC);
CREATE INDEX IF NOT EXISTS hosp_guest_sessions_device_idx ON public.hosp_guest_sessions (device_id) WHERE device_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.hosp_orders (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  business_date       DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Riyadh')::date,
  daily_number        INT NOT NULL CHECK (daily_number > 0),
  location_id         UUID NOT NULL REFERENCES public.hosp_locations(id) ON DELETE RESTRICT,
  session_id          UUID REFERENCES public.hosp_guest_sessions(id) ON DELETE SET NULL,
  parent_order_id     UUID REFERENCES public.hosp_orders(id) ON DELETE SET NULL,
  client_request_id   UUID NOT NULL,
  status              TEXT NOT NULL DEFAULT 'new' CHECK (status IN (
                        'scheduled', 'new', 'preparing', 'ready', 'out_for_delivery',
                        'delivered', 'cancel_requested', 'cancelled')),
  scheduled_for       TIMESTAMPTZ,
  guest_label         TEXT,
  note                TEXT,
  cancel_requested_at TIMESTAMPTZ,
  cancelled_at        TIMESTAMPTZ,
  ready_at            TIMESTAMPTZ,
  picked_up_at        TIMESTAMPTZ,
  delivered_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, client_request_id),
  UNIQUE (company_id, business_date, daily_number)
);
CREATE INDEX IF NOT EXISTS hosp_orders_company_status_idx ON public.hosp_orders (company_id, status);
CREATE INDEX IF NOT EXISTS hosp_orders_location_created_idx ON public.hosp_orders (location_id, created_at DESC);
CREATE INDEX IF NOT EXISTS hosp_orders_session_idx ON public.hosp_orders (session_id) WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS hosp_orders_parent_idx ON public.hosp_orders (parent_order_id) WHERE parent_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS hosp_orders_scheduled_idx ON public.hosp_orders (scheduled_for) WHERE status = 'scheduled';

CREATE TABLE IF NOT EXISTS public.hosp_order_rounds (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  order_id          UUID NOT NULL REFERENCES public.hosp_orders(id) ON DELETE CASCADE,
  round_no          INT NOT NULL CHECK (round_no >= 1),
  client_request_id UUID NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, round_no),
  UNIQUE (company_id, client_request_id)
);

CREATE TABLE IF NOT EXISTS public.hosp_order_items (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  order_id           UUID NOT NULL REFERENCES public.hosp_orders(id) ON DELETE CASCADE,
  round_id           UUID NOT NULL REFERENCES public.hosp_order_rounds(id) ON DELETE CASCADE,
  menu_item_id       UUID NOT NULL REFERENCES public.hosp_menu_items(id) ON DELETE RESTRICT,
  station_id         UUID NOT NULL REFERENCES public.hosp_stations(id) ON DELETE RESTRICT,
  name_snapshot      TEXT NOT NULL,
  qty                INT NOT NULL CHECK (qty BETWEEN 1 AND 100),
  unit_cost          NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  note               TEXT,
  guest_label        TEXT,
  status             TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'preparing', 'ready', 'unavailable', 'cancelled')),
  unavailable_reason TEXT,
  started_at         TIMESTAMPTZ,
  ready_at           TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hosp_order_items_order_idx ON public.hosp_order_items (order_id);
CREATE INDEX IF NOT EXISTS hosp_order_items_round_idx ON public.hosp_order_items (round_id);
CREATE INDEX IF NOT EXISTS hosp_order_items_station_status_idx ON public.hosp_order_items (station_id, status);
CREATE INDEX IF NOT EXISTS hosp_order_items_menu_item_idx ON public.hosp_order_items (menu_item_id);
CREATE INDEX IF NOT EXISTS hosp_order_items_company_idx ON public.hosp_order_items (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.hosp_order_item_modifiers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES public.hosp_order_items(id) ON DELETE CASCADE,
  modifier_id   UUID REFERENCES public.hosp_modifiers(id) ON DELETE SET NULL,
  name_snapshot TEXT NOT NULL,
  extra_cost    NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (extra_cost >= 0)
);
CREATE INDEX IF NOT EXISTS hosp_order_item_modifiers_item_idx ON public.hosp_order_item_modifiers (order_item_id);
CREATE INDEX IF NOT EXISTS hosp_order_item_modifiers_modifier_idx ON public.hosp_order_item_modifiers (modifier_id) WHERE modifier_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 5. Audit log + monthly posting tracker
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hosp_audit_log (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      TEXT NOT NULL,
  entity          TEXT NOT NULL,
  entity_id       UUID,
  order_id        UUID,
  action          TEXT NOT NULL,
  reason          TEXT,
  details         JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_device_id UUID,
  actor_user_id   UUID,
  actor_email     TEXT,
  at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hosp_audit_log_company_at_idx ON public.hosp_audit_log (company_id, at DESC);
CREATE INDEX IF NOT EXISTS hosp_audit_log_order_idx ON public.hosp_audit_log (order_id) WHERE order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.hosp_monthly_postings (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  TEXT NOT NULL REFERENCES public.hosp_company_settings(company_id) ON DELETE RESTRICT,
  period      DATE NOT NULL CHECK (period = date_trunc('month', period)::date),
  journal_id  UUID,
  total_cost  NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'cancelled')),
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, period)
);

CREATE OR REPLACE FUNCTION public.hosp_write_audit(
  p_company_id TEXT, p_entity TEXT, p_entity_id UUID, p_action TEXT,
  p_reason TEXT DEFAULT NULL, p_details JSONB DEFAULT '{}'::jsonb,
  p_device_id UUID DEFAULT NULL, p_order_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.hosp_audit_log (
    company_id, entity, entity_id, order_id, action, reason, details,
    actor_device_id, actor_user_id, actor_email
  ) VALUES (
    p_company_id, p_entity, p_entity_id, p_order_id, p_action, p_reason, COALESCE(p_details, '{}'::jsonb),
    p_device_id, (SELECT auth.uid()), NULLIF(LOWER((SELECT auth.jwt()) ->> 'email'), '')
  );
END;
$$;

-- Generic audit trigger for admin-managed tables
CREATE OR REPLACE FUNCTION public.hosp_audit_admin_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row JSONB;
  v_action TEXT;
BEGIN
  -- Internal device RPCs (pair, heartbeat, revoke) write their own audit rows.
  IF current_setting('hosp.internal', TRUE) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
    v_action := 'delete';
  ELSIF TG_OP = 'INSERT' THEN
    v_row := to_jsonb(NEW);
    v_action := 'create';
  ELSE
    v_row := to_jsonb(NEW);
    v_action := CASE
      WHEN (to_jsonb(OLD) ->> 'archived_at') IS NULL
           AND (to_jsonb(NEW) ->> 'archived_at') IS NOT NULL THEN 'archive'
      WHEN (to_jsonb(OLD) ->> 'archived_at') IS NOT NULL
           AND (to_jsonb(NEW) ->> 'archived_at') IS NULL THEN 'restore'
      ELSE 'update'
    END;
  END IF;

  PERFORM public.hosp_write_audit(
    v_row ->> 'company_id',
    TG_TABLE_NAME,
    CASE WHEN TG_TABLE_NAME = 'hosp_company_settings' THEN NULL ELSE (v_row ->> 'id')::uuid END,
    v_action,
    NULL,
    jsonb_build_object('op', TG_OP)
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Triggers: updated_at + audit
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hosp_company_settings', 'hosp_locations', 'hosp_stations', 'hosp_categories',
    'hosp_menu_items', 'hosp_modifier_groups', 'hosp_modifiers', 'hosp_devices',
    'hosp_orders', 'hosp_order_items', 'hosp_monthly_postings'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_touch', t);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.hosp_touch_updated_at()',
      t || '_touch', t
    );
  END LOOP;

  FOREACH t IN ARRAY ARRAY[
    'hosp_company_settings', 'hosp_locations', 'hosp_stations', 'hosp_categories',
    'hosp_menu_items', 'hosp_modifier_groups', 'hosp_modifiers', 'hosp_devices'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_audit', t);
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.hosp_audit_admin_change()',
      t || '_audit', t
    );
  END LOOP;
END;
$$;

-- Child rows must belong to the same company as their parent.
CREATE OR REPLACE FUNCTION public.hosp_enforce_same_company()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent_company TEXT;
BEGIN
  IF current_setting('hosp.internal', TRUE) = 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'hosp_menu_items' THEN
    IF NOT EXISTS (SELECT 1 FROM public.hosp_categories c WHERE c.id = NEW.category_id AND c.company_id = NEW.company_id)
       OR NOT EXISTS (SELECT 1 FROM public.hosp_stations s WHERE s.id = NEW.station_id AND s.company_id = NEW.company_id) THEN
      RAISE EXCEPTION 'hosp: category / station belong to another company' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'hosp_modifier_groups' THEN
    SELECT company_id INTO v_parent_company FROM public.hosp_menu_items WHERE id = NEW.menu_item_id;
    IF v_parent_company IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'hosp: menu item belongs to another company' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'hosp_modifiers' THEN
    SELECT company_id INTO v_parent_company FROM public.hosp_modifier_groups WHERE id = NEW.group_id;
    IF v_parent_company IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'hosp: modifier group belongs to another company' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'hosp_devices' THEN
    IF NEW.location_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.hosp_locations l WHERE l.id = NEW.location_id AND l.company_id = NEW.company_id AND l.archived_at IS NULL
    ) THEN
      RAISE EXCEPTION 'hosp: location not found, archived, or in another company' USING ERRCODE = '42501';
    END IF;
    IF NEW.station_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.hosp_stations s WHERE s.id = NEW.station_id AND s.company_id = NEW.company_id AND s.archived_at IS NULL
    ) THEN
      RAISE EXCEPTION 'hosp: station not found, archived, or in another company' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['hosp_menu_items', 'hosp_modifier_groups', 'hosp_modifiers', 'hosp_devices'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_same_company', t);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.hosp_enforce_same_company()',
      t || '_same_company', t
    );
  END LOOP;
END;
$$;

-- Device rows: company and pairing / revocation fields are server-controlled.
CREATE OR REPLACE FUNCTION public.hosp_guard_device_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_setting('hosp.internal', TRUE) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.company_id IS DISTINCT FROM OLD.company_id
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.paired_at IS DISTINCT FROM OLD.paired_at
     OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
     OR NEW.revoke_reason IS DISTINCT FROM OLD.revoke_reason
     OR NEW.last_seen_at IS DISTINCT FROM OLD.last_seen_at
     OR NEW.app_version IS DISTINCT FROM OLD.app_version THEN
    RAISE EXCEPTION 'hosp: only name and location / station can be edited directly; use the device RPCs'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hosp_devices_guard ON public.hosp_devices;
CREATE TRIGGER hosp_devices_guard
  BEFORE UPDATE ON public.hosp_devices
  FOR EACH ROW EXECUTE FUNCTION public.hosp_guard_device_update();

-- Device inserts: never pre-paired, never pre-revoked.
CREATE OR REPLACE FUNCTION public.hosp_guard_device_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_setting('hosp.internal', TRUE) IS DISTINCT FROM 'on' THEN
    NEW.paired_at := NULL;
    NEW.revoked_at := NULL;
    NEW.revoke_reason := NULL;
    NEW.last_seen_at := NULL;
    NEW.app_version := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hosp_devices_guard_insert ON public.hosp_devices;
CREATE TRIGGER hosp_devices_guard_insert
  BEFORE INSERT ON public.hosp_devices
  FOR EACH ROW EXECUTE FUNCTION public.hosp_guard_device_insert();

-- -----------------------------------------------------------------------------
-- 7. Row Level Security
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hosp_company_settings', 'hosp_locations', 'hosp_stations', 'hosp_categories',
    'hosp_menu_items', 'hosp_modifier_groups', 'hosp_modifiers', 'hosp_devices',
    'hosp_device_secrets', 'hosp_pairing_codes', 'hosp_guest_sessions', 'hosp_orders',
    'hosp_order_rounds', 'hosp_order_items', 'hosp_order_item_modifiers',
    'hosp_audit_log', 'hosp_monthly_postings'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
  END LOOP;
END;
$$;

-- Secrets and pairing codes: no client access at all.
REVOKE ALL ON public.hosp_device_secrets FROM authenticated;
REVOKE ALL ON public.hosp_pairing_codes FROM authenticated;

-- Read access for every hospitality table (company scoped)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hosp_company_settings', 'hosp_locations', 'hosp_stations', 'hosp_categories',
    'hosp_menu_items', 'hosp_modifier_groups', 'hosp_modifiers', 'hosp_devices',
    'hosp_guest_sessions', 'hosp_orders', 'hosp_order_rounds', 'hosp_order_items',
    'hosp_order_item_modifiers', 'hosp_audit_log', 'hosp_monthly_postings'
  ] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (ARRAY[company_id, ''*''] && (SELECT public.hosp_viewable_companies()))',
      t || '_select', t
    );
  END LOOP;
END;
$$;

-- Write access for admin-managed master data (company scoped managers)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hosp_locations', 'hosp_stations', 'hosp_categories', 'hosp_menu_items',
    'hosp_modifier_groups', 'hosp_modifiers'
  ] LOOP
    EXECUTE format('GRANT INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (ARRAY[company_id, ''*''] && (SELECT public.hosp_manageable_companies()))',
      t || '_insert', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (ARRAY[company_id, ''*''] && (SELECT public.hosp_manageable_companies())) WITH CHECK (ARRAY[company_id, ''*''] && (SELECT public.hosp_manageable_companies()))',
      t || '_update', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (ARRAY[company_id, ''*''] && (SELECT public.hosp_manageable_companies()))',
      t || '_delete', t
    );
  END LOOP;
END;
$$;

-- Devices: managers create / rename / move; delete only never-paired devices.
GRANT INSERT, DELETE ON public.hosp_devices TO authenticated;
GRANT UPDATE (name, location_id, station_id) ON public.hosp_devices TO authenticated;
DROP POLICY IF EXISTS hosp_devices_insert ON public.hosp_devices;
DROP POLICY IF EXISTS hosp_devices_update ON public.hosp_devices;
DROP POLICY IF EXISTS hosp_devices_delete ON public.hosp_devices;
CREATE POLICY hosp_devices_insert ON public.hosp_devices FOR INSERT TO authenticated
  WITH CHECK (ARRAY[company_id, '*'] && (SELECT public.hosp_manageable_companies()));
CREATE POLICY hosp_devices_update ON public.hosp_devices FOR UPDATE TO authenticated
  USING (ARRAY[company_id, '*'] && (SELECT public.hosp_manageable_companies()) AND revoked_at IS NULL)
  WITH CHECK (ARRAY[company_id, '*'] && (SELECT public.hosp_manageable_companies()));
CREATE POLICY hosp_devices_delete ON public.hosp_devices FOR DELETE TO authenticated
  USING (ARRAY[company_id, '*'] && (SELECT public.hosp_manageable_companies()) AND paired_at IS NULL);

-- Company settings: managers edit their company; only group scope may change managers / enabled flag
-- (enforced by trigger below). Inserts are group-scope only.
GRANT INSERT, UPDATE ON public.hosp_company_settings TO authenticated;
DROP POLICY IF EXISTS hosp_company_settings_insert ON public.hosp_company_settings;
DROP POLICY IF EXISTS hosp_company_settings_update ON public.hosp_company_settings;
CREATE POLICY hosp_company_settings_insert ON public.hosp_company_settings FOR INSERT TO authenticated
  WITH CHECK (ARRAY['*'] && (SELECT public.hosp_manageable_companies()));
CREATE POLICY hosp_company_settings_update ON public.hosp_company_settings FOR UPDATE TO authenticated
  USING (ARRAY[company_id, '*'] && (SELECT public.hosp_manageable_companies()))
  WITH CHECK (ARRAY[company_id, '*'] && (SELECT public.hosp_manageable_companies()));

CREATE OR REPLACE FUNCTION public.hosp_guard_settings_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.channel_key IS DISTINCT FROM OLD.channel_key THEN
    RAISE EXCEPTION 'hosp: company_id and channel_key are immutable' USING ERRCODE = '42501';
  END IF;
  IF (NEW.manager_emails IS DISTINCT FROM OLD.manager_emails OR NEW.enabled IS DISTINCT FROM OLD.enabled
      OR NEW.max_devices IS DISTINCT FROM OLD.max_devices)
     AND (SELECT auth.uid()) IS NOT NULL
     AND NOT ('*' = ANY (public.hosp_manageable_companies())) THEN
    RAISE EXCEPTION 'hosp: only group administrators can change managers, device limit, or enable the service'
      USING ERRCODE = '42501';
  END IF;
  NEW.manager_emails := ARRAY(SELECT DISTINCT LOWER(TRIM(e)) FROM unnest(NEW.manager_emails) e WHERE TRIM(e) <> '');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hosp_company_settings_guard ON public.hosp_company_settings;
CREATE TRIGGER hosp_company_settings_guard
  BEFORE UPDATE ON public.hosp_company_settings
  FOR EACH ROW EXECUTE FUNCTION public.hosp_guard_settings_update();

-- channel_key columns are only meaningful to tablets; hide them from ERP reads.
REVOKE SELECT ON public.hosp_company_settings FROM authenticated;
GRANT SELECT (
  company_id, enabled, max_devices, manager_emails, expense_account_code, clearing_account_code,
  default_cost_center_code, max_items_per_order, max_items_per_session, idle_seconds,
  session_idle_minutes, languages, timezone, created_at, updated_at
) ON public.hosp_company_settings TO authenticated;
REVOKE SELECT ON public.hosp_locations FROM authenticated;
GRANT SELECT (
  id, company_id, name, kind, floor, zone, cost_center_code, owner_employee_id, archived_at, created_at, updated_at
) ON public.hosp_locations TO authenticated;
REVOKE SELECT ON public.hosp_stations FROM authenticated;
GRANT SELECT (
  id, company_id, name, kind, opening_hours, warn_minutes, late_minutes, archived_at, created_at, updated_at
) ON public.hosp_stations TO authenticated;
REVOKE UPDATE ON public.hosp_locations, public.hosp_stations FROM authenticated;
GRANT UPDATE (name, kind, floor, zone, cost_center_code, owner_employee_id, archived_at) ON public.hosp_locations TO authenticated;
GRANT UPDATE (name, kind, opening_hours, warn_minutes, late_minutes, archived_at) ON public.hosp_stations TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. Device RPCs (called by tablets with the anon key + device token)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_hash_secret(p_value TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT encode(extensions.digest(convert_to(p_value, 'UTF8'), 'sha256'), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.hosp_normalize_pairing_code(p_code TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT regexp_replace(UPPER(COALESCE(p_code, '')), '[^A-Z0-9]', '', 'g');
$$;

-- Resolves an active device from its token or raises. Internal use only.
CREATE OR REPLACE FUNCTION public.hosp_device_from_token(p_token TEXT)
RETURNS public.hosp_devices
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device public.hosp_devices;
BEGIN
  IF p_token IS NULL OR length(p_token) < 32 THEN
    RAISE EXCEPTION 'hosp: invalid device token' USING ERRCODE = '28000';
  END IF;
  SELECT d.* INTO v_device
    FROM public.hosp_device_secrets s
    JOIN public.hosp_devices d ON d.id = s.device_id
   WHERE s.token_hash = public.hosp_hash_secret(p_token);
  IF NOT FOUND OR v_device.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'hosp: device revoked or unknown' USING ERRCODE = '28000';
  END IF;
  RETURN v_device;
END;
$$;

-- Menu snapshot for a company (non-archived categories / items / modifiers).
CREATE OR REPLACE FUNCTION public.hosp_menu_snapshot(p_company_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'categories', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', c.id, 'name_ar', c.name_ar, 'name_en', c.name_en, 'sort_order', c.sort_order
             ) ORDER BY c.sort_order, c.name_ar)
        FROM public.hosp_categories c
       WHERE c.company_id = p_company_id AND c.archived_at IS NULL
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', i.id, 'category_id', i.category_id, 'station_id', i.station_id,
               'name_ar', i.name_ar, 'name_en', i.name_en, 'description', i.description,
               'image_url', i.image_url, 'is_available', i.is_available, 'sort_order', i.sort_order,
               'modifier_groups', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                          'id', g.id, 'name_ar', g.name_ar, 'name_en', g.name_en,
                          'min_select', g.min_select, 'max_select', g.max_select,
                          'modifiers', COALESCE((
                            SELECT jsonb_agg(jsonb_build_object(
                                     'id', m.id, 'name_ar', m.name_ar, 'name_en', m.name_en,
                                     'is_default', m.is_default
                                   ) ORDER BY m.sort_order, m.name_ar)
                              FROM public.hosp_modifiers m
                             WHERE m.group_id = g.id AND m.archived_at IS NULL
                          ), '[]'::jsonb)
                        ) ORDER BY g.sort_order, g.name_ar)
                   FROM public.hosp_modifier_groups g
                  WHERE g.menu_item_id = i.id
               ), '[]'::jsonb)
             ) ORDER BY i.sort_order, i.name_ar)
        FROM public.hosp_menu_items i
        JOIN public.hosp_categories c ON c.id = i.category_id AND c.archived_at IS NULL
        JOIN public.hosp_stations s ON s.id = i.station_id AND s.archived_at IS NULL
       WHERE i.company_id = p_company_id AND i.archived_at IS NULL
    ), '[]'::jsonb),
    'stations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', s.id, 'name', s.name, 'kind', s.kind, 'opening_hours', s.opening_hours,
               'warn_minutes', s.warn_minutes, 'late_minutes', s.late_minutes
             ) ORDER BY s.name)
        FROM public.hosp_stations s
       WHERE s.company_id = p_company_id AND s.archived_at IS NULL
    ), '[]'::jsonb)
  );
$$;

-- Everything a tablet needs after pairing / on every reconnect.
CREATE OR REPLACE FUNCTION public.hosp_device_bootstrap(p_token TEXT, p_app_version TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device   public.hosp_devices;
  v_settings public.hosp_company_settings;
  v_location public.hosp_locations;
  v_station  public.hosp_stations;
  v_topics   JSONB;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  SELECT * INTO v_settings FROM public.hosp_company_settings WHERE company_id = v_device.company_id;

  PERFORM set_config('hosp.internal', 'on', TRUE);
  UPDATE public.hosp_devices
     SET last_seen_at = now(),
         app_version = COALESCE(LEFT(p_app_version, 40), app_version)
   WHERE id = v_device.id;
  PERFORM set_config('hosp.internal', 'off', TRUE);

  v_topics := jsonb_build_object('company', 'hosp:c:' || v_settings.channel_key);

  IF v_device.location_id IS NOT NULL THEN
    SELECT * INTO v_location FROM public.hosp_locations WHERE id = v_device.location_id;
    v_topics := v_topics || jsonb_build_object('location', 'hosp:l:' || v_location.channel_key);
  END IF;
  IF v_device.station_id IS NOT NULL THEN
    SELECT * INTO v_station FROM public.hosp_stations WHERE id = v_device.station_id;
    v_topics := v_topics || jsonb_build_object('station', 'hosp:s:' || v_station.channel_key);
  END IF;
  IF v_device.role = 'delivery' THEN
    v_topics := v_topics || jsonb_build_object('delivery', 'hosp:d:' || v_settings.channel_key);
  END IF;

  RETURN jsonb_build_object(
    'device', jsonb_build_object(
      'id', v_device.id, 'name', v_device.name, 'role', v_device.role, 'company_id', v_device.company_id
    ),
    'company', jsonb_build_object(
      'company_id', v_settings.company_id,
      'enabled', v_settings.enabled,
      'languages', v_settings.languages,
      'idle_seconds', v_settings.idle_seconds,
      'session_idle_minutes', v_settings.session_idle_minutes,
      'max_items_per_order', v_settings.max_items_per_order,
      'timezone', v_settings.timezone
    ),
    'location', CASE WHEN v_location.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_location.id, 'name', v_location.name, 'kind', v_location.kind,
      'floor', v_location.floor, 'zone', v_location.zone,
      'archived', v_location.archived_at IS NOT NULL
    ) END,
    'station', CASE WHEN v_station.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_station.id, 'name', v_station.name, 'kind', v_station.kind,
      'warn_minutes', v_station.warn_minutes, 'late_minutes', v_station.late_minutes,
      'archived', v_station.archived_at IS NOT NULL
    ) END,
    'topics', v_topics,
    'menu', public.hosp_menu_snapshot(v_device.company_id),
    'server_time', now()
  );
END;
$$;

-- One-time pairing: exchanges a short-lived code for a long-lived device token.
CREATE OR REPLACE FUNCTION public.hosp_pair_device(p_code TEXT, p_app_version TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code   public.hosp_pairing_codes;
  v_device public.hosp_devices;
  v_token  TEXT;
  v_norm   TEXT;
BEGIN
  v_norm := public.hosp_normalize_pairing_code(p_code);
  IF length(v_norm) <> 12 THEN
    RAISE EXCEPTION 'hosp: invalid pairing code' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_code
    FROM public.hosp_pairing_codes
   WHERE code_hash = public.hosp_hash_secret(v_norm)
   FOR UPDATE;

  IF NOT FOUND OR v_code.used_at IS NOT NULL OR v_code.expires_at < now() THEN
    RAISE EXCEPTION 'hosp: pairing code expired or already used' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_device FROM public.hosp_devices WHERE id = v_code.device_id FOR UPDATE;
  IF v_device.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'hosp: device revoked' USING ERRCODE = '28000';
  END IF;

  UPDATE public.hosp_pairing_codes SET used_at = now() WHERE id = v_code.id;

  v_token := public.hosp_random_key(32);
  INSERT INTO public.hosp_device_secrets (device_id, token_hash)
  VALUES (v_device.id, public.hosp_hash_secret(v_token))
  ON CONFLICT (device_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, created_at = now();

  PERFORM set_config('hosp.internal', 'on', TRUE);
  UPDATE public.hosp_devices
     SET paired_at = now(), last_seen_at = now(), app_version = LEFT(p_app_version, 40)
   WHERE id = v_device.id;
  PERFORM set_config('hosp.internal', 'off', TRUE);

  PERFORM public.hosp_write_audit(v_device.company_id, 'hosp_devices', v_device.id, 'pair', NULL,
    jsonb_build_object('app_version', LEFT(p_app_version, 40)), v_device.id);

  RETURN jsonb_build_object('device_token', v_token)
      || public.hosp_device_bootstrap(v_token, p_app_version);
END;
$$;

-- Lightweight liveness ping (writes at most every 20 seconds per device).
CREATE OR REPLACE FUNCTION public.hosp_device_heartbeat(p_token TEXT, p_app_version TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device public.hosp_devices;
BEGIN
  v_device := public.hosp_device_from_token(p_token);
  IF v_device.last_seen_at IS NULL OR v_device.last_seen_at < now() - interval '20 seconds' THEN
    PERFORM set_config('hosp.internal', 'on', TRUE);
    UPDATE public.hosp_devices
       SET last_seen_at = now(),
           app_version = COALESCE(LEFT(p_app_version, 40), app_version)
     WHERE id = v_device.id;
    PERFORM set_config('hosp.internal', 'off', TRUE);
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'server_time', now());
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. Admin RPCs (ERP users)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_assert_can_manage(p_company_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (ARRAY[p_company_id, '*'] && public.hosp_manageable_companies()) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', p_company_id
      USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_admin_issue_pairing_code(p_device_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_device   public.hosp_devices;
  v_settings public.hosp_company_settings;
  v_active   INT;
  v_alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes    BYTEA;
  v_code     TEXT := '';
  v_expires  TIMESTAMPTZ := now() + interval '10 minutes';
  i          INT;
BEGIN
  SELECT * INTO v_device FROM public.hosp_devices WHERE id = p_device_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: device not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.hosp_assert_can_manage(v_device.company_id);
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

  -- Invalidate older unused codes for this device
  UPDATE public.hosp_pairing_codes SET expires_at = now()
   WHERE device_id = v_device.id AND used_at IS NULL AND expires_at > now();

  v_bytes := extensions.gen_random_bytes(12);
  FOR i IN 0..11 LOOP
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
  END LOOP;

  INSERT INTO public.hosp_pairing_codes (device_id, code_hash, expires_at)
  VALUES (v_device.id, public.hosp_hash_secret(v_code), v_expires);

  PERFORM public.hosp_write_audit(v_device.company_id, 'hosp_devices', v_device.id, 'issue_pairing_code');

  RETURN jsonb_build_object('code', v_code, 'expires_at', v_expires);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_admin_revoke_device(p_device_id UUID, p_reason TEXT DEFAULT NULL)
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
  PERFORM public.hosp_assert_can_manage(v_device.company_id);
  IF v_device.revoked_at IS NOT NULL THEN
    RETURN;
  END IF;

  DELETE FROM public.hosp_device_secrets WHERE device_id = v_device.id;
  UPDATE public.hosp_pairing_codes SET expires_at = now()
   WHERE device_id = v_device.id AND used_at IS NULL AND expires_at > now();

  PERFORM set_config('hosp.internal', 'on', TRUE);
  UPDATE public.hosp_devices
     SET revoked_at = now(), revoke_reason = LEFT(p_reason, 300)
   WHERE id = v_device.id;
  PERFORM set_config('hosp.internal', 'off', TRUE);

  PERFORM public.hosp_write_audit(v_device.company_id, 'hosp_devices', v_device.id, 'revoke', LEFT(p_reason, 300));
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_admin_archive_location(p_location_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_location public.hosp_locations;
  v_open     INT;
  v_device   RECORD;
  v_revoked  INT := 0;
BEGIN
  SELECT * INTO v_location FROM public.hosp_locations WHERE id = p_location_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: location not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.hosp_assert_can_manage(v_location.company_id);

  SELECT count(*) INTO v_open
    FROM public.hosp_orders
   WHERE location_id = v_location.id
     AND status NOT IN ('delivered', 'cancelled');
  IF v_open > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'open_orders', v_open);
  END IF;

  FOR v_device IN
    SELECT id FROM public.hosp_devices WHERE location_id = v_location.id AND revoked_at IS NULL
  LOOP
    PERFORM public.hosp_admin_revoke_device(v_device.id, 'location archived');
    v_revoked := v_revoked + 1;
  END LOOP;

  UPDATE public.hosp_locations SET archived_at = now() WHERE id = v_location.id;
  RETURN jsonb_build_object('ok', TRUE, 'open_orders', 0, 'revoked_devices', v_revoked);
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_admin_archive_station(p_station_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_station public.hosp_stations;
  v_open    INT;
  v_items   INT;
  v_device  RECORD;
  v_revoked INT := 0;
BEGIN
  SELECT * INTO v_station FROM public.hosp_stations WHERE id = p_station_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: station not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.hosp_assert_can_manage(v_station.company_id);

  SELECT count(*) INTO v_open
    FROM public.hosp_order_items
   WHERE station_id = v_station.id AND status IN ('new', 'preparing');
  IF v_open > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'open_items', v_open);
  END IF;

  SELECT count(*) INTO v_items
    FROM public.hosp_menu_items
   WHERE station_id = v_station.id AND archived_at IS NULL;
  IF v_items > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'open_items', 0, 'active_menu_items', v_items);
  END IF;

  FOR v_device IN
    SELECT id FROM public.hosp_devices WHERE station_id = v_station.id AND revoked_at IS NULL
  LOOP
    PERFORM public.hosp_admin_revoke_device(v_device.id, 'station archived');
    v_revoked := v_revoked + 1;
  END LOOP;

  UPDATE public.hosp_stations SET archived_at = now() WHERE id = v_station.id;
  RETURN jsonb_build_object('ok', TRUE, 'revoked_devices', v_revoked);
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. Realtime pings (payload carries no personal data; tablets re-fetch via RPC)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_broadcast(p_topic TEXT, p_event TEXT, p_payload JSONB DEFAULT '{}'::jsonb)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF to_regprocedure('realtime.send(jsonb,text,text,boolean)') IS NULL THEN
    RETURN;
  END IF;
  EXECUTE 'SELECT realtime.send($1, $2, $3, false)' USING COALESCE(p_payload, '{}'::jsonb), p_event, p_topic;
EXCEPTION WHEN OTHERS THEN
  -- Never block a business transaction because of a realtime hiccup.
  RAISE WARNING 'hosp_broadcast failed: %', SQLERRM;
END;
$$;

CREATE OR REPLACE FUNCTION public.hosp_notify_menu_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company TEXT;
  v_key     TEXT;
BEGIN
  v_company := COALESCE((to_jsonb(NEW) ->> 'company_id'), (to_jsonb(OLD) ->> 'company_id'));
  SELECT channel_key INTO v_key FROM public.hosp_company_settings WHERE company_id = v_company;
  IF v_key IS NOT NULL THEN
    PERFORM public.hosp_broadcast('hosp:c:' || v_key, 'menu_changed', jsonb_build_object('table', TG_TABLE_NAME));
  END IF;
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['hosp_categories', 'hosp_menu_items', 'hosp_modifier_groups', 'hosp_modifiers', 'hosp_stations', 'hosp_company_settings'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_menu_ping', t);
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.hosp_notify_menu_changed()',
      t || '_menu_ping', t
    );
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. Function privileges (Supabase grants EXECUTE to anon by default)
-- -----------------------------------------------------------------------------
-- Internal helpers: no direct client access.
REVOKE ALL ON FUNCTION public.hosp_device_from_token(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_menu_snapshot(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_write_audit(TEXT, TEXT, UUID, TEXT, TEXT, JSONB, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_broadcast(TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_assert_can_manage(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_hash_secret(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_audit_admin_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_enforce_same_company() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_guard_device_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_guard_device_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_guard_settings_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_notify_menu_changed() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hosp_touch_updated_at() FROM PUBLIC, anon, authenticated;

-- Used by RLS policies and column defaults for ERP users.
REVOKE ALL ON FUNCTION public.hosp_viewable_companies() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hosp_manageable_companies() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hosp_random_key(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hosp_normalize_pairing_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hosp_viewable_companies() TO authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_manageable_companies() TO authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_random_key(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_normalize_pairing_code(TEXT) TO anon, authenticated;

-- Tablet RPCs (anon key + device token / pairing code).
REVOKE ALL ON FUNCTION public.hosp_pair_device(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hosp_device_bootstrap(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hosp_device_heartbeat(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hosp_pair_device(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_device_bootstrap(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_device_heartbeat(TEXT, TEXT) TO anon, authenticated;

-- Admin RPCs (ERP users; each checks hosp_manageable_companies internally).
REVOKE ALL ON FUNCTION public.hosp_admin_issue_pairing_code(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hosp_admin_revoke_device(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hosp_admin_archive_location(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hosp_admin_archive_station(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hosp_admin_issue_pairing_code(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_admin_revoke_device(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_admin_archive_location(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hosp_admin_archive_station(UUID) TO authenticated;

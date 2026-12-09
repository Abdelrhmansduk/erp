-- Cover leading foreign-key columns on `hr_housing_*` tables for Supabase FK index linter & cascade speed
CREATE INDEX IF NOT EXISTS idx_hr_housing_rooms_property_id
  ON public.hr_housing_rooms (property_id);

CREATE INDEX IF NOT EXISTS idx_hr_housing_assignments_room_id
  ON public.hr_housing_assignments (room_id);

CREATE INDEX IF NOT EXISTS idx_hr_housing_maintenance_tickets_property_id
  ON public.hr_housing_maintenance_tickets (property_id);

CREATE INDEX IF NOT EXISTS idx_hr_housing_utility_logs_property_id
  ON public.hr_housing_utility_and_safety_logs (property_id);

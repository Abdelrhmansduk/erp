/**
 * Office hospitality orders (coffee bar + kitchen) - shared types.
 * Plan: docs/office-orders-completion-plan.md
 */

export const HOSP_COMPANY_IDS = ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING'] as const;
export type HospCompanyId = (typeof HOSP_COMPANY_IDS)[number] | string;

export type HospLocationKind = 'office' | 'meeting_room' | 'reception' | 'other';
export type HospStationKind = 'bar' | 'kitchen' | 'other';
export type HospDeviceRole = 'location' | 'station' | 'delivery';
export type HospWeekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
export type HospStationOpenMode = 'schedule' | 'force_open' | 'force_closed';

export type HospOpeningHours = Partial<Record<HospWeekday, Array<[string, string]>>> & {
  _mode?: HospStationOpenMode;
  _saved_hours?: Partial<Record<HospWeekday, Array<[string, string]>>>;
};

export type HospOrderStatus =
  | 'scheduled'
  | 'new'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancel_requested'
  | 'cancelled';

export type HospOrderItemStatus = 'new' | 'preparing' | 'ready' | 'unavailable' | 'cancelled';

export type HospServiceRequestType = 'water_refill' | 'napkins_utensils' | 'clear_table' | 'call_attendant';

export interface HospClientMenuConfig {
  /** Normalized Arabic category names hidden from the guest/client tablet across all companies. */
  hidden_category_names_ar: string[];
  /** Category IDs hidden in the current company. */
  hidden_category_ids: string[];
  /** Whether to show the "الكل" (All) category chip on the client tablet (default: true). */
  show_all_tab: boolean;
  /** Optional Arabic name of the default category selected when opening the client tablet menu. */
  default_category_name_ar: string | null;
  /** Optional per-location category allowlist: locationId -> allowed category IDs (empty/omitted = inherit supervisor company selection). */
  location_allowed_categories: Record<string, string[]>;
}

export interface HospPromoSlide {
  id: string;
  badge_ar: string;
  badge_en?: string | null;
  title_ar: string;
  title_en?: string | null;
  subtitle_ar?: string | null;
  subtitle_en?: string | null;
  icon_key?: string | null;
  image_url?: string | null;
  linked_menu_item_id?: string | null;
  linked_item_name_ar?: string | null;
  placement: 'both' | 'welcome' | 'menu';
  is_active: boolean;
  /** Internal non-rendered sentinel payload carrying client tablet menu visibility preferences. */
  client_menu_config?: HospClientMenuConfig | null;
}

export interface HospCompanySettings {
  company_id: HospCompanyId;
  company_name_ar?: string | null;
  company_name_en?: string | null;
  enabled: boolean;
  max_devices: number;
  manager_emails: string[];
  expense_account_code: string | null;
  clearing_account_code: string | null;
  default_cost_center_code: string | null;
  max_items_per_order: number;
  max_items_per_session: number;
  idle_seconds: number;
  session_idle_minutes: number;
  languages: string[];
  timezone: string;
  logo_url: string | null;
  welcome_title_ar: string | null;
  welcome_title_en: string | null;
  admin_pin: string | null;
  stuck_order_minutes: number;
  ring_until_started: boolean;
  promo_slides: HospPromoSlide[];
  created_at: string;
  updated_at: string;
}

export interface HospLocation {
  id: string;
  company_id: HospCompanyId;
  name: string;
  kind: HospLocationKind;
  floor: string | null;
  zone: string | null;
  cost_center_code: string | null;
  owner_employee_id: string | null;
  owner_employee_name: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HospStation {
  id: string;
  company_id: HospCompanyId;
  name: string;
  kind: HospStationKind;
  opening_hours: HospOpeningHours;
  warn_minutes: number;
  late_minutes: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HospCategory {
  id: string;
  company_id: HospCompanyId;
  name_ar: string;
  name_en: string | null;
  icon_key: string | null;
  sort_order: number;
  archived_at: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface HospMenuItem {
  id: string;
  company_id: HospCompanyId;
  category_id: string;
  station_id: string;
  name_ar: string;
  name_en: string | null;
  description: string | null;
  image_url: string | null;
  icon_key: string | null;
  prep_minutes: number;
  unit_cost: number;
  is_available: boolean;
  sort_order: number;
  archived_at: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface HospItemIngredient {
  id: string;
  company_id: HospCompanyId;
  menu_item_id: string;
  material_name_ar: string;
  unit: string;
  qty_per_unit: number;
  created_at: string;
}

export interface HospAuditLogRow {
  id: string;
  company_id: string;
  entity: string;
  entity_id: string | null;
  order_id: string | null;
  action: string;
  reason: string | null;
  details: Record<string, unknown>;
  actor_device_id: string | null;
  actor_user_id: string | null;
  actor_email: string | null;
  at: string;
}

export interface HospModifierGroup {
  id: string;
  company_id: HospCompanyId;
  menu_item_id: string;
  name_ar: string;
  name_en: string | null;
  min_select: number;
  max_select: number;
  sort_order: number;
}

export interface HospModifier {
  id: string;
  company_id: HospCompanyId;
  group_id: string;
  name_ar: string;
  name_en: string | null;
  icon_key: string | null;
  extra_cost: number;
  is_default: boolean;
  is_available?: boolean;
  sort_order: number;
  archived_at: string | null;
}

export interface HospDevice {
  id: string;
  company_id: HospCompanyId;
  name: string;
  role: HospDeviceRole;
  location_id: string | null;
  station_id: string | null;
  paired_at: string | null;
  last_seen_at: string | null;
  app_version: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  created_at: string;
}

export interface HospPairingCode {
  code: string;
  expires_at: string;
  is_permanent?: boolean;
}

export interface HospArchiveResult {
  ok: boolean;
  open_orders?: number;
  open_items?: number;
  active_menu_items?: number;
  revoked_devices?: number;
}

/* ---------- Tablet bootstrap payload ---------- */

export interface HospBootstrapModifier {
  id: string;
  name_ar: string;
  name_en: string | null;
  icon_key: string | null;
  is_default: boolean;
  is_available?: boolean;
  extra_cost?: number;
}

export interface HospBootstrapModifierGroup {
  id: string;
  name_ar: string;
  name_en: string | null;
  min_select: number;
  max_select: number;
  modifiers: HospBootstrapModifier[];
}

export interface HospBootstrapItem {
  id: string;
  category_id: string;
  station_id: string;
  name_ar: string;
  name_en: string | null;
  description: string | null;
  image_url: string | null;
  icon_key: string | null;
  prep_minutes: number;
  is_available: boolean;
  sort_order: number;
  modifier_groups: HospBootstrapModifierGroup[];
}

export interface HospBootstrapStation {
  id: string;
  name: string;
  kind: HospStationKind;
  opening_hours: HospOpeningHours;
  warn_minutes: number;
  late_minutes: number;
}

export interface HospBootstrap {
  device: { id: string; name: string; role: HospDeviceRole; company_id: HospCompanyId };
  company: {
    company_id: HospCompanyId;
    company_name_ar?: string | null;
    company_name_en?: string | null;
    enabled: boolean;
    languages: string[];
    idle_seconds: number;
    session_idle_minutes: number;
    max_items_per_order: number;
    max_items_per_session: number;
    timezone: string;
    logo_url: string | null;
    welcome_title_ar: string | null;
    welcome_title_en: string | null;
    has_admin_pin: boolean;
    admin_pin: string | null;
    ring_until_started: boolean;
    promo_slides: HospPromoSlide[];
  };
  location: {
    id: string;
    name: string;
    kind: HospLocationKind;
    floor: string | null;
    zone: string | null;
    owner_employee_name: string | null;
    archived: boolean;
  } | null;
  station: {
    id: string;
    name: string;
    kind: HospStationKind;
    warn_minutes: number;
    late_minutes: number;
    archived: boolean;
  } | null;
  topics: { company: string; location?: string; station?: string; delivery?: string; group_kitchen?: string };
  menu: {
    categories: Array<{ id: string; name_ar: string; name_en: string | null; icon_key: string | null; sort_order: number }>;
    items: HospBootstrapItem[];
    stations: HospBootstrapStation[];
  };
  companies?: Record<string, { name_ar: string; name_en: string; logo_url?: string | null }>;
  server_time: string;
}

export interface HospPairResult extends HospBootstrap {
  device_token: string;
  permanent_code?: string;
}

/* ---------- Orders, KDS, Delivery & Monthly Accounting ---------- */

export interface HospOrderDraftItem {
  menu_item_id: string;
  qty: number;
  modifier_ids?: string[];
  note?: string | null;
  guest_label?: string | null;
}

export interface HospOrderSerializedItem {
  id: string;
  round_no: number;
  menu_item_id: string;
  station_id: string;
  station_name: string | null;
  name_ar: string;
  name_en: string | null;
  icon_key: string | null;
  image_url: string | null;
  qty: number;
  note: string | null;
  guest_label: string | null;
  status: HospOrderItemStatus;
  unavailable_reason: string | null;
  started_at: string | null;
  ready_at: string | null;
  updated_at: string;
  modifiers: Array<{
    id?: string;
    modifier_id?: string | null;
    name_ar: string;
    name_en?: string | null;
    icon_key?: string | null;
  }>;
}

export interface HospOrderSerialized {
  id: string;
  company_id: string;
  business_date: string;
  daily_number: number;
  order_kind?: 'order' | 'service';
  service_type?: HospServiceRequestType | null;
  location_id: string;
  location_name: string;
  location_kind: HospLocationKind;
  floor: string | null;
  zone: string | null;
  device_id?: string | null;
  device_name?: string | null;
  session_id: string | null;
  parent_order_id: string | null;
  status: HospOrderStatus;
  scheduled_for: string | null;
  guest_name: string | null;
  host_employee_name: string | null;
  note: string | null;
  acknowledged_at?: string | null;
  is_on_hold?: boolean;
  hold_reason?: string | null;
  runner_pinged_at?: string | null;
  guest_rating?: number | null;
  apology_ack_at: string | null;
  ready_at: string | null;
  picked_up_at: string | null;
  delivered_at: string | null;
  created_at: string;
  items: HospOrderSerializedItem[];
  queued_offline?: boolean;
}

export interface HospGuestSessionSummary {
  id: string;
  guest_name: string | null;
  guest_count: number;
  host_employee_name: string | null;
  started_at: string;
}

export interface HospLocationState {
  session: HospGuestSessionSummary | null;
  orders: HospOrderSerialized[];
  favorite_item_ids: string[];
  popular_item_ids: string[];
}

export interface HospKdsCardItem {
  id: string;
  round_no: number;
  menu_item_id: string;
  station_id?: string;
  station_name?: string | null;
  name_ar: string;
  icon_key: string | null;
  qty: number;
  note: string | null;
  guest_label: string | null;
  status: HospOrderItemStatus;
  started_at: string | null;
  ready_at: string | null;
  updated_at: string;
  modifiers: Array<{ name_ar: string; icon_key: string | null }>;
}

export interface HospKdsCard {
  order_id: string;
  company_id?: string;
  daily_number: number;
  order_status: HospOrderStatus;
  location_name: string;
  location_kind: HospLocationKind;
  floor: string | null;
  zone: string | null;
  device_id?: string | null;
  device_name?: string | null;
  guest_name: string | null;
  host_employee_name: string | null;
  order_note: string | null;
  acknowledged_at?: string | null;
  is_on_hold?: boolean;
  hold_reason?: string | null;
  runner_pinged_at?: string | null;
  other_stations_pending?: number;
  cancel_requested_at: string | null;
  oldest_item_at: string;
  items: HospKdsCardItem[];
}

export interface HospKdsScheduledCard {
  order_id: string;
  company_id?: string;
  daily_number: number;
  scheduled_for: string;
  location_name: string;
  location_kind?: HospLocationKind;
  floor: string | null;
  zone?: string | null;
  device_id?: string | null;
  device_name?: string | null;
  guest_name: string | null;
  host_employee_name?: string | null;
  order_note: string | null;
  items: Array<{
    id: string;
    station_id?: string;
    station_name?: string | null;
    name_ar: string;
    qty: number;
    guest_label: string | null;
    note: string | null;
  }>;
}

export interface HospKdsBatchItem {
  menu_item_id: string;
  name_ar: string;
  icon_key: string | null;
  modifiers_label: string;
  total_qty: number;
}

export interface HospKdsServiceRequest {
  order_id: string;
  company_id?: string;
  daily_number: number;
  service_type: HospServiceRequestType;
  order_status: HospOrderStatus;
  location_name: string;
  location_kind?: HospLocationKind;
  floor: string | null;
  zone: string | null;
  device_id?: string | null;
  device_name?: string | null;
  guest_name: string | null;
  host_employee_name?: string | null;
  note: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export interface HospStationQueue {
  unstaffed_station_ids?: string[];
  active_orders: HospKdsCard[];
  service_requests?: HospKdsServiceRequest[];
  scheduled_orders: HospKdsScheduledCard[];
  batch_summary: HospKdsBatchItem[];
}

export interface HospDeliveryServiceRequest {
  order_id: string;
  company_id?: string;
  daily_number: number;
  service_type: HospServiceRequestType;
  order_status: HospOrderStatus;
  location_id: string;
  location_name: string;
  location_kind: HospLocationKind;
  floor: string | null;
  zone: string | null;
  device_id?: string | null;
  device_name?: string | null;
  guest_name: string | null;
  host_employee_name: string | null;
  note: string | null;
  acknowledged_at: string | null;
  picked_up_at: string | null;
  runner_pinged_at: string | null;
  created_at: string;
}

export interface HospDeliveryPreparingOrder {
  id: string;
  company_id?: string;
  parent_order_id: string | null;
  location_id: string;
  location_name: string;
  location_kind: HospLocationKind;
  floor: string | null;
  zone: string | null;
  device_id?: string | null;
  device_name?: string | null;
  daily_number: number;
  status: HospOrderStatus;
  is_on_hold: boolean;
  created_at: string;
  total_qty: number;
  ready_qty: number;
}

export interface HospDeliveryQueue {
  orders: HospOrderSerialized[];
  service_requests?: HospDeliveryServiceRequest[];
  preparing_addons: Array<{
    id: string;
    parent_order_id: string;
    location_id: string;
    daily_number: number;
    status: HospOrderStatus;
  }>;
  preparing_orders?: HospDeliveryPreparingOrder[];
  recent_delivered?: HospOrderSerialized[];
}

export interface HospMonthlyPostingLine {
  cost_center_code: string;
  is_fallback: boolean;
  locations_count: number;
  items_qty: number;
  amount: number;
}

export interface HospMonthlyPosting {
  id: string;
  company_id: string;
  period: string;
  journal_id: string | null;
  total_cost: number;
  status: 'draft' | 'posted' | 'cancelled';
  details: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface HospMonthlyPreview {
  company_id: string;
  period: string;
  expense_account_code: string;
  clearing_account_code: string;
  default_cost_center_code: string;
  total_cost: number;
  unmapped_locations_count: number;
  lines: HospMonthlyPostingLine[];
  existing_posting: HospMonthlyPosting | null;
}

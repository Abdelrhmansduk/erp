/**
 * ERP-side data access for the office hospitality module (admin page).
 *
 * Tables carry RLS: users read their company, managers (or HOLDING scope) write.
 * Privileged mutations run through `/api/hospitality-admin` (Cloudflare Edge).
 */
import { supabase } from './supabaseClient';
import { recoverSupabaseSessionFromEdgeOrGoogle } from './supabaseSessionBridge';
import type {
  HospArchiveResult,
  HospAuditLogRow,
  HospCategory,
  HospCompanySettings,
  HospDevice,
  HospDeviceRole,
  HospItemIngredient,
  HospLocation,
  HospMenuItem,
  HospModifier,
  HospModifierGroup,
  HospMonthlyPosting,
  HospMonthlyPreview,
  HospOrderDraftItem,
  HospOrderSerialized,
  HospPairingCode,
  HospServiceRequestType,
  HospStation,
} from '../types/hospitality';
import { buildStationHoursWithMode, normalizeClaimCode, toDeviceInsert } from '../hospitality/shared/hospitalityLogic';

export const HOSP_COLUMNS = {
  settings:
    'company_id,company_name_ar,company_name_en,enabled,max_devices,manager_emails,expense_account_code,clearing_account_code,default_cost_center_code,max_items_per_order,max_items_per_session,idle_seconds,session_idle_minutes,languages,timezone,logo_url,welcome_title_ar,welcome_title_en,admin_pin,stuck_order_minutes,ring_until_started,promo_slides,created_at,updated_at',
  settingsLegacy:
    'company_id,enabled,max_devices,manager_emails,expense_account_code,clearing_account_code,default_cost_center_code,max_items_per_order,max_items_per_session,idle_seconds,session_idle_minutes,languages,timezone,logo_url,welcome_title_ar,welcome_title_en,admin_pin,stuck_order_minutes,created_at,updated_at',
  locations:
    'id,company_id,name,kind,floor,zone,cost_center_code,owner_employee_id,owner_employee_name,archived_at,created_at,updated_at',
  stations: 'id,company_id,name,kind,opening_hours,warn_minutes,late_minutes,archived_at,created_at,updated_at',
  categories: 'id,company_id,name_ar,name_en,icon_key,sort_order,archived_at,created_at,updated_at',
  menuItems:
    'id,company_id,category_id,station_id,name_ar,name_en,description,image_url,icon_key,prep_minutes,unit_cost,is_available,sort_order,archived_at,created_at,updated_at',
  ingredients: 'id,company_id,menu_item_id,material_name_ar,unit,qty_per_unit,created_at',
  modifierGroups: 'id,company_id,menu_item_id,name_ar,name_en,min_select,max_select,sort_order',
  modifiers: 'id,company_id,group_id,name_ar,name_en,icon_key,extra_cost,is_default,is_available,sort_order,archived_at',
  modifiersLegacy: 'id,company_id,group_id,name_ar,name_en,icon_key,extra_cost,is_default,sort_order,archived_at',
  devices:
    'id,company_id,name,role,location_id,station_id,paired_at,last_seen_at,app_version,revoked_at,revoke_reason,created_at',
} as const;

function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
}

const nowIso = () => new Date().toISOString();

function isAuthOrJwtErrorMessage(msg: string): boolean {
  const low = (msg || '').toLowerCase();
  return (
    low.includes('invalid_or_expired_jwt') ||
    low.includes('unauthorized_kas_session') ||
    low.includes('jwt expired') ||
    low.includes('invalid jwt') ||
    low.includes('pgrst301') ||
    low.includes('http 401')
  );
}

function promptCloudSessionReactivationIfBrowser(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('kas-open-cloud-sync-modal'));
  }
}

async function callAdminGateway<T>(body: Record<string, unknown>): Promise<T> {
  const getActiveToken = async (): Promise<string | undefined> => {
    const { data: sessionData } = await supabase.auth
      .getSession()
      .catch(() => ({ data: { session: null } }));
    const sess = sessionData?.session;
    if (sess?.access_token && (!sess.expires_at || sess.expires_at * 1000 > Date.now() + 30_000)) {
      return sess.access_token;
    }
    const rec = await recoverSupabaseSessionFromEdgeOrGoogle();
    return rec.accessToken;
  };

  const sendGatewayRequest = async (token?: string) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const resp = await fetch('/api/hospitality-admin', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(body),
    });
    const payload = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      data?: T;
      error?: string;
    } | null;
    return { resp, payload };
  };

  const initialToken = await getActiveToken();
  let { resp, payload } = await sendGatewayRequest(initialToken);

  if (
    resp.status === 401 ||
    (payload?.error && isAuthOrJwtErrorMessage(payload.error))
  ) {
    const recovered = await recoverSupabaseSessionFromEdgeOrGoogle();
    // Retry once with recovered JWT, or without stale Authorization header so Edge session cookie authenticates
    ({ resp, payload } = await sendGatewayRequest(recovered.accessToken));
    if (resp.status === 401) {
      promptCloudSessionReactivationIfBrowser();
    }
  }

  if (!resp.ok || !payload || payload.ok === false) {
    throw new Error(payload?.error || `HTTP ${resp.status}`);
  }
  return payload.data as T;
}

async function deleteOne(table: string, id: string): Promise<void> {
  const rows = unwrap<Array<{ id: string }> | null>(await supabase.from(table).delete().eq('id', id).select('id'));
  if (!rows || rows.length === 0) {
    throw new Error('not allowed: row was not deleted');
  }
}

/* ---------------- Browser WebP Compressor + Supabase Storage ---------------- */

async function compressImageToWebp(file: File, targetW = 800, targetH = 600): Promise<Blob> {
  if (file.type === 'image/svg+xml') return file;
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;

  ctx.fillStyle = '#f6f6f6';
  ctx.fillRect(0, 0, targetW, targetH);

  // Center-crop to 4:3 aspect ratio
  const targetRatio = targetW / targetH;
  const srcRatio = bitmap.width / bitmap.height;
  let sx = 0;
  let sy = 0;
  let sw = bitmap.width;
  let sh = bitmap.height;
  if (srcRatio > targetRatio) {
    sw = Math.round(bitmap.height * targetRatio);
    sx = Math.round((bitmap.width - sw) / 2);
  } else if (srcRatio < targetRatio) {
    sh = Math.round(bitmap.width / targetRatio);
    sy = Math.round((bitmap.height - sh) / 2);
  }
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, targetW, targetH);
  bitmap.close?.();

  return new Promise<Blob>((resolve) => {
    canvas.toBlob(
      blob => resolve(blob || file),
      'image/webp',
      0.84
    );
  });
}

export async function uploadHospitalityImage(companyId: string, file: File): Promise<string> {
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('حجم الصورة كبير جدا (الحد الأقصى قبل الضغط 12 ميجابايت).');
  }
  const blob = await compressImageToWebp(file);
  const ext = file.type === 'image/svg+xml' ? 'svg' : 'webp';
  const contentType = ext === 'svg' ? 'image/svg+xml' : 'image/webp';
  const path = `${companyId.toUpperCase()}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from('hospitality-media').upload(path, blob, {
    contentType,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw new Error(error.message);

  const { data } = supabase.storage.from('hospitality-media').getPublicUrl(path);
  return data.publicUrl;
}

/* ---------------- Company settings ---------------- */

export async function listCompanySettings(): Promise<HospCompanySettings[]> {
  const res = await supabase.from('hosp_company_settings').select(HOSP_COLUMNS.settings).order('company_id');
  if (res.error && res.error.message.includes('does not exist')) {
    const legacy = unwrap<Array<Omit<HospCompanySettings, 'ring_until_started' | 'promo_slides'>>>(
      await supabase.from('hosp_company_settings').select(HOSP_COLUMNS.settingsLegacy).order('company_id')
    );
    return legacy.map(r => ({ ...r, ring_until_started: true, promo_slides: [] }));
  }
  return unwrap(res);
}

export async function getManageableCompanies(): Promise<string[]> {
  const data = unwrap<string[] | null>(await supabase.rpc('hosp_my_manageable_companies'));
  return Array.isArray(data) ? data : [];
}

export type HospSettingsPatch = Partial<
  Pick<
    HospCompanySettings,
    | 'company_name_ar'
    | 'company_name_en'
    | 'enabled'
    | 'max_devices'
    | 'manager_emails'
    | 'expense_account_code'
    | 'clearing_account_code'
    | 'default_cost_center_code'
    | 'max_items_per_order'
    | 'max_items_per_session'
    | 'idle_seconds'
    | 'session_idle_minutes'
    | 'languages'
    | 'logo_url'
    | 'welcome_title_ar'
    | 'welcome_title_en'
    | 'admin_pin'
    | 'stuck_order_minutes'
    | 'ring_until_started'
    | 'promo_slides'
  >
>;

export async function updateCompanySettings(companyId: string, patch: HospSettingsPatch): Promise<HospCompanySettings> {
  return unwrap(
    await supabase.from('hosp_company_settings').update(patch).eq('company_id', companyId).select(HOSP_COLUMNS.settings).single()
  );
}

export interface CreateHospitalityCompanyInput {
  companyId: string;
  companyNameAr: string;
  companyNameEn?: string | null;
  logoUrl?: string | null;
  welcomeTitleAr?: string | null;
  welcomeTitleEn?: string | null;
  maxDevices?: number;
  managerEmails?: string[];
  expenseAccountCode?: string | null;
  clearingAccountCode?: string | null;
  defaultCostCenterCode?: string | null;
  cloneFromCompanyId?: string | null;
  seedDefaultMenu?: boolean;
  seedDefaultLocations?: boolean;
}

export interface CreateHospitalityCompanyResult {
  ok: boolean;
  company_id: string;
  company_name_ar: string;
  company_name_en: string;
  locations_added: number;
  clone_result?: Record<string, unknown> | null;
  seed_result?: Record<string, unknown> | null;
}

export async function createHospitalityCompany(
  input: CreateHospitalityCompanyInput
): Promise<CreateHospitalityCompanyResult> {
  return callAdminGateway<CreateHospitalityCompanyResult>({
    action: 'create_company',
    ...input,
  });
}

export async function deleteHospitalityCompany(
  companyId: string
): Promise<{ ok: boolean; deleted_company_id: string }> {
  return callAdminGateway<{ ok: boolean; deleted_company_id: string }>({
    action: 'delete_company',
    companyId,
  });
}

/* ---------------- Locations, Cost Centers, Employees & Favorites ---------------- */

export async function listLocations(companyId: string): Promise<HospLocation[]> {
  return unwrap(
    await supabase.from('hosp_locations').select(HOSP_COLUMNS.locations).eq('company_id', companyId).order('name')
  );
}

export type HospLocationDraft = Pick<
  HospLocation,
  'name' | 'kind' | 'floor' | 'zone' | 'cost_center_code' | 'owner_employee_id' | 'owner_employee_name'
>;

export async function saveLocation(companyId: string, draft: HospLocationDraft, id?: string): Promise<HospLocation> {
  const payload = {
    name: draft.name.trim(),
    kind: draft.kind,
    floor: draft.floor?.trim() || null,
    zone: draft.zone?.trim() || null,
    cost_center_code: draft.cost_center_code?.trim() || null,
    owner_employee_id: draft.owner_employee_id?.trim() || null,
    owner_employee_name: draft.owner_employee_name?.trim() || null,
  };
  const query = id
    ? supabase.from('hosp_locations').update(payload).eq('id', id)
    : supabase.from('hosp_locations').insert({ ...payload, company_id: companyId });
  return unwrap(await query.select(HOSP_COLUMNS.locations).single());
}

export async function archiveLocation(id: string): Promise<HospArchiveResult> {
  return callAdminGateway<HospArchiveResult>({ action: 'archive_location', locationId: id });
}

export async function restoreLocation(id: string): Promise<void> {
  unwrap(await supabase.from('hosp_locations').update({ archived_at: null }).eq('id', id).select('id'));
}

export async function deleteLocation(id: string): Promise<void> {
  await deleteOne('hosp_locations', id);
}

export async function bulkUpdateLocationsCostCenter(locationIds: string[], costCenterCode: string | null): Promise<void> {
  if (locationIds.length === 0) return;
  unwrap(
    await supabase
      .from('hosp_locations')
      .update({ cost_center_code: costCenterCode?.trim() || null })
      .in('id', locationIds)
      .select('id')
  );
}

export async function bulkSetLocationsArchived(locationIds: string[], archived: boolean): Promise<void> {
  if (locationIds.length === 0) return;
  if (archived) {
    for (const id of locationIds) {
      const res = await archiveLocation(id);
      if (!res.ok) {
        throw new Error(`تعذرت أرشفة أحد الأماكن لوجود ${res.open_orders ?? 0} طلب نشط عليه.`);
      }
    }
    return;
  }
  unwrap(await supabase.from('hosp_locations').update({ archived_at: null }).in('id', locationIds).select('id'));
}

export async function reassignAndDeleteAdmin(
  companyId: string,
  entity: 'station' | 'category' | 'location' | 'menu_item',
  sourceId: string,
  targetId?: string | null
): Promise<{ ok: boolean; moved_count: number }> {
  return callAdminGateway<{ ok: boolean; moved_count: number }>({
    action: 'reassign_and_delete',
    companyId,
    entity,
    sourceId,
    targetId: targetId || null,
  });
}

export async function listLocationFavorites(locationId: string): Promise<string[]> {
  const rows = unwrap<Array<{ menu_item_id: string }>>(
    await supabase
      .from('hosp_location_favorites')
      .select('menu_item_id')
      .eq('location_id', locationId)
      .order('sort_order')
  );
  return rows.map(r => r.menu_item_id);
}

export async function saveLocationFavorites(companyId: string, locationId: string, menuItemIds: string[]): Promise<void> {
  unwrap(await supabase.from('hosp_location_favorites').delete().eq('location_id', locationId));
  if (menuItemIds.length === 0) return;
  const rows = menuItemIds.map((menu_item_id, idx) => ({
    company_id: companyId,
    location_id: locationId,
    menu_item_id,
    sort_order: idx,
  }));
  unwrap(await supabase.from('hosp_location_favorites').insert(rows));
}

export async function listErpCostCenters(companyId: string): Promise<Array<{ code: string; name: string }>> {
  const { data } = await supabase
    .from('cost_centers')
    .select('code,name')
    .eq('company_id', companyId)
    .order('code')
    .limit(200);
  return (data ?? []).filter((r): r is { code: string; name: string } => Boolean(r?.code));
}

export async function listErpEmployees(companyId: string): Promise<Array<{ id: string; name: string }>> {
  const { data } = await supabase
    .from('employees')
    .select('id,name')
    .eq('company_id', companyId)
    .order('name')
    .limit(300);
  return (data ?? []).filter((r): r is { id: string; name: string } => Boolean(r?.id && r?.name));
}

/* ---------------- Stations ---------------- */

export async function listStations(companyId: string): Promise<HospStation[]> {
  return unwrap(await supabase.from('hosp_stations').select(HOSP_COLUMNS.stations).eq('company_id', companyId).order('name'));
}

export async function listAllStations(): Promise<HospStation[]> {
  return unwrap(await supabase.from('hosp_stations').select(HOSP_COLUMNS.stations).order('name'));
}

export type HospStationDraft = Pick<HospStation, 'name' | 'kind' | 'opening_hours' | 'warn_minutes' | 'late_minutes'>;

export async function saveStation(companyId: string, draft: HospStationDraft, id?: string): Promise<HospStation> {
  const payload = { ...draft, name: draft.name.trim() };
  const query = id
    ? supabase.from('hosp_stations').update(payload).eq('id', id)
    : supabase.from('hosp_stations').insert({ ...payload, company_id: companyId });
  return unwrap(await query.select(HOSP_COLUMNS.stations).single());
}

export async function archiveStation(id: string): Promise<HospArchiveResult> {
  return callAdminGateway<HospArchiveResult>({ action: 'archive_station', stationId: id });
}

export async function restoreStation(id: string): Promise<void> {
  unwrap(await supabase.from('hosp_stations').update({ archived_at: null }).eq('id', id).select('id'));
}

export async function deleteStation(id: string): Promise<void> {
  await deleteOne('hosp_stations', id);
}

export async function setStationOpenModeAdmin(
  station: HospStation,
  action: 'force_open' | 'open_today' | 'force_closed' | 'schedule' | 'open_24_7',
  timeZone = 'Asia/Riyadh'
): Promise<HospStation> {
  const nextHours = buildStationHoursWithMode(station.opening_hours, action, timeZone);
  return unwrap(
    await supabase
      .from('hosp_stations')
      .update({ opening_hours: nextHours })
      .eq('id', station.id)
      .select(HOSP_COLUMNS.stations)
      .single()
  );
}

/* ---------------- Menu & Saudi Default Seed ---------------- */

export interface HospMenuData {
  categories: HospCategory[];
  items: HospMenuItem[];
  groups: HospModifierGroup[];
  modifiers: HospModifier[];
  ingredients?: HospItemIngredient[];
}

export async function loadMenu(companyId: string): Promise<HospMenuData> {
  const [categories, items, groups, modPrimary, ingredientsRes] = await Promise.all([
    supabase.from('hosp_categories').select(HOSP_COLUMNS.categories).eq('company_id', companyId).order('sort_order').order('name_ar'),
    supabase.from('hosp_menu_items').select(HOSP_COLUMNS.menuItems).eq('company_id', companyId).order('sort_order').order('name_ar'),
    supabase.from('hosp_modifier_groups').select(HOSP_COLUMNS.modifierGroups).eq('company_id', companyId).order('sort_order'),
    supabase.from('hosp_modifiers').select(HOSP_COLUMNS.modifiers).eq('company_id', companyId).order('sort_order'),
    supabase.from('hosp_item_ingredients').select(HOSP_COLUMNS.ingredients).eq('company_id', companyId).order('created_at'),
  ]);
  let rawMods: HospModifier[];
  if (modPrimary.error && modPrimary.error.message.includes('is_available')) {
    const legacyMods = await supabase
      .from('hosp_modifiers')
      .select(HOSP_COLUMNS.modifiersLegacy)
      .eq('company_id', companyId)
      .order('sort_order');
    rawMods = unwrap<HospModifier[]>(legacyMods).map(m => ({ ...m, is_available: true }));
  } else {
    rawMods = unwrap<HospModifier[]>(modPrimary).map(m => ({ ...m, is_available: m.is_available !== false }));
  }
  const ingredients = ingredientsRes.error
    ? []
    : (ingredientsRes.data ?? []).map(ing => ({ ...ing, qty_per_unit: Number(ing.qty_per_unit) }));
  return {
    categories: unwrap(categories),
    items: unwrap(items).map(i => ({ ...i, unit_cost: Number(i.unit_cost) })),
    groups: unwrap(groups),
    modifiers: rawMods.map(m => ({ ...m, extra_cost: Number(m.extra_cost) })),
    ingredients,
  };
}

export async function saveItemIngredient(
  companyId: string,
  draft: { menu_item_id: string; material_name_ar: string; unit: string; qty_per_unit: number },
  id?: string
): Promise<HospItemIngredient> {
  const payload = {
    menu_item_id: draft.menu_item_id,
    material_name_ar: draft.material_name_ar.trim(),
    unit: draft.unit.trim() || 'جم',
    qty_per_unit: Math.max(0.01, Number(draft.qty_per_unit) || 1),
  };
  const query = id
    ? supabase.from('hosp_item_ingredients').update(payload).eq('id', id)
    : supabase.from('hosp_item_ingredients').insert({ ...payload, company_id: companyId });
  const row = unwrap<HospItemIngredient>(await query.select(HOSP_COLUMNS.ingredients).single());
  return { ...row, qty_per_unit: Number(row.qty_per_unit) };
}

export async function deleteItemIngredient(id: string): Promise<void> {
  await deleteOne('hosp_item_ingredients', id);
}

export async function seedDefaultIngredients(
  companyId: string,
  overwrite = false
): Promise<{ ok: boolean; added_items: number; added_rows: number }> {
  return callAdminGateway<{ ok: boolean; added_items: number; added_rows: number }>({
    action: 'seed_default_ingredients',
    companyId,
    overwrite,
  });
}

export async function cloneCompanyCatalog(input: {
  sourceCompanyId: string;
  companyId: string;
  includeMenu?: boolean;
  includeIngredients?: boolean;
  includePromos?: boolean;
  overwritePrices?: boolean;
}): Promise<{
  ok: boolean;
  categories_added: number;
  items_added: number;
  items_updated: number;
  promos_copied: number;
}> {
  return callAdminGateway({
    action: 'clone_company_catalog',
    ...input,
  });
}

export async function bulkUpdateMenuItems(
  itemIds: string[],
  patch: Partial<Pick<HospMenuItem, 'station_id' | 'category_id' | 'is_available' | 'unit_cost' | 'prep_minutes'>> & {
    archived?: boolean;
  }
): Promise<void> {
  if (itemIds.length === 0) return;
  const payload: Record<string, unknown> = {};
  if (patch.station_id !== undefined) payload.station_id = patch.station_id;
  if (patch.category_id !== undefined) payload.category_id = patch.category_id;
  if (patch.is_available !== undefined) payload.is_available = patch.is_available;
  if (patch.unit_cost !== undefined) payload.unit_cost = Math.max(0, Number(patch.unit_cost) || 0);
  if (patch.prep_minutes !== undefined) payload.prep_minutes = Math.max(1, Number(patch.prep_minutes) || 5);
  if (patch.archived !== undefined) payload.archived_at = patch.archived ? nowIso() : null;
  unwrap(await supabase.from('hosp_menu_items').update(payload).in('id', itemIds).select('id'));
}

export async function seedDefaultSaudiMenu(companyId: string): Promise<{ ok: boolean; added_items: number }> {
  return callAdminGateway<{ ok: boolean; added_items: number }>({
    action: 'seed_default_menu',
    companyId,
  });
}

export async function saveCategory(
  companyId: string,
  draft: Pick<HospCategory, 'name_ar' | 'name_en' | 'icon_key' | 'sort_order'>,
  id?: string
): Promise<HospCategory> {
  const payload = {
    name_ar: draft.name_ar.trim(),
    name_en: draft.name_en?.trim() || null,
    icon_key: draft.icon_key || null,
    sort_order: draft.sort_order,
  };
  const query = id
    ? supabase.from('hosp_categories').update(payload).eq('id', id)
    : supabase.from('hosp_categories').insert({ ...payload, company_id: companyId });
  return unwrap(await query.select(HOSP_COLUMNS.categories).single());
}

export type HospMenuItemDraft = Pick<
  HospMenuItem,
  | 'category_id'
  | 'station_id'
  | 'name_ar'
  | 'name_en'
  | 'description'
  | 'image_url'
  | 'icon_key'
  | 'prep_minutes'
  | 'unit_cost'
  | 'is_available'
  | 'sort_order'
>;

export async function saveMenuItem(companyId: string, draft: HospMenuItemDraft, id?: string): Promise<HospMenuItem> {
  const payload = {
    ...draft,
    name_ar: draft.name_ar.trim(),
    name_en: draft.name_en?.trim() || null,
    description: draft.description?.trim() || null,
    image_url: draft.image_url?.trim() || null,
    icon_key: draft.icon_key || null,
    prep_minutes: Math.max(1, Number(draft.prep_minutes) || 5),
    unit_cost: Math.max(0, Number(draft.unit_cost) || 0),
  };
  const query = id
    ? supabase.from('hosp_menu_items').update(payload).eq('id', id)
    : supabase.from('hosp_menu_items').insert({ ...payload, company_id: companyId });
  return unwrap(await query.select(HOSP_COLUMNS.menuItems).single());
}

export async function setMenuItemAvailability(id: string, isAvailable: boolean): Promise<void> {
  unwrap(await supabase.from('hosp_menu_items').update({ is_available: isAvailable }).eq('id', id).select('id'));
}

export async function enableAllCompanyMenuItems(companyId: string): Promise<void> {
  unwrap(
    await supabase
      .from('hosp_menu_items')
      .update({ is_available: true })
      .eq('company_id', companyId)
      .is('archived_at', null)
      .eq('is_available', false)
      .select('id')
  );
}

export async function setModifierAvailability(id: string, isAvailable: boolean): Promise<void> {
  const res = await supabase.from('hosp_modifiers').update({ is_available: isAvailable }).eq('id', id).select('id');
  if (res.error && res.error.message.includes('is_available')) {
    await setArchived('hosp_modifiers', id, !isAvailable);
    return;
  }
  unwrap(res);
}

export async function setModifierDefault(groupId: string, modifierId: string, isDefault: boolean, maxSelect = 1): Promise<void> {
  if (isDefault && maxSelect === 1) {
    unwrap(await supabase.from('hosp_modifiers').update({ is_default: false }).eq('group_id', groupId).select('id'));
  }
  unwrap(await supabase.from('hosp_modifiers').update({ is_default: isDefault }).eq('id', modifierId).select('id'));
}

type ArchivableMenuTable = 'hosp_categories' | 'hosp_menu_items' | 'hosp_modifiers';

export async function setArchived(table: ArchivableMenuTable, id: string, archived: boolean): Promise<void> {
  unwrap(await supabase.from(table).update({ archived_at: archived ? nowIso() : null }).eq('id', id).select('id'));
}

export async function deleteMenuRow(table: ArchivableMenuTable | 'hosp_modifier_groups', id: string): Promise<void> {
  await deleteOne(table, id);
}

export async function saveModifierGroup(
  companyId: string,
  draft: Pick<HospModifierGroup, 'menu_item_id' | 'name_ar' | 'name_en' | 'min_select' | 'max_select' | 'sort_order'>,
  id?: string
): Promise<HospModifierGroup> {
  const payload = { ...draft, name_ar: draft.name_ar.trim(), name_en: draft.name_en?.trim() || null };
  const query = id
    ? supabase.from('hosp_modifier_groups').update(payload).eq('id', id)
    : supabase.from('hosp_modifier_groups').insert({ ...payload, company_id: companyId });
  return unwrap(await query.select(HOSP_COLUMNS.modifierGroups).single());
}

export async function saveModifier(
  companyId: string,
  draft: Pick<HospModifier, 'group_id' | 'name_ar' | 'name_en' | 'icon_key' | 'extra_cost' | 'is_default' | 'sort_order'> & {
    is_available?: boolean;
  },
  id?: string
): Promise<HospModifier> {
  const basePayload = {
    group_id: draft.group_id,
    name_ar: draft.name_ar.trim(),
    name_en: draft.name_en?.trim() || null,
    icon_key: draft.icon_key || null,
    extra_cost: Math.max(0, Number(draft.extra_cost) || 0),
    is_default: draft.is_default,
    sort_order: draft.sort_order,
  };
  const fullPayload = { ...basePayload, is_available: draft.is_available !== false };
  const primaryQuery = id
    ? supabase.from('hosp_modifiers').update(fullPayload).eq('id', id)
    : supabase.from('hosp_modifiers').insert({ ...fullPayload, company_id: companyId });
  const res = await primaryQuery.select(HOSP_COLUMNS.modifiers).single();
  if (res.error && res.error.message.includes('is_available')) {
    const legacyQuery = id
      ? supabase.from('hosp_modifiers').update(basePayload).eq('id', id)
      : supabase.from('hosp_modifiers').insert({ ...basePayload, company_id: companyId });
    return { ...unwrap(await legacyQuery.select(HOSP_COLUMNS.modifiersLegacy).single()), is_available: true };
  }
  return unwrap(res);
}

/* ---------------- Devices ---------------- */

export async function listDevices(companyId: string, includeSharedKitchen = true): Promise<HospDevice[]> {
  let query = supabase.from('hosp_devices').select(HOSP_COLUMNS.devices);
  if (includeSharedKitchen) {
    query = query.or(`company_id.eq.${companyId},role.in.(station,delivery)`);
  } else {
    query = query.eq('company_id', companyId);
  }
  return unwrap(await query.order('created_at', { ascending: false }));
}

export async function createDevice(draft: {
  company_id: string;
  name: string;
  role: HospDeviceRole;
  location_id?: string | null;
  station_id?: string | null;
}): Promise<HospDevice> {
  const row = toDeviceInsert(draft);
  const first = await supabase.from('hosp_devices').insert(row).select(HOSP_COLUMNS.devices).single();
  if (first.error && (isAuthOrJwtErrorMessage(first.error.message) || first.error.message.toLowerCase().includes('row-level security'))) {
    const rec = await recoverSupabaseSessionFromEdgeOrGoogle();
    if (rec.ok) {
      return unwrap(await supabase.from('hosp_devices').insert(row).select(HOSP_COLUMNS.devices).single());
    }
    promptCloudSessionReactivationIfBrowser();
  }
  return unwrap(first);
}

export async function updateDevice(
  id: string,
  patch: { name?: string; location_id?: string | null; station_id?: string | null }
): Promise<HospDevice> {
  const payload: Record<string, unknown> = {};
  if (patch.name !== undefined) payload.name = patch.name.trim();
  if (patch.location_id !== undefined) payload.location_id = patch.location_id;
  if (patch.station_id !== undefined) payload.station_id = patch.station_id;
  const first = await supabase.from('hosp_devices').update(payload).eq('id', id).select(HOSP_COLUMNS.devices).single();
  if (first.error && (isAuthOrJwtErrorMessage(first.error.message) || first.error.message.toLowerCase().includes('row-level security'))) {
    const rec = await recoverSupabaseSessionFromEdgeOrGoogle();
    if (rec.ok) {
      return unwrap(await supabase.from('hosp_devices').update(payload).eq('id', id).select(HOSP_COLUMNS.devices).single());
    }
    promptCloudSessionReactivationIfBrowser();
  }
  return unwrap(first);
}

export async function issuePairingCode(deviceId: string): Promise<HospPairingCode> {
  return callAdminGateway<HospPairingCode>({ action: 'issue_pairing_code', deviceId });
}

export async function approveDeviceClaim(
  deviceId: string,
  claimCode: string
): Promise<{ ok: boolean; claim_code: string; device_id: string; code: string; expires_at: string }> {
  return callAdminGateway({
    action: 'approve_device_claim',
    deviceId,
    claimCode: normalizeClaimCode(claimCode),
  });
}

export async function revokeDevice(deviceId: string, reason?: string): Promise<void> {
  await callAdminGateway({ action: 'revoke_device', deviceId, reason: reason ?? null });
}

export async function deleteDevice(deviceId: string): Promise<boolean> {
  const rows = unwrap(await supabase.from('hosp_devices').delete().eq('id', deviceId).select('id'));
  return Array.isArray(rows) && rows.length > 0;
}

export async function deleteDevicesAdmin(
  companyId: string,
  mode: 'selected' | 'force_selected' | 'purge_revoked',
  deviceIds?: string[]
): Promise<{ ok: boolean; deleted_count: number }> {
  return callAdminGateway<{ ok: boolean; deleted_count: number }>({
    action: 'delete_devices',
    companyId,
    mode,
    deviceIds: deviceIds ?? null,
  });
}

/* ---------------- Live Operations & Host Ordering ---------------- */

export interface HospLiveOrderRow {
  id: string;
  company_id?: string;
  daily_number: number;
  business_date: string;
  order_kind?: 'order' | 'service';
  service_type?: HospServiceRequestType | null;
  location_id: string;
  location_name?: string | null;
  source_device_id?: string | null;
  delivered_by_device_id?: string | null;
  delivered_by_device_name?: string | null;
  session_id?: string | null;
  device_name?: string | null;
  status: string;
  scheduled_for: string | null;
  guest_name_snapshot: string | null;
  guest_rating?: number | null;
  is_on_hold?: boolean;
  hold_reason?: string | null;
  note: string | null;
  created_at: string;
  acknowledged_at?: string | null;
  ready_at: string | null;
  picked_up_at?: string | null;
  delivered_at: string | null;
  cancel_requested_at?: string | null;
  cancelled_at?: string | null;
  updated_at?: string | null;
  items: Array<{
    id: string;
    menu_item_id?: string;
    station_id?: string;
    name_snapshot: string;
    qty: number;
    unit_cost: number;
    status: string;
    guest_label: string | null;
    unavailable_reason: string | null;
    started_at?: string | null;
    ready_at?: string | null;
    created_at?: string | null;
  }>;
}

export async function listLiveAndRecentOrders(companyId: string, limit = 200): Promise<HospLiveOrderRow[]> {
  let primaryQuery = supabase
    .from('hosp_orders')
    .select(
      'id,company_id,daily_number,business_date,order_kind,service_type,location_id,source_device_id,delivered_by_device_id,session_id,status,scheduled_for,guest_name_snapshot,guest_rating,is_on_hold,hold_reason,note,created_at,acknowledged_at,ready_at,picked_up_at,delivered_at,cancel_requested_at,cancelled_at,updated_at'
    );
  if (companyId !== 'ALL') {
    primaryQuery = primaryQuery.eq('company_id', companyId);
  }
  const primaryRes = await primaryQuery.order('created_at', { ascending: false }).limit(limit);
  let orders: Array<Omit<HospLiveOrderRow, 'items'>>;
  if (primaryRes.error && primaryRes.error.message.includes('does not exist')) {
    let legacyQuery = supabase
      .from('hosp_orders')
      .select('id,company_id,daily_number,business_date,location_id,session_id,status,scheduled_for,guest_name_snapshot,note,created_at,ready_at,delivered_at');
    if (companyId !== 'ALL') {
      legacyQuery = legacyQuery.eq('company_id', companyId);
    }
    orders = unwrap<Array<Omit<HospLiveOrderRow, 'items'>>>(
      await legacyQuery.order('created_at', { ascending: false }).limit(limit)
    );
  } else {
    orders = unwrap<Array<Omit<HospLiveOrderRow, 'items'>>>(primaryRes);
  }
  if (orders.length === 0) return [];
  const orderIds = orders.map(o => o.id);
  const locationIds = Array.from(new Set(orders.map(o => o.location_id).filter(Boolean)));
  const [itemsRes, devicesRes, locationsRes] = await Promise.all([
    supabase
      .from('hosp_order_items')
      .select('id,order_id,menu_item_id,station_id,name_snapshot,qty,unit_cost,status,guest_label,unavailable_reason,started_at,ready_at,created_at')
      .in('order_id', orderIds),
    supabase
      .from('hosp_devices')
      .select('id,name,location_id,revoked_at'),
    locationIds.length > 0
      ? supabase.from('hosp_locations').select('id,name,floor').in('id', locationIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; floor: string | null }>, error: null }),
  ]);
  const items = unwrap<
    Array<{
      id: string;
      order_id: string;
      menu_item_id?: string;
      station_id?: string;
      name_snapshot: string;
      qty: number;
      unit_cost: number;
      status: string;
      guest_label: string | null;
      unavailable_reason: string | null;
      started_at?: string | null;
      ready_at?: string | null;
      created_at?: string | null;
    }>
  >(itemsRes);
  const devList = devicesRes.error ? [] : (devicesRes.data ?? []);
  const devById = new Map<string, string>();
  const devByLoc = new Map<string, string>();
  for (const d of devList) {
    devById.set(d.id, d.name);
    if (d.location_id && !d.revoked_at && !devByLoc.has(d.location_id)) {
      devByLoc.set(d.location_id, d.name);
    }
  }
  const locList = locationsRes.error ? [] : (locationsRes.data ?? []);
  const locById = new Map<string, string>();
  for (const loc of locList) {
    locById.set(loc.id, loc.floor ? `${loc.name} (طابق ${loc.floor})` : loc.name);
  }
  const byOrder = new Map<string, HospLiveOrderRow['items']>();
  for (const it of items) {
    const arr = byOrder.get(it.order_id) ?? [];
    arr.push({ ...it, unit_cost: Number(it.unit_cost) });
    byOrder.set(it.order_id, arr);
  }
  return orders.map(o => ({
    ...o,
    location_name: locById.get(o.location_id) ?? null,
    device_name:
      (o.source_device_id ? devById.get(o.source_device_id) : undefined) ??
      devByLoc.get(o.location_id) ??
      (o.session_id ? 'لوحة الإدارة / الاستقبال' : null),
    delivered_by_device_name: o.delivered_by_device_id ? devById.get(o.delivered_by_device_id) ?? null : null,
    items: byOrder.get(o.id) ?? [],
  }));
}

export async function createHostOrder(input: {
  companyId: string;
  locationId: string;
  items: HospOrderDraftItem[];
  guestName?: string;
  guestCount?: number;
  hostEmployeeName?: string;
  crmClientId?: string;
  scheduledFor?: string | null;
  note?: string;
}): Promise<HospOrderSerialized> {
  return callAdminGateway<HospOrderSerialized>({
    action: 'create_host_order',
    ...input,
  });
}

export async function forceCloseOrder(orderId: string, closeAction: 'deliver' | 'cancel', reason?: string): Promise<void> {
  await callAdminGateway({ action: 'force_close_order', orderId, closeAction, reason: reason ?? null });
}

export async function deleteOrdersAdmin(
  companyId: string,
  mode: 'selected' | 'purge_cancelled' | 'purge_unposted_all',
  orderIds?: string[],
  beforeDate?: string | null
): Promise<{ ok: boolean; deleted_count: number; skipped_posted_count: number }> {
  return callAdminGateway<{ ok: boolean; deleted_count: number; skipped_posted_count: number }>({
    action: 'delete_orders',
    companyId,
    mode,
    orderIds: orderIds ?? null,
    beforeDate: beforeDate ?? null,
  });
}

/* ---------------- Reports, Guest Ratings, Apologies & Detailed Exports ---------------- */

export interface HospAnalyticsFilters {
  locationId?: string;
  costCenterCode?: string;
  stationId?: string;
  status?: 'all' | 'delivered' | 'active' | 'cancelled';
}

export interface HospAnalyticsSummary {
  totalOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  totalCupsAndItems: number;
  totalCost: number;
  avgPrepMinutes: number;
  avgDeliveryMinutes: number;
  apologyRatePct: number;
  avgRating: number;
  ratedOrdersCount: number;
  ratingBreakdown: Record<number, number>;
  lowRatedOrders: Array<{
    orderId: string;
    dailyNumber: number;
    locationName: string;
    guestName: string | null;
    rating: number;
    createdAt: string;
    deliveredAt: string | null;
    itemsSummary: string;
  }>;
  apologyLog: Array<{
    orderId: string;
    dailyNumber: number;
    locationName: string;
    itemNameAr: string;
    qty: number;
    reason: string;
    createdAt: string;
  }>;
  detailedOrders: Array<{
    orderId: string;
    dailyNumber: number;
    businessDate: string;
    locationName: string;
    costCenterCode: string;
    guestName: string | null;
    status: string;
    itemsSummary: string;
    totalCost: number;
    rating: number | null;
    createdAt: string;
    readyAt: string | null;
    deliveredAt: string | null;
    cancelledAt: string | null;
  }>;
  byLocation: Array<{
    locationId: string;
    locationName: string;
    costCenterCode: string;
    ordersCount: number;
    itemsQty: number;
    totalCost: number;
  }>;
  topItems: Array<{
    menuItemId: string;
    nameAr: string;
    qty: number;
    totalCost: number;
    apologies: number;
  }>;
  rawMaterials: Array<{
    materialNameAr: string;
    totalQty: number;
  }>;
  hourlyBuckets: Array<{ hour: number; qty: number }>;
}

export async function loadHospitalityAnalytics(
  companyId: string,
  fromDate: string,
  toDate: string,
  filters: HospAnalyticsFilters = {}
): Promise<HospAnalyticsSummary> {
  const [locations, orders, ingredients] = await Promise.all([
    listLocations(companyId),
    supabase
      .from('hosp_orders')
      .select('id,daily_number,location_id,status,business_date,guest_name_snapshot,guest_rating,created_at,ready_at,delivered_at,cancelled_at')
      .eq('company_id', companyId)
      .gte('business_date', fromDate)
      .lte('business_date', toDate)
      .order('created_at', { ascending: false })
      .limit(2000),
    supabase
      .from('hosp_item_ingredients')
      .select('menu_item_id,material_name_ar,qty_per_unit')
      .eq('company_id', companyId),
  ]);

  const locMap = new Map(locations.map(l => [l.id, l]));
  const rawOrderRows = unwrap<
    Array<{
      id: string;
      daily_number: number;
      location_id: string;
      status: string;
      business_date: string;
      guest_name_snapshot?: string | null;
      guest_rating?: number | null;
      created_at: string;
      ready_at: string | null;
      delivered_at: string | null;
      cancelled_at?: string | null;
    }>
  >(orders);

  const filteredOrders = rawOrderRows.filter(o => {
    if (filters.locationId && o.location_id !== filters.locationId) return false;
    if (filters.costCenterCode) {
      const locCc = locMap.get(o.location_id)?.cost_center_code ?? '-';
      if (locCc !== filters.costCenterCode) return false;
    }
    if (filters.status && filters.status !== 'all') {
      if (filters.status === 'delivered' && o.status !== 'delivered') return false;
      if (filters.status === 'cancelled' && o.status !== 'cancelled') return false;
      if (filters.status === 'active' && (o.status === 'delivered' || o.status === 'cancelled')) return false;
    }
    return true;
  });

  if (filteredOrders.length === 0) {
    return {
      totalOrders: 0,
      deliveredOrders: 0,
      cancelledOrders: 0,
      totalCupsAndItems: 0,
      totalCost: 0,
      avgPrepMinutes: 0,
      avgDeliveryMinutes: 0,
      apologyRatePct: 0,
      avgRating: 0,
      ratedOrdersCount: 0,
      ratingBreakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      lowRatedOrders: [],
      apologyLog: [],
      detailedOrders: [],
      byLocation: [],
      topItems: [],
      rawMaterials: [],
      hourlyBuckets: [],
    };
  }

  const orderIds = filteredOrders.map(o => o.id);
  const allItemRows = unwrap<
    Array<{
      order_id: string;
      menu_item_id: string;
      station_id?: string;
      name_snapshot: string;
      qty: number;
      unit_cost: number;
      status: string;
      unavailable_reason?: string | null;
      created_at: string;
    }>
  >(
    await supabase
      .from('hosp_order_items')
      .select('order_id,menu_item_id,station_id,name_snapshot,qty,unit_cost,status,unavailable_reason,created_at')
      .in('order_id', orderIds)
  );
  const itemRows = filters.stationId ? allItemRows.filter(it => it.station_id === filters.stationId) : allItemRows;
  const orderIdsWithMatchingStation = filters.stationId ? new Set(itemRows.map(it => it.order_id)) : null;
  const orderRows = orderIdsWithMatchingStation
    ? filteredOrders.filter(o => orderIdsWithMatchingStation.has(o.id))
    : filteredOrders;

  const ingRows = unwrap(ingredients);
  const orderMap = new Map(orderRows.map(o => [o.id, o]));
  const itemsByOrder = new Map<string, typeof itemRows>();
  for (const it of itemRows) {
    const arr = itemsByOrder.get(it.order_id) ?? [];
    arr.push(it);
    itemsByOrder.set(it.order_id, arr);
  }

  let prepSum = 0;
  let prepCount = 0;
  let delivSum = 0;
  let delivCount = 0;
  let deliveredOrders = 0;
  let cancelledOrders = 0;
  let ratingSum = 0;
  let ratedOrdersCount = 0;
  const ratingBreakdown: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const lowRatedOrders: HospAnalyticsSummary['lowRatedOrders'] = [];

  for (const o of orderRows) {
    if (o.status === 'delivered') deliveredOrders += 1;
    if (o.status === 'cancelled') cancelledOrders += 1;
    if (typeof o.guest_rating === 'number' && o.guest_rating >= 1 && o.guest_rating <= 5) {
      ratingSum += o.guest_rating;
      ratedOrdersCount += 1;
      ratingBreakdown[o.guest_rating] = (ratingBreakdown[o.guest_rating] ?? 0) + 1;
      if (o.guest_rating <= 3) {
        const oItems = itemsByOrder.get(o.id) ?? [];
        lowRatedOrders.push({
          orderId: o.id,
          dailyNumber: o.daily_number,
          locationName: locMap.get(o.location_id)?.name ?? 'مكان مؤرشف',
          guestName: o.guest_name_snapshot ?? null,
          rating: o.guest_rating,
          createdAt: o.created_at,
          deliveredAt: o.delivered_at,
          itemsSummary: oItems.map(i => `${i.qty}x ${i.name_snapshot}`).join('، ') || '-',
        });
      }
    }
    if (o.ready_at && o.created_at) {
      const m = (Date.parse(o.ready_at) - Date.parse(o.created_at)) / 60000;
      if (m >= 0 && m < 300) {
        prepSum += m;
        prepCount += 1;
      }
    }
    if (o.delivered_at && o.ready_at) {
      const m = (Date.parse(o.delivered_at) - Date.parse(o.ready_at)) / 60000;
      if (m >= 0 && m < 300) {
        delivSum += m;
        delivCount += 1;
      }
    }
  }

  let totalCupsAndItems = 0;
  let totalCost = 0;
  let totalSubmittedItems = 0;
  let apologyItems = 0;

  const byLocAgg = new Map<string, { orders: Set<string>; qty: number; cost: number }>();
  const byItemAgg = new Map<string, { nameAr: string; qty: number; cost: number; apologies: number }>();
  const byHour = new Map<number, number>();
  const servedByMenuItem = new Map<string, number>();
  const apologyLog: HospAnalyticsSummary['apologyLog'] = [];

  for (const it of itemRows) {
    const ord = orderMap.get(it.order_id);
    if (!ord) continue;
    totalSubmittedItems += it.qty;
    if (it.status === 'unavailable') {
      apologyItems += it.qty;
      apologyLog.push({
        orderId: ord.id,
        dailyNumber: ord.daily_number,
        locationName: locMap.get(ord.location_id)?.name ?? 'مكان مؤرشف',
        itemNameAr: it.name_snapshot,
        qty: it.qty,
        reason: it.unavailable_reason || 'غير متوفر مؤقتا',
        createdAt: it.created_at,
      });
    }

    const itemEntry = byItemAgg.get(it.menu_item_id) ?? { nameAr: it.name_snapshot, qty: 0, cost: 0, apologies: 0 };
    if (it.status === 'unavailable') itemEntry.apologies += it.qty;

    if (ord.status !== 'cancelled' && it.status !== 'cancelled' && it.status !== 'unavailable') {
      const lineCost = Number(it.qty) * Number(it.unit_cost);
      totalCupsAndItems += it.qty;
      totalCost += lineCost;
      itemEntry.qty += it.qty;
      itemEntry.cost += lineCost;
      servedByMenuItem.set(it.menu_item_id, (servedByMenuItem.get(it.menu_item_id) ?? 0) + it.qty);

      const locEntry = byLocAgg.get(ord.location_id) ?? { orders: new Set(), qty: 0, cost: 0 };
      locEntry.orders.add(ord.id);
      locEntry.qty += it.qty;
      locEntry.cost += lineCost;
      byLocAgg.set(ord.location_id, locEntry);

      const hour = new Date(it.created_at).getHours();
      byHour.set(hour, (byHour.get(hour) ?? 0) + it.qty);
    }
    byItemAgg.set(it.menu_item_id, itemEntry);
  }

  const rawMatAgg = new Map<string, number>();
  for (const ing of ingRows) {
    const servedQty = servedByMenuItem.get(ing.menu_item_id) ?? 0;
    if (servedQty > 0) {
      rawMatAgg.set(ing.material_name_ar, (rawMatAgg.get(ing.material_name_ar) ?? 0) + servedQty * Number(ing.qty_per_unit));
    }
  }

  const detailedOrders: HospAnalyticsSummary['detailedOrders'] = orderRows.map(o => {
    const loc = locMap.get(o.location_id);
    const oItems = itemsByOrder.get(o.id) ?? [];
    const orderCost = oItems.reduce(
      (sum, i) => (i.status !== 'cancelled' && i.status !== 'unavailable' ? sum + Number(i.qty) * Number(i.unit_cost) : sum),
      0
    );
    return {
      orderId: o.id,
      dailyNumber: o.daily_number,
      businessDate: o.business_date,
      locationName: loc?.name ?? 'مكان مؤرشف',
      costCenterCode: loc?.cost_center_code ?? '-',
      guestName: o.guest_name_snapshot ?? null,
      status: o.status,
      itemsSummary: oItems.map(i => `${i.qty}x ${i.name_snapshot}`).join('، ') || 'خدمة ضيافة سريعة',
      totalCost: Math.round(orderCost * 100) / 100,
      rating: typeof o.guest_rating === 'number' ? o.guest_rating : null,
      createdAt: o.created_at,
      readyAt: o.ready_at,
      deliveredAt: o.delivered_at,
      cancelledAt: o.cancelled_at ?? null,
    };
  });

  return {
    totalOrders: orderRows.filter(o => o.status !== 'cancelled').length,
    deliveredOrders,
    cancelledOrders,
    totalCupsAndItems,
    totalCost: Math.round(totalCost * 100) / 100,
    avgPrepMinutes: prepCount ? Math.round((prepSum / prepCount) * 10) / 10 : 0,
    avgDeliveryMinutes: delivCount ? Math.round((delivSum / delivCount) * 10) / 10 : 0,
    apologyRatePct: totalSubmittedItems ? Math.round((apologyItems / totalSubmittedItems) * 1000) / 10 : 0,
    avgRating: ratedOrdersCount ? Math.round((ratingSum / ratedOrdersCount) * 100) / 100 : 0,
    ratedOrdersCount,
    ratingBreakdown,
    lowRatedOrders,
    apologyLog,
    detailedOrders,
    byLocation: [...byLocAgg.entries()]
      .map(([locationId, v]) => {
        const loc = locMap.get(locationId);
        return {
          locationId,
          locationName: loc?.name ?? 'مكان مؤرشف',
          costCenterCode: loc?.cost_center_code ?? '-',
          ordersCount: v.orders.size,
          itemsQty: v.qty,
          totalCost: Math.round(v.cost * 100) / 100,
        };
      })
      .sort((a, b) => b.totalCost - a.totalCost),
    topItems: [...byItemAgg.entries()]
      .map(([menuItemId, v]) => ({
        menuItemId,
        nameAr: v.nameAr,
        qty: v.qty,
        totalCost: Math.round(v.cost * 100) / 100,
        apologies: v.apologies,
      }))
      .sort((a, b) => b.qty - a.qty),
    rawMaterials: [...rawMatAgg.entries()]
      .map(([materialNameAr, totalQty]) => ({ materialNameAr, totalQty: Math.round(totalQty * 10) / 10 }))
      .sort((a, b) => b.totalQty - a.totalQty),
    hourlyBuckets: [...byHour.entries()]
      .map(([hour, qty]) => ({ hour, qty }))
      .sort((a, b) => a.hour - b.hour),
  };
}

/* ---------------- Monthly Accounting Journals & Audit Trail ---------------- */

export async function listMonthlyPostings(companyId: string): Promise<HospMonthlyPosting[]> {
  return unwrap(
    await supabase
      .from('hosp_monthly_postings')
      .select('id,company_id,period,journal_id,total_cost,status,details,created_at,updated_at')
      .eq('company_id', companyId)
      .order('period', { ascending: false })
  );
}

export async function previewMonthlyJournal(companyId: string, period: string): Promise<HospMonthlyPreview> {
  return callAdminGateway<HospMonthlyPreview>({
    action: 'preview_monthly_journal',
    companyId,
    period,
  });
}

export async function generateMonthlyJournal(companyId: string, period: string): Promise<HospMonthlyPosting> {
  return callAdminGateway<HospMonthlyPosting>({
    action: 'generate_monthly_journal',
    companyId,
    period,
  });
}

export async function deleteDraftMonthlyPosting(postingId: string): Promise<{ ok: boolean; deleted_period: string }> {
  return callAdminGateway<{ ok: boolean; deleted_period: string }>({
    action: 'delete_draft_posting',
    postingId,
  });
}

export async function listHospitalityAuditLogs(companyId: string, limit = 250): Promise<HospAuditLogRow[]> {
  return unwrap<HospAuditLogRow[]>(
    await supabase
      .from('hosp_audit_log')
      .select('id,company_id,entity,entity_id,order_id,action,reason,details,actor_device_id,actor_user_id,actor_email,at')
      .eq('company_id', companyId)
      .order('at', { ascending: false })
      .limit(limit)
  );
}

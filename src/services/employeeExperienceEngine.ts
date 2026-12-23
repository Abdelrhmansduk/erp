/**
 * Employee Experience Engine (UX 5.0)
 * Powers the 8 Employee Experience Accelerators across Khalid Al-Sulaim Holding Group ERP:
 *  1. Role-aware "My Tasks Now" live action aggregation (Orders SLA, Contracts >90d, Arrivals, Approvals)
 *  2. Recent Worked-On Records ledger (Contracts, Orders, Clients, CVs, Flights)
 *  3. Encrypted Auto-Save Form Drafts (zero data loss on accidental modal close)
 *  4. Smart Client Autofill by Saudi Mobile Number or National ID (company-isolated)
 *  5. Unified 5-second Morning Check-In & Pulse state (non-disruptive snooze & daily stamp)
 *  6. Employee Usual Hospitality Order preferences
 */

import { decryptStoragePayload, encryptStoragePayload } from '../utils/securitySanitizers';
import { authService, resolveDepartmentAndCompany, type UserProfile } from './authService';

export interface RecentWorkedRecord {
  id: string;
  entityType: 'order' | 'contract' | 'client' | 'cv' | 'flight' | 'invoice' | 'employee' | 'other';
  title: string;
  subtitle: string;
  href: string;
  companyId: string;
  timestamp: string;
}

export interface ClientAutofillMatch {
  name: string;
  phone: string;
  nationalId: string;
  city: string;
  branch: string;
  sourceTable: 'clients' | 'orders' | 'contracts' | 'rent_contracts';
  previousRecordsCount: number;
}

export interface FormDraftEnvelope {
  formKey: string;
  tabHref: string;
  modalTitle: string;
  fields: Record<string, string>;
  updatedAt: string;
}

export interface EmployeeActionNowItem {
  id: string;
  category: 'sla_orders' | 'arrival_confirm' | 'today_flights' | 'today_movements' | 'pending_approvals';
  priority: 'critical' | 'high' | 'normal';
  badgeLabel: string;
  title: string;
  subtitle: string;
  count: number;
  targetHref: string;
  targetTitle: string;
  ctaLabel: string;
}

export interface UsualHospitalityPreference {
  presetId: string;
  labelAr: string;
  locationId?: string;
  locationName?: string;
  note?: string;
}

const STORAGE_DB_PREFIX = 'ALSULAIM_ERP_DB_V1_';
const RECENT_RECORDS_KEY_PREFIX = 'ALSULAIM_RECENT_RECORDS_V1_';
const FORM_DRAFT_KEY_PREFIX = 'ALSULAIM_FORM_DRAFT_V1_';
const MORNING_PULSE_KEY_PREFIX = 'ALSULAIM_MORNING_PULSE_V1_';
const GOOGLE_SNOOZE_UNTIL_PREFIX = 'ALSULAIM_GOOGLE_SNOOZE_UNTIL_V1_';
const HOSP_PREF_KEY_PREFIX = 'ALSULAIM_HOSP_USUAL_V1_';

export const EMPLOYEE_UX_UPDATED_EVENT = 'alsulaim-employee-ux-updated';

function emitUxUpdate(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(EMPLOYEE_UX_UPDATED_EVENT));
  }
}

export function normalizeSaudiPhoneDigits(raw: string): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('009665') && digits.length >= 14) {
    return `0${digits.slice(5, 14)}`;
  }
  if (digits.startsWith('9665') && digits.length >= 12) {
    return `0${digits.slice(3, 12)}`;
  }
  if (digits.startsWith('5') && digits.length === 9) {
    return `0${digits}`;
  }
  if (digits.startsWith('05') && digits.length >= 10) {
    return digits.slice(0, 10);
  }
  return digits;
}

function readLocalEncryptedTable(tableKey: string): Array<Record<string, unknown>> {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = decryptStoragePayload(window.localStorage.getItem(STORAGE_DB_PREFIX + tableKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
  } catch {
    return [];
  }
}

function matchesCompanyIsolation(
  row: Record<string, unknown>,
  companyScope: string,
  isAdminUser: boolean
): boolean {
  const scopeUpper = String(companyScope || 'SAF').trim().toUpperCase();
  const rowComp = String(row.company_id || row.companyId || '').trim().toUpperCase();

  // Strict KAS Commercial two-way isolation
  if (scopeUpper === 'KAS') {
    return rowComp === 'KAS';
  }
  if (rowComp === 'KAS' && !isAdminUser) {
    return false;
  }

  if (isAdminUser || scopeUpper === 'ALL' || scopeUpper === 'HOLDING' || scopeUpper === 'HQ') {
    return true;
  }
  if (!rowComp || rowComp === 'ALL') {
    return true;
  }
  return rowComp === scopeUpper;
}

function userKeySuffix(user?: UserProfile | null): string {
  const active = user ?? authService.getCurrentUser();
  return String(active?.email || active?.id || 'guest').trim().toLowerCase();
}

// ============================================================================
// 1. RECENT WORKED-ON RECORDS LEDGER
// ============================================================================

export function getRecentWorkedRecords(user?: UserProfile | null): RecentWorkedRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const key = RECENT_RECORDS_KEY_PREFIX + userKeySuffix(user);
    const raw = decryptStoragePayload(window.localStorage.getItem(key));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RecentWorkedRecord[]) : [];
  } catch {
    return [];
  }
}

export function recordRecentWorkedEntity(
  entry: Omit<RecentWorkedRecord, 'timestamp'>,
  user?: UserProfile | null
): RecentWorkedRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  const active = user ?? authService.getCurrentUser();
  if (entry.href && !authService.isTabAuthorizedForUser(active, entry.href)) {
    return getRecentWorkedRecords(active);
  }
  const current = getRecentWorkedRecords(active).filter((item) => item.id !== entry.id);
  const next: RecentWorkedRecord[] = [
    {
      ...entry,
      timestamp: new Date().toISOString(),
    },
    ...current,
  ].slice(0, 10);

  try {
    const key = RECENT_RECORDS_KEY_PREFIX + userKeySuffix(active);
    window.localStorage.setItem(key, encryptStoragePayload(JSON.stringify(next)));
    emitUxUpdate();
  } catch {
    // ignore quota errors
  }
  return next;
}

// ============================================================================
// 2. SMART CLIENT AUTOFILL BY SAUDI PHONE OR NATIONAL ID
// ============================================================================

export function lookupClientByPhoneOrId(
  rawQuery: string,
  user?: UserProfile | null
): ClientAutofillMatch | null {
  const trimmed = String(rawQuery || '').trim();
  const normalizedPhone = normalizeSaudiPhoneDigits(trimmed);
  const digitsOnly = trimmed.replace(/\D+/g, '');

  const isPhoneLookup = /^05\d{8}$/.test(normalizedPhone);
  const isNationalIdLookup = /^[127]\d{9}$/.test(digitsOnly);

  if (!isPhoneLookup && !isNationalIdLookup) {
    return null;
  }

  const active = user ?? authService.getCurrentUser();
  const isAdmin = authService.isAdmin(active);
  const scope = resolveDepartmentAndCompany(
    active?.email || active?.username || '',
    active?.role,
    active?.company_id,
    active?.department_id
  );

  const sources: Array<{
    table: ClientAutofillMatch['sourceTable'];
    nameKeys: string[];
    phoneKeys: string[];
    idKeys: string[];
    cityKeys: string[];
    branchKeys: string[];
  }> = [
    {
      table: 'clients',
      nameKeys: ['name', 'full_name', 'client_name'],
      phoneKeys: ['phone', 'mobile', 'client_phone'],
      idKeys: ['national_id', 'id_number', 'national_id_or_vat'],
      cityKeys: ['city'],
      branchKeys: ['branch'],
    },
    {
      table: 'contracts',
      nameKeys: ['client_name'],
      phoneKeys: ['client_phone'],
      idKeys: ['client_national_id', 'client_id_number'],
      cityKeys: ['city', 'delivery_city'],
      branchKeys: ['branch'],
    },
    {
      table: 'orders',
      nameKeys: ['client_name'],
      phoneKeys: ['client_phone'],
      idKeys: ['national_id'],
      cityKeys: ['city'],
      branchKeys: ['branch'],
    },
    {
      table: 'rent_contracts',
      nameKeys: ['client_name'],
      phoneKeys: ['client_phone'],
      idKeys: ['client_national_id', 'client_id_number'],
      cityKeys: ['city'],
      branchKeys: ['branch'],
    },
  ];

  let bestMatch: ClientAutofillMatch | null = null;
  let matchCount = 0;

  const pickFirstString = (row: Record<string, unknown>, keys: string[]): string => {
    for (const k of keys) {
      const val = row[k];
      if (typeof val === 'string' && val.trim()) return val.trim();
    }
    return '';
  };

  for (const src of sources) {
    const rows = readLocalEncryptedTable(src.table);
    for (const row of rows) {
      if (!matchesCompanyIsolation(row, scope.companyId, isAdmin)) continue;
      const rowPhone = normalizeSaudiPhoneDigits(pickFirstString(row, src.phoneKeys));
      const rowNatId = pickFirstString(row, src.idKeys).replace(/\D+/g, '');

      const matched =
        (isPhoneLookup && rowPhone === normalizedPhone) ||
        (isNationalIdLookup && rowNatId === digitsOnly);

      if (!matched) continue;
      matchCount += 1;

      const candidateName = pickFirstString(row, src.nameKeys);
      if (!candidateName) continue;

      if (!bestMatch) {
        bestMatch = {
          name: candidateName,
          phone: rowPhone || normalizedPhone,
          nationalId: rowNatId || (isNationalIdLookup ? digitsOnly : ''),
          city: pickFirstString(row, src.cityKeys) || 'الرياض',
          branch: pickFirstString(row, src.branchKeys) || 'الفرع الرئيسي - الرياض',
          sourceTable: src.table,
          previousRecordsCount: 1,
        };
      } else {
        if (!bestMatch.nationalId && rowNatId) bestMatch.nationalId = rowNatId;
        if (!bestMatch.phone && rowPhone) bestMatch.phone = rowPhone;
        if ((!bestMatch.city || bestMatch.city === 'الرياض') && pickFirstString(row, src.cityKeys)) {
          bestMatch.city = pickFirstString(row, src.cityKeys);
        }
      }
    }
  }

  if (bestMatch) {
    bestMatch.previousRecordsCount = matchCount;
  }
  return bestMatch;
}

// ============================================================================
// 3. ENCRYPTED FORM AUTO-DRAFT ENGINE (24-HOUR TTL)
// ============================================================================

const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export function buildFormDraftKey(tabHref: string, modalTitle: string, user?: UserProfile | null): string {
  const safeTab = String(tabHref || 'workspace').trim().toLowerCase();
  const safeTitle = String(modalTitle || 'form')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .slice(0, 48);
  return `${userKeySuffix(user)}::${safeTab}::${safeTitle}`;
}

export function saveFormDraft(
  tabHref: string,
  modalTitle: string,
  fields: Record<string, string>,
  user?: UserProfile | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const nonEmptyEntries = Object.entries(fields).filter(
    ([, val]) => typeof val === 'string' && val.trim().length > 0
  );
  if (nonEmptyEntries.length === 0) return;

  const formKey = buildFormDraftKey(tabHref, modalTitle, user);
  const envelope: FormDraftEnvelope = {
    formKey,
    tabHref,
    modalTitle,
    fields: Object.fromEntries(nonEmptyEntries),
    updatedAt: new Date().toISOString(),
  };

  try {
    window.localStorage.setItem(
      FORM_DRAFT_KEY_PREFIX + formKey,
      encryptStoragePayload(JSON.stringify(envelope))
    );
  } catch {
    // ignore storage errors
  }
}

export function loadFormDraft(
  tabHref: string,
  modalTitle: string,
  user?: UserProfile | null
): FormDraftEnvelope | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const formKey = buildFormDraftKey(tabHref, modalTitle, user);
  try {
    const raw = decryptStoragePayload(window.localStorage.getItem(FORM_DRAFT_KEY_PREFIX + formKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FormDraftEnvelope;
    if (!parsed || typeof parsed !== 'object' || !parsed.fields) return null;
    const ageMs = Date.now() - Date.parse(parsed.updatedAt || '');
    if (!Number.isFinite(ageMs) || ageMs > DRAFT_TTL_MS) {
      window.localStorage.removeItem(FORM_DRAFT_KEY_PREFIX + formKey);
      return null;
    }
    if (Object.keys(parsed.fields).length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearFormDraft(
  tabHref: string,
  modalTitle: string,
  user?: UserProfile | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const formKey = buildFormDraftKey(tabHref, modalTitle, user);
  try {
    window.localStorage.removeItem(FORM_DRAFT_KEY_PREFIX + formKey);
  } catch {
    // ignore
  }
}

// ============================================================================
// 4. ROLE-BASED "MY TASKS NOW" AGGREGATION ENGINE
// ============================================================================

export function computeEmployeeActionsNow(user?: UserProfile | null): EmployeeActionNowItem[] {
  const active = user ?? authService.getCurrentUser();
  if (!active) return [];

  const isAdmin = authService.isAdmin(active);
  const scope = resolveDepartmentAndCompany(
    active.email || active.username || '',
    active.role,
    active.company_id,
    active.department_id
  );
  const todayIso = new Date().toISOString().slice(0, 10);
  const items: EmployeeActionNowItem[] = [];

  // A. Urgent / Overdue SLA Orders
  if (authService.isTabAuthorizedForUser(active, 'orders')) {
    const orders = readLocalEncryptedTable('orders').filter((r) =>
      matchesCompanyIsolation(r, scope.companyId, isAdmin)
    );
    const urgentOrders = orders.filter((o) => {
      const st = String(o.status || '');
      if (st === 'مكتمل' || st === 'ملغي') return false;
      const timerSt = String(o.timer_status || '');
      if (timerSt === 'متأخر' || timerSt === 'تحذير') return true;
      if (typeof o.deadline === 'string' && o.deadline) {
        const msLeft = Date.parse(o.deadline) - Date.now();
        if (Number.isFinite(msLeft) && msLeft <= 4 * 3600 * 1000) return true;
      }
      return st === 'جديد';
    });

    if (urgentOrders.length > 0) {
      items.push({
        id: 'act-now-orders-sla',
        category: 'sla_orders',
        priority: 'critical',
        badgeLabel: 'أولوية SLA',
        title: `${urgentOrders.length} طلبات عملاء تتطلب متابعة فورية`,
        subtitle: 'طلبات جديدة أو قاربت تجاوز مهلة الاستجابة المعتمدة',
        count: urgentOrders.length,
        targetHref: 'orders',
        targetTitle: 'الطلبات المباشرة (الحجوزات)',
        ctaLabel: 'معالجة الطلبات',
      });
    }
  }

  // B. Active Contracts > 90 Days / Awaiting Arrival Confirmation
  if (
    authService.isTabAuthorizedForUser(active, 'contract-management-system') ||
    authService.isTabAuthorizedForUser(active, 'recruitment-contracts')
  ) {
    const contracts = [
      ...readLocalEncryptedTable('contracts'),
      ...readLocalEncryptedTable('recruitment_contracts'),
    ].filter((r) => matchesCompanyIsolation(r, scope.companyId, isAdmin));

    const seenIds = new Set<string>();
    let overdueContractsCount = 0;
    for (const c of contracts) {
      const cid = String(c.id || c.contract_number || '');
      if (!cid || seenIds.has(cid)) continue;
      seenIds.add(cid);
      const st = String(c.status || c.stage || '');
      if (st.includes('ملغ') || st.includes('منته') || st.includes('تم التسليم')) continue;
      const dateStr = String(c.contract_date || c.created_at || '').slice(0, 10);
      if (dateStr) {
        const days = Math.floor((Date.now() - Date.parse(dateStr)) / (86400 * 1000));
        if (days >= 85 || st.includes('تأكيد الوصول')) {
          overdueContractsCount += 1;
        }
      }
    }

    const targetHref = authService.isTabAuthorizedForUser(active, 'contract-management-system')
      ? 'contract-management-system'
      : 'recruitment-contracts';

    if (overdueContractsCount > 0) {
      items.push({
        id: 'act-now-contracts-90d',
        category: 'arrival_confirm',
        priority: 'high',
        badgeLabel: 'عقود > 90 يوم',
        title: `${overdueContractsCount} عقود تتطلب تأكيد وصول أو متابعة`,
        subtitle: 'مراجعة مدد العقود السارية وتأكيد الوصول في المنظومة',
        count: overdueContractsCount,
        targetHref,
        targetTitle: 'نظام إدارة العقود السارية',
        ctaLabel: 'مراجعة العقود',
      });
    }
  }

  // C. Today's & Tomorrow's Airport Arrival Flights
  if (
    authService.isTabAuthorizedForUser(active, 'fleet-movement-hub') ||
    authService.isTabAuthorizedForUser(active, 'travel') ||
    authService.isTabAuthorizedForUser(active, 'shelter-suite')
  ) {
    const flights = readLocalEncryptedTable('movement_arrival_flights_matrix');
    const pendingFlights = flights.filter((f) => {
      const recStatus = String(f.reception_status || '');
      if (recStatus.includes('تم الاستلام') || recStatus.includes('وصلت')) return false;
      const arrDate = String(f.arrival_date || '').slice(0, 10);
      return arrDate >= todayIso;
    });

    if (pendingFlights.length > 0) {
      const targetHref = authService.isTabAuthorizedForUser(active, 'fleet-movement-hub')
        ? 'fleet-movement-hub'
        : authService.isTabAuthorizedForUser(active, 'travel')
        ? 'travel'
        : 'shelter-suite';

      items.push({
        id: 'act-now-arrival-flights',
        category: 'today_flights',
        priority: 'high',
        badgeLabel: 'رحلات الوصول',
        title: `${pendingFlights.length} رحلات وصول مجدولة للاستقبال`,
        subtitle: 'توزيع المناديب وإشعار سكن الإيواء وتأكيد الاستقبال بالمطار',
        count: pendingFlights.length,
        targetHref,
        targetTitle: 'إدارة الحركة والأسطول وجدول الوصول',
        ctaLabel: 'فتح جدول الوصول',
      });
    }
  }

  // D. Worker Movement Schedules Pending Dispatch
  if (authService.isTabAuthorizedForUser(active, 'fleet-movement-hub')) {
    const schedules = readLocalEncryptedTable('movement_worker_schedules').filter((s) => {
      const st = String(s.status || '');
      return !st.includes('مكتمل') && !st.includes('تم التسليم');
    });
    if (schedules.length > 0) {
      items.push({
        id: 'act-now-worker-movements',
        category: 'today_movements',
        priority: 'normal',
        badgeLabel: 'أوامر الحركة',
        title: `${schedules.length} أوامر حركة عاملات قيد التنفيذ`,
        subtitle: 'متابعة تنسيق السائق ومشرف السكن ومكتب أنسام الرحيل',
        count: schedules.length,
        targetHref: 'fleet-movement-hub',
        targetTitle: 'إدارة الحركة والأسطول',
        ctaLabel: 'متابعة الحركة',
      });
    }
  }

  // E. Pending HR / Financial Requests
  if (authService.isTabAuthorizedForUser(active, 'financial-requests')) {
    const finReqs = readLocalEncryptedTable('financial_requests').filter(
      (r) =>
        matchesCompanyIsolation(r, scope.companyId, isAdmin) &&
        (String(r.status || '').includes('معلق') ||
          String(r.status || '').includes('قيد') ||
          String(r.status || '').includes('جديد'))
    );
    if (finReqs.length > 0) {
      items.push({
        id: 'act-now-fin-approvals',
        category: 'pending_approvals',
        priority: 'high',
        badgeLabel: 'اعتمادات مالية',
        title: `${finReqs.length} طلبات مالية بانتظار المراجعة`,
        subtitle: 'طلبات صرف وعهد ومطالبات تنتظر التوجيه أو الاعتماد',
        count: finReqs.length,
        targetHref: 'financial-requests',
        targetTitle: 'الطلبات المالية والمطالبات',
        ctaLabel: 'فتح الطلبات المالية',
      });
    }
  }

  return items;
}

// ============================================================================
// 5. UNIFIED 5-SECOND MORNING PULSE & SNOOZE HELPERS
// ============================================================================

export type QuickPulseLevel = 'high_focus' | 'steady' | 'high_workload';

export function getTodayQuickPulse(user?: UserProfile | null): QuickPulseLevel | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const today = new Date().toISOString().slice(0, 10);
  try {
    const val = window.localStorage.getItem(
      `${MORNING_PULSE_KEY_PREFIX}${userKeySuffix(user)}_${today}`
    );
    if (val === 'high_focus' || val === 'steady' || val === 'high_workload') {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

export function setTodayQuickPulse(level: QuickPulseLevel, user?: UserProfile | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const today = new Date().toISOString().slice(0, 10);
  try {
    window.localStorage.setItem(
      `${MORNING_PULSE_KEY_PREFIX}${userKeySuffix(user)}_${today}`,
      level
    );
    window.localStorage.setItem(`mood_reminded_${today}`, 'true');
    emitUxUpdate();
  } catch {
    // ignore
  }
}

export function isGoogleBindingPromptSnoozed(email?: string): boolean {
  if (!email || typeof window === 'undefined' || !window.localStorage) return false;
  const clean = email.trim().toLowerCase();
  try {
    if (window.sessionStorage?.getItem(`ALSULAIM_GOOGLE_PROMPT_SNOOZED_${clean}`) === 'true') {
      return true;
    }
    const untilRaw = window.localStorage.getItem(GOOGLE_SNOOZE_UNTIL_PREFIX + clean);
    if (!untilRaw) return false;
    const untilMs = Number(untilRaw);
    return Number.isFinite(untilMs) && Date.now() < untilMs;
  } catch {
    return false;
  }
}

export function snoozeGoogleBindingPrompt(email?: string, days = 14): void {
  if (!email || typeof window === 'undefined') return;
  const clean = email.trim().toLowerCase();
  const untilMs = Date.now() + days * 24 * 60 * 60 * 1000;
  try {
    window.sessionStorage?.setItem(`ALSULAIM_GOOGLE_PROMPT_SNOOZED_${clean}`, 'true');
    window.localStorage?.setItem(GOOGLE_SNOOZE_UNTIL_PREFIX + clean, String(untilMs));
  } catch {
    // ignore
  }
}

// ============================================================================
// 6. EMPLOYEE USUAL HOSPITALITY ORDER PREFERENCES
// ============================================================================

export function getUsualHospitalityPreference(
  user?: UserProfile | null
): UsualHospitalityPreference | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = decryptStoragePayload(
      window.localStorage.getItem(HOSP_PREF_KEY_PREFIX + userKeySuffix(user))
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UsualHospitalityPreference;
    return parsed && parsed.presetId ? parsed : null;
  } catch {
    return null;
  }
}

export function saveUsualHospitalityPreference(
  pref: UsualHospitalityPreference,
  user?: UserProfile | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      HOSP_PREF_KEY_PREFIX + userKeySuffix(user),
      encryptStoragePayload(JSON.stringify(pref))
    );
    emitUxUpdate();
  } catch {
    // ignore
  }
}

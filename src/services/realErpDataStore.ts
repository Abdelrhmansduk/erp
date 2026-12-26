/**
 * Unified Real ERP Persistent Data Engine
 * Real Data Persistence Service for Khalid Al-Sulaim Commercial Group ERP
 *
 * Automatically syncs with Supabase when credentials exist,
 * and maintains full offline/local storage persistence with initial seeds.
 *
 * Ensures all additions, modifications, and deletions survive page reloads and browser restarts.
 */
import {
  supabase,
  isDummySupabase,
  isSupabaseCircuitOpen,
  hasActiveSupabaseAuthSession,
  canAccessCloudTable,
  SUPABASE_SESSION_EXPIRED_EVENT,
} from './supabaseClient';
export { hasActiveSupabaseAuthSession, SUPABASE_SESSION_EXPIRED_EVENT };
import { journalEngine, resolveTransactionDedupFamily } from './accounting/journalEngine';
import { decryptStoragePayload, encryptStoragePayload } from '../utils/securitySanitizers';
import { erpIndexedStorage } from './storage/erpIndexedStorage';
import { SUPABASE_TABLE_COLUMNS } from './supabaseTableColumns';
import { getCachedDeviceTelemetry } from './deviceTelemetryService';
import {
  filterErpRecordsForEmployeeScope,
  resolveEmployeeClassification,
  type MinimalScopedUser,
} from './employeeDataScopeEngine';

function getActiveSessionUserForScope(): MinimalScopedUser | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const raw = decryptStoragePayload(localStorage.getItem('ALSULAIM_AUTH_USER'));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MinimalScopedUser;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

const STORAGE_PREFIX = 'ALSULAIM_ERP_DB_V1_';
const DATA_MODE_KEY = 'ALSULAIM_ERP_DATA_MODE';
const EXPLICIT_PURGE_KEY = 'ALSULAIM_ERP_EXPLICIT_PURGE';
const REMOTE_READ_CACHE_TTL_MS = 5_000;

const inFlightRemoteReads = new Map<string, Promise<any[] | null>>();
const recentRemoteReads = new Map<string, { ts: number; rows: any[] | null }>();
const missingRemoteTablesUntil = new Map<string, number>();
const localWriteEpochs = new Map<string, number>();
const MISSING_REMOTE_TABLE_COOLDOWN_MS = 60_000;
let storeUniqueSeq = 0;

function nextStoreId(prefix: string): string {
  storeUniqueSeq = (storeUniqueSeq + 1) % 1_000_000;
  return `${prefix}-${Date.now()}-${storeUniqueSeq}`;
}

const UUID_SCOPED_TABLES = new Set([
  'iam_roles',
  'iam_delegations',
  'iam_departments',
  'iam_access_reviews',
  'iam_audit_logs',
  'iam_branches',
  'iam_access_requests',
  'iam_memberships',
  'kas_boq_items',
  'kas_monafasat_master',
  'kas_tenders',
]);

function isUuidValue(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

function isMissingTableError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const status = Number(err.status || err.statusCode || 0);
  const msg = String(err.message || err.details || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    status === 404 ||
    msg.includes('could not find the table')
  );
}

function extractMissingColumnFromError(err: any): string | null {
  if (!err) return null;
  const combined = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`;
  const m1 = combined.match(/Could not find the '([^']+)' column/i);
  if (m1?.[1]) return m1[1];
  const m2 = combined.match(/column "([^"]+)" of relation "[^"]+" does not exist/i);
  if (m2?.[1]) return m2[1];
  return null;
}

const learnedUnsupportedColumns = new Map<string, Set<string>>();

function recordUnsupportedColumn(tableName: string, colName: string): void {
  if (!colName || colName === 'id') return;
  let set = learnedUnsupportedColumns.get(tableName);
  if (!set) {
    set = new Set<string>();
    learnedUnsupportedColumns.set(tableName, set);
  }
  set.add(colName);
}

function canSyncEntityWithCloud(
  _entityKey: string,
  tableName: string,
  operation: 'select' | 'insert' | 'write' = 'select'
): boolean {
  if (!SUPABASE_TABLE_COLUMNS[tableName] && !SUPABASE_HR_COLUMN_ALLOWLISTS[tableName]) {
    return false;
  }
  return canAccessCloudTable(tableName, operation);
}

const NO_COMPANY_ID_TABLES = new Set([
  'accounts',
  'branch_departments',
  'companies',
  'iam_companies',
  'iam_role_permissions',
  'iam_sod_violations',
  'iam_tenants',
  'iam_user_roles',
  'journal_entries',
  'kas_audit_logs',
  'kas_clients',
  'kas_credit_notes',
  'kas_email_templates',
  'kas_estimate_requests',
  'kas_invoice_items',
  'kas_invoices',
  'kas_subscriptions',
  'kas_tasks',
  'kas_tickets',
  'leave_requests',
  'master_constants',
  'mena_checkout_obligations',
  'mena_copyright_removal_logs',
  'mena_copyright_reports',
  'mena_cross_border_consents',
  'mena_guardian_consents',
  'mena_marketing_consents',
  'module_visibility_settings',
  'shared_master_reference',
  'shelter_accommodation_cases',
  'shelter_client_followups',
  'shelter_transfer_cases',
  'shelter_worker_first_sponsors',
  'shelter_worker_movement_timeline',
  'shelter_workers',
]);

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const clearRemoteReadCaches = () => {
    recentRemoteReads.clear();
    missingRemoteTablesUntil.clear();
  };
  window.addEventListener('kas-supabase-session-ready', clearRemoteReadCaches);
  window.addEventListener(SUPABASE_SESSION_EXPIRED_EVENT, clearRemoteReadCaches);
  window.addEventListener('alsulaim-auth-updated', clearRemoteReadCaches);
  window.addEventListener('online', clearRemoteReadCaches);
}

function isRemoteTableTemporarilyUnavailable(tableName: string): boolean {
  const until = missingRemoteTablesUntil.get(tableName);
  if (!until) return false;
  if (Date.now() >= until) {
    missingRemoteTablesUntil.delete(tableName);
    return false;
  }
  return true;
}

function markRemoteTableMissing(tableName: string): void {
  missingRemoteTablesUntil.set(tableName, Date.now() + MISSING_REMOTE_TABLE_COOLDOWN_MS);
}

function invalidateRemoteTableCache(entityKey: string): void {
  const tableName = resolveSupabaseTableName(entityKey);
  const prefixes = [`${tableName}:`, `${entityKey}:`];
  for (const key of Array.from(recentRemoteReads.keys())) {
    if (prefixes.some((p) => key.startsWith(p))) {
      recentRemoteReads.delete(key);
    }
  }
}

export type ErpDataMode = 'production_real' | 'demo_preview';

export function getDataMode(): ErpDataMode {
  try {
    if (import.meta.env?.MODE === 'test') {
      const mode = localStorage.getItem(DATA_MODE_KEY);
      if (mode === 'demo_preview' || mode === 'production_real') return mode;
    }
    return 'production_real'; // Strictly locked to real production data mode
  } catch {
    return 'production_real';
  }
}

export function setDataMode(mode: ErpDataMode): void {
  try {
    const effectiveMode: ErpDataMode = import.meta.env?.MODE === 'test' ? mode : 'production_real';
    localStorage.setItem(DATA_MODE_KEY, effectiveMode);
    if (effectiveMode === 'demo_preview') {
      localStorage.removeItem(EXPLICIT_PURGE_KEY);
    }
    window.dispatchEvent(new CustomEvent('erp-data-mode-changed', { detail: effectiveMode }));
  } catch {
    // ignore
  }
}

const inMemoryStoreCache = new Map<string, any[]>();

const BANNED_LEGACY_DEMO_IDS_BY_TABLE: Record<string, ReadonlySet<string>> = {
  legal_undertakings: new Set([
    'SIGN-2026-001',
    'SIGN-2026-002',
    'SIGN-2026-003',
    'SIGN-2026-004',
    'SIGN-2026-005',
  ]),
  activity_log: new Set(['LOG-9001', 'LOG-9002', 'LOG-9003', 'LOG-9004', 'LOG-9005', 'LOG-9006']),
  activity_logs: new Set(['LOG-9001', 'LOG-9002', 'LOG-9003', 'LOG-9004', 'LOG-9005', 'LOG-9006']),
  branch_communications: new Set(['m-1', 'm-2', 'm-3', 'tr-101', 'tr-102']),
  group_dispatches: new Set(['d-1', 'd-2', 'd-3']),
  unified_correspondence: new Set(['MEMO-101', 'MEMO-102', 'MEMO-103', 'MEMO-104']),
  website_visitors: new Set(['VIS-101', 'VIS-102', 'VIS-103', 'VIS-104', 'VIS-105']),
  visitor_cv_requests: new Set(['CV-1', 'CV-2', 'CV-3']),
  offices: new Set(['OFF-PH-01', 'OFF-ET-02', 'OFF-IN-03', 'OFF-101', 'OFF-102', 'OFF-103', 'OFF-104', 'OFF-105', 'OFF-106']),
  external_recruitment_offices: new Set(['OFF-PH-01', 'OFF-ET-02', 'OFF-IN-03', 'OFF-101', 'OFF-102', 'OFF-103', 'OFF-104', 'OFF-105', 'OFF-106']),
  external_office_users: new Set(['OU-01', 'OU-02']),
  external_office_files: new Set(['OF-01', 'OF-02']),
  dispatches: new Set(['DISP-01', 'DISP-02', 'disp-1']),
  contract_extensions: new Set(['EXT-01']),
  contract_returns: new Set(['RET-01']),
  contract_insurance: new Set(['INS-01', 'INS-02', 'INS-03']),
  rent_packages: new Set(['PKG-01', 'PKG-02', 'PKG-03', 'PKG-04']),
  rent_contracts: new Set(['rent-1', 'rent-2']),
  sent_messages: new Set(['MSG-901', 'MSG-902', 'MSG-903', 'MSG-904', 'MSG-905', 'KAS-MSG-901', 'KAS-MSG-902', 'KAS-MSG-903']),
  shelter_inmates: new Set(['SH-2026-001', 'SH-2026-002', 'SH-2026-003']),
  shelter_records: new Set(['SH-2026-001', 'SH-2026-002', 'SH-2026-003']),
  shelter_medical_checks: new Set(['MED-01', 'MED-02', 'MED-03']),
  shelter_catering_logs: new Set(['CAT-01', 'CAT-02']),
  ecommerce_stores: new Set(['STR-SALLA-01', 'STR-ZID-02', 'STR-SHOPIFY-03', 'STR-WOO-04', 'STR-MOYASAR-05']),
  ecommerce_orders: new Set(['EORD-9912', 'EORD-9911', 'EORD-9910', 'EORD-9909']),
  flights: new Set(['FL-801', 'FL-802', 'FL-803']),
  travel_flights: new Set(['FL-801', 'FL-802', 'FL-803']),
  travel_receptions: new Set(['REC-RUH-01', 'REC-JED-02', 'REC-RUH-03', 'REC-DMM-04']),
  travel_airport_receptions: new Set(['REC-RUH-01', 'REC-JED-02', 'REC-RUH-03', 'REC-DMM-04']),
  ms_project_tasks: new Set(['MSP-101', 'MSP-102', 'MSP-103']),
  custodies: new Set(['CUST-01', 'CUST-02', 'CUST-03', 'CUST-04']),
  hr_custodies: new Set(['CUST-01', 'CUST-02', 'CUST-03', 'CUST-04']),
  financial_requests: new Set(['FIN-01', 'FIN-02', 'FIN-03']),
  ats_candidates: new Set(['CND-8801', 'CND-8802', 'CND-8803', 'CND-8804', 'cand-1', 'cand-2', 'cand-3']),
};

const BANNED_LEGACY_LEGAL_HASHES = new Set([
  'SA-COMPLIANCE-ADMIN-8821',
  'SA-COMPLIANCE-OPS-9932',
  'SA-COMPLIANCE-SHL-4102',
  'SA-COMPLIANCE-FIN-7719',
  'SA-COMPLIANCE-CRM-5520',
]);

const BANNED_LEGACY_LEGAL_USERNAMES = new Set([
  'admin',
  'abdelfattah_ops',
  'fahad_shelter',
  'mohammed',
  'sara_crm',
]);

export function isBannedLegacyDemoRecord(entityOrTableKey: string, row: any): boolean {
  if (!row || typeof row !== 'object') return false;
  const idStr = String(row.id || '').trim();
  const idSet = BANNED_LEGACY_DEMO_IDS_BY_TABLE[entityOrTableKey];
  if (idSet && idSet.has(idStr)) return true;

  if (
    entityOrTableKey === 'contracts' ||
    entityOrTableKey === 'recruitment_contracts' ||
    entityOrTableKey === 'recruitment-contracts'
  ) {
    const unpacked = row.payload && typeof row.payload === 'object' ? { ...row.payload, ...row } : row;
    const src = String(unpacked.source || '').trim();
    const clientName = String(unpacked.client_name || '').trim();
    const maidName = String(unpacked.maid_name || unpacked.worker_name || '').trim();
    const musanedNo = String(unpacked.musaned_number || unpacked.musaned_contract_no || '').trim();
    const compUpper = String(unpacked.company_id || unpacked.companyId || '').trim().toUpperCase();
    // Purge legacy SAF B2B partnership stubs & unattributed empty RPA stubs so real SAF-CNT-* records appear cleanly
    if (compUpper === 'SAF' && idStr.startsWith('MSN-PRT-')) return true;
    if (clientName.includes('شركة السفير الماسي للاستقدام')) return true;
    if (src === 'MUSANED_RPA_AUTO' && clientName === 'عميل مساند' && !maidName) return true;
    if (compUpper === 'SAF' && src === 'MUSANED_RPA_AUTO' && !maidName && !musanedNo) return true;
  }

  if (entityOrTableKey === 'legal_undertakings') {
    const unpacked = row.payload && typeof row.payload === 'object' ? { ...row.payload, ...row } : row;
    const hash = String(unpacked.compliance_hash || '').trim().toUpperCase();
    const sigUrl = String(unpacked.signature_data_url || '').trim();
    const uname = String(unpacked.username || '').trim().toLowerCase();
    const natId = String(unpacked.national_id || '').trim();
    if (hash.startsWith('SA-COMPLIANCE-') || BANNED_LEGACY_LEGAL_HASHES.has(hash)) return true;
    if (sigUrl.startsWith('BIOMETRIC_TOUCH_ID_AUTHORIZED_177219')) return true;
    if (BANNED_LEGACY_LEGAL_USERNAMES.has(uname)) return true;
    if (['1012345678', '1092837410', '1088273641', '1077283940', '1066283910'].includes(natId)) {
      return true;
    }
  }
  return false;
}

function getLocalStore<T>(key: string, initialSeed: T[] = []): T[] {
  const isTestRuntime = (import.meta as any)?.env?.MODE === 'test';
  try {
    const isExplicitlyPurged = localStorage.getItem(EXPLICIT_PURGE_KEY) === 'true';
    const raw = decryptStoragePayload(localStorage.getItem(STORAGE_PREFIX + key));
    if (!raw) {
      if (!isTestRuntime) {
        const memCached = inMemoryStoreCache.get(key);
        if (Array.isArray(memCached) && memCached.length > 0) {
          return memCached as T[];
        }
      }
      const defaultData = isExplicitlyPurged ? [] : initialSeed;
      if (defaultData.length > 0 || isExplicitlyPurged) {
        localStorage.setItem(
          STORAGE_PREFIX + key,
          encryptStoragePayload(JSON.stringify(defaultData))
        );
      }
      return defaultData;
    }
    const rawParsed = JSON.parse(raw);
    if (Array.isArray(rawParsed)) {
      const stripped = isTestRuntime
        ? rawParsed.filter((item) =>
            key === 'legal_undertakings' ? !isBannedLegacyDemoRecord(key, item) : true
          )
        : rawParsed.filter((item) => !isBannedLegacyDemoRecord(key, item));
      const parsed = stripped.map((item) => normalizeTableRecordFields(key, item));
      if (stripped.length !== rawParsed.length) {
        localStorage.setItem(
          STORAGE_PREFIX + key,
          encryptStoragePayload(JSON.stringify(parsed))
        );
        if (!isTestRuntime && erpIndexedStorage.isIndexedDbSupported()) {
          void erpIndexedStorage.setIdbOnlyAsync(STORAGE_PREFIX + key, parsed);
        }
      }
      if (!isTestRuntime) {
        inMemoryStoreCache.set(key, parsed);
      }
      if (parsed.length === 0 && initialSeed.length > 0 && !isExplicitlyPurged) {
        localStorage.setItem(
          STORAGE_PREFIX + key,
          encryptStoragePayload(JSON.stringify(initialSeed))
        );
        return initialSeed;
      }
      return parsed;
    }
    return initialSeed;
  } catch (e) {
    if (!isTestRuntime) {
      const memCached = inMemoryStoreCache.get(key);
      if (Array.isArray(memCached)) return memCached as T[];
    }
    return initialSeed;
  }
}

function saveLocalStore<T>(key: string, data: T[]): void {
  localWriteEpochs.set(key, (localWriteEpochs.get(key) || 0) + 1);
  const isTestRuntime = (import.meta as any)?.env?.MODE === 'test';
  if (!isTestRuntime) {
    inMemoryStoreCache.set(key, data);
    if (erpIndexedStorage.isIndexedDbSupported()) {
      void erpIndexedStorage.setIdbOnlyAsync(STORAGE_PREFIX + key, data);
    }
  }
  try {
    localStorage.setItem(STORAGE_PREFIX + key, encryptStoragePayload(JSON.stringify(data)));
  } catch (e) {
    // QuotaExceededError or storage limit: remove stale oversized LocalStorage key so IndexedDB + memoryCache remain authoritative
    try {
      localStorage.removeItem(STORAGE_PREFIX + key);
    } catch {
      // ignore
    }
  }
}

function resolveSupabaseTableName(entityKey: string): string {
  const aliasMap: Record<string, string> = {
    'hr_employees': 'employees',
    'custodies': 'hr_custodies',
    'recruitment-contracts': 'contracts',
    'recruitment_contracts': 'contracts',
    'rent-contracts': 'rent_contracts',
    'sponsorship-transfers': 'sponsorship_transfers',
    'activity_log': 'activity_logs',
    'marketing-campaigns': 'crm_marketing_campaigns',
    'crm-leads': 'crm_leads',
    'content-calendar': 'crm_content_calendar',
    'promo-referrals': 'crm_promo_referrals',
    'csat-surveys': 'crm_csat_surveys',
    'kas_finance_journals': 'finance_journals',
    'kas_finance_vouchers': 'finance_vouchers',
    'chart_of_accounts': 'company_chart_of_accounts',
    'shelter': 'shelter_inmates',
    'journals': 'company_journal_entries',
    'vouchers': 'finance_vouchers',
  };
  return aliasMap[entityKey] || entityKey;
}

const SUPABASE_HR_COLUMN_ALLOWLISTS: Record<string, Set<string>> = {
  employees: new Set([
    'id', 'company_id', 'employee_code', 'name', 'national_id', 'job_title', 'department',
    'branch', 'hire_date', 'salary', 'status', 'created_at', 'nationality', 'is_saudi',
    'bank_code', 'bank_name', 'iban', 'basic_salary', 'housing_allowance', 'transport_allowance',
    'other_allowances', 'allowances', 'gosi_number', 'qiwa_contract_id', 'contract_type',
    'iqama_expiry', 'iqama_expiry_date', 'passport_number', 'passport_expiry_date',
    'contract_end_date', 'medical_insurance_expiry', 'medical_insurance_class', 'leave_balance',
    'grade', 'role', 'system_role', 'signature_status', 'compliance_hash', 'manager_id',
    'pay_group', 'shift_id', 'cost_center_allocations', 'annual_ticket_allowance',
    'medical_insurance_annual_cost', 'prior_sick_days_used_ytd', 'religion', 'passport_expiry',
    'qiwa_contract_expiry', 'probation_days', 'is_disabled_saudi',
    'is_student_or_flexible_saudi', 'is_new_gosi_subscriber', 'name_en', 'marital_status',
    'gender', 'qualification', 'birth_date', 'national_address', 'emergency_contact_name',
    'emergency_contact_phone', 'qiwa_contract_no', 'medical_insurance_provider',
    'default_shift_id', 'contract_family_status', 'phone', 'email', 'notes', 'custom_fields',
    'payload', 'updated_at',
  ]),
  hr_leave_requests: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'vacation_type', 'pay_rate_percent',
    'balance_before', 'from_date', 'to_date', 'days_count', 'balance_after',
    'replacement_employee', 'notes', 'approved_by', 'status', 'payload', 'created_at',
  ]),
  hr_advances: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'payment_method', 'amount',
    'paid_amount', 'remaining_amount', 'installments_count', 'monthly_installment', 'date',
    'reason', 'approved_by', 'status', 'created_at', 'advance_type', 'deferred_months', 'payload',
  ]),
  hr_promotions: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'employee_code', 'previous_job_title',
    'new_job_title', 'previous_department', 'new_department', 'previous_grade', 'new_grade',
    'previous_salary', 'new_salary', 'increment_amount', 'increment_percentage', 'effective_date',
    'performance_rating', 'promotion_reason', 'system_role_updated', 'approved_by', 'status',
    'payload', 'created_at',
  ]),
  hr_sanctions: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'sanction_type', 'violation_degree',
    'amount', 'date', 'deduct_from_salary', 'payroll_month', 'reason', 'status', 'payload', 'created_at',
  ]),
  hr_permissions: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'permission_type', 'date', 'time',
    'hours_count', 'reason', 'status', 'payload', 'created_at',
  ]),
  hr_rewards: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'reward_type', 'salary', 'net_reward',
    'payout_timing', 'payroll_month', 'date', 'reason', 'status', 'payload', 'created_at',
  ]),
  hr_digital_signage_screens: new Set([
    'id', 'company_id', 'screen_code', 'screen_name_ar', 'branch_name', 'location_zone',
    'ip_or_host', 'orientation', 'connection_type', 'is_online', 'last_heartbeat_at', 'payload', 'created_at',
  ]),
  hr_welcome_broadcasts: new Set([
    'id', 'company_id', 'company_name_ar', 'employee_id', 'employee_code', 'employee_name',
    'job_title', 'department', 'branch', 'hire_date', 'buddy_name', 'headline_ar',
    'welcome_quote_ar', 'target_screen_ids', 'slide_duration_seconds', 'is_active',
    'expires_at', 'broadcasted_by', 'payload', 'created_at',
  ]),
  attendances: new Set([
    'id', 'company_id', 'employee_id', 'employee_key', 'badge_code', 'emp_name', 'department',
    'date', 'shift_id', 'shift_name', 'check_in', 'check_out', 'check_in_lat', 'check_in_lng',
    'distance_meters', 'work_hours', 'late_minutes', 'early_leave_minutes', 'overtime_minutes',
    'verification_method', 'check_in_channel', 'check_out_channel', 'mock_location_detected',
    'is_holiday_work', 'payroll_synced', 'status', 'kiosk_photo_captured', 'kiosk_photo_hash',
    'check_out_photo_hash', 'check_in_snapshot', 'check_out_snapshot', 'ip_address',
    'browser_info', 'device_info', 'device_fingerprint', 'network_location',
    'office_ip_matched', 'office_scene_verified', 'office_scene_verdict', 'office_scene_objects',
    'payload', 'created_at',
  ]),
  hr_employee_biometric_profiles: new Set([
    'id', 'company_id', 'employee_key', 'employee_id', 'email', 'username', 'full_name',
    'badge_code', 'short_pin_code', 'barcode_version', 'gate_policy', 'require_live_camera',
    'biometric_enrolled', 'biometric_enrolled_at', 'biometric_credential_hint',
    'last_check_in_date', 'last_check_in_time', 'last_check_in_channel',
    'last_check_out_date', 'last_check_out_time', 'last_work_hours',
    'verified_sessions_count', 'last_ip_address', 'last_browser_info', 'last_device_info',
    'registered_device_fingerprint', 'payload', 'created_at', 'updated_at',
  ]),
  activity_logs: new Set([
    'id', 'company_id', 'user_name', 'role', 'action_type', 'action', 'module', 'module_name',
    'entity_name', 'entity_id', 'details', 'severity', 'ip_address', 'browser_info',
    'device_info', 'device_fingerprint', 'branch', 'timestamp', 'payload', 'created_at',
  ]),
  sent_messages: new Set([
    'id', 'company_id', 'recipient', 'recipient_name', 'recipient_contact', 'recipient_phone',
    'phone', 'channel', 'template', 'subject', 'content', 'message_body', 'module', 'status',
    'cost_sar', 'sent_at', 'payload', 'created_at',
  ]),
  hr_interview_schedules: new Set([
    'id', 'company_id', 'title', 'file_name', 'config', 'candidates', 'stages',
    'active_stage_id', 'payload', 'created_at', 'updated_at',
  ]),
  hr_interview_eval_templates: new Set([
    'id', 'company_id', 'type_code', 'title_ar', 'source_document_name',
    'questions_weight_percent', 'questions', 'general_criteria', 'payload',
    'created_at', 'updated_at',
  ]),
  hr_interview_archive_bank: new Set([
    'id', 'company_id', 'title', 'source_batch_id', 'file_name', 'interview_date',
    'stages_count', 'total_candidates_count', 'qualified_count', 'waitlist_count',
    'rejected_count', 'pending_count', 'evaluated_count', 'cv_attached_count',
    'closing_notes', 'stages', 'banked_candidates', 'archived_at', 'payload',
    'created_at', 'updated_at',
  ]),
  hr_interview_trash_bin: new Set([
    'id', 'company_id', 'kind', 'title_ar', 'subtitle_ar', 'deleted_count',
    'source_batch_id', 'source_batch_title', 'source_stage_id', 'source_stage_name_ar',
    'candidates_payload', 'stage_payload', 'batch_payload', 'bank_entry_payload',
    'deleted_at', 'payload', 'created_at',
  ]),
  hr_probation_evaluations: new Set([
    'id', 'company_id', 'employee_id', 'employee_code', 'employee_name', 'job_title',
    'department', 'hire_date', 'probation_days', 'probation_end_date', 'evaluation_date',
    'day_30_score', 'day_60_score', 'day_90_score', 'overall_score', 'overall_status',
    'mentor_name', 'welcome_broadcast_id', 'recommendation', 'notes', 'status', 'payload',
    'created_at', 'updated_at',
  ]),
  employee_executed_ops: new Set([
    'id', 'company_id', 'employee_email', 'employee_name', 'operation_type', 'module_name',
    'summary', 'payload', 'created_at',
  ]),
  hr_office_ip_anchors: new Set([
    'id', 'company_id', 'branch_name', 'office_ip_address', 'desktop_fingerprint',
    'desktop_os_browser', 'registered_by_email', 'registered_by_name',
    'strict_same_building_mode', 'disable_auto_overtime_same_building', 'is_active',
    'payload', 'created_at', 'updated_at',
  ]),
  hr_desktop_qr_attendance_challenges: new Set([
    'id', 'company_id', 'employee_key', 'employee_email', 'employee_name', 'direction',
    'desktop_ip', 'desktop_fingerprint', 'desktop_browser', 'challenge_secret', 'status',
    'verified_at', 'phone_ip', 'phone_device_info', 'phone_fingerprint',
    'office_snapshot_hash', 'office_snapshot_data_url', 'office_scene_verdict_ar',
    'office_scene_objects', 'expires_at', 'payload', 'created_at',
  ]),
  hr_housing_properties: new Set([
    'id', 'company_id', 'property_code', 'name_ar', 'city', 'district', 'branch_name',
    'ownership_type', 'ejar_contract_no', 'landlord_name', 'landlord_phone',
    'lease_start_date', 'lease_end_date', 'annual_rent', 'payment_cycle',
    'cost_center_code', 'electricity_meter', 'water_meter', 'total_capacity',
    'is_same_building_as_office', 'accounting_mode', 'status', 'notes',
    'payload', 'created_at', 'updated_at',
  ]),
  hr_housing_rooms: new Set([
    'id', 'company_id', 'property_id', 'unit_code', 'floor_label', 'room_number',
    'room_type', 'gender_scope', 'bed_capacity', 'occupied_beds', 'monthly_cost_per_bed',
    'amenities', 'status', 'notes', 'payload', 'created_at', 'updated_at',
  ]),
  hr_housing_assignments: new Set([
    'id', 'company_id', 'property_id', 'room_id', 'employee_id', 'employee_code',
    'employee_name', 'employee_email', 'department', 'bed_label', 'check_in_date',
    'expected_check_out_date', 'actual_check_out_date', 'allowance_mode',
    'monthly_deduction_sar', 'original_housing_allowance_sar', 'key_card_no',
    'handover_condition', 'clearance_status', 'status', 'notes',
    'payload', 'created_at', 'updated_at',
  ]),
  hr_housing_maintenance_tickets: new Set([
    'id', 'company_id', 'property_id', 'room_id', 'ticket_no',
    'reported_by_employee_id', 'reported_by_name', 'category', 'priority',
    'title_ar', 'description_ar', 'assigned_vendor', 'estimated_cost_sar',
    'actual_cost_sar', 'status', 'resolved_at', 'payload', 'created_at', 'updated_at',
  ]),
  hr_housing_utility_and_safety_logs: new Set([
    'id', 'company_id', 'property_id', 'record_type', 'reference_no',
    'billing_month', 'amount_sar', 'inspector_or_host', 'result_status',
    'due_date', 'notes', 'payload', 'created_at', 'updated_at',
  ]),
};

const DATE_COLUMNS = new Set([
  'hire_date', 'iqama_expiry_date', 'passport_expiry_date', 'contract_end_date',
  'medical_insurance_expiry', 'birth_date', 'from_date', 'to_date', 'date', 'effective_date',
  'due_date', 'start_date', 'end_date', 'issue_date', 'expiry_date', 'work_date',
  'request_date', 'incident_date', 'discovery_date', 'completion_date',
  'last_working_day', 'payment_date', 'evaluation_date', 'probation_end_date',
  'expense_date', 'roster_date', 'swap_date',
  'lease_start_date', 'lease_end_date', 'check_in_date', 'expected_check_out_date', 'actual_check_out_date',
]);

function unpackRowPayload(row: any): Record<string, any> {
  if (!row || typeof row !== 'object') return row;
  const basePayload =
    row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
      ? row.payload
      : null;
  if (!basePayload) return row;
  // Unpack camelCase / extended UI properties from payload first, while letting SQL columns override when non-null
  const merged: Record<string, any> = { ...basePayload };
  for (const [k, v] of Object.entries(row)) {
    if (k === 'payload') continue;
    if (v !== null && v !== undefined) {
      merged[k] = v;
    } else if (!(k in merged)) {
      merged[k] = v;
    }
  }
  return merged;
}

function normalizeRemoteRows(tableName: string, rows: any[]): any[] {
  const rawUnpacked = rows.map((r) => unpackRowPayload(r));
  const bannedRemoteIds: string[] = [];
  const unpacked = rawUnpacked.filter((r) => {
    if (isBannedLegacyDemoRecord(tableName, r)) {
      if (r?.id) bannedRemoteIds.push(String(r.id));
      return false;
    }
    return true;
  });
  if (
    bannedRemoteIds.length > 0 &&
    !isDummySupabase &&
    !isSupabaseCircuitOpen() &&
    canSyncEntityWithCloud(tableName, tableName, 'write')
  ) {
    void supabase.from(tableName).delete().in('id', bannedRemoteIds);
  }
  if (tableName === 'hr_interview_schedules' || tableName === 'executive_interview_schedules') {
    return unpacked.map((r) => ({
      ...r,
      fileName: r.fileName ?? r.file_name ?? '',
      activeStageId: r.activeStageId ?? r.active_stage_id ?? '',
    }));
  }
  if (tableName === 'hr_interview_eval_templates' || tableName === 'executive_interview_eval_templates') {
    return unpacked.map((r) => ({
      ...r,
      typeCode: r.typeCode ?? r.type_code ?? 'GENERAL_HR',
      titleAr: r.titleAr ?? r.title_ar ?? '',
      sourceDocumentName: r.sourceDocumentName ?? r.source_document_name ?? undefined,
      questionsWeightPercent:
        typeof r.questionsWeightPercent === 'number'
          ? r.questionsWeightPercent
          : Number(r.questions_weight_percent ?? 60),
      generalCriteria: r.generalCriteria ?? r.general_criteria ?? [],
      updatedAt: r.updatedAt ?? r.updated_at ?? r.created_at ?? new Date().toISOString(),
    }));
  }
  if (tableName === 'hr_interview_archive_bank' || tableName === 'executive_interview_archive_bank') {
    return unpacked.map((r) => ({
      ...r,
      sourceBatchId: r.sourceBatchId ?? r.source_batch_id ?? undefined,
      fileName: r.fileName ?? r.file_name ?? '',
      interviewDate: r.interviewDate ?? r.interview_date ?? '',
      stagesCount: Number(r.stagesCount ?? r.stages_count ?? 1),
      totalCandidatesCount: Number(r.totalCandidatesCount ?? r.total_candidates_count ?? 0),
      qualifiedCount: Number(r.qualifiedCount ?? r.qualified_count ?? 0),
      waitlistCount: Number(r.waitlistCount ?? r.waitlist_count ?? 0),
      rejectedCount: Number(r.rejectedCount ?? r.rejected_count ?? 0),
      pendingCount: Number(r.pendingCount ?? r.pending_count ?? 0),
      evaluatedCount: Number(r.evaluatedCount ?? r.evaluated_count ?? 0),
      cvAttachedCount: Number(r.cvAttachedCount ?? r.cv_attached_count ?? 0),
      closingNotes: r.closingNotes ?? r.closing_notes ?? '',
      stages: Array.isArray(r.stages) ? r.stages : [],
      bankedCandidates: Array.isArray(r.bankedCandidates)
        ? r.bankedCandidates
        : Array.isArray(r.banked_candidates)
          ? r.banked_candidates
          : [],
      archivedAt: r.archivedAt ?? r.archived_at ?? r.created_at ?? new Date().toISOString(),
    }));
  }
  if (tableName === 'hr_interview_trash_bin' || tableName === 'executive_interview_trash_bin') {
    return unpacked.map((r) => ({
      ...r,
      titleAr: r.titleAr ?? r.title_ar ?? '',
      subtitleAr: r.subtitleAr ?? r.subtitle_ar ?? '',
      deletedCount: Number(r.deletedCount ?? r.deleted_count ?? 1),
      sourceBatchId: r.sourceBatchId ?? r.source_batch_id ?? undefined,
      sourceBatchTitle: r.sourceBatchTitle ?? r.source_batch_title ?? undefined,
      sourceStageId: r.sourceStageId ?? r.source_stage_id ?? undefined,
      sourceStageNameAr: r.sourceStageNameAr ?? r.source_stage_name_ar ?? undefined,
      candidatesPayload: r.candidatesPayload ?? r.candidates_payload ?? undefined,
      stagePayload: r.stagePayload ?? r.stage_payload ?? undefined,
      batchPayload: r.batchPayload ?? r.batch_payload ?? undefined,
      bankEntryPayload: r.bankEntryPayload ?? r.bank_entry_payload ?? undefined,
      deletedAt: r.deletedAt ?? r.deleted_at ?? r.created_at ?? new Date().toISOString(),
    }));
  }
  return unpacked.map((r) => normalizeTableRecordFields(tableName, r));
}

export function normalizeTableRecordFields(tableName: string, r: any): any {
  if (!r || typeof r !== 'object') return r;

  if (tableName === 'system_users') {
    const displayName = r.name || r.full_name || r.username || '';
    return { ...r, name: displayName, full_name: r.full_name || displayName };
  }

  if (tableName.startsWith('constants_') || tableName === 'master_constants') {
    const resolvedTitle =
      r.title || r.name_ar || r.constant_name || r.name || r.name_en || '';
    const resolvedCode = r.code || r.iata_code || r.constant_code || '';
    const subParts: string[] = [];
    if (r.name_en && r.name_en !== resolvedTitle) subParts.push(String(r.name_en));
    if (r.country || r.city) {
      subParts.push([r.country, r.city].filter(Boolean).join(' - '));
    }
    if (r.category) subParts.push(String(r.category));
    if (r.stage_order) subParts.push(`المرحلة ${r.stage_order}`);
    if (r.sla_days) subParts.push(`مهلة ${r.sla_days} يوم`);
    const resolvedSubtext = r.subtext || subParts.join(' | ');
    return {
      ...r,
      title: resolvedTitle,
      name_ar: r.name_ar || resolvedTitle,
      code: resolvedCode || undefined,
      subtext: resolvedSubtext || undefined,
      status: r.status || 'نشط',
    };
  }

  if (
    tableName === 'contracts' ||
    tableName === 'recruitment_contracts' ||
    tableName === 'recruitment-contracts'
  ) {
    const resolvedWorker =
      String(r.maid_name || r.worker_name || '').trim() || 'قيد تعيين العاملة';
    const resolvedPassport =
      String(r.maid_passport || r.passport_number || r.passport_no || '').trim() || undefined;
    const resolvedMusaned =
      String(r.musaned_number || r.musaned_contract_no || '').trim() ||
      (r.visa_number ? `تأشيرة ${String(r.visa_number).trim()}` : undefined);
    const resolvedAmount = Number(r.amount ?? r.total_amount ?? r.total ?? 0);
    return {
      ...r,
      maid_name: resolvedWorker,
      worker_name: r.worker_name || resolvedWorker,
      maid_passport: resolvedPassport,
      musaned_number: resolvedMusaned,
      amount: resolvedAmount,
      total_amount: Number(r.total_amount ?? resolvedAmount),
    };
  }

  if (tableName === 'offices' || tableName === 'external_recruitment_offices') {
    const name = r.name || r.office_name || '';
    return {
      ...r,
      name,
      office_name: r.office_name || name,
      manager: r.manager || r.manager_name || r.contact_person || '',
      manager_name: r.manager_name || r.manager || r.contact_person || '',
      nationality: r.nationality || r.country || '',
      country: r.country || r.nationality || '',
      license_no: r.license_no || r.license_number || '',
      cvs_count: Number(r.cvs_count ?? r.linked_cvs_count ?? r.active_candidates_count ?? 0),
      contracts_count: Number(r.contracts_count ?? r.arrived_count ?? r.active_orders ?? 0),
      cost_usd: Number(r.cost_usd ?? r.commission_usd ?? 0),
      balance_usd: Number(r.balance_usd ?? 0),
      status: r.status || 'نشط',
    };
  }

  if (tableName === 'external_office_users') {
    const name = r.name || r.full_name || '';
    return {
      ...r,
      name,
      full_name: r.full_name || name,
      linked_office: r.linked_office || r.office_name || '',
      office_name: r.office_name || r.linked_office || '',
    };
  }

  if (tableName === 'external_office_files') {
    const fTitle = r.file_title || r.file_name || '';
    return {
      ...r,
      file_title: fTitle,
      file_name: r.file_name || fTitle,
    };
  }

  if (tableName === 'rent_packages') {
    const title = r.title || r.package_name || r.name || '';
    const basePrice = Number(r.price_before_tax ?? r.price ?? r.monthly_rate ?? 0);
    const vat = Number(r.tax ?? Number((basePrice * 0.15).toFixed(2)));
    const totalPrice = Number(r.total_price ?? Number((basePrice + vat).toFixed(2)));
    return {
      ...r,
      title,
      name: r.name || title,
      package_name: r.package_name || title,
      duration: r.duration || r.duration_type || (r.duration_months ? `${r.duration_months} شهر` : ''),
      monthly_rate: Number(r.monthly_rate ?? basePrice),
      price_before_tax: basePrice,
      tax: vat,
      total_price: totalPrice,
      is_visible: r.is_visible ?? r.status !== 'معطل',
    };
  }

  if (tableName === 'rental_drivers') {
    return {
      ...r,
      nat: r.nat || r.nationality || 'غير محدد',
      lic: r.lic || r.license_type || r.iqama_number || '',
      lic_status: r.lic_status || 'سارية',
      car: r.car || [r.vehicle_model, r.vehicle_plate].filter(Boolean).join(' - ') || '',
      salary: Number(r.salary ?? 0),
    };
  }

  if (tableName === 'rental_maids') {
    return {
      ...r,
      nat: r.nat || r.nationality || '',
      pass: r.pass || r.passport_number || r.iqama_number || '',
      skill: r.skill || r.package_type || 'عاملة منزلية',
      client: r.client || r.current_client || '',
      price: Number(r.price ?? r.monthly_rate ?? r.hourly_rate ?? 0),
    };
  }

  if (tableName === 'custodies' || tableName === 'hr_custodies') {
    const empName = r.employee_name || r.emp_name || '';
    const serial = r.serial_number || r.serial_no || '';
    const dt = r.received_date || r.handover_date || '';
    return {
      ...r,
      employee_name: empName,
      emp_name: empName,
      serial_number: serial,
      serial_no: serial,
      received_date: dt,
      handover_date: dt,
    };
  }

  if (tableName === 'branch_entities') {
    return {
      ...r,
      code: r.code || r.branch_code || '',
      location: r.location || r.city || '',
      manager: r.manager || r.manager_name || '',
      staff_count: Number(r.staff_count ?? r.employees_count ?? 0),
    };
  }

  if (tableName === 'branch_communications') {
    return {
      ...r,
      sender_name: r.sender_name || r.sender_branch || '',
      content: r.content || r.subject || '',
      timestamp: r.timestamp || r.created_at || '',
    };
  }

  if (tableName === 'inter_branch_transfers') {
    return {
      ...r,
      request_no: r.request_no || r.transfer_no || '',
      req_type: r.req_type || r.transfer_type || '',
      details: r.details || r.item_or_worker_name || '',
    };
  }

  if (tableName === 'group_dispatches') {
    return {
      ...r,
      source_entity: r.source_entity || r.group_name || '',
      target_entity: r.target_entity || r.destination || '',
      subject: r.subject || r.group_name || '',
      details: r.details || r.destination || '',
      assigned_officer: r.assigned_officer || r.supervisor || '',
    };
  }

  if (tableName === 'unified_correspondence') {
    return {
      ...r,
      memo_no: r.memo_no || r.ref_number || '',
      body: r.body || r.notes || r.subject || '',
    };
  }

  if (tableName === 'fixed_assets') {
    const depRate = Number(r.depRate ?? r.depreciationRate ?? r.depreciation_rate ?? 0);
    const accDep = Number(r.accumulatedDep ?? r.accumulatedDepreciation ?? r.accumulated_depreciation ?? 0);
    const netBook = Number(r.bookValue ?? r.netBookValue ?? r.net_book_value ?? 0);
    return {
      ...r,
      code: r.code || r.asset_code || '',
      purchaseDate: r.purchaseDate || r.purchase_date || '',
      cost: Number(r.cost ?? r.purchase_cost ?? 0),
      depRate,
      depreciationRate: depRate,
      accumulatedDep: accDep,
      accumulatedDepreciation: accDep,
      bookValue: netBook,
      netBookValue: netBook,
    };
  }

  if (tableName === 'inventory_items') {
    const qty = Number(r.qty ?? r.currentStock ?? r.quantity ?? 0);
    const unitCost = Number(r.costPrice ?? r.unit_cost ?? 0);
    const unitPrice = Number(r.unitPrice ?? r.unit_price ?? r.salePrice ?? unitCost);
    return {
      ...r,
      code: r.code || r.item_code || r.sku || '',
      costPrice: unitCost,
      unitPrice,
      salePrice: Number(r.salePrice ?? unitPrice),
      qty,
      currentStock: qty,
      quantity: qty,
      reorderLevel: Number(r.reorderLevel ?? r.reorder_level ?? 0),
    };
  }

  if (tableName === 'stock_vouchers') {
    return {
      ...r,
      voucherNo: r.voucherNo || r.voucher_no || '',
      type: r.type || r.voucher_type || '',
      item: r.item || r.item_name || '',
      qty: Number(r.qty ?? r.quantity ?? 0),
      reason: r.reason || r.reference_no || '',
    };
  }

  if (tableName === 'hr_maids_fleet') {
    return {
      ...r,
      iqama: r.iqama || r.iqama_number || r.passport_number || '',
      salary: Number(r.salary ?? r.monthly_salary ?? 0),
      location: r.location || r.branch || r.current_client || '',
      job: r.job || r.deployment_type || 'عاملة منزلية',
    };
  }

  if (tableName === 'shelter_rooms') {
    const cap = Number(r.totalBeds ?? r.beds ?? r.capacity ?? 0);
    return {
      ...r,
      room: r.room || r.room_number || '',
      beds: cap,
      totalBeds: cap,
      occupied: Number(r.occupied ?? r.occupied_beds ?? 0),
      type: r.type || r.wing_name || '',
    };
  }

  if (tableName === 'shelter_catering_logs') {
    return {
      ...r,
      date: r.date || r.log_date || '',
      meal: r.meal || r.meal_type || '',
      count: Number(r.count ?? r.beneficiaries_count ?? 0),
      vendor: r.vendor || r.supplier_name || '',
      cost: Number(r.cost ?? r.total_cost ?? 0),
      sup: r.sup || r.supervisor || '',
    };
  }

  if (tableName === 'shelter_medical_checks') {
    return {
      ...r,
      inmate_name: r.inmate_name || r.worker_name || '',
      passport: r.passport || r.passport_number || '',
      date: r.date || r.check_date || '',
      nurse_doctor: r.nurse_doctor || r.clinic_name || '',
    };
  }

  if (tableName === 'website_visitors') {
    return {
      ...r,
      ip_address: r.ip_address || r.visitor_ip || '',
      device: r.device || r.device_type || '',
      visit_time: r.visit_time || r.visited_at || r.created_at || '',
    };
  }

  if (tableName === 'popular_cvs') {
    return {
      ...r,
      name: r.name || r.maid_name_ar || r.maid_name || '',
      profession: r.profession || r.job || '',
    };
  }

  if (tableName === 'whatsapp_messages') {
    return {
      ...r,
      phone: r.phone || r.sender_number || '',
      last_message: r.last_message || r.message_text || '',
      time: r.time || r.created_at || '',
    };
  }

  if (tableName === 'flights' || tableName === 'travel_flights') {
    return {
      ...r,
      flight_number: r.flight_number || r.flight_no || '',
      driver_assigned: r.driver_assigned || r.receptor_name || '',
    };
  }

  if (tableName === 'activity_logs' || tableName === 'activity_log') {
    return {
      ...r,
      action_type: r.action_type || r.action || '',
      module: r.module || r.module_name || '',
      device: r.device || r.device_info || r.browser_info || '',
    };
  }

  if (tableName === 'cost_centers') {
    const rawMgr = String(r.manager_name || '').trim();
    const cleanedMgr = ['فهد العتيبي', 'محمد مصطفى', 'سهام الشاذلي'].includes(rawMgr)
      ? 'إدارة القسم المختص'
      : rawMgr;
    return {
      ...r,
      manager_name: cleanedMgr || undefined,
      actual_spent: Number(r.actual_spent ?? r.spent ?? r.total_expenses ?? 0),
      budget: Number(r.budget ?? r.budget_limit ?? 0),
    };
  }

  return r;
}

const LARGE_JSON_COLUMN_EXCLUSIONS: Record<string, Set<string>> = {
  hr_interview_schedules: new Set(['candidates', 'stages', 'config']),
  executive_interview_schedules: new Set(['candidates', 'stages', 'config']),
  hr_interview_eval_templates: new Set(['questions', 'general_criteria', 'generalCriteria']),
  executive_interview_eval_templates: new Set(['questions', 'general_criteria', 'generalCriteria']),
  hr_interview_archive_bank: new Set(['stages', 'banked_candidates', 'bankedCandidates']),
  executive_interview_archive_bank: new Set(['stages', 'banked_candidates', 'bankedCandidates']),
  executive_to_hr_interview_handoffs: new Set(['ordered_candidates']),
  hr_interview_trash_bin: new Set([
    'candidates_payload',
    'candidatesPayload',
    'stage_payload',
    'stagePayload',
    'batch_payload',
    'batchPayload',
    'bank_entry_payload',
    'bankEntryPayload',
  ]),
  executive_interview_trash_bin: new Set([
    'candidates_payload',
    'candidatesPayload',
    'stage_payload',
    'stagePayload',
    'batch_payload',
    'batchPayload',
    'bank_entry_payload',
    'bankEntryPayload',
  ]),
};

function buildLosslessPayloadSnapshot(tableName: string, raw: Record<string, any>): Record<string, any> {
  const exclusions = LARGE_JSON_COLUMN_EXCLUSIONS[tableName];
  const existingPayload =
    raw.payload && typeof raw.payload === 'object' && !Array.isArray(raw.payload)
      ? raw.payload
      : {};
  const snap: Record<string, any> = { ...existingPayload };
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'payload' || v === undefined) continue;
    if (exclusions?.has(k)) continue;
    snap[k] = v;
  }
  return snap;
}

export function prepareSupabasePayload(
  tableName: string,
  raw: Record<string, any>,
  isPartial = false
): Record<string, any> {
  const schemaCols = SUPABASE_TABLE_COLUMNS[tableName] || SUPABASE_HR_COLUMN_ALLOWLISTS[tableName];
  const mapped: Record<string, any> = { ...raw };
  if (!mapped.company_id && mapped.companyId && tableName !== 'test_entities') {
    mapped.company_id = mapped.companyId;
  }

  // Automatic camelCase -> snake_case bridge for all known PostgreSQL columns
  if (schemaCols) {
    for (const [k, v] of Object.entries(raw)) {
      if (v === undefined || k === 'payload') continue;
      const snakeKey = k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
      if (snakeKey !== k && schemaCols.has(snakeKey) && mapped[snakeKey] === undefined) {
        mapped[snakeKey] = v;
      }
    }
  }

  if (tableName === 'employees') {
    if (!mapped.iqama_expiry_date && mapped.iqama_expiry) {
      mapped.iqama_expiry_date = mapped.iqama_expiry;
    }
    if (!mapped.passport_expiry_date && mapped.passport_expiry) {
      mapped.passport_expiry_date = mapped.passport_expiry;
    }
    if (!mapped.bank_code && mapped.bank_name) {
      mapped.bank_code = String(mapped.bank_name);
    }
    if (!isPartial) {
      mapped.updated_at = mapped.updated_at || new Date().toISOString();
    }
  } else if (tableName === 'hr_leave_requests') {
    if (!mapped.vacation_type && mapped.leave_type) mapped.vacation_type = mapped.leave_type;
    if (!mapped.from_date && mapped.start_date) mapped.from_date = mapped.start_date;
    if (!mapped.to_date && mapped.end_date) mapped.to_date = mapped.end_date;
    if (mapped.balance_after === undefined && mapped.balance !== undefined) {
      mapped.balance_after = mapped.balance;
    }
  } else if (tableName === 'attendances') {
    if (!mapped.emp_name && mapped.employee_name) {
      mapped.emp_name = mapped.employee_name;
    }
    if (!isPartial) {
      const tel = getCachedDeviceTelemetry();
      if (!mapped.ip_address) mapped.ip_address = tel.ipAddress;
      if (!mapped.browser_info) mapped.browser_info = tel.browserLabel;
      if (!mapped.device_info) mapped.device_info = tel.compactDeviceBrowser;
      if (!mapped.device_fingerprint) mapped.device_fingerprint = tel.deviceFingerprint;
    }
  } else if (tableName === 'hr_employee_biometric_profiles') {
    if (!mapped.company_id && mapped.companyCode) mapped.company_id = mapped.companyCode;
    if (mapped.employee_key === undefined && mapped.employeeKey !== undefined) {
      mapped.employee_key = mapped.employeeKey;
    }
    if (mapped.employee_id === undefined && mapped.employeeId !== undefined) {
      mapped.employee_id = mapped.employeeId;
    }
    if (mapped.full_name === undefined && mapped.fullName !== undefined) {
      mapped.full_name = mapped.fullName;
    }
    if (mapped.badge_code === undefined && mapped.badgeCode !== undefined) {
      mapped.badge_code = mapped.badgeCode;
    }
    if (mapped.short_pin_code === undefined && mapped.shortPinCode !== undefined) {
      mapped.short_pin_code = mapped.shortPinCode;
    }
    if (mapped.barcode_version === undefined && mapped.barcodeVersion !== undefined) {
      mapped.barcode_version = mapped.barcodeVersion;
    }
    if (mapped.gate_policy === undefined && mapped.gatePolicy !== undefined) {
      mapped.gate_policy = mapped.gatePolicy;
    }
    if (mapped.require_live_camera === undefined && mapped.requireLiveCamera !== undefined) {
      mapped.require_live_camera = mapped.requireLiveCamera;
    }
    if (mapped.biometric_enrolled === undefined && mapped.biometricEnrolled !== undefined) {
      mapped.biometric_enrolled = mapped.biometricEnrolled;
    }
    if (mapped.biometric_enrolled_at === undefined && mapped.biometricEnrolledAt !== undefined) {
      mapped.biometric_enrolled_at = mapped.biometricEnrolledAt || null;
    }
    if (mapped.biometric_credential_hint === undefined && mapped.biometricCredentialHint !== undefined) {
      mapped.biometric_credential_hint = mapped.biometricCredentialHint;
    }
    if (mapped.last_check_in_date === undefined && mapped.lastCheckInDate !== undefined) {
      mapped.last_check_in_date = mapped.lastCheckInDate;
    }
    if (mapped.last_check_in_time === undefined && mapped.lastCheckInTime !== undefined) {
      mapped.last_check_in_time = mapped.lastCheckInTime;
    }
    if (mapped.last_check_in_channel === undefined && mapped.lastCheckInChannel !== undefined) {
      mapped.last_check_in_channel = mapped.lastCheckInChannel;
    }
    if (mapped.last_check_out_date === undefined && mapped.lastCheckOutDate !== undefined) {
      mapped.last_check_out_date = mapped.lastCheckOutDate;
    }
    if (mapped.last_check_out_time === undefined && mapped.lastCheckOutTime !== undefined) {
      mapped.last_check_out_time = mapped.lastCheckOutTime;
    }
    if (mapped.last_work_hours === undefined && mapped.lastWorkHours !== undefined) {
      mapped.last_work_hours = mapped.lastWorkHours;
    }
    if (mapped.verified_sessions_count === undefined && mapped.verifiedSessionsCount !== undefined) {
      mapped.verified_sessions_count = mapped.verifiedSessionsCount;
    }
    if (mapped.last_ip_address === undefined && mapped.lastIpAddress !== undefined) {
      mapped.last_ip_address = mapped.lastIpAddress;
    }
    if (mapped.last_browser_info === undefined && mapped.lastBrowserInfo !== undefined) {
      mapped.last_browser_info = mapped.lastBrowserInfo;
    }
    if (mapped.last_device_info === undefined && mapped.lastDeviceInfo !== undefined) {
      mapped.last_device_info = mapped.lastDeviceInfo;
    }
    if (
      mapped.registered_device_fingerprint === undefined &&
      mapped.registeredDeviceFingerprint !== undefined
    ) {
      mapped.registered_device_fingerprint = mapped.registeredDeviceFingerprint;
    }
    mapped.updated_at = mapped.updated_at || new Date().toISOString();
  } else if (tableName === 'activity_logs') {
    const tel = getCachedDeviceTelemetry();
    if (!isPartial) {
      mapped.user_name = mapped.user_name || 'المستخدم الحالي';
      mapped.action_type = mapped.action_type || mapped.action || 'عملية نظام';
      mapped.module = mapped.module || mapped.module_name || 'النظام العام';
      mapped.module_name = mapped.module_name || mapped.module || 'النظام العام';
      mapped.details = mapped.details ?? '';
      if (
        !mapped.ip_address ||
        mapped.ip_address === '127.0.0.1' ||
        mapped.ip_address === 'kas-erp.com' ||
        mapped.ip_address === 'localhost'
      ) {
        mapped.ip_address = tel.ipAddress;
      }
      if (!mapped.browser_info) mapped.browser_info = tel.browserLabel;
      if (!mapped.device_info) {
        mapped.device_info =
          mapped.device && mapped.device !== 'Browser Session'
            ? mapped.device
            : tel.compactDeviceBrowser;
      }
      if (!mapped.device_fingerprint) mapped.device_fingerprint = tel.deviceFingerprint;
    } else {
      if (mapped.module && !mapped.module_name) mapped.module_name = mapped.module;
      if (mapped.module_name && !mapped.module) mapped.module = mapped.module_name;
    }
    if (typeof mapped.created_at === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(mapped.created_at)) {
      mapped.created_at = `${mapped.created_at.replace(' ', 'T')}:00Z`;
    }
  } else if (tableName === 'sent_messages') {
    if (!isPartial) {
      mapped.recipient_name = mapped.recipient_name || mapped.recipient || 'مستلم';
      mapped.recipient_phone = mapped.recipient_phone || mapped.phone || mapped.recipient_contact || '-';
      mapped.message_body = mapped.message_body || mapped.content || mapped.subject || '';
      if (mapped.content === undefined) mapped.content = mapped.message_body;
    } else {
      if (mapped.phone && !mapped.recipient_phone) mapped.recipient_phone = mapped.phone;
      if (mapped.content && !mapped.message_body) mapped.message_body = mapped.content;
    }
  } else if (tableName === 'hr_interview_schedules' || tableName === 'executive_interview_schedules') {
    if (mapped.file_name === undefined && mapped.fileName !== undefined) {
      mapped.file_name = mapped.fileName;
    }
    if (mapped.active_stage_id === undefined && mapped.activeStageId !== undefined) {
      mapped.active_stage_id = mapped.activeStageId;
    }
    mapped.updated_at = mapped.updated_at || new Date().toISOString();
  } else if (tableName === 'hr_interview_eval_templates' || tableName === 'executive_interview_eval_templates') {
    if (mapped.type_code === undefined && mapped.typeCode !== undefined) {
      mapped.type_code = mapped.typeCode;
    }
    if (mapped.title_ar === undefined && mapped.titleAr !== undefined) {
      mapped.title_ar = mapped.titleAr;
    }
    if (mapped.source_document_name === undefined && mapped.sourceDocumentName !== undefined) {
      mapped.source_document_name = mapped.sourceDocumentName;
    }
    if (mapped.questions_weight_percent === undefined && mapped.questionsWeightPercent !== undefined) {
      mapped.questions_weight_percent = mapped.questionsWeightPercent;
    }
    if (mapped.general_criteria === undefined && mapped.generalCriteria !== undefined) {
      mapped.general_criteria = mapped.generalCriteria;
    }
    mapped.updated_at = mapped.updated_at || mapped.updatedAt || new Date().toISOString();
  } else if (tableName === 'hr_interview_archive_bank' || tableName === 'executive_interview_archive_bank') {
    if (mapped.source_batch_id === undefined && mapped.sourceBatchId !== undefined) {
      mapped.source_batch_id = mapped.sourceBatchId;
    }
    if (mapped.file_name === undefined && mapped.fileName !== undefined) {
      mapped.file_name = mapped.fileName;
    }
    if (mapped.interview_date === undefined && mapped.interviewDate !== undefined) {
      mapped.interview_date = mapped.interviewDate;
    }
    if (mapped.stages_count === undefined && mapped.stagesCount !== undefined) {
      mapped.stages_count = mapped.stagesCount;
    }
    if (mapped.total_candidates_count === undefined && mapped.totalCandidatesCount !== undefined) {
      mapped.total_candidates_count = mapped.totalCandidatesCount;
    }
    if (mapped.qualified_count === undefined && mapped.qualifiedCount !== undefined) {
      mapped.qualified_count = mapped.qualifiedCount;
    }
    if (mapped.waitlist_count === undefined && mapped.waitlistCount !== undefined) {
      mapped.waitlist_count = mapped.waitlistCount;
    }
    if (mapped.rejected_count === undefined && mapped.rejectedCount !== undefined) {
      mapped.rejected_count = mapped.rejectedCount;
    }
    if (mapped.pending_count === undefined && mapped.pendingCount !== undefined) {
      mapped.pending_count = mapped.pendingCount;
    }
    if (mapped.evaluated_count === undefined && mapped.evaluatedCount !== undefined) {
      mapped.evaluated_count = mapped.evaluatedCount;
    }
    if (mapped.cv_attached_count === undefined && mapped.cvAttachedCount !== undefined) {
      mapped.cv_attached_count = mapped.cvAttachedCount;
    }
    if (mapped.closing_notes === undefined && mapped.closingNotes !== undefined) {
      mapped.closing_notes = mapped.closingNotes;
    }
    if (mapped.banked_candidates === undefined && mapped.bankedCandidates !== undefined) {
      mapped.banked_candidates = mapped.bankedCandidates;
    }
    if (mapped.archived_at === undefined && mapped.archivedAt !== undefined) {
      mapped.archived_at = mapped.archivedAt;
    }
    mapped.updated_at = mapped.updated_at || new Date().toISOString();
  } else if (tableName === 'hr_interview_trash_bin' || tableName === 'executive_interview_trash_bin') {
    if (mapped.title_ar === undefined && mapped.titleAr !== undefined) {
      mapped.title_ar = mapped.titleAr;
    }
    if (mapped.subtitle_ar === undefined && mapped.subtitleAr !== undefined) {
      mapped.subtitle_ar = mapped.subtitleAr;
    }
    if (mapped.deleted_count === undefined && mapped.deletedCount !== undefined) {
      mapped.deleted_count = mapped.deletedCount;
    }
    if (mapped.source_batch_id === undefined && mapped.sourceBatchId !== undefined) {
      mapped.source_batch_id = mapped.sourceBatchId;
    }
    if (mapped.source_batch_title === undefined && mapped.sourceBatchTitle !== undefined) {
      mapped.source_batch_title = mapped.sourceBatchTitle;
    }
    if (mapped.source_stage_id === undefined && mapped.sourceStageId !== undefined) {
      mapped.source_stage_id = mapped.sourceStageId;
    }
    if (mapped.source_stage_name_ar === undefined && mapped.sourceStageNameAr !== undefined) {
      mapped.source_stage_name_ar = mapped.sourceStageNameAr;
    }
    if (mapped.candidates_payload === undefined && mapped.candidatesPayload !== undefined) {
      mapped.candidates_payload = mapped.candidatesPayload;
    }
    if (mapped.stage_payload === undefined && mapped.stagePayload !== undefined) {
      mapped.stage_payload = mapped.stagePayload;
    }
    if (mapped.batch_payload === undefined && mapped.batchPayload !== undefined) {
      mapped.batch_payload = mapped.batchPayload;
    }
    if (mapped.bank_entry_payload === undefined && mapped.bankEntryPayload !== undefined) {
      mapped.bank_entry_payload = mapped.bankEntryPayload;
    }
    if (mapped.deleted_at === undefined && mapped.deletedAt !== undefined) {
      mapped.deleted_at = mapped.deletedAt;
    }
  } else if (tableName === 'hr_ewa_withdrawals') {
    if (mapped.deducted_in_payroll === undefined && mapped.deductedInPayroll !== undefined) {
      mapped.deducted_in_payroll = Boolean(mapped.deductedInPayroll);
    }
  } else if (tableName === 'hr_business_trips') {
    if (mapped.destination_city === undefined && mapped.destination !== undefined) {
      mapped.destination_city = mapped.destination;
    }
    if (mapped.total_trip_allowance === undefined && mapped.total_allowance !== undefined) {
      mapped.total_trip_allowance = mapped.total_allowance;
    }
  } else if (tableName === 'hr_dependents') {
    if (mapped.medical_insurance_class === undefined && mapped.insurance_plan !== undefined) {
      mapped.medical_insurance_class = mapped.insurance_plan;
    }
  } else if (tableName === 'hr_smart_alerts') {
    if (!isPartial) {
      mapped.alert_key = mapped.alert_key || mapped.alertKey || String(mapped.id || 'alert');
      mapped.category = mapped.category || 'GENERAL';
      mapped.title_ar = mapped.title_ar || mapped.titleAr || mapped.title || 'تنبيه موارد بشرية';
      mapped.message_ar = mapped.message_ar || mapped.messageAr || mapped.message || '';
    }
  } else if (tableName === 'financial_requests') {
    if (!mapped.request_no && (mapped.request_number || mapped.requestNo)) {
      mapped.request_no = mapped.request_number || mapped.requestNo;
    }
    if (!mapped.requester_name && (mapped.applicant || mapped.requesterName)) {
      mapped.requester_name = mapped.applicant || mapped.requesterName;
    }
    if (mapped.reason === undefined && (mapped.description !== undefined || mapped.notes !== undefined)) {
      mapped.reason = mapped.description ?? mapped.notes;
    }
    if (!mapped.request_type && (mapped.category || mapped.type)) {
      mapped.request_type = mapped.category || mapped.type;
    }
  } else if (tableName === 'system_users') {
    if (!mapped.full_name && (mapped.name || mapped.fullName)) {
      mapped.full_name = String(mapped.name || mapped.fullName).trim();
    }
    if (typeof mapped.email === 'string') {
      mapped.email = mapped.email.trim().toLowerCase();
    }
    if (typeof mapped.username === 'string') {
      mapped.username = mapped.username.trim();
    }
    if (!isPartial && !mapped.full_name) {
      mapped.full_name = String(mapped.username || mapped.email || 'مستخدم النظام');
    }
  } else if (tableName === 'zatca_invoices') {
    if (!mapped.hash && (mapped.xml_hash || mapped.invoice_hash || mapped.invoiceHash)) {
      mapped.hash = mapped.xml_hash || mapped.invoice_hash || mapped.invoiceHash;
    }
    if (!mapped.uuid && (mapped.zatca_uuid || mapped.zatcaUuid)) {
      mapped.uuid = mapped.zatca_uuid || mapped.zatcaUuid;
    }
    if (mapped.amount === undefined && (mapped.subtotal !== undefined || mapped.total_amount !== undefined)) {
      mapped.amount = mapped.subtotal ?? mapped.total_amount;
    }
    if (mapped.tax === undefined && mapped.vat_amount !== undefined) {
      mapped.tax = mapped.vat_amount;
    }
  }

  if (!isPartial && (!schemaCols || schemaCols.has('payload'))) {
    mapped.payload = buildLosslessPayloadSnapshot(tableName, raw);
  }

  const unsupported = learnedUnsupportedColumns.get(tableName);

  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(mapped)) {
    if (v === undefined) continue;
    if (k === 'company_id' && (NO_COMPANY_ID_TABLES.has(tableName) || (schemaCols && !schemaCols.has('company_id')))) {
      continue;
    }
    if (k === 'company_id' && UUID_SCOPED_TABLES.has(tableName) && !isUuidValue(String(v || '').trim())) {
      continue;
    }
    if (unsupported?.has(k)) continue;
    if (schemaCols && !schemaCols.has(k)) continue;
    if (DATE_COLUMNS.has(k)) {
      const s = typeof v === 'string' ? v.trim() : '';
      clean[k] = /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
    } else if (
      (k === 'created_by' && (tableName === 'accounting_journal_entries' || tableName === 'kas_tenders')) ||
      (k === 'user_id' && (tableName === 'legal_undertakings' || tableName === 'system_notifications' || tableName === 'kas_staff'))
    ) {
      clean[k] =
        typeof v === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim())
          ? v.trim()
          : null;
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

const SERVICE_ROLE_WRITE_ONLY_TABLES = new Set(['user_biometrics', 'biometric_audit_log']);

function normalizeUniqueLookupKey(val: unknown): string {
  return typeof val === 'string' ? val.trim().toLowerCase() : '';
}

function isStaticSystemUserSeedId(id: unknown): boolean {
  return /^KAS-EMP-\d+$/i.test(String(id ?? '').trim());
}

function dedupeSystemUserPayloads(
  rows: Array<Record<string, any>>
): { deduped: Array<Record<string, any>>; droppedIds: string[] } {
  const seenIds = new Set<string>();
  const seenEmails = new Set<string>();
  const seenUsernames = new Set<string>();
  const deduped: Array<Record<string, any>> = [];
  const droppedIds: string[] = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const idKey = String(row.id ?? '').trim();
    const emailKey = normalizeUniqueLookupKey(row.email);
    const usernameKey = normalizeUniqueLookupKey(row.username);

    if (
      (idKey && seenIds.has(idKey)) ||
      (emailKey && seenEmails.has(emailKey)) ||
      (usernameKey && seenUsernames.has(usernameKey))
    ) {
      if (idKey) droppedIds.push(idKey);
      continue;
    }

    if (idKey) seenIds.add(idKey);
    if (emailKey) seenEmails.add(emailKey);
    if (usernameKey) seenUsernames.add(usernameKey);
    deduped.push(row);
  }

  return { deduped, droppedIds };
}

function reconcileLocalSystemUserIdRemap(remappedIds: Map<string, string>, droppedIds: string[]): void {
  if (remappedIds.size === 0 && droppedIds.length === 0) return;
  for (const oldId of remappedIds.keys()) {
    clearPendingSyncId('system_users', oldId);
  }
  for (const droppedId of droppedIds) {
    clearPendingSyncId('system_users', droppedId);
  }
  const currentLocal = getLocalStore<Record<string, any>>('system_users', []);
  if (currentLocal.length === 0) return;

  const remappedRows = currentLocal.map((item) => {
    const curId = String(item?.id ?? '');
    const nextId = remappedIds.get(curId);
    return nextId ? { ...item, id: nextId } : item;
  });
  const { deduped } = dedupeSystemUserPayloads(remappedRows);
  saveLocalStore('system_users', deduped);
}

function isPermanentPostgrestRejection(error: any): boolean {
  if (!error || isMissingTableError(error)) return false;
  const errStatus = Number(error?.status || error?.statusCode || 0);
  const errCode = String(error?.code || '');
  return (
    errStatus === 400 ||
    errStatus === 403 ||
    errStatus === 409 ||
    errCode === '42501' ||
    errCode === '22P02' ||
    errCode === '23503' ||
    errCode === '23505' ||
    errCode === '23514'
  );
}

/**
 * Resilient Supabase Upsert:
 * Automatically strips any frontend-only top-level property rejected by PostgREST (`PGRST204`)
 * while preserving 100% of fields inside `payload JSONB`, pre-resolves `(email)` / `(username)`
 * unique key identities on `system_users` to prevent HTTP 409 Conflicts, and resolves
 * `(company_id, employee_code)` collisions on `employees`.
 */
async function executeResilientUpsert(
  tableName: string,
  rawRecords: Array<Record<string, any>>
): Promise<{ error: any | null }> {
  if (!rawRecords || rawRecords.length === 0) return { error: null };
  if (SERVICE_ROLE_WRITE_ONLY_TABLES.has(tableName)) {
    return { error: null };
  }
  if (isRemoteTableTemporarilyUnavailable(tableName)) {
    return {
      error: {
        status: 404,
        code: 'PGRST205',
        message: `Could not find the table '${tableName}' in the schema cache (cooldown active)`,
      },
    };
  }

  let payloads = rawRecords.map((r) => prepareSupabasePayload(tableName, r, false));

  if (tableName === 'system_users') {
    const initialDedupe = dedupeSystemUserPayloads(payloads);
    payloads = initialDedupe.deduped;
    const remappedIds = new Map<string, string>();
    const droppedIds = [...initialDedupe.droppedIds];

    try {
      const { data: existingUsers, error: lookupError } = await supabase
        .from('system_users')
        .select('id, email, username')
        .limit(500);

      if (!lookupError && Array.isArray(existingUsers) && existingUsers.length > 0) {
        type RemoteUserIdentity = { id: string; email: string; username: string };
        const emailToRemoteUser = new Map<string, RemoteUserIdentity>();
        const usernameToRemoteUser = new Map<string, RemoteUserIdentity>();
        for (const u of existingUsers) {
          const rid = String(u?.id ?? '').trim();
          if (!rid) continue;
          const rawEmail = typeof u?.email === 'string' ? u.email.trim() : '';
          const rawUsername = typeof u?.username === 'string' ? u.username.trim() : '';
          const identity: RemoteUserIdentity = { id: rid, email: rawEmail, username: rawUsername };
          const em = normalizeUniqueLookupKey(rawEmail);
          const un = normalizeUniqueLookupKey(rawUsername);
          if (em) emailToRemoteUser.set(em, identity);
          if (un) usernameToRemoteUser.set(un, identity);
        }

        const aligned = payloads.map((p) => {
          const curId = String(p.id ?? '').trim();
          const em = normalizeUniqueLookupKey(p.email);
          const un = normalizeUniqueLookupKey(p.username);
          const byEmail = em ? emailToRemoteUser.get(em) : undefined;
          const byUsername = un ? usernameToRemoteUser.get(un) : undefined;
          const matchedRemote = byEmail || byUsername;

          if (matchedRemote) {
            const nextRow: Record<string, any> = { ...p };
            // Prevent secondary unique index collision if username/email belongs to a different remote row
            if (byEmail && byUsername && byUsername.id !== byEmail.id && byEmail.username) {
              nextRow.username = byEmail.username;
            }
            if (curId && matchedRemote.id !== curId) {
              remappedIds.set(curId, matchedRemote.id);
              nextRow.id = matchedRemote.id;
              if (p.payload && typeof p.payload === 'object' && !Array.isArray(p.payload)) {
                nextRow.payload = { ...p.payload, id: matchedRemote.id };
              }
            }
            return nextRow;
          }
          return p;
        });

        const postAlignDedupe = dedupeSystemUserPayloads(aligned);
        payloads = postAlignDedupe.deduped;
        droppedIds.push(...postAlignDedupe.droppedIds);
      }
    } catch {
      // Fall back to standard upsert path if pre-lookup fails
    }

    reconcileLocalSystemUserIdRemap(remappedIds, droppedIds);
    if (payloads.length === 0) {
      return { error: null };
    }
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const { error } = await supabase.from(tableName).upsert(payloads as any);
    if (!error) {
      return { error: null };
    }
    if (isMissingTableError(error)) {
      markRemoteTableMissing(tableName);
      return { error };
    }

    const missingCol = extractMissingColumnFromError(error);
    if (missingCol && missingCol !== 'id') {
      recordUnsupportedColumn(tableName, missingCol);
      payloads = payloads.map((p) => {
        const next = { ...p };
        delete next[missingCol];
        return next;
      });
      continue;
    }

    // Handle duplicate (company_id, employee_code) when local id differed from existing cloud id
    if (
      tableName === 'employees' &&
      String(error.code || '') === '23505' &&
      payloads.length === 1 &&
      payloads[0].employee_code
    ) {
      try {
        let q = supabase
          .from('employees')
          .select('id')
          .eq('employee_code', payloads[0].employee_code);
        if (payloads[0].company_id) {
          q = q.eq('company_id', payloads[0].company_id);
        }
        const { data: existing } = await q.limit(1).maybeSingle();
        if (existing?.id && existing.id !== payloads[0].id) {
          payloads = [{ ...payloads[0], id: existing.id }];
          continue;
        }
      } catch {
        // fall through
      }
    }

    return { error };
  }

  return { error: { message: `Max column-adaptation retries exceeded for ${tableName}` } };
}

async function executeResilientUpdate(
  tableName: string,
  id: string | number,
  patch: Record<string, any>,
  fullMergedRecord?: Record<string, any>
): Promise<{ error: any | null }> {
  if (SERVICE_ROLE_WRITE_ONLY_TABLES.has(tableName)) {
    return { error: null };
  }
  if (fullMergedRecord && fullMergedRecord.id !== undefined) {
    return executeResilientUpsert(tableName, [fullMergedRecord]);
  }

  let cleanPatch = prepareSupabasePayload(tableName, patch, true);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (Object.keys(cleanPatch).length === 0) return { error: null };
    const { error } = await supabase.from(tableName).update(cleanPatch as any).eq('id', id);
    if (!error) return { error: null };

    const missingCol = extractMissingColumnFromError(error);
    if (missingCol && missingCol !== 'id') {
      recordUnsupportedColumn(tableName, missingCol);
      const next = { ...cleanPatch };
      delete next[missingCol];
      cleanPatch = next;
      continue;
    }
    return { error };
  }
  return { error: { message: `Max update retries exceeded for ${tableName}` } };
}

function syncEmployeeMirrorStore<T>(entityKey: string, data: T[]): void {
  if (entityKey === 'hr_employees') {
    saveLocalStore('employees', data);
  } else if (entityKey === 'employees') {
    saveLocalStore('hr_employees', data);
  } else if (entityKey === 'custodies') {
    saveLocalStore('hr_custodies', data);
  } else if (entityKey === 'hr_custodies') {
    saveLocalStore('custodies', data);
  }
}

const PENDING_SYNC_PREFIX = 'ALSULAIM_ERP_PENDING_V1_';
const PENDING_DELETE_PREFIX = 'ALSULAIM_ERP_PENDING_DEL_V1_';
const DELETED_IDS_PREFIX = 'ALSULAIM_ERP_DELETED_V1_';
const CLOUD_BACKFILL_PREFIX = 'ALSULAIM_ERP_BACKFILLED_V6_';

function getPendingSyncIds(tableName: string): Set<string> {
  if (typeof window === 'undefined' || !window.localStorage) return new Set();
  try {
    const raw = decryptStoragePayload(window.localStorage.getItem(PENDING_SYNC_PREFIX + tableName));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((x) => String(x))) : new Set();
  } catch {
    return new Set();
  }
}

function setPendingSyncIds(tableName: string, ids: Set<string>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (ids.size === 0) {
      window.localStorage.removeItem(PENDING_SYNC_PREFIX + tableName);
      return;
    }
    window.localStorage.setItem(
      PENDING_SYNC_PREFIX + tableName,
      encryptStoragePayload(JSON.stringify(Array.from(ids)))
    );
  } catch {
    // ignore storage quota errors
  }
}

function markPendingSyncId(tableName: string, id: string | number): void {
  const next = getPendingSyncIds(tableName);
  next.add(String(id));
  setPendingSyncIds(tableName, next);
}

function clearPendingSyncId(tableName: string, id: string | number): void {
  const next = getPendingSyncIds(tableName);
  if (next.delete(String(id))) {
    setPendingSyncIds(tableName, next);
  }
}

function getPendingDeleteIds(tableName: string): Set<string> {
  if (typeof window === 'undefined' || !window.localStorage) return new Set();
  try {
    const raw = decryptStoragePayload(window.localStorage.getItem(PENDING_DELETE_PREFIX + tableName));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((x) => String(x))) : new Set();
  } catch {
    return new Set();
  }
}

function setPendingDeleteIds(tableName: string, ids: Set<string>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (ids.size === 0) {
      window.localStorage.removeItem(PENDING_DELETE_PREFIX + tableName);
      return;
    }
    window.localStorage.setItem(
      PENDING_DELETE_PREFIX + tableName,
      encryptStoragePayload(JSON.stringify(Array.from(ids)))
    );
  } catch {
    // ignore storage quota errors
  }
}

function markPendingDeleteId(tableName: string, id: string | number): void {
  const next = getPendingDeleteIds(tableName);
  next.add(String(id));
  setPendingDeleteIds(tableName, next);
}

function clearPendingDeleteId(tableName: string, id: string | number): void {
  const next = getPendingDeleteIds(tableName);
  if (next.delete(String(id))) {
    setPendingDeleteIds(tableName, next);
  }
}

function getDeletedRecordIds(tableName: string): Set<string> {
  if (typeof window === 'undefined' || !window.localStorage) return new Set();
  try {
    const raw = decryptStoragePayload(window.localStorage.getItem(DELETED_IDS_PREFIX + tableName));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((x) => String(x))) : new Set();
  } catch {
    return new Set();
  }
}

function markDeletedRecordId(tableName: string, id: string | number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const next = getDeletedRecordIds(tableName);
    next.add(String(id));
    const trimmed = Array.from(next).slice(-500);
    window.localStorage.setItem(
      DELETED_IDS_PREFIX + tableName,
      encryptStoragePayload(JSON.stringify(trimmed))
    );
  } catch {
    // ignore
  }
}

function clearDeletedRecordId(tableName: string, id: string | number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const next = getDeletedRecordIds(tableName);
    if (next.delete(String(id))) {
      window.localStorage.setItem(
        DELETED_IDS_PREFIX + tableName,
        encryptStoragePayload(JSON.stringify(Array.from(next)))
      );
    }
  } catch {
    // ignore
  }
}

/**
 * Merges remote Supabase rows with locally created/edited records that could not yet sync
 * (for example due to temporary offline fallback or pre-session creation),
 * ensuring local creations and edits are never overwritten by stale remote snapshots,
 * AND automatically backfills stranded local records to Supabase once per browser.
 */
function toEpochMs(value: unknown): number {
  if (typeof value !== 'string' || !value.trim()) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeStoreCompanyScope(raw?: unknown): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'ALL' || s === 'HQ' || s === 'HOLDING' || s === 'GRP') return 'ALL';
  if (s === 'SAW' || s === 'SAWAED') return 'YAQ';
  if (s === 'SHL' || s === 'SHELLA') return 'DAR';
  return s;
}

function inferRecordCompanyScope(row: any, tableName?: string): string {
  if (!row || typeof row !== 'object') return '';
  const direct = normalizeStoreCompanyScope(
    row.company_id ||
      row.companyId ||
      row.company_code ||
      row.companyCode ||
      row.payload?.company_id ||
      row.payload?.companyId
  );
  if (direct) return direct;

  const secondary = normalizeStoreCompanyScope(
    row.office_code ||
      row.officeCode ||
      row.target_company_id ||
      row.targetCompanyId ||
      row.sponsor_company
  );
  if (secondary && ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'ALL'].includes(secondary)) {
    return secondary;
  }

  if (tableName && tableName.toLowerCase().startsWith('kas_')) {
    return 'KAS';
  }

  const codeCandidate = String(
    row.id ||
      row.contract_number ||
      row.invoice_number ||
      row.voucher_no ||
      row.employee_code ||
      row.tender_code ||
      row.tenderCode ||
      ''
  )
    .trim()
    .toUpperCase();
  const prefixMatch = codeCandidate.match(/^(SAF|YAQ|SAW|TOP|KAS|DAR|SHL)[-_]/);
  if (prefixMatch?.[1]) {
    return normalizeStoreCompanyScope(prefixMatch[1]);
  }
  return '';
}

export function recordMatchesCompanyScope(
  row: any,
  activeCompany?: string,
  tableName?: string
): boolean {
  const activeNorm = normalizeStoreCompanyScope(activeCompany);
  if (!activeNorm || activeNorm === 'ALL') return true;

  const recComp = inferRecordCompanyScope(row, tableName);

  // Standalone Commercial Company ('KAS') strict two-way isolation:
  // 1. KAS records NEVER leak into non-KAS company views.
  if (recComp === 'KAS') {
    return activeNorm === 'KAS';
  }
  // 2. Non-KAS, 'ALL', and unscoped records NEVER leak into standalone 'KAS'.
  if (activeNorm === 'KAS') {
    return false;
  }

  // Unscoped legacy records without any company_id or foreign subsidiary indicator default to 'SAF' only,
  // preventing unscoped records from polluting specific subsidiary filters (YAQ / TOP / DAR).
  if (!recComp) {
    return activeNorm === 'SAF' || tableName === 'test_entities';
  }
  return recComp === activeNorm || recComp === 'ALL';
}

function filterRemoteRowsForActiveCompany<T>(
  tableName: string,
  rows: T[],
  activeCompany?: string
): T[] {
  const activeNorm = normalizeStoreCompanyScope(activeCompany);
  if (!activeNorm || activeNorm === 'ALL' || NO_COMPANY_ID_TABLES.has(tableName)) {
    return rows;
  }
  const activeIsUuid = isUuidValue(String(activeCompany || ''));
  const isUuidScoped = UUID_SCOPED_TABLES.has(tableName);
  return rows.filter((row: any) => {
    const recComp = String(row?.company_id || row?.companyId || '').trim();
    if (recComp && isUuidScoped && !activeIsUuid && isUuidValue(recComp)) {
      return activeNorm === 'KAS' || !tableName.toLowerCase().startsWith('kas_');
    }
    return recordMatchesCompanyScope(row, activeCompany, tableName);
  });
}

export function mergeRemoteWithPendingLocal<T extends { id: string | number }>(
  entityKey: string,
  remoteRows: T[],
  activeCompany?: string
): T[] {
  const tableName = resolveSupabaseTableName(entityKey);
  const rawScopedRemoteRows = filterRemoteRowsForActiveCompany(tableName, remoteRows, activeCompany);
  const isServiceRoleWriteOnly = SERVICE_ROLE_WRITE_ONLY_TABLES.has(tableName);
  if (isServiceRoleWriteOnly) {
    setPendingSyncIds(tableName, new Set());
    setPendingDeleteIds(tableName, new Set());
  }
  const deletedIds = getDeletedRecordIds(tableName);
  const pendingDeleteIds = isServiceRoleWriteOnly ? new Set<string>() : getPendingDeleteIds(tableName);
  const scopedRemoteRows =
    deletedIds.size === 0 && pendingDeleteIds.size === 0
      ? rawScopedRemoteRows
      : rawScopedRemoteRows.filter((row) => {
          const rid = String(row?.id ?? '');
          return !deletedIds.has(rid) && !pendingDeleteIds.has(rid);
        });
  const allLocalRows = getLocalStore<T>(entityKey, []);
  const localRows = allLocalRows.filter((row) => recordMatchesCompanyScope(row, activeCompany, tableName));
  if (localRows.length === 0) return scopedRemoteRows;

  const pendingIds = isServiceRoleWriteOnly ? new Set<string>() : getPendingSyncIds(tableName);
  const remoteIds = new Set(scopedRemoteRows.map((row) => String(row.id)));
  const remoteSystemUserEmails =
    tableName === 'system_users'
      ? new Set(
          scopedRemoteRows
            .map((row: any) => normalizeUniqueLookupKey(row?.email))
            .filter(Boolean)
        )
      : null;
  const remoteSystemUsernames =
    tableName === 'system_users'
      ? new Set(
          scopedRemoteRows
            .map((row: any) => normalizeUniqueLookupKey(row?.username))
            .filter(Boolean)
        )
      : null;

  const isAlreadyRepresentedRemotely = (row: any): boolean => {
    const idStr = String(row?.id ?? '');
    if (remoteIds.has(idStr)) return true;
    if (tableName === 'system_users') {
      const em = normalizeUniqueLookupKey(row?.email);
      const un = normalizeUniqueLookupKey(row?.username);
      if ((em && remoteSystemUserEmails?.has(em)) || (un && remoteSystemUsernames?.has(un))) {
        if (idStr && pendingIds.has(idStr)) {
          clearPendingSyncId(tableName, idStr);
          pendingIds.delete(idStr);
        }
        return true;
      }
    }
    return false;
  };

  const hasAuthJwt = hasActiveSupabaseAuthSession();

  // One-time automatic backfill of stranded pre-existing local records created before cloud sync
  const backfillStampKey = CLOUD_BACKFILL_PREFIX + entityKey;
  const newlyDiscoveredStranded: T[] = [];
  if (
    !isServiceRoleWriteOnly &&
    typeof window !== 'undefined' &&
    window.localStorage &&
    import.meta.env?.MODE !== 'test' &&
    window.localStorage.getItem(backfillStampKey) !== 'done'
  ) {
    for (const localRow of localRows) {
      const idStr = String(localRow?.id ?? '');
      if (
        !idStr ||
        isAlreadyRepresentedRemotely(localRow) ||
        deletedIds.has(idStr) ||
        (tableName === 'system_users' && isStaticSystemUserSeedId(idStr))
      ) {
        continue;
      }
      markPendingSyncId(tableName, idStr);
      pendingIds.add(idStr);
      newlyDiscoveredStranded.push(localRow);
    }
    if (newlyDiscoveredStranded.length === 0 && (hasAuthJwt || scopedRemoteRows.length > 0)) {
      try {
        window.localStorage.setItem(backfillStampKey, 'done');
      } catch {
        // ignore
      }
    }
  }

  // If Supabase returned 0 rows (e.g. RLS hid rows for anon/pre-JWT session or table not yet populated),
  // NEVER discard non-deleted local records — preserve them and queue for cloud backfill (except service_role-only tables).
  if (scopedRemoteRows.length === 0) {
    const preservedLocal = localRows.filter((localRow) => {
      const idStr = String(localRow?.id ?? '');
      if (!idStr || deletedIds.has(idStr)) return false;
      if (
        !isServiceRoleWriteOnly &&
        !pendingIds.has(idStr) &&
        !(tableName === 'system_users' && isStaticSystemUserSeedId(idStr))
      ) {
        markPendingSyncId(tableName, idStr);
        pendingIds.add(idStr);
        newlyDiscoveredStranded.push(localRow);
      }
      return true;
    });
    if (
      !isServiceRoleWriteOnly &&
      newlyDiscoveredStranded.length > 0 &&
      !isDummySupabase &&
      !isSupabaseCircuitOpen() &&
      canSyncEntityWithCloud(entityKey, tableName, 'write') &&
      !isRemoteTableTemporarilyUnavailable(tableName)
    ) {
      void executeResilientUpsert(
        tableName,
        newlyDiscoveredStranded as unknown as Array<Record<string, any>>
      ).then(({ error }) => {
        if (!error) {
          for (const r of newlyDiscoveredStranded) {
            clearPendingSyncId(tableName, r.id);
          }
          invalidateRemoteTableCache(entityKey);
        }
      });
    }
    return preservedLocal;
  }

  if (
    !isServiceRoleWriteOnly &&
    newlyDiscoveredStranded.length > 0 &&
    !isDummySupabase &&
    !isSupabaseCircuitOpen() &&
    canSyncEntityWithCloud(entityKey, tableName, 'write') &&
    !isRemoteTableTemporarilyUnavailable(tableName)
  ) {
    void executeResilientUpsert(
      tableName,
      newlyDiscoveredStranded as unknown as Array<Record<string, any>>
    ).then(({ error }) => {
      if (!error) {
        for (const r of newlyDiscoveredStranded) {
          clearPendingSyncId(tableName, r.id);
        }
        try {
          window.localStorage.setItem(backfillStampKey, 'done');
        } catch {
          // ignore
        }
        invalidateRemoteTableCache(entityKey);
      }
    });
  }

  const localMap = new Map(localRows.map((row) => [String(row.id), row]));

  const countScheduleCandidates = (row: any): number => {
    if (!row || typeof row !== 'object') return 0;
    const direct = Array.isArray(row.candidates) ? row.candidates.length : 0;
    const fromStages = Array.isArray(row.stages)
      ? row.stages.reduce(
          (acc: number, st: any) => acc + (Array.isArray(st?.candidates) ? st.candidates.length : 0),
          0
        )
      : 0;
    return Math.max(direct, fromStages);
  };

  const mergedRemote = scopedRemoteRows.map((remoteRow) => {
    const idStr = String(remoteRow.id);
    const localRow = localMap.get(idStr);
    if (!localRow) return remoteRow;
    if (pendingIds.has(idStr)) {
      return { ...remoteRow, ...localRow } as T;
    }
    const localEpoch = toEpochMs((localRow as any)?.updated_at || (localRow as any)?.updatedAt);
    const remoteEpoch = toEpochMs((remoteRow as any)?.updated_at || (remoteRow as any)?.updatedAt);

    if (tableName === 'hr_interview_schedules') {
      const localCount = countScheduleCandidates(localRow);
      const remoteCount = countScheduleCandidates(remoteRow);
      if (
        (localCount > remoteCount && (remoteCount === 0 || localEpoch >= remoteEpoch)) ||
        (localEpoch > 0 && localEpoch > remoteEpoch && localCount >= remoteCount)
      ) {
        markPendingSyncId(tableName, idStr);
        return { ...remoteRow, ...localRow } as T;
      }
    } else if (tableName === 'hr_interview_archive_bank' || tableName === 'executive_interview_archive_bank') {
      const localBankCount = Array.isArray((localRow as any)?.bankedCandidates)
        ? (localRow as any).bankedCandidates.length
        : 0;
      const remoteBankCount = Array.isArray((remoteRow as any)?.bankedCandidates)
        ? (remoteRow as any).bankedCandidates.length
        : 0;
      if (
        (localBankCount > remoteBankCount && (remoteBankCount === 0 || localEpoch >= remoteEpoch)) ||
        (localEpoch > 0 && localEpoch > remoteEpoch && localBankCount >= remoteBankCount)
      ) {
        markPendingSyncId(tableName, idStr);
        return { ...remoteRow, ...localRow } as T;
      }
    } else if (!isServiceRoleWriteOnly && localEpoch > 0 && remoteEpoch > 0 && localEpoch > remoteEpoch) {
      markPendingSyncId(tableName, idStr);
      return { ...remoteRow, ...localRow } as T;
    }

    return { ...localRow, ...remoteRow } as T;
  });

  const localOnlyPending = localRows.filter((localRow) => {
    const idStr = String(localRow.id);
    if (isAlreadyRepresentedRemotely(localRow) || deletedIds.has(idStr)) return false;
    // Keep explicitly pending records OR any non-deleted local records while JWT session is not active yet
    return pendingIds.has(idStr) || !hasAuthJwt;
  });

  return [...localOnlyPending, ...mergedRemote];
}

const ZERO_DEMO_MIGRATION_KEY = 'ALSULAIM_ZERO_DEMO_MIGRATION_V1';
let inFlightPendingFlushPromise: Promise<number> | null = null;

const DEMO_TABLES_TO_PURGE = [
  'contracts', 'recruitment-contracts', 'rent_contracts', 'rent-contracts',
  'orders', 'clients', 'hr_promotions',
  'hr_leave_requests', 'hr_advances', 'hr_sanctions', 'hr_permissions',
  'hr_rewards', 'payroll_runs', 'eos_settlements', 'employee_contracts',
  'cvs', 'shelter_inmates', 'shelter_records',
  'complaints', 'sponsorship_transfers', 'ingaz_delegations', 'flights', 'travel_flights',
  'finance_journals', 'finance_vouchers', 'company_journal_entries', 'journals',
  'zatca_invoices', 'invoices', 'vouchers', 'financial_requests',
  'attendances', 'custodies', 'activity_log', 'employee_executed_ops',
  'hr_attendance_corrections', 'hr_approval_requests', 'hr_delegations',
  'hr_accrual_runs', 'hr_muqeem_requests', 'hr_official_letters',
  'hr_expense_claims', 'hr_business_trips', 'hr_corporate_candidates',
  'hr_360_reviews', 'hr_training_courses', 'hr_offboarding_clearances',
  'hr_shift_rosters', 'hr_shift_swap_requests',
  'hr_disciplinary_records', 'hr_ewa_withdrawals', 'hr_smart_alerts',
  'hr_official_emails', 'hr_onboarding_plans', 'hr_performance_reviews',
  'hr_dependents', 'hr_overtime_records', 'hr_company_circulars', 'hr_circulars',
  'hr_helpdesk_tickets', 'hr_final_settlements', 'hr_attendance_payroll_sync',
  'hr_retroactive_adjustments', 'hr_exit_interviews',
  'hr_onboarding_journeys', 'hr_welcome_broadcasts',
  'agency_candidates', 'ats_candidates', 'agent_imports', 'offices',
  'external_office_users', 'external_office_files', 'sent_messages',
  'whatsapp_messages', 'employee_moods', 'telemetry_events',
  'crm_marketing_campaigns', 'marketing-campaigns',
  'crm_leads', 'crm-leads',
  'crm_content_calendar', 'content-calendar',
  'crm_promo_referrals', 'promo-referrals',
  'crm_csat_surveys', 'csat-surveys',
  'crm_group_websites',
  'legal_undertakings',
  'branch_communications',
  'group_dispatches',
  'unified_correspondence',
  'website_visitors',
  'visitor_cv_requests',
];

function runOneTimeZeroDemoMigration(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if ((import.meta as any)?.env?.MODE === 'test') return;
    if (window.localStorage.getItem(ZERO_DEMO_MIGRATION_KEY) === 'done') return;

    // Never wipe user-created or pending-sync records in operational tables (`cvs`, `ats_candidates`,
    // `agency_candidates`, `hr_corporate_candidates`, `contracts`, etc.). Only clean up legacy synthetic
    // demo-only keys that have no real user records.
    const legacyShelterKeys = [
      'ALSULAIM_ALL_28_EMP_OPS_SEEDED_V2',
    ];
    for (const k of legacyShelterKeys) {
      window.localStorage.removeItem(k);
    }

    window.localStorage.setItem(ZERO_DEMO_MIGRATION_KEY, 'done');
  } catch {
    // ignore storage restrictions
  }
}

runOneTimeZeroDemoMigration();

export const realErpDataStore = {
  getDataMode,
  setDataMode,
  invalidateTableCache(entityKey?: string): void {
    if (!entityKey) {
      recentRemoteReads.clear();
      return;
    }
    invalidateRemoteTableCache(entityKey);
  },

  /**
   * Purge all demo / mock records from local storage across operational tables
   * Strictly preserving KAS Trading, Mahmoud Fouda / External Agencies Excel, and official @kas.sa employees
   */
  purgeAllDemoData(): void {
    try {
      localStorage.setItem(EXPLICIT_PURGE_KEY, 'true');
    } catch (e) {
      // ignore
    }
    DEMO_TABLES_TO_PURGE.forEach(table => {
      try {
        localStorage.removeItem(STORAGE_PREFIX + table);
        saveLocalStore(table, []);
        localStorage.removeItem(PENDING_SYNC_PREFIX + resolveSupabaseTableName(table));
      } catch (e) {
        // ignore
      }
    });
    recentRemoteReads.clear();
    setDataMode('production_real');
    window.dispatchEvent(new CustomEvent('erp-data-purged'));
  },

  /**
   * Batch import real production records for any table
   */
  async importRealRecordsBatch<T extends { id: string | number }>(
    entityKey: string,
    records: T[]
  ): Promise<T[]> {
    invalidateRemoteTableCache(entityKey);
    const current = getLocalStore<T>(entityKey, []);
    const merged = [...records, ...current.filter(c => !records.some(r => r.id === c.id))];
    saveLocalStore(entityKey, merged);
    syncEmployeeMirrorStore(entityKey, merged);

    const isTestOrDemo = import.meta.env.MODE === 'test' || getDataMode() === 'demo_preview';
    const supabaseTable = resolveSupabaseTableName(entityKey);

    if (
      !isDummySupabase &&
      !isTestOrDemo &&
      records.length > 0 &&
      !SERVICE_ROLE_WRITE_ONLY_TABLES.has(supabaseTable)
    ) {
      if (
        canSyncEntityWithCloud(entityKey, supabaseTable) &&
        !isRemoteTableTemporarilyUnavailable(supabaseTable)
      ) {
        try {
          const { error } = await executeResilientUpsert(
            supabaseTable,
            records as unknown as Array<Record<string, any>>
          );
          if (error) {
            if (isMissingTableError(error)) markRemoteTableMissing(supabaseTable);
            records.forEach((r) => markPendingSyncId(supabaseTable, r.id));
          } else {
            records.forEach((r) => clearPendingSyncId(supabaseTable, r.id));
          }
        } catch (e) {
          records.forEach((r) => markPendingSyncId(supabaseTable, r.id));
          console.warn(`Supabase upsert for ${entityKey}:`, e);
        }
      } else {
        records.forEach((r) => markPendingSyncId(supabaseTable, r.id));
      }
    }

    // Trigger double entry for each imported record where relevant
    records.forEach(r => this.triggerAccountingIntegration(entityKey, r));
    return merged;
  },

  /**
   * Flush all pending / offline-queued local records to Supabase across all tables.
   */
  async flushPendingSyncQueue(): Promise<number> {
    if (
      typeof window === 'undefined' ||
      !window.localStorage ||
      isDummySupabase ||
      isSupabaseCircuitOpen() ||
      import.meta.env.MODE === 'test' ||
      getDataMode() === 'demo_preview'
    ) {
      return 0;
    }

    if (inFlightPendingFlushPromise) {
      return inFlightPendingFlushPromise;
    }

    inFlightPendingFlushPromise = (async () => {
    let syncedCount = 0;

    // 1. Discover & backfill any pre-existing local stores created before Supabase JWT activation
    const unbackfilledSet = new Set<string>();
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        const ek = k.slice(STORAGE_PREFIX.length);
        if (window.localStorage.getItem(CLOUD_BACKFILL_PREFIX + ek) !== 'done') {
          unbackfilledSet.add(ek);
        }
      }
    }
    for (const ek of inMemoryStoreCache.keys()) {
      if (window.localStorage.getItem(CLOUD_BACKFILL_PREFIX + ek) !== 'done') {
        unbackfilledSet.add(ek);
      }
    }
    const unbackfilledEntityKeys = Array.from(unbackfilledSet);

    for (const ek of unbackfilledEntityKeys) {
      const tableName = resolveSupabaseTableName(ek);
      if (
        SERVICE_ROLE_WRITE_ONLY_TABLES.has(tableName) ||
        (!SUPABASE_TABLE_COLUMNS[tableName] && !SUPABASE_HR_COLUMN_ALLOWLISTS[tableName])
      ) {
        try {
          window.localStorage.setItem(CLOUD_BACKFILL_PREFIX + ek, 'done');
        } catch {
          // ignore
        }
        continue;
      }
      if (!canSyncEntityWithCloud(ek, tableName, 'write') || isRemoteTableTemporarilyUnavailable(tableName)) {
        continue;
      }
      const deletedIds = getDeletedRecordIds(tableName);
      const localRows = getLocalStore<any>(ek, []);
      const validRows = localRows.filter(
        (r) =>
          r &&
          r.id !== undefined &&
          r.id !== null &&
          String(r.id).trim() !== '' &&
          !deletedIds.has(String(r.id)) &&
          !(tableName === 'system_users' && isStaticSystemUserSeedId(r.id))
      );
      if (validRows.length === 0) {
        try {
          window.localStorage.setItem(CLOUD_BACKFILL_PREFIX + ek, 'done');
        } catch {
          // ignore
        }
        continue;
      }
      try {
        const { error } = await executeResilientUpsert(tableName, validRows);
        if (!error) {
          for (const r of validRows) {
            clearPendingSyncId(tableName, r.id);
          }
          try {
            window.localStorage.setItem(CLOUD_BACKFILL_PREFIX + ek, 'done');
          } catch {
            // ignore
          }
          invalidateRemoteTableCache(ek);
          syncedCount += validRows.length;
        } else if (isMissingTableError(error)) {
          markRemoteTableMissing(tableName);
        } else if (isPermanentPostgrestRejection(error)) {
          // Stop infinite boot retry loops on non-transient schema/tenant-RLS rejections
          try {
            window.localStorage.setItem(CLOUD_BACKFILL_PREFIX + ek, 'done');
          } catch {
            // ignore
          }
        }
      } catch {
        // retry on next flush
      }
    }

    // 2. Flush explicitly queued pending record IDs
    const pendingKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PENDING_SYNC_PREFIX)) {
        pendingKeys.push(k.slice(PENDING_SYNC_PREFIX.length));
      }
    }

    for (const tableName of pendingKeys) {
      if (SERVICE_ROLE_WRITE_ONLY_TABLES.has(tableName)) {
        setPendingSyncIds(tableName, new Set());
        continue;
      }
      if (!canSyncEntityWithCloud(tableName, tableName, 'write') || isRemoteTableTemporarilyUnavailable(tableName)) {
        continue;
      }
      const pendingIds = getPendingSyncIds(tableName);
      if (pendingIds.size === 0) continue;

      if (tableName === 'system_users') {
        for (const pid of Array.from(pendingIds)) {
          if (isStaticSystemUserSeedId(pid)) {
            clearPendingSyncId(tableName, pid);
            pendingIds.delete(pid);
          }
        }
        if (pendingIds.size === 0) continue;
      }

      const candidateKeys =
        tableName === 'employees'
          ? ['hr_employees', 'employees']
          : tableName === 'hr_custodies'
            ? ['hr_custodies', 'custodies']
            : [tableName];
      const recordsMap = new Map<string, Record<string, any>>();
      for (const ek of candidateKeys) {
        const localRows = getLocalStore<any>(ek, []);
        for (const r of localRows) {
          const rid = String(r?.id ?? '');
          if (rid && pendingIds.has(rid)) {
            recordsMap.set(rid, { ...(recordsMap.get(rid) || {}), ...r });
          }
        }
      }

      const toPush = Array.from(recordsMap.values());
      if (toPush.length === 0) {
        setPendingSyncIds(tableName, new Set());
        continue;
      }

      try {
        const { error } = await executeResilientUpsert(tableName, toPush);
        if (!error) {
          for (const r of toPush) {
            clearPendingSyncId(tableName, r.id);
          }
          invalidateRemoteTableCache(tableName);
          syncedCount += toPush.length;
        } else if (isMissingTableError(error)) {
          markRemoteTableMissing(tableName);
        } else if (isPermanentPostgrestRejection(error)) {
          if (toPush.length > 1) {
            for (const singleRow of toPush) {
              const { error: singleErr } = await executeResilientUpsert(tableName, [singleRow]);
              if (!singleErr) {
                clearPendingSyncId(tableName, singleRow.id);
                syncedCount += 1;
              } else if (isPermanentPostgrestRejection(singleErr)) {
                clearPendingSyncId(tableName, singleRow.id);
              }
            }
            invalidateRemoteTableCache(tableName);
          } else {
            // Clear permanently rejected non-transient record ID from pending retry queue
            // while preserving the record in local storage to avoid infinite 409/400 boot loops
            for (const r of toPush) {
              clearPendingSyncId(tableName, r.id);
            }
          }
        }
      } catch {
        // retain pending IDs for next retry
      }
    }

    // 3. Flush explicitly queued pending delete IDs
    const pendingDeleteKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PENDING_DELETE_PREFIX)) {
        pendingDeleteKeys.push(k.slice(PENDING_DELETE_PREFIX.length));
      }
    }

    for (const tableName of pendingDeleteKeys) {
      if (SERVICE_ROLE_WRITE_ONLY_TABLES.has(tableName)) {
        setPendingDeleteIds(tableName, new Set());
        continue;
      }
      if (!canSyncEntityWithCloud(tableName, tableName, 'write') || isRemoteTableTemporarilyUnavailable(tableName)) {
        continue;
      }
      const delIds = Array.from(getPendingDeleteIds(tableName)).filter(Boolean);
      if (delIds.length === 0) {
        setPendingDeleteIds(tableName, new Set());
        continue;
      }
      try {
        const { error } = await supabase.from(tableName).delete().in('id', delIds);
        if (isMissingTableError(error)) {
          markRemoteTableMissing(tableName);
        } else if (!error || isPermanentPostgrestRejection(error)) {
          setPendingDeleteIds(tableName, new Set());
          invalidateRemoteTableCache(tableName);
          if (!error) {
            syncedCount += delIds.length;
          }
        }
      } catch {
        // retain pending delete IDs for next retry
      }
    }

    if (syncedCount > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('erp-cloud-synced', { detail: { syncedCount } }));
      window.dispatchEvent(new Event('erp-data-updated'));
    }
    return syncedCount;
    })().finally(() => {
      inFlightPendingFlushPromise = null;
    });

    return inFlightPendingFlushPromise;
  },

  /**
   * Get row counts for all database tables
   */
  getTableStats(): Record<string, number> {
    const tables = [
      'contracts', 'orders', 'rent_contracts', 'clients', 'employees',
      'cvs', 'shelter_inmates', 'complaints', 'sponsorship_transfers',
      'ingaz_delegations', 'flights', 'finance_journals', 'finance_vouchers',
      'zatca_invoices'
    ];
    const stats: Record<string, number> = {};
    tables.forEach(t => {
      const records = getLocalStore<any>(t, []);
      stats[t] = records.length;
    });
    return stats;
  },

  /**
   * Fetch real records for any module, syncing with Supabase and enforcing company scope
   */
  async getRecords<T extends { id: string | number }>(
    entityKey: string,
    initialSeed: T[] = [],
    companyId?: string
  ): Promise<T[]> {
    const sessionUser = getActiveSessionUserForScope();
    const sessionCls = sessionUser ? resolveEmployeeClassification(sessionUser) : null;
    const rawRequestedCompany =
      companyId ||
      (typeof window !== 'undefined'
        ? decryptStoragePayload(localStorage.getItem('alsulaim_active_company'))
        : null) ||
      undefined;
    // Enforce strict company lock for single-company employees (`SAF`, `TOP`, `YAQ`, `DAR`, `KAS`)
    const activeCompany =
      sessionCls && sessionCls.isSingleCompanyLocked
        ? sessionCls.companyId
        : rawRequestedCompany;

    const isTestOrDemo = import.meta.env.MODE === 'test' || getDataMode() === 'demo_preview';
    const supabaseTable = resolveSupabaseTableName(entityKey);

    // Hydrate from IndexedDB first if LocalStorage/memory cache is empty (e.g. large candidate batches >5MB)
    if (!isTestOrDemo && erpIndexedStorage.isIndexedDbSupported()) {
      const currentLocal = getLocalStore<T>(entityKey, []);
      if (currentLocal.length === 0) {
        const idbRows = await erpIndexedStorage.getIdbOnlyAsync<T[]>(STORAGE_PREFIX + entityKey);
        if (Array.isArray(idbRows) && idbRows.length > 0) {
          const cleanIdbRows = idbRows.filter((item) => !isBannedLegacyDemoRecord(entityKey, item));
          saveLocalStore(entityKey, cleanIdbRows);
        }
      }
    }

    if (
      !isDummySupabase &&
      !isSupabaseCircuitOpen() &&
      !isTestOrDemo &&
      canSyncEntityWithCloud(entityKey, supabaseTable) &&
      !isRemoteTableTemporarilyUnavailable(supabaseTable)
    ) {
      const cacheKey = `${supabaseTable}:${activeCompany || 'all'}`;
      const cached = recentRemoteReads.get(cacheKey);
      if (cached && Date.now() - cached.ts < REMOTE_READ_CACHE_TTL_MS && Array.isArray(cached.rows)) {
        const mergedCached = mergeRemoteWithPendingLocal(
          entityKey,
          normalizeRemoteRows(supabaseTable, cached.rows) as T[],
          activeCompany
        );
        if (mergedCached.length > 0 || initialSeed.length === 0) {
          return filterErpRecordsForEmployeeScope(entityKey, mergedCached, sessionUser);
        }
      } else {
        try {
          const writeEpochBeforeRead = localWriteEpochs.get(entityKey) || 0;
          let pending = inFlightRemoteReads.get(cacheKey);
          if (!pending) {
            pending = (async () => {
              const buildBaseQuery = () => {
                let q = supabase
                  .from(supabaseTable)
                  .select('*')
                  .order('created_at', { ascending: false, nullsFirst: false });
                if (
                  activeCompany &&
                  activeCompany !== 'all' &&
                  !NO_COMPANY_ID_TABLES.has(supabaseTable)
                ) {
                  if (!UUID_SCOPED_TABLES.has(supabaseTable) || isUuidValue(activeCompany)) {
                    q = q.eq('company_id', activeCompany);
                  }
                }
                return q;
              };

              const { data, error } = await buildBaseQuery().range(0, 999);
              if (!error && Array.isArray(data)) {
                let allRows = data;
                // Fetch remaining pages for large contract datasets (e.g. 4,009 SAF contracts)
                if (supabaseTable === 'contracts' && data.length === 1000) {
                  for (let offset = 1000; offset < 5000; offset += 1000) {
                    const { data: nextPage, error: nextErr } = await buildBaseQuery().range(
                      offset,
                      offset + 999
                    );
                    if (nextErr || !Array.isArray(nextPage) || nextPage.length === 0) break;
                    allRows = allRows.concat(nextPage);
                    if (nextPage.length < 1000) break;
                  }
                }
                recentRemoteReads.set(cacheKey, { ts: Date.now(), rows: allRows });
                return allRows;
              }
              if (isMissingTableError(error)) {
                markRemoteTableMissing(supabaseTable);
              }
              // Cache failure result for full TTL (5s) to prevent burst retry loops
              recentRemoteReads.set(cacheKey, { ts: Date.now(), rows: null });
              return null;
            })().finally(() => {
              inFlightRemoteReads.delete(cacheKey);
            });
            inFlightRemoteReads.set(cacheKey, pending);
          }

          const remoteData = await pending;
          if (Array.isArray(remoteData)) {
            const normalized = normalizeRemoteRows(supabaseTable, remoteData);
            const merged = mergeRemoteWithPendingLocal(
              entityKey,
              normalized as unknown as T[],
              activeCompany
            );
            if (merged.length > 0 || initialSeed.length === 0) {
              // Skip overwriting local store if a concurrent local mutation completed while reading remotely
              if ((localWriteEpochs.get(entityKey) || 0) === writeEpochBeforeRead) {
                if (activeCompany && activeCompany !== 'all') {
                  const fullLocal = getLocalStore<T>(entityKey, []);
                  const mergedIds = new Set(merged.map((m) => String(m.id)));
                  const otherCompanies = fullLocal.filter((item: any) => {
                    if (mergedIds.has(String(item?.id))) return false;
                    const recComp = item?.company_id || item?.companyId;
                    return recComp && recComp !== activeCompany && recComp !== 'all';
                  });
                  const combinedAll = [...merged, ...otherCompanies];
                  saveLocalStore(entityKey, combinedAll);
                  syncEmployeeMirrorStore(entityKey, combinedAll);
                } else {
                  saveLocalStore(entityKey, merged);
                  syncEmployeeMirrorStore(entityKey, merged);
                }
              }
              return filterErpRecordsForEmployeeScope(entityKey, merged, sessionUser);
            }
          }
        } catch (e) {
          console.warn(`Supabase connection notice for ${entityKey}:`, e);
        }
      }
    }

    let localData = getLocalStore<T>(entityKey, []);
    if (localData.length === 0 && (entityKey === 'hr_employees' || entityKey === 'employees')) {
      const mirrorKey = entityKey === 'hr_employees' ? 'employees' : 'hr_employees';
      const mirrorData = getLocalStore<T>(mirrorKey, []);
      if (mirrorData.length > 0) {
        localData = mirrorData;
        saveLocalStore(entityKey, mirrorData);
      }
    } else if (localData.length === 0 && (entityKey === 'hr_custodies' || entityKey === 'custodies')) {
      const mirrorKey = entityKey === 'hr_custodies' ? 'custodies' : 'hr_custodies';
      const mirrorData = getLocalStore<T>(mirrorKey, []);
      if (mirrorData.length > 0) {
        localData = mirrorData;
        saveLocalStore(entityKey, mirrorData);
      }
    }
    if (localData.length === 0) {
      localData = getLocalStore<T>(entityKey, initialSeed);
    }
    if (activeCompany && normalizeStoreCompanyScope(activeCompany) !== 'ALL') {
      const companyFiltered = localData.filter((item: any) =>
        recordMatchesCompanyScope(item, activeCompany, supabaseTable)
      );
      return filterErpRecordsForEmployeeScope(entityKey, companyFiltered, sessionUser);
    }
    return filterErpRecordsForEmployeeScope(entityKey, localData, sessionUser);
  },

  /**
   * Save a newly created record permanently with mandatory company_id scope
   */
  async addRecord<T extends { id: string | number }>(
    entityKey: string,
    newRecord: T,
    initialSeed: T[] = []
  ): Promise<T[]> {
    const activeCompany =
      (typeof window !== 'undefined'
        ? decryptStoragePayload(localStorage.getItem('alsulaim_active_company'))
        : null) || 'SAF';
    const recAny = newRecord as Record<string, any>;
    const scopedRecord: T =
      recAny.company_id || recAny.companyId || entityKey === 'test_entities'
        ? newRecord
        : ({
            ...newRecord,
            company_id: activeCompany === 'all' ? 'SAF' : activeCompany,
          } as T);

    const supabaseTable = resolveSupabaseTableName(entityKey);
    clearDeletedRecordId(supabaseTable, scopedRecord.id);
    clearPendingDeleteId(supabaseTable, scopedRecord.id);

    // 1. Local Storage Persistence
    invalidateRemoteTableCache(entityKey);
    const current = getLocalStore<T>(entityKey, initialSeed);
    let effectiveRecord: T = scopedRecord;
    let updated: T[];

    if (supabaseTable === 'system_users') {
      const incomingEmail = normalizeUniqueLookupKey((scopedRecord as any)?.email);
      const incomingUsername = normalizeUniqueLookupKey((scopedRecord as any)?.username);
      const existingMatch = current.find((item: any) => {
        if (String(item?.id) === String(scopedRecord.id)) return true;
        const em = normalizeUniqueLookupKey(item?.email);
        const un = normalizeUniqueLookupKey(item?.username);
        return (
          Boolean(incomingEmail && em && em === incomingEmail) ||
          Boolean(incomingUsername && un && un === incomingUsername)
        );
      });

      if (existingMatch && String(existingMatch.id) !== String(scopedRecord.id)) {
        clearPendingSyncId(supabaseTable, scopedRecord.id);
        effectiveRecord = {
          ...existingMatch,
          ...scopedRecord,
          id: existingMatch.id,
        } as T;
      }

      const rawUpdated = [
        effectiveRecord,
        ...current.filter((item: any) => {
          if (String(item?.id) === String(effectiveRecord.id)) return false;
          const em = normalizeUniqueLookupKey(item?.email);
          const un = normalizeUniqueLookupKey(item?.username);
          if (incomingEmail && em && em === incomingEmail) return false;
          if (incomingUsername && un && un === incomingUsername) return false;
          return true;
        }),
      ];
      updated = dedupeSystemUserPayloads(
        rawUpdated as unknown as Array<Record<string, any>>
      ).deduped as unknown as T[];
    } else {
      updated = [effectiveRecord, ...current.filter((item) => item.id !== effectiveRecord.id)];
    }

    saveLocalStore(entityKey, updated);
    syncEmployeeMirrorStore(entityKey, updated);

    // 1. Trigger Automated Double-Entry Accounting Entry where relevant BEFORE cloud upsert
    // so locked-period errors roll back cleanly without leaving orphaned cloud/derived records.
    const accountingRes = this.triggerAccountingIntegration(entityKey, effectiveRecord);
    if (!accountingRes.ok && accountingRes.error) {
      saveLocalStore(entityKey, current);
      syncEmployeeMirrorStore(entityKey, current);
      throw new Error(accountingRes.error);
    }

    // 2. Supabase Sync (if active)
    const isTestOrDemo = import.meta.env.MODE === 'test' || getDataMode() === 'demo_preview';
    if (!isDummySupabase && !isTestOrDemo && !SERVICE_ROLE_WRITE_ONLY_TABLES.has(supabaseTable)) {
      if (
        canSyncEntityWithCloud(entityKey, supabaseTable, 'insert') &&
        !isRemoteTableTemporarilyUnavailable(supabaseTable)
      ) {
        try {
          const { error } = await executeResilientUpsert(supabaseTable, [
            effectiveRecord as unknown as Record<string, any>,
          ]);
          if (error) {
            if (isMissingTableError(error)) {
              markRemoteTableMissing(supabaseTable);
            }
            if (supabaseTable === 'system_users' && isPermanentPostgrestRejection(error)) {
              clearPendingSyncId(supabaseTable, effectiveRecord.id);
            } else {
              markPendingSyncId(supabaseTable, effectiveRecord.id);
            }
          } else {
            clearPendingSyncId(supabaseTable, effectiveRecord.id);
            if (supabaseTable === 'system_users') {
              updated = getLocalStore<T>(entityKey, updated);
            }
          }
        } catch (e) {
          markPendingSyncId(supabaseTable, effectiveRecord.id);
          console.warn(`Could not sync new record for ${entityKey} to Supabase`, e);
        }
      } else {
        markPendingSyncId(supabaseTable, effectiveRecord.id);
      }
    }

    return updated;
  },

  /**
   * Alias for addRecord to save a single record
   */
  async saveRecord<T extends { id: string | number }>(
    entityKey: string,
    newRecord: T,
    initialSeed: T[] = []
  ): Promise<T[]> {
    return this.addRecord<T>(entityKey, newRecord, initialSeed);
  },

  /**
   * Alias for addRecord (auto-generates id if omitted) so modules calling createRecord work seamlessly
   */
  async createRecord<T extends { id?: string | number }>(
    entityKey: string,
    newRecord: T,
    initialSeed: Array<T & { id: string | number }> = []
  ): Promise<Array<T & { id: string | number }>> {
    const recordWithId = {
      ...newRecord,
      id: newRecord.id ?? `${entityKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    } as T & { id: string | number };
    return this.addRecord(entityKey, recordWithId, initialSeed);
  },

  /**
   * Update an existing record permanently
   */
  async updateRecord<T extends { id: string | number } = ({ id: string | number } & Record<string, any>)>(
    entityKey: string,
    id: string | number,
    patch: Partial<NoInfer<T>>,
    initialSeed: T[] = []
  ): Promise<T[]> {
    invalidateRemoteTableCache(entityKey);
    const current = getLocalStore<T>(entityKey, initialSeed);
    let fullMergedRecord: Record<string, any> | undefined;
    const updated = current.map((item) => {
      if (String(item.id) === String(id)) {
        const mergedItem = { ...item, ...patch };
        fullMergedRecord = mergedItem as unknown as Record<string, any>;
        return mergedItem;
      }
      return item;
    });
    saveLocalStore(entityKey, updated);
    syncEmployeeMirrorStore(entityKey, updated);

    const isTestOrDemo = import.meta.env.MODE === 'test' || getDataMode() === 'demo_preview';
    const supabaseTable = resolveSupabaseTableName(entityKey);
    clearDeletedRecordId(supabaseTable, id);
    clearPendingDeleteId(supabaseTable, id);
    if (!isDummySupabase && !isTestOrDemo && !SERVICE_ROLE_WRITE_ONLY_TABLES.has(supabaseTable)) {
      if (
        canSyncEntityWithCloud(entityKey, supabaseTable, 'write') &&
        !isRemoteTableTemporarilyUnavailable(supabaseTable)
      ) {
        try {
          const { error } = await executeResilientUpdate(
            supabaseTable,
            id,
            patch as Record<string, any>,
            fullMergedRecord
          );
          if (error) {
            if (isMissingTableError(error)) {
              markRemoteTableMissing(supabaseTable);
            }
            markPendingSyncId(supabaseTable, id);
          } else {
            clearPendingSyncId(supabaseTable, id);
          }
        } catch (e) {
          markPendingSyncId(supabaseTable, id);
          console.warn(`Could not sync update for ${entityKey} to Supabase`, e);
        }
      } else {
        markPendingSyncId(supabaseTable, id);
      }
    }

    return updated;
  },

  /**
   * Delete a record permanently
   */
  async deleteRecord<T extends { id: string | number }>(
    entityKey: string,
    id: string | number,
    initialSeed: T[] = []
  ): Promise<T[]> {
    invalidateRemoteTableCache(entityKey);
    const current = getLocalStore<T>(entityKey, initialSeed);
    const updated = current.filter((item) => String(item.id) !== String(id));
    saveLocalStore(entityKey, updated);
    syncEmployeeMirrorStore(entityKey, updated);

    const isTestOrDemo = import.meta.env.MODE === 'test' || getDataMode() === 'demo_preview';
    const supabaseTable = resolveSupabaseTableName(entityKey);
    clearPendingSyncId(supabaseTable, id);
    markDeletedRecordId(supabaseTable, id);
    if (
      !isDummySupabase &&
      !isTestOrDemo &&
      !SERVICE_ROLE_WRITE_ONLY_TABLES.has(supabaseTable)
    ) {
      markPendingDeleteId(supabaseTable, id);
      if (
        canSyncEntityWithCloud(entityKey, supabaseTable, 'write') &&
        !isRemoteTableTemporarilyUnavailable(supabaseTable)
      ) {
        try {
          const { error } = await supabase.from(supabaseTable).delete().eq('id', id);
          if (!error) {
            clearPendingDeleteId(supabaseTable, id);
          } else {
            if (isMissingTableError(error)) {
              markRemoteTableMissing(supabaseTable);
            }
            if (isPermanentPostgrestRejection(error)) {
              clearPendingDeleteId(supabaseTable, id);
            }
          }
        } catch (e) {
          console.warn(`Could not sync delete for ${entityKey} to Supabase`, e);
        }
      }
    }

    return updated;
  },

  /**
   * Save or overwrite a list of records permanently and sync with Supabase
   */
  async saveRecords<T extends { id: string | number }>(
    entityKey: string,
    data: T[]
  ): Promise<T[]> {
    const activeCompany =
      (typeof window !== 'undefined'
        ? decryptStoragePayload(localStorage.getItem('alsulaim_active_company'))
        : null) || 'SAF';
    const supabaseTable = resolveSupabaseTableName(entityKey);
    const scopedData: T[] = (Array.isArray(data) ? data : []).map((rec) => {
      const recAny = rec as Record<string, any>;
      if (
        recAny.company_id ||
        recAny.companyId ||
        entityKey === 'test_entities' ||
        UUID_SCOPED_TABLES.has(supabaseTable) ||
        NO_COMPANY_ID_TABLES.has(supabaseTable)
      ) {
        return rec;
      }
      return {
        ...rec,
        company_id: activeCompany === 'all' ? 'SAF' : activeCompany,
      } as T;
    });

    invalidateRemoteTableCache(entityKey);
    for (const rec of scopedData) {
      clearDeletedRecordId(supabaseTable, rec.id);
      clearPendingDeleteId(supabaseTable, rec.id);
    }
    saveLocalStore(entityKey, scopedData);
    syncEmployeeMirrorStore(entityKey, scopedData);

    const isTestOrDemo = import.meta.env.MODE === 'test' || getDataMode() === 'demo_preview';
    if (
      !isDummySupabase &&
      !isTestOrDemo &&
      scopedData.length > 0 &&
      !SERVICE_ROLE_WRITE_ONLY_TABLES.has(supabaseTable)
    ) {
      if (
        canSyncEntityWithCloud(entityKey, supabaseTable, 'write') &&
        !isRemoteTableTemporarilyUnavailable(supabaseTable)
      ) {
        try {
          const { error } = await executeResilientUpsert(
            supabaseTable,
            scopedData as unknown as Array<Record<string, any>>
          );
          if (error) {
            if (isMissingTableError(error)) markRemoteTableMissing(supabaseTable);
            scopedData.forEach((r) => markPendingSyncId(supabaseTable, r.id));
          } else {
            scopedData.forEach((r) => clearPendingSyncId(supabaseTable, r.id));
          }
        } catch (e) {
          scopedData.forEach((r) => markPendingSyncId(supabaseTable, r.id));
          console.warn(`Could not sync saveRecords for ${entityKey} to Supabase`, e);
        }
      } else {
        scopedData.forEach((r) => markPendingSyncId(supabaseTable, r.id));
      }
    }

    return scopedData;
  },

  /**
   * Bulk merge-upsert for large external imports (e.g. Musaned Tawtheeq RPA snapshots).
   * - Merges incoming rows into the existing local store by `id` in ONE pass (no O(n^2) rewrites).
   * - Pushes to Supabase in chunks so tens of thousands of rows never hit a single oversized request.
   * - Does NOT trigger accounting postings (imported government records are not financial events).
   */
  async bulkUpsertRecords<T extends { id: string | number }>(
    entityKey: string,
    incoming: T[],
    options: { chunkSize?: number } = {}
  ): Promise<{ total: number; inserted: number; updated: number; cloudSynced: number; cloudPending: number }> {
    const rows = (Array.isArray(incoming) ? incoming : []).filter(
      (r) => r && r.id !== undefined && r.id !== null && String(r.id).trim() !== ''
    );
    const result = { total: rows.length, inserted: 0, updated: 0, cloudSynced: 0, cloudPending: 0 };
    if (rows.length === 0) return result;

    const activeCompany =
      (typeof window !== 'undefined'
        ? decryptStoragePayload(localStorage.getItem('alsulaim_active_company'))
        : null) || 'SAF';
    const supabaseTable = resolveSupabaseTableName(entityKey);

    const current = getLocalStore<T>(entityKey, []);
    const byId = new Map<string, T>();
    for (const r of current) byId.set(String(r.id), r);

    const changed: T[] = [];
    for (const rec of rows) {
      const recAny = rec as Record<string, any>;
      const scoped = (
        recAny.company_id || recAny.companyId || NO_COMPANY_ID_TABLES.has(supabaseTable)
          ? rec
          : { ...rec, company_id: activeCompany === 'all' ? 'SAF' : activeCompany }
      ) as T;
      const key = String(scoped.id);
      const prev = byId.get(key);
      if (prev) {
        // Keep previous non-empty values when the new snapshot omits them
        const merged: Record<string, any> = { ...(prev as Record<string, any>) };
        for (const [k, v] of Object.entries(scoped as Record<string, any>)) {
          if (v === undefined || v === null || v === '') continue;
          merged[k] = v;
        }
        byId.set(key, merged as T);
        changed.push(merged as T);
        result.updated += 1;
      } else {
        byId.set(key, scoped);
        changed.push(scoped);
        result.inserted += 1;
      }
      clearDeletedRecordId(supabaseTable, scoped.id);
      clearPendingDeleteId(supabaseTable, scoped.id);
    }

    invalidateRemoteTableCache(entityKey);
    const merged = Array.from(byId.values());
    saveLocalStore(entityKey, merged);
    syncEmployeeMirrorStore(entityKey, merged);

    const isTestOrDemo = import.meta.env.MODE === 'test' || getDataMode() === 'demo_preview';
    if (isDummySupabase || isTestOrDemo || SERVICE_ROLE_WRITE_ONLY_TABLES.has(supabaseTable)) {
      return result;
    }
    if (
      !canSyncEntityWithCloud(entityKey, supabaseTable, 'write') ||
      isRemoteTableTemporarilyUnavailable(supabaseTable)
    ) {
      changed.forEach((r) => markPendingSyncId(supabaseTable, r.id));
      result.cloudPending = changed.length;
      return result;
    }

    const chunkSize = Math.max(50, Math.min(1000, options.chunkSize || 500));
    for (let i = 0; i < changed.length; i += chunkSize) {
      const chunk = changed.slice(i, i + chunkSize);
      try {
        const { error } = await executeResilientUpsert(
          supabaseTable,
          chunk as unknown as Array<Record<string, any>>
        );
        if (error) {
          if (isMissingTableError(error)) markRemoteTableMissing(supabaseTable);
          chunk.forEach((r) => markPendingSyncId(supabaseTable, r.id));
          result.cloudPending += chunk.length;
        } else {
          chunk.forEach((r) => clearPendingSyncId(supabaseTable, r.id));
          result.cloudSynced += chunk.length;
        }
      } catch (e) {
        chunk.forEach((r) => markPendingSyncId(supabaseTable, r.id));
        result.cloudPending += chunk.length;
        console.warn(`bulkUpsertRecords chunk failed for ${entityKey}`, e);
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('erp-data-updated'));
    }
    return result;
  },

  /**
   * Trigger double-entry accounting posting & cross-module synchronization automatically.
   * Surfaces journalEngine validation/fiscal-period lock errors instead of silently creating orphaned records.
   */
  triggerAccountingIntegration(
    entityKey: string,
    record: any
  ): { ok: boolean; error: string | null; entry: any | null } {
    const surfaceAccountingError = (companyCode: string, errorMsg: string) => {
      try {
        const auditLog = getLocalStore<any>('activity_log', []);
        const errAudit = {
          id: nextStoreId('act-err'),
          user_name: 'نظام الرقابة المحاسبية الآلي',
          action: `رفض ترحيل قيد محاسبي (${entityKey})`,
          entity_name: entityKey,
          entity_id: String(record?.id || record?.contract_number || record?.invoice_number || ''),
          company_id: companyCode,
          details: errorMsg,
          timestamp: new Date().toISOString(),
        };
        saveLocalStore('activity_log', [errAudit, ...auditLog]);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('alsulaim_erp_accounting_error', {
              detail: {
                entityKey,
                recordId: record?.id,
                companyId: companyCode,
                error: errorMsg,
              },
            })
          );
        }
      } catch {
        // non-blocking telemetry
      }
      console.warn(`[AccountingIntegration] Blocked/Failed for ${entityKey}:`, errorMsg);
      return { ok: false, error: errorMsg, entry: null };
    };

    try {
      const now = new Date().toISOString();
      const todayDate = now.split('T')[0];

      // 1. Audit Log Auto-Recording (Real Authenticated Actor)
      let actorName = 'نظام العمليات الآلي';
      let actorBranch = record.branch || 'الفرع الرئيسي';
      try {
        const rawUser =
          typeof window !== 'undefined'
            ? decryptStoragePayload(localStorage.getItem('ALSULAIM_AUTH_USER'))
            : null;
        if (rawUser) {
          const parsed = JSON.parse(rawUser);
          if (parsed?.full_name) {
            actorName = `${parsed.full_name} (${parsed.role || 'مستخدم'})`;
          }
          if (parsed?.branch) {
            actorBranch = parsed.branch;
          }
        }
      } catch {
        // fallback to automated actor name
      }

      const auditLog = getLocalStore<any>('activity_log', []);
      const liveTel = getCachedDeviceTelemetry();
      const newAudit = {
        id: nextStoreId('act'),
        user_name: actorName,
        action: `إضافة / تحديث في ${entityKey}`,
        entity_name: entityKey,
        entity_id: String(record.id || record.contract_number || record.invoice_number || ''),
        company_id: record.company_id || record.companyId || 'SAF',
        timestamp: now,
        ip_address: liveTel.ipAddress,
        browser_info: liveTel.browserLabel,
        device_info: liveTel.compactDeviceBrowser,
        device: liveTel.compactDeviceBrowser,
        device_fingerprint: liveTel.deviceFingerprint,
        branch: actorBranch,
      };
      saveLocalStore('activity_log', [newAudit, ...auditLog]);

      // Skip auto-journal posting when caller explicitly marks record as already posted or opted out
      if (record?.skipAutoJournal === true || record?._autoJournalPosted === true) {
        return { ok: true, error: null, entry: null };
      }

      const findExistingDedupJournal = (
        compCode: string,
        refNo: string | undefined,
        family: string
      ) => {
        const cleanRef = String(refNo || '').trim();
        const targetFam = resolveTransactionDedupFamily(family);
        if (!cleanRef || !targetFam) return null;
        return (
          journalEngine
            .getJournalsByCompany(compCode as any)
            .find(
              (j) =>
                j.status !== 'REVERSED' &&
                j.entryType !== 'REVERSAL' &&
                String(j.sourceReference || '').trim() === cleanRef &&
                resolveTransactionDedupFamily(j.sourceModule) === targetFam
            ) || null
        );
      };

      // 2. Recruitment Contracts Cross-Module Sync
      if (entityKey === 'recruitment-contracts' || entityKey === 'contracts') {
        const contractAmount = Math.round(parseFloat(record.amount || record.total_cost || record.total_amount || 0) * 100) / 100;
        const subtotal = Math.round((contractAmount / 1.15) * 100) / 100;
        const vatAmount = Math.round((contractAmount - subtotal) * 100) / 100;
        const companyCode = record.company_id || 'SAF';
        const contractRef = String(record.contract_number || record.id || '').trim();

        let createdEntry: any = findExistingDedupJournal(companyCode, contractRef, 'CONTRACT');
        if (contractAmount > 0 && !createdEntry) {
          const jeRes = journalEngine.createJournalEntry(companyCode, {
            entryDate: record.contract_date || todayDate,
            entryType: 'AUTOMATIC',
            sourceModule: 'RECRUITMENT_CONTRACT',
            sourceReference: contractRef,
            description: `إثبات عقد استقدام مساند #${contractRef} - العميل: ${record.client_name}`,
            createdBy: 'النظام المحاسبي التلقائي',
            autoPost: true,
            branchName: record.branch || 'فرع الرياض',
            lines: [
              { accountCode: '110301', accountName: 'حساب أمانات مساند (SAF Escrow)', debit: contractAmount, credit: 0 },
              { accountCode: '410101', accountName: 'إيرادات عقود استقدام مساند', debit: 0, credit: subtotal },
              { accountCode: '210301', accountName: 'ضريبة القيمة المضافة المستحقة (15%)', debit: 0, credit: vatAmount },
            ],
          });
          if (jeRes.error || !jeRes.entry) {
            return surfaceAccountingError(companyCode, jeRes.error || 'تعذر ترحيل القيد المحاسبي للعقد');
          }
          createdEntry = jeRes.entry;

          // Auto Invoice Generation (ZATCA compliant)
          const invoices = getLocalStore<any>('invoices', []);
          if (!invoices.some((inv: any) => inv.contract_number === contractRef && inv.company_id === companyCode)) {
            const newInvoice = {
              id: nextStoreId('inv'),
              company_id: companyCode,
              invoice_number: `INV-2026-${String(invoices.length + 1).padStart(4, '0')}`,
              contract_number: contractRef,
              client_name: record.client_name,
              client_phone: record.client_phone || '',
              invoice_date: record.contract_date || todayDate,
              subtotal,
              vat_amount: vatAmount,
              total: contractAmount,
              status: 'مدفوعة',
              payment_method: 'مدفوع عبر مساند (Escrow)',
              zatca_status: 'مفسوحة وموثقة (REPORTED)',
              created_at: now,
            };
            saveLocalStore('invoices', [newInvoice, ...invoices]);
          }
        }

        // Auto CV Status Update (Prevent double booking)
        if (record.worker_name || record.passport_number) {
          const cvs = getLocalStore<any>('cvs', []);
          const updatedCVs = cvs.map(cv => {
            if (
              (record.passport_number && cv.passport_number === record.passport_number) ||
              (record.worker_name && cv.maid_name === record.worker_name)
            ) {
              return { ...cv, status: 'محجوز / متعاقد', client_name: record.client_name };
            }
            return cv;
          });
          saveLocalStore('cvs', updatedCVs);
        }

        // Auto Client Balance & Activity Update
        if (record.client_name) {
          const clients = getLocalStore<any>('clients', []);
          const updatedClients = clients.map(c => {
            if (c.name === record.client_name || c.phone === record.client_phone) {
              return {
                ...c,
                last_activity: `عقد استقدام مساند ساري #${record.contract_number || record.id}`,
                client_activity: 'عقد استقدام نشط',
              };
            }
            return c;
          });
          saveLocalStore('clients', updatedClients);
        }
        return { ok: true, error: null, entry: createdEntry };
      }

      // 3. Rent Contracts Cross-Module Sync
      else if (entityKey === 'rent-contracts' || entityKey === 'rent_contracts') {
        const monthlyRate = Math.round(parseFloat(record.monthly_rate || record.total_amount || 0) * 100) / 100;
        const subtotal = Math.round((monthlyRate / 1.15) * 100) / 100;
        const vatAmount = Math.round((monthlyRate - subtotal) * 100) / 100;
        const companyCode = record.company_id || 'SAF';
        const rentRef = String(record.contract_number || record.id || '').trim();

        if (monthlyRate > 0) {
          const existingRentJe = findExistingDedupJournal(companyCode, rentRef, 'RENT_CONTRACT');
          if (existingRentJe) {
            return { ok: true, error: null, entry: existingRentJe };
          }
          const jeRes = journalEngine.createJournalEntry(companyCode, {
            entryDate: record.start_date || todayDate,
            entryType: 'AUTOMATIC',
            sourceModule: 'RENT_CONTRACT',
            sourceReference: rentRef,
            description: `إثبات عقد تأجير تشغيلي #${rentRef} - العميل: ${record.client_name}`,
            createdBy: 'النظام المحاسبي التلقائي',
            autoPost: true,
            branchName: record.branch || 'فرع الرياض',
            lines: [
              { accountCode: '110402', accountName: 'ذمم عملاء قطاع الأعمال والتأجير', debit: monthlyRate, credit: 0 },
              { accountCode: '410201', accountName: 'إيرادات خدمات التأجير والتشغيل', debit: 0, credit: subtotal },
              { accountCode: '210301', accountName: 'ضريبة القيمة المضافة (15%)', debit: 0, credit: vatAmount },
            ],
          });
          if (jeRes.error || !jeRes.entry) {
            return surfaceAccountingError(companyCode, jeRes.error || 'تعذر ترحيل قيد عقد التأجير');
          }

          // Auto Invoice for first installment
          const invoices = getLocalStore<any>('invoices', []);
          if (!invoices.some((inv: any) => inv.contract_number === rentRef && inv.company_id === companyCode)) {
            const newInvoice = {
              id: nextStoreId('inv'),
              company_id: companyCode,
              invoice_number: `INV-2026-${String(invoices.length + 1).padStart(4, '0')}`,
              contract_number: rentRef,
              client_name: record.client_name,
              client_phone: record.client_phone || '',
              invoice_date: record.start_date || todayDate,
              subtotal,
              vat_amount: vatAmount,
              total: monthlyRate,
              status: 'سارية',
              payment_method: 'تحويل بنكي / مدى',
              zatca_status: 'مفسوحة وموثقة (REPORTED)',
              created_at: now,
            };
            saveLocalStore('invoices', [newInvoice, ...invoices]);
          }
          return { ok: true, error: null, entry: jeRes.entry };
        }
        return { ok: true, error: null, entry: null };
      }

      // 4. Vouchers Cross-Module Sync
      else if (entityKey === 'vouchers' || entityKey === 'finance_vouchers') {
        const rawVoucherType = String(record.type || record.voucher_type || '').trim();
        const upperVoucherType = rawVoucherType.toUpperCase();
        const isReceipt =
          rawVoucherType === 'قبض' ||
          rawVoucherType === 'سند قبض' ||
          upperVoucherType === 'RECEIPT' ||
          upperVoucherType === 'RECEIPT_VOUCHER' ||
          rawVoucherType.includes('قبض');
        const amount = Math.round(parseFloat(record.amount || 0) * 100) / 100;
        const companyCode = record.company_id || 'SAF';
        const voucherRef = String(record.voucher_no || record.voucher_number || record.id || '').trim();

        if (amount > 0) {
          const existingVoucherJe = findExistingDedupJournal(
            companyCode,
            voucherRef,
            isReceipt ? 'RECEIPT' : 'PAYMENT'
          );
          if (existingVoucherJe) {
            return { ok: true, error: null, entry: existingVoucherJe };
          }

          const treasuryHint = String(record.treasury || record.payment_method || '');
          const isBankTreasury = /بنك|مصرف|راجحي|رياض|أهلي|تحويل|مدى|BANK|POS|TRANSFER/i.test(treasuryHint);
          const treasuryCode = isBankTreasury ? '110201' : '110101';
          const treasuryName = isBankTreasury
            ? 'مصرف الراجحي - الحساب التشغيلي الرئيسي'
            : 'الصندوق الرئيسي - الخزينة المركزية بالرياض';
          const customerArCode = record.receivable_account_code || record.customer_account_code || '110401';
          const expenseCode = record.account_code || record.expense_account_code || '530201';
          const partyLabel = record.payee_payer || record.payee || record.payer || '';

          const voucherLines = isReceipt
            ? [
                {
                  accountCode: treasuryCode,
                  accountName: treasuryName,
                  debit: amount,
                  credit: 0,
                },
                {
                  accountCode: customerArCode === '110201' ? '110401' : customerArCode,
                  accountName: 'ذمم العملاء التجارية والمدينون',
                  debit: 0,
                  credit: amount,
                },
              ]
            : [
                {
                  accountCode: expenseCode,
                  accountName: 'مصروفات تشغيلية وإدارية وعمومية',
                  debit: amount,
                  credit: 0,
                },
                {
                  accountCode: treasuryCode,
                  accountName: treasuryName,
                  debit: 0,
                  credit: amount,
                },
              ];

          const jeRes = journalEngine.createJournalEntry(companyCode, {
            entryDate: record.date || todayDate,
            entryType: 'AUTOMATIC',
            sourceModule: isReceipt ? 'RECEIPT_VOUCHER' : 'PAYMENT_VOUCHER',
            sourceReference: voucherRef,
            description: `${isReceipt ? 'سند قبض' : 'سند صرف'} #${voucherRef} - ${partyLabel}`,
            createdBy: 'النظام المحاسبي الآلي',
            autoPost: true,
            lines: voucherLines,
          });
          if (jeRes.error || !jeRes.entry) {
            return surfaceAccountingError(companyCode, jeRes.error || 'تعذر ترحيل قيد السند');
          }
          return { ok: true, error: null, entry: jeRes.entry };
        }
        return { ok: true, error: null, entry: null };
      }

      // 5. Sponsorship Transfers Cross-Module Sync
      else if (entityKey === 'sponsorship_transfers' || entityKey === 'sponsorship-transfers') {
        const transferFee = Math.round(parseFloat(record.transfer_fee || record.agreed_amount || 0) * 100) / 100;
        const companyCode = record.company_id || 'SAF';

        if (transferFee > 0) {
          const agentCredit = Math.round(transferFee * 0.8 * 100) / 100;
          const feeCredit = Math.round((transferFee - agentCredit) * 100) / 100;
          const jeRes = journalEngine.createJournalEntry(companyCode, {
            entryDate: record.request_date || todayDate,
            description: `تسوية نقل كفالة وتنازل - العاملة: ${record.worker_name} (من: ${record.current_sponsor} إلى: ${record.new_sponsor || 'طرف جديد'})`,
            createdBy: 'نظام تسوية نقل الخدمات',
            autoPost: true,
            branchName: record.branch || 'فرع الرياض',
            lines: [
              { accountCode: '110101', accountName: 'الصندوق / بنك الراجحي', debit: transferFee, credit: 0 },
              { accountCode: '210101', accountName: 'مستحقات الكفيل المتنازل', debit: 0, credit: agentCredit },
              { accountCode: '420101', accountName: 'إيرادات رسوم وساطة التنازل', debit: 0, credit: feeCredit },
            ],
          });
          if (jeRes.error || !jeRes.entry) {
            return surfaceAccountingError(companyCode, jeRes.error || 'تعذر ترحيل قيد نقل الكفالة');
          }
          return { ok: true, error: null, entry: jeRes.entry };
        }
        return { ok: true, error: null, entry: null };
      }

      // 6. Government Tenders & BOQ Awards (KAS Monafasat)
      else if (entityKey === 'kas_monafasat_master' || entityKey === 'tenders') {
        const bidVal = Math.round(parseFloat(record.bidValue || record.winningBidValue || record.bid_amount || 0) * 100) / 100;
        const notes = (record.notes || record.rejectionReason || '').toLowerCase();

        if (bidVal > 0 && (notes.includes('ترسية') || notes.includes('معتمد') || notes.includes('فائز'))) {
          const companyCode = record.company_id || 'KAS';
          const jeRes = journalEngine.createJournalEntry(companyCode, {
            entryDate: record.deadlineDate || todayDate,
            description: `إثبات ترسية منافسة حكومية #${record.tenderCode || record.referenceNumber} - ${record.title || record.name} (${record.entity || 'الجهة الحكومية'})`,
            createdBy: 'نظام منافسات كاس التلقائي',
            autoPost: true,
            branchName: record.city || 'الرياض',
            lines: [
              { accountCode: '110402', accountName: 'مشاريع ومنافسات حكومية تحت التنفيذ', debit: bidVal, credit: 0 },
              { accountCode: '410201', accountName: 'إيرادات المناقصات والتوريدات الحكومية', debit: 0, credit: bidVal },
            ],
          });
          if (jeRes.error || !jeRes.entry) {
            return surfaceAccountingError(companyCode, jeRes.error || 'تعذر ترحيل قيد ترسية المنافسة');
          }
          return { ok: true, error: null, entry: jeRes.entry };
        }
        return { ok: true, error: null, entry: null };
      }

      // 7. Payroll & WPS Monthly Salary Release
      else if (entityKey === 'payrolls' || entityKey === 'payroll') {
        const netSal = Math.round(parseFloat(record.net_salary || record.netPayable || record.total_salary || 0) * 100) / 100;
        const deductions = Math.round(parseFloat(record.deductions || 0) * 100) / 100;
        const totalGross = Math.round((netSal + deductions) * 100) / 100;
        const companyCode = record.company_id || 'SAF';

        if (netSal > 0) {
          const payrollLines = [
            { accountCode: '530101', accountName: 'مصروف رواتب وأجور الموظفين', debit: totalGross, credit: 0 },
            ...(deductions > 0
              ? [{ accountCode: '210201', accountName: 'استقطاعات وتأمينات مستحقة', debit: 0, credit: deductions }]
              : []),
            { accountCode: '110201', accountName: 'بنك الراجحي - الحساب التشغيلي', debit: 0, credit: netSal },
          ];
          const jeRes = journalEngine.createJournalEntry(companyCode, {
            entryDate: record.payment_date || todayDate,
            description: `مسير الرواتب المعتمد لحماية الأجور (WPS) - شهر: ${record.month || todayDate.slice(0, 7)} - موظف: ${record.employee_name || record.name}`,
            createdBy: 'نظام حماية الأجور WPS',
            autoPost: true,
            branchName: record.branch || 'الفرع الرئيسي',
            lines: payrollLines,
          });
          if (jeRes.error || !jeRes.entry) {
            return surfaceAccountingError(companyCode, jeRes.error || 'تعذر ترحيل قيد مسير الرواتب');
          }
          return { ok: true, error: null, entry: jeRes.entry };
        }
        return { ok: true, error: null, entry: null };
      }

      // 8. Invoices & ZATCA Tax Invoices -> Canonical journalEngine + erpIndexedStorage sync
      else if (entityKey === 'invoices' || entityKey === 'zatca_invoices') {
        const companyCode = record.company_id || 'SAF';
        const rawSub = Math.abs(parseFloat(record.subtotal || record.amount || 0));
        const rawVat = Math.abs(parseFloat(record.vat_amount ?? record.tax ?? rawSub * 0.15));
        const totalAmount = Math.round(
          Math.abs(parseFloat(record.total_amount || record.total || rawSub + rawVat)) * 100
        ) / 100;
        const vatAmount = Math.round(rawVat * 100) / 100;
        const subtotal = Math.round((totalAmount - vatAmount) * 100) / 100;
        const invNo = String(record.invoice_number || `INV-${Date.now().toString().slice(-5)}`).trim();
        const clientName = record.client_name || record.vendor_name || 'عميل / مورد';
        const issueDate = record.issue_date || record.invoice_date || todayDate;
        const invType = String(record.invoice_type || record.invoiceType || 'STANDARD').trim().toUpperCase();
        const isCreditNote =
          invType === 'CREDIT_NOTE' || invType === '381' || invType.includes('إشعار دائن');

        if (totalAmount > 0) {
          const existingInvJe = findExistingDedupJournal(
            companyCode,
            invNo,
            isCreditNote ? 'CREDIT_NOTE' : 'INVOICE'
          );
          if (existingInvJe) {
            return { ok: true, error: null, entry: existingInvJe };
          }

          const statusHint = String(record.status || record.payment_status || '').trim();
          const methodHint = String(record.payment_method || '').trim();
          const isExplicitlyPaid = /مدفوع|مسدد|PAID/i.test(statusHint);
          const isB2BReceivable =
            record.receivable_account_code === '110402' ||
            record.customer_type === 'B2B';

          let counterpartyAccountCode = record.receivable_account_code || (isB2BReceivable ? '110402' : '110401');
          let counterpartyAccountName =
            counterpartyAccountCode === '110402'
              ? 'ذمم عملاء قطاع الأعمال وعقود التأجير والتشغيل (B2B)'
              : 'ذمم العملاء التجارية والمدينون';

          if (!isCreditNote && isExplicitlyPaid && !record.receivable_account_code) {
            if (/مساند|ESCROW/i.test(methodHint)) {
              counterpartyAccountCode = '110301';
              counterpartyAccountName = 'مستحقات عقود مساند المعلقة تحت التحصيل';
            } else if (/نقد|صندوق|CASH/i.test(methodHint)) {
              counterpartyAccountCode = '110101';
              counterpartyAccountName = 'الصندوق الرئيسي - الخزينة المركزية بالرياض';
            } else {
              counterpartyAccountCode = '110201';
              counterpartyAccountName = 'مصرف الراجحي - الحساب التشغيلي الرئيسي';
            }
          }

          const invLines = isCreditNote
            ? [
                {
                  accountCode: '410101',
                  accountName: 'عكس إيرادات المبيعات والعقود (إشعار دائن)',
                  description: `عكس صافي فاتورة — إشعار دائن ${invNo}`,
                  debit: subtotal,
                  credit: 0,
                  costCenterCode: 'CC-FIN-01',
                },
                ...(vatAmount > 0
                  ? [
                      {
                        accountCode: '210301',
                        accountName: 'تخفيض ضريبة القيمة المضافة للمخرجات ZATCA (15%)',
                        description: `عكس ضريبة مخرجات — إشعار دائن ${invNo}`,
                        debit: vatAmount,
                        credit: 0,
                        costCenterCode: 'CC-FIN-01',
                      },
                    ]
                  : []),
                {
                  accountCode: counterpartyAccountCode,
                  accountName: counterpartyAccountName,
                  description: `تخفيض ذمة العميل ${clientName} — إشعار دائن ${invNo}`,
                  debit: 0,
                  credit: totalAmount,
                  costCenterCode: 'CC-FIN-01',
                },
              ]
            : [
                {
                  accountCode: counterpartyAccountCode,
                  accountName: counterpartyAccountName,
                  description: clientName,
                  debit: totalAmount,
                  credit: 0,
                  costCenterCode: 'CC-FIN-01',
                },
                {
                  accountCode: '410101',
                  accountName: 'إيرادات المبيعات والعقود',
                  description: `صافي فاتورة ${invNo}`,
                  debit: 0,
                  credit: subtotal,
                  costCenterCode: 'CC-FIN-01',
                },
                ...(vatAmount > 0
                  ? [
                      {
                        accountCode: '210301',
                        accountName: 'ضريبة القيمة المضافة للمخرجات وصافي الإقرار الضريبي (VAT 15%)',
                        description: `ضريبة فاتورة ${invNo}`,
                        debit: 0,
                        credit: vatAmount,
                        costCenterCode: 'CC-FIN-01',
                      },
                    ]
                  : []),
              ];

          const jeRes = journalEngine.createJournalEntry(companyCode, {
            entryDate: issueDate,
            entryType: 'AUTOMATIC',
            sourceModule: isCreditNote
              ? 'ZATCA_CREDIT_NOTE'
              : entityKey === 'invoices'
              ? 'INVOICE'
              : 'ZATCA_INVOICE',
            sourceReference: invNo,
            description: isCreditNote
              ? `قيد إشعار دائن ضريبي #${invNo} - ${clientName}`
              : `قيد فاتورة ضريبية #${invNo} - ${clientName} (${record.file_format || 'ZATCA'})`,
            branchName: record.branch || 'الفرع الرئيسي - الرياض',
            costCenterCode: 'CC-FIN-01',
            createdBy: 'النظام المحاسبي التلقائي',
            autoPost: true,
            lines: invLines,
          });
          if (jeRes.error || !jeRes.entry) {
            return surfaceAccountingError(companyCode, jeRes.error || 'تعذر ترحيل قيد الفاتورة الضريبية');
          }

          // Ensure synced in zatca_invoices if added via 'invoices' only after GL succeeds
          if (entityKey === 'invoices') {
            const zList = getLocalStore<any>('zatca_invoices', []);
            if (!zList.some((z: any) => z.invoice_number === invNo && z.company_id === companyCode)) {
              const zRec = {
                id: record.id || nextStoreId('z-imp'),
                company_id: companyCode,
                invoice_number: invNo,
                invoice_type: record.invoice_type || 'STANDARD',
                issue_date: issueDate,
                client_name: clientName,
                client_vat_number: record.client_vat_number || '',
                subtotal,
                vat_amount: vatAmount,
                total_amount: totalAmount,
                zatca_status: 'CLEARED',
                contract_ref: record.contract_ref || record.description || 'استخلاص مستند آلي',
                attachment_url: record.attachment_url || '',
                attachment_name: record.attachment_name || '',
                file_format: record.file_format || '',
                created_at: now,
              };
              saveLocalStore('zatca_invoices', [zRec, ...zList]);
            }
          }
          return { ok: true, error: null, entry: jeRes.entry };
        }
        return { ok: true, error: null, entry: null };
      }

      // 9. External Accounting System Journal Entries -> Canonical journalEngine + erpIndexedStorage sync
      else if (entityKey === 'journal_entries') {
        const companyCode = record.company_id || 'SAF';
        const debitVal = parseFloat(record.debit || record.amount || 0);
        const creditVal = parseFloat(record.credit || debitVal || 0);
        const totalVal = Math.round(Math.max(debitVal, creditVal, 0) * 100) / 100;
        if (totalVal > 0) {
          const jeRes = journalEngine.createJournalEntry(companyCode, {
            entryDate: record.entry_date || todayDate,
            entryType: 'AUTOMATIC',
            sourceModule: 'EXTERNAL_IMPORT',
            sourceReference: record.reference || `JV-EXT-${Date.now().toString().slice(-4)}`,
            description: record.description || 'قيد مستورد من نظام محاسبي خارجي',
            branchName: record.cost_center || 'الفرع الرئيسي',
            costCenterCode: record.cost_center || 'CC-01',
            createdBy: 'مستورد القيود المحاسبية',
            autoPost: true,
            lines: [
              {
                accountCode: record.account_code || '110201',
                accountName: record.account_name || 'حساب مستورد (مدين)',
                description: record.description || '',
                debit: totalVal,
                credit: 0,
                costCenterCode: record.cost_center || 'CC-01',
              },
              {
                accountCode: '410101',
                accountName: 'الحساب المقابل (تسوية نظام خارجي)',
                description: record.reference || '',
                debit: 0,
                credit: totalVal,
                costCenterCode: record.cost_center || 'CC-01',
              },
            ],
          });
          if (jeRes.error || !jeRes.entry) {
            return surfaceAccountingError(companyCode, jeRes.error || 'تعذر ترحيل القيد المستورد');
          }
          return { ok: true, error: null, entry: jeRes.entry };
        }
        return { ok: true, error: null, entry: null };
      }

      // 10. Financial Requests / Supplier Invoices -> Isolated Per-Company KAS Finance ERP Voucher & Journal
      else if (entityKey === 'financial_requests') {
        const companyCode = record.company_id || 'SAF';
        const amountVal = parseFloat(record.amount || 0);
        const smaccVouchers = getLocalStore<any>('finance_vouchers', []);
        const newVou = {
          id: nextStoreId('vou-req'),
          company_id: companyCode,
          voucher_no: record.request_no || `PV-${Date.now().toString().slice(-4)}`,
          date: record.request_date || todayDate,
          type: 'صرف',
          account_code: '530201',
          amount: amountVal,
          payee: record.requester_name || 'مورد / مستفيد',
          treasury: 'بنك الراجحي الرئيسي',
          cost_center: record.category || 'المركز الرئيسي',
          notes: record.notes || 'مستخلص آلياً من مستند مصروفات/مشتريات',
          status: 'معتمد',
          attachment_url: record.attachment_url || '',
          attachment_name: record.attachment_name || '',
          created_at: now,
        };
        saveLocalStore('finance_vouchers', [newVou, ...smaccVouchers]);
      }
      return { ok: true, error: null, entry: null };
    } catch (e: any) {
      console.warn('Cross-module business trigger notice:', e);
      return { ok: false, error: e?.message || 'خطأ في التكامل المحاسبي', entry: null };
    }
  }
};

// Automatically flush offline/pending sync queue whenever a Supabase JWT session activates or network reconnects
if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
  const handleCloudReconnect = () => {
    missingRemoteTablesUntil.clear();
    recentRemoteReads.clear();
    void realErpDataStore.flushPendingSyncQueue().finally(() => {
      window.dispatchEvent(new Event('erp-data-updated'));
    });
  };
  window.addEventListener('kas-supabase-session-ready', handleCloudReconnect);
  window.addEventListener('online', handleCloudReconnect);
  setTimeout(() => {
    if (hasActiveSupabaseAuthSession()) {
      void realErpDataStore.flushPendingSyncQueue();
    }
  }, 1200);
}

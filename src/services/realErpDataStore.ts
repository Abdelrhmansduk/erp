/**
 * Unified Real ERP Persistent Data Engine
 * Real Data Persistence Service for Khalid Al-Sulaim Commercial Group ERP
 *
 * Automatically syncs with Supabase when credentials exist,
 * and maintains full offline/local storage persistence with initial seeds.
 *
 * Ensures all additions, modifications, and deletions survive page reloads and browser restarts.
 */
import { supabase, isDummySupabase, isSupabaseCircuitOpen } from './supabaseClient';
import { journalEngine } from './accounting/journalEngine';
import { decryptStoragePayload, encryptStoragePayload } from '../utils/securitySanitizers';
import { erpIndexedStorage } from './storage/erpIndexedStorage';

const STORAGE_PREFIX = 'ALSULAIM_ERP_DB_V1_';
const DATA_MODE_KEY = 'ALSULAIM_ERP_DATA_MODE';
const EXPLICIT_PURGE_KEY = 'ALSULAIM_ERP_EXPLICIT_PURGE';
const REMOTE_READ_CACHE_TTL_MS = 5_000;

const inFlightRemoteReads = new Map<string, Promise<any[] | null>>();
const recentRemoteReads = new Map<string, { ts: number; rows: any[] | null }>();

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

function getLocalStore<T>(key: string, initialSeed: T[] = []): T[] {
  try {
    const isExplicitlyPurged = localStorage.getItem(EXPLICIT_PURGE_KEY) === 'true';
    const raw = decryptStoragePayload(localStorage.getItem(STORAGE_PREFIX + key));
    if (!raw) {
      const defaultData = isExplicitlyPurged ? [] : initialSeed;
      if (defaultData.length > 0 || isExplicitlyPurged) {
        localStorage.setItem(
          STORAGE_PREFIX + key,
          encryptStoragePayload(JSON.stringify(defaultData))
        );
      }
      return defaultData;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 0 && initialSeed.length > 0 && !isExplicitlyPurged) {
      localStorage.setItem(
        STORAGE_PREFIX + key,
        encryptStoragePayload(JSON.stringify(initialSeed))
      );
      return initialSeed;
    }
    return Array.isArray(parsed) ? parsed : initialSeed;
  } catch (e) {
    return initialSeed;
  }
}

function saveLocalStore<T>(key: string, data: T[]): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, encryptStoragePayload(JSON.stringify(data)));
  } catch (e) {
    // Gracefully handle storage quota or privacy mode limits
  }
}

function resolveSupabaseTableName(entityKey: string): string {
  const aliasMap: Record<string, string> = {
    'hr_employees': 'employees',
    'recruitment-contracts': 'contracts',
    'rent-contracts': 'rent_contracts',
    'sponsorship-transfers': 'sponsorship_transfers',
    'activity_log': 'activity_logs',
    'marketing-campaigns': 'crm_marketing_campaigns',
    'crm-leads': 'crm_leads',
    'content-calendar': 'crm_content_calendar',
    'promo-referrals': 'crm_promo_referrals',
    'csat-surveys': 'crm_csat_surveys',
  };
  return aliasMap[entityKey] || entityKey;
}

const SUPABASE_HR_COLUMN_ALLOWLISTS: Record<string, Set<string>> = {
  employees: new Set([
    'id', 'company_id', 'employee_code', 'name', 'national_id', 'job_title', 'department',
    'branch', 'hire_date', 'salary', 'status', 'created_at', 'nationality', 'is_saudi',
    'bank_code', 'iban', 'basic_salary', 'housing_allowance', 'transport_allowance',
    'other_allowances', 'gosi_number', 'qiwa_contract_id', 'contract_type', 'iqama_expiry_date',
    'passport_number', 'passport_expiry_date', 'contract_end_date', 'medical_insurance_expiry',
    'leave_balance', 'grade', 'system_role', 'signature_status', 'compliance_hash', 'manager_id',
    'pay_group', 'shift_id', 'cost_center_allocations', 'annual_ticket_allowance',
    'medical_insurance_annual_cost', 'prior_sick_days_used_ytd', 'religion', 'passport_expiry',
    'qiwa_contract_expiry', 'probation_days', 'is_disabled_saudi',
    'is_student_or_flexible_saudi', 'name_en', 'marital_status', 'gender', 'qualification',
    'birth_date', 'national_address', 'emergency_contact_name', 'emergency_contact_phone',
    'qiwa_contract_no', 'medical_insurance_provider', 'default_shift_id', 'contract_family_status',
  ]),
  hr_leave_requests: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'vacation_type', 'pay_rate_percent',
    'balance_before', 'from_date', 'to_date', 'days_count', 'balance_after',
    'replacement_employee', 'notes', 'approved_by', 'status', 'created_at',
  ]),
  hr_advances: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'payment_method', 'amount',
    'paid_amount', 'remaining_amount', 'installments_count', 'monthly_installment', 'date',
    'reason', 'approved_by', 'status', 'created_at', 'advance_type', 'deferred_months',
  ]),
  hr_promotions: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'employee_code', 'previous_job_title',
    'new_job_title', 'previous_department', 'new_department', 'previous_grade', 'new_grade',
    'previous_salary', 'new_salary', 'increment_amount', 'increment_percentage', 'effective_date',
    'performance_rating', 'promotion_reason', 'system_role_updated', 'approved_by', 'status', 'created_at',
  ]),
  hr_sanctions: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'sanction_type', 'violation_degree',
    'amount', 'date', 'deduct_from_salary', 'payroll_month', 'reason', 'status', 'created_at',
  ]),
  hr_permissions: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'permission_type', 'date', 'time',
    'hours_count', 'reason', 'status', 'created_at',
  ]),
  hr_rewards: new Set([
    'id', 'company_id', 'employee_id', 'employee_name', 'reward_type', 'salary', 'net_reward',
    'payout_timing', 'payroll_month', 'date', 'reason', 'status', 'created_at',
  ]),
  hr_digital_signage_screens: new Set([
    'id', 'company_id', 'screen_code', 'screen_name_ar', 'branch_name', 'location_zone',
    'ip_or_host', 'orientation', 'connection_type', 'is_online', 'last_heartbeat_at', 'created_at',
  ]),
  hr_welcome_broadcasts: new Set([
    'id', 'company_id', 'company_name_ar', 'employee_id', 'employee_code', 'employee_name',
    'job_title', 'department', 'branch', 'hire_date', 'buddy_name', 'headline_ar',
    'welcome_quote_ar', 'target_screen_ids', 'slide_duration_seconds', 'is_active',
    'expires_at', 'broadcasted_by', 'created_at',
  ]),
};

const DATE_COLUMNS = new Set([
  'hire_date', 'iqama_expiry_date', 'passport_expiry_date', 'contract_end_date',
  'medical_insurance_expiry', 'birth_date', 'from_date', 'to_date', 'date', 'effective_date',
]);

function prepareSupabasePayload(tableName: string, raw: Record<string, any>): Record<string, any> {
  const allowlist = SUPABASE_HR_COLUMN_ALLOWLISTS[tableName];
  if (!allowlist) return raw;

  const mapped: Record<string, any> = { ...raw };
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
  } else if (tableName === 'hr_leave_requests') {
    if (!mapped.vacation_type && mapped.leave_type) mapped.vacation_type = mapped.leave_type;
    if (!mapped.from_date && mapped.start_date) mapped.from_date = mapped.start_date;
    if (!mapped.to_date && mapped.end_date) mapped.to_date = mapped.end_date;
    if (mapped.balance_after === undefined && mapped.balance !== undefined) {
      mapped.balance_after = mapped.balance;
    }
  }

  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(mapped)) {
    if (!allowlist.has(k) || v === undefined) continue;
    if (DATE_COLUMNS.has(k)) {
      const s = typeof v === 'string' ? v.trim() : '';
      clean[k] = /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

function syncEmployeeMirrorStore<T>(entityKey: string, data: T[]): void {
  if (entityKey === 'hr_employees') {
    saveLocalStore('employees', data);
  } else if (entityKey === 'employees') {
    saveLocalStore('hr_employees', data);
  }
}

const PENDING_SYNC_PREFIX = 'ALSULAIM_ERP_PENDING_V1_';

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

/**
 * Merges remote Supabase rows with locally created/edited records that could not yet sync
 * (for example due to extended frontend-only fields such as custom_fields or network fallback),
 * ensuring local creations and edits are never overwritten by stale remote snapshots.
 */
function mergeRemoteWithPendingLocal<T extends { id: string | number }>(
  entityKey: string,
  remoteRows: T[]
): T[] {
  const localRows = getLocalStore<T>(entityKey, []);
  if (localRows.length === 0) return remoteRows;
  const tableName = resolveSupabaseTableName(entityKey);
  const pendingIds = getPendingSyncIds(tableName);
  const localMap = new Map(localRows.map((row) => [String(row.id), row]));
  const remoteIds = new Set(remoteRows.map((row) => String(row.id)));

  const mergedRemote = remoteRows.map((remoteRow) => {
    const idStr = String(remoteRow.id);
    const localRow = localMap.get(idStr);
    if (!localRow) return remoteRow;
    return pendingIds.has(idStr)
      ? ({ ...remoteRow, ...localRow } as T)
      : ({ ...localRow, ...remoteRow } as T);
  });

  const localOnlyPending = localRows.filter(
    (localRow) => pendingIds.has(String(localRow.id)) && !remoteIds.has(String(localRow.id))
  );

  return [...localOnlyPending, ...mergedRemote];
}

const ZERO_DEMO_MIGRATION_KEY = 'ALSULAIM_ZERO_DEMO_MIGRATION_V1';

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
];

function runOneTimeZeroDemoMigration(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if ((import.meta as any)?.env?.MODE === 'test') return;
    if (window.localStorage.getItem(ZERO_DEMO_MIGRATION_KEY) === 'done') return;

    for (const table of DEMO_TABLES_TO_PURGE) {
      window.localStorage.removeItem(STORAGE_PREFIX + table);
      window.localStorage.removeItem(PENDING_SYNC_PREFIX + resolveSupabaseTableName(table));
    }

    // Clear legacy shelter demo store keys
    const legacyShelterKeys = [
      'erp_shelter_workers_v1',
      'erp_shelter_first_sponsors_v1',
      'erp_shelter_accommodation_cases_v1',
      'erp_shelter_transfer_cases_v1',
      'erp_shelter_client_followups_v1',
      'erp_shelter_worker_timeline_v1',
      'ALSULAIM_ALL_28_EMP_OPS_SEEDED_V2',
    ];
    for (const k of legacyShelterKeys) {
      window.localStorage.removeItem(k);
    }

    // Clear legacy synthetic COA / IFRS Trial Balance sample balances across LocalStorage + IndexedDB
    erpIndexedStorage.removeSync('ALSULAIM_ERP_DB_V1_company_journal_entries');
    for (const comp of ['SAF', 'YAQ', 'TOP', 'DAR', 'KAS', 'ALL', 'HOLDING']) {
      erpIndexedStorage.removeSync(`ALSULAIM_COA_V7_${comp}`);
      erpIndexedStorage.removeSync(`ALSULAIM_IFRS_TB_V3_${comp}`);
      erpIndexedStorage.removeSync(`ALSULAIM_IFRS_SETTINGS_V3_${comp}`);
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
        localStorage.setItem(STORAGE_PREFIX + table, JSON.stringify([]));
        localStorage.removeItem(PENDING_SYNC_PREFIX + resolveSupabaseTableName(table));
      } catch (e) {
        // ignore
      }
    });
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
    const current = getLocalStore<T>(entityKey, []);
    const merged = [...records, ...current.filter(c => !records.some(r => r.id === c.id))];
    saveLocalStore(entityKey, merged);

    if (!isDummySupabase) {
      try {
        await supabase.from(resolveSupabaseTableName(entityKey)).upsert(records as any);
      } catch (e) {
        console.warn(`Supabase upsert for ${entityKey}:`, e);
      }
    }

    // Trigger double entry for each imported record where relevant
    records.forEach(r => this.triggerAccountingIntegration(entityKey, r));
    return merged;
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
    const activeCompany =
      companyId ||
      (typeof window !== 'undefined'
        ? decryptStoragePayload(localStorage.getItem('alsulaim_active_company'))
        : null) ||
      undefined;

    const isTestOrDemo = import.meta.env.MODE === 'test' || getDataMode() === 'demo_preview';
    const supabaseTable = resolveSupabaseTableName(entityKey);

    if (!isDummySupabase && !isSupabaseCircuitOpen() && !isTestOrDemo && entityKey !== 'employee_executed_ops') {
      const cacheKey = `${supabaseTable}:${activeCompany || 'all'}`;
      const cached = recentRemoteReads.get(cacheKey);
      if (cached && Date.now() - cached.ts < REMOTE_READ_CACHE_TTL_MS) {
        if (Array.isArray(cached.rows) && cached.rows.length > 0) {
          return mergeRemoteWithPendingLocal(entityKey, cached.rows as T[]);
        }
      } else {
        try {
          let pending = inFlightRemoteReads.get(cacheKey);
          if (!pending) {
            const uuidScopedTables = new Set([
              'iam_roles',
              'iam_delegations',
              'iam_departments',
              'iam_access_reviews',
              'iam_audit_logs',
              'iam_branches',
              'iam_access_requests',
              'kas_boq_items',
              'kas_tenders',
            ]);
            const isUuid = (val: string) =>
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

            pending = (async () => {
              let query = supabase.from(supabaseTable).select('*').order('created_at', { ascending: false });
              if (activeCompany && activeCompany !== 'all') {
                if (!uuidScopedTables.has(supabaseTable) || isUuid(activeCompany)) {
                  query = query.eq('company_id', activeCompany);
                }
              }
              const { data, error } = await query;
              if (!error && Array.isArray(data)) {
                recentRemoteReads.set(cacheKey, { ts: Date.now(), rows: data });
                return data;
              }
              // Briefly cache failure/empty result for 3s to prevent storm loops on 429/404 tables
              recentRemoteReads.set(cacheKey, { ts: Date.now() - 2_000, rows: null });
              return null;
            })().finally(() => {
              inFlightRemoteReads.delete(cacheKey);
            });
            inFlightRemoteReads.set(cacheKey, pending);
          }

          const remoteData = await pending;
          if (Array.isArray(remoteData) && remoteData.length > 0) {
            const merged = mergeRemoteWithPendingLocal(entityKey, remoteData as unknown as T[]);
            saveLocalStore(entityKey, merged);
            syncEmployeeMirrorStore(entityKey, merged);
            return merged;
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
    }
    if (localData.length === 0) {
      localData = getLocalStore<T>(entityKey, initialSeed);
    }
    if (activeCompany && activeCompany !== 'all') {
      return localData.filter((item: any) => {
        const recCompany = item.company_id || item.companyId;
        return !recCompany || recCompany === activeCompany || recCompany === 'all';
      });
    }
    return localData;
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

    // 1. Local Storage Persistence
    invalidateRemoteTableCache(entityKey);
    const current = getLocalStore<T>(entityKey, initialSeed);
    const updated = [scopedRecord, ...current.filter((item) => item.id !== scopedRecord.id)];
    saveLocalStore(entityKey, updated);
    syncEmployeeMirrorStore(entityKey, updated);

    // 2. Supabase Sync (if active)
    const isTestOrDemo = import.meta.env.MODE === 'test' || getDataMode() === 'demo_preview';
    const supabaseTable = resolveSupabaseTableName(entityKey);
    if (!isDummySupabase && !isTestOrDemo) {
      try {
        const cleanPayload = prepareSupabasePayload(
          supabaseTable,
          scopedRecord as unknown as Record<string, any>
        );
        const { error } = await supabase.from(supabaseTable).upsert([cleanPayload]);
        if (error) {
          markPendingSyncId(supabaseTable, scopedRecord.id);
        } else {
          clearPendingSyncId(supabaseTable, scopedRecord.id);
        }
      } catch (e) {
        markPendingSyncId(supabaseTable, scopedRecord.id);
        console.warn(`Could not sync new record for ${entityKey} to Supabase`, e);
      }
    }

    // 3. Trigger Automated Double-Entry Accounting Entry where relevant
    this.triggerAccountingIntegration(entityKey, scopedRecord);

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
  async updateRecord<T extends { id: string | number }>(
    entityKey: string,
    id: string | number,
    patch: Partial<T>,
    initialSeed: T[] = []
  ): Promise<T[]> {
    invalidateRemoteTableCache(entityKey);
    const current = getLocalStore<T>(entityKey, initialSeed);
    const updated = current.map((item) => (item.id === id ? { ...item, ...patch } : item));
    saveLocalStore(entityKey, updated);
    syncEmployeeMirrorStore(entityKey, updated);

    const supabaseTable = resolveSupabaseTableName(entityKey);
    if (!isDummySupabase) {
      try {
        const cleanPatch = prepareSupabasePayload(supabaseTable, patch as Record<string, any>);
        const { error } = await supabase.from(supabaseTable).update(cleanPatch as any).eq('id', id);
        if (error) {
          markPendingSyncId(supabaseTable, id);
        } else {
          clearPendingSyncId(supabaseTable, id);
        }
      } catch (e) {
        markPendingSyncId(supabaseTable, id);
        console.warn(`Could not sync update for ${entityKey} to Supabase`, e);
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
    const updated = current.filter((item) => item.id !== id);
    saveLocalStore(entityKey, updated);
    syncEmployeeMirrorStore(entityKey, updated);

    const supabaseTable = resolveSupabaseTableName(entityKey);
    clearPendingSyncId(supabaseTable, id);
    if (!isDummySupabase) {
      try {
        await supabase.from(supabaseTable).delete().eq('id', id);
      } catch (e) {
        console.warn(`Could not sync delete for ${entityKey} to Supabase`, e);
      }
    }

    return updated;
  },

  /**
   * Save or overwrite a list of records permanently
   */
  async saveRecords<T extends { id: string | number }>(
    entityKey: string,
    data: T[]
  ): Promise<T[]> {
    invalidateRemoteTableCache(entityKey);
    saveLocalStore(entityKey, data);
    return data;
  },

  /**
   * Trigger double-entry accounting posting & cross-module synchronization automatically
   */
  triggerAccountingIntegration(entityKey: string, record: any) {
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
      const newAudit = {
        id: `act-${Date.now()}`,
        user_name: actorName,
        action: `إضافة / تحديث في ${entityKey}`,
        entity_name: entityKey,
        entity_id: String(record.id || record.contract_number || record.invoice_number || ''),
        company_id: record.company_id || record.companyId || 'SAF',
        timestamp: now,
        ip_address: typeof window !== 'undefined' ? window.location.hostname : 'server-internal',
        branch: actorBranch,
      };
      saveLocalStore('activity_log', [newAudit, ...auditLog]);

      // 2. Recruitment Contracts Cross-Module Sync
      if (entityKey === 'recruitment-contracts' || entityKey === 'contracts') {
        const contractAmount = parseFloat(record.amount || record.total_cost || 14500);
        const subtotal = contractAmount / 1.15;
        const vatAmount = contractAmount - subtotal;
        const companyCode = record.company_id || 'SAF';

        // Auto Double-Entry Posting
        journalEngine.createJournalEntry(companyCode, {
          entryDate: record.contract_date || todayDate,
          description: `إثبات عقد استقدام مساند #${record.contract_number || record.id} - العميل: ${record.client_name}`,
          createdBy: 'النظام المحاسبي التلقائي',
          autoPost: true,
          branchName: record.branch || 'فرع الرياض',
          lines: [
            { accountCode: '11030', accountName: 'حساب أمانات مساند (SAF Escrow)', debit: contractAmount, credit: 0 },
            { accountCode: '41100', accountName: 'إيرادات عقود استقدام مساند', debit: 0, credit: subtotal },
            { accountCode: '21050', accountName: 'ضريبة القيمة المضافة المستحقة (15%)', debit: 0, credit: vatAmount }
          ]
        });

        // Auto Invoice Generation (ZATCA compliant)
        const invoices = getLocalStore<any>('invoices', []);
        const newInvoice = {
          id: `inv-${Date.now()}`,
          invoice_number: `INV-2026-${String(invoices.length + 1).padStart(4, '0')}`,
          contract_number: record.contract_number || record.id,
          client_name: record.client_name,
          client_phone: record.client_phone || '',
          invoice_date: record.contract_date || todayDate,
          subtotal: Math.round(subtotal * 100) / 100,
          vat_amount: Math.round(vatAmount * 100) / 100,
          total: contractAmount,
          status: 'مدفوعة',
          payment_method: 'مدفوع عبر مساند (Escrow)',
          zatca_status: 'مفسوحة وموثقة (REPORTED)',
          created_at: now,
        };
        saveLocalStore('invoices', [newInvoice, ...invoices]);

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
      }

      // 3. Rent Contracts Cross-Module Sync
      else if (entityKey === 'rent-contracts' || entityKey === 'rent_contracts') {
        const monthlyRate = parseFloat(record.monthly_rate || record.total_amount || 3450);
        const subtotal = monthlyRate / 1.15;
        const vatAmount = monthlyRate - subtotal;
        const companyCode = record.company_id || 'SAF';

        journalEngine.createJournalEntry(companyCode, {
          entryDate: record.start_date || todayDate,
          description: `إثبات عقد تأجير تشغيلي #${record.contract_number || record.id} - العميل: ${record.client_name}`,
          createdBy: 'النظام المحاسبي التلقائي',
          autoPost: true,
          branchName: record.branch || 'فرع الرياض',
          lines: [
            { accountCode: '11020', accountName: 'مدينون وحسابات التأجير', debit: monthlyRate, credit: 0 },
            { accountCode: '41200', accountName: 'إيرادات خدمات التأجير والتشغيل', debit: 0, credit: subtotal },
            { accountCode: '21050', accountName: 'ضريبة القيمة المضافة (15%)', debit: 0, credit: vatAmount }
          ]
        });

        // Auto Invoice for first installment
        const invoices = getLocalStore<any>('invoices', []);
        const newInvoice = {
          id: `inv-${Date.now()}`,
          invoice_number: `INV-2026-${String(invoices.length + 1).padStart(4, '0')}`,
          contract_number: record.contract_number || record.id,
          client_name: record.client_name,
          client_phone: record.client_phone || '',
          invoice_date: record.start_date || todayDate,
          subtotal: Math.round(subtotal * 100) / 100,
          vat_amount: Math.round(vatAmount * 100) / 100,
          total: monthlyRate,
          status: 'سارية',
          payment_method: 'تحويل بنكي / مدى',
          zatca_status: 'مفسوحة وموثقة (REPORTED)',
          created_at: now,
        };
        saveLocalStore('invoices', [newInvoice, ...invoices]);
      }

      // 4. Vouchers Cross-Module Sync
      else if (entityKey === 'vouchers') {
        const isReceipt = record.type === 'قبض';
        const amount = parseFloat(record.amount || 1000);
        const companyCode = record.company_id || 'SAF';

        journalEngine.createJournalEntry(companyCode, {
          entryDate: record.date || todayDate,
          description: `سند ${record.type} #${record.voucher_no || record.id} - ${record.payee_payer}`,
          createdBy: 'النظام المحاسبي الآلي',
          autoPost: true,
          lines: [
            { accountCode: isReceipt ? '11010' : '51100', accountName: isReceipt ? 'الصندوق الرئيسي' : 'مصروفات تشغيلية', debit: amount, credit: 0 },
            { accountCode: isReceipt ? '11020' : '11010', accountName: isReceipt ? 'حساب العميل / المستفيد' : 'الصندوق الرئيسي', debit: 0, credit: amount }
          ]
        });
      }

        // 5. Sponsorship Transfers Cross-Module Sync
      else if (entityKey === 'sponsorship_transfers' || entityKey === 'sponsorship-transfers') {
        const transferFee = parseFloat(record.transfer_fee || 18000);
        const companyCode = record.company_id || 'SAF';

        journalEngine.createJournalEntry(companyCode, {
          entryDate: record.request_date || todayDate,
          description: `تسوية نقل كفالة وتنازل - العاملة: ${record.worker_name} (من: ${record.current_sponsor} إلى: ${record.new_sponsor || 'طرف جديد'})`,
          createdBy: 'نظام تسوية نقل الخدمات',
          autoPost: true,
          branchName: record.branch || 'فرع الرياض',
          lines: [
            { accountCode: '11010', accountName: 'الصندوق / بنك الراجحي', debit: transferFee, credit: 0 },
            { accountCode: '21010', accountName: 'مستحقات الكفيل المتنازل', debit: 0, credit: transferFee * 0.8 },
            { accountCode: '41300', accountName: 'إيرادات رسوم وساطة التنازل', debit: 0, credit: transferFee * 0.2 }
          ]
        });
      }

      // 6. Government Tenders & BOQ Awards (KAS Monafasat)
      else if (entityKey === 'kas_monafasat_master' || entityKey === 'tenders') {
        const bidVal = parseFloat(record.bidValue || record.winningBidValue || record.bid_amount || 0);
        const notes = (record.notes || record.rejectionReason || '').toLowerCase();
        
        if (bidVal > 0 && (notes.includes('ترسية') || notes.includes('معتمد') || notes.includes('فائز'))) {
          const companyCode = record.company_id || 'KAS';
          journalEngine.createJournalEntry(companyCode, {
            entryDate: record.deadlineDate || todayDate,
            description: `إثبات ترسية منافسة حكومية #${record.tenderCode || record.referenceNumber} - ${record.title || record.name} (${record.entity || 'الجهة الحكومية'})`,
            createdBy: 'نظام منافسات كاس التلقائي',
            autoPost: true,
            branchName: record.city || 'الرياض',
            lines: [
              { accountCode: '11050', accountName: 'مشاريع ومنافسات حكومية تحت التنفيذ', debit: bidVal, credit: 0 },
              { accountCode: '41200', accountName: 'إيرادات المناقصات والتوريدات الحكومية', debit: 0, credit: bidVal }
            ]
          });
        }
      }

        // 7. Payroll & WPS Monthly Salary Release
      else if (entityKey === 'payrolls' || entityKey === 'payroll') {
        const netSal = parseFloat(record.net_salary || record.netPayable || record.total_salary || 0);
        const deductions = parseFloat(record.deductions || 0);
        const totalGross = netSal + deductions;
        const companyCode = record.company_id || 'SAF';

        if (netSal > 0) {
          journalEngine.createJournalEntry(companyCode, {
            entryDate: record.payment_date || todayDate,
            description: `مسير الرواتب المعتمد لحماية الأجور (WPS) - شهر: ${record.month || todayDate.slice(0, 7)} - موظف: ${record.employee_name || record.name}`,
            createdBy: 'نظام حماية الأجور WPS',
            autoPost: true,
            branchName: record.branch || 'الفرع الرئيسي',
            lines: [
              { accountCode: '51010', accountName: 'مصروف رواتب وأجور الموظفين', debit: totalGross, credit: 0 },
              { accountCode: '21040', accountName: 'استقطاعات وتأمينات مستحقة', debit: 0, credit: deductions },
              { accountCode: '11020', accountName: 'بنك الراجحي - الحساب التشغيلي', debit: 0, credit: netSal }
            ]
          });
        }
      }

      // 8. Invoices & ZATCA Tax Invoices -> Isolated Per-Company SMACC Ledger
      else if (entityKey === 'invoices' || entityKey === 'zatca_invoices') {
        const companyCode = record.company_id || 'SAF';
        const subtotal = parseFloat(record.subtotal || record.amount || 10000);
        const vatAmount = parseFloat(record.vat_amount ?? (subtotal * 0.15));
        const totalAmount = parseFloat(record.total_amount || record.total || (subtotal + vatAmount));
        const invNo = record.invoice_number || `INV-${Date.now().toString().slice(-5)}`;
        const clientName = record.client_name || record.vendor_name || 'عميل / مورد معتمد';
        const issueDate = record.issue_date || record.invoice_date || todayDate;

        // Ensure synced in zatca_invoices if added via 'invoices'
        if (entityKey === 'invoices') {
          const zList = getLocalStore<any>('zatca_invoices', []);
          if (!zList.some((z: any) => z.invoice_number === invNo && z.company_id === companyCode)) {
            const zRec = {
              id: record.id || `z-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              company_id: companyCode,
              invoice_number: invNo,
              invoice_type: record.invoice_type || 'STANDARD',
              issue_date: issueDate,
              client_name: clientName,
              client_vat_number: record.client_vat_number || '310123456700003',
              subtotal: Math.round(subtotal * 100) / 100,
              vat_amount: Math.round(vatAmount * 100) / 100,
              total_amount: Math.round(totalAmount * 100) / 100,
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

        // Auto-post to isolated company SMACC journal entries
        const smaccJournals = getLocalStore<any>('company_journal_entries', []);
        const autoJv = {
          id: `jv-inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          company_id: companyCode,
          ref_no: `JV-${invNo}`,
          date: issueDate,
          branch: record.branch || 'الفرع الرئيسي - الرياض',
          description: `قيد فاتورة ضريبية مستخلصة #${invNo} - ${clientName} (${record.file_format || 'ZATCA'})`,
          total_debit: Math.round(totalAmount * 100) / 100,
          total_credit: Math.round(totalAmount * 100) / 100,
          status: 'معتمد',
          attachment_url: record.attachment_url || '',
          attachment_name: record.attachment_name || '',
          lines: [
            { accountCode: '1102', accountName: 'ذمم العملاء / البنك التشغيلي', debit: Math.round(totalAmount * 100) / 100, credit: 0, memo: clientName, costCenter: 'CC-FIN-01' },
            { accountCode: '4101', accountName: 'إيرادات المبيعات والعقود', debit: 0, credit: Math.round(subtotal * 100) / 100, memo: `صافي فاتورة ${invNo}`, costCenter: 'CC-FIN-01' },
            { accountCode: '2103', accountName: 'ضريبة القيمة المضافة ZATCA (15%)', debit: 0, credit: Math.round(vatAmount * 100) / 100, memo: `ضريبة فاتورة ${invNo}`, costCenter: 'CC-FIN-01' },
          ],
          created_at: now,
        };
        saveLocalStore('company_journal_entries', [autoJv, ...smaccJournals]);
      }

      // 9. External Accounting System Journal Entries -> Isolated Per-Company SMACC Ledger
      else if (entityKey === 'journal_entries') {
        const companyCode = record.company_id || 'SAF';
        const debitVal = parseFloat(record.debit || record.amount || 0);
        const creditVal = parseFloat(record.credit || debitVal || 0);
        const totalVal = Math.max(debitVal, creditVal, 1000);
        const smaccJournals = getLocalStore<any>('company_journal_entries', []);
        const importedJv = {
          id: record.id || `jv-ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          company_id: companyCode,
          ref_no: record.reference || `JV-EXT-${Date.now().toString().slice(-4)}`,
          date: record.entry_date || todayDate,
          branch: record.cost_center || 'الفرع الرئيسي',
          description: record.description || 'قيد مستورد من نظام محاسبي خارجي',
          total_debit: totalVal,
          total_credit: totalVal,
          status: 'معتمد',
          attachment_url: record.attachment_url || '',
          attachment_name: record.attachment_name || '',
          lines: [
            { accountCode: record.account_code || '1102', accountName: record.account_name || 'حساب مستورد (مدين)', debit: totalVal, credit: 0, memo: record.description || '', costCenter: record.cost_center || 'CC-01' },
            { accountCode: '4101', accountName: 'الحساب المقابل (تسوية نظام خارجي)', debit: 0, credit: totalVal, memo: record.reference || '', costCenter: record.cost_center || 'CC-01' },
          ],
          created_at: now,
        };
        saveLocalStore('company_journal_entries', [importedJv, ...smaccJournals]);
      }

      // 10. Financial Requests / Supplier Invoices -> Isolated Per-Company SMACC Voucher & Journal
      else if (entityKey === 'financial_requests') {
        const companyCode = record.company_id || 'SAF';
        const amountVal = parseFloat(record.amount || 1500);
        const smaccVouchers = getLocalStore<any>('finance_vouchers', []);
        const newVou = {
          id: `vou-req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          company_id: companyCode,
          voucher_no: record.request_no || `PV-${Date.now().toString().slice(-4)}`,
          date: record.request_date || todayDate,
          type: 'صرف',
          account_code: '5101',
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
    } catch (e) {
      console.warn('Cross-module business trigger notice:', e);
    }
  }
};

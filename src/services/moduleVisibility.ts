/**
 * Module Visibility Engine — hide or grant whole departments, sub-pages, or shared UI parts
 * per Company, per Department, or per Individual Employee.
 *
 * Layers:
 *   1. Organisation rules — per company scope ('ALL', 'SAF', 'YAQ', 'TOP', 'KAS', 'DAR').
 *   2. Department rules — per corporate department ('hr', 'finance', ...), seeded with HR isolation defaults
 *      (hiding Finance Center `dept-2-finance` & Unified Gov Integration Hub `gov-integrations` from HR).
 *   3. Per-Employee rules — granular per-employee customization controlled by Eng. Abdulrahman (`a.salif.dev@kas.sa`)
 *      and system executives, supporting BOTH hiding default items (`hiddenIds`) AND showing/granting extra
 *      departments or sub-pages (`grantedIds`) for each individual employee across all 69+ corporate accounts!
 *   4. Personal rules — each employee can declutter their own menu locally.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { NavItem } from '../types';
import {
  supabase,
  isSupabaseConfigured,
  isDummySupabase,
  isSupabaseCircuitOpen,
  hasActiveSupabaseAuthSession,
} from './supabaseClient';
import {
  recoverSupabaseSessionFromEdgeOrGoogle,
  syncCloudVisibilityPermissions,
} from './supabaseSessionBridge';
import {
  EXECUTIVE_ANALYTICS_TABS,
  EXECUTIVE_INTERVIEW_EXCLUSIVE_TABS,
  isExecutiveAnalyticsViewerEmail,
  canAccessExecutiveInterviews,
} from '../config/executiveAnalyticsAccess';
import {
  cryptoRandomAlphanumeric,
  decryptStoragePayload,
  encryptStoragePayload,
} from '../utils/securitySanitizers';

export type VisibilityScope = 'ALL' | 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR';

export const VISIBILITY_SCOPES: VisibilityScope[] = ['ALL', 'SAF', 'YAQ', 'TOP', 'KAS', 'DAR'];

export type VisibilityDepartmentId =
  | 'executive'
  | 'finance'
  | 'recruitment'
  | 'rental'
  | 'ats'
  | 'hr'
  | 'crm'
  | 'shelter'
  | 'logistics'
  | 'tenders';

export const VISIBILITY_DEPARTMENTS: { id: VisibilityDepartmentId; labelAr: string }[] = [
  { id: 'executive', labelAr: '1. القيادة التنفيذية والحوكمة' },
  { id: 'finance', labelAr: '2. الإدارة المالية والمحاسبة وZATCA' },
  { id: 'recruitment', labelAr: '3. الاستقدام وعقود مساند' },
  { id: 'rental', labelAr: '4. التأجير وتشغيل الكوادر' },
  { id: 'ats', labelAr: '5. المتابعة الخارجية والفرز (ATS)' },
  { id: 'hr', labelAr: '6. الموارد البشرية والرواتب (HR)' },
  { id: 'crm', labelAr: '7. العملاء والمبيعات والشكاوى (CRM)' },
  { id: 'shelter', labelAr: '8. مراكز الإيواء والتسكين والرعاية' },
  { id: 'logistics', labelAr: '9. الحركة واللوجستيات وإدارة الأسطول' },
  { id: 'tenders', labelAr: '10. المنافسات والتجارة (شركة كاس)' },
];

/** Shared interface parts that can be hidden across the whole workspace. */
export const UI_PARTS: { id: string; title: string; description: string }[] = [
  {
    id: 'part:department-banner',
    title: 'شريط القسم العلوي',
    description: 'بطاقة عنوان القسم والمسار والاختصارات أعلى كل صفحة.',
  },
  {
    id: 'part:ai-copilot',
    title: 'المساعد الذكي العائم',
    description: 'زر المساعد الذكي في زاوية الشاشة.',
  },
  {
    id: 'part:mobile-bottom-nav',
    title: 'شريط التنقل السفلي (الجوال)',
    description: 'شريط الاختصارات أسفل الشاشة على الجوال.',
  },
];

/** Items that can never be hidden globally (prevents visibility controller lock-out). */
export const LOCKED_NAV_IDS = new Set<string>(['dashboard', 'module-visibility']);
export const ALWAYS_ALLOWED_HREFS = new Set<string>([
  'profile',
  'ess-self-service',
  'corporate-mail',
  'communications',
  'logout',
]);

/** Extra route aliases blocked whenever a major hub or department ID is hidden. */
const EXTRA_BLOCKED_HREFS_BY_ID: Record<string, string[]> = {
  'dept-2-finance': [
    'finance',
    'finance-erp',
    'smacc-accounting',
    'journal-accounting',
    'finance-home',
    'ifrs-engine',
    'zatca',
    'zatca-phase2',
    'zatca-settings',
    'invoices',
    'chart-accounts',
    'journals',
    'period-closing',
    'trial-balance',
    'income-statement',
    'balance-sheet',
    'musaned-escrow',
    'suppliers-agents',
    'receipt-vouchers',
    'payment-vouchers',
    'receipts',
    'vouchers',
    'banks-boxes',
    'bank-reconciliation',
    'petty-cash',
    'cash-custody',
    'vat-declaration',
    'tax-returns',
    'financial-requests',
    'all-fin-requests',
    'create-fin-request',
    'cost-centers',
    'odoo-accounting',
    'payment-terms',
    'fiscal-positions',
    'reconciliation-models',
    'smacc-inventory',
    'smacc-inventory-assets',
    'smacc-gl',
    'smacc-cash',
    'smacc-ar',
    'smacc-ap',
    'smacc-cost',
    'smacc-reports',
    'finance-smacc-gl',
    'finance-smacc-cash',
    'finance-smacc-ar',
    'finance-smacc-ap',
    'finance-smacc-cost',
    'finance-smacc-reports',
    'general-ledger',
    'cash-flow-statement',
    'cash-flow',
    'account-statements',
    'opening-balances',
    'ar-aging',
    'ap-aging',
    'aging',
    'budget',
    'credit-debit-notes',
    'group-consolidation',
    'eosb-zakat',
    'financial-ratios',
    'financial-reports',
    'shared-bills',
    'universal-extractor',
    'hr-accruals',
    'hr-expenses',
    'gov-integrations-finance',
  ],
  'gov-integrations': ['gov-integrations', 'government-hub', 'gov-integration-hub'],
  'gov-integrations-exec': ['gov-integrations', 'government-hub', 'gov-integration-hub'],
  'gov-integrations-finance': ['gov-integrations', 'government-hub', 'gov-integration-hub'],
  'gov-integrations-hr': ['gov-integrations', 'government-hub', 'gov-integration-hub'],
  hospitality: ['hospitality', 'hospitality-admin'],
  'hospitality-admin': ['hospitality', 'hospitality-admin'],
  payroll: ['payroll', 'payrolls'],
  payrolls: ['payroll', 'payrolls'],
};

/**
 * Companion operational sub-routes automatically unlocked whenever a primary page/leaf
 * (or its parent department) is granted by Eng. Abdulrahman in ModuleVisibilityManager.
 */
export const COMPANION_GRANTED_HREFS_BY_ID: Record<string, string[]> = {
  ...EXTRA_BLOCKED_HREFS_BY_ID,
  employees: ['employees', 'add-employee', 'users'],
  'welcome-screens': ['welcome-screens', 'hr-welcome-signage', 'signage-screens'],
  'hr-welcome-signage': ['welcome-screens', 'hr-welcome-signage', 'signage-screens'],
  'signage-screens': ['welcome-screens', 'hr-welcome-signage', 'signage-screens'],
  'hr-alerts-compliance': ['hr-alerts-compliance', 'compliance-radar', 'hr-smart-alerts', 'legal-compliance'],
  'current-contracts': ['current-contracts', 'recruitment-contracts', 'create-contract', 'orders'],
  'recruitment-contracts': ['current-contracts', 'recruitment-contracts', 'create-contract', 'orders'],
  'rent-contracts': ['rent-contracts', 'active-rent', 'create-rent', 'available-workers'],
  'active-rent': ['rent-contracts', 'active-rent', 'create-rent', 'available-workers'],
  'cvs-recruitment': ['cvs-recruitment', 'create-cv', 'upload-cv'],
  'cvs-rental': ['cvs-rental', 'create-cv', 'upload-cv'],
  'transactions-followup': ['transactions-followup', 'ingaz', 'travel', 'arrival-flights'],
  clients: ['clients', 'new-client'],
  complaints: ['complaints', 'create-complaint', 'compensation-claims'],
  'crm-marketing-hub': ['crm-marketing-hub', 'crm-leads-pipeline', 'marketing-campaigns'],
  'shelter-suite': [
    'shelter-suite',
    'shelter',
    'create-shelter',
    'ewaa-operations',
    'room-management',
    'housemaid-shelter',
    'domestic-workers',
  ],
  shelter: [
    'shelter-suite',
    'shelter',
    'create-shelter',
    'ewaa-operations',
    'room-management',
    'housemaid-shelter',
    'domestic-workers',
  ],
  travel: ['travel', 'arrival-flights', 'airport-reception'],
  'dept-9-logistics': [
    'fleet-movement',
    'fleet-movement-hub',
    'arrival-matrix',
    'travel',
    'arrival-flights',
    'airport-reception',
    'worker-handover-schedules',
    'driver-trips',
    'ansam-intercity',
    'amyal-tickets',
    'dispatches',
    'group-dispatch',
    'fleet-vehicles',
    'fleet-compliance',
    'fleet-maintenance',
  ],
  'smacc-accounting': [
    'smacc-accounting',
    'finance-home',
    'finance',
    'finance-erp',
    'journal-accounting',
    'chart-accounts',
    'journals',
    'vouchers',
    'receipt-vouchers',
    'payment-vouchers',
    'invoices',
    'trial-balance',
    'income-statement',
    'balance-sheet',
    'general-ledger',
    'account-statements',
    'financial-reports',
  ],
  'finance-home': [
    'finance-home',
    'smacc-accounting',
    'finance',
    'finance-erp',
    'journal-accounting',
    'financial-reports',
  ],
  zatca: ['zatca', 'zatca-phase2', 'zatca-settings', 'vat-declaration', 'tax-returns'],
  'financial-requests': ['financial-requests', 'all-fin-requests', 'create-fin-request'],
  'banks-boxes': ['banks-boxes', 'bank-reconciliation', 'petty-cash', 'cash-custody'],
  'kas-suite': [
    'kas-suite',
    'kas-portal',
    'kas-company',
    'tenders-boq',
    'kas-exact-sheets',
    'kas-replica-tables',
    'kas-etmad-cloud',
  ],
  'tenders-boq': ['tenders-boq', 'tenders', 'boq', 'kas-tenders', 'kas-exact-sheets', 'kas-replica-tables'],
  'kas-etmad-cloud': ['kas-etmad-cloud', 'kas-etmad', 'etmad-cloud', 'etmad'],
};

function notifyVisibilityUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('alsulaim-visibility-updated'));
  }
}

let inFlightRemoteRulesPromise: Promise<void> | null = null;
let lastCompletedRemoteRulesAtMs = 0;
const REMOTE_RULES_DEDUP_WINDOW_MS = 3_000;

/**
 * Default department visibility isolation rules:
 * Finance Center (`dept-2-finance`) and Unified Gov Integration Hub (`gov-integrations` — 11 agencies)
 * are hidden from HR (`hr`) out of the box unless explicitly granted by Abdulrahman.
 */
export const DEFAULT_DEPARTMENT_RULES: Partial<Record<VisibilityDepartmentId, CustomAccessRule>> = {
  hr: {
    hiddenIds: [
      'dept-2-finance',
      'gov-integrations',
      'gov-integrations-finance',
      'gov-integrations-hr',
      'hr-accruals',
      'hr-expenses',
    ],
    grantedIds: [],
    updatedBy: 'سياسة العزل الافتراضية للموارد البشرية',
  },
};

const REMOTE_TABLE = 'module_visibility_settings';
const GRANT_PREFIX = '+grant:';
const PROFILE_PREFIX = '+profile:';

export interface ScopeRule {
  hiddenIds: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface CustomAccessRule {
  hiddenIds: string[];
  grantedIds: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface EmployeeProfileOverride {
  titleAr?: string;
  departmentId?: VisibilityDepartmentId;
  companyId?: string;
  branch?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PermissionAuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  scopeKey: string;
  summary: string;
}

const PERMISSIONS_AUDIT_KEY = 'ALSULAIM_PERMISSIONS_AUDIT_LOG_V1';

export function appendPermissionsAuditLog(actor: string, scopeKey: string, summary: string): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = decryptStoragePayload(window.localStorage.getItem(PERMISSIONS_AUDIT_KEY));
    const list: PermissionAuditLogEntry[] = raw ? JSON.parse(raw) : [];
    const next: PermissionAuditLogEntry[] = [
      {
        id: `PERM-${Date.now()}-${cryptoRandomAlphanumeric(4).toLowerCase()}`,
        timestamp: new Date().toISOString(),
        actor: actor || 'a.salif.dev@kas.sa',
        scopeKey,
        summary,
      },
      ...(Array.isArray(list) ? list : []),
    ].slice(0, 200);
    window.localStorage.setItem(PERMISSIONS_AUDIT_KEY, encryptStoragePayload(JSON.stringify(next)));
    window.dispatchEvent(new CustomEvent('alsulaim-visibility-updated', { detail: { scopeKey, actor } }));
  } catch {
    // ignore storage quota errors
  }
}

export function getPermissionsAuditLog(): PermissionAuditLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = decryptStoragePayload(window.localStorage.getItem(PERMISSIONS_AUDIT_KEY));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export interface ModuleVisibilityState {
  orgRules: Partial<Record<VisibilityScope, ScopeRule>>;
  departmentRules: Partial<Record<VisibilityDepartmentId, CustomAccessRule>>;
  employeeRules: Record<string, CustomAccessRule>;
  clearedEmployeeKeys: Record<string, string>;
  employeeProfileOverrides: Record<string, EmployeeProfileOverride>;
  personalRules: Record<string, string[]>;
  remoteLoaded: boolean;
  setOrgRule: (
    scope: VisibilityScope,
    hiddenIds: string[],
    updatedBy?: string
  ) => Promise<{ synced: boolean; error: string | null }>;
  setDepartmentRule: (
    departmentId: VisibilityDepartmentId,
    rule: { hiddenIds: string[]; grantedIds?: string[] },
    updatedBy?: string
  ) => Promise<{ synced: boolean; error: string | null }>;
  setEmployeeRule: (
    employeeKey: string,
    rule: { hiddenIds: string[]; grantedIds?: string[] },
    updatedBy?: string
  ) => Promise<{ synced: boolean; error: string | null }>;
  clearEmployeeRule: (employeeKey: string) => Promise<{ synced: boolean; error: string | null }>;
  setEmployeeProfileOverride: (
    employeeKey: string,
    override: Omit<EmployeeProfileOverride, 'updatedAt' | 'updatedBy'>,
    updatedBy?: string
  ) => Promise<{ synced: boolean; error: string | null }>;
  setPersonalRule: (userId: string, hiddenIds: string[]) => void;
  loadRemoteRules: () => Promise<void>;
}

const sanitizeHidden = (ids: string[]) =>
  Array.from(new Set(ids.filter((id) => typeof id === 'string' && id && !LOCKED_NAV_IDS.has(id))));

const sanitizeGranted = (ids: string[]) =>
  Array.from(new Set(ids.filter((id) => typeof id === 'string' && Boolean(id))));

export function normalizeEmployeeVisibilityKey(
  userOrEmail?:
    | string
    | { email?: string | null; username?: string | null; id?: string | null }
    | null
): string {
  if (!userOrEmail) return '';
  if (typeof userOrEmail === 'string') {
    return userOrEmail.trim().toLowerCase();
  }
  const email = String(userOrEmail.email || '').trim().toLowerCase();
  if (email) return email;
  const username = String(userOrEmail.username || '').trim().toLowerCase();
  if (username) return username.includes('@') ? username : `${username}@kas.sa`;
  return String(userOrEmail.id || '').trim().toLowerCase();
}

export function isVisibilityControllerUser(
  user?: {
    email?: string | null;
    username?: string | null;
    id?: string | null;
    department_id?: string | null;
    role?: string | null;
  } | null
): boolean {
  if (!user) return false;
  const email = String(user.email || '').trim().toLowerCase();
  const username = String(user.username || '').trim().toLowerCase();
  const id = String(user.id || '').trim().toUpperCase();
  const role = String(user.role || '');
  return (
    email === 'a.salif.dev@kas.sa' ||
    username === 'a.salif.dev' ||
    id === 'KAS-EMP-034' ||
    email === 'khalid@kas.sa' ||
    user.department_id === 'executive' ||
    role.includes('مبرمج النظام') ||
    role.includes('مطور النظام') ||
    ['رئيس مجلس الإدارة', 'رئيس المجموعة', 'مدير نظام', 'مدير تنفيذي'].includes(role)
  );
}

function encodeCustomRuleForRemote(rule: CustomAccessRule): string[] {
  return [
    ...rule.hiddenIds,
    ...rule.grantedIds.map((g) => `${GRANT_PREFIX}${g}`),
  ];
}

function decodeCustomRuleFromRemote(
  rawList: string[] | null | undefined,
  updatedAt?: string | null,
  updatedBy?: string | null
): CustomAccessRule {
  const hidden: string[] = [];
  const granted: string[] = [];
  for (const token of rawList || []) {
    if (typeof token !== 'string' || !token) continue;
    if (token.startsWith(GRANT_PREFIX)) {
      granted.push(token.slice(GRANT_PREFIX.length));
    } else {
      hidden.push(token);
    }
  }
  return {
    hiddenIds: sanitizeHidden(hidden),
    grantedIds: sanitizeGranted(granted),
    updatedAt: updatedAt || undefined,
    updatedBy: updatedBy || undefined,
  };
}

function isRemoteTimestampNewer(localUpdatedAt?: string | null, remoteUpdatedAt?: string | null): boolean {
  if (!localUpdatedAt) return true;
  if (!remoteUpdatedAt) return false;
  const localMs = new Date(localUpdatedAt).getTime();
  const remoteMs = new Date(remoteUpdatedAt).getTime();
  if (Number.isNaN(localMs)) return true;
  if (Number.isNaN(remoteMs)) return false;
  return remoteMs > localMs;
}

function encodeProfileOverrideForRemote(override: EmployeeProfileOverride): string[] {
  const tokens: string[] = [];
  if (override.titleAr) tokens.push(`${PROFILE_PREFIX}title:${override.titleAr}`);
  if (override.departmentId) tokens.push(`${PROFILE_PREFIX}dept:${override.departmentId}`);
  if (override.companyId) tokens.push(`${PROFILE_PREFIX}company:${override.companyId}`);
  if (override.branch) tokens.push(`${PROFILE_PREFIX}branch:${override.branch}`);
  return tokens;
}

function decodeProfileOverrideFromRemote(
  rawList: string[] | null | undefined,
  updatedAt?: string | null,
  updatedBy?: string | null
): EmployeeProfileOverride | null {
  const out: EmployeeProfileOverride = {
    updatedAt: updatedAt || undefined,
    updatedBy: updatedBy || undefined,
  };
  let hasField = false;
  for (const token of rawList || []) {
    if (typeof token !== 'string' || !token.startsWith(PROFILE_PREFIX)) continue;
    const body = token.slice(PROFILE_PREFIX.length);
    const sep = body.indexOf(':');
    if (sep <= 0) continue;
    const key = body.slice(0, sep);
    const val = body.slice(sep + 1).trim();
    if (!val) continue;
    if (key === 'title') {
      out.titleAr = val;
      hasField = true;
    } else if (key === 'dept' && VISIBILITY_DEPARTMENTS.some((d) => d.id === val)) {
      out.departmentId = val as VisibilityDepartmentId;
      hasField = true;
    } else if (key === 'company') {
      out.companyId = val;
      hasField = true;
    } else if (key === 'branch') {
      out.branch = val;
      hasField = true;
    }
  }
  return hasField ? out : null;
}

export function getEmployeeProfileOverride(
  userOrEmail?:
    | string
    | { email?: string | null; username?: string | null; id?: string | null }
    | null
): EmployeeProfileOverride | undefined {
  const key = normalizeEmployeeVisibilityKey(userOrEmail);
  if (!key) return undefined;
  return useModuleVisibilityStore.getState().employeeProfileOverrides?.[key];
}

function isJwtOrAuthError(message?: string | null): boolean {
  const low = String(message || '').toLowerCase();
  return (
    low.includes('jwt') ||
    low.includes('pgrst301') ||
    low.includes('401') ||
    low.includes('unauthorized') ||
    low.includes('invalid token')
  );
}

async function upsertRemoteScopeRow(
  scopeKey: string,
  encodedIds: string[],
  updatedBy?: string,
  updatedAt?: string,
  auditSummary?: string
): Promise<{ synced: boolean; error: string | null }> {
  const effectiveActor = updatedBy || 'a.salif.dev@kas.sa';
  const effectiveSummary =
    auditSummary ||
    `تحديث صلاحيات النطاق (${scopeKey}) — عدد العناصر المخصصة: ${encodedIds.length}`;
  appendPermissionsAuditLog(effectiveActor, scopeKey, effectiveSummary);

  const isTestMode =
    typeof import.meta !== 'undefined' &&
    Boolean(import.meta.env?.MODE === 'test' || (import.meta as any).env?.VITEST);
  if (isTestMode) {
    return { synced: true, error: null };
  }
  if (!isSupabaseConfigured || isDummySupabase || isSupabaseCircuitOpen()) {
    return {
      synced: false,
      error: 'تعذر الاتصال بقاعدة البيانات السحابية — تم الحفظ محلياً فقط.',
    };
  }
  if (!hasActiveSupabaseAuthSession()) {
    await recoverSupabaseSessionFromEdgeOrGoogle().catch(() => null);
  }
  if (!hasActiveSupabaseAuthSession()) {
    return {
      synced: false,
      error: 'الجلسة السحابية غير نشطة — أعد تسجيل الدخول لمزامنة الصلاحيات عبر جميع الأجهزة.',
    };
  }
  const normalizedScope = String(scopeKey || '').trim();
  if (!normalizedScope) {
    return { synced: false, error: 'Invalid empty visibility scope' };
  }
  const rowPayload = {
    scope: normalizedScope,
    hidden_ids: encodedIds,
    updated_by: effectiveActor,
    updated_at: updatedAt || new Date().toISOString(),
  };
  try {
    let { error } = await supabase
      .from(REMOTE_TABLE)
      .upsert(rowPayload, { onConflict: 'scope' });
    if (error && isJwtOrAuthError(error.message)) {
      const rec = await recoverSupabaseSessionFromEdgeOrGoogle().catch(() => null);
      if (rec?.ok) {
        ({ error } = await supabase
          .from(REMOTE_TABLE)
          .upsert(rowPayload, { onConflict: 'scope' }));
      }
    }
    if (error) {
      return { synced: false, error: error.message };
    }
    return { synced: true, error: null };
  } catch (err) {
    return { synced: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export const useModuleVisibilityStore = create<ModuleVisibilityState>()(
  persist(
    (set, get) => ({
      orgRules: {},
      departmentRules: { ...DEFAULT_DEPARTMENT_RULES },
      employeeRules: {},
      clearedEmployeeKeys: {},
      employeeProfileOverrides: {},
      personalRules: {},
      remoteLoaded: false,

      setOrgRule: async (scope, hiddenIds, updatedBy) => {
        const rule: ScopeRule = {
          hiddenIds: sanitizeHidden(hiddenIds),
          updatedAt: new Date().toISOString(),
          updatedBy,
        };
        set({ orgRules: { ...get().orgRules, [scope]: rule } });
        return upsertRemoteScopeRow(
          scope,
          rule.hiddenIds,
          updatedBy,
          rule.updatedAt,
          `حفظ سياسة الشركة (${scope}) — ${rule.hiddenIds.length} قسم/صفحة مخفية`
        );
      },

      setDepartmentRule: async (departmentId, inputRule, updatedBy) => {
        const rule: CustomAccessRule = {
          hiddenIds: sanitizeHidden(inputRule.hiddenIds || []),
          grantedIds: sanitizeGranted(inputRule.grantedIds || []),
          updatedAt: new Date().toISOString(),
          updatedBy,
        };
        set({
          departmentRules: {
            ...get().departmentRules,
            [departmentId]: rule,
          },
        });
        return upsertRemoteScopeRow(
          `DEPT:${departmentId}`,
          encodeCustomRuleForRemote(rule),
          updatedBy,
          rule.updatedAt,
          `حفظ صلاحيات القسم (${departmentId}) — الممنوح: ${rule.grantedIds.length} • المخفي: ${rule.hiddenIds.length}`
        );
      },

      setEmployeeRule: async (employeeKey, inputRule, updatedBy) => {
        const normKey = normalizeEmployeeVisibilityKey(employeeKey);
        if (!normKey) return { synced: true, error: null };
        const rule: CustomAccessRule = {
          hiddenIds: sanitizeHidden(inputRule.hiddenIds || []),
          grantedIds: sanitizeGranted(inputRule.grantedIds || []),
          updatedAt: new Date().toISOString(),
          updatedBy,
        };
        const nextCleared = { ...get().clearedEmployeeKeys };
        delete nextCleared[normKey];
        set({
          employeeRules: {
            ...get().employeeRules,
            [normKey]: rule,
          },
          clearedEmployeeKeys: nextCleared,
        });
        notifyVisibilityUpdated();
        if (normKey.includes('@')) {
          void syncCloudVisibilityPermissions({
            targetEmail: normKey,
            grantedIds: rule.grantedIds,
            hiddenIds: rule.hiddenIds,
          });
        }
        return upsertRemoteScopeRow(
          `EMP:${normKey}`,
          encodeCustomRuleForRemote(rule),
          updatedBy,
          rule.updatedAt,
          `حفظ صلاحيات الموظف (${normKey}) — الممنوح: ${rule.grantedIds.length} • المخفي: ${rule.hiddenIds.length}`
        );
      },

      clearEmployeeRule: async (employeeKey) => {
        const normKey = normalizeEmployeeVisibilityKey(employeeKey);
        if (!normKey) return { synced: true, error: null };
        const nextMap = { ...get().employeeRules };
        delete nextMap[normKey];
        const nowIso = new Date().toISOString();
        set({
          employeeRules: nextMap,
          clearedEmployeeKeys: {
            ...get().clearedEmployeeKeys,
            [normKey]: nowIso,
          },
        });
        notifyVisibilityUpdated();
        if (normKey.includes('@')) {
          void syncCloudVisibilityPermissions({
            targetEmail: normKey,
            grantedIds: [],
            hiddenIds: [],
          });
        }
        return upsertRemoteScopeRow(
          `EMP:${normKey}`,
          [],
          'a.salif.dev@kas.sa',
          nowIso,
          `إعادة ضبط صلاحيات الموظف (${normKey}) للوضع الافتراضي`
        );
      },

      setEmployeeProfileOverride: async (employeeKey, override, updatedBy) => {
        const normKey = normalizeEmployeeVisibilityKey(employeeKey);
        if (!normKey) return { synced: true, error: null };
        const nowIso = new Date().toISOString();
        const current = get().employeeProfileOverrides[normKey] || {};
        const merged: EmployeeProfileOverride = {
          ...current,
          ...override,
          updatedAt: nowIso,
          updatedBy: updatedBy || 'a.salif.dev@kas.sa',
        };
        set({
          employeeProfileOverrides: {
            ...get().employeeProfileOverrides,
            [normKey]: merged,
          },
        });
        notifyVisibilityUpdated();
        if (normKey.includes('@')) {
          void syncCloudVisibilityPermissions({
            targetEmail: normKey,
            profileOverride: merged as unknown as Record<string, unknown>,
          });
        }
        return upsertRemoteScopeRow(
          `PROFILE:${normKey}`,
          encodeProfileOverrideForRemote(merged),
          merged.updatedBy || 'a.salif.dev@kas.sa',
          nowIso,
          `تحديث بيانات الموظف (${normKey}) — المسمى: ${merged.titleAr || '-'} • القسم: ${merged.departmentId || '-'} • الشركة: ${merged.companyId || '-'}`
        );
      },

      setPersonalRule: (userId, hiddenIds) => {
        if (!userId) return;
        const clean = sanitizeHidden(hiddenIds);
        set({ personalRules: { ...get().personalRules, [userId]: clean } });
        appendPermissionsAuditLog(userId, `PERSONAL:${userId}`, `حفظ القائمة الشخصية (${clean.length} مخفي)`);
      },

      loadRemoteRules: async () => {
        const isTestMode =
          typeof import.meta !== 'undefined' &&
          Boolean(import.meta.env?.MODE === 'test' || (import.meta as any).env?.VITEST);
        if (isTestMode || !isSupabaseConfigured || isDummySupabase || isSupabaseCircuitOpen()) {
          set({ remoteLoaded: true });
          return;
        }
        if (
          typeof window !== 'undefined' &&
          (window as unknown as { __KAS_PAGE_UNLOADING__?: boolean }).__KAS_PAGE_UNLOADING__
        ) {
          return;
        }
        if (inFlightRemoteRulesPromise) {
          return inFlightRemoteRulesPromise;
        }
        if (
          get().remoteLoaded &&
          Date.now() - lastCompletedRemoteRulesAtMs < REMOTE_RULES_DEDUP_WINDOW_MS
        ) {
          return;
        }

        inFlightRemoteRulesPromise = (async () => {
          try {
            if (!hasActiveSupabaseAuthSession()) {
              await recoverSupabaseSessionFromEdgeOrGoogle().catch(() => null);
            }
            if (!hasActiveSupabaseAuthSession()) {
              return;
            }
            if (
              typeof window !== 'undefined' &&
              (window as unknown as { __KAS_PAGE_UNLOADING__?: boolean }).__KAS_PAGE_UNLOADING__
            ) {
              return;
            }
            let { data, error } = await supabase
              .from(REMOTE_TABLE)
              .select('scope, hidden_ids, updated_by, updated_at');
            if (error && isJwtOrAuthError(error.message)) {
              const rec = await recoverSupabaseSessionFromEdgeOrGoogle().catch(() => null);
              if (rec?.ok) {
                ({ data, error } = await supabase
                  .from(REMOTE_TABLE)
                  .select('scope, hidden_ids, updated_by, updated_at'));
              }
            }
            if (error || !Array.isArray(data)) {
              set({ remoteLoaded: true });
              return;
            }
            const nextOrg: Partial<Record<VisibilityScope, ScopeRule>> = { ...get().orgRules };
            const nextDept: Partial<Record<VisibilityDepartmentId, CustomAccessRule>> = {
              ...DEFAULT_DEPARTMENT_RULES,
              ...get().departmentRules,
            };
            const nextEmp: Record<string, CustomAccessRule> = { ...get().employeeRules };
            const nextProfiles: Record<string, EmployeeProfileOverride> = {
              ...get().employeeProfileOverrides,
            };
            const clearedKeys = get().clearedEmployeeKeys || {};

            for (const row of data as Array<{
              scope: string;
              hidden_ids: string[] | null;
              updated_by: string | null;
              updated_at: string | null;
            }>) {
              const rawScope = String(row.scope || '').trim();
              if (rawScope.toUpperCase().startsWith('PROFILE:')) {
                const profKey = rawScope.slice(8).trim().toLowerCase();
                if (profKey) {
                  const existingProf = nextProfiles[profKey];
                  if (isRemoteTimestampNewer(existingProf?.updatedAt, row.updated_at)) {
                    const decodedProf = decodeProfileOverrideFromRemote(
                      row.hidden_ids,
                      row.updated_at,
                      row.updated_by
                    );
                    if (decodedProf) {
                      nextProfiles[profKey] = decodedProf;
                    }
                  }
                }
                continue;
              }
              if (rawScope.toUpperCase().startsWith('DEPT:')) {
                const deptKey = rawScope.slice(5).toLowerCase() as VisibilityDepartmentId;
                if (VISIBILITY_DEPARTMENTS.some((d) => d.id === deptKey)) {
                  const existingDept = nextDept[deptKey];
                  if (isRemoteTimestampNewer(existingDept?.updatedAt, row.updated_at)) {
                    nextDept[deptKey] = decodeCustomRuleFromRemote(
                      row.hidden_ids,
                      row.updated_at,
                      row.updated_by
                    );
                  }
                }
                continue;
              }
              if (rawScope.toUpperCase().startsWith('EMP:')) {
                const empKey = rawScope.slice(4).trim().toLowerCase();
                if (empKey) {
                  const clearedAt = clearedKeys[empKey];
                  if (clearedAt && !isRemoteTimestampNewer(clearedAt, row.updated_at)) {
                    continue;
                  }
                  const existingEmp = nextEmp[empKey];
                  if (!isRemoteTimestampNewer(existingEmp?.updatedAt, row.updated_at)) {
                    continue;
                  }
                  const decoded = decodeCustomRuleFromRemote(
                    row.hidden_ids,
                    row.updated_at,
                    row.updated_by
                  );
                  if (decoded.hiddenIds.length === 0 && decoded.grantedIds.length === 0) {
                    delete nextEmp[empKey];
                  } else {
                    nextEmp[empKey] = decoded;
                  }
                }
                continue;
              }

              const upperScope = rawScope.toUpperCase() as VisibilityScope;
              if (!VISIBILITY_SCOPES.includes(upperScope)) continue;
              const existingOrg = nextOrg[upperScope];
              if (isRemoteTimestampNewer(existingOrg?.updatedAt, row.updated_at)) {
                nextOrg[upperScope] = {
                  hiddenIds: sanitizeHidden(row.hidden_ids || []),
                  updatedAt: row.updated_at || undefined,
                  updatedBy: row.updated_by || undefined,
                };
              }
            }
            lastCompletedRemoteRulesAtMs = Date.now();
            set({
              orgRules: nextOrg,
              departmentRules: nextDept,
              employeeRules: nextEmp,
              employeeProfileOverrides: nextProfiles,
              remoteLoaded: true,
            });
            notifyVisibilityUpdated();
          } catch {
            set({ remoteLoaded: true });
          } finally {
            inFlightRemoteRulesPromise = null;
          }
        })();

        return inFlightRemoteRulesPromise;
      },
    }),
    {
      name: 'ALSULAIM_MODULE_VISIBILITY_V1',
      partialize: (state) => ({
        orgRules: state.orgRules,
        departmentRules: state.departmentRules,
        employeeRules: state.employeeRules,
        clearedEmployeeKeys: state.clearedEmployeeKeys,
        employeeProfileOverrides: state.employeeProfileOverrides,
        personalRules: state.personalRules,
      }),
      merge: (persistedState: any, currentState) => ({
        ...currentState,
        ...(persistedState || {}),
        departmentRules: {
          ...DEFAULT_DEPARTMENT_RULES,
          ...(persistedState?.departmentRules || {}),
        },
        clearedEmployeeKeys: {
          ...(persistedState?.clearedEmployeeKeys || {}),
        },
        employeeProfileOverrides: {
          ...(persistedState?.employeeProfileOverrides || {}),
        },
      }),
    }
  )
);

// ───────────────────────────── Tree helpers ─────────────────────────────

export function collectDescendantIds(item: NavItem): string[] {
  const ids: string[] = [];
  const walk = (node: NavItem) => {
    (node.children || []).forEach((child) => {
      ids.push(child.id);
      walk(child);
    });
  };
  walk(item);
  return ids;
}

function collectHrefs(items: NavItem[], into: Set<string>): Set<string> {
  for (const item of items) {
    if (item.href) into.add(item.href);
    if (item.children) collectHrefs(item.children, into);
  }
  return into;
}

/**
 * Returns a copy of the menu with hidden items removed.
 * A section whose children are all hidden disappears entirely.
 */
export function filterNavTree(items: NavItem[], hidden: Set<string>): NavItem[] {
  const result: NavItem[] = [];
  for (const item of items) {
    const locked = LOCKED_NAV_IDS.has(item.id);
    if (hidden.has(item.id) && !locked) {
      // Keep locked descendants reachable even when their parent is hidden.
      const lockedChildren = (item.children || []).filter((c) => LOCKED_NAV_IDS.has(c.id));
      if (lockedChildren.length > 0) result.push({ ...item, children: lockedChildren });
      continue;
    }
    if (item.children && item.children.length > 0) {
      const children = filterNavTree(item.children, hidden);
      if (children.length === 0) continue;
      result.push({ ...item, children });
    } else {
      result.push(item);
    }
  }
  return result;
}

/** Hrefs that exist in the full menu (or extra hub aliases) that are no longer reachable after hiding. */
export function computeBlockedHrefs(
  fullMenu: NavItem[],
  hidden: Set<string>,
  grantedHrefs?: Set<string>
): Set<string> {
  if (hidden.size === 0) return new Set();
  const all = collectHrefs(fullMenu, new Set());
  const visible = collectHrefs(filterNavTree(fullMenu, hidden), new Set());
  const blocked = new Set<string>();
  all.forEach((href) => {
    if (
      !visible.has(href) &&
      !ALWAYS_ALLOWED_HREFS.has(href) &&
      href !== 'dashboard' &&
      href !== 'module-visibility' &&
      href !== 'settings' &&
      !grantedHrefs?.has(href)
    ) {
      blocked.add(href);
    }
  });
  hidden.forEach((hiddenId) => {
    const extras = EXTRA_BLOCKED_HREFS_BY_ID[hiddenId];
    if (extras) {
      extras.forEach((extraHref) => {
        if (!grantedHrefs?.has(extraHref)) {
          blocked.add(extraHref);
        }
      });
    }
  });
  return blocked;
}

export function resolveEffectiveHiddenIds(
  state: Pick<ModuleVisibilityState, 'orgRules' | 'personalRules'> &
    Partial<Pick<ModuleVisibilityState, 'departmentRules' | 'employeeRules'>>,
  companyScope: VisibilityScope | null,
  userId: string | null,
  context?: {
    departmentId?: string | null;
    employeeKey?: string | null;
  }
): Set<string> {
  const ids = new Set<string>(state.orgRules.ALL?.hiddenIds || []);
  if (companyScope && companyScope !== 'ALL') {
    (state.orgRules[companyScope]?.hiddenIds || []).forEach((id) => ids.add(id));
  }

  const deptId = String(context?.departmentId || '').toLowerCase() as VisibilityDepartmentId;
  if (deptId) {
    const deptRule = state.departmentRules?.[deptId] ?? DEFAULT_DEPARTMENT_RULES[deptId];
    if (deptRule) {
      deptRule.hiddenIds.forEach((id) => ids.add(id));
      deptRule.grantedIds.forEach((id) => ids.delete(id));
    }
  }

  const empKey = normalizeEmployeeVisibilityKey(context?.employeeKey);
  if (empKey && state.employeeRules?.[empKey]) {
    const empRule = state.employeeRules[empKey];
    empRule.grantedIds.forEach((id) => ids.delete(id));
    empRule.hiddenIds.forEach((id) => ids.add(id));
  }

  if (userId) {
    (state.personalRules[userId] || []).forEach((id) => ids.add(id));
  }
  return ids;
}

/**
 * Resolves the complete effective visibility (hidden IDs, granted IDs, granted hrefs, blocked hrefs, visibleMenu)
 * for any corporate employee (`user`), honoring Org -> Department -> Per-Employee (Abdulrahman's overrides) -> Personal.
 */
export function resolveUserVisibilityAccess(
  arg1:
    | NavItem[]
    | Pick<ModuleVisibilityState, 'orgRules' | 'departmentRules' | 'employeeRules' | 'personalRules'>,
  arg2?:
    | {
        id?: string | null;
        email?: string | null;
        username?: string | null;
        company_id?: string | null;
        department_id?: string | null;
        role?: string | null;
      }
    | NavItem[]
    | null,
  arg3?:
    | string
    | {
        id?: string | null;
        email?: string | null;
        username?: string | null;
        company_id?: string | null;
        department_id?: string | null;
        role?: string | null;
      }
    | null,
  stateOverride?: Pick<
    ModuleVisibilityState,
    'orgRules' | 'departmentRules' | 'employeeRules' | 'personalRules'
  >
): {
  hiddenIds: Set<string>;
  grantedIds: Set<string>;
  grantedHrefs: Set<string>;
  blockedHrefs: Set<string>;
  visibleMenu: NavItem[];
} {
  const isFirstArgMenu = Array.isArray(arg1);
  const fullMenu: NavItem[] = isFirstArgMenu
    ? (arg1 as NavItem[])
    : Array.isArray(arg2)
    ? (arg2 as NavItem[])
    : [];
  const user = (isFirstArgMenu ? arg2 : arg3) as {
    id?: string | null;
    email?: string | null;
    username?: string | null;
    company_id?: string | null;
    department_id?: string | null;
    role?: string | null;
  } | null;
  const activeCompanyId = isFirstArgMenu && typeof arg3 === 'string' ? arg3 : null;
  const state =
    (!isFirstArgMenu
      ? (arg1 as Pick<
          ModuleVisibilityState,
          'orgRules' | 'departmentRules' | 'employeeRules' | 'personalRules'
        >)
      : stateOverride) || useModuleVisibilityStore.getState();
  const rawComp =
    user?.company_id && user.company_id !== 'all'
      ? user.company_id
      : activeCompanyId || null;
  const upperComp = String(rawComp || '').toUpperCase() as VisibilityScope;
  const companyScope = VISIBILITY_SCOPES.includes(upperComp) ? upperComp : null;

  const deptId = String(user?.department_id || '').toLowerCase() as VisibilityDepartmentId;
  const empKey = normalizeEmployeeVisibilityKey(user);

  const hiddenIds = resolveEffectiveHiddenIds(state, companyScope, user?.id || null, {
    departmentId: deptId,
    employeeKey: empKey,
  });

  const rawGranted = new Set<string>();
  const deptRule = deptId ? state.departmentRules?.[deptId] ?? DEFAULT_DEPARTMENT_RULES[deptId] : undefined;
  if (deptRule) {
    deptRule.grantedIds.forEach((id) => rawGranted.add(id));
  }
  const empRule = empKey ? state.employeeRules?.[empKey] : undefined;
  if (empRule) {
    empRule.grantedIds.forEach((id) => rawGranted.add(id));
    empRule.hiddenIds.forEach((id) => rawGranted.delete(id));
  }

  // Expand granted parent departments to their non-hidden children, and unhide parent department if a child is granted!
  const expandedGrantedIds = new Set<string>(rawGranted);
  const grantedHrefs = new Set<string>();
  const addCompanionHrefsForGrant = (idOrHref?: string | null) => {
    if (!idOrHref) return;
    const aliasHrefs = COMPANION_GRANTED_HREFS_BY_ID[idOrHref];
    if (aliasHrefs && !idOrHref.startsWith('dept-')) {
      aliasHrefs.forEach((h) => {
        if (!empRule?.hiddenIds.includes(h)) grantedHrefs.add(h);
      });
    }
  };
  rawGranted.forEach((gId) => {
    addCompanionHrefsForGrant(gId);
  });

  for (const section of fullMenu) {
    const sectionChildren = section.children || [];
    if (rawGranted.has(section.id)) {
      hiddenIds.delete(section.id);
      if (section.href && !hiddenIds.has(section.id)) {
        grantedHrefs.add(section.href);
        addCompanionHrefsForGrant(section.href);
      }
      for (const child of sectionChildren) {
        const explicitlyHiddenByEmp =
          empRule?.hiddenIds.includes(child.id) ||
          Boolean(child.href && empRule?.hiddenIds.includes(child.href));
        if (!explicitlyHiddenByEmp) {
          hiddenIds.delete(child.id);
          expandedGrantedIds.add(child.id);
          addCompanionHrefsForGrant(child.id);
          if (child.href) {
            grantedHrefs.add(child.href);
            addCompanionHrefsForGrant(child.href);
          }
        }
      }
    } else {
      let anyChildGranted = false;
      for (const child of sectionChildren) {
        if (rawGranted.has(child.id)) {
          anyChildGranted = true;
          hiddenIds.delete(child.id);
          expandedGrantedIds.add(child.id);
          addCompanionHrefsForGrant(child.id);
          if (child.href) {
            grantedHrefs.add(child.href);
            addCompanionHrefsForGrant(child.href);
          }
        }
      }
      if (anyChildGranted) {
        // Ensure parent accordion container stays visible so the employee can reach their granted child page!
        hiddenIds.delete(section.id);
      }
      if (sectionChildren.length === 0 && rawGranted.has(section.id) && section.href) {
        grantedHrefs.add(section.href);
        addCompanionHrefsForGrant(section.href);
      }
    }
  }

  // Enforce strict executive-analytics allowlist inside visibility resolution:
  // Non-allowlisted employees can never unlock group-wide analytics/KPIs/monitoring via grants.
  const canViewExecAnalytics = isExecutiveAnalyticsViewerEmail(user?.email);
  if (!canViewExecAnalytics) {
    EXECUTIVE_ANALYTICS_TABS.forEach((execHref) => {
      grantedHrefs.delete(execHref);
    });
    for (const section of fullMenu) {
      const children = section.children || [];
      if (children.length === 0 && section.href && EXECUTIVE_ANALYTICS_TABS.has(section.href)) {
        hiddenIds.add(section.id);
        expandedGrantedIds.delete(section.id);
      }
      for (const child of children) {
        if (child.href && EXECUTIVE_ANALYTICS_TABS.has(child.href)) {
          hiddenIds.add(child.id);
          expandedGrantedIds.delete(child.id);
        }
      }
    }
  }

  // Strict isolation for Executive Interview System (Khalid, Nasser, Hani ONLY — blocked from HR & all others)
  const canViewExecInterviews = canAccessExecutiveInterviews(user?.email);
  if (!canViewExecInterviews) {
    EXECUTIVE_INTERVIEW_EXCLUSIVE_TABS.forEach((href) => {
      grantedHrefs.delete(href);
    });
    for (const section of fullMenu) {
      for (const child of section.children || []) {
        if (child.href && EXECUTIVE_INTERVIEW_EXCLUSIVE_TABS.has(child.href)) {
          hiddenIds.add(child.id);
          expandedGrantedIds.delete(child.id);
        }
      }
    }
  }

  // Also map any direct leaf items hidden individually into blockedHrefs
  const visibleMenu = filterNavTree(fullMenu, hiddenIds);
  const visibleHrefs = collectHrefs(visibleMenu, new Set());
  const blockedHrefs = computeBlockedHrefs(fullMenu, hiddenIds, grantedHrefs);
  for (const section of fullMenu) {
    if (
      hiddenIds.has(section.id) &&
      section.href &&
      !visibleHrefs.has(section.href) &&
      !grantedHrefs.has(section.href) &&
      !ALWAYS_ALLOWED_HREFS.has(section.href)
    ) {
      if (section.href !== 'dashboard' && section.href !== 'module-visibility') {
        blockedHrefs.add(section.href);
      }
    }
    for (const child of section.children || []) {
      const childExplicitlyHidden =
        hiddenIds.has(child.id) || Boolean(child.href && hiddenIds.has(child.href));
      const parentHiddenOnly = hiddenIds.has(section.id) && !childExplicitlyHidden;
      if (
        (childExplicitlyHidden || (parentHiddenOnly && !visibleHrefs.has(child.href || ''))) &&
        child.href &&
        !grantedHrefs.has(child.href) &&
        !ALWAYS_ALLOWED_HREFS.has(child.href) &&
        child.href !== 'dashboard' &&
        child.href !== 'module-visibility'
      ) {
        blockedHrefs.add(child.href);
      }
    }
  }

  // Safety invariant: Visibility controllers can never be blocked from `module-visibility`
  if (isVisibilityControllerUser(user)) {
    blockedHrefs.delete('module-visibility');
    if (canViewExecAnalytics) {
      blockedHrefs.delete('dashboard');
    }
  }

  return {
    hiddenIds,
    grantedIds: expandedGrantedIds,
    grantedHrefs,
    blockedHrefs,
    visibleMenu,
  };
}

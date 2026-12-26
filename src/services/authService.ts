import {
  supabase,
  isSupabaseConfigured,
  isDummySupabase,
  isSupabaseCircuitOpen,
  hasActiveSupabaseAuthSession,
  supabaseConfigError,
  clearStaleSupabaseAuthStorage,
} from './supabaseClient';
import { queryClient } from '../lib/queryClient';
import { erpIndexedStorage } from './storage/erpIndexedStorage';
import { multiTierCacheEngine } from './edgePerformanceAndDatabaseEngine';
import {
  isFirebaseConfigured,
  signInWithGoogleFirebase,
  signOutFirebase,
  VERIFIED_FIREBASE_GOOGLE_ACCOUNTS,
  cacheGoogleProfile,
  getCachedGoogleProfile,
} from './firebaseClient';
import { DEMO_AUTH_ENABLED, DEMO_QUICK_LOGIN_SECRET } from '../config/authMode';
import {
  registerUserBiometric,
  verifyAuthorizedUserBiometricLogin,
  type RegisteredBiometricCredential,
} from './webAuthnBiometricService';
import {
  KAS_ALLOWED_EMPLOYEES,
  EXCLUDED_KAS_EMAILS,
  findAllowedKasEmployee,
  getExcludedEmailReason,
  type KasAllowedEmployee,
} from '../config/kasAllowedEmails';
import {
  KAS_EMPLOYEE_PASSWORD_HASHES,
  computeKasPasswordDigest,
  verifyKasEmployeePassword,
  verifyInitialOrActiveKasPassword,
  validateStrongPasswordPolicy,
  generateStrongClientPassword,
  saveCustomEmployeePassword,
} from '../config/kasEmployeePasswordHashes';
import { SIDEBAR_MENU } from '../data/sidebarMenu';
import { decryptStoragePayload, encryptStoragePayload } from '../utils/securitySanitizers';
import {
  ensureSupabaseSession,
  ensureSupabaseSessionFromGoogleToken,
  fetchCloudHrEmployeeCredentials,
  provisionHrEmployeeAuthAccount,
  recoverSupabaseSessionFromEdgeOrGoogle,
  syncServerGoogleBinding,
} from './supabaseSessionBridge';
import { resolvePortalContextFromHostname } from '../config/kasErpDomainConfig';
import {
  resolveUserVisibilityAccess,
  isVisibilityControllerUser,
  getEmployeeProfileOverride,
  useModuleVisibilityStore,
} from './moduleVisibility';
import {
  EXECUTIVE_ANALYTICS_VIEWERS,
  EXECUTIVE_ANALYTICS_TABS,
  EXECUTIVE_INTERVIEW_EXCLUSIVE_TABS,
  KAS_COMPANY_EXECUTIVE_VIEWERS,
  KHALID_ALLOWED_ANALYTICS_TABS,
  canExecutiveAccessKasCompany,
  canAccessExecutiveInterviews,
  isExecutiveAnalyticsViewerEmail,
  isKhalidAnalyticsOnlyUser,
} from '../config/executiveAnalyticsAccess';
import {
  verifyExternalAgencyCredentials,
  verifyExternalAgencyCredentialsAsync,
  getExternalAgencyAccountsSync,
} from './externalAgencyMasterService';
import {
  MOATH_EXCLUSIVE_CRM_AND_CLIENTS_TABS,
  canAccessMarketingAndClientsDomain,
  getAuthorizedAlSafeer22TablesForUser,
} from './employeeDataScopeEngine';

export {
  KAS_ALLOWED_EMPLOYEES,
  EXCLUDED_KAS_EMAILS,
  findAllowedKasEmployee,
  getExcludedEmailReason,
  type KasAllowedEmployee,
  KAS_EMPLOYEE_PASSWORD_HASHES,
  computeKasPasswordDigest,
  verifyKasEmployeePassword,
  verifyInitialOrActiveKasPassword,
  validateStrongPasswordPolicy,
  generateStrongClientPassword,
  saveCustomEmployeePassword,
  EXECUTIVE_ANALYTICS_VIEWERS,
  EXECUTIVE_ANALYTICS_TABS,
  KAS_COMPANY_EXECUTIVE_VIEWERS,
  KHALID_ALLOWED_ANALYTICS_TABS,
  canExecutiveAccessKasCompany,
  isKhalidAnalyticsOnlyUser,
};

export type DepartmentId =
  | 'finance'
  | 'recruitment'
  | 'rental'
  | 'ats'
  | 'hr'
  | 'crm'
  | 'shelter'
  | 'logistics'
  | 'tenders'
  | 'executive';

export interface DepartmentDefinition {
  id: DepartmentId;
  nameAr: string;
  nameEn: string;
  emoji: string;
  badgeText: string;
  defaultTab: string;
  defaultTabTitle: string;
  descriptionAr: string;
  allowedSections: string[];
  allowedTabs: string[];
}

export const CORPORATE_DEPARTMENTS: Record<DepartmentId, DepartmentDefinition> = {
  finance: {
    id: 'finance',
    nameAr: 'قسم الإدارة المالية والمحاسبة العامة',
    nameEn: 'Financial Control & General Accounting',
    emoji: '',
    badgeText: 'المالية والمحاسبة',
    defaultTab: 'smacc-accounting',
    defaultTabTitle: 'النظام المالي والمحاسبي الموحد',
    descriptionAr: 'الأستاذ العام، سندات القبض والصرف، البنوك والخزائن، الفوترة الضريبية ZATCA، ومراكز التكلفة.',
    allowedSections: ['finance-section', 'financial-requests-group'],
    allowedTabs: [
      'smacc-accounting',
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
      'finance-home',
      'finance',
      'finance-erp',
      'ifrs-engine',
      'chart-accounts',
      'general-ledger',
      'journals',
      'period-closing',
      'receipt-vouchers',
      'payment-vouchers',
      'vouchers',
      'receipts',
      'banks-boxes',
      'bank-reconciliation',
      'musaned-escrow',
      'alsafeer-22-vault',
      'contract-clearances-profit',
      'worker-salaries-installments',
      'commissions-productivity',
      'warranty-quality-refunds',
      'custom-templates-reports',
      'archive-migration-wizard',
      'suppliers-agents',
      'odoo-accounting',
      'cost-centers',
      'invoices',
      'universal-extractor',
      'zatca',
      'zatca-phase2',
      'zatca-settings',
      'shared-bills',
      'vat-declaration',
      'tax-returns',
      'trial-balance',
      'income-statement',
      'balance-sheet',
      'cash-flow-statement',
      'cash-flow',
      'account-statements',
      'opening-balances',
      'ar-aging',
      'ap-aging',
      'aging',
      'credit-debit-notes',
      'eosb-zakat',
      'financial-ratios',
      'payment-terms',
      'fiscal-positions',
      'reconciliation-models',
      'budget',
      'smacc-inventory',
      'smacc-inventory-assets',
      'smacc-employees',
      'smacc-hr-settings',
      'smacc-modules',
      'sales-collectors',
      'financial-requests',
      'cash-custody',
      'custodies',
      'all-fin-requests',
      'create-fin-request',
      'petty-cash',
      'agent-accounts',
      'financial-reports',
      'data-import',
      'gov-integrations',
      'government-hub',
      'gov-integration-hub',
      'hr-accruals',
      'hr-expenses',
      'hr-cards-rollover',
      'hr-arrears-b2b',
      'employee-housing',
      'hr-employee-housing',
      'staff-housing',
      'corporate-mail',
      'profile',
    ],
  },
  recruitment: {
    id: 'recruitment',
    nameAr: 'قسم الاستقدام وعقود مساند والتأشيرات',
    nameEn: 'Recruitment, Musaned Contracts & Visas',
    emoji: '',
    badgeText: 'الاستقدام ومساند',
    defaultTab: 'recruitment-contracts',
    defaultTabTitle: 'عقود الاستقدام الموثقة (مساند)',
    descriptionAr: 'إدارة عقود الاستقدام، طلبات الحجز، تفاويض إنجاز، نقل الخدمات، ورحلات الوصول.',
    allowedSections: [
      'operations-section',
      'recruitment-group',
      'orders-group',
      'ingaz-group',
      'transfer-group',
      'logistics-group',
    ],
    allowedTabs: [
      'contract-management-system',
      'alsafeer-22-vault',
      'mediation-offers-pricing',
      'granular-followup-11',
      'agent-transmittals',
      'contract-19-dossier',
      'custom-templates-reports',
      'warranty-quality-refunds',
      'worker-360-dossier',
      'ministry-labor-cases',
      'saudi-sms-gateways',
      'active-contracts-report',
      'recruitment-contracts',
      'create-contract',
      'current-contracts',
      'completed-contracts',
      'returned-contracts',
      'cvs-recruitment',
      'cvs-reserved',
      'dispatches',
      'contract-extension-requests',
      'contract-return-requests',
      'musaned-pipeline',
      'musaned-sync',
      'musaned-master-plan',
      'musaned-plan',
      'musaned-integration-plan',
      'contract-insurance',
      'trial-period-90',
      'orders',
      'all-orders',
      'new-orders',
      'in-progress-orders',
      'contracted-orders',
      'incomplete-orders',
      'urgent-orders',
      'create-order',
      'professional-requests',
      'special-requests',
      'renew-contracts',
      'known-service',
      'contact-requests',
      'ingaz',
      'create-ingaz',
      'ingaz-delegations',
      'chamber-commerce',
      'visa-issuance',
      'sponsorship-transfer',
      'ewaa-portal',
      'housing-portal',
      'ewaa-operations',
      'transfer-requests',
      'web-transfer-requests',
      'trial-period',
      'transferred-done',
      'transfer-contract-terms',
      'travel',
      'arrival-flights',
      'deportation-flights',
      'deportation-travel',
      'logistics',
      'airport-reception',
      'fleet-movement',
      'arrival-matrix',
      'worker-handover-schedules',
      'driver-trips',
      'ansam-intercity',
      'amyal-tickets',
      'fleet-vehicles',
      'fleet-compliance',
      'fleet-maintenance',
      'group-dispatch',
      'recruitment-reports',
      'corporate-mail',
      'profile',
    ],
  },
  rental: {
    id: 'rental',
    nameAr: 'قسم التأجير والتشغيل المرن',
    nameEn: 'Flexible Rental & Operations Department',
    emoji: '',
    badgeText: 'التأجير والتشغيل',
    defaultTab: 'rent-contracts',
    defaultTabTitle: 'عقود التأجير والتشغيل المرن',
    descriptionAr: 'إدارة عقود التأجير الشهرية وبالساعة، الباقات والأسعار، السائقين والعاملات، والتسليم.',
    allowedSections: ['operations-section', 'rent-group', 'orders-group'],
    allowedTabs: [
      'rent-contracts',
      'rental-13-sla',
      'rental-collection-renewal',
      'contract-clearances-profit',
      'worker-salaries-installments',
      'custom-templates-reports',
      'create-rent',
      'all-rent-contracts',
      'rental-orders',
      'active-rent',
      'transferred-rent',
      'completed-rent',
      'rent-contract-terms',
      'rental-drivers',
      'rental-domestic',
      'rent-packages',
      'fleet-movement',
      'arrival-matrix',
      'worker-handover-schedules',
      'driver-trips',
      'ansam-intercity',
      'amyal-tickets',
      'fleet-vehicles',
      'fleet-compliance',
      'fleet-maintenance',
      'cvs-rental',
      'rental-cvs',
      'orders',
      'create-order',
      'corporate-mail',
      'profile',
    ],
  },
  ats: {
    id: 'ats',
    nameAr: 'قسم التوظيف والسير الذاتية والوكلاء',
    nameEn: 'Talent Acquisition, CVs & Foreign Agencies',
    emoji: '',
    badgeText: 'التوظيف والوكلاء',
    defaultTab: 'cvs-recruitment',
    defaultTabTitle: 'بنك السير الذاتية والوكلاء الخارجيين',
    descriptionAr: 'فرز وتدقيق السير الذاتية، استقطاب الكفاءات، وإدارة المكاتب والوكلاء الخارجيين.',
    allowedSections: ['operations-section', 'cvs-group', 'offices-group'],
    allowedTabs: [
      'contract-management-system',
      'alsafeer-22-vault',
      'mediation-offers-pricing',
      'granular-followup-11',
      'agent-transmittals',
      'contract-19-dossier',
      'custom-templates-reports',
      'warranty-quality-refunds',
      'worker-360-dossier',
      'ministry-labor-cases',
      'saudi-sms-gateways',
      'active-contracts-report',
      'ats-pipeline',
      'transactions-followup',
      'agent-transmittals',
      'granular-followup-11',
      'worker-360-dossier',
      'archive-migration-wizard',
      'create-cv',
      'cvs-recruitment',
      'cvs-rental',
      'rental-cvs',
      'cvs-backout',
      'cvs-deleted',
      'cvs-pending',
      'cvs-reserved',
      'cvs',
      'offices',
      'offices-list',
      'office-list',
      'add-office',
      'office-transfers',
      'agent-accounts',
      'external-offices',
      'suppliers-agents',
      'foreign-agency-portal',
      'agency-portal',
      'agent-portal',
      'agent-imports',
      'ingaz',
      'ingaz-delegations',
      'travel',
      'arrival-flights',
      'airport-reception',
      'fleet-movement',
      'arrival-matrix',
      'worker-handover-schedules',
      'ansam-intercity',
      'amyal-tickets',
      'data-import',
      'sent-messages',
      'corporate-mail',
      'profile',
    ],
  },
  hr: {
    id: 'hr',
    nameAr: 'قسم الموارد البشرية والرواتب (HR & WPS)',
    nameEn: 'Human Resources & Payroll Protection (WPS)',
    emoji: '',
    badgeText: 'الموارد البشرية والرواتب',
    defaultTab: 'employees',
    defaultTabTitle: 'إدارة الموارد البشرية ومسير الرواتب (WPS)',
    descriptionAr: 'سجل الموظفين، مسير الرواتب وحماية الأجور، الحضور والانصراف، الإجازات، ونهاية الخدمة.',
    allowedSections: ['hr-section'],
    allowedTabs: [
      'branch-departments',
      'branches',
      'employees',
      'employee-list',
      'add-employee',
      'employee-housing',
      'hr-employee-housing',
      'staff-housing',
      'maids-hr',
      'payroll',
      'payrolls',
      'wps',
      'wps-generator',
      'salary',
      'salaries',
      'hr',
      'attendances',
      'leave-requests',
      'employee-advances',
      'custodies',
      'employee-sanctions',
      'employee-permissions',
      'employee-rewards',
      'employee-promotions',
      'end-of-service',
      'hr-leaves',
      'hr-contracts',
      'hr-eosb',
      'gosi-insurance',
      'gosi-integration',
      'compliance-radar',
      'nitaqat',
      'hr-alerts-compliance',
      'hr-smart-alerts',
      'hr-org-muqeem',
      'hr-talent-360',
      'hr-welcome-signage',
      'welcome-screens',
      'signage-screens',
      'network-biometrics',
      'biometric-devices',
      'hr-shifts-overtime',
      'hr-helpdesk-circulars',
      'hr-arrears-b2b',
      'hr-cards-rollover',
      'hr-workflows-pulse',
      'hr-interview-scheduler',
      'interview-scheduler',
      'hr-interviews',
      'reem-hr-emails',
      'hr-official-emails',
      'corporate-mail',
      'legal-compliance',
      'ess-self-service',
      'profile',
    ],
  },
  crm: {
    id: 'crm',
    nameAr: 'قسم المبيعات وخدمة العملاء والشكاوى',
    nameEn: 'CRM, Sales & Customer Relations Department',
    emoji: '',
    badgeText: 'العملاء والشكاوى',
    defaultTab: 'clients',
    defaultTabTitle: 'إدارة العملاء والمبيعات والشكاوى (CRM)',
    descriptionAr: 'سجل العملاء، بوابة المستفيدين، معالجة الشكاوى والتعويضات، والتواصل المؤسسي.',
    allowedSections: ['crm-section', 'operations-section', 'complaints-group', 'messages-section'],
    allowedTabs: [
      'kas-car-showroom',
      'kas-imal',
      'kas-commercial',
      'crm-marketing-hub',
      'marketing-campaigns',
      'crm-leads-pipeline',
      'marketing-studio',
      'crm-promos-referrals',
      'csat-surveys',
      'clients',
      'client-list',
      'new-client',
      'black-list',
      'client-blacklist',
      'client-categories',
      'crm',
      'client-portal',
      'clients-portal',
      'unified-communication',
      'website-visitors',
      'visitors',
      'whatsapp-inbox',
      'whatsapp-dispatch',
      'messages',
      'sent-messages',
      'sms-dispatch',
      'branch-communication',
      'group-dispatch',
      'complaints',
      'alsafeer-22-vault',
      'ministry-labor-cases',
      'saudi-sms-gateways',
      'mediation-offers-pricing',
      'contract-19-dossier',
      'commissions-productivity',
      'complaints-list',
      'create-complaint',
      'complaint-types',
      'compensation-claims',
      'sales-reports',
      'corporate-mail',
      'unified-communication',
      'profile',
    ],
  },
  shelter: {
    id: 'shelter',
    nameAr: 'قسم الإيواء والتسكين والإعاشة والترحيل',
    nameEn: 'Shelter, Housing & Welfare Operations (HRSD)',
    emoji: '',
    badgeText: 'الإيواء والتسكين',
    defaultTab: 'shelter-suite',
    defaultTabTitle: 'منظومة مراكز الإيواء والتسكين والرعاية (HRSD)',
    descriptionAr: 'إدارة الغرف والأسرة، التسكين والاستلام، الإعاشة اليومية، وإجراءات الترحيل النظامي.',
    allowedSections: ['operations-section', 'shelter-group', 'logistics-group'],
    allowedTabs: [
      'ewaa-portal',
      'housing-portal',
      'ewaa-operations',
      'shelter-suite',
      'shelter-portal',
      'shelter-housing-suite',
      'shelter',
      'create-shelter',
      'inside-shelter',
      'outside-shelter',
      'available-transfer',
      'deportation-stage',
      'alsafeer-22-vault',
      'shelter-staff-facility-docs',
      'worker-360-dossier',
      'shelter-places',
      'room-management',
      'food-catering',
      'shelter-records',
      'shelter-classic',
      'travel',
      'arrival-flights',
      'airport-reception',
      'deportation-flights',
      'deportation-travel',
      'fleet-movement',
      'arrival-matrix',
      'worker-handover-schedules',
      'driver-trips',
      'ansam-intercity',
      'amyal-tickets',
      'fleet-vehicles',
      'fleet-compliance',
      'fleet-maintenance',
      'corporate-mail',
      'profile',
    ],
  },
  logistics: {
    id: 'logistics',
    nameAr: 'قسم الحركة واللوجستيات وإدارة الأسطول',
    nameEn: 'Movement, Logistics & Fleet Operations Department',
    emoji: '',
    badgeText: 'الحركة واللوجستيات',
    defaultTab: 'fleet-movement',
    defaultTabTitle: 'منظومة الحركة واللوجستيات وإدارة الأسطول',
    descriptionAr: 'إدارة رحلات الوصول واستقبال المطارات، أوامر حركة السائقين والمناديب، النقل الجماعي (أنسام الرحيل)، تذاكر أميال، وحصر وصيانة الأسطول.',
    allowedSections: ['logistics-group', 'dept-9-logistics'],
    allowedTabs: [
      'fleet-movement',
      'fleet-movement-hub',
      'arrival-matrix',
      'travel',
      'arrival-flights',
      'deportation-flights',
      'deportation-travel',
      'logistics',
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
      'corporate-mail',
      'profile',
    ],
  },
  tenders: {
    id: 'tenders',
    nameAr: 'قسم المنافسات وجداول الكميات والمشتريات (اعتماد)',
    nameEn: 'Etimad Tenders, BOQ & Procurement Department',
    emoji: '',
    badgeText: 'منافسات اعتماد BOQ',
    defaultTab: 'kas-suite',
    defaultTabTitle: 'منظومة منافسات اعتماد وجداول الكميات (KAS)',
    descriptionAr: 'إدارة منافسات منصة اعتماد، تسعير جداول الكميات BOQ، الضمانات البنكية، وسجل الموردين.',
    allowedSections: ['governance-section'],
    allowedTabs: [
      'kas-suite',
      'kas-portal',
      'kas-standalone',
      'kas-company',
      'kas-exact-sheets',
      'kas-replica-tables',
      'kas-warehouse',
      'kas-wms',
      'warehouse-wms',
      'tenders-boq',
      'tenders',
      'boq',
      'kas-tenders',
      'boq-analytics',
      'kas-etmad',
      'kas-etmad-cloud',
      'etmad-cloud',
      'etmad',
      'kas-cloud-suite',
      'gov-integrations',
      'government-hub',
      'gov-integration-hub',
      'corporate-mail',
      'profile',
    ],
  },
  executive: {
    id: 'executive',
    nameAr: 'الإدارة التنفيذية والرقابة الشاملة للمجموعة',
    nameEn: 'Group Executive Command & Governance',
    emoji: '',
    badgeText: 'الإدارة التنفيذية العليا',
    defaultTab: 'dashboard',
    defaultTabTitle: 'الرئيسية ولوحة القيادة التنفيذية للمجموعة',
    descriptionAr: 'إشراف كامل على كافة الشركات والأقسام، التقارير الختامية، والحوكمة والصلاحيات.',
    allowedSections: ['*'],
    allowedTabs: ['*'],
  },
};

export interface UserProfile {
  id: string;
  username: string;
  full_name: string;
  email: string;
  role: string;
  branch: string;
  avatar_url?: string;
  company_id?: string;
  department_id?: DepartmentId;
  department_name_ar?: string;
  default_tab?: string;
  default_tab_title?: string;
  allowed_tabs_override?: string[];
  extra_allowed_departments?: DepartmentId[];
  linked_google_email?: string;
  authenticated_via?:
    | 'strong_password'
    | 'approved_google'
    | 'supabase'
    | 'webauthn_biometric'
    | 'external_agency_key';
  account_type?: 'corporate_staff' | 'external_agency';
  agency_id?: string;
  agency_name?: string;
  authorized_companies?: string[];
  status?: string;
  created_at?: string;
}

export interface AuthState {
  user: UserProfile | null;
  session: any;
  loading: boolean;
  error: string | null;
}

export type MfaRequirement = 'none' | 'verify' | 'enroll';

/** MFA is optional unless explicitly forced via VITE_REQUIRE_MFA=true */
export const MFA_REQUIRED: boolean = import.meta.env.VITE_REQUIRE_MFA === 'true';

export interface TotpEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
  uri: string;
}

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 2 * 60 * 1000;

interface LoginAttemptRecord {
  attempts: number;
  lockedUntil: number | null;
}

const loginAttemptTracker = new Map<string, LoginAttemptRecord>();

function checkThrottle(email: string): { blocked: boolean; remainingSeconds?: number } {
  const record = loginAttemptTracker.get(email);
  if (!record?.lockedUntil) return { blocked: false };
  if (Date.now() < record.lockedUntil) {
    return { blocked: true, remainingSeconds: Math.ceil((record.lockedUntil - Date.now()) / 1000) };
  }
  loginAttemptTracker.delete(email);
  return { blocked: false };
}

function recordFailedAttempt(email: string): void {
  const record = loginAttemptTracker.get(email) || { attempts: 0, lockedUntil: null };
  record.attempts += 1;
  if (record.attempts >= MAX_LOGIN_ATTEMPTS) {
    record.lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
  }
  loginAttemptTracker.set(email, record);
}

function clearFailedAttempts(email: string): void {
  loginAttemptTracker.delete(email);
}

export interface CompanyAuthMetadata {
  code: string;
  nameAr: string;
  domain: string;
  emoji: string;
}

export const COMPANY_AUTH_METADATA: Record<string, CompanyAuthMetadata> = {
  SAF: {
    code: 'SAF',
    nameAr: 'شركة السفير الماسي للاستقدام',
    domain: 'kas.sa',
    emoji: '',
  },
  YAQ: {
    code: 'YAQ',
    nameAr: 'شركة ياقوت نجد لتشغيل الكوادر والتأجير',
    domain: 'kas.sa',
    emoji: '',
  },
  TOP: {
    code: 'TOP',
    nameAr: 'شركة توباز للاستقدام',
    domain: 'kas.sa',
    emoji: '',
  },
  KAS: {
    code: 'KAS',
    nameAr: 'شركة كاس للتجارة والمنافسات (نظام تجاري مستقل)',
    domain: 'kas.sa',
    emoji: '',
  },
  DAR: {
    code: 'DAR',
    nameAr: 'دار الرواد لمراكز الإيواء والخدمات اللوجستية',
    domain: 'kas.sa',
    emoji: '',
  },
  ALL: {
    code: 'all',
    nameAr: 'الإدارة المركزية لمجموعة خالد السليم القابضة',
    domain: 'kas.sa',
    emoji: '',
  },
};

export interface StaffDirectoryEntry {
  id: string;
  username: string;
  email: string;
  full_name: string;
  nameEn?: string;
  role: string;
  company_id: 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR' | 'all';
  department_id: DepartmentId;
  default_tab?: string;
  default_tab_title?: string;
  allowed_tabs_override?: string[];
  extra_allowed_departments?: DepartmentId[];
  suffixCode?: string;
  branch: string;
  badgeEmoji: string;
  avatar_url?: string;
  provisioned_by_hr?: boolean;
}

/**
 * Official Unified Staff Directory for Direct Department-Scoped Login:
 * Any employee logging in through the Single Unified Login Portal is routed strictly
 * to their company (`company_id`) and their specific department (`department_id`).
 */
export const CORPORATE_STAFF_DIRECTORY: StaffDirectoryEntry[] = [
  // ─── 0. القائمة الرسمية المعتمدة لموظفي مجموعة خالد السليم (@kas.sa — 68 حساباً معتمداً) ────
  ...KAS_ALLOWED_EMPLOYEES.map((emp) => ({
    id: emp.id,
    username: emp.username,
    email: emp.email,
    full_name: emp.nameAr,
    nameEn: emp.nameEn,
    role: emp.titleAr,
    company_id: emp.company_id,
    department_id: emp.department_id,
    default_tab: emp.defaultTab,
    default_tab_title: emp.defaultTabTitle,
    allowed_tabs_override: emp.allowedTabsOverride,
    extra_allowed_departments: emp.extraAllowedDepartments,
    suffixCode: emp.suffixCode,
    branch: emp.branch,
    badgeEmoji: '',
  })),
  // لا توجد حسابات أخرى: الدخول مقصور على القائمة الرسمية (ايميلات_الموظفين.xlsx)
];

const USERNAME_EMAIL_ALIASES: Record<string, string> = {
  'khalid': 'khalid@kas.sa',
  'khalid@kas.sa': 'khalid@kas.sa',
  'hani': 'hani@kas.sa',
  'hani@kas.sa': 'hani@kas.sa',
  'h.alsalim': 'hani@kas.sa',
  'h.alsalim@kas.sa': 'hani@kas.sa',
  'hr': 'hr@kas.sa',
  'hr@kas.sa': 'hr@kas.sa',
  'careers': 'careers@kas.sa',
  'careers@kas.sa': 'careers@kas.sa',
  'a.salif.dev': 'a.salif.dev@kas.sa',
  'a.salif.dev@kas.sa': 'a.salif.dev@kas.sa',
};


export interface ApprovedGoogleAccountBinding {
  kasEmail: string;
  googleEmail: string;
  employeeId: string;
  employeeNameAr: string;
  roleAr: string;
  companyId: 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR' | 'all';
  departmentId: DepartmentId;
  googleDisplayName?: string;
  googlePhotoUrl?: string;
  approvedAt: string;
}

const APPROVED_GOOGLE_BINDINGS_KEY = 'ALSULAIM_APPROVED_GOOGLE_BINDINGS_V1';

export function getApprovedGoogleBindings(): ApprovedGoogleAccountBinding[] {
  try {
    const raw = decryptStoragePayload(localStorage.getItem(APPROVED_GOOGLE_BINDINGS_KEY));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((b: ApprovedGoogleAccountBinding) => {
      if (!b?.kasEmail || !b?.googleEmail) return false;
      if (getExcludedEmailReason(b.kasEmail) || getExcludedEmailReason(b.googleEmail)) return false;
      return Boolean(findAllowedKasEmployee(b.kasEmail));
    });
  } catch {
    return [];
  }
}

export function getLinkedGoogleAccountForKasEmail(kasEmail: string): ApprovedGoogleAccountBinding | null {
  const cleanKas = (kasEmail || '').trim().toLowerCase();
  if (!cleanKas) return null;
  return getApprovedGoogleBindings().find((b) => b.kasEmail.toLowerCase() === cleanKas) || null;
}

export function findBindingByGoogleEmail(googleEmail: string): ApprovedGoogleAccountBinding | null {
  const cleanGoogle = (googleEmail || '').trim().toLowerCase();
  if (!cleanGoogle) return null;
  return getApprovedGoogleBindings().find((b) => b.googleEmail.toLowerCase() === cleanGoogle) || null;
}

/**
 * Validates whether an email or username is authorized to register or sign in to the ERP.
 * Strictly blocks excluded accounts (such as `o.saeed.hospitality@kas.sa` — Buffet Kitchen)
 * and any unlisted `@kas.sa` or unapproved external emails.
 */
export function validateAllowedCorporateEmail(identifier: string): {
  allowed: boolean;
  reason?: string;
  kasEmployee?: KasAllowedEmployee;
  linkedGoogleBinding?: ApprovedGoogleAccountBinding;
} {
  const raw = (identifier || '').trim().toLowerCase();
  if (!raw) {
    return { allowed: false, reason: 'يرجى إدخال البريد الوظيفي المعتمد (@kas.sa).' };
  }

  // 1. Check explicit exclusion list first (e.g. o.saeed.hospitality@kas.sa — مطبخ البوفيه)
  const normalizedKasAlias = raw.endsWith('@kas-erp.com')
    ? `${raw.slice(0, -'@kas-erp.com'.length)}@kas.sa`
    : raw;
  const excludedReason = getExcludedEmailReason(raw) || getExcludedEmailReason(normalizedKasAlias);
  if (excludedReason) {
    return { allowed: false, reason: excludedReason };
  }

  // 2. Check official 69 @kas.sa (and @kas-erp.com mirror) employee whitelist
  const kasMatch = findAllowedKasEmployee(raw) || findAllowedKasEmployee(normalizedKasAlias);
  if (kasMatch) {
    return { allowed: true, kasEmployee: kasMatch };
  }

  // 3. Check username aliases
  if (USERNAME_EMAIL_ALIASES[raw]) {
    const aliased = USERNAME_EMAIL_ALIASES[raw];
    const aliasedExcluded = getExcludedEmailReason(aliased);
    if (aliasedExcluded) return { allowed: false, reason: aliasedExcluded };
    const aliasedKas = findAllowedKasEmployee(aliased);
    return { allowed: true, kasEmployee: aliasedKas || undefined };
  }

  // 4. Check approved personal Google accounts bound after verified strong-password login
  const boundGoogle = findBindingByGoogleEmail(raw);
  if (boundGoogle) {
    const boundKas = findAllowedKasEmployee(boundGoogle.kasEmail);
    if (boundKas && !getExcludedEmailReason(boundKas.email)) {
      return {
        allowed: true,
        kasEmployee: boundKas,
        linkedGoogleBinding: boundGoogle,
      };
    }
  }

  // 5. Check built-in & custom staff directory and verified Firebase Google accounts
  const dirMatch = getFullStaffDirectory().find(
    (d) =>
      d.email.toLowerCase() === raw ||
      d.username.toLowerCase() === raw ||
      d.id.toLowerCase() === raw
  );
  if (dirMatch) {
    return { allowed: true, kasEmployee: findAllowedKasEmployee(dirMatch.email) || undefined };
  }

  const googleMatch = VERIFIED_FIREBASE_GOOGLE_ACCOUNTS.find(
    (g) => g.email.toLowerCase() === raw
  );
  if (googleMatch) {
    return { allowed: true };
  }

  // 6. Reject any unlisted @kas.sa address or unauthorized external email
  return {
    allowed: false,
    reason:
      'رفض أمني: هذا البريد الإلكتروني غير مدرج في قائمة حسابات مجموعة خالد السليم المصرح لها بالتسجيل والدخول (@kas.sa).',
  };
}

const AUTH_USER_CACHE_KEY = 'ALSULAIM_AUTH_USER';
const CUSTOM_STAFF_STORAGE_KEY = 'ALSULAIM_CUSTOM_STAFF_DIRECTORY_V1';
export const LOCKED_SESSION_COMPANY_KEY = 'ALSULAIM_LOCKED_SESSION_COMPANY';
export const LOCKED_SESSION_DEPARTMENT_KEY = 'ALSULAIM_LOCKED_SESSION_DEPARTMENT';

export function getCustomStaffDirectory(): StaffDirectoryEntry[] {
  try {
    const raw = decryptStoragePayload(localStorage.getItem(CUSTOM_STAFF_STORAGE_KEY));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

/**
 * Executes ensureSupabaseSession with a bounded timeout and classifies explicit auth rejections
 * separately from transient network timeouts or offline/test execution.
 */
async function establishSupabaseSessionSafely(
  email: string,
  password: string,
  linkedGoogleEmail?: string,
  timeoutMs = 7000
): Promise<{ ok: boolean; timedOut: boolean; rejected: boolean; error?: string }> {
  if (!isSupabaseConfigured || import.meta.env?.MODE === 'test') {
    if (import.meta.env?.MODE === 'test') {
      void ensureSupabaseSession(email, password, linkedGoogleEmail);
    }
    return { ok: false, timedOut: false, rejected: false, error: 'Supabase not configured' };
  }

  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    const outcome = await Promise.race([
      ensureSupabaseSession(email, password, linkedGoogleEmail)
        .then((res) => ({ kind: 'result' as const, res }))
        .catch((err: unknown) => ({
          kind: 'result' as const,
          res: {
            ok: false,
            error: err instanceof Error ? err.message : 'Supabase session bridge error',
          },
        })),
      new Promise<{ kind: 'timeout' }>((resolve) => {
        timerId = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
      }),
    ]);

    if (outcome.kind === 'timeout') {
      console.warn('[auth] ensureSupabaseSession timed out; falling back to verified local session without cloud JWT.');
      return { ok: false, timedOut: true, rejected: false, error: 'Session bridge timeout' };
    }

    if (outcome.res.ok) {
      return { ok: true, timedOut: false, rejected: false };
    }

    const errMsg = outcome.res.error || 'Unknown session bridge failure';
    if (errMsg === 'Supabase not configured') {
      return { ok: false, timedOut: false, rejected: false, error: errMsg };
    }

    const isExplicitRejection =
      /(401|403|invalid|unauthorized|forbidden|reject|disabled|banned|suspended|رفض|غير صحيح|معطل)/i.test(
        errMsg
      );
    if (!isExplicitRejection) {
      console.warn('[auth] ensureSupabaseSession unavailable; continuing with verified local session:', errMsg);
    }
    return {
      ok: false,
      timedOut: false,
      rejected: isExplicitRejection,
      error: errMsg,
    };
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

export function getFullStaffDirectory(): StaffDirectoryEntry[] {
  const excludedUsernames = new Set(['o.saeed', 'o.saeed.hospitality', 'mustafa.marketing']);
  const custom = getCustomStaffDirectory()
    .map((c): StaffDirectoryEntry | null => {
      if (!c?.email) return null;
      const cleanEmail = c.email.trim().toLowerCase();
      const cleanUsername = (c.username || '').trim().toLowerCase();
      if (
        excludedUsernames.has(cleanUsername) ||
        getExcludedEmailReason(cleanEmail) ||
        (cleanUsername && getExcludedEmailReason(`${cleanUsername}@kas.sa`))
      ) {
        return null;
      }
      const official = findAllowedKasEmployee(cleanEmail);
      if (official) {
        // Enforce authoritative RBAC scope & updated official job title for static @kas.sa accounts
        return {
          ...c,
          id: official.id,
          username: official.username,
          email: official.email,
          full_name: official.nameAr,
          nameEn: official.nameEn,
          role: official.titleAr,
          company_id: official.company_id,
          department_id: official.department_id,
          default_tab: official.defaultTab,
          default_tab_title: official.defaultTabTitle,
          allowed_tabs_override: official.allowedTabsOverride,
          extra_allowed_departments: official.extraAllowedDepartments,
          suffixCode: official.suffixCode,
          branch: official.branch,
        };
      }
      if (c.provisioned_by_hr === true && cleanEmail.includes('@')) {
        return {
          ...c,
          email: cleanEmail,
          username: cleanUsername || cleanEmail.split('@')[0],
          provisioned_by_hr: true,
        };
      }
      return null;
    })
    .filter((c): c is StaffDirectoryEntry => Boolean(c));
  const seenEmails = new Set(custom.map((c) => c.email.toLowerCase()));
  return [
    ...custom,
    ...CORPORATE_STAFF_DIRECTORY.filter(
      (d) =>
        d.email.toLowerCase().endsWith('@kas.sa') &&
        !excludedUsernames.has((d.username || '').trim().toLowerCase()) &&
        !getExcludedEmailReason(d.email) &&
        Boolean(findAllowedKasEmployee(d.email)) &&
        !seenEmails.has(d.email.toLowerCase())
    ),
  ];
}

export function mapDepartmentNameArToDepartmentId(deptAr?: string, systemRole?: string): DepartmentId {
  const combined = `${deptAr || ''} ${systemRole || ''}`.toLowerCase();
  if (combined.includes('مالي') || combined.includes('محاسب') || combined.includes('financial')) return 'finance';
  if (combined.includes('موارد بشرية') || combined.includes('hr')) return 'hr';
  if (
    combined.includes('حركة') ||
    combined.includes('لوجست') ||
    combined.includes('أسطول') ||
    combined.includes('اسطول') ||
    combined.includes('سائق') ||
    combined.includes('سواق') ||
    combined.includes('logistics') ||
    combined.includes('fleet') ||
    combined.includes('driver')
  ) {
    return 'logistics';
  }
  if (combined.includes('إيواء') || combined.includes('سكن') || combined.includes('shelter')) return 'shelter';
  if (combined.includes('تأجير') || combined.includes('rental')) return 'rental';
  if (combined.includes('منافسات') || combined.includes('مستودع') || combined.includes('تجارة') || combined.includes('tender')) return 'tenders';
  if (combined.includes('استقطاب') || combined.includes('توظيف') || combined.includes('ats')) return 'ats';
  if (combined.includes('استقدام') || combined.includes('تشغيل') || combined.includes('operations')) return 'recruitment';
  if (combined.includes('تنفيذي') || combined.includes('administrator') || combined.includes('مدير نظام')) return 'executive';
  return 'crm';
}

const ARABIC_NAME_ROMANIZATION_DICT: Record<string, string> = {
  احمد: 'ahmed',
  محمد: 'mohammed',
  محمود: 'mahmoud',
  خالد: 'khalid',
  عبدالله: 'abdullah',
  عبدالرحمن: 'abdulrahman',
  عبدالعزيز: 'abdulaziz',
  عبدالمجيد: 'abdulmajeed',
  عبدالملك: 'abdulmalik',
  عبدالاله: 'abdulelah',
  عبدالكريم: 'abdulkarim',
  عبداللطيف: 'abdullatif',
  عبدالسلام: 'abdulsalam',
  ابراهيم: 'ibrahim',
  اسماعيل: 'ismail',
  فهد: 'fahad',
  سعد: 'saad',
  سعود: 'saud',
  سلمان: 'salman',
  سلطان: 'sultan',
  فيصل: 'faisal',
  تركي: 'turki',
  بندر: 'bandar',
  بدر: 'badr',
  عمر: 'omar',
  علي: 'ali',
  عثمان: 'othman',
  حسن: 'hassan',
  حسين: 'hussein',
  صالح: 'saleh',
  صلاح: 'salah',
  طارق: 'tariq',
  طلال: 'talal',
  يوسف: 'yousef',
  ياسر: 'yasser',
  يزيد: 'yazeed',
  وليد: 'waleed',
  ماجد: 'majed',
  مازن: 'mazen',
  مشعل: 'mishal',
  مشاري: 'mishari',
  منصور: 'mansour',
  مهند: 'mohanad',
  نايف: 'naif',
  نواف: 'nawaf',
  ناصر: 'nasser',
  انس: 'anas',
  ايمن: 'ayman',
  امجد: 'amjad',
  سامي: 'sami',
  سالم: 'salem',
  زياد: 'ziyad',
  عادل: 'adel',
  عامر: 'amer',
  عماد: 'emad',
  عصام: 'essam',
  هشام: 'hisham',
  هاني: 'hani',
  راشد: 'rashed',
  رائد: 'raed',
  رامي: 'rami',
  ريان: 'rayan',
  سارة: 'sarah',
  ساره: 'sarah',
  نورة: 'noura',
  نوره: 'noura',
  ريم: 'reem',
  فاطمة: 'fatimah',
  فاطمه: 'fatimah',
  عائشة: 'aisha',
  عائشه: 'aisha',
  مريم: 'maryam',
  امل: 'amal',
  اميرة: 'amirah',
  اميره: 'amirah',
  منيرة: 'munirah',
  منيره: 'munirah',
  لطيفة: 'latifah',
  لطيفه: 'latifah',
  هند: 'hind',
  هدى: 'huda',
  مها: 'maha',
  منى: 'mona',
  لمى: 'lama',
  لينا: 'lina',
  دلال: 'dalal',
  دانة: 'danah',
  دانه: 'danah',
  جواهر: 'jawaher',
  عبير: 'abeer',
  اسماء: 'asma',
  شهد: 'shahad',
  رغد: 'raghad',
  رهف: 'rahaf',
  غادة: 'ghadah',
  غاده: 'ghadah',
  خلود: 'khulood',
  السليم: 'alsulaim',
  سليم: 'sulaim',
  العتيبي: 'alotaibi',
  القحطاني: 'alqahtani',
  الدوسري: 'aldossari',
  الحربي: 'alharbi',
  المطيري: 'almutairi',
  الشمري: 'alshammari',
  العنزي: 'alanazi',
  الغامدي: 'alghamdi',
  الزهراني: 'alzahrani',
  الشهري: 'alshehri',
  السبيعي: 'alsubaie',
  الرشيدي: 'alrashidi',
  المالكي: 'almalki',
  البقمي: 'albuqami',
  التميمي: 'altamimi',
};

const ARABIC_CHAR_TO_LATIN_MAP: Record<string, string> = {
  ا: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'j',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'dh',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'a',
  و: 'w',
  ؤ: 'o',
  ي: 'y',
  ى: 'a',
  ئ: 'e',
  ء: '',
};

function transliterateSingleArabicWord(word: string): string {
  const normalized = word
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .trim();
  if (!normalized) return '';
  if (/^[a-z0-9]+$/i.test(normalized)) return normalized.toLowerCase();
  if (ARABIC_NAME_ROMANIZATION_DICT[normalized]) {
    return ARABIC_NAME_ROMANIZATION_DICT[normalized];
  }
  if (normalized.startsWith('عبدال') && normalized.length > 5) {
    const rest = normalized.slice(5);
    return `abdul${ARABIC_NAME_ROMANIZATION_DICT[rest] || transliterateSingleArabicWord(rest)}`;
  }
  if (normalized.startsWith('ال') && normalized.length > 3) {
    const rest = normalized.slice(2);
    return `al${ARABIC_NAME_ROMANIZATION_DICT[rest] || transliterateSingleArabicWord(rest)}`;
  }
  let out = '';
  for (const ch of normalized) {
    if (/[a-z0-9]/i.test(ch)) {
      out += ch.toLowerCase();
    } else if (Object.prototype.hasOwnProperty.call(ARABIC_CHAR_TO_LATIN_MAP, ch)) {
      out += ARABIC_CHAR_TO_LATIN_MAP[ch];
    }
  }
  return out.replace(/a{2,}/g, 'a').replace(/[^a-z0-9]/g, '');
}

export function transliterateArabicNameToLatin(rawName: string): string {
  const tokens = String(rawName || '')
    .replace(/[._-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const mergedTokens: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const currentNorm = tokens[i].replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا');
    if ((currentNorm === 'عبد' || currentNorm === 'ابو' || currentNorm === 'أبو') && i + 1 < tokens.length) {
      mergedTokens.push(`${currentNorm}${tokens[i + 1]}`);
      i += 1;
    } else if (currentNorm === 'بن' || currentNorm === 'بنت') {
      continue;
    } else {
      mergedTokens.push(tokens[i]);
    }
  }
  return mergedTokens
    .map(transliterateSingleArabicWord)
    .filter(Boolean)
    .join(' ');
}

export function generateOfficialKasCorporateEmail(params: {
  nameAr?: string;
  nameEn?: string;
  employeeCode?: string;
  companyCode?: string;
  existingEmails?: Iterable<string>;
}): string {
  const suffixMap: Record<string, string> = {
    SAF: 'safir',
    YAQ: 'yaqoot',
    TOP: 'topaz',
    KAS: 'trade',
    DAR: 'daralrowad',
    HQ: 'hq',
    HOLDING: 'hq',
    ALL: 'hq',
  };
  const compKey = String(params.companyCode || 'SAF').trim().toUpperCase();
  const suffix = suffixMap[compKey] || 'safir';

  const enTokens = String(params.nameEn || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const latinSource =
    enTokens.length > 0
      ? enTokens
      : transliterateArabicNameToLatin(params.nameAr || '')
          .split(/\s+/)
          .filter((w) => w.length >= 2);

  const taken = new Set<string>();
  for (const emp of KAS_ALLOWED_EMPLOYEES) {
    taken.add(emp.email.trim().toLowerCase());
  }
  for (const ex of Object.keys(EXCLUDED_KAS_EMAILS)) {
    taken.add(ex.trim().toLowerCase());
  }
  try {
    for (const staff of getFullStaffDirectory()) {
      if (staff?.email) taken.add(staff.email.trim().toLowerCase());
    }
  } catch {
    // ignore storage fallback errors
  }
  if (params.existingEmails) {
    for (const em of params.existingEmails) {
      if (em) taken.add(String(em).trim().toLowerCase());
    }
  }

  const cleanCode =
    String(params.employeeCode || 'emp')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(-8) || 'emp';

  const candidates: string[] = [];
  if (latinSource.length >= 2) {
    const first = latinSource[0];
    const last = latinSource[latinSource.length - 1];
    candidates.push(`${first[0]}.${last}.${suffix}@kas.sa`);
    candidates.push(`${first}.${last}.${suffix}@kas.sa`);
    if (latinSource.length >= 3) {
      const middle = latinSource[1];
      candidates.push(`${first[0]}.${middle[0]}.${last}.${suffix}@kas.sa`);
    }
    for (let n = 2; n <= 99; n += 1) {
      candidates.push(`${first}.${last}${n}.${suffix}@kas.sa`);
    }
  } else if (latinSource.length === 1) {
    const first = latinSource[0];
    candidates.push(`${first}.${suffix}@kas.sa`);
    candidates.push(`${first}.${cleanCode.slice(-3)}.${suffix}@kas.sa`);
    for (let n = 2; n <= 99; n += 1) {
      candidates.push(`${first}${n}.${suffix}@kas.sa`);
    }
  } else {
    candidates.push(`${cleanCode}.${suffix}@kas.sa`);
    for (let n = 2; n <= 99; n += 1) {
      candidates.push(`${cleanCode}${n}.${suffix}@kas.sa`);
    }
  }

  for (const cand of candidates) {
    const lower = cand.toLowerCase();
    if (!taken.has(lower) && !getExcludedEmailReason(lower)) {
      return lower;
    }
  }
  return `${cleanCode}.${Date.now().toString().slice(-4)}.${suffix}@kas.sa`;
}

const HR_ISSUED_VAULT_STORAGE_KEY = 'ALSULAIM_HR_ISSUED_CREDENTIALS_VAULT_V1';

function readLocalHrIssuedVault(): Record<string, { password: string; personalEmail?: string; updatedAt: string }> {
  try {
    const raw = decryptStoragePayload(localStorage.getItem(HR_ISSUED_VAULT_STORAGE_KEY));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

export function saveLocalHrIssuedCredentials(
  email: string,
  password: string,
  personalEmail?: string
): void {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanPass = (password || '').trim();
  if (!cleanEmail || !cleanPass) return;
  try {
    const vault = readLocalHrIssuedVault();
    vault[cleanEmail] = {
      password: cleanPass,
      ...(personalEmail?.trim() ? { personalEmail: personalEmail.trim().toLowerCase() } : {}),
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(HR_ISSUED_VAULT_STORAGE_KEY, encryptStoragePayload(JSON.stringify(vault)));
  } catch {
    // ignore storage errors
  }
}

export async function getHrIssuedEmployeeCredentials(email: string): Promise<{
  isStaticAccount: boolean;
  hasStoredPassword: boolean;
  password: string | null;
  personalEmail: string | null;
}> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { isStaticAccount: false, hasStoredPassword: false, password: null, personalEmail: null };
  }
  const isStatic = Boolean(findAllowedKasEmployee(cleanEmail));
  const localVault = readLocalHrIssuedVault();
  const localHit = localVault[cleanEmail];

  const cloudRes = await fetchCloudHrEmployeeCredentials(cleanEmail);
  if (cloudRes.ok && cloudRes.hasStoredPassword && cloudRes.password) {
    saveLocalHrIssuedCredentials(cleanEmail, cloudRes.password, cloudRes.personalEmail || undefined);
    return {
      isStaticAccount: isStatic || Boolean(cloudRes.isStaticAccount),
      hasStoredPassword: true,
      password: cloudRes.password,
      personalEmail: cloudRes.personalEmail || localHit?.personalEmail || null,
    };
  }
  if (localHit?.password) {
    return {
      isStaticAccount: isStatic,
      hasStoredPassword: true,
      password: localHit.password,
      personalEmail: localHit.personalEmail || cloudRes.personalEmail || null,
    };
  }
  return {
    isStaticAccount: isStatic || Boolean(cloudRes.isStaticAccount),
    hasStoredPassword: false,
    password: null,
    personalEmail: cloudRes.personalEmail || null,
  };
}

export async function provisionNewlyAddedHrEmployeeAccount(input: {
  employeeCode: string;
  fullNameAr: string;
  fullNameEn?: string;
  email: string;
  personalEmail?: string;
  initialPassword: string;
  jobTitleAr: string;
  departmentAr?: string;
  systemRole?: string;
  companyId: 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR' | 'HQ' | 'all' | string;
  companyNameAr?: string;
  branch?: string;
  sendCredentialsEmail?: boolean;
  portalUrl?: string;
  allowStaticPasswordReset?: boolean;
}): Promise<{
  ok: boolean;
  email: string;
  personalEmail?: string | null;
  cloudProvisioned: boolean;
  emailSent?: boolean;
  emailDeliveredTo?: string[];
  resendMessageId?: string | null;
  emailError?: string;
  error?: string;
}> {
  const cleanEmail = (input.email || '').trim().toLowerCase();
  const cleanPersonalEmail = (input.personalEmail || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, email: cleanEmail, cloudProvisioned: false, error: 'بريد إلكتروني غير صالح' };
  }
  const excludedReason = getExcludedEmailReason(cleanEmail);
  if (excludedReason) {
    return { ok: false, email: cleanEmail, cloudProvisioned: false, error: excludedReason };
  }

  const rawCompUpper = String(input.companyId || 'SAF').trim().toUpperCase();
  const normalizedAuthCompany: 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR' | 'all' =
    rawCompUpper === 'HQ' || rawCompUpper === 'ALL' || rawCompUpper === 'HOLDING'
      ? 'all'
      : (['SAF', 'YAQ', 'TOP', 'KAS', 'DAR'].includes(rawCompUpper)
          ? (rawCompUpper as 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR')
          : 'SAF');

  const departmentId = mapDepartmentNameArToDepartmentId(input.departmentAr, input.systemRole);
  const deptDef = CORPORATE_DEPARTMENTS[departmentId] || CORPORATE_DEPARTMENTS.crm;
  const staticMatch = findAllowedKasEmployee(cleanEmail);

  // For explicit HR/Admin password issuance on static accounts (`allowStaticPasswordReset`), store vault credentials without altering static directory RBAC
  if (staticMatch && input.allowStaticPasswordReset && input.initialPassword.trim().length >= 8) {
    saveLocalHrIssuedCredentials(cleanEmail, input.initialPassword.trim(), cleanPersonalEmail || undefined);
    try {
      saveCustomEmployeePassword(cleanEmail, input.initialPassword.trim());
    } catch {
      // cloud provisioning still sets password if valid
    }
  } else if (!staticMatch && input.initialPassword.trim().length >= 8) {
    saveLocalHrIssuedCredentials(cleanEmail, input.initialPassword.trim(), cleanPersonalEmail || undefined);
    try {
      saveCustomEmployeePassword(cleanEmail, input.initialPassword.trim());
    } catch {
      // If policy check skipped, cloud provisioning still sets password if valid
    }
    const newEntry: StaffDirectoryEntry = {
      id: input.employeeCode,
      username: cleanEmail.split('@')[0],
      email: cleanEmail,
      full_name: input.fullNameAr.trim() || cleanEmail.split('@')[0],
      nameEn: input.fullNameEn?.trim() || undefined,
      role: input.jobTitleAr || input.systemRole || 'موظف معتمد',
      company_id: normalizedAuthCompany,
      department_id: departmentId,
      default_tab: deptDef.defaultTab,
      default_tab_title: deptDef.defaultTabTitle,
      suffixCode: String(normalizedAuthCompany).toLowerCase(),
      branch: input.branch || 'الفرع الرئيسي - الرياض',
      badgeEmoji: '',
      provisioned_by_hr: true,
    };
    try {
      const existing = getCustomStaffDirectory().filter(
        (c) =>
          c.email.toLowerCase() !== newEntry.email.toLowerCase() &&
          c.username.toLowerCase() !== newEntry.username.toLowerCase()
      );
      localStorage.setItem(
        CUSTOM_STAFF_STORAGE_KEY,
        encryptStoragePayload(JSON.stringify([newEntry, ...existing]))
      );
    } catch {
      // ignore storage errors
    }
  }

  const cloudRes = await provisionHrEmployeeAuthAccount({
    email: cleanEmail,
    personalEmail: cleanPersonalEmail || undefined,
    password: input.initialPassword.trim(),
    fullNameAr: input.fullNameAr.trim(),
    fullNameEn: input.fullNameEn?.trim(),
    jobTitleAr: input.jobTitleAr || input.systemRole || 'موظف',
    departmentAr: input.departmentAr,
    companyId: normalizedAuthCompany,
    companyNameAr: input.companyNameAr,
    departmentId,
    employeeCode: input.employeeCode,
    branch: input.branch || 'الفرع الرئيسي - الرياض',
    defaultTab: staticMatch?.defaultTab || deptDef.defaultTab,
    defaultTabTitle: staticMatch?.defaultTabTitle || deptDef.defaultTabTitle,
    sendCredentialsEmail: input.sendCredentialsEmail !== false,
    portalUrl: input.portalUrl || 'https://kas-erp.com',
    allowStaticPasswordReset: Boolean(input.allowStaticPasswordReset),
  });

  return {
    ok: true,
    email: cleanEmail,
    personalEmail: cloudRes.personalEmail ?? (cleanPersonalEmail || null),
    cloudProvisioned: cloudRes.ok,
    emailSent: cloudRes.emailSent,
    emailDeliveredTo: cloudRes.emailDeliveredTo,
    resendMessageId: cloudRes.resendMessageId,
    emailError: cloudRes.emailError,
    error: cloudRes.ok ? undefined : cloudRes.error,
  };
}

export function registerCustomStaffAccount(input: {
  full_name: string;
  username: string;
  email: string;
  role?: string;
  company_id: 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR' | 'all';
  department_id: DepartmentId;
  branch?: string;
  avatar_url?: string;
  password?: string;
  newStrongPassword?: string;
}): StaffDirectoryEntry {
  const cleanEmail = (input.email || '').trim().toLowerCase();
  const allowCheck = validateAllowedCorporateEmail(cleanEmail);
  if (!allowCheck.allowed) {
    throw new Error(
      allowCheck.reason ||
        'رفض أمني: هذا البريد الإلكتروني غير مدرج في قائمة حسابات مجموعة خالد السليم المصرح لها بالتسجيل والدخول (@kas.sa).'
    );
  }

  const officialKas = findAllowedKasEmployee(cleanEmail);
  if (!officialKas) {
    throw new Error(
      'رفض أمني: التسجيل متاح حصراً للموظفين المدرجين في القائمة المعتمدة (@kas.sa).'
    );
  }

  if (input.password !== undefined) {
    if (!verifyInitialOrActiveKasPassword(officialKas.email, input.password)) {
      throw new Error(
        'رفض أمني: كلمة المرور المؤسسية المعتمدة غير صحيحة. يرجى إدخال كلمة المرور القوية المسلمة لك لتفعيل الحساب.'
      );
    }
  }

  if (input.newStrongPassword && input.newStrongPassword.trim()) {
    const policy = validateStrongPasswordPolicy(input.newStrongPassword);
    if (!policy.valid) {
      throw new Error(policy.reason || 'كلمة المرور الجديدة لا تستوفي شروط القوة المطلوبة.');
    }
    saveCustomEmployeePassword(officialKas.email, input.newStrongPassword);
  }

  const lockedCompanyId = officialKas.company_id;
  const lockedDeptId = officialKas.department_id;
  const deptDef = CORPORATE_DEPARTMENTS[lockedDeptId] || CORPORATE_DEPARTMENTS.finance;
  const matchedGoogle = VERIFIED_FIREBASE_GOOGLE_ACCOUNTS.find(
    (g) => g.email.toLowerCase() === cleanEmail
  );
  const newEntry: StaffDirectoryEntry = {
    id: officialKas.id,
    username: officialKas.username,
    email: officialKas.email,
    full_name: input.full_name.trim() || officialKas.nameAr,
    nameEn: officialKas.nameEn,
    role: officialKas.titleAr,
    company_id: lockedCompanyId,
    department_id: lockedDeptId,
    default_tab: officialKas.defaultTab || deptDef.defaultTab,
    default_tab_title: officialKas.defaultTabTitle || deptDef.defaultTabTitle,
    allowed_tabs_override: officialKas.allowedTabsOverride,
    extra_allowed_departments: officialKas.extraAllowedDepartments,
    suffixCode: officialKas.suffixCode,
    branch: officialKas.branch || input.branch || 'الفرع الرئيسي - الرياض',
    badgeEmoji: deptDef.emoji,
    avatar_url: input.avatar_url || matchedGoogle?.photoURL,
  };
  try {
    const existing = getCustomStaffDirectory().filter(
      (c) => c.email.toLowerCase() !== newEntry.email.toLowerCase() && c.username.toLowerCase() !== newEntry.username.toLowerCase()
    );
    localStorage.setItem(
      CUSTOM_STAFF_STORAGE_KEY,
      encryptStoragePayload(JSON.stringify([newEntry, ...existing]))
    );
  } catch {
    // ignore storage errors
  }
  return newEntry;
}

const notConfiguredError = () => ({
  message: supabaseConfigError || 'قاعدة البيانات غير مُعدّة. لا يمكن تسجيل الدخول.',
});

const BROWSER_SESSION_FLAG = 'ALSULAIM_SESSION_AUTHENTICATED_V2';

function markBrowserSessionAuthenticated(): void {
  try {
    sessionStorage.removeItem('ALSULAIM_EXPLICIT_LOGOUT');
    sessionStorage.setItem(BROWSER_SESSION_FLAG, 'true');
  } catch {
    // ignore storage errors
  }
}

function authRedirectUrl(): string {
  return 'https://kas-erp.com/login';
}

function cacheProfile(profile: UserProfile | null): void {
  try {
    if (profile) {
      localStorage.setItem(AUTH_USER_CACHE_KEY, encryptStoragePayload(JSON.stringify(profile)));
    } else {
      localStorage.removeItem(AUTH_USER_CACHE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function setLockedSessionCompany(companyId: string | null): void {
  try {
    if (companyId) {
      localStorage.setItem(LOCKED_SESSION_COMPANY_KEY, encryptStoragePayload(companyId));
      localStorage.setItem('alsulaim_active_company', encryptStoragePayload(companyId));
    } else {
      localStorage.removeItem(LOCKED_SESSION_COMPANY_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getLockedSessionCompany(): string | null {
  try {
    return decryptStoragePayload(localStorage.getItem(LOCKED_SESSION_COMPANY_KEY));
  } catch {
    return null;
  }
}

export function setLockedSessionDepartment(departmentId: DepartmentId | null): void {
  try {
    if (departmentId) {
      localStorage.setItem(LOCKED_SESSION_DEPARTMENT_KEY, encryptStoragePayload(departmentId));
    } else {
      localStorage.removeItem(LOCKED_SESSION_DEPARTMENT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getLockedSessionDepartment(): DepartmentId | null {
  try {
    return (decryptStoragePayload(localStorage.getItem(LOCKED_SESSION_DEPARTMENT_KEY)) as DepartmentId) || null;
  } catch {
    return null;
  }
}

/**
 * Resolve Company & Department deterministically from email/username/role
 */
export function resolveDepartmentAndCompany(
  emailOrUsername: string,
  explicitRole?: string,
  explicitCompanyId?: string,
  explicitDepartmentId?: DepartmentId
): {
  companyId: string;
  departmentId: DepartmentId;
  departmentDef: DepartmentDefinition;
} {
  const rawClean = (emailOrUsername || '').trim().toLowerCase();
  const googleBinding = findBindingByGoogleEmail(rawClean);
  const clean = googleBinding
    ? googleBinding.kasEmail.toLowerCase()
    : USERNAME_EMAIL_ALIASES[rawClean] || rawClean;

  // 1. Check exact match in Full Corporate Staff Directory (built-in + custom registered)
  const profOverride = getEmployeeProfileOverride(clean) || getEmployeeProfileOverride(rawClean);
  const fullDir = getFullStaffDirectory();
  const directoryMatch = fullDir.find(
    (entry) =>
      entry.email.toLowerCase() === clean ||
      entry.username.toLowerCase() === clean ||
      entry.email.toLowerCase() === rawClean ||
      entry.username.toLowerCase() === rawClean ||
      entry.id.toLowerCase() === rawClean
  );
  if (directoryMatch) {
    const effDept =
      (profOverride?.departmentId && CORPORATE_DEPARTMENTS[profOverride.departmentId]
        ? profOverride.departmentId
        : directoryMatch.department_id) as DepartmentId;
    const rawOverrideComp = profOverride?.companyId?.trim();
    const effComp =
      rawOverrideComp
        ? rawOverrideComp.toUpperCase() === 'ALL'
          ? 'all'
          : rawOverrideComp.toUpperCase()
        : directoryMatch.company_id;
    const deptDef = CORPORATE_DEPARTMENTS[effDept];
    return {
      companyId: effComp,
      departmentId: effDept,
      departmentDef: deptDef,
    };
  }

  // 2. Resolve Company ID from domain or explicitCompanyId
  let companyId = explicitCompanyId || 'SAF';
  if (clean.endsWith('@saf-rec.sa') || clean.endsWith('@saf-rec.com')) companyId = 'SAF';
  else if (clean.endsWith('@yaqoot-ops.sa') || clean.endsWith('@yaqoot-ops.com')) companyId = 'YAQ';
  else if (clean.endsWith('@topaz-rec.sa') || clean.endsWith('@topaz-rec.com')) companyId = 'TOP';
  else if (clean.endsWith('@kas-etimad.sa') || clean.endsWith('@kas-etimad.com')) companyId = 'KAS';
  else if (clean.endsWith('@alruwad.sa') || clean.endsWith('@alruwad.com')) companyId = 'DAR';
  else if (
    clean.endsWith('@alsulaim.sa') ||
    clean.endsWith('@alsulaim.com') ||
    clean.endsWith('@kas-erp.com')
  )
    companyId = 'all';

  // 3. Resolve Department ID from explicitDepartmentId, email prefix, or role
  let departmentId: DepartmentId = explicitDepartmentId || 'recruitment';
  const roleStr = (explicitRole || '').toLowerCase();

  if (explicitDepartmentId && CORPORATE_DEPARTMENTS[explicitDepartmentId]) {
    departmentId = explicitDepartmentId;
  } else if (
    companyId === 'all' ||
    clean.startsWith('admin') ||
    clean.startsWith('chairman') ||
    clean.startsWith('khalid') ||
    clean.startsWith('ceo') ||
    roleStr.includes('رئيس المجموعة') ||
    roleStr.includes('مدير نظام') ||
    roleStr.includes('مدير تنفيذي')
  ) {
    departmentId = 'executive';
    companyId = 'all';
  } else if (
    clean.startsWith('acc') ||
    clean.startsWith('fin') ||
    clean.startsWith('smacc') ||
    roleStr.includes('محاسب') ||
    roleStr.includes('مالي') ||
    roleStr.includes('النظام المالي')
  ) {
    departmentId = 'finance';
  } else if (
    clean.startsWith('hr') ||
    clean.startsWith('payroll') ||
    clean.startsWith('wps') ||
    roleStr.includes('موارد بشرية') ||
    roleStr.includes('شؤون الموظفين') ||
    roleStr.includes('رواتب')
  ) {
    departmentId = 'hr';
  } else if (
    clean.startsWith('crm') ||
    clean.startsWith('sales') ||
    clean.startsWith('client') ||
    clean.startsWith('care') ||
    roleStr.includes('عملاء') ||
    roleStr.includes('مبيعات') ||
    roleStr.includes('شكاوى')
  ) {
    departmentId = 'crm';
  } else if (
    clean.startsWith('rent') ||
    clean.startsWith('ops@yaqoot') ||
    companyId === 'YAQ'
  ) {
    departmentId = 'rental';
  } else if (
    clean.startsWith('ats') ||
    clean.startsWith('talent') ||
    clean.startsWith('cv') ||
    companyId === 'TOP'
  ) {
    departmentId = 'ats';
  } else if (
    clean.startsWith('tender') ||
    clean.startsWith('boq') ||
    clean.startsWith('etimad') ||
    companyId === 'KAS'
  ) {
    departmentId = 'tenders';
  } else if (
    clean.includes('.driver@') ||
    clean.startsWith('driver') ||
    clean.startsWith('fleet') ||
    clean.startsWith('logistics') ||
    roleStr.includes('سائق') ||
    roleStr.includes('حركة') ||
    roleStr.includes('لوجست')
  ) {
    departmentId = 'logistics';
  } else if (
    clean.startsWith('shelter') ||
    clean.startsWith('warden') ||
    companyId === 'DAR'
  ) {
    departmentId = 'shelter';
  } else {
    departmentId = 'recruitment';
  }

  return {
    companyId,
    departmentId,
    departmentDef: CORPORATE_DEPARTMENTS[departmentId],
  };
}

function buildProfileFromAuthUser(authUser: any, identifier: string): UserProfile {
  const appMeta = authUser?.app_metadata || {};
  const userMeta = authUser?.user_metadata || {};
  const email = (authUser?.email || identifier || '').trim().toLowerCase();
  const matchedGoogle = VERIFIED_FIREBASE_GOOGLE_ACCOUNTS.find(
    (g) => g.email.toLowerCase() === email
  );
  const dirEntry = getFullStaffDirectory().find(
    (d) => d.email.toLowerCase() === email
  );
  const resolved = resolveDepartmentAndCompany(
    email,
    appMeta.role || userMeta.role,
    appMeta.company_id || userMeta.company_id,
    appMeta.department_id || userMeta.department_id
  );

  return {
    id: authUser.id,
    username: userMeta.username || dirEntry?.username || identifier,
    full_name:
      userMeta.full_name ||
      userMeta.name ||
      dirEntry?.full_name ||
      matchedGoogle?.fullNameAr ||
      authUser.email ||
      'موظف معتمد',
    email,
    role: appMeta.role || userMeta.role || dirEntry?.role || resolved.departmentDef.nameAr,
    branch: appMeta.branch || userMeta.branch || dirEntry?.branch || 'الفرع الرئيسي - الرياض',
    avatar_url:
      userMeta.avatar_url ||
      userMeta.picture ||
      dirEntry?.avatar_url ||
      matchedGoogle?.photoURL ||
      undefined,
    company_id: resolved.companyId,
    department_id: resolved.departmentId,
    department_name_ar: resolved.departmentDef.nameAr,
    default_tab: dirEntry?.default_tab || resolved.departmentDef.defaultTab,
    default_tab_title: dirEntry?.default_tab_title || resolved.departmentDef.defaultTabTitle,
    status: 'نشط',
    created_at: authUser.created_at || new Date().toISOString(),
  };
}

export const authService = {
  getCompanyEmailDomain(companyId?: string): string {
    const key = (companyId || 'ALL').trim().toUpperCase();
    return COMPANY_AUTH_METADATA[key]?.domain || 'kas.sa';
  },

  isAllowedCorporateEmail(identifier: string) {
    return validateAllowedCorporateEmail(identifier);
  },

  resolveEmail(identifier: string): string {
    const clean = identifier.trim().toLowerCase();
    if (USERNAME_EMAIL_ALIASES[clean]) return USERNAME_EMAIL_ALIASES[clean];
    const boundGoogle = findBindingByGoogleEmail(clean);
    if (boundGoogle) return boundGoogle.kasEmail;
    const dirMatch = getFullStaffDirectory().find(
      (e) =>
        e.username.toLowerCase() === clean ||
        e.email.toLowerCase() === clean ||
        e.id.toLowerCase() === clean
    );
    if (dirMatch) return dirMatch.email;
    if (clean.includes('@')) return clean;
    return `${clean}@kas.sa`;
  },

  getApprovedGoogleBindings() {
    return getApprovedGoogleBindings();
  },

  getLinkedGoogleAccountForKasEmail(kasEmail: string) {
    return getLinkedGoogleAccountForKasEmail(kasEmail);
  },

  findBindingByGoogleEmail(googleEmail: string) {
    return findBindingByGoogleEmail(googleEmail);
  },

  bindApprovedGoogleAccount(params: {
    googleEmail: string;
    googleDisplayName?: string;
    googlePhotoUrl?: string;
  }): { data: ApprovedGoogleAccountBinding | null; error: string | null } {
    const currentUser = this.getCurrentUser();
    if (!currentUser?.email) {
      return {
        data: null,
        error: 'يجب تسجيل الدخول أولاً بالبريد المؤسسي (@kas.sa) وكلمة المرور القوية قبل اعتماد حساب Google.',
      };
    }

    const cleanKas = currentUser.email.trim().toLowerCase();
    const excludedKas = getExcludedEmailReason(cleanKas);
    if (excludedKas) {
      return { data: null, error: excludedKas };
    }
    const officialKas = findAllowedKasEmployee(cleanKas);
    if (!officialKas) {
      return {
        data: null,
        error: 'هذا الحساب غير مدرج في قائمة موظفي مجموعة خالد السليم المعتمدين (@kas.sa).',
      };
    }

    const cleanGoogle = (params.googleEmail || '').trim().toLowerCase();
    if (!cleanGoogle || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanGoogle)) {
      return {
        data: null,
        error: 'يرجى إدخال عنوان بريد Google إلكتروني صحيح (مثال: name@gmail.com).',
      };
    }
    if (cleanGoogle.endsWith('@kas.sa')) {
      return {
        data: null,
        error: 'يرجى إدخال حساب Google الشخصي الخاص بك (مثل @gmail.com) وليس البريد الوظيفي (@kas.sa).',
      };
    }
    const excludedGoogle = getExcludedEmailReason(cleanGoogle);
    if (excludedGoogle) {
      return { data: null, error: excludedGoogle };
    }

    const existingOwner = findBindingByGoogleEmail(cleanGoogle);
    if (existingOwner && existingOwner.kasEmail.toLowerCase() !== cleanKas) {
      return {
        data: null,
        error: 'رفض أمني: حساب Google هذا مرتبط مسبقاً بموظف آخر في المنظومة ولا يمكن مشاركته بين حسابين.',
      };
    }

    const newBinding: ApprovedGoogleAccountBinding = {
      kasEmail: officialKas.email,
      googleEmail: cleanGoogle,
      employeeId: officialKas.id,
      employeeNameAr: officialKas.nameAr,
      roleAr: officialKas.titleAr,
      companyId: officialKas.company_id,
      departmentId: officialKas.department_id,
      googleDisplayName: params.googleDisplayName?.trim() || officialKas.nameAr,
      googlePhotoUrl: params.googlePhotoUrl || currentUser.avatar_url,
      approvedAt: new Date().toISOString(),
    };

    try {
      const others = getApprovedGoogleBindings().filter(
        (b) =>
          b.kasEmail.toLowerCase() !== cleanKas &&
          b.googleEmail.toLowerCase() !== cleanGoogle
      );
      localStorage.setItem(
        APPROVED_GOOGLE_BINDINGS_KEY,
        encryptStoragePayload(JSON.stringify([newBinding, ...others]))
      );
    } catch {
      return { data: null, error: 'تعذر حفظ اعتماد حساب Google في المتصفح.' };
    }

    const updatedProfile: UserProfile = {
      ...currentUser,
      linked_google_email: cleanGoogle,
      avatar_url: params.googlePhotoUrl || currentUser.avatar_url,
    };
    cacheProfile(updatedProfile);
    window.dispatchEvent(
      new CustomEvent('alsulaim-auth-updated', { detail: { profile: updatedProfile } })
    );
    window.dispatchEvent(
      new CustomEvent('alsulaim-google-binding-updated', { detail: { binding: newBinding } })
    );
    void syncServerGoogleBinding(cleanGoogle);

    return { data: newBinding, error: null };
  },

  unlinkApprovedGoogleAccount(kasEmail?: string): { error: string | null } {
    const currentUser = this.getCurrentUser();
    const targetKas = (kasEmail || currentUser?.email || '').trim().toLowerCase();
    if (!targetKas) {
      return { error: 'لا يوجد حساب نشط لإلغاء ربطه.' };
    }
    try {
      const remaining = getApprovedGoogleBindings().filter(
        (b) => b.kasEmail.toLowerCase() !== targetKas
      );
      localStorage.setItem(
        APPROVED_GOOGLE_BINDINGS_KEY,
        encryptStoragePayload(JSON.stringify(remaining))
      );
    } catch {
      // ignore
    }
    if (currentUser && currentUser.email.toLowerCase() === targetKas) {
      const updatedProfile: UserProfile = {
        ...currentUser,
        linked_google_email: undefined,
      };
      cacheProfile(updatedProfile);
      window.dispatchEvent(
        new CustomEvent('alsulaim-auth-updated', { detail: { profile: updatedProfile } })
      );
      window.dispatchEvent(
        new CustomEvent('alsulaim-google-binding-updated', { detail: { binding: null } })
      );
    }
    return { error: null };
  },

  /**
   * Check whether a user profile is authorized to access a given tab/route
   * based on BOTH their Company (`company_id`), their Department (`department_id`),
   * and any specialized sub-role `allowed_tabs_override` (e.g. drivers, cleaners, standalone KAS competitions).
   */
  isTabAuthorizedForUser(profile: UserProfile | null, tabHref: string): boolean {
    if (!tabHref) return false;
    if (tabHref === 'logout') return true;
    if (!profile) return false;

    // Strict isolation for External Agency Partners: ONLY their isolated Foreign Agency Portal is permitted
    if (this.isExternalAgency(profile)) {
      return (
        tabHref === 'foreign-agency-portal' ||
        tabHref === 'agency-portal' ||
        tabHref === 'agent-portal'
      );
    }

    if (
      tabHref === 'appearance-display' ||
      tabHref === 'appearance' ||
      tabHref === 'display-settings' ||
      tabHref === 'security-2fa'
    ) {
      return true;
    }

    // Strict isolation gate for Executive Interviews (Khalid, Nasser, Hani, System Dev ONLY — strictly hidden from HR and all other depts)
    if (EXECUTIVE_INTERVIEW_EXCLUSIVE_TABS.has(tabHref)) {
      return canAccessExecutiveInterviews(profile.email);
    }

    // Chairman Khalid (`khalid@kas.sa`) strictly sees ONLY Analytics, KPIs, Monitoring & Reports
    // across all departments and employees — hiding all operational data-entry & admin setup screens.
    if (isKhalidAnalyticsOnlyUser(profile.email)) {
      return KHALID_ALLOWED_ANALYTICS_TABS.has(tabHref);
    }

    if (tabHref === 'profile' || tabHref === 'ess-self-service') {
      return true;
    }

    // Strict allowlist gate for group-wide analytics, KPIs, employee monitoring, and executive reports.
    // Evaluated BEFORE visibility grants, visibility-controller shortcuts, and generic `isAdmin` / role overrides.
    if (EXECUTIVE_ANALYTICS_TABS.has(tabHref)) {
      return this.canViewGroupAnalytics(profile);
    }

    // Visibility controllers (Eng. Abdulrahman `a.salif.dev@kas.sa` & Chairman `khalid@kas.sa`)
    // always retain access to the Visibility Manager and Executive Dashboard.
    if (
      isVisibilityControllerUser(profile) &&
      (tabHref === 'module-visibility' || tabHref === 'dashboard' || tabHref === 'settings')
    ) {
      return true;
    }

    // Enrich from authoritative @kas.sa directory + synced admin profile overrides
    const officialKas = profile.email ? findAllowedKasEmployee(profile.email) : null;
    const profOverride = getEmployeeProfileOverride(profile);
    const effectiveOverride = officialKas?.allowedTabsOverride || profile.allowed_tabs_override;
    const effectiveExtraDepts = officialKas?.extraAllowedDepartments || profile.extra_allowed_departments || [];
    const effectiveDept =
      (profOverride?.departmentId && CORPORATE_DEPARTMENTS[profOverride.departmentId]
        ? profOverride.departmentId
        : officialKas?.department_id || profile.department_id) as DepartmentId | undefined;
    const overrideCompUpper = profOverride?.companyId ? profOverride.companyId.trim().toUpperCase() : '';
    const effectiveCompany =
      overrideCompUpper === 'ALL'
        ? 'ALL'
        : overrideCompUpper || (officialKas?.company_id || profile.company_id || '').toUpperCase();
    const effectiveDefaultTab = officialKas?.defaultTab || profile.default_tab;

    // Strict Marketing & Customers Exclusivity Gate (`وقسم التسويق والعملاء يظهر فقط إلى معاذ`):
    // All Customers (`clients`, `new-client`, `client-portal`, `complaints`) & Marketing CRM Hub tabs
    // are strictly restricted to Moath Abdulkarim Al-Khader (`m.alkhader.marketing@kas.sa`) + Executive Admins.
    if (
      MOATH_EXCLUSIVE_CRM_AND_CLIENTS_TABS.has(tabHref) &&
      !canAccessMarketingAndClientsDomain(profile)
    ) {
      return false;
    }

    // Strict Al-Safeer Al-Masi 22-Table Vault Gate (`حسب الشركة وحسب وظيفته`):
    // Only SAF / Group (`all`) employees whose job role has >= 1 authorized table may open `alsafeer-22-vault`.
    if (tabHref === 'alsafeer-22-vault') {
      if (!this.isAdmin(profile) && effectiveCompany !== 'SAF' && effectiveCompany !== 'ALL') {
        return false;
      }
      if (getAuthorizedAlSafeer22TablesForUser(profile).length === 0) {
        return false;
      }
    }

    const KAS_TRADE_EXCLUSIVE_TABS = new Set([
      'kas-suite',
      'kas-portal',
      'kas-standalone',
      'kas-company',
      'kas-car-showroom',
      'kas-imal',
      'kas-commercial',
      'kas-exact-sheets',
      'kas-replica-tables',
      'kas-warehouse',
      'kas-wms',
      'warehouse-wms',
      'tenders-boq',
      'tenders',
      'boq',
      'kas-tenders',
      'kas-spreadsheet',
      'boq-analytics',
      'kas-etmad',
      'kas-etmad-cloud',
      'etmad-cloud',
      'etmad',
      'kas-cloud-suite',
    ]);

    // Strict KAS Company & Reports Isolation (evaluated BEFORE ALSULAIM_MODULE_VISIBILITY_V1 & allowedTabsOverride):
    // Among management/executives, ONLY Eng. Abdulrahman (`a.salif.dev@kas.sa`) and Chairman Khalid (`khalid@kas.sa`)
    // (plus actual `KAS` company staff) may access KAS screens or KAS analytics; hidden from other management members.
    if (
      KAS_TRADE_EXCLUSIVE_TABS.has(tabHref) &&
      (!this.canAccessKasCompanyOrReports(profile) ||
        (effectiveCompany !== 'KAS' && !this.isAdmin(profile) && !isVisibilityControllerUser(profile)))
    ) {
      return false;
    }

    // Two-Way Strict Company System Separation (cannot be bypassed by ALSULAIM_MODULE_VISIBILITY_V1 grantedHrefs or allowedTabsOverride):
    // "شركة كاس شركة خاصة بالتجارة نظامها منفصل ليس له علاقة بالاستقدام"
    // 1) KAS Trade Company (`effectiveCompany === 'KAS'`) has ZERO access to any Recruitment, Musaned,
    //    Ingaz, Foreign Agencies, ATS CVs, Domestic Rental, Shelter, or Recruitment CRM screen.
    const SHARED_COMMS_AND_UTILITY_TABS = new Set([
      'profile',
      'corporate-mail',
      'unified-communication',
      'data-import',
      'sent-messages',
    ]);
    const RECRUITMENT_AND_SHELTER_ONLY_TABS = new Set([
      ...CORPORATE_DEPARTMENTS.recruitment.allowedTabs.filter((t) => !SHARED_COMMS_AND_UTILITY_TABS.has(t)),
      ...CORPORATE_DEPARTMENTS.rental.allowedTabs.filter((t) => !SHARED_COMMS_AND_UTILITY_TABS.has(t)),
      ...CORPORATE_DEPARTMENTS.ats.allowedTabs.filter((t) => !SHARED_COMMS_AND_UTILITY_TABS.has(t)),
      ...CORPORATE_DEPARTMENTS.shelter.allowedTabs.filter((t) => !SHARED_COMMS_AND_UTILITY_TABS.has(t)),
      ...CORPORATE_DEPARTMENTS.logistics.allowedTabs.filter((t) => !SHARED_COMMS_AND_UTILITY_TABS.has(t)),
      'foreign-agency-portal',
      'agency-portal',
      'agent-portal',
      'recruitment',
      'shelter',
      'domestic-workers',
      'housemaid-shelter',
      'external-agencies',
      'worker-contracts',
      'musaned-escrow',
      'alsafeer-22-vault',
      'contract-clearances-profit',
      'worker-salaries-installments',
      'commissions-productivity',
      'warranty-quality-refunds',
      'custom-templates-reports',
      'archive-migration-wizard',
      'suppliers-agents',
      'agent-accounts',
      'clients',
      'new-client',
      'complaints',
      'create-complaint',
      'compensation-claims',
      'client-portal',
      'website-visitors',
      'group-dispatch',
      'branch-communication',
    ]);

    const KAS_COMPETITIONS_ONLY_TABS = new Set([
      'kas-suite',
      'kas-portal',
      'kas-standalone',
      'kas-company',
      'kas-exact-sheets',
      'kas-replica-tables',
      'kas-warehouse',
      'kas-wms',
      'warehouse-wms',
      'tenders-boq',
      'tenders',
      'boq',
      'kas-tenders',
      'boq-analytics',
      'kas-etmad',
      'kas-etmad-cloud',
      'etmad-cloud',
      'etmad',
      'kas-cloud-suite',
    ]);

    // KAS Trade Company employees (`company_id === 'KAS'`) can NEVER access Recruitment/Shelter/Musaned/External Agency screens
    // and non-warehouse KAS staff can NEVER bypass `kas-warehouse` / competitions boundaries via visibility grants.
    if (effectiveCompany === 'KAS' && !this.isAdmin(profile)) {
      if (RECRUITMENT_AND_SHELTER_ONLY_TABS.has(tabHref)) {
        return false;
      }
      // Exclusive KAS Enterprise WMS (`kas-warehouse` / `kas-wms` / `warehouse-wms`):
      // Strictly restricted to Hatem Salman and Firas Al-Hassan (plus Executive/Admin)
      if (tabHref === 'kas-warehouse' || tabHref === 'kas-wms' || tabHref === 'warehouse-wms') {
        return Boolean(effectiveOverride && effectiveOverride.includes('kas-warehouse'));
      }
      // Within KAS Company: `.imal` / `.showroom` sales staff cannot bypass into KAS Competitions via visibility grants
      if (
        KAS_COMPETITIONS_ONLY_TABS.has(tabHref) &&
        effectiveDept !== 'tenders' &&
        effectiveDept !== 'finance' &&
        !(effectiveOverride && effectiveOverride.includes(tabHref))
      ) {
        return false;
      }
      // Strict mutual separation between Car Showroom (`.showroom`) and Al-Imal (`.imal`) inside KAS
      const lowerKasEmail = (officialKas?.email || profile.email || '').trim().toLowerCase();
      const effectiveSuffix = (officialKas?.suffixCode || '').trim().toLowerCase();
      const isShowroomStaff = effectiveSuffix === 'showroom' || lowerKasEmail.includes('.showroom@');
      const isImalStaff = effectiveSuffix === 'imal' || lowerKasEmail.includes('.imal@');
      if (isShowroomStaff && tabHref === 'kas-imal') {
        return false;
      }
      if (isImalStaff && tabHref === 'kas-car-showroom') {
        return false;
      }
    }

    // Check granular Department & Per-Employee Visibility Engine (controlled by Eng. Abdulrahman):
    // 1) Explicit blocks (e.g., hiding Finance & Gov Hub from HR, or hiding any module from a specific employee) take priority!
    // 2) Explicit grants (`grantedHrefs`) allow Abdulrahman to unlock permitted screens after strict company/agency/warehouse gates pass!
    const canonicalHref =
      tabHref === 'government-hub' || tabHref === 'gov-integration-hub'
        ? 'gov-integrations'
        : tabHref === 'hospitality-admin'
          ? 'hospitality'
          : tabHref;
    const vis = resolveUserVisibilityAccess(SIDEBAR_MENU, {
      ...profile,
      company_id: effectiveCompany || profile.company_id,
      department_id: effectiveDept || profile.department_id,
    });
    if (vis.blockedHrefs.has(tabHref) || vis.blockedHrefs.has(canonicalHref)) {
      return false;
    }
    if (vis.grantedHrefs.has(tabHref) || vis.grantedHrefs.has(canonicalHref)) {
      return true;
    }

    if (this.isAdmin(profile) || effectiveDept === 'executive') {
      return true;
    }

    // Non-KAS employees (Recruitment / Shelter / Group Marketing) can NEVER access KAS Trade portals
    if (KAS_TRADE_EXCLUSIVE_TABS.has(tabHref) && effectiveCompany !== 'KAS') {
      return false;
    }

    // Allow all authorized KAS employees (Ahmed Al-Bashir, Hatem Salman, Mohammed Ismail, Firas Al-Hassan,
    // Galal, Karim, and KAS Accountants) to work in `kas-exact-sheets` / `kas-replica-tables`
    if (effectiveCompany === 'KAS') {
      if (tabHref === 'kas-exact-sheets' || tabHref === 'kas-replica-tables') {
        if (effectiveOverride && effectiveOverride.length > 0) {
          return (
            effectiveOverride.includes(tabHref) ||
            effectiveOverride.includes('tenders-boq') ||
            effectiveOverride.includes('kas-suite')
          );
        }
        return effectiveDept === 'tenders' || effectiveDept === 'finance';
      }
      // Within KAS Company: KAS Competitions (`kas-suite`, `tenders-boq`, `kas-etmad`) are restricted to
      // `tenders` (.trade) staff and KAS Trade Accountants (`finance` on KAS), NOT `.imal`/`.showroom` sales
      if (KAS_COMPETITIONS_ONLY_TABS.has(tabHref)) {
        if (effectiveOverride && effectiveOverride.length > 0) {
          return effectiveOverride.includes(tabHref);
        }
        return effectiveDept === 'tenders' || effectiveDept === 'finance';
      }
      // KAS Trade Accountants (`finance` on KAS): `.imal` accountant sees `kas-imal` only; general `.trade` accountant sees both `kas-car-showroom` and `kas-imal`
      if (
        (tabHref === 'kas-car-showroom' || tabHref === 'kas-imal' || tabHref === 'kas-commercial') &&
        effectiveDept === 'finance'
      ) {
        const lowerFinEmail = (officialKas?.email || profile.email || '').trim().toLowerCase();
        if (lowerFinEmail.includes('.imal@') && tabHref === 'kas-car-showroom') {
          return false;
        }
        if (lowerFinEmail.includes('.showroom@') && tabHref === 'kas-imal') {
          return false;
        }
        return true;
      }
    }

    // Enforce sub-role strict tab whitelist when present (drivers, cleaners, marketing creatives, KAS trade/commercial)
    if (effectiveOverride && effectiveOverride.length > 0) {
      return effectiveOverride.includes(tabHref) || effectiveDefaultTab === tabHref;
    }

    if (effectiveDefaultTab && effectiveDefaultTab === tabHref) {
      return true;
    }

    const deptDef = effectiveDept ? CORPORATE_DEPARTMENTS[effectiveDept] : null;
    if (deptDef && (deptDef.allowedTabs.includes('*') || deptDef.allowedTabs.includes(tabHref))) {
      return true;
    }

    for (const extraDeptId of effectiveExtraDepts) {
      const extraDef = CORPORATE_DEPARTMENTS[extraDeptId];
      if (extraDef && (extraDef.allowedTabs.includes('*') || extraDef.allowedTabs.includes(tabHref))) {
        return true;
      }
    }

    return false;
  },

  validateCompanyAccess(
    profile: UserProfile | null,
    targetCompanyId?: string,
    extraAllowedCompanies: string[] = []
  ): { allowed: boolean; reason?: string } {
    if (!profile) {
      return { allowed: false, reason: 'لم يتم العثور على ملف تعريف المستخدم.' };
    }
    if (!targetCompanyId) {
      return { allowed: true };
    }

    const normalizedTarget = targetCompanyId.trim().toUpperCase();
    const profOverride = getEmployeeProfileOverride(profile);
    const normalizedUserCompany = (profOverride?.companyId || profile.company_id || 'SAF')
      .trim()
      .toUpperCase();

    if (this.isExternalAgency(profile)) {
      if (normalizedTarget === 'KAS' || normalizedTarget === 'ALL') {
        return {
          allowed: false,
          reason: 'رفض أمني (عزل الوكلاء): حسابات الوكلاء الخارجيين معزولة ولا تملك صلاحية الدخول لهذا الكيان.',
        };
      }
      const allowedAgComps = (profile.authorized_companies || [normalizedUserCompany]).map((c) =>
        c.trim().toUpperCase()
      );
      if (allowedAgComps.includes(normalizedTarget)) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: `رفض أمني: هذا الوكيل الخارجي غير مصرح له بالتعامل مع الشركة (${normalizedTarget}).`,
      };
    }

    const isGroupAdmin = this.isAdmin(profile);

    if (normalizedTarget === 'ALL') {
      if (isGroupAdmin || normalizedUserCompany === 'ALL') return { allowed: true };
      const userCompName = COMPANY_AUTH_METADATA[normalizedUserCompany]?.nameAr || normalizedUserCompany;
      return {
        allowed: false,
        reason: `رفض أمني (عزل الصلاحيات): هذا الحساب يتبع لـ (${userCompName}) ولا يملك تصريح الدخول لبوابة الإدارة التنفيذية العليا للمجموعة.`,
      };
    }

    // Strict Standalone KAS Trade Company Isolation:
    // Among executives, ONLY Eng. Abdulrahman (`a.salif.dev@kas.sa`) and Chairman Khalid (`khalid@kas.sa`)
    // (plus dedicated KAS staff) can access KAS; blocked for all other management members.
    if (normalizedTarget === 'KAS') {
      if (this.canAccessKasCompanyOrReports(profile)) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: 'رفض أمني (عزل شركة كاس): الوصول لشركة كاس وتقاريرها مقتصر حصرياً على رئيس مجلس الإدارة ومبرمج النظام وموظفي الشركة المعتمدين.',
      };
    }

    // Conversely, KAS Trade Company staff (`company_id === 'KAS'`) CANNOT enter Recruitment/Shelter portals
    if (normalizedUserCompany === 'KAS' && normalizedTarget !== 'KAS' && !isGroupAdmin) {
      return {
        allowed: false,
        reason: 'رفض أمني (عزل الأنظمة): حسابك تابع لمنظومة شركة كاس للتجارة المستقلة ولا يرتبط بأنظمة شركات الاستقدام.',
      };
    }

    if (isGroupAdmin || normalizedUserCompany === 'ALL') return { allowed: true };

    const normalizedExtras = extraAllowedCompanies.map((c) => c.trim().toUpperCase());
    if (
      normalizedUserCompany === normalizedTarget ||
      normalizedExtras.includes(normalizedTarget) ||
      normalizedExtras.includes('*')
    ) {
      return { allowed: true };
    }

    const userCompName = COMPANY_AUTH_METADATA[normalizedUserCompany]?.nameAr || normalizedUserCompany;
    const targetCompName = COMPANY_AUTH_METADATA[normalizedTarget]?.nameAr || normalizedTarget;

    return {
      allowed: false,
      reason: `رفض أمني (عزل الشركات): هذا الحساب مسجل على ملاك (${userCompName}) ولا يملك تصريح الدخول لشركة (${targetCompName}).`,
    };
  },

  /**
   * Unified Corporate Login:
   * Authenticates the employee and automatically resolves their Company + Department,
   * locking the session to their specific department inside their company.
   */
  async signIn(
    identifier: string,
    password: string,
    _targetCompanyId?: string
  ): Promise<{
    data: UserProfile | null;
    error: { message: string } | null;
    mfa: MfaRequirement;
  }> {
    if (!identifier?.trim() || !password?.trim()) {
      return { data: null, error: { message: 'يرجى إدخال البريد الوظيفي (@kas.sa) وكلمة المرور القوية المعتمدة.' }, mfa: 'none' };
    }

    const cleanId = identifier.trim();

    // 0. Check Isolated External Agency Partner Account (local cache or Supabase SECURITY DEFINER RPC)
    const matchingExtAccount = getExternalAgencyAccountsSync().find(
      (a) =>
        a.email.toLowerCase() === cleanId.toLowerCase() ||
        a.username.toLowerCase() === cleanId.toLowerCase()
    );
    const allowCheck = matchingExtAccount ? { allowed: false, reason: '' } : validateAllowedCorporateEmail(cleanId);
    if (matchingExtAccount || !allowCheck.allowed) {
      const throttleKey = (matchingExtAccount?.email || cleanId).toLowerCase();
      const extThrottle = checkThrottle(throttleKey);
      if (extThrottle.blocked) {
        return {
          data: null,
          error: {
            message: `تم إيقاف المحاولة مؤقتاً بسبب محاولات فاشلة متعددة. حاول بعد ${extThrottle.remainingSeconds} ثانية.`,
          },
          mfa: 'none',
        };
      }
      const extVerify = matchingExtAccount
        ? verifyExternalAgencyCredentials(cleanId, password)
        : !cleanId.toLowerCase().endsWith('@kas.sa')
          ? await verifyExternalAgencyCredentialsAsync(cleanId, password)
          : { valid: false };
      if (!extVerify.valid || !extVerify.account) {
        if (matchingExtAccount || extVerify.reasonAr) {
          recordFailedAttempt(throttleKey);
          return {
            data: null,
            error: {
              message: extVerify.reasonAr || 'رفض أمني: بيانات دخول الوكيل الخارجي غير صحيحة.',
            },
            mfa: 'none',
          };
        }
        if (
          isSupabaseConfigured &&
          import.meta.env?.MODE !== 'test' &&
          !matchingExtAccount
        ) {
          const candidateHrEmail = cleanId.includes('@')
            ? cleanId.toLowerCase()
            : `${cleanId.toLowerCase()}@kas.sa`;
          if (!getExcludedEmailReason(candidateHrEmail)) {
            const hrBridge = await ensureSupabaseSession(candidateHrEmail, password);
            if (hrBridge.ok) {
              const { data: userData } = await supabase.auth
                .getUser()
                .catch(() => ({ data: { user: null } }));
              const authUser = userData?.user;
              const appMeta = (authUser?.app_metadata || {}) as Record<string, any>;
              const userMeta = (authUser?.user_metadata || {}) as Record<string, any>;
              const compRaw = String(appMeta.company_id || _targetCompanyId || 'SAF').trim();
              const compNorm = (
                ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'all'].includes(compRaw) ? compRaw : 'SAF'
              ) as StaffDirectoryEntry['company_id'];
              const deptRaw = String(appMeta.department_id || 'crm').trim() as DepartmentId;
              const deptNorm: DepartmentId = CORPORATE_DEPARTMENTS[deptRaw] ? deptRaw : 'crm';
              const deptDef = CORPORATE_DEPARTMENTS[deptNorm];
              const resolvedName = String(
                userMeta.full_name || candidateHrEmail.split('@')[0]
              );
              const resolvedRole = String(appMeta.role || 'موظف معتمد');
              const resolvedCode = String(
                appMeta.employee_code ||
                  userMeta.employee_code ||
                  `EMP-${compNorm.toUpperCase()}`
              );
              try {
                saveCustomEmployeePassword(candidateHrEmail, password.trim());
              } catch {
                // ignore if password has custom length
              }
              try {
                const existing = getCustomStaffDirectory().filter(
                  (c) => c.email.toLowerCase() !== candidateHrEmail
                );
                const syncedEntry: StaffDirectoryEntry = {
                  id: resolvedCode,
                  username: candidateHrEmail.split('@')[0],
                  email: candidateHrEmail,
                  full_name: resolvedName,
                  role: resolvedRole,
                  company_id: compNorm,
                  department_id: deptNorm,
                  default_tab: deptDef.defaultTab,
                  default_tab_title: deptDef.defaultTabTitle,
                  branch: String(appMeta.branch || 'الفرع الرئيسي - الرياض'),
                  badgeEmoji: '',
                  provisioned_by_hr: true,
                };
                localStorage.setItem(
                  CUSTOM_STAFF_STORAGE_KEY,
                  encryptStoragePayload(JSON.stringify([syncedEntry, ...existing]))
                );
              } catch {
                // ignore storage errors
              }
              clearFailedAttempts(throttleKey);
              clearFailedAttempts(candidateHrEmail);
              return this.signInWithDirectoryOrAutoRoute(
                candidateHrEmail,
                candidateHrEmail,
                _targetCompanyId || compNorm,
                resolvedName,
                undefined,
                'strong_password'
              );
            }
          }
        }
        return {
          data: null,
          error: {
            message:
              allowCheck.reason ||
              'رفض أمني: هذا البريد الإلكتروني غير مدرج في قائمة حسابات مجموعة خالد السليم المصرح لها بالتسجيل والدخول (@kas.sa).',
          },
          mfa: 'none',
        };
      }
      clearFailedAttempts(throttleKey);
      clearFailedAttempts(extVerify.account.email.toLowerCase());
      markBrowserSessionAuthenticated();
      const acc = extVerify.account;
      const agencyProfile: UserProfile = {
        id: acc.id,
        username: acc.username,
        full_name: `${acc.agency_name_ar} (${acc.contact_person})`,
        email: acc.email,
        role: 'External Agency Partner — شريك وكالة خارجية معتمدة',
        branch: `${acc.country} — بوابة الوكيل الخارجي`,
        company_id: acc.authorized_companies[0] || 'SAF',
        department_id: 'ats',
        department_name_ar: 'بوابة الوكيل الخارجي المعتمدة',
        default_tab: 'foreign-agency-portal',
        default_tab_title: `بوابة الوكيل الخارجي — ${acc.agency_name_ar}`,
        allowed_tabs_override: ['foreign-agency-portal'],
        authenticated_via: 'external_agency_key',
        account_type: 'external_agency',
        agency_id: acc.agency_id,
        agency_name: acc.agency_name_ar,
        authorized_companies: acc.authorized_companies,
        status: acc.status,
        created_at: acc.created_at,
      };
      setLockedSessionCompany(agencyProfile.company_id || 'SAF');
      setLockedSessionDepartment('ats');
      cacheProfile(agencyProfile);
      window.dispatchEvent(
        new CustomEvent('alsulaim-auth-updated', { detail: { profile: agencyProfile } })
      );
      return { data: agencyProfile, error: null, mfa: 'none' };
    }

    const email = this.resolveEmail(cleanId);
    const throttle = checkThrottle(email);
    if (throttle.blocked) {
      return {
        data: null,
        error: { message: `تم إيقاف المحاولة مؤقتاً بسبب محاولات فاشلة متعددة. حاول بعد ${throttle.remainingSeconds} ثانية.` },
        mfa: 'none',
      };
    }

    // 1. Cryptographically verify the employee's strong password against the salted SHA-256 digest
    const isStrongPasswordValid = verifyKasEmployeePassword(email, password);
    if (isStrongPasswordValid) {
      // Establish a real Supabase JWT before mounting workspace so RLS-protected data
      // (HR interviews, custodies, documents, inventory, etc.) reads & writes immediately across devices.
      const linkedGoogle = getLinkedGoogleAccountForKasEmail(email)?.googleEmail;
      const sessionOutcome = await establishSupabaseSessionSafely(email, password, linkedGoogle);
      if (sessionOutcome.rejected) {
        recordFailedAttempt(email);
        return {
          data: null,
          error: {
            message: sessionOutcome.error || 'رفض أمني: تعذر توثيق جلسة المصادقة السحابية مع الخادم.',
          },
          mfa: 'none',
        };
      }
      clearFailedAttempts(email);
      return this.signInWithDirectoryOrAutoRoute(
        cleanId,
        email,
        _targetCompanyId,
        undefined,
        undefined,
        'strong_password'
      );
    }

    // 2. Cross-device password update fallback: verify against server GoTrue if employee updated password on another device
    let bridgeExplicitlyRejected = false;
    const isEligibleCrossDeviceCorporate =
      Boolean(findAllowedKasEmployee(email)) ||
      (email.toLowerCase().endsWith('@kas.sa') && !getExcludedEmailReason(email));
    if (isSupabaseConfigured && import.meta.env?.MODE !== 'test' && isEligibleCrossDeviceCorporate) {
      const bridgeRes = await ensureSupabaseSession(email, password);
      if (bridgeRes.ok) {
        clearFailedAttempts(email);
        try {
          saveCustomEmployeePassword(email, password);
        } catch {
          // ignore
        }
        return this.signInWithDirectoryOrAutoRoute(
          cleanId,
          email,
          _targetCompanyId,
          undefined,
          undefined,
          'strong_password'
        );
      }
      if (bridgeRes.status === 401 || bridgeRes.status === 403) {
        bridgeExplicitlyRejected = true;
      }
    }

    // 3. Secondary Supabase Auth check ONLY when the Edge Session Bridge was unavailable (e.g. 404/503),
    // preventing redundant client-side HTTP 400 errors on /api/supabase-proxy/auth/v1/token?grant_type=password
    if (!DEMO_AUTH_ENABLED && isSupabaseConfigured && !bridgeExplicitlyRejected) {
      const supaRes = await this.signInWithSupabasePassword(email, password);
      if (supaRes.data && !supaRes.error) {
        return supaRes;
      }
    }

    recordFailedAttempt(email);
    return {
      data: null,
      error: {
        message:
          'رفض أمني: كلمة المرور غير صحيحة. يرجى إدخال كلمة المرور القوية المعتمدة لهذا الحساب (@kas.sa).',
      },
      mfa: 'none',
    };
  },

  signInWithDirectoryOrAutoRoute(
    cleanId: string,
    email: string,
    _targetCompanyId?: string,
    customFullName?: string,
    customAvatarUrl?: string,
    authenticatedVia:
      | 'strong_password'
      | 'approved_google'
      | 'supabase'
      | 'webauthn_biometric' = 'strong_password'
  ): {
    data: UserProfile;
    error: null;
    mfa: MfaRequirement;
  } {
    markBrowserSessionAuthenticated();

    const matchedGoogle = VERIFIED_FIREBASE_GOOGLE_ACCOUNTS.find(
      (g) =>
        g.email.toLowerCase() === email.toLowerCase() ||
        g.email.toLowerCase() === cleanId.toLowerCase()
    );
    const linkedBinding = getLinkedGoogleAccountForKasEmail(email);
    const cachedGoogle = getCachedGoogleProfile();
    const resolvedGooglePhoto =
      customAvatarUrl ||
      linkedBinding?.googlePhotoUrl ||
      (cachedGoogle?.email?.toLowerCase() === email.toLowerCase() ||
      (linkedBinding && cachedGoogle?.email?.toLowerCase() === linkedBinding.googleEmail.toLowerCase())
        ? cachedGoogle?.photoURL || undefined
        : undefined) ||
      matchedGoogle?.photoURL;

    // 1. Check Full Corporate Staff Directory (built-in + custom registered)
    const fullDir = getFullStaffDirectory();
    const directoryStaff = fullDir.find(
      (entry) =>
        entry.email.toLowerCase() === email.toLowerCase() ||
        entry.username.toLowerCase() === cleanId.toLowerCase() ||
        entry.id.toLowerCase() === cleanId.toLowerCase()
    );

    if (directoryStaff) {
      clearFailedAttempts(email);
      const deptDef = CORPORATE_DEPARTMENTS[directoryStaff.department_id] || CORPORATE_DEPARTMENTS.finance;
      const staffProfile: UserProfile = {
        id: directoryStaff.id,
        username: directoryStaff.username,
        full_name: customFullName?.trim() || directoryStaff.full_name,
        email: directoryStaff.email,
        role: directoryStaff.role,
        branch: directoryStaff.branch,
        avatar_url: resolvedGooglePhoto || directoryStaff.avatar_url,
        company_id: directoryStaff.company_id,
        department_id: directoryStaff.department_id,
        department_name_ar: deptDef.nameAr,
        default_tab: directoryStaff.default_tab || deptDef.defaultTab,
        default_tab_title: directoryStaff.default_tab_title || deptDef.defaultTabTitle,
        allowed_tabs_override: directoryStaff.allowed_tabs_override,
        extra_allowed_departments: directoryStaff.extra_allowed_departments,
        linked_google_email: linkedBinding?.googleEmail,
        authenticated_via: authenticatedVia,
        status: 'نشط',
        created_at: new Date().toISOString(),
      };

      setLockedSessionCompany(directoryStaff.company_id);
      setLockedSessionDepartment(directoryStaff.department_id);
      cacheProfile(staffProfile);
      window.dispatchEvent(new CustomEvent('alsulaim-auth-updated', { detail: { profile: staffProfile } }));

      return { data: staffProfile, error: null, mfa: 'none' };
    }

    // 2. Deterministic Corporate Auto-Routing for any valid employee email / username / ID
    clearFailedAttempts(email);
    const resolved = resolveDepartmentAndCompany(cleanId, undefined, _targetCompanyId);
    const compKey = resolved.companyId === 'all' ? 'ALL' : resolved.companyId.toUpperCase();
    const compMeta = COMPANY_AUTH_METADATA[compKey] || COMPANY_AUTH_METADATA.SAF;
    const localUsername = cleanId.includes('@') ? cleanId.split('@')[0] : cleanId;

    const autoProfile: UserProfile = {
      id: `USR-${compKey}-${resolved.departmentId.toUpperCase().slice(0, 3)}-AUTO`,
      username: localUsername,
      full_name:
        customFullName?.trim() ||
        matchedGoogle?.fullNameAr ||
        (resolved.departmentId === 'executive'
          ? 'الشيخ خالد بن عبدالعزيز السليم'
          : `موظف معتمد (${localUsername}) — ${compMeta.nameAr}`),
      email,
      role: matchedGoogle?.roleAr || `${resolved.departmentDef.nameAr} — ${compMeta.nameAr}`,
      branch: 'الفرع الرئيسي - الرياض',
      avatar_url: resolvedGooglePhoto,
      company_id: resolved.companyId,
      department_id: resolved.departmentId,
      department_name_ar: resolved.departmentDef.nameAr,
      default_tab: resolved.departmentDef.defaultTab,
      default_tab_title: resolved.departmentDef.defaultTabTitle,
      linked_google_email: linkedBinding?.googleEmail,
      authenticated_via: authenticatedVia,
      status: 'نشط',
      created_at: new Date().toISOString(),
    };

    setLockedSessionCompany(resolved.companyId);
    setLockedSessionDepartment(resolved.departmentId);
    cacheProfile(autoProfile);
    window.dispatchEvent(new CustomEvent('alsulaim-auth-updated', { detail: { profile: autoProfile } }));

    return { data: autoProfile, error: null, mfa: 'none' };
  },

  /**
   * Real Hardware Biometric Sign-In (W3C WebAuthn / FIDO2 Platform Authenticator).
   * Strictly verifies that:
   *  1. The identifier belongs to an authorized, non-excluded `@kas.sa` employee.
   *  2. An active biometric passkey is already enrolled for THIS exact employee on this device.
   *  3. The OS biometric sensor (`UV=1`) produces a valid ECDSA P-256 / RS256 cryptographic signature
   *     matching the employee's stored SPKI public key, `userHandle`, `rpIdHash`, `origin`, and `challenge`.
   */
  async signInWithBiometric(
    identifier: string,
    _targetCompanyId?: string
  ): Promise<{
    data: UserProfile | null;
    error: { message: string } | null;
    notEnrolled?: boolean;
    canceled?: boolean;
    credentialId?: string;
  }> {
    const cleanId = (identifier || '').trim();
    if (!cleanId) {
      return {
        data: null,
        error: { message: 'يرجى إدخال البريد الوظيفي (@kas.sa) للموظف المخوّل قبل مسح البصمة الرقمية.' },
      };
    }

    const allowCheck = validateAllowedCorporateEmail(cleanId);
    if (!allowCheck.allowed) {
      return {
        data: null,
        error: {
          message:
            allowCheck.reason ||
            'رفض أمني: هذا الحساب غير مدرج ضمن قائمة موظفي مجموعة خالد السليم المخوّلين بالدخول (@kas.sa).',
        },
      };
    }

    const email = this.resolveEmail(cleanId);
    const throttle = checkThrottle(email);
    if (throttle.blocked) {
      return {
        data: null,
        error: {
          message: `تم إيقاف المحاولة مؤقتاً بسبب محاولات فاشلة متعددة. حاول بعد ${throttle.remainingSeconds} ثانية.`,
        },
      };
    }

    const bioRes = await verifyAuthorizedUserBiometricLogin(email);
    if (!bioRes.success) {
      if (bioRes.tamperedOrMismatch) {
        recordFailedAttempt(email);
      }
      return {
        data: null,
        error: {
          message:
            bioRes.errorMessage ||
            'رفض أمني: فشلت مطابقة البصمة الرقمية مع بصمة الموظف المخوّل لهذا الحساب.',
        },
        notEnrolled: bioRes.notEnrolled,
        canceled: bioRes.canceled,
      };
    }

    if (bioRes.verifiedEmail && bioRes.verifiedEmail.toLowerCase() !== email.toLowerCase()) {
      recordFailedAttempt(email);
      return {
        data: null,
        error: {
          message: 'رفض أمني حاسم: هوية البصمة الممسوحة لا تطابق حساب الموظف المخوّل المطلوب الدخول إليه.',
        },
      };
    }

    clearFailedAttempts(email);
    markBrowserSessionAuthenticated();

    const routed = this.signInWithDirectoryOrAutoRoute(
      cleanId,
      email,
      _targetCompanyId,
      bioRes.verifiedFullName,
      undefined,
      'webauthn_biometric'
    );

    if (routed.data && _targetCompanyId) {
      const compAccess = this.validateCompanyAccess(routed.data, _targetCompanyId);
      if (!compAccess.allowed) {
        return {
          data: null,
          error: { message: compAccess.reason || 'رفض أمني: لا يملك هذا الحساب صلاحية الدخول لهذه الشركة.' },
        };
      }
    }

    return {
      data: routed.data,
      error: routed.error,
      credentialId: bioRes.credentialId,
    };
  },

  /**
   * Enrolls and cryptographically binds a real hardware biometric credential (`Touch ID` / `Face ID` / `Windows Hello`)
   * strictly AFTER verifying the authorized `@kas.sa` employee's Strong Password.
   */
  async enrollAuthorizedBiometricWithPassword(
    identifier: string,
    password: string,
    biometricType: 'Touch ID (بصمة إصبع)' | 'Face ID (بصمة وجه)' | 'بصمة مزدوجة' = 'Touch ID (بصمة إصبع)',
    _targetCompanyId?: string
  ): Promise<{
    data: UserProfile | null;
    credential?: RegisteredBiometricCredential;
    error: { message: string } | null;
    canceled?: boolean;
  }> {
    const cleanId = (identifier || '').trim();
    const cleanPass = (password || '').trim();
    if (!cleanId || !cleanPass) {
      return {
        data: null,
        error: {
          message: 'يتطلب تسجيل وربط البصمة الحقيقية إدخال البريد الوظيفي (@kas.sa) وكلمة المرور القوية المعتمدة أولاً.',
        },
      };
    }

    const allowCheck = validateAllowedCorporateEmail(cleanId);
    if (!allowCheck.allowed) {
      return {
        data: null,
        error: {
          message:
            allowCheck.reason ||
            'رفض أمني: لا يُسمح بتسجيل البصمة إلا للموظفين المعتمدين في مجموعة خالد السليم (@kas.sa).',
        },
      };
    }

    const email = this.resolveEmail(cleanId);
    const throttle = checkThrottle(email);
    if (throttle.blocked) {
      return {
        data: null,
        error: {
          message: `تم إيقاف المحاولة مؤقتاً بسبب محاولات فاشلة متعددة. حاول بعد ${throttle.remainingSeconds} ثانية.`,
        },
      };
    }

    let passwordVerified = verifyKasEmployeePassword(email, cleanPass);
    if (!passwordVerified && !DEMO_AUTH_ENABLED && isSupabaseConfigured) {
      const supaCheck = await this.signInWithSupabasePassword(email, cleanPass);
      if (supaCheck.data && !supaCheck.error) {
        passwordVerified = true;
      }
    }

    if (!passwordVerified) {
      recordFailedAttempt(email);
      return {
        data: null,
        error: {
          message:
            'رفض أمني: كلمة المرور غير صحيحة — لا يمكن تسجيل أو ربط بصمة رقمية إلا بعد إثبات هوية صاحب الحساب المخوّل.',
        },
      };
    }

    const kasEmp = findAllowedKasEmployee(email);
    const directoryMatch = getFullStaffDirectory().find(
      (s) => s.email.toLowerCase() === email.toLowerCase()
    );
    const resolved = resolveDepartmentAndCompany(email, undefined, _targetCompanyId);
    const compKey = resolved.companyId === 'all' ? 'ALL' : resolved.companyId.toUpperCase();
    const compMeta = COMPANY_AUTH_METADATA[compKey] || COMPANY_AUTH_METADATA.SAF;

    const enrollRes = await registerUserBiometric(
      {
        id: directoryMatch?.id || `USR-${compKey}-${email.split('@')[0].toUpperCase()}`,
        username: email.split('@')[0],
        email,
        fullName: kasEmp?.nameAr || directoryMatch?.full_name || email,
        companyId: resolved.companyId,
        systemScope: compMeta.nameAr,
      },
      biometricType,
      { password: cleanPass }
    );

    if (!enrollRes.success || !enrollRes.credential) {
      return {
        data: null,
        error: {
          message:
            enrollRes.errorMessage ||
            'تعذر إتمام تسجيل البصمة العتادية عبر مستشعر الجهاز.',
        },
        canceled: enrollRes.canceled,
      };
    }

    clearFailedAttempts(email);
    markBrowserSessionAuthenticated();
    void ensureSupabaseSession(email, cleanPass);

    const routed = this.signInWithDirectoryOrAutoRoute(
      cleanId,
      email,
      _targetCompanyId,
      kasEmp?.nameAr || directoryMatch?.full_name,
      undefined,
      'webauthn_biometric'
    );

    return {
      data: routed.data,
      credential: enrollRes.credential,
      error: routed.error,
    };
  },

  /** Direct Email Sign-In (validates against @kas.sa Corporate Whitelist, Exclusions & Strong Password). */
  async signInWithEmail(
    emailInput: string,
    fullName?: string,
    targetCompanyId?: string,
    password?: string
  ): Promise<{ data: UserProfile | null; error: { message: string } | null }> {
    const clean = (emailInput || '').trim();
    if (!clean) {
      return { data: null, error: { message: 'يرجى إدخال البريد الإلكتروني للمتابعة.' } };
    }
    const rawThrottleKey = clean.toLowerCase();
    const rawThrottle = checkThrottle(rawThrottleKey);
    if (rawThrottle.blocked) {
      return {
        data: null,
        error: {
          message: `تم إيقاف المحاولة مؤقتاً بسبب محاولات فاشلة متعددة. حاول بعد ${rawThrottle.remainingSeconds} ثانية.`,
        },
      };
    }

    const excludedEarly = getExcludedEmailReason(clean);
    if (excludedEarly) {
      recordFailedAttempt(rawThrottleKey);
      return { data: null, error: { message: excludedEarly } };
    }

    const allowCheck = validateAllowedCorporateEmail(clean);
    const candidateEmail = clean.includes('@') ? clean.toLowerCase() : this.resolveEmail(clean);
    const isTestEnv = Boolean((import.meta as any)?.env?.VITEST || import.meta.env?.MODE === 'test');

    // Cross-device support for newly hired employees provisioned by HR in public.kas_allowed_emails + Supabase Auth
    if (
      (!allowCheck.allowed || (!verifyKasEmployeePassword(candidateEmail, password || '') && !findAllowedKasEmployee(candidateEmail))) &&
      password?.trim() &&
      isSupabaseConfigured &&
      !isDummySupabase &&
      !isTestEnv &&
      !findAllowedKasEmployee(candidateEmail)
    ) {
      const remoteOutcome = await establishSupabaseSessionSafely(candidateEmail, password.trim());
      if (remoteOutcome.ok) {
        const { data: userData } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
        const authUser = userData?.user;
        const appMeta = (authUser?.app_metadata || {}) as Record<string, any>;
        const userMeta = (authUser?.user_metadata || {}) as Record<string, any>;
        const compRaw = String(appMeta.company_id || targetCompanyId || 'SAF').trim();
        const compNorm = (['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'all'].includes(compRaw) ? compRaw : 'SAF') as StaffDirectoryEntry['company_id'];
        const deptRaw = String(appMeta.department_id || 'crm').trim() as DepartmentId;
        const deptNorm: DepartmentId = CORPORATE_DEPARTMENTS[deptRaw] ? deptRaw : 'crm';
        const deptDef = CORPORATE_DEPARTMENTS[deptNorm];
        const resolvedName = String(userMeta.full_name || fullName || candidateEmail.split('@')[0]);
        const resolvedRole = String(appMeta.role || 'موظف معتمد');
        const resolvedCode = String(appMeta.employee_code || userMeta.employee_code || `EMP-${compNorm.toUpperCase()}`);
        try {
          saveCustomEmployeePassword(candidateEmail, password.trim());
          const existing = getCustomStaffDirectory().filter(
            (c) => c.email.toLowerCase() !== candidateEmail
          );
          const syncedEntry: StaffDirectoryEntry = {
            id: resolvedCode,
            username: candidateEmail.split('@')[0],
            email: candidateEmail,
            full_name: resolvedName,
            role: resolvedRole,
            company_id: compNorm,
            department_id: deptNorm,
            default_tab: deptDef.defaultTab,
            default_tab_title: deptDef.defaultTabTitle,
            branch: String(appMeta.branch || 'الفرع الرئيسي - الرياض'),
            badgeEmoji: '',
            provisioned_by_hr: true,
          };
          localStorage.setItem(
            CUSTOM_STAFF_STORAGE_KEY,
            encryptStoragePayload(JSON.stringify([syncedEntry, ...existing]))
          );
        } catch {
          // ignore storage errors
        }
        clearFailedAttempts(rawThrottleKey);
        clearFailedAttempts(candidateEmail);
        markBrowserSessionAuthenticated();
        const res = this.signInWithDirectoryOrAutoRoute(
          candidateEmail,
          candidateEmail,
          targetCompanyId || compNorm,
          resolvedName,
          undefined,
          'strong_password'
        );
        return { data: res.data, error: res.error };
      }
    }

    if (!allowCheck.allowed) {
      recordFailedAttempt(rawThrottleKey);
      return {
        data: null,
        error: {
          message:
            allowCheck.reason ||
            'رفض أمني: هذا البريد الإلكتروني غير مدرج في قائمة حسابات مجموعة خالد السليم المصرح لها بالتسجيل والدخول (@kas.sa).',
        },
      };
    }
    const email = this.resolveEmail(clean);
    const throttle = checkThrottle(email);
    if (throttle.blocked) {
      return {
        data: null,
        error: {
          message: `تم إيقاف المحاولة مؤقتاً بسبب محاولات فاشلة متعددة. حاول بعد ${throttle.remainingSeconds} ثانية.`,
        },
      };
    }

    if (!password?.trim() || !verifyKasEmployeePassword(email, password)) {
      recordFailedAttempt(email);
      return {
        data: null,
        error: {
          message:
            'يتطلب تسجيل الدخول بالبريد المؤسسي (@kas.sa) إدخال كلمة المرور القوية المعتمدة الخاصة بالموظف.',
        },
      };
    }

    const linkedGoogle = getLinkedGoogleAccountForKasEmail(email)?.googleEmail;
    const sessionOutcome = await establishSupabaseSessionSafely(email, password, linkedGoogle);
    if (sessionOutcome.rejected) {
      recordFailedAttempt(email);
      return {
        data: null,
        error: {
          message: sessionOutcome.error || 'رفض أمني: تعذر توثيق جلسة المصادقة السحابية مع الخادم.',
        },
      };
    }

    clearFailedAttempts(rawThrottleKey);
    clearFailedAttempts(email);
    const res = this.signInWithDirectoryOrAutoRoute(
      clean,
      email,
      targetCompanyId,
      fullName,
      undefined,
      'strong_password'
    );
    return { data: res.data, error: res.error };
  },

  async getMfaRequirement(): Promise<MfaRequirement> {
    if (!isSupabaseConfigured || !MFA_REQUIRED) return 'none';
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !data) {
      return MFA_REQUIRED ? 'enroll' : 'none';
    }
    if (data.currentLevel === 'aal2') return 'none';
    if (data.nextLevel === 'aal2') return 'verify';
    return MFA_REQUIRED ? 'enroll' : 'none';
  },

  async enrollTotp(): Promise<{ data: TotpEnrollment | null; error: string | null }> {
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const stale = (factors?.all || []).filter(f => f.factor_type === 'totp' && f.status !== 'verified');
    for (const f of stale) {
      await supabase.auth.mfa.unenroll({ factorId: f.id });
    }

    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `ERP-${new Date().toISOString().slice(0, 10)}`,
    });
    if (error || !data) {
      return {
        data: null,
        error: error?.message?.toLowerCase().includes('disabled')
          ? 'التحقق الثنائي (TOTP) غير مُفعّل في إعدادات Supabase. يرجى من مدير النظام تفعيله.'
          : error?.message || 'تعذّر بدء تسجيل التحقق الثنائي.',
      };
    }
    return {
      data: { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri },
      error: null,
    };
  },

  async verifyTotp(code: string, factorId?: string): Promise<{ success: boolean; error: string | null }> {
    if (!/^\d{6}$/.test(code)) {
      return { success: false, error: 'يرجى إدخال رمز التحقق المكون من 6 أرقام' };
    }
    let targetFactorId = factorId;
    if (!targetFactorId) {
      const { data: factors, error } = await supabase.auth.mfa.listFactors();
      if (error) return { success: false, error: error.message };
      targetFactorId = factors?.totp?.[0]?.id;
      if (!targetFactorId) return { success: false, error: 'لا يوجد جهاز تحقق مسجّل لهذا الحساب.' };
    }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: targetFactorId, code });
    if (error) {
      return { success: false, error: 'رمز التحقق غير صحيح أو منتهي الصلاحية.' };
    }
    return { success: true, error: null };
  },

  async getUserProfile(userId: string): Promise<{ data: UserProfile | null; error: any }> {
    if (!isSupabaseConfigured || isDummySupabase || isSupabaseCircuitOpen() || !hasActiveSupabaseAuthSession()) {
      return { data: null, error: null };
    }
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId || '');
    if (!isUuid) {
      return { data: null, error: null };
    }
    if (!(globalThis as any).__KAS_SYSTEM_USERS_TABLE_MISSING__) {
      try {
        const { data, error } = await supabase.from('system_users').select('*').eq('id', userId).maybeSingle();
        if (error) {
          (globalThis as any).__KAS_SYSTEM_USERS_TABLE_MISSING__ = true;
          return { data: null, error: null };
        }
        return { data: (data as UserProfile) || null, error: null };
      } catch {
        (globalThis as any).__KAS_SYSTEM_USERS_TABLE_MISSING__ = true;
      }
    }
    return { data: null, error: null };
  },

  async signOut() {
    try {
      sessionStorage.setItem('ALSULAIM_EXPLICIT_LOGOUT', 'true');
      sessionStorage.removeItem('ALSULAIM_SESSION_AUTHENTICATED_V2');
      localStorage.removeItem('ALSULAIM_ACTIVE_COMPANY');
      localStorage.removeItem('alsulaim_active_company');
      localStorage.removeItem('ALSULAIM_TARGET_SYSTEM');
    } catch {
      // ignore
    }
    cacheProfile(null);
    cacheGoogleProfile(null);
    setLockedSessionCompany(null);
    setLockedSessionDepartment(null);
    clearStaleSupabaseAuthStorage(false);
    queryClient.clear();
    erpIndexedStorage.resetSessionRuntimeCaches();
    multiTierCacheEngine.invalidateAll();
    if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
      void fetch('/api/auth/supabase-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout_edge_cookie' }),
      }).catch(() => {});
    }
    await signOutFirebase();
    window.dispatchEvent(new CustomEvent('alsulaim-auth-updated', { detail: { profile: null } }));
    if (!isSupabaseConfigured) return { error: null };
    try {
      const { error } = await supabase.auth.signOut();
      return { error };
    } catch {
      return { error: null };
    }
  },

  async signInWithSupabasePassword(
    email: string,
    password: string
  ): Promise<{ data: UserProfile | null; error: { message: string } | null; mfa: MfaRequirement }> {
    if (!isSupabaseConfigured) {
      return { data: null, error: notConfiguredError(), mfa: 'none' };
    }
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data?.user) {
        recordFailedAttempt(email);
        const unconfirmed = error?.message?.toLowerCase().includes('not confirmed');
        return {
          data: null,
          error: {
            message: unconfirmed
              ? 'لم يتم تأكيد البريد الإلكتروني بعد. تحقق من بريدك ثم حاول مجدداً.'
              : 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
          },
          mfa: 'none',
        };
      }

      clearFailedAttempts(email);
      const { data: dbProfile } = await this.getUserProfile(data.user.id);
      const profile = dbProfile || buildProfileFromAuthUser(data.user, email);
      setLockedSessionCompany(profile.company_id || null);
      setLockedSessionDepartment((profile.department_id as DepartmentId) || null);
      cacheProfile(profile);
      markBrowserSessionAuthenticated();
      const mfa = await this.getMfaRequirement();
      return { data: profile, error: null, mfa };
    } catch (e: any) {
      return { data: null, error: { message: e?.message || 'تعذّر الاتصال بخدمة المصادقة.' }, mfa: 'none' };
    }
  },

  /** Passwordless e-mail sign-in link (dispatches verified https://kas-erp.com link via Edge Resend bridge). */
  async sendMagicLink(identifier: string): Promise<{ error: string | null; user?: UserProfile }> {
    const clean = (identifier || '').trim();
    if (!clean) {
      return { error: 'يرجى إدخال البريد الإلكتروني أولاً.' };
    }
    const excludedReason = getExcludedEmailReason(clean);
    if (excludedReason) {
      return { error: excludedReason };
    }
    const email = clean.includes('@') ? clean.toLowerCase() : this.resolveEmail(clean);
    const isTestEnv = Boolean((import.meta as any)?.env?.VITEST || import.meta.env?.MODE === 'test');

    if (isSupabaseConfigured && !isTestEnv) {
      try {
        const edgeResp = await fetch('/api/auth/supabase-session', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'send_magic_link',
            email,
          }),
        });
        if (edgeResp.ok) {
          const edgeData = await edgeResp.json().catch(() => ({}));
          if (edgeData?.ok) {
            return { error: null };
          }
        } else if (edgeResp.status === 403 || edgeResp.status === 400) {
          const edgeData = await edgeResp.json().catch(() => ({}));
          return {
            error:
              edgeData?.error ||
              'رفض أمني: هذا البريد الإلكتروني غير مدرج في قائمة حسابات مجموعة خالد السليم المصرح لها بالتسجيل والدخول (@kas.sa).',
          };
        }
      } catch {
        // Fallback to direct Supabase OTP below if Edge endpoint is offline
      }
    }

    const allowCheck = validateAllowedCorporateEmail(clean);
    if (!allowCheck.allowed) {
      return {
        error:
          allowCheck.reason ||
          'رفض أمني: هذا البريد الإلكتروني غير مدرج في قائمة حسابات مجموعة خالد السليم المصرح لها بالتسجيل والدخول (@kas.sa).',
      };
    }
    if (isSupabaseConfigured) {
      try {
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: authRedirectUrl(), shouldCreateUser: false },
        });
        if (!error) {
          return { error: null };
        }
      } catch {
        // Ignore network errors
      }
    }
    return {
      error:
        'يرجى تسجيل الدخول باستخدام كلمة المرور القوية المعتمدة لحسابك (@kas.sa)، أو عبر حساب Google الشخصي بعد اعتماده من داخل اللوحة.',
    };
  },

  /** Sends a password-recovery e-mail pointing strictly to https://kas-erp.com/login (never localhost). */
  async requestPasswordReset(identifier: string): Promise<{ error: string | null }> {
    const clean = (identifier || '').trim();
    if (!clean) return { error: 'يرجى إدخال البريد الإلكتروني أولاً.' };
    const excludedReason = getExcludedEmailReason(clean);
    if (excludedReason) return { error: excludedReason };
    const email = clean.includes('@') ? clean.toLowerCase() : this.resolveEmail(clean);
    const isTestEnv = Boolean((import.meta as any)?.env?.VITEST || import.meta.env?.MODE === 'test');

    if (isSupabaseConfigured && !isTestEnv) {
      try {
        const edgeResp = await fetch('/api/auth/supabase-session', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'send_password_recovery',
            email,
          }),
        });
        if (edgeResp.ok) {
          const edgeData = await edgeResp.json().catch(() => ({}));
          if (edgeData?.ok) {
            return { error: null };
          }
        } else if (edgeResp.status === 403 || edgeResp.status === 400) {
          const edgeData = await edgeResp.json().catch(() => ({}));
          return {
            error:
              edgeData?.error ||
              'هذا البريد غير مسجل ضمن حسابات الموظفين المعتمدة في المنظومة.',
          };
        }
      } catch {
        // Fallback to Supabase direct recovery with kas-erp.com redirect below
      }
    }

    if (isSupabaseConfigured) {
      try {
        await supabase.auth.resetPasswordForEmail(email, { redirectTo: authRedirectUrl() });
      } catch {
        // Ignore network errors when local/offline
      }
    }
    return { error: null };
  },

  /** Sets a new strong password for the currently authenticated (or recovering) user. */
  async updatePassword(newPassword: string, recoveryEmailHint?: string): Promise<{ error: string | null }> {
    const policy = validateStrongPasswordPolicy(newPassword);
    if (!policy.valid) {
      return { error: policy.reason || 'كلمة المرور الجديدة لا تستوفي معايير القوة المؤسسية.' };
    }
    const current = this.getCurrentUser();
    let targetEmail = (current?.email || recoveryEmailHint || '').trim().toLowerCase();
    if (!targetEmail && isSupabaseConfigured) {
      try {
        const { data } = await supabase.auth.getUser();
        targetEmail = (data?.user?.email || '').trim().toLowerCase();
      } catch {
        // ignore
      }
    }
    if (targetEmail) {
      try {
        saveCustomEmployeePassword(targetEmail, newPassword);
      } catch (e: any) {
        return { error: e?.message || 'تعذر تحديث كلمة المرور.' };
      }
    }
    if (!isSupabaseConfigured) return { error: null };
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      return { error: error ? error.message : null };
    } catch {
      return { error: null };
    }
  },

  /**
   * Second-Time Google Authentication:
   * Only allows Google accounts that were explicitly bound & approved by an authenticated
   * @kas.sa employee inside the ERP Dashboard after signing in with their strong password.
   */
  async signInWithGoogle(googleAccount?: {
    email?: string;
    full_name?: string;
    avatar_url?: string;
  }): Promise<{ data?: UserProfile | null; error: { message: string } | null }> {
    const completeApprovedGoogleSignIn = async (
      googleEmailInput: string,
      displayNameHint?: string,
      photoHint?: string,
      firebaseUid?: string,
      idToken?: string
    ): Promise<{ data?: UserProfile | null; error: { message: string } | null }> => {
      const cleanGoogle = googleEmailInput.trim().toLowerCase();
      const excluded = getExcludedEmailReason(cleanGoogle);
      if (excluded) {
        cacheGoogleProfile(null);
        return { data: null, error: { message: excluded } };
      }

      let binding = findBindingByGoogleEmail(cleanGoogle);
      if (!binding && isSupabaseConfigured && idToken) {
        // Cross-device Google Sign-In: check if employee bound this Google account on another device
        const serverLookup = await ensureSupabaseSessionFromGoogleToken('', idToken);
        if (serverLookup.ok && serverLookup.email) {
          const matchedEmp = findAllowedKasEmployee(serverLookup.email);
          if (matchedEmp) {
            binding = {
              kasEmail: matchedEmp.email,
              googleEmail: cleanGoogle,
              employeeId: matchedEmp.id,
              employeeNameAr: matchedEmp.nameAr,
              roleAr: matchedEmp.titleAr,
              companyId: matchedEmp.company_id,
              departmentId: matchedEmp.department_id,
              googleDisplayName: displayNameHint || matchedEmp.nameAr,
              googlePhotoUrl: photoHint,
              approvedAt: new Date().toISOString(),
            };
            try {
              const others = getApprovedGoogleBindings().filter(
                (b) =>
                  b.kasEmail.toLowerCase() !== matchedEmp.email.toLowerCase() &&
                  b.googleEmail.toLowerCase() !== cleanGoogle
              );
              localStorage.setItem(
                APPROVED_GOOGLE_BINDINGS_KEY,
                encryptStoragePayload(JSON.stringify([binding, ...others]))
              );
            } catch {
              // ignore
            }
          }
        }
      }
      if (!binding) {
        cacheGoogleProfile(null);
        return {
          data: null,
          error: {
            message:
              'رفض أمني: حساب Google هذا غير معتمد بعد. يرجى تسجيل الدخول للمرة الأولى بالبريد الوظيفي (@kas.sa) وكلمة المرور القوية، ثم اعتماد حساب Google الخاص بك من داخل اللوحة.',
          },
        };
      }

      const officialKas = findAllowedKasEmployee(binding.kasEmail);
      if (!officialKas || getExcludedEmailReason(officialKas.email)) {
        cacheGoogleProfile(null);
        return {
          data: null,
          error: {
            message: 'رفض أمني: الحساب الوظيفي المرتبط بهذا البريد غير مصرح له بالدخول.',
          },
        };
      }

      if (isSupabaseConfigured && idToken) {
        try {
          await Promise.race([
            ensureSupabaseSessionFromGoogleToken(officialKas.email, idToken),
            new Promise<void>((resolve) => setTimeout(resolve, 4000)),
          ]);
        } catch (e) {
          console.warn('[Hybrid Auth] Supabase Google token bridge skipped:', e);
        }
      }

      const syncedPhoto =
        photoHint ||
        binding.googlePhotoUrl ||
        undefined;

      cacheGoogleProfile({
        uid: firebaseUid || `GGL-${officialKas.id}`,
        email: cleanGoogle,
        displayName: displayNameHint || binding.googleDisplayName || officialKas.nameAr,
        photoURL: syncedPhoto || null,
        phoneNumber: null,
        emailVerified: true,
        lastLoginAt: new Date().toISOString(),
        idToken: idToken || '',
      });

      const res = this.signInWithDirectoryOrAutoRoute(
        officialKas.email,
        officialKas.email,
        officialKas.company_id,
        officialKas.nameAr,
        syncedPhoto,
        'approved_google'
      );
      res.data.linked_google_email = cleanGoogle;
      res.data.authenticated_via = 'approved_google';
      if (syncedPhoto) {
        res.data.avatar_url = syncedPhoto;
      }
      cacheProfile(res.data);
      window.dispatchEvent(new CustomEvent('alsulaim-auth-updated', { detail: { profile: res.data } }));
      return { data: res.data, error: null };
    };

    // 1. Explicit Google account chosen / entered in Google Sign-In Modal
    const explicitEmail = googleAccount?.email?.trim().toLowerCase();
    if (explicitEmail) {
      return completeApprovedGoogleSignIn(
        explicitEmail,
        googleAccount?.full_name,
        googleAccount?.avatar_url
      );
    }

    // 2. Live Firebase OAuth Popup
    if (isFirebaseConfigured) {
      const fbResult = await signInWithGoogleFirebase();
      if (fbResult.data && fbResult.data.email) {
        const res = await completeApprovedGoogleSignIn(
          fbResult.data.email,
          fbResult.data.displayName || undefined,
          fbResult.data.photoURL || undefined,
          fbResult.data.uid,
          fbResult.data.idToken
        );
        if (res.error) {
          await signOutFirebase().catch(() => {});
        }
        return res;
      }
      if (fbResult.error) {
        return { data: null, error: fbResult.error };
      }
    }

    return {
      data: null,
      error: {
        message:
          'يرجى اختيار أو إدخال حساب Google المعتمد المرتبط بملفك الوظيفي لإتمام تسجيل الدخول.',
      },
    };
  },

  async getSession() {
    // 1. Check cached verified corporate / email session
    const cached = this.getCurrentUser();
    if (cached) {
      return {
        session: {
          user: {
            id: cached.id,
            email: cached.email,
            profile: cached,
          },
        },
        error: null,
      };
    }

    if (!isSupabaseConfigured) return { session: null, error: null };
    try {
      let { data: { session }, error } = await supabase.auth.getSession();

      // Seamless Cross-Subdomain SSO across *.kas-erp.com (e.g. kas-erp.com -> saf.kas-erp.com):
      // Recover verified HMAC HttpOnly `.kas-erp.com` cookie when opening a company subdomain
      const isTestEnv = Boolean((import.meta as any)?.env?.VITEST || import.meta.env?.MODE === 'test');
      const explicitLogout =
        typeof sessionStorage !== 'undefined' &&
        sessionStorage.getItem('ALSULAIM_EXPLICIT_LOGOUT') === 'true';
      if (!session?.user && !isTestEnv && !explicitLogout && typeof window !== 'undefined') {
        const edgeRecovered = await recoverSupabaseSessionFromEdgeOrGoogle().catch(() => null);
        if (edgeRecovered?.ok) {
          const refreshed = await supabase.auth.getSession();
          session = refreshed.data.session;
          error = refreshed.error;
        }
      }

      if (session?.user) {
        const cachedSame = this.getCurrentUser();
        if (
          cachedSame?.email &&
          session.user.email &&
          cachedSame.email.toLowerCase() === session.user.email.toLowerCase()
        ) {
          return { session: { ...session, user: { ...session.user, profile: cachedSame } }, error };
        }
        // Authoritative @kas.sa corporate staff resolve directly from directory without hitting /rest/v1/users
        const officialEmp = session.user.email ? findAllowedKasEmployee(session.user.email) : null;
        const { data: profile } = officialEmp
          ? { data: null }
          : await this.getUserProfile(session.user.id);
        const resolvedProfile = profile || buildProfileFromAuthUser(session.user, session.user.email || '');

        // Enforce strict company subdomain access check on cross-subdomain SSO
        if (typeof window !== 'undefined') {
          const hostCtx = resolvePortalContextFromHostname(window.location?.hostname);
          const subCode = (hostCtx?.portalCode || '').trim().toUpperCase();
          if (['SAF', 'TOP', 'YAQ', 'DAR', 'KAS'].includes(subCode)) {
            const access = this.validateCompanyAccess(resolvedProfile, subCode);
            if (!access.allowed) {
              await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
              return { session: null, error: null };
            }
          }
        }

        cacheProfile(resolvedProfile);
        markBrowserSessionAuthenticated();
        return {
          session: { ...session, user: { ...session.user, profile: resolvedProfile } },
          error,
        };
      }
      return { session: null, error: null };
    } catch {
      return { session: null, error: null };
    }
  },

  onAuthStateChange(callback: (event: string, session: any) => void) {
    if (!isSupabaseConfigured) {
      const cached = this.getCurrentUser();
      callback('INITIAL_SESSION', cached ? { user: { id: cached.id, email: cached.email, profile: cached } } : null);
      return { data: { subscription: { unsubscribe: () => {} } } };
    }
    return supabase.auth.onAuthStateChange((event, session) => {
      if (!session?.user) {
        const cached = this.getCurrentUser();
        if (cached && event !== 'SIGNED_OUT') {
          callback(event, { user: { id: cached.id, email: cached.email, profile: cached } });
          return;
        }
        cacheProfile(null);
        callback(event, null);
        return;
      }
      const authUser = session.user;
      // Keep the directory-routed profile (department, tabs, role) when the Supabase
      // session belongs to the same employee (created by the session bridge).
      const cachedSame = this.getCurrentUser();
      if (
        cachedSame &&
        cachedSame.email &&
        authUser.email &&
        cachedSame.email.toLowerCase() === authUser.email.toLowerCase()
      ) {
        callback(event, { ...session, user: { ...authUser, profile: cachedSame } });
        return;
      }
      setTimeout(async () => {
        const officialEmp = authUser.email ? findAllowedKasEmployee(authUser.email) : null;
        const { data: profile } = officialEmp
          ? { data: null }
          : await this.getUserProfile(authUser.id);
        const resolved = profile || buildProfileFromAuthUser(authUser, authUser.email || '');
        cacheProfile(resolved);
        callback(event, { ...session, user: { ...authUser, profile: resolved } });
      }, 0);
    });
  },

  isExternalAgency(user: UserProfile | null | undefined): boolean {
    if (!user) return false;
    return (
      user.account_type === 'external_agency' ||
      Boolean(user.agency_id) ||
      user.authenticated_via === 'external_agency_key'
    );
  },

  canViewGroupAnalytics(user: UserProfile | null): boolean {
    if (!user) return false;
    if (this.isExternalAgency(user)) return false;
    return isExecutiveAnalyticsViewerEmail(user.email);
  },

  canAccessKasCompanyOrReports(user: UserProfile | null): boolean {
    if (!user) return false;
    if (this.isExternalAgency(user)) return false;
    if (canExecutiveAccessKasCompany(user.email)) return true;
    const profOverride = getEmployeeProfileOverride(user);
    const officialKas = user.email ? findAllowedKasEmployee(user.email) : null;
    const effectiveCompany = (
      profOverride?.companyId ||
      officialKas?.company_id ||
      user.company_id ||
      ''
    )
      .trim()
      .toUpperCase();
    return effectiveCompany === 'KAS';
  },

  isAdmin(user: UserProfile | null): boolean {
    if (!user) return false;
    if (this.isExternalAgency(user)) return false;
    const lowerEmail = user.email?.toLowerCase() || '';
    return (
      user.department_id === 'executive' ||
      lowerEmail === 'khalid@kas.sa' ||
      lowerEmail === 'a.salif.dev@kas.sa' ||
      user.role.includes('مطور النظام') ||
      ['رئيس مجلس الإدارة', 'رئيس المجموعة', 'مدير نظام', 'مدير تنفيذي'].includes(user.role)
    );
  },

  canManageModuleVisibility(user: UserProfile | null): boolean {
    if (!user) return false;
    return isVisibilityControllerUser(user) || this.isAdmin(user);
  },

  isFinance(user: UserProfile | null): boolean {
    if (!user) return false;
    return (
      user.department_id === 'finance' ||
      this.isAdmin(user) ||
      user.role.includes('محاسب') ||
      user.role.includes('حسابات') ||
      user.role.includes('مالي')
    );
  },

  isHR(user: UserProfile | null): boolean {
    if (!user) return false;
    return (
      user.department_id === 'hr' ||
      this.isAdmin(user) ||
      user.role.includes('موارد بشرية') ||
      user.role.includes('شؤون الموظفين')
    );
  },

  isOperations(user: UserProfile | null): boolean {
    if (!user) return false;
    return (
      ['recruitment', 'rental', 'ats', 'shelter', 'tenders'].includes(user.department_id || '') ||
      this.isAdmin(user)
    );
  },

  getCurrentUser(): UserProfile | null {
    // A profile only exists after an explicit, successful sign-in. No automatic sessions.
    try {
      const raw = decryptStoragePayload(localStorage.getItem(AUTH_USER_CACHE_KEY));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as UserProfile;
      if (parsed?.email && getExcludedEmailReason(parsed.email)) {
        return null;
      }
      if (parsed?.email) {
        const official = findAllowedKasEmployee(parsed.email);
        const profileOverride =
          useModuleVisibilityStore.getState().employeeProfileOverrides?.[
            parsed.email.trim().toLowerCase()
          ];
        if (official) {
          const linkedBinding = getLinkedGoogleAccountForKasEmail(official.email);
          return {
            ...parsed,
            id: official.id,
            username: official.username,
            full_name: official.nameAr,
            role: profileOverride?.titleAr || official.titleAr,
            branch: profileOverride?.branch || official.branch || parsed.branch,
            company_id: profileOverride?.companyId || official.company_id,
            department_id: (profileOverride?.departmentId as DepartmentId) || official.department_id,
            default_tab: official.defaultTab,
            default_tab_title: official.defaultTabTitle,
            allowed_tabs_override: official.allowedTabsOverride,
            extra_allowed_departments: official.extraAllowedDepartments,
            linked_google_email: linkedBinding?.googleEmail || parsed.linked_google_email,
          };
        }
        if (profileOverride) {
          return {
            ...parsed,
            role: profileOverride.titleAr || parsed.role,
            branch: profileOverride.branch || parsed.branch,
            company_id: profileOverride.companyId || parsed.company_id,
            department_id: (profileOverride.departmentId as DepartmentId) || parsed.department_id,
          };
        }
      }
      return parsed;
    } catch {
      return null;
    }
  },

  isCustomerService(user: UserProfile | null): boolean {
    if (!user) return false;
    return user.department_id === 'crm' || this.isAdmin(user);
  },
};

export default authService;
import { describe, it, expect, beforeEach } from 'vitest';
import {
  authService,
  EXECUTIVE_ANALYTICS_VIEWERS,
  EXECUTIVE_ANALYTICS_TABS,
  type UserProfile,
  type DepartmentId,
} from '../authService';
import { findAllowedKasEmployee } from '../../config/kasAllowedEmails';
import { resolveUserVisibilityAccess, useModuleVisibilityStore } from '../moduleVisibility';
import { SIDEBAR_MENU } from '../../data/sidebarMenu';

function buildProfileFromDirectory(
  email: string,
  overrides?: Partial<UserProfile>
): UserProfile {
  const emp = findAllowedKasEmployee(email);
  if (!emp) {
    throw new Error(`Expected official @kas.sa employee for ${email}`);
  }
  return {
    id: emp.id,
    username: emp.username,
    full_name: emp.nameAr,
    email: emp.email,
    role: emp.titleAr,
    branch: emp.branch,
    company_id: emp.company_id,
    department_id: emp.department_id as DepartmentId,
    default_tab: emp.defaultTab,
    default_tab_title: emp.defaultTabTitle,
    allowed_tabs_override: emp.allowedTabsOverride,
    extra_allowed_departments: emp.extraAllowedDepartments as DepartmentId[] | undefined,
    status: 'نشط',
    ...overrides,
  };
}

describe('Executive Group Analytics Exclusive Allowlist (5 Viewers)', () => {
  beforeEach(() => {
    localStorage.clear();
    useModuleVisibilityStore.setState({
      orgRules: { ALL: { hiddenIds: [] }, SAF: { hiddenIds: [] }, YAQ: { hiddenIds: [] }, TOP: { hiddenIds: [] }, KAS: { hiddenIds: [] }, DAR: { hiddenIds: [] } },
      employeeRules: {},
      clearedEmployeeKeys: {},
    });
  });

  const allowlistedEmails = [
    'khalid@kas.sa',
    'hani@kas.sa',
    'n.alshetwi@kas.sa',
    'a.salif.dev@kas.sa',
    'hr@kas.sa',
  ];

  it('allows all 5 designated executive analytics viewers to access dashboards, monitoring, reports, and audit logs', () => {
    expect(EXECUTIVE_ANALYTICS_VIEWERS.size).toBe(5);

    for (const email of allowlistedEmails) {
      const profile = buildProfileFromDirectory(email);
      expect(authService.canViewGroupAnalytics(profile)).toBe(true);
      expect(authService.isTabAuthorizedForUser(profile, 'group-command-center')).toBe(true);
      expect(authService.isTabAuthorizedForUser(profile, 'employee-monitoring')).toBe(true);
      expect(authService.isTabAuthorizedForUser(profile, 'reports')).toBe(true);
      expect(authService.isTabAuthorizedForUser(profile, 'dashboard')).toBe(true);
      expect(authService.isTabAuthorizedForUser(profile, 'activity-log')).toBe(true);
    }
  });

  it('allows hr@kas.sa (Reem) into employee-monitoring, while blocking non-allowlisted HR staff and keeping attendances/payrolls open', () => {
    const reem = buildProfileFromDirectory('hr@kas.sa');
    expect(authService.isTabAuthorizedForUser(reem, 'employee-monitoring')).toBe(true);
    expect(authService.isTabAuthorizedForUser(reem, 'daily-work-reports')).toBe(true);

    const otherHr = buildProfileFromDirectory('a.alanazi@kas.sa');
    expect(authService.canViewGroupAnalytics(otherHr)).toBe(false);
    expect(authService.isTabAuthorizedForUser(otherHr, 'employee-monitoring')).toBe(false);
    expect(authService.isTabAuthorizedForUser(otherHr, 'daily-work-reports')).toBe(false);
    expect(authService.isTabAuthorizedForUser(otherHr, 'dashboard')).toBe(false);
    expect(authService.isTabAuthorizedForUser(otherHr, 'attendances')).toBe(true);
    expect(authService.isTabAuthorizedForUser(otherHr, 'payrolls')).toBe(true);
  });

  it('blocks finance staff from group executive reports while keeping financial-reports authorized', () => {
    const financeUser = buildProfileFromDirectory('a.alkinani.acc@kas.sa');
    expect(authService.canViewGroupAnalytics(financeUser)).toBe(false);
    expect(authService.isTabAuthorizedForUser(financeUser, 'reports')).toBe(false);
    expect(authService.isTabAuthorizedForUser(financeUser, 'dashboard')).toBe(false);
    expect(authService.isTabAuthorizedForUser(financeUser, 'financial-reports')).toBe(true);
  });

  it('blocks role/department overrides AND manual module-visibility grants for non-allowlisted emails', () => {
    const spoofedFinanceUser = buildProfileFromDirectory('a.alkinani.acc@kas.sa', {
      role: 'مدير تنفيذي',
      department_id: 'executive',
    });
    expect(authService.canViewGroupAnalytics(spoofedFinanceUser)).toBe(false);
    expect(authService.isTabAuthorizedForUser(spoofedFinanceUser, 'group-command-center')).toBe(false);
    expect(authService.isTabAuthorizedForUser(spoofedFinanceUser, 'dashboard')).toBe(false);

    // Even if manually granted in moduleVisibility store, non-viewer remains blocked
    const financeUser = buildProfileFromDirectory('a.alkinani.acc@kas.sa');
    useModuleVisibilityStore.getState().setEmployeeRule(
      'a.alkinani.acc@kas.sa',
      {
        hiddenIds: [],
        grantedIds: ['employee-monitoring', 'group-command-center', 'dashboard', 'activity-log'],
      },
      'a.salif.dev@kas.sa'
    );

    const vis = resolveUserVisibilityAccess(SIDEBAR_MENU, financeUser);
    EXECUTIVE_ANALYTICS_TABS.forEach((tab) => {
      expect(vis.grantedHrefs.has(tab)).toBe(false);
    });
    expect(authService.isTabAuthorizedForUser(financeUser, 'employee-monitoring')).toBe(false);
    expect(authService.isTabAuthorizedForUser(financeUser, 'group-command-center')).toBe(false);
    expect(authService.isTabAuthorizedForUser(financeUser, 'dashboard')).toBe(false);
  });

  it('restricts khalid@kas.sa strictly to Analytics, KPIs, Radars, and Reports ONLY (zero operational or setup clutter)', () => {
    const khalid = buildProfileFromDirectory('khalid@kas.sa');
    // Allowed: All Analytics, KPIs, Dashboards, Monitoring & Reports
    for (const allowed of [
      'dashboard',
      'group-command-center',
      'admin-dashboard',
      'reports',
      'financial-reports',
      'sales-reports',
      'recruitment-reports',
      'ifrs-engine',
      'income-statement',
      'balance-sheet',
      'trial-balance',
      'cost-centers',
      'employee-monitoring',
      'daily-work-reports',
      'attendances',
      'hr-alerts-compliance',
      'activity-log',
      'crm-marketing-hub',
      'csat-surveys',
      'website-visitors',
      'boq-analytics',
    ]) {
      expect(authService.isTabAuthorizedForUser(khalid, allowed)).toBe(true);
    }

    // Blocked for Khalid: Operational data-entry, contracts, CVs, vouchers, WMS, IAM setup, ESS profile
    for (const operationalTab of [
      'create-contract',
      'current-contracts',
      'orders',
      'create-rent',
      'create-cv',
      'cvs-recruitment',
      'add-employee',
      'employees',
      'payrolls',
      'receipt-vouchers',
      'payment-vouchers',
      'zatca',
      'shelter-suite',
      'kas-warehouse',
      'kas-exact-sheets',
      'kas-suite',
      'settings',
      'users',
      'module-visibility',
      'profile',
    ]) {
      expect(authService.isTabAuthorizedForUser(khalid, operationalTab)).toBe(false);
    }
  });

  it('isolates KAS company and KAS reports exclusively to Abdulrahman (full) and Khalid (reports/KPIs), hiding KAS from Hani, Nasser, and Reem', () => {
    const khalid = buildProfileFromDirectory('khalid@kas.sa');
    const abdulrahman = buildProfileFromDirectory('a.salif.dev@kas.sa');
    const hani = buildProfileFromDirectory('hani@kas.sa');
    const nasser = buildProfileFromDirectory('n.alshetwi@kas.sa');
    const reem = buildProfileFromDirectory('hr@kas.sa');

    // Abdulrahman: full KAS access + KAS reports
    expect(authService.canAccessKasCompanyOrReports(abdulrahman)).toBe(true);
    expect(authService.validateCompanyAccess(abdulrahman, 'KAS').allowed).toBe(true);
    expect(authService.isTabAuthorizedForUser(abdulrahman, 'kas-suite')).toBe(true);
    expect(authService.isTabAuthorizedForUser(abdulrahman, 'kas-warehouse')).toBe(true);
    expect(authService.isTabAuthorizedForUser(abdulrahman, 'boq-analytics')).toBe(true);

    // Khalid: KAS reports & analytics ONLY (no operational KAS forms)
    expect(authService.canAccessKasCompanyOrReports(khalid)).toBe(true);
    expect(authService.validateCompanyAccess(khalid, 'KAS').allowed).toBe(true);
    expect(authService.isTabAuthorizedForUser(khalid, 'boq-analytics')).toBe(true);
    expect(authService.isTabAuthorizedForUser(khalid, 'reports')).toBe(true);
    expect(authService.isTabAuthorizedForUser(khalid, 'kas-suite')).toBe(false);
    expect(authService.isTabAuthorizedForUser(khalid, 'kas-warehouse')).toBe(false);

    // Other management members (Hani, Nasser, Reem): ZERO access to KAS company or KAS analytics/tabs
    for (const otherExec of [hani, nasser, reem]) {
      expect(authService.canAccessKasCompanyOrReports(otherExec)).toBe(false);
      expect(authService.validateCompanyAccess(otherExec, 'KAS').allowed).toBe(false);
      expect(authService.isTabAuthorizedForUser(otherExec, 'kas-suite')).toBe(false);
      expect(authService.isTabAuthorizedForUser(otherExec, 'tenders-boq')).toBe(false);
      expect(authService.isTabAuthorizedForUser(otherExec, 'boq-analytics')).toBe(false);
      expect(authService.isTabAuthorizedForUser(otherExec, 'kas-commercial')).toBe(false);
      expect(authService.isTabAuthorizedForUser(otherExec, 'kas-warehouse')).toBe(false);
      expect(authService.isTabAuthorizedForUser(otherExec, 'kas-exact-sheets')).toBe(false);
    }
  });

  it('returns false for external agency partners even on analytics queries', () => {
    const agencyProfile: UserProfile = {
      id: 'AG-01',
      username: 'agency_partner',
      full_name: 'External Agency',
      email: 'khalid@kas.sa',
      role: 'External Agency Partner',
      branch: 'Manila',
      account_type: 'external_agency',
      agency_id: 'AG-01',
    };
    expect(authService.canViewGroupAnalytics(agencyProfile)).toBe(false);
    expect(authService.isTabAuthorizedForUser(agencyProfile, 'dashboard')).toBe(false);
  });
});

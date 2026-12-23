/**
 * Strict Allowlist for Group-Wide Executive Analytics, KPIs, Employee Monitoring, and Reports,
 * PLUS Strict Analytics-Only Workspace Filter for Chairman Khalid (`khalid@kas.sa`).
 */

export const EXECUTIVE_ANALYTICS_VIEWERS: ReadonlySet<string> = new Set([
  'khalid@kas.sa',
  'hani@kas.sa',
  'n.alshetwi@kas.sa',
  'a.salif.dev@kas.sa',
  'hr@kas.sa',
]);

export const EXECUTIVE_ANALYTICS_TABS: ReadonlySet<string> = new Set([
  'dashboard',
  'dashboard-exec',
  'group-command-center',
  'group-command',
  'admin-dashboard',
  'reports',
  'reports-hub',
  'executive-summary',
  'employee-monitoring',
  'monitoring',
  'mood-pulse',
  'telemetry',
  'employee-pulse',
  'daily-work-reports',
  'activity-log',
  'activity-logs',
]);

/**
 * Chairman Khalid (`khalid@kas.sa`) sees ONLY Analytics, KPIs, Performance Radars, and Reports
 * across all departments, companies, and employees — with zero operational data-entry clutter.
 */
export const KHALID_ANALYTICS_ONLY_EMAIL = 'khalid@kas.sa';

/**
 * Executive viewers authorized to see KAS Company (`شركة كاس`) & its reports/analytics:
 * ONLY Chairman Khalid (`khalid@kas.sa` — reports & KPIs) and System Developer Eng. Abdulrahman (`a.salif.dev@kas.sa` — full KAS + reports).
 * Other management members (`hani@kas.sa`, `n.alshetwi@kas.sa`, `hr@kas.sa`) do NOT see KAS or KAS reports.
 */
export const KAS_COMPANY_EXECUTIVE_VIEWERS: ReadonlySet<string> = new Set([
  'khalid@kas.sa',
  'a.salif.dev@kas.sa',
]);

export const EXECUTIVE_INTERVIEW_COMMITTEE_EMAILS: ReadonlySet<string> = new Set([
  'khalid@kas.sa',
  'n.alshetwi@kas.sa',
  'hani@kas.sa',
  'a.salif.dev@kas.sa',
]);

export const EXECUTIVE_INTERVIEW_EXCLUSIVE_TABS: ReadonlySet<string> = new Set([
  'executive-interview-scheduler',
  'executive-interviews',
]);

export const KHALID_ALLOWED_ANALYTICS_TABS: ReadonlySet<string> = new Set([
  // 0. Isolated Executive Interview Upload & Evaluation System (Khalid, Nasser, Hani)
  'executive-interview-scheduler',
  'executive-interviews',

  // 1. Executive & Multi-Company Dashboards / Live KPIs
  'dashboard',
  'dashboard-exec',
  'group-command-center',
  'group-command',
  'multi-agent-orchestrator',
  'admin-dashboard',

  // 2. Consolidated & Per-Department Reports / Financial Statements
  'reports',
  'reports-hub',
  'executive-summary',
  'financial-reports',
  'sales-reports',
  'recruitment-reports',
  'contract-management-system',
  'active-contracts-report',
  'ifrs-engine',
  'income-statement',
  'balance-sheet',
  'trial-balance',
  'cost-centers',

  // 3. Employee Productivity, Attendance, Compliance & Security Radars
  'employee-monitoring',
  'monitoring',
  'mood-pulse',
  'telemetry',
  'employee-pulse',
  'daily-work-reports',
  'attendances',
  'hr-alerts-compliance',
  'compliance-radar',
  'hr-smart-alerts',
  'activity-log',
  'activity-logs',

  // 4. Marketing ROAS, Customer Satisfaction (CSAT/NPS), Visitors & Tenders Analytics
  'crm-marketing-hub',
  'csat-surveys',
  'website-visitors',
  'visitors',
  'boq-analytics',
]);

export function isExecutiveAnalyticsViewerEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  return Boolean(normalized && EXECUTIVE_ANALYTICS_VIEWERS.has(normalized));
}

export function isKhalidAnalyticsOnlyUser(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === KHALID_ANALYTICS_ONLY_EMAIL;
}

export function canExecutiveAccessKasCompany(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  return Boolean(normalized && KAS_COMPANY_EXECUTIVE_VIEWERS.has(normalized));
}

export function canAccessExecutiveInterviews(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  return Boolean(normalized && EXECUTIVE_INTERVIEW_COMMITTEE_EMAILS.has(normalized));
}

/**
 * Strict Allowlist for Group-Wide Executive Analytics, KPIs, Employee Monitoring, and Reports.
 *
 * Only these 5 verified @kas.sa emails may view cross-department analytics, group KPIs,
 * employee monitoring/productivity radars, audit logs, and consolidated executive reports:
 *   1. khalid@kas.sa       — خالد عبدالعزيز السليم (رئيس مجلس الإدارة)
 *   2. hani@kas.sa         — المستشار هاني السليم (استشاري تطوير أعمال)
 *   3. n.alshetwi@kas.sa   — ناصر شتوى الشتوى (تطوير ومتابعة)
 *   4. a.salif.dev@kas.sa  — عبدالرحمن أبو سالف (مبرمج النظام وتطوير الأنظمة)
 *   5. hr@kas.sa           — ريم احمد بن حسين (مدير الموارد البشرية)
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

export function isExecutiveAnalyticsViewerEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  return Boolean(normalized && EXECUTIVE_ANALYTICS_VIEWERS.has(normalized));
}

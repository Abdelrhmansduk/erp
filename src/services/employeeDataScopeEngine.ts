/**
 * Employee Classification, Company & Job-Role Data Scope Engine
 * -------------------------------------------------------------
 * Enforces three strict institutional invariants across screens, tables, and rows:
 *  1. Company Isolation (`حسب الشركة`): Every employee assigned to a specific company
 *     (`SAF`, `TOP`, `YAQ`, `DAR`, `KAS`) only views and operates on their own company's data.
 *  2. Job-Role Isolation (`وحسب وظيفته`): Every employee only views sidebar departments,
 *     operational tables (including inside the 22-table Al-Safeer Al-Masi vault), and rows
 *     matching their specific job function and personal attribution.
 *  3. Marketing & Customers Exclusivity to Moath (`وقسم التسويق والعملاء يظهر فقط إلى معاذ`):
 *     All Marketing CRM & Customer directory screens, sidebar section `dept-7-crm`, and
 *     customer tables (`clients`, `rec_customers`, `rec_customer_contacts`, `crm_leads`,
 *     `crm_marketing_campaigns`, `crm_promo_referrals`, `crm_csat_surveys`) are visible
 *     ONLY to Moath Abdulkarim Al-Khader (`m.alkhader.marketing@kas.sa`, `KAS-EMP-033`)
 *     and Group Executive Admins.
 */

import {
  findAllowedKasEmployee,
  type KasCompanyCode,
  type KasDepartmentId,
} from '../config/kasAllowedEmails';
import type { AlSafeerTableKey } from './alsafeerLive22TablesService';

export const MOATH_MARKETING_CLIENTS_EMAIL = 'm.alkhader.marketing@kas.sa';

/**
 * All routes/tabs belonging to the Marketing & Customers (`قسم التسويق والعملاء`) domain
 * that are strictly restricted to Moath (`m.alkhader.marketing@kas.sa`) + Executive Admins.
 */
export const MOATH_EXCLUSIVE_CRM_AND_CLIENTS_TABS = new Set<string>([
  'clients',
  'client-list',
  'new-client',
  'black-list',
  'client-blacklist',
  'client-categories',
  'crm',
  'client-portal',
  'clients-portal',
  'crm-marketing-hub',
  'marketing-campaigns',
  'crm-leads-pipeline',
  'crm-promos-referrals',
  'csat-surveys',
  'website-visitors',
  'visitors',
  'whatsapp-inbox',
  'whatsapp-dispatch',
  'unified-communication',
  'branch-communication',
  'sales-reports',
  'complaints',
  'complaints-list',
  'create-complaint',
  'complaint-types',
  'compensation-claims',
]);

/**
 * Entity keys in `realErpDataStore` that hold Customer / Marketing CRM data
 * strictly accessible only to Moath (`m.alkhader.marketing@kas.sa`) + Executive Admins.
 */
export const MOATH_EXCLUSIVE_DATA_ENTITIES = new Set<string>([
  'clients',
  'crm_clients',
  'crm_leads',
  'crm_marketing_campaigns',
  'crm_promo_referrals',
  'crm_csat_surveys',
  'complaints',
  'customer_complaints',
]);

export interface MinimalScopedUser {
  id?: string;
  email?: string;
  username?: string;
  full_name?: string;
  role?: string;
  company_id?: string;
  department_id?: string;
  extra_allowed_departments?: string[];
  account_type?: string;
  agency_id?: string;
  authenticated_via?: string;
}

export function isExecutiveAdminScope(user: MinimalScopedUser | null | undefined): boolean {
  if (!user) return false;
  if (
    user.account_type === 'external_agency' ||
    Boolean(user.agency_id) ||
    user.authenticated_via === 'external_agency_key'
  ) {
    return false;
  }
  const lowerEmail = String(user.email || '').trim().toLowerCase();
  const role = String(user.role || '');
  return (
    user.department_id === 'executive' ||
    lowerEmail === 'khalid@kas.sa' ||
    lowerEmail === 'hani@kas.sa' ||
    lowerEmail === 'n.alshetwi@kas.sa' ||
    lowerEmail === 'a.salif.dev@kas.sa' ||
    role.includes('مطور النظام') ||
    ['رئيس مجلس الإدارة', 'رئيس المجموعة', 'مدير نظام', 'مدير تنفيذي'].includes(role)
  );
}

export function isMoathMarketingClientsOwner(user: MinimalScopedUser | null | undefined): boolean {
  if (!user) return false;
  const lowerEmail = String(user.email || '').trim().toLowerCase();
  return lowerEmail === MOATH_MARKETING_CLIENTS_EMAIL;
}

export function canAccessMarketingAndClientsDomain(
  user: MinimalScopedUser | null | undefined
): boolean {
  if (!user) return false;
  return isExecutiveAdminScope(user) || isMoathMarketingClientsOwner(user);
}

export function isCreativeStudioOnlyStaff(user: MinimalScopedUser | null | undefined): boolean {
  if (!user || isExecutiveAdminScope(user) || isMoathMarketingClientsOwner(user)) {
    return false;
  }
  const lowerEmail = String(user.email || '').trim().toLowerCase();
  const official = lowerEmail ? findAllowedKasEmployee(lowerEmail) : null;
  return (
    official?.suffixCode === 'marketing' ||
    lowerEmail.endsWith('.marketing@kas.sa')
  );
}

export interface EmployeeClassificationMeta {
  companyId: KasCompanyCode;
  isSingleCompanyLocked: boolean;
  departmentId: KasDepartmentId;
  extraDepartments: KasDepartmentId[];
  suffixCode: string;
  jobTitleAr: string;
  scopeBadgeAr: string;
  isExecutiveAdmin: boolean;
  isMoathCrmLead: boolean;
  isCreativeStudioOnly: boolean;
  isPersonalSalesRowScoped: boolean;
  isDriverTripRowScoped: boolean;
}

export function resolveEmployeeClassification(
  user: MinimalScopedUser | null | undefined
): EmployeeClassificationMeta {
  if (!user) {
    return {
      companyId: 'SAF',
      isSingleCompanyLocked: true,
      departmentId: 'recruitment',
      extraDepartments: [],
      suffixCode: '',
      jobTitleAr: 'غير مسجل',
      scopeBadgeAr: 'يلزم تسجيل الدخول',
      isExecutiveAdmin: false,
      isMoathCrmLead: false,
      isCreativeStudioOnly: false,
      isPersonalSalesRowScoped: true,
      isDriverTripRowScoped: false,
    };
  }

  const official = user.email ? findAllowedKasEmployee(user.email) : null;
  const isExec = isExecutiveAdminScope(user);
  const isMoath = isMoathMarketingClientsOwner(user);
  const isCreative = isCreativeStudioOnlyStaff(user);

  const rawComp = String(official?.company_id || user.company_id || 'SAF').trim();
  const upperComp = rawComp.toUpperCase();
  const companyId: KasCompanyCode =
    upperComp === 'ALL'
      ? 'all'
      : (['SAF', 'YAQ', 'TOP', 'KAS', 'DAR'].includes(upperComp)
          ? (upperComp as KasCompanyCode)
          : 'SAF');

  const departmentId = (official?.department_id ||
    user.department_id ||
    'recruitment') as KasDepartmentId;
  const extraDepartments = (official?.extraAllowedDepartments ||
    user.extra_allowed_departments ||
    []) as KasDepartmentId[];
  const suffixCode = String(official?.suffixCode || '').trim().toLowerCase();
  const jobTitleAr = String(official?.titleAr || user.role || 'موظف معتمد');

  const isSingleCompanyLocked = !isExec && companyId !== 'all';
  const isPersonalSalesRowScoped =
    !isExec &&
    (suffixCode === 'safir' ||
      suffixCode === 'sales' ||
      suffixCode === 'topaz' ||
      suffixCode === 'yaqoot' ||
      suffixCode === 'daralrowad');
  const isDriverTripRowScoped = !isExec && suffixCode === 'driver';

  let scopeBadgeAr = `${jobTitleAr}`;
  if (isExec) {
    scopeBadgeAr = 'نطاق القيادة التنفيذية العليا — إشراف كامل';
  } else if (isMoath) {
    scopeBadgeAr = 'نطاق التسويق وعلاقات العملاء — حصري لأستاذ معاذ الخضر';
  } else if (isCreative) {
    scopeBadgeAr = `${jobTitleAr} — استوديو التصميم وصناعة المحتوى فقط`;
  } else if (departmentId === 'finance') {
    scopeBadgeAr = `${jobTitleAr} (${companyId}) — البيانات المحاسبية والمالية فقط`;
  } else if (suffixCode === 'sales') {
    scopeBadgeAr = `${jobTitleAr} (${companyId}) — تفاويض وتأشيرات وعقود الموظف فقط`;
  } else if (isPersonalSalesRowScoped) {
    scopeBadgeAr = `${jobTitleAr} (${companyId}) — عقود وإنتاجية الموظف فقط`;
  } else if (isDriverTripRowScoped) {
    scopeBadgeAr = `${jobTitleAr} (${companyId}) — رحلات وأوامر حركة السائق فقط`;
  } else {
    scopeBadgeAr = `${jobTitleAr} (${companyId === 'all' ? 'المجموعة' : companyId})`;
  }

  return {
    companyId,
    isSingleCompanyLocked,
    departmentId,
    extraDepartments,
    suffixCode,
    jobTitleAr,
    scopeBadgeAr,
    isExecutiveAdmin: isExec,
    isMoathCrmLead: isMoath,
    isCreativeStudioOnly: isCreative,
    isPersonalSalesRowScoped,
    isDriverTripRowScoped,
  };
}

/**
 * Normalizes Arabic & Latin person names for reliable employee-to-record ownership matching
 * (e.g. `حذيفه رمضان على حسن` <-> `حذيفه رمضان علي الديب`, `سمية محمد كمال علي` <-> `سميه محمد كمال`,
 *  `محمود مصطفى سليمان` <-> `محمود سليمان`, `منصور رحمن` <-> `Mansour`).
 */
export function normalizePersonTokens(raw: unknown): string[] {
  const text = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/عبد\s+ال/g, 'عبدال')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');

  return text
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

export function doesAttributionMatchEmployee(
  recordAttribution: unknown,
  user: MinimalScopedUser | null | undefined
): boolean {
  if (!user) return false;
  const attrRaw = String(recordAttribution ?? '').trim();
  if (!attrRaw) return false;

  const lowerAttr = attrRaw.toLowerCase();
  const lowerEmail = String(user.email || '').trim().toLowerCase();
  const lowerUser = String(user.username || '').trim().toLowerCase();
  if (lowerEmail && lowerAttr === lowerEmail) return true;
  if (lowerUser && lowerAttr === lowerUser) return true;

  const official = lowerEmail ? findAllowedKasEmployee(lowerEmail) : null;
  const candidateNames = [
    official?.nameAr,
    official?.nameEn,
    user.full_name,
  ].filter(Boolean) as string[];

  const recordTokens = normalizePersonTokens(attrRaw);
  if (recordTokens.length === 0) return false;

  for (const cand of candidateNames) {
    const empTokens = normalizePersonTokens(cand);
    if (empTokens.length === 0) continue;

    // Single-word attribution (e.g. `Mansour` or `عبدالحكيم`): match first token
    if (recordTokens.length === 1 || empTokens.length === 1) {
      if (recordTokens[0] === empTokens[0] && recordTokens[0].length >= 4) {
        return true;
      }
      continue;
    }

    // First name must match (`حذيفه` === `حذيفه`, `محمود` === `محمود`, `خالد` === `خالد`, `سميه` === `سميه`)
    if (recordTokens[0] !== empTokens[0]) continue;

    // Second given name matches (`حذيفه رمضان`, `سميه محمد`, `خالد علي`, `اسلام احمد`, `عمار الامين`/`عمار امين`)
    const recSecond = recordTokens[1].replace(/^ال/, '');
    const empSecond = empTokens[1].replace(/^ال/, '');
    if (recSecond === empSecond) {
      // If 3+ tokens exist on both and first two are very common (`محمد علي`, `احمد محمد`), require 3rd token or last token match too
      const commonTwo =
        (empTokens[0] === 'محمد' || empTokens[0] === 'احمد' || empTokens[0] === 'محمود') &&
        recordTokens.length >= 3 &&
        empTokens.length >= 3;
      if (!commonTwo) return true;
      const recThird = recordTokens[2].replace(/^ال/, '');
      const empThird = empTokens[2].replace(/^ال/, '');
      const recLast = recordTokens[recordTokens.length - 1].replace(/^ال/, '');
      const empLast = empTokens[empTokens.length - 1].replace(/^ال/, '');
      if (recThird === empThird || recLast === empLast) {
        return true;
      }
      continue;
    }

    // First + last family name match (e.g. `محمود سليمان` <-> `محمود مصطفى سليمان`)
    const recLast = recordTokens[recordTokens.length - 1].replace(/^ال/, '');
    const empLast = empTokens[empTokens.length - 1].replace(/^ال/, '');
    if (recordTokens.length === 2 && recLast === empLast) {
      return true;
    }
  }

  return false;
}

/**
 * Determines which numbered sidebar department sections (`dept-1-executive` .. `dept-9-tenders`)
 * an employee is allowed to see in the Sidebar and QuickSearch according to their company & job role.
 */
export function isSidebarDepartmentAllowedForEmployee(
  sectionId: string,
  user: MinimalScopedUser | null | undefined,
  activeCompanyId?: string
): boolean {
  if (!user) return false;
  const cls = resolveEmployeeClassification(user);
  const activeCompUpper = String(activeCompanyId || cls.companyId || '').trim().toUpperCase();

  // Rule C: Marketing & Customers section (`dept-7-crm`) appears ONLY to Moath (`m.alkhader.marketing@kas.sa`) + Executive Admins
  if (sectionId === 'dept-7-crm') {
    return cls.isExecutiveAdmin || cls.isMoathCrmLead;
  }

  if (cls.isExecutiveAdmin) {
    return true;
  }

  // Creative studio staff (`nagati`, `m.almontaser`, etc.) only see their dedicated studio shortcut + profile
  if (cls.isCreativeStudioOnly) {
    return false;
  }

  // Moath (`m.alkhader.marketing@kas.sa`) sees strictly Marketing & Customers (`dept-7-crm`)
  // plus Al-Safeer Customer slice when on SAF (`alsafeer-22-vault` inside `dept-3-recruitment`? Wait: Moath accesses `dept-7-crm` only!)
  if (cls.isMoathCrmLead) {
    return false;
  }

  // Standalone KAS Trade Company isolation
  if (cls.companyId === 'KAS' || activeCompUpper === 'KAS') {
    if (sectionId === 'dept-9-tenders') {
      return cls.companyId === 'KAS';
    }
    if (sectionId === 'dept-2-finance') {
      return cls.companyId === 'KAS' && cls.departmentId === 'finance';
    }
    return false;
  }

  const hasDept = (d: KasDepartmentId) =>
    cls.departmentId === d || cls.extraDepartments.includes(d);

  switch (sectionId) {
    case 'dashboard':
      return false;
    case 'dept-1-executive':
      // HR retains `legal-compliance` inside `dept-1-executive`
      return hasDept('hr');
    case 'dept-2-finance':
      return hasDept('finance');
    case 'dept-3-recruitment':
      return hasDept('recruitment');
    case 'dept-4-rental':
      return hasDept('rental');
    case 'dept-5-ats':
      return hasDept('ats');
    case 'dept-6-hr':
      return hasDept('hr');
    case 'dept-8-shelter':
      return hasDept('shelter');
    case 'dept-9-logistics':
      return (
        hasDept('logistics') ||
        (cls.departmentId === 'shelter' && cls.companyId === 'all')
      );
    case 'dept-9-tenders':
      return false;
    default:
      return true;
  }
}

/**
 * Returns the exact subset of the 22 Al-Safeer Al-Masi (`SAF`) tables authorized for this employee
 * based on their Company (`SAF` / `all` ONLY) and their specific Job Role (`وظيفته`),
 * while keeping `rec_customers` & `rec_customer_contacts` strictly exclusive to Moath + Executive Admins.
 */
export function getAuthorizedAlSafeer22TablesForUser(
  user: MinimalScopedUser | null | undefined
): AlSafeerTableKey[] {
  if (!user) return [];
  const cls = resolveEmployeeClassification(user);

  // Strict Company Gate: Al-Safeer 22 tables NEVER appear to TOP, YAQ, DAR, or KAS staff
  if (!cls.isExecutiveAdmin && cls.companyId !== 'SAF' && cls.companyId !== 'all') {
    return [];
  }

  if (cls.isExecutiveAdmin) {
    return [
      'rec_branches',
      'rec_foreign_agents',
      'rec_mediation_offers',
      'rec_employee_productivity',
      'rec_housing_shelters',
      'rec_housing_residents',
      'rec_mediation_contracts',
      'rec_contract_cancellations',
      'rec_delay_penalties',
      'rec_contract_liquidity',
      'rec_contract_followups',
      'rec_contract_warranties',
      'rec_contract_alternatives',
      'rec_customers',
      'rec_customer_contacts',
      'rec_applicants',
      'rec_visas',
      'rec_arrivals',
      'rec_complaints',
      'rec_general_vouchers',
      'rec_revenues_expenses',
      'rec_financial_records',
    ];
  }

  // Moath (`m.alkhader.marketing@kas.sa`): exclusive owner of Customers, Customer Contacts, Complaints & Offers
  if (cls.isMoathCrmLead) {
    return [
      'rec_customers',
      'rec_customer_contacts',
      'rec_complaints',
      'rec_mediation_offers',
    ];
  }

  // Creative studio staff do not access operational/customer database tables
  if (cls.isCreativeStudioOnly) {
    return [];
  }

  // SAF Recruitment Accountants (`محاسب استقدام`): ONLY the 6 Financial & Accounting tables
  if (cls.departmentId === 'finance' && cls.companyId === 'SAF') {
    return [
      'rec_contract_liquidity',
      'rec_general_vouchers',
      'rec_revenues_expenses',
      'rec_financial_records',
      'rec_contract_cancellations',
      'rec_delay_penalties',
    ];
  }

  // Male Delegation Sales & International Reps (`.sales` on SAF): Visas, Offers, Own Contracts & Own Productivity
  if (cls.suffixCode === 'sales' && cls.companyId === 'SAF') {
    return [
      'rec_visas',
      'rec_mediation_contracts',
      'rec_mediation_offers',
      'rec_employee_productivity',
    ];
  }

  // SAF Recruitment Sales (`.safir` on SAF): Own Contracts, Follow-ups, Warranties, Visas, Arrivals, Offers & Own Productivity
  if (cls.departmentId === 'recruitment' && cls.companyId === 'SAF') {
    return [
      'rec_mediation_contracts',
      'rec_mediation_offers',
      'rec_contract_followups',
      'rec_contract_warranties',
      'rec_visas',
      'rec_arrivals',
      'rec_employee_productivity',
    ];
  }

  // External Agency Follow-up & ATS (`.followup` / `careers@kas.sa`)
  if (cls.departmentId === 'ats') {
    const lowerEmail = String(user.email || '').trim().toLowerCase();
    if (lowerEmail === 'careers@kas.sa') {
      return ['rec_applicants'];
    }
    return [
      'rec_foreign_agents',
      'rec_contract_followups',
      'rec_contract_alternatives',
      'rec_applicants',
      'rec_visas',
      'rec_arrivals',
    ];
  }

  // Group Shelter / Logistics coordinator (`a.farahat@kas.sa`) when viewing SAF
  if (cls.departmentId === 'shelter' && cls.companyId === 'all') {
    return ['rec_housing_shelters', 'rec_housing_residents', 'rec_arrivals'];
  }

  // Group HR (`hr@kas.sa`, `a.alanazi@kas.sa`) when viewing SAF
  if (cls.departmentId === 'hr') {
    return ['rec_employee_productivity', 'rec_branches'];
  }

  return [];
}

/**
 * Filters rows inside an Al-Safeer Al-Masi (`SAF`) table according to the employee's job role
 * and personal ownership (e.g. each `.safir` or `.sales` employee only sees their own contracts
 * and productivity; international reps in Bangladesh/Kenya also see their country's visas/contracts).
 */
export function filterAlSafeerTableRowsForUser(
  tableKey: AlSafeerTableKey,
  rows: Array<Record<string, unknown>>,
  user: MinimalScopedUser | null | undefined,
  ownedContractNumbers?: ReadonlySet<string>
): Array<Record<string, unknown>> {
  const allowedTables = getAuthorizedAlSafeer22TablesForUser(user);
  if (!allowedTables.includes(tableKey)) {
    return [];
  }
  if (!user) return [];

  const cls = resolveEmployeeClassification(user);
  if (cls.isExecutiveAdmin || cls.isMoathCrmLead) {
    return rows;
  }

  // Country-specific international representatives (`مندوب في بنجلاديش` / `مندوب في كينيا`)
  const isBangladeshRep = cls.jobTitleAr.includes('بنجلاديش');
  const isKenyaRep = cls.jobTitleAr.includes('كينيا');
  const matchesCountryScope = (row: Record<string, unknown>): boolean => {
    const nat = String(row.nationality_ar || row.country_ar || '').trim();
    if (isBangladeshRep && (nat.includes('بنجلاد') || nat.includes('بنغلاد'))) return true;
    if (isKenyaRep && nat.includes('كيني')) return true;
    return false;
  };

  // Personal Sales & Delegation Row Ownership Filtering (`.safir` and `.sales`)
  if (cls.isPersonalSalesRowScoped) {
    if (tableKey === 'rec_mediation_contracts') {
      return rows.filter(
        (r) =>
          doesAttributionMatchEmployee(r.created_by_ar, user) ||
          matchesCountryScope(r)
      );
    }

    if (tableKey === 'rec_employee_productivity') {
      return rows.filter((r) =>
        doesAttributionMatchEmployee(r.employee_name_ar, user)
      );
    }

    if (
      tableKey === 'rec_contract_followups' ||
      tableKey === 'rec_contract_warranties' ||
      tableKey === 'rec_visas' ||
      tableKey === 'rec_arrivals'
    ) {
      return rows.filter((r) => {
        if (r.created_by_ar && doesAttributionMatchEmployee(r.created_by_ar, user)) {
          return true;
        }
        if (matchesCountryScope(r)) {
          return true;
        }
        const cNo = String(r.contract_no ?? '').trim();
        if (ownedContractNumbers && ownedContractNumbers.size > 0 && cNo) {
          return ownedContractNumbers.has(cNo);
        }
        return false;
      });
    }
  }

  return rows;
}

/**
 * Filters general ERP records in `realErpDataStore.getRecords` according to:
 *  1. Strict Company Lock (`user.company_id` overrides requested company for single-company staff).
 *  2. Moath-Only Marketing & Customer Entities (`clients`, `crm_leads`, `crm_marketing_campaigns`, etc.).
 *  3. Job-Role Personal Row Filtering (Drivers see their own assigned trips; Sales staff see their own contracts/orders when attributed).
 */
export function filterErpRecordsForEmployeeScope<T>(
  entityKey: string,
  rows: T[],
  user: MinimalScopedUser | null | undefined
): T[] {
  if (!user || !Array.isArray(rows) || rows.length === 0) {
    return rows;
  }

  const cls = resolveEmployeeClassification(user);
  const cleanEntity = String(entityKey || '').trim().toLowerCase();

  // 1. Strict Marketing & Customers Exclusivity to Moath + Executive Admins
  if (MOATH_EXCLUSIVE_DATA_ENTITIES.has(cleanEntity)) {
    if (!cls.isExecutiveAdmin && !cls.isMoathCrmLead) {
      return [];
    }
  }

  if (cls.isExecutiveAdmin) {
    return rows;
  }

  let scoped = rows;

  // 2. Strict Single-Company Data Lock (`SAF`, `TOP`, `YAQ`, `DAR`, `KAS`)
  if (cls.isSingleCompanyLocked) {
    const targetUpper = cls.companyId.toUpperCase();
    scoped = scoped.filter((item) => {
      if (!item || typeof item !== 'object') return true;
      const rec = item as Record<string, unknown>;
      const rawComp = String(rec.company_id || rec.companyId || '').trim().toUpperCase();
      // Arrival matrix rows carry per-company count columns (`safCount`, `topCount`, `yaqCount`, `darCount`)
      if (!rawComp && ('safCount' in rec || 'topCount' in rec || 'yaqCount' in rec || 'darCount' in rec)) {
        if (targetUpper === 'SAF') return Number(rec.safCount || 0) > 0;
        if (targetUpper === 'TOP') return Number(rec.topCount || 0) > 0;
        if (targetUpper === 'YAQ') return Number(rec.yaqCount || 0) > 0;
        if (targetUpper === 'DAR') return Number(rec.darCount || 0) > 0;
      }
      if (!rawComp || rawComp === 'ALL') return true;
      return rawComp === targetUpper;
    });
  }

  // 3. Driver Job-Role Trip Ownership Filtering (`.driver`)
  if (
    cls.isDriverTripRowScoped &&
    (cleanEntity.includes('flight') ||
      cleanEntity.includes('travel') ||
      cleanEntity.includes('trip') ||
      cleanEntity.includes('handover') ||
      cleanEntity.includes('arrival'))
  ) {
    const driverFiltered = scoped.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      const rec = item as Record<string, unknown>;
      const driverAttr =
        rec.driver_email ||
        rec.driverEmail ||
        rec.driver_name ||
        rec.driverName ||
        rec.assigned_driver ||
        rec.delegate ||
        rec.delegate_name ||
        rec.representative;
      if (!driverAttr || String(driverAttr).trim() === '' || String(driverAttr).trim() === '-') {
        return true; // Unassigned airport arrival needing pickup remains visible to logistics drivers
      }
      return doesAttributionMatchEmployee(driverAttr, user);
    });
    return driverFiltered;
  }

  // 4. Personal Sales Attribution Filtering when creator/salesperson attribution matches a real @kas.sa salesperson
  if (
    cls.isPersonalSalesRowScoped &&
    (cleanEntity === 'contracts' ||
      cleanEntity === 'recruitment_contracts' ||
      cleanEntity === 'orders' ||
      cleanEntity === 'recruitment_orders' ||
      cleanEntity === 'ingaz_delegations' ||
      cleanEntity === 'rent_contracts')
  ) {
    const hasExplicitEmployeeAttribution = scoped.some((item) => {
      if (!item || typeof item !== 'object') return false;
      const rec = item as Record<string, unknown>;
      const creator =
        rec.created_by_email ||
        rec.sales_rep_email ||
        rec.created_by_ar ||
        rec.created_by ||
        rec.sales_rep ||
        rec.employee_name;
      return Boolean(creator && doesAttributionMatchEmployee(creator, user));
    });

    if (hasExplicitEmployeeAttribution) {
      return scoped.filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Record<string, unknown>;
        const creator =
          rec.created_by_email ||
          rec.sales_rep_email ||
          rec.created_by_ar ||
          rec.created_by ||
          rec.sales_rep ||
          rec.employee_name;
        return Boolean(creator && doesAttributionMatchEmployee(creator, user));
      });
    }
  }

  return scoped;
}

import { describe, expect, it } from 'vitest';
import { findAllowedKasEmployee, KAS_ALLOWED_EMPLOYEES } from '../../config/kasAllowedEmails';
import { authService, getFullStaffDirectory, type UserProfile } from '../authService';
import {
  canAccessMarketingAndClientsDomain,
  filterAlSafeerTableRowsForUser,
  filterErpRecordsForEmployeeScope,
  getAuthorizedAlSafeer22TablesForUser,
  isCreativeStudioOnlyStaff,
  isSidebarDepartmentAllowedForEmployee,
  MOATH_MARKETING_CLIENTS_EMAIL,
} from '../employeeDataScopeEngine';
import { isBannedLegacyDemoRecord, normalizeTableRecordFields } from '../realErpDataStore';
import contractsBundleJson from '../../../public/data/alsafeer-22-tables/rec_mediation_contracts.json';
import productivityBundleJson from '../../../public/data/alsafeer-22-tables/rec_employee_productivity.json';

function profileOf(email: string): UserProfile {
  const emp = findAllowedKasEmployee(email);
  if (!emp) {
    throw new Error(`Employee not found: ${email}`);
  }
  const dirEntry = getFullStaffDirectory().find(
    (d) => d.email.toLowerCase() === email.toLowerCase()
  );
  return {
    id: emp.id,
    username: emp.username,
    full_name: emp.nameAr,
    email: emp.email,
    role: emp.titleAr,
    branch: emp.branch,
    company_id: emp.company_id,
    department_id: emp.department_id,
    department_name_ar: dirEntry?.department_id || emp.department_id,
    default_tab: emp.defaultTab,
    default_tab_title: emp.defaultTabTitle,
    allowed_tabs_override: emp.allowedTabsOverride,
    extra_allowed_departments: emp.extraAllowedDepartments,
    status: 'نشط',
    created_at: '2026-01-01T00:00:00Z',
  };
}

describe('Employee Classification Scope Engine — Company, Job-Role & Moath-Only Marketing/Clients', () => {
  it('restricts Marketing & Customers (dept-7-crm, clients, crm-marketing-hub, rec_customers) strictly to Moath + Executive Admins', () => {
    const moath = profileOf(MOATH_MARKETING_CLIENTS_EMAIL);
    const devAdmin = profileOf('a.salif.dev@kas.sa');

    // Moath + Executive Admin have full Marketing & Customers access
    for (const authorized of [moath, devAdmin]) {
      expect(canAccessMarketingAndClientsDomain(authorized)).toBe(true);
      expect(authService.isTabAuthorizedForUser(authorized, 'clients')).toBe(true);
      expect(authService.isTabAuthorizedForUser(authorized, 'new-client')).toBe(true);
      expect(authService.isTabAuthorizedForUser(authorized, 'crm-marketing-hub')).toBe(true);
      expect(authService.isTabAuthorizedForUser(authorized, 'marketing-campaigns')).toBe(true);
      expect(authService.isTabAuthorizedForUser(authorized, 'crm-leads-pipeline')).toBe(true);
      expect(authService.isTabAuthorizedForUser(authorized, 'whatsapp-inbox')).toBe(true);
      expect(isSidebarDepartmentAllowedForEmployee('dept-7-crm', authorized, 'SAF')).toBe(true);
      expect(getAuthorizedAlSafeer22TablesForUser(authorized)).toContain('rec_customers');
      expect(getAuthorizedAlSafeer22TablesForUser(authorized)).toContain('rec_customer_contacts');
    }

    // EVERY other non-admin employee across all 68 accounts (including creative .marketing staff) is 100% blocked from Customers & Marketing CRM Hub
    const nonMoathNonAdmins = KAS_ALLOWED_EMPLOYEES.filter(
      (e) =>
        e.department_id !== 'executive' &&
        e.email.toLowerCase() !== MOATH_MARKETING_CLIENTS_EMAIL
    );
    expect(nonMoathNonAdmins.length).toBe(63);

    const sampleClients = [
      { id: 'c1', company_id: 'SAF', name: 'عميل السفير' },
      { id: 'c2', company_id: 'TOP', name: 'عميل توباز' },
    ];

    for (const emp of nonMoathNonAdmins) {
      const prof = profileOf(emp.email);
      expect(canAccessMarketingAndClientsDomain(prof), emp.email).toBe(false);
      expect(authService.isTabAuthorizedForUser(prof, 'clients'), emp.email).toBe(false);
      expect(authService.isTabAuthorizedForUser(prof, 'new-client'), emp.email).toBe(false);
      expect(authService.isTabAuthorizedForUser(prof, 'crm-marketing-hub'), emp.email).toBe(false);
      expect(authService.isTabAuthorizedForUser(prof, 'marketing-campaigns'), emp.email).toBe(false);
      expect(authService.isTabAuthorizedForUser(prof, 'crm-leads-pipeline'), emp.email).toBe(false);
      expect(authService.isTabAuthorizedForUser(prof, 'whatsapp-inbox'), emp.email).toBe(false);
      expect(isSidebarDepartmentAllowedForEmployee('dept-7-crm', prof, emp.company_id), emp.email).toBe(false);
      expect(getAuthorizedAlSafeer22TablesForUser(prof), emp.email).not.toContain('rec_customers');
      expect(getAuthorizedAlSafeer22TablesForUser(prof), emp.email).not.toContain('rec_customer_contacts');
      expect(filterErpRecordsForEmployeeScope('clients', sampleClients, prof), emp.email).toEqual([]);
      expect(filterErpRecordsForEmployeeScope('crm_leads', sampleClients, prof), emp.email).toEqual([]);
    }

    // Creative studio staff (`nagati`, `m.almontaser`) only access `marketing-studio` + `profile`
    const nagati = profileOf('nagati.marketing@kas.sa');
    const montaser = profileOf('m.almontaser.marketing@kas.sa');
    expect(isCreativeStudioOnlyStaff(nagati)).toBe(true);
    expect(isCreativeStudioOnlyStaff(montaser)).toBe(true);
    expect(authService.isTabAuthorizedForUser(nagati, 'marketing-studio')).toBe(true);
    expect(authService.isTabAuthorizedForUser(nagati, 'clients')).toBe(false);
    expect(authService.isTabAuthorizedForUser(nagati, 'alsafeer-22-vault')).toBe(false);
  });

  it('enforces strict company data isolation (SAF vs TOP vs YAQ vs DAR vs KAS) and job-role table slicing', () => {
    const safAccountant = profileOf('a.alkinani.acc@kas.sa');
    const topSales = profileOf('a.eissa.topaz@kas.sa');
    const yaqSales = profileOf('h.yousef.yaqoot@kas.sa');
    const darSales = profileOf('a.abdelwahab.daralrowad@kas.sa');
    const kasTrade = profileOf('a.albashir.trade@kas.sa');
    const followup = profileOf('m.fouda.followup@kas.sa');
    const hrLead = profileOf('hr@kas.sa');

    // Non-SAF single-company employees have ZERO access to Al-Safeer 22-table vault
    for (const nonSaf of [topSales, yaqSales, darSales, kasTrade]) {
      expect(getAuthorizedAlSafeer22TablesForUser(nonSaf)).toEqual([]);
      expect(authService.isTabAuthorizedForUser(nonSaf, 'alsafeer-22-vault')).toBe(false);
    }

    // SAF Recruitment Accountant sees ONLY the 6 financial tables and ONLY `dept-2-finance` in sidebar
    const accTables = getAuthorizedAlSafeer22TablesForUser(safAccountant);
    expect(accTables).toEqual([
      'rec_contract_liquidity',
      'rec_general_vouchers',
      'rec_revenues_expenses',
      'rec_financial_records',
      'rec_contract_cancellations',
      'rec_delay_penalties',
    ]);
    expect(isSidebarDepartmentAllowedForEmployee('dept-2-finance', safAccountant, 'SAF')).toBe(true);
    expect(isSidebarDepartmentAllowedForEmployee('dept-3-recruitment', safAccountant, 'SAF')).toBe(false);
    expect(isSidebarDepartmentAllowedForEmployee('dept-6-hr', safAccountant, 'SAF')).toBe(false);
    expect(isSidebarDepartmentAllowedForEmployee('dept-7-crm', safAccountant, 'SAF')).toBe(false);

    // External Follow-up sees ONLY ATS/Agency tables and ONLY `dept-5-ats`
    expect(getAuthorizedAlSafeer22TablesForUser(followup)).toEqual([
      'rec_foreign_agents',
      'rec_contract_followups',
      'rec_contract_alternatives',
      'rec_applicants',
      'rec_visas',
      'rec_arrivals',
    ]);
    expect(isSidebarDepartmentAllowedForEmployee('dept-5-ats', followup, 'SAF')).toBe(true);
    expect(isSidebarDepartmentAllowedForEmployee('dept-2-finance', followup, 'SAF')).toBe(false);

    // HR sees ONLY HR productivity/branch slice when on SAF and ONLY `dept-6-hr` (+ `legal-compliance` in `dept-1-executive`)
    expect(getAuthorizedAlSafeer22TablesForUser(hrLead)).toEqual([
      'rec_employee_productivity',
      'rec_branches',
    ]);
    expect(isSidebarDepartmentAllowedForEmployee('dept-6-hr', hrLead, 'SAF')).toBe(true);
    expect(isSidebarDepartmentAllowedForEmployee('dept-7-crm', hrLead, 'SAF')).toBe(false);

    // Company record filtering strips records belonging to other companies
    const multiCompanyContracts = [
      { id: '1', company_id: 'SAF', contract_no: 'S-1' },
      { id: '2', company_id: 'TOP', contract_no: 'T-1' },
      { id: '3', company_id: 'YAQ', contract_no: 'Y-1' },
      { id: '4', company_id: 'DAR', contract_no: 'D-1' },
    ];
    expect(filterErpRecordsForEmployeeScope('contracts', multiCompanyContracts, topSales)).toEqual([
      { id: '2', company_id: 'TOP', contract_no: 'T-1' },
    ]);
    expect(filterErpRecordsForEmployeeScope('contracts', multiCompanyContracts, yaqSales)).toEqual([
      { id: '3', company_id: 'YAQ', contract_no: 'Y-1' },
    ]);
  });

  it('filters Al-Safeer real contracts and driver arrival trips down to each employee own personal records', () => {
    const realContractRows = (
      contractsBundleJson as { rows: Array<Record<string, unknown>> }
    ).rows;
    expect(realContractRows.length).toBe(4009);

    const huzaifa = profileOf('h.hassan.safir@kas.sa');
    const khalidSafir = profileOf('k.abdullatif.safir@kas.sa');
    const somaya = profileOf('s.ali.safir@kas.sa');
    const mahmoudSales = profileOf('m.khalifa.sales@kas.sa');

    const huzaifaRows = filterAlSafeerTableRowsForUser('rec_mediation_contracts', realContractRows, huzaifa);
    const khalidRows = filterAlSafeerTableRowsForUser('rec_mediation_contracts', realContractRows, khalidSafir);
    const somayaRows = filterAlSafeerTableRowsForUser('rec_mediation_contracts', realContractRows, somaya);
    const mahmoudRows = filterAlSafeerTableRowsForUser('rec_mediation_contracts', realContractRows, mahmoudSales);

    expect(huzaifaRows.length).toBe(99);
    expect(khalidRows.length).toBe(59);
    expect(somayaRows.length).toBe(57);
    expect(mahmoudRows.length).toBe(1);

    // Each employee also sees strictly their own 1 row in `rec_employee_productivity`
    const realProductivityRows = (
      productivityBundleJson as { rows: Array<Record<string, unknown>> }
    ).rows;
    const huzaifaProd = filterAlSafeerTableRowsForUser('rec_employee_productivity', realProductivityRows, huzaifa);
    const khalidProd = filterAlSafeerTableRowsForUser('rec_employee_productivity', realProductivityRows, khalidSafir);
    expect(huzaifaProd.length).toBe(1);
    expect(Number(huzaifaProd[0]?.contracts_count)).toBe(1972);
    expect(khalidProd.length).toBe(1);
    expect(Number(khalidProd[0]?.contracts_count)).toBe(598);

    // Ensure zero overlap between Huzaifa, Khalid, Somaya, and Mahmoud Khalifa contracts
    const huzaifaIds = new Set(huzaifaRows.map((r) => String(r.contract_no)));
    expect(khalidRows.some((r) => huzaifaIds.has(String(r.contract_no)))).toBe(false);
    expect(somayaRows.some((r) => huzaifaIds.has(String(r.contract_no)))).toBe(false);

    // Driver trip row scoping (`Mansour` vs `محمود سليمان`)
    const mansourDriver = profileOf('m.rahman.driver@kas.sa');
    const solimanDriver = profileOf('m.soliman.driver@kas.sa');
    const flights = [
      { id: 'f1', company_id: 'DAR', flightNo: 'SV 861', delegate: 'Mansour' },
      { id: 'f2', company_id: 'DAR', flightNo: 'XY 686', delegate: 'محمود سليمان' },
      { id: 'f3', company_id: 'DAR', flightNo: 'RX 874', delegate: '' },
    ];
    expect(
      filterErpRecordsForEmployeeScope('arrival_flights', flights, mansourDriver).map((f) => f.id)
    ).toEqual(['f1', 'f3']);
    expect(
      filterErpRecordsForEmployeeScope('arrival_flights', flights, solimanDriver).map((f) => f.id)
    ).toEqual(['f2', 'f3']);

    // Verify synced `contracts` records preserve real Arabic client names for Huzaifa and purge broken RPA stubs
    expect(
      isBannedLegacyDemoRecord('contracts', {
        id: 'MSN-PRT-SAF-719298',
        company_id: 'SAF',
        client_name: 'شركة السفير الماسي للاستقدام الايدي العامله',
        source: 'MUSANED_RPA_AUTO',
      })
    ).toBe(true);
    expect(
      isBannedLegacyDemoRecord('contracts', {
        id: 'MSN-EMP-SAF-2005804170',
        company_id: 'SAF',
        client_name: 'عميل مساند',
        maid_name: '',
        source: 'MUSANED_RPA_AUTO',
      })
    ).toBe(true);

    const mappedErpContracts = realContractRows.map((r) =>
      normalizeTableRecordFields('contracts', {
        id: `SAF-CNT-${r.contract_no}`,
        company_id: 'SAF',
        contract_number: String(r.contract_no),
        musaned_number: String(r.musaned_no || ''),
        visa_number: String(r.visa_no || ''),
        client_name: String(r.customer_name_ar || ''),
        maid_name: String(r.worker_name || ''),
        amount: Number(r.total_amount_sar) || 0,
        created_by_ar: String(r.created_by_ar || ''),
      })
    );
    const huzaifaErpContracts = filterErpRecordsForEmployeeScope(
      'contracts',
      mappedErpContracts,
      huzaifa
    );
    expect(huzaifaErpContracts.length).toBe(99);
    expect(
      huzaifaErpContracts.every(
        (c) =>
          Boolean(c.client_name) &&
          c.client_name !== 'عميل مساند' &&
          !c.client_name.includes('شركة السفير الماسي')
      )
    ).toBe(true);
    expect(huzaifaErpContracts.every((c) => Boolean(c.maid_name))).toBe(true);
  });
});

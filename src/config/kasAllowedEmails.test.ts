import { describe, it, expect } from 'vitest';
import {
  KAS_ALLOWED_EMPLOYEES,
  EXCLUDED_KAS_EMAILS,
  findAllowedKasEmployee,
} from './kasAllowedEmails';
import { KAS_EMPLOYEE_PASSWORD_HASHES } from './kasEmployeePasswordHashes';
import {
  authService,
  validateAllowedCorporateEmail,
  getFullStaffDirectory,
  UserProfile,
} from '../services/authService';
import { chartOfAccountsService } from '../services/accounting/chartOfAccountsService';
import { SIDEBAR_MENU } from '../data/sidebarMenu';
import { resolveUserVisibilityAccess } from '../services/moduleVisibility';

function buildProfileForKasEmail(email: string): UserProfile {
  const emp = findAllowedKasEmployee(email);
  if (!emp) {
    throw new Error(`Missing employee in KAS_ALLOWED_EMPLOYEES: ${email}`);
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

describe('KAS Official Email Whitelist & 9-Department / Standalone KAS Trade RBAC', () => {
  it('contains exactly 68 authorized @kas.sa staff accounts and permanently blocks Osama Saeed (Buffet Kitchen) & removed account mustafa.marketing@kas.sa', () => {
    expect(KAS_ALLOWED_EMPLOYEES).toHaveLength(68);
    expect(EXCLUDED_KAS_EMAILS['o.saeed.hospitality@kas.sa']).toBeDefined();
    expect(EXCLUDED_KAS_EMAILS['mustafa.marketing@kas.sa']).toBeDefined();

    const blockedCheck = validateAllowedCorporateEmail('o.saeed.hospitality@kas.sa');
    expect(blockedCheck.allowed).toBe(false);
    expect(blockedCheck.reason).toContain('مطبخ البوفيه');

    const removedMustafaCheck = validateAllowedCorporateEmail('mustafa.marketing@kas.sa');
    expect(removedMustafaCheck.allowed).toBe(false);

    const unlistedKasCheck = validateAllowedCorporateEmail('intruder.unknown@kas.sa');
    expect(unlistedKasCheck.allowed).toBe(false);

    // Every single approved @kas.sa employee has a salted SHA-256 strong password digest; excluded accounts have none
    expect(Object.keys(KAS_EMPLOYEE_PASSWORD_HASHES)).toHaveLength(68);
    for (const emp of KAS_ALLOWED_EMPLOYEES) {
      expect(KAS_EMPLOYEE_PASSWORD_HASHES[emp.email.toLowerCase()]).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(KAS_EMPLOYEE_PASSWORD_HASHES['o.saeed.hospitality@kas.sa']).toBeUndefined();
    expect(KAS_EMPLOYEE_PASSWORD_HASHES['mustafa.marketing@kas.sa']).toBeUndefined();
  });

  it('enforces complete two-way separation between Standalone KAS Trade Company (KAS) and Recruitment/Shelter', () => {
    const kasTradeDirector = buildProfileForKasEmail('f.alhassan.trade@kas.sa');
    const kasProcurement = buildProfileForKasEmail('g.ahmed.trade@kas.sa');
    const kasShowroom = buildProfileForKasEmail('b.allaboudi.showroom@kas.sa');
    const kasImal = buildProfileForKasEmail('m.alsaleh.imal@kas.sa');
    const kasAccountant = buildProfileForKasEmail('m.alata.trade@kas.sa');

    // 1. All KAS Trade / Commercial / Finance staff must be 100% blocked from Recruitment, Musaned, Ingaz, CVs, Rental & Shelter
    for (const kasUser of [kasTradeDirector, kasProcurement, kasShowroom, kasImal, kasAccountant]) {
      expect(authService.isTabAuthorizedForUser(kasUser, 'recruitment-contracts')).toBe(false);
      expect(authService.isTabAuthorizedForUser(kasUser, 'orders')).toBe(false);
      expect(authService.isTabAuthorizedForUser(kasUser, 'clients')).toBe(false);
      expect(authService.isTabAuthorizedForUser(kasUser, 'cvs-recruitment')).toBe(false);
      expect(authService.isTabAuthorizedForUser(kasUser, 'ingaz')).toBe(false);
      expect(authService.isTabAuthorizedForUser(kasUser, 'rent-contracts')).toBe(false);
      expect(authService.isTabAuthorizedForUser(kasUser, 'shelter-suite')).toBe(false);
      expect(authService.isTabAuthorizedForUser(kasUser, 'musaned-escrow')).toBe(false);
      expect(authService.isTabAuthorizedForUser(kasUser, 'suppliers-agents')).toBe(false);
      expect(authService.validateCompanyAccess(kasUser, 'SAF').allowed).toBe(false);
      expect(authService.validateCompanyAccess(kasUser, 'TOP').allowed).toBe(false);
      expect(authService.validateCompanyAccess(kasUser, 'YAQ').allowed).toBe(false);
      expect(authService.validateCompanyAccess(kasUser, 'DAR').allowed).toBe(false);
      expect(authService.validateCompanyAccess(kasUser, 'KAS').allowed).toBe(true);
    }

    // 2. Non-KAS employees (Recruitment, Rental, Shelter, Followup, Marketing) must be 100% blocked from KAS Trade
    const safirStaff = buildProfileForKasEmail('h.hassan.safir@kas.sa');
    const followupStaff = buildProfileForKasEmail('m.fouda.followup@kas.sa');
    const marketingStaff = buildProfileForKasEmail('m.alkhader.marketing@kas.sa');
    const shelterStaff = buildProfileForKasEmail('r.aljbr.housing@kas.sa');

    for (const recUser of [safirStaff, followupStaff, marketingStaff, shelterStaff]) {
      expect(authService.isTabAuthorizedForUser(recUser, 'kas-suite')).toBe(false);
      expect(authService.isTabAuthorizedForUser(recUser, 'kas-car-showroom')).toBe(false);
      expect(authService.isTabAuthorizedForUser(recUser, 'kas-imal')).toBe(false);
      expect(authService.isTabAuthorizedForUser(recUser, 'kas-commercial')).toBe(false);
      expect(authService.isTabAuthorizedForUser(recUser, 'tenders-boq')).toBe(false);
      expect(authService.isTabAuthorizedForUser(recUser, 'kas-etmad')).toBe(false);
      expect(authService.validateCompanyAccess(recUser, 'KAS').allowed).toBe(false);
    }
  });

  it('enforces internal role boundaries inside KAS Trade (.trade competitions vs .showroom/.imal commercial vs office helpers)', () => {
    const kasTradeDirector = buildProfileForKasEmail('f.alhassan.trade@kas.sa');
    const kasProcurement = buildProfileForKasEmail('g.ahmed.trade@kas.sa');
    const kasShowroom = buildProfileForKasEmail('b.allaboudi.showroom@kas.sa');
    const kasImal = buildProfileForKasEmail('m.alsaleh.imal@kas.sa');
    const kasAccountant = buildProfileForKasEmail('m.alata.trade@kas.sa');
    const kasOfficeHelper = buildProfileForKasEmail('m.robel.trade@kas.sa');

    // Trade Director sees competitions, Car Showroom, and Al-Imal divisions separately
    expect(authService.isTabAuthorizedForUser(kasTradeDirector, 'kas-suite')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasTradeDirector, 'kas-car-showroom')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasTradeDirector, 'kas-imal')).toBe(true);

    // Procurement (.trade) sees KAS Competitions (`kas-suite`, `tenders-boq`, `kas-etmad`), NOT `.showroom`/`.imal` sales
    expect(authService.isTabAuthorizedForUser(kasProcurement, 'kas-suite')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasProcurement, 'tenders-boq')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasProcurement, 'kas-car-showroom')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasProcurement, 'kas-imal')).toBe(false);

    // Car Showroom (.showroom) is completely separated from Al-Imal (.imal), and neither sees `kas-suite` tenders
    expect(kasShowroom.default_tab).toBe('kas-car-showroom');
    expect(authService.isTabAuthorizedForUser(kasShowroom, 'kas-car-showroom')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasShowroom, 'kas-imal')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasShowroom, 'kas-suite')).toBe(false);

    expect(kasImal.default_tab).toBe('kas-imal');
    expect(authService.isTabAuthorizedForUser(kasImal, 'kas-imal')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasImal, 'kas-car-showroom')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasImal, 'tenders-boq')).toBe(false);

    // Al-Imal Accountant (`a.aljarm.imal@kas.sa`) sees Al-Imal only, NOT Car Showroom; General Trade Accountant sees both
    const kasImalAccountant = buildProfileForKasEmail('a.aljarm.imal@kas.sa');
    expect(authService.isTabAuthorizedForUser(kasImalAccountant, 'kas-imal')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasImalAccountant, 'kas-car-showroom')).toBe(false);

    expect(authService.isTabAuthorizedForUser(kasAccountant, 'smacc-accounting')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasAccountant, 'kas-suite')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasAccountant, 'kas-car-showroom')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasAccountant, 'kas-imal')).toBe(true);

    // KAS Office helper only accesses Employee Self-Service (`profile`), never `settings` or `kas-suite`
    expect(authService.isTabAuthorizedForUser(kasOfficeHelper, 'profile')).toBe(true);
    expect(authService.isTabAuthorizedForUser(kasOfficeHelper, 'kas-suite')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasOfficeHelper, 'settings')).toBe(false);

    // Exclusive KAS Enterprise WMS (`kas-warehouse`): Hatem Salman & Firas (+ Executive), NOT Ahmed Gamal
    const hatem = buildProfileForKasEmail('h.salman.trade@kas.sa');
    const ahmedGamal = buildProfileForKasEmail('a.albashir.trade@kas.sa');
    const mohammedIsmail = buildProfileForKasEmail('m.ismail.trade@kas.sa');
    const devExecutive = buildProfileForKasEmail('a.salif.dev@kas.sa');
    const chairman = buildProfileForKasEmail('khalid@kas.sa');

    expect(authService.isTabAuthorizedForUser(hatem, 'kas-warehouse')).toBe(true);
    expect(authService.isTabAuthorizedForUser(ahmedGamal, 'kas-warehouse')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasTradeDirector, 'kas-warehouse')).toBe(true);
    expect(authService.isTabAuthorizedForUser(devExecutive, 'kas-warehouse')).toBe(true);
    // Chairman Khalid sees strictly Analytics, KPIs & Reports only (no operational WMS data entry)
    expect(authService.isTabAuthorizedForUser(chairman, 'kas-warehouse')).toBe(false);
    expect(authService.isTabAuthorizedForUser(chairman, 'boq-analytics')).toBe(true);
    // Blocked for other .trade, .showroom, .imal, accountants, office helpers
    expect(authService.isTabAuthorizedForUser(mohammedIsmail, 'kas-warehouse')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasProcurement, 'kas-warehouse')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasShowroom, 'kas-warehouse')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasImal, 'kas-warehouse')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasAccountant, 'kas-warehouse')).toBe(false);
    expect(authService.isTabAuthorizedForUser(kasOfficeHelper, 'kas-warehouse')).toBe(false);
  });

  it('provides KAS Trade Company with a 100% Commercial/Trade Chart of Accounts free of Musaned/Recruitment terms', () => {
    const kasAccounts = chartOfAccountsService.getAccountsByCompany('KAS');
    expect(kasAccounts.length).toBeGreaterThan(30);
    for (const acc of kasAccounts) {
      expect(acc.nameAr).not.toContain('مساند');
      expect(acc.nameAr).not.toContain('استقدام');
      expect(acc.nameAr).not.toContain('إيواء');
      expect(acc.nameAr).not.toContain('عمالة منزلية');
    }
  });

  it('activates Rental + Recruitment dual department access for Yaqoot Najd (.yaqoot) staff', () => {
    const yaqootManager = buildProfileForKasEmail('h.yousef.yaqoot@kas.sa');
    expect(yaqootManager.department_id).toBe('rental');
    expect(yaqootManager.default_tab).toBe('rent-contracts');
    expect(authService.isTabAuthorizedForUser(yaqootManager, 'rent-contracts')).toBe(true);
    expect(authService.isTabAuthorizedForUser(yaqootManager, 'rent-packages')).toBe(true);
    expect(authService.isTabAuthorizedForUser(yaqootManager, 'recruitment-contracts')).toBe(true);
    expect(authService.isTabAuthorizedForUser(yaqootManager, 'kas-suite')).toBe(false);
  });

  it('locks Drivers (.driver) to Logistics department & Travel/Airport tabs and Housing Cleaners to Self-Service Profile only', () => {
    const driver = buildProfileForKasEmail('a.hindi.driver@kas.sa');
    expect(driver.department_id).toBe('logistics');
    expect(authService.isTabAuthorizedForUser(driver, 'travel')).toBe(true);
    expect(authService.isTabAuthorizedForUser(driver, 'arrival-flights')).toBe(true);
    expect(authService.isTabAuthorizedForUser(driver, 'airport-reception')).toBe(true);
    expect(authService.isTabAuthorizedForUser(driver, 'fleet-movement')).toBe(true);
    expect(authService.isTabAuthorizedForUser(driver, 'room-management')).toBe(false);
    expect(authService.isTabAuthorizedForUser(driver, 'shelter-suite')).toBe(false);
    expect(authService.isTabAuthorizedForUser(driver, 'settings')).toBe(false);

    const logisticsSection = SIDEBAR_MENU.find((s) => s.id === 'dept-9-logistics');
    const shelterSection = SIDEBAR_MENU.find((s) => s.id === 'dept-8-shelter');
    expect(logisticsSection).toBeDefined();
    expect(logisticsSection?.children?.some((c) => c.href === 'fleet-movement')).toBe(true);
    expect(shelterSection?.children?.some((c) => c.href === 'fleet-movement')).toBe(false);

    const cleaner = buildProfileForKasEmail('s.adebo.housing@kas.sa');
    expect(authService.isTabAuthorizedForUser(cleaner, 'profile')).toBe(true);
    expect(authService.isTabAuthorizedForUser(cleaner, 'shelter-suite')).toBe(false);
    expect(authService.isTabAuthorizedForUser(cleaner, 'settings')).toBe(false);
  });

  it('unlocks all advanced IFRS/SOCPA Finance routes for Recruitment Accountants and Legal Compliance for HR', () => {
    const safirAccountant = buildProfileForKasEmail('a.alkinani.acc@kas.sa');
    expect(authService.isTabAuthorizedForUser(safirAccountant, 'ifrs-engine')).toBe(true);
    expect(authService.isTabAuthorizedForUser(safirAccountant, 'period-closing')).toBe(true);
    expect(authService.isTabAuthorizedForUser(safirAccountant, 'musaned-escrow')).toBe(true);
    expect(authService.isTabAuthorizedForUser(safirAccountant, 'suppliers-agents')).toBe(true);
    expect(authService.isTabAuthorizedForUser(safirAccountant, 'eosb-zakat')).toBe(true);
    expect(authService.isTabAuthorizedForUser(safirAccountant, 'settings')).toBe(false);

    const hrDirector = buildProfileForKasEmail('hr@kas.sa');
    expect(authService.isTabAuthorizedForUser(hrDirector, 'employees')).toBe(true);
    expect(authService.isTabAuthorizedForUser(hrDirector, 'welcome-screens')).toBe(true);
    expect(authService.isTabAuthorizedForUser(hrDirector, 'signage-screens')).toBe(true);
    expect(authService.isTabAuthorizedForUser(hrDirector, 'hr-welcome-signage')).toBe(true);
    expect(authService.isTabAuthorizedForUser(hrDirector, 'legal-compliance')).toBe(true);
    expect(authService.isTabAuthorizedForUser(hrDirector, 'settings')).toBe(false);

    const hrVis = resolveUserVisibilityAccess(SIDEBAR_MENU, hrDirector);
    const hrSection = hrVis.visibleMenu.find((s) => s.id === 'dept-6-hr');
    expect(hrSection?.children?.some((c) => c.href === 'welcome-screens')).toBe(true);

    const chairman = buildProfileForKasEmail('khalid@kas.sa');
    const devExecutive = buildProfileForKasEmail('a.salif.dev@kas.sa');
    expect(authService.isAdmin(chairman)).toBe(true);
    expect(authService.isTabAuthorizedForUser(chairman, 'dashboard')).toBe(true);
    expect(authService.isTabAuthorizedForUser(chairman, 'reports')).toBe(true);
    expect(authService.isTabAuthorizedForUser(chairman, 'settings')).toBe(false);
    expect(authService.isTabAuthorizedForUser(chairman, 'kas-suite')).toBe(false);
    expect(authService.isTabAuthorizedForUser(devExecutive, 'settings')).toBe(true);
    expect(authService.isTabAuthorizedForUser(devExecutive, 'kas-suite')).toBe(true);
  });

  it('routes Mahmoud Fouda & Islam Arafa to transactions-followup and authorizes complete follow-up department tools while keeping KAS isolated', () => {
    const mahmoud = buildProfileForKasEmail('m.fouda.followup@kas.sa');
    const islam = buildProfileForKasEmail('i.mahmoud.followup@kas.sa');
    expect(mahmoud.department_id).toBe('ats');
    expect(mahmoud.default_tab).toBe('transactions-followup');
    expect(islam.department_id).toBe('ats');
    expect(islam.default_tab).toBe('transactions-followup');

    for (const tab of [
      'transactions-followup',
      'cvs-recruitment',
      'cvs-rental',
      'ingaz',
      'travel',
      'sent-messages',
      'data-import',
      'suppliers-agents',
    ]) {
      expect(authService.isTabAuthorizedForUser(mahmoud, tab)).toBe(true);
      expect(authService.isTabAuthorizedForUser(islam, tab)).toBe(true);
    }

    expect(authService.isTabAuthorizedForUser(mahmoud, 'kas-suite')).toBe(false);

    // Ensure shared comms/utility tabs added to ats did not break KAS Trade or Imal/Showroom isolation
    const majedKas = buildProfileForKasEmail('m.alsaleh.imal@kas.sa');
    expect(authService.isTabAuthorizedForUser(majedKas, 'sent-messages')).toBe(true);
    expect(authService.isTabAuthorizedForUser(majedKas, 'kas-imal')).toBe(true);
    expect(authService.isTabAuthorizedForUser(majedKas, 'kas-car-showroom')).toBe(false);
    expect(authService.isTabAuthorizedForUser(majedKas, 'transactions-followup')).toBe(false);
  });
});

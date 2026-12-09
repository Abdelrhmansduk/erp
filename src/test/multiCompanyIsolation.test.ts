import { describe, it, expect } from 'vitest';
import { SIDEBAR_MENU } from '../data/sidebarMenu';
import { NavItem } from '../types';
import { KAS_DEPARTMENTS, KAS_BRANCHES } from '../components/kas/KasNavigationSidebar';
import { getToolsForCompany } from '../services/aiToolRegistry';
import { validateToolCall } from '../services/aiToolExecutor';
import { classifyTargetSpecialists } from '../services/multiAgentOrchestratorService';
import { evaluateAiPrivacyGuard, generateEmployeeDailyBriefing } from '../services/localAiService';
import { dispatchVoiceCommand } from '../services/voiceCommandService';

const isCompanyMatch = (item: NavItem, activeCompanyCode: string): boolean => {
  if (!item.exclusiveToCompany) return true;
  if (item.exclusiveToCompany === 'KAS') {
    return activeCompanyCode.toUpperCase() === 'KAS';
  }
  return activeCompanyCode.toUpperCase() === item.exclusiveToCompany.toUpperCase();
};

const filterMenuForCompany = (items: NavItem[], activeCompanyCode: string): NavItem[] => {
  return items
    .filter(item => isCompanyMatch(item, activeCompanyCode))
    .map(item => {
      if (item.children) {
        return { ...item, children: filterMenuForCompany(item.children, activeCompanyCode) };
      }
      return item;
    });
};

describe('Multi-Company Isolation & KAS Standalone Security', () => {
  it('should verify KAS items in SIDEBAR_MENU have exclusiveToCompany set to KAS', () => {
    const findKasItems = (items: NavItem[]): NavItem[] => {
      let found: NavItem[] = [];
      for (const item of items) {
        if (item.exclusiveToCompany === 'KAS') {
          found.push(item);
        }
        if (item.children) {
          found = found.concat(findKasItems(item.children));
        }
      }
      return found;
    };

    const kasItems = findKasItems(SIDEBAR_MENU);
    expect(kasItems.length).toBeGreaterThanOrEqual(3);

    const ids = kasItems.map(i => i.id);
    expect(ids).toContain('kas-suite');
    expect(ids).toContain('kas-warehouse');
    expect(ids).toContain('tenders-boq');
    expect(ids).toContain('kas-etmad');
  });

  it('should completely exclude KAS items when active company is recruitment (SAF / YAQ / TOP)', () => {
    // Test for SAF (الصفا الماسي)
    const safMenu = filterMenuForCompany(SIDEBAR_MENU, 'SAF');
    const safKasItems = safMenu.flatMap(i => (i.children || [])).filter(i => i.id === 'tenders-boq' || i.id === 'kas-etmad' || i.id === 'kas-suite');
    expect(safKasItems.length).toBe(0);

    // Test for YAQ (الياقوت الشرقية)
    const yaqMenu = filterMenuForCompany(SIDEBAR_MENU, 'YAQ');
    const yaqKasItems = yaqMenu.flatMap(i => (i.children || [])).filter(i => i.id === 'tenders-boq' || i.id === 'kas-etmad' || i.id === 'kas-suite');
    expect(yaqKasItems.length).toBe(0);

    // Test for TOP (توب تالنت)
    const topMenu = filterMenuForCompany(SIDEBAR_MENU, 'TOP');
    const topKasItems = topMenu.flatMap(i => (i.children || [])).filter(i => i.id === 'tenders-boq' || i.id === 'kas-etmad' || i.id === 'kas-suite');
    expect(topKasItems.length).toBe(0);
  });

  it('should include KAS items when active company is KAS', () => {
    const kasMenu = filterMenuForCompany(SIDEBAR_MENU, 'KAS');
    const kasItems = kasMenu.flatMap(i => (i.children || [])).filter(i => i.id === 'tenders-boq' || i.id === 'kas-etmad' || i.id === 'kas-suite');
    expect(kasItems.length).toBe(3);
  });

  it('should verify KAS standalone portal has 11 distinct specialized departments including WMS', () => {
    expect(KAS_DEPARTMENTS.length).toBe(11);

    const deptIds = KAS_DEPARTMENTS.map(d => d.id);
    expect(deptIds).toContain('command-center');
    expect(deptIds).toContain('monafasat');
    expect(deptIds).toContain('boq-editor');
    expect(deptIds).toContain('kas-exact-sheets');
    expect(deptIds).toContain('warehouse-wms');
    expect(deptIds).toContain('suppliers');
    expect(deptIds).toContain('purchase-orders');
    expect(deptIds).toContain('contracts-projects');
    expect(deptIds).toContain('zatca-invoices');
    expect(deptIds).toContain('etmad-cloud-api');
    expect(deptIds).toContain('audit-security');

    expect(KAS_BRANCHES.length).toBeGreaterThanOrEqual(3);
  });

  it('strictly isolates KAS Trading tools, voice commands, Faris/Noura briefings, and AI agents exclusively to KAS', async () => {
    const safToolIds = getToolsForCompany('SAF').map((t) => t.id);
    const allToolIds = getToolsForCompany('all').map((t) => t.id);
    const kasToolIds = getToolsForCompany('KAS').map((t) => t.id);

    // KAS Trading tools NEVER appear outside KAS (neither in SAF/YAQ/TOP/DAR nor in Group 'all')
    for (const kasTool of ['update_tender_status', 'generate_boq_pricing', 'search_etmad_tenders']) {
      expect(safToolIds).not.toContain(kasTool);
      expect(allToolIds).not.toContain(kasTool);
      expect(kasToolIds).toContain(kasTool);
      expect(validateToolCall({ id: kasTool, params: { query: 'صيانة' } }, 'SAF', 'u@kas.sa')).toBeNull();
      expect(validateToolCall({ id: kasTool, params: { query: 'صيانة' } }, 'all', 'u@kas.sa')).toBeNull();
    }

    // Recruitment/Musaned/Shelter tools NEVER appear inside KAS Trading
    for (const recTool of [
      'create_recruitment_contract',
      'create_rent_contract',
      'create_candidate_cv',
      'register_shelter_inmate',
      'get_external_agency_scorecard',
    ]) {
      expect(kasToolIds).not.toContain(recTool);
      expect(safToolIds).toContain(recTool);
    }

    // Multi-Agent Orchestrator NEVER selects agent-kas-tenders for 'all' or recruitment companies
    const groupAllAgents = classifyTargetSpecialists('افحص منافسات اعتماد والسيولة البنكية', 'all');
    expect(groupAllAgents.specialists).not.toContain('agent-kas-tenders');

    const kasAgents = classifyTargetSpecialists('افحص منافسات اعتماد والسيولة البنكية', 'KAS');
    expect(kasAgents.specialists).toContain('agent-kas-tenders');
    expect(kasAgents.specialists).not.toContain('agent-recruitment-musaned');

    // Privacy & Entity Guard blocks KAS Trading queries outside KAS and blocks Musaned/Shelter inside KAS
    const blockedOutsideKas = evaluateAiPrivacyGuard(
      'أعطني تفاصيل منافسات كاس ومستودعات كاس',
      { email: 'a.salif.dev@kas.sa', department_id: 'executive', role: 'مطور النظام' },
      'dashboard',
      'SAF'
    );
    expect(blockedOutsideKas.allowed).toBe(false);

    const blockedInsideKas = evaluateAiPrivacyGuard(
      'أعطني عقود مساند ونزيلات الإيواء',
      { email: 'f.alhassan.trade@kas.sa', department_id: 'tenders', company_id: 'KAS' },
      'kas-suite',
      'KAS'
    );
    expect(blockedInsideKas.allowed).toBe(false);

    // KAS Daily Briefing shows commercial metrics only (zero Musaned / Shelter mentions)
    const kasBriefing = generateEmployeeDailyBriefing(
      { id: 'KAS', name: 'شركة كاس للتجارة والمنافسات' },
      'faris'
    );
    expect(kasBriefing).toContain('كاس للتجارة');
    expect(kasBriefing).not.toContain('عقد استقدام مساند');
    expect(kasBriefing).not.toContain('نزيلة بمركز الإيواء');

    // Voice commands block KAS Etimad tenders navigation/tools when active company is SAF
    let navigated = '';
    const blockedVoiceNav = await dispatchVoiceCommand(
      'افتح منافسات كاس',
      'faris',
      { onNavigate: (k) => { navigated = k; } },
      'SAF'
    );
    expect(blockedVoiceNav.isCommand).toBe(true);
    expect(navigated).toBe('');
  });
});

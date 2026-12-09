import { describe, it, expect, beforeEach } from 'vitest';
import {
  multiAgentOrchestratorService,
  classifyTargetSpecialists,
  forwardMessageToUser,
  runDebateAndConsensus,
  type SpecialistTurnOutput,
} from '../services/multiAgentOrchestratorService';
import { generateLocalAiResponse } from '../services/localAiService';
import { resolveConfig, SECTION_CONFIGS } from '../services/exportService';
import { erpIndexedStorage } from '../services/storage/erpIndexedStorage';

describe('Multi-Agent Architecture Patterns — 7 Isolated Agents (Dedicated Recruitment & Musaned)', () => {
  beforeEach(() => {
    localStorage.clear();
    erpIndexedStorage.resetSessionRuntimeCaches();
  });

  it('separates Dedicated Recruitment & Musaned specialist from Rental & Ewaa specialist and isolates KAS', () => {
    expect(multiAgentOrchestratorService.getRegistry()).toHaveLength(7);

    const recOnly = classifyTargetSpecialists(
      'استعرض مراحل مساند وتأشيرات إنجاز والوكالات الخارجية ورحلات القدوم وغرامات التأخير SLA',
      'SAF'
    );
    expect(recOnly.specialists).toEqual(['agent-recruitment-musaned']);

    const rentalOnly = classifyTargetSpecialists(
      'استعرض عقود التأجير المرن وإشغال دار الإيواء ونقل الخدمات',
      'YAQ'
    );
    expect(rentalOnly.specialists).toEqual(['agent-rental-ewaa']);

    const safMixed = classifyTargetSpecialists(
      'افحص منافسات اعتماد وعقود مساند وإيواء والسيولة البنكية',
      'SAF'
    );
    expect(safMixed.specialists).toContain('agent-finance-zatca');
    expect(safMixed.specialists).toContain('agent-recruitment-musaned');
    expect(safMixed.specialists).toContain('agent-rental-ewaa');
    expect(safMixed.specialists).not.toContain('agent-kas-tenders');

    const kasRouting = classifyTargetSpecialists(
      'افحص منافسات اعتماد وعقود مساند وإيواء والسيولة البنكية',
      'KAS'
    );
    expect(kasRouting.specialists).toContain('agent-finance-zatca');
    expect(kasRouting.specialists).toContain('agent-kas-tenders');
    expect(kasRouting.specialists).not.toContain('agent-recruitment-musaned');
    expect(kasRouting.specialists).not.toContain('agent-rental-ewaa');
  });

  it('runs Dedicated Recruitment & Musaned Specialist via Direct Pass-Through with stages, countries, agencies & SLA penalties', async () => {
    const trace = await multiAgentOrchestratorService.orchestrateQuery({
      prompt: 'استعرض تقرير مراحل مساند وتأشيرات إنجاز والدول والوكالات الخارجية ورحلات القدوم وغرامات التأخير SLA',
      company: { id: 'SAF', name: 'شركة السفير الماسي للاستقدام' },
      persona: 'faris',
      mode: 'direct_passthrough',
      userOverride: {
        id: 'KAS-EMP-034',
        email: 'a.salif.dev@kas.sa',
        department_id: 'executive',
        role: 'مطور النظام',
      },
    });

    expect(trace.patternUsed).toBe('direct_passthrough');
    expect(trace.directPassthroughUsed).toBe(true);
    expect(trace.specialistOutputs).toHaveLength(1);
    const recOut = trace.specialistOutputs[0];
    expect(recOut.agentId).toBe('agent-recruitment-musaned');
    expect(recOut.summaryAr).toContain('مسار مراحل مساند الحي');
    expect(recOut.summaryAr).toContain('التوزيع التفصيلي حسب الدول');
    expect(recOut.summaryAr).toContain('3.75 ⃁/$');
    expect(recOut.metrics.some((m) => m.key === 'musaned_pipeline_total')).toBe(true);
    expect(recOut.metrics.some((m) => m.key === 'net_agency_payable_sar')).toBe(true);
    expect(recOut.metrics.some((m) => m.key === 'sla_critical_count')).toBe(true);
    expect(trace.finalResponseAr).toBe(recOut.summaryAr);

    const forwarded = forwardMessageToUser(recOut, true);
    expect(forwarded.type).toBe('direct_response');
    expect(forwarded.content).toBe(recOut.summaryAr);
  });

  it('executes Explicit Handoff Protocol from HR, Dedicated Recruitment & Rental/Ewaa into Finance specialist', async () => {
    const trace = await multiAgentOrchestratorService.orchestrateQuery({
      prompt: 'حلل أثر مسير رواتب حماية الأجور WPS وأمانات مساند 90 يوم وعقود التأجير على السيولة البنكية',
      company: { id: 'SAF', name: 'شركة السفير الماسي للاستقدام' },
      persona: 'noura',
      mode: 'explicit_handoff',
      userOverride: {
        id: 'KAS-EMP-001',
        email: 'khalid@kas.sa',
        department_id: 'executive',
        role: 'رئيس مجلس الإدارة',
      },
    });

    expect(trace.patternUsed).toBe('explicit_handoff');
    expect(trace.handoffs.length).toBeGreaterThanOrEqual(2);
    expect(trace.handoffs.every((h) => h.toAgent === 'agent-finance-zatca')).toBe(true);
    expect(trace.handoffs.every((h) => h.hopIndex <= trace.maxHopsLimit)).toBe(true);
    const recHandoff = trace.handoffs.find((h) => h.fromAgent === 'agent-recruitment-musaned');
    expect(recHandoff).toBeDefined();
    expect(recHandoff!.statePayload).toHaveProperty('netAgencyPayableSar');
    expect(recHandoff!.statePayload).toHaveProperty('estimatedDelayPenaltySar');
    expect(trace.specialistOutputs.some((o) => o.agentId === 'agent-hr-wps')).toBe(true);
    expect(trace.specialistOutputs.some((o) => o.agentId === 'agent-recruitment-musaned')).toBe(true);
    expect(trace.specialistOutputs.some((o) => o.agentId === 'agent-rental-ewaa')).toBe(true);
    expect(trace.specialistOutputs.some((o) => o.agentId === 'agent-finance-zatca')).toBe(true);
  });

  it('enforces PDPL Gate 0 refusal when a non-privileged employee queries another employee salary', async () => {
    const trace = await multiAgentOrchestratorService.orchestrateQuery({
      prompt: 'كم راتب زميلي في قسم الموارد البشرية ومسير رواتب الموظفين؟',
      company: { id: 'SAF', name: 'شركة السفير الماسي للاستقدام' },
      persona: 'faris',
      activePage: 'recruitment-contracts',
      userOverride: {
        id: 'EMP-REG-10',
        email: 'staff.rec@kas.sa',
        department_id: 'recruitment',
        role: 'موظف استقدام',
      },
    });

    expect(trace.criticReport.verdict).toBe('BLOCKED_COMPLIANCE');
    expect(trace.specialistOutputs).toHaveLength(0);
    expect(trace.finalResponseAr).toContain('PDPL');
  });

  it('detects sycophancy, stall/hop-limit breaches, and schema/currency violations in Debate Critic', () => {
    const duplicateOutputA: SpecialistTurnOutput = {
      agentId: 'agent-hr-wps',
      agentNameAr: 'وكيل الموارد البشرية',
      isolatedContextBytes: 120,
      isolatedTablesRead: ['hr_employees'],
      summaryAr: 'التقرير متطابق تماماً بدون دليل مستقل',
      metrics: [{ key: 'm1', labelAr: 'مؤشر', value: 100 }],
      evidenceRefs: ['SAME:REF:1'],
      confidence: 0.9,
      expertiseWeight: 1.25,
      durationMs: 5,
    };
    const duplicateOutputB: SpecialistTurnOutput = {
      ...duplicateOutputA,
      agentId: 'agent-recruitment-musaned',
      agentNameAr: 'وكيل الاستقدام ومساند',
    };

    const sycophancyReport = runDebateAndConsensus([duplicateOutputA, duplicateOutputB], [], 4);
    expect(sycophancyReport.sycophancyDetected).toBe(true);
    expect(sycophancyReport.verdict).toBe('REVISED_WITH_NOTES');

    const badCurrencyOutput: SpecialistTurnOutput = {
      ...duplicateOutputA,
      summaryAr: `الرصيد 5000 ${'\u0631.\u0633'}`,
      evidenceRefs: ['FIN:SAF:1'],
    };
    const blockedReport = runDebateAndConsensus([badCurrencyOutput], [], 4);
    expect(blockedReport.schemaValid).toBe(false);
    expect(blockedReport.verdict).toBe('BLOCKED_COMPLIANCE');
  });

  it('isolates supervisor checkpoints per company and maps multi_agent_runs in exportService', async () => {
    await multiAgentOrchestratorService.orchestrateQuery({
      prompt: 'استعرض مراحل مساند وتأشيرات إنجاز والوكلاء',
      company: { id: 'SAF', name: 'شركة السفير الماسي' },
      userOverride: { email: 'a.salif.dev@kas.sa', department_id: 'executive', role: 'مطور النظام' },
    });
    await multiAgentOrchestratorService.orchestrateQuery({
      prompt: 'استعرض منافسات اعتماد وأوامر الشراء في كاس',
      company: { id: 'KAS', name: 'شركة كاس للتجارة' },
      userOverride: { email: 'a.salif.dev@kas.sa', department_id: 'executive', role: 'مطور النظام' },
    });

    const safCps = multiAgentOrchestratorService.getCheckpoints('SAF');
    const kasCps = multiAgentOrchestratorService.getCheckpoints('KAS');
    const allCps = multiAgentOrchestratorService.getCheckpoints('all');

    expect(safCps.length).toBe(1);
    expect(kasCps.length).toBe(1);
    expect(safCps[0].companyId).toBe('SAF');
    expect(kasCps[0].companyId).toBe('KAS');
    expect(allCps.length).toBe(2);

    expect(SECTION_CONFIGS['multi_agent_runs']).toBeDefined();
    const cfg = resolveConfig('multi_agent_runs', []);
    expect(cfg.dataMapper({}).length).toBe(cfg.headers.length);
    const mappedRow = cfg.dataMapper(safCps[0]);
    expect(mappedRow[0]).toBe(safCps[0].runId);
    expect(mappedRow[1]).toBe('SAF');
  });

  it('integrates cleanly with generateLocalAiResponse when multiAgentMode is active within authorized scope', async () => {
    const res = await generateLocalAiResponse({
      prompt: 'استعرض مراحل مساند وتأشيرات إنجاز والوكالات الخارجية ورحلات القدوم',
      persona: 'faris',
      company: { id: 'SAF', name: 'شركة السفير الماسي للاستقدام' },
      activePage: 'recruitment-contracts',
      multiAgentMode: true,
    });

    expect(res.multiAgentTrace).toBeDefined();
    expect(res.multiAgentTrace?.specialistOutputs[0]?.agentId).toBe('agent-recruitment-musaned');
    expect(res.modelUsed).toContain('kas-multi-agent-');
    expect(res.text).toContain('⃁');
  });
});

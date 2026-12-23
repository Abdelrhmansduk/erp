import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Layers,
  Play,
  ShieldCheck,
  ArrowRightLeft,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
  Database,
  Lock,
  Scale,
  Activity,
  Sparkles,
} from 'lucide-react';
import { useCompany } from '../contexts/CompanyContext';
import { useAppStore } from '../stores/appStore';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { authService } from '../services/authService';
import {
  fetchAiGatewayPublicConfig,
  getActiveModelLabelForModule,
  AI_GATEWAY_UPDATED_EVENT,
  type AiGatewayPublicConfigResponse,
} from '../services/aiGatewayClientService';
import {
  multiAgentOrchestratorService,
  PATTERN_LABELS_AR,
  type MultiAgentPatternMode,
  type MultiAgentExecutionTrace,
  type MultiAgentCheckpointSummary,
} from '../services/multiAgentOrchestratorService';
import { speakDynamicSpeech, stopAllAudio } from '../services/audioVoiceService';
import type { AssistantPersona } from '../types';

export const MultiAgentOrchestratorPage: React.FC = () => {
  const { activeCompany, activeCompanyId } = useCompany();
  const { setActiveTab, addNotification } = useAppStore();

  const [subView, setSubView] = useState<'console' | 'architecture' | 'checkpoints'>('console');
  const [selectedMode, setSelectedMode] = useState<MultiAgentPatternMode>('auto');
  const [persona, setPersona] = useState<AssistantPersona>('faris');
  const [promptInput, setPromptInput] = useState<string>(
    'نفذ تدقيقاً متقاطعاً شاملاً لأثر مسير الرواتب WPS والالتزامات التشغيلية والضريبة على السيولة البنكية وتوازن الميزانية'
  );
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [latestTrace, setLatestTrace] = useState<MultiAgentExecutionTrace | null>(null);
  const [checkpoints, setCheckpoints] = useState<MultiAgentCheckpointSummary[]>([]);
  const [aiGatewayConfig, setAiGatewayConfig] = useState<AiGatewayPublicConfigResponse | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchAiGatewayPublicConfig().then((cfg) => {
      if (mounted && cfg) setAiGatewayConfig(cfg);
    });
    const onUpdated = () => {
      fetchAiGatewayPublicConfig(true).then((cfg) => {
        if (mounted && cfg) setAiGatewayConfig(cfg);
      });
    };
    window.addEventListener(AI_GATEWAY_UPDATED_EVENT, onUpdated);
    return () => {
      mounted = false;
      window.removeEventListener(AI_GATEWAY_UPDATED_EVENT, onUpdated);
    };
  }, []);

  const allRegistry = useMemo(() => multiAgentOrchestratorService.getRegistry(), []);
  const isKasScope = String(activeCompanyId || '').toUpperCase() === 'KAS';
  const registry = useMemo(
    () =>
      allRegistry.filter((agent) =>
        isKasScope
          ? agent.id !== 'agent-recruitment-musaned' && agent.id !== 'agent-rental-ewaa'
          : agent.id !== 'agent-kas-tenders'
      ),
    [allRegistry, isKasScope]
  );

  const refreshCheckpoints = useCallback(() => {
    setCheckpoints(multiAgentOrchestratorService.getCheckpoints(activeCompanyId));
  }, [activeCompanyId]);

  useEffect(() => {
    refreshCheckpoints();
  }, [refreshCheckpoints]);

  const presetScenarios = useMemo(() => {
    if (isKasScope) {
      return [
        {
          id: 'direct-fin-kas',
          badge: 'Direct Pass-Through',
          mode: 'direct_passthrough' as MultiAgentPatternMode,
          title: 'تمرير مالي مباشر بدون تلخيص وسيط (كاس)',
          prompt: 'استعرض السيولة البنكية وتوازن الميزانية وفواتير ZATCA المرحلة الثانية لشركة كاس',
        },
        {
          id: 'handoff-kas-fin',
          badge: 'Explicit Handoff',
          mode: 'explicit_handoff' as MultiAgentPatternMode,
          title: 'تسليم منافسات اعتماد -> وكيل المالية (كاس)',
          prompt: 'افحص تغطية خطابات الضمان البنكية وأوامر شراء منافسات اعتماد والمستودعات في السيولة البنكية لشركة كاس',
        },
        {
          id: 'handoff-hr-fin-kas',
          badge: 'Explicit Handoff',
          mode: 'explicit_handoff' as MultiAgentPatternMode,
          title: 'تسليم مسير الرواتب WPS -> وكيل المالية',
          prompt: 'حلل أثر مسير رواتب حماية الأجور WPS ومخصصات نهاية الخدمة IAS 19 على السيولة البنكية',
        },
        {
          id: 'debate-kas',
          badge: 'Adversarial Debate',
          mode: 'hierarchical_debate' as MultiAgentPatternMode,
          title: 'تدقيق متقاطع ونقد معارض شامل (Debate)',
          prompt: 'نفذ تدقيقاً متقاطعاً شاملاً للتوازن المحاسبي والضريبة والرواتب ومنافسات اعتماد مع نقد المخاطر',
        },
      ];
    }

    return [
      {
        id: 'direct-rec-musaned',
        badge: 'Direct Pass-Through',
        mode: 'direct_passthrough' as MultiAgentPatternMode,
        title: 'وكيل الاستقدام المستقل (مراحل مساند • الدول • الوكلاء • غرامات SLA)',
        prompt:
          'استعرض تقرير مراحل مساند وتأشيرات إنجاز والدول والمكاتب الخارجية ورحلات القدوم وغرامات التأخير SLA',
      },
      {
        id: 'handoff-rec-fin',
        badge: 'Explicit Handoff',
        mode: 'explicit_handoff' as MultiAgentPatternMode,
        title: 'تسليم وكيل الاستقدام ومساند (90 يوماً + الوكلاء) -> وكيل المالية',
        prompt:
          'افحص تغطية أمانات مساند المؤهلة للإفراج بعد 90 يوماً وصافي مستحقات الوكلاء الخارجيين وغرامات التأخير في السيولة البنكية',
      },
      {
        id: 'handoff-hr-fin',
        badge: 'Explicit Handoff',
        mode: 'explicit_handoff' as MultiAgentPatternMode,
        title: 'تسليم الموارد البشرية WPS -> وكيل المالية',
        prompt: 'حلل أثر مسير رواتب حماية الأجور WPS ومخصصات نهاية الخدمة IAS 19 على السيولة البنكية',
      },
      {
        id: 'debate-group',
        badge: 'Adversarial Debate',
        mode: 'hierarchical_debate' as MultiAgentPatternMode,
        title: 'تدقيق متقاطع ونقد معارض شامل (المالية • مساند • التأجير وإيواء • WPS)',
        prompt:
          'نفذ تدقيقاً متقاطعاً شاملاً للتوازن المحاسبي والضريبة والرواتب وعقود مساند وتأشيرات إنجاز والتأجير وإيواء مع نقد المخاطر',
      },
    ];
  }, [isKasScope]);

  const handleExecuteOrchestration = useCallback(
    async (overridePrompt?: string, overrideMode?: MultiAgentPatternMode) => {
      const targetPrompt = (overridePrompt ?? promptInput).trim();
      if (!targetPrompt) {
        addNotification({
          title: 'تنبيه الإدخال',
          message: 'يرجى كتابة مهمة التحليل أو اختيار أحد السيناريوهات الجاهزة.',
          type: 'warning',
        });
        return;
      }

      setIsRunning(true);
      try {
        const trace = await multiAgentOrchestratorService.orchestrateQuery({
          prompt: targetPrompt,
          company: {
            id: activeCompany.id,
            name: activeCompany.name,
            code: (activeCompany as any).code,
          },
          persona,
          mode: overrideMode ?? selectedMode,
          activePage: 'multi-agent-orchestrator',
        });
        setLatestTrace(trace);
        refreshCheckpoints();
        addNotification({
          title: 'اكتمل تنسيق الوكلاء المتعددين',
          message: `شارك ${trace.specialistOutputs.length} وكلاء معزولي السياق بنسبة إجماع مرجح ${trace.criticReport.weightedConsensusPct}%.`,
          type: trace.criticReport.verdict === 'BLOCKED_COMPLIANCE' ? 'warning' : 'success',
        });
      } catch (err: any) {
        addNotification({
          title: 'تعثر تنفيذ التنسيق',
          message: err?.message || 'حدث خطأ أثناء تشغيل منظومة الوكلاء المتعددين.',
          type: 'error',
        });
      } finally {
        setIsRunning(false);
      }
    },
    [activeCompany, addNotification, persona, promptInput, refreshCheckpoints, selectedMode]
  );

  // Run an initial live trace automatically when company changes so executive KPIs are immediately populated
  useEffect(() => {
    let cancelled = false;
    void multiAgentOrchestratorService
      .orchestrateQuery({
        prompt: isKasScope
          ? 'نفذ تدقيقاً متقاطعاً للسيولة البنكية والضريبة والرواتب ومنافسات اعتماد لشركة كاس'
          : 'نفذ تدقيقاً متقاطعاً للسيولة البنكية والضريبة والرواتب وعقود مساند',
        company: {
          id: activeCompany.id,
          name: activeCompany.name,
        },
        persona,
        mode: 'hierarchical_debate',
        activePage: 'multi-agent-orchestrator',
      })
      .then((trace) => {
        if (!cancelled) {
          setLatestTrace(trace);
          refreshCheckpoints();
        }
      })
      .catch(() => {
        // ignore initial background warmup failure
      });
    return () => {
      cancelled = true;
    };
  }, [activeCompany.id, activeCompany.name, isKasScope, persona, refreshCheckpoints]);

  const handleSpeakResult = () => {
    if (!latestTrace) return;
    if (isSpeaking) {
      stopAllAudio();
      setIsSpeaking(false);
      return;
    }
    const sessionId = stopAllAudio();
    speakDynamicSpeech(
      latestTrace.spokenSummaryAr,
      persona,
      {
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      },
      sessionId
    );
  };

  const handleClearHistory = () => {
    multiAgentOrchestratorService.clearCheckpoints(activeCompanyId);
    refreshCheckpoints();
    addNotification({
      title: 'تصفية نقاط الحفظ',
      message: `تم مسح سجل نقاط حفظ المنسق المركزي لنطاق (${activeCompany.name}).`,
      type: 'info',
    });
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Top Mobbin Monochrome Header Card */}
      <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414]">
              <Layers className="w-3.5 h-3.5 text-[#141414]" />
              <span>بنية الوكلاء المتعددين وعزل السياق (Multi-Agent Architecture)</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#141414] m-0">
              مركز تنسيق الوكلاء المتعددين والمدقق المعارض — {activeCompany.name}
            </h1>
            <p className="text-xs sm:text-sm text-[#707070] m-0 max-w-3xl">
              {isKasScope
                ? 'منظومة تنسيق مؤسسية معزولة لشركة كاس للتجارة توزع التحليل على 5 وكلاء معزولي السياق (المالية وZATCA، الموارد البشرية WPS، منافسات اعتماد والمستودعات WMS، المشرف، ومدقق النقد المعارض) بمعزل تام عن شركات الاستقدام.'
                : 'منظومة تنسيق مؤسسية توزع التحليل على 6 وكلاء معزولي السياق (المالية وZATCA، الموارد البشرية WPS، الاستقدام ومساند وإنجاز والوكلاء، التأجير المرن وإيواء، المشرف، ومدقق النقد المعارض) مع التمرير المباشر (forward_message) وبروتوكول التسليم المهيكل (Handoff).'}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-semibold text-[#141414]">
              <Sparkles className="w-3.5 h-3.5 text-[#141414]" />
              <span>{getActiveModelLabelForModule(aiGatewayConfig, 'multi_agent')}</span>
            </div>

            {authService.isAdmin(authService.getCurrentUser()) && (
              <button
                type="button"
                onClick={() => setActiveTab('ai-gateway', 'بوابة الذكاء الاصطناعي والوكلاء')}
                className="px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold transition-colors cursor-pointer"
              >
                ربط النماذج والوكلاء (ChatGPT / API)
              </button>
            )}

            {/* Persona Toggle */}
            <div className="inline-flex items-center bg-[#f3f3f3] p-1 rounded-full border border-[#e0e0e0]">
              <button
                type="button"
                onClick={() => setPersona('faris')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  persona === 'faris' ? 'bg-[#141414] text-[#ffffff]' : 'text-[#707070] hover:text-[#141414]'
                }`}
              >
                المستشار فارس
              </button>
              <button
                type="button"
                onClick={() => setPersona('noura')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  persona === 'noura' ? 'bg-[#141414] text-[#ffffff]' : 'text-[#707070] hover:text-[#141414]'
                }`}
              >
                المستشارة نُورة
              </button>
            </div>

            <ExportDropdown
              sectionKey="multi_agent_runs"
              data={checkpoints}
              label="تصدير سجل التنسيق"
            />
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0]">
            <div className="flex items-center justify-between text-xs text-[#707070] mb-1">
              <span>الوكلاء المسجلون بالمنظومة</span>
              <Layers className="w-4 h-4 text-[#141414]" />
            </div>
            <div className="text-xl font-bold font-mono text-[#141414]">{registry.length} وكلاء</div>
            <div className="text-[11px] text-[#707070] mt-0.5">عزل سياق صارم لكل نطاق وشركة</div>
          </div>

          <div className="p-4 rounded-[20px] bg-[#ffffff] border border-[#e0e0e0]">
            <div className="flex items-center justify-between text-xs text-[#707070] mb-1">
              <span>نسبة الإجماع المرجح (Weighted)</span>
              <Scale className="w-4 h-4 text-[#141414]" />
            </div>
            <div className="text-xl font-bold font-mono text-[#141414]">
              {latestTrace ? `${latestTrace.criticReport.weightedConsensusPct}%` : '—'}
            </div>
            <div className="text-[11px] text-[#707070] mt-0.5">
              {latestTrace?.criticReport.verdict === 'APPROVED'
                ? 'معتمد من المدقق المعارض'
                : latestTrace?.criticReport.verdict === 'REVISED_WITH_NOTES'
                ? 'معتمد مع توصيات رقابية'
                : 'بانتظار التشغيل'}
            </div>
          </div>

          <div className="p-4 rounded-[20px] bg-[#ffffff] border border-[#e0e0e0]">
            <div className="flex items-center justify-between text-xs text-[#707070] mb-1">
              <span>التحويلات المهيكلة (Handoffs)</span>
              <ArrowRightLeft className="w-4 h-4 text-[#141414]" />
            </div>
            <div className="text-xl font-bold font-mono text-[#141414]">
              {latestTrace ? `${latestTrace.handoffs.length} / ${latestTrace.maxHopsLimit}` : '0 / 4'}
            </div>
            <div className="text-[11px] text-[#707070] mt-0.5">سقف TTL لمنع الحلقات المفرغة</div>
          </div>

          <div className="p-4 rounded-[20px] bg-[#ffffff] border border-[#e0e0e0]">
            <div className="flex items-center justify-between text-xs text-[#707070] mb-1">
              <span>نقاط الحفظ المقطرة (Checkpoints)</span>
              <Database className="w-4 h-4 text-[#141414]" />
            </div>
            <div className="text-xl font-bold font-mono text-[#141414]">{checkpoints.length}</div>
            <div className="text-[11px] text-[#707070] mt-0.5">محفوظة لكل كيان بدون تضخم السياق</div>
          </div>
        </div>

        {/* Sub-Navigation Pills */}
        <div className="flex items-center gap-2 flex-wrap mt-5 pt-4 border-t border-[#f0f0f0]">
          {[
            { id: 'console' as const, label: 'منصة التنفيذ الحي ومسار النقد المعارض' },
            { id: 'architecture' as const, label: `مصفوفة الوكلاء وحدود عزل السياق (${registry.length} وكلاء)` },
            { id: 'checkpoints' as const, label: `سجل نقاط الحفظ والتدقيق (${checkpoints.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubView(tab.id)}
              className={`px-4 py-2 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                subView === tab.id
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUB-VIEW 1: LIVE EXECUTION CONSOLE */}
      {subView === 'console' && (
        <div className="space-y-6">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#141414] m-0">اختيار نمط التنسيق المعماري</h2>
                <p className="text-xs text-[#707070] m-0 mt-0.5">
                  اختر النمط التلقائي أو حدد بروتوكول التمرير المباشر أو التسليم المهيكل أو النقد المعارض.
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'auto', label: 'تلقائي ذكي (Auto)' },
                    { id: 'direct_passthrough', label: 'تمرير مباشر (forward_message)' },
                    { id: 'supervisor_parallel', label: 'مشرف متوازٍ (Supervisor)' },
                    { id: 'explicit_handoff', label: 'تسليم سياق (Handoff)' },
                    { id: 'hierarchical_debate', label: 'نقد معارض (Debate)' },
                  ] as Array<{ id: MultiAgentPatternMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMode(m.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                      selectedMode === m.id
                        ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                        : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Preset One-Click Institutional Scenarios */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {presetScenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setSelectedMode(sc.mode);
                    setPromptInput(sc.prompt);
                    void handleExecuteOrchestration(sc.prompt, sc.mode);
                  }}
                  className="text-right p-3.5 rounded-[18px] bg-[#f3f3f3] hover:bg-[#f0f0f0] border border-[#e0e0e0] hover:border-[#141414] transition-all cursor-pointer flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#141414]">{sc.title}</span>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#ffffff] text-[#141414] border border-[#e0e0e0]">
                      {sc.badge}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#707070] line-clamp-1">{sc.prompt}</span>
                </button>
              ))}
            </div>

            {/* Prompt Input + Execute */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="اكتب مهمة التحليل المشتركة بين المالية والموارد البشرية والعمليات..."
                className="flex-1 px-4 py-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] focus:border-[#141414] focus:bg-[#ffffff] text-sm text-[#141414] outline-none"
              />
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void handleExecuteOrchestration()}
                className="px-5 py-3 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0 disabled:opacity-60"
              >
                {isRunning ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>جاري التنسيق المتوازي...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    <span>تشغيل منظومة الوكلاء</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Live Execution Trace Output */}
          {latestTrace && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Main Synthesized / Direct-Forwarded Output + Specialist Cards */}
              <div className="lg:col-span-2 space-y-4">
                <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap pb-3 border-b border-[#f0f0f0]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#141414] text-[#ffffff]">
                        {latestTrace.patternLabelAr}
                      </span>
                      {latestTrace.directPassthroughUsed && (
                        <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                          forward_message (دقة أرقام 100%)
                        </span>
                      )}
                      <span className="text-xs font-mono text-[#707070]">
                        {latestTrace.runId} • {latestTrace.totalDurationMs}ms
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={handleSpeakResult}
                      className="px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      {isSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      <span>{isSpeaking ? 'إيقاف القراءة' : 'استماع للإيجاز الصوتي'}</span>
                    </button>
                  </div>

                  <div className="p-4 rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs sm:text-sm text-[#141414] whitespace-pre-wrap leading-relaxed">
                    {latestTrace.finalResponseAr}
                  </div>

                  {latestTrace.aiExecutiveSynthesisAr && (
                    <div className="p-4 rounded-[18px] bg-[#ffffff] border border-[#141414] space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#141414]">
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-[#141414]" />
                          <span>التوصية الاستراتيجية من النموذج/الوكيل المرتبط عبر API</span>
                        </span>
                        {latestTrace.aiModelUsed && (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-mono text-[10.5px]">
                            {latestTrace.aiModelUsed}
                          </span>
                        )}
                      </div>
                      <div className="text-xs sm:text-sm text-[#141414] whitespace-pre-wrap leading-relaxed">
                        {latestTrace.aiExecutiveSynthesisAr}
                      </div>
                    </div>
                  )}

                  {latestTrace.suggestedActionButton && (
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTab(
                            latestTrace.suggestedActionButton!.actionKey,
                            latestTrace.suggestedActionButton!.label
                          )
                        }
                        className="px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{latestTrace.suggestedActionButton.label}</span>
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Individual Context-Isolated Specialist Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {latestTrace.specialistOutputs.map((spec) => (
                    <div
                      key={spec.agentId}
                      className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#141414]">{spec.agentNameAr}</span>
                          <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-mono font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                            ثقة {Math.round(spec.confidence * 100)}% • وزن {spec.expertiseWeight}x
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] text-[#707070]">
                          <Lock className="w-3 h-3 text-[#141414]" />
                          <span>حجم السياق المعزول: {spec.isolatedContextBytes} بايت</span>
                          <span>•</span>
                          <span>{spec.durationMs}ms</span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {spec.metrics.slice(0, 4).map((m) => (
                            <div
                              key={m.key}
                              className="p-2.5 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0]"
                            >
                              <div className="text-[10px] text-[#707070] truncate">{m.labelAr}</div>
                              <div className="text-xs font-bold font-mono text-[#141414] mt-0.5">
                                {typeof m.value === 'number' ? m.value.toLocaleString('en-US') : m.value}{' '}
                                {m.unit || ''}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#f0f0f0] space-y-1.5">
                        <div className="text-[10px] font-bold text-[#707070]">
                          مراجع الأدلة المعزولة (Evidence Refs):
                        </div>
                        <div className="flex items-center gap-1 flex-wrap">
                          {spec.evidenceRefs.map((ref) => (
                            <span
                              key={ref}
                              className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]"
                            >
                              {ref}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Column: Handoff Packets + Debate Critic Verdict */}
              <div className="space-y-4">
                {/* Debate Critic Panel */}
                <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#141414]" />
                      <h3 className="text-sm font-bold text-[#141414] m-0">
                        حكم وكيل التدقيق المعارض (Critic)
                      </h3>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#141414] text-[#ffffff]">
                      {latestTrace.criticReport.verdict === 'APPROVED'
                        ? 'APPROVED'
                        : latestTrace.criticReport.verdict === 'REVISED_WITH_NOTES'
                        ? 'REVISED'
                        : 'BLOCKED'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {latestTrace.criticReport.checksPassed.map((chk, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-start gap-2 text-[11px] text-[#141414]"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#141414] shrink-0 mt-0.5" />
                        <span>{chk}</span>
                      </div>
                    ))}
                  </div>

                  {latestTrace.criticReport.critiqueNotesAr.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-[#f0f0f0]">
                      <div className="text-xs font-bold text-[#141414]">ملاحظات النقد والمخاطر:</div>
                      {latestTrace.criticReport.critiqueNotesAr.map((note, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-[14px] bg-[#f3f3f3] border border-[#141414] flex items-start gap-2 text-[11px] text-[#141414]"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-[#141414] shrink-0 mt-0.5" />
                          <span>{note}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Handoff Packets Inspector */}
                <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <ArrowRightLeft className="w-4 h-4 text-[#141414]" />
                      <h3 className="text-sm font-bold text-[#141414] m-0">
                        حزم تسليم السياق (Handoff Packets)
                      </h3>
                    </div>
                    <span className="text-xs font-mono font-bold text-[#707070]">
                      {latestTrace.handoffs.length} حزم
                    </span>
                  </div>

                  {latestTrace.handoffs.length === 0 ? (
                    <p className="text-xs text-[#707070] m-0">
                      لا توجد تحويلات بينية في هذه الجولة (تم التنفيذ عبر عزل مباشر لتقليل زمن الاستجابة واستهلاك الرموز).
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {latestTrace.handoffs.map((h) => (
                        <div
                          key={h.id}
                          className="p-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between font-mono font-bold text-[#141414]">
                            <span>
                              #{h.hopIndex}: {h.fromAgent} -&gt; {h.toAgent}
                            </span>
                          </div>
                          <p className="text-[#141414] m-0">{h.reasonAr}</p>
                          <div className="p-2 rounded-[10px] bg-[#ffffff] border border-[#e0e0e0] font-mono text-[10px] text-[#707070] overflow-x-auto">
                            {JSON.stringify(h.statePayload)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-VIEW 2: ARCHITECTURE & CONTEXT ISOLATION MATRIX */}
      {subView === 'architecture' && (
        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-[#141414] m-0">
              مصفوفة الوكلاء الـ {registry.length} وحدود عزل السياق (Context Isolation &amp; Token Partitioning)
            </h2>
            <p className="text-xs text-[#707070] m-0 mt-1">
              كل وكيل يعمل بنافذة سياق مستقلة تقتصر على جداوله المصرحة فقط لمنع تلوث السياق (Context Poisoning) وتسرب البيانات الشخصية (PDPL).
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {registry.map((agent) => (
              <div
                key={agent.id}
                className="p-5 rounded-[22px] bg-[#f3f3f3] border border-[#e0e0e0] flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#141414] text-[#ffffff]">
                      {agent.layer === 'strategy_supervisor'
                        ? 'SUPERVISOR'
                        : agent.layer === 'verification_critic'
                        ? 'DEBATE CRITIC'
                        : 'SPECIALIST'}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-[#141414]">
                      وزن التصويت: {agent.expertiseWeight}x
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-[#141414] m-0">{agent.nameAr}</h3>
                  <div className="text-[11px] font-semibold text-[#707070]">{agent.roleTitleAr}</div>
                  <p className="text-xs text-[#141414] leading-relaxed m-0">{agent.descriptionAr}</p>
                </div>

                <div className="pt-3 border-t border-[#e0e0e0] space-y-2 text-[11px]">
                  <div className="flex items-center justify-between text-[#707070]">
                    <span>ميزانية السياق المعزولة:</span>
                    <span className="font-mono font-bold text-[#141414]">
                      ~{agent.tokenBudgetEstimate} رمز
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[#707070]">
                    <span>نطاق الكيانات المسموح:</span>
                    <span className="font-mono font-bold text-[#141414]">
                      {(isKasScope
                        ? agent.allowedCompanies.filter((c) => c === 'KAS')
                        : agent.allowedCompanies.filter((c) => c !== 'KAS')
                      ).join(' / ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap pt-1">
                    {agent.isolatedTables.map((tbl) => (
                      <span
                        key={tbl}
                        className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#ffffff] text-[#141414] border border-[#e0e0e0]"
                      >
                        {tbl}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-VIEW 3: CHECKPOINTS & AUDIT HISTORY */}
      {subView === 'checkpoints' && (
        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#141414] m-0">
                سجل نقاط حفظ المنسق المركزي ({activeCompany.name})
              </h2>
              <p className="text-xs text-[#707070] m-0 mt-0.5">
                تُحفظ ملخصات الجولات المقطرة فقط في مخزن كل شركة لتفادي تشبع ذاكرة المشرف المركزي (Supervisor Bottleneck Mitigation).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={refreshCheckpoints}
                className="px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>تحديث</span>
              </button>
              <button
                type="button"
                onClick={handleClearHistory}
                className="px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>مسح السجل</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#e0e0e0] rounded-[18px]">
            <table className="w-full text-xs text-right">
              <thead className="bg-[#f3f3f3] text-[#707070] border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3 font-bold">معرف الجولة</th>
                  <th className="p-3 font-bold">الكيان</th>
                  <th className="p-3 font-bold">نمط التنسيق</th>
                  <th className="p-3 font-bold">الوكلاء المشاركون</th>
                  <th className="p-3 font-bold text-center">Handoffs</th>
                  <th className="p-3 font-bold text-center">الإجماع المرجح</th>
                  <th className="p-3 font-bold text-center">حكم المدقق</th>
                  <th className="p-3 font-bold">المهمة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f0f0]">
                {checkpoints.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-[#707070]">
                      لا توجد جولات تنسيق محفوظة بعد لهذا الكيان.
                    </td>
                  </tr>
                ) : (
                  checkpoints.map((cp) => (
                    <tr key={cp.runId} className="hover:bg-[#f3f3f3]/60">
                      <td className="p-3 font-mono font-bold text-[#141414]">{cp.runId}</td>
                      <td className="p-3 font-bold text-[#141414]">{cp.companyId}</td>
                      <td className="p-3 text-[#141414]">
                        {PATTERN_LABELS_AR[cp.patternUsed] || cp.patternLabelAr}
                      </td>
                      <td className="p-3 text-[#707070]">{cp.agentsLabelAr}</td>
                      <td className="p-3 text-center font-mono text-[#141414]">{cp.handoffsCount}</td>
                      <td className="p-3 text-center font-mono font-bold text-[#141414]">
                        {cp.consensusPct}%
                      </td>
                      <td className="p-3 text-center">
                        <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                          {cp.verdict}
                        </span>
                      </td>
                      <td className="p-3 text-[#707070] max-w-xs truncate">{cp.promptPreview}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default MultiAgentOrchestratorPage;

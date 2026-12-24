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
  Box,
  FileSpreadsheet,
  FileText,
  Send,
  Copy,
  Plus,
  BookmarkCheck,
} from 'lucide-react';
import { useCompany } from '../contexts/CompanyContext';
import { useAppStore } from '../stores/appStore';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { Virtual3dAgentOfficeCanvas } from '../components/ai/Virtual3dAgentOfficeCanvas';
import { authService } from '../services/authService';
import { exportData } from '../services/exportService';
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
  type SpecialistAgentDescriptor,
  type ExecutiveMemoryRule,
  type ExecutiveMemoryCategory,
  type SecretaryDeliverableKey,
  type SecretaryDeliverableResult,
} from '../services/multiAgentOrchestratorService';
import { speakDynamicSpeech, stopAllAudio } from '../services/audioVoiceService';
import type { AssistantPersona } from '../types';

type OrchestratorSubView =
  | 'virtual_office'
  | 'secretary_memory'
  | 'console'
  | 'architecture'
  | 'checkpoints';

const MEMORY_CATEGORY_LABELS: Record<ExecutiveMemoryCategory, string> = {
  operations: 'العمليات والعقود',
  finance: 'المالية وZATCA',
  clients: 'العملاء والواتساب',
  logistics: 'الحركة واللوجستيات',
  hr: 'الموارد البشرية WPS',
  general: 'توجيه إداري عام',
};

export const MultiAgentOrchestratorPage: React.FC = () => {
  const { activeCompany, activeCompanyId } = useCompany();
  const { setActiveTab, addNotification } = useAppStore();

  const [subView, setSubView] = useState<OrchestratorSubView>('virtual_office');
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

  // MemPalace Persistent Executive Memory State
  const [memories, setMemories] = useState<ExecutiveMemoryRule[]>([]);
  const [newMemoryText, setNewMemoryText] = useState<string>('');
  const [newMemoryCategory, setNewMemoryCategory] = useState<ExecutiveMemoryCategory>('operations');

  // OpenClaw Instant WhatsApp Secretary & Ready Deliverables State
  const [activeDeliverableKey, setActiveDeliverableKey] =
    useState<SecretaryDeliverableKey>('latest_invoices');
  const [deliverableResult, setDeliverableResult] = useState<SecretaryDeliverableResult | null>(
    null
  );
  const [isGeneratingDeliverable, setIsGeneratingDeliverable] = useState<boolean>(false);
  const [whatsappPhone, setWhatsappPhone] = useState<string>('');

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

  // Strict Two-Way KAS Trading Entity Isolation on Agent Roster
  const registry = useMemo(
    () =>
      allRegistry.filter((agent) =>
        isKasScope
          ? agent.id !== 'agent-recruitment-musaned' &&
            agent.id !== 'agent-rental-ewaa' &&
            agent.id !== 'agent-logistics-fleet'
          : agent.id !== 'agent-kas-tenders'
      ),
    [allRegistry, isKasScope]
  );

  const refreshCheckpoints = useCallback(() => {
    setCheckpoints(multiAgentOrchestratorService.getCheckpoints(activeCompanyId));
  }, [activeCompanyId]);

  const refreshMemories = useCallback(() => {
    setMemories(multiAgentOrchestratorService.getExecutiveMemories(activeCompanyId));
  }, [activeCompanyId]);

  useEffect(() => {
    refreshCheckpoints();
    refreshMemories();
  }, [refreshCheckpoints, refreshMemories]);

  const activeMemoriesCount = useMemo(
    () => memories.filter((m) => m.active).length,
    [memories]
  );

  const secretaryDeliverableCards = useMemo(() => {
    if (isKasScope) {
      return [
        {
          key: 'latest_invoices' as SecretaryDeliverableKey,
          titleAr: 'آخر الفواتير الضريبية ZATCA (كاس)',
          subtitleAr: 'تجهيز كشف الفواتير الضريبية وآخر فاتورة جاهزة لملف Excel أو PDF أو واتساب',
        },
        {
          key: 'kas_tenders_boq' as SecretaryDeliverableKey,
          titleAr: 'سجل منافسات اعتماد وجداول الكميات',
          subtitleAr: 'ملف جاهز بجميع منافسات منصة اعتماد وقيم العطاءات لشركة كاس للتجارة',
        },
        {
          key: 'wps_payroll_sheet' as SecretaryDeliverableKey,
          titleAr: 'كشف مسير الرواتب وحماية الأجور WPS',
          subtitleAr: 'ملخص الكادر والأجور والبدلات جاهز للتصدير الفوري بصيغة Excel وPDF',
        },
        {
          key: 'marketing_roas_report' as SecretaryDeliverableKey,
          titleAr: 'تقرير الحملات التسويقية وباحث السوق',
          subtitleAr: 'أداء الإنفاق الإعلاني والعوائد المنسوبة ومضاعف ROAS',
        },
      ];
    }

    return [
      {
        key: 'active_contracts_2060' as SecretaryDeliverableKey,
        titleAr: 'تقرير العقود السارية حسب الشركات والمدد',
        subtitleAr: 'إحصاءات العقود السارية (أقل من 60 / أكثر من 60 / أكثر من 90 يوماً / تأكيد الوصول)',
      },
      {
        key: 'latest_invoices' as SecretaryDeliverableKey,
        titleAr: 'آخر الفواتير الضريبية ZATCA المرحلة 2',
        subtitleAr: 'استخراج آخر فاتورة وسجل المبيعات الضريبية جاهزاً لملف Excel وPDF وواتساب',
      },
      {
        key: 'arrival_flights_today' as SecretaryDeliverableKey,
        titleAr: 'جدول مواعيد رحلات الوصول والحركة',
        subtitleAr: 'مصفوفة رحلات القدوم بالمطارات وتوزيع العمالة والمندوبين جاهزة للإرسال',
      },
      {
        key: 'wps_payroll_sheet' as SecretaryDeliverableKey,
        titleAr: 'مسير الرواتب وحماية الأجور WPS',
        subtitleAr: 'ملخص مسير الرواتب الشهري واستقطاعات التأمينات جاهز للتصدير الرسمي',
      },
      {
        key: 'marketing_roas_report' as SecretaryDeliverableKey,
        titleAr: 'تقرير التسويق وباحث السوق (ROAS & CAC)',
        subtitleAr: 'تحليل الحملات الممولة وتكلفة الاستحواذ والعائد الإعلاني',
      },
    ];
  }, [isKasScope]);

  const handleGenerateDeliverable = useCallback(
    async (targetKey: SecretaryDeliverableKey) => {
      setActiveDeliverableKey(targetKey);
      setIsGeneratingDeliverable(true);
      try {
        const res = await multiAgentOrchestratorService.executeSecretaryQuickDeliverable(
          targetKey,
          {
            id: activeCompany.id,
            name: activeCompany.name,
            code: (activeCompany as any).code,
          }
        );
        setDeliverableResult(res);
      } catch (err: any) {
        addNotification({
          title: 'تعذر تجهيز ملف السكرتير',
          message: err?.message || 'حدث خطأ أثناء تجميع بيانات التقرير الفوري.',
          type: 'error',
        });
      } finally {
        setIsGeneratingDeliverable(false);
      }
    },
    [activeCompany, addNotification]
  );

  // Warm up default deliverable whenever company changes
  useEffect(() => {
    const defaultKey: SecretaryDeliverableKey = isKasScope
      ? 'latest_invoices'
      : 'active_contracts_2060';
    void handleGenerateDeliverable(defaultKey);
  }, [handleGenerateDeliverable, isKasScope]);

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
          id: 'handoff-mkt-fin-kas',
          badge: 'Market & Finance',
          mode: 'explicit_handoff' as MultiAgentPatternMode,
          title: 'تسليم وكيل التسويق وباحث السوق -> وكيل المالية',
          prompt: 'حلل أثر ميزانية الحملات الإعلانية وباحث السوق ROAS على السيولة البنكية لشركة كاس',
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
        id: 'direct-logistics-fleet',
        badge: 'Logistics & Fleet',
        mode: 'direct_passthrough' as MultiAgentPatternMode,
        title: 'وكيل الحركة واللوجستيات والأسطول (جدول الوصول • السائقين • أنسام وأميال)',
        prompt:
          'استعرض جدول مواعيد الوصول وحركة السائقين والنقل بين المدن أنسام وأميال وصيانة المركبات بالأسطول',
      },
      {
        id: 'handoff-rec-fin',
        badge: 'Explicit Handoff',
        mode: 'explicit_handoff' as MultiAgentPatternMode,
        title: 'تسليم الاستقدام والحركة والرواتب -> وكيل المالية',
        prompt:
          'افحص تغطية أمانات مساند 90 يوم ومستحقات الوكلاء وصيانة المركبات ومسير الرواتب WPS في السيولة البنكية',
      },
      {
        id: 'debate-group',
        badge: 'Adversarial Debate',
        mode: 'hierarchical_debate' as MultiAgentPatternMode,
        title: 'تدقيق متقاطع شامل (المالية • مساند • الحركة • التأجير وإيواء • التسويق • WPS)',
        prompt:
          'نفذ تدقيقاً متقاطعاً شاملاً للتوازن المحاسبي والضريبة والرواتب وعقود مساند وجدول مواعيد الوصول والتأجير والتسويق مع نقد المخاطر',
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
          title: 'اكتمل تنسيق غرفة القيادة',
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

  const handleDispatchFrom3dOffice = useCallback(
    (agent: SpecialistAgentDescriptor, customPrompt: string) => {
      const modeForDesk: MultiAgentPatternMode =
        agent.id === 'supervisor-orchestrator' || agent.id === 'agent-compliance-critic'
          ? 'hierarchical_debate'
          : 'auto';
      setPromptInput(customPrompt);
      setSelectedMode(modeForDesk);
      void handleExecuteOrchestration(customPrompt, modeForDesk);
    },
    [handleExecuteOrchestration]
  );

  // Run an initial live trace automatically when company changes so 3D desks and KPIs are populated
  useEffect(() => {
    let cancelled = false;
    void multiAgentOrchestratorService
      .orchestrateQuery({
        prompt: isKasScope
          ? 'نفذ تدقيقاً متقاطعاً للسيولة البنكية والضريبة والرواتب والتسويق ومنافسات اعتماد لشركة كاس'
          : 'نفذ تدقيقاً متقاطعاً للسيولة البنكية والضريبة والرواتب وعقود مساند وجدول مواعيد الوصول والتأجير',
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
        // ignore warmup error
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

  const handleAddMemoryRule = () => {
    const clean = newMemoryText.trim();
    if (!clean) {
      addNotification({
        title: 'تنبيه الذاكرة الدائمة',
        message: 'يرجى كتابة التوجيه أو القاعدة الإدارية قبل الحفظ.',
        type: 'warning',
      });
      return;
    }
    const currentUser = authService.getCurrentUser();
    const author = currentUser?.full_name || 'المدير التنفيذي';
    const updated = multiAgentOrchestratorService.addExecutiveMemory(
      activeCompanyId,
      clean,
      newMemoryCategory,
      author
    );
    setMemories(updated);
    setNewMemoryText('');
    addNotification({
      title: 'تم الحفظ في الذاكرة الدائمة (MemPalace)',
      message: 'سيتم تطبيق توجيهك حرفياً في جميع جولات الوكلاء وتقارير السكرتير الفوري.',
      type: 'success',
    });
  };

  const handleToggleMemoryRule = (ruleId: string) => {
    setMemories(multiAgentOrchestratorService.toggleExecutiveMemory(activeCompanyId, ruleId));
  };

  const handleDeleteMemoryRule = (ruleId: string) => {
    setMemories(multiAgentOrchestratorService.deleteExecutiveMemory(activeCompanyId, ruleId));
    addNotification({
      title: 'تحديث الذاكرة الدائمة',
      message: 'تم حذف التوجيه المحدد من خزنة الذاكرة.',
      type: 'info',
    });
  };

  const handleDownloadDeliverable = (fmt: 'excel' | 'pdf') => {
    if (!deliverableResult) return;
    void exportData(
      deliverableResult.sectionKey,
      deliverableResult.rows,
      fmt,
      deliverableResult.titleAr
    );
    addNotification({
      title: fmt === 'excel' ? 'تم إصدار ملف Excel جاهز' : 'تم إصدار تقرير PDF رسمي',
      message: `تم تصدير (${deliverableResult.titleAr}) بنجاح.`,
      type: 'success',
    });
  };

  const handleSendWhatsappDeliverable = () => {
    if (!deliverableResult) return;
    const digits = whatsappPhone.replace(/[^\d]/g, '');
    const normalizedPhone = digits.startsWith('05')
      ? `966${digits.slice(1)}`
      : digits;
    const encoded = encodeURIComponent(deliverableResult.whatsappMessageAr);
    const url = normalizedPhone
      ? `https://wa.me/${normalizedPhone}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCopyWhatsappDeliverable = async () => {
    if (!deliverableResult) return;
    try {
      await navigator.clipboard.writeText(deliverableResult.whatsappMessageAr);
      addNotification({
        title: 'تم نسخ ملخص الواتساب',
        message: 'تم نسخ التقرير المختصر إلى الحافظة وجاهز للصق الفوري.',
        type: 'success',
      });
    } catch {
      addNotification({
        title: 'تعذر النسخ التلقائي',
        message: 'يمكنك تحديد النص ونسخه يدوياً.',
        type: 'warning',
      });
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Top Mobbin Monochrome Header Card */}
      <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414]">
              <Layers className="w-3.5 h-3.5 text-[#141414]" />
              <span>غرفة القيادة والمكتب التفاعلي ثلاثي الأبعاد للوكلاء الذكيين</span>
              <span className="px-2 py-0.5 rounded-full bg-[#0066ff] text-[#ffffff] font-mono text-[10px]">
                3D LIVE
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#141414] m-0">
              فريق الوكلاء الذكيين وغرفة قيادة المدير — {activeCompany.name}.
            </h1>
            <p className="text-xs sm:text-sm text-[#707070] m-0 max-w-3xl">
              {isKasScope
                ? 'مكتب افتراضي تفاعلي ثلاثي الأبعاد معزول لشركة كاس للتجارة (7 وكلاء: القيادة، المالية وZATCA، الموارد البشرية WPS، التسويق وباحث السوق، السكرتير الفوري عبر واتساب، منافسات اعتماد WMS، والمدقق المعارض) مع خزنة الذاكرة الدائمة (MemPalace).'
                : 'مكتب افتراضي تفاعلي ثلاثي الأبعاد يربط 9 وكلاء معزولي السياق (أنت المدير، المحاسب وZATCA، الموارد البشرية WPS، الاستقدام ومساند، الحركة واللوجستيات والأسطول، التأجير وإيواء، التسويق وباحث السوق، السكرتير الفوري عبر واتساب، والمدقق المعارض) مع خزنة الذاكرة الدائمة (MemPalace).'}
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
                  persona === 'faris'
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'text-[#707070] hover:text-[#141414]'
                }`}
              >
                المستشار فارس
              </button>
              <button
                type="button"
                onClick={() => setPersona('noura')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  persona === 'noura'
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'text-[#707070] hover:text-[#141414]'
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
              <span>مكاتب الوكلاء النشطة بالنطاق</span>
              <Layers className="w-4 h-4 text-[#141414]" />
            </div>
            <div className="text-xl font-bold font-mono text-[#141414]">{registry.length} وكلاء</div>
            <div className="text-[11px] text-[#707070] mt-0.5">عزل سياق صارم لكل قسم وشركة</div>
          </div>

          <div className="p-4 rounded-[20px] bg-[#ffffff] border border-[#e0e0e0]">
            <div className="flex items-center justify-between text-xs text-[#707070] mb-1">
              <span>نسبة الإجماع المرجح (Critic)</span>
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
              <span>الذاكرة الدائمة (MemPalace)</span>
              <BookmarkCheck className="w-4 h-4 text-[#141414]" />
            </div>
            <div className="text-xl font-bold font-mono text-[#141414]">
              {activeMemoriesCount} قواعد
            </div>
            <div className="text-[11px] text-[#707070] mt-0.5">توجيهات محفوظة بالحرف للمدير</div>
          </div>

          <div className="p-4 rounded-[20px] bg-[#ffffff] border border-[#e0e0e0]">
            <div className="flex items-center justify-between text-xs text-[#707070] mb-1">
              <span>التحويلات ونقاط الحفظ</span>
              <ArrowRightLeft className="w-4 h-4 text-[#141414]" />
            </div>
            <div className="text-xl font-bold font-mono text-[#141414]">
              {latestTrace ? `${latestTrace.handoffs.length} Hops` : '0 Hops'} • {checkpoints.length}
            </div>
            <div className="text-[11px] text-[#707070] mt-0.5">ربط مهيكل بين الأقسام بدون تضخم</div>
          </div>
        </div>

        {/* Sub-Navigation Pills */}
        <div className="flex items-center gap-2 flex-wrap mt-5 pt-4 border-t border-[#f0f0f0]">
          {[
            {
              id: 'virtual_office' as const,
              label: 'المكتب التفاعلي ثلاثي الأبعاد (3D AI Office)',
              icon: Box,
            },
            {
              id: 'secretary_memory' as const,
              label: `السكرتير الفوري والذاكرة الدائمة (${activeMemoriesCount} قواعد)`,
              icon: Send,
            },
            {
              id: 'console' as const,
              label: 'منصة التنفيذ الحي والنقد المعارض',
              icon: Play,
            },
            {
              id: 'architecture' as const,
              label: `مصفوفة عزل السياق (${registry.length} وكلاء)`,
              icon: Lock,
            },
            {
              id: 'checkpoints' as const,
              label: `سجل التدقيق (${checkpoints.length})`,
              icon: Database,
            },
          ].map((tab) => {
            const IconComp = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id)}
                className={`px-4 py-2 rounded-full text-xs font-bold transition-all cursor-pointer border inline-flex items-center gap-1.5 ${
                  subView === tab.id
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
                }`}
              >
                <IconComp className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SUB-VIEW 0: 3D INTERACTIVE VIRTUAL AI OFFICE */}
      {subView === 'virtual_office' && (
        <div className="space-y-5">
          <Virtual3dAgentOfficeCanvas
            companyName={activeCompany.name}
            isKasScope={isKasScope}
            registry={registry}
            latestTrace={latestTrace}
            isRunning={isRunning}
            activeMemoriesCount={activeMemoriesCount}
            onDispatchPromptToAgent={handleDispatchFrom3dOffice}
            onNavigateTab={(tabKey, label) => setActiveTab(tabKey, label)}
            onOpenMemoryVault={() => setSubView('secretary_memory')}
            onOpenSecretaryDeliverables={() => setSubView('secretary_memory')}
          />

          {/* Central Manager Broadcast Bar + Latest Synthesized Briefing */}
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-[#141414] m-0">
                  توجيه مركزي من مكتب المدير لجميع الوكلاء المرتبطين
                </h3>
                <p className="text-xs text-[#707070] m-0 mt-0.5">
                  أصدر أمراً مشتركاً ليتم توزيعه آلياً على مكاتب الأقسام المختصة ومراجعته من المدقق المعارض قبل اعتماده لك.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubView('secretary_memory')}
                  className="px-3.5 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>إصدار ملفات Excel / PDF عبر السكرتير</span>
                </button>
                {latestTrace && (
                  <button
                    type="button"
                    onClick={handleSpeakResult}
                    className="px-3.5 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {isSpeaking ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                    <span>{isSpeaking ? 'إيقاف الصوت' : 'قراءة الإيجاز صوتياً'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="مثال: راجع تغطية السيولة البنكية لمسير الرواتب وعقود مساند وجدول الوصول اليوم..."
                className="flex-1 px-4 py-3 rounded-[16px] bg-[#f0f0f0] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-sm text-[#141414] outline-none"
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
                    <span>جاري التنسيق بين المكاتب...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    <span>تعميم وتنفيذ الأمر</span>
                  </>
                )}
              </button>
            </div>

            {latestTrace && (
              <div className="p-4 rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-[#141414] text-[#ffffff]">
                      {latestTrace.patternLabelAr}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[#ffffff] text-[#141414] border border-[#e0e0e0]">
                      إجماع {latestTrace.criticReport.weightedConsensusPct}% •{' '}
                      {latestTrace.specialistOutputs.length} مكاتب مشاركة
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubView('console')}
                    className="text-xs font-bold text-[#141414] hover:underline cursor-pointer"
                  >
                    عرض تفاصيل Handoffs والنقد المعارض الكامل
                  </button>
                </div>
                <div className="text-xs sm:text-sm text-[#141414] whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                  {latestTrace.finalResponseAr}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-VIEW 1: WHATSAPP INSTANT SECRETARY & MEMPALACE PERSISTENT VAULT */}
      {subView === 'secretary_memory' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left/Main (7 cols): Instant WhatsApp Secretary & Ready Excel/PDF Deliverables */}
          <div className="lg:col-span-7 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-5">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold text-[#141414]">
                <Send className="w-3.5 h-3.5" />
                <span>السكرتير الفوري وإصدار الملفات الجاهزة (WhatsApp &amp; Ready Reports)</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-[#141414] m-0">
                اطلب تقريرك بضغطة زر: ملفات Excel وPDF جاهزة ورسائل واتساب فورية.
              </h2>
              <p className="text-xs text-[#707070] m-0">
                يقرأ السكرتير الفوري البيانات الحية لنطاق ({activeCompany.name}) ويجهز لك الملف الرسمي المعتمد مع ملخص تنفيذي جاهز للإرسال عبر واتساب.
              </p>
            </div>

            {/* Deliverable Selection Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {secretaryDeliverableCards.map((card) => {
                const selected = activeDeliverableKey === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => void handleGenerateDeliverable(card.key)}
                    className={`text-right p-4 rounded-[18px] border transition-all cursor-pointer flex flex-col gap-1 ${
                      selected
                        ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                        : 'bg-[#f3f3f3] hover:bg-[#f0f0f0] text-[#141414] border-[#e0e0e0]'
                    }`}
                  >
                    <span className="text-xs font-bold">{card.titleAr}</span>
                    <span
                      className={`text-[11px] leading-relaxed ${
                        selected ? 'text-[#e0e0e0]' : 'text-[#707070]'
                      }`}
                    >
                      {card.subtitleAr}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Deliverable Output & 1-Click Actions */}
            {deliverableResult && (
              <div className="p-5 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[#141414] m-0">
                    {deliverableResult.titleAr}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-mono font-bold bg-[#ffffff] text-[#141414] border border-[#e0e0e0]">
                    {isGeneratingDeliverable
                      ? 'جاري التحديث...'
                      : `${deliverableResult.rows.length} سجل جاهز للتصدير`}
                  </span>
                </div>

                {/* 4 KPI Tiles */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {deliverableResult.kpis.map((kpi, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0]"
                    >
                      <div className="text-[10px] text-[#707070] truncate">{kpi.labelAr}</div>
                      <div className="text-xs font-bold font-mono text-[#141414] mt-0.5">
                        {kpi.value}
                      </div>
                    </div>
                  ))}
                </div>

                {/* WhatsApp Preview Box */}
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-[#707070]">
                    نص الإيجاز الفوري الجاهز للإرسال عبر واتساب:
                  </label>
                  <div className="p-3.5 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] text-xs text-[#141414] whitespace-pre-wrap leading-relaxed font-mono">
                    {deliverableResult.whatsappMessageAr}
                  </div>
                </div>

                {/* Optional Phone Input + Action Pills */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="tel"
                    dir="ltr"
                    value={whatsappPhone}
                    onChange={(e) => setWhatsappPhone(e.target.value)}
                    placeholder="9665XXXXXXXX (اختياري للإرسال المباشر)"
                    className="sm:w-64 px-3.5 py-2.5 rounded-[16px] bg-[#ffffff] border border-[#e0e0e0] focus:border-[#141414] text-xs font-mono text-[#141414] outline-none"
                  />
                  <div className="flex items-center gap-2 flex-wrap flex-1">
                    <button
                      type="button"
                      onClick={() => handleDownloadDeliverable('excel')}
                      className="px-4 py-2.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>تنزيل ملف Excel (.xlsx)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadDeliverable('pdf')}
                      className="px-4 py-2.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>تنزيل تقرير PDF (.pdf)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSendWhatsappDeliverable}
                      className="px-4 py-2.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] text-[#141414] border border-[#141414] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>إرسال عبر واتساب</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyWhatsappDeliverable()}
                      className="px-3.5 py-2.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>نسخ</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right (5 cols): Persistent Executive Memory Vault (MemPalace) */}
          <div className="lg:col-span-5 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold text-[#141414]">
                <Database className="w-3.5 h-3.5" />
                <span>خزنة الذاكرة المؤسسية الدائمة (MemPalace)</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-[#141414] m-0">
                ذاكرة تحفظ توجيهاتك وتفضيلاتك بالحرف.
              </h2>
              <p className="text-xs text-[#707070] m-0">
                كل قاعدة تضيفها هنا تُحفظ محلياً لنطاق ({activeCompany.name}) ويلتزم بها جميع الوكلاء في كل تحليل دون الحاجة لإعادة شرحها.
              </p>
            </div>

            {/* Add New Persistent Directive */}
            <div className="p-4 rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
              <textarea
                rows={2}
                value={newMemoryText}
                onChange={(e) => setNewMemoryText(e.target.value)}
                placeholder="مثال: التوصيل والتسليم بعد العصر فقط، والعميل يفضل إشعارات واتساب المختصرة..."
                className="w-full px-3.5 py-2.5 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] focus:border-[#141414] text-xs text-[#141414] outline-none resize-none"
              />
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <select
                  value={newMemoryCategory}
                  onChange={(e) =>
                    setNewMemoryCategory(e.target.value as ExecutiveMemoryCategory)
                  }
                  className="px-3 py-2 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-bold text-[#141414] outline-none cursor-pointer"
                >
                  {(Object.keys(MEMORY_CATEGORY_LABELS) as ExecutiveMemoryCategory[]).map(
                    (cat) => (
                      <option key={cat} value={cat}>
                        {MEMORY_CATEGORY_LABELS[cat]}
                      </option>
                    )
                  )}
                </select>
                <button
                  type="button"
                  onClick={handleAddMemoryRule}
                  className="px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>حفظ في الذاكرة الدائمة</span>
                </button>
              </div>
            </div>

            {/* Saved Directives List */}
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-0.5">
              {memories.length === 0 ? (
                <div className="p-5 text-center text-xs text-[#707070] rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0]">
                  لا توجد قواعد محفوظة حالياً؛ أضف أول توجيه دائم للمدير أعلاه.
                </div>
              ) : (
                memories.map((rule) => (
                  <div
                    key={rule.id}
                    className={`p-3.5 rounded-[16px] border transition-all space-y-2 ${
                      rule.active
                        ? 'bg-[#ffffff] border-[#141414]'
                        : 'bg-[#f3f3f3] border-[#e0e0e0] opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                        {MEMORY_CATEGORY_LABELS[rule.category] || 'توجيه إداري'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleMemoryRule(rule.id)}
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer border ${
                            rule.active
                              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                              : 'bg-[#ffffff] text-[#707070] border-[#e0e0e0]'
                          }`}
                        >
                          {rule.active ? '[مفعّل]' : '[موقوف]'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMemoryRule(rule.id)}
                          className="p-1 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#f3f3f3] cursor-pointer"
                          title="حذف القاعدة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-[#141414] leading-relaxed m-0 font-medium">
                      {rule.ruleText}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 2: LIVE EXECUTION CONSOLE */}
      {subView === 'console' && (
        <div className="space-y-6">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#141414] m-0">
                  اختيار نمط التنسيق المعماري
                </h2>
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
                      {latestTrace.appliedMemories && latestTrace.appliedMemories.length > 0 && (
                        <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                          MemPalace ({latestTrace.appliedMemories.length} قواعد مطبقة)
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
                      {isSpeaking ? (
                        <VolumeX className="w-3.5 h-3.5" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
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
                          <span className="text-xs font-bold text-[#141414]">
                            {spec.agentNameAr}
                          </span>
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
                              <div className="text-[10px] text-[#707070] truncate">
                                {m.labelAr}
                              </div>
                              <div className="text-xs font-bold font-mono text-[#141414] mt-0.5">
                                {typeof m.value === 'number'
                                  ? m.value.toLocaleString('en-US')
                                  : m.value}{' '}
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
                      <div className="text-xs font-bold text-[#141414]">
                        ملاحظات النقد والمخاطر:
                      </div>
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

      {/* SUB-VIEW 3: ARCHITECTURE & CONTEXT ISOLATION MATRIX */}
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

      {/* SUB-VIEW 4: CHECKPOINTS & AUDIT HISTORY */}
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
                      <td className="p-3 text-center font-mono text-[#141414]">
                        {cp.handoffsCount}
                      </td>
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

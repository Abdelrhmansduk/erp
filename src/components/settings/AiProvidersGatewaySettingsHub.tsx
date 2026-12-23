import React, { useState, useEffect, useCallback } from 'react';
import {
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Lock,
  Play,
  Save,
  RefreshCw,
  Layers,
  ShieldCheck,
  Trash2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAppStore } from '../../stores/appStore';
import {
  fetchAiGatewayPublicConfig,
  saveAiGatewayConfig,
  testAiGatewayProvider,
  getProviderShortLabel,
  type AiProviderId,
  type AiModuleId,
  type UnifiedAiGatewayConfig,
  type AiProviderCatalogEntry,
  type AiModuleCatalogEntry,
  type AiProviderSecretStatus,
  type AiConnectionTestResult,
} from '../../services/aiGatewayClientService';

const DEFAULT_FALLBACK_CONFIG: UnifiedAiGatewayConfig = {
  version: 1,
  enabled: true,
  activeProvider: 'cloudflare_ai',
  activeVisionProvider: 'inherit',
  fallbackToCloudflareAi: true,
  pdplMaskPiiInChat: true,
  temperature: 0.3,
  maxOutputTokens: 1100,
  globalSystemAddendumAr: '',
  providers: {
    openai: {
      chatModel: 'gpt-4o',
      visionModel: 'gpt-4o',
      assistantId: '',
      baseUrl: 'https://api.openai.com/v1',
      organizationId: '',
    },
    anthropic: {
      chatModel: 'claude-sonnet-4-20250514',
      visionModel: 'claude-sonnet-4-20250514',
      baseUrl: 'https://api.anthropic.com',
    },
    gemini: {
      chatModel: 'gemini-2.5-flash',
      visionModel: 'gemini-2.5-flash',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    },
    azure_openai: {
      endpointUrl: '',
      deploymentName: 'gpt-4o',
      visionDeploymentName: 'gpt-4o',
      apiVersion: '2024-10-21',
    },
    openai_compatible: {
      baseUrl: 'https://api.deepseek.com/v1',
      chatModel: 'deepseek-chat',
      visionModel: 'gpt-4o-mini',
      customHeaderName: '',
    },
    custom_agent: {
      endpointUrl: '',
      agentNameAr: 'وكيل خارجي مخصص',
      protocol: 'flexible_json',
      authHeaderName: 'Authorization',
      authScheme: 'Bearer',
      timeoutMs: 22000,
    },
    cloudflare_ai: {
      chatModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      visionModel: '@cf/meta/llama-4-scout-17b-16e-instruct',
    },
    ollama_local: {
      baseUrl: 'http://127.0.0.1:11434',
      chatModel: 'qwen2.5:7b',
    },
  },
  moduleBindings: {
    copilot: 'inherit',
    multi_agent: 'inherit',
    document_ocr: 'inherit',
    office_vision: 'inherit',
    marketing_crm: 'inherit',
    hr_assistant: 'inherit',
    voice_agent: 'inherit',
  },
  updatedAt: null,
  updatedBy: null,
};

const DEFAULT_CATALOG: AiProviderCatalogEntry[] = [
  {
    id: 'openai',
    nameAr: 'OpenAI (ChatGPT & Assistants)',
    nameEn: 'OpenAI ChatGPT',
    supportsChat: true,
    supportsVision: true,
    supportsAssistants: true,
    requiresApiKey: true,
    defaultChatModel: 'gpt-4o',
    defaultVisionModel: 'gpt-4o',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o3-mini'],
  },
  {
    id: 'anthropic',
    nameAr: 'Anthropic (Claude 4 / 3.7)',
    nameEn: 'Anthropic Claude',
    supportsChat: true,
    supportsVision: true,
    supportsAssistants: false,
    requiresApiKey: true,
    defaultChatModel: 'claude-sonnet-4-20250514',
    defaultVisionModel: 'claude-sonnet-4-20250514',
    models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
  },
  {
    id: 'gemini',
    nameAr: 'Google Gemini (2.5 Pro / Flash)',
    nameEn: 'Google Gemini',
    supportsChat: true,
    supportsVision: true,
    supportsAssistants: false,
    requiresApiKey: true,
    defaultChatModel: 'gemini-2.5-flash',
    defaultVisionModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  },
  {
    id: 'azure_openai',
    nameAr: 'Azure OpenAI Service (المؤسسي)',
    nameEn: 'Azure OpenAI',
    supportsChat: true,
    supportsVision: true,
    supportsAssistants: false,
    requiresApiKey: true,
    defaultChatModel: 'gpt-4o',
    defaultVisionModel: 'gpt-4o',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1'],
  },
  {
    id: 'openai_compatible',
    nameAr: 'مزود متوافق مع OpenAI (DeepSeek / OpenRouter / Groq / vLLM)',
    nameEn: 'OpenAI-Compatible API',
    supportsChat: true,
    supportsVision: true,
    supportsAssistants: false,
    requiresApiKey: true,
    defaultChatModel: 'deepseek-chat',
    defaultVisionModel: 'gpt-4o-mini',
    models: ['deepseek-chat', 'deepseek-reasoner', 'openai/gpt-4o', 'meta-llama/llama-3.3-70b-instruct'],
  },
  {
    id: 'custom_agent',
    nameAr: 'وكيل ذكاء اصطناعي خارجي (External Agent / n8n / Dify / CrewAI / Webhook)',
    nameEn: 'External AI Agent Webhook',
    supportsChat: true,
    supportsVision: true,
    supportsAssistants: true,
    requiresApiKey: false,
    defaultChatModel: 'external-agent-v1',
    defaultVisionModel: 'external-agent-vision',
    models: ['external-agent-v1'],
  },
  {
    id: 'cloudflare_ai',
    nameAr: 'Cloudflare Workers AI (مدمج مجاناً على الحافة)',
    nameEn: 'Cloudflare Workers AI',
    supportsChat: true,
    supportsVision: true,
    supportsAssistants: false,
    requiresApiKey: false,
    defaultChatModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    defaultVisionModel: '@cf/meta/llama-4-scout-17b-16e-instruct',
    models: ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-4-scout-17b-16e-instruct'],
  },
  {
    id: 'ollama_local',
    nameAr: 'Ollama المحلي (تشغيل داخلي بدون إنترنت)',
    nameEn: 'Local Ollama',
    supportsChat: true,
    supportsVision: false,
    supportsAssistants: false,
    requiresApiKey: false,
    defaultChatModel: 'qwen2.5:7b',
    defaultVisionModel: 'llava:latest',
    models: ['qwen2.5:7b', 'llama3.1:8b', 'gemma2:9b'],
  },
];

const DEFAULT_MODULES: AiModuleCatalogEntry[] = [
  { id: 'copilot', nameAr: 'المساعد التنفيذي الصوتي والمحادثي (فارس ونورة وأدوات التنفيذ)' },
  { id: 'multi_agent', nameAr: 'مركز تنسيق الوكلاء المتعددين والتدقيق المتقاطع (7 وكلاء)' },
  { id: 'document_ocr', nameAr: 'استخلاص الفواتير، الجوازات، السير الذاتية، عقود مساند، وجداول المقابلات' },
  { id: 'office_vision', nameAr: 'التحقق بالكاميرا من بيئة المكتب في الحضور والانصراف' },
  { id: 'marketing_crm', nameAr: 'استوديو التسويق الذكي، حملات الإعلانات، وسيناريوهات المبيعات' },
  { id: 'hr_assistant', nameAr: 'استوديو خطابات الموارد البشرية ومكتب المساعدة والتعاميم' },
  { id: 'voice_agent', nameAr: 'وكيل الاستقدام الهاتفي والرد الآلي عبر واتساب' },
];

export const AiProvidersGatewaySettingsHub: React.FC = () => {
  const { addNotification } = useAppStore();

  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [testing, setTesting] = useState<boolean>(false);
  const [config, setConfig] = useState<UnifiedAiGatewayConfig>(DEFAULT_FALLBACK_CONFIG);
  const [catalog, setCatalog] = useState<AiProviderCatalogEntry[]>(DEFAULT_CATALOG);
  const [modulesCatalog, setModulesCatalog] = useState<AiModuleCatalogEntry[]>(DEFAULT_MODULES);
  const [secretStatus, setSecretStatus] = useState<Record<string, AiProviderSecretStatus>>({});

  // Selected tab for editing provider credentials/settings
  const [editingProvider, setEditingProvider] = useState<AiProviderId>('openai');
  const [draftSecrets, setDraftSecrets] = useState<Partial<Record<AiProviderId, string | null>>>({});
  const [showKeyInput, setShowKeyInput] = useState<boolean>(false);
  const [testPrompt, setTestPrompt] = useState<string>(
    'أكد جاهزية اتصال API مع منظومة مجموعة خالد السليم القابضة في جملة عربية مختصرة.'
  );
  const [testResult, setTestResult] = useState<AiConnectionTestResult | null>(null);

  const loadConfig = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const res = await fetchAiGatewayPublicConfig(force);
      if (res?.ok && res.config) {
        setConfig(res.config);
        if (Array.isArray(res.catalog) && res.catalog.length > 0) setCatalog(res.catalog);
        if (Array.isArray(res.modulesCatalog) && res.modulesCatalog.length > 0) {
          setModulesCatalog(res.modulesCatalog);
        }
        setSecretStatus(res.secretStatus || {});
        setEditingProvider(
          res.config.activeProvider === 'cloudflare_ai' ? 'openai' : res.config.activeProvider
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig(true);
  }, [loadConfig]);

  const handleSelectActiveProvider = (providerId: AiProviderId) => {
    setConfig((prev) => ({ ...prev, activeProvider: providerId }));
    setEditingProvider(providerId);
    setTestResult(null);
  };

  const handleProviderFieldChange = (providerId: AiProviderId, field: string, value: unknown) => {
    setConfig((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [providerId]: {
          ...(prev.providers as any)[providerId],
          [field]: value,
        },
      },
    }));
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const updated = await saveAiGatewayConfig(config, draftSecrets);
      setConfig(updated.config);
      setSecretStatus(updated.secretStatus || {});
      setDraftSecrets({});
      addNotification({
        title: 'تم حفظ وتعميم بوابة الذكاء الاصطناعي',
        message: `تم تشفير المفاتيح (AES-256-GCM) وتفعيل (${getProviderShortLabel(updated.config.activeProvider, updated.config)}) عبر كافة وحدات المنظومة.`,
        type: 'success',
      });
    } catch (err: any) {
      addNotification({
        title: 'تعذر حفظ إعدادات البوابة',
        message: err?.message || 'حدث خطأ أثناء الاتصال بالخادم السحابي.',
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestProvider = async (targetProviderId: AiProviderId) => {
    setTesting(true);
    setTestResult(null);
    try {
      const draftKey = draftSecrets[targetProviderId];
      const res = await testAiGatewayProvider({
        providerId: targetProviderId,
        config,
        apiKey: typeof draftKey === 'string' ? draftKey : undefined,
        testPrompt,
      });
      setTestResult(res);
      if (res.ok) {
        addNotification({
          title: 'نجح اختبار الاتصال الحي',
          message: `استجاب النموذج (${res.model}) خلال ${res.latencyMs}ms.`,
          type: 'success',
        });
      } else {
        addNotification({
          title: 'فشل اختبار الاتصال',
          message: res.error || 'تحقق من صحة مفتاح API أو عنوان الوكيل.',
          type: 'error',
        });
      }
    } catch (err: any) {
      const errMsg = err?.message || 'تعذر إجراء اختبار الاتصال.';
      setTestResult({ ok: false, error: errMsg });
    } finally {
      setTesting(false);
    }
  };

  const handleApplyMainProviderEverywhere = () => {
    setConfig((prev) => ({
      ...prev,
      activeVisionProvider: 'inherit',
      moduleBindings: {
        copilot: 'inherit',
        multi_agent: 'inherit',
        document_ocr: 'inherit',
        office_vision: 'inherit',
        marketing_crm: 'inherit',
        hr_assistant: 'inherit',
        voice_agent: 'inherit',
      },
    }));
    addNotification({
      title: 'توحيد مزود الذكاء الاصطناعي',
      message: 'تم ربط جميع الـ 7 أنظمة الفرعية بالمزود الرئيسي المختار تلقائياً.',
      type: 'info',
    });
  };

  const selectedCatalogEntry = catalog.find((c) => c.id === editingProvider) || catalog[0];
  const selectedSecretInfo = secretStatus[editingProvider];
  const currentDraftKey = draftSecrets[editingProvider];

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header & Security Vault Summary */}
      <div className="p-6 rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-bold text-[#141414]">
              <Sparkles className="w-3.5 h-3.5 text-[#141414]" />
              <span>بوابة الربط الموحدة للنماذج والوكلاء عبر API</span>
            </div>
            <h2 className="text-xl font-bold text-[#141414] m-0">
              ربط ChatGPT والنماذج العالمية والوكلاء الخارجيين بكافة خدمات المنظومة.
            </h2>
            <p className="text-xs sm:text-sm text-[#707070] m-0 max-w-3xl">
              اربط مفتاح OpenAI (ChatGPT أو Assistants) أو Claude أو Gemini أو Azure OpenAI أو أي وكيل خارجي (n8n / Dify / CrewAI / Webhook) مرة واحدة ليتم استخدامه تلقائياً في فارس ونورة، مركز الوكلاء المتعددين، استخلاص الفواتير والجوازات وعقود مساند بالرؤية الذكية، واستوديو التسويق والموارد البشرية.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => loadConfig(true)}
              disabled={loading}
              className="px-4 py-2 rounded-full bg-[#ffffff] hover:bg-[#e8e8e8] text-[#141414] border border-[#e0e0e0] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث الحالة</span>
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saving}
              className="px-5 py-2.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'جاري التشفير والحفظ...' : 'حفظ وتعميم على كافة الأقسام'}</span>
            </button>
          </div>
        </div>

        {/* Live Status Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="p-3.5 rounded-[16px] bg-[#ffffff] border border-[#e0e0e0]">
            <div className="text-[11px] text-[#707070]">المزود الرئيسي الفعال للنظام</div>
            <div className="text-sm font-bold text-[#141414] mt-0.5">
              {getProviderShortLabel(config.activeProvider, config)}
            </div>
          </div>
          <div className="p-3.5 rounded-[16px] bg-[#ffffff] border border-[#e0e0e0]">
            <div className="text-[11px] text-[#707070]">خزنة المفاتيح السحابية</div>
            <div className="text-sm font-bold text-[#141414] mt-0.5 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#141414]" />
              <span>مشفرة على الخادم (AES-256-GCM)</span>
            </div>
          </div>
          <div className="p-3.5 rounded-[16px] bg-[#ffffff] border border-[#e0e0e0]">
            <div className="text-[11px] text-[#707070]">درع خصوصية البيانات السعودي (PDPL)</div>
            <div className="text-sm font-bold text-[#141414] mt-0.5 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#141414]" />
              <span>{config.pdplMaskPiiInChat ? 'مفعل (تعمية الهويات والآيبان تلقائياً)' : 'وضع النص الكامل'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Step 1: Choose Primary Provider / External Agent */}
      <div className="p-6 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 className="text-base font-bold text-[#141414] m-0">
              1. اختيار المزود الرئيسي أو الوكيل الخارجي (Primary AI Brain & Agent)
            </h3>
            <p className="text-xs text-[#707070] m-0 mt-0.5">
              اضغط على أي مزود لاختياره كمزود رئيسي للمنظومة أو لضبط مفتاح API والنموذج الخاص به.
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-semibold text-[#141414]">
            المزود المختار للتحرير: {selectedCatalogEntry?.nameAr}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {catalog.map((prov) => {
            const isActiveGlobal = config.activeProvider === prov.id;
            const isEditing = editingProvider === prov.id;
            const st = secretStatus[prov.id];
            const isReady = Boolean(st?.configured) || Boolean(draftSecrets[prov.id]);

            return (
              <div
                key={prov.id}
                onClick={() => setEditingProvider(prov.id)}
                className={`p-4 rounded-[20px] border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                  isActiveGlobal
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : isEditing
                      ? 'bg-[#f3f3f3] text-[#141414] border-[#141414]'
                      : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold leading-snug">{prov.nameAr}</span>
                    {isActiveGlobal && (
                      <span className="px-2 py-0.5 rounded-full bg-[#ffffff] text-[#141414] text-[10px] font-bold shrink-0">
                        النشط
                      </span>
                    )}
                  </div>
                  <div
                    className={`text-[11px] ${
                      isActiveGlobal ? 'text-[#e0e0e0]' : 'text-[#707070]'
                    }`}
                  >
                    {prov.supportsVision ? 'يدعم المحادثة + الرؤية OCR' : 'يدعم المحادثة والتحليل'}
                    {prov.supportsAssistants ? ' + الوكلاء' : ''}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-current/10">
                  <span
                    className={`text-[10.5px] font-semibold ${
                      isActiveGlobal ? 'text-[#ffffff]' : isReady ? 'text-[#141414]' : 'text-[#707070]'
                    }`}
                  >
                    {isReady ? 'جاهز ومربوط' : prov.requiresApiKey ? 'يتطلب مفتاح API' : 'يتطلب رابط الوكيل'}
                  </span>

                  {!isActiveGlobal && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectActiveProvider(prov.id);
                      }}
                      className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[10.5px] font-bold cursor-pointer"
                    >
                      تعيين كرئيسي
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Step 2: Configure Selected Provider Credentials, Models & Live Test */}
      <div className="p-6 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#f0f0f0] pb-4">
          <div>
            <h3 className="text-base font-bold text-[#141414] m-0">
              2. إعدادات ومفاتيح ({selectedCatalogEntry?.nameAr})
            </h3>
            <p className="text-xs text-[#707070] m-0 mt-0.5">
              لا يتم إرجاع مفتاح API الخام للمتصفح مطلقاً بعد حفظه؛ يُستخدم حصرياً من الخادم عند تنفيذ الطلبات.
            </p>
          </div>
          {config.activeProvider !== editingProvider && (
            <button
              type="button"
              onClick={() => handleSelectActiveProvider(editingProvider)}
              className="px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer shrink-0"
            >
              تفعيل ({selectedCatalogEntry?.nameEn}) كمزود رئيسي للنظام
            </button>
          )}
        </div>

        {/* API Key Input (for providers that accept an API key) */}
        {editingProvider !== 'cloudflare_ai' && editingProvider !== 'ollama_local' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-xs font-bold text-[#141414]">
                مفتاح الربط السري (API Key / Bearer Token)
              </label>
              {selectedSecretInfo?.hasApiKey && currentDraftKey !== '__CLEAR__' && (
                <div className="flex items-center gap-2">
                  <span className="px-3 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-mono text-[#141414]">
                    محفوظ ومشفر: {selectedSecretInfo.maskedHint}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftSecrets((prev) => ({ ...prev, [editingProvider]: '__CLEAR__' }))
                    }
                    className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] hover:bg-[#141414] text-[#141414] hover:text-[#ffffff] text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>مسح المفتاح</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type={showKeyInput ? 'text' : 'password'}
                value={
                  currentDraftKey === '__CLEAR__' || currentDraftKey === null
                    ? ''
                    : currentDraftKey || ''
                }
                onChange={(e) =>
                  setDraftSecrets((prev) => ({ ...prev, [editingProvider]: e.target.value }))
                }
                placeholder={
                  selectedSecretInfo?.hasApiKey && currentDraftKey !== '__CLEAR__'
                    ? `المفتاح الحالي محفوظ (${selectedSecretInfo.maskedHint}) — اكتب مفتاحاً جديداً لاستبداله`
                    : editingProvider === 'openai'
                      ? 'sk-proj-...'
                      : editingProvider === 'anthropic'
                        ? 'sk-ant-...'
                        : editingProvider === 'gemini'
                          ? 'AIzaSy...'
                          : 'أدخل مفتاح API السري هنا...'
                }
                dir="ltr"
                className="flex-1 px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <button
                type="button"
                onClick={() => setShowKeyInput((v) => !v)}
                className="px-3.5 py-2.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                {showKeyInput ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showKeyInput ? 'إخفاء' : 'إظهار'}</span>
              </button>
            </div>
          </div>
        )}

        {/* OpenAI ChatGPT & Assistants Specific Fields */}
        {editingProvider === 'openai' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">
                نموذج المحادثة والتحليل والوكلاء (ChatGPT Model)
              </label>
              <input
                type="text"
                dir="ltr"
                value={config.providers.openai.chatModel}
                onChange={(e) => handleProviderFieldChange('openai', 'chatModel', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o3-mini'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleProviderFieldChange('openai', 'chatModel', m)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-bold cursor-pointer ${
                      config.providers.openai.chatModel === m
                        ? 'bg-[#141414] text-[#ffffff]'
                        : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">
                نموذج الرؤية الحاسوبية واستخلاص الصور والفواتير (Vision Model)
              </label>
              <input
                type="text"
                dir="ltr"
                value={config.providers.openai.visionModel}
                onChange={(e) => handleProviderFieldChange('openai', 'visionModel', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">
                معرف وكيل OpenAI Assistant (اختياري — لربط وكيل GPT مخصص `asst_...`)
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="asst_... (اتركه فارغاً لاستخدام ChatGPT المباشر)"
                value={config.providers.openai.assistantId}
                onChange={(e) => handleProviderFieldChange('openai', 'assistantId', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">
                عنوان OpenAI Base URL (الافتراضي الرسمي)
              </label>
              <input
                type="text"
                dir="ltr"
                value={config.providers.openai.baseUrl}
                onChange={(e) => handleProviderFieldChange('openai', 'baseUrl', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
          </div>
        )}

        {/* Anthropic Claude Specific Fields */}
        {editingProvider === 'anthropic' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">نموذج Claude للمحادثة والتحليل</label>
              <input
                type="text"
                dir="ltr"
                value={config.providers.anthropic.chatModel}
                onChange={(e) => handleProviderFieldChange('anthropic', 'chatModel', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleProviderFieldChange('anthropic', 'chatModel', m)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-bold cursor-pointer ${
                      config.providers.anthropic.chatModel === m
                        ? 'bg-[#141414] text-[#ffffff]'
                        : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">نموذج الرؤية الحاسوبية (Claude Vision)</label>
              <input
                type="text"
                dir="ltr"
                value={config.providers.anthropic.visionModel}
                onChange={(e) => handleProviderFieldChange('anthropic', 'visionModel', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
          </div>
        )}

        {/* Google Gemini Specific Fields */}
        {editingProvider === 'gemini' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">نموذج Google Gemini</label>
              <input
                type="text"
                dir="ltr"
                value={config.providers.gemini.chatModel}
                onChange={(e) => handleProviderFieldChange('gemini', 'chatModel', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {['gemini-2.5-flash', 'gemini-2.5-pro'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleProviderFieldChange('gemini', 'chatModel', m)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-bold cursor-pointer ${
                      config.providers.gemini.chatModel === m
                        ? 'bg-[#141414] text-[#ffffff]'
                        : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">نموذج الرؤية واستخلاص المستندات</label>
              <input
                type="text"
                dir="ltr"
                value={config.providers.gemini.visionModel}
                onChange={(e) => handleProviderFieldChange('gemini', 'visionModel', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
          </div>
        )}

        {/* Azure OpenAI Specific Fields */}
        {editingProvider === 'azure_openai' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">رابط مورد Azure OpenAI</label>
              <input
                type="text"
                dir="ltr"
                placeholder="https://your-resource.openai.azure.com"
                value={config.providers.azure_openai.endpointUrl}
                onChange={(e) => handleProviderFieldChange('azure_openai', 'endpointUrl', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">اسم النشر (Deployment Name)</label>
              <input
                type="text"
                dir="ltr"
                placeholder="gpt-4o"
                value={config.providers.azure_openai.deploymentName}
                onChange={(e) => handleProviderFieldChange('azure_openai', 'deploymentName', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">إصدار API (API Version)</label>
              <input
                type="text"
                dir="ltr"
                value={config.providers.azure_openai.apiVersion}
                onChange={(e) => handleProviderFieldChange('azure_openai', 'apiVersion', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
          </div>
        )}

        {/* OpenAI-Compatible Specific Fields */}
        {editingProvider === 'openai_compatible' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">
                رابط Base URL (DeepSeek / OpenRouter / Groq / vLLM)
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="https://api.deepseek.com/v1"
                value={config.providers.openai_compatible.baseUrl}
                onChange={(e) => handleProviderFieldChange('openai_compatible', 'baseUrl', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">معرف نموذج المحادثة (Model ID)</label>
              <input
                type="text"
                dir="ltr"
                placeholder="deepseek-chat"
                value={config.providers.openai_compatible.chatModel}
                onChange={(e) => handleProviderFieldChange('openai_compatible', 'chatModel', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">معرف نموذج الرؤية (Vision Model ID)</label>
              <input
                type="text"
                dir="ltr"
                value={config.providers.openai_compatible.visionModel}
                onChange={(e) => handleProviderFieldChange('openai_compatible', 'visionModel', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
          </div>
        )}

        {/* Custom External AI Agent Webhook Specific Fields */}
        {editingProvider === 'custom_agent' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">
                رابط الوكيل الخارجي (Agent Webhook / API Endpoint URL)
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="https://your-agent.example.com/webhook/kas-erp"
                value={config.providers.custom_agent.endpointUrl}
                onChange={(e) => handleProviderFieldChange('custom_agent', 'endpointUrl', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">اسم الوكيل المعروض في النظام</label>
              <input
                type="text"
                value={config.providers.custom_agent.agentNameAr}
                onChange={(e) => handleProviderFieldChange('custom_agent', 'agentNameAr', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">بروتوكول التخاطب مع الوكيل</label>
              <select
                value={config.providers.custom_agent.protocol}
                onChange={(e) => handleProviderFieldChange('custom_agent', 'protocol', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              >
                <option value="flexible_json">JSON مرن للوكلاء (n8n / Dify / CrewAI / Custom Webhook)</option>
                <option value="openai_chat">صيغة OpenAI Chat Completions القياسية</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#141414]">ترويسة المصادقة (Auth Header Name)</label>
              <input
                type="text"
                dir="ltr"
                placeholder="Authorization أو X-API-Key"
                value={config.providers.custom_agent.authHeaderName}
                onChange={(e) => handleProviderFieldChange('custom_agent', 'authHeaderName', e.target.value)}
                className="w-full px-4 py-2.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
          </div>
        )}

        {/* Live Connectivity Test Box */}
        <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#141414]">
              اختبار الاتصال المباشر مع ({selectedCatalogEntry?.nameAr})
            </span>
            <button
              type="button"
              onClick={() => handleTestProvider(editingProvider)}
              disabled={testing}
              className="px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{testing ? 'جاري فحص الاتصال...' : 'إرسال نبضة اختبار الآن'}</span>
            </button>
          </div>

          <input
            type="text"
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
            className="w-full px-3.5 py-2 rounded-[14px] bg-[#ffffff] text-[#141414] text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
          />

          {testResult && (
            <div
              className={`p-3.5 rounded-[16px] border text-xs space-y-1 ${
                testResult.ok
                  ? 'bg-[#ffffff] border-[#141414] text-[#141414]'
                  : 'bg-[#ffffff] border-[#e0e0e0] text-[#141414]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-bold">
                <span className="flex items-center gap-1.5">
                  {testResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-[#141414]" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#141414]" />
                  )}
                  <span>{testResult.ok ? 'اتصال ناجح ومستجيب' : 'تعذر الاتصال بالمزود'}</span>
                </span>
                {testResult.ok && (
                  <span className="font-mono text-[11px] px-2.5 py-0.5 rounded-full bg-[#f3f3f3]">
                    {testResult.model} | {testResult.latencyMs}ms
                  </span>
                )}
              </div>
              <div className="text-[#707070] leading-relaxed">
                {testResult.ok ? testResult.sampleReply : testResult.error}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Step 3: System-Wide Module Routing Matrix */}
      <div className="p-6 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#141414] m-0 flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#141414]" />
              <span>3. مصفوفة توجيه خدمات الذكاء الاصطناعي عبر أقسام النظام (7 محركات)</span>
            </h3>
            <p className="text-xs text-[#707070] m-0 mt-0.5">
              عند اختيار (يتبع المزود الرئيسي)، تعمل الخدمة تلقائياً على المزود الرئيسي المختار أعلاه، أو يمكنك تخصيص وكيل/نموذج مستقل لكل قسم.
            </p>
          </div>
          <button
            type="button"
            onClick={handleApplyMainProviderEverywhere}
            className="px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e8e8e8] text-[#141414] border border-[#e0e0e0] text-xs font-bold cursor-pointer shrink-0"
          >
            توحيد الكل على المزود الرئيسي
          </button>
        </div>

        <div className="divide-y divide-[#f0f0f0] border border-[#e0e0e0] rounded-[20px] overflow-hidden">
          {modulesCatalog.map((mod) => {
            const boundVal = config.moduleBindings?.[mod.id] || 'inherit';
            return (
              <div
                key={mod.id}
                className="p-3.5 bg-[#ffffff] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs font-bold text-[#141414]">{mod.nameAr}</div>
                <select
                  value={boundVal}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      moduleBindings: {
                        ...prev.moduleBindings,
                        [mod.id]: e.target.value as AiProviderId | 'inherit',
                      },
                    }))
                  }
                  className="px-3.5 py-2 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-semibold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  <option value="inherit">
                    يتبع المزود الرئيسي ({getProviderShortLabel(config.activeProvider, config)})
                  </option>
                  {catalog.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameAr}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      </div>

      {/* Step 4: Governance, PDPL Shield, Fallback & Institutional Prompt */}
      <div className="p-6 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] space-y-4">
        <h3 className="text-base font-bold text-[#141414] m-0">
          4. سياسات الأمان، حماية البيانات الشخصية (PDPL)، والتعليمات المؤسسية العامة
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="p-4 rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={config.pdplMaskPiiInChat}
              onChange={(e) => setConfig((prev) => ({ ...prev, pdplMaskPiiInChat: e.target.checked }))}
              className="mt-1 accent-[#141414]"
            />
            <div>
              <div className="text-xs font-bold text-[#141414]">
                تعمية الهويات الوطنية وأرقام الآيبان تلقائياً (درع PDPL)
              </div>
              <div className="text-[11px] text-[#707070] mt-0.5">
                يقوم الخادم بتعمية أي رقم هوية/إقامة من 10 أرقام أو رقم آيبان بنكي قبل إرسال نص المحادثة إلى مزود خارجي.
              </div>
            </div>
          </label>

          <label className="p-4 rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={config.fallbackToCloudflareAi}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, fallbackToCloudflareAi: e.target.checked }))
              }
              className="mt-1 accent-[#141414]"
            />
            <div>
              <div className="text-xs font-bold text-[#141414]">
                استمرارية الخدمة التلقائية (High-Availability Fallback)
              </div>
              <div className="text-[11px] text-[#707070] mt-0.5">
                في حال انتهاء رصيد مفتاح API الخارجي أو تأخر الشبكة، يتحول الطلب تلقائياً إلى Cloudflare Workers AI المدمج دون توقف العمل.
              </div>
            </div>
          </label>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-[#141414]">
            تعليمات مؤسسية إضافية عامة (تُحقن تلقائياً في توجيه كافة النماذج والوكلاء المرتبطة)
          </label>
          <textarea
            rows={3}
            value={config.globalSystemAddendumAr}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, globalSystemAddendumAr: e.target.value }))
            }
            placeholder="مثال: التزم دائماً بسياسات مجموعة خالد السليم القابضة، واستخدم رمز الريال السعودي الرسمي ⃁، وأجب بلغة عربية تنفيذية واضحة ومباشرة..."
            className="w-full p-3.5 rounded-[16px] bg-[#f0f0f0] text-[#141414] text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
          />
        </div>

        <div className="flex items-center justify-end pt-2">
          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving}
            className="px-6 py-2.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جاري الحفظ والتشفير...' : 'حفظ وتعميم الإعدادات على المنظومة'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

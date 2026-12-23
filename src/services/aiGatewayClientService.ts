/**
 * aiGatewayClientService.ts
 * -------------------------
 * Frontend client for the KAS Enterprise Unified External AI Models & Agents Gateway.
 * Connects every AI-powered module in the ERP (Faris/Noura Copilot, Multi-Agent Orchestrator,
 * Document/Invoice/CV/Passport/Musaned Vision OCR, CRM Marketing Studio, HR Studio, and Office Scene Vision)
 * to OpenAI (ChatGPT & Assistants), Anthropic Claude, Google Gemini, Azure OpenAI,
 * OpenAI-Compatible APIs (DeepSeek / OpenRouter / vLLM), External AI Agent Webhooks (n8n / Dify / CrewAI),
 * Cloudflare Workers AI, or Local Ollama — with zero API keys ever exposed in the browser.
 */

import { supabase, isSupabaseConfigured, isDummySupabase } from './supabaseClient';

export type AiProviderId =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'azure_openai'
  | 'openai_compatible'
  | 'custom_agent'
  | 'cloudflare_ai'
  | 'ollama_local';

export type AiModuleId =
  | 'copilot'
  | 'multi_agent'
  | 'document_ocr'
  | 'office_vision'
  | 'marketing_crm'
  | 'hr_assistant'
  | 'voice_agent';

export interface AiProviderCatalogEntry {
  id: AiProviderId;
  nameAr: string;
  nameEn: string;
  supportsChat: boolean;
  supportsVision: boolean;
  supportsAssistants: boolean;
  requiresApiKey: boolean;
  defaultChatModel: string;
  defaultVisionModel: string;
  models: string[];
}

export interface AiModuleCatalogEntry {
  id: AiModuleId;
  nameAr: string;
}

export interface UnifiedAiGatewayConfig {
  version: number;
  enabled: boolean;
  activeProvider: AiProviderId;
  activeVisionProvider: AiProviderId | 'inherit';
  fallbackToCloudflareAi: boolean;
  pdplMaskPiiInChat: boolean;
  temperature: number;
  maxOutputTokens: number;
  globalSystemAddendumAr: string;
  providers: {
    openai: {
      chatModel: string;
      visionModel: string;
      assistantId: string;
      baseUrl: string;
      organizationId: string;
    };
    anthropic: {
      chatModel: string;
      visionModel: string;
      baseUrl: string;
    };
    gemini: {
      chatModel: string;
      visionModel: string;
      baseUrl: string;
    };
    azure_openai: {
      endpointUrl: string;
      deploymentName: string;
      visionDeploymentName: string;
      apiVersion: string;
    };
    openai_compatible: {
      baseUrl: string;
      chatModel: string;
      visionModel: string;
      customHeaderName: string;
    };
    custom_agent: {
      endpointUrl: string;
      agentNameAr: string;
      protocol: 'flexible_json' | 'openai_chat';
      authHeaderName: string;
      authScheme: string;
      timeoutMs: number;
    };
    cloudflare_ai: {
      chatModel: string;
      visionModel: string;
    };
    ollama_local: {
      baseUrl: string;
      chatModel: string;
    };
  };
  moduleBindings: Record<AiModuleId, AiProviderId | 'inherit'>;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface AiProviderSecretStatus {
  configured: boolean;
  hasApiKey?: boolean;
  maskedHint: string;
}

export interface AiGatewayPublicConfigResponse {
  ok: boolean;
  config: UnifiedAiGatewayConfig;
  secretStatus: Record<AiProviderId, AiProviderSecretStatus>;
  catalog: AiProviderCatalogEntry[];
  modulesCatalog: AiModuleCatalogEntry[];
}

export interface AiConnectionTestResult {
  ok: boolean;
  provider?: string;
  model?: string;
  latencyMs?: number;
  sampleReply?: string;
  error?: string;
}

export const AI_GATEWAY_UPDATED_EVENT = 'kas-ai-gateway-config-updated';

const PROVIDER_SHORT_LABELS: Record<AiProviderId, string> = {
  openai: 'ChatGPT (OpenAI)',
  anthropic: 'Claude (Anthropic)',
  gemini: 'Google Gemini',
  azure_openai: 'Azure OpenAI',
  openai_compatible: 'OpenAI-Compatible API',
  custom_agent: 'وكيل ذكي خارجي (Agent)',
  cloudflare_ai: 'Cloudflare Workers AI',
  ollama_local: 'Ollama المحلي',
};

let cachedPublicConfig: AiGatewayPublicConfigResponse | null = null;
let cachedAtMs = 0;

function isTestBrowserEnv(): boolean {
  return (
    Boolean((import.meta as any)?.env?.VITEST) ||
    (typeof navigator !== 'undefined' && /jsdom|happy-dom/i.test(navigator.userAgent || ''))
  );
}

export async function buildAuthenticatedAiHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (isSupabaseConfigured && !isDummySupabase && !isTestBrowserEnv()) {
    try {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) {
        headers.Authorization = `Bearer ${data.session.access_token}`;
      }
    } catch {
      // rely on same-origin kas_edge_session cookie
    }
  }
  return headers;
}

export function getProviderShortLabel(providerId?: string, config?: UnifiedAiGatewayConfig | null): string {
  const id = (providerId || config?.activeProvider || 'cloudflare_ai') as AiProviderId;
  if (id === 'openai' && config?.providers?.openai?.assistantId?.startsWith('asst_')) {
    return `OpenAI Assistant (${config.providers.openai.assistantId.slice(0, 10)}...)`;
  }
  if (id === 'custom_agent' && config?.providers?.custom_agent?.agentNameAr) {
    return config.providers.custom_agent.agentNameAr;
  }
  return PROVIDER_SHORT_LABELS[id] || id;
}

export function getActiveModelLabelForModule(
  pub: AiGatewayPublicConfigResponse | null,
  moduleId: AiModuleId = 'copilot'
): string {
  if (!pub?.config) return 'Cloudflare Workers AI';
  const cfg = pub.config;
  const bound = cfg.moduleBindings?.[moduleId];
  const prov: AiProviderId =
    bound && bound !== 'inherit' ? bound : cfg.activeProvider || 'cloudflare_ai';
  const shortProv = getProviderShortLabel(prov, cfg);

  if (prov === 'openai') {
    if (cfg.providers.openai.assistantId?.startsWith('asst_')) return shortProv;
    return `${shortProv} | ${cfg.providers.openai.chatModel}`;
  }
  if (prov === 'anthropic') return `${shortProv} | ${cfg.providers.anthropic.chatModel}`;
  if (prov === 'gemini') return `${shortProv} | ${cfg.providers.gemini.chatModel}`;
  if (prov === 'azure_openai') return `${shortProv} | ${cfg.providers.azure_openai.deploymentName}`;
  if (prov === 'openai_compatible') return `${shortProv} | ${cfg.providers.openai_compatible.chatModel}`;
  if (prov === 'custom_agent') return shortProv;
  if (prov === 'ollama_local') return `${shortProv} | ${cfg.providers.ollama_local.chatModel}`;
  return 'Cloudflare AI | Llama 3.3 70B';
}

export async function fetchAiGatewayPublicConfig(
  forceRefresh = false
): Promise<AiGatewayPublicConfigResponse | null> {
  if (isTestBrowserEnv() || typeof fetch !== 'function') return null;
  if (!forceRefresh && cachedPublicConfig && Date.now() - cachedAtMs < 20_000) {
    return cachedPublicConfig;
  }
  try {
    const headers = await buildAuthenticatedAiHeaders();
    const res = await fetch('/api/ai-providers/config', {
      method: 'GET',
      credentials: 'same-origin',
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return cachedPublicConfig;
    const data = (await res.json()) as AiGatewayPublicConfigResponse;
    if (data?.ok && data.config) {
      cachedPublicConfig = data;
      cachedAtMs = Date.now();
      return data;
    }
    return cachedPublicConfig;
  } catch {
    return cachedPublicConfig;
  }
}

export async function saveAiGatewayConfig(
  config: Partial<UnifiedAiGatewayConfig>,
  secrets?: Partial<Record<AiProviderId, string | null>>
): Promise<AiGatewayPublicConfigResponse> {
  const headers = await buildAuthenticatedAiHeaders();
  const res = await fetch('/api/ai-providers/config', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({ config, secrets }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `تعذر حفظ إعدادات بوابة الذكاء الاصطناعي (HTTP ${res.status})`);
  }
  cachedPublicConfig = data as AiGatewayPublicConfigResponse;
  cachedAtMs = Date.now();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AI_GATEWAY_UPDATED_EVENT, { detail: cachedPublicConfig }));
  }
  return cachedPublicConfig;
}

export async function testAiGatewayProvider(params: {
  providerId: AiProviderId;
  config?: Partial<UnifiedAiGatewayConfig>;
  apiKey?: string;
  testPrompt?: string;
}): Promise<AiConnectionTestResult> {
  const headers = await buildAuthenticatedAiHeaders();
  const res = await fetch('/api/ai-providers/test', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(28000),
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !data?.ok) {
    return {
      ok: false,
      error: data?.error || `فشل اختبار الاتصال (HTTP ${res.status})`,
    };
  }
  return data as AiConnectionTestResult;
}

export async function callUnifiedAiChat(params: {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  module?: AiModuleId;
  companyId?: string;
  persona?: 'faris' | 'noura';
  preferJson?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{ content: string; model: string; provider?: string; fallbackUsed?: boolean } | null> {
  if (isTestBrowserEnv() || typeof fetch !== 'function') return null;
  try {
    const headers = await buildAuthenticatedAiHeaders();
    const timeoutSignal = AbortSignal.timeout(params.timeoutMs || 22000);
    const effectiveSignal =
      params.signal && typeof (AbortSignal as any).any === 'function'
        ? (AbortSignal as any).any([params.signal, timeoutSignal])
        : params.signal || timeoutSignal;

    const res = await fetch('/api/ai-chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        messages: params.messages,
        module: params.module || 'copilot',
        companyId: params.companyId || 'SAF',
        persona: params.persona || 'faris',
        preferJson: Boolean(params.preferJson),
      }),
      signal: effectiveSignal,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const content = typeof data?.content === 'string' ? data.content.trim() : '';
    if (!content) return null;
    return {
      content,
      model: String(data?.model || 'unified-ai'),
      provider: data?.provider,
      fallbackUsed: Boolean(data?.fallbackUsed),
    };
  } catch {
    return null;
  }
}

export async function callUnifiedAiVision(params: {
  imageDataUrl: string;
  documentType?: 'auto' | 'candidates_sheet' | 'passport_or_cv' | 'musaned_contract';
  prompt?: string;
  module?: AiModuleId;
  companyId?: string;
  timeoutMs?: number;
}): Promise<{ content: string; model: string; provider?: string; fallbackUsed?: boolean } | null> {
  if (isTestBrowserEnv() || typeof fetch !== 'function') return null;
  if (!params.imageDataUrl?.startsWith('data:image/')) return null;
  try {
    const headers = await buildAuthenticatedAiHeaders();
    const res = await fetch('/api/ai-vision', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        imageDataUrl: params.imageDataUrl,
        documentType: params.documentType || 'auto',
        prompt: params.prompt,
        module: params.module || 'document_ocr',
        companyId: params.companyId || 'SAF',
      }),
      signal: AbortSignal.timeout(params.timeoutMs || 28000),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const content = typeof data?.content === 'string' ? data.content.trim() : '';
    if (!content) return null;
    return {
      content,
      model: String(data?.model || 'unified-vision'),
      provider: data?.provider,
      fallbackUsed: Boolean(data?.fallbackUsed),
    };
  } catch {
    return null;
  }
}

export function extractJsonFromAiOutput<T = any>(rawText: string): T | null {
  if (!rawText || typeof rawText !== 'string') return null;
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidateStr = fenced ? fenced[1].trim() : rawText.trim();
  try {
    return JSON.parse(candidateStr) as T;
  } catch {
    const objMatch = candidateStr.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        return JSON.parse(objMatch[0]) as T;
      } catch {
        // ignore
      }
    }
    const arrMatch = candidateStr.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      try {
        return JSON.parse(arrMatch[0]) as T;
      } catch {
        // ignore
      }
    }
    return null;
  }
}

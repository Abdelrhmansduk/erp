/**
 * KAS Enterprise ERP — Unified External AI Models & Agents API Gateway
 * --------------------------------------------------------------------
 * Runtime-agnostic ESM module shared across:
 *   1. Cloudflare Edge Worker (`cloudflare/edge-worker.mjs`, inlined at build/deploy)
 *   2. Vite / Node Development Server (`vite.config.ts`)
 *   3. Vitest Unit & Integration Suites
 *
 * Security & Compliance (Saudi PDPL + Zero-Secret Client Policy):
 *   - All provider API keys are encrypted at rest with AES-256-GCM derived from `ERP_FIELD_MASTER_KEY`.
 *   - Raw API keys NEVER leave the server/edge; `GET /api/ai-providers/config` returns masked hints only.
 *   - Optional PDPL Outbound PII Shield masks raw 10-digit National/Iqama IDs and 24-char Saudi IBANs
 *     before transmitting chat prompts to external commercial providers.
 *   - Automatic High-Availability Fallback to Cloudflare Workers AI (`env.AI` / REST) when enabled.
 */

export const UAG_VAULT_KV_KEY = 'ai_gateway:config:v1';

export const UAG_PROVIDER_CATALOG = Object.freeze([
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
]);

export const UAG_MODULES_CATALOG = Object.freeze([
  { id: 'copilot', nameAr: 'المساعد التنفيذي الصوتي والمحادثي (فارس ونورة وأدوات التنفيذ)' },
  { id: 'multi_agent', nameAr: 'مركز تنسيق الوكلاء المتعددين والتدقيق المتقاطع (7 وكلاء)' },
  { id: 'document_ocr', nameAr: 'استخلاص الفواتير، الجوازات، السير الذاتية، عقود مساند، وجداول المقابلات' },
  { id: 'office_vision', nameAr: 'التحقق بالكاميرا من بيئة المكتب في الحضور والانصراف' },
  { id: 'marketing_crm', nameAr: 'استوديو التسويق الذكي، حملات الإعلانات، وسيناريوهات المبيعات' },
  { id: 'hr_assistant', nameAr: 'استوديو خطابات الموارد البشرية ومكتب المساعدة والتعاميم' },
  { id: 'voice_agent', nameAr: 'وكيل الاستقدام الهاتفي والرد الآلي عبر واتساب' },
]);

const UAG_VALID_PROVIDER_IDS = new Set(UAG_PROVIDER_CATALOG.map((p) => p.id));

export function createDefaultUnifiedAiConfig() {
  return {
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
        protocol: 'flexible_json', // 'flexible_json' | 'openai_chat'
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
}

function uagBytesToBase64(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin);
}

function uagBase64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function uagDeriveAesKey(masterSecret) {
  const seed = String(masterSecret || 'kas-erp-default-ai-vault-key-2026-fallback-32b');
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`kas-ai-gateway-vault:v1:${seed}`)
  );
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function uagEncryptSecretsMap(secretsObj, masterSecret) {
  const key = await uagDeriveAesKey(masterSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plainBytes = new TextEncoder().encode(JSON.stringify(secretsObj || {}));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  return `v1.${uagBytesToBase64(iv)}.${uagBytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function uagDecryptSecretsMap(cipherText, masterSecret) {
  if (!cipherText || typeof cipherText !== 'string' || !cipherText.startsWith('v1.')) {
    return {};
  }
  try {
    const parts = cipherText.split('.');
    if (parts.length !== 3) return {};
    const iv = uagBase64ToBytes(parts[1]);
    const data = uagBase64ToBytes(parts[2]);
    const key = await uagDeriveAesKey(masterSecret);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function uagMaskSecretHint(rawKey) {
  const clean = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
}

function uagReadEnvStr(env, key) {
  const v = env?.[key];
  return typeof v === 'string' ? v.trim() : '';
}

function uagResolveMasterSecret(env) {
  return (
    uagReadEnvStr(env, 'ERP_FIELD_MASTER_KEY') ||
    uagReadEnvStr(env, 'SUPABASE_SERVICE_ROLE_KEY') ||
    'kas-erp-local-ai-vault-fallback-secret-2026'
  );
}

function uagMergeConfig(stored) {
  const base = createDefaultUnifiedAiConfig();
  if (!stored || typeof stored !== 'object') return base;
  const out = {
    ...base,
    enabled: stored.enabled !== false,
    activeProvider: UAG_VALID_PROVIDER_IDS.has(stored.activeProvider)
      ? stored.activeProvider
      : base.activeProvider,
    activeVisionProvider:
      stored.activeVisionProvider === 'inherit' || UAG_VALID_PROVIDER_IDS.has(stored.activeVisionProvider)
        ? stored.activeVisionProvider
        : 'inherit',
    fallbackToCloudflareAi: stored.fallbackToCloudflareAi !== false,
    pdplMaskPiiInChat: stored.pdplMaskPiiInChat !== false,
    temperature: Math.min(1.5, Math.max(0, Number(stored.temperature ?? base.temperature))),
    maxOutputTokens: Math.min(4096, Math.max(128, Number(stored.maxOutputTokens ?? base.maxOutputTokens))),
    globalSystemAddendumAr: String(stored.globalSystemAddendumAr || '').slice(0, 2000),
    providers: { ...base.providers },
    moduleBindings: { ...base.moduleBindings },
    updatedAt: stored.updatedAt || null,
    updatedBy: stored.updatedBy || null,
  };

  if (stored.providers && typeof stored.providers === 'object') {
    for (const pid of Object.keys(base.providers)) {
      if (stored.providers[pid] && typeof stored.providers[pid] === 'object') {
        out.providers[pid] = { ...base.providers[pid], ...stored.providers[pid] };
      }
    }
  }
  if (stored.moduleBindings && typeof stored.moduleBindings === 'object') {
    for (const mid of Object.keys(base.moduleBindings)) {
      const candidate = stored.moduleBindings[mid];
      if (candidate === 'inherit' || UAG_VALID_PROVIDER_IDS.has(candidate)) {
        out.moduleBindings[mid] = candidate;
      }
    }
  }
  return out;
}

export async function loadUnifiedAiRuntimeState(env, customKvRead) {
  let rawRecord = null;
  if (typeof customKvRead === 'function') {
    rawRecord = await customKvRead(UAG_VAULT_KV_KEY);
  } else if (env?.EDGE_KV && typeof env.EDGE_KV.get === 'function') {
    try {
      const txt = await env.EDGE_KV.get(UAG_VAULT_KV_KEY);
      if (txt) rawRecord = typeof txt === 'string' ? JSON.parse(txt) : txt;
    } catch {
      rawRecord = null;
    }
  }

  const config = uagMergeConfig(rawRecord?.config);
  const vaultSecrets = await uagDecryptSecretsMap(
    rawRecord?.encryptedSecrets || '',
    uagResolveMasterSecret(env)
  );

  // Merge server env fallback secrets (vault overrides env when explicitly set)
  const secrets = {
    openai: String(vaultSecrets.openai || uagReadEnvStr(env, 'OPENAI_API_KEY') || '').trim(),
    anthropic: String(vaultSecrets.anthropic || uagReadEnvStr(env, 'ANTHROPIC_API_KEY') || '').trim(),
    gemini: String(vaultSecrets.gemini || uagReadEnvStr(env, 'GEMINI_API_KEY') || '').trim(),
    azure_openai: String(vaultSecrets.azure_openai || uagReadEnvStr(env, 'AZURE_OPENAI_API_KEY') || '').trim(),
    openai_compatible: String(
      vaultSecrets.openai_compatible ||
        uagReadEnvStr(env, 'DEEPSEEK_API_KEY') ||
        uagReadEnvStr(env, 'OPENROUTER_API_KEY') ||
        ''
    ).trim(),
    custom_agent: String(vaultSecrets.custom_agent || uagReadEnvStr(env, 'CUSTOM_AGENT_API_KEY') || '').trim(),
  };

  if (!config.providers.azure_openai.endpointUrl && uagReadEnvStr(env, 'AZURE_OPENAI_ENDPOINT')) {
    config.providers.azure_openai.endpointUrl = uagReadEnvStr(env, 'AZURE_OPENAI_ENDPOINT');
  }
  if (!config.providers.custom_agent.endpointUrl && uagReadEnvStr(env, 'CUSTOM_AGENT_URL')) {
    config.providers.custom_agent.endpointUrl = uagReadEnvStr(env, 'CUSTOM_AGENT_URL');
  }

  // If no custom config was saved yet, auto-activate OpenAI if OPENAI_API_KEY is explicitly provided in env
  if (!rawRecord?.config && secrets.openai && uagReadEnvStr(env, 'AI_DEFAULT_PROVIDER') === 'openai') {
    config.activeProvider = 'openai';
  }

  return { config, secrets, vaultSecrets };
}

export async function saveUnifiedAiRuntimeState({
  incomingConfig,
  incomingSecrets,
  actorEmail,
  env,
  customKvRead,
  customKvWrite,
}) {
  const current = await loadUnifiedAiRuntimeState(env, customKvRead);
  const mergedConfig = uagMergeConfig({
    ...current.config,
    ...(incomingConfig || {}),
    providers: {
      ...current.config.providers,
      ...(incomingConfig?.providers || {}),
    },
    moduleBindings: {
      ...current.config.moduleBindings,
      ...(incomingConfig?.moduleBindings || {}),
    },
    updatedAt: new Date().toISOString(),
    updatedBy: actorEmail || 'admin@kas.sa',
  });

  const nextVaultSecrets = { ...(current.vaultSecrets || {}) };
  if (incomingSecrets && typeof incomingSecrets === 'object') {
    for (const pid of ['openai', 'anthropic', 'gemini', 'azure_openai', 'openai_compatible', 'custom_agent']) {
      if (Object.prototype.hasOwnProperty.call(incomingSecrets, pid)) {
        const val = incomingSecrets[pid];
        if (val === null || val === '__CLEAR__') {
          delete nextVaultSecrets[pid];
        } else if (typeof val === 'string' && val.trim() && !val.includes('••••')) {
          nextVaultSecrets[pid] = val.trim();
        }
      }
    }
  }

  const encryptedSecrets = await uagEncryptSecretsMap(nextVaultSecrets, uagResolveMasterSecret(env));
  const payloadToStore = {
    version: 1,
    config: mergedConfig,
    encryptedSecrets,
  };

  if (typeof customKvWrite === 'function') {
    await customKvWrite(UAG_VAULT_KV_KEY, payloadToStore);
  } else if (env?.EDGE_KV && typeof env.EDGE_KV.put === 'function') {
    await env.EDGE_KV.put(UAG_VAULT_KV_KEY, JSON.stringify(payloadToStore));
  }

  return buildPublicAiConfigResponse(mergedConfig, {
    ...current.secrets,
    ...nextVaultSecrets,
  }, env);
}

export function buildPublicAiConfigResponse(config, secrets, env) {
  const secretStatus = {};
  for (const p of UAG_PROVIDER_CATALOG) {
    if (p.id === 'cloudflare_ai') {
      const hasEdgeBinding = Boolean(env?.AI && typeof env.AI.run === 'function');
      const hasRestCreds = Boolean(uagReadEnvStr(env, 'CLOUDFLARE_ACCOUNT_ID') && uagReadEnvStr(env, 'CLOUDFLARE_API_TOKEN'));
      secretStatus[p.id] = {
        configured: hasEdgeBinding || hasRestCreds,
        maskedHint: hasEdgeBinding ? 'Edge Native AI Binding' : hasRestCreds ? 'Cloudflare REST Token' : '',
      };
    } else if (p.id === 'ollama_local') {
      secretStatus[p.id] = {
        configured: true,
        maskedHint: config.providers.ollama_local?.baseUrl || 'http://127.0.0.1:11434',
      };
    } else if (p.id === 'custom_agent') {
      const hasUrl = Boolean(String(config.providers.custom_agent?.endpointUrl || '').trim());
      const rawKey = secrets?.[p.id] || '';
      secretStatus[p.id] = {
        configured: hasUrl,
        hasApiKey: Boolean(rawKey),
        maskedHint: rawKey ? uagMaskSecretHint(rawKey) : hasUrl ? 'Endpoint Configured' : '',
      };
    } else {
      const rawKey = secrets?.[p.id] || '';
      secretStatus[p.id] = {
        configured: Boolean(rawKey),
        hasApiKey: Boolean(rawKey),
        maskedHint: uagMaskSecretHint(rawKey),
      };
    }
  }

  return {
    ok: true,
    config,
    secretStatus,
    catalog: UAG_PROVIDER_CATALOG,
    modulesCatalog: UAG_MODULES_CATALOG,
  };
}

/**
 * Saudi PDPL Outbound PII Shield:
 * Redacts raw 24-char Saudi IBANs and raw 10-digit Saudi National/Iqama IDs in free chat text
 * before sending prompts outside KAS infrastructure.
 */
export function uagPdplRedactText(text) {
  if (typeof text !== 'string' || !text) return '';
  return text
    .replace(/\bSA\d{22}\b/gi, (m) => `${m.slice(0, 4)}****************${m.slice(-4)}`)
    .replace(/\b([12]\d{9})\b/g, (m) => `${m.slice(0, 2)}******${m.slice(-2)}`);
}

function uagPrepareOutboundMessages(messages, config, isExternalProvider, moduleId) {
  const out = [];
  const addendum = String(config?.globalSystemAddendumAr || '').trim();
  let injectedAddendum = false;

  for (const m of messages || []) {
    if (!m || typeof m.content !== 'string') continue;
    let content = m.content;
    if (isExternalProvider && config?.pdplMaskPiiInChat && moduleId !== 'document_ocr') {
      content = uagPdplRedactText(content);
    }
    if (m.role === 'system' && addendum && !injectedAddendum) {
      content = `${content}\n\n[تعليمات مؤسسية إضافية]: ${addendum}`;
      injectedAddendum = true;
    }
    out.push({ role: m.role, content });
  }

  if (addendum && !injectedAddendum) {
    out.unshift({ role: 'system', content: addendum });
  }
  return out;
}

function uagParseImageDataUrl(imageDataUrl) {
  const clean = typeof imageDataUrl === 'string' ? imageDataUrl.trim() : '';
  const match = clean.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  return {
    mimeType: match[1].toLowerCase(),
    base64Data: match[2].replace(/\s+/g, ''),
    fullDataUrl: clean,
  };
}

function uagResolveTargetProvider(config, moduleId, isVision = false) {
  if (!config?.enabled) return 'cloudflare_ai';
  if (moduleId && config.moduleBindings?.[moduleId] && config.moduleBindings[moduleId] !== 'inherit') {
    return config.moduleBindings[moduleId];
  }
  if (isVision && config.activeVisionProvider && config.activeVisionProvider !== 'inherit') {
    return config.activeVisionProvider;
  }
  return config.activeProvider || 'cloudflare_ai';
}

async function uagCallOpenAiAssistant({ apiKey, baseUrl, assistantId, messages, fetchImpl }) {
  const cleanBase = String(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'OpenAI-Beta': 'assistants=v2',
  };

  const systemInstructions = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n')
    .slice(0, 12000);
  const threadMessages = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content }));

  const runResp = await fetchImpl(`${cleanBase}/threads/runs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      assistant_id: assistantId,
      additional_instructions: systemInstructions || undefined,
      thread: { messages: threadMessages },
    }),
    signal: AbortSignal.timeout(22000),
  });
  if (!runResp.ok) {
    const errTxt = await runResp.text().catch(() => '');
    throw new Error(`OpenAI Assistant HTTP ${runResp.status}: ${errTxt.slice(0, 180)}`);
  }
  let runObj = await runResp.json();
  const threadId = runObj?.thread_id;
  const runId = runObj?.id;
  if (!threadId || !runId) throw new Error('Invalid OpenAI Assistant run response');

  const deadline = Date.now() + 20000;
  while (
    runObj.status === 'queued' ||
    runObj.status === 'in_progress' ||
    runObj.status === 'cancelling'
  ) {
    if (Date.now() > deadline) throw new Error('OpenAI Assistant run timed out');
    await new Promise((r) => setTimeout(r, 650));
    const pollResp = await fetchImpl(`${cleanBase}/threads/${threadId}/runs/${runId}`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!pollResp.ok) break;
    runObj = await pollResp.json();
  }

  if (runObj.status !== 'completed') {
    throw new Error(`OpenAI Assistant finished with status: ${runObj.status}`);
  }

  const msgsResp = await fetchImpl(`${cleanBase}/threads/${threadId}/messages?limit=3&order=desc`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(8000),
  });
  if (!msgsResp.ok) throw new Error(`OpenAI Assistant messages HTTP ${msgsResp.status}`);
  const msgsJson = await msgsResp.json();
  const assistantMsg = (msgsJson?.data || []).find((m) => m.role === 'assistant');
  const textParts = (assistantMsg?.content || [])
    .map((c) => c?.text?.value || '')
    .filter(Boolean)
    .join('\n')
    .trim();
  if (!textParts) throw new Error('Empty OpenAI Assistant message');

  return {
    content: textParts,
    provider: 'openai',
    model: `openai-assistant:${assistantId}`,
  };
}

async function uagCallOpenAiCompatible({
  providerId,
  apiKey,
  baseUrl,
  model,
  messages,
  imageDataUrl,
  visionPrompt,
  temperature,
  maxTokens,
  organizationId,
  customHeaderName,
  preferJson,
  fetchImpl,
}) {
  if (!apiKey) throw new Error(`Missing API key for ${providerId}`);
  const cleanBase = String(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json' };
  if (customHeaderName && customHeaderName.toLowerCase() !== 'authorization') {
    headers[customHeaderName] = apiKey;
  } else {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (organizationId) {
    headers['OpenAI-Organization'] = organizationId;
  }

  let finalMessages = messages;
  if (imageDataUrl) {
    const parsedImg = uagParseImageDataUrl(imageDataUrl);
    if (!parsedImg) throw new Error('Invalid imageDataUrl format');
    const sys = (messages || []).filter((m) => m.role === 'system');
    finalMessages = [
      ...sys,
      {
        role: 'user',
        content: [
          { type: 'text', text: visionPrompt || 'استخرج البيانات الموجودة في الصورة بدقة.' },
          { type: 'image_url', image_url: { url: parsedImg.fullDataUrl } },
        ],
      },
    ];
  }

  const isReasoningModel = /^(o1|o3|o4)(-|$)/i.test(String(model || ''));
  const bodyPayload = {
    model,
    messages: finalMessages,
  };
  if (isReasoningModel) {
    bodyPayload.max_completion_tokens = maxTokens;
  } else {
    bodyPayload.temperature = temperature;
    bodyPayload.max_tokens = maxTokens;
  }
  if (preferJson && !isReasoningModel && providerId === 'openai') {
    bodyPayload.response_format = { type: 'json_object' };
  }

  const resp = await fetchImpl(`${cleanBase}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(bodyPayload),
    signal: AbortSignal.timeout(25000),
  });
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    throw new Error(`${providerId} HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
  }
  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  const text = Array.isArray(content)
    ? content.map((p) => p?.text || '').join('\n').trim()
    : String(content || '').trim();
  if (!text) throw new Error(`Empty response from ${providerId}`);

  return {
    content: text,
    provider: providerId,
    model: `${providerId}:${data?.model || model}`,
  };
}

async function uagCallAzureOpenAi({
  apiKey,
  endpointUrl,
  deploymentName,
  apiVersion,
  messages,
  imageDataUrl,
  visionPrompt,
  temperature,
  maxTokens,
  fetchImpl,
}) {
  if (!apiKey || !endpointUrl || !deploymentName) {
    throw new Error('Azure OpenAI requires endpointUrl, deploymentName, and apiKey');
  }
  const cleanEndpoint = String(endpointUrl).replace(/\/+$/, '');
  const ver = encodeURIComponent(apiVersion || '2024-10-21');
  const dep = encodeURIComponent(deploymentName);
  const url = `${cleanEndpoint}/openai/deployments/${dep}/chat/completions?api-version=${ver}`;

  let finalMessages = messages;
  if (imageDataUrl) {
    const parsedImg = uagParseImageDataUrl(imageDataUrl);
    if (!parsedImg) throw new Error('Invalid imageDataUrl');
    finalMessages = [
      ...(messages || []).filter((m) => m.role === 'system'),
      {
        role: 'user',
        content: [
          { type: 'text', text: visionPrompt || 'استخرج البيانات الموجودة في الصورة بدقة.' },
          { type: 'image_url', image_url: { url: parsedImg.fullDataUrl } },
        ],
      },
    ];
  }

  const resp = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messages: finalMessages,
      temperature,
      max_tokens: maxTokens,
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    throw new Error(`Azure OpenAI HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
  }
  const data = await resp.json();
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('Empty response from Azure OpenAI');
  return {
    content: text,
    provider: 'azure_openai',
    model: `azure-openai:${deploymentName}`,
  };
}

async function uagCallAnthropic({
  apiKey,
  baseUrl,
  model,
  messages,
  imageDataUrl,
  visionPrompt,
  temperature,
  maxTokens,
  fetchImpl,
}) {
  if (!apiKey) throw new Error('Missing Anthropic API key');
  const cleanBase = String(baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
  const systemText = (messages || [])
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n')
    .trim();

  let convo = [];
  if (imageDataUrl) {
    const parsedImg = uagParseImageDataUrl(imageDataUrl);
    if (!parsedImg) throw new Error('Invalid imageDataUrl');
    convo = [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: parsedImg.mimeType,
              data: parsedImg.base64Data,
            },
          },
          {
            type: 'text',
            text: visionPrompt || 'استخرج البيانات الموجودة في الصورة بدقة.',
          },
        ],
      },
    ];
  } else {
    for (const m of messages || []) {
      if (m.role !== 'user' && m.role !== 'assistant') continue;
      if (convo.length > 0 && convo[convo.length - 1].role === m.role) {
        convo[convo.length - 1].content += `\n\n${m.content}`;
      } else {
        convo.push({ role: m.role, content: m.content });
      }
    }
    if (convo.length > 0 && convo[0].role !== 'user') {
      convo.shift();
    }
  }

  const resp = await fetchImpl(`${cleanBase}/v1/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature,
      ...(systemText ? { system: systemText } : {}),
      messages: convo,
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    throw new Error(`Anthropic HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
  }
  const data = await resp.json();
  const text = (data?.content || [])
    .filter((b) => b?.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
  if (!text) throw new Error('Empty response from Anthropic');
  return {
    content: text,
    provider: 'anthropic',
    model: `anthropic:${data?.model || model}`,
  };
}

async function uagCallGemini({
  apiKey,
  baseUrl,
  model,
  messages,
  imageDataUrl,
  visionPrompt,
  temperature,
  maxTokens,
  preferJson,
  fetchImpl,
}) {
  if (!apiKey) throw new Error('Missing Gemini API key');
  const cleanBase = String(baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const cleanModel = encodeURIComponent(String(model || 'gemini-2.5-flash').replace(/^models\//, ''));
  const systemText = (messages || [])
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n')
    .trim();

  let contents = [];
  if (imageDataUrl) {
    const parsedImg = uagParseImageDataUrl(imageDataUrl);
    if (!parsedImg) throw new Error('Invalid imageDataUrl');
    contents = [
      {
        role: 'user',
        parts: [
          { text: visionPrompt || 'استخرج البيانات الموجودة في الصورة بدقة.' },
          { inlineData: { mimeType: parsedImg.mimeType, data: parsedImg.base64Data } },
        ],
      },
    ];
  } else {
    contents = (messages || [])
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
  }

  const generationConfig = {
    temperature,
    maxOutputTokens: maxTokens,
  };
  if (preferJson) {
    generationConfig.responseMimeType = 'application/json';
  }

  const resp = await fetchImpl(`${cleanBase}/models/${cleanModel}:generateContent`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
      contents,
      generationConfig,
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    throw new Error(`Gemini HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
  }
  const data = await resp.json();
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .map((p) => p?.text || '')
    .join('\n')
    .trim();
  if (!text) throw new Error('Empty response from Gemini');
  return {
    content: text,
    provider: 'gemini',
    model: `gemini:${model}`,
  };
}

async function uagCallCustomAgent({
  agentCfg,
  apiKey,
  messages,
  imageDataUrl,
  visionPrompt,
  moduleId,
  companyId,
  persona,
  fetchImpl,
}) {
  const endpointUrl = String(agentCfg?.endpointUrl || '').trim();
  if (!endpointUrl || !/^https?:\/\//i.test(endpointUrl)) {
    throw new Error('Custom AI Agent endpoint URL is not configured');
  }

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    const hdr = String(agentCfg?.authHeaderName || 'Authorization').trim() || 'Authorization';
    const scheme = String(agentCfg?.authScheme ?? 'Bearer').trim();
    headers[hdr] = hdr.toLowerCase() === 'authorization' && scheme ? `${scheme} ${apiKey}` : apiKey;
  }

  const lastUserMsg = [...(messages || [])].reverse().find((m) => m.role === 'user')?.content || visionPrompt || '';
  const sysPrompt = (messages || [])
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');

  const body =
    agentCfg?.protocol === 'openai_chat'
      ? {
          model: agentCfg?.agentNameAr || 'custom-agent',
          messages: imageDataUrl
            ? [
                ...(sysPrompt ? [{ role: 'system', content: sysPrompt }] : []),
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: visionPrompt || lastUserMsg },
                    { type: 'image_url', image_url: { url: imageDataUrl } },
                  ],
                },
              ]
            : messages,
        }
      : {
          prompt: visionPrompt || lastUserMsg,
          chatInput: visionPrompt || lastUserMsg,
          query: visionPrompt || lastUserMsg,
          systemPrompt: sysPrompt,
          messages,
          imageDataUrl: imageDataUrl || undefined,
          context: {
            module: moduleId || 'copilot',
            companyId: companyId || 'SAF',
            persona: persona || 'faris',
            source: 'kas-erp',
          },
        };

  const timeoutMs = Math.min(45000, Math.max(4000, Number(agentCfg?.timeoutMs || 22000)));
  const resp = await fetchImpl(endpointUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    throw new Error(`Custom Agent HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
  }

  const ctype = String(resp.headers.get('content-type') || '').toLowerCase();
  let text = '';
  if (ctype.includes('application/json')) {
    const data = await resp.json();
    const candidate = Array.isArray(data) ? data[0] : data;
    text = String(
      candidate?.content ??
        candidate?.reply ??
        candidate?.output ??
        candidate?.response ??
        candidate?.text ??
        candidate?.answer ??
        candidate?.message?.content ??
        candidate?.data?.output ??
        candidate?.data?.content ??
        candidate?.choices?.[0]?.message?.content ??
        ''
    ).trim();
  } else {
    text = (await resp.text()).trim();
  }

  if (!text) throw new Error('Empty response from Custom AI Agent');
  return {
    content: text,
    provider: 'custom_agent',
    model: `custom-agent:${agentCfg?.agentNameAr || 'external'}`,
  };
}

async function uagCallCloudflareAi({
  env,
  cfCfg,
  messages,
  imageDataUrl,
  visionPrompt,
  temperature,
  maxTokens,
  fetchImpl,
}) {
  const primaryChat = cfCfg?.chatModel || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
  const fallbackChat = '@cf/meta/llama-4-scout-17b-16e-instruct';
  const primaryVision = cfCfg?.visionModel || '@cf/meta/llama-4-scout-17b-16e-instruct';
  const fallbackVision = '@cf/meta/llama-3.2-11b-vision-instruct';

  // 1. Native Edge Worker Binding (`env.AI.run`)
  if (env?.AI && typeof env.AI.run === 'function') {
    if (imageDataUrl) {
      try {
        const res = await env.AI.run(primaryVision, {
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: visionPrompt || 'استخرج البيانات الموجودة في الصورة بدقة.' },
                { type: 'image_url', image_url: { url: imageDataUrl } },
              ],
            },
          ],
          temperature: 0.1,
          max_tokens: maxTokens,
        });
        const txt = String(res?.response || res?.choices?.[0]?.message?.content || '').trim();
        if (txt) return { content: txt, provider: 'cloudflare_ai', model: `cloudflare-ai:${primaryVision}` };
      } catch {
        // fallback to byte-array vision model
      }
      const parsedImg = uagParseImageDataUrl(imageDataUrl);
      if (parsedImg) {
        const bytes = Array.from(uagBase64ToBytes(parsedImg.base64Data));
        const vRes = await env.AI.run(fallbackVision, {
          prompt: visionPrompt || 'استخرج البيانات الموجودة في الصورة بدقة.',
          image: bytes,
          max_tokens: maxTokens,
        });
        const vTxt = String(vRes?.response || vRes?.description || '').trim();
        if (vTxt) return { content: vTxt, provider: 'cloudflare_ai', model: `cloudflare-ai:${fallbackVision}` };
      }
      throw new Error('Cloudflare Vision AI returned empty response');
    }

    const chatModels = primaryChat === fallbackChat ? [primaryChat] : [primaryChat, fallbackChat];
    for (const mdl of chatModels) {
      try {
        const res = await env.AI.run(mdl, {
          messages,
          temperature,
          max_tokens: maxTokens,
        });
        const txt = String(res?.response || res?.choices?.[0]?.message?.content || '').trim();
        if (txt) return { content: txt, provider: 'cloudflare_ai', model: `cloudflare-ai:${mdl}` };
      } catch {
        // try next
      }
    }
    throw new Error('Cloudflare Edge AI models failed');
  }

  // 2. REST API Fallback (Node / Vite Dev Server)
  const accountId = uagReadEnvStr(env, 'CLOUDFLARE_ACCOUNT_ID');
  const apiToken = uagReadEnvStr(env, 'CLOUDFLARE_API_TOKEN');
  if (!accountId || !apiToken || !/^[a-f0-9]{16,64}$/i.test(accountId)) {
    throw new Error('Cloudflare AI not configured');
  }

  if (imageDataUrl) {
    const res = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${primaryVision}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: visionPrompt || 'استخرج البيانات الموجودة في الصورة بدقة.' },
                { type: 'image_url', image_url: { url: imageDataUrl } },
              ],
            },
          ],
          temperature: 0.1,
          max_tokens: maxTokens,
        }),
        signal: AbortSignal.timeout(25000),
      }
    );
    if (res.ok) {
      const data = await res.json();
      const txt = String(data?.result?.response || data?.result?.choices?.[0]?.message?.content || '').trim();
      if (txt) return { content: txt, provider: 'cloudflare_ai', model: `cloudflare-ai:${primaryVision}` };
    }
    throw new Error('Cloudflare REST Vision failed');
  }

  for (const mdl of [primaryChat, fallbackChat]) {
    try {
      const res = await fetchImpl(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${mdl}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages, temperature, max_tokens: maxTokens }),
          signal: AbortSignal.timeout(20000),
        }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const txt = String(data?.result?.response || data?.result?.choices?.[0]?.message?.content || '').trim();
      if (txt) return { content: txt, provider: 'cloudflare_ai', model: `cloudflare-ai:${mdl}` };
    } catch {
      // try fallback
    }
  }
  throw new Error('Cloudflare REST AI failed');
}

async function uagCallOllama({ ollamaCfg, messages, temperature, maxTokens, fetchImpl }) {
  const baseUrl = String(ollamaCfg?.baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const model = ollamaCfg?.chatModel || 'qwen2.5:7b';
  const resp = await fetchImpl(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      options: { temperature, num_predict: maxTokens },
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}`);
  const data = await resp.json();
  const txt = String(data?.message?.content || '').trim();
  if (!txt) throw new Error('Empty Ollama response');
  return { content: txt, provider: 'ollama_local', model: `ollama:${data?.model || model}` };
}

async function uagDispatchToProvider({
  providerId,
  config,
  secrets,
  env,
  messages,
  imageDataUrl,
  visionPrompt,
  moduleId,
  companyId,
  persona,
  preferJson,
  overrideModel,
  fetchImpl = fetch,
}) {
  const isExternal = providerId !== 'cloudflare_ai' && providerId !== 'ollama_local';
  const preparedMessages = uagPrepareOutboundMessages(messages || [], config, isExternal, moduleId);
  const temperature = Number(config.temperature ?? 0.35);
  const maxTokens = imageDataUrl
    ? Math.max(1200, Number(config.maxOutputTokens || 1200))
    : Number(config.maxOutputTokens || 700);

  if (providerId === 'openai') {
    const pCfg = config.providers.openai || {};
    const apiKey = secrets.openai;
    const assistantId = String(pCfg.assistantId || '').trim();
    if (!imageDataUrl && assistantId.startsWith('asst_') && apiKey && !preferJson) {
      return uagCallOpenAiAssistant({
        apiKey,
        baseUrl: pCfg.baseUrl,
        assistantId,
        messages: preparedMessages,
        fetchImpl,
      });
    }
    return uagCallOpenAiCompatible({
      providerId: 'openai',
      apiKey,
      baseUrl: pCfg.baseUrl || 'https://api.openai.com/v1',
      model: overrideModel || (imageDataUrl ? pCfg.visionModel || pCfg.chatModel : pCfg.chatModel) || 'gpt-4o',
      messages: preparedMessages,
      imageDataUrl,
      visionPrompt,
      temperature,
      maxTokens,
      organizationId: pCfg.organizationId,
      preferJson,
      fetchImpl,
    });
  }

  if (providerId === 'anthropic') {
    const pCfg = config.providers.anthropic || {};
    return uagCallAnthropic({
      apiKey: secrets.anthropic,
      baseUrl: pCfg.baseUrl,
      model:
        overrideModel ||
        (imageDataUrl ? pCfg.visionModel || pCfg.chatModel : pCfg.chatModel) ||
        'claude-sonnet-4-20250514',
      messages: preparedMessages,
      imageDataUrl,
      visionPrompt,
      temperature,
      maxTokens,
      fetchImpl,
    });
  }

  if (providerId === 'gemini') {
    const pCfg = config.providers.gemini || {};
    return uagCallGemini({
      apiKey: secrets.gemini,
      baseUrl: pCfg.baseUrl,
      model:
        overrideModel ||
        (imageDataUrl ? pCfg.visionModel || pCfg.chatModel : pCfg.chatModel) ||
        'gemini-2.5-flash',
      messages: preparedMessages,
      imageDataUrl,
      visionPrompt,
      temperature,
      maxTokens,
      preferJson,
      fetchImpl,
    });
  }

  if (providerId === 'azure_openai') {
    const pCfg = config.providers.azure_openai || {};
    return uagCallAzureOpenAi({
      apiKey: secrets.azure_openai,
      endpointUrl: pCfg.endpointUrl,
      deploymentName:
        overrideModel ||
        (imageDataUrl ? pCfg.visionDeploymentName || pCfg.deploymentName : pCfg.deploymentName) ||
        'gpt-4o',
      apiVersion: pCfg.apiVersion,
      messages: preparedMessages,
      imageDataUrl,
      visionPrompt,
      temperature,
      maxTokens,
      fetchImpl,
    });
  }

  if (providerId === 'openai_compatible') {
    const pCfg = config.providers.openai_compatible || {};
    return uagCallOpenAiCompatible({
      providerId: 'openai_compatible',
      apiKey: secrets.openai_compatible,
      baseUrl: pCfg.baseUrl || 'https://api.deepseek.com/v1',
      model:
        overrideModel ||
        (imageDataUrl ? pCfg.visionModel || pCfg.chatModel : pCfg.chatModel) ||
        'deepseek-chat',
      messages: preparedMessages,
      imageDataUrl,
      visionPrompt,
      temperature,
      maxTokens,
      customHeaderName: pCfg.customHeaderName,
      preferJson,
      fetchImpl,
    });
  }

  if (providerId === 'custom_agent') {
    return uagCallCustomAgent({
      agentCfg: config.providers.custom_agent || {},
      apiKey: secrets.custom_agent,
      messages: preparedMessages,
      imageDataUrl,
      visionPrompt,
      moduleId,
      companyId,
      persona,
      fetchImpl,
    });
  }

  if (providerId === 'ollama_local') {
    return uagCallOllama({
      ollamaCfg: config.providers.ollama_local || {},
      messages: preparedMessages,
      temperature,
      maxTokens,
      fetchImpl,
    });
  }

  return uagCallCloudflareAi({
    env,
    cfCfg: config.providers.cloudflare_ai || {},
    messages: preparedMessages,
    imageDataUrl,
    visionPrompt,
    temperature,
    maxTokens,
    fetchImpl,
  });
}

/**
 * Unified Chat & Reasoning Entrypoint (used by `/api/ai-chat` across Edge & Dev).
 */
export async function executeUnifiedAiChat({
  messages,
  moduleId = 'copilot',
  companyId = 'SAF',
  persona = 'faris',
  preferJson = false,
  overrideProvider,
  overrideModel,
  env = {},
  customKvRead,
  fetchImpl = fetch,
}) {
  const { config, secrets } = await loadUnifiedAiRuntimeState(env, customKvRead);
  const primaryProvider =
    overrideProvider && UAG_VALID_PROVIDER_IDS.has(overrideProvider)
      ? overrideProvider
      : uagResolveTargetProvider(config, moduleId, false);

  try {
    const res = await uagDispatchToProvider({
      providerId: primaryProvider,
      config,
      secrets,
      env,
      messages,
      moduleId,
      companyId,
      persona,
      preferJson,
      overrideModel,
      fetchImpl,
    });
    return { ...res, fallbackUsed: false };
  } catch (primaryErr) {
    if (primaryProvider !== 'cloudflare_ai' && config.fallbackToCloudflareAi) {
      try {
        const fb = await uagDispatchToProvider({
          providerId: 'cloudflare_ai',
          config,
          secrets,
          env,
          messages,
          moduleId,
          companyId,
          persona,
          preferJson: false,
          fetchImpl,
        });
        return {
          ...fb,
          fallbackUsed: true,
          primaryError: String(primaryErr?.message || primaryErr).slice(0, 160),
        };
      } catch {
        // throw original primary error below
      }
    }
    throw primaryErr;
  }
}

export function buildStructuredDocumentVisionPrompt(documentType = 'auto') {
  if (documentType === 'candidates_sheet') {
    return [
      'استخرج جميع بيانات المرشحين أو المتقدمين أو الأسماء الموجودة في هذه الصورة بدقة كاملة (جدول أسماء، لقطة شاشة، أو سيرة ذاتية فردية).',
      'أعد النتيجة بصيغة JSON فقط بدون أي شرح إضافي:',
      '{"candidates":[{"candidateName":"","phone":"","email":"","jobTitle":"","department":"","nationality":"","nationalId":"","notes":""}]}',
    ].join('\n');
  }
  if (documentType === 'passport_or_cv') {
    return [
      'استخرج بيانات جواز السفر أو السيرة الذاتية للاستقدام من هذه الصورة بدقة عالية.',
      'أعد النتيجة بصيغة JSON فقط بالشكل التالي:',
      '{"fullNameEn":"","fullNameAr":"","passportNumber":"","nationalityAr":"","nationalityEn":"","dateOfBirthIso":"","passportExpiryDateIso":"","gender":"F","religionAr":"","maritalStatusAr":"","positionAr":"","monthlySalarySar":0,"experienceCountryAr":"","experienceYears":0}',
    ].join('\n');
  }
  if (documentType === 'musaned_contract') {
    return [
      'استخرج بيانات عقد استقدام منصة مساند من هذه الصورة بدقة عالية.',
      'أعد النتيجة بصيغة JSON فقط بالشكل التالي:',
      '{"contractNumber":"","visaNumber":"","clientNameAr":"","clientPhone":"","clientNationalId":"","workerNameEn":"","passportNumber":"","nationalityAr":"","professionAr":"","foreignAgencyName":"","totalContractAmountSar":0,"contractDateIso":""}',
    ].join('\n');
  }
  return [
    'افحص هذا المستند أو الفاتورة الضريبية أو السند المالي أو الكشف واستخرج كافة السجلات بدقة عالية.',
    'أعد النتيجة بصيغة JSON فقط بدون أي نص إضافي بالشكل التالي:',
    '{"documentCategory":"invoices|vouchers|clients|cvs|contracts|expenses","records":[{"referenceNo":"","partyName":"","taxNumber":"","dateIso":"","description":"","subtotal":0,"vatAmount":0,"totalAmount":0,"phone":"","nationality":"","passportNumber":""}]}',
  ].join('\n');
}

/**
 * Unified Multimodal Vision & OCR Entrypoint (used by `/api/ai-vision`, `/api/hr-extract-candidates-vision`, `/api/hr-verify-office-scene`).
 */
export async function executeUnifiedAiVision({
  imageDataUrl,
  visionPrompt,
  documentType = 'auto',
  moduleId = 'document_ocr',
  companyId = 'SAF',
  overrideProvider,
  overrideModel,
  env = {},
  customKvRead,
  fetchImpl = fetch,
}) {
  const { config, secrets } = await loadUnifiedAiRuntimeState(env, customKvRead);
  const primaryProvider =
    overrideProvider && UAG_VALID_PROVIDER_IDS.has(overrideProvider)
      ? overrideProvider
      : uagResolveTargetProvider(config, moduleId, true);

  const effectivePrompt = visionPrompt || buildStructuredDocumentVisionPrompt(documentType);

  try {
    const res = await uagDispatchToProvider({
      providerId: primaryProvider,
      config,
      secrets,
      env,
      messages: [
        {
          role: 'system',
          content: 'أنت محرك رؤية حاسوبية واستخلاص مستندات مؤسسي دقيق لمجموعة خالد السليم القابضة. أعد مخرجات JSON النظيفة المطلوبة بدقة.',
        },
      ],
      imageDataUrl,
      visionPrompt: effectivePrompt,
      moduleId,
      companyId,
      preferJson: true,
      overrideModel,
      fetchImpl,
    });
    return { ...res, fallbackUsed: false };
  } catch (primaryErr) {
    if (primaryProvider !== 'cloudflare_ai' && config.fallbackToCloudflareAi) {
      const fb = await uagDispatchToProvider({
        providerId: 'cloudflare_ai',
        config,
        secrets,
        env,
        messages: [],
        imageDataUrl,
        visionPrompt: effectivePrompt,
        moduleId,
        companyId,
        fetchImpl,
      });
      return {
        ...fb,
        fallbackUsed: true,
        primaryError: String(primaryErr?.message || primaryErr).slice(0, 160),
      };
    }
    throw primaryErr;
  }
}

/**
 * Live Connectivity Ping (`POST /api/ai-providers/test`) for testing saved or draft credentials/agents.
 */
export async function testUnifiedAiProviderConnection({
  providerId,
  draftConfig,
  draftApiKey,
  testPrompt,
  env = {},
  customKvRead,
  fetchImpl = fetch,
}) {
  const current = await loadUnifiedAiRuntimeState(env, customKvRead);
  const targetProvider = UAG_VALID_PROVIDER_IDS.has(providerId)
    ? providerId
    : current.config.activeProvider;
  const mergedCfg = uagMergeConfig({
    ...current.config,
    ...(draftConfig || {}),
    providers: {
      ...current.config.providers,
      ...(draftConfig?.providers || {}),
    },
  });
  const effectiveSecrets = { ...current.secrets };
  if (typeof draftApiKey === 'string' && draftApiKey.trim() && !draftApiKey.includes('••••')) {
    effectiveSecrets[targetProvider] = draftApiKey.trim();
  }

  const startedAt = Date.now();
  const res = await uagDispatchToProvider({
    providerId: targetProvider,
    config: mergedCfg,
    secrets: effectiveSecrets,
    env,
    messages: [
      {
        role: 'system',
        content: 'أنت مساعد الذكاء الاصطناعي المتصل بمنظومة مجموعة خالد السليم القابضة ERP. أجب بجملة عربية واحدة مختصرة تؤكد جاهزية الربط.',
      },
      {
        role: 'user',
        content:
          (typeof testPrompt === 'string' && testPrompt.trim().slice(0, 400)) ||
          'أكد جاهزية اتصال API مع منظومة خالد السليم في سطر واحد مختصر.',
      },
    ],
    moduleId: 'copilot',
    companyId: 'SAF',
    persona: 'faris',
    fetchImpl,
  });

  return {
    ok: true,
    provider: res.provider,
    model: res.model,
    latencyMs: Date.now() - startedAt,
    sampleReply: res.content,
  };
}

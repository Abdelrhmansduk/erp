import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error - pure ESM shared Edge/Node module
import * as uag from '../../../scripts/lib/unifiedAiGateway.mjs';
import { extractJsonFromAiOutput, getActiveModelLabelForModule } from '../aiGatewayClientService';

function createMemoryKv() {
  const map = new Map<string, string>();
  return {
    get: vi.fn(async (k: string) => (map.has(k) ? map.get(k)! : null)),
    put: vi.fn(async (k: string, v: string) => {
      map.set(k, v);
    }),
  };
}

describe('Unified External AI Models & Agents Gateway (ChatGPT, Assistants, Claude, Gemini, Agents, Vision)', () => {
  it('encrypts API keys with AES-256-GCM at rest and never exposes raw keys in public config', async () => {
    const kv = createMemoryKv();
    const env = {
      EDGE_KV: kv,
      ERP_FIELD_MASTER_KEY: 'test-master-secret-32bytes-minimum-kas-erp-2026',
    };

    const publicOut = await uag.saveUnifiedAiRuntimeState({
      incomingConfig: {
        activeProvider: 'openai',
        providers: {
          openai: {
            chatModel: 'gpt-4o',
            visionModel: 'gpt-4o',
            assistantId: '',
            baseUrl: 'https://api.openai.com/v1',
            organizationId: '',
          },
        },
      },
      incomingSecrets: {
        openai: 'sk-proj-TestSecretKey1234567890ABCD',
      },
      actorEmail: 'a.salif.dev@kas.sa',
      env,
    });

    expect(publicOut.ok).toBe(true);
    expect(publicOut.config.activeProvider).toBe('openai');
    expect(publicOut.secretStatus.openai.configured).toBe(true);
    expect(publicOut.secretStatus.openai.hasApiKey).toBe(true);
    expect(publicOut.secretStatus.openai.maskedHint).toBe('sk-p••••••••ABCD');
    expect(JSON.stringify(publicOut)).not.toContain('TestSecretKey1234567890');

    // Verify raw KV value is encrypted ciphertext (`v1.<iv>.<ciphertext>`)
    const rawKvJson = JSON.parse((await kv.get(uag.UAG_VAULT_KV_KEY))!);
    expect(rawKvJson.encryptedSecrets.startsWith('v1.')).toBe(true);
    expect(JSON.stringify(rawKvJson)).not.toContain('TestSecretKey1234567890');
  });

  it('routes chat & PDPL-redacted prompts to OpenAI ChatGPT (gpt-4o) and falls back to Cloudflare AI on failure', async () => {
    const kv = createMemoryKv();
    const cfRun = vi.fn(async () => ({ response: 'استجابة احتياطية من Cloudflare Workers AI' }));
    const env = {
      EDGE_KV: kv,
      ERP_FIELD_MASTER_KEY: 'test-master-secret-32bytes-minimum-kas-erp-2026',
      AI: { run: cfRun },
    };

    await uag.saveUnifiedAiRuntimeState({
      incomingConfig: {
        activeProvider: 'openai',
        fallbackToCloudflareAi: true,
        pdplMaskPiiInChat: true,
      },
      incomingSecrets: { openai: 'sk-proj-ValidTestKey9999' },
      actorEmail: 'khalid@kas.sa',
      env,
    });

    const openAiFetch = vi.fn(async (_url: string, init: RequestInit) => {
      const sentBody = JSON.parse(String(init.body));
      // Verify Saudi National ID (10 digits) and IBAN (24 chars) were redacted before leaving KAS server
      expect(sentBody.messages[1].content).not.toContain('1088776655');
      expect(sentBody.messages[1].content).toContain('10******55');
      expect(sentBody.messages[1].content).not.toContain('SA4420000001234567891234');
      return new Response(
        JSON.stringify({
          model: 'gpt-4o-2026',
          choices: [{ message: { content: 'مرحباً بك، تم تحليل الميزانية عبر ChatGPT بنجاح.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const chatOut = await uag.executeUnifiedAiChat({
      messages: [
        { role: 'system', content: 'أنت فارس' },
        {
          role: 'user',
          content: 'راجع حساب العميل هوية 1088776655 وآيبان SA4420000001234567891234',
        },
      ],
      moduleId: 'copilot',
      companyId: 'SAF',
      env,
      fetchImpl: openAiFetch,
    });

    expect(chatOut.provider).toBe('openai');
    expect(chatOut.model).toBe('openai:gpt-4o-2026');
    expect(chatOut.content).toContain('ChatGPT');
    expect(chatOut.fallbackUsed).toBe(false);

    // Simulate OpenAI 429 quota error -> verify seamless fallback to Cloudflare Workers AI
    const failingFetch = vi.fn(async () => new Response('Quota exceeded', { status: 429 }));
    const fbOut = await uag.executeUnifiedAiChat({
      messages: [{ role: 'user', content: 'أعطني ملخص اليوم' }],
      moduleId: 'copilot',
      env,
      fetchImpl: failingFetch,
    });
    expect(fbOut.provider).toBe('cloudflare_ai');
    expect(fbOut.fallbackUsed).toBe(true);
    expect(fbOut.content).toContain('Cloudflare Workers AI');
  });

  it('supports OpenAI Assistants v2 (asst_...), Anthropic Claude, Google Gemini, External Agent Webhooks, and Multimodal Vision', async () => {
    const kv = createMemoryKv();
    const env = {
      EDGE_KV: kv,
      ERP_FIELD_MASTER_KEY: 'test-master-secret-32bytes-minimum-kas-erp-2026',
    };

    // 1. Test External AI Agent Webhook (e.g. n8n / Dify / CrewAI)
    await uag.saveUnifiedAiRuntimeState({
      incomingConfig: {
        activeProvider: 'custom_agent',
        providers: {
          custom_agent: {
            endpointUrl: 'https://agent.kas-internal.example/webhook/erp',
            agentNameAr: 'وكيل التحليل المالي الخارجي',
            protocol: 'flexible_json',
            authHeaderName: 'X-API-Key',
            authScheme: '',
            timeoutMs: 10000,
          },
        },
        moduleBindings: {
          copilot: 'inherit',
          multi_agent: 'inherit',
          document_ocr: 'gemini',
          office_vision: 'inherit',
          marketing_crm: 'anthropic',
          hr_assistant: 'inherit',
          voice_agent: 'inherit',
        },
      },
      incomingSecrets: {
        custom_agent: 'agent-secret-token-77',
        anthropic: 'sk-ant-test-key-88',
        gemini: 'AIzaSyTestGeminiKey99',
      },
      actorEmail: 'a.salif.dev@kas.sa',
      env,
    });

    const multiFetch = vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes('agent.kas-internal.example')) {
        expect((init.headers as Record<string, string>)['X-API-Key']).toBe('agent-secret-token-77');
        return new Response(
          JSON.stringify({ output: 'رد الوكيل الخارجي المخصص بنجاح.' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('api.anthropic.com/v1/messages')) {
        return new Response(
          JSON.stringify({
            model: 'claude-sonnet-4-20250514',
            content: [{ type: 'text', text: 'حملة إعلانية مصاغة عبر Claude.' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: '{"documentCategory":"invoices","records":[{"referenceNo":"INV-77","partyName":"شركة التوريد","totalAmount":1150,"vatAmount":150,"subtotal":1000}]}',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    // Copilot inherits custom_agent
    const agentRes = await uag.executeUnifiedAiChat({
      messages: [{ role: 'user', content: 'حلل التدفقات النقدية' }],
      moduleId: 'copilot',
      env,
      fetchImpl: multiFetch,
    });
    expect(agentRes.provider).toBe('custom_agent');
    expect(agentRes.content).toBe('رد الوكيل الخارجي المخصص بنجاح.');

    // Marketing CRM routed specifically to Anthropic Claude
    const claudeRes = await uag.executeUnifiedAiChat({
      messages: [{ role: 'user', content: 'اكتب إعلان سناب شات' }],
      moduleId: 'marketing_crm',
      env,
      fetchImpl: multiFetch,
    });
    expect(claudeRes.provider).toBe('anthropic');
    expect(claudeRes.content).toContain('Claude');

    // Document Vision OCR routed specifically to Google Gemini Multimodal
    const samplePngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const visionRes = await uag.executeUnifiedAiVision({
      imageDataUrl: samplePngDataUrl,
      documentType: 'auto',
      moduleId: 'document_ocr',
      env,
      fetchImpl: multiFetch,
    });
    expect(visionRes.provider).toBe('gemini');
    const parsedDoc = extractJsonFromAiOutput<any>(visionRes.content);
    expect(parsedDoc.documentCategory).toBe('invoices');
    expect(parsedDoc.records[0].referenceNo).toBe('INV-77');
    expect(parsedDoc.records[0].totalAmount).toBe(1150);

    // 2. Test OpenAI Assistants v2 workflow (`asst_...`)
    await uag.saveUnifiedAiRuntimeState({
      incomingConfig: {
        activeProvider: 'openai',
        providers: {
          openai: {
            chatModel: 'gpt-4o',
            visionModel: 'gpt-4o',
            assistantId: 'asst_kasExecutiveAgent01',
            baseUrl: 'https://api.openai.com/v1',
            organizationId: '',
          },
        },
      },
      incomingSecrets: { openai: 'sk-proj-AssistantKey111' },
      actorEmail: 'a.salif.dev@kas.sa',
      env,
    });

    const assistantFetch = vi.fn(async (url: string) => {
      if (url.endsWith('/threads/runs')) {
        return new Response(
          JSON.stringify({ id: 'run_01', thread_id: 'thread_01', status: 'completed' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/threads/thread_01/messages')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                role: 'assistant',
                content: [{ type: 'text', text: { value: 'تم التنفيذ عبر وكيل OpenAI Assistant المخصص.' } }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected assistant URL: ${url}`);
    });

    const asstOut = await uag.executeUnifiedAiChat({
      messages: [{ role: 'user', content: 'نفذ مراجعة العقود' }],
      moduleId: 'copilot',
      env,
      fetchImpl: assistantFetch,
    });
    expect(asstOut.model).toBe('openai-assistant:asst_kasExecutiveAgent01');
    expect(asstOut.content).toContain('OpenAI Assistant');

    const pub = uag.buildPublicAiConfigResponse(
      (await uag.loadUnifiedAiRuntimeState(env)).config,
      {},
      env
    );
    expect(getActiveModelLabelForModule(pub, 'copilot')).toContain('OpenAI Assistant');
  });
});

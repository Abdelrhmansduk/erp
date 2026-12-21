import { describe, expect, it, vi } from 'vitest';
import {
  formatPdplSafeWhatsAppText,
  handleRecruitmentVoiceGateway,
  resolveVoiceCompanyFromDid,
  verifyVoiceWebhookHmac,
} from '../../../scripts/lib/recruitmentVoiceGateway.mjs';

const MONDAY_11AM_RIYADH = Date.parse('2026-11-30T08:00:00Z');
const FRIDAY_NOON_RIYADH = Date.parse('2026-11-27T09:00:00Z');

async function signHmacHex(rawBody: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

describe('Phase 2 Recruitment Voice Gateway — Unifonic SIP & WhatsApp Cloud API', () => {
  it('returns non-secret readiness and webhook URLs on GET /api/voice-agent/status', async () => {
    const res = await handleRecruitmentVoiceGateway({
      method: 'GET',
      pathname: '/api/voice-agent/status',
      origin: 'https://kas-erp.com',
      unifonicAppSid: 'uf_app_demo_flag',
      unifonicVoiceSecret: 'whsec_test',
      callerIds: { SAF: '+966112223333', TOP: '', YAQ: '', DAR: '' },
      nowMs: MONDAY_11AM_RIYADH,
    });

    expect(res.status).toBe(200);
    expect(res.jsonBody.ok).toBe(true);
    expect(res.jsonBody.provider).toBe('unifonic_voice');
    expect(res.jsonBody.unifonicConfigured).toBe(true);
    expect(res.jsonBody.companyCallerIdsConfigured.SAF).toBe(true);
    expect(res.jsonBody.cstOutboundWindow.allowed).toBe(true);
    expect(JSON.stringify(res.jsonBody)).not.toContain('uf_app_demo_flag');
    expect(JSON.stringify(res.jsonBody)).not.toContain('whsec_test');
  });

  it('verifies valid HMAC-SHA256 Unifonic webhook signatures and rejects forged payloads', async () => {
    const rawBody = JSON.stringify({ from: '0551234567', to: '+966112223333', callSid: 'UC-1' });
    const secret = 'test_webhook_hmac_secret';
    const validSig = await signHmacHex(rawBody, secret);

    expect(await verifyVoiceWebhookHmac(rawBody, secret, validSig)).toBe(true);
    expect(await verifyVoiceWebhookHmac(rawBody, secret, `sha256=${validSig}`)).toBe(true);
    expect(await verifyVoiceWebhookHmac(rawBody, secret, 'deadbeef')).toBe(false);

    const rejected = await handleRecruitmentVoiceGateway({
      method: 'POST',
      pathname: '/api/voice-agent/unifonic/inbound',
      rawBody,
      body: JSON.parse(rawBody),
      headers: { 'x-unifonic-signature': 'invalid_sig' },
      unifonicVoiceSecret: secret,
    });
    expect(rejected.status).toBe(401);

    const accepted = await handleRecruitmentVoiceGateway({
      method: 'POST',
      pathname: '/api/voice-agent/unifonic/inbound',
      origin: 'https://kas-erp.com',
      rawBody,
      body: JSON.parse(rawBody),
      headers: { 'x-unifonic-signature': validSig },
      callerIds: { SAF: '+966112223333', TOP: '+966114445555' },
      unifonicVoiceSecret: secret,
    });
    expect(accepted.status).toBe(200);
    expect(accepted.jsonBody.companyId).toBe('SAF');
    expect(accepted.jsonBody.actions[0].action).toBe('gather');
    expect(accepted.jsonBody.actions[0].prompt).toContain('مسجلة');
  });

  it('maps DID numbers strictly to subsidiary companies and never to KAS', () => {
    const callerIds = { SAF: '966112223333', TOP: '966114445555', YAQ: '966116667777' };
    expect(resolveVoiceCompanyFromDid('+966114445555', callerIds)).toBe('TOP');
    expect(resolveVoiceCompanyFromDid('0116667777', callerIds)).toBe('YAQ');
    expect(resolveVoiceCompanyFromDid('KAS', callerIds)).toBe('SAF');
  });

  it('handles Unifonic speech gather turn: switches to Faris for drivers and dispatches WhatsApp Cloud cards', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      if (String(url).includes('/rest/v1/cvs')) {
        return new Response(
          JSON.stringify([
            {
              id: 'cv-drv-1',
              company_id: 'SAF',
              cv_code: 'CV-DRV-77',
              maid_name: 'Rajesh Kumar',
              nationality: 'الهند',
              job: 'سائق خاص',
              type: 'استقدام',
              status: 'متاح',
              experience_years: 6,
              salary: 1800,
              skills: ['قيادة'],
              passport_number: 'Z8877665',
            },
          ]),
          { status: 200 }
        );
      }
      if (String(url).includes('/rest/v1/ai_voice_dnc_list')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (String(url).includes('graph.facebook.com')) {
        return new Response(JSON.stringify({ messages: [{ id: 'wamid.HBgM123' }] }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    // Override global fetch briefly for internal Supabase + Graph calls
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    try {
      const res = await handleRecruitmentVoiceGateway({
        method: 'POST',
        pathname: '/api/voice-agent/unifonic/gather',
        searchParams: new URLSearchParams('companyId=SAF&callSid=UC-DRV-1'),
        body: {
          from: '0551234567',
          speechResult: 'أبغى استقدام سائق خاص من الهند',
        },
        supabaseUrl: 'https://example.supabase.co',
        serviceKey: 'service_test',
        whatsappAccessToken: 'wa_tok',
        whatsappPhoneNumberId: '10998877',
        fetchImpl: mockFetch,
        nowMs: MONDAY_11AM_RIYADH,
      });

      expect(res.status).toBe(200);
      expect(res.jsonBody.persona).toBe('faris');
      expect(res.jsonBody.outcome).toBe('matched');
      expect(res.jsonBody.whatsappDispatched).toBe(true);
      expect(res.jsonBody.actions[0].voice).toBe('ar-SA-HamedNeural');

      const waCall = mockFetch.mock.calls.find((c) => String(c[0]).includes('graph.facebook.com'));
      expect(waCall).toBeTruthy();
      const waPayload = JSON.parse((waCall as unknown as [string, RequestInit])[1].body as string);
      expect(waPayload.text.body).toContain('CV-DRV-77');
      expect(waPayload.text.body).not.toContain('Z8877665');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('enforces CST Friday block and launches outbound Unifonic calls during allowed hours', async () => {
    const blockedFri = await handleRecruitmentVoiceGateway({
      method: 'POST',
      pathname: '/api/voice-agent/unifonic/outbound-dial',
      body: { companyId: 'SAF', phone: '0551234567' },
      unifonicAppSid: 'uf_sid',
      callerIds: { SAF: '966112223333' },
      nowMs: FRIDAY_NOON_RIYADH,
    });
    expect(blockedFri.status).toBe(403);
    expect(blockedFri.jsonBody.code).toBe('CST_WINDOW_BLOCKED');

    const mockDialFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ callSid: 'UNIFONIC-LIVE-9001' }), { status: 200 });
    });

    const dialOk = await handleRecruitmentVoiceGateway({
      method: 'POST',
      pathname: '/api/voice-agent/unifonic/outbound-dial',
      origin: 'https://kas-erp.com',
      body: { companyId: 'SAF', phone: '0551234567', leadId: 'LD-55' },
      unifonicAppSid: 'uf_sid',
      callerIds: { SAF: '966112223333' },
      fetchImpl: mockDialFetch,
      nowMs: MONDAY_11AM_RIYADH,
    });
    expect(dialOk.status).toBe(200);
    expect(dialOk.jsonBody.ok).toBe(true);
    expect(dialOk.jsonBody.callSid).toBe('UNIFONIC-LIVE-9001');
  });

  it('verifies Meta WhatsApp webhook challenge and strips PII in formatPdplSafeWhatsAppText', async () => {
    const challengeRes = await handleRecruitmentVoiceGateway({
      method: 'GET',
      pathname: '/api/voice-agent/whatsapp/webhook',
      searchParams: new URLSearchParams(
        'hub.mode=subscribe&hub.verify_token=kas_verify_2026&hub.challenge=987654321'
      ),
      whatsappVerifyToken: 'kas_verify_2026',
    });
    expect(challengeRes.status).toBe(200);
    expect(challengeRes.rawBody).toBe('987654321');

    const cardText = formatPdplSafeWhatsAppText(
      [
        {
          cv: {
            id: '1',
            cv_code: 'CV-109',
            maid_name: 'Maria Passport E9988776',
            nationality: 'الفلبين',
            job: 'عاملة منزلية',
            experience_years: 4,
            salary: 1500,
          },
          score: 94,
        },
      ],
      'SAF'
    );
    expect(cardText).toContain('CV-109');
    expect(cardText).toContain('\u20C1');
    expect(cardText).not.toContain('E9988776');
  });

  it('returns HTTP 200 with wa_web fallback metadata (never 503) when WhatsApp Cloud API is unconfigured', async () => {
    const res = await handleRecruitmentVoiceGateway({
      method: 'POST',
      pathname: '/api/voice-agent/whatsapp/send-cards',
      body: {
        companyId: 'SAF',
        phone: '0551234567',
        messageText: 'دعوة معاينة وظيفية',
      },
      whatsappAccessToken: '',
      whatsappPhoneNumberId: '',
    });

    expect(res.status).toBe(200);
    expect(res.jsonBody.ok).toBe(false);
    expect(res.jsonBody.configured).toBe(false);
    expect(res.jsonBody.fallbackMode).toBe('wa_web');
    expect(res.jsonBody.code).toBe('WHATSAPP_NOT_CONFIGURED');
  });

  it('executes E2E inbound reception and outbound dial diagnostic for 0543389314 on POST /api/voice-agent/test-call-flow', async () => {
    const res = await handleRecruitmentVoiceGateway({
      method: 'POST',
      pathname: '/api/voice-agent/test-call-flow',
      body: {
        companyId: 'SAF',
        phone: '0543389314',
        persistAudit: false,
      },
      salesTransferNumbers: {
        SAF: '+966543389314',
        TOP: '+966543389314',
        YAQ: '+966543389314',
        DAR: '+966543389314',
      },
      nowMs: MONDAY_11AM_RIYADH,
    });

    expect(res.status).toBe(200);
    expect(res.jsonBody.ok).toBe(true);
    expect(res.jsonBody.companyId).toBe('SAF');
    expect(res.jsonBody.phoneMasked).toBe('+9665•••••314');
    expect(res.jsonBody.inboundTest.ok).toBe(true);
    expect(res.jsonBody.inboundTest.warmTransferConfigured).toBe(true);
    expect(res.jsonBody.inboundTest.warmTransferMasked).toBe('+9665•••••314');
    expect(res.jsonBody.outboundTest.cstAllowed).toBe(true);
    expect(res.jsonBody.outboundTest.pstnStatusCode).toBe('UNIFONIC_NOT_CONFIGURED');
    expect(JSON.stringify(res.jsonBody)).not.toContain('0543389314');
    expect(JSON.stringify(res.jsonBody)).not.toContain('966543389314');
  });
});

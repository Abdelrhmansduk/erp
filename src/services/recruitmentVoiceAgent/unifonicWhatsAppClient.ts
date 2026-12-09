import { buildWhatsAppCardsMessage } from './voiceCallLogService';
import type { CvMatchResult } from './types';

export interface VoiceGatewayStatusResponse {
  ok: boolean;
  provider: 'unifonic_voice';
  unifonicConfigured: boolean;
  webhookSignatureProtected: boolean;
  whatsappCloudConfigured: boolean;
  cstOutboundWindow: {
    allowed: boolean;
    riyadhDayOfWeek: number;
    riyadhHour: number;
    reasonAr: string;
  };
  companyCallerIdsConfigured: Record<'SAF' | 'TOP' | 'YAQ' | 'DAR', boolean>;
  endpoints: {
    inboundWebhook: string;
    gatherWebhook: string;
    statusWebhook: string;
    outboundDial: string;
    whatsappSendCards: string;
    whatsappWebhook: string;
  };
}

export interface UnifonicOutboundDialResponse {
  ok: boolean;
  provider?: string;
  companyId?: string;
  callSid?: string;
  callerPhoneMasked?: string;
  code?: string;
  messageAr?: string;
}

export interface WhatsAppCloudSendResponse {
  ok: boolean;
  provider?: string;
  messageId?: string | null;
  recipientMasked?: string;
  code?: string;
  messageAr?: string;
}

/**
 * Queries `/api/voice-agent/status` for Unifonic & WhatsApp Cloud API live readiness.
 */
export async function fetchVoiceGatewayStatus(): Promise<VoiceGatewayStatusResponse | null> {
  try {
    const resp = await fetch('/api/voice-agent/status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as VoiceGatewayStatusResponse;
    return data?.ok ? data : null;
  } catch {
    return null;
  }
}

/**
 * Triggers a live CST & DNC-gated outbound Unifonic call via `/api/voice-agent/unifonic/outbound-dial`.
 */
export async function triggerUnifonicOutboundCall(params: {
  companyId: string;
  phone: string;
  leadId?: string;
}): Promise<UnifonicOutboundDialResponse> {
  try {
    const resp = await fetch('/api/voice-agent/unifonic/outbound-dial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await resp.json().catch(() => ({}))) as Partial<UnifonicOutboundDialResponse>;
    return {
      ...data,
      ok: Boolean(resp.ok && data.ok),
    };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_UNAVAILABLE',
      messageAr: 'تعذر الوصول لبوابة الاتصال السحابية حالياً.',
    };
  }
}

/**
 * Sends PDPL-safe CV cards directly through Meta WhatsApp Cloud API (`/api/voice-agent/whatsapp/send-cards`).
 */
export async function sendWhatsAppCvCardsViaCloudApi(params: {
  companyId: string;
  phone: string;
  matches: CvMatchResult[];
}): Promise<WhatsAppCloudSendResponse> {
  const messageText = buildWhatsAppCardsMessage(params.matches, params.companyId);
  try {
    const resp = await fetch('/api/voice-agent/whatsapp/send-cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyId: params.companyId,
        phone: params.phone,
        messageText,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as Partial<WhatsAppCloudSendResponse>;
    return {
      ...data,
      ok: Boolean(resp.ok && data.ok),
    };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_UNAVAILABLE',
      messageAr: 'تعذر الاتصال ببوابة WhatsApp Cloud API.',
    };
  }
}

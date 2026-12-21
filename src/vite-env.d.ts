/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_SENTRY_DSN?: string;
  readonly VITE_GEMINI_API_KEY?: string;
  readonly MODE: string;
  readonly DEV: boolean;
  readonly PROD: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*recruitmentVoiceGateway.mjs' {
  export function voiceNormalizeAr(input: string | null | undefined): string;
  export function voiceNormalizeSaudiMobile(raw: string | null | undefined): string | null;
  export function voiceMaskPhone(raw: string | null | undefined): string;
  export function voiceHashPhone(raw: string | null | undefined): Promise<string>;
  export function voiceSanitizeTextForPdpl(text: string | null | undefined): string;
  export function evaluateCstOutboundWindowServer(nowMs?: number): {
    allowed: boolean;
    riyadhDayOfWeek: number;
    riyadhHour: number;
    reasonAr: string;
  };
  export function verifyVoiceWebhookHmac(
    rawBody: string,
    secret: string,
    providedSignature: string
  ): Promise<boolean>;
  export function resolveVoiceCompanyFromDid(
    didOrHint: string | null | undefined,
    callerIdsByCompany?: Record<string, string>
  ): string;
  export function formatPdplSafeWhatsAppText(
    matches: Array<{ cv: Record<string, unknown>; score: number }>,
    companyId?: string
  ): string;
  export function handleRecruitmentVoiceGateway(ctx: Record<string, unknown>): Promise<{
    status: number;
    rawBody?: string;
    headers?: Record<string, string>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jsonBody?: any;
  }>;
}

declare module '*webrtcSoftphoneGateway.mjs' {
  export function webrtcNormalizeSaudiPhone(raw: string | null | undefined): string | null;
  export function webrtcMaskSaudiPhone(raw: string | null | undefined): string;
  export function resetWebrtcMemoryForTests(): void;
  export function handleWebrtcSoftphoneGateway(ctx: Record<string, unknown>): Promise<{
    status: number;
    headers?: Record<string, string>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jsonBody?: any;
  }>;
}

declare module '*gsmAndroidGateway.mjs' {
  export function gsmNormalizeSaudiPhone(raw: string | null | undefined): string | null;
  export function gsmMaskPhone(raw: string | null | undefined): string;
  export function resetGsmGatewayMemoryForTests(): void;
  export function handleGsmAndroidGateway(ctx: Record<string, unknown>): Promise<{
    status: number;
    headers?: Record<string, string>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jsonBody?: any;
  }>;
}

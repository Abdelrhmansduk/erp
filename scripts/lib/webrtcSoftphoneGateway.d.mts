export interface WebrtcSoftphoneGatewayContext {
  method: string;
  pathname: string;
  searchParams?: URLSearchParams;
  body?: unknown;
  bodyText?: string;
  isAuthenticatedErp?: boolean;
  edgeDb?: unknown;
  supabaseUrl?: string;
  supabaseServiceKey?: string;
  nowMs?: number;
  [key: string]: unknown;
}

export interface WebrtcSoftphoneGatewayResponse {
  status: number;
  headers?: Record<string, string>;
  jsonBody: Record<string, any>;
}

export function webrtcNormalizeSaudiPhone(raw: unknown): string | null;
export function webrtcMaskSaudiPhone(raw: unknown): string;
export function resetWebrtcMemoryForTests(): void;
export function handleWebrtcSoftphoneGateway(
  ctx: WebrtcSoftphoneGatewayContext
): Promise<WebrtcSoftphoneGatewayResponse>;

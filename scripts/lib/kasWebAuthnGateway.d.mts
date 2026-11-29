export interface KasWebAuthnGatewayInput {
  method: string;
  pathname: string;
  origin: string;
  hostname: string;
  ip?: string;
  colo?: string;
  body?: Record<string, unknown>;
  authHeader?: string;
  kv?: {
    get: (key: string) => Promise<string | null>;
    put: (key: string, value: string, opts?: { expirationTtl?: number }) => Promise<void>;
    delete: (key: string) => Promise<void>;
  } | null;
  supabaseUrl?: string;
  serviceKey?: string;
  hashes?: Record<string, string>;
  verifyPasswordFn?:
    | ((hashes: Record<string, string>, email: string, password: string) => Promise<boolean> | boolean)
    | null;
  resendApiKey?: string;
  resendFromEmail?: string;
}

export interface KasWebAuthnGatewayResult {
  status: number;
  body: Record<string, unknown>;
}

export function handleKasWebAuthnGateway(
  input: KasWebAuthnGatewayInput
): Promise<KasWebAuthnGatewayResult>;

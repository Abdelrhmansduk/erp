export function isAllowedAiOrigin(origin: string): boolean;
export function sanitizeAiMessages(messages: unknown[]): Array<{ role: string; content: string }> | null;
export function verifyEdgeDpopProof(params: {
  dpopHeader: string;
  method: string;
  requestUrl: string;
  expectedAccessToken?: string;
  kv?: unknown;
  nowEpochSeconds?: number;
}): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  jkt?: string;
  jti?: string;
  iat?: number;
}>;
export function handleEdgeFieldVaultAction(params: {
  masterSecret: string;
  action: 'protect' | 'reveal' | 'blind_index' | string;
  companyId: string;
  fields: Record<string, string>;
}): Promise<{
  ok: boolean;
  status: number;
  companyId?: string;
  results?: Record<string, { ciphertext?: string; blindIndex?: string; plaintext?: string }>;
  error?: string;
}>;
declare const worker: {
  fetch(request: Request, env: unknown, ctx: unknown): Promise<Response>;
  email?(message: unknown, env: unknown, ctx: unknown): Promise<void>;
};
export default worker;

export function buildDeviceRpc(body: Record<string, unknown>): {
  rpcName?: string;
  rpcArgs?: Record<string, unknown>;
  error?: string;
  status?: number;
};

export function handleDeviceClaimAction(
  body: Record<string, unknown>,
  supabaseUrl: string,
  serviceKey: string,
  clientIp?: string
): Promise<{ status: number; payload: { ok: boolean; data?: Record<string, unknown>; error?: string } } | null>;

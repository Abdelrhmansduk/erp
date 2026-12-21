export function buildAdminRpc(
  body: Record<string, unknown>,
  actorArgs: Record<string, unknown>
): { rpcName?: string; rpcArgs?: Record<string, unknown>; error?: string; status?: number };

export function handleApproveDeviceClaim(
  body: Record<string, unknown>,
  actorArgs: Record<string, unknown>,
  supabaseUrl: string,
  serviceKey: string
): Promise<{ status: number; payload: Record<string, unknown> }>;

export function handleHospitalityHttpRequest(req: unknown, res: unknown): Promise<void>;

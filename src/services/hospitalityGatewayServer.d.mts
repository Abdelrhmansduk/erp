export function buildAdminRpc(
  body: Record<string, unknown>,
  actorArgs: Record<string, unknown>
): { rpcName?: string; rpcArgs?: Record<string, unknown>; error?: string; status?: number };

export function handleHospitalityHttpRequest(req: unknown, res: unknown): Promise<void>;

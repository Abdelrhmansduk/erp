export interface GsmGatewayDevicePermissions {
  callPhone?: boolean;
  answerCalls?: boolean;
  readPhoneState?: boolean;
  recordAudio?: boolean;
  overlay?: boolean;
}

export interface GsmGatewayActiveCall {
  callSid: string;
  remotePhoneMasked: string;
  remotePhone?: string;
  direction: 'inbound' | 'outbound';
}

export interface GsmGatewayDeviceTelemetry {
  deviceId: string;
  online: boolean;
  simPhoneMasked: string;
  deviceModel: string | null;
  chipset: string | null;
  appVersion?: string | null;
  permissions?: GsmGatewayDevicePermissions | null;
  activeCall?: GsmGatewayActiveCall | null;
  recentLogs?: string[];
  rootGranted: boolean;
  audioMode: 'pc_acoustic_bridge' | 'root_incall_hal' | 'root_adaptive' | 'speaker_half_duplex' | string;
  batteryPct: number;
  callState: string;
  lastSeenMs: number;
}

export interface GsmGatewayRecentCommand {
  commandId: string;
  targetPhoneMasked: string;
  status: string;
  persona: string;
  createdAtMs: number;
  dispatchedAtMs: number | null;
}

export interface GsmGatewayStatusResponse {
  ok: boolean;
  companyId: string;
  latestApkVersion?: string;
  apkDownloadUrl: string;
  gateway: GsmGatewayDeviceTelemetry | null;
  recentCommands: GsmGatewayRecentCommand[];
}

export interface GsmGatewayIssueTokenResponse {
  ok: boolean;
  companyId?: string;
  simPhoneMasked?: string;
  pairingCode?: string;
  qrPayload?: string;
  error?: string;
}

export interface GsmGatewayEnqueueDialResponse {
  ok: boolean;
  commandId?: string;
  companyId?: string;
  targetPhoneMasked?: string;
  gatewayOnline?: boolean;
  messageAr?: string;
  error?: string;
}

export async function fetchGsmGatewayStatus(
  companyId: string
): Promise<GsmGatewayStatusResponse | null> {
  try {
    const resp = await fetch(
      `/api/gsm-gateway/status?companyId=${encodeURIComponent(companyId)}`,
      {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as GsmGatewayStatusResponse;
    return data?.ok ? data : null;
  } catch {
    return null;
  }
}

export async function issueGsmGatewayPairingToken(params: {
  companyId: string;
  simPhone: string;
}): Promise<GsmGatewayIssueTokenResponse> {
  try {
    const resp = await fetch('/api/gsm-gateway/issue-token', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await resp.json().catch(() => ({}))) as Partial<GsmGatewayIssueTokenResponse>;
    return {
      ...data,
      ok: Boolean(resp.ok && data.ok),
    };
  } catch {
    return { ok: false, error: 'تعذر إصدار رمز ربط الهاتف المروت.' };
  }
}

export async function enqueueGsmOutboundCall(params: {
  companyId: string;
  phone: string;
  persona?: 'faris' | 'noura';
  leadId?: string;
}): Promise<GsmGatewayEnqueueDialResponse> {
  try {
    const resp = await fetch('/api/gsm-gateway/enqueue-dial', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await resp.json().catch(() => ({}))) as Partial<GsmGatewayEnqueueDialResponse>;
    return {
      ...data,
      ok: Boolean(resp.ok && data.ok),
    };
  } catch {
    return { ok: false, messageAr: 'تعذر إرسال أمر الاتصال لبوابة الهاتف المروت.' };
  }
}

export async function enqueueGsmHangup(companyId: string): Promise<boolean> {
  try {
    const resp = await fetch('/api/gsm-gateway/enqueue-dial', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, action: 'hangup' }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

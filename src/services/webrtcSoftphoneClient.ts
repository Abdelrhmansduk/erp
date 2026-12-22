/**
 * Free Browser-to-Mobile WebRTC Softphone Engine & Web Audio Ringtone Synthesizer
 * -------------------------------------------------------------------------------
 * Uses free Cloudflare & Google STUN servers (`stun:stun.cloudflare.com:3478`,
 * `stun:stun.l.google.com:19302`) and first-party Cloudflare Edge D1 signaling
 * (`/api/webrtc-phone/*`) for zero-cost, real-time two-way HD voice calls between
 * the ERP workspace and any mobile phone (`iOS Safari 16.4+` & `Android Chrome`).
 */

export interface WebrtcIncomingCallPayload {
  callId: string;
  companyId: string;
  phoneMasked: string;
  direction: 'inbound' | 'outbound';
  callerLabel: string | null;
  offerSdp: string;
  callerCandidates: RTCIceCandidateInit[];
  createdAtMs: number;
}

export interface WebrtcInboxResponse {
  ok: boolean;
  role: 'erp' | 'phone';
  companyId?: string;
  phoneMasked?: string;
  watchedPhoneMasked?: string | null;
  phoneOnline?: boolean;
  erpOnline?: boolean;
  incomingCall: WebrtcIncomingCallPayload | null;
}

export interface WebrtcSessionState {
  callId: string;
  companyId: string;
  phoneMasked: string;
  direction: 'inbound' | 'outbound';
  status: 'ringing' | 'connected' | 'ended';
  answerSdp: string | null;
  callerCandidates: RTCIceCandidateInit[];
  calleeCandidates: RTCIceCandidateInit[];
  endedReason: string | null;
  createdAtMs: number;
  connectedAtMs: number | null;
}

const FREE_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

let sharedAudioCtx: AudioContext | null = null;
let toneIntervalId: number | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export async function unlockSoftphoneAudio(): Promise<boolean> {
  const ctx = getAudioCtx();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.02);
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

function playDualToneBurst(freqA: number, freqB: number, durationSec: number, gainPeak = 0.14): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  try {
    const now = ctx.currentTime;
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const gain = ctx.createGain();

    oscA.type = 'sine';
    oscB.type = 'sine';
    oscA.frequency.setValueAtTime(freqA, now);
    oscB.frequency.setValueAtTime(freqB, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.03);
    gain.gain.setValueAtTime(gainPeak, now + Math.max(0.04, durationSec - 0.04));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    oscA.connect(gain);
    oscB.connect(gain);
    gain.connect(ctx.destination);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + durationSec + 0.02);
    oscB.stop(now + durationSec + 0.02);
  } catch {
    // Ignore audio context errors when browser tab has not interacted yet
  }
}

export function stopSoftphoneTones(): void {
  if (toneIntervalId !== null && typeof window !== 'undefined') {
    window.clearInterval(toneIntervalId);
    toneIntervalId = null;
  }
  try {
    navigator.vibrate?.(0);
  } catch {
    // ignore
  }
}

export function startIncomingRingtone(): void {
  stopSoftphoneTones();
  const triggerCadence = () => {
    playDualToneBurst(440, 480, 0.42, 0.18);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => playDualToneBurst(440, 480, 0.42, 0.18), 550);
    }
    try {
      navigator.vibrate?.([350, 180, 350]);
    } catch {
      // ignore on desktop/iOS
    }
  };
  triggerCadence();
  if (typeof window !== 'undefined') {
    toneIntervalId = window.setInterval(triggerCadence, 2600);
  }
}

export function startOutboundRingback(): void {
  stopSoftphoneTones();
  const triggerCadence = () => {
    playDualToneBurst(425, 450, 0.85, 0.09);
  };
  triggerCadence();
  if (typeof window !== 'undefined') {
    toneIntervalId = window.setInterval(triggerCadence, 3200);
  }
}

export async function pollSoftphoneInbox(params: {
  role: 'erp' | 'phone';
  companyId: string;
  phone?: string;
}): Promise<WebrtcInboxResponse | null> {
  if (
    typeof window !== 'undefined' &&
    (window as unknown as { __KAS_PAGE_UNLOADING__?: boolean }).__KAS_PAGE_UNLOADING__
  ) {
    return null;
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return null;
  }
  try {
    const qs = new URLSearchParams({
      role: params.role,
      companyId: params.companyId,
    });
    if (params.phone) qs.set('phone', params.phone);
    const resp = await fetch(`/api/webrtc-phone/inbox?${qs.toString()}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as WebrtcInboxResponse;
    return data?.ok ? data : null;
  } catch {
    return null;
  }
}

export async function fetchSoftphoneSession(callId: string): Promise<WebrtcSessionState | null> {
  try {
    const resp = await fetch(`/api/webrtc-phone/session?callId=${encodeURIComponent(callId)}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { ok?: boolean; call?: WebrtcSessionState };
    return data?.ok && data.call ? data.call : null;
  } catch {
    return null;
  }
}

export async function hangupSoftphoneCall(callId: string, reason = 'completed'): Promise<void> {
  try {
    await fetch('/api/webrtc-phone/hangup', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callId, reason }),
    });
  } catch {
    // ignore network teardown errors
  }
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 1700): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    pc.addEventListener('icegatheringstatechange', onState);
    globalThis.setTimeout(finish, timeoutMs);
  });
}

export class ActiveWebrtcVoiceSession {
  public readonly callId: string;
  private pc: RTCPeerConnection;
  private localStream: MediaStream;
  private remoteAudioEl: HTMLAudioElement | null = null;
  private appliedRemoteCandidates = new Set<string>();
  private closed = false;

  private constructor(callId: string, pc: RTCPeerConnection, localStream: MediaStream) {
    this.callId = callId;
    this.pc = pc;
    this.localStream = localStream;
  }

  private attachRemoteAudio(stream: MediaStream): void {
    if (typeof document === 'undefined') return;
    if (!this.remoteAudioEl) {
      const audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', 'true');
      audio.style.display = 'none';
      document.body.appendChild(audio);
      this.remoteAudioEl = audio;
    }
    this.remoteAudioEl.srcObject = stream;
    void this.remoteAudioEl.play().catch(() => {});
  }

  public static async startCaller(params: {
    companyId: string;
    phone: string;
    direction: 'inbound' | 'outbound';
    callerLabel?: string;
    onRemoteConnected?: () => void;
    onDisconnected?: () => void;
  }): Promise<{ session: ActiveWebrtcVoiceSession; targetOnline: boolean; phoneMasked: string }> {
    await unlockSoftphoneAudio();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    const pc = new RTCPeerConnection({ iceServers: FREE_ICE_SERVERS });
    const gatheredCandidates: RTCIceCandidateInit[] = [];

    for (const track of stream.getTracks()) {
      pc.addTrack(track, stream);
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        gatheredCandidates.push(ev.candidate.toJSON());
      }
    };

    const offer = await pc.createOffer({ offerToReceiveAudio: true });
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, 1700);

    const finalOfferSdp = pc.localDescription?.sdp || offer.sdp || '';
    const resp = await fetch('/api/webrtc-phone/ring', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyId: params.companyId,
        phone: params.phone,
        direction: params.direction,
        callerLabel: params.callerLabel,
        offerSdp: finalOfferSdp,
        callerCandidates: gatheredCandidates,
      }),
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      callId?: string;
      targetOnline?: boolean;
      phoneMasked?: string;
      messageAr?: string;
    };
    if (!resp.ok || !payload.ok || !payload.callId) {
      for (const t of stream.getTracks()) t.stop();
      pc.close();
      throw new Error(payload.messageAr || 'تعذر بدء الاتصال الصوتي المجاني.');
    }

    const session = new ActiveWebrtcVoiceSession(payload.callId, pc, stream);
    pc.ontrack = (ev) => {
      const remoteStream = ev.streams?.[0] || new MediaStream([ev.track]);
      session.attachRemoteAudio(remoteStream);
      params.onRemoteConnected?.();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        params.onRemoteConnected?.();
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        params.onDisconnected?.();
      }
    };

    return {
      session,
      targetOnline: Boolean(payload.targetOnline),
      phoneMasked: payload.phoneMasked || params.phone,
    };
  }

  public static async answerIncoming(params: {
    incoming: WebrtcIncomingCallPayload;
    onRemoteConnected?: () => void;
    onDisconnected?: () => void;
  }): Promise<ActiveWebrtcVoiceSession> {
    await unlockSoftphoneAudio();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    const pc = new RTCPeerConnection({ iceServers: FREE_ICE_SERVERS });
    const calleeCandidates: RTCIceCandidateInit[] = [];

    for (const track of stream.getTracks()) {
      pc.addTrack(track, stream);
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        calleeCandidates.push(ev.candidate.toJSON());
      }
    };

    const session = new ActiveWebrtcVoiceSession(params.incoming.callId, pc, stream);
    pc.ontrack = (ev) => {
      const remoteStream = ev.streams?.[0] || new MediaStream([ev.track]);
      session.attachRemoteAudio(remoteStream);
      params.onRemoteConnected?.();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        params.onRemoteConnected?.();
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        params.onDisconnected?.();
      }
    };

    await pc.setRemoteDescription({ type: 'offer', sdp: params.incoming.offerSdp });
    for (const cand of params.incoming.callerCandidates || []) {
      try {
        await pc.addIceCandidate(cand);
      } catch {
        // Already embedded in SDP
      }
    }

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc, 1700);

    const finalAnswerSdp = pc.localDescription?.sdp || answer.sdp || '';
    const resp = await fetch('/api/webrtc-phone/answer', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callId: params.incoming.callId,
        answerSdp: finalAnswerSdp,
        calleeCandidates,
      }),
    });
    const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; messageAr?: string };
    if (!resp.ok || !payload.ok) {
      session.dispose();
      throw new Error(payload.messageAr || 'تعذر الرد على المكالمة.');
    }

    return session;
  }

  public async applyRemoteAnswerAndCandidates(state: WebrtcSessionState): Promise<void> {
    if (this.closed) return;
    if (state.answerSdp && !this.pc.currentRemoteDescription) {
      await this.pc.setRemoteDescription({ type: 'answer', sdp: state.answerSdp });
    }
    if (this.pc.currentRemoteDescription) {
      const list = [...(state.calleeCandidates || []), ...(state.callerCandidates || [])];
      for (const cand of list) {
        const key = JSON.stringify(cand);
        if (this.appliedRemoteCandidates.has(key)) continue;
        this.appliedRemoteCandidates.add(key);
        try {
          await this.pc.addIceCandidate(cand);
        } catch {
          // Ignore duplicate or host candidates
        }
      }
    }
  }

  public setMuted(muted: boolean): void {
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !muted;
    }
  }

  public dispose(): void {
    if (this.closed) return;
    this.closed = true;
    stopSoftphoneTones();
    for (const track of this.localStream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore
      }
    }
    try {
      this.pc.close();
    } catch {
      // ignore
    }
    if (this.remoteAudioEl) {
      try {
        this.remoteAudioEl.pause();
        this.remoteAudioEl.srcObject = null;
        this.remoteAudioEl.remove();
      } catch {
        // ignore
      }
      this.remoteAudioEl = null;
    }
  }
}

export function formatCallDurationClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = String(Math.floor(safe / 60)).padStart(2, '0');
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

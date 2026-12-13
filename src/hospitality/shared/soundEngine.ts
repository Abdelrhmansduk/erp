/**
 * High-output synthesized studio & kitchen alarm sound engine for Hospitality tablets.
 * Zero external MP3 dependencies — works 100% offline using Web Audio API with
 * a DynamicsCompressor + multi-harmonic kitchen bell chain so alerts cut clearly
 * through noisy kitchen hoods, espresso steam wands, and blenders.
 */

const MUTE_STORAGE_KEY = 'kas-hosp-sound-muted';
const VOLUME_STORAGE_KEY = 'kas-hosp-sound-volume-mode';
const AUDIO_STATE_EVENT = 'kas-hosp-audio-state';

export type HospSoundVolumeMode = 'normal' | 'loud' | 'kitchen_max';

let audioCtx: AudioContext | null = null;
let masterBus: GainNode | null = null;
let compressorNode: DynamicsCompressorNode | null = null;
let unlocked = false;
let continuousRingInterval: number | undefined;
let continuousRingActive = false;
let continuousKitchenMode = true;

function emitAudioState(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUDIO_STATE_EVENT));
  }
}

export function subscribeAudioState(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(AUDIO_STATE_EVENT, listener);
  return () => window.removeEventListener(AUDIO_STATE_EVENT, listener);
}

export function getSoundVolumeMode(defaultForStation = false): HospSoundVolumeMode {
  try {
    const stored = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (stored === 'normal' || stored === 'loud' || stored === 'kitchen_max') {
      return stored;
    }
  } catch {
    // ignore
  }
  return defaultForStation ? 'kitchen_max' : 'loud';
}

export function setSoundVolumeMode(mode: HospSoundVolumeMode): void {
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
  syncMasterGain();
  emitAudioState();
}

export function cycleSoundVolumeMode(current: HospSoundVolumeMode): HospSoundVolumeMode {
  const next: HospSoundVolumeMode =
    current === 'kitchen_max' ? 'normal' : current === 'normal' ? 'loud' : 'kitchen_max';
  setSoundVolumeMode(next);
  return next;
}

export const VOLUME_MODE_LABELS_AR: Record<HospSoundVolumeMode, string> = {
  normal: 'صوت عادي',
  loud: 'صوت عالي',
  kitchen_max: 'صوت مطبخ عالي جدا',
};

function volumeMultiplier(): number {
  const mode = getSoundVolumeMode(true);
  if (mode === 'kitchen_max') return 2.6;
  if (mode === 'loud') return 1.75;
  return 1.0;
}

function syncMasterGain(): void {
  if (!masterBus || !audioCtx) return;
  const mode = getSoundVolumeMode(true);
  const target = mode === 'kitchen_max' ? 1.85 : mode === 'loud' ? 1.35 : 0.9;
  try {
    masterBus.gain.setValueAtTime(target, audioCtx.currentTime);
  } catch {
    masterBus.gain.value = target;
  }
}

function getContextAndOutput(): { ctx: AudioContext; destination: AudioNode } | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (!masterBus && typeof audioCtx.createGain === 'function') {
    masterBus = audioCtx.createGain();
    if (typeof audioCtx.createDynamicsCompressor === 'function') {
      compressorNode = audioCtx.createDynamicsCompressor();
      compressorNode.threshold.value = -16;
      compressorNode.knee.value = 10;
      compressorNode.ratio.value = 8;
      compressorNode.attack.value = 0.002;
      compressorNode.release.value = 0.14;
      masterBus.connect(compressorNode);
      compressorNode.connect(audioCtx.destination);
    } else {
      masterBus.connect(audioCtx.destination);
    }
    syncMasterGain();
  }
  return { ctx: audioCtx, destination: masterBus ?? audioCtx.destination };
}

export function isSoundMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  try {
    if (muted) {
      localStorage.setItem(MUTE_STORAGE_KEY, '1');
      stopContinuousAttentionRing();
    } else {
      localStorage.removeItem(MUTE_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  emitAudioState();
}

export function isAudioUnlocked(): boolean {
  return unlocked && audioCtx?.state === 'running';
}

export async function unlockHospitalityAudio(): Promise<boolean> {
  const graph = getContextAndOutput();
  if (!graph) return false;
  try {
    if (graph.ctx.state === 'suspended') {
      await graph.ctx.resume();
    }
    unlocked = graph.ctx.state === 'running';
    syncMasterGain();
    emitAudioState();
    return unlocked;
  } catch {
    return false;
  }
}

function playNotes(
  notes: Array<{ freq: number; delayMs: number; durationMs: number; type?: OscillatorType; gain?: number }>,
  boostFactor = 1
): void {
  if (isSoundMuted()) return;
  const graph = getContextAndOutput();
  if (!graph) return;
  const { ctx, destination } = graph;
  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        unlocked = ctx.state === 'running';
        emitAudioState();
      })
      .catch(() => {});
  } else {
    unlocked = true;
  }
  const now = ctx.currentTime;
  const mult = volumeMultiplier() * boostFactor;

  for (const n of notes) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type ?? 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.delayMs / 1000);

      const start = now + n.delayMs / 1000;
      const end = start + n.durationMs / 1000;
      const peak = Math.min(0.95, Math.max(0.02, (n.gain ?? 0.24) * mult));

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(destination);
      osc.start(start);
      osc.stop(end + 0.02);
    } catch {
      // ignore audio node errors on restricted webviews
    }
  }
}

export const hospSounds = {
  /**
   * High-volume metallic double pass-bell + harmonic overtones designed specifically
   * for noisy Kitchen & Bar KDS environments when a new order arrives.
   */
  kitchenOrderAlarm() {
    playNotes(
      [
        // First loud pass-bell strike (fundamental + octave + metallic 5th overtone)
        { freq: 880, delayMs: 0, durationMs: 320, type: 'triangle', gain: 0.42 },
        { freq: 1760, delayMs: 0, durationMs: 280, type: 'sine', gain: 0.36 },
        { freq: 2637.02, delayMs: 0, durationMs: 180, type: 'square', gain: 0.16 },
        // Second loud pass-bell strike
        { freq: 1046.5, delayMs: 220, durationMs: 340, type: 'triangle', gain: 0.44 },
        { freq: 2093, delayMs: 220, durationMs: 300, type: 'sine', gain: 0.38 },
        { freq: 3135.96, delayMs: 220, durationMs: 190, type: 'square', gain: 0.16 },
        // Third urgent high-visibility confirmation ring
        { freq: 1318.51, delayMs: 460, durationMs: 520, type: 'triangle', gain: 0.48 },
        { freq: 2637.02, delayMs: 460, durationMs: 440, type: 'sine', gain: 0.38 },
        // Follow-up double echo strike so kitchen staff hear it across the room
        { freq: 1046.5, delayMs: 1020, durationMs: 260, type: 'triangle', gain: 0.42 },
        { freq: 1318.51, delayMs: 1220, durationMs: 520, type: 'triangle', gain: 0.48 },
        { freq: 2637.02, delayMs: 1220, durationMs: 420, type: 'sine', gain: 0.36 },
      ],
      1.15
    );
  },
  /** Clear ascending chime for bar/KDS incoming order (also boosted by volume mode). */
  newOrder(isKitchen = false) {
    if (isKitchen || getSoundVolumeMode(true) === 'kitchen_max') {
      this.kitchenOrderAlarm();
      return;
    }
    playNotes([
      { freq: 587.33, delayMs: 0, durationMs: 240, type: 'triangle', gain: 0.34 },
      { freq: 880, delayMs: 160, durationMs: 280, type: 'triangle', gain: 0.36 },
      { freq: 1174.66, delayMs: 320, durationMs: 440, type: 'sine', gain: 0.38 },
    ]);
  },
  /** Loud bright triple chime for an add-on round (E5 -> G5 -> B5 -> E6). */
  addRound() {
    playNotes([
      { freq: 659.25, delayMs: 0, durationMs: 160, type: 'triangle', gain: 0.36 },
      { freq: 783.99, delayMs: 140, durationMs: 160, type: 'triangle', gain: 0.36 },
      { freq: 987.77, delayMs: 280, durationMs: 180, type: 'triangle', gain: 0.38 },
      { freq: 1318.51, delayMs: 430, durationMs: 420, type: 'sine', gain: 0.42 },
    ]);
  },
  /** Attention descending double-tone for a customer cancel request (A5 -> E5 -> A4). */
  cancelRequest() {
    playNotes([
      { freq: 880, delayMs: 0, durationMs: 200, type: 'sawtooth', gain: 0.28 },
      { freq: 659.25, delayMs: 210, durationMs: 200, type: 'triangle', gain: 0.36 },
      { freq: 440, delayMs: 420, durationMs: 360, type: 'triangle', gain: 0.38 },
    ]);
  },
  /** Alert tone when the barista/kitchen tablet loses server connection. */
  offlineAlert() {
    playNotes([
      { freq: 420, delayMs: 0, durationMs: 180, type: 'sawtooth', gain: 0.22 },
      { freq: 420, delayMs: 240, durationMs: 180, type: 'sawtooth', gain: 0.22 },
    ]);
  },
  /** Gentle hospitality chime on the visitor tablet when order is on the way. */
  orderArriving() {
    playNotes(
      [
        { freq: 587.33, delayMs: 0, durationMs: 240, type: 'sine', gain: 0.22 },
        { freq: 880, delayMs: 190, durationMs: 420, type: 'sine', gain: 0.22 },
      ],
      0.7
    );
  },
  /** Rhythmic loud attention burst repeated continuously until kitchen/bar acknowledges or starts! */
  attentionRingBurst(isKitchen = true) {
    if (isKitchen) {
      this.kitchenOrderAlarm();
      return;
    }
    playNotes([
      { freq: 783.99, delayMs: 0, durationMs: 200, type: 'triangle', gain: 0.38 },
      { freq: 987.77, delayMs: 190, durationMs: 200, type: 'triangle', gain: 0.38 },
      { freq: 1174.66, delayMs: 380, durationMs: 360, type: 'sine', gain: 0.42 },
      { freq: 987.77, delayMs: 920, durationMs: 200, type: 'triangle', gain: 0.36 },
      { freq: 1318.51, delayMs: 1120, durationMs: 420, type: 'triangle', gain: 0.44 },
    ]);
  },
};

/**
 * Starts a continuous repeating loud ring every 2.7s until `stopContinuousAttentionRing()` is called
 * (triggered when any unstarted/unacknowledged order or service call is waiting on Kitchen/Bar KDS).
 */
export function startContinuousAttentionRing(isKitchen = true): void {
  if (typeof window === 'undefined' || isSoundMuted()) return;
  continuousKitchenMode = isKitchen;
  if (continuousRingActive) return;
  continuousRingActive = true;
  emitAudioState();
  hospSounds.attentionRingBurst(continuousKitchenMode);
  continuousRingInterval = window.setInterval(() => {
    if (!continuousRingActive || isSoundMuted()) {
      stopContinuousAttentionRing();
      return;
    }
    hospSounds.attentionRingBurst(continuousKitchenMode);
  }, 2700);
}

export function stopContinuousAttentionRing(): void {
  const wasActive = continuousRingActive;
  continuousRingActive = false;
  if (continuousRingInterval !== undefined && typeof window !== 'undefined') {
    window.clearInterval(continuousRingInterval);
    continuousRingInterval = undefined;
  }
  if (wasActive) emitAudioState();
}

export function isContinuousAttentionRingActive(): boolean {
  return continuousRingActive;
}

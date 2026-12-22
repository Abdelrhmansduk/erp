/**
 * audioVoiceService.ts
 * Comprehensive high-fidelity audio, chime, and voice synthesis engine for Faris and Noura personas.
 * Features:
 * 1. Strict Single-Channel Mutex (activePlaybackId + allActiveAudioElements + activeFetchController: Zero audio overlap).
 * 2. Pre-recorded High-Fidelity Saudi Audio Assets for instant response.
 * 3. Real-Time Streaming Neural TTS via /api/tts (ar-SA-ZariyahNeural for Noura, ar-SA-HamedNeural for Faris).
 * 4. Harmonic crystalline & executive chimes via Web Audio API, cleanly sequenced BEFORE speech.
 * 5. Global Speech State & Echo Protection Tracker (prevents microphone feedback loops).
 * 6. Resilient Web Speech API fallback (only when server TTS is unreachable, never on intentional stop/abort).
 */

import type { AssistantPersona } from '../types';
export type { AssistantPersona };

// Audio assets map for instant, zero-latency playback
const AUDIO_ASSETS: Record<string, string> = {
  'noura_intro': '/audio/noura_landing_intro.mp3',
  'faris_intro': '/audio/faris_landing_intro.mp3',
  'noura_switch': '/audio/noura_switch.mp3',
  'faris_switch': '/audio/faris_switch.mp3',
  'noura_shelter': '/audio/noura_shelter_intro.mp3',
  'noura_wake': '/audio/noura_wake.mp3',
  'faris_wake': '/audio/faris_wake.mp3',
  'noura_wake_enabled': '/audio/noura_wake_enabled.mp3',
  'faris_wake_enabled': '/audio/faris_wake_enabled.mp3',
};

// Global audio state & strict single-channel mutex locks
let activePlaybackId = 0;
let currentHtmlAudio: HTMLAudioElement | null = null;
const allActiveAudioElements = new Set<HTMLAudioElement>();
let activeFetchController: AbortController | null = null;
let activeAudioContext: AudioContext | null = null;
let speechKeepAliveTimer: any = null;
let pendingSpeechTimeout: any = null;
let pendingChimeTimeout: any = null;
let isGlobalSpeaking = false;
let lastSpeechEndTime = 0;
const stateListeners = new Set<(speaking: boolean) => void>();

function notifyStateChange(speaking: boolean) {
  isGlobalSpeaking = speaking;
  if (!speaking) {
    lastSpeechEndTime = Date.now();
  }
  stateListeners.forEach(cb => {
    try {
      cb(speaking);
    } catch (_) { }
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('assistant-speech-state', { detail: { speaking } }));
  }
}

/**
 * Check if the assistant audio system is currently playing or speaking.
 */
export function isAudioSpeaking(): boolean {
  if (isGlobalSpeaking) return true;
  if (currentHtmlAudio && !currentHtmlAudio.paused && !currentHtmlAudio.ended) return true;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) return true;
  return false;
}

/**
 * Get the timestamp when the assistant last finished speaking.
 * Useful to enforce microphone suppression / echo decay guard.
 */
export function getLastSpeechTimestamp(): number {
  return lastSpeechEndTime;
}

/**
 * Subscribe to speech state changes (speaking / stopped)
 */
export function subscribeAudioState(callback: (speaking: boolean) => void): () => void {
  stateListeners.add(callback);
  return () => {
    stateListeners.delete(callback);
  };
}

function silenceAllHtmlAudioElements() {
  if (currentHtmlAudio) {
    allActiveAudioElements.add(currentHtmlAudio);
    currentHtmlAudio = null;
  }
  allActiveAudioElements.forEach((audioEl) => {
    try {
      // Detach event handlers FIRST so pausing/clearing never triggers onerror fallback!
      audioEl.onplay = null;
      audioEl.onended = null;
      audioEl.onerror = null;
      audioEl.pause();
      audioEl.currentTime = 0;
    } catch { }
  });
  allActiveAudioElements.clear();
}

/**
 * Force stop all audio immediately (HTML5 Audio, in-flight TTS fetch, Web Audio, Web Speech Synthesis)
 */
export function stopAllAudio(): number {
  activePlaybackId += 1;

  if (activeFetchController) {
    try {
      activeFetchController.abort();
    } catch { }
    activeFetchController = null;
  }

  if (pendingChimeTimeout) {
    clearTimeout(pendingChimeTimeout);
    pendingChimeTimeout = null;
  }

  if (pendingSpeechTimeout) {
    clearTimeout(pendingSpeechTimeout);
    pendingSpeechTimeout = null;
  }

  silenceAllHtmlAudioElements();

  if (activeAudioContext) {
    try {
      activeAudioContext.close().catch(() => { });
    } catch { }
    activeAudioContext = null;
  }

  if (speechKeepAliveTimer) {
    clearInterval(speechKeepAliveTimer);
    speechKeepAliveTimer = null;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch { }
  }

  if (isGlobalSpeaking) {
    notifyStateChange(false);
  }

  return activePlaybackId;
}

/**
 * Play a signature harmonic chime using the Web Audio API.
 * - Noura: Elegant shimmering bell chord (E5 + A5)
 * - Faris: Warm executive resonant chord (C4 + G4)
 */
export function playPersonaChime(persona: AssistantPersona, sessionId?: number): Promise<void> {
  return new Promise((resolve) => {
    if (sessionId !== undefined && sessionId !== activePlaybackId) {
      resolve();
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) {
        resolve();
        return;
      }

      if (activeAudioContext) {
        try {
          activeAudioContext.close().catch(() => { });
        } catch { }
        activeAudioContext = null;
      }

      const ctx = new AudioCtx();
      activeAudioContext = ctx;

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => { });
      }

      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.connect(ctx.destination);

      if (persona === 'noura') {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'sine';
        osc2.type = 'triangle';

        osc1.frequency.setValueAtTime(659.25, now); // E5
        osc2.frequency.setValueAtTime(880.0, now);  // A5

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.10, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);

        osc1.connect(gain);
        osc2.connect(gain);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.31);
        osc2.stop(now + 0.31);
      } else {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'sine';
        osc2.type = 'sine';

        osc1.frequency.setValueAtTime(261.63, now); // C4
        osc2.frequency.setValueAtTime(392.00, now); // G4

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.10, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);

        osc1.connect(gain);
        osc2.connect(gain);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.31);
        osc2.stop(now + 0.31);
      }

      setTimeout(() => {
        try {
          ctx.close().catch(() => { });
        } catch { }
        if (activeAudioContext === ctx) {
          activeAudioContext = null;
        }
      }, 380);

      pendingChimeTimeout = setTimeout(() => {
        pendingChimeTimeout = null;
        resolve();
      }, 240);
    } catch {
      resolve();
    }
  });
}

/**
 * Play a pre-recorded audio asset with guaranteed mutual exclusion.
 */
export function playPreRecordedAudio(
  key: string,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (e: any) => void;
  },
  existingSessionId?: number
): boolean {
  const url = AUDIO_ASSETS[key];
  if (!url) return false;

  const sessionId = existingSessionId ?? stopAllAudio();
  if (sessionId !== activePlaybackId) return false;

  silenceAllHtmlAudioElements();
  notifyStateChange(true);

  try {
    const audio = new Audio(url);
    currentHtmlAudio = audio;
    allActiveAudioElements.add(audio);

    audio.onplay = () => {
      if (sessionId !== activePlaybackId) {
        silenceAllHtmlAudioElements();
        return;
      }
      callbacks?.onStart?.();
    };

    audio.onended = () => {
      allActiveAudioElements.delete(audio);
      if (currentHtmlAudio === audio) {
        currentHtmlAudio = null;
      }
      if (sessionId === activePlaybackId) {
        notifyStateChange(false);
        callbacks?.onEnd?.();
      }
    };

    audio.onerror = (e) => {
      allActiveAudioElements.delete(audio);
      if (currentHtmlAudio !== audio || sessionId !== activePlaybackId) return;
      currentHtmlAudio = null;
      notifyStateChange(false);
      callbacks?.onError?.(e);
    };

    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        if (err?.name === 'AbortError' || sessionId !== activePlaybackId) {
          return;
        }
        allActiveAudioElements.delete(audio);
        if (currentHtmlAudio === audio) {
          currentHtmlAudio = null;
        }
        notifyStateChange(false);
        callbacks?.onError?.(err);
      });
    }
    return true;
  } catch (e) {
    notifyStateChange(false);
    callbacks?.onError?.(e);
    callbacks?.onEnd?.();
    return false;
  }
}

// Direct lookup of core pre-recorded phrases -> AUDIO_ASSETS keys for 0ms client-side playback
const CORE_PHRASE_ASSET_KEYS: Record<AssistantPersona, Record<string, string>> = {
  faris: {
    'أهلاً بكم في مجموعة خالد السليم! أنا فارس، مرشدكم الرقمي الذكي.': 'faris_intro',
    'أهلاً بك، أنا فارس معك الآن، جاهز لمساعدتك في كل ما تحتاج.': 'faris_switch',
    'لبيك! أنا فارس معك، تفضل بسؤالك.': 'faris_wake',
    'تم تفعيل الاستماع للمناداة. يمكنك مناداتي بقولك: يا فارس.': 'faris_wake_enabled',
  },
  noura: {
    'أهلاً بكم في مجموعة خالد السليم! أنا نُورة، مرشدتكم الرقمية الذكية.': 'noura_intro',
    'مرحباً بكِ، أنا نُورة معكِ الآن، يسعدني خدمتكِ في المنظومة.': 'noura_switch',
    'لبيكِ! أنا نُورة معكِ، تفضلي بسؤالكِ.': 'noura_wake',
    'تم تفعيل الاستماع للمناداة. يمكنكِ مناداتي بقولكِ: يا نُورة.': 'noura_wake_enabled',
    'أهلاً بكِ في بوابة مراكز الإيواء والتسكين والرعاية المتكاملة.': 'noura_shelter',
    'أهلاً بكم في مركز الإيواء والرعاية الإنسانية الشاملة.': 'noura_shelter',
  },
};

// Track if dynamic cloud TTS (/api/tts Tier 3) returned 503 with a 60s cooldown so studio-clip lookup recovers cleanly
let cloudDynamicTtsUnavailableUntil = 0;

/**
 * Clean and prepare text for fluent, natural Arabic speech synthesis without micro-stutters.
 * Preserves Arabic words inside parentheses, normalizes numbers, and avoids stacked commas.
 */
export function cleanSpeechText(text: string, persona: AssistantPersona = 'faris'): string {
  const strippedLines = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\{[\s\S]*?"tool_call"[\s\S]*?\}[\s\S]*?\}/g, ' ')
    .replace(/\{[\s\S]*?\}/g, ' ')
    // Drop instructional prompt-template lines ("قل أو اكتب: ...") when speaking aloud
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      if (!t) return false;
      if (/^(?:[-•*▪◦]\s*)?(?:قل أو اكتب|لإصدار .* اكتب|لتسجيل .* اكتب|لإضافة .* اكتب|لتسكين .* اكتب|لتسعير .* اكتب)(?=$|[\s:،(])/.test(t)) {
        return false;
      }
      return true;
    })
    .join('. ');

  return strippedLines
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/أبشر\s*\/\s*أبشري/g, persona === 'noura' ? 'أبشري' : 'أبشر')
    // Remove English thousands separators (e.g. 485,200 -> 485200) and .00 decimals so TTS reads one smooth number
    .replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1')
    .replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1')
    .replace(/(\d)\.00\b/g, '$1')
    // Keep Arabic words inside parentheses; drop pure Latin/symbol parentheticals like (ZATCA) or ()
    .replace(/\(([^)]*[\u0600-\u06FF][^)]*)\)/g, ' $1 ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\bZATCA\b/gi, 'زاتكا')
    .replace(/\bSMACC\b/gi, 'المحاسبة')
    .replace(/\bBOQ\b/gi, 'جدول الكميات')
    .replace(/\bHRSD\b/gi, 'وزارة الموارد البشرية')
    .replace(/\bWPS\b/gi, 'نظام حماية الأجور')
    .replace(/\bATS\b/gi, 'منظومة التوظيف الذكي')
    .replace(/\bCRM\b/gi, 'إدارة العملاء')
    .replace(/\bIAM\b/gi, 'إدارة الهوية والصلاحيات')
    .replace(/\bSLA\b/gi, 'اتفاقية مستوى الخدمة')
    .replace(/\bPDPL\b/gi, 'حماية البيانات الشخصية')
    .replace(/\bCST\b/gi, 'هيئة الاتصالات')
    .replace(/\bVIP\b/gi, 'كبار العملاء')
    .replace(/\bB2B\b/gi, 'قطاع الأعمال')
    .replace(/[\u20C1\uE900]|ر\.س|SAR/gi, ' ريال سعودي ')
    .replace(/([^\s/]+)\/([^\s/]+)/g, '$1 أو $2')
    .replace(/[*_#`~"«»“”]/g, '')
    .replace(/[•▪◦]/g, '. ')
    .replace(/\|/g, '، ')
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F100}-\u{1F1FF}\u{1F200}-\u{1F2FF}]/gu, '')
    .replace(/\+/g, ' ')
    // Collapse stacked colons, dashes, and commas that cause TTS prosody micro-pauses/choppiness
    .replace(/:\s*[.،,\-–—]+/g, ': ')
    .replace(/(?:^|\s)[-–—]+(?:\s|$)/g, ' ')
    .replace(/[،,:؛.\s]*([.؟!])[،,:؛.\s]*/g, '$1 ')
    .replace(/[،,]+\s*[،,]+/g, '، ')
    .replace(/\s+([،.:؟!])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const clientTtsBlobCache = new Map<string, Blob>();

function trimForSpokenCadence(clean: string, maxChars = 320): string {
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastStop = Math.max(
    slice.lastIndexOf('۔'),
    slice.lastIndexOf('.'),
    slice.lastIndexOf('!'),
    slice.lastIndexOf('؟'),
    slice.lastIndexOf('،')
  );
  return lastStop > 95 ? slice.slice(0, lastStop).trim() : slice.trim();
}

function splitIntoSpokenChunks(text: string, maxChunkLen = 175): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChunkLen) return [trimmed];

  const rawSentences = trimmed
    .split(/(?<=[.؟!۔؛])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  const pushLongClause = (clause: string) => {
    if (clause.length <= maxChunkLen) {
      chunks.push(clause);
      return;
    }
    const parts = clause.split(/(?<=[،,:])\s+/).map((p) => p.trim()).filter(Boolean);
    let sub = '';
    for (const part of parts) {
      if (!sub) {
        sub = part;
      } else if (sub.length + 1 + part.length <= maxChunkLen) {
        sub = `${sub} ${part}`;
      } else {
        chunks.push(sub);
        sub = part;
      }
    }
    if (sub) chunks.push(sub);
  };

  for (const sentence of rawSentences) {
    if (!current) {
      if (sentence.length > maxChunkLen) {
        pushLongClause(sentence);
      } else {
        current = sentence;
      }
    } else if (current.length + 1 + sentence.length <= maxChunkLen) {
      current = `${current} ${sentence}`;
    } else {
      chunks.push(current);
      if (sentence.length > maxChunkLen) {
        current = '';
        pushLongClause(sentence);
      } else {
        current = sentence;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [trimmed];
}

async function resolveBrowserVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const existing = window.speechSynthesis.getVoices();
  if (existing && existing.length > 0) return existing;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
      } catch { }
      resolve(window.speechSynthesis.getVoices() || []);
    };
    const onVoices = () => finish();
    try {
      window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
    } catch { }
    setTimeout(finish, 220);
  });
}

function selectBestArabicVoice(
  voices: SpeechSynthesisVoice[],
  persona: AssistantPersona
): { voice: SpeechSynthesisVoice | null; isNaturalNeural: boolean } {
  const arabicVoices = voices.filter((v) => {
    const lang = (v.lang || '').toLowerCase();
    const name = (v.name || '').toLowerCase();
    return lang.startsWith('ar') || name.includes('arabic') || name.includes('عرب');
  });

  if (arabicVoices.length === 0) {
    return { voice: null, isNaturalNeural: false };
  }

  const femaleTokens = [
    'zariyah', 'salma', 'fatima', 'hala', 'rana', 'amira', 'noura', 'nour',
    'laila', 'layla', 'mariam', 'maryam', 'zeina', 'hoda', 'sana', 'yasmin', 'female', 'woman',
  ];
  const maleTokens = [
    'hamed', 'maged', 'majed', 'shakir', 'tarik', 'tariq', 'omar', 'ahmed',
    'fahed', 'khalid', 'naayf', 'male', 'man',
  ];

  let bestVoice = arabicVoices[0];
  let bestScore = -9999;

  for (const v of arabicVoices) {
    const name = (v.name || '').toLowerCase();
    const lang = (v.lang || '').toLowerCase();
    let score = 0;

    // Strongly prefer smooth Neural / Natural / Online voices over legacy robotic SAPI5 desktop voices
    const isNatural =
      name.includes('natural') ||
      name.includes('neural') ||
      name.includes('online') ||
      name.includes('multilingual');
    if (isNatural) score += 130;
    if (v.localService === false) score += 65;
    if (name.includes('google')) score += 55;

    // Prefer Saudi Arabic (ar-SA), then Gulf Arabic, then general Arabic
    if (lang === 'ar-sa') score += 60;
    else if (/^ar-(ae|kw|qa|bh|om)/.test(lang)) score += 35;
    else if (lang.startsWith('ar')) score += 15;

    // Penalize legacy offline SAPI5 voices that sound choppy when synthesized
    if ((name.includes('naayf') || name.includes('hoda')) && !isNatural) {
      score -= 55;
    }

    const isFemale = femaleTokens.some((t) => name.includes(t));
    const isMale = maleTokens.some((t) => name.includes(t));

    if (persona === 'noura') {
      if (isFemale) score += 95;
      if (isMale) score -= 85;
    } else {
      if (isMale) score += 95;
      if (isFemale) score -= 85;
    }

    if (score > bestScore) {
      bestScore = score;
      bestVoice = v;
    }
  }

  const bestName = (bestVoice?.name || '').toLowerCase();
  const isNaturalNeural =
    bestName.includes('natural') ||
    bestName.includes('neural') ||
    bestName.includes('online') ||
    bestVoice?.localService === false;

  return { voice: bestVoice, isNaturalNeural };
}

/**
 * Dynamic speech synthesis engine:
 * 1. Immediately stops all previous audio & increments activePlaybackId so no two voices ever overlap.
 * 2. Plays exact core studio MP3s in 0ms when matched on client.
 * 3. Tries /api/tts endpoint (Tier 1 pre-baked Salim/Noura studio clips + Tier 2 KV + Tier 3 cloud neural TTS).
 * 4. Uses smooth, unwarped, sentence-chunked Natural Saudi Web Speech API fallback when /api/tts is unconfigured.
 */
export async function speakDynamicSpeech(
  text: string,
  persona: AssistantPersona,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (err: any) => void;
  },
  existingSessionId?: number
) {
  const rawNormalized = (text || '').replace(/\s+/g, ' ').trim();
  const directAssetKey = CORE_PHRASE_ASSET_KEYS[persona]?.[rawNormalized];
  if (directAssetKey) {
    const playedDirect = playPreRecordedAudio(directAssetKey, callbacks, existingSessionId);
    if (playedDirect) return;
  }

  const rawClean = cleanSpeechText(text, persona);
  const clean = trimForSpokenCadence(rawClean, 320);
  if (!clean) {
    callbacks?.onEnd?.();
    return;
  }

  const sessionId = existingSessionId ?? stopAllAudio();
  if (sessionId !== activePlaybackId) return;

  notifyStateChange(true);

  const isTestEnv = typeof navigator !== 'undefined' && /jsdom|happy-dom/i.test(navigator.userAgent || '');
  const serverTtsDisabled =
    typeof window === 'undefined' ||
    isTestEnv ||
    window.localStorage.getItem('DISABLE_SERVER_TTS') === 'true';

  const cloudTtsCoolingDown = Date.now() < cloudDynamicTtsUnavailableUntil;
  const shouldCheckServerTts = !serverTtsDisabled && !cloudTtsCoolingDown;

  if (shouldCheckServerTts) {
    try {
      const cacheKey = `${persona}:${rawNormalized.slice(0, 240)}|${clean}`;
      let blob = clientTtsBlobCache.get(cacheKey);

      if (!blob) {
        const controller = new AbortController();
        activeFetchController = controller;
        const fetchTimeoutMs = cloudTtsCoolingDown ? 1400 : 5500;
        const timeoutId = setTimeout(() => {
          controller.abort();
        }, fetchTimeoutMs);

        // Always POST: spoken text never appears in URLs, proxy logs, or browser history (PDPL)
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clean,
            rawText: rawNormalized.slice(0, 600),
            persona,
            preferSilentFallback: true,
          }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (sessionId !== activePlaybackId) {
          return;
        }

        const respContentType = res.headers.get('content-type') || '';
        if (res.status === 503 || (res.ok && !respContentType.includes('audio'))) {
          cloudDynamicTtsUnavailableUntil = Date.now() + 60_000;
        } else if (res.ok && respContentType.includes('audio')) {
          blob = await res.blob();
          if (sessionId !== activePlaybackId) {
            return;
          }
          if (blob.size > 0) {
            if (clientTtsBlobCache.size >= 60) {
              const firstKey = clientTtsBlobCache.keys().next().value;
              if (firstKey) clientTtsBlobCache.delete(firstKey);
            }
            clientTtsBlobCache.set(cacheKey, blob);
          }
        }
      }

      if (sessionId !== activePlaybackId) {
        return;
      }

      if (blob && blob.size > 0) {
        // Silence any stray audio before starting playback
        silenceAllHtmlAudioElements();
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try { window.speechSynthesis.cancel(); } catch { }
        }

        const objectUrl = URL.createObjectURL(blob);
        const audio = new Audio(objectUrl);
        currentHtmlAudio = audio;
        allActiveAudioElements.add(audio);

        audio.onplay = () => {
          if (sessionId !== activePlaybackId) {
            silenceAllHtmlAudioElements();
            URL.revokeObjectURL(objectUrl);
            return;
          }
          callbacks?.onStart?.();
        };

        audio.onended = () => {
          URL.revokeObjectURL(objectUrl);
          allActiveAudioElements.delete(audio);
          if (currentHtmlAudio === audio) {
            currentHtmlAudio = null;
          }
          if (sessionId === activePlaybackId) {
            notifyStateChange(false);
            callbacks?.onEnd?.();
          }
        };

        audio.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          allActiveAudioElements.delete(audio);
          if (currentHtmlAudio !== audio || sessionId !== activePlaybackId) {
            return;
          }
          currentHtmlAudio = null;
          notifyStateChange(false);
          callbacks?.onEnd?.();
        };

        try {
          await audio.play();
        } catch (playErr: any) {
          URL.revokeObjectURL(objectUrl);
          allActiveAudioElements.delete(audio);
          if (currentHtmlAudio === audio) {
            currentHtmlAudio = null;
          }
          if (playErr?.name === 'AbortError' || sessionId !== activePlaybackId) {
            return;
          }
          // If HTML5 audio playback failed unexpectedly, fall through to Web Speech API
          void speakViaWebSpeechApi(clean, persona, callbacks, sessionId);
          return;
        }
        return;
      }
    } catch {
      if (sessionId !== activePlaybackId) {
        return;
      }
    }
  }

  if (sessionId !== activePlaybackId) {
    return;
  }

  // Attempt 2: Smooth Natural Saudi Web Speech API with sentence chunking & zero pitch-warping
  void speakViaWebSpeechApi(clean, persona, callbacks, sessionId);
}

/**
 * Web Speech API speech synthesis engine with Natural/Neural voice prioritization,
 * zero metallic pitch-warping, and seamless sentence-level chunking.
 */
async function speakViaWebSpeechApi(
  cleanText: string,
  persona: AssistantPersona,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (err: any) => void;
  },
  sessionId?: number
) {
  if (sessionId !== undefined && sessionId !== activePlaybackId) {
    return;
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    notifyStateChange(false);
    callbacks?.onEnd?.();
    return;
  }

  try {
    const voices = await resolveBrowserVoices();
    if (sessionId !== undefined && sessionId !== activePlaybackId) {
      return;
    }

    const { voice: selectedVoice } = selectBestArabicVoice(voices, persona);
    const chunks = splitIntoSpokenChunks(cleanText, 175);
    if (chunks.length === 0) {
      notifyStateChange(false);
      callbacks?.onEnd?.();
      return;
    }

    try {
      window.speechSynthesis.cancel();
    } catch { }

    let finished = false;
    let startedOnce = false;
    let chunkIndex = 0;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      if (speechKeepAliveTimer) {
        clearInterval(speechKeepAliveTimer);
        speechKeepAliveTimer = null;
      }
      if (sessionId === undefined || sessionId === activePlaybackId) {
        notifyStateChange(false);
        callbacks?.onEnd?.();
      }
    };

    const speakNextChunk = () => {
      if (finished) return;
      if (sessionId !== undefined && sessionId !== activePlaybackId) {
        finished = true;
        return;
      }
      if (chunkIndex >= chunks.length) {
        cleanup();
        return;
      }

      const chunkText = chunks[chunkIndex];
      chunkIndex += 1;

      const utterance = new SpeechSynthesisUtterance(chunkText);
      utterance.lang = selectedVoice?.lang || 'ar-SA';
      if (selectedVoice) {
        utterance.voice = selectedVoice;
      }
      // Keep pitch at 1.0 to avoid PSOLA time-domain resampling artifacts (the #1 cause of metallic choppy speech)
      utterance.pitch = 1.0;
      utterance.rate = 1.0;
      utterance.volume = 1.0;

      utterance.onstart = () => {
        if (sessionId !== undefined && sessionId !== activePlaybackId) {
          try { window.speechSynthesis.cancel(); } catch { }
          return;
        }
        if (!startedOnce) {
          startedOnce = true;
          callbacks?.onStart?.();
        }
      };

      utterance.onend = () => {
        if (chunkIndex < chunks.length) {
          speakNextChunk();
        } else {
          cleanup();
        }
      };

      utterance.onerror = (e: any) => {
        // Ignore 'interrupted' / 'canceled' events caused by intentional stopAllAudio()
        const errCode = String(e?.error || '').toLowerCase();
        if (errCode === 'interrupted' || errCode === 'canceled') {
          cleanup();
          return;
        }
        cleanup();
        callbacks?.onError?.(e);
      };

      (window as any).__activeSpeechUtterance = utterance;

      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        window.speechSynthesis.speak(utterance);
      } catch {
        cleanup();
      }
    };

    // Allow 80ms after cancel() so Windows/Chromium audio pipeline settles cleanly without clipping syllable #1
    pendingSpeechTimeout = setTimeout(() => {
      pendingSpeechTimeout = null;
      if (sessionId !== undefined && sessionId !== activePlaybackId) {
        return;
      }
      speakNextChunk();

      speechKeepAliveTimer = setInterval(() => {
        if (sessionId !== undefined && sessionId !== activePlaybackId) {
          clearInterval(speechKeepAliveTimer);
          speechKeepAliveTimer = null;
          return;
        }
        if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
          clearInterval(speechKeepAliveTimer);
          speechKeepAliveTimer = null;
        } else if (window.speechSynthesis.paused) {
          try { window.speechSynthesis.resume(); } catch { }
        }
      }, 5000);
    }, 80);
  } catch {
    notifyStateChange(false);
    callbacks?.onEnd?.();
  }
}

/**
 * Play Persona Introduction (Landing Page / Hero)
 * Sequenced under a single session lock: Chime -> Voice
 */
export function playPersonaIntroGreeting(
  persona: AssistantPersona,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
  }
) {
  const sessionId = stopAllAudio();
  playPersonaChime(persona, sessionId).then(() => {
    if (sessionId !== activePlaybackId) return;
    const assetKey = persona === 'noura' ? 'noura_intro' : 'faris_intro';
    const played = playPreRecordedAudio(assetKey, callbacks, sessionId);
    if (!played) {
      const fallbackText = persona === 'noura'
        ? 'أهلاً بكم في مجموعة خالد السليم! أنا نُورة، مرشدتكم الرقمية الذكية.'
        : 'أهلاً بكم في مجموعة خالد السليم! أنا فارس، مرشدكم الرقمي الذكي.';
      speakDynamicSpeech(fallbackText, persona, callbacks, sessionId);
    }
  });
}

/**
 * Play Persona Switch greeting
 * Sequenced under a single session lock: Chime -> Cloned Studio Voice
 */
export function playPersonaSwitchGreeting(
  persona: AssistantPersona,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
  }
) {
  const sessionId = stopAllAudio();
  playPersonaChime(persona, sessionId).then(() => {
    if (sessionId !== activePlaybackId) return;
    const assetKey = persona === 'noura' ? 'noura_switch' : 'faris_switch';
    const played = playPreRecordedAudio(assetKey, callbacks, sessionId);
    if (!played) {
      const switchText = persona === 'noura'
        ? 'مرحباً بكِ، أنا نُورة معكِ الآن، يسعدني خدمتكِ في المنظومة.'
        : 'أهلاً بك، أنا فارس معك الآن، جاهز لمساعدتك في كل ما تحتاج.';
      speakDynamicSpeech(switchText, persona, callbacks, sessionId);
    }
  });
}

/**
 * Play Wake Word Response greeting ("لبيك...")
 * Sequenced under a single session lock: Chime -> Cloned Studio Voice
 */
export function playPersonaWakeGreeting(
  persona: AssistantPersona,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
  }
) {
  const sessionId = stopAllAudio();
  playPersonaChime(persona, sessionId).then(() => {
    if (sessionId !== activePlaybackId) return;
    const assetKey = persona === 'noura' ? 'noura_wake' : 'faris_wake';
    const played = playPreRecordedAudio(assetKey, callbacks, sessionId);
    if (!played) {
      const wakeText = persona === 'noura'
        ? 'لبيكِ! أنا نُورة معكِ، تفضلي بسؤالكِ.'
        : 'لبيك! أنا فارس معك، تفضل بسؤالك.';
      speakDynamicSpeech(wakeText, persona, callbacks, sessionId);
    }
  });
}

/**
 * Play Wake Word Activated confirmation ("تم تفعيل الاستماع للمناداة...")
 * Sequenced under a single session lock: Chime -> Cloned Studio Voice
 */
export function playWakeEnabledGreeting(
  persona: AssistantPersona,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
  }
) {
  const sessionId = stopAllAudio();
  playPersonaChime(persona, sessionId).then(() => {
    if (sessionId !== activePlaybackId) return;
    const assetKey = persona === 'noura' ? 'noura_wake_enabled' : 'faris_wake_enabled';
    const played = playPreRecordedAudio(assetKey, callbacks, sessionId);
    if (!played) {
      const enabledText = persona === 'noura'
        ? 'تم تفعيل الاستماع للمناداة. يمكنكِ مناداتي بقولكِ: يا نُورة.'
        : 'تم تفعيل الاستماع للمناداة. يمكنك مناداتي بقولك: يا فارس.';
      speakDynamicSpeech(enabledText, persona, callbacks, sessionId);
    }
  });
}

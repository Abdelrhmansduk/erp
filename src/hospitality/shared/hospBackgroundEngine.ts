/**
 * hospBackgroundEngine.ts
 * -----------------------
 * Full PWA Installation, Downloadable App Launcher & Background Execution Engine
 * for the KAS Hospitality & Client App (`cafe.kas-erp.com`).
 *
 * Capabilities:
 *  1. Captures `beforeinstallprompt` for 1-click native PWA/WebAPK installation on
 *     Android, Windows, and macOS, plus iPadOS/iOS Add-to-Home-Screen detection and
 *     downloadable standalone app launcher files.
 *  2. Registers `/sw.js` Service Worker + Background Sync (`kas-hosp-offline-sync`)
 *     + Periodic Background Sync (`kas-hosp-periodic-sync`).
 *  3. Runs an unthrottled inline Web Worker ticker (`12s`) so polling, heartbeats,
 *     client order tracking, and kitchen/delivery alerts keep running when minimized.
 *  4. Maintains an optional zero-noise PCM silent `<audio loop>` + `MediaSession`
 *     keep-alive stream so iPadOS, iOS, and Android keep the app process and Web Audio
 *     alarms active while running in the background or with screen locked.
 *  5. Dispatches native OS Background Notifications (`showNotification`) and updates
 *     installed app icon badges (`navigator.setAppBadge`).
 */

import { HOSP_PUBLIC_ORIGIN, isValidPairingCode, normalizePairingCode } from './hospitalityLogic';
import {
  buildSamePairingAppUrl,
  readDeviceToken,
  readSavedPairingCode,
  registerApkSamePairingHandoff,
} from './deviceClient';
import { unlockHospitalityAudio } from './soundEngine';

export interface KasNativeApkBridge {
  isNativeApk?: () => boolean;
  getApkVersion?: () => string;
  setBackgroundServiceEnabled?: (enabled: boolean, roleTitle?: string) => void;
  showNativeNotification?: (title: string, body: string, tag?: string) => void;
  requestBatteryExemption?: () => void;
}

function getNativeApkBridge(): KasNativeApkBridge | null {
  if (typeof window === 'undefined') return null;
  const anyWin = window as Window & { KasNativeApk?: KasNativeApkBridge };
  return anyWin.KasNativeApk ?? null;
}

export function isRunningInsideNativeAndroidApk(): boolean {
  const bridge = getNativeApkBridge();
  if (bridge?.isNativeApk?.() === true) return true;
  if (typeof navigator !== 'undefined' && /KasHospitalityApk\//i.test(navigator.userAgent || '')) {
    return true;
  }
  return false;
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export interface HospBackgroundState {
  isNativeAndroidApk: boolean;
  isStandaloneInstalled: boolean;
  canPromptNativeInstall: boolean;
  isAppleMobileOrTablet: boolean;
  serviceWorkerReady: boolean;
  backgroundModeEnabled: boolean;
  backgroundKeepAliveRunning: boolean;
  wakeLockActive: boolean;
  notificationPermission: NotificationPermission | 'unsupported';
  visibilityState: 'visible' | 'hidden';
  lastBackgroundTickAt: string | null;
  backgroundTicksCount: number;
}

const BG_ENABLED_STORAGE_KEY = 'kas-hosp-background-enabled-v1';
export const HOSP_BG_TICK_EVENT = 'kas-hosp-bg-tick';

type StateListener = (state: HospBackgroundState) => void;

const listeners = new Set<StateListener>();
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let workerInstance: Worker | null = null;
let fallbackIntervalId: number | undefined;
let keepAliveAudioEl: HTMLAudioElement | null = null;
let wakeLockSentinel: { release?: () => Promise<void> } | null = null;
let initialized = false;

function readInitialBgEnabled(): boolean {
  try {
    const raw = localStorage.getItem(BG_ENABLED_STORAGE_KEY);
    // Default ON so paired tablets & installed client apps work in background automatically
    return raw !== '0';
  } catch {
    return true;
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  if (isRunningInsideNativeAndroidApk()) return true;
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
    if (window.matchMedia?.('(display-mode: fullscreen)').matches) return true;
    if (window.matchMedia?.('(display-mode: window-controls-overlay)').matches) return true;
    if ((navigator as unknown as { standalone?: boolean }).standalone === true) return true;
  } catch {
    // ignore
  }
  return false;
}

function detectAppleTouch(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  // iPadOS 13+ reports Macintosh with multi-touch points
  if (/Macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1) return true;
  return false;
}

function readNotificationPerm(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

let state: HospBackgroundState = {
  isNativeAndroidApk: isRunningInsideNativeAndroidApk(),
  isStandaloneInstalled: detectStandalone(),
  canPromptNativeInstall: false,
  isAppleMobileOrTablet: detectAppleTouch(),
  serviceWorkerReady: false,
  backgroundModeEnabled: readInitialBgEnabled(),
  backgroundKeepAliveRunning: false,
  wakeLockActive: false,
  notificationPermission: readNotificationPerm(),
  visibilityState:
    typeof document !== 'undefined' && document.visibilityState === 'hidden' ? 'hidden' : 'visible',
  lastBackgroundTickAt: null,
  backgroundTicksCount: 0,
};

function updateState(patch: Partial<HospBackgroundState>): void {
  state = { ...state, ...patch };
  const snap = { ...state };
  listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // ignore
    }
  });
}

export function getHospitalityBackgroundState(): HospBackgroundState {
  return { ...state };
}

export function subscribeHospitalityBackgroundState(listener: StateListener): () => void {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Generates a valid 0.5-second 8kHz 8-bit mono PCM silent WAV data URI in memory.
 * Playing this loop keeps iPadOS / iOS / Android PWA processes & Web Audio active in the background.
 */
function buildSilentWavDataUri(): string {
  const sampleRate = 8000;
  const numSamples = 4000; // 0.5s
  const byteLength = 44 + numSamples;
  const buf = new Uint8Array(byteLength);
  const view = new DataView(buf.buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      buf[offset + i] = str.charCodeAt(i);
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + numSamples, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // ByteRate
  view.setUint16(32, 1, true); // BlockAlign
  view.setUint16(34, 8, true); // BitsPerSample = 8
  writeAscii(36, 'data');
  view.setUint32(40, numSamples, true);
  // 8-bit unsigned PCM silence midpoint is 128 (0x80)
  buf.fill(128, 44);

  let binary = '';
  for (let i = 0; i < buf.length; i += 1) {
    binary += String.fromCharCode(buf[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

async function startAudioKeepAlive(roleLabelAr = 'ضيافة مجموعة خالد السليم'): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return false;
  if (!state.backgroundModeEnabled) return false;
  try {
    await unlockHospitalityAudio();
    if (!keepAliveAudioEl) {
      const el = new Audio(buildSilentWavDataUri());
      el.loop = true;
      el.volume = 0.01;
      el.setAttribute('playsinline', 'true');
      el.setAttribute('webkit-playsinline', 'true');
      keepAliveAudioEl = el;
    }
    if (keepAliveAudioEl.paused) {
      await keepAliveAudioEl.play();
    }
    if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: roleLabelAr,
          artist: 'مجموعة خالد السليم القابضة',
          album: 'العمل والتنبيهات الفورية في الخلفية',
          artwork: [
            {
              src: '/hospitality/logos/group-logo.png',
              sizes: '512x512',
              type: 'image/png',
            },
          ],
        });
      } catch {
        // ignore
      }
    }
    updateState({ backgroundKeepAliveRunning: !keepAliveAudioEl.paused });
    return !keepAliveAudioEl.paused;
  } catch {
    updateState({ backgroundKeepAliveRunning: false });
    return false;
  }
}

function stopAudioKeepAlive(): void {
  if (keepAliveAudioEl) {
    try {
      keepAliveAudioEl.pause();
    } catch {
      // ignore
    }
  }
  updateState({ backgroundKeepAliveRunning: false });
}

async function acquireWakeLock(): Promise<void> {
  if (typeof navigator === 'undefined' || typeof document === 'undefined') return;
  if (!state.backgroundModeEnabled || document.visibilityState !== 'visible') return;
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      wakeLockSentinel = await nav.wakeLock.request('screen');
      updateState({ wakeLockActive: true });
    }
  } catch {
    updateState({ wakeLockActive: false });
  }
}

function emitBackgroundTick(reason: string): void {
  const nowIso = new Date().toISOString();
  updateState({
    lastBackgroundTickAt: nowIso,
    backgroundTicksCount: state.backgroundTicksCount + 1,
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(HOSP_BG_TICK_EVENT, { detail: { reason, at: nowIso } }));
  }
}

function startUnthrottledWebWorkerTicker(): void {
  if (typeof window === 'undefined') return;
  if (workerInstance || fallbackIntervalId !== undefined) return;

  try {
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
      const code = `
        let timer = setInterval(() => {
          self.postMessage({ type: 'HOSP_WORKER_TICK' });
        }, 12000);
        self.onmessage = (e) => {
          if (e.data === 'STOP') {
            clearInterval(timer);
          }
        };
      `;
      const blob = new Blob([code], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      workerInstance = new Worker(blobUrl);
      workerInstance.onmessage = (evt) => {
        if (evt.data?.type === 'HOSP_WORKER_TICK' && state.backgroundModeEnabled) {
          emitBackgroundTick('web-worker');
        }
      };
      return;
    }
  } catch {
    // Fall back to window interval below
  }

  fallbackIntervalId = window.setInterval(() => {
    if (state.backgroundModeEnabled) {
      emitBackgroundTick('interval-fallback');
    }
  }, 12_000);
}

async function registerHospitalityServiceWorker(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  // Only register Hospitality /sw.js when running inside the Hospitality entry (hosp-root)
  if (!document.getElementById('hosp-root')) return;

  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    swRegistration = reg;
    updateState({ serviceWorkerReady: true });

    // Register Periodic Background Sync when browser grants it
    const anyReg = reg as ServiceWorkerRegistration & {
      periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
    };
    if (anyReg.periodicSync) {
      await anyReg.periodicSync
        .register('kas-hosp-periodic-sync', { minInterval: 60_000 })
        .catch(() => {});
    }

    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event.data || {};
      if (msg.type === 'HOSP_SW_SYNC_WAKE') {
        emitBackgroundTick(msg.reason || 'service-worker');
      }
    });
  } catch {
    updateState({ serviceWorkerReady: false });
  }
}

export async function triggerBackgroundOfflineSyncTag(): Promise<void> {
  try {
    const reg = swRegistration || (await navigator.serviceWorker?.ready);
    const anyReg = reg as (ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    }) | null;
    if (anyReg?.sync) {
      await anyReg.sync.register('kas-hosp-offline-sync');
    }
  } catch {
    // ignore when Background Sync API is unsupported
  }
}

export function initHospitalityBackgroundAndPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  updateState({
    isNativeAndroidApk: isRunningInsideNativeAndroidApk(),
    isStandaloneInstalled: detectStandalone(),
    isAppleMobileOrTablet: detectAppleTouch(),
    notificationPermission: readNotificationPerm(),
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    updateState({ canPromptNativeInstall: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateState({
      isStandaloneInstalled: true,
      canPromptNativeInstall: false,
    });
  });

  const mql = window.matchMedia?.('(display-mode: standalone)');
  mql?.addEventListener?.('change', () => {
    updateState({ isStandaloneInstalled: detectStandalone() });
  });

  document.addEventListener('visibilitychange', () => {
    const vis = document.visibilityState === 'hidden' ? 'hidden' : 'visible';
    updateState({
      visibilityState: vis,
      notificationPermission: readNotificationPerm(),
    });
    if (vis === 'visible') {
      void acquireWakeLock();
      emitBackgroundTick('visibility-resume');
    }
  });

  // Unlock background audio keep-alive & wake lock on first user interaction
  const onFirstGesture = () => {
    if (state.backgroundModeEnabled) {
      void startAudioKeepAlive();
      void acquireWakeLock();
    }
  };
  window.addEventListener('pointerdown', onFirstGesture, { passive: true });

  void registerHospitalityServiceWorker();
  startUnthrottledWebWorkerTicker();
  void acquireWakeLock();
}

export async function setHospitalityBackgroundMode(
  enabled: boolean,
  roleLabelAr?: string
): Promise<HospBackgroundState> {
  try {
    localStorage.setItem(BG_ENABLED_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
  updateState({ backgroundModeEnabled: enabled });
  try {
    getNativeApkBridge()?.setBackgroundServiceEnabled?.(
      enabled,
      roleLabelAr || 'ضيافة مجموعة خالد السليم'
    );
  } catch {
    // ignore
  }

  if (enabled) {
    await requestHospitalityNotificationPermission();
    await startAudioKeepAlive(roleLabelAr);
    await acquireWakeLock();
    await triggerBackgroundOfflineSyncTag();
    emitBackgroundTick('manual-enable');
  } else {
    stopAudioKeepAlive();
    try {
      await wakeLockSentinel?.release?.();
    } catch {
      // ignore
    }
    wakeLockSentinel = null;
    updateState({ wakeLockActive: false });
  }
  return { ...state };
}

export async function requestHospitalityNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    updateState({ notificationPermission: 'unsupported' });
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    updateState({ notificationPermission: 'granted' });
    return 'granted';
  }
  try {
    const perm = await Notification.requestPermission();
    updateState({ notificationPermission: perm });
    return perm;
  } catch {
    const current = readNotificationPerm();
    updateState({ notificationPermission: current });
    return current;
  }
}

export async function triggerHospitalityAppInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredInstallPrompt) return 'unavailable';
  try {
    await deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      deferredInstallPrompt = null;
      updateState({ isStandaloneInstalled: true, canPromptNativeInstall: false });
      return 'accepted';
    }
    return 'dismissed';
  } catch {
    return 'unavailable';
  }
}

/**
 * Dispatches a native OS notification whenever the app is running in the background
 * (or when `forceEvenWhenVisible = true` for testing).
 */
export async function dispatchHospitalityBackgroundNotification(params: {
  title: string;
  body: string;
  tag?: string;
  requireInteraction?: boolean;
  forceEvenWhenVisible?: boolean;
}): Promise<boolean> {
  if (!state.backgroundModeEnabled && !params.forceEvenWhenVisible) return false;
  const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  if (!isHidden && !params.forceEvenWhenVisible) return false;

  // 1. Native Android APK high-priority notification channel (works even without browser Notification API)
  const nativeBridge = getNativeApkBridge();
  if (nativeBridge?.showNativeNotification) {
    try {
      nativeBridge.showNativeNotification(
        params.title,
        params.body,
        params.tag || `hosp-${Date.now()}`
      );
      return true;
    } catch {
      // Fall through to web notifications
    }
  }

  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;

  try {
    const reg = swRegistration || (await navigator.serviceWorker?.getRegistration?.('/'));
    if (reg?.active) {
      reg.active.postMessage({
        type: 'HOSP_SHOW_NOTIFICATION',
        title: params.title,
        body: params.body,
        tag: params.tag,
        requireInteraction: Boolean(params.requireInteraction),
        url: '/',
      });
      return true;
    }
    if (reg?.showNotification) {
      await reg.showNotification(params.title, {
        body: params.body,
        icon: '/hospitality/logos/group-logo.png',
        badge: '/hospitality/logos/group-logo.png',
        tag: params.tag || `hosp-${Date.now()}`,
        dir: 'rtl',
        lang: 'ar',
      });
      return true;
    }
  } catch {
    // Fallback to window Notification below
  }

  try {
    new Notification(params.title, {
      body: params.body,
      icon: '/hospitality/logos/group-logo.png',
      tag: params.tag,
      dir: 'rtl',
      lang: 'ar',
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Updates the installed PWA home-screen/taskbar badge count (`navigator.setAppBadge`).
 */
export function syncHospitalityAppBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (c?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (count > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(count).catch(() => {});
    } else if (count <= 0 && typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // ignore
  }
}

/**
 * Downloads a standalone App Launcher file onto the user's device (Desktop / Tablet / Mobile)
 * that opens the live Hospitality & Client App directly in full standalone view — preserving
 * the exact active pairing (`?pair=` / `#dt=`) whenever downloaded from a paired screen!
 */
export function downloadHospitalityAppLauncher(
  mode: 'client' | 'hospitality' | 'kitchen' = 'hospitality',
  options?: {
    targetUrl?: string;
    pairedTargetLabel?: string;
    explicitPairCode?: string | null;
    explicitDeviceToken?: string | null;
  }
): void {
  if (typeof document === 'undefined') return;

  const targetUrl =
    options?.targetUrl ||
    buildSamePairingAppUrl({
      includeInstallModal: false,
      explicitPairCode: options?.explicitPairCode,
      explicitDeviceToken: options?.explicitDeviceToken,
    }) ||
    HOSP_PUBLIC_ORIGIN;

  const baseTitle =
    mode === 'client'
      ? 'تطبيق العميل والضيافة — مجموعة خالد السليم'
      : mode === 'kitchen'
        ? 'تطبيق المطبخ والبار — ضيافة مجموعة خالد السليم'
        : 'تطبيق الضيافة والمطبخ والتوصيل — مجموعة خالد السليم';

  const appTitle = options?.pairedTargetLabel
    ? `${baseTitle} (${options.pairedTargetLabel})`
    : baseTitle;

  const subNote = options?.pairedTargetLabel
    ? `مربوط تلقائياً بنفس الربط: ${options.pairedTargetLabel} — يعمل في الخلفية دون الحاجة لإدخال رمز ربط.`
    : 'جاري فتح تطبيق الضيافة المتصل بالخلفية تلقائياً بنفس الربط...';

  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="theme-color" content="#141414" />
  <title>${escapeHtml(appTitle)}</title>
  <style>
    html, body { margin: 0; padding: 0; height: 100%; background: #ffffff; color: #141414; font-family: 'Readex Pro', system-ui, sans-serif; display: flex; align-items: center; justify-content: center; text-align: center; }
    .box { max-width: 440px; padding: 32px 24px; border: 1px solid #e0e0e0; border-radius: 24px; background: #f3f3f3; }
    h1 { font-size: 19px; margin: 0 0 10px; line-height: 1.45; }
    p { font-size: 13px; color: #707070; margin: 0 0 20px; line-height: 1.65; }
    a { display: inline-block; background: #141414; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 999px; font-size: 14px; font-weight: 700; }
  </style>
  <script>window.location.replace(${JSON.stringify(targetUrl)});</script>
</head>
<body>
  <div class="box">
    <h1>${escapeHtml(appTitle)}</h1>
    <p>${escapeHtml(subNote)}</p>
    <a href="${escapeHtml(targetUrl)}">فتح التطبيق بنفس الربط الآن</a>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download =
    mode === 'client'
      ? 'kas-hospitality-client-app.html'
      : mode === 'kitchen'
        ? 'kas-kitchen-kds-app.html'
        : 'kas-hospitality-app.html';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
}

export const HOSP_ANDROID_APK_PATH = '/hospitality/downloads/kas-hospitality.apk';

/**
 * Registers the same-pairing handoff on `cafe.kas-erp.com` and immediately downloads
 * the signed native Android `kas-hospitality.apk` package so that installing & opening
 * the APK automatically connects to the exact same Kitchen, Delivery, or Office pairing.
 */
export async function downloadHospitalityAndroidApk(options?: {
  pairedTargetLabel?: string;
  explicitPairCode?: string | null;
  explicitDeviceToken?: string | null;
}): Promise<void> {
  if (typeof document === 'undefined') return;

  // Fire same-pairing handoff registration (awaited briefly up to 900ms so DownloadManager shares session cleanly)
  const handoffPromise = registerApkSamePairingHandoff({
    explicitPairCode: options?.explicitPairCode,
    explicitDeviceToken: options?.explicitDeviceToken,
    pairedTargetLabel: options?.pairedTargetLabel,
  }).catch(() => false);

  await Promise.race([
    handoffPromise,
    new Promise<void>((resolve) => setTimeout(resolve, 850)),
  ]);

  const isHospOrigin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    (window.location.origin.includes('cafe.kas-erp.com') ||
      Boolean(document.getElementById('hosp-root')));

  const apkUrl = isHospOrigin
    ? HOSP_ANDROID_APK_PATH
    : `${HOSP_PUBLIC_ORIGIN}${HOSP_ANDROID_APK_PATH}`;

  const a = document.createElement('a');
  a.href = apkUrl;
  a.download = 'kas-hospitality.apk';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Builds an `intent://` / `kashosp://pair` URI to open an already-installed `kas-hospitality.apk`
 * directly with the exact same active pairing.
 */
export function buildAndroidApkDeepLink(options?: {
  explicitPairCode?: string | null;
  explicitDeviceToken?: string | null;
}): string {
  const code = normalizePairingCode(options?.explicitPairCode ?? readSavedPairingCode());
  const token = (options?.explicitDeviceToken ?? readDeviceToken() ?? '').trim();
  const params = new URLSearchParams();
  if (isValidPairingCode(code)) params.set('code', code);
  if (token.length >= 32 && token.length <= 256) params.set('dt', token);
  const qs = params.toString();
  return `kashosp://pair${qs ? `?${qs}` : ''}`;
}

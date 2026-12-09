/**
 * Real Client IP, Browser, OS & Device Identification Service
 * ============================================================
 * Detects and caches the authenticated device's real network IP address
 * (via first-party Cloudflare Edge `/api/device-telemetry` / `/api/edge-context`),
 * browser name & version, operating system, device type/model (Phone / Tablet / Desktop),
 * PWA standalone mode, ISP/ASN, and a deterministic non-invasive device fingerprint.
 *
 * Designed for Baseline Widely Available + Apple Safari (iOS/iPadOS 16.4+ & macOS),
 * Chrome, Edge, Samsung Internet, Firefox, and Android WebViews.
 */

export type DetectedDeviceCategory = 'mobile' | 'tablet' | 'desktop';

export interface ParsedClientEnvironment {
  browserName: string;
  browserVersion: string;
  browserLabel: string;
  osName: string;
  osVersion: string;
  osLabel: string;
  deviceType: DetectedDeviceCategory;
  deviceTypeAr: string;
  deviceModel: string;
  isPwaStandalone: boolean;
  isTouchDevice: boolean;
  screenResolution: string;
  language: string;
  timezone: string;
  userAgent: string;
  deviceFingerprint: string;
}

export interface DeviceTelemetrySnapshot extends ParsedClientEnvironment {
  ipAddress: string;
  ipVersion: 'IPv4' | 'IPv6' | 'LOCAL';
  ipSource: 'cloudflare-edge' | 'local-dev' | 'pending-fallback';
  ispOrganization: string | null;
  asn: number | null;
  city: string | null;
  country: string;
  colo: string;
  resolvedAt: string;
  /** Compact Arabic summary suitable for attendance & audit badges */
  summaryAr: string;
  /** Compact device + browser string for SQL `device_info` / `device` columns */
  compactDeviceBrowser: string;
}

const SESSION_CACHE_KEY = 'ALSULAIM_DEVICE_TELEMETRY_V1';
const CACHE_TTL_MS = 5 * 60 * 1000;

let memoryTelemetry: DeviceTelemetrySnapshot | null = null;
let memoryResolvedAtMs = 0;
let inflightPromise: Promise<DeviceTelemetrySnapshot> | null = null;

function computeDeterministicDeviceId(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 ^= ch;
    h2 = Math.imul(h2, 2246822507);
  }
  const part1 = (h1 >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
  const part2 = (h2 >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  return `DEV-${part1}${part2}`;
}

function cleanVersion(raw?: string | null): string {
  if (!raw) return '';
  const normalized = raw.replace(/_/g, '.').trim();
  const parts = normalized.split('.');
  return parts.slice(0, 2).join('.');
}

export interface ClientParseOptions {
  userAgent?: string;
  maxTouchPoints?: number;
  platform?: string;
  uaDataBrands?: Array<{ brand: string; version: string }>;
  uaDataMobile?: boolean;
  uaDataPlatform?: string;
  screenWidth?: number;
  screenHeight?: number;
  devicePixelRatio?: number;
  isStandalone?: boolean;
  language?: string;
  timezone?: string;
}

/**
 * Pure, deterministic parser for User-Agent + User-Agent Client Hints + Safari iPadOS heuristics.
 */
export function parseClientEnvironment(opts?: ClientParseOptions): ParsedClientEnvironment {
  const nav: any = typeof navigator !== 'undefined' ? navigator : undefined;
  const win: any = typeof window !== 'undefined' ? window : undefined;

  const ua =
    opts?.userAgent !== undefined
      ? String(opts.userAgent)
      : nav?.userAgent
        ? String(nav.userAgent)
        : '';

  const maxTouchPoints =
    opts?.maxTouchPoints !== undefined
      ? opts.maxTouchPoints
      : typeof nav?.maxTouchPoints === 'number'
        ? nav.maxTouchPoints
        : 0;

  const uaData = nav?.userAgentData;
  const brands: Array<{ brand: string; version: string }> =
    opts?.uaDataBrands ?? (Array.isArray(uaData?.brands) ? uaData.brands : []);
  const chPlatform = String(opts?.uaDataPlatform ?? uaData?.platform ?? '').trim();

  // 1. Operating System & Device Model Detection
  let osName = 'نظام غير معروف';
  let osVersion = '';
  let deviceModel = '';
  let deviceType: DetectedDeviceCategory = 'desktop';

  const isIpadOsDesktopMode =
    /Macintosh/i.test(ua) && maxTouchPoints > 1 && !/Windows|Android/i.test(ua);

  if (/iPhone/i.test(ua)) {
    osName = 'iOS';
    const m = ua.match(/CPU iPhone OS ([\d_]+)/i) || ua.match(/iPhone OS ([\d_]+)/i);
    osVersion = cleanVersion(m?.[1]);
    deviceModel = 'Apple iPhone';
    deviceType = 'mobile';
  } else if (/iPad/i.test(ua) || isIpadOsDesktopMode) {
    osName = 'iPadOS';
    const m = ua.match(/CPU OS ([\d_]+)/i) || ua.match(/Version\/([\d.]+)/i);
    osVersion = cleanVersion(m?.[1]);
    deviceModel = 'Apple iPad';
    deviceType = 'tablet';
  } else if (/iPod/i.test(ua)) {
    osName = 'iOS';
    deviceModel = 'Apple iPod';
    deviceType = 'mobile';
  } else if (/Android/i.test(ua)) {
    osName = 'Android';
    const verMatch = ua.match(/Android\s+([\d.]+)/i);
    osVersion = cleanVersion(verMatch?.[1]);
    // Extract Android device model token if available, e.g., "; SM-S928B Build/" or "; Pixel 9)"
    const modelMatch = ua.match(/Android\s+[\d.]+;\s*(?:[a-z]{2}(?:-[a-z]{2})?;\s*)?([^;)]+?)(?:\s+Build\/|\))/i);
    const rawModel = (modelMatch?.[1] || '').trim();
    if (rawModel && rawModel !== 'K' && rawModel.length <= 40) {
      deviceModel = rawModel;
    } else {
      deviceModel = /Mobile/i.test(ua) ? 'هاتف Android' : 'لوحي Android';
    }
    deviceType = /Mobile/i.test(ua) ? 'mobile' : 'tablet';
  } else if (/Windows NT/i.test(ua) || /^Windows$/i.test(chPlatform)) {
    osName = 'Windows';
    const ntMatch = ua.match(/Windows NT ([\d.]+)/i);
    const ntVer = ntMatch?.[1] || '';
    if (ntVer === '10.0') {
      osVersion = '10/11';
    } else if (ntVer === '6.3') {
      osVersion = '8.1';
    } else if (ntVer === '6.1') {
      osVersion = '7';
    }
    deviceModel = 'حاسب Windows';
    deviceType = 'desktop';
  } else if (/CrOS/i.test(ua)) {
    osName = 'ChromeOS';
    deviceModel = 'Chromebook';
    deviceType = 'desktop';
  } else if (/Mac OS X|Macintosh/i.test(ua) || /^macOS$/i.test(chPlatform)) {
    osName = 'macOS';
    const m = ua.match(/Mac OS X ([\d_]+)/i);
    osVersion = cleanVersion(m?.[1]);
    deviceModel = 'Apple Mac';
    deviceType = 'desktop';
  } else if (/Linux/i.test(ua)) {
    osName = 'Linux';
    deviceModel = 'حاسب Linux';
    deviceType = 'desktop';
  }

  if (opts?.uaDataMobile === true && deviceType === 'desktop') {
    deviceType = 'mobile';
  }

  // 2. Browser Name & Version Detection (ordered from most specific token to generic)
  let browserName = 'متصفح ويب';
  let browserVersion = '';

  const edgeBrand = brands.find((b) => /Microsoft Edge/i.test(b.brand));
  const operaBrand = brands.find((b) => /Opera/i.test(b.brand));
  const braveBrand = brands.find((b) => /Brave/i.test(b.brand));
  const chromeBrand = brands.find((b) => /Google Chrome/i.test(b.brand));

  if (/WhatsApp\/([\d.]+)/i.test(ua)) {
    browserName = 'WhatsApp In-App';
    browserVersion = cleanVersion(ua.match(/WhatsApp\/([\d.]+)/i)?.[1]);
  } else if (/Instagram\s+([\d.]+)/i.test(ua)) {
    browserName = 'Instagram WebView';
    browserVersion = cleanVersion(ua.match(/Instagram\s+([\d.]+)/i)?.[1]);
  } else if (/Snapchat\/([\d.]+)/i.test(ua) || /Snapchat/i.test(ua)) {
    browserName = 'Snapchat WebView';
    browserVersion = cleanVersion(ua.match(/Snapchat\/?([\d.]+)/i)?.[1]);
  } else if (/SamsungBrowser\/([\d.]+)/i.test(ua)) {
    browserName = 'Samsung Internet';
    browserVersion = cleanVersion(ua.match(/SamsungBrowser\/([\d.]+)/i)?.[1]);
  } else if (/EdgiOS\/([\d.]+)/i.test(ua) || /EdgA\/([\d.]+)/i.test(ua) || /Edg\/([\d.]+)/i.test(ua)) {
    browserName = 'Microsoft Edge';
    const m =
      ua.match(/EdgiOS\/([\d.]+)/i) ||
      ua.match(/EdgA\/([\d.]+)/i) ||
      ua.match(/Edg\/([\d.]+)/i);
    browserVersion = cleanVersion(m?.[1] || edgeBrand?.version);
  } else if (/OPR\/([\d.]+)/i.test(ua) || /OPiOS\/([\d.]+)/i.test(ua) || operaBrand) {
    browserName = 'Opera';
    const m = ua.match(/OPR\/([\d.]+)/i) || ua.match(/OPiOS\/([\d.]+)/i);
    browserVersion = cleanVersion(m?.[1] || operaBrand?.version);
  } else if (braveBrand) {
    browserName = 'Brave';
    browserVersion = cleanVersion(braveBrand.version);
  } else if (/FxiOS\/([\d.]+)/i.test(ua) || /Firefox\/([\d.]+)/i.test(ua)) {
    browserName = 'Mozilla Firefox';
    const m = ua.match(/FxiOS\/([\d.]+)/i) || ua.match(/Firefox\/([\d.]+)/i);
    browserVersion = cleanVersion(m?.[1]);
  } else if (/CriOS\/([\d.]+)/i.test(ua)) {
    browserName = 'Google Chrome';
    browserVersion = cleanVersion(ua.match(/CriOS\/([\d.]+)/i)?.[1]);
  } else if (/Chrome\/([\d.]+)/i.test(ua) || chromeBrand) {
    browserName = 'Google Chrome';
    const m = ua.match(/Chrome\/([\d.]+)/i);
    browserVersion = cleanVersion(m?.[1] || chromeBrand?.version);
  } else if (/Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Android/i.test(ua)) {
    browserName = 'Apple Safari';
    browserVersion = cleanVersion(ua.match(/Version\/([\d.]+)/i)?.[1]);
  } else if (!ua) {
    browserName = 'Automated / Server';
  }

  const isPwaStandalone =
    opts?.isStandalone !== undefined
      ? opts.isStandalone
      : Boolean(
          (win?.matchMedia && win.matchMedia('(display-mode: standalone)').matches) ||
            nav?.standalone === true
        );

  const sw = opts?.screenWidth ?? (win?.screen?.width || win?.innerWidth || 0);
  const sh = opts?.screenHeight ?? (win?.screen?.height || win?.innerHeight || 0);
  const dpr = opts?.devicePixelRatio ?? (win?.devicePixelRatio || 1);
  const screenResolution = sw > 0 && sh > 0 ? `${sw}×${sh} @${Math.round(dpr * 10) / 10}x` : 'N/A';

  const language = opts?.language ?? (nav?.language ? String(nav.language) : 'ar-SA');
  let timezone = opts?.timezone ?? '';
  if (!timezone) {
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Riyadh';
    } catch {
      timezone = 'Asia/Riyadh';
    }
  }

  const browserLabel = browserVersion ? `${browserName} ${browserVersion}` : browserName;
  const osLabel = osVersion ? `${osName} ${osVersion}` : osName;
  const deviceTypeAr =
    deviceType === 'mobile'
      ? 'هاتف ذكي'
      : deviceType === 'tablet'
        ? 'جهاز لوحي'
        : 'حاسب آلي';

  const hwCores = typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 0;
  const fingerprintSeed = [
    osName,
    osVersion,
    deviceModel,
    browserName,
    `${Math.min(sw, sh)}x${Math.max(sw, sh)}`,
    String(Math.round(dpr * 10)),
    String(hwCores),
    timezone,
  ].join('|');
  const deviceFingerprint = computeDeterministicDeviceId(fingerprintSeed);

  return {
    browserName,
    browserVersion,
    browserLabel,
    osName,
    osVersion,
    osLabel,
    deviceType,
    deviceTypeAr,
    deviceModel: deviceModel || deviceTypeAr,
    isPwaStandalone,
    isTouchDevice: maxTouchPoints > 0 || deviceType !== 'desktop',
    screenResolution,
    language,
    timezone,
    userAgent: ua,
    deviceFingerprint,
  };
}

function buildTelemetrySnapshot(
  env: ParsedClientEnvironment,
  net?: {
    ipAddress?: string | null;
    ipVersion?: 'IPv4' | 'IPv6' | 'LOCAL';
    ipSource?: 'cloudflare-edge' | 'local-dev' | 'pending-fallback';
    ispOrganization?: string | null;
    asn?: number | null;
    city?: string | null;
    country?: string | null;
    colo?: string | null;
  }
): DeviceTelemetrySnapshot {
  const rawIp = (net?.ipAddress || '').trim();
  const ipAddress = rawIp && rawIp !== '0.0.0.0' ? rawIp : '127.0.0.1';
  const ipVersion: 'IPv4' | 'IPv6' | 'LOCAL' =
    net?.ipVersion ||
    (ipAddress === '127.0.0.1' ? 'LOCAL' : ipAddress.includes(':') ? 'IPv6' : 'IPv4');
  const ipSource = net?.ipSource || 'pending-fallback';
  const pwaTag = env.isPwaStandalone ? ' (تطبيق PWA)' : '';
  const compactDeviceBrowser = `${env.deviceModel} • ${env.osLabel} • ${env.browserLabel}${pwaTag}`;
  const locationLabel = net?.city
    ? `${net.city}${net.country ? ` (${net.country})` : ''}`
    : net?.country || 'SA';
  const summaryAr = `IP: ${ipAddress} | ${env.deviceTypeAr} (${env.deviceModel}) | ${env.browserLabel} — ${env.osLabel} | الموقع: ${locationLabel}`;

  return {
    ...env,
    ipAddress,
    ipVersion,
    ipSource,
    ispOrganization: net?.ispOrganization || null,
    asn: typeof net?.asn === 'number' ? net.asn : null,
    city: net?.city || null,
    country: net?.country || 'SA',
    colo: net?.colo || 'EDGE',
    resolvedAt: new Date().toISOString(),
    summaryAr,
    compactDeviceBrowser,
  };
}

function readSessionCachedTelemetry(): DeviceTelemetrySnapshot | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DeviceTelemetrySnapshot;
    if (parsed && parsed.ipAddress && parsed.browserLabel) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeSessionCachedTelemetry(snap: DeviceTelemetrySnapshot): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(snap));
  } catch {
    // ignore quota errors
  }
}

/**
 * Synchronously returns the best-known Device + Browser + IP telemetry.
 * If the real Edge IP hasn't been fetched yet, returns real parsed Browser/OS/Device immediately
 * and triggers an asynchronous Edge IP lookup in the background.
 */
export function getCachedDeviceTelemetry(): DeviceTelemetrySnapshot {
  if (memoryTelemetry && Date.now() - memoryResolvedAtMs < CACHE_TTL_MS) {
    return memoryTelemetry;
  }

  const fromSession = readSessionCachedTelemetry();
  if (fromSession) {
    memoryTelemetry = fromSession;
    memoryResolvedAtMs = Date.now();
    if (fromSession.ipSource === 'pending-fallback' && import.meta.env?.MODE !== 'test') {
      void resolveDeviceTelemetry();
    }
    return fromSession;
  }

  const env = parseClientEnvironment();
  const initial = buildTelemetrySnapshot(env, {
    ipAddress: '127.0.0.1',
    ipVersion: 'LOCAL',
    ipSource: 'pending-fallback',
  });

  if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
    void resolveDeviceTelemetry();
  }

  return initial;
}

/**
 * Resolves the real client IP, ISP/ASN, geo city/country, and browser/OS metadata
 * from the first-party Cloudflare Edge endpoint `/api/device-telemetry`.
 */
export async function resolveDeviceTelemetry(
  options?: { forceRefresh?: boolean; fetchImpl?: typeof fetch }
): Promise<DeviceTelemetrySnapshot> {
  const force = Boolean(options?.forceRefresh);
  if (
    !force &&
    memoryTelemetry &&
    memoryTelemetry.ipSource !== 'pending-fallback' &&
    Date.now() - memoryResolvedAtMs < CACHE_TTL_MS
  ) {
    return memoryTelemetry;
  }

  if (!force && inflightPromise) {
    return inflightPromise;
  }

  const fetchFn = options?.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  const env = parseClientEnvironment();

  if (!fetchFn) {
    const snap = buildTelemetrySnapshot(env, {
      ipAddress: '127.0.0.1',
      ipVersion: 'LOCAL',
      ipSource: 'local-dev',
    });
    memoryTelemetry = snap;
    memoryResolvedAtMs = Date.now();
    return snap;
  }

  inflightPromise = (async () => {
    try {
      const res = await fetchFn('/api/device-telemetry', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });

      if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
        const data: any = await res.json();
        const detectedIp = String(
          data?.clientIp || data?.network?.clientIp || '127.0.0.1'
        ).trim();
        const provider = data?.provider === 'cloudflare-pages-pro' ? 'cloudflare-edge' : 'local-dev';
        const snap = buildTelemetrySnapshot(env, {
          ipAddress: detectedIp,
          ipVersion: data?.ipVersion || data?.network?.ipVersion,
          ipSource: provider,
          ispOrganization: data?.network?.asOrganization || null,
          asn: typeof data?.network?.asn === 'number' ? data.network.asn : null,
          city: data?.network?.city || null,
          country: data?.network?.country || 'SA',
          colo: data?.network?.colo || 'EDGE',
        });
        memoryTelemetry = snap;
        memoryResolvedAtMs = Date.now();
        writeSessionCachedTelemetry(snap);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('erp-device-telemetry-ready', { detail: snap }));
        }
        return snap;
      }
    } catch {
      // Fallback cleanly when offline or in isolated test runner
    } finally {
      inflightPromise = null;
    }

    const fallbackSnap = buildTelemetrySnapshot(env, {
      ipAddress: '127.0.0.1',
      ipVersion: 'LOCAL',
      ipSource: 'local-dev',
    });
    memoryTelemetry = fallbackSnap;
    memoryResolvedAtMs = Date.now();
    return fallbackSnap;
  })();

  return inflightPromise;
}

/** Reset internal cache (used in unit tests). */
export function resetDeviceTelemetryCacheForTests(): void {
  memoryTelemetry = null;
  memoryResolvedAtMs = 0;
  inflightPromise = null;
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(SESSION_CACHE_KEY);
    } catch {
      // ignore
    }
  }
}

// Warm up real client IP eagerly on browser startup (skipped in automated Vitest runs)
if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
  setTimeout(() => {
    void resolveDeviceTelemetry();
  }, 80);
}

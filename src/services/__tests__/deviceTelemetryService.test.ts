import { describe, it, expect, beforeEach } from 'vitest';
import {
  parseClientEnvironment,
  resolveDeviceTelemetry,
  getCachedDeviceTelemetry,
  resetDeviceTelemetryCacheForTests,
} from '../deviceTelemetryService';

describe('deviceTelemetryService — Real Client IP, Browser, OS & Device Detection', () => {
  beforeEach(() => {
    resetDeviceTelemetryCacheForTests();
  });

  it('accurately detects Apple iPhone Safari on iOS', () => {
    const parsed = parseClientEnvironment({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      screenWidth: 393,
      screenHeight: 852,
      devicePixelRatio: 3,
      isStandalone: true,
    });

    expect(parsed.osName).toBe('iOS');
    expect(parsed.osVersion).toBe('18.1');
    expect(parsed.browserName).toBe('Apple Safari');
    expect(parsed.browserVersion).toBe('18.1');
    expect(parsed.deviceType).toBe('mobile');
    expect(parsed.deviceModel).toBe('Apple iPhone');
    expect(parsed.isPwaStandalone).toBe(true);
    expect(parsed.deviceFingerprint).toMatch(/^DEV-[A-F0-9]{10}$/);
  });

  it('accurately detects iPadOS 17+ requesting desktop-class Safari UA via maxTouchPoints', () => {
    const parsed = parseClientEnvironment({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
      maxTouchPoints: 5,
      screenWidth: 1024,
      screenHeight: 1366,
    });

    expect(parsed.osName).toBe('iPadOS');
    expect(parsed.deviceType).toBe('tablet');
    expect(parsed.deviceModel).toBe('Apple iPad');
    expect(parsed.browserName).toBe('Apple Safari');
  });

  it('accurately detects Android Samsung Galaxy phone model and Chrome / Samsung Internet', () => {
    const samsung = parseClientEnvironment({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; SM-S928B Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
    });

    expect(samsung.osName).toBe('Android');
    expect(samsung.osVersion).toBe('14');
    expect(samsung.deviceType).toBe('mobile');
    expect(samsung.deviceModel).toBe('SM-S928B');
    expect(samsung.browserName).toBe('Samsung Internet');
    expect(samsung.browserVersion).toBe('26.0');
  });

  it('accurately detects Windows 10/11 Microsoft Edge desktop browser', () => {
    const edge = parseClientEnvironment({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70',
      maxTouchPoints: 0,
      screenWidth: 1920,
      screenHeight: 1080,
    });

    expect(edge.osName).toBe('Windows');
    expect(edge.osVersion).toBe('10/11');
    expect(edge.browserName).toBe('Microsoft Edge');
    expect(edge.browserVersion).toBe('131.0');
    expect(edge.deviceType).toBe('desktop');
  });

  it('resolves and caches real client IP, ISP/ASN, and city from Cloudflare Edge /api/device-telemetry', async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          ok: true,
          provider: 'cloudflare-pages-pro',
          clientIp: '93.168.44.112',
          ipVersion: 'IPv4',
          network: {
            clientIp: '93.168.44.112',
            ipVersion: 'IPv4',
            colo: 'RUH',
            country: 'SA',
            city: 'Riyadh',
            asn: 25019,
            asOrganization: 'Saudi Telecom Company JSC',
          },
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      );

    const snap = await resolveDeviceTelemetry({ forceRefresh: true, fetchImpl: fakeFetch });
    expect(snap.ipAddress).toBe('93.168.44.112');
    expect(snap.ipVersion).toBe('IPv4');
    expect(snap.ipSource).toBe('cloudflare-edge');
    expect(snap.city).toBe('Riyadh');
    expect(snap.country).toBe('SA');
    expect(snap.colo).toBe('RUH');
    expect(snap.ispOrganization).toBe('Saudi Telecom Company JSC');

    const cached = getCachedDeviceTelemetry();
    expect(cached.ipAddress).toBe('93.168.44.112');
    expect(cached.summaryAr).toContain('93.168.44.112');
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import {
  computeRollingDesktopQrToken,
  createDesktopAttendanceQrChallenge,
  evaluateOrAutoAnchorOfficeDesktopIp,
  extractDeskQrPayload,
  resolveDesktopQrScanOnPhone,
  verifyDesktopQrFromEmployeePhone,
  verifyOfficeEnvironmentFromSnapshot,
  verifyPostScanCodeOnDesktop,
} from '../officeDesktopAttendanceBridgeService';
import type { DeviceTelemetrySnapshot } from '../deviceTelemetryService';

function makeMockTelemetry(
  overrides: Partial<DeviceTelemetrySnapshot>
): DeviceTelemetrySnapshot {
  return {
    browserName: 'Google Chrome',
    browserVersion: '131.0',
    browserLabel: 'Google Chrome 131.0',
    osName: 'Windows',
    osVersion: '10/11',
    osLabel: 'Windows 10/11',
    deviceType: 'desktop',
    deviceTypeAr: 'حاسب آلي',
    deviceModel: 'حاسب Windows',
    isPwaStandalone: false,
    isTouchDevice: false,
    screenResolution: '1920×1080 @1x',
    language: 'ar-SA',
    timezone: 'Asia/Riyadh',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    deviceFingerprint: 'DEV-DESK000001',
    ipAddress: '212.118.14.55',
    ipVersion: 'IPv4',
    ipSource: 'cloudflare-edge',
    ispOrganization: 'STC Corporate Fiber',
    asn: 25019,
    city: 'Riyadh',
    country: 'SA',
    colo: 'RUH',
    resolvedAt: new Date().toISOString(),
    summaryAr: 'IP: 212.118.14.55',
    compactDeviceBrowser: 'حاسب Windows • Windows 10/11 • Google Chrome 131.0',
    ...overrides,
  };
}

describe('officeDesktopAttendanceBridgeService — Same-Building Office Anchor IP, AI Scene & QR Bridge', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('auto-anchors the 1st Company Desktop PC IP and detects mismatches from housing Wi-Fi/4G', async () => {
    const user = {
      id: 'emp-saf-01',
      email: 'h.hassan.safir@kas.sa',
      full_name: 'حسن السفير',
      company_id: 'SAF',
    };

    const firstDesktopTel = makeMockTelemetry({
      deviceType: 'desktop',
      ipAddress: '212.118.14.55',
    });
    const firstEval = await evaluateOrAutoAnchorOfficeDesktopIp(user, firstDesktopTel);
    expect(firstEval.autoAnchoredFirstDesktop).toBe(true);
    expect(firstEval.ipMatchesOffice).toBe(true);
    expect(firstEval.anchor?.office_ip_address).toBe('212.118.14.55');

    // Second check from a different IP (e.g. upstairs housing router or mobile 5G)
    const housingTel = makeMockTelemetry({
      deviceType: 'mobile',
      deviceModel: 'Apple iPhone',
      osName: 'iOS',
      ipAddress: '151.254.99.10',
    });
    const secondEval = await evaluateOrAutoAnchorOfficeDesktopIp(user, housingTel);
    expect(secondEval.ipMatchesOffice).toBe(false);
    expect(secondEval.anchor?.office_ip_address).toBe('212.118.14.55');
  });

  it('blocks generating a Desktop QR challenge from a mobile phone', async () => {
    const user = {
      id: 'emp-saf-01',
      email: 'h.hassan.safir@kas.sa',
      full_name: 'حسن السفير',
      company_id: 'SAF',
    };
    const phoneTel = makeMockTelemetry({
      deviceType: 'mobile',
      deviceModel: 'Apple iPhone',
      osName: 'iOS',
    });

    const res = await createDesktopAttendanceQrChallenge({
      user,
      direction: 'CHECK_IN',
      telemetryOverride: phoneTel,
    });
    expect(res.ok).toBe(false);
    expect(res.reasonAr).toContain('الكمبيوتر المكتبية');
  });

  it('verifies a live 15-second rolling Desktop QR from the same employee phone and blocks expired or cross-employee scans', async () => {
    const empA = {
      id: 'emp-saf-01',
      email: 'h.hassan.safir@kas.sa',
      full_name: 'حسن السفير',
      company_id: 'SAF',
    };
    const empB = {
      id: 'emp-yaq-02',
      email: 'h.yousef.yaqoot@kas.sa',
      full_name: 'يوسف الياقوت',
      company_id: 'YAQ',
    };

    const desktopTel = makeMockTelemetry({
      deviceType: 'desktop',
      ipAddress: '212.118.14.55',
    });
    const phoneTel = makeMockTelemetry({
      deviceType: 'mobile',
      osName: 'iOS',
      deviceModel: 'Apple iPhone',
      ipAddress: '151.254.80.12',
      deviceFingerprint: 'DEV-IPHONE001',
    });

    const created = await createDesktopAttendanceQrChallenge({
      user: empA,
      direction: 'CHECK_IN',
      telemetryOverride: desktopTel,
    });
    expect(created.ok).toBe(true);
    const challenge = created.challenge!;

    // Align inside a 15-second rolling QR window so +3_000ms never straddles a bucket boundary
    const baseNowMs = Math.floor(Date.now() / 15_000) * 15_000 + 2_000;
    const validToken = computeRollingDesktopQrToken({
      challengeId: challenge.id,
      challengeSecret: challenge.challenge_secret,
      employeeKey: challenge.employee_key,
      nowMs: baseNowMs,
    });

    const mockAiOfficeOk: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          ok: true,
          aiEvaluated: true,
          isOfficeEnvironment: true,
          environmentType: 'OFFICE',
          monitorVisible: true,
          confidence: 95,
          detectedObjectsAr: ['شاشة كمبيوتر الشركة', 'مكتب عمل', 'كرسي مكتبي'],
          verdictAr: 'بيئة مكتبية معتمدة',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    // 1. Cross-employee spoofing attempt (Emp B tries to scan Emp A's Desktop QR) -> REJECTED
    const spoofAttempt = await verifyDesktopQrFromEmployeePhone({
      user: empB,
      scannedInput: validToken.qrPayload,
      phoneLiveSnapshotDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      nowMs: baseNowMs,
      telemetryOverride: phoneTel,
      fetchImpl: mockAiOfficeOk,
    });
    expect(spoofAttempt.ok).toBe(false);

    // 2. Expired screenshot attempt (60 seconds later -> 4 slots ahead) -> REJECTED
    const expiredAttempt = await verifyDesktopQrFromEmployeePhone({
      user: empA,
      scannedInput: validToken.qrPayload,
      phoneLiveSnapshotDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      nowMs: baseNowMs + 60_000,
      telemetryOverride: phoneTel,
      fetchImpl: mockAiOfficeOk,
    });
    expect(expiredAttempt.ok).toBe(false);

    // 3. Valid live scan by Emp A within the 15s window + office monitor frame -> VERIFIED!
    const validScan = await verifyDesktopQrFromEmployeePhone({
      user: empA,
      scannedInput: validToken.qrPayload,
      phoneLiveSnapshotDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      nowMs: baseNowMs + 3_000,
      telemetryOverride: phoneTel,
      fetchImpl: mockAiOfficeOk,
    });
    expect(validScan.ok).toBe(true);
    expect(validScan.challenge?.status).toBe('VERIFIED');
    expect(validScan.sceneResult?.detectedObjectsAr).toContain('مكتب عمل');
  });

  it('verifies office elements locally without AI and supports phone QR scan to post-scan entry code unlock', async () => {
    let networkAiCalled = false;
    const guardNoAiFetch: typeof fetch = async () => {
      networkAiCalled = true;
      throw new Error('AI API must not be called');
    };

    const user = {
      id: 'emp-dar-09',
      email: 'r.aljbr.housing@kas.sa',
      full_name: 'رعد الجبر',
      company_id: 'DAR',
    };

    // 1. Local non-AI verification on valid snapshot must NOT call AI endpoints
    const okScene = await verifyOfficeEnvironmentFromSnapshot(
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
      'EMPLOYEE_WIDE',
      guardNoAiFetch
    );
    expect(networkAiCalled).toBe(false);
    expect(okScene.ok).toBe(true);
    expect(okScene.aiEvaluated).toBe(false);
    expect(okScene.isOfficeEnvironment).toBe(true);

    // 2. Rejects empty / incomplete snapshot locally without AI
    const badScene = await verifyOfficeEnvironmentFromSnapshot('invalid-frame', 'EMPLOYEE_WIDE', guardNoAiFetch);
    expect(badScene.ok).toBe(false);
    expect(badScene.isOfficeEnvironment).toBe(false);
    expect(networkAiCalled).toBe(false);

    // 3. Computer generates rolling QR URL -> Phone scans QR URL -> reveals postScanUnlockCode -> Computer verifies code
    const desktopTel = makeMockTelemetry({
      deviceType: 'desktop',
      ipAddress: '212.118.14.88',
    });
    const created = await createDesktopAttendanceQrChallenge({
      user,
      direction: 'CHECK_IN',
      telemetryOverride: desktopTel,
    });
    expect(created.ok).toBe(true);
    const ch = created.challenge!;

    // Align inside a 15-second rolling QR window so +2_000ms never straddles a bucket boundary
    const nowMs = Math.floor(Date.now() / 15_000) * 15_000 + 2_000;
    const token = computeRollingDesktopQrToken({
      challengeId: ch.id,
      challengeSecret: ch.challenge_secret,
      employeeKey: ch.employee_key,
      nowMs,
      originUrl: 'https://ewaa.kas-erp.com',
    });
    expect(token.qrScanUrl).toContain('https://ewaa.kas-erp.com/launcher?desk_qr=');
    expect(extractDeskQrPayload(token.qrScanUrl)).toBe(token.qrPayload);

    const phoneScan = await resolveDesktopQrScanOnPhone(token.qrScanUrl, nowMs + 1_000);
    expect(phoneScan.ok).toBe(true);
    expect(phoneScan.postScanUnlockCode).toBe(token.postScanUnlockCode);
    expect(phoneScan.postScanUnlockCode).toMatch(/^\d{6}$/);

    // Reject wrong entry code on desktop
    const wrongDesktop = await verifyPostScanCodeOnDesktop({
      challenge: ch,
      enteredCode: '000000',
      nowMs: nowMs + 2_000,
    });
    if (token.postScanUnlockCode !== '000000' && token.sixDigitCode !== '000000') {
      expect(wrongDesktop.ok).toBe(false);
    }

    // Accept the revealed post-scan entry code on desktop
    const okDesktop = await verifyPostScanCodeOnDesktop({
      challenge: ch,
      enteredCode: phoneScan.postScanUnlockCode!,
      nowMs: nowMs + 2_000,
    });
    expect(okDesktop.ok).toBe(true);
  });
});

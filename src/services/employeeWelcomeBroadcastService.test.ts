import { describe, it, expect, beforeEach, vi } from 'vitest';
import { saveUnifiedEmployeeProfile } from './employeeProfileSync';
import {
  authService,
  generateOfficialKasCorporateEmail,
  generateStrongClientPassword,
  getFullStaffDirectory,
  provisionNewlyAddedHrEmployeeAccount,
  transliterateArabicNameToLatin,
  validateAllowedCorporateEmail,
} from './authService';
// @ts-expect-error pure ESM Node/Edge session bridge module
import { kasSessionBridge } from '../../scripts/lib/kasSessionBridge.mjs';
import {
  DEFAULT_COMPANY_DISPLAY_SCREENS,
  buildMailtoWelcomeHref,
  buildScreenWebPlayerUrl,
  buildWelcomeEmailQrPayload,
  buildWhatsAppWelcomeMessage,
  filterActiveBroadcastsForScreen,
  triggerNewEmployeeOnboardingConsequences,
  type WelcomeBroadcastRecord,
} from './employeeWelcomeBroadcastService';
import { generateRealQrSvg } from '../utils/realBarcodeGenerator';
import {
  calculateFamilyAirTicketEntitlement,
  calculateRetroactivePayAdjustment,
  evaluateLeaveQuotaAndReplacement,
  evaluatePayrollCutoffWindow,
} from './hrAdvancedComplianceEngine';
import {
  auditAllEmployeesDedicatedTotpIsolation,
  getDefaultGlobalTwoFactorPolicy,
  getLoginChallengeForUser,
  getUserTwoFactorStatus,
  verifyLoginSecondFactor,
} from './googleTwoFactorService';
import { realErpDataStore } from './realErpDataStore';

describe('New Employee Welcome, 7-Step Onboarding Consequences & Smart Signage Engine', () => {
  beforeEach(() => {
    realErpDataStore.purgeAllDemoData();
  });

  it('executes all 7 onboarding consequences and broadcasts welcome card to company screens', async () => {
    const res = await triggerNewEmployeeOnboardingConsequences({
      companyId: 'SAF',
      companyNameAr: 'مجموعة خالد السليم القابضة',
      employeeId: 'EMP-TEST-701',
      employeeCode: 'EMP-SAF-701',
      employeeName: 'سعود عبدالله القحطاني',
      nationalId: '1098765432',
      jobTitle: 'أخصائي أول تحول رقمي',
      department: 'الموارد البشرية',
      branch: 'المقر الرئيسي - الرياض',
      hireDate: '2026-11-15',
      salary: 12000,
      phone: '0551234567',
      email: 'saud.q@kas.sa',
      buddyName: 'فهد العتيبي',
      targetScreenIds: ['ALL'],
      autoBroadcastToScreens: true,
    });

    expect(res.consequencesSummary).toHaveLength(7);
    expect(res.consequencesSummary.every((s) => s.completed)).toBe(true);
    expect(res.journey.step_iam_email_ready).toBe(true);
    expect(res.journey.step_qiwa_contract_issued).toBe(true);
    expect(res.journey.step_gosi_registered).toBe(true);
    expect(res.journey.step_medical_insurance_added).toBe(true);
    expect(res.journey.step_starter_custody_assigned).toBe(true);
    expect(res.journey.step_shift_geofence_linked).toBe(true);
    expect(res.journey.step_circular_published).toBe(true);

    const contracts = await realErpDataStore.getRecords<{ id: string; employee_id: string }>(
      'employee_contracts',
      []
    );
    expect(contracts.some((c) => c.employee_id === 'EMP-TEST-701')).toBe(true);

    const custodies = await realErpDataStore.getRecords<{ id: string; employee_id: string }>(
      'custodies',
      []
    );
    expect(custodies.filter((c) => c.employee_id === 'EMP-TEST-701').length).toBeGreaterThanOrEqual(
      2
    );

    const broadcasts = await realErpDataStore.getRecords<WelcomeBroadcastRecord>(
      'hr_welcome_broadcasts',
      []
    );
    expect(broadcasts.some((b) => b.employee_id === 'EMP-TEST-701' && b.is_active)).toBe(true);
  });

  it('filters active broadcasts across ALL company screens and targeted branch screens', () => {
    expect(DEFAULT_COMPANY_DISPLAY_SCREENS.length).toBeGreaterThanOrEqual(6);

    const sampleBroadcasts: WelcomeBroadcastRecord[] = [
      {
        id: 'WBC-1',
        company_id: 'SAF',
        company_name_ar: 'مجموعة خالد السليم',
        employee_id: 'E1',
        employee_code: 'EMP-01',
        employee_name: 'أحمد العلي',
        job_title: 'محاسب',
        department: 'المالية',
        branch: 'الرياض',
        hire_date: '2026-11-14',
        buddy_name: 'فهد',
        headline_ar: 'مرحباً',
        welcome_quote_ar: 'أهلاً بك',
        target_screen_ids: ['ALL'],
        slide_duration_seconds: 10,
        is_active: true,
        broadcasted_by: 'HR',
        created_at: '2026-11-14T10:00:00Z',
      },
      {
        id: 'WBC-2',
        company_id: 'SAF',
        company_name_ar: 'مجموعة خالد السليم',
        employee_id: 'E2',
        employee_code: 'EMP-02',
        employee_name: 'خالد الحربي',
        job_title: 'مشرف فرع',
        department: 'التشغيل',
        branch: 'جدة',
        hire_date: '2026-11-14',
        buddy_name: 'سالم',
        headline_ar: 'مرحباً',
        welcome_quote_ar: 'أهلاً بك في جدة',
        target_screen_ids: ['SCR-JEDDAH-BR'],
        slide_duration_seconds: 12,
        is_active: true,
        broadcasted_by: 'HR',
        created_at: '2026-11-14T10:05:00Z',
      },
    ];

    const lobbySlides = filterActiveBroadcastsForScreen(sampleBroadcasts, 'SCR-HQ-LOBBY', 'SAF');
    expect(lobbySlides.map((s) => s.id)).toEqual(['WBC-1']);

    const jeddahSlides = filterActiveBroadcastsForScreen(sampleBroadcasts, 'SCR-JEDDAH-BR', 'SAF');
    expect(jeddahSlides.map((s) => s.id)).toEqual(['WBC-1', 'WBC-2']);
  });

  it('builds valid internet web screen URLs, WhatsApp welcome text, and mailto links', () => {
    const url = buildScreenWebPlayerUrl('SCR-HQ-LOBBY', 'SAF');
    expect(url).toContain('signage_screen=SCR-HQ-LOBBY');
    expect(url).toContain('company=SAF');

    const bc: WelcomeBroadcastRecord = {
      id: 'WBC-WA',
      company_id: 'SAF',
      company_name_ar: 'مجموعة خالد السليم القابضة',
      employee_id: 'E9',
      employee_code: 'EMP-09',
      employee_name: 'نورة السبيعي',
      job_title: 'أخصائية موارد بشرية',
      department: 'الموارد البشرية',
      branch: 'الرياض',
      hire_date: '2026-11-15',
      buddy_name: 'ريم بن حسين',
      headline_ar: 'أهلاً بانضمام نورة السبيعي',
      welcome_quote_ar: 'نتمنى لك التوفيق',
      corporate_email: 'noura@kas.sa',
      phone: '0559998887',
      target_screen_ids: ['ALL'],
      slide_duration_seconds: 12,
      is_active: true,
      broadcasted_by: 'HR@kas.sa',
      created_at: '2026-11-15T08:00:00Z',
    };

    const directWa = buildWhatsAppWelcomeMessage(bc, 'DIRECT_EMPLOYEE');
    expect(directWa).toContain('نورة السبيعي');
    expect(directWa).toContain('EMP-09');
    expect(directWa).toContain('signage_screen=ALL');

    const groupWa = buildWhatsAppWelcomeMessage(bc, 'COMPANY_GROUP');
    expect(groupWa).toContain('إعلان ترحيب بانضمام زميل جديد');

    const mailHref = buildMailtoWelcomeHref(bc);
    expect(mailHref).toContain('mailto:noura%40kas.sa');
    expect(mailHref).toContain('HR%40kas.sa');
  });

  it('encodes welcome email credentials + daily-rotating employee barcode in QR (<= 265 bytes) and automatically dispatches welcome email', async () => {
    const res = await triggerNewEmployeeOnboardingConsequences({
      companyId: 'SAF',
      companyNameAr: 'مجموعة خالد السليم القابضة',
      employeeId: 'EMP-TEST-702',
      employeeCode: 'EMP-SAF-702',
      employeeName: 'مشعل فهد الدوسري',
      nationalId: '1088776655',
      jobTitle: 'أخصائي عمليات موارد بشرية',
      department: 'الموارد البشرية',
      branch: 'المقر الرئيسي - الرياض',
      hireDate: '2026-11-15',
      salary: 11500,
      phone: '0554433221',
      email: 'mishal.d@kas.sa',
      buddyName: 'ريم بن حسين',
      targetScreenIds: ['ALL'],
      autoBroadcastToScreens: true,
    });

    // 1. Automatic welcome email dispatched immediately on onboarding
    expect(res.autoEmailDispatched).toBe(true);
    expect(res.autoEmailReferenceNo).toBeTruthy();
    expect(res.broadcast?.auto_email_sent).toBe(true);
    expect(res.broadcast?.corporate_email).toBe('mishal.d@kas.sa');

    const officialEmails = await realErpDataStore.getRecords<{
      id: string;
      to_emails_text?: string;
      template_id?: string;
    }>('hr_official_emails', []);
    expect(
      officialEmails.some(
        (m) =>
          m.to_emails_text?.includes('mishal.d@kas.sa') &&
          m.template_id === 'ONBOARDING_WELCOME_PACKAGE'
      )
    ).toBe(true);

    const sentMessages = await realErpDataStore.getRecords<{ id: string; recipient_contact: string }>(
      'sent_messages',
      []
    );
    expect(sentMessages.some((m) => m.recipient_contact === 'mishal.d@kas.sa')).toBe(true);

    // 2. Welcome QR payload carries mailto: email info + daily-rotating barcode within QR v10-L capacity
    const bc = res.broadcast!;
    const dayA = new Date('2026-11-15T10:00:00');
    const dayB = new Date('2026-11-16T10:00:00');

    const qrDayA = buildWelcomeEmailQrPayload(bc, dayA);
    const qrDayB = buildWelcomeEmailQrPayload(bc, dayB);

    expect(qrDayA.startsWith('mailto:mishal.d@kas.sa?')).toBe(true);
    expect(decodeURIComponent(qrDayA)).toContain('Email: mishal.d@kas.sa');
    expect(decodeURIComponent(qrDayA)).toContain('User: mishal.d');
    expect(decodeURIComponent(qrDayA)).toContain('ID: EMP-SAF-702');
    expect(decodeURIComponent(qrDayA)).toContain('Badge: SAF-ID-');
    // Rotates daily!
    expect(qrDayA).not.toBe(qrDayB);

    const utf8ByteLength = new TextEncoder().encode(qrDayA).length;
    expect(utf8ByteLength).toBeLessThanOrEqual(265);

    const svg = generateRealQrSvg(qrDayA, { sizePx: 180 });
    expect(svg).toContain('<svg');
    expect(svg).toContain('<path');
  });
});

describe('HR Advanced Operational Engines (Cutoff, Retro Pay, Quota & Family Tickets)', () => {
  it('evaluates payroll cutoff window and rolls post-cutoff events to next month', () => {
    const preCutoff = evaluatePayrollCutoffWindow({
      eventDateIso: '2026-11-20',
      cutoffDayOfMonth: 25,
    });
    expect(preCutoff.includedInCurrentMonth).toBe(true);
    expect(preCutoff.effectivePayrollMonth).toBe('2026-11');

    const postCutoffDec = evaluatePayrollCutoffWindow({
      eventDateIso: '2026-12-27',
      cutoffDayOfMonth: 25,
    });
    expect(postCutoffDec.includedInCurrentMonth).toBe(false);
    expect(postCutoffDec.effectivePayrollMonth).toBe('2027-01');
  });

  it('calculates retroactive pay adjustments for promotions and mid-month joiners', () => {
    const promoRetro = calculateRetroactivePayAdjustment({
      reasonType: 'PROMOTION_DIFF',
      previousMonthlyGross: 9000,
      newMonthlyGross: 12000,
      effectiveDays: 15,
    });
    expect(promoRetro.dailyDifference).toBe(100);
    expect(promoRetro.retroactivePayableAmount).toBe(1500);

    const joinRetro = calculateRetroactivePayAdjustment({
      reasonType: 'MID_MONTH_JOIN',
      previousMonthlyGross: 0,
      newMonthlyGross: 9000,
      effectiveDays: 6,
    });
    expect(joinRetro.retroactivePayableAmount).toBe(1800);
  });

  it('enforces department concurrent leave quota and replacement colleague handover', () => {
    const blockedNoRep = evaluateLeaveQuotaAndReplacement({
      employeeId: 'E1',
      department: 'التشغيل',
      startDate: '2026-11-20',
      endDate: '2026-11-25',
      departmentEmployeesCount: 8,
      existingDepartmentLeaves: [],
      requireReplacementColleague: true,
      replacementEmployeeId: '',
    });
    expect(blockedNoRep.allowed).toBe(false);
    expect(blockedNoRep.replacementValid).toBe(false);

    const blockedQuota = evaluateLeaveQuotaAndReplacement({
      employeeId: 'E3',
      department: 'التشغيل',
      startDate: '2026-11-20',
      endDate: '2026-11-25',
      departmentEmployeesCount: 4,
      existingDepartmentLeaves: [
        { employee_id: 'E1', from_date: '2026-11-19', to_date: '2026-11-24', status: 'معتمد' },
      ],
      maxConcurrentPercent: 25,
      requireReplacementColleague: true,
      replacementEmployeeId: 'E4',
    });
    expect(blockedQuota.allowed).toBe(false);
    expect(blockedQuota.projectedLeavePercent).toBe(50);
  });

  it('calculates single vs family contract air ticket entitlement with 75% child fare', () => {
    const single = calculateFamilyAirTicketEntitlement({
      contractStatus: 'SINGLE',
      baseAdultTicketFare: 2000,
    });
    expect(single.totalAnnualEntitlementAmount).toBe(2000);

    const family = calculateFamilyAirTicketEntitlement({
      contractStatus: 'FAMILY',
      baseAdultTicketFare: 2000,
      hasEligibleSpouse: true,
      eligibleChildrenUnder18Count: 2,
    });
    // 2 adults * 2000 + 2 kids * 1500 = 7000
    expect(family.adultTicketsCount).toBe(2);
    expect(family.childTicketsCount).toBe(2);
    expect(family.totalAnnualEntitlementAmount).toBe(7000);
  });
});

describe('signageNetworkScannerServer & Live LAN Display Discovery', () => {
  it('enforces strict RFC1918 private LAN IPv4 validation in extractPrivateLanIpv4', async () => {
    // @ts-expect-error - Dynamic import of pure ESM Node server helper
    const { extractPrivateLanIpv4 } = await import('./signageNetworkScannerServer.mjs');

    expect(extractPrivateLanIpv4('192.168.60.247')).toBe('192.168.60.247');
    expect(extractPrivateLanIpv4('10.20.14.18:8080')).toBe('10.20.14.18');
    expect(extractPrivateLanIpv4('http://172.16.4.12:8008/setup/eureka_info')).toBe('172.16.4.12');
    expect(extractPrivateLanIpv4('172.31.255.200')).toBe('172.31.255.200');

    // Reject loopback, metadata, multicast, broadcast, out-of-range, and public IPs/domains
    expect(extractPrivateLanIpv4('127.0.0.1')).toBeNull();
    expect(extractPrivateLanIpv4('169.254.169.254')).toBeNull();
    expect(extractPrivateLanIpv4('0.0.0.0')).toBeNull();
    expect(extractPrivateLanIpv4('239.255.255.250')).toBeNull();
    expect(extractPrivateLanIpv4('192.168.60.255')).toBeNull();
    expect(extractPrivateLanIpv4('172.15.1.1')).toBeNull();
    expect(extractPrivateLanIpv4('172.32.1.1')).toBeNull();
    expect(extractPrivateLanIpv4('8.8.8.8')).toBeNull();
    expect(extractPrivateLanIpv4('https://signage.company.sa')).toBeNull();
  });

  it('classifies Smart TV, Cast, Video Matrix displays accurately and skips VoIP phones', async () => {
    // @ts-expect-error - Dynamic import of pure ESM Node server helper
    const { classifyDiscoveredDisplayPorts } = await import('./signageNetworkScannerServer.mjs');

    expect(classifyDiscoveredDisplayPorts([8008, 8009])?.deviceType).toBe('ANDROID_TV_GOOGLE_CAST');
    expect(classifyDiscoveredDisplayPorts([8001, 8002])?.deviceType).toBe('SAMSUNG_TIZEN_TV');
    expect(classifyDiscoveredDisplayPorts([3000])?.deviceType).toBe('LG_WEBOS_TV');
    expect(classifyDiscoveredDisplayPorts([36669])?.deviceType).toBe('HISENSE_SKYWORTH_CAST');
    expect(
      classifyDiscoveredDisplayPorts([80], '84-94-59-01-B4-82')?.deviceType
    ).toBe('VIDEO_WALL_OR_NVR_CONTROLLER');
    expect(
      classifyDiscoveredDisplayPorts([], '', 'Linux UPnP/1.0 MediaRenderer/1.0')?.deviceType
    ).toBe('DLNA_MEDIA_RENDERER');

    // Skip Fanvil VoIP handsets & unrecognized generic hosts
    expect(classifyDiscoveredDisplayPorts([80, 8008], '0C-38-3E-AA-BB-CC')).toBeNull();
    expect(classifyDiscoveredDisplayPorts([22, 443], 'AA-BB-CC-DD-EE-FF')).toBeNull();
  });

  it('probes an ephemeral node:net TCP server live and blocks SSRF loopback by default', async () => {
    // @ts-expect-error - node:net built-in module in Vitest test runtime without @types/node in browser tsconfig
    const net = await import('node:net');
    // @ts-expect-error - Dynamic import of pure ESM Node server helper
    const { probeHostTcpPorts } = await import('./signageNetworkScannerServer.mjs');

    const server = net.createServer((socket: { end: () => void }) => socket.end());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    try {
      const addr = server.address();
      const openPort = typeof addr === 'object' && addr ? addr.port : 0;
      expect(openPort).toBeGreaterThan(0);

      // Default SSRF guard blocks loopback without allowLoopback option
      const blocked = await probeHostTcpPorts('127.0.0.1', [openPort], 300);
      expect(blocked.allowed).toBe(false);
      expect(blocked.reachable).toBe(false);
      expect(blocked.reason).toBe('BLOCKED_NON_PRIVATE_HOST');

      // Explicit local loopback test verifies real TCP handshake + latency measurement
      const liveOpen = await probeHostTcpPorts('127.0.0.1', [openPort], {
        timeoutMs: 500,
        allowLoopback: true,
      });
      expect(liveOpen.allowed).toBe(true);
      expect(liveOpen.reachable).toBe(true);
      expect(liveOpen.openPorts).toEqual([openPort]);
      expect(liveOpen.minLatencyMs).toBeGreaterThanOrEqual(1);

      // Closed port verification
      await new Promise<void>((resolve) => server.close(() => resolve()));
      const liveClosed = await probeHostTcpPorts('127.0.0.1', [openPort], {
        timeoutMs: 250,
        allowLoopback: true,
      });
      expect(liveClosed.allowed).toBe(true);
      expect(liveClosed.reachable).toBe(false);
      expect(liveClosed.openPorts).toEqual([]);
    } finally {
      if (server.listening) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });

  it('provides clean client fallback in runLiveSignageNetworkScan when dev server is absent', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('offline');
    };

    try {
      const { DEFAULT_COMPANY_DISPLAY_SCREENS, runLiveSignageNetworkScan } = await import(
        './employeeWelcomeBroadcastService'
      );
      const report = await runLiveSignageNetworkScan(DEFAULT_COMPANY_DISPLAY_SCREENS, 'SAF');
      expect(report.scanner_source).toBe('CLIENT_FALLBACK');
      expect(report.summary.registered_total).toBe(DEFAULT_COMPANY_DISPLAY_SCREENS.length);
      const webRelay = report.screen_health_checks.find(
        (c) => c.screen_code === 'SCR-WEB-INTERNET'
      );
      expect(webRelay?.probe_mode).toBe('WEB_RELAY');
      expect(webRelay?.reachable).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('reuses existing system_users record idempotently without generating duplicate IAM ids on repeated broadcasts', async () => {
    await realErpDataStore.addRecord('system_users', {
      id: 'USR-EXISTING-501',
      company_id: 'SAF',
      name: 'نواف الدوسري',
      full_name: 'نواف الدوسري',
      username: 'nawaf.d',
      email: 'nawaf.d@kas.sa',
      role: 'أخصائي موارد بشرية',
      branch: 'الرياض',
      status: 'نشط',
    });

    await triggerNewEmployeeOnboardingConsequences({
      companyId: 'SAF',
      companyNameAr: 'مجموعة خالد السليم القابضة',
      employeeId: 'EMP-501',
      employeeCode: 'EMP-SAF-501',
      employeeName: 'نواف سعد الدوسري',
      nationalId: '1055512345',
      jobTitle: 'أخصائي موارد بشرية',
      department: 'الموارد البشرية',
      branch: 'الرياض',
      hireDate: '2026-12-01',
      salary: 9500,
      email: 'Nawaf.D@kas.sa',
      autoBroadcastToScreens: false,
      autoSendWelcomeEmail: false,
    });

    const users = await realErpDataStore.getRecords<{ id: string | number } & Record<string, any>>('system_users', []);
    const matches = users.filter((u) => String(u.email).toLowerCase() === 'nawaf.d@kas.sa');
    expect(matches).toHaveLength(1);
    expect(matches[0].id).toBe('USR-EXISTING-501');
    expect(matches[0].full_name).toBe('نواف سعد الدوسري');
  });

  it('saves unified new HR employee profile and provisions login account (local + kasSessionBridge)', async () => {
    const initialPassword = generateStrongClientPassword();
    const saved = await saveUnifiedEmployeeProfile(
      {
        id: 'EMP-TOP-777',
        employee_code: 'EMP-TOP-777',
        company_id: 'TOP',
        name: 'سلطان فهد السبيعي',
        name_en: 'Sultan Fahad Alsubaie',
        national_id: '1088776655',
        job_title: 'أخصائي موارد بشرية',
        department: 'الموارد البشرية',
        branch: 'الفرع الرئيسي - الرياض',
        salary: 9000,
        email: 's.alsubaie.topaz@kas.sa',
      },
      null,
      'إدارة الموارد البشرية'
    );

    expect(saved.status).toBe('نشط');
    expect(saved.company_id).toBe('TOP');

    const provLocal = await provisionNewlyAddedHrEmployeeAccount({
      employeeCode: 'EMP-TOP-777',
      fullNameAr: 'سلطان فهد السبيعي',
      fullNameEn: 'Sultan Fahad Alsubaie',
      email: 's.alsubaie.topaz@kas.sa',
      initialPassword,
      jobTitleAr: 'أخصائي موارد بشرية',
      departmentAr: 'الموارد البشرية',
      systemRole: 'HR Specialist',
      companyId: 'TOP',
      branch: 'الفرع الرئيسي - الرياض',
    });
    expect(provLocal.ok).toBe(true);
    expect(validateAllowedCorporateEmail('s.alsubaie.topaz@kas.sa').allowed).toBe(true);
    expect(
      getFullStaffDirectory().some((d) => d.email === 's.alsubaie.topaz@kas.sa' && d.company_id === 'TOP')
    ).toBe(true);

    const loginRes = await authService.signInWithEmail(
      's.alsubaie.topaz@kas.sa',
      'سلطان فهد السبيعي',
      'TOP',
      initialPassword
    );
    expect(loginRes.error).toBeNull();
    expect(loginRes.data?.email).toBe('s.alsubaie.topaz@kas.sa');

    // Verify server-side kasSessionBridge provision_hr_employee + subsequent dynamic GoTrue sign-in
    const origFetch = globalThis.fetch;
    const allowedRows: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || 'GET').toUpperCase();
      if (url.endsWith('/auth/v1/user')) {
        return new Response(
          JSON.stringify({
            id: 'hr-admin-uid',
            email: 'hr@kas.sa',
            app_metadata: { company_id: 'all', department_id: 'hr', role: 'مديرة الموارد البشرية' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/kas_allowed_emails')) {
        if (method === 'POST') {
          const parsed = JSON.parse(String(init?.body || '[]'));
          if (Array.isArray(parsed) && parsed[0]) allowedRows.push(parsed[0]);
          return new Response(null, { status: 201 });
        }
        return new Response(JSON.stringify(allowedRows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/auth/v1/admin/users?')) {
        return new Response(JSON.stringify({ users: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/auth/v1/admin/users') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'new-auth-uid', email: 's.alsubaie.topaz@kas.sa' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/auth/v1/token?grant_type=password')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        const ok = parsed.email === 's.alsubaie.topaz@kas.sa' && parsed.password === initialPassword;
        return new Response(JSON.stringify(ok ? { access_token: 'jwt' } : { error: 'invalid' }), {
          status: ok ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    try {
      const unauth = await kasSessionBridge({
        supabaseUrl: 'https://mock.supabase.co',
        serviceKey: 'svc',
        hashes: {},
        action: 'provision_hr_employee',
      });
      expect(unauth.status).toBe(401);

      const provisioned = await kasSessionBridge({
        supabaseUrl: 'https://mock.supabase.co',
        serviceKey: 'svc',
        anonKey: 'anon',
        hashes: {},
        action: 'provision_hr_employee',
        authHeader: 'Bearer valid-hr-jwt',
        provision: {
          email: 's.alsubaie.topaz@kas.sa',
          password: initialPassword,
          fullNameAr: 'سلطان فهد السبيعي',
          jobTitleAr: 'أخصائي موارد بشرية',
          companyId: 'TOP',
          departmentId: 'hr',
          employeeCode: 'EMP-TOP-777',
        },
      });
      expect(provisioned.status).toBe(200);
      expect(allowedRows).toHaveLength(1);

      const signInDynamic = await kasSessionBridge({
        supabaseUrl: 'https://mock.supabase.co',
        serviceKey: 'svc',
        anonKey: 'anon',
        hashes: {},
        email: 's.alsubaie.topaz@kas.sa',
        password: initialPassword,
      });
      expect(signInDynamic.status).toBe(200);
      expect(signInDynamic.body.company_id).toBe('TOP');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('auto-creates @kas.sa corporate email from Arabic names, dispatches email + password via Resend, and masks stored audit logs', async () => {
    expect(transliterateArabicNameToLatin('أحمد السليم')).toBe('ahmed alsulaim');
    expect(transliterateArabicNameToLatin('عبدالرحمن بن خالد العتيبي')).toBe(
      'abdulrahman khalid alotaibi'
    );

    const singleArabicEmail = generateOfficialKasCorporateEmail({
      nameAr: 'احمد',
      employeeCode: 'EMP-TOP-001',
      companyCode: 'TOP',
    });
    expect(singleArabicEmail).toBe('ahmed.topaz@kas.sa');

    const collisionResolvedEmail = generateOfficialKasCorporateEmail({
      nameAr: 'احمد',
      employeeCode: 'EMP-TOP-002',
      companyCode: 'TOP',
      existingEmails: ['ahmed.topaz@kas.sa'],
    });
    expect(collisionResolvedEmail).not.toBe('ahmed.topaz@kas.sa');
    expect(collisionResolvedEmail.endsWith('.topaz@kas.sa')).toBe(true);

    const fullArabicEmail = generateOfficialKasCorporateEmail({
      nameAr: 'أحمد السليم',
      employeeCode: 'EMP-SAF-099',
      companyCode: 'SAF',
    });
    expect(fullArabicEmail.endsWith('.safir@kas.sa')).toBe(true);

    const initialPassword = generateStrongClientPassword();
    const resendPayloads: Array<Record<string, any>> = [];
    let createdAdminUserBody: any = null;

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || 'GET').toUpperCase();
      if (url.endsWith('/auth/v1/user')) {
        return new Response(
          JSON.stringify({
            id: 'hr-admin-uid',
            email: 'hr@kas.sa',
            app_metadata: { company_id: 'all', department_id: 'hr', role: 'مديرة الموارد البشرية' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/kas_allowed_emails')) {
        return new Response(method === 'POST' ? null : JSON.stringify([]), {
          status: method === 'POST' ? 201 : 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/auth/v1/admin/users?')) {
        return new Response(JSON.stringify({ users: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/auth/v1/admin/users') && method === 'POST') {
        createdAdminUserBody = JSON.parse(String(init?.body || '{}'));
        return new Response(JSON.stringify({ id: 'ahmed-uid', email: singleArabicEmail }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.resend.com/emails' && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}'));
        resendPayloads.push(body);
        return new Response(JSON.stringify({ id: `re_msg_${resendPayloads.length}` }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    try {
      const bridgeRes = await kasSessionBridge({
        supabaseUrl: 'https://mock.supabase.co',
        serviceKey: 'svc',
        anonKey: 'anon',
        resendApiKey: 're_test_key_123',
        resendFromEmail: 'KAS Holding HR <HR@kas-erp.com>',
        hashes: {},
        action: 'provision_hr_employee',
        authHeader: 'Bearer valid-hr-jwt',
        provision: {
          email: singleArabicEmail,
          personalEmail: 'ahmedtopaz57@gmail.com',
          password: initialPassword,
          fullNameAr: 'احمد',
          jobTitleAr: 'أخصائي خدمة عملاء',
          departmentAr: 'خدمة العملاء (CRM)',
          companyId: 'TOP',
          companyNameAr: 'شركة توباز للاستقدام',
          departmentId: 'crm',
          employeeCode: 'EMP-TOP-001',
          sendCredentialsEmail: true,
          portalUrl: 'https://kas-erp.com',
        },
      });

      expect(bridgeRes.status).toBe(200);
      expect(bridgeRes.body.email).toBe('ahmed.topaz@kas.sa');
      expect(bridgeRes.body.email_sent).toBe(true);
      expect(bridgeRes.body.email_delivered_to).toEqual([
        'ahmedtopaz57@gmail.com',
        'ahmed.topaz@kas.sa',
      ]);
      expect(createdAdminUserBody?.app_metadata?.linked_google_email).toBe(
        'ahmedtopaz57@gmail.com'
      );

      expect(resendPayloads).toHaveLength(2);
      expect(resendPayloads[0].to).toEqual(['ahmedtopaz57@gmail.com']);
      expect(resendPayloads[1].to).toEqual(['ahmed.topaz@kas.sa']);
      expect(resendPayloads[0].html).toContain('ahmed.topaz@kas.sa');
      const htmlEscapedPassword = initialPassword
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
      expect(resendPayloads[0].html).toContain(htmlEscapedPassword);
      expect(resendPayloads[0].text).toContain(initialPassword);
      expect(resendPayloads[0].html).toContain('https://kas-erp.com');

      const onboarding = await triggerNewEmployeeOnboardingConsequences({
        companyId: 'TOP',
        companyNameAr: 'شركة توباز للاستقدام',
        employeeId: 'EMP-TOP-001',
        employeeCode: 'EMP-TOP-001',
        employeeName: 'احمد',
        nationalId: '1058888855',
        jobTitle: 'أخصائي خدمة عملاء',
        department: 'خدمة العملاء (CRM)',
        branch: 'الفرع الرئيسي - الرياض',
        hireDate: '2026-12-19',
        salary: 8000,
        email: singleArabicEmail,
        personalEmail: 'ahmedtopaz57@gmail.com',
        initialPassword,
        alreadyDispatchedByEdge: true,
        emailDeliveredTo: bridgeRes.body.email_delivered_to,
        edgeMessageId: bridgeRes.body.resend_message_id,
      });

      expect(onboarding.autoEmailDispatched).toBe(true);
      const storedEmails = await realErpDataStore.getRecords<{
        id: string;
        to_emails_text?: string;
        html_body?: string;
        plain_text_body?: string;
      }>('hr_official_emails', []);
      const matchingLog = storedEmails.find((e) =>
        e.to_emails_text?.includes('ahmedtopaz57@gmail.com')
      );
      expect(matchingLog).toBeDefined();
      // Zero-secret rule: stored DB audit logs must mask the password, never store plaintext
      expect(matchingLog?.html_body).not.toContain(initialPassword);
      expect(matchingLog?.plain_text_body).not.toContain(initialPassword);
      expect(matchingLog?.plain_text_body).toContain('********');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('activates mandatory 2FA by default for all corporate employees with isolated TOTP, backup codes, and Email OTP verification', async () => {
    const policy = getDefaultGlobalTwoFactorPolicy();
    expect(policy.require2FAAdmin).toBe(true);
    expect(policy.require2FAAllEmployees).toBe(true);

    const audit = await auditAllEmployeesDedicatedTotpIsolation();
    expect(audit.totalEmployees).toBeGreaterThanOrEqual(68);
    expect(audit.zeroSecretCollisions).toBe(true);
    expect(audit.allSelfCodesVerified).toBe(true);
    expect(audit.crossEmployeeIsolationVerified).toBe(true);
    expect(audit.enabledTotpCount).toBe(audit.totalEmployees);

    // Every employee including newly provisioned ahmed.topaz@kas.sa has 2FA required by default
    const khalidChallenge = getLoginChallengeForUser('khalid@kas.sa');
    expect(khalidChallenge.required).toBe(true);
    expect(khalidChallenge.totpEnabled).toBe(true);
    expect(khalidChallenge.backupCodesRemaining).toBe(8);

    const ahmedChallenge = getLoginChallengeForUser('ahmed.topaz@kas.sa');
    expect(ahmedChallenge.required).toBe(true);
    expect(ahmedChallenge.totpEnabled).toBe(true);
    expect(ahmedChallenge.backupCodesRemaining).toBe(8);

    // Excluded accounts do NOT get active 2FA profiles
    expect(getUserTwoFactorStatus('o.saeed.hospitality@kas.sa').enabled).toBe(false);
    expect(getUserTwoFactorStatus('mustafa.marketing@kas.sa').enabled).toBe(false);

    // Verify backup code consumption & Email OTP second factor
    const ahmedStatus = getUserTwoFactorStatus('ahmed.topaz@kas.sa');
    const firstBackupCode = ahmedStatus.backupCodes[0].code;
    const backupRes = await verifyLoginSecondFactor('ahmed.topaz@kas.sa', {
      method: 'backup_code',
      code: firstBackupCode,
    });
    expect(backupRes.success).toBe(true);
    expect(getLoginChallengeForUser('ahmed.topaz@kas.sa').backupCodesRemaining).toBe(7);

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, verified: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    ) as typeof fetch;
    try {
      const emailOtpRes = await verifyLoginSecondFactor('ahmed.topaz@kas.sa', {
        method: 'email_otp',
        code: '482910',
      });
      expect(emailOtpRes.success).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }

    // Verify server-side kasSessionBridge resume_edge_cookie mints OTP hash only for verified Edge cookies
    const origFetch2 = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/auth/v1/admin/users?')) {
        return new Response(
          JSON.stringify({ users: [{ id: 'dev-uid', email: 'a.salif.dev@kas.sa' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/auth/v1/admin/generate_link')) {
        return new Response(JSON.stringify({ hashed_token: 'otp_hash_minted_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    try {
      const unauthCookie = await kasSessionBridge({
        supabaseUrl: 'https://mock.supabase.co',
        serviceKey: 'svc',
        hashes: { 'a.salif.dev@kas.sa': 'a'.repeat(64) },
        action: 'resume_edge_cookie',
        verifiedEdgeEmail: null,
      });
      expect(unauthCookie.status).toBe(401);

      const resumed = await kasSessionBridge({
        supabaseUrl: 'https://mock.supabase.co',
        serviceKey: 'svc',
        hashes: { 'a.salif.dev@kas.sa': 'a'.repeat(64) },
        action: 'resume_edge_cookie',
        verifiedEdgeEmail: 'a.salif.dev@kas.sa',
      });
      expect(resumed.status).toBe(200);
      expect(resumed.body.supabaseOtpHash).toBe('otp_hash_minted_123');
      expect(resumed.body.email).toBe('a.salif.dev@kas.sa');
    } finally {
      globalThis.fetch = origFetch2;
    }
  });
});


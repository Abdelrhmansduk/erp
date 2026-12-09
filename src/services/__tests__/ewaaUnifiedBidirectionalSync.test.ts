import { describe, it, expect, beforeEach } from 'vitest';
import {
  KAS_CLOUD_URLS,
  resolvePortalContextFromHostname,
} from '../../config/kasErpDomainConfig';
import { belongingKinds } from '../ewaaHousingEngine';
import {
  calculateHousingStayDays,
  confirmClosedHousingAndDeparture,
  createAzhelhaPostHandoverCase,
  loadAllEwaaUnifiedRecords,
  recordOfficialReturnAndStartNewJourney,
  registerJourneyEvidence,
  toggleSupervisorSlaPause,
  upsertWorkerBelongingsAndHealthLedger,
  verifyJourneyEvidence,
} from '../ewaaUnifiedSyncService';

describe('Ewaa Standalone Subdomain Portals & Unified Bi-Directional Sync Engine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('resolves ewaa.kas-erp.com and housing.kas-erp.com to standalone EWAA_PORTAL mode', () => {
    expect(KAS_CLOUD_URLS.ewaaPortal).toBe('https://ewaa.kas-erp.com');
    expect(KAS_CLOUD_URLS.housingPortal).toBe('https://housing.kas-erp.com');

    const ewaaCtx = resolvePortalContextFromHostname('ewaa.kas-erp.com');
    expect(ewaaCtx.mode).toBe('EWAA_PORTAL');
    expect(ewaaCtx.portalCode).toBe('EWAA');
    expect(ewaaCtx.companyCode).toBe('DAR');

    const housingCtx = resolvePortalContextFromHostname('housing.kas-erp.com');
    expect(housingCtx.mode).toBe('EWAA_PORTAL');
    expect(housingCtx.portalCode).toBe('EWAA');
  });

  it('enforces 3-tier evidence integrity (uploaded_pending_review -> verified) with mandatory official reference', async () => {
    await expect(
      registerJourneyEvidence({
        workerId: 'W-501',
        workerName: 'ماريا سانتوس',
        passportNumber: 'P9988771',
        stageKey: 'داخل السكن',
        requirementKey: 'intake_report',
        requirementLabelAr: 'محضر الاستلام',
        officialReferenceNo: '',
        fileName: 'intake.pdf',
        uploadedBy: 'مشرف السكن',
      })
    ).rejects.toThrow();

    const uploaded = await registerJourneyEvidence({
      workerId: 'W-501',
      workerName: 'ماريا سانتوس',
      passportNumber: 'P9988771',
      stageKey: 'داخل السكن',
      requirementKey: 'intake_report',
      requirementLabelAr: 'محضر الاستلام',
      officialReferenceNo: 'REF-2026-501',
      fileName: 'intake.pdf',
      uploadedBy: 'مشرف السكن',
    });

    // Must NOT auto-verify upon upload
    expect(uploaded.verification_status).toBe('uploaded_pending_review');

    const verified = await verifyJourneyEvidence({
      evidence: uploaded,
      verifiedBy: 'مدير الإيواء',
    });
    expect(verified.verification_status).toBe('verified');
    expect(verified.verified_by).toBe('مدير الإيواء');
  });

  it('enforces SLA timer immutability, supervisor pause reason, belongings exit gate, and return new-journey rules', async () => {
    const initialBelongings = belongingKinds.map((k) => ({
      item_key: k.key,
      custody: k.key === 'passport' ? 'office_deposit' : 'with_worker',
      description: '',
      amount: k.key === 'cash' ? 250 : null,
    }));

    const ledger1 = await upsertWorkerBelongingsAndHealthLedger({
      workerId: 'W-700',
      workerName: 'فاطمة علي',
      passportNumber: 'N445566',
      belongingsInput: initialBelongings,
      healthPriorityFlag: false,
      actorName: 'مشرف الفترة',
    });

    const originalEnteredAt = ledger1.stage_entered_at;
    // Backdate housing_entered_at by 22 days to verify 20-day counter keeps ticking during pause
    const twentyTwoDaysAgo = new Date(Date.now() - 22 * 86_400_000).toISOString();
    const backdated = { ...ledger1, housing_entered_at: twentyTwoDaysAgo };

    // Editing facts/health priority MUST NOT reset stage_entered_at or housing_entered_at
    const edited = await upsertWorkerBelongingsAndHealthLedger({
      existing: backdated,
      workerId: 'W-700',
      workerName: 'فاطمة علي',
      passportNumber: 'N445566',
      belongingsInput: initialBelongings,
      healthPriorityFlag: true,
      healthPriorityNote: 'متابعة عيادة غير معطلة للمسار',
      actorName: 'مشرف الفترة',
    });
    expect(edited.stage_entered_at).toBe(originalEnteredAt);
    expect(edited.housing_entered_at).toBe(twentyTwoDaysAgo);

    // Supervisor pause requires mandatory reason
    await expect(
      toggleSupervisorSlaPause({
        ledger: edited,
        pause: true,
        reason: '',
        supervisorName: 'مشرف الإيواء',
      })
    ).rejects.toThrow();

    const paused = await toggleSupervisorSlaPause({
      ledger: edited,
      pause: true,
      reason: 'بانتظار رد مكتب العمل الرسمي',
      supervisorName: 'مشرف الإيواء',
    });
    expect(paused.sla_paused).toBe(true);
    expect(calculateHousingStayDays(paused.housing_entered_at)).toBeGreaterThanOrEqual(22);

    // Departure MUST FAIL if office-deposited passport is not handed over or housing is not closed
    await expect(
      confirmClosedHousingAndDeparture({
        ledger: paused,
        handedOverKeys: [],
        closeHousingVerified: true,
        confirmActualDeparture: true,
        flightNo: 'SV890',
        departureDate: '2026-12-06',
        actorName: 'مشرف المطار',
      })
    ).rejects.toThrow();

    await expect(
      confirmClosedHousingAndDeparture({
        ledger: paused,
        handedOverKeys: ['passport'],
        closeHousingVerified: false,
        confirmActualDeparture: true,
        flightNo: 'SV890',
        departureDate: '2026-12-06',
        actorName: 'مشرف المطار',
      })
    ).rejects.toThrow();

    // Valid departure once passport handed over & housing closed
    const departed = await confirmClosedHousingAndDeparture({
      ledger: paused,
      handedOverKeys: ['passport'],
      closeHousingVerified: true,
      confirmActualDeparture: true,
      flightNo: 'SV890',
      departureDate: '2026-12-06',
      actorName: 'مشرف المطار',
    });
    expect(departed.departure_confirmed).toBe(true);

    // Returning from airport requires official return report and starts Journey #2
    const returnedJourney2 = await recordOfficialReturnAndStartNewJourney({
      ledger: departed,
      returnSource: 'airport',
      officialReturnReportNo: 'RET-AIR-2026-09',
      returnReasonAr: 'تأجيل الرحلة من شركة الطيران',
      actorName: 'مشرف المطار',
    });
    expect(returnedJourney2.journey_number).toBe(2);
    expect(returnedJourney2.departure_confirmed).toBe(false);

    // Azhelha case requires confirmed handover date and computes +90d / +24m
    const azh = await createAzhelhaPostHandoverCase({
      officeCode: 'SAF',
      workerId: 'W-700',
      workerName: 'فاطمة علي',
      passportNumber: 'N445566',
      customerName: 'سعد العتيبي',
      customerPhone: '0551112233',
      contractRefNo: 'MUS-9981',
      confirmedHandoverDate: '2026-12-01',
      serviceCategory: 'متابعة تجربة وتوجيه عملي',
      specialistName: 'أخصائي أزهلها',
    });
    expect(azh.guarantee_90_ends_at).toBe('2027-03-01');

    const snapshot = await loadAllEwaaUnifiedRecords();
    expect(snapshot.auditLogs.length).toBeGreaterThanOrEqual(5);
  });
});

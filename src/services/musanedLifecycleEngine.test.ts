import { describe, it, expect } from 'vitest';
import {
  musanedLifecycleEngine,
  MusanedContractMetadata,
  MusanedWebhookPayload,
} from './musanedLifecycleEngine';

const SAMPLE_CONTRACT: MusanedContractMetadata = {
  musanedContractNumber: 'MSN-2026-88990',
  visaNumber: 'VISA-MHRSD-998811',
  workerPassport: 'EP9900881',
  workerName: 'SARA ADDISI',
  clientNationalId: '1092837410',
  clientName: 'بندر صالح الهويريني',
  companyId: 'SAF',
  recruitmentFee: 14000,
  vatAmount: 2100,
  insuranceFee: 450,
  signedDate: '2026-08-01',
  maxSlaDays: 90,
  daysElapsed: 4,
};

describe('Musaned Lifecycle & Legal Refund Engine', () => {
  it('should grant 100% refund during initial cooling off period (<= 5 days)', () => {
    const result = musanedLifecycleEngine.calculateLegalRefund(
      { ...SAMPLE_CONTRACT, daysElapsed: 3 },
      'client',
      'تراجع العميل خلال المهلة النظامية'
    );

    expect(result.eligibleForRefund).toBe(true);
    expect(result.refundPercentage).toBe(100);
    expect(result.netRefundAmount).toBe(14000);
    expect(result.adminFeeDeduction).toBe(0);
  });

  it('should deduct 5% legal administrative fee within first 30 days of contract', () => {
    const result = musanedLifecycleEngine.calculateLegalRefund(
      { ...SAMPLE_CONTRACT, daysElapsed: 20 },
      'client',
      'طلب إلغاء العقد بعد 20 يوماً'
    );

    expect(result.eligibleForRefund).toBe(true);
    expect(result.refundPercentage).toBe(95);
    expect(result.adminFeeDeduction).toBe(700); // 5% of 14,000
    expect(result.netRefundAmount).toBe(13300); // 14,000 - 700
  });

  it('should grant 100% refund if office delays past 90 days SLA limit', () => {
    const result = musanedLifecycleEngine.calculateLegalRefund(
      { ...SAMPLE_CONTRACT, daysElapsed: 95 },
      'client',
      'تجاوز المهلة النظامية القصوى 90 يوماً'
    );

    expect(result.eligibleForRefund).toBe(true);
    expect(result.refundPercentage).toBe(100);
    expect(result.netRefundAmount).toBe(14000);
  });

  it('should grant 100% refund if worker refuses to work or fails medical abroad', () => {
    const result = musanedLifecycleEngine.calculateLegalRefund(
      { ...SAMPLE_CONTRACT, daysElapsed: 45 },
      'worker_refusal',
      'رفض العاملة السفر في بلد الإرسال'
    );

    expect(result.eligibleForRefund).toBe(true);
    expect(result.refundPercentage).toBe(100);
    expect(result.netRefundAmount).toBe(14000);
  });

  it('should process Musaned Webhook events accurately', () => {
    const webhookPayload: MusanedWebhookPayload = {
      eventId: 'evt-1001',
      eventType: 'PAYMENT_RECEIVED',
      musanedContractNumber: 'MSN-2026-88990',
      timestamp: new Date().toISOString(),
      details: {
        paidAmount: 16100,
        paymentGateway: 'MADA',
      },
    };

    const action = musanedLifecycleEngine.processMusanedWebhook(webhookPayload);
    expect(action.nextStage).toBe('client_paid');
    expect(action.auditAction).toBe('MUSANED_PAYMENT_CAPTURED');
    expect(action.notificationTitle).toContain('سداد رسوم الاستقدام');
  });

  it('should generate recurring rental schedule with 15% VAT and 5-day reminder dates', () => {
    const schedule = musanedLifecycleEngine.generateRecurringRentalSchedule({
      contractId: 'RNT-2026-501',
      startDate: '2026-09-10',
      months: 3,
      monthlyBaseSar: 3000,
    });
    expect(schedule).toHaveLength(3);
    expect(schedule[0].dueDate).toBe('2026-09-10');
    expect(schedule[0].reminderDate).toBe('2026-09-05');
    expect(schedule[0].vatAmountSar).toBe(450);
    expect(schedule[0].totalAmountSar).toBe(3450);
  });

  it('should detect worker booking overlaps including mandatory medical/rest buffer days', () => {
    const conflict = musanedLifecycleEngine.detectWorkerBookingConflict({
      workerId: 'W-900',
      requestedStart: '2026-10-16',
      requestedEnd: '2026-11-15',
      existingBookings: [
        { contractId: 'RNT-100', startDate: '2026-09-15', endDate: '2026-10-15' },
      ],
      bufferDays: 2,
    });
    expect(conflict.hasConflict).toBe(true);
    expect(conflict.conflictingContractIds).toEqual(['RNT-100']);
  });

  it('should verify digital handover OTP and compute three-way return settlement accurately', () => {
    const otpRes = musanedLifecycleEngine.verifyDigitalHandoverOtp({
      contractId: 'MSN-2026-88990',
      clientPhone: '0551234567',
      expectedOtp: '482910',
      providedOtp: '482910',
      expiresAtIso: '2026-11-10T12:00:00Z',
      nowIso: '2026-11-10T11:55:00Z',
    });
    expect(otpRes.verified).toBe(true);
    expect(otpRes.handoverStatus).toBe('DELIVERED_VERIFIED');

    const settlement = musanedLifecycleEngine.computeThreeWayReturnSettlement({
      contractAmountSar: 14400,
      totalContractDays: 720,
      daysWorked: 45,
      agencyFault: true,
      insuranceCoveredSar: 2500,
    });
    // dailyRate = 20 SAR/day -> utilized = 900 SAR -> clientRefund = 13,500 SAR -> agencyDebit = 11,000 SAR
    expect(settlement.utilizedAmountSar).toBe(900);
    expect(settlement.clientRefundSar).toBe(13500);
    expect(settlement.agencyDebitSar).toBe(11000);
    expect(settlement.officeNetImpactSar).toBe(0);
  });

  it('should evaluate Micro-SLA sub-stage limits accurately (ON_TRACK, WARNING, OVERDUE)', () => {
    const onTrack = musanedLifecycleEngine.evaluateMicroSla({
      stage: 'تفويض',
      createdAtIso: '2026-10-01T08:00:00Z',
      stageUpdatedAtIso: '2026-10-05T08:00:00Z',
      nowIso: '2026-10-10T08:00:00Z', // 5 days out of 14
    });
    expect(onTrack.status).toBe('ON_TRACK');
    expect(onTrack.remainingStageDays).toBe(9);

    const overdue = musanedLifecycleEngine.evaluateMicroSla({
      stage: 'مساند',
      createdAtIso: '2026-10-01T08:00:00Z',
      stageUpdatedAtIso: '2026-10-01T08:00:00Z',
      nowIso: '2026-10-05T08:00:00Z', // 4 days > 2 days max
    });
    expect(overdue.status).toBe('OVERDUE');
    expect(overdue.remainingStageDays).toBe(-2);
  });

  it('should classify specialized officer role tracks and build WhatsApp stage notifications', () => {
    expect(musanedLifecycleEngine.resolveContractRoleTrack('مساند')).toBe('sales_contracting');
    expect(musanedLifecycleEngine.resolveContractRoleTrack('تفييز')).toBe('external_dispatch');
    expect(musanedLifecycleEngine.resolveContractRoleTrack('وصول')).toBe('reception_warranty');

    const wa = musanedLifecycleEngine.buildStageWhatsAppNotification({
      contractNumber: 'SAF-RC-2026-0091',
      musanedNumber: 'MSN-88120',
      clientName: 'خالد محمد القحطاني',
      clientPhone: '+966550011223',
      workerName: 'MARIA SANTOS',
      nationality: 'الفلبين',
      newStage: 'تذكرة',
      flightNumber: 'SV-871',
      arrivalCity: 'الرياض',
    });
    expect(wa.stage).toBe('تذكرة');
    expect(wa.messageAr).toContain('SV-871');
    expect(wa.messageAr).toContain('MARIA SANTOS');
  });

  it('should schedule proactive 90-day checkpoints (Day 7, Day 45, Day 80) and aggregate daily urgent officer actions', () => {
    const checkins = musanedLifecycleEngine.evaluateProactiveCheckpoints({
      contractNumber: 'SAF-RC-2026-0091',
      clientName: 'خالد محمد القحطاني',
      workerName: 'MARIA SANTOS',
      daysPassedInProbation: 46,
      completedMilestones: ['DAY_7'],
    });
    expect(checkins.hasUrgentCallDue).toBe(true);
    expect(checkins.activeCheckpoint.key).toBe('DAY_45');
    expect(checkins.milestones[0].status).toBe('COMPLETED');
    expect(checkins.milestones[1].status).toBe('DUE_NOW');
    expect(checkins.milestones[2].status).toBe('UPCOMING');

    const summary = musanedLifecycleEngine.computeDailyOfficerActions(
      [
        {
          id: 'C-1',
          contract_number: 'SAF-RC-01',
          stage: 'مساند',
          created_at: '2026-10-01T08:00:00Z',
        },
        {
          id: 'C-2',
          contract_number: 'SAF-RC-02',
          stage: 'تذكرة',
          created_at: '2026-09-20T08:00:00Z',
        },
        {
          id: 'C-3',
          contract_number: 'SAF-RC-03',
          stage: 'وصول',
          created_at: '2026-07-20T08:00:00Z',
          probation_days_elapsed: 82,
        },
      ],
      '2026-10-10T08:00:00Z'
    );
    expect(summary.pendingDelegationOver24hIds).toContain('C-1');
    expect(summary.delayedOver60DaysOrMicroSlaIds).toContain('C-1');
    expect(summary.arrivalsTodayAndTomorrowIds).toEqual(['C-2']);
    expect(summary.warrantyClosingThisWeekIds).toEqual(['C-3']);
  });

  it('should support editing, applying, and resetting custom Micro-SLA stage limits dynamically', () => {
    // Initially 'مساند' max is 2 days -> 4 days elapsed is OVERDUE
    const beforeCustom = musanedLifecycleEngine.evaluateMicroSla({
      stage: 'مساند',
      createdAtIso: '2026-10-01T08:00:00Z',
      stageUpdatedAtIso: '2026-10-01T08:00:00Z',
      nowIso: '2026-10-05T08:00:00Z',
    });
    expect(beforeCustom.status).toBe('OVERDUE');

    // Customize 'مساند' to 7 days and delegationAlertHours to 120 hours
    const updatedSettings = musanedLifecycleEngine.setMicroSlaSettings({
      stageMaxDays: { 'مساند': 7, 'تفويض': 20 },
      delegationAlertHours: 120,
      earlyDelayAlertDays: 70,
    });
    expect(updatedSettings.stageMaxDays['مساند']).toBe(7);
    expect(updatedSettings.delegationAlertHours).toBe(120);

    const afterCustom = musanedLifecycleEngine.evaluateMicroSla({
      stage: 'مساند',
      createdAtIso: '2026-10-01T08:00:00Z',
      stageUpdatedAtIso: '2026-10-01T08:00:00Z',
      nowIso: '2026-10-05T08:00:00Z', // 4 days out of 7 -> ON_TRACK (remaining 3 days)
    });
    expect(afterCustom.status).toBe('ON_TRACK');
    expect(afterCustom.remainingStageDays).toBe(3);

    // Cumulative target for 'تفويض' should now be 2 ('عقود جديدة') + 7 ('مساند') + 20 ('تفويض') = 29 days
    const activeLimits = musanedLifecycleEngine.buildActiveMicroSlaLimits();
    expect(activeLimits['تفويض'].cumulativeTargetDays).toBe(29);

    // Reset back to defaults
    const reset = musanedLifecycleEngine.resetMicroSlaSettings();
    expect(reset.stageMaxDays['مساند']).toBe(2);
    expect(reset.delegationAlertHours).toBe(24);
  });

  it('should post balanced MUSANED_ESCROW_RELEASE journal (110301 -> 110201/510401/110801) and prevent duplicate release', () => {
    musanedLifecycleEngine.resetEscrowReleaseLedger();

    const release = musanedLifecycleEngine.releaseContractEscrowOnCompletion({
      contractNumber: 'SAF-RC-2026-0777',
      companyId: 'SAF',
      clientName: 'عبدالعزيز الراجحي',
      baseAmountSar: 14000,
      totalAmountWithVatSar: 16100,
      branchName: 'فرع الرياض الرئيسي',
    });

    expect(release.released).toBe(true);
    expect(release.alreadyReleased).toBe(false);
    expect(release.journalEntryId).toBeTruthy();
    expect(release.grossEscrowSar).toBe(16100);
    // 2.5% of 16,100 = 402.50 SAR; 15% input VAT on 402.50 = 60.38 SAR; Net to bank = 15,637.12 SAR
    expect(release.musanedPlatformFeeSar).toBe(402.5);
    expect(release.feeInputVatSar).toBe(60.38);
    expect(release.netBankReleasedSar).toBe(15637.12);
    expect(
      Math.round(
        (release.netBankReleasedSar + release.musanedPlatformFeeSar + release.feeInputVatSar) * 100
      )
    ).toBe(1610000);

    // Calling a second time for the same contract should be idempotently blocked
    const duplicate = musanedLifecycleEngine.releaseContractEscrowOnCompletion({
      contractNumber: 'SAF-RC-2026-0777',
      companyId: 'SAF',
      clientName: 'عبدالعزيز الراجحي',
      baseAmountSar: 14000,
      totalAmountWithVatSar: 16100,
    });
    expect(duplicate.released).toBe(false);
    expect(duplicate.alreadyReleased).toBe(true);
  });
});

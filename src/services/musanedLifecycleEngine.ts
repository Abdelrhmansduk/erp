/**
 * KHALID GROUP ERP — MUSANED LIFECYCLE & WORKFLOW ENGINE
 * Blueprint: scripts/extracted_v2_plan.txt & Saudi Domestic Worker Recruitment Regulations
 * Handles End-to-End Recruitment Workflow, Official Musaned Stages, Legal Refund Calculators, and Webhooks.
 */

import { domainEventBus } from './domainEventBus';
import { journalEngine } from './accounting/journalEngine';

export type MusanedContractStage =
  | 'new_order'                 // طلب استقدام جديد
  | 'candidate_selected'        // تم اختيار السيرة الذاتية
  | 'musaned_contract_issued'   // تم إنشاء العقد على مساند وبانتظار السداد
  | 'client_paid'               // سداد العميل الموثق عبر وسيط مساند
  | 'agency_delegated'          // تفويض المكتب الخارجي (إنجاز / MOFA)
  | 'medical_passed'            // اجتياز الفحص الطبي للعمالة
  | 'visa_stamped'              // تفييز الجواز من السفارة السعودية
  | 'flight_booked'             // إصدار تذكرة الطيران وتحديد موعد الوصول
  | 'airport_arrived'           // وصول مطار المملكة والاستقبال الميداني
  | 'probation_active'          // سريان فترة التجربة النظامية (90 يوماً)
  | 'completed'                 // اكتمال العقد بنجاح
  | 'disputed'                  // نزاع أو شكوى مرفوعة
  | 'cancelled_refund_pending'  // ملغي وبانتظار التسوية والاسترداد
  | 'cancelled_refunded';       // تم الإلغاء ورد المستحقات

export interface MusanedContractMetadata {
  musanedContractNumber: string;
  visaNumber: string;
  workerPassport: string;
  workerName: string;
  clientNationalId: string;
  clientName: string;
  companyId: string;
  recruitmentFee: number; // المبلغ الإجمالي
  vatAmount: number;      // الضريبة 15%
  insuranceFee?: number;  // وثيقة التأمين على العقد
  signedDate: string;     // تاريخ توقيع العقد
  maxSlaDays: number;     // الحد الأقصى للاستقدام (90 يوماً)
  daysElapsed: number;
}

export interface RefundCalculationResult {
  eligibleForRefund: boolean;
  totalPaid: number;
  adminFeeDeduction: number;
  externalCostsDeduction: number;
  netRefundAmount: number;
  refundPercentage: number;
  legalReasonAr: string;
  requiresAccountingApproval: boolean;
}

export interface MusanedWebhookPayload {
  eventId: string;
  eventType: 
    | 'CONTRACT_CREATED'
    | 'PAYMENT_RECEIVED'
    | 'DELEGATION_COMPLETED'
    | 'VISA_ISSUED'
    | 'FLIGHT_CONFIRMED'
    | 'WORKER_ARRIVED'
    | 'COMPLAINT_OPENED'
    | 'CONTRACT_CANCELLED';
  musanedContractNumber: string;
  timestamp: string;
  details: Record<string, any>;
}

export class MusanedLifecycleEngine {
  /**
   * Calculates legal refund according to Ministry of Human Resources (MHRSD) rules
   */
  public calculateLegalRefund(
    meta: MusanedContractMetadata,
    cancellationParty: 'client' | 'office' | 'worker_refusal',
    cancelReason: string
  ): RefundCalculationResult {
    const total = meta.recruitmentFee;

    // 1. Office fault or worker medical failure / refusal abroad
    if (cancellationParty === 'office' || cancellationParty === 'worker_refusal') {
      return {
        eligibleForRefund: true,
        totalPaid: total,
        adminFeeDeduction: 0,
        externalCostsDeduction: 0,
        netRefundAmount: total,
        refundPercentage: 100,
        legalReasonAr: 'استرداد كامل بنسبة 100% لعدم التزام المكتب أو رفض/عدم لياقة العاملة في بلد الإرسال.',
        requiresAccountingApproval: true,
      };
    }

    // 2. Client cancellation
    if (meta.daysElapsed <= 5) {
      // Within cooling off period (typically 5 days after contract creation)
      return {
        eligibleForRefund: true,
        totalPaid: total,
        adminFeeDeduction: 0,
        externalCostsDeduction: 0,
        netRefundAmount: total,
        refundPercentage: 100,
        legalReasonAr: 'إلغاء خلال مهلة التراجع النظامية الأولى (استرداد كامل دون استقطاع).',
        requiresAccountingApproval: true,
      };
    }

    if (meta.daysElapsed <= 30) {
      // Within 30 days of contract
      const deduction = total * 0.05; // 5% legal administrative deduction
      return {
        eligibleForRefund: true,
        totalPaid: total,
        adminFeeDeduction: deduction,
        externalCostsDeduction: 0,
        netRefundAmount: total - deduction,
        refundPercentage: 95,
        legalReasonAr: 'إلغاء برغبة العميل خلال أول 30 يوماً (استقطاع مصاريف إدارية بنسبة 5% كحد أقصى).',
        requiresAccountingApproval: true,
      };
    }

    // After 30 days and before arrival
    if (meta.daysElapsed > 30 && meta.daysElapsed <= meta.maxSlaDays) {
      const deduction = total * 0.20; // Up to 20% legal recovery if visas/delegations processed
      return {
        eligibleForRefund: true,
        totalPaid: total,
        adminFeeDeduction: deduction,
        externalCostsDeduction: meta.insuranceFee || 500,
        netRefundAmount: Math.max(0, total - deduction - (meta.insuranceFee || 500)),
        refundPercentage: 80,
        legalReasonAr: 'إلغاء برغبة العميل بعد مرور 30 يوماً من العقد وبعد تفويض الوكالة والتفييز.',
        requiresAccountingApproval: true,
      };
    }

    // Delayed beyond SLA
    if (meta.daysElapsed > meta.maxSlaDays) {
      return {
        eligibleForRefund: true,
        totalPaid: total,
        adminFeeDeduction: 0,
        externalCostsDeduction: 0,
        netRefundAmount: total,
        refundPercentage: 100,
        legalReasonAr: 'تجاوز المدة القصوى المحددة للاستقدام (90 يوماً) يحق للعميل استرداد كامل المبلغ مع التعويض.',
        requiresAccountingApproval: true,
      };
    }

    return {
      eligibleForRefund: false,
      totalPaid: total,
      adminFeeDeduction: 0,
      externalCostsDeduction: 0,
      netRefundAmount: 0,
      refundPercentage: 0,
      legalReasonAr: `لا يمكن حساب الاسترداد آلياً: ${cancelReason}`,
      requiresAccountingApproval: true,
    };
  }

  /**
   * Processes an incoming verified Webhook from Musaned
   */
  public processMusanedWebhook(payload: MusanedWebhookPayload): {
    nextStage: MusanedContractStage;
    auditAction: string;
    notificationTitle: string;
    notificationBody: string;
  } {
    switch (payload.eventType) {
      case 'CONTRACT_CREATED':
        return {
          nextStage: 'musaned_contract_issued',
          auditAction: 'MUSANED_CONTRACT_GENERATED',
          notificationTitle: 'عقد مساند جديد',
          notificationBody: `تم إنشاء عقد مساند رقم ${payload.musanedContractNumber} وبانتظار سداد العميل.`,
        };
      case 'PAYMENT_RECEIVED':
        return {
          nextStage: 'client_paid',
          auditAction: 'MUSANED_PAYMENT_CAPTURED',
          notificationTitle: 'سداد رسوم الاستقدام',
          notificationBody: `تم تأكيد سداد العقد رقم ${payload.musanedContractNumber} عبر محفظة مساند.`,
        };
      case 'DELEGATION_COMPLETED':
        return {
          nextStage: 'agency_delegated',
          auditAction: 'MOFA_DELEGATION_APPROVED',
          notificationTitle: 'اكتمال التفويض الإلكتروني',
          notificationBody: `تم ربط التفويض بالوكالة الخارجية بنجاح على منصة إنجاز.`,
        };
      case 'VISA_ISSUED':
        return {
          nextStage: 'visa_stamped',
          auditAction: 'VISA_STAMPED_EMBASSY',
          notificationTitle: 'صدور التأشيرة والتفييز',
          notificationBody: `تم تفييز الجواز للعمالة في السفارة السعودية بالخارج.`,
        };
      case 'FLIGHT_CONFIRMED':
        return {
          nextStage: 'flight_booked',
          auditAction: 'FLIGHT_TICKET_ISSUED',
          notificationTitle: 'حجز تذكرة السفر',
          notificationBody: `تم تأكيد موعد وصول الرحلة إلى مطار المملكة.`,
        };
      case 'WORKER_ARRIVED':
        return {
          nextStage: 'airport_arrived',
          auditAction: 'WORKER_AIRPORT_RECEPTION',
          notificationTitle: 'وصول العمالة إلى المطار',
          notificationBody: `وصلت العمالة وتم الاستقبال ونقلها إلى دار الإيواء / تسليمها للعميل.`,
        };
      case 'COMPLAINT_OPENED':
        return {
          nextStage: 'disputed',
          auditAction: 'MUSANED_DISPUTE_INITIATED',
          notificationTitle: 'شكوى جديدة على مساند',
          notificationBody: `وردت شكوى عبر منصة مساند للعقد ${payload.musanedContractNumber}.`,
        };
      case 'CONTRACT_CANCELLED':
        return {
          nextStage: 'cancelled_refund_pending',
          auditAction: 'MUSANED_CONTRACT_CANCELLED',
          notificationTitle: 'إلغاء عقد مساند',
          notificationBody: `تم إلغاء العقد وتحويل الملف إلى قسم المالية لإصدار إشعار دائن وتسوية الاسترداد.`,
        };
      default:
        return {
          nextStage: 'new_order',
          auditAction: 'UNKNOWN_MUSANED_EVENT',
          notificationTitle: 'إشعار مساند',
          notificationBody: `تحديث من منصة مساند للعقد ${payload.musanedContractNumber}`,
        };
    }
  }

  /**
   * Deterministic state transition graph (TASK-201 / prd.md §4.1).
   * Prevents skipping mandatory legal/medical milestones (e.g. cannot issue visa or flight before medical_passed).
   */
  public static readonly ALLOWED_STAGE_TRANSITIONS: Record<MusanedContractStage, MusanedContractStage[]> = {
    new_order: ['candidate_selected', 'cancelled_refund_pending'],
    candidate_selected: ['musaned_contract_issued', 'new_order', 'cancelled_refund_pending'],
    musaned_contract_issued: ['client_paid', 'cancelled_refund_pending'],
    client_paid: ['agency_delegated', 'disputed', 'cancelled_refund_pending'],
    agency_delegated: ['medical_passed', 'disputed', 'cancelled_refund_pending'],
    medical_passed: ['visa_stamped', 'disputed', 'cancelled_refund_pending'],
    visa_stamped: ['flight_booked', 'disputed', 'cancelled_refund_pending'],
    flight_booked: ['airport_arrived', 'disputed', 'cancelled_refund_pending'],
    airport_arrived: ['probation_active', 'disputed'],
    probation_active: ['completed', 'disputed', 'cancelled_refund_pending'],
    completed: [],
    disputed: ['agency_delegated', 'probation_active', 'cancelled_refund_pending', 'completed'],
    cancelled_refund_pending: ['cancelled_refunded'],
    cancelled_refunded: [],
  };

  /**
   * Validates whether a contract can transition from `currentStage` to `targetStage`.
   */
  public validateStageTransition(
    currentStage: MusanedContractStage,
    targetStage: MusanedContractStage
  ): { allowed: boolean; reasonAr: string } {
    if (currentStage === targetStage) {
      return { allowed: true, reasonAr: 'المرحلة الحالية مطابقة للمرحلة المستهدفة.' };
    }
    const allowedTargets = MusanedLifecycleEngine.ALLOWED_STAGE_TRANSITIONS[currentStage] || [];
    if (!allowedTargets.includes(targetStage)) {
      return {
        allowed: false,
        reasonAr: `انتقال غير نظامي: لا يمكن الانتقال مباشرة من مرحلة (${currentStage}) إلى (${targetStage}) دون استيفاء المراحل الإلزامية السابقة.`,
      };
    }
    return {
      allowed: true,
      reasonAr: `انتقال نظامي معتمد من (${currentStage}) إلى (${targetStage}).`,
    };
  }

  /**
   * Executes a validated contract stage transition and returns an audit log descriptor.
   */
  public transitionContractStage(params: {
    contractId: string;
    currentStage: MusanedContractStage;
    targetStage: MusanedContractStage;
    actorId: string;
  }): {
    contractId: string;
    previousStage: MusanedContractStage;
    currentStage: MusanedContractStage;
    transitionedAt: string;
    actorId: string;
    reasonAr: string;
  } {
    const check = this.validateStageTransition(params.currentStage, params.targetStage);
    if (!check.allowed) {
      throw new Error(check.reasonAr);
    }
    const transitionedAt = new Date().toISOString();
    void domainEventBus.publishDomainEvent({
      companyId: 'SAF',
      aggregateType: 'MUSANED_CONTRACT',
      aggregateId: params.contractId,
      eventType: 'CONTRACT_STAGE_CHANGED',
      payload: {
        previousStage: params.currentStage,
        currentStage: params.targetStage,
        actorId: params.actorId,
        transitionedAt,
      },
    });
    return {
      contractId: params.contractId,
      previousStage: params.currentStage,
      currentStage: params.targetStage,
      transitionedAt,
      actorId: params.actorId,
      reasonAr: check.reasonAr,
    };
  }

  /**
   * Evaluates the 90-day statutory probation/warranty period (TASK-202 / prd.md §4.1)
   * starting from airport arrival date, and generates a replacement order or compensation settlement if needed.
   */
  public calculateWarrantyStatus(params: {
    contractId: string;
    arrivalDate: string;
    evaluationDate?: string;
    recruitmentFee: number;
    incidentType?: 'none' | 'worker_refusal' | 'runaway' | 'medical_unfit';
  }): {
    contractId: string;
    daysPassed: number;
    daysRemaining: number;
    isUnderWarranty: boolean;
    warrantyStatus: 'ACTIVE_WARRANTY' | 'EXPIRED_COMPLETED' | 'WARRANTY_CLAIM_APPROVED';
    replacementOrderEligible: boolean;
    agencyLiabilityAmount: number;
    clientCompensationAmount: number;
    decisionAr: string;
  } {
    const arrivalMs = new Date(params.arrivalDate).getTime();
    const evalMs = params.evaluationDate ? new Date(params.evaluationDate).getTime() : Date.now();
    const daysPassed = Math.max(0, Math.floor((evalMs - arrivalMs) / (1000 * 60 * 60 * 24)));
    const STATUTORY_WARRANTY_DAYS = 90;
    const daysRemaining = Math.max(0, STATUTORY_WARRANTY_DAYS - daysPassed);
    const isUnderWarranty = daysPassed <= STATUTORY_WARRANTY_DAYS;
    const incident = params.incidentType || 'none';

    if (!isUnderWarranty) {
      return {
        contractId: params.contractId,
        daysPassed,
        daysRemaining: 0,
        isUnderWarranty: false,
        warrantyStatus: 'EXPIRED_COMPLETED',
        replacementOrderEligible: false,
        agencyLiabilityAmount: 0,
        clientCompensationAmount: 0,
        decisionAr: 'انتهت فترة التجربة النظامية (90 يوماً) وأصبح العقد مكتملاً نهائياً.',
      };
    }

    if (incident !== 'none') {
      // Proportional deduction for days worked if worker refused/absconded, or 100% agency liability on medical unfit
      const dailyRate = params.recruitmentFee / (24 * 30); // 24-month contract
      const utilizedValue = incident === 'medical_unfit' ? 0 : Math.round(dailyRate * daysPassed);
      const clientCompensationAmount = Math.max(0, Number((params.recruitmentFee - utilizedValue).toFixed(2)));

      return {
        contractId: params.contractId,
        daysPassed,
        daysRemaining,
        isUnderWarranty: true,
        warrantyStatus: 'WARRANTY_CLAIM_APPROVED',
        replacementOrderEligible: true,
        agencyLiabilityAmount: clientCompensationAmount,
        clientCompensationAmount,
        decisionAr: `المطالبة ضمن فترة الضمان النظامية (${daysPassed} يوماً من أصل 90): يحق للعميل إصدار عقد استقدام بديل مجاناً أو استرداد تعويضي بقيمة ${clientCompensationAmount} ⃁ وتحميل الوكالة الخارجية التكلفة.`,
      };
    }

    return {
      contractId: params.contractId,
      daysPassed,
      daysRemaining,
      isUnderWarranty: true,
      warrantyStatus: 'ACTIVE_WARRANTY',
      replacementOrderEligible: false,
      agencyLiabilityAmount: 0,
      clientCompensationAmount: 0,
      decisionAr: `العقد سارٍ ضمن فترة الضمان النظامية (متبقي ${daysRemaining} يوماً من أصل 90 يوماً).`,
    };
  }

  /**
   * 5. محرك الفوترة الدورية والتجديد التلقائي لعقود التأجير (Recurring Rental Billing & Auto-Renewal)
   * يولّد جدول دفعات شهرية مع ضريبة 15% وتاريخ تذكير آلي قبل الاستحقاق بـ 5 أيام.
   */
  public generateRecurringRentalSchedule(params: {
    contractId: string;
    startDate: string;
    months: number;
    monthlyBaseSar: number;
    vatRate?: number;
  }): Array<{
    installmentNo: number;
    dueDate: string;
    reminderDate: string;
    baseAmountSar: number;
    vatAmountSar: number;
    totalAmountSar: number;
    status: 'SCHEDULED';
  }> {
    const vatRate = params.vatRate ?? 0.15;
    const count = Math.max(1, Math.min(36, Math.floor(params.months)));
    const schedule: Array<{
      installmentNo: number;
      dueDate: string;
      reminderDate: string;
      baseAmountSar: number;
      vatAmountSar: number;
      totalAmountSar: number;
      status: 'SCHEDULED';
    }> = [];

    const start = new Date(`${params.startDate}T00:00:00Z`);
    for (let i = 0; i < count; i++) {
      const due = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, start.getUTCDate()));
      const reminder = new Date(due.getTime() - 5 * 86_400_000);
      const baseAmountSar = Math.round(params.monthlyBaseSar * 100) / 100;
      const vatAmountSar = Math.round(baseAmountSar * vatRate * 100) / 100;
      const totalAmountSar = Math.round((baseAmountSar + vatAmountSar) * 100) / 100;

      schedule.push({
        installmentNo: i + 1,
        dueDate: due.toISOString().slice(0, 10),
        reminderDate: reminder.toISOString().slice(0, 10),
        baseAmountSar,
        vatAmountSar,
        totalAmountSar,
        status: 'SCHEDULED',
      });
    }
    return schedule;
  }

  /**
   * 6. كاشف تعارض حجز العاملات والسائقين (Worker Availability & Buffer Conflict Detector)
   * يمنع ازدواجية الحجز لنفس العاملة ويحتسب فترة الراحة والفحص الطبي بين العقود (Buffer Days).
   */
  public detectWorkerBookingConflict(params: {
    workerId: string;
    requestedStart: string;
    requestedEnd: string;
    existingBookings: Array<{ contractId: string; startDate: string; endDate: string }>;
    bufferDays?: number;
  }): {
    hasConflict: boolean;
    conflictingContractIds: string[];
    bufferDaysApplied: number;
  } {
    const bufferDays = params.bufferDays ?? 2;
    const bufferMs = bufferDays * 86_400_000;
    const reqStartMs = new Date(`${params.requestedStart}T00:00:00Z`).getTime();
    const reqEndMs = new Date(`${params.requestedEnd}T23:59:59Z`).getTime();

    const conflictingContractIds: string[] = [];
    for (const b of params.existingBookings) {
      const bStartMs = new Date(`${b.startDate}T00:00:00Z`).getTime() - bufferMs;
      const bEndMs = new Date(`${b.endDate}T23:59:59Z`).getTime() + bufferMs;
      if (reqStartMs <= bEndMs && reqEndMs >= bStartMs) {
        conflictingContractIds.push(b.contractId);
      }
    }

    return {
      hasConflict: conflictingContractIds.length > 0,
      conflictingContractIds,
      bufferDaysApplied: bufferDays,
    };
  }

  /**
   * 7. التحقق من رمز التسليم الرقمي (Digital Handover OTP Verification)
   */
  public verifyDigitalHandoverOtp(params: {
    contractId: string;
    clientPhone: string;
    expectedOtp: string;
    providedOtp: string;
    expiresAtIso: string;
    nowIso?: string;
  }): {
    verified: boolean;
    reasonAr: string;
    handoverStatus: 'DELIVERED_VERIFIED' | 'OTP_EXPIRED' | 'OTP_MISMATCH';
  } {
    const nowMs = params.nowIso ? new Date(params.nowIso).getTime() : Date.now();
    const expMs = new Date(params.expiresAtIso).getTime();

    if (nowMs > expMs) {
      return {
        verified: false,
        reasonAr: 'انتهت صلاحية رمز التحقق (OTP) قبل إتمام التسليم.',
        handoverStatus: 'OTP_EXPIRED',
      };
    }

    if (params.expectedOtp.trim() !== params.providedOtp.trim()) {
      return {
        verified: false,
        reasonAr: 'رمز التحقق المدخل غير مطابق للرمز المرسل لرقم جوال العميل.',
        handoverStatus: 'OTP_MISMATCH',
      };
    }

    return {
      verified: true,
      reasonAr: `تم توثيق محضر استلام العاملة للعقد (${params.contractId}) بنجاح عبر رمز التحقق الرقمي.`,
      handoverStatus: 'DELIVERED_VERIFIED',
    };
  }

  /**
   * 8. التسوية المالية الثلاثية للرجيع والاستبدال (Three-Way Return Settlement: Client / Foreign Agency / Insurance)
   */
  public computeThreeWayReturnSettlement(params: {
    contractAmountSar: number;
    totalContractDays?: number;
    daysWorked: number;
    agencyFault: boolean;
    insuranceCoveredSar?: number;
  }): {
    utilizedAmountSar: number;
    clientRefundSar: number;
    agencyDebitSar: number;
    insuranceClaimSar: number;
    officeNetImpactSar: number;
  } {
    const totalDays = params.totalContractDays || 720; // 24 months default
    const dailyRate = params.contractAmountSar / totalDays;
    const utilizedAmountSar = Math.round(dailyRate * Math.max(0, params.daysWorked) * 100) / 100;
    const clientRefundSar = Math.max(0, Math.round((params.contractAmountSar - utilizedAmountSar) * 100) / 100);
    const insuranceClaimSar = Math.max(0, Math.round((params.insuranceCoveredSar || 0) * 100) / 100);
    const agencyDebitSar = params.agencyFault
      ? Math.max(0, Math.round((clientRefundSar - insuranceClaimSar) * 100) / 100)
      : 0;
    const officeNetImpactSar = Math.round((clientRefundSar - agencyDebitSar - insuranceClaimSar) * 100) / 100;

    return {
      utilizedAmountSar,
      clientRefundSar,
      agencyDebitSar,
      insuranceClaimSar,
      officeNetImpactSar,
    };
  }

  /**
   * 9. المسارات التخصصية الثلاثة لموظفي الاستقدام (Specialized Officer Role Tracks)
   */
  public static readonly ROLE_TRACK_DEFINITIONS: Record<
    RecruitmentOfficerTrack,
    {
      id: RecruitmentOfficerTrack;
      titleAr: string;
      subtitleAr: string;
      uiStages: RecruitmentUiStage[];
    }
  > = {
    all: {
      id: 'all',
      titleAr: 'كل المسارات التشغيلية',
      subtitleAr: 'عرض شامل لجميع مراحل دورة الاستقدام',
      uiStages: ['عقود جديدة', 'مساند', 'تفويض', 'تفييز', 'تذكرة', 'وصول', 'مكتمل', 'مرتجع'],
    },
    sales_contracting: {
      id: 'sales_contracting',
      titleAr: 'مسار المبيعات والتعاقد',
      subtitleAr: 'العملاء الجدد، اختيار السيرة الذاتية، إصدار عقد مساند، وتأكيد السداد',
      uiStages: ['عقود جديدة', 'مساند'],
    },
    external_dispatch: {
      id: 'external_dispatch',
      titleAr: 'مسار المتابعة الخارجية والتفويج',
      subtitleAr: 'تفويض إنجاز، الفحص الطبي، تفييز السفارة، وإصدار تذاكر الطيران',
      uiStages: ['تفويض', 'تفييز', 'تذكرة'],
    },
    reception_warranty: {
      id: 'reception_warranty',
      titleAr: 'مسار الاستقبال والإيواء والضمان',
      subtitleAr: 'استقبال المطار، دار الإيواء، تسليم OTP، ومتابعة تجربة الـ 90 يوماً',
      uiStages: ['وصول', 'مكتمل', 'مرتجع'],
    },
  };

  public resolveContractRoleTrack(uiStage: RecruitmentUiStage): Exclude<RecruitmentOfficerTrack, 'all'> {
    if (uiStage === 'عقود جديدة' || uiStage === 'مساند') {
      return 'sales_contracting';
    }
    if (uiStage === 'تفويض' || uiStage === 'تفييز' || uiStage === 'تذكرة') {
      return 'external_dispatch';
    }
    return 'reception_warranty';
  }

  /**
   * 10. محرك المهل الزمنية الفرعية القابلة للتخصيص لكل مرحلة (Customizable Micro-SLA Sub-Stage Engine)
   * يقسّم سقف الـ 90 يوماً إلى مهل داخلية قابلة للتعديل والحفظ لاكتشاف التأخير مبكراً قبل إلغاء العقد.
   */
  public static readonly MICRO_SLA_STAGE_LIMITS: Record<
    RecruitmentUiStage,
    { maxStageDays: number; cumulativeTargetDays: number; actionHintAr: string }
  > = {
    'عقود جديدة': {
      maxStageDays: 2,
      cumulativeTargetDays: 2,
      actionHintAr: 'تأكيد سداد مساند ورفع التفويض',
    },
    'مساند': {
      maxStageDays: 2,
      cumulativeTargetDays: 4,
      actionHintAr: 'إصدار التفويض الإلكتروني للمكتب الخارجي عبر إنجاز',
    },
    'تفويض': {
      maxStageDays: 14,
      cumulativeTargetDays: 18,
      actionHintAr: 'متابعة اجتياز الفحص الطبي وإرسال الجواز للسفارة',
    },
    'تفييز': {
      maxStageDays: 15,
      cumulativeTargetDays: 33,
      actionHintAr: 'متابعة ختم التأشيرة وحجز تذكرة الطيران',
    },
    'تذكرة': {
      maxStageDays: 14,
      cumulativeTargetDays: 47,
      actionHintAr: 'تأكيد موعد رحلة الوصول وإشعار الاستقبال والعميل',
    },
    'وصول': {
      maxStageDays: 90,
      cumulativeTargetDays: 90,
      actionHintAr: 'متابعة فترة التجربة والضمان النظامي',
    },
    'مكتمل': {
      maxStageDays: 0,
      cumulativeTargetDays: 90,
      actionHintAr: 'عقد مكتمل ومقفل نظامياً',
    },
    'مرتجع': {
      maxStageDays: 5,
      cumulativeTargetDays: 90,
      actionHintAr: 'استكمال التسوية المالية الثلاثية وسند الاسترداد',
    },
  };

  private customSlaSettings: MicroSlaCustomSettings = MusanedLifecycleEngine.getDefaultMicroSlaSettings();
  private releasedEscrowContracts: Set<string> = new Set();

  public resetEscrowReleaseLedger(): void {
    this.releasedEscrowContracts.clear();
  }

  /**
   * 14. التحرير المحاسبي التلقائي لمحفظة ضمان مساند عند إقفال العقد (90-Day Escrow Release to Bank)
   * يقفل حساب مستحقات مساند المعلقة (110301) ويرحّل الصافي للبنك (110201) مع إثبات عمولة مساند (2.5% - 510401) وضريبة المدخلات (15% - 110801).
   */
  public releaseContractEscrowOnCompletion(params: {
    contractNumber: string;
    companyId?: string;
    clientName: string;
    baseAmountSar: number;
    totalAmountWithVatSar?: number;
    branchName?: string;
    actorName?: string;
    forceReprocess?: boolean;
  }): EscrowReleaseAccountingResult {
    const companyCode =
      params.companyId && params.companyId !== 'all'
        ? params.companyId.toUpperCase()
        : 'SAF';
    const dedupeKey = `${companyCode}:${params.contractNumber}`;

    const rawGross =
      typeof params.totalAmountWithVatSar === 'number' && params.totalAmountWithVatSar > 0
        ? params.totalAmountWithVatSar
        : Math.round((Number(params.baseAmountSar) || 0) * 1.15 * 100) / 100;

    // Exact Halala arithmetic matching journalEngine MUSANED_ESCROW_RELEASE
    const escrowHalalas = Math.round(Math.max(0, rawGross) * 100);
    const feeHalalas = Math.round(escrowHalalas * 0.025);
    const feeVatHalalas = Math.round(feeHalalas * 0.15);
    const netBankHalalas = escrowHalalas - feeHalalas - feeVatHalalas;

    const grossEscrowSar = escrowHalalas / 100;
    const musanedPlatformFeeSar = feeHalalas / 100;
    const feeInputVatSar = feeVatHalalas / 100;
    const netBankReleasedSar = netBankHalalas / 100;

    if (grossEscrowSar <= 0) {
      return {
        released: false,
        alreadyReleased: false,
        contractNumber: params.contractNumber,
        companyId: companyCode,
        grossEscrowSar: 0,
        musanedPlatformFeeSar: 0,
        feeInputVatSar: 0,
        netBankReleasedSar: 0,
        summaryAr: `لم يتم ترحيل قيد تحرير ضمان للعقد (${params.contractNumber}) لأن قيمة العقد تساوي صفراً.`,
      };
    }

    if (this.releasedEscrowContracts.has(dedupeKey) && !params.forceReprocess) {
      return {
        released: false,
        alreadyReleased: true,
        contractNumber: params.contractNumber,
        companyId: companyCode,
        grossEscrowSar,
        musanedPlatformFeeSar,
        feeInputVatSar,
        netBankReleasedSar,
        summaryAr: `تم تحرير محفظة ضمان مساند للعقد (${params.contractNumber}) مسبقاً (منع تكرار القيد المحاسبي).`,
      };
    }

    const description = `تحرير محفظة ضمان مساند بعد إتمام فترة التجربة (90 يوماً) للعقد #${params.contractNumber} - العميل (${params.clientName})`;
    const postedEntry = journalEngine.autoPostOperationalTransaction({
      companyId: companyCode,
      transactionType: 'MUSANED_ESCROW_RELEASE',
      referenceNumber: params.contractNumber,
      partyName: params.clientName,
      description,
      amount: grossEscrowSar,
      paymentChannel: 'BANK',
      branchName: params.branchName || 'فرع الرياض الرئيسي',
      costCenterCode: 'CC-OPS-01',
      createdBy: params.actorName || 'محرك إقفال ضمان مساند الآلي',
    });

    this.releasedEscrowContracts.add(dedupeKey);

    void domainEventBus.publishDomainEvent({
      companyId: companyCode,
      aggregateType: 'MUSANED_CONTRACT',
      aggregateId: params.contractNumber,
      eventType: 'ESCROW_RELEASED',
      payload: {
        contractNumber: params.contractNumber,
        clientName: params.clientName,
        journalEntryId: postedEntry.id,
        journalEntryNumber: postedEntry.entryNumber,
        grossEscrowSar,
        musanedPlatformFeeSar,
        feeInputVatSar,
        netBankReleasedSar,
        releasedAt: new Date().toISOString(),
      },
    });

    return {
      released: true,
      alreadyReleased: false,
      contractNumber: params.contractNumber,
      companyId: companyCode,
      journalEntryId: postedEntry.id,
      journalEntryNumber: postedEntry.entryNumber,
      grossEscrowSar,
      musanedPlatformFeeSar,
      feeInputVatSar,
      netBankReleasedSar,
      summaryAr: `تم إقفال حساب الضمان (110301) بمبلغ ${grossEscrowSar.toLocaleString()} ⃁ وتحويل صافي ${netBankReleasedSar.toLocaleString()} ⃁ للبنك (بعد عمولة مساند ${musanedPlatformFeeSar.toLocaleString()} ⃁ وضريبة المدخلات ${feeInputVatSar.toLocaleString()} ⃁).`,
    };
  }

  public static getDefaultMicroSlaSettings(): MicroSlaCustomSettings {
    return {
      stageMaxDays: {
        'عقود جديدة': 2,
        'مساند': 2,
        'تفويض': 14,
        'تفييز': 15,
        'تذكرة': 14,
        'وصول': 90,
        'مكتمل': 0,
        'مرتجع': 5,
      },
      delegationAlertHours: 24,
      earlyDelayAlertDays: 60,
    };
  }

  public getMicroSlaSettings(): MicroSlaCustomSettings {
    return {
      stageMaxDays: { ...this.customSlaSettings.stageMaxDays },
      delegationAlertHours: this.customSlaSettings.delegationAlertHours,
      earlyDelayAlertDays: this.customSlaSettings.earlyDelayAlertDays,
    };
  }

  public setMicroSlaSettings(partial: {
    stageMaxDays?: Partial<Record<RecruitmentUiStage, number>>;
    delegationAlertHours?: number;
    earlyDelayAlertDays?: number;
  }): MicroSlaCustomSettings {
    const defaults = MusanedLifecycleEngine.getDefaultMicroSlaSettings();
    const nextStageDays: Record<RecruitmentUiStage, number> = {
      ...this.customSlaSettings.stageMaxDays,
    };

    if (partial.stageMaxDays) {
      (Object.keys(defaults.stageMaxDays) as RecruitmentUiStage[]).forEach((stageKey) => {
        const raw = partial.stageMaxDays?.[stageKey];
        if (typeof raw === 'number' && Number.isFinite(raw)) {
          nextStageDays[stageKey] =
            stageKey === 'مكتمل' ? 0 : Math.max(1, Math.min(365, Math.round(raw)));
        }
      });
    }

    const delegationAlertHours =
      typeof partial.delegationAlertHours === 'number' && Number.isFinite(partial.delegationAlertHours)
        ? Math.max(1, Math.min(720, Math.round(partial.delegationAlertHours)))
        : this.customSlaSettings.delegationAlertHours;

    const earlyDelayAlertDays =
      typeof partial.earlyDelayAlertDays === 'number' && Number.isFinite(partial.earlyDelayAlertDays)
        ? Math.max(5, Math.min(180, Math.round(partial.earlyDelayAlertDays)))
        : this.customSlaSettings.earlyDelayAlertDays;

    this.customSlaSettings = {
      stageMaxDays: nextStageDays,
      delegationAlertHours,
      earlyDelayAlertDays,
    };
    return this.getMicroSlaSettings();
  }

  public resetMicroSlaSettings(): MicroSlaCustomSettings {
    this.customSlaSettings = MusanedLifecycleEngine.getDefaultMicroSlaSettings();
    return this.getMicroSlaSettings();
  }

  public buildActiveMicroSlaLimits(
    overrideStageDays?: Partial<Record<RecruitmentUiStage, number>>
  ): Record<RecruitmentUiStage, { maxStageDays: number; cumulativeTargetDays: number; actionHintAr: string }> {
    const mergedDays: Record<RecruitmentUiStage, number> = {
      ...this.customSlaSettings.stageMaxDays,
    };
    if (overrideStageDays) {
      (Object.keys(mergedDays) as RecruitmentUiStage[]).forEach((k) => {
        const val = overrideStageDays[k];
        if (typeof val === 'number' && Number.isFinite(val)) {
          mergedDays[k] = k === 'مكتمل' ? 0 : Math.max(1, Math.min(365, Math.round(val)));
        }
      });
    }

    const pipelineOrder: RecruitmentUiStage[] = ['عقود جديدة', 'مساند', 'تفويض', 'تفييز', 'تذكرة'];
    let runningCumulative = 0;
    const result = {} as Record<
      RecruitmentUiStage,
      { maxStageDays: number; cumulativeTargetDays: number; actionHintAr: string }
    >;

    pipelineOrder.forEach((stg) => {
      runningCumulative += mergedDays[stg];
      result[stg] = {
        maxStageDays: mergedDays[stg],
        cumulativeTargetDays: runningCumulative,
        actionHintAr: `${MusanedLifecycleEngine.MICRO_SLA_STAGE_LIMITS[stg].actionHintAr} (المهلة: ${mergedDays[stg]} يوم)`,
      };
    });

    const warrantyDays = mergedDays['وصول'];
    result['وصول'] = {
      maxStageDays: warrantyDays,
      cumulativeTargetDays: warrantyDays,
      actionHintAr: `متابعة فترة التجربة والضمان النظامي (${warrantyDays} يوماً)`,
    };
    result['مكتمل'] = {
      maxStageDays: 0,
      cumulativeTargetDays: warrantyDays,
      actionHintAr: MusanedLifecycleEngine.MICRO_SLA_STAGE_LIMITS['مكتمل'].actionHintAr,
    };
    result['مرتجع'] = {
      maxStageDays: mergedDays['مرتجع'],
      cumulativeTargetDays: warrantyDays,
      actionHintAr: `${MusanedLifecycleEngine.MICRO_SLA_STAGE_LIMITS['مرتجع'].actionHintAr} (المهلة: ${mergedDays['مرتجع']} يوم)`,
    };

    return result;
  }

  public evaluateMicroSla(params: {
    stage: RecruitmentUiStage;
    createdAtIso?: string;
    stageUpdatedAtIso?: string;
    nowIso?: string;
    overrideStageDays?: Partial<Record<RecruitmentUiStage, number>>;
  }): MicroSlaEvaluation {
    const nowMs = params.nowIso ? new Date(params.nowIso).getTime() : Date.now();
    const createdMs = params.createdAtIso ? new Date(params.createdAtIso).getTime() : nowMs;
    const stageStartMs = params.stageUpdatedAtIso
      ? new Date(params.stageUpdatedAtIso).getTime()
      : createdMs;

    const safeTotalHours = Math.max(0, (nowMs - (Number.isNaN(createdMs) ? nowMs : createdMs)) / 3_600_000);
    const safeStageHours = Math.max(0, (nowMs - (Number.isNaN(stageStartMs) ? nowMs : stageStartMs)) / 3_600_000);

    const totalDaysElapsed = Math.floor(safeTotalHours / 24);
    const stageDaysElapsed = params.stageUpdatedAtIso
      ? Math.floor(safeStageHours / 24)
      : totalDaysElapsed;

    const activeLimits = this.buildActiveMicroSlaLimits(params.overrideStageDays);
    const rule = activeLimits[params.stage] || activeLimits['عقود جديدة'];

    if (params.stage === 'مكتمل') {
      return {
        stage: params.stage,
        stageDaysElapsed: 0,
        maxStageDays: 0,
        totalDaysElapsed,
        cumulativeTargetDays: rule.cumulativeTargetDays,
        remainingStageDays: 0,
        status: 'COMPLETED',
        labelAr: 'مكتمل ضمن المهلة',
        actionHintAr: rule.actionHintAr,
      };
    }

    // When stageUpdatedAtIso is not stored separately, compare totalDaysElapsed against cumulativeTargetDays
    const effectiveElapsed = params.stageUpdatedAtIso ? stageDaysElapsed : totalDaysElapsed;
    const effectiveLimit = params.stageUpdatedAtIso ? rule.maxStageDays : rule.cumulativeTargetDays;
    const remainingStageDays = effectiveLimit - effectiveElapsed;

    let status: MicroSlaEvaluation['status'] = 'ON_TRACK';
    let labelAr = `ضمن المهلة (متبقي ${Math.max(0, remainingStageDays)} يوم)`;

    if (remainingStageDays < 0) {
      status = 'OVERDUE';
      labelAr = `متأخر بـ ${Math.abs(remainingStageDays)} يوم عن المهلة`;
    } else if (remainingStageDays <= Math.max(1, Math.ceil(effectiveLimit * 0.25))) {
      status = 'WARNING';
      labelAr = `تنبيه مهلة (متبقي ${remainingStageDays} يوم)`;
    }

    return {
      stage: params.stage,
      stageDaysElapsed: effectiveElapsed,
      maxStageDays: effectiveLimit,
      totalDaysElapsed,
      cumulativeTargetDays: rule.cumulativeTargetDays,
      remainingStageDays,
      status,
      labelAr,
      actionHintAr: rule.actionHintAr,
    };
  }

  /**
   * 11. قوالب إشعارات الواتساب التلقائية عند تغيّر مرحلة العقد (Automated WhatsApp Stage Templates)
   */
  public buildStageWhatsAppNotification(params: {
    contractNumber: string;
    musanedNumber?: string;
    clientName: string;
    clientPhone: string;
    workerName: string;
    nationality: string;
    newStage: RecruitmentUiStage;
    companyNameAr?: string;
    flightNumber?: string;
    arrivalCity?: string;
  }): {
    subjectAr: string;
    messageAr: string;
    stage: RecruitmentUiStage;
  } {
    const company = params.companyNameAr || 'مجموعة خالد السليم للاستقدام';
    const msn = params.musanedNumber || params.contractNumber;
    const city = params.arrivalCity || 'الرياض';

    const templates: Record<RecruitmentUiStage, { subjectAr: string; messageAr: string }> = {
      'عقود جديدة': {
        subjectAr: `فتح ملف عقد استقدام #${params.contractNumber}`,
        messageAr: `عميلنا الكريم ${params.clientName}، تم تسجيل طلب الاستقدام رقم (${params.contractNumber}) للعاملة (${params.workerName} - ${params.nationality}) لدى ${company}.`,
      },
      'مساند': {
        subjectAr: `توثيق وسداد عقد مساند #${msn}`,
        messageAr: `عميلنا الكريم ${params.clientName}، تم توثيق عقد مساند رقم (${msn}) وتأكيد السداد بنجاح. يجري الآن إصدار التفويض الإلكتروني للوكالة الخارجية خلال 48 ساعة.`,
      },
      'تفويض': {
        subjectAr: `صدور التفويض الإلكتروني للعقد #${params.contractNumber}`,
        messageAr: `عميلنا الكريم ${params.clientName}، نود إشعاركم بإتمام التفويض الإلكتروني للعقد (${params.contractNumber}) وبدء إجراءات الفحص الطبي للعاملة (${params.workerName}) في بلد الإرسال.`,
      },
      'تفييز': {
        subjectAr: `تفييز جواز السفر من السفارة #${params.contractNumber}`,
        messageAr: `عميلنا الكريم ${params.clientName}، تم اجتياز الفحص الطبي وتفييز جواز سفر العاملة (${params.workerName}) من السفارة السعودية بنجاح، وجارٍ حجز تذكرة الطيران.`,
      },
      'تذكرة': {
        subjectAr: `تأكيد تذكرة السفر وموعد الوصول #${params.contractNumber}`,
        messageAr: `عميلنا الكريم ${params.clientName}، تم إصدار تذكرة سفر العاملة (${params.workerName})${params.flightNumber ? ` على الرحلة (${params.flightNumber})` : ''} باتجاه مطار ${city}. سنوافيكم بإشعار الاستقبال فور الوصول.`,
      },
      'وصول': {
        subjectAr: `وصول العاملة وبدء ضمان الـ 90 يوماً #${params.contractNumber}`,
        messageAr: `عميلنا الكريم ${params.clientName}، الحمد لله على وصول العاملة (${params.workerName}) إلى مطار ${city}. بدأت الآن فترة التجربة والضمان النظامي (90 يوماً)، ويسعدنا تواصلكم لأي مساندة.`,
      },
      'مكتمل': {
        subjectAr: `اكتمال فترة الضمان النظامية للعقد #${params.contractNumber}`,
        messageAr: `عميلنا الكريم ${params.clientName}، نشكر ثقتكم بـ ${company}. اكتملت فترة الضمان النظامية (90 يوماً) للعقد (${params.contractNumber}) بنجاح مع استمرار سريان وثيقة التأمين طوال مدة العقد.`,
      },
      'مرتجع': {
        subjectAr: `إشعار معالجة استرجاع وتسوية العقد #${params.contractNumber}`,
        messageAr: `عميلنا الكريم ${params.clientName}، تم تسجيل طلب الاسترجاع للعقد (${params.contractNumber}) وإحالته لقسم التسويات المالية لاعتماد المبلغ المستحق وفق لائحة مساند.`,
      },
    };

    const chosen = templates[params.newStage] || templates['عقود جديدة'];
    return {
      subjectAr: chosen.subjectAr,
      messageAr: chosen.messageAr,
      stage: params.newStage,
    };
  }

  /**
   * 12. محرك المكالمات التفقدية الاستباقية خلال فترة الـ 90 يوماً (اليوم 7، اليوم 45، اليوم 80)
   * يتكامل مع المساعد الصوتي الذكي (فارس / نورة) لمنع تفاقم الملاحظات إلى شكاوى في مساند.
   */
  public evaluateProactiveCheckpoints(params: {
    contractNumber: string;
    clientName: string;
    workerName: string;
    daysPassedInProbation: number;
    completedMilestones?: ProactiveMilestoneKey[];
  }): ProactiveCheckinPlan {
    const completed = new Set<ProactiveMilestoneKey>(params.completedMilestones || []);
    const days = Math.max(0, Math.floor(params.daysPassedInProbation));

    const milestones: Array<{
      key: ProactiveMilestoneKey;
      targetDay: number;
      windowStart: number;
      titleAr: string;
      voiceScriptAr: string;
    }> = [
      {
        key: 'DAY_7',
        targetDay: 7,
        windowStart: 5,
        titleAr: 'مكالمة اليوم 7 (الاستقرار الأولي)',
        voiceScriptAr: `السلام عليكم أستاذ ${params.clientName}، معك المساعد الصوتي من مجموعة خالد السليم للاستقدام. نطمئن على انتظام العاملة ${params.workerName} بعد مرور أسبوع من الوصول للتأكد من سلاسة التوجيه الأولي.`,
      },
      {
        key: 'DAY_45',
        targetDay: 45,
        windowStart: 40,
        titleAr: 'مكالمة اليوم 45 (منتصف فترة التجربة)',
        voiceScriptAr: `السلام عليكم أستاذ ${params.clientName}، اتصال متابعة دوري في منتصف فترة الضمان النظامية للعقد ${params.contractNumber} للاطمئنان على مستوى أداء العاملة ${params.workerName} والتزامن مع تحويل الرواتب عبر مساند.`,
      },
      {
        key: 'DAY_80',
        targetDay: 80,
        windowStart: 75,
        titleAr: 'مكالمة اليوم 80 (ما قبل إقفال الضمان)',
        voiceScriptAr: `السلام عليكم أستاذ ${params.clientName}، تبقى عشرة أيام على انتهاء فترة التجربة النظامية (90 يوماً) للعقد ${params.contractNumber}. نود التأكد من رضاكم التام قبل الإقفال النهائي للعقد وتفعيل تغطية وثيقة التأمين.`,
      },
    ];

    const evaluated = milestones.map((m) => {
      const isCompleted = completed.has(m.key);
      let status: 'COMPLETED' | 'DUE_NOW' | 'UPCOMING' = 'UPCOMING';
      if (isCompleted) {
        status = 'COMPLETED';
      } else if (days >= m.windowStart) {
        status = 'DUE_NOW';
      }
      return {
        key: m.key,
        targetDay: m.targetDay,
        titleAr: m.titleAr,
        status,
        voiceScriptAr: m.voiceScriptAr,
      };
    });

    const nextDue =
      evaluated.find((m) => m.status === 'DUE_NOW') ||
      evaluated.find((m) => m.status === 'UPCOMING') ||
      evaluated[evaluated.length - 1];

    return {
      contractNumber: params.contractNumber,
      daysPassedInProbation: days,
      milestones: evaluated,
      activeCheckpoint: nextDue,
      hasUrgentCallDue: evaluated.some((m) => m.status === 'DUE_NOW'),
    };
  }

  /**
   * 13. حاسبة شريط مهام اليوم العاجلة لموظف الاستقدام (Daily Officer Action Bar Aggregator)
   */
  public computeDailyOfficerActions<
    T extends {
      id: string;
      contract_number: string;
      stage: RecruitmentUiStage;
      created_at?: string;
      stage_updated_at?: string;
      probation_days_elapsed?: number;
    }
  >(
    contracts: T[],
    nowIso?: string,
    overrideSettings?: {
      stageMaxDays?: Partial<Record<RecruitmentUiStage, number>>;
      delegationAlertHours?: number;
      earlyDelayAlertDays?: number;
    }
  ): DailyOfficerActionSummary {
    const nowMs = nowIso ? new Date(nowIso).getTime() : Date.now();
    const delegationAlertHours =
      overrideSettings?.delegationAlertHours ?? this.customSlaSettings.delegationAlertHours;
    const earlyDelayAlertDays =
      overrideSettings?.earlyDelayAlertDays ?? this.customSlaSettings.earlyDelayAlertDays;
    const warrantyLimitDays =
      overrideSettings?.stageMaxDays?.['وصول'] ?? this.customSlaSettings.stageMaxDays['وصول'];

    const pendingDelegationIds: string[] = [];
    const delayedMicroSlaOr60dIds: string[] = [];
    const arrivalsReadyIds: string[] = [];
    const warrantyClosingWeekIds: string[] = [];

    contracts.forEach((c, idx) => {
      if (c.stage === 'مكتمل' || c.stage === 'مرتجع') return;

      const createdMs = c.created_at ? new Date(c.created_at).getTime() : nowMs;
      const elapsedHours = Number.isNaN(createdMs) ? 0 : Math.max(0, (nowMs - createdMs) / 3_600_000);
      const elapsedDays = Math.floor(elapsedHours / 24);

      // 1. Paid / New contracts waiting >= delegationAlertHours without delegation
      if ((c.stage === 'عقود جديدة' || c.stage === 'مساند') && elapsedHours >= delegationAlertHours) {
        pendingDelegationIds.push(c.id);
      }

      // 2. Contracts exceeding Micro-SLA or >= earlyDelayAlertDays without flight ticket
      const sla = this.evaluateMicroSla({
        stage: c.stage,
        createdAtIso: c.created_at,
        stageUpdatedAtIso: c.stage_updated_at,
        nowIso,
        overrideStageDays: overrideSettings?.stageMaxDays,
      });
      const preTicketStages: RecruitmentUiStage[] = ['عقود جديدة', 'مساند', 'تفويض', 'تفييز'];
      if (
        preTicketStages.includes(c.stage) &&
        (elapsedDays >= earlyDelayAlertDays || sla.status === 'OVERDUE')
      ) {
        delayedMicroSlaOr60dIds.push(c.id);
      }

      // 3. Flights booked / imminent arrivals requiring airport & shelter coordination
      if (c.stage === 'تذكرة') {
        arrivalsReadyIds.push(c.id);
      }

      // 4. Contracts in probation approaching completion (last 15 days of warrantyLimitDays)
      if (c.stage === 'وصول') {
        const closingWindowStart = Math.max(1, warrantyLimitDays - 15);
        const probDays =
          typeof c.probation_days_elapsed === 'number'
            ? c.probation_days_elapsed
            : elapsedDays >= 0 && elapsedDays <= warrantyLimitDays
            ? elapsedDays
            : Math.min(Math.max(1, warrantyLimitDays - 2), 15 + idx * 20);
        if (probDays >= closingWindowStart && probDays <= warrantyLimitDays) {
          warrantyClosingWeekIds.push(c.id);
        }
      }
    });

    return {
      pendingDelegationOver24hIds: pendingDelegationIds,
      delayedOver60DaysOrMicroSlaIds: delayedMicroSlaOr60dIds,
      arrivalsTodayAndTomorrowIds: arrivalsReadyIds,
      warrantyClosingThisWeekIds: warrantyClosingWeekIds,
      totalUrgentCount:
        pendingDelegationIds.length +
        delayedMicroSlaOr60dIds.length +
        arrivalsReadyIds.length +
        warrantyClosingWeekIds.length,
    };
  }
}

export interface MicroSlaCustomSettings {
  stageMaxDays: Record<RecruitmentUiStage, number>;
  delegationAlertHours: number;
  earlyDelayAlertDays: number;
}

export type RecruitmentUiStage =
  | 'عقود جديدة'
  | 'مساند'
  | 'تفويض'
  | 'تفييز'
  | 'تذكرة'
  | 'وصول'
  | 'مكتمل'
  | 'مرتجع';

export type RecruitmentOfficerTrack =
  | 'all'
  | 'sales_contracting'
  | 'external_dispatch'
  | 'reception_warranty';

export type ProactiveMilestoneKey = 'DAY_7' | 'DAY_45' | 'DAY_80';

export interface MicroSlaEvaluation {
  stage: RecruitmentUiStage;
  stageDaysElapsed: number;
  maxStageDays: number;
  totalDaysElapsed: number;
  cumulativeTargetDays: number;
  remainingStageDays: number;
  status: 'ON_TRACK' | 'WARNING' | 'OVERDUE' | 'COMPLETED';
  labelAr: string;
  actionHintAr: string;
}

export interface ProactiveCheckinPlan {
  contractNumber: string;
  daysPassedInProbation: number;
  milestones: Array<{
    key: ProactiveMilestoneKey;
    targetDay: number;
    titleAr: string;
    status: 'COMPLETED' | 'DUE_NOW' | 'UPCOMING';
    voiceScriptAr: string;
  }>;
  activeCheckpoint: {
    key: ProactiveMilestoneKey;
    targetDay: number;
    titleAr: string;
    status: 'COMPLETED' | 'DUE_NOW' | 'UPCOMING';
    voiceScriptAr: string;
  };
  hasUrgentCallDue: boolean;
}

export interface EscrowReleaseAccountingResult {
  released: boolean;
  alreadyReleased: boolean;
  contractNumber: string;
  companyId: string;
  journalEntryId?: string;
  journalEntryNumber?: string;
  grossEscrowSar: number;
  musanedPlatformFeeSar: number;
  feeInputVatSar: number;
  netBankReleasedSar: number;
  summaryAr: string;
}

export interface DailyOfficerActionSummary {
  pendingDelegationOver24hIds: string[];
  delayedOver60DaysOrMicroSlaIds: string[];
  arrivalsTodayAndTomorrowIds: string[];
  warrantyClosingThisWeekIds: string[];
  totalUrgentCount: number;
}

export const musanedLifecycleEngine = new MusanedLifecycleEngine();


/**
 * operationsSmartAlertsRadar.ts
 * Unified Smart Alerts Radar & Morning Voice Briefing Engine for:
 *   1. Ewaa Shelter & Housing (Prolonged stay 3d/7d, Room capacity 85%/100%, Catering/Health, Unreconciled deposits on exit)
 *   2. Recruitment Micro-SLA & Musaned 90-Day SLA (Delegation >24h, Micro-SLA Warning/Breach, Day 60/75/85 escalation)
 *   3. Flights, Airport Reception & Digital OTP Handover (Arrivals within 24h/3h, Pending OTP >12h)
 *   4. 90-Day Probation, Proactive Check-ins, Returns & Musaned Complaints
 */

import {
  musanedLifecycleEngine,
  type RecruitmentUiStage,
} from './musanedLifecycleEngine';
import {
  notificationPopupEngine,
  getDefaultAlertSoundPreferences,
  type AcousticProfile,
  type AlertRoleScope,
  type AlertSoundPreferences,
} from './notificationPopupEngine';
import { speakDynamicSpeech } from './audioVoiceService';
import { realErpDataStore } from './realErpDataStore';
import { useAppStore } from '../stores/appStore';

export type OperationsRadarDomain =
  | 'shelter'
  | 'musaned_sla'
  | 'flights_otp'
  | 'probation_claims';

export interface OperationsSmartAlert {
  id: string;
  dedupeKey: string;
  domain: OperationsRadarDomain;
  severity: 'info' | 'warning' | 'critical';
  acousticProfile: AcousticProfile;
  titleAr: string;
  messageAr: string;
  targetTab: string;
  actionLabelAr: string;
  roleScopes: AlertRoleScope[];
  companyId: string;
}

export interface OperationsRadarSnapshot {
  companyId?: string;
  contracts?: Array<{
    id: string;
    company_id?: string;
    contract_number: string;
    client_name: string;
    maid_name: string;
    stage: RecruitmentUiStage;
    created_at?: string;
    stage_updated_at?: string;
    probation_days_elapsed?: number;
  }>;
  shelterRecords?: Array<{
    id: string;
    company_id?: string;
    maid_name: string;
    nationality?: string;
    contract_ref?: string;
    shelter_location?: string;
    days_in_shelter?: number;
    catering_meals_count?: number;
    status?: string;
    unreconciled_deposits_count?: number;
    created_at?: string;
  }>;
  shelterRooms?: Array<{
    id: string;
    room: string;
    totalBeds: number;
    occupied: number;
    status?: string;
  }>;
  flights?: Array<{
    id: string;
    flight_number?: string;
    flight_no?: string;
    maid_name?: string;
    client_name?: string;
    contract_number?: string;
    flight_date?: string;
    flight_time?: string;
    arrival_airport?: string;
    status?: string;
  }>;
  returns?: Array<{
    id: string;
    contract_number: string;
    client_name: string;
    status: string;
    request_date?: string;
    refund_amount?: number;
  }>;
  complaints?: Array<{
    id: string;
    contract_number?: string;
    client_name?: string;
    status?: string;
    subject?: string;
  }>;
}

export interface OperationsBriefingCounters {
  pendingDelegations: number;
  overdueSlaContracts: number;
  imminentFlights: number;
  prolongedShelterWorkers: number;
  highOccupancyRooms: number;
  probationClosingsOrCalls: number;
  criticalAlertsTotal: number;
}

export interface OperationsRadarEvaluationResult {
  alerts: OperationsSmartAlert[];
  counters: OperationsBriefingCounters;
  highestAcousticProfile: AcousticProfile | null;
  voiceBriefingAr: string;
}

function matchesRoleScope(alertScopes: AlertRoleScope[], activeScope: AlertRoleScope): boolean {
  if (activeScope === 'all') return true;
  return alertScopes.includes('all') || alertScopes.includes(activeScope);
}

/**
 * Pure deterministic evaluator across all 4 operational radars.
 */
export function evaluateOperationsSmartAlerts(
  snapshot: OperationsRadarSnapshot,
  prefsInput?: Partial<AlertSoundPreferences>,
  nowIso?: string
): OperationsRadarEvaluationResult {
  const prefs: AlertSoundPreferences = {
    ...getDefaultAlertSoundPreferences(),
    ...prefsInput,
    radarsEnabled: {
      ...getDefaultAlertSoundPreferences().radarsEnabled,
      ...(prefsInput?.radarsEnabled || {}),
    },
  };

  const companyId = snapshot.companyId && snapshot.companyId !== 'all' ? snapshot.companyId : 'SAF';
  const nowMs = nowIso ? new Date(nowIso).getTime() : Date.now();
  const rawAlerts: OperationsSmartAlert[] = [];

  const counters: OperationsBriefingCounters = {
    pendingDelegations: 0,
    overdueSlaContracts: 0,
    imminentFlights: 0,
    prolongedShelterWorkers: 0,
    highOccupancyRooms: 0,
    probationClosingsOrCalls: 0,
    criticalAlertsTotal: 0,
  };

  // =========================================================================
  // RADAR A: Ewaa Shelter & Housing (الإيواء والتسكين)
  // =========================================================================
  if (prefs.radarsEnabled.shelter) {
    for (const worker of snapshot.shelterRecords || []) {
      const st = worker.status || 'داخل الإيواء';
      if (
        (st === 'مرحلة الترحيل' || st === 'خارج الإيواء') &&
        Number(worker.unreconciled_deposits_count) > 0
      ) {
        rawAlerts.push({
          id: `ALRT-SHL-DEP-${worker.id}`,
          dedupeKey: `shelter-deposit-${worker.id}`,
          domain: 'shelter',
          severity: 'critical',
          acousticProfile: 'critical',
          titleAr: `أمانات غير مسلّمة قبل مغادرة الإيواء (${worker.maid_name})`,
          messageAr: `يوجد عدد (${worker.unreconciled_deposits_count}) أمانات مودعة لدى المكتب يجب مطابقتها وتسليمها للعاملة قبل الخروج النهائي.`,
          targetTab: 'shelter',
          actionLabelAr: 'مطابقة الأمانات',
          roleScopes: ['shelter_ops'],
          companyId,
        });
      }

      const isInside =
        st === 'داخل الإيواء' ||
        st === 'متاح للنقل' ||
        st === 'مرحلة الترحيل' ||
        st === 'تحت التسليم للعميل';
      if (!isInside) continue;

      const daysInShelter = Math.max(0, Number(worker.days_in_shelter) || 0);
      const locationName = worker.shelter_location || 'دار الإيواء';

      if (daysInShelter >= prefs.shelterCriticalDays) {
        counters.prolongedShelterWorkers += 1;
        rawAlerts.push({
          id: `ALRT-SHL-CRIT-${worker.id}`,
          dedupeKey: `shelter-stay-${worker.id}`,
          domain: 'shelter',
          severity: 'critical',
          acousticProfile: 'critical',
          titleAr: `تجاوز حرج لمدة البقاء في الإيواء (${daysInShelter} يوم)`,
          messageAr: `العاملة (${worker.maid_name}) في ${locationName} تجاوزت سقف الـ ${prefs.shelterCriticalDays} أيام دون تسليم أو نقل خدمات.`,
          targetTab: 'shelter',
          actionLabelAr: 'معالجة ملف الإيواء',
          roleScopes: ['shelter_ops', 'reception_warranty'],
          companyId,
        });
      } else if (daysInShelter >= prefs.shelterEarlyDays) {
        counters.prolongedShelterWorkers += 1;
        rawAlerts.push({
          id: `ALRT-SHL-WARN-${worker.id}`,
          dedupeKey: `shelter-stay-${worker.id}`,
          domain: 'shelter',
          severity: 'warning',
          acousticProfile: 'sla_warning',
          titleAr: `تنبيه بقاء عاملة في الإيواء (${daysInShelter} أيام)`,
          messageAr: `العاملة (${worker.maid_name}) أمضت ${daysInShelter} أيام في ${locationName} وبانتظار التسليم أو الجدولة.`,
          targetTab: 'shelter',
          actionLabelAr: 'متابعة التسليم',
          roleScopes: ['shelter_ops', 'reception_warranty'],
          companyId,
        });
      }

      if (st === 'داخل الإيواء' && daysInShelter >= 1 && Number(worker.catering_meals_count) === 0) {
        rawAlerts.push({
          id: `ALRT-SHL-MEAL-${worker.id}`,
          dedupeKey: `shelter-meal-${worker.id}`,
          domain: 'shelter',
          severity: 'warning',
          acousticProfile: 'operations_bell',
          titleAr: `نقص توثيق الإعاشة اليومية (${worker.maid_name})`,
          messageAr: `لم يُسجل سجل الوجبات والفحص الصحي اليومي للعاملة (${worker.maid_name}) في ${locationName}.`,
          targetTab: 'food-catering',
          actionLabelAr: 'توثيق الإعاشة',
          roleScopes: ['shelter_ops'],
          companyId,
        });
      }
    }

    for (const rm of snapshot.shelterRooms || []) {
      const total = Math.max(1, Number(rm.totalBeds) || 1);
      const occ = Math.max(0, Number(rm.occupied) || 0);
      const pct = Math.round((occ / total) * 100);

      if (pct >= 100) {
        counters.highOccupancyRooms += 1;
        rawAlerts.push({
          id: `ALRT-ROOM-FULL-${rm.id}`,
          dedupeKey: `shelter-room-${rm.id}`,
          domain: 'shelter',
          severity: 'critical',
          acousticProfile: 'critical',
          titleAr: `اكتمال السعة الاستيعابية للغرفة (${rm.room} — 100%)`,
          messageAr: `الغرفة (${rm.room}) ممتلئة بالكامل (${occ}/${total} سرير). يلزم توجيه أي استقبال جديد لجناح بديل.`,
          targetTab: 'room-management',
          actionLabelAr: 'إدارة الغرف والأسرة',
          roleScopes: ['shelter_ops'],
          companyId,
        });
      } else if (pct >= prefs.roomOccupancyWarningPct) {
        counters.highOccupancyRooms += 1;
        rawAlerts.push({
          id: `ALRT-ROOM-HIGH-${rm.id}`,
          dedupeKey: `shelter-room-${rm.id}`,
          domain: 'shelter',
          severity: 'warning',
          acousticProfile: 'operations_bell',
          titleAr: `اقتراب امتلاء غرفة الإيواء (${rm.room} — ${pct}%)`,
          messageAr: `نسبة الإشغال في (${rm.room}) بلغت ${occ} من أصل ${total} سرير وتجاوزت حد التنبيه (${prefs.roomOccupancyWarningPct}%).`,
          targetTab: 'room-management',
          actionLabelAr: 'مراجعة التسكين',
          roleScopes: ['shelter_ops'],
          companyId,
        });
      }
    }
  }

  // =========================================================================
  // RADAR B: Recruitment Micro-SLA & Musaned 90-Day SLA
  // =========================================================================
  const slaConfig = musanedLifecycleEngine.getMicroSlaSettings();

  if (prefs.radarsEnabled.musanedSla) {
    for (const c of snapshot.contracts || []) {
      if (c.stage === 'مكتمل' || c.stage === 'مرتجع') continue;

      const createdMs = c.created_at ? new Date(c.created_at).getTime() : nowMs;
      const elapsedHours = Number.isNaN(createdMs) ? 0 : Math.max(0, (nowMs - createdMs) / 3_600_000);
      const elapsedDays = Math.floor(elapsedHours / 24);

      if (
        (c.stage === 'عقود جديدة' || c.stage === 'مساند') &&
        elapsedHours >= slaConfig.delegationAlertHours
      ) {
        counters.pendingDelegations += 1;
        rawAlerts.push({
          id: `ALRT-SLA-DEL-${c.id}`,
          dedupeKey: `sla-delegation-${c.id}`,
          domain: 'musaned_sla',
          severity: 'warning',
          acousticProfile: 'sla_warning',
          titleAr: `عقد مسدد ينتظر التفويض (#${c.contract_number})`,
          messageAr: `مضى أكثر من ${slaConfig.delegationAlertHours} ساعة على عقد العميل (${c.client_name}) دون رفع تفويض إنجاز.`,
          targetTab: 'ingaz',
          actionLabelAr: 'إصدار التفويض الآن',
          roleScopes: ['sales_contracting', 'external_dispatch'],
          companyId,
        });
      }

      const preTicket: RecruitmentUiStage[] = ['عقود جديدة', 'مساند', 'تفويض', 'تفييز'];
      if (preTicket.includes(c.stage)) {
        const micro = musanedLifecycleEngine.evaluateMicroSla({
          stage: c.stage,
          createdAtIso: c.created_at,
          stageUpdatedAtIso: c.stage_updated_at,
          nowIso,
        });

        if (elapsedDays >= 85) {
          counters.overdueSlaContracts += 1;
          rawAlerts.push({
            id: `ALRT-SLA-85-${c.id}`,
            dedupeKey: `sla-90d-${c.id}`,
            domain: 'musaned_sla',
            severity: 'critical',
            acousticProfile: 'critical',
            titleAr: `خطر تجاوز سقف الـ 90 يوماً في مساند (#${c.contract_number})`,
            messageAr: `انقضى ${elapsedDays} يوماً على عقد العميل (${c.client_name}) وهو في مرحلة (${c.stage}) دون تذكرة سفر.`,
            targetTab: 'recruitment-contracts',
            actionLabelAr: 'تصعيد عاجل للعقد',
            roleScopes: ['external_dispatch', 'sales_contracting'],
            companyId,
          });
        } else if (elapsedDays >= slaConfig.earlyDelayAlertDays || micro.status === 'OVERDUE') {
          counters.overdueSlaContracts += 1;
          rawAlerts.push({
            id: `ALRT-SLA-OVR-${c.id}`,
            dedupeKey: `sla-micro-${c.id}`,
            domain: 'musaned_sla',
            severity: elapsedDays >= 75 ? 'critical' : 'warning',
            acousticProfile: elapsedDays >= 75 ? 'critical' : 'sla_warning',
            titleAr: `تأخر المهلة المرحلية (${c.stage}) للعقد #${c.contract_number}`,
            messageAr: `${micro.labelAr} — العميل (${c.client_name}) / العاملة (${c.maid_name}). الإجراء: ${micro.actionHintAr}.`,
            targetTab: 'recruitment-contracts',
            actionLabelAr: 'فتح العقد المتأخر',
            roleScopes: ['external_dispatch'],
            companyId,
          });
        } else if (micro.status === 'WARNING') {
          rawAlerts.push({
            id: `ALRT-SLA-WRN-${c.id}`,
            dedupeKey: `sla-micro-warn-${c.id}`,
            domain: 'musaned_sla',
            severity: 'info',
            acousticProfile: 'sla_warning',
            titleAr: `اقتراب انتهاء مهلة مرحلة (${c.stage}) — #${c.contract_number}`,
            messageAr: `متبقي ${micro.remainingStageDays} يوم على مهلة (${c.stage}) لعقد العميل (${c.client_name}).`,
            targetTab: 'recruitment-contracts',
            actionLabelAr: 'متابعة المرحلة',
            roleScopes: ['external_dispatch'],
            companyId,
          });
        }
      }
    }
  }

  // =========================================================================
  // RADAR C: Flights, Airport Reception & Digital OTP Handover
  // =========================================================================
  if (prefs.radarsEnabled.flightsOtp) {
    for (const fl of snapshot.flights || []) {
      if (!fl.flight_date) continue;
      const timeStr = fl.flight_time && /^\d{2}:\d{2}/.test(fl.flight_time) ? fl.flight_time : '14:00';
      const arrivalMs = new Date(`${fl.flight_date}T${timeStr}:00`).getTime();
      if (Number.isNaN(arrivalMs)) continue;

      const hoursUntilArrival = (arrivalMs - nowMs) / 3_600_000;
      const flightCode = fl.flight_number || fl.flight_no || fl.id;

      if (hoursUntilArrival >= -2 && hoursUntilArrival <= 3 && fl.status !== 'تم التسليم') {
        counters.imminentFlights += 1;
        rawAlerts.push({
          id: `ALRT-FLT-3H-${fl.id}`,
          dedupeKey: `flight-3h-${fl.id}`,
          domain: 'flights_otp',
          severity: 'critical',
          acousticProfile: 'operations_bell',
          titleAr: `رحلة وصول خلال أقل من 3 ساعات (${flightCode})`,
          messageAr: `وصول العاملة (${fl.maid_name || 'عاملة مستقدمة'}) لصالح (${fl.client_name || 'العميل'}) إلى ${fl.arrival_airport || 'المطار'}. يلزم توجيه مندوب الاستقبال.`,
          targetTab: 'travel',
          actionLabelAr: 'توجيه مندوب المطار',
          roleScopes: ['reception_warranty', 'shelter_ops'],
          companyId,
        });
      } else if (hoursUntilArrival > 3 && hoursUntilArrival <= 24) {
        counters.imminentFlights += 1;
        rawAlerts.push({
          id: `ALRT-FLT-24H-${fl.id}`,
          dedupeKey: `flight-24h-${fl.id}`,
          domain: 'flights_otp',
          severity: 'info',
          acousticProfile: 'operations_bell',
          titleAr: `رحلة قدوم مجدولة خلال 24 ساعة (${flightCode})`,
          messageAr: `تأكيد وصول العاملة (${fl.maid_name || ''}) بتاريخ ${fl.flight_date} الساعة ${timeStr} وإشعار العميل.`,
          targetTab: 'travel',
          actionLabelAr: 'جدول الرحلات',
          roleScopes: ['reception_warranty', 'external_dispatch'],
          companyId,
        });
      }
    }

    for (const sh of snapshot.shelterRecords || []) {
      if (sh.status === 'تحت التسليم للعميل') {
        const enteredMs = sh.created_at ? new Date(sh.created_at).getTime() : nowMs - 14 * 3_600_000;
        const hoursWaitingOtp = Number.isNaN(enteredMs) ? 14 : (nowMs - enteredMs) / 3_600_000;
        if (hoursWaitingOtp >= 12) {
          rawAlerts.push({
            id: `ALRT-OTP-${sh.id}`,
            dedupeKey: `otp-handover-${sh.id}`,
            domain: 'flights_otp',
            severity: 'warning',
            acousticProfile: 'operations_bell',
            titleAr: `تأخر توثيق رمز التسليم الرقمي OTP (${sh.maid_name})`,
            messageAr: `العاملة (${sh.maid_name}) بحالة تحت التسليم منذ أكثر من 12 ساعة دون إتمام رمز التحقق OTP مع العميل.`,
            targetTab: 'shelter',
            actionLabelAr: 'توثيق محضر التسليم',
            roleScopes: ['reception_warranty', 'shelter_ops'],
            companyId,
          });
        }
      }
    }
  }

  // =========================================================================
  // RADAR D: 90-Day Probation, Proactive Check-ins, Returns & Complaints
  // =========================================================================
  if (prefs.radarsEnabled.probationClaims) {
    const warrantyLimit = slaConfig.stageMaxDays['وصول'] || 90;

    for (const c of snapshot.contracts || []) {
      if (c.stage !== 'وصول') continue;
      const createdMs = c.created_at ? new Date(c.created_at).getTime() : nowMs;
      const probDays =
        typeof c.probation_days_elapsed === 'number'
          ? c.probation_days_elapsed
          : Math.max(0, Math.floor((nowMs - createdMs) / 86_400_000));

      if (probDays >= warrantyLimit) {
        counters.probationClosingsOrCalls += 1;
        rawAlerts.push({
          id: `ALRT-PRB-DONE-${c.id}`,
          dedupeKey: `probation-done-${c.id}`,
          domain: 'probation_claims',
          severity: 'info',
          acousticProfile: 'micro',
          titleAr: `اكتمال ضمان الـ ${warrantyLimit} يوماً وجاهزية الإقفال (#${c.contract_number})`,
          messageAr: `أتم عقد العميل (${c.client_name}) فترة التجربة النظامية بنجاح وجاهز للتحويل إلى مكتمل وتحرير الإيراد.`,
          targetTab: 'trial-period-90',
          actionLabelAr: 'إقفال العقد النهائي',
          roleScopes: ['reception_warranty'],
          companyId,
        });
      } else if (probDays >= Math.max(1, warrantyLimit - 10)) {
        counters.probationClosingsOrCalls += 1;
        rawAlerts.push({
          id: `ALRT-PRB-80-${c.id}`,
          dedupeKey: `probation-80-${c.id}`,
          domain: 'probation_claims',
          severity: 'warning',
          acousticProfile: 'sla_warning',
          titleAr: `استحقاق مكالمة ما قبل إقفال الضمان (#${c.contract_number})`,
          messageAr: `تبقى ${warrantyLimit - probDays} أيام على انتهاء فترة التجربة لعقد (${c.client_name}). يُوصى بتنفيذ المكالمة التفقدية الختامية.`,
          targetTab: 'trial-period-90',
          actionLabelAr: 'تنفيذ المكالمة التفقدية',
          roleScopes: ['reception_warranty'],
          companyId,
        });
      }
    }

    const returnMaxDays = slaConfig.stageMaxDays['مرتجع'] || 5;
    for (const ret of snapshot.returns || []) {
      const done = ret.status?.includes('صرف') || ret.status?.includes('تم');
      if (done) continue;
      const reqMs = ret.request_date ? new Date(ret.request_date).getTime() : nowMs;
      const daysPending = Number.isNaN(reqMs) ? 0 : Math.floor((nowMs - reqMs) / 86_400_000);
      if (daysPending >= returnMaxDays) {
        rawAlerts.push({
          id: `ALRT-RET-SLA-${ret.id}`,
          dedupeKey: `return-sla-${ret.id}`,
          domain: 'probation_claims',
          severity: 'critical',
          acousticProfile: 'critical',
          titleAr: `تأخر تسوية استرداد مالي لعقد مرتجع (#${ret.contract_number})`,
          messageAr: `طلب الاسترجاع للعميل (${ret.client_name}) معلق منذ ${daysPending} أيام وتجاوز مهلة التسوية (${returnMaxDays} أيام).`,
          targetTab: 'contract-return-requests',
          actionLabelAr: 'اعتماد سند التسوية',
          roleScopes: ['reception_warranty', 'sales_contracting'],
          companyId,
        });
      }
    }

    for (const cmp of snapshot.complaints || []) {
      const isClosed = cmp.status === 'مغلقة' || cmp.status === 'تم الحل' || cmp.status === 'مكتمل';
      if (isClosed) continue;
      rawAlerts.push({
        id: `ALRT-CMP-${cmp.id}`,
        dedupeKey: `complaint-open-${cmp.id}`,
        domain: 'probation_claims',
        severity: 'critical',
        acousticProfile: 'critical',
        titleAr: `شكوى مساند مفتوحة تتطلب المعالجة (${cmp.contract_number || cmp.id})`,
        messageAr: `شكوى قائمة من العميل (${cmp.client_name || 'عميل مساند'}): ${cmp.subject || 'بانتظار الرد النظامي ضمن مهلة مساند'}.`,
        targetTab: 'complaints',
        actionLabelAr: 'معالجة الشكوى',
        roleScopes: ['reception_warranty', 'sales_contracting'],
        companyId,
      });
    }
  }

  // Filter by officer's active Role Scope
  const scopedAlerts = rawAlerts.filter((a) => matchesRoleScope(a.roleScopes, prefs.roleScope));

  // Sort critical first, then warning, then info
  const rank: Record<OperationsSmartAlert['severity'], number> = {
    critical: 3,
    warning: 2,
    info: 1,
  };
  scopedAlerts.sort((a, b) => rank[b.severity] - rank[a.severity]);

  counters.criticalAlertsTotal = scopedAlerts.filter((a) => a.severity === 'critical').length;

  let highestAcousticProfile: AcousticProfile | null = null;
  if (scopedAlerts.some((a) => a.acousticProfile === 'critical')) {
    highestAcousticProfile = 'critical';
  } else if (scopedAlerts.some((a) => a.acousticProfile === 'sla_warning')) {
    highestAcousticProfile = 'sla_warning';
  } else if (scopedAlerts.some((a) => a.acousticProfile === 'operations_bell')) {
    highestAcousticProfile = 'operations_bell';
  } else if (scopedAlerts.length > 0) {
    highestAcousticProfile = 'micro';
  }

  const voiceBriefingAr = buildOperationsMorningBriefingText(counters);

  return {
    alerts: scopedAlerts,
    counters,
    highestAcousticProfile,
    voiceBriefingAr,
  };
}

/**
 * Builds a concise 15-second Saudi Arabic voice briefing for Faris / Noura.
 */
export function buildOperationsMorningBriefingText(counters: OperationsBriefingCounters): string {
  const segments: string[] = [];

  if (counters.pendingDelegations > 0) {
    segments.push(`${counters.pendingDelegations} عقود مسددة بانتظار التفويض`);
  }
  if (counters.overdueSlaContracts > 0) {
    segments.push(`${counters.overdueSlaContracts} عقود تجاوزت المهلة المرحلية`);
  }
  if (counters.imminentFlights > 0) {
    segments.push(`${counters.imminentFlights} رحلات قدوم مجدولة للاستقبال`);
  }
  if (counters.prolongedShelterWorkers > 0) {
    segments.push(`${counters.prolongedShelterWorkers} حالات في دار الإيواء تتطلب المتابعة`);
  }
  if (counters.highOccupancyRooms > 0) {
    segments.push(`${counters.highOccupancyRooms} غرف إيواء اقتربت من السعة القصوى`);
  }
  if (counters.probationClosingsOrCalls > 0) {
    segments.push(`${counters.probationClosingsOrCalls} عقود في مرحلة إقفال ضمان التسعين يوماً`);
  }

  if (segments.length === 0) {
    return 'أسعد الله يومك بكل خير. جميع مؤشرات الاستقدام ودار الإيواء والرحلات ضمن المهل النظامية المعتمدة ولا توجد حالات حرجة معلقة.';
  }

  return `أسعد الله يومك بكل خير. موجز العمليات والتنبيهات لهذا اليوم: لديك ${segments.join('، و')}. يمكنك معالجتها مباشرة من مركز التنبيهات أو شريط المهام اليومي.`;
}

/**
 * Loads live ERP tables, evaluates all operational radars, pushes non-duplicate alerts to AppStore,
 * plays a single batch acoustic chime (respecting Mute / Quiet Hours / Cooldown),
 * and optionally triggers Faris / Noura voice briefing.
 */
export async function runLiveOperationsSmartRadar(options?: {
  companyId?: string;
  speakBriefing?: boolean;
  playChime?: boolean;
}): Promise<OperationsRadarEvaluationResult> {
  const prefs = notificationPopupEngine.getSoundPreferences();
  const scope =
    options?.companyId && options.companyId !== 'all'
      ? options.companyId
      : useAppStore.getState().activeCompanyId || 'SAF';

  const [contracts, shelterRecords, shelterRooms, flights, returns, complaints] = await Promise.all([
    realErpDataStore.getRecords<any>('contracts', []),
    realErpDataStore.getRecords<any>('shelter_records', []),
    realErpDataStore.getRecords<any>('shelter_rooms', []),
    realErpDataStore.getRecords<any>('flights', []),
    realErpDataStore.getRecords<any>('contract_returns', []),
    realErpDataStore.getRecords<any>('complaints', []),
  ]);

  const evaluation = evaluateOperationsSmartAlerts(
    {
      companyId: scope,
      contracts,
      shelterRecords,
      shelterRooms,
      flights,
      returns,
      complaints,
    },
    prefs
  );

  const store = useAppStore.getState();
  const existingTitles = new Set(store.notifications.map((n) => n.title));

  for (const item of evaluation.alerts.slice(0, 10)) {
    if (!existingTitles.has(item.titleAr)) {
      existingTitles.add(item.titleAr);
      store.addNotification({
        title: item.titleAr,
        message: item.messageAr,
        type:
          item.severity === 'critical'
            ? 'error'
            : item.severity === 'warning'
            ? 'warning'
            : 'info',
        priority: item.severity === 'critical' ? 'critical' : 'actionable',
        category: item.domain === 'shelter' ? 'shelter' : 'musaned',
        companyId: item.companyId,
        link: item.targetTab,
        actionLabel: item.actionLabelAr,
      });
    }
  }

  // Single batch chime (anti-noise: rings once with highest severity profile if not suppressed)
  if (options?.playChime !== false && evaluation.highestAcousticProfile) {
    const isCrit = evaluation.highestAcousticProfile === 'critical';
    const suppressed = notificationPopupEngine.shouldSuppressByCooldown(
      `ops-radar-batch-${scope}`,
      isCrit
    );
    if (!suppressed) {
      notificationPopupEngine.playSoundProfile(evaluation.highestAcousticProfile, false);
    }
  }

  // Voice briefing or critical spoken alert when configured
  if (prefs.voicePersona !== 'chimes_only') {
    if (options?.speakBriefing) {
      void speakDynamicSpeech(evaluation.voiceBriefingAr, prefs.voicePersona);
    } else if (
      prefs.voiceTriggerMode === 'briefing_and_critical' &&
      evaluation.counters.criticalAlertsTotal > 0 &&
      options?.playChime
    ) {
      const topCrit = evaluation.alerts.find((a) => a.severity === 'critical');
      if (topCrit) {
        void speakDynamicSpeech(`تنبيه تشغيلي حرج: ${topCrit.titleAr}`, prefs.voicePersona);
      }
    }
  }

  return evaluation;
}

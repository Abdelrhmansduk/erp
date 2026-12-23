/**
 * Fleet Maintenance, 4-Tier Vehicle Classification, Waaie Smart Chip,
 * Worker Movement Schedules, Dual Shelter/Driver Alerts, Ansam Al-Raheel
 * Intercity Collective Transport, and Amyal Travel Tickets Engine.
 */

import { realErpDataStore } from './realErpDataStore';
import { KAS_ALLOWED_EMPLOYEES } from '../config/kasAllowedEmails';

// ============================================================================
// 1. RECRUITMENT OFFICES & DRIVERS DIRECTORY
// ============================================================================

export type RecruitmentOfficeCode = 'SAF' | 'DAR' | 'TOP' | 'YAQ' | 'OTHER';

export interface RecruitmentOfficeOption {
  code: RecruitmentOfficeCode;
  nameAr: string;
  shortAr: string;
}

export const RECRUITMENT_OFFICE_OPTIONS: RecruitmentOfficeOption[] = [
  { code: 'SAF', nameAr: 'مكتب السفير / الصفا الماسي للاستقدام', shortAr: 'السفير / الصفا الماسي' },
  { code: 'DAR', nameAr: 'شركة دار الرواد للاستقدام والتشغيل', shortAr: 'دار الرواد' },
  { code: 'TOP', nameAr: 'شركة توباز الدولية للاستقدام', shortAr: 'توباز' },
  { code: 'YAQ', nameAr: 'شركة ياقوت نجد للتشغيل والتأجير', shortAr: 'ياقوت نجد' },
  { code: 'OTHER', nameAr: 'مكتب استقدام شريك / خارجي', shortAr: 'مكتب آخر' },
];

export interface FleetDriverOption {
  email: string;
  nameAr: string;
  branch: string;
  defaultPhone: string;
}

export function getOfficialDriversDirectory(): FleetDriverOption[] {
  const drivers = KAS_ALLOWED_EMPLOYEES.filter((e) => e.suffixCode === 'driver');
  const phoneMap: Record<string, string> = {
    'j.encajas.driver@kas.sa': '0540010063',
    'm.rahman.driver@kas.sa': '0540010064',
    'a.hindi.driver@kas.sa': '0540010065',
    'm.soliman.driver@kas.sa': '0540010066',
  };
  return drivers.map((d) => ({
    email: d.email,
    nameAr: d.nameAr,
    branch: d.branch,
    defaultPhone: phoneMap[d.email.toLowerCase()] || '0540000000',
  }));
}

export function resolveRecruitmentOfficeLabel(
  code: RecruitmentOfficeCode,
  customName?: string
): string {
  if (code === 'OTHER' && customName && customName.trim()) {
    return customName.trim();
  }
  const found = RECRUITMENT_OFFICE_OPTIONS.find((o) => o.code === code);
  return (customName && customName.trim()) || found?.shortAr || 'السفير / الصفا الماسي';
}

// ============================================================================
// 2. MOVEMENT SCHEDULES & DUAL ALERTS (السائق + سكن الإيواء)
// ============================================================================

export type WorkerMovementType =
  | 'وصول مطار -> سكن الإيواء'
  | 'خروج من السكن -> تسليم عميل'
  | 'خروج من السكن -> النقل الجماعي (مكتب أنسام الرحيل)'
  | 'خروج من السكن -> المطار (تذاكر أميال / ترحيل)'
  | 'استلام عاملة من عميل -> سكن الإيواء';

export type ShelterPrepStatus =
  | 'بانتظار الإشعار'
  | 'تم إبلاغ السكن - قيد التجهيز'
  | 'العاملة جاهزة للخروج'
  | 'تم التسليم للسائق';

export type MovementScheduleStatus =
  | 'مجدول'
  | 'تم إرسال تنبيه السكن والسائق'
  | 'السائق استلم العاملة'
  | 'تم التسليم وإغلاق المهمة'
  | 'ملغي';

export interface WorkerMovementScheduleRecord {
  id: string;
  company_id: string;
  schedule_code: string;
  movement_type: WorkerMovementType;
  recruitment_office_code: RecruitmentOfficeCode;
  recruitment_office_name: string;
  worker_name: string;
  nationality: string;
  passport_number: string;
  room_or_file_no: string;
  flight_or_ticket_no: string;
  scheduled_date: string;
  scheduled_time: string;
  origin_location: string;
  destination_location: string;
  client_or_recipient_name: string;
  client_or_recipient_phone: string;
  driver_email: string;
  driver_name: string;
  driver_phone: string;
  vehicle_plate: string;
  shelter_supervisor_name: string;
  shelter_supervisor_phone: string;
  shelter_prep_status: ShelterPrepStatus;
  shelter_alert_sent: boolean;
  shelter_alert_sent_at: string;
  driver_alert_sent: boolean;
  driver_alert_sent_at: string;
  shelter_whatsapp_text: string;
  driver_whatsapp_text: string;
  status: MovementScheduleStatus;
  notes: string;
  created_at: string;
  updated_at?: string;
}

export interface DualAlertPayload {
  shelterMessageAr: string;
  driverMessageAr: string;
  shelterWhatsAppUrl: string;
  driverWhatsAppUrl: string;
  sentAtIso: string;
}

export function normalizeSaudiPhoneForWhatsApp(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '966547284374';
  if (digits.startsWith('966')) return digits;
  if (digits.startsWith('05')) return `966${digits.slice(1)}`;
  if (digits.startsWith('5') && digits.length === 9) return `966${digits}`;
  return digits;
}

export function buildDualExitAlertMessages(
  record: Pick<
    WorkerMovementScheduleRecord,
    | 'schedule_code'
    | 'movement_type'
    | 'worker_name'
    | 'nationality'
    | 'passport_number'
    | 'room_or_file_no'
    | 'recruitment_office_code'
    | 'recruitment_office_name'
    | 'scheduled_date'
    | 'scheduled_time'
    | 'origin_location'
    | 'destination_location'
    | 'client_or_recipient_name'
    | 'client_or_recipient_phone'
    | 'driver_name'
    | 'driver_phone'
    | 'vehicle_plate'
    | 'shelter_supervisor_phone'
  >
): DualAlertPayload {
  const officeLabel = resolveRecruitmentOfficeLabel(
    record.recruitment_office_code,
    record.recruitment_office_name
  );
  const sentAtIso = new Date().toISOString();

  const shelterMessageAr = [
    `[إشعار قسم الحركة - تجهيز عاملة للخروج]`,
    `رقم المهمة: ${record.schedule_code}`,
    `نوع الحركة: ${record.movement_type}`,
    `اسم العاملة: ${record.worker_name} (${record.nationality || 'غير محدد'})`,
    `رقم الجواز: ${record.passport_number || '—'} | الغرفة/الملف: ${record.room_or_file_no || '—'}`,
    `مكتب الاستقدام: ${officeLabel}`,
    `موعد الخروج المحدد: ${record.scheduled_date} الساعة ${record.scheduled_time}`,
    `السائق المكلف بالاستلام: ${record.driver_name || 'غير محدد'} (${record.vehicle_plate || 'بدون لوحة'}) - جوال: ${record.driver_phone || '—'}`,
    `الوجهة: ${record.destination_location || '—'}`,
    `يرجى تجهيز العاملة وحقائبها وجوازها ومحضر الخروج قبل الموعد بوقت كاف.`,
  ].join('\n');

  const driverMessageAr = [
    `[أمر حركة للسائق - موعد خروج واستلام عاملة]`,
    `رقم المهمة: ${record.schedule_code}`,
    `نوع الحركة: ${record.movement_type}`,
    `موعد التواجد والخروج: ${record.scheduled_date} الساعة ${record.scheduled_time}`,
    `نقطة الاستلام: ${record.origin_location || 'سكن الإيواء'}`,
    `اسم العاملة: ${record.worker_name} (${record.nationality || 'غير محدد'}) - جواز: ${record.passport_number || '—'}`,
    `مكتب الاستقدام: ${officeLabel}`,
    `الوجهة النهائية: ${record.destination_location || '—'}`,
    `المستلم: ${record.client_or_recipient_name || '—'} | جوال التواصل: ${record.client_or_recipient_phone || '—'}`,
    `السيارة المخصصة: ${record.vehicle_plate || '—'}`,
    `يرجى الالتزام بالموعد وتأكيد استلام وتسليم العاملة في النظام.`,
  ].join('\n');

  const shelterPhoneIntl = normalizeSaudiPhoneForWhatsApp(record.shelter_supervisor_phone);
  const driverPhoneIntl = normalizeSaudiPhoneForWhatsApp(record.driver_phone);

  return {
    shelterMessageAr,
    driverMessageAr,
    shelterWhatsAppUrl: `https://wa.me/${shelterPhoneIntl}?text=${encodeURIComponent(shelterMessageAr)}`,
    driverWhatsAppUrl: `https://wa.me/${driverPhoneIntl}?text=${encodeURIComponent(driverMessageAr)}`,
    sentAtIso,
  };
}

// ============================================================================
// 3. ANSAM AL-RAHEEL INTERCITY COLLECTIVE TRANSPORT (النقل الجماعي - أنسام الرحيل)
// ============================================================================

export type AnsamTransportStatus =
  | 'استلمها مكتب أنسام الرحيل (بالطريق)'
  | 'سلمها مكتب أنسام الرحيل للعميل'
  | 'مرتجع للسكن'
  | 'ملغي';

export interface AnsamIntercityTransportRecord {
  id: string;
  company_id: string;
  receipt_no: string;
  worker_name: string;
  nationality: string;
  passport_number: string;
  recruitment_office_code: RecruitmentOfficeCode;
  recruitment_office_name: string;
  handed_to_ansam_date: string;
  handed_to_ansam_time: string;
  delivering_driver_name: string;
  departure_city: string;
  destination_city: string;
  client_name: string;
  client_phone: string;
  ticket_cost_sar: number;
  ansam_status: AnsamTransportStatus;
  delivered_to_client_at: string;
  linked_schedule_id: string;
  notes: string;
  created_at: string;
  updated_at?: string;
}

export interface AnsamOfficeBreakdownRow {
  officeKey: string;
  officeCode: RecruitmentOfficeCode;
  officeNameAr: string;
  totalReceivedByAnsam: number;
  totalDeliveredByAnsam: number;
  inTransitCount: number;
  returnedOrCancelledCount: number;
  totalTicketCostSar: number;
}

export interface AnsamOfficeAnalyticsSummary {
  totalReceivedByAnsam: number;
  totalDeliveredByAnsam: number;
  inTransitWithAnsam: number;
  returnedOrCancelled: number;
  totalTicketCostSar: number;
  byRecruitmentOffice: AnsamOfficeBreakdownRow[];
}

export function computeAnsamOfficeAnalytics(
  records: AnsamIntercityTransportRecord[]
): AnsamOfficeAnalyticsSummary {
  const map = new Map<string, AnsamOfficeBreakdownRow>();

  // Initialize standard group recruitment offices so counters always show clearly even when 0
  for (const opt of RECRUITMENT_OFFICE_OPTIONS.filter((o) => o.code !== 'OTHER')) {
    map.set(opt.code, {
      officeKey: opt.code,
      officeCode: opt.code,
      officeNameAr: opt.shortAr,
      totalReceivedByAnsam: 0,
      totalDeliveredByAnsam: 0,
      inTransitCount: 0,
      returnedOrCancelledCount: 0,
      totalTicketCostSar: 0,
    });
  }

  let totalReceivedByAnsam = 0;
  let totalDeliveredByAnsam = 0;
  let inTransitWithAnsam = 0;
  let returnedOrCancelled = 0;
  let totalTicketCostSar = 0;

  for (const r of records) {
    const label = resolveRecruitmentOfficeLabel(r.recruitment_office_code, r.recruitment_office_name);
    const key = r.recruitment_office_code === 'OTHER' ? `OTHER:${label}` : r.recruitment_office_code;

    if (!map.has(key)) {
      map.set(key, {
        officeKey: key,
        officeCode: r.recruitment_office_code,
        officeNameAr: label,
        totalReceivedByAnsam: 0,
        totalDeliveredByAnsam: 0,
        inTransitCount: 0,
        returnedOrCancelledCount: 0,
        totalTicketCostSar: 0,
      });
    }

    const bucket = map.get(key)!;
    const cost = Number(r.ticket_cost_sar) || 0;

    if (r.ansam_status === 'ملغي') {
      returnedOrCancelled += 1;
      bucket.returnedOrCancelledCount += 1;
      continue;
    }

    // Any non-cancelled record was received by Ansam Al-Raheel office
    totalReceivedByAnsam += 1;
    bucket.totalReceivedByAnsam += 1;
    totalTicketCostSar = Number((totalTicketCostSar + cost).toFixed(2));
    bucket.totalTicketCostSar = Number((bucket.totalTicketCostSar + cost).toFixed(2));

    if (r.ansam_status === 'سلمها مكتب أنسام الرحيل للعميل') {
      totalDeliveredByAnsam += 1;
      bucket.totalDeliveredByAnsam += 1;
    } else if (r.ansam_status === 'مرتجع للسكن') {
      returnedOrCancelled += 1;
      bucket.returnedOrCancelledCount += 1;
    } else {
      inTransitWithAnsam += 1;
      bucket.inTransitCount += 1;
    }
  }

  return {
    totalReceivedByAnsam,
    totalDeliveredByAnsam,
    inTransitWithAnsam,
    returnedOrCancelled,
    totalTicketCostSar,
    byRecruitmentOffice: Array.from(map.values()),
  };
}

// ============================================================================
// 4. AMYAL TRAVEL TICKETS (تذاكر السفر تبع أميال)
// ============================================================================

export type AmyalTicketScope = 'قدوم دولي' | 'طيران داخلي' | 'خروج نهائي / ترحيل';
export type AmyalTicketStatus =
  | 'صادرة ومؤكدة'
  | 'مستخدمة (تم السفر)'
  | 'مؤجلة'
  | 'ملغاة / مستردة';

export interface AmyalTravelTicketRecord {
  id: string;
  company_id: string;
  ticket_ref: string;
  pnr_code: string;
  ticket_number: string;
  ticket_scope: AmyalTicketScope;
  worker_name: string;
  nationality: string;
  passport_number: string;
  recruitment_office_code: RecruitmentOfficeCode;
  recruitment_office_name: string;
  airline: string;
  from_city: string;
  to_city: string;
  flight_date: string;
  flight_time: string;
  ticket_cost_sar: number;
  status: AmyalTicketStatus;
  linked_schedule_id: string;
  notes: string;
  created_at: string;
  updated_at?: string;
}

// ============================================================================
// 5. VEHICLE INVENTORY, 4-TIER CLASSIFICATION, COMPLIANCE & WAAIE CHIP
// ============================================================================

export type VehicleOwnershipCategory = 'COMPANY' | 'BANK';
export type VehicleMaintenanceScope = 'PETROMIN' | 'OUTSIDE_PETROMIN';
export type FleetFourClassificationFilter =
  | 'ALL'
  | 'COMPANY_OWNED'
  | 'BANK_FINANCED'
  | 'PETROMIN_SCOPE'
  | 'OUTSIDE_PETROMIN';

export type WaaieChipStatus =
  | 'نشطة'
  | 'موقوفة'
  | 'تحتاج إصدار'
  | 'تالفة تحتاج استبدال';

export interface FleetVehicleRecord {
  id: string;
  company_id: string;
  vehicle_code: string;
  plate_number: string;
  vin_number: string;
  make_model: string;
  model_year: number;
  vehicle_type: 'سيدان' | 'فان عائلي / نقل عاملات' | 'حافلة / باص نقل' | 'بيك أب / شحن' | 'دفع رباعي';
  ownership_category: VehicleOwnershipCategory;
  maintenance_scope: VehicleMaintenanceScope;
  bank_name: string;
  bank_contract_no: string;
  petromin_contract_no: string;
  insurance_company: string;
  insurance_policy_no: string;
  insurance_type: 'شامل' | 'ضد الغير';
  insurance_expiry: string;
  mvpi_certificate_no: string;
  mvpi_last_date: string;
  mvpi_expiry: string;
  license_serial_no: string;
  registration_type: 'نقل خاص' | 'خصوصي' | 'حافلة خاصة';
  license_expiry: string;
  waaie_chip_number: string;
  waaie_chip_status: WaaieChipStatus;
  waaie_fuel_type: 'بنزين 91' | 'بنزين 95' | 'ديزل';
  waaie_monthly_limit_sar: number;
  waaie_consumed_month_sar: number;
  current_odometer_km: number;
  next_service_km: number;
  assigned_driver_email: string;
  assigned_driver_name: string;
  assigned_driver_phone: string;
  status: 'نشطة بالخدمة' | 'في الصيانة' | 'متوقفة احتياطي' | 'خارج الخدمة';
  notes: string;
  created_at: string;
  updated_at?: string;
}

export type FleetMaintenanceChannel = 'مركز بترومين المعتمد' | 'ورشة خارج نطاق بترومين';

export interface FleetMaintenanceRecord {
  id: string;
  company_id: string;
  order_no: string;
  vehicle_id: string;
  plate_number: string;
  make_model: string;
  maintenance_channel: FleetMaintenanceChannel;
  service_type:
    | 'غيار زيت وفلاتر دورية'
    | 'فرامل وإطارات'
    | 'إصلاح ميكانيكي / كهربائي'
    | 'تجهيز فحص دوري'
    | 'سمكرة ودهان';
  workshop_or_branch_name: string;
  work_order_or_invoice_no: string;
  odometer_km: number;
  next_due_km: number;
  cost_before_vat: number;
  vat_amount: number;
  total_cost_sar: number;
  driver_name: string;
  service_date: string;
  status: 'قيد التنفيذ بالورشة' | 'مكتمل' | 'بانتظار اعتماد الفاتورة';
  notes: string;
  created_at: string;
  updated_at?: string;
}

export type DocumentComplianceUrgency = 'VALID' | 'RENEW_30_DAYS' | 'URGENT_15_DAYS' | 'EXPIRED' | 'MISSING';

export interface DocumentExpiryEvaluation {
  urgency: DocumentComplianceUrgency;
  daysRemaining: number | null;
  labelAr: string;
  needsRenewal: boolean;
}

export function evaluateDocumentExpiry(
  expiryDateIso: string,
  referenceDate: Date = new Date()
): DocumentExpiryEvaluation {
  if (!expiryDateIso || !expiryDateIso.trim() || expiryDateIso === '—') {
    return {
      urgency: 'MISSING',
      daysRemaining: null,
      labelAr: 'غير مسجل - يحتاج إدخال وتجديد',
      needsRenewal: true,
    };
  }
  const cleanIso = expiryDateIso.trim().slice(0, 10);
  const target = new Date(`${cleanIso}T00:00:00`);
  if (Number.isNaN(target.getTime())) {
    return {
      urgency: 'MISSING',
      daysRemaining: null,
      labelAr: 'تاريخ غير صالح',
      needsRenewal: true,
    };
  }
  const refMidnight = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const diffDays = Math.round((target.getTime() - refMidnight.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      urgency: 'EXPIRED',
      daysRemaining: diffDays,
      labelAr: `منتهي منذ ${Math.abs(diffDays)} يوم - تجديد فوري`,
      needsRenewal: true,
    };
  }
  if (diffDays <= 15) {
    return {
      urgency: 'URGENT_15_DAYS',
      daysRemaining: diffDays,
      labelAr: `عاجل - يتبقى ${diffDays} يوم`,
      needsRenewal: true,
    };
  }
  if (diffDays <= 30) {
    return {
      urgency: 'RENEW_30_DAYS',
      daysRemaining: diffDays,
      labelAr: `يحتاج تجديد - يتبقى ${diffDays} يوماً`,
      needsRenewal: true,
    };
  }
  return {
    urgency: 'VALID',
    daysRemaining: diffDays,
    labelAr: `ساري (${diffDays} يوماً)`,
    needsRenewal: false,
  };
}

export interface FleetFourTierSummary {
  totalVehicles: number;
  companyOwnedCount: number;
  bankFinancedCount: number;
  petrominScopeCount: number;
  outsidePetrominCount: number;
  insuranceNeedsRenewalCount: number;
  mvpiNeedsRenewalCount: number;
  licenseNeedsRenewalCount: number;
  waaieIssueCount: number;
  serviceDueByOdometerCount: number;
}

export function computeFleetFourTierSummary(
  vehicles: FleetVehicleRecord[],
  referenceDate: Date = new Date()
): FleetFourTierSummary {
  let companyOwnedCount = 0;
  let bankFinancedCount = 0;
  let petrominScopeCount = 0;
  let outsidePetrominCount = 0;
  let insuranceNeedsRenewalCount = 0;
  let mvpiNeedsRenewalCount = 0;
  let licenseNeedsRenewalCount = 0;
  let waaieIssueCount = 0;
  let serviceDueByOdometerCount = 0;

  for (const v of vehicles) {
    if (v.ownership_category === 'BANK') bankFinancedCount += 1;
    else companyOwnedCount += 1;

    if (v.maintenance_scope === 'OUTSIDE_PETROMIN') outsidePetrominCount += 1;
    else petrominScopeCount += 1;

    if (evaluateDocumentExpiry(v.insurance_expiry, referenceDate).needsRenewal) {
      insuranceNeedsRenewalCount += 1;
    }
    if (evaluateDocumentExpiry(v.mvpi_expiry, referenceDate).needsRenewal) {
      mvpiNeedsRenewalCount += 1;
    }
    if (evaluateDocumentExpiry(v.license_expiry, referenceDate).needsRenewal) {
      licenseNeedsRenewalCount += 1;
    }
    if (!v.waaie_chip_number || v.waaie_chip_status !== 'نشطة') {
      waaieIssueCount += 1;
    }
    if (
      v.next_service_km > 0 &&
      v.current_odometer_km >= v.next_service_km - 1000
    ) {
      serviceDueByOdometerCount += 1;
    }
  }

  return {
    totalVehicles: vehicles.length,
    companyOwnedCount,
    bankFinancedCount,
    petrominScopeCount,
    outsidePetrominCount,
    insuranceNeedsRenewalCount,
    mvpiNeedsRenewalCount,
    licenseNeedsRenewalCount,
    waaieIssueCount,
    serviceDueByOdometerCount,
  };
}

export function filterVehiclesByFourClassification(
  vehicles: FleetVehicleRecord[],
  bucket: FleetFourClassificationFilter
): FleetVehicleRecord[] {
  switch (bucket) {
    case 'COMPANY_OWNED':
      return vehicles.filter((v) => v.ownership_category === 'COMPANY');
    case 'BANK_FINANCED':
      return vehicles.filter((v) => v.ownership_category === 'BANK');
    case 'PETROMIN_SCOPE':
      return vehicles.filter((v) => v.maintenance_scope === 'PETROMIN');
    case 'OUTSIDE_PETROMIN':
      return vehicles.filter((v) => v.maintenance_scope === 'OUTSIDE_PETROMIN');
    default:
      return vehicles;
  }
}

export function formatVehicleOwnershipLabelAr(cat: VehicleOwnershipCategory): string {
  return cat === 'BANK' ? 'تابعة للبنك' : 'تابعة للشركة';
}

export function formatVehicleMaintenanceScopeLabelAr(scope: VehicleMaintenanceScope): string {
  return scope === 'OUTSIDE_PETROMIN' ? 'خارج نطاق بترومين' : 'تابعة لشركة بترومين';
}

// ============================================================================
// 5B. OFFICIAL GROUP ARRIVAL SCHEDULE MATRIX (جدول مواعيد الوصول الموحد)
//     Columns: التاريخ | الساعة | المطار | رقم الرحلة | الجنسية | السفير | توباز | ياقوت | الرواد | الإجمالي | المندوب
// ============================================================================

export type ArrivalReceptionStatus =
  | 'مجدولة'
  | 'تم إبلاغ المندوب والسكن'
  | 'تم الاستلام من المطار'
  | 'وصلن لسكن الإيواء';

export interface ArrivalFlightMatrixRow {
  id: string;
  company_id: string;
  arrival_date: string; // YYYY-MM-DD
  day_label: string; // Tue, Wed, Thu...
  arrival_time: string; // HH:mm
  airport: string; // الرياض | جدة | الدمام
  flight_number: string; // SV 861, XY 686...
  nationality: string; // الفلبين | اثيوبيا | الهند...
  safir_count: number; // السفير
  topaz_count: number; // توباز
  yaqoot_count: number; // ياقوت
  rowad_count: number; // الرواد
  total_count: number; // الإجمالي = السفير + توباز + ياقوت + الرواد
  delegate_name: string; // المندوب (Mansour | محمود سليمان | ...)
  delegate_email: string;
  delegate_phone: string;
  alert_sent: boolean;
  alert_sent_at: string;
  reception_status: ArrivalReceptionStatus;
  notes: string;
  created_at: string;
  updated_at?: string;
}

export interface ArrivalMatrixTotals {
  flightsCount: number;
  safirTotal: number;
  topazTotal: number;
  yaqootTotal: number;
  rowadTotal: number;
  grandTotal: number;
  unassignedDelegateCount: number;
}

const WEEKDAY_SHORT_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function resolveWeekdayShortEn(isoDate: string): string {
  const clean = String(isoDate || '').trim().slice(0, 10);
  const dt = new Date(`${clean}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  return WEEKDAY_SHORT_EN[dt.getUTCDay()] || '';
}

export function formatArrivalDateWithDay(isoDate: string, fallbackDay?: string): string {
  const clean = String(isoDate || '').trim().slice(0, 10);
  const day = fallbackDay || resolveWeekdayShortEn(clean);
  return day ? `${clean} ${day}` : clean;
}

export function computeArrivalMatrixTotals(rows: ArrivalFlightMatrixRow[]): ArrivalMatrixTotals {
  let safirTotal = 0;
  let topazTotal = 0;
  let yaqootTotal = 0;
  let rowadTotal = 0;
  let unassignedDelegateCount = 0;

  for (const r of rows) {
    const s = Math.max(0, Number(r.safir_count) || 0);
    const t = Math.max(0, Number(r.topaz_count) || 0);
    const y = Math.max(0, Number(r.yaqoot_count) || 0);
    const d = Math.max(0, Number(r.rowad_count) || 0);
    safirTotal += s;
    topazTotal += t;
    yaqootTotal += y;
    rowadTotal += d;
    if (!String(r.delegate_name || '').trim()) {
      unassignedDelegateCount += 1;
    }
  }

  return {
    flightsCount: rows.length,
    safirTotal,
    topazTotal,
    yaqootTotal,
    rowadTotal,
    grandTotal: safirTotal + topazTotal + yaqootTotal + rowadTotal,
    unassignedDelegateCount,
  };
}

export function buildArrivalFlightDualAlerts(
  row: ArrivalFlightMatrixRow,
  shelterPhone = '0547284374'
): DualAlertPayload {
  const sentAtIso = new Date().toISOString();
  const officeBreakdownParts: string[] = [];
  if (row.safir_count > 0) officeBreakdownParts.push(`السفير: ${row.safir_count}`);
  if (row.topaz_count > 0) officeBreakdownParts.push(`توباز: ${row.topaz_count}`);
  if (row.yaqoot_count > 0) officeBreakdownParts.push(`ياقوت: ${row.yaqoot_count}`);
  if (row.rowad_count > 0) officeBreakdownParts.push(`الرواد: ${row.rowad_count}`);
  const breakdownLabel = officeBreakdownParts.join(' | ') || 'بدون تفصيل';
  const total =
    (Number(row.safir_count) || 0) +
    (Number(row.topaz_count) || 0) +
    (Number(row.yaqoot_count) || 0) +
    (Number(row.rowad_count) || 0);

  const shelterMessageAr = [
    `[إشعار وصول رحلة - تجهيز استقبال سكن الإيواء]`,
    `التاريخ: ${formatArrivalDateWithDay(row.arrival_date, row.day_label)} | الساعة: ${row.arrival_time}`,
    `المطار: ${row.airport} | رقم الرحلة: ${row.flight_number}`,
    `الجنسية: ${row.nationality}`,
    `إجمالي العاملات: ${total} (${breakdownLabel})`,
    `المندوب المستلم: ${row.delegate_name || 'قيد التعيين'}`,
    `يرجى تجهيز الغرف والتسكين وإجراءات الاستلام في سكن الإيواء.`,
  ].join('\n');

  const driverMessageAr = [
    `[مهمة استقبال مطار للمندوب / السائق]`,
    `المندوب المكلف: ${row.delegate_name || 'قيد التعيين'}`,
    `موعد الهبوط: ${formatArrivalDateWithDay(row.arrival_date, row.day_label)} الساعة ${row.arrival_time}`,
    `المطار: مطار ${row.airport} | رقم الرحلة: ${row.flight_number}`,
    `الجنسية: ${row.nationality}`,
    `العدد المطلوب استلامه: ${total} عاملات (${breakdownLabel})`,
    `يرجى التواجد بالمطار قبل موعد الوصول وتأكيد استلام العاملات وتسليمهن لسكن الإيواء.`,
  ].join('\n');

  const shelterIntl = normalizeSaudiPhoneForWhatsApp(shelterPhone);
  const driverIntl = normalizeSaudiPhoneForWhatsApp(row.delegate_phone || '0540010064');

  return {
    shelterMessageAr,
    driverMessageAr,
    shelterWhatsAppUrl: `https://wa.me/${shelterIntl}?text=${encodeURIComponent(shelterMessageAr)}`,
    driverWhatsAppUrl: `https://wa.me/${driverIntl}?text=${encodeURIComponent(driverMessageAr)}`,
    sentAtIso,
  };
}

function makeSeedRow(
  idx: number,
  arrival_date: string,
  day_label: string,
  arrival_time: string,
  airport: string,
  flight_number: string,
  nationality: string,
  safir_count: number,
  topaz_count: number,
  yaqoot_count: number,
  rowad_count: number,
  delegate_name: string
): ArrivalFlightMatrixRow {
  const isMansour = delegate_name.toLowerCase().includes('mansour') || delegate_name.includes('منصور');
  const isMahmoud = delegate_name.includes('محمود');
  return {
    id: `arr-seed-${String(idx).padStart(2, '0')}`,
    company_id: 'DAR',
    arrival_date,
    day_label,
    arrival_time,
    airport,
    flight_number,
    nationality,
    safir_count,
    topaz_count,
    yaqoot_count,
    rowad_count,
    total_count: safir_count + topaz_count + yaqoot_count + rowad_count,
    delegate_name,
    delegate_email: isMansour
      ? 'm.rahman.driver@kas.sa'
      : isMahmoud
      ? 'm.soliman.driver@kas.sa'
      : '',
    delegate_phone: isMansour ? '0540010064' : isMahmoud ? '0540010066' : '',
    alert_sent: false,
    alert_sent_at: '',
    reception_status: 'مجدولة',
    notes: '',
    created_at: '2026-12-22T12:00:00.000Z',
  };
}

/**
 * Official Verified Arrival Schedule Seed (20 Flights | السفير: 54 | توباز: 26 | ياقوت: 28 | الرواد: 2 | الإجمالي: 110)
 */
export const INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED: ArrivalFlightMatrixRow[] = [
  makeSeedRow(1, '2026-12-22', 'Tue', '21:15', 'الرياض', 'SV 861', 'الفلبين', 0, 0, 2, 2, 'Mansour'),
  makeSeedRow(2, '2026-12-23', 'Wed', '21:35', 'الرياض', 'RX874', 'الرياض', 7, 0, 0, 0, ''),
  makeSeedRow(3, '2026-12-24', 'Thu', '07:55', 'جدة', 'XY 686', 'اثيوبيا', 0, 1, 0, 0, 'محمود سليمان'),
  makeSeedRow(4, '2026-12-25', 'Fri', '06:30', 'الدمام', 'XY 838', 'اثيوبيا', 12, 0, 0, 0, 'محمود سليمان'),
  makeSeedRow(5, '2026-12-25', 'Fri', '07:55', 'جدة', 'XY 686', 'اثيوبيا', 0, 4, 1, 0, 'محمود سليمان'),
  makeSeedRow(6, '2026-12-27', 'Sun', '06:30', 'الدمام', 'XY 838', 'اثيوبيا', 2, 0, 0, 0, 'محمود سليمان'),
  makeSeedRow(7, '2026-12-27', 'Sun', '14:00', 'جدة', 'XY678', 'اثيوبيا', 0, 0, 3, 0, 'Mansour'),
  makeSeedRow(8, '2026-12-28', 'Mon', '07:55', 'جدة', 'XY 686', 'اثيوبيا', 0, 1, 0, 0, 'محمود سليمان'),
  makeSeedRow(9, '2026-12-31', 'Thu', '07:55', 'جدة', 'XY 686', 'اثيوبيا', 0, 2, 1, 0, 'محمود سليمان'),
  makeSeedRow(10, '2026-12-31', 'Thu', '08:00', 'الرياض', 'XY 348', 'اثيوبيا', 18, 0, 1, 0, 'محمود سليمان'),
  makeSeedRow(11, '2027-01-01', 'Fri', '06:30', 'الدمام', 'XY 838', 'اثيوبيا', 6, 0, 0, 0, 'محمود سليمان'),
  makeSeedRow(12, '2027-01-04', 'Mon', '07:55', 'جدة', 'XY 686', 'اثيوبيا', 0, 3, 2, 0, 'محمود سليمان'),
  makeSeedRow(13, '2027-01-04', 'Mon', '08:00', 'الرياض', 'XY 348', 'اثيوبيا', 5, 0, 0, 0, 'محمود سليمان'),
  makeSeedRow(14, '2027-01-05', 'Tue', '07:55', 'جدة', 'XY 686', 'اثيوبيا', 0, 4, 0, 0, 'محمود سليمان'),
  makeSeedRow(15, '2027-01-06', 'Wed', '07:55', 'جدة', 'XY 686', 'اثيوبيا', 0, 3, 11, 0, 'محمود سليمان'),
  makeSeedRow(16, '2027-01-06', 'Wed', '08:00', 'الرياض', 'XY 348', 'اثيوبيا', 4, 0, 0, 0, 'محمود سليمان'),
  makeSeedRow(17, '2027-01-07', 'Thu', '07:55', 'جدة', 'XY 686', 'اثيوبيا', 0, 0, 4, 0, 'محمود سليمان'),
  makeSeedRow(18, '2027-01-08', 'Fri', '07:55', 'جدة', 'XY 686', 'اثيوبيا', 0, 2, 0, 0, 'محمود سليمان'),
  makeSeedRow(19, '2027-01-10', 'Sun', '06:30', 'الدمام', 'XY 838', 'اثيوبيا', 0, 5, 3, 0, 'محمود سليمان'),
  makeSeedRow(20, '2027-01-18', 'Mon', '16:55', 'الرياض', 'KU775', 'الهند', 0, 1, 0, 0, 'Mansour'),
];

// ============================================================================
// 6. PERSISTENT DATA ACCESS LAYER (realErpDataStore + Notification Log)
// ============================================================================

const EMPTY_VEHICLES: FleetVehicleRecord[] = [];
const EMPTY_MAINTENANCE: FleetMaintenanceRecord[] = [];
const EMPTY_SCHEDULES: WorkerMovementScheduleRecord[] = [];
const EMPTY_ANSAM: AnsamIntercityTransportRecord[] = [];
const EMPTY_AMYAL: AmyalTravelTicketRecord[] = [];

function filterByOptionalScope<T extends { company_id?: string }>(
  list: T[],
  companyScope?: string
): T[] {
  if (!companyScope || companyScope.toLowerCase() === 'all') return list;
  const target = companyScope.toUpperCase();
  return list.filter(
    (item) => !item.company_id || item.company_id.toUpperCase() === target || item.company_id.toUpperCase() === 'ALL'
  );
}

export const fleetAndMovementService = {
  async listVehicles(companyScope?: string): Promise<FleetVehicleRecord[]> {
    return realErpDataStore.getRecords<FleetVehicleRecord>(
      'fleet_vehicles_registry',
      EMPTY_VEHICLES,
      companyScope
    );
  },

  async saveVehicle(
    vehicle: Omit<FleetVehicleRecord, 'id' | 'created_at'> & { id?: string; created_at?: string },
    companyScope?: string
  ): Promise<FleetVehicleRecord[]> {
    const now = new Date().toISOString();
    if (vehicle.id) {
      const updated = await realErpDataStore.updateRecord<FleetVehicleRecord>(
        'fleet_vehicles_registry',
        vehicle.id,
        { ...vehicle, updated_at: now },
        EMPTY_VEHICLES
      );
      return filterByOptionalScope(updated, companyScope);
    }
    const created: FleetVehicleRecord = {
      ...vehicle,
      id: `veh-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      created_at: now,
      updated_at: now,
    };
    const added = await realErpDataStore.addRecord<FleetVehicleRecord>(
      'fleet_vehicles_registry',
      created,
      EMPTY_VEHICLES
    );
    return filterByOptionalScope(added, companyScope);
  },

  async deleteVehicle(id: string, companyScope?: string): Promise<FleetVehicleRecord[]> {
    const updated = await realErpDataStore.deleteRecord<FleetVehicleRecord>(
      'fleet_vehicles_registry',
      id,
      EMPTY_VEHICLES
    );
    return filterByOptionalScope(updated, companyScope);
  },

  async listMaintenanceLogs(companyScope?: string): Promise<FleetMaintenanceRecord[]> {
    return realErpDataStore.getRecords<FleetMaintenanceRecord>(
      'fleet_maintenance_logs',
      EMPTY_MAINTENANCE,
      companyScope
    );
  },

  async addMaintenanceLog(
    record: Omit<FleetMaintenanceRecord, 'id' | 'created_at'>,
    companyScope?: string
  ): Promise<FleetMaintenanceRecord[]> {
    const now = new Date().toISOString();
    const created: FleetMaintenanceRecord = {
      ...record,
      id: `mnt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      created_at: now,
      updated_at: now,
    };
    const updatedLogs = await realErpDataStore.addRecord<FleetMaintenanceRecord>(
      'fleet_maintenance_logs',
      created,
      EMPTY_MAINTENANCE
    );
    if (record.vehicle_id && (record.odometer_km > 0 || record.next_due_km > 0)) {
      const vehicles = await this.listVehicles(companyScope);
      const target = vehicles.find((v) => v.id === record.vehicle_id);
      if (target) {
        await realErpDataStore.updateRecord<FleetVehicleRecord>(
          'fleet_vehicles_registry',
          target.id,
          {
            current_odometer_km: Math.max(target.current_odometer_km, record.odometer_km),
            next_service_km: record.next_due_km > 0 ? record.next_due_km : target.next_service_km,
            updated_at: now,
          },
          EMPTY_VEHICLES
        );
      }
    }
    return filterByOptionalScope(updatedLogs, companyScope);
  },

  async deleteMaintenanceLog(id: string, companyScope?: string): Promise<FleetMaintenanceRecord[]> {
    const updated = await realErpDataStore.deleteRecord<FleetMaintenanceRecord>(
      'fleet_maintenance_logs',
      id,
      EMPTY_MAINTENANCE
    );
    return filterByOptionalScope(updated, companyScope);
  },

  async listSchedules(companyScope?: string): Promise<WorkerMovementScheduleRecord[]> {
    return realErpDataStore.getRecords<WorkerMovementScheduleRecord>(
      'movement_worker_schedules',
      EMPTY_SCHEDULES,
      companyScope
    );
  },

  async saveSchedule(
    schedule: Omit<WorkerMovementScheduleRecord, 'id' | 'created_at'> & { id?: string; created_at?: string },
    companyScope?: string
  ): Promise<WorkerMovementScheduleRecord[]> {
    const now = new Date().toISOString();
    const dual = buildDualExitAlertMessages(schedule);
    const enriched = {
      ...schedule,
      shelter_whatsapp_text: dual.shelterMessageAr,
      driver_whatsapp_text: dual.driverMessageAr,
      updated_at: now,
    };

    if (schedule.id) {
      const updated = await realErpDataStore.updateRecord<WorkerMovementScheduleRecord>(
        'movement_worker_schedules',
        schedule.id,
        enriched,
        EMPTY_SCHEDULES
      );
      return filterByOptionalScope(updated, companyScope);
    }

    const created: WorkerMovementScheduleRecord = {
      ...enriched,
      id: `mov-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      created_at: now,
    };
    const added = await realErpDataStore.addRecord<WorkerMovementScheduleRecord>(
      'movement_worker_schedules',
      created,
      EMPTY_SCHEDULES
    );
    return filterByOptionalScope(added, companyScope);
  },

  /**
   * Dispatches the dual simultaneous alert to BOTH Ewaa Shelter and the Assigned Driver,
   * updates the schedule status, and logs both messages into `sent_messages` for auditability.
   */
  async dispatchDualAlertsForSchedule(
    schedule: WorkerMovementScheduleRecord,
    companyScope?: string
  ): Promise<{
    updatedSchedules: WorkerMovementScheduleRecord[];
    dualPayload: DualAlertPayload;
  }> {
    const dualPayload = buildDualExitAlertMessages(schedule);
    const nowDisplay = new Date().toISOString().replace('T', ' ').slice(0, 16);

    const updatedSchedules = await realErpDataStore.updateRecord<WorkerMovementScheduleRecord>(
      'movement_worker_schedules',
      schedule.id,
      {
        shelter_alert_sent: true,
        shelter_alert_sent_at: nowDisplay,
        driver_alert_sent: true,
        driver_alert_sent_at: nowDisplay,
        shelter_prep_status:
          schedule.shelter_prep_status === 'بانتظار الإشعار'
            ? 'تم إبلاغ السكن - قيد التجهيز'
            : schedule.shelter_prep_status,
        status:
          schedule.status === 'مجدول'
            ? 'تم إرسال تنبيه السكن والسائق'
            : schedule.status,
        shelter_whatsapp_text: dualPayload.shelterMessageAr,
        driver_whatsapp_text: dualPayload.driverMessageAr,
        updated_at: dualPayload.sentAtIso,
      },
      EMPTY_SCHEDULES
    );

    // Record both messages in Sent Messages audit log
    try {
      await realErpDataStore.addRecord(
        'sent_messages',
        {
          id: `msg-shl-${Date.now()}`,
          company_id: schedule.company_id || 'DAR',
          recipient: `${schedule.shelter_supervisor_name || 'سكن الإيواء'} (${schedule.shelter_supervisor_phone || 'داخلي'})`,
          channel: 'واتساب + إشعار النظام (سكن الإيواء)',
          subject: `تجهيز عاملة للخروج - ${schedule.worker_name}`,
          content: dualPayload.shelterMessageAr,
          status: 'تم الإرسال',
          sent_at: nowDisplay,
          created_at: dualPayload.sentAtIso,
        },
        []
      );
      await realErpDataStore.addRecord(
        'sent_messages',
        {
          id: `msg-drv-${Date.now() + 1}`,
          company_id: schedule.company_id || 'DAR',
          recipient: `${schedule.driver_name || 'السائق'} (${schedule.driver_phone || 'داخلي'})`,
          channel: 'واتساب + بوابة السائق',
          subject: `أمر حركة وموعد خروج - ${schedule.worker_name}`,
          content: dualPayload.driverMessageAr,
          status: 'تم الإرسال',
          sent_at: nowDisplay,
          created_at: dualPayload.sentAtIso,
        },
        []
      );
    } catch {
      // Non-blocking audit log write
    }

    return {
      updatedSchedules: filterByOptionalScope(updatedSchedules, companyScope),
      dualPayload,
    };
  },

  async deleteSchedule(id: string, companyScope?: string): Promise<WorkerMovementScheduleRecord[]> {
    const updated = await realErpDataStore.deleteRecord<WorkerMovementScheduleRecord>(
      'movement_worker_schedules',
      id,
      EMPTY_SCHEDULES
    );
    return filterByOptionalScope(updated, companyScope);
  },

  async listAnsamRecords(companyScope?: string): Promise<AnsamIntercityTransportRecord[]> {
    return realErpDataStore.getRecords<AnsamIntercityTransportRecord>(
      'movement_ansam_intercity',
      EMPTY_ANSAM,
      companyScope
    );
  },

  async saveAnsamRecord(
    record: Omit<AnsamIntercityTransportRecord, 'id' | 'created_at'> & { id?: string; created_at?: string },
    companyScope?: string
  ): Promise<AnsamIntercityTransportRecord[]> {
    const now = new Date().toISOString();
    const officeName = resolveRecruitmentOfficeLabel(
      record.recruitment_office_code,
      record.recruitment_office_name
    );
    if (record.id) {
      const updated = await realErpDataStore.updateRecord<AnsamIntercityTransportRecord>(
        'movement_ansam_intercity',
        record.id,
        { ...record, recruitment_office_name: officeName, updated_at: now },
        EMPTY_ANSAM
      );
      return filterByOptionalScope(updated, companyScope);
    }
    const created: AnsamIntercityTransportRecord = {
      ...record,
      id: `ans-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      recruitment_office_name: officeName,
      created_at: now,
      updated_at: now,
    };
    const added = await realErpDataStore.addRecord<AnsamIntercityTransportRecord>(
      'movement_ansam_intercity',
      created,
      EMPTY_ANSAM
    );
    return filterByOptionalScope(added, companyScope);
  },

  async deleteAnsamRecord(id: string, companyScope?: string): Promise<AnsamIntercityTransportRecord[]> {
    const updated = await realErpDataStore.deleteRecord<AnsamIntercityTransportRecord>(
      'movement_ansam_intercity',
      id,
      EMPTY_ANSAM
    );
    return filterByOptionalScope(updated, companyScope);
  },

  async listAmyalTickets(companyScope?: string): Promise<AmyalTravelTicketRecord[]> {
    return realErpDataStore.getRecords<AmyalTravelTicketRecord>(
      'movement_amyal_tickets',
      EMPTY_AMYAL,
      companyScope
    );
  },

  async saveAmyalTicket(
    ticket: Omit<AmyalTravelTicketRecord, 'id' | 'created_at'> & { id?: string; created_at?: string },
    companyScope?: string
  ): Promise<AmyalTravelTicketRecord[]> {
    const now = new Date().toISOString();
    const officeName = resolveRecruitmentOfficeLabel(
      ticket.recruitment_office_code,
      ticket.recruitment_office_name
    );
    if (ticket.id) {
      const updated = await realErpDataStore.updateRecord<AmyalTravelTicketRecord>(
        'movement_amyal_tickets',
        ticket.id,
        { ...ticket, recruitment_office_name: officeName, updated_at: now },
        EMPTY_AMYAL
      );
      return filterByOptionalScope(updated, companyScope);
    }
    const created: AmyalTravelTicketRecord = {
      ...ticket,
      id: `amy-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      recruitment_office_name: officeName,
      created_at: now,
      updated_at: now,
    };
    const added = await realErpDataStore.addRecord<AmyalTravelTicketRecord>(
      'movement_amyal_tickets',
      created,
      EMPTY_AMYAL
    );
    return filterByOptionalScope(added, companyScope);
  },

  async deleteAmyalTicket(id: string, companyScope?: string): Promise<AmyalTravelTicketRecord[]> {
    const updated = await realErpDataStore.deleteRecord<AmyalTravelTicketRecord>(
      'movement_amyal_tickets',
      id,
      EMPTY_AMYAL
    );
    return filterByOptionalScope(updated, companyScope);
  },

  async listArrivalMatrix(): Promise<ArrivalFlightMatrixRow[]> {
    const rows = await realErpDataStore.getRecords<ArrivalFlightMatrixRow>(
      'movement_arrival_flights_matrix',
      INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED,
      'all'
    );
    return [...rows].sort((a, b) => {
      const cmp = String(a.arrival_date).localeCompare(String(b.arrival_date));
      if (cmp !== 0) return cmp;
      return String(a.arrival_time).localeCompare(String(b.arrival_time));
    });
  },

  async saveArrivalMatrixRow(
    row: Omit<ArrivalFlightMatrixRow, 'id' | 'created_at' | 'total_count' | 'day_label'> & {
      id?: string;
      created_at?: string;
      day_label?: string;
      total_count?: number;
    }
  ): Promise<ArrivalFlightMatrixRow[]> {
    const now = new Date().toISOString();
    const safir_count = Math.max(0, Number(row.safir_count) || 0);
    const topaz_count = Math.max(0, Number(row.topaz_count) || 0);
    const yaqoot_count = Math.max(0, Number(row.yaqoot_count) || 0);
    const rowad_count = Math.max(0, Number(row.rowad_count) || 0);
    const total_count = safir_count + topaz_count + yaqoot_count + rowad_count;
    const day_label = row.day_label || resolveWeekdayShortEn(row.arrival_date);

    const normalized = {
      ...row,
      company_id: row.company_id || 'DAR',
      safir_count,
      topaz_count,
      yaqoot_count,
      rowad_count,
      total_count,
      day_label,
      updated_at: now,
    };

    if (row.id) {
      const updated = await realErpDataStore.updateRecord<ArrivalFlightMatrixRow>(
        'movement_arrival_flights_matrix',
        row.id,
        normalized,
        INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED
      );
      return [...updated].sort((a, b) =>
        `${a.arrival_date} ${a.arrival_time}`.localeCompare(`${b.arrival_date} ${b.arrival_time}`)
      );
    }

    const created: ArrivalFlightMatrixRow = {
      ...normalized,
      id: `arr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      created_at: now,
    };
    const added = await realErpDataStore.addRecord<ArrivalFlightMatrixRow>(
      'movement_arrival_flights_matrix',
      created,
      INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED
    );
    return [...added].sort((a, b) =>
      `${a.arrival_date} ${a.arrival_time}`.localeCompare(`${b.arrival_date} ${b.arrival_time}`)
    );
  },

  async dispatchDualAlertsForArrivalFlight(
    row: ArrivalFlightMatrixRow,
    shelterPhone = '0547284374'
  ): Promise<{
    updatedRows: ArrivalFlightMatrixRow[];
    dualPayload: DualAlertPayload;
  }> {
    const dualPayload = buildArrivalFlightDualAlerts(row, shelterPhone);
    const nowDisplay = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const updatedRows = await realErpDataStore.updateRecord<ArrivalFlightMatrixRow>(
      'movement_arrival_flights_matrix',
      row.id,
      {
        alert_sent: true,
        alert_sent_at: nowDisplay,
        reception_status:
          row.reception_status === 'مجدولة' ? 'تم إبلاغ المندوب والسكن' : row.reception_status,
        updated_at: dualPayload.sentAtIso,
      },
      INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED
    );

    try {
      await realErpDataStore.addRecord(
        'sent_messages',
        {
          id: `msg-arr-shl-${Date.now()}`,
          company_id: 'DAR',
          recipient: `سكن الإيواء (${shelterPhone})`,
          channel: 'واتساب + إشعار النظام (جدول الوصول)',
          subject: `وصول رحلة ${row.flight_number} - مطار ${row.airport}`,
          content: dualPayload.shelterMessageAr,
          status: 'تم الإرسال',
          sent_at: nowDisplay,
          created_at: dualPayload.sentAtIso,
        },
        []
      );
      await realErpDataStore.addRecord(
        'sent_messages',
        {
          id: `msg-arr-drv-${Date.now() + 1}`,
          company_id: 'DAR',
          recipient: `${row.delegate_name || 'المندوب'} (${row.delegate_phone || 'داخلي'})`,
          channel: 'واتساب + بوابة المندوب (جدول الوصول)',
          subject: `مهمة استقبال مطار - رحلة ${row.flight_number}`,
          content: dualPayload.driverMessageAr,
          status: 'تم الإرسال',
          sent_at: nowDisplay,
          created_at: dualPayload.sentAtIso,
        },
        []
      );
    } catch {
      // Non-blocking audit log write
    }

    return {
      updatedRows: [...updatedRows].sort((a, b) =>
        `${a.arrival_date} ${a.arrival_time}`.localeCompare(`${b.arrival_date} ${b.arrival_time}`)
      ),
      dualPayload,
    };
  },

  async deleteArrivalMatrixRow(id: string): Promise<ArrivalFlightMatrixRow[]> {
    const updated = await realErpDataStore.deleteRecord<ArrivalFlightMatrixRow>(
      'movement_arrival_flights_matrix',
      id,
      INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED
    );
    return [...updated].sort((a, b) =>
      `${a.arrival_date} ${a.arrival_time}`.localeCompare(`${b.arrival_date} ${b.arrival_time}`)
    );
  },
};

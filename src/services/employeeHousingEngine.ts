/**
 * Employee Housing & Staff Accommodation Engine (`إدارة سكن الموظفين`)
 * ============================================================================
 * Strictly isolated from Ewaa/Dar Al-Rowad domestic worker shelter (`dept-8-shelter`).
 * Handles:
 *  1. Properties & Ejar Leases (Prepaid Rent vs. IFRS 16 ROU/Lease Liability)
 *  2. Units, Rooms & Bed Capacity Enforcement
 *  3. Employee Check-In, Transfer & Check-Out with automatic custody & housing allowance sync
 *  4. Saudi Labor Law Art. 92 (50% max wage deduction cap) & EOSB Housing Clearance Gate
 *  5. Same-Building Office Accommodation Check (`officeDesktopAttendanceBridgeService`)
 *  6. Maintenance Tickets, Utility Bills, Safety Inspections & Lease Expiry Alerts
 *  7. KAS Finance ERP Double-Entry Accounting Journals
 */

import { CompanyId } from '../types';
import { realErpDataStore } from './realErpDataStore';
import { journalEngine, type JournalEntry } from './accounting/journalEngine';
import { normalizeCompanyId } from '../contexts/CompanyContext';
import { cryptoRandomAlphanumeric } from '../utils/securitySanitizers';

export type HousingOwnershipType = 'LEASED' | 'OWNED' | 'SAME_BUILDING';
export type HousingPaymentCycle = 'MONTHLY' | 'QUARTERLY' | 'SEMI_ANNUAL' | 'ANNUAL';
export type HousingAccountingMode = 'PREPAID_RENT' | 'IFRS16_LEASE' | 'OWNED_ASSET';
export type HousingRoomType = 'مفردة' | 'مزدوجة' | 'ثلاثية' | 'رباعية' | 'جناح إشرافي' | 'استوديو عائلي';
export type HousingGenderScope = 'موظفين' | 'موظفات' | 'عائلات';
export type HousingRoomStatus = 'متاحة' | 'مشغولة جزئياً' | 'مكتملة' | 'تحت الصيانة' | 'مغلقة';
export type HousingAllowanceMode = 'REPLACE_ALLOWANCE' | 'MONTHLY_DEDUCTION' | 'COMPANY_BENEFIT';
export type HousingAssignmentStatus = 'نشط' | 'مخلى' | 'منقول';
export type HousingMaintenanceStatus = 'جديد' | 'قيد المعالجة' | 'بانتظار قطع غيار' | 'مغلق';
export type HousingMaintenancePriority = 'عاجلة' | 'مرتفعة' | 'متوسطة' | 'منخفضة';
export type HousingLogRecordType = 'UTILITY_BILL' | 'SAFETY_INSPECTION' | 'VISITOR_PERMIT' | 'VIOLATION';

export interface HousingProperty {
  id: string;
  company_id: string;
  property_code: string;
  name_ar: string;
  city: string;
  district?: string;
  branch_name: string;
  ownership_type: HousingOwnershipType;
  ejar_contract_no?: string;
  landlord_name?: string;
  landlord_phone?: string;
  lease_start_date?: string;
  lease_end_date?: string;
  annual_rent: number;
  payment_cycle: HousingPaymentCycle;
  cost_center_code?: string;
  electricity_meter?: string;
  water_meter?: string;
  total_capacity: number;
  is_same_building_as_office: boolean;
  accounting_mode: HousingAccountingMode;
  status: 'نشط' | 'منتهي' | 'تحت التجهيز' | 'موقوف';
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export interface HousingRoom {
  id: string;
  company_id: string;
  property_id: string;
  unit_code: string;
  floor_label: string;
  room_number: string;
  room_type: HousingRoomType;
  gender_scope: HousingGenderScope;
  bed_capacity: number;
  occupied_beds: number;
  monthly_cost_per_bed: number;
  amenities?: string[];
  status: HousingRoomStatus;
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export interface HousingAssignment {
  id: string;
  company_id: string;
  property_id: string;
  room_id: string;
  employee_id: string;
  employee_code?: string;
  employee_name: string;
  employee_email?: string;
  department?: string;
  bed_label?: string;
  check_in_date: string;
  expected_check_out_date?: string;
  actual_check_out_date?: string;
  allowance_mode: HousingAllowanceMode;
  monthly_deduction_sar: number;
  original_housing_allowance_sar: number;
  key_card_no?: string;
  handover_condition?: string;
  clearance_status: 'قيد الإقامة' | 'مخلى الطرف' | 'بانتظار تسليم العهدة';
  status: HousingAssignmentStatus;
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export interface HousingMaintenanceTicket {
  id: string;
  company_id: string;
  property_id: string;
  room_id?: string;
  ticket_no: string;
  reported_by_employee_id?: string;
  reported_by_name: string;
  category: string;
  priority: HousingMaintenancePriority;
  title_ar: string;
  description_ar?: string;
  assigned_vendor?: string;
  estimated_cost_sar: number;
  actual_cost_sar: number;
  status: HousingMaintenanceStatus;
  resolved_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface HousingUtilityOrSafetyLog {
  id: string;
  company_id: string;
  property_id: string;
  record_type: HousingLogRecordType;
  reference_no?: string;
  billing_month?: string;
  amount_sar: number;
  inspector_or_host?: string;
  result_status: string;
  due_date?: string;
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export interface HousingOverviewMetrics {
  totalProperties: number;
  activeProperties: number;
  totalRooms: number;
  totalBeds: number;
  occupiedBeds: number;
  availableBeds: number;
  occupancyRatePct: number;
  activeResidentsCount: number;
  sameBuildingResidentsCount: number;
  monthlyRentCostSar: number;
  monthlyUtilitiesAndMaintenanceSar: number;
  monthlyDeductionRecoverySar: number;
  replacedAllowanceSavingsSar: number;
  openMaintenanceCount: number;
  expiringLeasesCount: number;
}

export interface HousingAlertItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: 'LEASE_EXPIRY' | 'CAPACITY' | 'MAINTENANCE' | 'SAFETY';
  propertyId: string;
  titleAr: string;
  messageAr: string;
  dueDate?: string;
  daysRemaining?: number;
}

export interface EmployeeHousingPayrollImpact {
  employeeId: string;
  employeeName: string;
  assignmentId: string;
  propertyName: string;
  roomNumber: string;
  isSameBuilding: boolean;
  allowanceMode: HousingAllowanceMode;
  originalHousingAllowance: number;
  effectiveHousingAllowance: number;
  requestedMonthlyDeduction: number;
  maxAllowedDeductionArt92: number;
  appliedMonthlyDeduction: number;
  deductionCapApplied: boolean;
}

export interface HousingEmployeeInput {
  id: string;
  company_id?: string;
  employee_code?: string;
  name: string;
  email?: string;
  department?: string;
  basic_salary?: number;
  housing_allowance?: number;
  transport_allowance?: number;
  salary?: number;
}

function roundMoney(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function normId(val?: string | null): string {
  return String(val || '').trim().toLowerCase();
}

export function employeeMatchesAssignment(
  assignment: Pick<HousingAssignment, 'employee_id' | 'employee_code' | 'employee_email' | 'employee_name'>,
  target: { id?: string; employee_code?: string; email?: string; name?: string }
): boolean {
  if (target.id && normId(assignment.employee_id) === normId(target.id)) return true;
  if (target.employee_code && normId(assignment.employee_code) === normId(target.employee_code)) return true;
  if (target.email && normId(assignment.employee_email) === normId(target.email)) return true;
  if (target.name && normId(assignment.employee_name) === normId(target.name)) return true;
  return false;
}

/**
 * Recomputes `occupied_beds` and `status` across all rooms from active assignments (`status === 'نشط'`).
 * Preserves rooms explicitly locked under `'تحت الصيانة'` or `'مغلقة'`.
 */
export function recomputeRoomOccupancy(
  rooms: HousingRoom[],
  assignments: HousingAssignment[]
): HousingRoom[] {
  const activeCounts = new Map<string, number>();
  for (const a of assignments) {
    if (a.status === 'نشط' && a.room_id) {
      activeCounts.set(a.room_id, (activeCounts.get(a.room_id) || 0) + 1);
    }
  }

  return rooms.map((room) => {
    const cap = Math.max(0, Number(room.bed_capacity || 0));
    const occ = activeCounts.get(room.id) || 0;
    let nextStatus: HousingRoomStatus = room.status;
    if (room.status !== 'تحت الصيانة' && room.status !== 'مغلقة') {
      if (occ <= 0) {
        nextStatus = 'متاحة';
      } else if (cap > 0 && occ >= cap) {
        nextStatus = 'مكتملة';
      } else {
        nextStatus = 'مشغولة جزئياً';
      }
    }
    return {
      ...room,
      occupied_beds: occ,
      status: nextStatus,
    };
  });
}

/**
 * Computes monthly rent burden for a property from `annual_rent` / ownership mode.
 */
export function computeMonthlyPropertyRent(property: Pick<HousingProperty, 'ownership_type' | 'annual_rent'>): number {
  if (property.ownership_type === 'OWNED') return 0;
  return roundMoney(Math.max(0, Number(property.annual_rent || 0)) / 12);
}

/**
 * Calculates Saudi Labor Law Art. 92 compliant payroll deduction & housing allowance impact
 * for an active housing assignment (monthly deductions capped at 50% of gross wage).
 */
export function computeSingleEmployeeHousingPayrollImpact(
  employee: HousingEmployeeInput,
  assignment: HousingAssignment,
  property?: HousingProperty,
  room?: HousingRoom
): EmployeeHousingPayrollImpact {
  const originalAllowance = roundMoney(
    Number(
      assignment.original_housing_allowance_sar ??
        employee.housing_allowance ??
        Math.round(Number(employee.salary || 0) * 0.25)
    )
  );
  const basic = Number(employee.basic_salary || Math.round(Number(employee.salary || 0) * 0.65));
  const transport = Number(employee.transport_allowance || Math.round(Number(employee.salary || 0) * 0.1));
  const baseGross = Math.max(
    Number(employee.salary || 0),
    basic + originalAllowance + transport
  );

  const effectiveHousingAllowance =
    assignment.allowance_mode === 'REPLACE_ALLOWANCE' ? 0 : originalAllowance;

  const effectiveGrossForCap =
    assignment.allowance_mode === 'REPLACE_ALLOWANCE'
      ? Math.max(0, baseGross - originalAllowance)
      : baseGross;

  const maxAllowedArt92 = roundMoney(effectiveGrossForCap * 0.5);
  const requestedDeduction =
    assignment.allowance_mode === 'MONTHLY_DEDUCTION'
      ? roundMoney(Math.max(0, Number(assignment.monthly_deduction_sar || 0)))
      : 0;
  const appliedDeduction = Math.min(requestedDeduction, maxAllowedArt92);

  return {
    employeeId: employee.id,
    employeeName: employee.name,
    assignmentId: assignment.id,
    propertyName: property?.name_ar || 'سكن الموظفين',
    roomNumber: room?.room_number || assignment.bed_label || '-',
    isSameBuilding: Boolean(property?.is_same_building_as_office || property?.ownership_type === 'SAME_BUILDING'),
    allowanceMode: assignment.allowance_mode,
    originalHousingAllowance: originalAllowance,
    effectiveHousingAllowance,
    requestedMonthlyDeduction: requestedDeduction,
    maxAllowedDeductionArt92: maxAllowedArt92,
    appliedMonthlyDeduction: appliedDeduction,
    deductionCapApplied: requestedDeduction > maxAllowedArt92,
  };
}

/**
 * Checks whether an employee has any un-cleared active housing assignment before issuing EOSB clearance.
 */
export function checkEmployeeHousingClearance(
  employee: { id?: string; employee_code?: string; email?: string; name?: string },
  assignments: HousingAssignment[]
): { cleared: boolean; activeAssignment?: HousingAssignment; reasonAr?: string } {
  const active = assignments.find(
    (a) => a.status === 'نشط' && employeeMatchesAssignment(a, employee)
  );
  if (!active) {
    return { cleared: true };
  }
  return {
    cleared: false,
    activeAssignment: active,
    reasonAr: `الموظف ما زال مسكّناً في سكن الموظفين (غرفة ${active.bed_label || active.room_id}) — يلزم إخلاء السكن واستلام المفتاح (${active.key_card_no || 'بدون بطاقة'}) قبل اعتماد المخالصة النهائية.`,
  };
}

/**
 * Checks if an employee currently resides in a company housing unit located in the same building as the office.
 */
export function isEmployeeInSameBuildingHousing(
  employee: { id?: string; employee_code?: string; email?: string; name?: string },
  assignments: HousingAssignment[],
  properties: HousingProperty[]
): { inSameBuilding: boolean; propertyName?: string; branchName?: string } {
  const active = assignments.find(
    (a) => a.status === 'نشط' && employeeMatchesAssignment(a, employee)
  );
  if (!active) return { inSameBuilding: false };
  const prop = properties.find((p) => p.id === active.property_id);
  if (!prop) return { inSameBuilding: false };
  const same = Boolean(prop.is_same_building_as_office || prop.ownership_type === 'SAME_BUILDING');
  return same
    ? { inSameBuilding: true, propertyName: prop.name_ar, branchName: prop.branch_name }
    : { inSameBuilding: false };
}

/**
 * Scans lease expiries (<= 90 days), capacity limits, urgent open maintenance, and failed safety checks.
 */
export function scanHousingLeaseAndCapacityAlerts(
  properties: HousingProperty[],
  rooms: HousingRoom[],
  tickets: HousingMaintenanceTicket[],
  logs: HousingUtilityOrSafetyLog[],
  referenceDate: Date = new Date()
): HousingAlertItem[] {
  const alerts: HousingAlertItem[] = [];
  const refMs = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );
  const propMap = new Map(properties.map((p) => [p.id, p]));

  for (const p of properties) {
    if (p.ownership_type !== 'OWNED' && p.lease_end_date && p.status === 'نشط') {
      const endMs = Date.parse(`${p.lease_end_date.slice(0, 10)}T00:00:00Z`);
      if (Number.isFinite(endMs)) {
        const daysRemaining = Math.ceil((endMs - refMs) / 86_400_000);
        if (daysRemaining <= 90) {
          alerts.push({
            id: `HSE-LEASE-${p.id}`,
            severity: daysRemaining <= 30 ? 'critical' : 'warning',
            category: 'LEASE_EXPIRY',
            propertyId: p.id,
            titleAr:
              daysRemaining < 0
                ? `عقد إيجار سكن منتهي (${p.name_ar})`
                : `قرب انتهاء عقد إيجار سكن (${p.name_ar})`,
            messageAr:
              daysRemaining < 0
                ? `انتهى عقد إيجار (${p.ejar_contract_no || p.property_code}) منذ ${Math.abs(daysRemaining)} يوماً.`
                : `يتبقى ${daysRemaining} يوماً على انتهاء عقد إيجار (${p.ejar_contract_no || p.property_code}).`,
            dueDate: p.lease_end_date.slice(0, 10),
            daysRemaining,
          });
        }
      }
    }
  }

  for (const r of rooms) {
    if (r.bed_capacity > 0 && r.occupied_beds > r.bed_capacity) {
      const prop = propMap.get(r.property_id);
      alerts.push({
        id: `HSE-CAP-${r.id}`,
        severity: 'critical',
        category: 'CAPACITY',
        propertyId: r.property_id,
        titleAr: `تجاوز السعة السريرية في غرفة ${r.room_number}`,
        messageAr: `عدد المقيمين (${r.occupied_beds}) يتجاوز السعة المعتمدة (${r.bed_capacity}) في ${prop?.name_ar || 'المبنى'}.`,
      });
    }
  }

  for (const t of tickets) {
    if (t.status !== 'مغلق' && t.priority === 'عاجلة') {
      const prop = propMap.get(t.property_id);
      alerts.push({
        id: `HSE-MNT-${t.id}`,
        severity: 'critical',
        category: 'MAINTENANCE',
        propertyId: t.property_id,
        titleAr: `بلاغ صيانة عاجل (${t.ticket_no}): ${t.title_ar}`,
        messageAr: `${prop?.name_ar || 'السكن'} — القسم: ${t.category} — الحالة: ${t.status}.`,
      });
    }
  }

  for (const l of logs) {
    if (l.record_type === 'SAFETY_INSPECTION' && (l.result_status === 'غير مطابق' || l.result_status === 'يتطلب معالجة')) {
      const prop = propMap.get(l.property_id);
      alerts.push({
        id: `HSE-SAF-${l.id}`,
        severity: 'warning',
        category: 'SAFETY',
        propertyId: l.property_id,
        titleAr: `ملاحظة سلامة سكنية في ${prop?.name_ar || 'المبنى'}`,
        messageAr: l.notes || `نتيجة الفحص (${l.result_status}) تتطلب متابعة فورية.`,
        dueDate: l.due_date,
      });
    }
  }

  return alerts;
}

/**
 * Computes aggregated dashboard KPIs across all properties, rooms, assignments, tickets, and utility logs.
 */
export function computeHousingOverviewMetrics(
  properties: HousingProperty[],
  rooms: HousingRoom[],
  assignments: HousingAssignment[],
  tickets: HousingMaintenanceTicket[],
  logs: HousingUtilityOrSafetyLog[]
): HousingOverviewMetrics {
  const syncedRooms = recomputeRoomOccupancy(rooms, assignments);
  const propMap = new Map(properties.map((p) => [p.id, p]));
  const activeAssignments = assignments.filter((a) => a.status === 'نشط');

  const totalBeds = syncedRooms.reduce((sum, r) => sum + Math.max(0, Number(r.bed_capacity || 0)), 0);
  const occupiedBeds = syncedRooms.reduce((sum, r) => sum + Math.max(0, Number(r.occupied_beds || 0)), 0);
  const availableBeds = Math.max(0, totalBeds - occupiedBeds);
  const occupancyRatePct = totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0;

  const activeProperties = properties.filter((p) => p.status === 'نشط');
  const monthlyRentCostSar = roundMoney(
    activeProperties.reduce((sum, p) => sum + computeMonthlyPropertyRent(p), 0)
  );

  const openMaintenanceTickets = tickets.filter((t) => t.status !== 'مغلق');
  const currentYm = todayIsoDate().slice(0, 7);
  const utilityBillsCurrentMonth = logs
    .filter((l) => l.record_type === 'UTILITY_BILL' && (!l.billing_month || l.billing_month === currentYm))
    .reduce((sum, l) => sum + Number(l.amount_sar || 0), 0);
  const maintenanceCosts = tickets.reduce(
    (sum, t) => sum + Number(t.actual_cost_sar || t.estimated_cost_sar || 0),
    0
  );

  const monthlyDeductionRecoverySar = roundMoney(
    activeAssignments
      .filter((a) => a.allowance_mode === 'MONTHLY_DEDUCTION')
      .reduce((sum, a) => sum + Number(a.monthly_deduction_sar || 0), 0)
  );

  const replacedAllowanceSavingsSar = roundMoney(
    activeAssignments
      .filter((a) => a.allowance_mode === 'REPLACE_ALLOWANCE')
      .reduce((sum, a) => sum + Number(a.original_housing_allowance_sar || 0), 0)
  );

  const sameBuildingResidentsCount = activeAssignments.filter((a) => {
    const p = propMap.get(a.property_id);
    return Boolean(p?.is_same_building_as_office || p?.ownership_type === 'SAME_BUILDING');
  }).length;

  const expiringLeasesCount = scanHousingLeaseAndCapacityAlerts(
    properties,
    syncedRooms,
    tickets,
    logs
  ).filter((al) => al.category === 'LEASE_EXPIRY').length;

  return {
    totalProperties: properties.length,
    activeProperties: activeProperties.length,
    totalRooms: syncedRooms.length,
    totalBeds,
    occupiedBeds,
    availableBeds,
    occupancyRatePct,
    activeResidentsCount: activeAssignments.length,
    sameBuildingResidentsCount,
    monthlyRentCostSar,
    monthlyUtilitiesAndMaintenanceSar: roundMoney(utilityBillsCurrentMonth + maintenanceCosts),
    monthlyDeductionRecoverySar,
    replacedAllowanceSavingsSar,
    openMaintenanceCount: openMaintenanceTickets.length,
    expiringLeasesCount,
  };
}

/**
 * Assigns an employee to a housing room with strict capacity & duplicate-housing guards,
 * optionally replaces `housing_allowance` on the employee record, and creates a synced custody item.
 */
export async function assignEmployeeToHousingRoom(params: {
  companyId: string;
  property: HousingProperty;
  room: HousingRoom;
  employee: HousingEmployeeInput;
  checkInDate?: string;
  expectedCheckOutDate?: string;
  bedLabel?: string;
  allowanceMode: HousingAllowanceMode;
  monthlyDeductionSar?: number;
  keyCardNo?: string;
  handoverCondition?: string;
  notes?: string;
  syncEmployeeAllowance?: boolean;
}): Promise<{ ok: boolean; assignment?: HousingAssignment; errorAr?: string }> {
  const existingAssignments = await realErpDataStore.getRecords<HousingAssignment>(
    'hr_housing_assignments',
    [],
    params.companyId
  );
  const existingRooms = await realErpDataStore.getRecords<HousingRoom>(
    'hr_housing_rooms',
    [],
    params.companyId
  );

  const syncedRooms = recomputeRoomOccupancy(existingRooms, existingAssignments);
  const targetRoom = syncedRooms.find((r) => r.id === params.room.id) || params.room;

  if (targetRoom.status === 'تحت الصيانة' || targetRoom.status === 'مغلقة') {
    return {
      ok: false,
      errorAr: `الغرفة (${targetRoom.room_number}) حالياً "${targetRoom.status}" ولا يمكن التسكين فيها.`,
    };
  }
  if (targetRoom.occupied_beds >= targetRoom.bed_capacity) {
    return {
      ok: false,
      errorAr: `سعة الغرفة (${targetRoom.room_number}) مكتملة (${targetRoom.occupied_beds}/${targetRoom.bed_capacity}) ولا توجد أسِرّة شاغرة.`,
    };
  }

  const alreadyActive = existingAssignments.find(
    (a) => a.status === 'نشط' && employeeMatchesAssignment(a, params.employee)
  );
  if (alreadyActive) {
    return {
      ok: false,
      errorAr: `الموظف (${params.employee.name}) مسكّن حالياً بالفعل — استخدم خيار "نقل غرفة/سكن" أو "إخلاء" أولاً.`,
    };
  }

  const originalAllowance = roundMoney(
    Number(
      params.employee.housing_allowance ??
        Math.round(Number(params.employee.salary || 0) * 0.25)
    )
  );

  const assignmentId = `HSE-ASG-${Date.now()}-${cryptoRandomAlphanumeric(4).toLowerCase()}`;
  const nowIso = new Date().toISOString();
  const draftAssignment: HousingAssignment = {
    id: assignmentId,
    company_id: params.companyId || params.property.company_id || 'SAF',
    property_id: params.property.id,
    room_id: targetRoom.id,
    employee_id: params.employee.id,
    employee_code: params.employee.employee_code || '',
    employee_name: params.employee.name,
    employee_email: params.employee.email || '',
    department: params.employee.department || '',
    bed_label: params.bedLabel || `سرير ${targetRoom.occupied_beds + 1}`,
    check_in_date: params.checkInDate || todayIsoDate(),
    expected_check_out_date: params.expectedCheckOutDate || undefined,
    allowance_mode: params.allowanceMode,
    monthly_deduction_sar:
      params.allowanceMode === 'MONTHLY_DEDUCTION'
        ? roundMoney(Math.max(0, Number(params.monthlyDeductionSar || 0)))
        : 0,
    original_housing_allowance_sar: originalAllowance,
    key_card_no: params.keyCardNo || `KEY-${targetRoom.room_number}-${targetRoom.occupied_beds + 1}`,
    handover_condition: params.handoverCondition || 'سليم وجاهز للسكن',
    clearance_status: 'قيد الإقامة',
    status: 'نشط',
    notes: params.notes || '',
    created_at: nowIso,
    updated_at: nowIso,
  };

  // Enforce Art. 92 50% wage deduction cap if MONTHLY_DEDUCTION
  const payrollImpact = computeSingleEmployeeHousingPayrollImpact(
    params.employee,
    draftAssignment,
    params.property,
    targetRoom
  );
  if (params.allowanceMode === 'MONTHLY_DEDUCTION') {
    draftAssignment.monthly_deduction_sar = payrollImpact.appliedMonthlyDeduction;
  }

  await realErpDataStore.addRecord('hr_housing_assignments', draftAssignment);

  // Sync updated room occupancy
  const updatedRooms = recomputeRoomOccupancy(
    existingRooms.some((r) => r.id === targetRoom.id) ? existingRooms : [...existingRooms, targetRoom],
    [draftAssignment, ...existingAssignments]
  );
  const updatedTargetRoom = updatedRooms.find((r) => r.id === targetRoom.id);
  if (updatedTargetRoom) {
    await realErpDataStore.updateRecord('hr_housing_rooms', updatedTargetRoom.id, {
      occupied_beds: updatedTargetRoom.occupied_beds,
      status: updatedTargetRoom.status,
      updated_at: nowIso,
    });
  }

  // Sync employee housing_allowance if REPLACE_ALLOWANCE
  if (params.syncEmployeeAllowance !== false && params.allowanceMode === 'REPLACE_ALLOWANCE') {
    await realErpDataStore.updateRecord('employees', params.employee.id, {
      housing_allowance: 0,
      updated_at: nowIso,
    });
  }

  // Register housing key/room custody item automatically
  await realErpDataStore.addRecord('custodies', {
    id: `CUS-HSE-${assignmentId}`,
    company_id: draftAssignment.company_id,
    item_name: `عهدة سكن موظفين — ${params.property.name_ar} (غرفة ${targetRoom.room_number})`,
    employee_name: params.employee.name,
    location: `${params.property.city} — ${params.property.name_ar}`,
    received_date: draftAssignment.check_in_date,
    serial_number: draftAssignment.key_card_no || assignmentId,
    estimated_value: 500,
    status: 'مسلمة للموظف',
    created_at: nowIso,
  });

  return { ok: true, assignment: draftAssignment };
}

/**
 * Checks an employee out of housing, restores `housing_allowance` if replaced,
 * closes their housing custody record, and recalculates room occupancy.
 */
export async function checkOutEmployeeFromHousing(params: {
  companyId: string;
  assignment: HousingAssignment;
  actualCheckOutDate?: string;
  handoverCondition?: string;
  restoreHousingAllowance?: boolean;
}): Promise<{ ok: boolean }> {
  const nowIso = new Date().toISOString();
  const checkOutDate = params.actualCheckOutDate || todayIsoDate();

  await realErpDataStore.updateRecord('hr_housing_assignments', params.assignment.id, {
    status: 'مخلى',
    clearance_status: 'مخلى الطرف',
    actual_check_out_date: checkOutDate,
    handover_condition: params.handoverCondition || 'تم الإخلاء واستلام المفتاح بحالة سليمة',
    updated_at: nowIso,
  });

  const [rooms, assignments, custodies] = await Promise.all([
    realErpDataStore.getRecords<HousingRoom>('hr_housing_rooms', [], params.companyId),
    realErpDataStore.getRecords<HousingAssignment>('hr_housing_assignments', [], params.companyId),
    realErpDataStore.getRecords<any>('custodies', [], params.companyId),
  ]);

  const patchedAssignments = assignments.map((a) =>
    a.id === params.assignment.id ? { ...a, status: 'مخلى' as const } : a
  );
  const syncedRooms = recomputeRoomOccupancy(rooms, patchedAssignments);
  const roomToUpdate = syncedRooms.find((r) => r.id === params.assignment.room_id);
  if (roomToUpdate) {
    await realErpDataStore.updateRecord('hr_housing_rooms', roomToUpdate.id, {
      occupied_beds: roomToUpdate.occupied_beds,
      status: roomToUpdate.status,
      updated_at: nowIso,
    });
  }

  if (
    params.restoreHousingAllowance !== false &&
    params.assignment.allowance_mode === 'REPLACE_ALLOWANCE' &&
    params.assignment.original_housing_allowance_sar > 0 &&
    params.assignment.employee_id
  ) {
    await realErpDataStore.updateRecord('employees', params.assignment.employee_id, {
      housing_allowance: params.assignment.original_housing_allowance_sar,
      updated_at: nowIso,
    });
  }

  const housingCustodyId = `CUS-HSE-${params.assignment.id}`;
  const matchingCustody = custodies.find(
    (c: any) => c.id === housingCustodyId || c.serial_number === params.assignment.key_card_no
  );
  if (matchingCustody) {
    await realErpDataStore.updateRecord('custodies', matchingCustody.id, {
      status: 'مسترجعة للمستودع',
    });
  }

  return { ok: true };
}

/**
 * Transfers an actively housed employee to another room/property while enforcing capacity on the destination room.
 */
export async function transferEmployeeHousingRoom(params: {
  companyId: string;
  currentAssignment: HousingAssignment;
  targetProperty: HousingProperty;
  targetRoom: HousingRoom;
  employee: HousingEmployeeInput;
  transferDate?: string;
  bedLabel?: string;
}): Promise<{ ok: boolean; assignment?: HousingAssignment; errorAr?: string }> {
  const existingRooms = await realErpDataStore.getRecords<HousingRoom>(
    'hr_housing_rooms',
    [],
    params.companyId
  );
  const existingAssignments = await realErpDataStore.getRecords<HousingAssignment>(
    'hr_housing_assignments',
    [],
    params.companyId
  );
  const syncedRooms = recomputeRoomOccupancy(existingRooms, existingAssignments);
  const dest = syncedRooms.find((r) => r.id === params.targetRoom.id) || params.targetRoom;

  if (dest.id === params.currentAssignment.room_id) {
    return { ok: false, errorAr: 'الموظف مسكّن بالفعل في نفس الغرفة المحددة.' };
  }
  if (dest.status === 'تحت الصيانة' || dest.status === 'مغلقة') {
    return { ok: false, errorAr: `الغرفة الهدف (${dest.room_number}) غير متاحة (${dest.status}).` };
  }
  if (dest.occupied_beds >= dest.bed_capacity) {
    return { ok: false, errorAr: `الغرفة الهدف (${dest.room_number}) مكتملة السعة.` };
  }

  await checkOutEmployeeFromHousing({
    companyId: params.companyId,
    assignment: params.currentAssignment,
    actualCheckOutDate: params.transferDate || todayIsoDate(),
    handoverCondition: `منقول إلى ${params.targetProperty.name_ar} — غرفة ${dest.room_number}`,
    restoreHousingAllowance: false,
  });

  await realErpDataStore.updateRecord('hr_housing_assignments', params.currentAssignment.id, {
    status: 'منقول',
  });

  return assignEmployeeToHousingRoom({
    companyId: params.companyId,
    property: params.targetProperty,
    room: dest,
    employee: {
      ...params.employee,
      housing_allowance: params.currentAssignment.original_housing_allowance_sar,
    },
    checkInDate: params.transferDate || todayIsoDate(),
    bedLabel: params.bedLabel,
    allowanceMode: params.currentAssignment.allowance_mode,
    monthlyDeductionSar: params.currentAssignment.monthly_deduction_sar,
    notes: `نقل من الغرفة السابقة (${params.currentAssignment.bed_label || params.currentAssignment.room_id})`,
    syncEmployeeAllowance: false,
  });
}

/**
 * Posts balanced KAS Finance ERP double-entry journal for monthly housing rent / utilities / IFRS 16 lease amortization.
 */
export async function postHousingMonthlyJournalEntry(params: {
  companyId: CompanyId | string;
  property: HousingProperty;
  periodMonth: string; // YYYY-MM
  utilityAmountSar?: number;
  maintenanceAmountSar?: number;
  createdBy: string;
}): Promise<{ entry: JournalEntry | null; error: string | null }> {
  const normCompany = normalizeCompanyId(params.companyId || params.property.company_id || 'SAF');
  const targetCompany: CompanyId = normCompany === 'all' ? 'SAF' : normCompany;
  const rentMonthly = computeMonthlyPropertyRent(params.property);
  const utilities = roundMoney(Math.max(0, Number(params.utilityAmountSar || 0)));
  const maintenance = roundMoney(Math.max(0, Number(params.maintenanceAmountSar || 0)));
  const totalAmount = roundMoney(rentMonthly + utilities + maintenance);

  if (totalAmount <= 0) {
    return {
      entry: null,
      error: 'لا توجد مبالغ إيجار أو خدمات مستحقة الترحيل لهذا المبنى في الشهر المحدد.',
    };
  }

  const lines: Array<{
    accountCode: string;
    accountName: string;
    debit: number;
    credit: number;
    costCenterCode?: string;
    memo: string;
  }> = [];

  const ccCode = params.property.cost_center_code || 'CC-HR-HOUSING';

  if (rentMonthly > 0) {
    if (params.property.accounting_mode === 'IFRS16_LEASE') {
      lines.push(
        {
          accountCode: '530101',
          accountName: 'مصروف إهلاك واستخدام سكن الموظفين (IFRS 16)',
          debit: rentMonthly,
          credit: 0,
          costCenterCode: ccCode,
          memo: `إطفاء شهري سكن ${params.property.name_ar} (${params.periodMonth})`,
        },
        {
          accountCode: '220201',
          accountName: 'التزامات عقود إيجار المقرات والسكن (IFRS 16)',
          debit: 0,
          credit: rentMonthly,
          costCenterCode: ccCode,
          memo: `التزام إيجار سكن ${params.property.name_ar} (${params.periodMonth})`,
        }
      );
    } else {
      lines.push(
        {
          accountCode: '530101',
          accountName: 'مصروف سكن الموظفين وبدلات السكن العينية',
          debit: rentMonthly,
          credit: 0,
          costCenterCode: ccCode,
          memo: `استحقاق إيجار سكن ${params.property.name_ar} (${params.periodMonth})`,
        },
        {
          accountCode: '110701',
          accountName: 'إيجارات مقرات وسكن مدفوعة مقدماً',
          debit: 0,
          credit: rentMonthly,
          costCenterCode: ccCode,
          memo: `إطفاء إيجار مقدم ${params.property.name_ar} (${params.periodMonth})`,
        }
      );
    }
  }

  const opExpense = roundMoney(utilities + maintenance);
  if (opExpense > 0) {
    lines.push(
      {
        accountCode: '530101',
        accountName: 'مصروف خدمات وفواتير وصيانة سكن الموظفين',
        debit: opExpense,
        credit: 0,
        costCenterCode: ccCode,
        memo: `خدمات وصيانة سكن ${params.property.name_ar} (${params.periodMonth})`,
      },
      {
        accountCode: '210201',
        accountName: 'مصروفات مستحقة وموردو خدمات السكن',
        debit: 0,
        credit: opExpense,
        costCenterCode: ccCode,
        memo: `استحقاق فواتير/صيانة ${params.property.name_ar} (${params.periodMonth})`,
      }
    );
  }

  const res = journalEngine.createJournalEntry(targetCompany, {
    entryDate: `${params.periodMonth.slice(0, 7)}-28`,
    entryType: 'ACCRUAL',
    sourceModule: 'EMPLOYEE_HOUSING',
    sourceReference: `${params.property.property_code || params.property.id}-${params.periodMonth}`,
    description: `ترحيل مصروفات سكن الموظفين — ${params.property.name_ar} (${params.periodMonth})`,
    branchName: params.property.branch_name || 'المقر الرئيسي',
    costCenterCode: ccCode,
    createdBy: params.createdBy,
    autoPost: true,
    lines,
  });

  if (res.entry) {
    await realErpDataStore.addRecord('company_journal_entries', {
      id: res.entry.id,
      company_id: targetCompany,
      ref_no: res.entry.entryNumber,
      entry_number: res.entry.entryNumber,
      entry_date: res.entry.entryDate,
      date: res.entry.entryDate,
      entry_type: res.entry.entryType,
      source_module: 'EMPLOYEE_HOUSING',
      source_reference: res.entry.sourceReference,
      description: res.entry.description,
      total_debit: res.entry.totalDebit,
      total_credit: res.entry.totalCredit,
      status: 'معتمد',
      branch: res.entry.branchName,
      branch_name: res.entry.branchName,
      cost_center_code: ccCode,
      lines: res.entry.lines,
      created_by: params.createdBy,
      created_at: new Date().toISOString(),
    });
  }

  return res;
}

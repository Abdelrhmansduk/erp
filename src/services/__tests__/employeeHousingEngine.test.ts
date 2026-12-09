import { describe, it, expect, beforeEach } from 'vitest';
import {
  assignEmployeeToHousingRoom,
  checkEmployeeHousingClearance,
  checkOutEmployeeFromHousing,
  computeHousingOverviewMetrics,
  computeSingleEmployeeHousingPayrollImpact,
  isEmployeeInSameBuildingHousing,
  postHousingMonthlyJournalEntry,
  recomputeRoomOccupancy,
  scanHousingLeaseAndCapacityAlerts,
  transferEmployeeHousingRoom,
  type HousingAssignment,
  type HousingProperty,
  type HousingRoom,
} from '../employeeHousingEngine';
import { realErpDataStore, setDataMode } from '../realErpDataStore';
import { scanHrComplianceRadars } from '../hrSmartAlertsEngine';
import {
  evaluateOrAutoAnchorOfficeDesktopIp,
  registerCurrentDesktopAsOfficeAnchor,
} from '../officeDesktopAttendanceBridgeService';

const PROPERTY_FIXTURE: HousingProperty = {
  id: 'PROP-1',
  company_id: 'SAF',
  property_code: 'HSE-RYD-01',
  name_ar: 'عمارة موظفي الرياض — العليا',
  city: 'الرياض',
  branch_name: 'المقر الرئيسي - الرياض',
  ownership_type: 'SAME_BUILDING',
  ejar_contract_no: 'EJAR-2026-9911',
  lease_start_date: '2026-01-01',
  lease_end_date: '2026-12-25',
  annual_rent: 120000,
  payment_cycle: 'MONTHLY',
  cost_center_code: 'CC-HR-HOUSING',
  total_capacity: 4,
  is_same_building_as_office: true,
  accounting_mode: 'PREPAID_RENT',
  status: 'نشط',
};

const ROOM_A: HousingRoom = {
  id: 'ROOM-A',
  company_id: 'SAF',
  property_id: 'PROP-1',
  unit_code: 'U-101',
  floor_label: 'الدور الثاني',
  room_number: '201',
  room_type: 'مزدوجة',
  gender_scope: 'موظفين',
  bed_capacity: 2,
  occupied_beds: 0,
  monthly_cost_per_bed: 1250,
  status: 'متاحة',
};

const ROOM_B: HousingRoom = {
  id: 'ROOM-B',
  company_id: 'SAF',
  property_id: 'PROP-1',
  unit_code: 'U-102',
  floor_label: 'الدور الثاني',
  room_number: '202',
  room_type: 'مفردة',
  gender_scope: 'موظفين',
  bed_capacity: 1,
  occupied_beds: 0,
  monthly_cost_per_bed: 2000,
  status: 'متاحة',
};

describe('employeeHousingEngine', () => {
  beforeEach(() => {
    localStorage.clear();
    setDataMode('demo_preview');
  });

  it('enforces room capacity, prevents duplicate active housing, syncs custody, and restores allowance on check-out', async () => {
    await realErpDataStore.addRecord('hr_housing_properties', PROPERTY_FIXTURE);
    await realErpDataStore.addRecord('hr_housing_rooms', ROOM_A);
    await realErpDataStore.addRecord('hr_housing_rooms', ROOM_B);
    await realErpDataStore.addRecord('employees', {
      id: 'EMP-1',
      company_id: 'SAF',
      employee_code: 'E-101',
      name: 'فهد القحطاني',
      email: 'f.qahtani@kas.sa',
      basic_salary: 6000,
      housing_allowance: 1500,
      transport_allowance: 500,
      salary: 8000,
      status: 'نشط',
    });

    // Assign EMP-1 to ROOM_B (capacity 1) with REPLACE_ALLOWANCE
    const assign1 = await assignEmployeeToHousingRoom({
      companyId: 'SAF',
      property: PROPERTY_FIXTURE,
      room: ROOM_B,
      employee: {
        id: 'EMP-1',
        employee_code: 'E-101',
        name: 'فهد القحطاني',
        email: 'f.qahtani@kas.sa',
        basic_salary: 6000,
        housing_allowance: 1500,
        transport_allowance: 500,
        salary: 8000,
      },
      allowanceMode: 'REPLACE_ALLOWANCE',
      keyCardNo: 'KEY-202-1',
    });
    expect(assign1.ok).toBe(true);
    expect(assign1.assignment?.original_housing_allowance_sar).toBe(1500);

    // Employee housing_allowance zeroed & custody created
    const empsAfterIn = await realErpDataStore.getRecords<any>('employees', [], 'SAF');
    expect(empsAfterIn.find((e) => e.id === 'EMP-1')?.housing_allowance).toBe(0);
    const custodies = await realErpDataStore.getRecords<any>('custodies', [], 'SAF');
    expect(custodies.some((c) => c.id === `CUS-HSE-${assign1.assignment!.id}`)).toBe(true);

    // Capacity guard blocks second employee into full ROOM_B
    const assign2Fail = await assignEmployeeToHousingRoom({
      companyId: 'SAF',
      property: PROPERTY_FIXTURE,
      room: ROOM_B,
      employee: { id: 'EMP-2', name: 'سالم الدوسري', salary: 6000 },
      allowanceMode: 'COMPANY_BENEFIT',
    });
    expect(assign2Fail.ok).toBe(false);
    expect(assign2Fail.errorAr).toContain('مكتملة');

    // Duplicate active assignment guard blocks EMP-1 in ROOM_A until transferred/checked out
    const dupFail = await assignEmployeeToHousingRoom({
      companyId: 'SAF',
      property: PROPERTY_FIXTURE,
      room: ROOM_A,
      employee: { id: 'EMP-1', name: 'فهد القحطاني', salary: 8000 },
      allowanceMode: 'COMPANY_BENEFIT',
    });
    expect(dupFail.ok).toBe(false);
    expect(dupFail.errorAr).toContain('مسكّن حالياً');

    // EOSB housing clearance blocks settlement while resident is active
    const allAsg = await realErpDataStore.getRecords<HousingAssignment>('hr_housing_assignments', [], 'SAF');
    const clearanceBlocked = checkEmployeeHousingClearance({ id: 'EMP-1', name: 'فهد القحطاني' }, allAsg);
    expect(clearanceBlocked.cleared).toBe(false);

    // Same-building check returns true
    const sameBuilding = isEmployeeInSameBuildingHousing(
      { id: 'EMP-1', email: 'f.qahtani@kas.sa' },
      allAsg,
      [PROPERTY_FIXTURE]
    );
    expect(sameBuilding.inSameBuilding).toBe(true);

    // Transfer EMP-1 from ROOM_B -> ROOM_A
    const transferRes = await transferEmployeeHousingRoom({
      companyId: 'SAF',
      currentAssignment: assign1.assignment!,
      targetProperty: PROPERTY_FIXTURE,
      targetRoom: ROOM_A,
      employee: { id: 'EMP-1', employee_code: 'E-101', name: 'فهد القحطاني', salary: 8000 },
    });
    expect(transferRes.ok).toBe(true);
    expect(transferRes.assignment?.room_id).toBe('ROOM-A');

    // Check-out restores original housing_allowance and clears EOSB gate
    await checkOutEmployeeFromHousing({
      companyId: 'SAF',
      assignment: transferRes.assignment!,
    });
    const empsAfterOut = await realErpDataStore.getRecords<any>('employees', [], 'SAF');
    expect(empsAfterOut.find((e) => e.id === 'EMP-1')?.housing_allowance).toBe(1500);
    const asgAfterOut = await realErpDataStore.getRecords<HousingAssignment>('hr_housing_assignments', [], 'SAF');
    expect(checkEmployeeHousingClearance({ id: 'EMP-1' }, asgAfterOut).cleared).toBe(true);
  });

  it('caps monthly housing deductions at 50% per Saudi Labor Law Art. 92 and computes occupancy/alerts', () => {
    const asg: HousingAssignment = {
      id: 'ASG-CAP-1',
      company_id: 'SAF',
      property_id: 'PROP-1',
      room_id: 'ROOM-A',
      employee_id: 'EMP-LOW',
      employee_name: 'محمد الشهري',
      check_in_date: '2026-12-01',
      allowance_mode: 'MONTHLY_DEDUCTION',
      monthly_deduction_sar: 3000,
      original_housing_allowance_sar: 1000,
      clearance_status: 'قيد الإقامة',
      status: 'نشط',
    };

    const impact = computeSingleEmployeeHousingPayrollImpact(
      { id: 'EMP-LOW', name: 'محمد الشهري', basic_salary: 2500, housing_allowance: 1000, transport_allowance: 500, salary: 4000 },
      asg,
      PROPERTY_FIXTURE,
      ROOM_A
    );
    expect(impact.maxAllowedDeductionArt92).toBe(2000);
    expect(impact.appliedMonthlyDeduction).toBe(2000);
    expect(impact.deductionCapApplied).toBe(true);

    const syncedRooms = recomputeRoomOccupancy([ROOM_A, ROOM_B], [asg]);
    expect(syncedRooms.find((r) => r.id === 'ROOM-A')?.occupied_beds).toBe(1);
    expect(syncedRooms.find((r) => r.id === 'ROOM-A')?.status).toBe('مشغولة جزئياً');

    const metrics = computeHousingOverviewMetrics([PROPERTY_FIXTURE], syncedRooms, [asg], [], []);
    expect(metrics.totalBeds).toBe(3);
    expect(metrics.occupiedBeds).toBe(1);
    expect(metrics.monthlyRentCostSar).toBe(10000);

    const alerts = scanHousingLeaseAndCapacityAlerts(
      [PROPERTY_FIXTURE],
      syncedRooms,
      [],
      [],
      new Date('2026-12-05T00:00:00Z')
    );
    expect(alerts.some((a) => a.category === 'LEASE_EXPIRY' && a.severity === 'critical')).toBe(true);
  });

  it('posts a balanced KAS Finance ERP double-entry journal for monthly housing rent & utilities', async () => {
    const res = await postHousingMonthlyJournalEntry({
      companyId: 'SAF',
      property: PROPERTY_FIXTURE,
      periodMonth: '2026-12',
      utilityAmountSar: 850,
      maintenanceAmountSar: 400,
      createdBy: 'مدير الموارد البشرية',
    });

    expect(res.error).toBeNull();
    expect(res.entry).not.toBeNull();
    expect(res.entry!.totalDebit).toBe(11250);
    expect(res.entry!.totalCredit).toBe(11250);
    expect(res.entry!.sourceModule).toBe('EMPLOYEE_HOUSING');
  });

  it('integrates housing alerts into HR radar and enforces same-building attendance guard', async () => {
    const radarAlerts = scanHrComplianceRadars({
      companyId: 'SAF',
      referenceDateIso: '2026-12-05',
      employees: [{ id: 'EMP-1', name: 'فهد القحطاني', nationality: 'سعودي', basicSalary: 6000, salary: 8000 } as any],
      housingProperties: [PROPERTY_FIXTURE],
      housingRooms: [ROOM_A],
    });
    const housingRadar = radarAlerts.find((a) => a.category === 'HOUSING_COMPLIANCE_ALERT');
    expect(housingRadar).toBeDefined();
    expect(housingRadar?.targetTab).toBe('employee-housing');

    await realErpDataStore.addRecord('hr_housing_properties', PROPERTY_FIXTURE);
    await realErpDataStore.addRecord('hr_housing_rooms', ROOM_A);
    await assignEmployeeToHousingRoom({
      companyId: 'SAF',
      property: PROPERTY_FIXTURE,
      room: ROOM_A,
      employee: { id: 'EMP-SB', employee_code: 'E-SB', name: 'سعد السالم', email: 's.salem@kas.sa', salary: 7000 },
      allowanceMode: 'COMPANY_BENEFIT',
    });

    const telemetry = {
      ipAddress: '212.118.10.20',
      deviceType: 'desktop' as const,
      deviceFingerprint: 'FP-TEST-1',
      compactDeviceBrowser: 'Chrome Win11',
    } as any;

    await registerCurrentDesktopAsOfficeAnchor({
      user: { id: 'EMP-SB', email: 's.salem@kas.sa', full_name: 'سعد السالم', company_id: 'SAF' },
      disableAutoOvertimeSameBuilding: false,
      telemetryOverride: telemetry,
    });

    const evalRes = await evaluateOrAutoAnchorOfficeDesktopIp(
      { id: 'EMP-SB', email: 's.salem@kas.sa', full_name: 'سعد السالم', company_id: 'SAF' },
      telemetry
    );
    expect(evalRes.disableAutoOvertime).toBe(true);
    expect(evalRes.statusLabelAr).toContain('مقيم بسكن نفس المبنى');
  });
});

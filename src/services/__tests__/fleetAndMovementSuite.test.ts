import { describe, it, expect } from 'vitest';
import {
  INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED,
  buildArrivalFlightDualAlerts,
  buildDualExitAlertMessages,
  computeAnsamOfficeAnalytics,
  computeArrivalMatrixTotals,
  computeFleetFourTierSummary,
  evaluateDocumentExpiry,
  filterVehiclesByFourClassification,
  type AnsamIntercityTransportRecord,
  type FleetVehicleRecord,
} from '../fleetAndMovementService';
import { SECTION_CONFIGS } from '../exportService';

describe('Fleet Maintenance, 4-Tier Classification, Ansam Al-Raheel & Arrival Matrix Suite', () => {
  it('matches the exact 20-flight Arrival Schedule totals (Safir 54, Topaz 26, Yaqoot 28, Rowad 2, Grand Total 110)', () => {
    expect(INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED).toHaveLength(20);
    const totals = computeArrivalMatrixTotals(INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED);
    expect(totals.safirTotal).toBe(54);
    expect(totals.topazTotal).toBe(26);
    expect(totals.yaqootTotal).toBe(28);
    expect(totals.rowadTotal).toBe(2);
    expect(totals.grandTotal).toBe(110);
    expect(totals.unassignedDelegateCount).toBe(1); // 2026-12-23 Wed RX874
  });

  it('generates simultaneous dual alerts for Ewaa Shelter and Assigned Driver with exact schedule & office details', () => {
    const dual = buildDualExitAlertMessages({
      schedule_code: 'MOV-2026-0001',
      movement_type: 'خروج من السكن -> النقل الجماعي (مكتب أنسام الرحيل)',
      worker_name: 'ماريا سانتوس',
      nationality: 'الفلبين',
      passport_number: 'P9988776',
      room_or_file_no: 'غرفة 4',
      recruitment_office_code: 'SAF',
      recruitment_office_name: 'السفير / الصفا الماسي',
      scheduled_date: '2026-12-24',
      scheduled_time: '14:30',
      origin_location: 'سكن الإيواء الرئيسي - الرياض',
      destination_location: 'مكتب أنسام الرحيل للنقل الجماعي - جدة',
      client_or_recipient_name: 'عبدالله الحربي',
      client_or_recipient_phone: '0551112233',
      driver_name: 'محمود سليمان',
      driver_phone: '0540010066',
      vehicle_plate: 'أ ب ج 1234',
      shelter_supervisor_phone: '0547284374',
    });

    expect(dual.shelterMessageAr).toContain('تجهيز عاملة للخروج');
    expect(dual.shelterMessageAr).toContain('ماريا سانتوس');
    expect(dual.shelterMessageAr).toContain('السفير / الصفا الماسي');
    expect(dual.shelterMessageAr).toContain('14:30');
    expect(dual.driverMessageAr).toContain('أمر حركة للسائق');
    expect(dual.driverMessageAr).toContain('مكتب أنسام الرحيل');
    expect(dual.shelterWhatsAppUrl).toContain('https://wa.me/966547284374');
    expect(dual.driverWhatsAppUrl).toContain('https://wa.me/966540010066');

    const arrivalAlerts = buildArrivalFlightDualAlerts(INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED[0]);
    expect(arrivalAlerts.shelterMessageAr).toContain('SV 861');
    expect(arrivalAlerts.driverMessageAr).toContain('Mansour');
  });

  it('tracks Ansam Al-Raheel received vs delivered workers accurately per recruitment office', () => {
    const sample: AnsamIntercityTransportRecord[] = [
      {
        id: '1',
        company_id: 'SAF',
        receipt_no: 'ANS-101',
        worker_name: 'عاملة 1',
        nationality: 'اثيوبيا',
        passport_number: 'EP1',
        recruitment_office_code: 'SAF',
        recruitment_office_name: 'السفير / الصفا الماسي',
        handed_to_ansam_date: '2026-12-22',
        handed_to_ansam_time: '10:00',
        delivering_driver_name: 'محمود سليمان',
        departure_city: 'الرياض',
        destination_city: 'جدة',
        client_name: 'عميل 1',
        client_phone: '0500000001',
        ticket_cost_sar: 180,
        ansam_status: 'سلمها مكتب أنسام الرحيل للعميل',
        delivered_to_client_at: '2026-12-23 08:00',
        linked_schedule_id: '',
        notes: '',
        created_at: '2026-12-22T10:00:00Z',
      },
      {
        id: '2',
        company_id: 'SAF',
        receipt_no: 'ANS-102',
        worker_name: 'عاملة 2',
        nationality: 'اثيوبيا',
        passport_number: 'EP2',
        recruitment_office_code: 'SAF',
        recruitment_office_name: 'السفير / الصفا الماسي',
        handed_to_ansam_date: '2026-12-22',
        handed_to_ansam_time: '12:00',
        delivering_driver_name: 'محمود سليمان',
        departure_city: 'الرياض',
        destination_city: 'أبها',
        client_name: 'عميل 2',
        client_phone: '0500000002',
        ticket_cost_sar: 220,
        ansam_status: 'استلمها مكتب أنسام الرحيل (بالطريق)',
        delivered_to_client_at: '',
        linked_schedule_id: '',
        notes: '',
        created_at: '2026-12-22T12:00:00Z',
      },
      {
        id: '3',
        company_id: 'TOP',
        receipt_no: 'ANS-103',
        worker_name: 'عاملة 3',
        nationality: 'الفلبين',
        passport_number: 'PP3',
        recruitment_office_code: 'TOP',
        recruitment_office_name: 'توباز',
        handed_to_ansam_date: '2026-12-22',
        handed_to_ansam_time: '15:00',
        delivering_driver_name: 'Mansour',
        departure_city: 'الرياض',
        destination_city: 'الدمام',
        client_name: 'عميل 3',
        client_phone: '0500000003',
        ticket_cost_sar: 150,
        ansam_status: 'سلمها مكتب أنسام الرحيل للعميل',
        delivered_to_client_at: '2026-12-22 21:00',
        linked_schedule_id: '',
        notes: '',
        created_at: '2026-12-22T15:00:00Z',
      },
    ];

    const summary = computeAnsamOfficeAnalytics(sample);
    expect(summary.totalReceivedByAnsam).toBe(3);
    expect(summary.totalDeliveredByAnsam).toBe(2);
    expect(summary.inTransitWithAnsam).toBe(1);
    expect(summary.totalTicketCostSar).toBe(550);

    const safRow = summary.byRecruitmentOffice.find((o) => o.officeCode === 'SAF');
    expect(safRow?.totalReceivedByAnsam).toBe(2);
    expect(safRow?.totalDeliveredByAnsam).toBe(1);
    expect(safRow?.inTransitCount).toBe(1);

    const topRow = summary.byRecruitmentOffice.find((o) => o.officeCode === 'TOP');
    expect(topRow?.totalReceivedByAnsam).toBe(1);
    expect(topRow?.totalDeliveredByAnsam).toBe(1);
  });

  it('classifies vehicles into the 4 official categories and flags Insurance, MVPI, License & Waaie chip renewals', () => {
    const refDate = new Date('2026-12-22T00:00:00Z');
    const vehicles: FleetVehicleRecord[] = [
      {
        id: 'v1',
        company_id: 'DAR',
        vehicle_code: 'FLT-001',
        plate_number: 'أ ب ج 1111',
        vin_number: 'VIN1',
        make_model: 'تويوتا هايس',
        model_year: 2025,
        vehicle_type: 'حافلة / باص نقل',
        ownership_category: 'COMPANY',
        maintenance_scope: 'PETROMIN',
        bank_name: '',
        bank_contract_no: '',
        petromin_contract_no: 'PTR-1',
        insurance_company: 'التعاونية',
        insurance_policy_no: 'POL-1',
        insurance_type: 'شامل',
        insurance_expiry: '2027-08-01',
        mvpi_certificate_no: 'MV-1',
        mvpi_last_date: '2026-08-01',
        mvpi_expiry: '2027-08-01',
        license_serial_no: 'LIC-1',
        registration_type: 'حافلة خاصة',
        license_expiry: '2027-08-01',
        waaie_chip_number: 'WAAIE-1001',
        waaie_chip_status: 'نشطة',
        waaie_fuel_type: 'ديزل',
        waaie_monthly_limit_sar: 2500,
        waaie_consumed_month_sar: 1200,
        current_odometer_km: 19500,
        next_service_km: 20000,
        assigned_driver_email: 'm.soliman.driver@kas.sa',
        assigned_driver_name: 'محمود سليمان',
        assigned_driver_phone: '0540010066',
        status: 'نشطة بالخدمة',
        notes: '',
        created_at: '2026-12-22T00:00:00Z',
      },
      {
        id: 'v2',
        company_id: 'DAR',
        vehicle_code: 'FLT-002',
        plate_number: 'د هـ و 2222',
        vin_number: 'VIN2',
        make_model: 'هيونداي ستاريا',
        model_year: 2026,
        vehicle_type: 'فان عائلي / نقل عاملات',
        ownership_category: 'BANK',
        maintenance_scope: 'OUTSIDE_PETROMIN',
        bank_name: 'مصرف الراجحي',
        bank_contract_no: 'BNK-99',
        petromin_contract_no: '',
        insurance_company: 'بوبا / تكافل',
        insurance_policy_no: 'POL-2',
        insurance_type: 'شامل',
        insurance_expiry: '2026-12-30', // within 15 days -> needs renewal
        mvpi_certificate_no: '',
        mvpi_last_date: '',
        mvpi_expiry: '2026-12-10', // expired -> needs renewal
        license_serial_no: 'LIC-2',
        registration_type: 'نقل خاص',
        license_expiry: '2027-01-10', // within 30 days -> needs renewal
        waaie_chip_number: '',
        waaie_chip_status: 'تحتاج إصدار',
        waaie_fuel_type: 'بنزين 91',
        waaie_monthly_limit_sar: 1500,
        waaie_consumed_month_sar: 0,
        current_odometer_km: 12000,
        next_service_km: 20000,
        assigned_driver_email: 'm.rahman.driver@kas.sa',
        assigned_driver_name: 'Mansour',
        assigned_driver_phone: '0540010064',
        status: 'نشطة بالخدمة',
        notes: '',
        created_at: '2026-12-22T00:00:00Z',
      },
    ];

    const summary = computeFleetFourTierSummary(vehicles, refDate);
    expect(summary.totalVehicles).toBe(2);
    expect(summary.companyOwnedCount).toBe(1);
    expect(summary.bankFinancedCount).toBe(1);
    expect(summary.petrominScopeCount).toBe(1);
    expect(summary.outsidePetrominCount).toBe(1);
    expect(summary.insuranceNeedsRenewalCount).toBe(1);
    expect(summary.mvpiNeedsRenewalCount).toBe(1);
    expect(summary.licenseNeedsRenewalCount).toBe(1);
    expect(summary.waaieIssueCount).toBe(1);
    expect(summary.serviceDueByOdometerCount).toBe(1);

    expect(filterVehiclesByFourClassification(vehicles, 'COMPANY_OWNED')).toHaveLength(1);
    expect(filterVehiclesByFourClassification(vehicles, 'BANK_FINANCED')).toHaveLength(1);
    expect(filterVehiclesByFourClassification(vehicles, 'PETROMIN_SCOPE')).toHaveLength(1);
    expect(filterVehiclesByFourClassification(vehicles, 'OUTSIDE_PETROMIN')).toHaveLength(1);

    expect(evaluateDocumentExpiry('2026-12-10', refDate).urgency).toBe('EXPIRED');
    expect(evaluateDocumentExpiry('2026-12-30', refDate).urgency).toBe('URGENT_15_DAYS');
  });

  it('registers all 6 Movement & Fleet Arabic export schemas in SECTION_CONFIGS', () => {
    for (const key of [
      'arrival_flights_matrix',
      'movement_schedules',
      'ansam_intercity',
      'amyal_tickets',
      'fleet_vehicles',
      'fleet_maintenance',
    ]) {
      expect(SECTION_CONFIGS[key]).toBeDefined();
      expect(SECTION_CONFIGS[key].headers.length).toBeGreaterThanOrEqual(10);
    }
  });
});

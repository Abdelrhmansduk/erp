import { describe, it, expect, beforeEach } from 'vitest';
import {
  notificationPopupEngine,
} from './notificationPopupEngine';
import {
  evaluateOperationsSmartAlerts,
  buildOperationsMorningBriefingText,
} from './operationsSmartAlertsRadar';

describe('Smart Alerts Radar & Acoustic Sound Governance Engine', () => {
  beforeEach(() => {
    notificationPopupEngine.resetSoundPreferences();
  });

  it('should map notification types and priorities to the 4 distinct acoustic profiles', () => {
    expect(notificationPopupEngine.resolveAcousticProfile('success', 'micro')).toBe('micro');
    expect(notificationPopupEngine.resolveAcousticProfile('shelter', 'actionable')).toBe(
      'operations_bell'
    );
    expect(notificationPopupEngine.resolveAcousticProfile('musaned', 'actionable')).toBe(
      'sla_warning'
    );
    expect(notificationPopupEngine.resolveAcousticProfile('warning', 'critical')).toBe('critical');
    expect(notificationPopupEngine.resolveAcousticProfile('error', 'actionable')).toBe('critical');
  });

  it('should enforce quiet hours across midnight and allow critical escalation through cooldown', () => {
    notificationPopupEngine.updateSoundPreferences({
      quietHoursEnabled: true,
      quietStartHour: 18,
      quietEndHour: 7,
      cooldownMinutes: 240,
    });

    expect(notificationPopupEngine.isWithinQuietHours(new Date(2026, 11, 9, 21, 30))).toBe(true);
    expect(notificationPopupEngine.isWithinQuietHours(new Date(2026, 11, 9, 5, 15))).toBe(true);
    expect(notificationPopupEngine.isWithinQuietHours(new Date(2026, 11, 9, 11, 0))).toBe(false);

    const t0 = 1_700_000_000_000;
    // First non-critical trigger is allowed
    expect(notificationPopupEngine.shouldSuppressByCooldown('shelter-stay-W1', false, t0)).toBe(
      false
    );
    // Repeat non-critical within 4 hours is suppressed
    expect(
      notificationPopupEngine.shouldSuppressByCooldown('shelter-stay-W1', false, t0 + 30 * 60_000)
    ).toBe(true);
    // Escalation to critical breaks through cooldown once
    expect(
      notificationPopupEngine.shouldSuppressByCooldown('shelter-stay-W1', true, t0 + 45 * 60_000)
    ).toBe(false);
    // Repeat critical within same cooldown window is then suppressed
    expect(
      notificationPopupEngine.shouldSuppressByCooldown('shelter-stay-W1', true, t0 + 60 * 60_000)
    ).toBe(true);
  });

  it('should detect Shelter stay (3d/7d), Room occupancy (85%/100%), Deposits, SLA, Flights, and Complaints', () => {
    const nowIso = '2026-12-09T12:00:00';
    const result = evaluateOperationsSmartAlerts(
      {
        companyId: 'SAF',
        shelterRecords: [
          {
            id: 'SH-1',
            maid_name: 'MARIA SANTOS',
            shelter_location: 'دار إيواء الرياض',
            days_in_shelter: 8,
            catering_meals_count: 3,
            status: 'داخل الإيواء',
          },
          {
            id: 'SH-2',
            maid_name: 'AMINA HASSAN',
            shelter_location: 'دار إيواء الرياض',
            days_in_shelter: 4,
            catering_meals_count: 0,
            status: 'مرحلة الترحيل',
            unreconciled_deposits_count: 2,
          },
        ],
        shelterRooms: [
          { id: 'RM-1', room: 'جناح A-101', totalBeds: 10, occupied: 10 },
          { id: 'RM-2', room: 'جناح B-202', totalBeds: 10, occupied: 9 },
        ],
        contracts: [
          {
            id: 'C-1',
            contract_number: 'SAF-RC-101',
            client_name: 'فهد السبيعي',
            maid_name: 'GRACE OTIENO',
            stage: 'مساند',
            created_at: '2026-12-07T08:00:00Z',
          },
          {
            id: 'C-2',
            contract_number: 'SAF-RC-102',
            client_name: 'سعود الدوسري',
            maid_name: 'LENA CRUZ',
            stage: 'تفييز',
            created_at: '2026-09-10T08:00:00Z', // > 85 days
          },
          {
            id: 'C-3',
            contract_number: 'SAF-RC-103',
            client_name: 'عبدالله الشمري',
            maid_name: 'SITI NUR',
            stage: 'وصول',
            probation_days_elapsed: 84,
          },
        ],
        flights: [
          {
            id: 'FL-1',
            flight_number: 'SV-870',
            maid_name: 'ROSA LIM',
            client_name: 'ناصر القحطاني',
            flight_date: '2026-12-09',
            flight_time: '14:00',
            arrival_airport: 'مطار الملك خالد الدولي',
            status: 'مؤكد',
          },
        ],
        complaints: [
          {
            id: 'CMP-1',
            contract_number: 'SAF-RC-109',
            client_name: 'بدر الحربي',
            status: 'مفتوحة',
          },
        ],
      },
      {
        shelterEarlyDays: 3,
        shelterCriticalDays: 7,
        roomOccupancyWarningPct: 85,
        roleScope: 'all',
      },
      nowIso
    );

    expect(result.highestAcousticProfile).toBe('critical');
    expect(result.counters.prolongedShelterWorkers).toBe(2);
    expect(result.counters.highOccupancyRooms).toBe(2);
    expect(result.counters.pendingDelegations).toBe(1);
    expect(result.counters.overdueSlaContracts).toBeGreaterThanOrEqual(1);
    expect(result.counters.imminentFlights).toBe(1);
    expect(result.counters.probationClosingsOrCalls).toBe(1);
    expect(result.voiceBriefingAr).toContain('موجز العمليات والتنبيهات لهذا اليوم');

    // Verify roleScope filtering isolates shelter_ops alerts cleanly
    const shelterOnly = evaluateOperationsSmartAlerts(
      {
        companyId: 'SAF',
        shelterRecords: [
          {
            id: 'SH-1',
            maid_name: 'MARIA SANTOS',
            days_in_shelter: 8,
            status: 'داخل الإيواء',
          },
        ],
        contracts: [
          {
            id: 'C-1',
            contract_number: 'SAF-RC-101',
            client_name: 'فهد السبيعي',
            maid_name: 'GRACE OTIENO',
            stage: 'تفييز',
            created_at: '2026-09-10T08:00:00Z',
          },
        ],
      },
      { roleScope: 'shelter_ops' },
      nowIso
    );
    expect(shelterOnly.alerts.every((a) => a.roleScopes.includes('shelter_ops'))).toBe(true);
  });

  it('should generate a calm all-clear voice briefing when zero urgent counters exist', () => {
    const cleanText = buildOperationsMorningBriefingText({
      pendingDelegations: 0,
      overdueSlaContracts: 0,
      imminentFlights: 0,
      prolongedShelterWorkers: 0,
      highOccupancyRooms: 0,
      probationClosingsOrCalls: 0,
      criticalAlertsTotal: 0,
    });
    expect(cleanText).toContain('ضمن المهل النظامية المعتمدة');
  });
});

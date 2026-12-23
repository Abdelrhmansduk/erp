import { describe, expect, it } from 'vitest';
import {
  OFFICIAL_REFERENCE_CONTRACTS_MATRIX,
  buildExecutiveContractsReportSummary,
  classifyContractAgingBucket,
  cloneExecutiveMatrix,
  inferContractGender,
  parseContractsExcelRows,
  type ManagedActiveContractRecord,
} from '../contractManagementEngine';

describe('contractManagementEngine — 2,060 active contracts matrix, aging & Excel parser', () => {
  it('reproduces the exact 2,060-contract executive totals, percentages, company subtotals, and gender split', () => {
    const summary = buildExecutiveContractsReportSummary({
      mode: 'hybrid_baseline_plus_live',
      baselineMatrix: cloneExecutiveMatrix(OFFICIAL_REFERENCE_CONTRACTS_MATRIX),
      liveRecords: [],
    });

    expect(summary.grandTotal).toBe(2060);
    expect(summary.buckets.under_60).toBe(1355);
    expect(summary.buckets.under_60_pct).toBe(65.8);
    expect(summary.buckets.over_60).toBe(310);
    expect(summary.buckets.over_60_pct).toBe(15);
    expect(summary.buckets.over_90).toBe(372);
    expect(summary.buckets.over_90_pct).toBe(18.1);
    expect(summary.buckets.arrival_confirmation_required).toBe(23);
    expect(summary.buckets.arrival_confirmation_pct).toBe(1.1);

    // Gender totals: 1,107 male (53.7%) + 953 female (46.3%) = 2,060
    expect(summary.genderTotals.maleCount).toBe(1107);
    expect(summary.genderTotals.malePct).toBe(53.7);
    expect(summary.genderTotals.femaleCount).toBe(953);
    expect(summary.genderTotals.femalePct).toBe(46.3);

    // Chart descending sort: SAF (602), TOP (601), YAQ (551), DAR (306)
    expect(summary.chartSortedCompanies.map((c) => [c.companyId, c.companyTotal.total])).toEqual([
      ['SAF', 602],
      ['TOP', 601],
      ['YAQ', 551],
      ['DAR', 306],
    ]);
  });

  it('adds newly recorded delta contracts dynamically on top of the hybrid baseline', () => {
    const deltaRecord: ManagedActiveContractRecord = {
      id: 'SAF-AC-2026-0001',
      company_id: 'SAF',
      contract_number: 'SAF-AC-2026-0001',
      musaned_number: 'MSN-100001',
      client_name: 'فهد القحطاني',
      client_phone: '+966500000001',
      worker_name: 'سائق خاص',
      nationality: 'الهند',
      profession: 'سائق خاص',
      gender: 'male',
      contract_date: '2026-12-01',
      days_elapsed: 22,
      aging_bucket: 'under_60',
      stage: 'تفييز',
      arrival_confirmed: false,
      requires_arrival_confirmation: false,
      amount: 9200,
      external_office: 'NEW DELHI AGENCY',
      branch: 'فرع الرياض الرئيسي',
      source: 'manual_or_excel',
      include_in_hybrid_delta: true,
    };

    const summary = buildExecutiveContractsReportSummary({
      mode: 'hybrid_baseline_plus_live',
      baselineMatrix: cloneExecutiveMatrix(OFFICIAL_REFERENCE_CONTRACTS_MATRIX),
      liveRecords: [deltaRecord],
    });

    expect(summary.grandTotal).toBe(2061);
    expect(summary.buckets.under_60).toBe(1356);
    expect(summary.genderTotals.maleCount).toBe(1108);
  });

  it('infers contract gender from Arabic profession and classifies aging buckets accurately', () => {
    expect(inferContractGender({ profession: 'سائق خاص' })).toBe('male');
    expect(inferContractGender({ profession: 'عاملة منزلية' })).toBe('female');

    expect(classifyContractAgingBucket({ daysElapsed: 35 })).toBe('under_60');
    expect(classifyContractAgingBucket({ daysElapsed: 72 })).toBe('over_60');
    expect(classifyContractAgingBucket({ daysElapsed: 105 })).toBe('over_90');
    expect(
      classifyContractAgingBucket({
        daysElapsed: 80,
        requiresArrivalConfirmation: true,
        arrivalConfirmed: false,
      })
    ).toBe('arrival_confirmation_required');
  });

  it('parses both summary matrix Excel sheets and detailed contracts Excel sheets', () => {
    const matrixParsed = parseContractsExcelRows([
      {
        الشركة: 'شركة السفير الماسي للاستقدام',
        الجنس: 'رجالي',
        'أقل من 60 يوم': 218,
        'أكثر من 60 يوم': 54,
        'أكثر من 90 يوم': 32,
        'مطلوب تأكيد الوصول': 2,
      },
      {
        الشركة: '',
        الجنس: 'نسائي',
        'أقل من 60 يوم': 203,
        'أكثر من 60 يوم': 52,
        'أكثر من 90 يوم': 36,
        'مطلوب تأكيد الوصول': 5,
      },
    ]);
    expect(matrixParsed.kind).toBe('matrix');
    expect(matrixParsed.matrix?.SAF.male.under_60).toBe(218);
    expect(matrixParsed.matrix?.SAF.female.arrival_confirmation_required).toBe(5);

    const detailedParsed = parseContractsExcelRows(
      [
        {
          'رقم العقد': 'TOP-2026-991',
          الشركة: 'توباز',
          'اسم العميل': 'خالد العتيبي',
          المهنة: 'سائق خاص',
          'عدد الأيام': 95,
          المرحلة: 'تذكرة',
        },
      ],
      Date.parse('2026-12-23T10:00:00Z')
    );
    expect(detailedParsed.kind).toBe('detailed');
    expect(detailedParsed.contracts?.[0].company_id).toBe('TOP');
    expect(detailedParsed.contracts?.[0].gender).toBe('male');
    expect(detailedParsed.contracts?.[0].aging_bucket).toBe('over_90');
  });
});

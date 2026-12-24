import { describe, expect, it, beforeEach } from 'vitest';
import manifestJson from '../../../public/data/alsafeer-22-tables/manifest.json';
import { SIDEBAR_MENU } from '../../data/sidebarMenu';
import {
  SUBSIDIARY_META,
  calculateDelayAndCancellationPenalty,
  classifyStaleFollowupDays,
  computeComplaintColorEscalation,
  computeContractPricingWithManagerDiscount,
  computeTieredCommissionPayout,
  evaluateContractQualityScorecard,
  getApplicableMilestonesForNationality,
  importHistoricalArchiveRecords,
  issueCustomerWorkerSelectionLink,
  loadAdvancedRecruitmentSnapshot,
  readGlobalSelectionLinks,
  renderMustacheTemplate,
  tafqeetSarAr,
  type CommissionSliceRule,
} from '../advancedRecruitmentOperationsEngine';

describe('advancedRecruitmentOperationsEngine — 24 Enterprise Modules Suite', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  it('converts Saudi Riyal amounts and halalas to accurate Arabic Tafqeet', () => {
    expect(tafqeetSarAr(0)).toBe('صفر ريال سعودي فقط لا غير');
    expect(tafqeetSarAr(16808)).toContain('ستة عشر ألف');
    expect(tafqeetSarAr(16808)).toContain('ثمانمائة وثمانية ريال سعودي فقط لا غير');
    expect(tafqeetSarAr(125.35)).toContain('خمسة وثلاثون هللة فقط لا غير');
  });

  it('computes all 3 Manager Discount modes, non-taxable 133 gov fee, and gateway fees', () => {
    // 1. Discount on office fee reducing VAT proportionally
    const officeReducedVat = computeContractPricingWithManagerDiscount({
      baseOfferPriceSar: 14500,
      agentCostUsd: 2800, // 10,500 SAR
      managerDiscountMode: 'on_office_fee_reducing_vat',
      managerDiscountSar: 500,
      nonTaxableGovFeesSar: 133,
      paymentChannel: 'platform_sadad',
    });
    expect(officeReducedVat.taxableBaseSar).toBe(14000);
    expect(officeReducedVat.vatAmountSar).toBe(2100);
    expect(officeReducedVat.nonTaxableGovFeesSar).toBe(133);
    expect(officeReducedVat.paymentGatewayFeeSar).toBe(125.35);
    expect(officeReducedVat.netPayableByClientSar).toBe(16233);

    // 2. Discount on gross total without altering VAT base
    const grossDiscount = computeContractPricingWithManagerDiscount({
      baseOfferPriceSar: 14500,
      agentCostUsd: 2800,
      managerDiscountMode: 'on_gross_total',
      managerDiscountSar: 500,
      nonTaxableGovFeesSar: 133,
      paymentChannel: 'mada_pos',
    });
    expect(grossDiscount.vatAmountSar).toBe(2175);
    expect(grossDiscount.netPayableByClientSar).toBe(16308);
    // mada 0.8% of 16308 = 130.46 -> capped at 42 SAR
    expect(grossDiscount.paymentGatewayFeeSar).toBe(42);
  });

  it('returns 11 milestones including TESDA & OWWA for Philippines and 9 for other nationalities', () => {
    const ph = getApplicableMilestonesForNationality('الفلبين');
    expect(ph).toHaveLength(11);
    expect(ph).toContain('tesda_cert');
    expect(ph).toContain('owwa_cert');

    const et = getApplicableMilestonesForNationality('أثيوبيا');
    expect(et).toHaveLength(9);
    expect(et).not.toContain('tesda_cert');
  });

  it('classifies stale follow-up days into the 4 operational tiers', () => {
    expect(classifyStaleFollowupDays(5).tier).toBe('fresh');
    expect(classifyStaleFollowupDays(14).tier).toBe('blue_10_20');
    expect(classifyStaleFollowupDays(25).tier).toBe('green_21_30');
    expect(classifyStaleFollowupDays(35).tier).toBe('yellow_31_40');
    expect(classifyStaleFollowupDays(45).tier).toBe('red_41_plus');
  });

  it('evaluates 10/10 Efficiency & 10/10 Effectiveness contract quality scorecard', () => {
    const perfect = evaluateContractQualityScorecard({
      executionDays: 52,
      internalNonConformityCount: 0,
      directCostRatioPercent: 70,
      indirectCostRatioPercent: 15,
      complaintsCount: 0,
      clientSatisfactionPercent: 96,
      workerSatisfactionPercent: 94,
    });
    expect(perfect.efficiencyScore10).toBe(10);
    expect(perfect.effectivenessScore10).toBe(10);
    expect(perfect.overallPercent).toBe(100);
  });

  it('applies <6 days zero-fee cancellation exemption and >90-day delay penalty accurately', () => {
    const exemptUnder6Days = calculateDelayAndCancellationPenalty({
      contractTotalSar: 16000,
      paidAmountSar: 16000,
      daysSinceSigning: 5,
      isCancelled: true,
      cancelledBy: 'client',
    });
    expect(exemptUnder6Days.cancellationPenaltySar).toBe(0);
    expect(exemptUnder6Days.netRefundToClientSar).toBe(16000);

    const clientAfter20Days = calculateDelayAndCancellationPenalty({
      contractTotalSar: 10000,
      paidAmountSar: 10000,
      daysSinceSigning: 20,
      isCancelled: true,
      cancelledBy: 'client',
    });
    expect(clientAfter20Days.cancellationPenaltySar).toBe(800);
    expect(clientAfter20Days.netRefundToClientSar).toBe(9200);

    const officeDelay100Days = calculateDelayAndCancellationPenalty({
      contractTotalSar: 15000,
      paidAmountSar: 15000,
      daysSinceSigning: 100,
      slaLimitDays: 90,
      dailyDelayFineSar: 100,
      isCancelled: true,
      cancelledBy: 'office',
    });
    expect(officeDelay100Days.delayDays).toBe(10);
    expect(officeDelay100Days.delayPenaltySar).toBe(1000);
    expect(officeDelay100Days.netRefundToClientSar).toBe(16000);
  });

  it('renders Mustache merge tags, computes tiered commissions, and escalates 5/10-day cases', () => {
    const rendered = renderMustacheTemplate(
      'عقد {{ContractNumber}} للعميل {{CustomerName_Ar}} بقيمة {{TotalWithVat}}',
      {
        ContractNumber: 'SAF-901',
        CustomerName_Ar: 'خالد السبيعي',
        TotalWithVat: '16,808',
      }
    );
    expect(rendered).toBe('عقد SAF-901 للعميل خالد السبيعي بقيمة 16,808');

    const slices: CommissionSliceRule[] = [
      {
        id: 's1',
        companyId: 'SAF',
        employeeOrMarketerName: 'شريحة 1-15',
        roleKind: 'موظف استقدام',
        nationalityFilter: 'الكل',
        contractsFrom: 1,
        contractsTo: 15,
        amountPerContractSar: 75,
        isActive: true,
      },
      {
        id: 's2',
        companyId: 'SAF',
        employeeOrMarketerName: 'شريحة 16-35',
        roleKind: 'موظف استقدام',
        nationalityFilter: 'الكل',
        contractsFrom: 16,
        contractsTo: 35,
        amountPerContractSar: 120,
        isActive: true,
      },
    ];
    expect(computeTieredCommissionPayout(20, slices).totalCommissionSar).toBe(2400);

    expect(computeComplaintColorEscalation(3, false)).toBe('normal');
    expect(computeComplaintColorEscalation(6, false)).toBe('yellow_5_days');
    expect(computeComplaintColorEscalation(11, false)).toBe('red_10_days');
    expect(computeComplaintColorEscalation(15, true)).toBe('normal');
  });

  it('issues customer worker selection links and deduplicates historical archive imports', async () => {
    const link = issueCustomerWorkerSelectionLink({
      companyId: 'TOP',
      contractNumber: 'TOP-2026-501',
      clientName: 'محمد القحطاني',
      clientPhone: '0551122334',
      nationality: 'الفلبين',
      profession: 'عاملة منزلية',
      hideWorkerSalary: true,
    });
    expect(link.token.length).toBeGreaterThanOrEqual(16);
    expect(readGlobalSelectionLinks().some((l) => l.token === link.token)).toBe(true);

    const firstImport = await importHistoricalArchiveRecords({
      companyId: 'TOP',
      entityKind: 'clearances',
      rows: [
        { contractNumber: 'TOP-CLR-1', clientName: 'عميل أ', grossRevenueSar: 16808, agentCostSar: 10500 },
        { contractNumber: 'TOP-CLR-2', clientName: 'عميل ب', grossRevenueSar: 8500, agentCostSar: 3375 },
      ],
    });
    expect(firstImport.importedNew).toBe(2);
    expect(firstImport.skippedDuplicates).toBe(0);

    const duplicateRun = await importHistoricalArchiveRecords({
      companyId: 'TOP',
      entityKind: 'clearances',
      rows: [
        { contractNumber: 'TOP-CLR-1', clientName: 'عميل أ', grossRevenueSar: 16808, agentCostSar: 10500 },
      ],
    });
    expect(duplicateRun.importedNew).toBe(0);
    expect(duplicateRun.skippedDuplicates).toBe(1);
    expect(loadAdvancedRecruitmentSnapshot('TOP').contractClearances).toHaveLength(2);
  });

  it('verifies strict SAF-only isolation for Al-Safeer Al-Masi 22 normalized tables', () => {
    expect(SUBSIDIARY_META.SAF.crNumber).toBe('1010377741');
    expect(SUBSIDIARY_META.SAF.licenseNo).toBe('149');
    expect(SUBSIDIARY_META.SAF.vatNumber).toBe('300024238600003');

    expect(manifestJson.companyId).toBe('SAF');
    expect(manifestJson.exclusiveToCompany).toBe('SAF');
    expect(manifestJson.executiveMetrics.branchesCount).toBe(1);
    expect(manifestJson.executiveMetrics.foreignAgentsTotal).toBe(54);
    expect(manifestJson.totalTables).toBe(22);
    expect(manifestJson.totalRows).toBe(34395);
    expect(manifestJson.tables).toHaveLength(22);

    const sumRows = manifestJson.tables.reduce((acc, t) => acc + t.rowCount, 0);
    expect(sumRows).toBe(34395);

    const vaultItems = SIDEBAR_MENU.flatMap((s) => s.children || []).filter(
      (i) => i.href === 'alsafeer-22-vault'
    );
    expect(vaultItems.length).toBeGreaterThan(0);
    for (const item of vaultItems) {
      expect(item.exclusiveToCompany).toBe('SAF');
    }
  });
});

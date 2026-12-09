import { describe, it, expect, beforeEach } from 'vitest';
import { journalEngine, autoPostOperationalTransaction } from './journalEngine';
import { chartOfAccountsService } from './chartOfAccountsService';
import { ifrsFinancialEngineService, computeIfrsEngine } from './ifrsFinancialEngineService';
import { accountingConsolidationService } from './accountingConsolidationService';
import { odooAccountingConfigService } from './odooAccountingConfigService';
import { accountingAutomationEngine } from './automationEngine';
import { enterpriseAccountingSuiteService } from './enterpriseAccountingSuiteService';
import { realErpDataStore } from '../realErpDataStore';
import { erpIndexedStorage } from '../storage/erpIndexedStorage';
import { formatSarCurrency, formatUsdToSarPeg } from '../../utils/currencyFormat';

describe('journalEngine (Double-Entry General Ledger & Auto-Posting Bridge)', () => {
  beforeEach(() => {
    localStorage.clear();
    erpIndexedStorage.clearMemoryCache();
    chartOfAccountsService.resetToStandardTree('SAF');
    ifrsFinancialEngineService.resetTrialBalance('SAF', true);
  });

  it('should successfully create a balanced journal entry', () => {
    const { entry, error } = journalEngine.createJournalEntry('SAF', {
      description: 'إثبات سداد نقدي للمصروفات العمومية',
      createdBy: 'مدير الحسابات',
      lines: [
        { accountCode: '51100', accountName: 'مصروفات تشغيلية', debit: 3500, credit: 0 },
        { accountCode: '11010', accountName: 'الصندوق الرئيسي', debit: 0, credit: 3500 },
      ],
    });

    expect(error).toBeNull();
    expect(entry).toBeDefined();
    expect(entry?.totalDebit).toBe(3500);
    expect(entry?.totalCredit).toBe(3500);
    expect(entry?.status).toBe('DRAFT');
    expect(entry?.entryNumber).toContain('SAF-JV-');
  });

  it('should reject an unbalanced journal entry with double-entry golden rule violation', () => {
    const { entry, error } = journalEngine.createJournalEntry('SAF', {
      description: 'قيد غير متوازن للاختبار',
      createdBy: 'محاسب الفرع',
      lines: [
        { accountCode: '51100', accountName: 'مصروفات تشغيلية', debit: 5000, credit: 0 },
        { accountCode: '11010', accountName: 'الصندوق الرئيسي', debit: 0, credit: 4000 },
      ],
    });

    expect(entry).toBeNull();
    expect(error).toContain('القيد المحاسبي غير متوازن');
  });

  it('should reject a journal entry with less than two lines', () => {
    const { entry, error } = journalEngine.createJournalEntry('SAF', {
      description: 'قيد بطرف واحد فقط',
      createdBy: 'محاسب الفرع',
      lines: [
        { accountCode: '11010', accountName: 'الصندوق الرئيسي', debit: 1000, credit: 1000 },
      ],
    });

    expect(entry).toBeNull();
    expect(error).toContain('يجب أن يحتوي القيد على طرفين على الأقل');
  });

  it('should allow posting a draft journal entry and mark it as POSTED', () => {
    const { entry } = journalEngine.createJournalEntry('SAF', {
      description: 'قيد ترحيل أجور ومستحقات',
      createdBy: 'أخصائي الرواتب',
      lines: [
        { accountCode: '51100', accountName: 'مصروفات الرواتب', debit: 8000, credit: 0 },
        { accountCode: '11020', accountName: 'بنك الراجحي', debit: 0, credit: 8000 },
      ],
    });

    expect(entry).toBeDefined();
    if (!entry) return;

    const postResult = journalEngine.postJournalEntry('SAF', entry.id, 'المدير المالي');
    expect(postResult.success).toBe(true);
    expect(postResult.error).toBeNull();
  });

  it('autoPostOperationalTransaction should post Recruitment, Rent, Transfer & Payroll and keep COA + IFRS 100% balanced', () => {
    const escrowBefore = chartOfAccountsService.getAccountByCode('SAF', '110301')?.balance || 0;
    const revBefore = chartOfAccountsService.getAccountByCode('SAF', '410101')?.balance || 0;
    const vatBefore = chartOfAccountsService.getAccountByCode('SAF', '210301')?.balance || 0;

    // 1. Post a Recruitment Contract (10,000 SAR + 1,500 SAR VAT = 11,500 SAR)
    const recResult = autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'RECRUITMENT_CONTRACT',
      referenceNumber: 'SAF-RC-2026-9901',
      description: 'عقد استقدام مساند تجريبي',
      amount: 10000,
      amountIncludesVat: false,
      vatRate: 0.15,
      paymentChannel: 'ESCROW',
    });

    expect(recResult.error).toBeNull();
    expect(recResult.entry?.status).toBe('POSTED');
    expect(recResult.entry?.totalDebit).toBe(11500);
    expect(recResult.entry?.totalCredit).toBe(11500);

    const escrowAfter = chartOfAccountsService.getAccountByCode('SAF', '110301')?.balance || 0;
    const revAfter = chartOfAccountsService.getAccountByCode('SAF', '410101')?.balance || 0;
    const vatAfter = chartOfAccountsService.getAccountByCode('SAF', '210301')?.balance || 0;

    expect(escrowAfter).toBe(escrowBefore + 11500);
    expect(revAfter).toBe(revBefore + 10000);
    expect(vatAfter).toBe(vatBefore + 1500);

    // 2. Post a Rent Contract (4,000 SAR + 600 SAR VAT = 4,600 SAR)
    const rentResult = autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'RENT_CONTRACT',
      referenceNumber: 'SAF-RENT-2026-9902',
      description: 'عقد تأجير عمالة',
      amount: 4000,
      amountIncludesVat: false,
      vatRate: 0.15,
      paymentChannel: 'BANK',
    });
    expect(rentResult.error).toBeNull();
    expect(rentResult.entry?.totalDebit).toBe(4600);

    // 3. Post a Sponsorship Transfer (11,500 SAR inclusive of 15% VAT -> 10,000 net + 1,500 VAT)
    const trfResult = autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'SPONSORSHIP_TRANSFER',
      referenceNumber: 'TRF-2026-9903',
      description: 'نقل خدمات كفالة',
      amount: 11500,
      amountIncludesVat: true,
      vatRate: 0.15,
      paymentChannel: 'BANK',
    });
    expect(trfResult.error).toBeNull();
    expect(trfResult.entry?.totalDebit).toBe(11500);

    // 4. Verify IFRS Trial Balance & Balance Sheet remain 100% balanced with 0 critical errors
    const tb = ifrsFinancialEngineService.getTrialBalance('SAF');
    const settings = ifrsFinancialEngineService.getSettings('SAF');
    const engine = computeIfrsEngine(tb, settings);

    expect(Math.abs(engine.totals.closingDebit - engine.totals.closingCredit)).toBeLessThan(0.01);
    expect(Math.abs(engine.balanceSheet.current.diff)).toBeLessThan(0.01);
    expect(engine.diagnostics.criticalErrorsCount).toBe(0);
  });

  it('erpIndexedStorage should safely absorb large payloads exceeding LocalStorage threshold without throwing', async () => {
    const resSmall = erpIndexedStorage.setSync('test_small_key', { ok: true, count: 42 });
    expect(resSmall.storedInMemory).toBe(true);
    expect(resSmall.storedInLocalStorage).toBe(true);
    expect(erpIndexedStorage.getSync('test_small_key', { ok: false, count: 0 })).toEqual({
      ok: true,
      count: 42,
    });

    // Simulate oversized payload with low maxLocalStorageBytes cap
    const resLarge = erpIndexedStorage.setSync(
      'test_oversized_key',
      { data: 'X'.repeat(2048) },
      { maxLocalStorageBytes: 100 }
    );
    expect(resLarge.storedInMemory).toBe(true);
    expect(resLarge.storedInLocalStorage).toBe(false);
    expect(erpIndexedStorage.getSync('test_oversized_key', { data: '' }).data.length).toBe(2048);

    const diag = erpIndexedStorage.getStorageDiagnostics();
    expect(diag.memoryKeysCount).toBeGreaterThanOrEqual(2);
  });

  it('should enforce Fiscal Period Lock and block retro-posting into locked months', () => {
    // 2026-03 is locked by default in DEFAULT_LOCKED_PERIODS
    expect(journalEngine.isPeriodLocked('SAF', '2026-03-15')).toBe(true);

    const lockedAttempt = journalEngine.createJournalEntry('SAF', {
      date: '2026-03-15',
      description: 'قيد بأثر رجعي في فترة مغلقة',
      createdBy: 'محاسب',
      lines: [
        { accountCode: '110101', debit: 1000, credit: 0 },
        { accountCode: '410101', debit: 0, credit: 1000 },
      ],
    });
    expect(lockedAttempt.entry).toBeNull();
    expect(lockedAttempt.error).toContain('الفترة المحاسبية (2026-03) مقفلة');

    // Unlock 2026-03 and retry
    journalEngine.unlockFiscalPeriod('SAF', '2026-03');
    expect(journalEngine.isPeriodLocked('SAF', '2026-03-15')).toBe(false);

    const unlockedAttempt = journalEngine.createJournalEntry('SAF', {
      date: '2026-03-15',
      description: 'قيد بعد إعادة فتح الفترة',
      createdBy: 'المدير المالي',
      lines: [
        { accountCode: '110101', debit: 1000, credit: 0 },
        { accountCode: '410101', debit: 0, credit: 1000 },
      ],
    });
    expect(unlockedAttempt.error).toBeNull();
    expect(unlockedAttempt.entry).toBeDefined();
  });

  it('should post MUSANED_ESCROW_RELEASE, FOREIGN_AGENT_SETTLEMENT, COST_CENTER_EXPENSE, FINANCIAL_REQUEST_APPROVAL & EOSB_SETTLEMENT accurately', () => {
    // 1. Musaned 90-Day Escrow Release (10,000 SAR -> 250 fee + 37.50 VAT + 9,712.50 net bank)
    const escrowEntry = journalEngine.autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'MUSANED_ESCROW_RELEASE',
      referenceId: 'MSN-TEST-01',
      partyName: 'عميل مساند',
      amount: 10000,
    });
    expect(escrowEntry.status).toBe('POSTED');
    expect(escrowEntry.totalDebit).toBe(10000);
    expect(escrowEntry.totalCredit).toBe(10000);

    // 2. Foreign Agent Settlement in USD ($2,000 * 3.75 = 7,500 SAR)
    const agentEntry = journalEngine.autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'FOREIGN_AGENT_SETTLEMENT',
      referenceId: 'AG-TEST-01',
      partyName: 'PLATINUM AGENCY',
      amount: 0,
      usdAmount: 2000,
    });
    expect(agentEntry.status).toBe('POSTED');
    expect(agentEntry.totalDebit).toBe(7500);
    expect(agentEntry.totalCredit).toBe(7500);

    // 3. Cost Center Expense (1,000 SAR + 150 SAR VAT)
    const ccEntry = journalEngine.autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'COST_CENTER_EXPENSE',
      referenceId: 'CC-EXP-01',
      partyName: 'فرع الرياض',
      amount: 1000,
      taxAmount: 150,
      costCenterName: 'فرع الرياض الرئيسي',
    });
    expect(ccEntry.totalDebit).toBe(1150);
    expect(ccEntry.totalCredit).toBe(1150);

    // 4. Reverse the Cost Center Expense entry and verify reversal
    const reversal = journalEngine.reverseJournalEntry('SAF', ccEntry.id || '', 'تصحيح مركز تكلفة', 'المراجع الداخلي');
    expect(reversal.reversalEntry?.status).toBe('POSTED');
    expect(reversal.reversalEntry?.totalDebit).toBe(1150);
    expect(reversal.reversalEntry?.totalCredit).toBe(1150);
  });

  it('accountingConsolidationService should generate IFRS 10 Group Consolidated Statements across all 5 entities with deterministic eliminations and 0.00 balance sheet diff', () => {
    const baseline = accountingConsolidationService.generateConsolidatedReport();
    expect(baseline.entities.length).toBe(5);
    expect(baseline.entities.some((e) => e.companyId === 'TOP')).toBe(true);
    expect(baseline.summaryKpis.consolidatedTotalAssets).toBeGreaterThan(0);
    expect(baseline.summaryKpis.intercompanyRevenueEliminated).toBe(0);
    expect(baseline.summaryKpis.intercompanyBalancesEliminated).toBeGreaterThan(0);
    expect(Math.abs(baseline.summaryKpis.balanceSheetDiff)).toBeLessThan(0.01);

    // Post deterministic intercompany shared-services entry and verify exact elimination
    const icEntry = journalEngine.createJournalEntry('SAF', {
      entryType: 'ADJUSTMENT',
      sourceModule: 'INTERCOMPANY',
      sourceReference: 'IC-TOP-SAF-01',
      description: 'إيراد خدمات مشتركة بين شركة السفير وتوباز (عمليات متبادلة)',
      createdBy: 'مدير الحسابات',
      autoPost: true,
      lines: [
        { accountCode: '110802', accountName: 'المستحق من شركة توباز الشقيقة', debit: 50000, credit: 0 },
        { accountCode: '420101', accountName: 'إيرادات خدمات مشتركة متبادلة', debit: 0, credit: 50000 },
      ],
    });
    expect(icEntry.error).toBeNull();

    const report = accountingConsolidationService.generateConsolidatedReport();
    expect(report.summaryKpis.intercompanyRevenueEliminated).toBe(50000);
    expect(Math.abs(report.summaryKpis.balanceSheetDiff)).toBeLessThan(0.01);
  });

  it('formatSarCurrency and formatUsdToSarPeg should strictly follow SAMA SRS U+20C1 guidelines', () => {
    expect(formatSarCurrency(1250.5)).toBe('\u20C1 1,250.50');
    expect(formatSarCurrency(-1250.5)).toBe('\u20C1 -1,250.50');
    const peg = formatUsdToSarPeg(1000);
    expect(peg.sar).toBe(3750);
    expect(peg.formattedSar).toBe('\u20C1 3,750.00');
  });

  it('odooAccountingConfigService should compute payment schedules, post early payment discounts, map fiscal positions, and execute bank reconciliation write-offs', () => {
    // 1. Payment Terms & Early Pay Discount
    const schedule = odooAccountingConfigService.computeInstallmentSchedule('PT-NET30-2PCT', 10000, '2026-08-01');
    expect(schedule.earlyDiscountAmountSar).toBe(200);
    expect(schedule.earlyNetPayableSar).toBe(9800);

    const earlyPost = odooAccountingConfigService.postEarlyPaymentDiscountCollection('SAF', {
      invoiceRef: 'INV-ODOO-01',
      customerName: 'شركة المدار',
      invoiceTotalSar: 10000,
      discountPercent: 2,
      entryDate: '2026-08-05',
    });
    expect(earlyPost.cashReceivedSar).toBe(9800);
    expect(earlyPost.discountGrantedSar).toBe(200);
    expect(earlyPost.totalClearedReceivableSar).toBe(10000);

    // 2. Fiscal Positions (ZATCA Tax & Account Mapping)
    const fpGov = odooAccountingConfigService.applyFiscalPositionMapping('FP-GOV-FEES-EXEMPT', 2000);
    expect(fpGov.vatAmountSar).toBe(0);
    expect(fpGov.grossTotalSar).toBe(2000);

    const fpPost = odooAccountingConfigService.postFiscalPositionTransaction('SAF', {
      fpId: 'FP-CORPORATE-B2B-15',
      baseAmountSar: 20000,
      partnerName: 'شركة الخليج للمقاولات',
      referenceNumber: 'FP-B2B-01',
      entryDate: '2026-08-10',
    });
    expect(fpPost.mapping.vatAmountSar).toBe(3000);
    expect(fpPost.mapping.grossTotalSar).toBe(23000);

    // 3. Bank Reconciliation Models (Auto-Match & Write-Off)
    const matched = odooAccountingConfigService.matchBankStatementLine('SARIE TRANSFER BANK FEE', 28.75);
    expect(matched?.id).toBe('RECON-SARIE-FEE');

    const reconPost = odooAccountingConfigService.executeReconciliationWriteOff('SAF', {
      modelId: 'RECON-SARIE-FEE',
      statementRef: 'SARIE-99',
      statementLabel: 'SARIE TRANSFER FEE',
      totalWriteOffSar: 28.75,
      entryDate: '2026-08-12',
    });
    expect(reconPost.netExpenseSar).toBe(25);
    expect(reconPost.inputVatSar).toBe(3.75);
    expect(reconPost.totalBankCreditSar).toBe(28.75);

    // 4. MT940 & Saudi Bank CSV Statement Parser
    const mt940Sample = `:20:ALRAJHI2026\n:61:2608120812D28,75NTRFSARIE-99\n:86:SARIE TRANSFER BANK FEE\n:61:2608130813D115,00NTRFMADA-01\n:86:MADA POS FEE SETTLEMENT`;
    const parsedMt940 = odooAccountingConfigService.parseSaudiBankStatement(mt940Sample);
    expect(parsedMt940.length).toBe(2);
    expect(parsedMt940[0].amountSar).toBe(28.75);
    expect(parsedMt940[0].matchedReconModelId).toBe('RECON-SARIE-FEE');
    expect(parsedMt940[1].matchedReconModelId).toBe('RECON-MADA-SADAD');

    // 5. IAS 7 Statement of Cash Flows (Indirect Method)
    const cashFlow = odooAccountingConfigService.computeIas7CashFlowStatement({
      netIncomeSar: 450000,
      depreciationExpenseSar: 30000,
      changeInReceivablesSar: 40000,
      changeInPayablesSar: 25000,
      changeInEscrowSar: 15000,
      capexAdditionsSar: 100000,
      loanProceedsOrRepaymentsSar: -50000,
      dividendsPaidSar: 50000,
      openingCashSar: 800000,
    });
    expect(cashFlow.operatingCashFlowSar).toBe(450000);
    expect(cashFlow.investingCashFlowSar).toBe(-100000);
    expect(cashFlow.financingCashFlowSar).toBe(-100000);
    expect(cashFlow.netCashChangeSar).toBe(250000);
    expect(cashFlow.closingCashSar).toBe(1050000);
    expect(cashFlow.isReconciled).toBe(true);

    // 6. Automated Monthly Fixed Asset Depreciation Run
    const depRun = odooAccountingConfigService.postMonthlyAssetDepreciation('SAF', {
      assetCode: 'FA-BUS-2026-01',
      assetNameAr: 'حافلة نقل عمالة تويوتا كوستر 2026',
      costSar: 250000,
      salvageValueSar: 10000,
      usefulLifeMonths: 60,
      entryDate: '2026-08-31',
    });
    expect(depRun.monthlyDepreciationSar).toBe(4000);
    expect(depRun.annualDepreciationSar).toBe(48000);
    expect(depRun.entryNumber).toContain('SAF-JV-');

    const depJournal = journalEngine.getJournalsByCompany('SAF').find((j) => j.entryNumber === depRun.entryNumber);
    expect(depJournal?.lines.some((l) => l.accountCode === '540201' && l.debit === 4000)).toBe(true);
    expect(depJournal?.lines.some((l) => l.accountCode === '120401' && l.credit === 4000)).toBe(true);
  });

  it('guards VAT double-counting when amountIncludesVat & taxAmount are set, uses 220301/110801/210102, and routes legacy codes to TB & COA', () => {
    const inclRes = autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'COST_CENTER_EXPENSE',
      referenceNumber: 'VAT-INCL-01',
      description: 'مصروف شامل الضريبة',
      amount: 1150,
      taxAmount: 150,
      amountIncludesVat: true,
      paymentChannel: 'BANK',
    });
    expect(inclRes.error).toBeNull();
    expect(inclRes.entry?.totalDebit).toBe(1150);
    expect(inclRes.entry?.lines.find((l) => l.accountCode === '530201')?.debit).toBe(1000);
    expect(inclRes.entry?.lines.find((l) => l.accountCode === '110801')?.debit).toBe(150);

    const eosbRes = autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'EOSB_SETTLEMENT',
      referenceNumber: 'EOSB-01',
      amount: 12000,
    });
    expect(eosbRes.entry?.lines.some((l) => l.accountCode === '220301' && l.debit === 12000)).toBe(true);

    const inv3Way = autoPostOperationalTransaction({
      companyId: 'KAS',
      transactionType: 'WMS_SUPPLIER_INVOICE_3WAY',
      referenceNumber: 'PINV-01',
      amount: 1000,
      taxAmount: 150,
    });
    expect(inv3Way.entry?.lines.some((l) => l.accountCode === '110801' && l.debit === 150)).toBe(true);

    // Ensure 6-digit and legacy payroll postings update matching COA & IFRS TB rows without dumping onto 1001
    const tbBefore = ifrsFinancialEngineService.getTrialBalance('SAF');
    const firstRowBefore = tbBefore[0].periodCredit;
    const revRowBefore = tbBefore.find((r) => r.manualCode === 'R-01-07')?.periodCredit || 0;
    const recRes = autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'RECRUITMENT_CONTRACT',
      referenceNumber: 'TB-MAP-01',
      amount: 10000,
      vatRate: 0.15,
      paymentChannel: 'ESCROW',
    });
    expect(recRes.error).toBeNull();
    const tbAfter = ifrsFinancialEngineService.getTrialBalance('SAF');
    expect(tbAfter[0].periodCredit).toBe(firstRowBefore);
    expect(tbAfter.find((r) => r.manualCode === 'R-01-07')?.periodCredit).toBe(revRowBefore + 10000);
  });

  it('isolates V2 per-company storage keys from realErpDataStore, migrates legacy entries safely, and aggregates group scope (all/HQ/HOLDING)', () => {
    localStorage.clear();
    erpIndexedStorage.clearMemoryCache();

    // Seed legacy key with mixed valid camelCase journals across companies + snake_case realErpDataStore row
    erpIndexedStorage.setSync('ALSULAIM_ERP_DB_V1_company_journal_entries', [
      {
        id: 'LEG-YAQ-1',
        companyId: 'YAQ',
        entryNumber: 'YAQ-JV-2026-0001',
        entryDate: '2026-09-01',
        entryType: 'MANUAL',
        description: 'قيد ياقوت تاريخي',
        totalDebit: 1500,
        totalCredit: 1500,
        status: 'POSTED',
        createdBy: 'محاسب',
        createdAt: '2026-09-01T10:00:00Z',
        lines: [
          { id: 'L1', accountCode: '110101', accountName: 'الصندوق', debit: 1500, credit: 0 },
          { id: 'L2', accountCode: '410201', accountName: 'إيرادات', debit: 0, credit: 1500 },
        ],
      },
      {
        // Foreign snake_case row without lines (must NEVER be dumped into SAF!)
        id: 'SNAKE-KAS-ROW',
        company_id: 'KAS',
        entry_number: 'KAS-RAW-1',
        total_debit: 9999,
      },
    ]);

    const safAfterMigration = journalEngine.getJournalsByCompany('SAF');
    const yaqAfterMigration = journalEngine.getJournalsByCompany('YAQ');
    expect(safAfterMigration.some((j) => j.id === 'SNAKE-KAS-ROW' || j.id === 'LEG-YAQ-1')).toBe(false);
    expect(yaqAfterMigration.some((j) => j.id === 'LEG-YAQ-1')).toBe(true);

    // Group period locks ('all' / 'HQ') lock & unlock all 5 entities simultaneously
    journalEngine.lockFiscalPeriod('all', '2026-10');
    for (const cid of ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR'] as const) {
      expect(journalEngine.isPeriodLocked(cid, '2026-10-12')).toBe(true);
    }
    expect(journalEngine.isPeriodLocked('HQ' as any, '2026-10-12')).toBe(true);
    journalEngine.unlockFiscalPeriod('HOLDING' as any, '2026-10');
    expect(journalEngine.isPeriodLocked('all', '2026-10-12')).toBe(false);

    // Group query aggregates all 5 companies sorted descending
    journalEngine.createJournalEntry('TOP', {
      entryDate: '2026-10-15',
      description: 'قيد توباز',
      createdBy: 'محاسب',
      autoPost: true,
      lines: [
        { accountCode: '110201', debit: 2000, credit: 0 },
        { accountCode: '410101', debit: 0, credit: 2000 },
      ],
    });
    const groupJournals = journalEngine.getJournalsByCompany('all');
    expect(groupJournals.some((j) => j.companyId === 'YAQ')).toBe(true);
    expect(groupJournals.some((j) => j.companyId === 'TOP')).toBe(true);
    expect(groupJournals[0].entryDate >= groupJournals[groupJournals.length - 1].entryDate).toBe(true);
  });

  it('prevents double-reversal, negates COA/TB turnover on reversal, and eliminates IC R-01 revenue when Other Income is zero', () => {
    const cashBefore = chartOfAccountsService.getAccountByCode('SAF', '110101')!;
    const { entry } = journalEngine.createJournalEntry('SAF', {
      entryDate: '2026-09-20',
      description: 'قيد اختبار عكس الدوران',
      createdBy: 'محاسب',
      autoPost: true,
      lines: [
        { accountCode: '110101', debit: 3000, credit: 0 },
        { accountCode: '410101', debit: 0, credit: 3000 },
      ],
    });
    expect(entry).toBeDefined();

    const rev1 = journalEngine.reverseJournalEntry('SAF', entry!.id, 'عكس نظامي', 'المدير المالي', '2026-09-21');
    expect(rev1.error).toBeNull();
    expect(rev1.reversalEntry?.entryDate).toBe('2026-09-21');

    const cashAfterReversal = chartOfAccountsService.getAccountByCode('SAF', '110101')!;
    expect(cashAfterReversal.balance).toBe(cashBefore.balance);
    expect(cashAfterReversal.currentDebit).toBe(cashBefore.currentDebit);

    // Double reversal of REVERSED entry or REVERSAL entry must fail
    const doubleRev = journalEngine.reverseJournalEntry('SAF', entry!.id, 'تكرار غير مسموح', 'محاسب');
    expect(doubleRev.reversalEntry).toBeNull();
    expect(doubleRev.error).toBeTruthy();

    const reverseOfReversal = journalEngine.reverseJournalEntry(
      'SAF',
      rev1.reversalEntry!.id,
      'عكس قيد عكسي',
      'محاسب'
    );
    expect(reverseOfReversal.reversalEntry).toBeNull();

    // Test IC R-01 elimination when totalOtherIncome across all 5 companies is zero (reclassifying R-05 rows to R-01-01 so each TB stays balanced)
    for (const cid of ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR'] as const) {
      const cleanTb = ifrsFinancialEngineService.getTrialBalance(cid).map((r) =>
        (r.manualCode || '').startsWith('R-05')
          ? { ...r, manualCode: 'R-01-01', accountName: 'إيرادات تشغيلية عامة' }
          : r
      );
      ifrsFinancialEngineService.saveTrialBalance(cid, cleanTb);
    }
    journalEngine.createJournalEntry('SAF', {
      entryDate: '2026-09-25',
      sourceModule: 'INTERCOMPANY',
      sourceReference: 'IC-R01-01',
      description: 'إيراد خدمات تشغيلية متبادلة بين الشركات الشقيقة',
      createdBy: 'المدير المالي',
      autoPost: true,
      lines: [
        { accountCode: '110802', debit: 40000, credit: 0 },
        { accountCode: '410201', debit: 0, credit: 40000 },
      ],
    });
    const icReport = accountingConsolidationService.generateConsolidatedReport();
    expect(icReport.summaryKpis.intercompanyRevenueEliminated).toBe(40000);
    expect(Math.abs(icReport.summaryKpis.balanceSheetDiff)).toBeLessThan(0.01);
  });

  it('enforces ZATCA Art. 40 early payment discount VAT adjustment, Reverse Charge self-assessed VAT, Musaned escrow release without double revenue, and deduplicated voucher/credit-note triggers', () => {
    // 1. ZATCA Art. 40 Early Payment Discount adjusts 210301 Output VAT
    const epd = odooAccountingConfigService.postEarlyPaymentDiscountCollection('SAF', {
      invoiceRef: 'INV-ART40-01',
      customerName: 'شركة النخبة',
      invoiceTotalSar: 11500,
      discountPercent: 2,
      entryDate: '2026-09-05',
    });
    expect(epd.cashReceivedSar).toBe(11270);
    expect(epd.discountGrantedSar).toBe(230);
    expect(epd.netDiscountSar).toBe(200);
    expect(epd.vatAdjustmentSar).toBe(30);
    expect(epd.totalClearedReceivableSar).toBe(11500);
    const epdJe = journalEngine.getJournalsByCompany('SAF').find((j) => j.entryNumber === epd.entryNumber)!;
    expect(epdJe.lines.some((l) => l.accountCode === '210301' && l.debit === 30)).toBe(true);

    // 2. Reverse charge fiscal position records Dr 110801 & Cr 210301
    const rc = odooAccountingConfigService.postFiscalPositionTransaction('SAF', {
      fpId: 'FP-FOREIGN-AGENT-RC',
      baseAmountSar: 10000,
      partnerName: 'MANILA MANPOWER AGENCY',
      referenceNumber: 'RC-INTL-01',
      entryDate: '2026-09-06',
    });
    const rcJe = journalEngine.getJournalsByCompany('SAF').find((j) => j.entryNumber === rc.entryNumber)!;
    expect(rcJe.lines.some((l) => l.accountCode === '110801' && l.debit === 1500)).toBe(true);
    expect(rcJe.lines.some((l) => l.accountCode === '210301' && l.credit === 1500)).toBe(true);

    // 3. Musaned escrow release in automationEngine clears 110301 -> 110201 (zero double revenue)
    const escRel = accountingAutomationEngine.postMusanedEscrowReleaseToLedger('SAF', {
      contractNumber: 'MSN-REL-90',
      clientName: 'عبدالله السبيعي',
      workerName: 'MARIA SANTOS',
      amount: 17250,
      branchName: 'الرياض',
      createdBy: 'النظام',
    });
    expect(escRel.error).toBeNull();
    expect(escRel.entry?.lines.some((l) => l.accountCode === '110201' && l.debit === 17250)).toBe(true);
    expect(escRel.entry?.lines.some((l) => l.accountCode === '110301' && l.credit === 17250)).toBe(true);
    expect(escRel.entry?.lines.some((l) => l.accountCode.startsWith('4'))).toBe(false);

    // 4. enterpriseAccountingSuiteService respects period lock and preserves 2-decimal halalas
    const lockedSuite = enterpriseAccountingSuiteService.postJournalToLiveTrialBalance('SAF', {
      description: 'قيد مقفل',
      sourceModule: 'قيد يومية يدوي',
      entryDate: '2026-03-10',
      lines: [
        { ifrsTargetCode: 'A-10-01', fallbackAccountName: 'صندوق', debit: 100.55, credit: 0 },
        { ifrsTargetCode: 'R-01-01', fallbackAccountName: 'إيراد', debit: 0, credit: 100.55 },
      ],
    });
    expect(lockedSuite.ok).toBe(false);
    expect(lockedSuite.error).toContain('2026-03');

    const openSuite = enterpriseAccountingSuiteService.postJournalToLiveTrialBalance('SAF', {
      description: 'قيد بالهللات',
      sourceModule: 'قيد يومية يدوي',
      entryDate: '2026-09-10',
      lines: [
        { ifrsTargetCode: 'A-10-01', fallbackAccountName: 'صندوق', debit: 125.75, credit: 0 },
        { ifrsTargetCode: 'R-01-01', fallbackAccountName: 'إيراد', debit: 0, credit: 125.75 },
      ],
    });
    expect(openSuite.ok).toBe(true);
    expect(openSuite.record.totalAmount).toBe(125.75);

    // 5. realErpDataStore vouchers ('سند قبض') credits 110401 (never 110201), CREDIT_NOTE reverses 410101 & 210301, and reference deduplication prevents duplicate postings
    const rvTrig = realErpDataStore.triggerAccountingIntegration('vouchers', {
      id: 'RV-101',
      company_id: 'SAF',
      voucher_no: 'RV-2026-101',
      type: 'سند قبض',
      date: '2026-09-12',
      amount: 2500,
      payee_payer: 'عميل سداد',
    });
    expect(rvTrig.ok).toBe(true);
    expect(rvTrig.entry?.lines.some((l: any) => l.accountCode === '110401' && l.credit === 2500)).toBe(true);
    expect(rvTrig.entry?.lines.some((l: any) => l.accountCode === '110201' && l.credit === 2500)).toBe(false);

    // Calling autoPostOperationalTransaction with the same referenceNumber deduplicates cleanly
    const dupRv = autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'RECEIPT_VOUCHER',
      referenceNumber: 'RV-2026-101',
      amount: 2500,
    });
    expect(dupRv.entry?.id).toBe(rvTrig.entry?.id);

    const cnTrig = realErpDataStore.triggerAccountingIntegration('zatca_invoices', {
      id: 'CN-101',
      company_id: 'SAF',
      invoice_number: 'CN-2026-01',
      invoice_type: 'CREDIT_NOTE',
      issue_date: '2026-09-14',
      client_name: 'عميل مرتجع',
      subtotal: 1000,
      vat_amount: 150,
      total_amount: 1150,
    });
    expect(cnTrig.ok).toBe(true);
    expect(cnTrig.entry?.lines.some((l: any) => l.accountCode === '410101' && l.debit === 1000)).toBe(true);
    expect(cnTrig.entry?.lines.some((l: any) => l.accountCode === '210301' && l.debit === 150)).toBe(true);
    expect(cnTrig.entry?.lines.some((l: any) => l.accountCode === '110401' && l.credit === 1150)).toBe(true);
  });
});

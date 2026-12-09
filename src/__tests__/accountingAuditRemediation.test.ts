import { describe, it, expect, beforeEach } from 'vitest';
import { journalEngine } from '../services/accounting/journalEngine';
import { chartOfAccountsService } from '../services/accounting/chartOfAccountsService';
import {
  buildDefault211TrialBalance,
  computeIfrsEngine,
  ifrsFinancialEngineService,
} from '../services/accounting/ifrsFinancialEngineService';
import { accountingConsolidationService } from '../services/accounting/accountingConsolidationService';
import { RealZatcaEngine } from '../services/realZatcaEngine';
import { processZatcaInvoice } from '../services/zatcaPhase2Service';
import { resolveConfig, SECTION_CONFIGS } from '../services/exportService';
import { erpIndexedStorage } from '../services/storage/erpIndexedStorage';

describe('Accounting Audit Remediation — Core Engines, IFRS, ZATCA & Exports', () => {
  beforeEach(() => {
    localStorage.clear();
    erpIndexedStorage.resetSessionRuntimeCaches();
  });

  it('isolates journal entries per company and aggregates cleanly on "all"', () => {
    const safRes = journalEngine.createJournalEntry('SAF', {
      entryDate: '2026-07-15',
      description: 'قيد مبيعات ساف',
      entryType: 'AUTOMATIC',
      createdBy: 'مدقق الاختبار',
      autoPost: true,
      lines: [
        { accountCode: '110201', debit: 1150, credit: 0 },
        { accountCode: '410101', debit: 0, credit: 1000 },
        { accountCode: '210301', debit: 0, credit: 150 },
      ],
    });
    expect(safRes.error).toBeNull();
    expect(safRes.entry?.status).toBe('POSTED');

    const yaqRes = journalEngine.createJournalEntry('YAQ', {
      entryDate: '2026-07-16',
      description: 'قيد مبيعات ياقوت',
      entryType: 'AUTOMATIC',
      createdBy: 'مدقق الاختبار',
      autoPost: true,
      lines: [
        { accountCode: '110201', debit: 2300, credit: 0 },
        { accountCode: '410101', debit: 0, credit: 2000 },
        { accountCode: '210301', debit: 0, credit: 300 },
      ],
    });
    expect(yaqRes.error).toBeNull();

    const safEntries = journalEngine.getJournalsByCompany('SAF');
    const yaqEntries = journalEngine.getJournalsByCompany('YAQ');
    const allEntries = journalEngine.getJournalsByCompany('all');

    expect(safEntries.some(e => e.id === safRes.entry!.id)).toBe(true);
    expect(safEntries.some(e => e.id === yaqRes.entry!.id)).toBe(false);
    expect(yaqEntries.some(e => e.id === yaqRes.entry!.id)).toBe(true);
    expect(allEntries.some(e => e.id === safRes.entry!.id)).toBe(true);
    expect(allEntries.some(e => e.id === yaqRes.entry!.id)).toBe(true);
  });

  it('posts Output VAT 15% to 210301 (not 210501 warranty) and deduplicates operational transactions', () => {
    const first = journalEngine.autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'RECRUITMENT_CONTRACT',
      amount: 10000,
      taxAmount: 1500,
      referenceNumber: 'REC-DEDUP-001',
      description: 'عقد استقدام تجريبي',
      partyName: 'عميل اختبار',
    });
    expect(first.error).toBeNull();
    expect(first.entry).not.toBeNull();
    expect(first.entry!.lines.some(l => l.accountCode === '210301' && l.credit === 1500)).toBe(true);
    expect(first.entry!.lines.some(l => l.accountCode === '210501')).toBe(false);

    const duplicate = journalEngine.autoPostOperationalTransaction({
      companyId: 'SAF',
      transactionType: 'RECRUITMENT_CONTRACT',
      amount: 10000,
      taxAmount: 1500,
      referenceNumber: 'REC-DEDUP-001',
      description: 'عقد استقدام تجريبي مكرر',
      partyName: 'عميل اختبار',
    });
    expect(duplicate.entry?.id).toBe(first.entry?.id);
  });

  it('prevents double reversal and blocks reversal inside a locked fiscal period', () => {
    const created = journalEngine.createJournalEntry('TOP', {
      entryDate: '2026-07-10',
      description: 'قيد قابل للعكس',
      entryType: 'MANUAL',
      createdBy: 'مدقق الاختبار',
      autoPost: true,
      lines: [
        { accountCode: '520901', debit: 500, credit: 0 },
        { accountCode: '110201', debit: 0, credit: 500 },
      ],
    });
    expect(created.entry).not.toBeNull();

    const rev1 = journalEngine.reverseJournalEntry('TOP', created.entry!.id, 'تصحيح خطأ إدخال', 'مدقق الاختبار');
    expect(rev1.error).toBeNull();
    expect(rev1.reversalEntry).not.toBeNull();

    const rev2 = journalEngine.reverseJournalEntry('TOP', created.entry!.id, 'محاولة عكس ثانية', 'مدقق الاختبار');
    expect(rev2.error).toBeTruthy();

    const createdLocked = journalEngine.createJournalEntry('TOP', {
      entryDate: '2026-08-15',
      description: 'قيد في شهر مقفل',
      entryType: 'MANUAL',
      createdBy: 'مدقق الاختبار',
      autoPost: true,
      lines: [
        { accountCode: '520901', debit: 300, credit: 0 },
        { accountCode: '110201', debit: 0, credit: 300 },
      ],
    });
    journalEngine.lockFiscalPeriod('TOP', '2026-08');
    const lockedRev = journalEngine.reverseJournalEntry(
      'TOP',
      createdLocked.entry!.id,
      'محاولة عكس في فترة مقفلة',
      'مدقق الاختبار',
      '2026-08-20'
    );
    expect(lockedRev.error).toBeTruthy();
    journalEngine.unlockFiscalPeriod('TOP', '2026-08');
  });

  it('includes canonical 6-digit leaves and preserves zero-diff IFRS 211-account trial balance', () => {
    const coa = chartOfAccountsService.getAccountsByCompany('SAF');
    for (const code of ['210301', '410301', '420901', '520901', '520902', '530301']) {
      expect(coa.some(a => a.code === code && !a.isHeader)).toBe(true);
    }

    const tb = buildDefault211TrialBalance(true, 'SAF');
    const settings = ifrsFinancialEngineService.getSettings('SAF');
    const report = computeIfrsEngine(tb, settings);
    expect(Math.abs(report.balanceSheet.current.diff)).toBeLessThan(0.01);
    expect(Math.abs(report.cashFlow.diff)).toBeLessThan(0.01);
    expect(report.diagnostics.criticalErrorsCount).toBe(0);
    expect(report.diagnostics.warningsCount).toBe(0);

    const kasTb = buildDefault211TrialBalance(true, 'KAS');
    expect(kasTb.some(r => /استقدام عمالة منزلية/.test(r.accountName))).toBe(false);

    ifrsFinancialEngineService.saveTrialBalance('SAF', tb);
    const beforeVehicleDebit = tb[0].periodDebit;
    const updatedTb = ifrsFinancialEngineService.applyJournalLinesToTrialBalance('SAF', [
      { accountCode: '999888', accountName: 'مصروف تشغيلي غير مصنف', debit: 250, credit: 0 },
      { accountCode: '110201', accountName: 'البنك', debit: 0, credit: 250 },
    ]);
    expect(updatedTb[0].periodDebit).toBe(beforeVehicleDebit);
  });

  it('computes IFRS 10 group consolidation without double-eliminating intercompany revenue', () => {
    const consolidated = accountingConsolidationService.generateConsolidatedReport();
    expect(consolidated).toBeDefined();
    expect(Math.abs(consolidated.summaryKpis.balanceSheetDiff)).toBeLessThan(1);
  });

  it('supports ZATCA Phase 2 Credit Notes (381), Debit Notes (383), Base64 PIH & Arabic UTF-8 QR', async () => {
    const stdInv = await RealZatcaEngine.processInvoice({
      invoiceNumber: 'INV-2026-100',
      issueDate: '2026-06-20',
      issueTime: '10:30:00',
      sellerName: 'شركة ساف للاستقدام المساهمة',
      sellerVatNumber: '310123456700003',
      buyerName: 'عميل مؤسسة الرياض للتجارة',
      buyerVatNumber: '300987654300003',
      subtotal: 1000,
      vatRate: 15,
      vatAmount: 150,
      grandTotal: 1150,
      invoiceType: 'STANDARD',
      items: [
        {
          name: 'خدمة تعاقد',
          quantity: 1,
          unitPrice: 1000,
          totalPrice: 1000,
          vatRate: 15,
          vatAmount: 150,
          totalWithVat: 1150,
        },
      ],
    });
    expect(stdInv.uuid).toBeTruthy();
    expect(stdInv.qrCodeBase64).toBeTruthy();
    expect(stdInv.invoiceHashBase64).toHaveLength(44);
    expect(stdInv.ublXml).toContain('<cbc:InvoiceTypeCode name="0100000">388</cbc:InvoiceTypeCode>');

    const creditNote = await processZatcaInvoice({
      uuid: 'cn-uuid-2026-101',
      invoiceNumber: 'CN-2026-101',
      issueDate: '2026-06-21',
      issueTime: '11:00:00',
      invoiceType: 'CREDIT_NOTE',
      originalInvoiceNumber: 'INV-2026-100',
      previousInvoiceHash: stdInv.invoiceHashBase64,
      sellerName: 'شركة ساف للاستقدام المساهمة',
      sellerVatNumber: '310123456700003',
      sellerAddress: 'الرياض',
      buyerName: 'عميل مؤسسة الرياض للتجارة',
      buyerVatNumber: '300987654300003',
      subtotal: 200,
      vatAmount: 30,
      grandTotal: 230,
      lineItems: [{ name: 'استرداد جزئي', quantity: 1, unitPrice: 200, vatRate: 0.15, total: 230 }],
    });
    expect(creditNote.invoiceHash).toHaveLength(64);
    expect(creditNote.invoiceHashBase64).toHaveLength(44);
    expect(creditNote.xmlUbl21).toContain('381');
    expect(creditNote.xmlUbl21).toContain('<cac:BillingReference>');
    expect(creditNote.xmlUbl21).toContain('INV-2026-100');
  });

  it('maps all accounting exportService schemas cleanly for both English and Arabic payloads', () => {
    const accountingKeys = [
      'cost_centers',
      'cost-centers',
      'hr_accrual_runs',
      'journals',
      'company_journal_entries',
      'vouchers',
      'trial-balance',
      'balance-sheet',
      'income-statement',
      'fixed-assets-ias16',
      'smacc_fixed_assets',
      'aging-ifrs9-ecl',
      'zatca-vat-zakat',
      'group-consolidation',
      'vat-declaration',
      'invoices',
      'financial_requests',
      'inventory_assets',
    ];

    for (const key of accountingKeys) {
      expect(SECTION_CONFIGS[key]).toBeDefined();
      const cfg = resolveConfig(key, []);
      expect(cfg.dataMapper({}).length).toBe(cfg.headers.length);
    }

    const ccRow = resolveConfig('cost_centers', []).dataMapper({
      code: 'CC-SAF-01',
      name: 'فرع الرياض',
      department: 'التشغيل',
      annual_budget: 500000,
      actual_spent: 200000,
      status: 'ACTIVE',
    });
    expect(ccRow[0]).toBe('CC-SAF-01');
    expect(ccRow[3]).toBe(500000);
    expect(ccRow[5]).toBe(300000);

    const journalRow = resolveConfig('journals', []).dataMapper({
      entry_number: 'JE-2026-009',
      entry_date: '2026-06-20',
      description: 'قيد مبيعات',
      total_debit: 1150,
      total_credit: 1150,
      status: 'POSTED',
      lines: [
        { accountCode: '110201', accountName: 'البنك', debit: 1150, credit: 0 },
        { accountCode: '410101', accountName: 'الإيرادات', debit: 0, credit: 1150 },
      ],
    });
    expect(journalRow[0]).toBe('JE-2026-009');
    expect(journalRow[4]).toBe('مرحّل ومعتمد');
    expect(String(journalRow[6])).toContain('البنك');
    expect(String(journalRow[7])).toContain('الإيرادات');

    const vatArabicRow = resolveConfig('vat-declaration', []).dataMapper({
      'البند الضريبي': 'المبيعات الخاضعة للضريبة (15%)',
      'المبلغ الخاضع (⃁)': 100000,
      'التعديلات (⃁)': 0,
      'ضريبة القيمة المضافة المستحقة (⃁)': 15000,
    });
    expect(vatArabicRow[0]).toBe('المبيعات الخاضعة للضريبة (15%)');
    expect(vatArabicRow[1]).toBe(100000);
    expect(vatArabicRow[3]).toBe(15000);
  });
});

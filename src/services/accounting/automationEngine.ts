import { CompanyId } from '../../types';
import { journalEngine, JournalEntry } from './journalEngine';

export interface InvoicePostingParams {
  invoiceNumber: string;
  clientName: string;
  subtotal: number;
  vatAmount: number;
  totalAmount: number;
  branchName: string;
  createdBy: string;
  escrowAccountCode?: string;
  revenueAccountCode?: string;
  vatAccountCode?: string;
}

export interface ReceiptPostingParams {
  receiptNumber: string;
  payerName: string;
  amount: number;
  paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'POS' | 'CHECK';
  bankOrCashAccountCode: string;
  bankOrCashAccountName: string;
  branchName: string;
  createdBy: string;
}

export interface PaymentVoucherPostingParams {
  voucherNumber: string;
  beneficiaryName: string;
  amount: number;
  paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'CHECK';
  expenseAccountCode: string;
  expenseAccountName: string;
  bankOrCashAccountCode: string;
  bankOrCashAccountName: string;
  costCenterCode?: string;
  branchName: string;
  createdBy: string;
}

export interface TenderAwardPostingParams {
  tenderCode: string;
  tenderTitle: string;
  governmentEntity: string;
  winningBidValue: number;
  estimatedCost: number;
  branchName: string;
  createdBy: string;
}

export interface RentalContractPostingParams {
  contractNumber: string;
  clientName: string;
  packageTitle: string;
  subtotal: number;
  vatAmount: number;
  totalAmount: number;
  branchName: string;
  createdBy: string;
}

export interface ForeignAgentSettlementPostingParams {
  settlementNumber: string;
  agentName: string;
  amountUsd: number;
  exchangeRate: number; // usually 3.75
  totalSar: number;
  bankAccountCode: string;
  branchName: string;
  createdBy: string;
}

export const accountingAutomationEngine = {
  /**
   * Automatically post an Issued Sales / Recruitment Invoice to the Company Ledger
   */
  postInvoiceToLedger(
    companyId: CompanyId,
    params: InvoicePostingParams
  ): { entry: JournalEntry | null; error: string | null } {
    const description = `إثبات فاتورة ضريبية # ${params.invoiceNumber} - العميل: ${params.clientName}`;

    const escrowCode = params.escrowAccountCode || '110401';
    const revenueCode = params.revenueAccountCode || '410101';
    const vatCode = params.vatAccountCode || '210301';

    return journalEngine.createJournalEntry(companyId, {
      entryType: 'AUTOMATIC',
      sourceModule: 'INVOICE',
      sourceReference: params.invoiceNumber,
      description,
      branchName: params.branchName,
      createdBy: params.createdBy,
      autoPost: true,
      lines: [
        {
          accountCode: escrowCode,
          accountName: 'ذمم العملاء التجارية وحسابات التحصيل',
          debit: params.totalAmount,
          credit: 0,
        },
        {
          accountCode: revenueCode,
          accountName: 'إيرادات عقود الاستقدام والخدمات',
          debit: 0,
          credit: params.subtotal,
        },
        {
          accountCode: vatCode,
          accountName: 'ضريبة القيمة المضافة للمخرجات وصافي الإقرار الضريبي (VAT 15%)',
          debit: 0,
          credit: params.vatAmount,
        },
      ],
    });
  },

  /**
   * Automatically post a Receipt Voucher to the Company Ledger
   */
  postReceiptToLedger(
    companyId: CompanyId,
    params: ReceiptPostingParams & { receivableAccountCode?: string }
  ): { entry: JournalEntry | null; error: string | null } {
    const description = `سند قبض # ${params.receiptNumber} - من: ${params.payerName} (${params.paymentMethod})`;

    return journalEngine.createJournalEntry(companyId, {
      entryType: 'AUTOMATIC',
      sourceModule: 'RECEIPT',
      sourceReference: params.receiptNumber,
      description,
      branchName: params.branchName,
      createdBy: params.createdBy,
      autoPost: true,
      lines: [
        {
          accountCode: params.bankOrCashAccountCode || '110201',
          accountName: params.bankOrCashAccountName || 'مصرف الراجحي - الحساب التشغيلي الرئيسي',
          debit: params.amount,
          credit: 0,
        },
        {
          accountCode: params.receivableAccountCode || '110401',
          accountName: 'ذمم العملاء التجارية والمدينون',
          debit: 0,
          credit: params.amount,
        },
      ],
    });
  },

  /**
   * Automatically post a Payment Voucher (Expenses / Supplier Payments) to Ledger
   */
  postPaymentVoucherToLedger(
    companyId: CompanyId,
    params: PaymentVoucherPostingParams
  ): { entry: JournalEntry | null; error: string | null } {
    const description = `سند صرف ومصروفات # ${params.voucherNumber} - للمستفيد: ${params.beneficiaryName}`;

    return journalEngine.createJournalEntry(companyId, {
      entryType: 'AUTOMATIC',
      sourceModule: 'PAYMENT',
      sourceReference: params.voucherNumber,
      description,
      branchName: params.branchName,
      createdBy: params.createdBy,
      autoPost: true,
      lines: [
        {
          accountCode: params.expenseAccountCode || '530201',
          accountName: params.expenseAccountName || 'مصروفات تشغيلية وإدارية وعمومية',
          debit: params.amount,
          credit: 0,
          costCenterCode: params.costCenterCode,
        },
        {
          accountCode: params.bankOrCashAccountCode || '110201',
          accountName: params.bankOrCashAccountName || 'مصرف الراجحي - الحساب التشغيلي الرئيسي',
          debit: 0,
          credit: params.amount,
        },
      ],
    });
  },

  /**
   * Automatically post a Government Tender Award (KAS Monafasat) to Ledger
   */
  postTenderAwardToLedger(
    companyId: CompanyId,
    params: TenderAwardPostingParams
  ): { entry: JournalEntry | null; error: string | null } {
    const description = `إثبات وترسية منافسة حكومية #${params.tenderCode} - ${params.tenderTitle} (${params.governmentEntity})`;

    return journalEngine.createJournalEntry(companyId, {
      entryType: 'AUTOMATIC',
      sourceModule: 'TENDER_AWARD',
      sourceReference: params.tenderCode,
      description,
      branchName: params.branchName,
      createdBy: params.createdBy,
      autoPost: true,
      lines: [
        {
          accountCode: '110402',
          accountName: 'ذمم عملاء قطاع الأعمال والمنافسات الحكومية (B2B / B2G)',
          debit: params.winningBidValue,
          credit: 0,
        },
        {
          accountCode: '410201',
          accountName: 'إيرادات المنافسات والتوريدات وعقود التشغيل',
          debit: 0,
          credit: params.winningBidValue,
        },
      ],
    });
  },

  /**
   * Automatically post Musaned Escrow Release to Operating Bank after 90-day guarantee period.
   * Clears Musaned Pending Escrow Receivable (Cr 110301) into Bank (Dr 110201, plus optional platform fee/VAT)
   * without double-booking revenue (revenue was already recognized on contract issuance).
   */
  postMusanedEscrowReleaseToLedger(
    companyId: CompanyId,
    params: {
      contractNumber: string;
      clientName: string;
      workerName: string;
      amount: number;
      platformFeeSar?: number;
      platformFeeVatSar?: number;
      bankAccountCode?: string;
      branchName: string;
      createdBy: string;
    }
  ): { entry: JournalEntry | null; error: string | null } {
    const description = `تسوية وتحرير أمانات مساند للبنك بعد انتهاء فترة الضمان (90 يوم) - عقد #${params.contractNumber} - العامل/ة: ${params.workerName}`;

    const grossEscrow = Math.round((Number(params.amount) || 0) * 100) / 100;
    const feeNet = Math.max(0, Math.round((Number(params.platformFeeSar) || 0) * 100) / 100);
    const feeVat =
      params.platformFeeVatSar !== undefined
        ? Math.max(0, Math.round((Number(params.platformFeeVatSar) || 0) * 100) / 100)
        : feeNet > 0
        ? Math.round(feeNet * 0.15 * 100) / 100
        : 0;
    const netBankDeposit = Math.max(0, Math.round((grossEscrow - feeNet - feeVat) * 100) / 100);

    const lines = [
      {
        accountCode: params.bankAccountCode || '110201',
        accountName: 'مصرف الراجحي - الحساب التشغيلي الرئيسي',
        debit: netBankDeposit,
        credit: 0,
      },
      ...(feeNet > 0
        ? [
            {
              accountCode: '530301',
              accountName: 'عمولات بوابات الدفع الإلكتروني ورسوم منصة مساند ومدى والحوالات',
              debit: feeNet,
              credit: 0,
            },
          ]
        : []),
      ...(feeVat > 0
        ? [
            {
              accountCode: '110801',
              accountName: 'ضريبة القيمة المضافة للمدخلات القابلة للاسترداد (Input VAT 15%)',
              debit: feeVat,
              credit: 0,
            },
          ]
        : []),
      {
        accountCode: '110301',
        accountName: 'مستحقات عقود مساند المعلقة تحت التحصيل (فترة الضمان 90 يوماً)',
        debit: 0,
        credit: grossEscrow,
      },
    ];

    return journalEngine.createJournalEntry(companyId, {
      entryType: 'AUTOMATIC',
      sourceModule: 'MUSANED_ESCROW',
      sourceReference: params.contractNumber,
      description,
      branchName: params.branchName,
      createdBy: params.createdBy,
      autoPost: true,
      lines,
    });
  },

  /**
   * Automatically post Monthly Payroll to Ledger (WPS Compliant)
   */
  postPayrollToLedger(
    companyId: CompanyId,
    params: {
      monthYear: string;
      totalBasicSalaries: number;
      totalAllowances: number;
      totalDeductions: number;
      netPayable: number;
      eosbProvisionSar?: number;
      advanceDeductionSar?: number;
      bankAccountCode: string;
      branchName: string;
      createdBy: string;
    }
  ): { entry: JournalEntry | null; error: string | null } {
    const description = `مسير الرواتب الشهري المعتمد لبرنامج حماية الأجور (WPS) - شهر: ${params.monthYear}`;
    const eosb = Math.max(0, Math.round((Number(params.eosbProvisionSar) || 0) * 100) / 100);
    const advDed = Math.max(0, Math.round((Number(params.advanceDeductionSar) || 0) * 100) / 100);
    const gosiAndOtherDeductions = Math.max(
      0,
      Math.round(((Number(params.totalDeductions) || 0) - advDed) * 100) / 100
    );

    const lines = [
      {
        accountCode: '530101',
        accountName: 'رواتب وأجور وبدلات الموظفين والإدارة والموارد البشرية',
        debit: Math.round(((Number(params.totalBasicSalaries) || 0) + (Number(params.totalAllowances) || 0)) * 100) / 100,
        credit: 0,
      },
      ...(eosb > 0
        ? [
            {
              accountCode: '530102',
              accountName: 'حصة الشركة في التأمينات الاجتماعية ومكافأة نهاية الخدمة',
              debit: eosb,
              credit: 0,
            },
            {
              accountCode: '220301',
              accountName: 'مخصص مكافأة نهاية الخدمة للموظفين والعمالة (IAS 19)',
              debit: 0,
              credit: eosb,
            },
          ]
        : []),
      ...(advDed > 0
        ? [
            {
              accountCode: '110702',
              accountName: 'سلف الموظفين والدفعات المقدمة لوكلاء الاستقدام بالخارج',
              debit: 0,
              credit: advDed,
            },
          ]
        : []),
      ...(gosiAndOtherDeductions > 0
        ? [
            {
              accountCode: '210201',
              accountName: 'الرواتب والأجور المستحقة وأمانات التأمينات الاجتماعية (WPS & GOSI)',
              debit: 0,
              credit: gosiAndOtherDeductions,
            },
          ]
        : []),
      {
        accountCode: params.bankAccountCode || '110201',
        accountName: 'مصرف الراجحي - الحساب التشغيلي الرئيسي',
        debit: 0,
        credit: Math.round((Number(params.netPayable) || 0) * 100) / 100,
      },
    ];

    return journalEngine.createJournalEntry(companyId, {
      entryType: 'AUTOMATIC',
      sourceModule: 'PAYROLL',
      sourceReference: `WPS-${params.monthYear}`,
      description,
      branchName: params.branchName,
      createdBy: params.createdBy,
      autoPost: true,
      lines,
    });
  },

  /**
   * Automatically post Flexible Rental Contract to Ledger
   */
  postRentalContractToLedger(
    companyId: CompanyId,
    params: RentalContractPostingParams
  ): { entry: JournalEntry | null; error: string | null } {
    const description = `عقد تأجير وتشغيل مرن #${params.contractNumber} - باقة: ${params.packageTitle} - العميل: ${params.clientName}`;

    return journalEngine.createJournalEntry(companyId, {
      entryType: 'AUTOMATIC',
      sourceModule: 'RENTAL_CONTRACT',
      sourceReference: params.contractNumber,
      description,
      branchName: params.branchName,
      createdBy: params.createdBy,
      autoPost: true,
      lines: [
        {
          accountCode: '110402',
          accountName: 'ذمم عملاء قطاع الأعمال وعقود التأجير والتشغيل (B2B)',
          debit: params.totalAmount,
          credit: 0,
        },
        {
          accountCode: '410201',
          accountName: 'إيرادات عقود تأجير وتشغيل القوى العاملة (قصيرة وطويلة الأجل)',
          debit: 0,
          credit: params.subtotal,
        },
        {
          accountCode: '210301',
          accountName: 'ضريبة القيمة المضافة للمخرجات وصافي الإقرار الضريبي (VAT 15%)',
          debit: 0,
          credit: params.vatAmount,
        },
      ],
    });
  },

  /**
   * Automatically post Foreign Agency Settlement in USD to Ledger
   */
  postForeignAgentSettlementToLedger(
    companyId: CompanyId,
    params: ForeignAgentSettlementPostingParams
  ): { entry: JournalEntry | null; error: string | null } {
    const description = `تسوية حوالة بنكية دولية للوكيل الخارجي: ${params.agentName} بمبلغ $${params.amountUsd.toLocaleString()} (${params.totalSar.toLocaleString()} ⃁)`;

    return journalEngine.createJournalEntry(companyId, {
      entryType: 'AUTOMATIC',
      sourceModule: 'FOREIGN_SETTLEMENT',
      sourceReference: params.settlementNumber,
      description,
      branchName: params.branchName,
      createdBy: params.createdBy,
      autoPost: true,
      lines: [
        {
          accountCode: '210101',
          accountName: 'مستحقات الوكلاء والمكاتب الدولية المصدرة للعمالة بالخارج',
          debit: params.totalSar,
          credit: 0,
        },
        {
          accountCode: params.bankAccountCode || '110201',
          accountName: 'مصرف الراجحي - الحساب التشغيلي الرئيسي (USD/SAR)',
          debit: 0,
          credit: params.totalSar,
        },
      ],
    });
  },
};

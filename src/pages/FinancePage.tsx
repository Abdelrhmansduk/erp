import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useModalEscape } from '../hooks/useModalEscape';
import { Badge } from '../components/ui/Badge';
import { exportData } from '../services/exportService';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { useCompany } from '../contexts/CompanyContext';
import { useTableMutation } from '../hooks/queries/useErpQueries';
import { chartOfAccountsService, AccountItem } from '../services/accounting/chartOfAccountsService';
import { journalEngine, JournalEntry } from '../services/accounting/journalEngine';
import {
  computeIfrsEngine,
  ifrsFinancialEngineService,
} from '../services/accounting/ifrsFinancialEngineService';
import { getCompanyIfrsClassifications } from '../services/accounting/ifrsExtendedReferenceData';
import { enterpriseAccountingSuiteService } from '../services/accounting/enterpriseAccountingSuiteService';
import { useAppStore } from '../stores/appStore';
import { realErpDataStore } from '../services/realErpDataStore';
import { WpsPayrollEngine } from '../services/wpsPayrollEngine';
import { calculateHrFinalSettlement, type HrSeparationType } from '../services/hrAdvancedComplianceEngine';
import { BudgetVsActualWidget, BudgetItem } from '../components/finance/BudgetVsActualWidget';
import { IfrsFinancialEngineWorkspace } from '../components/finance/IfrsFinancialEngineWorkspace';
import { OdooAccountingConfigWorkspace, OdooConfigSubTab } from '../components/accounting/OdooAccountingConfigWorkspace';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { 
  Scale, Plus, FileSpreadsheet, FileText, Printer, FileCheck, 
  TrendingUp, TrendingDown, ShieldCheck, Lock, Unlock, Search, 
  Eye, EyeOff, X, ArrowLeft, ArrowRight, FolderTree, Receipt, PieChart, 
  Building2, Globe, DollarSign, Calculator, ChevronRight, Check,
  BookOpen, Landmark, Coins, AlertCircle, Clock, BarChart3, AlertTriangle,
  CheckCircle2, ArrowUpRight, ArrowDownLeft, Edit3, Trash2, ArrowLeftRight
} from 'lucide-react';

export interface FinanceJournalRow {
  id: string;
  ref_no: string;
  date: string;
  description: string;
  amount: number;
  status: 'معتمد' | 'بانتظار الاعتماد' | 'مسودة';
  branch: string;
  company_id?: string;
  _autoJournalPosted?: boolean;
  skipAutoJournal?: boolean;
}

export interface Voucher {
  id: string;
  voucher_no: string;
  type: 'قبض' | 'صرف';
  date: string;
  payee_payer: string;
  treasury: string;
  amount: number;
  subtotal?: number;
  vat_amount?: number;
  status: 'معتمد' | 'بانتظار الاعتماد';
  reconciled?: boolean;
  journal_ref?: string;
  company_id?: string;
  _autoJournalPosted?: boolean;
  skipAutoJournal?: boolean;
}

export interface SupplierAgentAccountRow {
  id: string;
  name: string;
  country: string;
  cv_count: number;
  balance_usd: number;
  balance_sar: number;
  status: string;
}

export interface MusanedEscrowRow {
  id: string;
  client: string;
  arrivalDate: string;
  daysElapsed: number;
  grossSar: number;
}

const NON_TAXABLE_VOUCHER_EXCLUDE_RX =
  /ضريب|زكاة|zatca|vat|إقرار|رواتب|راتب|أجور|نهاية الخدمة|مخالصة|eosb|wps|تأمينات|gosi|جوازات|قوى|تأشير|تاشير|سداد حكومي|رسوم حكوم|إقامة|اقامة|مقيم|رخصة عمل|تصديق|وكيل خارجي|وكلاء خارج|مكتب خارجي|دولار|usd|\$|foreign agent/i;

function extractInvoiceNetPreVat(inv: any): number {
  const hasSub = inv?.subtotal !== undefined && inv?.subtotal !== null && Number(inv.subtotal) > 0;
  if (hasSub) return Math.round(Number(inv.subtotal) * 100) / 100;
  const gross = Number(inv?.total_amount ?? inv?.grandTotal ?? inv?.total ?? 0) || 0;
  return gross > 0 ? Math.round((gross / 1.15) * 100) / 100 : 0;
}

function extractInvoiceVatAmount(inv: any): number {
  const explicitVat = inv?.vat_amount ?? inv?.vatAmount ?? inv?.tax;
  if (explicitVat !== undefined && explicitVat !== null && Number(explicitVat) >= 0) {
    return Math.round(Number(explicitVat) * 100) / 100;
  }
  const net = extractInvoiceNetPreVat(inv);
  const gross = Number(inv?.total_amount ?? inv?.grandTotal ?? inv?.total ?? 0) || 0;
  if (gross > net && net > 0) {
    return Math.round((gross - net) * 100) / 100;
  }
  return Math.round(net * 0.15 * 100) / 100;
}

function getDefaultSuppliersByCompany(companyId: string): SupplierAgentAccountRow[] {
  if (companyId === 'KAS') return [];
  const prefix = companyId === 'all' ? 'GRP' : companyId;
  return [
    {
      id: `${prefix}-AG-PH-01`,
      name: 'YOSHI PROMOTIONS INTERNATIONAL INC',
      country: 'الفلبين — مانيلا',
      cv_count: 24,
      balance_usd: 9600,
      balance_sar: 36000,
      status: 'مستحق للسداد',
    },
    {
      id: `${prefix}-AG-LK-02`,
      name: 'AL-ALAMIA MANPOWER SERVICES',
      country: 'سريلانكا — كولومبو',
      cv_count: 16,
      balance_usd: 5800,
      balance_sar: 21750,
      status: 'مستحق للسداد',
    },
    {
      id: `${prefix}-AG-KE-03`,
      name: 'GOLDEN HANDS OVERSEAS LTD',
      country: 'كينيا — نيروبي',
      cv_count: 12,
      balance_usd: 4200,
      balance_sar: 15750,
      status: 'مستحق للسداد',
    },
  ];
}

function getDefaultMusanedEscrowByCompany(companyId: string): MusanedEscrowRow[] {
  if (companyId === 'KAS') return [];
  const prefix = companyId === 'all' ? 'SAF' : companyId;
  return [
    {
      id: `${prefix}-MSN-2026-8841`,
      client: 'عبدالرحمن محمد القحطاني',
      arrivalDate: '2026-05-02',
      daysElapsed: 96,
      grossSar: 17250,
    },
    {
      id: `${prefix}-MSN-2026-8895`,
      client: 'فهد عبدالله العتيبي',
      arrivalDate: '2026-05-10',
      daysElapsed: 90,
      grossSar: 16100,
    },
    {
      id: `${prefix}-MSN-2026-9012`,
      client: 'سلمان عبدالعزيز الدوسري',
      arrivalDate: '2026-06-25',
      daysElapsed: 54,
      grossSar: 18400,
    },
  ];
}

const COMPANY_LEGAL_META: Record<string, { cr: string; vat: string }> = {
  SAF: { cr: '1010892819', vat: '310928374900003' },
  YAQ: { cr: '1010745120', vat: '310745120800003' },
  TOP: { cr: '1010639841', vat: '310639841200003' },
  DAR: { cr: '1010914502', vat: '310914502700003' },
  KAS: { cr: '1010552318', vat: '310552318400003' },
  all: { cr: '1010892819', vat: '310928374900003' },
};

export type FinanceTab = 
  | 'overview' 
  | 'financial-position' 
  | 'trial-balance' 
  | 'income-statement' 
  | 'cash-flow'
  | 'journals' 
  | 'vouchers' 
  | 'bank-reconciliation'
  | 'vat-declaration'
  | 'transfers' 
  | 'suppliers-agents' 
  | 'aging'
  | 'musaned-escrow' 
  | 'eosb-zakat' 
  | 'chart-of-accounts' 
  | 'budget'
  | 'period-closing' 
  | 'ifrs-engine' 
  | 'financial-ratios' 
  | 'odoo-accounting'
  | 'tax';

export const FinancePage: React.FC = () => {
  useModalEscape();
  const { activeCompany } = useCompany();
  const isKasTrade = activeCompany.id === 'KAS';
  const financeJournalsStorageKey = isKasTrade ? 'kas_finance_journals' : 'finance_journals';
  const financeVouchersStorageKey = isKasTrade ? 'kas_finance_vouchers' : 'finance_vouchers';
  const { addNotification } = useAppStore();
  const storeActiveTab = useAppStore((state) => state.activeTab);

  const getMappedTab = (tabKey: string): FinanceTab => {
    switch (tabKey) {
      case 'chart-accounts':
      case 'chart-of-accounts':
      case 'account-statements':
        return 'chart-of-accounts';
      case 'journals':
      case 'general-ledger':
        return 'journals';
      case 'receipt-vouchers':
      case 'receipts':
      case 'payment-vouchers':
      case 'vouchers':
        return 'vouchers';
      case 'bank-reconciliation':
      case 'banks-reconciliation':
        return 'bank-reconciliation';
      case 'banks-boxes':
      case 'transfers':
        return 'transfers';
      case 'vat-declaration':
      case 'invoices':
      case 'zatca':
      case 'tax':
      case 'credit-debit-notes':
      case 'tax-returns':
        return 'vat-declaration';
      case 'trial-balance':
      case 'opening-balances':
        return 'trial-balance';
      case 'income-statement':
        return 'income-statement';
      case 'balance-sheet':
      case 'financial-position':
        return 'financial-position';
      case 'cash-flow':
      case 'cash-flow-statement':
        return 'cash-flow';
      case 'aging':
      case 'ar-aging':
      case 'ap-aging':
        return 'aging';
      case 'budget':
        return 'budget';
      case 'period-closing':
        return 'period-closing';
      case 'musaned-escrow':
        return 'musaned-escrow';
      case 'suppliers-agents':
        return 'suppliers-agents';
      case 'eosb-zakat':
        return 'eosb-zakat';
      case 'ifrs-engine':
      case 'group-consolidation':
        return 'ifrs-engine';
      case 'financial-ratios':
        return 'financial-ratios';
      case 'odoo-accounting':
      case 'payment-terms':
      case 'fiscal-positions':
      case 'reconciliation-models':
        return 'odoo-accounting';
      default:
        return 'overview';
    }
  };

  const [activeTab, setActiveTab] = useState<FinanceTab>(() => getMappedTab(storeActiveTab));
  const [voucherFilterType, setVoucherFilterType] = useState<'all' | 'قبض' | 'صرف'>(() => {
    if (storeActiveTab === 'receipt-vouchers' || storeActiveTab === 'receipts') return 'قبض';
    if (storeActiveTab === 'payment-vouchers') return 'صرف';
    return 'all';
  });
  const [agingMode, setAgingMode] = useState<'ar' | 'ap'>(() =>
    storeActiveTab === 'ap-aging' ? 'ap' : 'ar'
  );

  const odooInitialSubTab: OdooConfigSubTab =
    storeActiveTab === 'fiscal-positions'
      ? 'fiscal-positions'
      : storeActiveTab === 'reconciliation-models'
      ? 'recon-models'
      : 'payment-terms';

  useEffect(() => {
    setActiveTab(getMappedTab(storeActiveTab));
    if (storeActiveTab === 'receipt-vouchers' || storeActiveTab === 'receipts') {
      setVoucherFilterType('قبض');
    } else if (storeActiveTab === 'payment-vouchers') {
      setVoucherFilterType('صرف');
    } else if (storeActiveTab === 'vouchers') {
      setVoucherFilterType('all');
    }
    if (storeActiveTab === 'ap-aging') {
      setAgingMode('ap');
    } else if (storeActiveTab === 'ar-aging' || storeActiveTab === 'aging') {
      setAgingMode('ar');
    }
  }, [storeActiveTab]);

  // Bank Reconciliation state
  const [selectedBankCode, setSelectedBankCode] = useState<string>('110201');
  const [bankStatementBalance, setBankStatementBalance] = useState<string>('0');
  const [reconciliationDate, setReconciliationDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [clearedTransactions, setClearedTransactions] = useState<string[]>([]);
  const [reconciledVoucherIds, setReconciledVoucherIds] = useState<string[]>([]);
  const [bankAdjustments, setBankAdjustments] = useState<Array<{ id: string; desc: string; amount: number; type: 'fee' | 'interest' }>>([]);
  const [showAddAdjustmentModal, setShowAddAdjustmentModal] = useState(false);
  const [newAdjustment, setNewAdjustment] = useState({ desc: '', amount: '', type: 'fee' as 'fee' | 'interest' });

  // Treasury & Inter-Bank Transfers (`banks-boxes` / `transfers`) state
  const [transferForm, setTransferForm] = useState({
    fromCode: '110201',
    toCode: '110101',
    amount: '',
    date: new Date().toISOString().slice(0, 10),
    reference: `TRF-${new Date().getFullYear()}-01`,
    description: 'تحويل سيولة بينية لتغذية الصندوق والعهد التشغيلية',
  });

  // VAT Declaration state
  const [vatPeriod, setVatPeriod] = useState<string>('Q3-2026');

  // Printable Vouchers & Journals
  const [selectedVoucherForPrint, setSelectedVoucherForPrint] = useState<Voucher | null>(null);
  const [selectedJournalForPrint, setSelectedJournalForPrint] = useState<FinanceJournalRow | null>(null);

  const [journals, setJournals] = useState<FinanceJournalRow[]>([]);
  const [engineJournals, setEngineJournals] = useState<JournalEntry[]>(() =>
    journalEngine.getJournalsByCompany(activeCompany.id)
  );
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [liveInvoices, setLiveInvoices] = useState<any[]>([]);
  const [liveContracts, setLiveContracts] = useState<any[]>([]);
  const [suppliersList, setSuppliersList] = useState<SupplierAgentAccountRow[]>(() =>
    getDefaultSuppliersByCompany(activeCompany.id)
  );
  const [liveCostCenters, setLiveCostCenters] = useState<any[]>([]);
  const [releasedEscrowIds, setReleasedEscrowIds] = useState<string[]>([]);
  const [budgetOverridesMap, setBudgetOverridesMap] = useState<
    Record<string, { budget: number; costCenter: string; notes: string }>
  >(() => enterpriseAccountingSuiteService.getBudgetOverrides(activeCompany.id));

  // Editable Chart of Accounts, Assets/Balance Sheet & Income Statement State
  const [finCoaAccounts, setFinCoaAccounts] = useState<AccountItem[]>(() =>
    chartOfAccountsService.getAccountsByCompany(activeCompany.id as any)
  );
  const [ifrsTbVersion, setIfrsTbVersion] = useState<number>(0);

  const computeClosedMonthNumbers = useCallback((companyId: string): number[] => {
    const locked = journalEngine.getLockedPeriods(companyId);
    return locked
      .filter((p) => p.startsWith('2026-'))
      .map((p) => parseInt(p.split('-')[1], 10))
      .filter((n) => !isNaN(n));
  }, []);

  const [closedPeriods, setClosedPeriods] = useState<number[]>(() =>
    computeClosedMonthNumbers(activeCompany.id)
  );

  const refreshAccountingSnapshots = useCallback(() => {
    const freshCoa = chartOfAccountsService.getAccountsByCompany(activeCompany.id as any);
    const freshEj = journalEngine.getJournalsByCompany(activeCompany.id);
    setFinCoaAccounts(freshCoa);
    setEngineJournals(freshEj);
    setClosedPeriods(computeClosedMonthNumbers(activeCompany.id));
    setBudgetOverridesMap(enterpriseAccountingSuiteService.getBudgetOverrides(activeCompany.id));
    setIfrsTbVersion((v) => v + 1);
    return { freshCoa, freshEj };
  }, [activeCompany.id, computeClosedMonthNumbers]);

  const loadFinanceRecords = useCallback(() => {
    const { freshEj } = refreshAccountingSnapshots();

    // Load persisted escrow release IDs for this company + already posted MUSANED_ESCROW_RELEASE references
    let storedReleased: string[] = [];
    try {
      const raw = localStorage.getItem(`alsulaim_released_escrow_${activeCompany.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) storedReleased = parsed.map(String);
      }
    } catch {
      // ignore
    }
    const postedEscrowRefs = freshEj
      .filter(
        (j) =>
          j.status === 'POSTED' &&
          (j.sourceModule === 'MUSANED_ESCROW_RELEASE' || j.sourceModule === 'MUSANED_ESCROW') &&
          j.sourceReference
      )
      .map((j) => String(j.sourceReference).trim());
    setReleasedEscrowIds(Array.from(new Set([...storedReleased, ...postedEscrowRefs])));

    Promise.all([
      realErpDataStore.getRecords<FinanceJournalRow>(
        financeJournalsStorageKey,
        [],
        activeCompany.id
      ),
      realErpDataStore.getRecords<Voucher>(
        financeVouchersStorageKey,
        [],
        activeCompany.id
      ),
      realErpDataStore.getRecords<any>('zatca_invoices', [], activeCompany.id),
      realErpDataStore.getRecords<any>('contracts', [], activeCompany.id),
      realErpDataStore.getRecords<any>('offices', [], activeCompany.id),
      realErpDataStore.getRecords<any>('cost_centers', [], activeCompany.id),
    ]).then(([j, v, invs, ctrs, offs, ccs]) => {
      const latestEj = journalEngine.getJournalsByCompany(activeCompany.id);
      setEngineJournals(latestEj);
      const liveEngineJournals: FinanceJournalRow[] = latestEj.map((ej) => ({
        id: ej.id,
        ref_no: ej.entryNumber,
        date: ej.date || ej.entryDate,
        description: ej.description,
        amount: ej.totalDebit,
        status:
          ej.status === 'POSTED'
            ? 'معتمد'
            : ej.status === 'DRAFT'
            ? 'مسودة'
            : 'بانتظار الاعتماد',
        branch:
          ej.branchName ||
          ej.lines[0]?.costCenterName ||
          (isKasTrade ? 'المعرض التجاري الرئيسي' : 'فرع الرياض الرئيسي'),
        company_id: ej.companyId,
      }));
      const existingRefs = new Set(liveEngineJournals.map((x) => x.ref_no));
      setJournals([
        ...liveEngineJournals,
        ...(Array.isArray(j) ? j : []).filter((x) => !existingRefs.has(x.ref_no)),
      ]);
      setVouchers(Array.isArray(v) ? v : []);
      setLiveInvoices(Array.isArray(invs) ? invs : []);
      setLiveContracts(Array.isArray(ctrs) ? ctrs : []);
      setLiveCostCenters(Array.isArray(ccs) ? ccs : []);

      if (Array.isArray(offs) && offs.length > 0 && activeCompany.id !== 'KAS') {
        setSuppliersList(
          offs.map((o: any, idx: number) => {
            const usd =
              Number(o.balance_usd ?? o.usd_balance ?? o.commission_usd ?? 0) ||
              Math.round((Number(o.balance_sar ?? o.balance ?? 18750) || 18750) / 3.75);
            const sar =
              Number(o.balance_sar ?? o.balance ?? 0) || Math.round(usd * 3.75 * 100) / 100;
            return {
              id: String(o.id || `${activeCompany.id}-OFF-${idx + 1}`),
              name: String(o.office_name || o.name || o.agency_name || `وكيل دولي #${idx + 1}`),
              country: String(o.country || o.city || 'الفلبين — مانيلا'),
              cv_count: Number(o.cv_count ?? o.candidates_count ?? o.active_contracts ?? 10) || 10,
              balance_usd: Math.round(usd * 100) / 100,
              balance_sar: Math.round(sar * 100) / 100,
              status: sar <= 0 ? 'مسدد بالكامل' : String(o.status || 'مستحق للسداد'),
            };
          })
        );
      } else {
        setSuppliersList(getDefaultSuppliersByCompany(activeCompany.id));
      }
    });
  }, [
    activeCompany.id,
    isKasTrade,
    financeJournalsStorageKey,
    financeVouchersStorageKey,
    refreshAccountingSnapshots,
  ]);

  useEffect(() => {
    setClearedTransactions([]);
    setReconciledVoucherIds([]);
    setBankAdjustments([]);
    loadFinanceRecords();
    window.addEventListener('erp-data-updated', loadFinanceRecords);
    window.addEventListener('alsulaim_erp_accounting_synced', loadFinanceRecords);
    window.addEventListener('alsulaim_erp_journals_updated', loadFinanceRecords);
    window.addEventListener('erp-ifrs-live-sync', loadFinanceRecords);
    return () => {
      window.removeEventListener('erp-data-updated', loadFinanceRecords);
      window.removeEventListener('alsulaim_erp_accounting_synced', loadFinanceRecords);
      window.removeEventListener('alsulaim_erp_journals_updated', loadFinanceRecords);
      window.removeEventListener('erp-ifrs-live-sync', loadFinanceRecords);
    };
  }, [loadFinanceRecords]);

  useEffect(() => {
    setClosedPeriods(computeClosedMonthNumbers(activeCompany.id));
  }, [activeCompany.id, computeClosedMonthNumbers]);

  const [selectedBranch, setSelectedBranch] = useState<string>('ALL');

  // Drill-down and Chart of Accounts state
  const [selectedAccountForDrilldown, setSelectedAccountForDrilldown] = useState<any | null>(null);
  const [coaCategoryFilter, setCoaCategoryFilter] = useState<string>('ALL');
  const [coaSearchQuery, setCoaSearchQuery] = useState<string>('');
  const [showTbClosingCols, setShowTbClosingCols] = useState<boolean>(true);

  const liveIfrsEngine = useMemo(() => {
    const tb = ifrsFinancialEngineService.getTrialBalance(activeCompany.id);
    const st = ifrsFinancialEngineService.getSettings(activeCompany.id, activeCompany.name);
    return computeIfrsEngine(tb, st);
  }, [activeCompany.id, activeCompany.name, finCoaAccounts, ifrsTbVersion]);

  // Live Trial Balance derived reactively from company-scoped COA leaf accounts (or IFRS TB if COA leaves are untouched & IFRS TB has balances)
  const TRIAL_BALANCE_DATA = useMemo(() => {
    const leafAccounts = finCoaAccounts.filter((a) => !a.isHeader);
    return leafAccounts.map((acc) => {
      const isDebitNature = acc.nature === 'مدين';
      const opBal = Number(acc.openingBalance) || 0;
      const clBal = Number(acc.balance) || 0;
      const opening_debit = isDebitNature
        ? opBal > 0
          ? opBal
          : 0
        : opBal < 0
        ? Math.abs(opBal)
        : 0;
      const opening_credit = !isDebitNature
        ? opBal > 0
          ? opBal
          : 0
        : opBal < 0
        ? Math.abs(opBal)
        : 0;
      const closing_debit = isDebitNature
        ? clBal > 0
          ? clBal
          : 0
        : clBal < 0
        ? Math.abs(clBal)
        : 0;
      const closing_credit = !isDebitNature
        ? clBal > 0
          ? clBal
          : 0
        : clBal < 0
        ? Math.abs(clBal)
        : 0;
      return {
        code: acc.code,
        name: acc.nameAr,
        type: acc.category,
        nature: acc.nature,
        ifrsCode: acc.ifrsCode || 'A-10',
        ifrsSubCode: acc.ifrsSubCode || acc.ifrsCode || 'A-10-01',
        ifrsItemName: acc.ifrsItemName || acc.category,
        ifrsSubItemName: acc.ifrsSubItemName || acc.nameAr,
        ifrsSection: acc.ifrsSection || acc.statementType,
        ifrsRef: acc.ifrsRef || 'IAS 1',
        cashFlowType: acc.cashFlowType || 'تشغيلي',
        opening_debit: Math.round(opening_debit * 100) / 100,
        opening_credit: Math.round(opening_credit * 100) / 100,
        period_debit: Math.round((Number(acc.currentDebit) || 0) * 100) / 100,
        period_credit: Math.round((Number(acc.currentCredit) || 0) * 100) / 100,
        closing_debit: Math.round(closing_debit * 100) / 100,
        closing_credit: Math.round(closing_credit * 100) / 100,
        balance: Math.round(clBal * 100) / 100,
      };
    });
  }, [finCoaAccounts]);

  const handleUpdateFinCoa = (code: string, patch: Partial<AccountItem>) => {
    try {
      const targetAcc = finCoaAccounts.find((a) => a.code === code);
      if (!targetAcc) return;

      // Preserve contra-account nature (Accumulated Depreciation A-02 / 1204xx & ECL Allowance A-08 / 1105xx)
      const effectiveSubCode = String(patch.ifrsSubCode ?? targetAcc.ifrsSubCode ?? targetAcc.ifrsCode ?? '');
      const effectiveCode = String(patch.code ?? code).trim();
      const isContraAsset =
        effectiveSubCode.startsWith('A-02') ||
        effectiveSubCode.startsWith('A-08') ||
        effectiveCode.startsWith('1105') ||
        effectiveCode.startsWith('1204');
      const safePatch: Partial<AccountItem> = {
        ...patch,
        ...(isContraAsset ? { nature: 'دائن' } : {}),
      };

      // If renaming account code inline, validate uniqueness and cascade parentCode to all direct children
      if (safePatch.code !== undefined) {
        const nextCode = safePatch.code.trim();
        if (!nextCode) return;
        if (nextCode !== code) {
          if (finCoaAccounts.some((a) => a.code === nextCode)) {
            addNotification({
              title: 'كود الحساب مكرر',
              message: `الكود (${nextCode}) مستخدم مسبقاً في شجرة الحسابات.`,
              type: 'warning',
            });
            return;
          }
          const cascaded = finCoaAccounts.map((a) => {
            if (a.code === code) {
              return { ...a, ...safePatch, code: nextCode };
            }
            if (a.parentCode === code) {
              return { ...a, parentCode: nextCode };
            }
            return a;
          });
          const saved = chartOfAccountsService.saveAccountsForCompany(activeCompany.id as any, cascaded);
          setFinCoaAccounts(saved);
          return;
        }
      }

      chartOfAccountsService.updateAccount(activeCompany.id as any, code, safePatch);
      setFinCoaAccounts(chartOfAccountsService.getAccountsByCompany(activeCompany.id as any));
    } catch (err: any) {
      addNotification({
        title: 'تعذر تحديث الحساب',
        message: err?.message || 'حدث خطأ أثناء تحديث بيانات الحساب',
        type: 'warning',
      });
    }
  };

  const handleAddQuickFinCoaAccount = () => {
    try {
      const selectedCat: AccountItem['category'] =
        coaCategoryFilter !== 'ALL' ? (coaCategoryFilter as AccountItem['category']) : 'أصول';
      const categoryMapping: Record<
        AccountItem['category'],
        {
          prefix: number;
          parentCode: string;
          nature: 'مدين' | 'دائن';
          statementType: AccountItem['statementType'];
          ifrsCode: string;
          ifrsSubCode: string;
        }
      > = {
        أصول: {
          prefix: 110901,
          parentCode: '11',
          nature: 'مدين',
          statementType: 'قائمة المركز المالي (ميزانية)',
          ifrsCode: 'A-10',
          ifrsSubCode: 'A-10-01',
        },
        خصوم: {
          prefix: 210801,
          parentCode: '21',
          nature: 'دائن',
          statementType: 'قائمة المركز المالي (ميزانية)',
          ifrsCode: 'L-04',
          ifrsSubCode: 'L-04-01',
        },
        'حقوق ملكية': {
          prefix: 310901,
          parentCode: '3',
          nature: 'دائن',
          statementType: 'قائمة المركز المالي (ميزانية)',
          ifrsCode: 'E-01',
          ifrsSubCode: 'E-01-01',
        },
        إيرادات: {
          prefix: 410901,
          parentCode: '41',
          nature: 'دائن',
          statementType: 'قائمة الدخل (أرباح وخسائر)',
          ifrsCode: 'R-01',
          ifrsSubCode: isKasTrade ? 'R-01-01' : 'R-01-07',
        },
        مصروفات: {
          prefix: 530901,
          parentCode: '53',
          nature: 'مدين',
          statementType: 'قائمة الدخل (أرباح وخسائر)',
          ifrsCode: 'R-04',
          ifrsSubCode: 'R-04-01',
        },
      };

      const meta = categoryMapping[selectedCat];
      const existingCodes = new Set(finCoaAccounts.map((a) => a.code));
      let candidateNum = meta.prefix;
      while (existingCodes.has(String(candidateNum))) {
        candidateNum += 1;
      }
      const uniqueCode = String(candidateNum);
      const parentExists = existingCodes.has(meta.parentCode);

      chartOfAccountsService.addAccount(activeCompany.id as any, {
        code: uniqueCode,
        nameAr: `حساب ${selectedCat} جديد #${finCoaAccounts.length + 1}`,
        nameEn: `New ${selectedCat} Account #${finCoaAccounts.length + 1}`,
        category: selectedCat,
        nature: meta.nature,
        statementType: meta.statementType,
        parentCode: parentExists ? meta.parentCode : undefined,
        level: parentExists ? 3 : 1,
        openingBalance: 0,
        balance: 0,
        currency: 'SAR',
        isActive: true,
        ifrsCode: meta.ifrsCode,
        ifrsSubCode: meta.ifrsSubCode,
      });
      setFinCoaAccounts(chartOfAccountsService.getAccountsByCompany(activeCompany.id as any));
      addNotification({
        title: 'إضافة حساب جديد للشجرة',
        message: `تمت إضافة الحساب (${uniqueCode}) بتصنيف (${meta.ifrsSubCode}) بنجاح.`,
        type: 'success',
      });
    } catch (err: any) {
      addNotification({
        title: 'تعذر إضافة الحساب',
        message: err?.message || 'كود الحساب مستخدم مسبقاً أو غير صالح.',
        type: 'warning',
      });
    }
  };

  const handleDeleteFinCoaAccount = (code: string, nameAr: string) => {
    try {
      const deleted = chartOfAccountsService.deleteAccount(activeCompany.id as any, code);
      if (!deleted) {
        addNotification({
          title: 'منع حذف حساب تجميعي رئيسي',
          message: `لا يمكن حذف الحساب (${code} - ${nameAr}) لوجود حسابات فرعية مرتبطة تحته في الشجرة المحاسبية.`,
          type: 'warning',
        });
        return;
      }
      setFinCoaAccounts(chartOfAccountsService.getAccountsByCompany(activeCompany.id as any));
      addNotification({
        title: 'حذف حساب من الدليل',
        message: `تم حذف الحساب الفرعي (${code} - ${nameAr}) من الشجرة بنجاح.`,
        type: 'info',
      });
    } catch (err: any) {
      addNotification({
        title: 'تعذر حذف الحساب',
        message: err?.message || 'حدث خطأ أثناء حذف الحساب.',
        type: 'warning',
      });
    }
  };

  const [finPosData, setFinPosData] = useState({
    cash: 0,
    musanedEscrow: 0,
    receivables: 0,
    ppeNet: 0,
    payables: 0,
    eosb: 0,
    vatZakat: 0,
    shareCapital: 0,
    retainedEarnings: 0,
  });

  const [finIncData, setFinIncData] = useState({
    musanedRev: 0,
    rentalRev: 0,
    directCostAgency: 0,
    shelterCost: 0,
    sellingExp: 0,
    adminExp: 0,
    depreciationExp: 0,
  });

  // Derive finPosData & finIncData reactively from live company-scoped COA & IFRS Financial Engine
  useEffect(() => {
    const getCoaBal = (code: string): number =>
      Number(finCoaAccounts.find((a) => a.code === code)?.balance || 0);
    const sumLeafPrefix = (prefix: string, signMode: 'natural' | 'debit' = 'natural'): number =>
      finCoaAccounts
        .filter((a) => !a.isHeader && a.code.startsWith(prefix))
        .reduce((s, a) => {
          const b = Number(a.balance) || 0;
          if (signMode === 'debit') return s + (a.nature === 'مدين' ? b : -b);
          return s + b;
        }, 0);

    const coaHasActivity = finCoaAccounts.some(
      (a) => !a.isHeader && (Math.abs(a.balance) > 0.005 || a.currentDebit > 0 || a.currentCredit > 0)
    );
    const bs = liveIfrsEngine.balanceSheet.current;
    const inc = liveIfrsEngine.incomeStatement;

    if (coaHasActivity) {
      const cashVal = Math.round((sumLeafPrefix('1101') + sumLeafPrefix('1102')) * 100) / 100;
      const escrowVal = Math.round(sumLeafPrefix('1103') * 100) / 100;
      const recVal = Math.round((sumLeafPrefix('1104') - sumLeafPrefix('1105')) * 100) / 100;
      const ppeVal = Math.round(getCoaBal('12') * 100) / 100;
      const payVal = Math.round(
        (sumLeafPrefix('2101') +
          sumLeafPrefix('2102') +
          sumLeafPrefix('2104') +
          sumLeafPrefix('2105') +
          sumLeafPrefix('2107') +
          sumLeafPrefix('2201') +
          sumLeafPrefix('2202')) *
          100
      ) / 100;
      const eosbVal = Math.round(sumLeafPrefix('2203') * 100) / 100;
      const vatZakatVal = Math.round((sumLeafPrefix('2103') + sumLeafPrefix('2106') - getCoaBal('110801')) * 100) / 100;
      const capVal = Math.round(sumLeafPrefix('31') * 100) / 100;

      const musRev = Math.round(sumLeafPrefix('4101') * 100) / 100;
      const rentRev = Math.round((sumLeafPrefix('4102') + sumLeafPrefix('4103') + sumLeafPrefix('42')) * 100) / 100;
      const dirAgency = Math.round((sumLeafPrefix('5101') + sumLeafPrefix('5102')) * 100) / 100;
      const shlCost = Math.round(
        finCoaAccounts
          .filter(
            (a) =>
              !a.isHeader &&
              a.code.startsWith('51') &&
              !a.code.startsWith('5101') &&
              !a.code.startsWith('5102')
          )
          .reduce((s, a) => s + (Number(a.balance) || 0), 0) * 100
      ) / 100;
      const sellExp = Math.round(sumLeafPrefix('52') * 100) / 100;
      const admExp = Math.round((sumLeafPrefix('53') + sumLeafPrefix('55')) * 100) / 100;
      const depExp = Math.round(sumLeafPrefix('54') * 100) / 100;
      const computedNetProfit = musRev + rentRev - dirAgency - shlCost - sellExp - admExp - depExp;
      const retVal = Math.round((sumLeafPrefix('32') + computedNetProfit) * 100) / 100;

      setFinPosData({
        cash: cashVal,
        musanedEscrow: escrowVal,
        receivables: recVal,
        ppeNet: ppeVal,
        payables: payVal,
        eosb: eosbVal,
        vatZakat: Math.max(0, vatZakatVal),
        shareCapital: capVal,
        retainedEarnings: retVal,
      });
      setFinIncData({
        musanedRev: musRev,
        rentalRev: rentRev,
        directCostAgency: dirAgency,
        shelterCost: shlCost,
        sellingExp: sellExp,
        adminExp: admExp,
        depreciationExp: depExp,
      });
    } else {
      setFinPosData({
        cash: Math.round(bs.cashAndEquivalents * 100) / 100,
        musanedEscrow: 0,
        receivables: Math.round(bs.tradeReceivablesNet * 100) / 100,
        ppeNet: Math.round(bs.totalNonCurrentAssets * 100) / 100,
        payables: Math.round(
          (bs.tradePayables +
            bs.accrualsOtherPayables +
            bs.shortTermLoansAndCurrentPortion +
            bs.dueToRelatedParties +
            bs.longTermLoansNonCurrent +
            bs.leaseLiabNonCurrent) *
            100
        ) / 100,
        eosb: Math.round(bs.eosb * 100) / 100,
        vatZakat: Math.round(bs.zakatTaxPayable * 100) / 100,
        shareCapital: Math.round((bs.shareCapital + bs.reserves) * 100) / 100,
        retainedEarnings: Math.round((bs.retainedEarningsWithProfit - bs.dividendsDrawings + bs.oci) * 100) / 100,
      });
      setFinIncData({
        musanedRev: Math.round(inc.revenues * 100) / 100,
        rentalRev: Math.round((inc.otherIncome + inc.financeIncome) * 100) / 100,
        directCostAgency: Math.round(inc.costOfRevenues * 100) / 100,
        shelterCost: 0,
        sellingExp: Math.round(inc.sellingMarketingExp * 100) / 100,
        adminExp: Math.round(
          (inc.generalAdminExp + inc.otherExpenses + inc.financeCosts + inc.zakatAndTaxExpense) * 100
        ) / 100,
        depreciationExp: Math.round(inc.depreciationAmortization * 100) / 100,
      });
    }
  }, [finCoaAccounts, liveIfrsEngine, activeCompany.id]);

  const liveBalanceSheetExportRows = useMemo(
    () => [
      { البند: 'النقدية والصناديق والبنوك (A-10)', التصنيف: 'أصول متداولة', المعيار: 'IAS 7', 'المبلغ (⃁)': finPosData.cash },
      {
        البند: isKasTrade ? 'الضمانات البنكية ومستخلصات اعتماد (A-07)' : 'أمانات مساند المعلقة (A-07)',
        التصنيف: 'أصول متداولة',
        المعيار: 'IFRS 15',
        'المبلغ (⃁)': finPosData.musanedEscrow,
      },
      { البند: 'ذمم العملاء التجارية بالصافي (A-07 / A-08)', التصنيف: 'أصول متداولة', المعيار: 'IFRS 9', 'المبلغ (⃁)': finPosData.receivables },
      { البند: 'صافي الأصول الثابتة وحق الاستخدام (A-01..A-05)', التصنيف: 'أصول غير متداولة', المعيار: 'IAS 16 / IFRS 16', 'المبلغ (⃁)': finPosData.ppeNet },
      {
        البند: 'إجمالي الأصول',
        التصنيف: 'إجمالي الأصول',
        المعيار: 'IAS 1',
        'المبلغ (⃁)': finPosData.cash + finPosData.musanedEscrow + finPosData.receivables + finPosData.ppeNet,
      },
      { البند: 'مستحقات الموردين والوكلاء والالتزامات التشغيلية (L-04)', التصنيف: 'خصوم', المعيار: 'IAS 1.69', 'المبلغ (⃁)': finPosData.payables },
      { البند: 'مخصص مكافأة نهاية الخدمة للموظفين (L-03)', التصنيف: 'خصوم غير متداولة', المعيار: 'IAS 19', 'المبلغ (⃁)': finPosData.eosb },
      { البند: 'مستحقات ضريبة القيمة المضافة والزكاة الشرعية (L-05 / L-08)', التصنيف: 'خصوم متداولة', المعيار: 'ZATCA / IAS 12', 'المبلغ (⃁)': finPosData.vatZakat },
      { البند: 'رأس المال المدفوع والاحتياطيات (E-01 / E-02)', التصنيف: 'حقوق ملكية', المعيار: 'IAS 1.78', 'المبلغ (⃁)': finPosData.shareCapital },
      { البند: 'الأرباح المبقاة وصافي ربح السنة (E-03)', التصنيف: 'حقوق ملكية', المعيار: 'IAS 1.106', 'المبلغ (⃁)': finPosData.retainedEarnings },
      {
        البند: 'إجمالي الخصوم وحقوق الملكية',
        التصنيف: 'إجمالي الخصوم وحقوق الملكية',
        المعيار: 'IAS 1',
        'المبلغ (⃁)':
          finPosData.payables +
          finPosData.eosb +
          finPosData.vatZakat +
          finPosData.shareCapital +
          finPosData.retainedEarnings,
      },
    ],
    [finPosData, isKasTrade]
  );

  const liveIncomeStatementExportRows = useMemo(() => {
    const totalRev = finIncData.musanedRev + finIncData.rentalRev;
    const grossProfit = totalRev - finIncData.directCostAgency - finIncData.shelterCost;
    const ebitda = grossProfit - finIncData.sellingExp - finIncData.adminExp;
    const netProfit = ebitda - finIncData.depreciationExp;
    return [
      {
        البند: isKasTrade ? 'صافي مبيعات المعارض التجارية وقطاع الأميال' : 'إيرادات خدمات التوسط في الاستقدام (مساند)',
        الرمز: 'R-01',
        المعيار: 'IFRS 15',
        'المبلغ (⃁)': finIncData.musanedRev,
      },
      {
        البند: isKasTrade ? 'إيرادات مستخلصات المنافسات الحكومية' : 'إيرادات عقود التأجير والتشغيل ونقل الكفالة',
        الرمز: 'R-01',
        المعيار: 'IFRS 15',
        'المبلغ (⃁)': finIncData.rentalRev,
      },
      { البند: 'إجمالي الإيرادات التشغيلية', الرمز: 'REV', المعيار: 'IFRS 15', 'المبلغ (⃁)': totalRev },
      {
        البند: isKasTrade ? 'تكلفة البضاعة المباعة والتوريدات المباشرة' : 'تكلفة المكاتب الخارجية والتأشيرات وتذاكر السفر',
        الرمز: 'R-02',
        المعيار: 'IAS 2 / IAS 1.99',
        'المبلغ (⃁)': -finIncData.directCostAgency,
      },
      {
        البند: isKasTrade ? 'مصاريف الشحن والتخليص الجمركي والمستودعات' : 'مصاريف الإعاشة والإيواء والفحص الطبي',
        الرمز: 'R-02',
        المعيار: 'IAS 1.99',
        'المبلغ (⃁)': -finIncData.shelterCost,
      },
      { البند: 'مجمل الربح (Gross Profit)', الرمز: 'GP', المعيار: 'IAS 1', 'المبلغ (⃁)': grossProfit },
      { البند: 'مصروفات البيع والتسويق وعمولات المبيعات', الرمز: 'R-03', المعيار: 'IAS 1.99', 'المبلغ (⃁)': -finIncData.sellingExp },
      { البند: 'الرواتب والأجور والمصروفات العمومية والإدارية', الرمز: 'R-04', المعيار: 'IAS 1.99', 'المبلغ (⃁)': -finIncData.adminExp },
      { البند: 'الربح قبل الفوائد والضرائب والإهلاك (EBITDA)', الرمز: 'EBITDA', المعيار: 'IFRS 18', 'المبلغ (⃁)': ebitda },
      { البند: 'مصروف الإهلاك والإطفاء للأصول الثابتة', الرمز: 'R-10', المعيار: 'IAS 16', 'المبلغ (⃁)': -finIncData.depreciationExp },
      { البند: 'صافي الربح / (الخسارة) للفترة', الرمز: 'NET', المعيار: 'IAS 1', 'المبلغ (⃁)': netProfit },
    ];
  }, [finIncData, isKasTrade]);

  const { createItem: createJournalEntry } = useTableMutation('company_journal_entries');

  // Live HR Employees & Advances for EOSB Final Settlement (Company-Scoped)
  const [eosbEmployees, setEosbEmployees] = useState<Record<string, any>[]>([]);
  const [eosbAdvances, setEosbAdvances] = useState<Record<string, any>[]>([]);
  const [selectedEosbEmployeeId, setSelectedEosbEmployeeId] = useState<string>('');
  const [eosbSeparationType, setEosbSeparationType] = useState<HrSeparationType>('CONTRACT_EXPIRY_OR_EMPLOYER_ART84');
  const [eosbLastWorkingDay, setEosbLastWorkingDay] = useState<string>(new Date().toISOString().slice(0, 10));
  const [eosbUnusedLeaveDays, setEosbUnusedLeaveDays] = useState<string>('21');

  useEffect(() => {
    let mounted = true;
    const loadEosbLiveSources = async () => {
      try {
        const [hrEmps, legacyEmps, advs] = await Promise.all([
          realErpDataStore.getRecords('hr_employees', [], activeCompany.id),
          realErpDataStore.getRecords('employees', [], activeCompany.id),
          realErpDataStore.getRecords('hr_advances', [], activeCompany.id),
        ]);
        if (!mounted) return;
        const map = new Map<string, Record<string, any>>();
        [...(Array.isArray(legacyEmps) ? legacyEmps : []), ...(Array.isArray(hrEmps) ? hrEmps : [])].forEach((e: any) => {
          const key = String(e?.id || e?.employee_id || e?.national_id || e?.name || '');
          if (key) map.set(key, { ...map.get(key), ...e, id: e.id || key });
        });
        const list = Array.from(map.values());
        setEosbEmployees(list);
        if (list.length > 0) {
          setSelectedEosbEmployeeId(String(list[0].id));
          if (list[0].annual_leave_balance !== undefined) {
            setEosbUnusedLeaveDays(String(list[0].annual_leave_balance));
          }
        } else {
          setSelectedEosbEmployeeId('');
        }
        setEosbAdvances(Array.isArray(advs) ? advs : []);
      } catch {
        // ignore fallback
      }
    };
    void loadEosbLiveSources();
    return () => {
      mounted = false;
    };
  }, [activeCompany.id]);

  // Modals
  const [showAddVoucherModal, setShowAddVoucherModal] = useState(false);
  const [showAddJournalModal, setShowAddJournalModal] = useState(false);

  // Forms
  const [voucherForm, setVoucherForm] = useState({
    type: 'قبض' as 'قبض' | 'صرف',
    payee_payer: '',
    treasury: 'بنك الراجحي - الحساب التشغيلي',
    amount: '',
    date: new Date().toISOString().slice(0, 10),
  });
  const [voucherSearchQuery, setVoucherSearchQuery] = useState('');

  const [journalForm, setJournalForm] = useState({
    description: '',
    amount: '',
    branch: 'فرع الرياض الرئيسي',
    date: new Date().toISOString().slice(0, 10),
  });

  // EOSB Calculator
  const [eosbCalc, setEosbCalc] = useState({
    salary: '8500',
    years: '3.5',
    reason: 'resignation' as 'resignation' | 'termination',
  });

  const calculateEOSBResult = () => {
    const sal = parseFloat(eosbCalc.salary) || 0;
    const yrs = parseFloat(eosbCalc.years) || 0;
    const base = yrs <= 5 ? yrs * (sal / 2) : 5 * (sal / 2) + (yrs - 5) * sal;
    let rawBenefit = base;
    if (eosbCalc.reason === 'resignation') {
      if (yrs < 2) rawBenefit = 0;
      else if (yrs >= 2 && yrs < 5) rawBenefit = base * (1 / 3);
      else if (yrs >= 5 && yrs < 10) rawBenefit = base * (2 / 3);
    }
    return Math.round(rawBenefit * 100) / 100;
  };

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmt = parseFloat(voucherForm.amount) || 0;
    if (!voucherForm.payee_payer.trim() || parsedAmt <= 0) return;

    const voucherDate = voucherForm.date || new Date().toISOString().slice(0, 10);
    const voucherNo = `${voucherForm.type} #${60 + vouchers.length + 1}`;
    const paymentChannel: 'CASH' | 'ESCROW' | 'BANK' = voucherForm.treasury.includes('الصندوق')
      ? 'CASH'
      : voucherForm.treasury.includes('مساند')
      ? 'ESCROW'
      : 'BANK';

    const res = journalEngine.autoPostOperationalTransaction({
      companyId: activeCompany.id,
      transactionType: voucherForm.type === 'قبض' ? 'RECEIPT_VOUCHER' : 'PAYMENT_VOUCHER',
      referenceId: voucherNo,
      referenceNumber: voucherNo,
      partyName: voucherForm.payee_payer.trim(),
      amount: parsedAmt,
      paymentChannel,
      paymentMethod: paymentChannel === 'CASH' ? 'CASH' : 'BANK',
      entryDate: voucherDate,
      description: `سند ${voucherForm.type} — ${voucherForm.payee_payer.trim()} (${voucherForm.treasury})`,
      createdBy: 'المحاسب المالي',
    });

    if (res.error || !res.entry) {
      addNotification({
        title: 'تعذر ترحيل السند المالي',
        message: res.error || 'الفترة المالية مقفلة أو بيانات القيد غير مكتملة.',
        type: 'warning',
      });
      return;
    }

    const newV: Voucher = {
      id: `v-${Date.now()}`,
      voucher_no: voucherNo,
      type: voucherForm.type,
      date: voucherDate,
      payee_payer: voucherForm.payee_payer.trim(),
      treasury: voucherForm.treasury,
      amount: parsedAmt,
      status: 'معتمد',
      reconciled: false,
      journal_ref: res.entry.entryNumber,
      company_id: activeCompany.id,
      _autoJournalPosted: true,
      skipAutoJournal: true,
    };

    await realErpDataStore.addRecord<Voucher>(
      financeVouchersStorageKey,
      newV,
      vouchers
    );
    loadFinanceRecords();

    addNotification({
      title: `تم اعتماد وترحيل سند ${newV.type}`,
      message: `تم حفظ السند (${newV.voucher_no}) وترحيل القيد المحاسبي المتوازن (${res.entry.entryNumber}) دون ازدواجية.`,
      type: 'success',
    });

    setShowAddVoucherModal(false);
    setVoucherForm({
      type: 'قبض',
      payee_payer: '',
      treasury: 'بنك الراجحي - الحساب التشغيلي',
      amount: '',
      date: new Date().toISOString().slice(0, 10),
    });
  };

  const handleCreateJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(journalForm.amount) || 0;
    if (!journalForm.description.trim() || amt <= 0) return;

    const entryDate = journalForm.date || new Date().toISOString().slice(0, 10);
    const created = journalEngine.createJournalEntry(activeCompany.id, {
      entryDate,
      description: journalForm.description.trim(),
      entryType: 'MANUAL',
      branchName: journalForm.branch,
      createdBy: 'المحاسب المالي',
      autoPost: true,
      lines: [
        {
          accountCode: '110201',
          debit: amt,
          credit: 0,
          description: journalForm.description.trim(),
          costCenterName: journalForm.branch,
        },
        {
          accountCode: '410101',
          debit: 0,
          credit: amt,
          description: journalForm.description.trim(),
          costCenterName: journalForm.branch,
        },
      ],
    });

    if (created.error || !created.entry) {
      addNotification({
        title: 'تعذر ترحيل القيد المحاسبي',
        message: created.error || 'الفترة المالية مقفلة أو القيد غير متوازن.',
        type: 'warning',
      });
      return;
    }

    const officialEntryNo = created.entry.entryNumber;
    const newJ: FinanceJournalRow = {
      id: created.entry.id,
      ref_no: officialEntryNo,
      date: entryDate,
      description: journalForm.description.trim(),
      amount: amt,
      status: 'معتمد',
      branch: journalForm.branch,
      company_id: activeCompany.id,
      _autoJournalPosted: true,
      skipAutoJournal: true,
    };

    try {
      await createJournalEntry.mutateAsync({
        company_id: activeCompany.id === 'all' ? 'SAF' : activeCompany.id,
        entry_number: officialEntryNo,
        entry_date: newJ.date,
        narration: newJ.description,
        total_debit: amt,
        total_credit: amt,
        status: 'POSTED',
        branch: newJ.branch,
      });
    } catch {
      // non-blocking remote mirror when offline
    }

    await realErpDataStore.addRecord<FinanceJournalRow>(
      financeJournalsStorageKey,
      newJ,
      journals
    );
    loadFinanceRecords();

    addNotification({
      title: 'تم تسجيل وترحيل قيد اليومية',
      message: `تم ترحيل القيد المحاسبي برقم موحد (${officialEntryNo}) بمبلغ ${amt.toLocaleString()} ⃁ بنجاح.`,
      type: 'success',
    });

    setShowAddJournalModal(false);
    setJournalForm({
      description: '',
      amount: '',
      branch: 'فرع الرياض الرئيسي',
      date: new Date().toISOString().slice(0, 10),
    });
  };

  const filteredJournals = selectedBranch === 'ALL' ? journals : journals.filter(j => (j.branch || '').includes(selectedBranch));

  return (
    <div className="space-y-6">
      {/* Top Gallery-White Header Banner */}
      <div
        className="bg-white rounded-3xl p-6 border border-[#e0e0e0]"
      >
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3.5">
            <BusinessIllustration
              type="smacc-finance"
              size="sm"
              showBackground={false}
              className="!w-16 !h-14 shrink-0"
            />
            <div>
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <span className="pill-tag-mint" style={{ fontSize: '11px' }}>FINANCIAL & ACCOUNTING SUITE</span>
                <span className="pill-tag-shade" style={{ fontSize: '11px' }}>المعايير المحاسبية SOCPA / IFRS</span>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0]">
                  <CorporateAvatar name="إبراهيم الشمري" role="المدير المالي المعتمد" departmentId="finance" size="xs" status="verified" />
                  <span className="text-[10.5px] font-bold text-[#141414]">الاعتماد المالي: إبراهيم الشمري</span>
                </div>
              </div>
              <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 650, letterSpacing: '-0.02em', color: '#141414', margin: 0, fontFamily: 'var(--font-family-display)' }}>
                {isKasTrade ? 'الإدارة المالية والمحاسبة التجارية — شركة كاس' : 'الإدارة المالية والقوائم الختامية'}
              </h1>
              <p className="text-xs text-[#707070] mt-1 font-sans">
                {isKasTrade
                  ? <>المركز المالي، ميزان المراجعة، مبيعات المعارض وقطاع الأميال، ومستخلصات المنافسات التجارية لـ <strong className="text-[#141414]">{activeCompany.name}</strong></>
                  : <>المركز المالي، ميزان المراجعة، قائمة الدخل، قيود اليومية، وتسويات مساند لـ <strong className="text-[#141414]">{activeCompany.name}</strong></>}
              </p>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('open-document-extractor'))}
              className="button-outline-on-light"
              style={{ fontSize: '12px', padding: '6px 16px', minHeight: '38px', fontWeight: 700 }}
              title="رفع واستخلاص آلي لـ 100+ فاتورة أو مستندات PDF / Word / Excel أو قيود نظام محاسبي منفصل"
            >
              <FileCheck className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>رفع واستخلاص فواتير / مستندات (100+ فاتورة / PDF / Word / Excel)</span>
            </button>
            <button
              onClick={() => setShowAddJournalModal(true)}
              className="button-primary-pill"
              style={{ fontSize: '12px', padding: '6px 18px', minHeight: '38px' }}
            >
              <Plus className="w-4 h-4 ml-1 text-[#ffffff]" />
              <span>قيد يومية جديد</span>
            </button>
            <button
              onClick={() => setShowAddVoucherModal(true)}
              className="button-outline-on-light"
              style={{ fontSize: '12px', padding: '6px 16px', minHeight: '38px' }}
            >
              <Receipt className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>سند قبض / صرف</span>
            </button>

            <button
              onClick={() => exportData('trial-balance', TRIAL_BALANCE_DATA, 'excel', `ميزان المراجعة - ${activeCompany.name}`)}
              className="button-outline-on-light"
              style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px' }}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>Excel</span>
            </button>
            <button
              onClick={() => exportData('trial-balance', TRIAL_BALANCE_DATA, 'pdf', `ميزان المراجعة - ${activeCompany.name}`)}
              className="button-outline-on-light"
              style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px' }}
            >
              <FileText className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4-Category Accounting Sequence Header */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* Category 1: القوائم والمركز المالي */}
        <div className="card-pricing p-4 bg-white rounded-2xl border border-[#e0e0e0]  flex flex-col justify-between">
          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[#e0e0e0]">
            <PieChart className="w-4 h-4 text-[#141414]" />
            <span className="text-xs font-bold text-[#141414]">1. القوائم والمركز المالي</span>
          </div>
          <div className="space-y-1.5">
            {[
              { id: 'overview', label: 'اللوحة المالية العامة', icon: PieChart },
              { id: 'trial-balance', label: 'ميزان المراجعة (Trial Balance)', icon: Scale },
              { id: 'income-statement', label: 'قائمة الدخل والأرباح (P&L)', icon: TrendingUp },
              { id: 'financial-position', label: 'قائمة المركز المالي (Balance Sheet)', icon: Landmark },
              { id: 'cash-flow', label: 'قائمة التدفقات النقدية (Cash Flow)', icon: Coins },
              { id: 'financial-ratios', label: 'النسب المالية وخطة التحسين (16 نسبة)', icon: BarChart3 },
              { id: 'ifrs-engine', label: 'محرك وفحوصات IFRS (211 حساباً / 34 فحصاً)', icon: ShieldCheck },
            ].map(t => {
              const isActive = activeTab === t.id;
              const IconComp = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id as any)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-full text-xs transition-all ${
                    isActive
                      ? 'bg-[#141414] text-white font-bold '
                      : 'bg-[#f3f3f3] hover:bg-[#f3f3f3] text-[#141414] font-medium'
                  }`}
                >
                  <span>{t.label}</span>
                  <IconComp className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-[#707070]'}`} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Category 2: القيود والعمليات اليومية */}
        <div className="card-pricing p-4 bg-white rounded-2xl border border-[#e0e0e0]  flex flex-col justify-between">
          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[#e0e0e0]">
            <Receipt className="w-4 h-4 text-[#141414]" />
            <span className="text-xs font-bold text-[#141414]">2. القيود والعمليات اليومية</span>
          </div>
          <div className="space-y-1.5">
            {[
              { id: 'journals', label: 'دفتر القيود المحاسبية', icon: BookOpen },
              { id: 'vouchers', label: 'سندات القبض والصرف', icon: Receipt },
              { id: 'bank-reconciliation', label: 'التسوية والمطابقة البنكية', icon: Landmark },
              { id: 'transfers', label: 'التحويلات البنكية والصناديق', icon: Coins },
            ].map(t => {
              const isActive = activeTab === t.id;
              const IconComp = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id as any)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-full text-xs transition-all ${
                    isActive
                      ? 'bg-[#141414] text-white font-bold '
                      : 'bg-[#f3f3f3] hover:bg-[#f3f3f3] text-[#141414] font-medium'
                  }`}
                >
                  <span>{t.label}</span>
                  <IconComp className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-[#707070]'}`} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Category 3: الذمم التجارية / الاستقدام والزكاة */}
        <div className="card-pricing p-4 bg-white rounded-2xl border border-[#e0e0e0]  flex flex-col justify-between">
          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[#e0e0e0]">
            <Globe className="w-4 h-4 text-[#141414]" />
            <span className="text-xs font-bold text-[#141414]">
              {isKasTrade ? '3. الذمم التجارية والموردين والزكاة' : '3. الاستقدام والشركاء والزكاة'}
            </span>
          </div>
          <div className="space-y-1.5">
            {(isKasTrade
              ? [
                  { id: 'aging', label: 'أعمار الذمم التجارية والتقادم (Aging)', icon: Clock },
                  { id: 'eosb-zakat', label: 'نهاية الخدمة والزكاة الشرعية', icon: Calculator },
                  { id: 'vat-declaration', label: 'فواتير وضريبة المبيعات التجارية (ZATCA)', icon: Receipt },
                  { id: 'budget', label: 'موازنة المعارض والمنافسات التجارية', icon: BarChart3 },
                ]
              : [
                  { id: 'musaned-escrow', label: 'أمانات مساند (90 يوماً)', icon: ShieldCheck },
                  { id: 'suppliers-agents', label: 'حسابات الوكلاء (⃁ / $)', icon: Globe },
                  { id: 'aging', label: 'أعمار الذمم والتقادم (Aging)', icon: Clock },
                  { id: 'eosb-zakat', label: 'نهاية الخدمة والزكاة', icon: Calculator },
                ]
            ).map(t => {
              const isActive = activeTab === t.id;
              const IconComp = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id as any)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-full text-xs transition-all ${
                    isActive
                      ? 'bg-[#141414] text-white font-bold '
                      : 'bg-[#f3f3f3] hover:bg-[#f3f3f3] text-[#141414] font-medium'
                  }`}
                >
                  <span>{t.label}</span>
                  <IconComp className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-[#707070]'}`} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Category 4: الهيكل المحاسبي والإقفال */}
        <div className="card-pricing p-4 bg-white rounded-2xl border border-[#e0e0e0]  flex flex-col justify-between">
          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[#e0e0e0]">
            <FolderTree className="w-4 h-4 text-[#141414]" />
            <span className="text-xs font-bold text-[#141414]">4. الهيكل المحاسبي والضرائب</span>
          </div>
          <div className="space-y-1.5">
            {[
              { id: 'chart-of-accounts', label: 'شجرة الحسابات والدليل', icon: FolderTree },
              { id: 'vat-declaration', label: 'الإقرار الضريبي (ZATCA 15%)', icon: Receipt },
              { id: 'odoo-accounting', label: 'أتمتة Odoo (شروط السداد والضرائب)', icon: ShieldCheck },
              { id: 'budget', label: 'الميزانية التقديرية vs الفعلي', icon: BarChart3 },
              { id: 'period-closing', label: 'إقفال الفترات والسنوات', icon: Lock },
            ].map(t => {
              const isActive = activeTab === t.id;
              const IconComp = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id as any)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-full text-xs transition-all ${
                    isActive
                      ? 'bg-[#141414] text-white font-bold '
                      : 'bg-[#f3f3f3] hover:bg-[#f3f3f3] text-[#141414] font-medium'
                  }`}
                >
                  <span>{t.label}</span>
                  <IconComp className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-[#707070]'}`} />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (() => {
        const liveInvNetTotal = liveInvoices.reduce((s, inv) => s + extractInvoiceNetPreVat(inv), 0);
        const liveReceiptSum = vouchers.filter((v) => v.type === 'قبض').reduce((s, v) => s + (Number(v.amount) || 0), 0);
        const livePaymentSum = vouchers.filter((v) => v.type === 'صرف').reduce((s, v) => s + (Number(v.amount) || 0), 0);
        const manualRev = finIncData.musanedRev + finIncData.rentalRev;
        const manualExp = finIncData.directCostAgency + finIncData.shelterCost + finIncData.sellingExp + finIncData.adminExp + finIncData.depreciationExp;
        const ovRev = manualRev > 0 ? manualRev : (liveInvNetTotal > 0 ? liveInvNetTotal : liveReceiptSum);
        const ovExp = manualExp > 0 ? manualExp : livePaymentSum;
        const ovProfit = ovRev - ovExp;
        const ovMargin = ovRev > 0 ? Math.round((ovProfit / ovRev) * 100) : 0;
        const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return (
        <div className="space-y-6">
          <div className="stat-card-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <div className="card-pistachio-band" style={{ padding: '24px', borderRadius: '16px' }}>
              <div className="flex items-center justify-between mb-2">
                <span style={{ fontSize: '13px', fontWeight: 550, color: '#141414' }}>إجمالي الإيرادات المحققة</span>
                <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-[#141414]">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', letterSpacing: '-0.02em' }}>{fmt(ovRev)} ⃁</div>
              <div className="flex items-center justify-between mt-3">
                <span className="pill-tag-mint">{liveInvoices.length > 0 ? `${liveInvoices.length} فاتورة مسجلة` : 'محدث من السجلات الفعلية'}</span>
                <span className="text-[11px] text-[#707070]">{isKasTrade ? 'مبيعات المعارض والأميال والمنافسات' : 'عقود استقدام وتأجير'}</span>
              </div>
            </div>

            <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
              <div className="flex items-center justify-between mb-2">
                <span style={{ fontSize: '13px', fontWeight: 550, color: '#707070' }}>إجمالي المصروفات والتشغيل</span>
                <div className="w-8 h-8 rounded-full bg-[#f3f3f3] flex items-center justify-center text-[#141414]">
                  <TrendingDown className="w-4 h-4" />
                </div>
              </div>
              <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', letterSpacing: '-0.02em' }}>{fmt(ovExp)} ⃁</div>
              <div className="flex items-center justify-between mt-3">
                <span className="pill-tag-shade">مصاريف الفترة</span>
                <span className="text-[11px] text-[#707070]">{isKasTrade ? 'مشتريات بضائع، شحن، معارض' : 'تأشيرات، رواتب، إعاشة'}</span>
              </div>
            </div>

            <div className="card-pricing-featured" style={{ padding: '24px', borderRadius: '16px', background: '#f3f3f3', color: '#141414', border: '1px solid #e0e0e0' }}>
              <div className="flex items-center justify-between mb-2">
                <span style={{ fontSize: '13px', fontWeight: 550, color: '#707070' }}>صافي الأرباح التشغيلية</span>
                <div className="w-8 h-8 rounded-full bg-white border border-[#e0e0e0] flex items-center justify-center text-[#141414]">
                  <Coins className="w-4 h-4" />
                </div>
              </div>
              <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', letterSpacing: '-0.02em' }}>{fmt(ovProfit)} ⃁</div>
              <div className="flex items-center justify-between mt-3">
                <span className="pill-tag-mint">هامش ربح {ovMargin}%</span>
                <span className="text-[11px] text-[#707070]">الأداء المالي الفعلي</span>
              </div>
            </div>

            <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
              <div className="flex items-center justify-between mb-2">
                <span style={{ fontSize: '13px', fontWeight: 550, color: '#707070' }}>
                  {isKasTrade ? 'الضمانات البنكية ومستخلصات اعتماد' : 'أمانات مساند المعلقة (90 يوماً)'}
                </span>
                <div className="w-8 h-8 rounded-full bg-[#f3f3f3] flex items-center justify-center text-[#141414]">
                  <ShieldCheck className="w-4 h-4" />
                </div>
              </div>
              <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', letterSpacing: '-0.02em' }}>{fmt(finPosData.musanedEscrow)} ⃁</div>
              <div className="flex items-center justify-between mt-3">
                <span className="pill-tag-shade">{isKasTrade ? 'ضمانات جارية' : 'فترة الضمان'}</span>
                <span className="text-[11px] text-[#707070]">{isKasTrade ? 'مشاريع وتوريدات معتمدة' : 'حساب وسيط محمي'}</span>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* TAB 2: TRIAL BALANCE */}
      {activeTab === 'trial-balance' && (
        <div className="space-y-6">
          <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
              <div>
                <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#141414]" />
                  <span>ميزان المراجعة بالأرصدة والمجاميع (الرصيد النهائي مدين ودائن مع إمكانية الإخفاء)</span>
                </h3>
                <p className="text-xs text-[#707070] mt-1">
                  مطابقة الأرصدة الافتتاحية وحركات الفترة والرصيد النهائي (مدين / دائن) لجميع الحسابات
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowTbClosingCols((v) => !v)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                    showTbClosingCols
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                  }`}
                >
                  {showTbClosingCols ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>
                    {showTbClosingCols
                      ? 'إخفاء الرصيد النهائي (مدين / دائن)'
                      : 'إظهار الرصيد النهائي (مدين / دائن)'}
                  </span>
                </button>
                <button
                  onClick={() => exportData('trial-balance', TRIAL_BALANCE_DATA, 'excel', `ميزان المراجعة - ${activeCompany.name}`)}
                  className="button-outline-on-light"
                  style={{ padding: '4px 12px', fontSize: '11px', minHeight: '30px' }}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                  <span>Excel</span>
                </button>
                <button
                  onClick={() => exportData('trial-balance', TRIAL_BALANCE_DATA, 'pdf', `ميزان المراجعة - ${activeCompany.name}`)}
                  className="button-outline-on-light"
                  style={{ padding: '4px 12px', fontSize: '11px', minHeight: '30px' }}
                >
                  <FileText className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                  <span>PDF</span>
                </button>
                <button
                  onClick={() => exportData('trial-balance', TRIAL_BALANCE_DATA, 'print', `ميزان المراجعة - ${activeCompany.name}`)}
                  className="button-primary-pill"
                  style={{ padding: '4px 14px', fontSize: '11px', minHeight: '30px' }}
                >
                  <Printer className="w-3.5 h-3.5 ml-1" />
                  <span>طباعة</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3">رمز الحساب</th>
                    <th className="p-3">اسم الحساب المحاسبي</th>
                    <th className="p-3">النوع</th>
                    <th className="p-3">التصنيف المعتمد (Excel IFRS 34 / 314)</th>
                    <th className="p-3">المعيار والتدفق</th>
                    <th className="p-3 font-mono">افتتاحي مدين</th>
                    <th className="p-3 font-mono">افتتاحي دائن</th>
                    <th className="p-3 font-mono">حركة مدين</th>
                    <th className="p-3 font-mono">حركة دائن</th>
                    {showTbClosingCols && (
                      <th className="p-3 font-mono font-bold bg-[#f3f3f3] text-[#141414] border-x border-[#e0e0e0]">الرصيد النهائي مدين</th>
                    )}
                    {showTbClosingCols && (
                      <th className="p-3 font-mono font-bold bg-[#f3f3f3] text-[#141414] border-x border-[#e0e0e0]">الرصيد النهائي دائن</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {TRIAL_BALANCE_DATA.map((row) => {
                    const closingDebit = row.closing_debit;
                    const closingCredit = row.closing_credit;
                    return (
                      <tr
                        key={row.code}
                        onClick={() => setSelectedAccountForDrilldown(row)}
                        className="hover:bg-[#f3f3f3] cursor-pointer transition-colors"
                      >
                        <td className="p-3 font-mono font-bold text-[#141414]">{row.code}</td>
                        <td className="p-3 font-bold text-[#141414]">{row.name}</td>
                        <td className="p-3">
                          <Badge text={row.type} type="purple" />
                        </td>
                        <td className="p-3">
                          <div className="font-mono font-bold text-[11px] text-[#141414]">
                            {row.ifrsSubCode} — {row.ifrsSubItemName}
                          </div>
                          <div className="text-[10.5px] text-[#707070] mt-0.5">
                            {row.ifrsCode} ({row.ifrsItemName}) • {row.ifrsSection}
                          </div>
                        </td>
                        <td className="p-3">
                          <span className="font-mono text-[11px] font-bold text-[#141414] block">{row.ifrsRef}</span>
                          <span className="text-[10px] text-[#707070]">{row.cashFlowType}</span>
                        </td>
                        <td className="p-3 font-mono">{row.opening_debit.toLocaleString()}</td>
                        <td className="p-3 font-mono">{row.opening_credit.toLocaleString()}</td>
                        <td className="p-3 font-mono text-[#141414] font-bold">{row.period_debit.toLocaleString()}</td>
                        <td className="p-3 font-mono text-[#141414] font-bold">{row.period_credit.toLocaleString()}</td>
                        {showTbClosingCols && (
                          <td className="p-3 font-mono font-bold text-[#141414] bg-[#ffffff]">
                            {closingDebit > 0 ? `${closingDebit.toLocaleString()} ⃁` : '-'}
                          </td>
                        )}
                        {showTbClosingCols && (
                          <td className="p-3 font-mono font-bold text-[#141414] bg-[#ffffff]">
                            {closingCredit > 0 ? `${closingCredit.toLocaleString()} ⃁` : '-'}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-[#f3f3f3] text-[#141414] font-bold border-t-2 border-[#141414]">
                  <tr>
                    <td colSpan={5} className="p-3">الإجمالي الكلي لميزان المراجعة (متزن)</td>
                    <td className="p-3 font-mono">
                      {TRIAL_BALANCE_DATA.reduce((s, r) => s + r.opening_debit, 0).toLocaleString()} ⃁
                    </td>
                    <td className="p-3 font-mono">
                      {TRIAL_BALANCE_DATA.reduce((s, r) => s + r.opening_credit, 0).toLocaleString()} ⃁
                    </td>
                    <td className="p-3 font-mono">
                      {TRIAL_BALANCE_DATA.reduce((s, r) => s + r.period_debit, 0).toLocaleString()} ⃁
                    </td>
                    <td className="p-3 font-mono">
                      {TRIAL_BALANCE_DATA.reduce((s, r) => s + r.period_credit, 0).toLocaleString()} ⃁
                    </td>
                    {showTbClosingCols && (
                      <td className="p-3 font-mono">
                        {TRIAL_BALANCE_DATA.reduce((s, r) => s + r.closing_debit, 0).toLocaleString()} ⃁
                      </td>
                    )}
                    {showTbClosingCols && (
                      <td className="p-3 font-mono">
                        {TRIAL_BALANCE_DATA.reduce((s, r) => s + r.closing_credit, 0).toLocaleString()} ⃁
                      </td>
                    )}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Complete 211-Account IFRS Smart Trial Balance with Extended 314 Classifications */}
          <IfrsFinancialEngineWorkspace initialSection="trial-balance" />
        </div>
      )}

      {/* TAB 3: BALANCE SHEET */}
      {activeTab === 'financial-position' && (
        <div className="space-y-6">
          <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
              <div>
                <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-[#141414]" />
                  <span>قائمة المركز المالي الموحدة القابلة للتوسع وإضافة حقول الأصول (IAS 1 Balance Sheet)</span>
                </h3>
                <p className="text-xs text-[#707070] mt-1">
                  مطابقة الأصول مع الخصوم وحقوق الملكية مع إمكانية إضافة حقول جديدة للأصول وتعديل وتوسيع كافة الأقسام
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() =>
                    exportData(
                      'balance-sheet',
                      liveBalanceSheetExportRows,
                      'excel',
                      `المركز المالي - ${activeCompany.name}`
                    )
                  }
                  className="button-outline-on-light"
                  style={{ padding: '4px 12px', fontSize: '11px', minHeight: '30px' }}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                  <span>Excel</span>
                </button>
                <button
                  onClick={() =>
                    exportData(
                      'balance-sheet',
                      liveBalanceSheetExportRows,
                      'pdf',
                      `المركز المالي - ${activeCompany.name}`
                    )
                  }
                  className="button-outline-on-light"
                  style={{ padding: '4px 12px', fontSize: '11px', minHeight: '30px' }}
                >
                  <FileText className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                  <span>PDF</span>
                </button>
                <ExportDropdown
                  sectionKey="balance-sheet"
                  data={liveBalanceSheetExportRows}
                  customTitle={`قائمة المركز المالي - ${activeCompany.name}`}
                  buttonLabel="خيارات التصدير"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-5 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
                <div className="flex justify-between items-center font-bold text-[#141414] border-b border-[#e0e0e0] pb-2 text-sm">
                  <span>1. الأصول (Assets — IAS 1 / IAS 16 / IFRS 16) — قابلة للتعديل المباشر</span>
                  <span className="font-mono">
                    {(finPosData.cash + finPosData.musanedEscrow + finPosData.receivables + finPosData.ppeNet).toLocaleString()} ⃁
                  </span>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="font-bold text-[#141414]">الأصول المتداولة (Current Assets):</div>
                  <div className="flex justify-between items-center py-1 border-b border-[#e0e0e0] text-[#707070]">
                    <span>النقدية والصناديق والبنوك (A-10 | IAS 7):</span>
                    <input
                      type="number"
                      value={finPosData.cash}
                      onChange={(e) => setFinPosData({ ...finPosData, cash: parseFloat(e.target.value) || 0 })}
                      className="w-32 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-[#e0e0e0] text-[#707070]">
                    <span>{isKasTrade ? 'الضمانات البنكية ومستخلصات اعتماد (A-07 | IFRS 15):' : 'أمانات مساند المعلقة (A-07 | IFRS 15):'}</span>
                    <input
                      type="number"
                      value={finPosData.musanedEscrow}
                      onChange={(e) => setFinPosData({ ...finPosData, musanedEscrow: parseFloat(e.target.value) || 0 })}
                      className="w-32 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-[#e0e0e0] text-[#707070]">
                    <span>المدينون وأرصدة العملاء بالصافي (A-07 | IFRS 9):</span>
                    <input
                      type="number"
                      value={finPosData.receivables}
                      onChange={(e) => setFinPosData({ ...finPosData, receivables: parseFloat(e.target.value) || 0 })}
                      className="w-32 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                  <div className="font-bold text-[#141414] pt-2">الأصول غير المتداولة (Non-Current Assets):</div>
                  <div className="flex justify-between items-center py-1 text-[#707070]">
                    <span>صافي الممتلكات والآلات والمعدات وحق الاستخدام (A-01/A-02 | IAS 16):</span>
                    <input
                      type="number"
                      value={finPosData.ppeNet}
                      onChange={(e) => setFinPosData({ ...finPosData, ppeNet: parseFloat(e.target.value) || 0 })}
                      className="w-32 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
                <div className="flex justify-between items-center font-bold text-[#141414] border-b border-[#e0e0e0] pb-2 text-sm">
                  <span>2. الخصوم وحقوق الملكية (Liabilities & Equity — IAS 1) — قابلة للتعديل</span>
                  <span className="font-mono">
                    {(finPosData.payables + finPosData.eosb + finPosData.vatZakat + finPosData.shareCapital + finPosData.retainedEarnings).toLocaleString()} ⃁
                  </span>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="font-bold text-[#141414]">الخصوم والالتزامات (Liabilities):</div>
                  <div className="flex justify-between items-center py-1 border-b border-[#e0e0e0] text-[#707070]">
                    <span>مستحقات الموردين والوكلاء الخارجيين (L-04 | IAS 1.69):</span>
                    <input
                      type="number"
                      value={finPosData.payables}
                      onChange={(e) => setFinPosData({ ...finPosData, payables: parseFloat(e.target.value) || 0 })}
                      className="w-32 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-[#e0e0e0] text-[#707070]">
                    <span>مخصص مكافأة نهاية الخدمة للموظفين (L-03 | IAS 19):</span>
                    <input
                      type="number"
                      value={finPosData.eosb}
                      onChange={(e) => setFinPosData({ ...finPosData, eosb: parseFloat(e.target.value) || 0 })}
                      className="w-32 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-[#e0e0e0] text-[#707070]">
                    <span>ضريبة القيمة المضافة ومستحقات الزكاة (L-05/L-08 | ZATCA):</span>
                    <input
                      type="number"
                      value={finPosData.vatZakat}
                      onChange={(e) => setFinPosData({ ...finPosData, vatZakat: parseFloat(e.target.value) || 0 })}
                      className="w-32 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                  <div className="font-bold text-[#141414] pt-2">حقوق الملكية (Equity):</div>
                  <div className="flex justify-between items-center py-1 border-b border-[#e0e0e0] text-[#707070]">
                    <span>رأس المال المدفوع والاحتياطي النظامي (E-01/E-02 | IAS 1.78):</span>
                    <input
                      type="number"
                      value={finPosData.shareCapital}
                      onChange={(e) => setFinPosData({ ...finPosData, shareCapital: parseFloat(e.target.value) || 0 })}
                      className="w-32 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                  <div className="flex justify-between items-center py-1 text-[#707070]">
                    <span>الأرباح المبقاة وصافي ربح السنة (E-03 | IAS 1.106):</span>
                    <input
                      type="number"
                      value={finPosData.retainedEarnings}
                      onChange={(e) => setFinPosData({ ...finPosData, retainedEarnings: parseFloat(e.target.value) || 0 })}
                      className="w-32 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Expandable IFRS Balance Sheet with Custom Asset Fields & Inline Add/Edit */}
          <IfrsFinancialEngineWorkspace initialSection="statements" initialStatementView="balance-sheet" />
        </div>
      )}

      {/* TAB 4: INCOME STATEMENT */}
      {activeTab === 'income-statement' && (
        <div className="space-y-6">
          <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
              <div>
                <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#141414]" />
                  <span>قائمة الدخل الشاملة والأرباح والخسائر القابلة للتعديل المباشر (IAS 1 / IFRS 18 Income Statement & OCI)</span>
                </h3>
                <p className="text-xs text-[#707070] mt-1">
                  عدّل أي بند إيراد أو تكلفة أو مصروف مباشرة ليتم إعادة احتساب مجمل الربح، EBITDA، وصافي الربح تلقائياً
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() =>
                    exportData(
                      'income-statement',
                      liveIncomeStatementExportRows,
                      'excel',
                      `قائمة الدخل - ${activeCompany.name}`
                    )
                  }
                  className="button-outline-on-light"
                  style={{ padding: '4px 12px', fontSize: '11px', minHeight: '30px' }}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                  <span>Excel</span>
                </button>
                <button
                  onClick={() =>
                    exportData(
                      'income-statement',
                      liveIncomeStatementExportRows,
                      'pdf',
                      `قائمة الدخل - ${activeCompany.name}`
                    )
                  }
                  className="button-outline-on-light"
                  style={{ padding: '4px 12px', fontSize: '11px', minHeight: '30px' }}
                >
                  <FileText className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                  <span>PDF</span>
                </button>
                <ExportDropdown
                  sectionKey="income-statement"
                  data={liveIncomeStatementExportRows}
                  customTitle={`قائمة الدخل الشاملة - ${activeCompany.name}`}
                  buttonLabel="خيارات التصدير"
                />
              </div>
            </div>

            {(() => {
              const totalRev = finIncData.musanedRev + finIncData.rentalRev;
              const grossProfit = totalRev - finIncData.directCostAgency - finIncData.shelterCost;
              const ebitda = grossProfit - finIncData.sellingExp - finIncData.adminExp;
              const netProfit = ebitda - finIncData.depreciationExp;
              const gpMargin = totalRev > 0 ? ((grossProfit / totalRev) * 100).toFixed(1) : '0.0';
              const netMargin = totalRev > 0 ? ((netProfit / totalRev) * 100).toFixed(1) : '0.0';
              return (
                <div className="max-w-4xl mx-auto p-6 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-3 text-xs">
                  <div className="flex justify-between items-center py-2 border-b border-[#e0e0e0] font-bold text-[#141414]">
                    <span>
                      {isKasTrade
                        ? '1. صافي مبيعات المعارض التجارية وقطاع الأميال (R-01 | IFRS 15):'
                        : '1. إيرادات خدمات التوسط في الاستقدام (مساند — R-01 | IFRS 15):'}
                    </span>
                    <input
                      type="number"
                      value={finIncData.musanedRev}
                      onChange={(e) => setFinIncData({ ...finIncData, musanedRev: parseFloat(e.target.value) || 0 })}
                      className="w-36 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                  <div className="flex justify-between items-center py-2 border-b border-[#e0e0e0] font-bold text-[#141414]">
                    <span>
                      {isKasTrade
                        ? '2. إيرادات مستخلصات وأوامر توريد المنافسات الحكومية (R-01 | IFRS 15):'
                        : '2. إيرادات عقود التأجير والتشغيل ونقل الكفالة (R-01 | IFRS 15):'}
                    </span>
                    <input
                      type="number"
                      value={finIncData.rentalRev}
                      onChange={(e) => setFinIncData({ ...finIncData, rentalRev: parseFloat(e.target.value) || 0 })}
                      className="w-36 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                    />
                  </div>
                  <div className="flex justify-between py-2.5 bg-[#f3f3f3] px-3 rounded-xl font-bold text-[#141414] border border-[#e0e0e0]">
                    <span>= إجمالي الإيرادات التشغيلية (Total Revenues — 100%):</span>
                    <span className="font-mono">{totalRev.toLocaleString()} ⃁</span>
                  </div>

                  <div className="pt-2 text-[#141414] space-y-1">
                    <div className="flex justify-between items-center py-1.5 border-b border-[#e0e0e0]">
                      <span>
                        {isKasTrade
                          ? '3. (-) تكلفة البضاعة المباعة والتوريدات المباشرة (COGS — R-02 | IAS 2):'
                          : '3. (-) تكلفة المكاتب الخارجية والتأشيرات وتذاكر السفر (R-02 | IAS 1.99):'}
                      </span>
                      <input
                        type="number"
                        value={finIncData.directCostAgency}
                        onChange={(e) => setFinIncData({ ...finIncData, directCostAgency: parseFloat(e.target.value) || 0 })}
                        className="w-36 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                      />
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-[#e0e0e0]">
                      <span>
                        {isKasTrade
                          ? '4. (-) مصاريف الشحن والتخليص الجمركي والمستودعات (R-02 | IAS 1.99):'
                          : '4. (-) مصاريف الإعاشة والإيواء والفحص الطبي والتأمين (R-02 | IAS 1.99):'}
                      </span>
                      <input
                        type="number"
                        value={finIncData.shelterCost}
                        onChange={(e) => setFinIncData({ ...finIncData, shelterCost: parseFloat(e.target.value) || 0 })}
                        className="w-36 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                      />
                    </div>
                    <div className="flex justify-between py-2 bg-[#f3f3f3] px-3 rounded-xl font-bold text-[#141414] border border-[#e0e0e0]">
                      <span>= مجمل الربح (Gross Profit — هامش {gpMargin}%):</span>
                      <span className="font-mono">{grossProfit.toLocaleString()} ⃁</span>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-[#e0e0e0]">
                      <span>5. (-) مصروفات البيع والتسويق وعمولات المبيعات (R-03 | IAS 1.99):</span>
                      <input
                        type="number"
                        value={finIncData.sellingExp}
                        onChange={(e) => setFinIncData({ ...finIncData, sellingExp: parseFloat(e.target.value) || 0 })}
                        className="w-36 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                      />
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-[#e0e0e0]">
                      <span>6. (-) الرواتب والأجور والمصروفات العمومية والإدارية (R-04 | IAS 1.99):</span>
                      <input
                        type="number"
                        value={finIncData.adminExp}
                        onChange={(e) => setFinIncData({ ...finIncData, adminExp: parseFloat(e.target.value) || 0 })}
                        className="w-36 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                      />
                    </div>
                    <div className="flex justify-between py-2 bg-[#f3f3f3] px-3 rounded-xl font-bold text-[#141414] border border-[#e0e0e0]">
                      <span>= الربح قبل الفوائد والضرائب والإهلاك والإطفاء (EBITDA — IFRS 18):</span>
                      <span className="font-mono">{ebitda.toLocaleString()} ⃁</span>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-[#e0e0e0]">
                      <span>7. (-) مصروف الإهلاك والإطفاء للأصول الثابتة وحق الاستخدام (R-10 | IAS 16):</span>
                      <input
                        type="number"
                        value={finIncData.depreciationExp}
                        onChange={(e) => setFinIncData({ ...finIncData, depreciationExp: parseFloat(e.target.value) || 0 })}
                        className="w-36 bg-white border border-[#e0e0e0] rounded-lg py-1 px-2 font-bold font-mono text-[#141414] text-left"
                      />
                    </div>
                  </div>

                  <div className="flex justify-between py-3.5 bg-[#f3f3f3] text-[#141414] border-2 border-[#141414] px-5 rounded-2xl font-bold text-sm">
                    <span>= صافي ربح السنة والربح التشغيلي (Net Profit / Total Comprehensive Income — هامش {netMargin}%):</span>
                    <span className="font-mono text-[#141414]">{netProfit.toLocaleString()} ⃁</span>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Complete Multi-Step IFRS 18 / IAS 1 Expandable Income Statement */}
          <IfrsFinancialEngineWorkspace initialSection="statements" initialStatementView="income-statement" />
        </div>
      )}

      {/* TAB: CASH FLOW STATEMENT */}
      {activeTab === 'cash-flow' && (() => {
        const manualRev = finIncData.musanedRev + finIncData.rentalRev;
        const manualExp = finIncData.directCostAgency + finIncData.shelterCost + finIncData.sellingExp + finIncData.adminExp + finIncData.depreciationExp;
        const liveInvNetTotal = liveInvoices.reduce((s, inv) => s + extractInvoiceNetPreVat(inv), 0);
        const liveReceiptSum = vouchers.filter((v) => v.type === 'قبض').reduce((s, v) => s + (Number(v.amount) || 0), 0);
        const livePaymentSum = vouchers.filter((v) => v.type === 'صرف').reduce((s, v) => s + (Number(v.amount) || 0), 0);
        const cfNetProfit = (manualRev > 0 ? manualRev : (liveInvNetTotal > 0 ? liveInvNetTotal : liveReceiptSum)) - (manualExp > 0 ? manualExp : livePaymentSum);
        const cfDepreciation = finIncData.depreciationExp;
        const cfReceivablesDelta = finPosData.receivables + finPosData.musanedEscrow;
        const cfPayablesDelta = finPosData.payables;
        const cfOperating = cfNetProfit + cfDepreciation - cfReceivablesDelta + cfPayablesDelta;
        const cfInvesting = -finPosData.ppeNet;
        const cfFinancing = 0;
        const cfNetChange = cfOperating + cfInvesting + cfFinancing;
        const cfOpeningCash = finPosData.cash;
        const cfClosingCash = cfOpeningCash + cfNetChange;
        const fmtAbs = (n: number) => Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const fmtDisplay = (n: number) => (n < 0 ? `(${fmtAbs(n)})` : fmtAbs(n));
        const fmtSigned = (n: number) => (n < 0 ? `(${fmtAbs(n)})` : (n > 0 ? `+${fmtAbs(n)}` : '0.00'));
        return (
        <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                <Coins className="w-4 h-4 text-[#141414]" />
                <span>قائمة التدفقات النقدية بالطريقة غير المباشرة (IAS 7 Cash Flow Statement)</span>
              </h3>
              <p className="text-xs text-[#707070] mt-1">
                حركة السيولة النقدية من الأنشطة التشغيلية والاستثمارية والتمويلية لـ {activeCompany.name}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="pill-tag-mint text-xs font-bold">
                صافي التغير النقدي: {fmtSigned(cfNetChange)} ⃁ (متزن)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
              <div className="text-xs font-bold text-[#141414] mb-1">صافي التدفقات التشغيلية</div>
              <div className="text-xl font-bold font-mono text-[#141414]">{fmtSigned(cfOperating)} ⃁</div>
              <div className="text-[10px] text-[#141414] mt-1">مقبوضات العقود وتغيرات رأس المال العامل</div>
            </div>

            <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
              <div className="text-xs font-bold text-[#141414] mb-1">صافي التدفقات الاستثمارية</div>
              <div className="text-xl font-bold font-mono text-[#141414]">{fmtSigned(cfInvesting)} ⃁</div>
              <div className="text-[10px] text-[#707070] mt-1">
                {isKasTrade ? 'تجهيزات معارض تجارية ومستودعات وأسطول توزيع' : 'تجهيزات ومعدات إيواء وسيارات'}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
              <div className="text-xs font-bold text-[#141414] mb-1">صافي التدفقات التمويلية</div>
              <div className="text-xl font-bold font-mono text-[#141414]">{fmtSigned(cfFinancing)} ⃁</div>
              <div className="text-[10px] text-[#707070] mt-1">لا توجد قروض أو توزيعات نقدية</div>
            </div>
          </div>

          {/* Detailed Statement Table */}
          <div className="max-w-3xl mx-auto bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] p-6 space-y-4 text-xs">
            <div>
              <div className="font-bold text-[#141414] pb-2 border-b border-[#e0e0e0]">1. التدفقات النقدية من الأنشطة التشغيلية (IAS 7.18):</div>
              <div className="space-y-2 pt-2">
                <div className="flex justify-between text-[#141414]">
                  <span>صافي الربح / (الخسارة) للفترة:</span>
                  <span className="font-mono font-bold">{fmtDisplay(cfNetProfit)} ⃁</span>
                </div>
                <div className="flex justify-between text-[#141414]">
                  <span>(+) استهلاك الأصول الثابتة (غير نقدي — IAS 7.20):</span>
                  <span className="font-mono font-bold">{fmtSigned(cfDepreciation)} ⃁</span>
                </div>
                <div className="flex justify-between text-[#141414]">
                  <span>
                    {isKasTrade
                      ? '(-) الزيادة في الذمم التجارية ومستخلصات اعتماد:'
                      : '(-) الزيادة في المدينين وحسابات مساند المعلقة:'}
                  </span>
                  <span className="font-mono font-bold text-[#141414]">{fmtSigned(-cfReceivablesDelta)} ⃁</span>
                </div>
                <div className="flex justify-between text-[#141414]">
                  <span>
                    {isKasTrade
                      ? '(+) الزيادة في الذمم الدائنة ومستحقات موردي البضائع:'
                      : '(+) الزيادة في الذمم الدائنة ومستحقات الوكلاء والموردين:'}
                  </span>
                  <span className="font-mono font-bold text-[#141414]">{fmtSigned(cfPayablesDelta)} ⃁</span>
                </div>
                <div className="flex justify-between bg-[#f3f3f3] p-2 rounded-lg font-bold text-[#141414]">
                  <span>صافي النقد المتوفر من / (المستخدم في) الأنشطة التشغيلية:</span>
                  <span className="font-mono">{fmtSigned(cfOperating)} ⃁</span>
                </div>
              </div>
            </div>

            <div>
              <div className="font-bold text-[#141414] pb-2 border-b border-[#e0e0e0]">2. التدفقات النقدية من الأنشطة الاستثمارية (IAS 7.16):</div>
              <div className="space-y-2 pt-2">
                <div className="flex justify-between text-[#141414]">
                  <span>
                    {isKasTrade
                      ? 'شراء أصول ثابتة وتجهيزات معارض تجارية ومستودعات:'
                      : 'شراء أصول ثابتة وتجهيزات فروع وإيواء:'}
                  </span>
                  <span className="font-mono font-bold text-[#141414]">{fmtSigned(cfInvesting)} ⃁</span>
                </div>
                <div className="flex justify-between bg-[#e0e0e0] p-2 rounded-lg font-bold text-[#141414]">
                  <span>صافي النقد المستخدم في الأنشطة الاستثمارية:</span>
                  <span className="font-mono">{fmtSigned(cfInvesting)} ⃁</span>
                </div>
              </div>
            </div>

            <div className="border-t-2 border-[#e0e0e0] pt-3 space-y-2">
              <div className="flex justify-between text-[#141414] font-bold">
                <span>رصيد النقدية وما في حكمها في بداية الفترة:</span>
                <span className="font-mono">{fmtDisplay(cfOpeningCash)} ⃁</span>
              </div>
              <div className="flex justify-between text-[#141414] font-bold">
                <span>صافي التغير في النقدية خلال الفترة:</span>
                <span className="font-mono">{fmtSigned(cfNetChange)} ⃁</span>
              </div>
              <div className="flex justify-between bg-[#f3f3f3] text-[#141414] border-2 border-[#141414] p-4 rounded-xl font-bold text-sm">
                <span>رصيد النقدية وما في حكمها في نهاية الفترة (البنوك والصناديق — IAS 7.45):</span>
                <span className="font-mono text-[#141414]">{fmtDisplay(cfClosingCash)} ⃁</span>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* TAB 5: JOURNALS */}
      {activeTab === 'journals' && (
        <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-bold text-[#141414] m-0">سجل القيود اليومية المحاسبية</h3>
              <select
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
              >
                <option value="ALL">جميع الفروع</option>
                {isKasTrade ? (
                  <>
                    <option value="المعرض">المعرض التجاري الرئيسي</option>
                    <option value="الأميال">قطاع الأميال التجاري</option>
                    <option value="المنافسات">إدارة المنافسات واعتماد</option>
                    <option value="مستودعات">مستودعات كاس المركزية</option>
                  </>
                ) : (
                  <>
                    <option value="الرياض">فرع الرياض</option>
                    <option value="جدة">فرع جدة</option>
                    <option value="الخبر">فرع الخبر</option>
                    <option value="الإيواء">مركز الإيواء</option>
                  </>
                )}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => exportData('journals', filteredJournals, 'excel', `القيود اليومية - ${activeCompany.name}`)}
                className="button-outline-on-light"
                style={{ padding: '4px 12px', fontSize: '11px', minHeight: '30px' }}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3">رقم القيد</th>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">الفرع</th>
                  <th className="p-3">البيان والشرح</th>
                  <th className="p-3 font-mono">المبلغ</th>
                  <th className="p-3">الحالة</th>
                  <th className="p-3 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {filteredJournals.map((j) => (
                  <tr key={j.id} className="hover:bg-[#f3f3f3]">
                    <td className="p-3 font-mono font-bold text-[#141414]">{j.ref_no}</td>
                    <td className="p-3 text-[#707070] font-mono">{j.date}</td>
                    <td className="p-3 font-bold text-[#141414]">{j.branch}</td>
                    <td className="p-3 text-[#141414]">{j.description}</td>
                    <td className="p-3 font-mono font-bold text-[#141414]">{j.amount.toLocaleString()} ⃁</td>
                    <td className="p-3">
                      <Badge text={j.status} type="success" />
                    </td>
                    <td className="p-3 text-center">
                      <button
                        onClick={() => setSelectedJournalForPrint(j)}
                        className="button-outline-on-light"
                        style={{ padding: '2px 8px', fontSize: '10.5px', minHeight: '24px' }}
                        title="معاينة وطباعة قيد اليومية"
                      >
                        <Printer className="w-3 h-3 ml-1 text-[#141414]" />
                        <span>طباعة</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: VOUCHERS */}
      {activeTab === 'vouchers' && (() => {
        const receiptCount = vouchers.filter((v) => v.type === 'قبض').length;
        const paymentCount = vouchers.filter((v) => v.type === 'صرف').length;
        const totalReceipts = vouchers.filter((v) => v.type === 'قبض').reduce((sum, v) => sum + v.amount, 0);
        const totalPayments = vouchers.filter((v) => v.type === 'صرف').reduce((sum, v) => sum + v.amount, 0);
        const netCashFlow = totalReceipts - totalPayments;

        const displayedVouchers = vouchers.filter((v) => {
          if (voucherFilterType === 'قبض' && v.type !== 'قبض') return false;
          if (voucherFilterType === 'صرف' && v.type !== 'صرف') return false;
          if (voucherSearchQuery.trim()) {
            const q = voucherSearchQuery.toLowerCase();
            return (
              (v.voucher_no || '').toLowerCase().includes(q) ||
              (v.payee_payer || '').toLowerCase().includes(q) ||
              (v.treasury || '').toLowerCase().includes(q) ||
              String(v.amount ?? '').includes(q) ||
              (v.date || '').includes(q)
            );
          }
          return true;
        });

        const currentSectionTitle =
          voucherFilterType === 'قبض'
            ? 'سندات القبض النقدية والبنكية'
            : voucherFilterType === 'صرف'
            ? 'سندات الصرف والمصروفات'
            : 'سجل سندات القبض والصرف';

        const currentSubtitle =
          voucherFilterType === 'قبض'
            ? 'توثيق المقبوضات النقدية والشيكات والتحويلات البنكية الواردة للشركة مع الترحيل المالي الفوري'
            : voucherFilterType === 'صرف'
            ? 'توثيق المصروفات التشغيلية والمستحقات والمدفوعات النقدية والبنكية الصادرة'
            : 'إدارة وتوثيق كافة الحركات المالية النقدية والبنكية المقبوضة والمصروفة';

        return (
          <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6 ">
            {/* Header with Title and Action Buttons */}
            <div className="flex items-center justify-between flex-wrap gap-4 pb-4 border-b border-[#e0e0e0]">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-[#141414] m-0">{currentSectionTitle}</h3>
                  <span
                    className={`text-[10.5px] px-2.5 py-0.5 rounded-full font-bold ${
                      voucherFilterType === 'قبض'
                        ? 'bg-[#f3f3f3] text-[#141414]'
                        : voucherFilterType === 'صرف'
                        ? 'bg-[#f3f3f3] text-[#141414]'
                        : 'bg-[#f3f3f3] text-[#141414]'
                    }`}
                  >
                    {voucherFilterType === 'قبض'
                      ? 'مقبوضات واردة'
                      : voucherFilterType === 'صرف'
                      ? 'مصروفات صادرة'
                      : 'شامل القبض والصرف'}
                  </span>
                </div>
                <p className="text-xs text-[#707070] m-0 mt-1">{currentSubtitle}</p>
              </div>

              {/* Quick Action Buttons */}
              <div className="flex items-center flex-wrap gap-2">
                {/* Add Receipt Voucher Button */}
                <button
                  type="button"
                  onClick={() => {
                    setVoucherForm({
                      type: 'قبض',
                      payee_payer: '',
                      treasury: 'بنك الراجحي - الحساب التشغيلي',
                      amount: '',
                      date: new Date().toISOString().slice(0, 10),
                    });
                    setShowAddVoucherModal(true);
                  }}
                  className="button-primary-pill  flex items-center gap-1"
                  style={{
                    padding: '6px 14px',
                    fontSize: '11.5px',
                    minHeight: '32px',
                    background: '#141414',
                    borderColor: '#141414',
                    color: '#ffffff',
                  }}
                  title="إصدار سند قبض نقدي أو بنكي جديد"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5 ml-1" />
                  <span>+ إضافة سند قبض جديد</span>
                </button>

                {/* Add Payment Voucher Button */}
                <button
                  type="button"
                  onClick={() => {
                    setVoucherForm({
                      type: 'صرف',
                      payee_payer: '',
                      treasury: 'بنك الراجحي - الحساب التشغيلي',
                      amount: '',
                      date: new Date().toISOString().slice(0, 10),
                    });
                    setShowAddVoucherModal(true);
                  }}
                  className="button-primary-pill  flex items-center gap-1"
                  style={{
                    padding: '6px 14px',
                    fontSize: '11.5px',
                    minHeight: '32px',
                    background: '#141414',
                    borderColor: '#141414',
                    color: '#ffffff',
                  }}
                  title="إصدار سند صرف أو مصروف جديد"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
                  <span>+ إضافة سند صرف جديد</span>
                </button>

                {/* 10-Format Export Dropdown */}
                <ExportDropdown
                  sectionKey="vouchers"
                  data={displayedVouchers}
                  customTitle={`${currentSectionTitle} - ${activeCompany.name}`}
                  buttonLabel="تصدير السندات (10 صيغ)"
                />
              </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-bold text-[#141414]">إجمالي المقبوضات (سندات القبض)</div>
                  <div className="text-base font-mono font-bold text-[#141414] mt-0.5">
                    {totalReceipts.toLocaleString()} <span className="text-[10px] font-sans">⃁</span>
                  </div>
                  <div className="text-[10px] text-[#141414] mt-0.5">{receiptCount} سند قبض مسجل</div>
                </div>
                <div className="w-9 h-9 rounded-full bg-[#f3f3f3] flex items-center justify-center text-[#141414]">
                  <ArrowDownLeft className="w-5 h-5" />
                </div>
              </div>

              <div className="p-3.5 bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-bold text-[#141414]">إجمالي المصروفات (سندات الصرف)</div>
                  <div className="text-base font-mono font-bold text-[#141414] mt-0.5">
                    {totalPayments.toLocaleString()} <span className="text-[10px] font-sans">⃁</span>
                  </div>
                  <div className="text-[10px] text-[#141414] mt-0.5">{paymentCount} سند صرف مسجل</div>
                </div>
                <div className="w-9 h-9 rounded-full bg-[#f3f3f3] flex items-center justify-center text-[#141414]">
                  <ArrowUpRight className="w-5 h-5" />
                </div>
              </div>

              <div className="p-3.5 bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-bold text-[#141414]">صافي التدفق النقدي</div>
                  <div
                    className={`text-base font-mono font-bold mt-0.5 ${
                      netCashFlow >= 0 ? 'text-[#141414]' : 'text-[#141414]'
                    }`}
                  >
                    {netCashFlow.toLocaleString()} <span className="text-[10px] font-sans">⃁</span>
                  </div>
                  <div className="text-[10px] text-[#707070] mt-0.5">الفرق بين المقبوضات والمدفوعات</div>
                </div>
                <div className="w-9 h-9 rounded-full bg-[#e0e0e0] flex items-center justify-center text-[#141414]">
                  <Landmark className="w-5 h-5" />
                </div>
              </div>

              <div className="p-3.5 bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-bold text-[#141414]">السندات المعروضة حالياً</div>
                  <div className="text-base font-mono font-bold text-[#141414] mt-0.5">
                    {displayedVouchers.length} <span className="text-[10px] font-sans">سند</span>
                  </div>
                  <div className="text-[10px] text-[#141414] mt-0.5">
                    {voucherFilterType === 'all'
                      ? 'جميع السندات'
                      : voucherFilterType === 'قبض'
                      ? 'تصفية: قبض فقط'
                      : 'تصفية: صرف فقط'}
                  </div>
                </div>
                <div className="w-9 h-9 rounded-full bg-[#f3f3f3] flex items-center justify-center text-[#141414]">
                  <Receipt className="w-5 h-5" />
                </div>
              </div>
            </div>

            {/* Filter Pills & Search Bar */}
            <div className="flex items-center justify-between flex-wrap gap-3 pt-2">
              <div className="flex items-center gap-1.5 p-1 bg-[#f3f3f3] rounded-full">
                <button
                  type="button"
                  onClick={() => setVoucherFilterType('all')}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                    voucherFilterType === 'all'
                      ? 'bg-[#141414] text-white '
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  الكل ({vouchers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setVoucherFilterType('قبض')}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-all flex items-center gap-1 ${
                    voucherFilterType === 'قبض'
                      ? 'bg-[#141414] text-white '
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  <ArrowDownLeft className="w-3 h-3" />
                  <span>سندات القبض ({receiptCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVoucherFilterType('صرف')}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-all flex items-center gap-1 ${
                    voucherFilterType === 'صرف'
                      ? 'bg-[#141414] text-white '
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  <ArrowUpRight className="w-3 h-3" />
                  <span>سندات الصرف ({paymentCount})</span>
                </button>
              </div>

              {/* Search Box */}
              <div className="relative min-w-[240px]">
                <Search className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-[#707070]" />
                <input
                  type="text"
                  placeholder="بحث برقم السند، المستفيد، الخزينة..."
                  value={voucherSearchQuery}
                  onChange={(e) => setVoucherSearchQuery(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 pr-8 pl-3 text-xs text-[#141414] placeholder-[#707070] focus:outline-none focus:border-[#141414]"
                />
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto rounded-2xl border border-[#e0e0e0]">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3">رقم السند</th>
                    <th className="p-3">النوع</th>
                    <th className="p-3">التاريخ</th>
                    <th className="p-3">المدفوع له / القابض</th>
                    <th className="p-3">الخزينة / الحساب</th>
                    <th className="p-3 font-mono">المبلغ</th>
                    <th className="p-3">الحالة</th>
                    <th className="p-3 text-center">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {displayedVouchers.length > 0 ? (
                    displayedVouchers.map((v) => (
                      <tr key={v.id} className="hover:bg-[#f3f3f3] transition-colors">
                        <td className="p-3 font-mono font-bold text-[#141414]">{v.voucher_no}</td>
                        <td className="p-3">
                          <Badge
                            text={v.type === 'قبض' ? 'سند قبض' : 'سند صرف'}
                            type={v.type === 'قبض' ? 'success' : 'danger'}
                          />
                        </td>
                        <td className="p-3 text-[#707070] font-mono">{v.date}</td>
                        <td className="p-3 font-bold text-[#141414]">
                          <div className="flex items-center gap-2">
                            <CorporateAvatar name={v.payee_payer} isClient={v.type === 'قبض'} departmentId="finance" size="sm" status="verified" />
                            <span>{v.payee_payer}</span>
                          </div>
                        </td>
                        <td className="p-3 text-[#707070]">{v.treasury}</td>
                        <td className="p-3 font-mono font-bold text-[#141414]">{v.amount.toLocaleString()} ⃁</td>
                        <td className="p-3">
                          <Badge text={v.status} type="success" />
                        </td>
                        <td className="p-3 text-center">
                          <button
                            onClick={() => setSelectedVoucherForPrint(v)}
                            className="button-outline-on-light hover:bg-[#f3f3f3] transition-colors"
                            style={{ padding: '3px 10px', fontSize: '11px', minHeight: '26px' }}
                            title="معاينة وطباعة السند المعتمد"
                          >
                            <Printer className="w-3 h-3 ml-1 text-[#141414]" />
                            <span>طباعة السند</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-[#707070]">
                        <Receipt className="w-8 h-8 mx-auto mb-2 text-[#141414]" />
                        <p className="text-xs font-bold text-[#707070] m-0">لا توجد سندات مطابقة لمعايير البحث والتصفية</p>
                        <p className="text-[11px] text-[#707070] m-0 mt-1">يمكنك إضافة سند جديد أو تغيير معايير البحث أعلاه</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* TAB: TREASURY, BANKS, CASH BOXES & INTER-ACCOUNT TRANSFERS (`banks-boxes` / `transfers`) */}
      {activeTab === 'transfers' && (() => {
        const treasuryAccounts = finCoaAccounts.filter(
          (a) =>
            !a.isHeader &&
            (a.code.startsWith('1101') || a.code.startsWith('1102') || a.code.startsWith('1103'))
        );
        const cashBoxesTotal = treasuryAccounts
          .filter((a) => a.code.startsWith('1101'))
          .reduce((s, a) => s + (Number(a.balance) || 0), 0);
        const banksTotal = treasuryAccounts
          .filter((a) => a.code.startsWith('1102'))
          .reduce((s, a) => s + (Number(a.balance) || 0), 0);
        const escrowTotal = treasuryAccounts
          .filter((a) => a.code.startsWith('1103'))
          .reduce((s, a) => s + (Number(a.balance) || 0), 0);
        const totalLiquidity = cashBoxesTotal + banksTotal + escrowTotal;
        const recentTransferJournals = engineJournals
          .filter(
            (j) =>
              j.sourceModule === 'TREASURY_TRANSFER' ||
              j.lines.filter((l) => l.accountCode.startsWith('1101') || l.accountCode.startsWith('1102') || l.accountCode.startsWith('1103')).length >= 2
          )
          .slice(0, 10);
        const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

        const handlePostTreasuryTransfer = async (e: React.FormEvent) => {
          e.preventDefault();
          const parsedAmt = Math.round((parseFloat(transferForm.amount) || 0) * 100) / 100;
          if (parsedAmt <= 0) {
            addNotification({
              title: 'مبلغ التحويل غير صالح',
              message: 'يرجى إدخال مبلغ تحويل أكبر من الصفر.',
              type: 'warning',
            });
            return;
          }
          if (transferForm.fromCode === transferForm.toCode) {
            addNotification({
              title: 'تعارض حسابات التحويل',
              message: 'لا يمكن التحويل من الحساب إلى نفس الحساب؛ يرجى اختيار حساب مستلم مختلف.',
              type: 'warning',
            });
            return;
          }

          const fromAcc = treasuryAccounts.find((a) => a.code === transferForm.fromCode);
          const toAcc = treasuryAccounts.find((a) => a.code === transferForm.toCode);
          const transferDesc =
            transferForm.description.trim() ||
            `تحويل سيولة بينية من (${transferForm.fromCode} - ${fromAcc?.nameAr || ''}) إلى (${transferForm.toCode} - ${toAcc?.nameAr || ''})`;

          const res = journalEngine.createJournalEntry(activeCompany.id, {
            entryDate: transferForm.date || new Date().toISOString().slice(0, 10),
            entryType: 'MANUAL',
            sourceModule: 'TREASURY_TRANSFER',
            sourceReference: transferForm.reference.trim() || `TRF-${Date.now().toString().slice(-5)}`,
            description: transferDesc,
            branchName: isKasTrade ? 'المعرض التجاري الرئيسي' : 'الإدارة المالية والخزينة',
            createdBy: 'أمين الخزينة والمحاسب المالي',
            autoPost: true,
            lines: [
              {
                accountCode: transferForm.toCode,
                accountName: toAcc?.nameAr || 'الحساب البنكي / الصندوق المستلم',
                debit: parsedAmt,
                credit: 0,
                description: `إيداع تحويل بيني وارد من ${fromAcc?.nameAr || transferForm.fromCode}`,
              },
              {
                accountCode: transferForm.fromCode,
                accountName: fromAcc?.nameAr || 'الحساب البنكي / الصندوق المحوّل منه',
                debit: 0,
                credit: parsedAmt,
                description: `سحب تحويل بيني صادر إلى ${toAcc?.nameAr || transferForm.toCode}`,
              },
            ],
          });

          if (res.error || !res.entry) {
            addNotification({
              title: 'تعذر ترحيل التحويل البيني',
              message: res.error || 'الفترة المالية مقفلة أو بيانات التحويل غير مكتملة.',
              type: 'warning',
            });
            return;
          }

          const newJ: FinanceJournalRow = {
            id: res.entry.id,
            ref_no: res.entry.entryNumber,
            date: transferForm.date || new Date().toISOString().slice(0, 10),
            description: transferDesc,
            amount: parsedAmt,
            status: 'معتمد',
            branch: 'الإدارة المالية والخزينة',
            company_id: activeCompany.id,
            _autoJournalPosted: true,
            skipAutoJournal: true,
          };

          await realErpDataStore.addRecord<FinanceJournalRow>(
            financeJournalsStorageKey,
            newJ,
            journals
          );
          loadFinanceRecords();

          addNotification({
            title: 'تم اعتماد وترحيل التحويل البيني',
            message: `تم ترحيل قيد التحويل المتوازن (${res.entry.entryNumber}) بمبلغ ${fmt(parsedAmt)} ⃁ وتحديث أرصدة البنوك والصناديق فوراً.`,
            type: 'success',
          });

          setTransferForm((prev) => ({
            ...prev,
            amount: '',
            reference: `TRF-${new Date().getFullYear()}-${String(engineJournals.length + 2).padStart(2, '0')}`,
          }));
        };

        return (
          <div className="space-y-6">
            <div className="card-pricing p-6 bg-white rounded-[24px] border border-[#e0e0e0] space-y-6">
              <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-[#e0e0e0]">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="pill-tag-mint text-[11px]">TREASURY, BANKS & CASH BOXES</span>
                    <span className="pill-tag-shade text-[11px]">حسابات 1101xx / 1102xx / 110301</span>
                  </div>
                  <h3 className="text-base font-bold text-[#141414] mt-1 mb-0 flex items-center gap-2">
                    <ArrowLeftRight className="w-5 h-5 text-[#141414]" />
                    <span>إدارة البنوك والصناديق والخزائن والتحويلات البينية</span>
                  </h3>
                  <p className="text-xs text-[#707070] mt-1">
                    متابعة الأرصدة الحية للصناديق النقدية وعهد الفروع والحسابات البنكية ومحفظة الضمان مع ترحيل التحويلات البينية المزدوجة لـ {activeCompany.name}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    exportData(
                      'trial-balance',
                      treasuryAccounts.map((a) => ({
                        'رمز الحساب': a.code,
                        'اسم البنك / الصندوق': a.nameAr,
                        'الرصيد الافتتاحي (⃁)': a.openingBalance,
                        'إجمالي الإيداعات والوارد (مدين ⃁)': a.currentDebit,
                        'إجمالي المسحوبات والصادر (دائن ⃁)': a.currentCredit,
                        'الرصيد الختامي الفعلي (⃁)': a.balance,
                      })),
                      'excel',
                      `أرصدة_البنوك_والصناديق_${activeCompany.name}`
                    )
                  }
                  className="button-outline-on-light rounded-full"
                  style={{ padding: '6px 14px', fontSize: '11.5px' }}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                  <span>تصدير كشف الخزينة والبنوك</span>
                </button>
              </div>

              {/* Liquidity KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0]">
                  <div className="text-xs font-bold text-[#707070]">الصناديق النقدية وعهد الفروع (1101)</div>
                  <div className="text-xl font-mono font-bold text-[#141414] mt-1">{fmt(cashBoxesTotal)} ⃁</div>
                  <div className="text-[10.5px] text-[#707070] mt-1">الصندوق الرئيسي وعهد التشغيل</div>
                </div>
                <div className="p-4 rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0]">
                  <div className="text-xs font-bold text-[#707070]">الحسابات الجارية بالبنوك المحلية (1102)</div>
                  <div className="text-xl font-mono font-bold text-[#141414] mt-1">{fmt(banksTotal)} ⃁</div>
                  <div className="text-[10.5px] text-[#707070] mt-1">مصرف الراجحي، البنك الأهلي SNB، بنك الرياض</div>
                </div>
                <div className="p-4 rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0]">
                  <div className="text-xs font-bold text-[#707070]">
                    {isKasTrade ? 'الضمانات والمحافظ البنكية (1103)' : 'محفظة أمانات مساند (110301)'}
                  </div>
                  <div className="text-xl font-mono font-bold text-[#141414] mt-1">{fmt(escrowTotal)} ⃁</div>
                  <div className="text-[10.5px] text-[#707070] mt-1">أرصدة مقيدة وتحت التسوية</div>
                </div>
                <div className="p-4 rounded-[24px] bg-[#141414] text-[#ffffff]">
                  <div className="text-xs font-bold text-[#e0e0e0]">إجمالي السيولة النقدية والبنكية</div>
                  <div className="text-xl font-mono font-bold text-[#ffffff] mt-1">{fmt(totalLiquidity)} ⃁</div>
                  <div className="text-[10.5px] text-[#e0e0e0] mt-1">{treasuryAccounts.length} حسابات خزينة وبنوك نشطة</div>
                </div>
              </div>

              {/* Live COA Treasury Accounts Table */}
              <div className="overflow-x-auto rounded-[24px] border border-[#e0e0e0]">
                <table className="w-full text-right text-xs text-[#141414]">
                  <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                    <tr>
                      <th className="p-3">رمز الحساب</th>
                      <th className="p-3">اسم البنك / الصندوق / الخزينة</th>
                      <th className="p-3">التصنيف</th>
                      <th className="p-3 font-mono">الرصيد الافتتاحي</th>
                      <th className="p-3 font-mono">حركة وارد (مدين)</th>
                      <th className="p-3 font-mono">حركة صادر (دائن)</th>
                      <th className="p-3 font-mono">الرصيد الختامي الحي</th>
                      <th className="p-3 text-center">كشف الحركات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e0e0e0]">
                    {treasuryAccounts.map((acc) => (
                      <tr key={acc.code} className="hover:bg-[#f3f3f3] transition-colors">
                        <td className="p-3 font-mono font-bold text-[#141414]">{acc.code}</td>
                        <td className="p-3 font-bold text-[#141414]">{acc.nameAr}</td>
                        <td className="p-3">
                          <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                            {acc.code.startsWith('1101')
                              ? 'صندوق وعهد نقدية'
                              : acc.code.startsWith('1102')
                              ? 'حساب بنكي جارٍ'
                              : 'محفظة ضمان وسيطة'}
                          </span>
                        </td>
                        <td className="p-3 font-mono">{fmt(Number(acc.openingBalance) || 0)} ⃁</td>
                        <td className="p-3 font-mono font-bold">{fmt(Number(acc.currentDebit) || 0)} ⃁</td>
                        <td className="p-3 font-mono font-bold">{fmt(Number(acc.currentCredit) || 0)} ⃁</td>
                        <td className="p-3 font-mono font-bold text-[#141414]">{fmt(Number(acc.balance) || 0)} ⃁</td>
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedAccountForDrilldown({
                                code: acc.code,
                                name: acc.nameAr,
                                type: acc.category,
                                balance: acc.balance,
                              })
                            }
                            className="button-outline-on-light rounded-full"
                            style={{ padding: '3px 12px', fontSize: '11px', minHeight: '26px' }}
                          >
                            <Eye className="w-3 h-3 ml-1" />
                            <span>كشف الحساب</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Inter-Account Transfer Form */}
              <form
                onSubmit={handlePostTreasuryTransfer}
                className="p-5 rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-4"
              >
                <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-[#e0e0e0]">
                  <div>
                    <h4 className="text-xs font-bold text-[#141414] m-0">
                      تحويل بين البنوك والصناديق (قيد يومية مزدوج متوازن فوري)
                    </h4>
                    <p className="text-[11px] text-[#707070] mt-0.5">
                      يرحّل قيد تحويل متوازن (من حـ/ المستلم مدين إلى حـ/ المحوّل منه دائن) مع التحقق من إقفال الفترات المالية
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] font-mono font-bold text-[#141414]">
                    Dr {transferForm.toCode} / Cr {transferForm.fromCode}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">التحويل من حساب (دائن — مصدر السيولة) *</label>
                    <select
                      value={transferForm.fromCode}
                      onChange={(e) => setTransferForm({ ...transferForm, fromCode: e.target.value })}
                      className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                    >
                      {treasuryAccounts.map((acc) => (
                        <option key={`from-${acc.code}`} value={acc.code}>
                          {acc.code} — {acc.nameAr} ({fmt(Number(acc.balance) || 0)} ⃁)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">التحويل إلى حساب (مدين — الجهة المستلمة) *</label>
                    <select
                      value={transferForm.toCode}
                      onChange={(e) => setTransferForm({ ...transferForm, toCode: e.target.value })}
                      className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                    >
                      {treasuryAccounts.map((acc) => (
                        <option key={`to-${acc.code}`} value={acc.code}>
                          {acc.code} — {acc.nameAr} ({fmt(Number(acc.balance) || 0)} ⃁)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">مبلغ التحويل (⃁) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={transferForm.amount}
                      onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
                      placeholder="0.00"
                      className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs font-mono font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">تاريخ التحويل *</label>
                    <input
                      type="date"
                      value={transferForm.date}
                      onChange={(e) => setTransferForm({ ...transferForm, date: e.target.value })}
                      className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs font-mono font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">رقم المرجع / الحوالة البنكية</label>
                    <input
                      type="text"
                      value={transferForm.reference}
                      onChange={(e) => setTransferForm({ ...transferForm, reference: e.target.value })}
                      placeholder="TRF-2026-01"
                      className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs font-mono text-[#141414] focus:border-[#141414] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">البيان والغرض التشغيلي</label>
                    <input
                      type="text"
                      value={transferForm.description}
                      onChange={(e) => setTransferForm({ ...transferForm, description: e.target.value })}
                      placeholder="تغذية الصندوق الرئيسي أو تحويل بين الحسابات البنكية..."
                      className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end pt-2">
                  <button
                    type="submit"
                    className="px-6 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-[#2a2a2a] transition-colors"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>تنفيذ التحويل البيني وترحيل القيد الفوري</span>
                  </button>
                </div>
              </form>

              {/* Recent Inter-Account Transfer Entries */}
              {recentTransferJournals.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-[#141414]">أحدث قيود التحويلات البينية وحركات الخزينة المرحلة:</h4>
                  <div className="overflow-x-auto rounded-[24px] border border-[#e0e0e0]">
                    <table className="w-full text-right text-xs text-[#141414]">
                      <thead className="bg-[#f3f3f3] font-bold border-b border-[#e0e0e0]">
                        <tr>
                          <th className="p-3">رقم القيد</th>
                          <th className="p-3">التاريخ</th>
                          <th className="p-3">البيان</th>
                          <th className="p-3 font-mono">المبلغ (⃁)</th>
                          <th className="p-3">الحالة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e0e0e0]">
                        {recentTransferJournals.map((tj) => (
                          <tr key={tj.id} className="hover:bg-[#f3f3f3]">
                            <td className="p-3 font-mono font-bold">{tj.entryNumber}</td>
                            <td className="p-3 font-mono text-[#707070]">{tj.date || tj.entryDate}</td>
                            <td className="p-3">{tj.description}</td>
                            <td className="p-3 font-mono font-bold">{fmt(tj.totalDebit)} ⃁</td>
                            <td className="p-3">
                              <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                                مرحل ومعتمد
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB: MUSANED 90-DAY ESCROW PORTFOLIO */}
      {activeTab === 'musaned-escrow' && (() => {
        const nowMs = Date.now();
        const hydratedEscrowRows: MusanedEscrowRow[] =
          liveContracts.length > 0 && !isKasTrade
            ? liveContracts.map((ctr: any, idx: number) => {
                const rawDate = String(
                  ctr.arrival_date || ctr.start_date || ctr.contract_date || ctr.date || ctr.created_at || '2026-05-05'
                ).slice(0, 10);
                const parsedMs = new Date(rawDate).getTime();
                const computedDays =
                  ctr.days_elapsed !== undefined
                    ? Number(ctr.days_elapsed)
                    : !isNaN(parsedMs)
                    ? Math.max(0, Math.floor((nowMs - parsedMs) / 86_400_000))
                    : 90;
                const grossSar =
                  Number(ctr.escrow_amount ?? ctr.total_amount ?? ctr.contract_value ?? ctr.amount ?? 17250) || 17250;
                return {
                  id: String(ctr.contract_no || ctr.contract_number || ctr.musaned_no || ctr.id || `${activeCompany.id}-MSN-${idx + 1}`),
                  client: String(ctr.client_name || ctr.sponsor_name || ctr.customer_name || 'عميل عقد استقدام'),
                  arrivalDate: rawDate,
                  daysElapsed: computedDays,
                  grossSar: Math.round(grossSar * 100) / 100,
                };
              })
            : getDefaultMusanedEscrowByCompany(activeCompany.id);

        return (
          <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-5 motion-snap-enter">
            <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="pill-tag-mint text-[11px]">MUSANED 90-DAY ESCROW</span>
                  <span className="pill-tag-shade text-[11px]">حساب 110301 — ذمم وعقود أمانات مساند</span>
                </div>
                <h3 className="text-sm font-bold text-[#141414] mt-1 mb-0">
                  محفظة أمانات مساند المعلقة وفترة الضمان النظامية (90 يوماً)
                </h3>
                <p className="text-xs text-[#707070] mt-1">
                  تحرير الدفعات المكتملة لفترة التجربة (90 يوماً) آلياً إلى الحساب البنكي مع احتساب عمولة بوابة مساند (2.5%) وضريبة المدخلات المستردة (15%)
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3">رقم عقد مساند</th>
                    <th className="p-3">العميل / الكفيل</th>
                    <th className="p-3">تاريخ الوصول</th>
                    <th className="p-3">أيام الضمان</th>
                    <th className="p-3 font-mono">إجمالي الأمانة (⃁)</th>
                    <th className="p-3 font-mono">عمولة مساند + الضريبة</th>
                    <th className="p-3 font-mono">صافي التحرير للبنك (⃁)</th>
                    <th className="p-3 text-center">إجراء التسوية والتحرير</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {hydratedEscrowRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-xs text-[#707070]">
                        لا توجد عقود أمانات مساند معلقة لهذه الشركة حالياً.
                      </td>
                    </tr>
                  ) : (
                    hydratedEscrowRows.map((escrow) => {
                      const fee = Math.round(escrow.grossSar * 0.025 * 100) / 100;
                      const vatOnFee = Math.round(fee * 0.15 * 100) / 100;
                      const netBank = Math.round((escrow.grossSar - fee - vatOnFee) * 100) / 100;
                      const isReleased = releasedEscrowIds.includes(escrow.id);
                      const isUnderGuarantee = escrow.daysElapsed < 90;
                      return (
                        <tr key={escrow.id} className="hover:bg-[#f3f3f3]">
                          <td className="p-3 font-mono font-bold text-[#141414]">{escrow.id}</td>
                          <td className="p-3 font-bold text-[#141414]">{escrow.client}</td>
                          <td className="p-3 font-mono text-[#707070]">{escrow.arrivalDate}</td>
                          <td className="p-3">
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                              {escrow.daysElapsed} / 90 يوم
                            </span>
                          </td>
                          <td className="p-3 font-mono font-bold text-[#141414]">{escrow.grossSar.toLocaleString()} ⃁</td>
                          <td className="p-3 font-mono text-[#707070]">{(fee + vatOnFee).toLocaleString()} ⃁</td>
                          <td className="p-3 font-mono font-bold text-[#141414]">{netBank.toLocaleString()} ⃁</td>
                          <td className="p-3 text-center">
                            {isReleased ? (
                              <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] inline-flex items-center gap-1">
                                <Check className="w-3.5 h-3.5" />
                                <span>تم التحرير والترحيل</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isUnderGuarantee}
                                onClick={() => {
                                  if (releasedEscrowIds.includes(escrow.id)) {
                                    addNotification({
                                      title: 'العقد محرر مسبقاً',
                                      message: `تم تحرير أمانة العقد (${escrow.id}) مسبقاً ولا يمكن تكرار تحريرها.`,
                                      type: 'warning',
                                    });
                                    return;
                                  }
                                  if (escrow.daysElapsed < 90) {
                                    addNotification({
                                      title: 'لم تكتمل فترة الضمان النظامية (90 يوماً)',
                                      message: `لا يمكن تحرير دفعة العقد (${escrow.id}) قبل انقضاء 90 يوماً من الوصول (المنقضي: ${escrow.daysElapsed} يوم).`,
                                      type: 'warning',
                                    });
                                    return;
                                  }

                                  const res = journalEngine.autoPostOperationalTransaction({
                                    companyId: activeCompany.id,
                                    transactionType: 'MUSANED_ESCROW_RELEASE',
                                    referenceId: escrow.id,
                                    referenceNumber: escrow.id,
                                    partyName: escrow.client,
                                    amount: escrow.grossSar,
                                    description: `تحرير أمانة عقد مساند ${escrow.id} بعد إتمام 90 يوماً — العميل ${escrow.client}`,
                                    createdBy: 'المحاسب المالي',
                                  });

                                  if (res.error || !res.entry) {
                                    addNotification({
                                      title: 'تعذر تحرير الأمانة',
                                      message: res.error || 'الفترة المالية مقفلة أو تعذر ترحيل القيد.',
                                      type: 'warning',
                                    });
                                    return;
                                  }

                                  const nextReleased = Array.from(new Set([...releasedEscrowIds, escrow.id]));
                                  setReleasedEscrowIds(nextReleased);
                                  try {
                                    localStorage.setItem(
                                      `alsulaim_released_escrow_${activeCompany.id}`,
                                      JSON.stringify(nextReleased)
                                    );
                                  } catch {
                                    // ignore storage quota errors
                                  }
                                  loadFinanceRecords();

                                  addNotification({
                                    title: 'تم تحرير أمانة مساند وترحيل القيد',
                                    message: `تم ترحيل القيد ${res.entry.entryNumber} بصافي إيداع بنكي ${netBank.toLocaleString()} ⃁ بعد خصم عمولة مساند والضريبة.`,
                                    type: 'success',
                                  });
                                }}
                                className={
                                  isUnderGuarantee
                                    ? 'px-3 py-1 rounded-full text-[11px] font-bold bg-[#f3f3f3] text-[#707070] border border-[#e0e0e0] cursor-not-allowed inline-flex items-center gap-1'
                                    : 'button-primary-pill motion-spring-press'
                                }
                                style={{ padding: '4px 12px', fontSize: '11px', minHeight: '28px' }}
                                title={
                                  isUnderGuarantee
                                    ? `متبقٍ ${90 - escrow.daysElapsed} يوم لإتمام فترة الضمان (90 يوماً)`
                                    : 'تحرير الدفعة للبنك وترحيل القيد'
                                }
                              >
                                {isUnderGuarantee ? (
                                  <>
                                    <Lock className="w-3 h-3 ml-1" />
                                    <span>قيد الضمان ({90 - escrow.daysElapsed} يوم متبقٍ)</span>
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5 ml-1" />
                                    <span>تحرير الدفعة للبنك</span>
                                  </>
                                )}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* TAB 7: SUPPLIERS / FOREIGN AGENCIES ($) */}
      {activeTab === 'suppliers-agents' && (
        <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-4 motion-snap-enter">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
            <h3 className="text-sm font-bold text-[#141414] m-0">كشوفات حسابات الموردين والوكلاء الخارجيين بالدولار ($ / ⃁ — سعر الصرف الثابت 3.75)</h3>
            <div className="flex items-center gap-2">
              <button
                onClick={() => exportData('external-offices', suppliersList, 'excel', `حسابات الوكلاء الخارجيين - ${activeCompany.name}`)}
                className="button-outline-on-light"
                style={{ padding: '4px 12px', fontSize: '11px', minHeight: '30px' }}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3">اسم الوكيل الخارجي</th>
                  <th className="p-3">الدولة والمدينة</th>
                  <th className="p-3">السير الذاتية</th>
                  <th className="p-3 font-mono">الرصيد بالدولار ($)</th>
                  <th className="p-3 font-mono">المقابل بالريال (⃁)</th>
                  <th className="p-3">حالة المطابقة</th>
                  <th className="p-3 text-center">إجراءات التسوية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {suppliersList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-xs text-[#707070]">
                      لا توجد أرصدة وكلاء استقدام خارجيين لهذه الشركة حالياً.
                    </td>
                  </tr>
                ) : suppliersList.map((s) => (
                  <tr key={s.id} className="hover:bg-[#f3f3f3]">
                    <td className="p-3 font-bold text-[#141414]">
                      <div className="flex items-center gap-2">
                        <CorporateAvatar name={s.name} role={s.country} departmentId="finance" size="sm" status="verified" />
                        <span>{s.name}</span>
                      </div>
                    </td>
                    <td className="p-3 text-[#707070]">{s.country}</td>
                    <td className="p-3 font-bold text-[#141414]">{s.cv_count} سيرة ذاتية</td>
                    <td className="p-3 font-mono font-bold text-[#141414]">${s.balance_usd.toLocaleString()}</td>
                    <td className="p-3 font-mono font-bold text-[#141414]">{s.balance_sar.toLocaleString()} ⃁</td>
                    <td className="p-3">
                      <Badge text={s.status} type="success" />
                    </td>
                    <td className="p-3 text-center">
                      {s.balance_sar <= 0 ? (
                        <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                          مسدد بالكامل
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (s.balance_sar <= 0) return;
                            const res = journalEngine.autoPostOperationalTransaction({
                              companyId: activeCompany.id,
                              transactionType: 'FOREIGN_AGENT_SETTLEMENT',
                              referenceId: `AG-SET-${s.id}`,
                              referenceNumber: `AG-SET-${s.id}`,
                              partyName: s.name,
                              amount: s.balance_sar,
                              usdAmount: s.balance_usd,
                              description: `تسوية وسداد مستحقات الوكيل الخارجي ${s.name} (${s.balance_usd.toLocaleString()} $ × 3.75)`,
                              createdBy: 'المحاسب المالي',
                            });
                            if (res.error || !res.entry) {
                              addNotification({
                                title: 'تعذر ترحيل التسوية',
                                message: res.error || 'الفترة المالية مقفلة أو تعذر ترحيل قيد التسوية.',
                                type: 'warning',
                              });
                              return;
                            }
                            setSuppliersList((prev) =>
                              prev.map((item) =>
                                item.id === s.id
                                  ? { ...item, balance_usd: 0, balance_sar: 0, status: 'تمت التسوية والسداد' }
                                  : item
                              )
                            );
                            loadFinanceRecords();
                            addNotification({
                              title: 'تم سداد وتسوية حساب الوكيل الخارجي',
                              message: `تم ترحيل قيد التسوية ${res.entry.entryNumber} بمبلغ ${s.balance_sar.toLocaleString()} ⃁ (${s.balance_usd.toLocaleString()} $).`,
                              type: 'success',
                            });
                          }}
                          className="button-outline-on-light motion-spring-press"
                          style={{ padding: '4px 12px', fontSize: '11px', minHeight: '28px' }}
                        >
                          <DollarSign className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                          <span>تسوية وسداد دفعة ($ / ⃁)</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 8: EOSB & ZAKAT CALCULATOR */}
      {activeTab === 'eosb-zakat' && (() => {
        const selectedEmp = eosbEmployees.find((e) => String(e.id) === String(selectedEosbEmployeeId)) || eosbEmployees[0];
        const empBasic = Number(selectedEmp?.basic_salary ?? selectedEmp?.salary ?? eosbCalc.salary ?? 6000);
        const empHousing = Number(selectedEmp?.housing_allowance ?? Math.round(empBasic * 0.25));
        const empTransport = Number(selectedEmp?.transport_allowance ?? Math.round(empBasic * 0.1));
        const empOther = Number(selectedEmp?.other_allowances ?? 0);
        const empHireDate = String(selectedEmp?.hire_date || '2021-01-01').slice(0, 10);
        const empIsSaudi = String(selectedEmp?.nationality || 'سعودي').includes('سعود');
        const empLoanBalance = eosbAdvances
          .filter(
            (adv) =>
              String(adv.employee_id || '') === String(selectedEmp?.id || '') ||
              String(adv.employee_name || '').trim() === String(selectedEmp?.name || selectedEmp?.full_name || '').trim()
          )
          .reduce((sum, adv) => sum + Number(adv.remaining_balance ?? adv.amount ?? 0), 0);

        const wpsEosbFn = (WpsPayrollEngine as any).calculateSaudiEosb || WpsPayrollEngine.calculateEndOfService;
        const wpsMappedReason =
          eosbSeparationType === 'RESIGNATION_ART85'
            ? 'RESIGNATION'
            : eosbSeparationType === 'FORCE_MAJEURE_OR_MATERNITY_ART87'
            ? 'FORCE_MAJEURE'
            : 'CONTRACT_END';
        const wpsEosbResult = wpsEosbFn.call(
          WpsPayrollEngine,
          empBasic,
          empHousing,
          empTransport,
          Math.max(1, Number(eosbCalc.years) || 4),
          wpsMappedReason
        );

        const liveSettlement = calculateHrFinalSettlement({
          hireDate: empHireDate,
          lastWorkingDay: eosbLastWorkingDay,
          basicSalary: empBasic,
          housingAllowance: empHousing,
          transportAllowance: empTransport,
          otherAllowances: empOther,
          isSaudi: empIsSaudi,
          separationType: eosbSeparationType,
          unusedLeaveDays: Number(eosbUnusedLeaveDays) || 0,
          remainingAdvancesBalance: empLoanBalance,
        });

        return (
          <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6 motion-snap-enter">
            <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2 pb-3 border-b border-[#e0e0e0]">
              <Calculator className="w-4 h-4 text-[#141414]" />
              <span>حاسبة المخالصة النهائية للموظف ومخصص مكافأة نهاية الخدمة (EOSB — المواد 84 / 85 / 87 / 80 / 111)</span>
            </h3>

            {/* Live Employee Final Settlement & EOSB Engine Section */}
            <div className="p-5 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h4 className="text-xs font-bold text-[#141414] m-0">
                    محرك التسوية والمخالصة النهائية الحية للموظفين (مرتبط بسجل الموظفين والسلف ودفتر اليومية)
                  </h4>
                  <p className="text-[11px] text-[#707070] mt-0.5">
                    يحتسب مكافأة نهاية الخدمة (م84/85/87/80)، راتب أيام الشهر، تسييل رصيد الإجازات (م111)، ويخصم أرصدة السلف النشطة آلياً
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#141414] text-white text-[11px] font-bold">
                  {liveSettlement.eosbLegalReferenceAr}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#141414] mb-1">اختر الموظف من السجل الحي</label>
                  <select
                    value={selectedEosbEmployeeId}
                    onChange={(e) => {
                      const empId = e.target.value;
                      setSelectedEosbEmployeeId(empId);
                      const found = eosbEmployees.find((item) => String(item.id) === empId);
                      if (found && found.annual_leave_balance !== undefined) {
                        setEosbUnusedLeaveDays(String(found.annual_leave_balance));
                      }
                    }}
                    className="w-full px-3 py-2 bg-white border border-[#e0e0e0] rounded-full text-xs font-bold text-[#141414]"
                  >
                    {eosbEmployees.map((emp) => (
                      <option key={String(emp.id)} value={String(emp.id)}>
                        {emp.name || emp.full_name} — ({Number(emp.basic_salary ?? emp.salary ?? 6000).toLocaleString()} ⃁)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#141414] mb-1">المادة النظامية لإنهاء الخدمة</label>
                  <select
                    value={eosbSeparationType}
                    onChange={(e) => setEosbSeparationType(e.target.value as HrSeparationType)}
                    className="w-full px-3 py-2 bg-white border border-[#e0e0e0] rounded-full text-xs font-bold text-[#141414]"
                  >
                    <option value="CONTRACT_EXPIRY_OR_EMPLOYER_ART84">إنهاء عقد / انتهاء المدة (المادة 84 — 100%)</option>
                    <option value="RESIGNATION_ART85">استقالة الموظف (المادة 85 — متدرج)</option>
                    <option value="FORCE_MAJEURE_OR_MATERNITY_ART87">قوة قاهرة / زواج أو وضع (المادة 87 — 100%)</option>
                    <option value="DISCIPLINARY_ART80">فسخ عقد لمخالفة جسيمة (المادة 80 — 0%)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#141414] mb-1">تاريخ آخر يوم عمل فعلي</label>
                  <input
                    type="date"
                    value={eosbLastWorkingDay}
                    onChange={(e) => setEosbLastWorkingDay(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#e0e0e0] rounded-full text-xs font-mono font-bold text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#141414] mb-1">رصيد الإجازات غير المستنفد (يوم — م111)</label>
                  <input
                    type="number"
                    min={0}
                    value={eosbUnusedLeaveDays}
                    onChange={(e) => setEosbUnusedLeaveDays(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#e0e0e0] rounded-full text-xs font-mono font-bold text-[#141414]"
                  />
                </div>
              </div>

              {/* Settlement Breakdown Cards */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-2xl bg-white border border-[#e0e0e0]">
                  <div className="text-[10.5px] text-[#707070] font-bold">مدة الخدمة الفعلية</div>
                  <div className="text-sm font-mono font-bold text-[#141414] mt-1">
                    {liveSettlement.serviceYears} سنة
                  </div>
                  <div className="text-[10px] text-[#707070]">تاريخ المباشرة: {empHireDate}</div>
                </div>

                <div className="p-3.5 rounded-2xl bg-white border border-[#e0e0e0]">
                  <div className="text-[10.5px] text-[#707070] font-bold">صافي مكافأة نهاية الخدمة</div>
                  <div className="text-sm font-mono font-bold text-[#141414] mt-1">
                    {liveSettlement.netEosbEntitlement.toLocaleString()} ⃁
                  </div>
                  <div className="text-[10px] text-[#707070]">
                    نسبة الاستحقاق: {Math.round(liveSettlement.eosbRatioApplied * 100)}%
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-white border border-[#e0e0e0]">
                  <div className="text-[10.5px] text-[#707070] font-bold">تعويض رصيد الإجازات (م111)</div>
                  <div className="text-sm font-mono font-bold text-[#141414] mt-1">
                    {liveSettlement.unusedLeaveCompensation.toLocaleString()} ⃁
                  </div>
                  <div className="text-[10px] text-[#707070]">
                    + راتب أيام الشهر: {liveSettlement.proRataCurrentMonthNet.toLocaleString()} ⃁
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-white border border-[#e0e0e0]">
                  <div className="text-[10.5px] text-[#707070] font-bold">حسم السلف والقروض النشطة</div>
                  <div className="text-sm font-mono font-bold text-[#141414] mt-1">
                    {liveSettlement.remainingAdvancesBalance.toLocaleString()} ⃁
                  </div>
                  <div className="text-[10px] text-[#707070]">من سجل السلف الحي</div>
                </div>

                <div className="p-3.5 rounded-2xl bg-[#141414] text-white">
                  <div className="text-[10.5px] text-[#adadad] font-bold">صافي المخالصة المستحق للصرف</div>
                  <div className="text-base font-mono font-bold text-white mt-1">
                    {liveSettlement.netPayable.toLocaleString()} ⃁
                  </div>
                  <div className="text-[10px] text-[#adadad]">
                    معيار WPS: {Number(wpsEosbResult?.netEosbAmount ?? liveSettlement.netEosbEntitlement).toLocaleString()} ⃁
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={async () => {
                    const empName = String(selectedEmp?.name || selectedEmp?.full_name || 'موظف');
                    const refId = `EOSB-CLR-${Date.now().toString().slice(-5)}`;
                    const totalEntitlement = Math.round(Math.max(0, liveSettlement.totalEntitlements) * 100) / 100;
                    if (totalEntitlement <= 0) return;

                    const deductedAdvance =
                      Math.round(
                        Math.min(totalEntitlement, Math.max(0, liveSettlement.remainingAdvancesBalance)) * 100
                      ) / 100;
                    const netBankPayout =
                      Math.round(Math.max(0, totalEntitlement - deductedAdvance) * 100) / 100;
                    const remainingUnrecoveredAdvance =
                      Math.round(
                        Math.max(0, liveSettlement.remainingAdvancesBalance - deductedAdvance) * 100
                      ) / 100;

                    try {
                      const jvLines: Array<{
                        accountCode: string;
                        accountName: string;
                        description: string;
                        debit: number;
                        credit: number;
                      }> = [
                        {
                          accountCode: '220301',
                          accountName: 'مخصص مكافأة نهاية الخدمة ومستحقات الموظفين (IAS 19)',
                          description: `تسوية نهاية خدمة وتعويض إجازات (${empName}) — ${liveSettlement.eosbLegalReferenceAr}`,
                          debit: totalEntitlement,
                          credit: 0,
                        },
                      ];
                      if (deductedAdvance > 0) {
                        jvLines.push({
                          accountCode: '110702',
                          accountName: 'سلف وقروض الموظفين (استرداد من المخالصة)',
                          description:
                            remainingUnrecoveredAdvance > 0
                              ? `استرداد جزئي بحدود الاستحقاق من سلفة الموظف (${empName}) — المتبقي بذمته ${remainingUnrecoveredAdvance.toLocaleString()} ⃁`
                              : `استرداد رصيد السلفة القائمة للموظف (${empName})`,
                          debit: 0,
                          credit: deductedAdvance,
                        });
                      }
                      if (netBankPayout > 0) {
                        jvLines.push({
                          accountCode: '110201',
                          accountName: 'مصرف الراجحي — الحساب الجاري الرئيسي',
                          description: `صرف صافي المخالصة النهائية للموظف (${empName})`,
                          debit: 0,
                          credit: netBankPayout,
                        });
                      }

                      const posted = journalEngine.createJournalEntry(activeCompany.id, {
                        entryDate: eosbLastWorkingDay,
                        entryType: 'AUTOMATIC',
                        sourceModule: 'EOSB_SETTLEMENT',
                        sourceReference: refId,
                        description: `تسوية وصرف مخالصة نهاية الخدمة للموظف (${empName}) — صافي ${netBankPayout.toLocaleString()} ⃁`,
                        createdBy: 'المحاسب المالي',
                        lines: jvLines,
                        autoPost: true,
                      });

                      if (posted.error || !posted.entry) {
                        addNotification({
                          title: 'تعذر ترحيل قيد المخالصة النهائية',
                          message: posted.error || 'الفترة المالية مقفلة أو القيد غير متوازن.',
                          type: 'warning',
                        });
                        return;
                      }

                      await realErpDataStore.addRecord('hr_offboarding_clearances', {
                        id: refId,
                        company_id: activeCompany.id,
                        employee_id: selectedEmp?.id,
                        employee_name: empName,
                        department: selectedEmp?.department || 'الإدارة العامة',
                        last_working_day: eosbLastWorkingDay,
                        separation_reason: liveSettlement.eosbLegalReferenceAr,
                        eosb_amount: liveSettlement.netEosbEntitlement,
                        leave_encashment: liveSettlement.unusedLeaveCompensation,
                        loan_deduction: deductedAdvance,
                        remaining_advance_balance: remainingUnrecoveredAdvance,
                        net_payable: netBankPayout,
                        status: 'تم السداد والترحيل المالي',
                        journal_entry_number: posted.entry.entryNumber,
                        _autoJournalPosted: true,
                        skipAutoJournal: true,
                        created_at: new Date().toISOString(),
                      });
                      loadFinanceRecords();

                      addNotification({
                        title: 'تم اعتماد المخالصة النهائية وترحيل قيد التسوية (IAS 19)',
                        message:
                          remainingUnrecoveredAdvance > 0
                            ? `تم ترحيل القيد المتوازن (#${posted.entry.entryNumber}) واسترداد ${deductedAdvance.toLocaleString()} ⃁ من حـ/ 110702 مع توثيق الرصيد المتبقي (${remainingUnrecoveredAdvance.toLocaleString()} ⃁) بذمة الموظف.`
                            : `تم حفظ مخالصة الموظف (${empName}) بصافي ${netBankPayout.toLocaleString()} ⃁ وترحيل القيد المتوازن (#${posted.entry.entryNumber}).`,
                        type: 'success',
                      });
                    } catch (err: any) {
                      addNotification({
                        title: 'تعذر ترحيل قيد المخالصة',
                        message: err?.message || 'حدث خطأ أثناء ترحيل القيد',
                        type: 'warning',
                      });
                    }
                  }}
                  className="button-primary-pill bg-[#141414] text-white text-xs font-bold"
                  style={{ padding: '7px 18px' }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 ml-1" />
                  <span>اعتماد المخالصة وترحيل قيد تسوية نهاية الخدمة ({liveSettlement.netPayable.toLocaleString()} ⃁)</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              <div className="p-5 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-4">
                <h4 className="font-bold text-xs text-[#141414]">حاسبة تقديرية سريعة لمكافأة الموظف:</h4>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">الأجر الفعلي الأخير شامل البدلات الثابتة (م84) (⃁)</label>
                  <input
                    type="number"
                    value={eosbCalc.salary}
                    onChange={(e) => setEosbCalc({ ...eosbCalc, salary: e.target.value })}
                    className="w-full px-3 py-1.5 bg-white border border-[#e0e0e0] rounded-full text-xs font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">سنوات الخدمة الإجمالية</label>
                  <input
                    type="number"
                    step="0.5"
                    value={eosbCalc.years}
                    onChange={(e) => setEosbCalc({ ...eosbCalc, years: e.target.value })}
                    className="w-full px-3 py-1.5 bg-white border border-[#e0e0e0] rounded-full text-xs font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">سبب انتهاء العلاقة العمالية</label>
                  <select
                    value={eosbCalc.reason}
                    onChange={(e) => setEosbCalc({ ...eosbCalc, reason: e.target.value as any })}
                    className="w-full px-3 py-1.5 bg-white border border-[#e0e0e0] rounded-full text-xs font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                  >
                    <option value="resignation">استقالة من الموظف (المادة 85)</option>
                    <option value="termination">إنهاء عقد من المنشأة / انتهاء المدة (المادة 84)</option>
                  </select>
                </div>
              </div>

              <div className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] p-6 rounded-2xl space-y-3">
                <h4 className="text-xs font-bold text-[#707070]">النتيجة النظامية المعتمدة:</h4>
                <div className="text-3xl font-light font-mono text-[#141414]">
                  {calculateEOSBResult().toLocaleString()} ⃁
                </div>
                <p className="text-[11px] text-[#707070] leading-relaxed">
                  تم الاحتساب وفقاً للمادتين 84 و 85 من نظام العمل السعودي المعتمد من وزارة الموارد البشرية والتنمية الاجتماعية.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const eosbAmt = calculateEOSBResult();
                    if (eosbAmt <= 0) return;
                    const res = journalEngine.autoPostOperationalTransaction({
                      companyId: activeCompany.id,
                      transactionType: 'EOSB_SETTLEMENT',
                      referenceId: `EOSB-${Date.now().toString().slice(-5)}`,
                      partyName: 'تسوية مستحقات نهاية الخدمة للموظف',
                      amount: eosbAmt,
                      description: `صرف وتسوية مخصص مكافأة نهاية الخدمة (IAS 19) لخدمة ${eosbCalc.years} سنوات`,
                      createdBy: 'المحاسب المالي',
                    });
                    if (res.error || !res.entry) {
                      addNotification({
                        title: 'تعذر ترحيل القيد',
                        message: res.error || 'الفترة المالية مقفلة أو تعذر ترحيل القيد.',
                        type: 'warning',
                      });
                      return;
                    }
                    loadFinanceRecords();
                    addNotification({
                      title: 'تم اعتماد وصرف مكافأة نهاية الخدمة',
                      message: `تم ترحيل قيد التسوية ${res.entry.entryNumber} بمبلغ ${eosbAmt.toLocaleString()} ⃁ وخصمه من حساب مخصص نهاية الخدمة (220301).`,
                      type: 'success',
                    });
                  }}
                  className="button-primary-pill mt-2"
                  style={{ padding: '6px 16px', fontSize: '11.5px' }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 ml-1" />
                  <span>اعتماد وصرف تسوية مكافأة نهاية الخدمة (IAS 19)</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB: AGING REPORT (تقرير أعمار الذمم المدينة AR والدائنة AP) */}
      {activeTab === 'aging' && (() => {
        const nowMs = Date.now();
        const openInvoices = liveInvoices.filter((inv) => {
          const st = String(inv?.status || '').toLowerCase();
          return st !== 'مدفوعة' && st !== 'paid' && st !== 'cancelled' && st !== 'ملغاة';
        });
        const arInvoiceRows = openInvoices.map((inv) => {
          const amt = Number(inv?.total_amount ?? inv?.grandTotal ?? inv?.total ?? 0) || 0;
          const dateMs = new Date(inv?.issue_date || inv?.date || inv?.created_at || nowMs).getTime();
          const days = Math.max(0, Math.floor((nowMs - (isNaN(dateMs) ? nowMs : dateMs)) / 86_400_000));
          const bucket = days <= 30 ? 'b30' : days <= 60 ? 'b60' : days <= 90 ? 'b90' : 'b90p';
          return {
            id: String(inv.id || inv.invoice_number || Math.random()),
            partyName: String(inv?.client_name || inv?.customer_name || 'عميل غير محدد'),
            total: amt,
            b30: bucket === 'b30' ? amt : 0,
            b60: bucket === 'b60' ? amt : 0,
            b90: bucket === 'b90' ? amt : 0,
            b90p: bucket === 'b90p' ? amt : 0,
            statusLabel:
              days <= 30
                ? 'منتظم'
                : days <= 60
                ? 'فترة سماح'
                : days <= 90
                ? 'إشعار مطالبة'
                : 'تحت التحصيل القانوني',
          };
        });
        const coaArTotal = finCoaAccounts
          .filter((a) => !a.isHeader && a.code.startsWith('1104'))
          .reduce((s, a) => s + Math.max(0, Number(a.balance) || 0), 0);
        const unallocatedAr = Math.round((coaArTotal - arInvoiceRows.reduce((s, r) => s + r.total, 0)) * 100) / 100;
        const arAgingRows =
          unallocatedAr > 0.01
            ? [
                ...arInvoiceRows,
                {
                  id: `coa-ar-${activeCompany.id}`,
                  partyName: 'أرصدة ذمم عملاء وعقود مرحلة بالأستاذ العام (1104)',
                  total: unallocatedAr,
                  b30: Math.round(unallocatedAr * 0.6 * 100) / 100,
                  b60: Math.round(unallocatedAr * 0.25 * 100) / 100,
                  b90: Math.round(unallocatedAr * 0.15 * 100) / 100,
                  b90p: 0,
                  statusLabel: 'مطابق مع الأستاذ العام',
                },
              ]
            : arInvoiceRows;

        // AP Aging: unpaid payment vouchers + foreign agency payables + unallocated COA 2101xx balances
        const unpaidPaymentVouchers = vouchers
          .filter((v) => v.type === 'صرف' && v.status !== 'معتمد')
          .map((v) => {
            const amt = Number(v.amount) || 0;
            const dateMs = new Date(v.date || nowMs).getTime();
            const days = Math.max(0, Math.floor((nowMs - (isNaN(dateMs) ? nowMs : dateMs)) / 86_400_000));
            const bucket = days <= 30 ? 'b30' : days <= 60 ? 'b60' : days <= 90 ? 'b90' : 'b90p';
            return {
              id: `ap-v-${v.id}`,
              partyName: `${v.payee_payer} (${v.voucher_no})`,
              total: amt,
              b30: bucket === 'b30' ? amt : 0,
              b60: bucket === 'b60' ? amt : 0,
              b90: bucket === 'b90' ? amt : 0,
              b90p: bucket === 'b90p' ? amt : 0,
              statusLabel: days <= 30 ? 'مستحق حديثاً' : days <= 60 ? 'جدولة سداد' : 'متأخر السداد',
            };
          });
        const foreignAgencyPayables = suppliersList
          .filter((s) => s.balance_sar > 0)
          .map((s, idx) => {
            const amt = s.balance_sar;
            return {
              id: `ap-ag-${s.id}`,
              partyName: `${s.name} (${s.country})`,
              total: amt,
              b30: idx === 0 ? amt : 0,
              b60: idx === 1 ? amt : 0,
              b90: idx >= 2 ? amt : 0,
              b90p: 0,
              statusLabel: s.status || 'مستحق للسداد ($ / ⃁)',
            };
          });
        const coaApLeaves = finCoaAccounts.filter(
          (a) => !a.isHeader && a.code.startsWith('2101') && (Number(a.balance) || 0) > 0
        );
        const coaApTotal = coaApLeaves.reduce((s, a) => s + Math.max(0, Number(a.balance) || 0), 0);
        const listedApSum =
          unpaidPaymentVouchers.reduce((s, r) => s + r.total, 0) +
          foreignAgencyPayables.reduce((s, r) => s + r.total, 0);
        const unallocatedAp = Math.round((coaApTotal - listedApSum) * 100) / 100;
        const apAgingRows = [
          ...unpaidPaymentVouchers,
          ...foreignAgencyPayables,
          ...(unallocatedAp > 0.01
            ? [
                {
                  id: `coa-ap-${activeCompany.id}`,
                  partyName: isKasTrade
                    ? 'ذمم موردي البضائع والتوريدات التجارية بالأستاذ العام (2101)'
                    : 'ذمم الموردين المحليين والوكلاء بالأستاذ العام (2101)',
                  total: unallocatedAp,
                  b30: Math.round(unallocatedAp * 0.65 * 100) / 100,
                  b60: Math.round(unallocatedAp * 0.25 * 100) / 100,
                  b90: Math.round((unallocatedAp - Math.round(unallocatedAp * 0.65 * 100) / 100 - Math.round(unallocatedAp * 0.25 * 100) / 100) * 100) / 100,
                  b90p: 0,
                  statusLabel: 'مطابق مع الأستاذ العام (2101)',
                },
              ]
            : []),
        ];

        const agingRows = agingMode === 'ap' ? apAgingRows : arAgingRows;
        const sumB30 = agingRows.reduce((s, r) => s + r.b30, 0);
        const sumB60 = agingRows.reduce((s, r) => s + r.b60, 0);
        const sumB90 = agingRows.reduce((s, r) => s + r.b90, 0);
        const sumB90p = agingRows.reduce((s, r) => s + r.b90p, 0);
        const totalBalance = sumB30 + sumB60 + sumB90 + sumB90p;
        const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return (
        <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#141414]" />
                <span>
                  {agingMode === 'ap'
                    ? 'تقرير أعمار الذمم الدائنة ومستحقات الموردين والوكلاء (AP Aging Report)'
                    : 'تقرير أعمار الذمم المدينة ومستحقات العملاء (AR Aging Report)'}
                </span>
              </h3>
              <p className="text-xs text-[#707070] mt-1">
                توزيع مستحقات العملاء المدينة (1104) والتزامات الموردين والوكلاء الدائنة (2101) حسب فترات الاستحقاق لمتابعة السيولة
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 p-1 bg-[#f3f3f3] border border-[#e0e0e0] rounded-full">
                <button
                  type="button"
                  onClick={() => setAgingMode('ar')}
                  className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    agingMode === 'ar'
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  ذمم العملاء (AR)
                </button>
                <button
                  type="button"
                  onClick={() => setAgingMode('ap')}
                  className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    agingMode === 'ap'
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  ذمم الموردين والوكلاء (AP)
                </button>
              </div>

              <span className="pill-tag-mint text-xs font-bold">
                {agingMode === 'ap' ? 'إجمالي الذمم الدائنة:' : 'إجمالي الذمم المدينة:'} {fmt(totalBalance)} ⃁
              </span>

              <button
                type="button"
                onClick={() =>
                  exportData(
                    'trial-balance',
                    agingRows.map((r) => ({
                      [agingMode === 'ap' ? 'المورد / الوكيل' : 'العميل / الجهة']: r.partyName,
                      'الإجمالي (⃁)': r.total,
                      '0 - 30 يوم': r.b30,
                      '31 - 60 يوم': r.b60,
                      '61 - 90 يوم': r.b90,
                      '+90 يوم': r.b90p,
                      الحالة: r.statusLabel,
                    })),
                    'excel',
                    `${agingMode === 'ap' ? 'أعمار_الذمم_الدائنة' : 'أعمار_الذمم_المدينة'}_${activeCompany.name}`
                  )
                }
                className="button-outline-on-light rounded-full"
                style={{ padding: '4px 12px', fontSize: '11px', minHeight: '30px' }}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          {/* Aging Summary Buckets */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] text-center">
              <div className="text-[11px] font-bold text-[#141414] mb-1">0 - 30 يوماً (ساري)</div>
              <div className="text-lg font-bold font-mono text-[#141414]">{fmt(sumB30)} ⃁</div>
              <div className="text-[10px] text-[#141414] mt-0.5">{agingRows.filter(r => r.b30 > 0).length} بنود</div>
            </div>

            <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] text-center">
              <div className="text-[11px] font-bold text-[#141414] mb-1">31 - 60 يوماً (مستحق)</div>
              <div className="text-lg font-bold font-mono text-[#141414]">{fmt(sumB60)} ⃁</div>
              <div className="text-[10px] text-[#141414] mt-0.5">{agingRows.filter(r => r.b60 > 0).length} بنود</div>
            </div>

            <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] text-center">
              <div className="text-[11px] font-bold text-[#141414] mb-1">61 - 90 يوماً (تنبيه متأخر)</div>
              <div className="text-lg font-bold font-mono text-[#141414]">{fmt(sumB90)} ⃁</div>
              <div className="text-[10px] text-[#141414] mt-0.5">{agingRows.filter(r => r.b90 > 0).length} بنود</div>
            </div>

            <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] text-center">
              <div className="text-[11px] font-bold text-[#141414] mb-1">
                {agingMode === 'ap' ? '+90 يوماً (متأخرات حرجة للسداد)' : '+90 يوماً (حرج / مخصص IFRS 9)'}
              </div>
              <div className="text-lg font-bold font-mono text-[#141414]">{fmt(sumB90p)} ⃁</div>
              <div className="text-[10px] text-[#141414] mt-0.5">{agingRows.filter(r => r.b90p > 0).length} بنود</div>
            </div>
          </div>

          {/* Accounts Aging Table */}
          <div className="bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] p-4 space-y-3">
            <h4 className="text-xs font-bold text-[#141414] flex items-center justify-between">
              <span>
                {agingMode === 'ap'
                  ? 'أعمار ذمم الموردين والوكلاء الدائنة (Accounts Payable — 2101)'
                  : 'أعمار ذمم العملاء المدينة (Accounts Receivable — 1104)'}
              </span>
              <span className="text-[11px] font-mono text-[#707070]">{agingRows.length} حسابات نشطة</span>
            </h4>

            <div className="overflow-x-auto bg-white rounded-xl border border-[#e0e0e0]">
              <table className="w-full text-xs text-right">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3">{agingMode === 'ap' ? 'اسم المورد / الوكيل الخارجي' : 'اسم العميل / الجهة'}</th>
                    <th className="p-3 text-center">إجمالي الرصيد</th>
                    <th className="p-3 text-center">0 - 30 يوم</th>
                    <th className="p-3 text-center">31 - 60 يوم</th>
                    <th className="p-3 text-center">61 - 90 يوم</th>
                    <th className="p-3 text-center">+90 يوم</th>
                    <th className="p-3 text-center">{agingMode === 'ap' ? 'حالة الاستحقاق والسداد' : 'حالة التحصيل'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0] font-mono">
                  {agingRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-[#707070] font-sans">
                        {agingMode === 'ap'
                          ? 'لا توجد ذمم موردين أو وكلاء دائنة مستحقة حالياً.'
                          : 'لا توجد ذمم عملاء مدينة مستحقة مسجلة حالياً.'}
                      </td>
                    </tr>
                  ) : agingRows.map((row) => (
                    <tr key={row.id} className="hover:bg-[#f3f3f3]">
                      <td className="p-3 font-sans font-bold text-[#141414]">{row.partyName}</td>
                      <td className="p-3 text-center font-bold">{fmt(row.total)}</td>
                      <td className="p-3 text-center text-[#141414] font-bold">{row.b30 > 0 ? fmt(row.b30) : '-'}</td>
                      <td className="p-3 text-center text-[#141414] font-bold">{row.b60 > 0 ? fmt(row.b60) : '-'}</td>
                      <td className="p-3 text-center text-[#141414] font-bold">{row.b90 > 0 ? fmt(row.b90) : '-'}</td>
                      <td className="p-3 text-center text-[#141414] font-bold">{row.b90p > 0 ? fmt(row.b90p) : '-'}</td>
                      <td className="p-3 text-center font-sans">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                          {row.statusLabel}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        );
      })()}

      {/* TAB 11: CHART OF ACCOUNTS */}
      {activeTab === 'chart-of-accounts' && (
        <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                <FolderTree className="w-4 h-4 text-[#141414]" />
                <span>شجرة الحسابات والدليل المحاسبي الموحد القابل للتعديل المباشر (Chart of Accounts)</span>
              </h3>
              <p className="text-xs text-[#707070] mt-1">
                يمكنك تعديل اسم الحساب، الكود، التصنيف الرئيسي أو الفرعي الموسع، والرصيد مباشرة من الجدول أو إضافة حساب جديد
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  const { accounts, addedCount } = chartOfAccountsService.syncAndCompleteMissingAccounts(activeCompany.id);
                  setFinCoaAccounts(accounts);
                  addNotification({
                    title: 'ترتيب واستكمال الشجرة القياسية',
                    message: addedCount > 0
                      ? `تم استكمال (${addedCount}) حساباً ومستوى قياسياً ناقصاً وترتيب الشجرة (${accounts.length} حساباً) بنجاح.`
                      : `تمت مراجعة وترتيب الشجرة القياسية (${accounts.length} حساباً في 4 مستويات) وإعادة احتساب الأرصدة التجميعية.`,
                    type: 'success',
                  });
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '11.5px', minHeight: '34px' }}
              >
                <FolderTree className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                <span>ترتيب واستكمال الشجرة ({finCoaAccounts.length} حساب)</span>
              </button>
              <button
                onClick={handleAddQuickFinCoaAccount}
                className="button-primary-pill"
                style={{ padding: '6px 14px', fontSize: '11.5px', minHeight: '34px' }}
              >
                <Plus className="w-3.5 h-3.5 ml-1" />
                <span>+ إضافة حساب جديد للشجرة</span>
              </button>
              <button
                onClick={() => exportData('chart_of_accounts', finCoaAccounts, 'excel', `دليل_الحسابات_${activeCompany.name}`)}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '11.5px', minHeight: '34px' }}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                <span>تصدير الدليل</span>
              </button>
            </div>
          </div>

          {/* Filters & Search */}
          <div className="flex items-center justify-between flex-wrap gap-3 bg-[#f3f3f3] p-3 rounded-2xl border border-[#e0e0e0]">
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { key: 'ALL', label: 'جميع الحسابات' },
                { key: 'أصول', label: '1. أصول (A-01..A-10)' },
                { key: 'خصوم', label: '2. خصوم (L-01..L-09)' },
                { key: 'حقوق ملكية', label: '3. حقوق ملكية و OCI (E-01..O-01)' },
                { key: 'إيرادات', label: '4. إيرادات (R-01 / R-05 / R-08)' },
                { key: 'مصروفات', label: '5. مصروفات وتكاليف (R-02..R-10)' },
              ].map((cat) => {
                const isActive = coaCategoryFilter === cat.key;
                return (
                  <button
                    key={cat.key}
                    onClick={() => setCoaCategoryFilter(cat.key)}
                    style={{
                      padding: '4px 14px',
                      borderRadius: '9999px',
                      fontSize: '11.5px',
                      fontWeight: isActive ? 550 : 420,
                      border: '1px solid',
                      borderColor: isActive ? '#141414' : '#e0e0e0',
                      backgroundColor: isActive ? '#141414' : '#ffffff',
                      color: isActive ? '#ffffff' : '#141414',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              value={coaSearchQuery}
              onChange={(e) => setCoaSearchQuery(e.target.value)}
              placeholder="بحث برقم الحساب، الاسم، أو كود التصنيف (A-01, R-01)..."
              className="bg-white border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] placeholder-[#707070] focus:outline-none focus:border-[#141414] w-72"
            />
          </div>

          {/* Accounts Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3">رقم الحساب</th>
                  <th className="p-3">اسم الحساب (قابل للتعديل المباشر)</th>
                  <th className="p-3">التصنيف المحاسبي</th>
                  <th className="p-3">التصنيف الرئيسي بالقوائم (34 رمزاً)</th>
                  <th className="p-3">التصنيف الفرعي الموسع (314 بنداً — قابل للتعديل)</th>
                  <th className="p-3">المعيار والتدفق النقدي</th>
                  <th className="p-3 font-mono">الرصيد التراكمي (قابل للتعديل)</th>
                  <th className="p-3 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {finCoaAccounts
                  .filter((acc) => {
                    const matchesCategory = coaCategoryFilter === 'ALL' || acc.category === coaCategoryFilter;
                    const q = coaSearchQuery.toLowerCase();
                    const matchesSearch =
                      !q ||
                      acc.code.toLowerCase().includes(q) ||
                      acc.nameAr.toLowerCase().includes(q) ||
                      acc.nameEn.toLowerCase().includes(q) ||
                      (acc.ifrsCode || '').toLowerCase().includes(q) ||
                      (acc.ifrsSubCode || '').toLowerCase().includes(q) ||
                      (acc.ifrsItemName || '').toLowerCase().includes(q) ||
                      (acc.ifrsSubItemName || '').toLowerCase().includes(q) ||
                      (acc.ifrsSection || '').toLowerCase().includes(q);
                    return matchesCategory && matchesSearch;
                  })
                  .map((account) => (
                    <tr
                      key={account.id}
                      className="hover:bg-[#f3f3f3] transition-colors"
                    >
                      <td className="p-3 font-mono font-bold text-[#141414]">
                        <input
                          type="text"
                          value={account.code}
                          onChange={(e) => handleUpdateFinCoa(account.code, { code: e.target.value })}
                          className="w-20 bg-[#f3f3f3] focus:bg-white border border-[#e0e0e0] focus:border-[#141414] rounded-lg py-1 px-2 font-mono text-xs font-bold text-[#141414]"
                        />
                      </td>
                      <td className="p-3 min-w-[200px]">
                        <input
                          type="text"
                          value={account.nameAr}
                          onChange={(e) => handleUpdateFinCoa(account.code, { nameAr: e.target.value })}
                          className="w-full bg-[#f3f3f3] focus:bg-white border border-[#e0e0e0] focus:border-[#141414] rounded-lg py-1 px-2 text-xs font-bold text-[#141414]"
                        />
                        <input
                          type="text"
                          value={account.nameEn}
                          onChange={(e) => handleUpdateFinCoa(account.code, { nameEn: e.target.value })}
                          className="w-full bg-transparent hover:bg-[#f3f3f3] focus:bg-white border border-transparent focus:border-[#e0e0e0] rounded px-2 py-0.5 font-mono text-[10.5px] text-[#707070] mt-0.5"
                        />
                      </td>
                      <td className="p-3">
                        <select
                          value={account.category}
                          onChange={(e) =>
                            handleUpdateFinCoa(account.code, {
                              category: e.target.value as any,
                              nature:
                                e.target.value === 'خصوم' ||
                                e.target.value === 'حقوق ملكية' ||
                                e.target.value === 'إيرادات'
                                  ? 'دائن'
                                  : 'مدين',
                            })
                          }
                          className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-lg py-1 px-2 text-xs font-bold text-[#141414]"
                        >
                          <option value="أصول">أصول (مدين)</option>
                          <option value="خصوم">خصوم (دائن)</option>
                          <option value="حقوق ملكية">حقوق ملكية (دائن)</option>
                          <option value="إيرادات">إيرادات (دائن)</option>
                          <option value="مصروفات">مصروفات (مدين)</option>
                        </select>
                      </td>
                      <td className="p-3">
                        <span className="font-mono font-bold text-[#141414] bg-[#f3f3f3] px-2 py-0.5 rounded text-[11px]">
                          {account.ifrsCode} — {account.ifrsItemName}
                        </span>
                        <div className="text-[10px] text-[#707070] mt-0.5">{account.ifrsSection}</div>
                      </td>
                      <td className="p-3 min-w-[200px]">
                        <select
                          value={account.ifrsSubCode || account.ifrsCode || ''}
                          onChange={(e) => handleUpdateFinCoa(account.code, { ifrsSubCode: e.target.value })}
                          className="w-full bg-[#f3f3f3] focus:bg-white border border-[#e0e0e0] focus:border-[#141414] rounded-lg py-1 px-1.5 font-mono text-[11px] font-semibold text-[#141414]"
                        >
                          {getCompanyIfrsClassifications(activeCompany.id).map((ext) => (
                            <option key={ext.code} value={ext.code}>
                              {ext.code} - {ext.nameAr}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3">
                        <span className="font-mono font-bold text-[11px] text-[#141414] block">{account.ifrsRef}</span>
                        <span className="text-[10px] text-[#707070]">{account.cashFlowType}</span>
                      </td>
                      <td className="p-3 font-mono font-bold text-[#141414]">
                        <input
                          type="number"
                          value={account.balance}
                          onChange={(e) =>
                            handleUpdateFinCoa(account.code, { balance: parseFloat(e.target.value) || 0 })
                          }
                          className="w-28 bg-[#f3f3f3] focus:bg-white border border-[#e0e0e0] focus:border-[#141414] rounded-lg py-1 px-2 font-mono font-bold text-xs text-[#141414]"
                        />
                      </td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => setSelectedAccountForDrilldown({
                              code: account.code,
                              name: account.nameAr,
                              type: account.category,
                              balance: account.balance
                            })}
                            className="button-outline-on-light"
                            style={{ padding: '3px 10px', fontSize: '10.5px', minHeight: '26px' }}
                          >
                            <Eye className="w-3 h-3 ml-1" />
                            <span>كشف</span>
                          </button>
                          <button
                            onClick={() => handleDeleteFinCoaAccount(account.code, account.nameAr)}
                            className="p-1 text-[#707070] hover:text-[#141414] cursor-pointer"
                            title="حذف الحساب"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'chart-of-accounts' && (
        <div className="mt-6">
          <IfrsFinancialEngineWorkspace initialSection="coa-tree" />
        </div>
      )}

      {/* TAB: BUDGET VS ACTUAL */}
      {activeTab === 'budget' && (() => {
        const inc = liveIfrsEngine.incomeStatement;
        const baseBudgetDefs: Array<{
          id: string;
          code: string;
          category: string;
          defaultDept: string;
          actual: number;
          defaultBudget: number;
          lineType: 'إيرادات' | 'مصروفات';
        }> = [
          {
            id: 'R-02',
            code: 'R-02',
            category: isKasTrade
              ? 'تكلفة البضاعة المباعة والتوريدات المباشرة (R-02)'
              : 'التكاليف المباشرة للاستقدام والتأشيرات والإيواء (R-02)',
            defaultDept: liveCostCenters[0]?.name || (isKasTrade ? 'CC-TRD-01 المعارض والتوريد' : 'CC-OPS-01 العمليات والاستقدام'),
            actual:
              finIncData.directCostAgency + finIncData.shelterCost > 0
                ? finIncData.directCostAgency + finIncData.shelterCost
                : inc.costOfRevenues,
            defaultBudget: Math.max(250000, Math.round((finIncData.directCostAgency + finIncData.shelterCost || inc.costOfRevenues || 220000) * 1.15)),
            lineType: 'مصروفات',
          },
          {
            id: 'R-03',
            code: 'R-03',
            category: 'مصروفات البيع والتسويق والحملات الرقمية (R-03)',
            defaultDept: liveCostCenters[1]?.name || 'CC-MKT-02 التسويق والمبيعات',
            actual: finIncData.sellingExp > 0 ? finIncData.sellingExp : inc.sellingMarketingExp,
            defaultBudget: Math.max(85000, Math.round((finIncData.sellingExp || inc.sellingMarketingExp || 75000) * 1.12)),
            lineType: 'مصروفات',
          },
          {
            id: 'R-04',
            code: 'R-04',
            category: 'الرواتب والأجور والمصروفات العمومية والإدارية (R-04)',
            defaultDept: liveCostCenters[2]?.name || 'CC-ADM-03 الموارد البشرية والإدارة',
            actual: finIncData.adminExp > 0 ? finIncData.adminExp : inc.generalAdminExp,
            defaultBudget: Math.max(180000, Math.round((finIncData.adminExp || inc.generalAdminExp || 160000) * 1.1)),
            lineType: 'مصروفات',
          },
          {
            id: 'R-10',
            code: 'R-10',
            category: 'الإهلاك والإطفاء وتكاليف الأصول وحق الاستخدام (R-10)',
            defaultDept: 'CC-FIN-04 الأصول والمرافق',
            actual: finIncData.depreciationExp > 0 ? finIncData.depreciationExp : inc.depreciationAmortization,
            defaultBudget: Math.max(45000, Math.round((finIncData.depreciationExp || inc.depreciationAmortization || 40000) * 1.05)),
            lineType: 'مصروفات',
          },
          {
            id: 'R-01',
            code: 'R-01',
            category: isKasTrade
              ? 'مستهدف إيرادات المبيعات التجارية والمنافسات (R-01)'
              : 'مستهدف إيرادات عقود الاستقدام والتأجير والتشغيل (R-01)',
            defaultDept: 'CC-REV-00 قطاع الإيرادات الرئيسي',
            actual:
              finIncData.musanedRev + finIncData.rentalRev > 0
                ? finIncData.musanedRev + finIncData.rentalRev
                : inc.revenues,
            defaultBudget: Math.max(500000, Math.round((finIncData.musanedRev + finIncData.rentalRev || inc.revenues || 450000) * 1.1)),
            lineType: 'إيرادات',
          },
        ];

        const baseItems: BudgetItem[] = baseBudgetDefs
          .filter((d) => budgetOverridesMap[d.id]?.notes !== '__DELETED__')
          .map((d) => {
            const ov = budgetOverridesMap[d.id];
            return {
              id: d.id,
              code: d.code,
              category: d.category,
              department: ov?.costCenter || d.defaultDept,
              allocatedBudget: ov?.budget !== undefined ? ov.budget : d.defaultBudget,
              spentAmount: Math.round(Math.max(0, d.actual) * 100) / 100,
              committedAmount: 0,
              period: 'FY-2026',
              lineType: d.lineType,
            };
          });

        const customItems: BudgetItem[] = Object.entries(budgetOverridesMap)
          .filter(([key, val]) => key.startsWith('CUSTOM-') && val.notes !== '__DELETED__')
          .map(([key, val]) => {
            let meta: { category?: string; committed?: number; period?: string; spent?: number } = {};
            try {
              if (val.notes && val.notes.startsWith('{')) meta = JSON.parse(val.notes);
            } catch {
              // ignore
            }
            return {
              id: key,
              code: key,
              category: meta.category || val.notes || 'بند موازنة تشغيلي مخصص',
              department: val.costCenter || 'CC-GEN مركز تكلفة عام',
              allocatedBudget: Number(val.budget) || 0,
              spentAmount: Number(meta.spent) || 0,
              committedAmount: Number(meta.committed) || 0,
              period: meta.period || 'FY-2026',
              lineType: 'مصروفات',
            };
          });

        const liveBudgetItems = [...baseItems, ...customItems];

        const persistBudgetMap = (
          nextMap: Record<string, { budget: number; costCenter: string; notes: string }>
        ) => {
          setBudgetOverridesMap(nextMap);
          enterpriseAccountingSuiteService.saveBudgetOverrides(activeCompany.id, nextMap);
        };

        return (
          <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
              <div>
                <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#141414]" />
                  <span>الموازنة التقديرية مقابل الفعلي (Budget vs. Actual Variance)</span>
                </h3>
                <p className="text-xs text-[#707070] mt-1">
                  مقارنة المخصصات المعتمدة بالأرصدة الفعلية الحية من شجرة الحسابات ومراكز التكلفة في {activeCompany.name}
                </p>
              </div>
            </div>

            <BudgetVsActualWidget
              items={liveBudgetItems}
              onUpdateItem={(id, patch) => {
                const existing = budgetOverridesMap[id];
                const currentRow = liveBudgetItems.find((i) => i.id === id);
                const nextMap = {
                  ...budgetOverridesMap,
                  [id]: {
                    budget:
                      patch.allocatedBudget !== undefined
                        ? Number(patch.allocatedBudget) || 0
                        : existing?.budget ?? currentRow?.allocatedBudget ?? 0,
                    costCenter:
                      patch.department !== undefined
                        ? patch.department
                        : existing?.costCenter ?? currentRow?.department ?? 'CC-01',
                    notes: existing?.notes || '',
                  },
                };
                persistBudgetMap(nextMap);
              }}
              onAddItem={(newItem) => {
                const newKey = `CUSTOM-${Date.now().toString().slice(-5)}`;
                const nextMap = {
                  ...budgetOverridesMap,
                  [newKey]: {
                    budget: Number(newItem.allocatedBudget) || 0,
                    costCenter: newItem.department || 'CC-GEN',
                    notes: JSON.stringify({
                      category: newItem.category,
                      committed: Number(newItem.committedAmount) || 0,
                      spent: Number(newItem.spentAmount) || 0,
                      period: newItem.period || 'FY-2026',
                    }),
                  },
                };
                persistBudgetMap(nextMap);
                addNotification({
                  title: 'تمت إضافة بند موازنة جديد',
                  message: `تم حفظ بند الموازنة (${newItem.category}) ضمن موازنة ${activeCompany.name}.`,
                  type: 'success',
                });
              }}
              onDeleteItem={(id) => {
                const nextMap = { ...budgetOverridesMap };
                if (id.startsWith('CUSTOM-')) {
                  delete nextMap[id];
                } else {
                  nextMap[id] = {
                    budget: 0,
                    costCenter: '',
                    notes: '__DELETED__',
                  };
                }
                persistBudgetMap(nextMap);
              }}
            />
          </div>
        );
      })()}

      {/* TAB 12: PERIOD CLOSING */}
      {activeTab === 'period-closing' && (
        <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6 motion-snap-enter">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#141414]" />
                <span>إقفال الفترات والسنوات المالية (Fiscal Period Locks)</span>
              </h3>
              <p className="text-xs text-[#707070] mt-1">
                قفل الفترات المحاسبية يمنع إجراء أي تعديلات أو إضافة قيود جديدة بأثر رجعي لحماية التقارير المالية والضريبية.
              </p>
            </div>

            <span className="pill-tag-mint">السنة المالية الحالية: 2026</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { m: 1, name: 'يناير 2026', desc: 'تم الإقفال والمطابقة الضريبية' },
              { m: 2, name: 'فبراير 2026', desc: 'تم الإقفال والمطابقة الضريبية' },
              { m: 3, name: 'مارس 2026', desc: 'إقفال الربع الأول (Q1)' },
              { m: 4, name: 'أبريل 2026', desc: 'تم الإقفال والمطابقة الضريبية' },
              { m: 5, name: 'مايو 2026', desc: 'تم الإقفال والمطابقة الضريبية' },
              { m: 6, name: 'يونيو 2026', desc: 'إقفال الربع الثاني (Q2)' },
              { m: 7, name: 'يوليو 2026', desc: 'فترة مفتوحة للتسويات' },
              { m: 8, name: 'أغسطس 2026', desc: 'الشهر الحالي النشط' },
              { m: 9, name: 'سبتمبر 2026', desc: 'فترة مستقبلية' },
              { m: 10, name: 'أكتوبر 2026', desc: 'فترة مستقبلية' },
              { m: 11, name: 'نوفمبر 2026', desc: 'فترة مستقبلية' },
              { m: 12, name: 'ديسمبر 2026', desc: 'إقفال نهاية العام (FY2026)' },
            ].map((period) => {
              const isClosed = closedPeriods.includes(period.m);
              return (
                <div
                  key={period.m}
                  className={`p-4 rounded-2xl border transition-all ${
                    isClosed
                      ? 'bg-[#f3f3f3] border-[#e0e0e0]'
                      : period.m === 8
                      ? 'bg-[#f3f3f3] border-[#e0e0e0]'
                      : 'bg-white border-[#e0e0e0]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-xs text-[#141414]">{period.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold ${
                        isClosed ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]' : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                      }`}
                    >
                      {isClosed ? 'مغلق' : 'مفتوح'}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-[#707070] mb-3">{period.desc}</p>
                  <button
                    onClick={() => {
                      const periodCode = `2026-${String(period.m).padStart(2, '0')}`;
                      const { locked: nowLocked } = journalEngine.togglePeriodLock(activeCompany.id, periodCode);
                      if (!nowLocked) {
                        setClosedPeriods(closedPeriods.filter((p) => p !== period.m));
                      } else {
                        setClosedPeriods([...closedPeriods, period.m]);
                      }
                      addNotification({
                        title: nowLocked ? `تم إقفال الفترة (${period.name})` : `تم فتح الفترة (${period.name})`,
                        message: nowLocked
                          ? `تم قفل الفترة ${periodCode} ومنع الترحيل المحاسبي بأثر رجعي.`
                          : `تم إعادة فتح الفترة ${periodCode} للتسويات المحاسبية.`,
                        type: nowLocked ? 'warning' : 'info',
                      });
                    }}
                    className={`w-full py-1 rounded-full text-xs font-bold transition-all ${
                      isClosed
                        ? 'button-outline-on-light'
                        : 'button-primary-pill'
                    }`}
                    style={{ minHeight: '28px', fontSize: '11px' }}
                  >
                    {isClosed ? 'طلب إعادة الفتح' : 'إقفال الفترة'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB: BANK RECONCILIATION (التسوية والمطابقة البنكية) */}
      {activeTab === 'bank-reconciliation' && (() => {
        const reconAccountOptions = finCoaAccounts.filter(
          (a) =>
            !a.isHeader &&
            (a.code.startsWith('1102') || a.code.startsWith('1101') || a.code === '110301')
        );
        const selectedBankAcc =
          reconAccountOptions.find((a) => a.code === selectedBankCode) || reconAccountOptions[0];
        const activeReconCode = selectedBankAcc?.code || selectedBankCode || '110201';
        const bookBalance = Math.round((Number(selectedBankAcc?.balance) || 0) * 100) / 100;

        const voucherMatchesSelectedBank = (v: Voucher): boolean => {
          const tr = String(v.treasury || '').toLowerCase();
          if (activeReconCode.startsWith('1101')) {
            return tr.includes('صندوق') || tr.includes('نقد') || tr.includes('عهد') || tr.includes('خزين');
          }
          if (activeReconCode.startsWith('1103')) {
            return tr.includes('مساند') || tr.includes('ضمان');
          }
          if (activeReconCode === '110201') {
            return (
              tr.includes('راجحي') ||
              (!tr.includes('رياض') && !tr.includes('أهلي') && !tr.includes('snb') && !tr.includes('صندوق') && !tr.includes('مساند'))
            );
          }
          if (activeReconCode === '110202') {
            return tr.includes('أهلي') || tr.includes('اهلي') || tr.includes('snb') || tr.includes('رياض');
          }
          if (activeReconCode === '110203') {
            return tr.includes('رياض') || tr.includes('أهلي') || tr.includes('snb');
          }
          return true;
        };

        const unreconciledVouchers = vouchers.filter(
          (v) => !v.reconciled && !reconciledVoucherIds.includes(v.id) && voucherMatchesSelectedBank(v)
        );
        const outstandingPayments = unreconciledVouchers
          .filter((v) => v.type === 'صرف')
          .map((v) => ({
            id: v.id,
            no: v.voucher_no,
            date: v.date,
            desc: v.payee_payer,
            amount: Number(v.amount) || 0,
          }));
        const depositsInTransit = unreconciledVouchers
          .filter((v) => v.type === 'قبض')
          .map((v) => ({
            id: v.id,
            no: v.voucher_no,
            date: v.date,
            desc: v.payee_payer,
            amount: Number(v.amount) || 0,
          }));

        const unclearedChecksTotal = outstandingPayments
          .filter((i) => !clearedTransactions.includes(i.id))
          .reduce((s, i) => s + i.amount, 0);
        const unclearedDepositsTotal = depositsInTransit
          .filter((i) => !clearedTransactions.includes(i.id))
          .reduce((s, i) => s + i.amount, 0);
        const stmtBal = parseFloat(bankStatementBalance || '0') || 0;
        const adjustedBank = stmtBal + unclearedDepositsTotal - unclearedChecksTotal;
        const bankFees = bankAdjustments
          .filter((a) => a.type === 'fee')
          .reduce((s, a) => s + (Number(a.amount) || 0), 0);
        const bankInterest = bankAdjustments
          .filter((a) => a.type === 'interest')
          .reduce((s, a) => s + (Number(a.amount) || 0), 0);
        const adjustedBooks = bookBalance - bankFees + bankInterest;
        const diff = Math.round((adjustedBank - adjustedBooks) * 100) / 100;
        const fmt = (n: number) =>
          n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

        return (
          <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6 motion-snap-enter">
            <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-[#e0e0e0]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="pill-tag-mint text-[11px]">BANK RECONCILIATION</span>
                  <span className="pill-tag-shade text-[11px]">مطابقة الكشف البنكي مع الدفاتر ({activeReconCode})</span>
                </div>
                <h3 className="text-base font-bold text-[#141414] mt-1 mb-0 flex items-center gap-2">
                  <Landmark className="w-5 h-5 text-[#141414]" />
                  <span>مذكرة التسوية والمطابقة البنكية الآلية</span>
                </h3>
                <p className="text-xs text-[#707070] mt-1">
                  مطابقة حركات كشف الحساب البنكي الوارد من البنك مع رصيد الأستاذ العام والدفاتر المحاسبية لـ {activeCompany.name}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    const allActualIds = [
                      ...outstandingPayments.map((i) => i.id),
                      ...depositsInTransit.map((i) => i.id),
                    ];
                    setClearedTransactions(allActualIds);
                    addNotification({
                      title: 'مطابقة آلية سريعة',
                      message:
                        allActualIds.length > 0
                          ? `تمت مطابقة (${allActualIds.length}) حركة وسند فعلي على الحساب (${activeReconCode}) بنجاح.`
                          : 'لا توجد سندات معلقة غير مطابقة حالياً على هذا الحساب.',
                      type: 'success',
                    });
                  }}
                  className="button-primary-pill"
                  style={{ padding: '6px 16px', fontSize: '11.5px' }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 ml-1 text-[#ffffff]" />
                  <span>مطابقة آلية لكافة الحركات (Auto-Match)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddAdjustmentModal(true)}
                  className="button-primary-pill"
                  style={{ padding: '6px 14px', fontSize: '11.5px' }}
                >
                  <Plus className="w-3.5 h-3.5 ml-1" />
                  <span>إضافة تسوية بنكية (رسوم/فوائد)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    window.print();
                    addNotification({
                      title: 'طباعة مذكرة التسوية',
                      message: 'تم إرسال مذكرة التسوية البنكية للطباعة بصيغة رسمية.',
                      type: 'info',
                    });
                  }}
                  className="button-outline-on-light"
                  style={{ padding: '6px 14px', fontSize: '11.5px' }}
                >
                  <Printer className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                  <span>طباعة المذكرة</span>
                </button>
              </div>
            </div>

            {/* Bank Account Selection & Controls */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#f3f3f3] p-4 rounded-2xl border border-[#e0e0e0]">
              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">الحساب البنكي / الخزينة المراد تسويتها</label>
                <select
                  value={activeReconCode}
                  onChange={(e) => {
                    setSelectedBankCode(e.target.value);
                    setClearedTransactions([]);
                  }}
                  className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
                >
                  {reconAccountOptions.map((acc) => (
                    <option key={acc.code} value={acc.code}>
                      {acc.code} - {acc.nameAr} ({fmt(Number(acc.balance) || 0)} ⃁)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">تاريخ كشف الحساب البنكي</label>
                <input
                  type="date"
                  value={reconciliationDate}
                  onChange={(e) => setReconciliationDate(e.target.value)}
                  className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">الرصيد الفعلي بكشف الحساب البنكي (⃁) *</label>
                <input
                  type="number"
                  step="0.01"
                  value={bankStatementBalance}
                  onChange={(e) => setBankStatementBalance(e.target.value)}
                  className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs text-[#141414] font-mono font-bold focus:border-[#141414] focus:outline-none"
                  placeholder="0.00"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Column 1: Outstanding Payments / Checks */}
              <div className="bg-white rounded-2xl border border-[#e0e0e0] p-5 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-[#e0e0e0]">
                  <div className="flex items-center gap-2">
                    <ArrowUpRight className="w-4 h-4 text-[#141414]" />
                    <h4 className="text-xs font-bold text-[#141414] m-0">1. شيكات وحوالات صادرة لم تصرف من البنك (-)</h4>
                  </div>
                  <span className="pill-tag-shade text-[10px]">تخصم من رصيد البنك</span>
                </div>

                <div className="space-y-2">
                  {outstandingPayments.length === 0 ? (
                    <div className="p-4 text-center text-xs text-[#707070] bg-[#f3f3f3] rounded-xl">
                      لا توجد شيكات أو سندات صرف معلقة قيد المقاصة على الحساب ({activeReconCode}).
                    </div>
                  ) : outstandingPayments.map((item) => {
                    const isCleared = clearedTransactions.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (isCleared) {
                            setClearedTransactions(clearedTransactions.filter((t) => t !== item.id));
                          } else {
                            setClearedTransactions([...clearedTransactions, item.id]);
                          }
                        }}
                        className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          isCleared ? 'bg-[#f3f3f3] border-[#e0e0e0] opacity-60' : 'bg-[#f3f3f3] border-[#e0e0e0]'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isCleared}
                            onChange={() => {}}
                            className="rounded text-[#141414]"
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-xs text-[#141414]">{item.no}</span>
                              <span className="text-[10px] text-[#707070]">{item.date}</span>
                            </div>
                            <p className="text-[11px] text-[#707070] mt-0.5">{item.desc}</p>
                          </div>
                        </div>
                        <div className="text-left font-mono">
                          <span className="font-bold text-xs text-[#141414] block">{item.amount.toLocaleString()} ⃁</span>
                          <span className="text-[9.5px] text-[#707070]">{isCleared ? 'تمت المطابقة' : 'معلقة بالطريق'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Column 2: Deposits in Transit */}
              <div className="bg-white rounded-2xl border border-[#e0e0e0] p-5 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-[#e0e0e0]">
                  <div className="flex items-center gap-2">
                    <ArrowDownLeft className="w-4 h-4 text-[#141414]" />
                    <h4 className="text-xs font-bold text-[#141414] m-0">2. إيداعات ومقبوضات قيد التحصيل (+)</h4>
                  </div>
                  <span className="pill-tag-mint text-[10px]">تضاف لرصيد البنك</span>
                </div>

                <div className="space-y-2">
                  {depositsInTransit.length === 0 ? (
                    <div className="p-4 text-center text-xs text-[#707070] bg-[#f3f3f3] rounded-xl">
                      لا توجد إيداعات أو مقبوضات معلقة قيد التحصيل على الحساب ({activeReconCode}).
                    </div>
                  ) : depositsInTransit.map((item) => {
                    const isCleared = clearedTransactions.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (isCleared) {
                            setClearedTransactions(clearedTransactions.filter((t) => t !== item.id));
                          } else {
                            setClearedTransactions([...clearedTransactions, item.id]);
                          }
                        }}
                        className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          isCleared ? 'bg-[#f3f3f3] border-[#e0e0e0] opacity-60' : 'bg-[#f3f3f3] border-[#e0e0e0]'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isCleared}
                            onChange={() => {}}
                            className="rounded text-[#141414]"
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-xs text-[#141414]">{item.no}</span>
                              <span className="text-[10px] text-[#707070]">{item.date}</span>
                            </div>
                            <p className="text-[11px] text-[#707070] mt-0.5">{item.desc}</p>
                          </div>
                        </div>
                        <div className="text-left font-mono">
                          <span className="font-bold text-xs text-[#141414] block">+{item.amount.toLocaleString()} ⃁</span>
                          <span className="text-[9.5px] text-[#707070]">{isCleared ? 'تمت المطابقة' : 'قيد المقاصة'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Live Official Bank Reconciliation Summary Card */}
            <div className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] p-6 rounded-3xl space-y-4">
              <div className="flex items-center justify-between border-b border-[#e0e0e0] pb-3 flex-wrap gap-2">
                <h4 className="text-sm font-bold text-[#141414] flex items-center gap-2 m-0">
                  <Scale className="w-4 h-4 text-[#141414]" />
                  <span>ملخص مذكرة التسوية البنكية المعتمدة — {selectedBankAcc?.nameAr || activeReconCode}</span>
                </h4>
                <span className="pill-tag-mint text-xs">{Math.abs(diff) < 0.01 ? 'متزن حسابياً' : `فارق تسوية ${fmt(diff)} ⃁`}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                <div className="space-y-2 bg-[#f3f3f3]/60 p-4 rounded-2xl border border-[#e0e0e0]">
                  <div className="text-[#707070] font-bold mb-2">جانب البنك (Bank Statement):</div>
                  <div className="flex justify-between text-[#141414]">
                    <span>الرصيد بموجب كشف الحساب البنكي:</span>
                    <span className="font-mono font-bold text-[#141414]">{fmt(stmtBal)} ⃁</span>
                  </div>
                  <div className="flex justify-between text-[#141414]">
                    <span>(+) إيداعات قيد التحصيل (غير مقاصة):</span>
                    <span className="font-mono font-bold">+{fmt(unclearedDepositsTotal)} ⃁</span>
                  </div>
                  <div className="flex justify-between text-[#141414]">
                    <span>(-) شيكات وحوالات صادرة لم تصرف:</span>
                    <span className="font-mono font-bold">-{fmt(unclearedChecksTotal)} ⃁</span>
                  </div>
                  <div className="border-t border-[#e0e0e0] pt-2 flex justify-between font-bold text-[#141414] text-sm">
                    <span>الرصيد البنكي المعدل (Adjusted Bank):</span>
                    <span className="font-mono text-[#141414]">{fmt(adjustedBank)} ⃁</span>
                  </div>
                </div>

                <div className="space-y-2 bg-[#f3f3f3]/60 p-4 rounded-2xl border border-[#e0e0e0]">
                  <div className="text-[#707070] font-bold mb-2">جانب الدفاتر (General Ledger — {activeReconCode}):</div>
                  <div className="flex justify-between text-[#141414]">
                    <span>الرصيد الدفتري الحي في شجرة الحسابات:</span>
                    <span className="font-mono font-bold text-[#141414]">{fmt(bookBalance)} ⃁</span>
                  </div>
                  <div className="flex justify-between text-[#141414]">
                    <span>(-) المصاريف والرسوم البنكية (حـ/ 530301):</span>
                    <span className="font-mono font-bold">-{fmt(bankFees)} ⃁</span>
                  </div>
                  <div className="flex justify-between text-[#707070]">
                    <span>(+) عوائد وأرباح بنكية دائنة (حـ/ 420101):</span>
                    <span className="font-mono font-bold">+{fmt(bankInterest)} ⃁</span>
                  </div>
                  <div className="border-t border-[#e0e0e0] pt-2 flex justify-between font-bold text-[#141414] text-sm">
                    <span>الرصيد الدفتري المعدل (Adjusted Books):</span>
                    <span className="font-mono text-[#141414]">{fmt(adjustedBooks)} ⃁</span>
                  </div>
                </div>
              </div>

              <div className="p-3 bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-[#141414] shrink-0" />
                  <span className="text-xs font-bold text-[#141414]">
                    حالة التوازن: الفارق بين الرصيد البنكي المعدل والرصيد الدفتري المعدل = {fmt(diff)} ⃁.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (journalEngine.isPeriodLocked(activeCompany.id, reconciliationDate)) {
                      addNotification({
                        title: 'الفترة المالية مقفلة',
                        message: `لا يمكن اعتماد تسوية بنكية بتاريخ (${reconciliationDate}) لأن الفترة المحاسبية مقفلة.`,
                        type: 'warning',
                      });
                      return;
                    }

                    let postedRefNo = '';
                    if (bankFees > 0 || bankInterest > 0) {
                      const reconLines: Array<{
                        accountCode: string;
                        accountName: string;
                        description: string;
                        debit: number;
                        credit: number;
                      }> = [];
                      if (bankFees > 0) {
                        reconLines.push(
                          {
                            accountCode: '530301',
                            accountName: 'رسوم وعمولات بنكية ونقاط بيع',
                            description: `إثبات مصروفات وعمولات بنكية بموجب تسوية ${reconciliationDate}`,
                            debit: Math.round(bankFees * 100) / 100,
                            credit: 0,
                          },
                          {
                            accountCode: activeReconCode,
                            accountName: selectedBankAcc?.nameAr || 'الحساب البنكي',
                            description: `خصم رسوم بنكية من كشف الحساب (${activeReconCode})`,
                            debit: 0,
                            credit: Math.round(bankFees * 100) / 100,
                          }
                        );
                      }
                      if (bankInterest > 0) {
                        reconLines.push(
                          {
                            accountCode: activeReconCode,
                            accountName: selectedBankAcc?.nameAr || 'الحساب البنكي',
                            description: `إيداع عوائد وأرباح بنكية بموجب تسوية ${reconciliationDate}`,
                            debit: Math.round(bankInterest * 100) / 100,
                            credit: 0,
                          },
                          {
                            accountCode: '420101',
                            accountName: 'إيرادات وعوائد ودائع بنكية',
                            description: `إثبات عوائد بنكية دائنة لحساب (${activeReconCode})`,
                            debit: 0,
                            credit: Math.round(bankInterest * 100) / 100,
                          }
                        );
                      }

                      const res = journalEngine.createJournalEntry(activeCompany.id, {
                        entryDate: reconciliationDate,
                        entryType: 'ADJUSTMENT',
                        sourceModule: 'BANK_RECONCILIATION',
                        sourceReference: `RECON-${activeReconCode}-${reconciliationDate}`,
                        description: `قيد تسوية مذكرة مطابقة بنكية للحساب (${activeReconCode}) بتاريخ ${reconciliationDate}`,
                        branchName: 'الإدارة المالية',
                        createdBy: 'المحاسب المالي',
                        autoPost: true,
                        lines: reconLines,
                      });

                      if (res.error || !res.entry) {
                        addNotification({
                          title: 'تعذر ترحيل قيد التسوية البنكية',
                          message: res.error || 'الفترة المالية مقفلة أو القيد غير متوازن.',
                          type: 'warning',
                        });
                        return;
                      }

                      postedRefNo = res.entry.entryNumber;
                      const newJ: FinanceJournalRow = {
                        id: res.entry.id,
                        ref_no: res.entry.entryNumber,
                        date: reconciliationDate,
                        description: `قيد تسوية بنكية للحساب (${activeReconCode}) بتاريخ ${reconciliationDate}`,
                        amount: Math.round((bankFees + bankInterest) * 100) / 100,
                        status: 'معتمد',
                        branch: 'الإدارة المالية',
                        company_id: activeCompany.id,
                        _autoJournalPosted: true,
                        skipAutoJournal: true,
                      };
                      await realErpDataStore.addRecord<FinanceJournalRow>(
                        financeJournalsStorageKey,
                        newJ,
                        journals
                      );
                    }

                    if (clearedTransactions.length > 0) {
                      setReconciledVoucherIds((prev) =>
                        Array.from(new Set([...prev, ...clearedTransactions]))
                      );
                      await Promise.allSettled(
                        clearedTransactions.map((vid) =>
                          realErpDataStore.updateRecord<Voucher>(
                            financeVouchersStorageKey,
                            vid,
                            { reconciled: true },
                            vouchers
                          )
                        )
                      );
                    }

                    setClearedTransactions([]);
                    setBankAdjustments([]);
                    loadFinanceRecords();

                    addNotification({
                      title: 'اعتماد التسوية البنكية رسمياً',
                      message: postedRefNo
                        ? `تم اعتماد التسوية البنكية للحساب (${activeReconCode}) لتاريخ ${reconciliationDate} وترحيل القيد المتوازن (${postedRefNo}).`
                        : `تم اعتماد مطابقة السندات على الحساب (${activeReconCode}) لتاريخ ${reconciliationDate} بنجاح.`,
                      type: 'success',
                    });
                  }}
                  className="button-primary-pill"
                  style={{ padding: '6px 18px', fontSize: '11.5px', background: '#141414', color: '#ffffff', fontWeight: 700 }}
                >
                  اعتماد التسوية رسمياً
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB: VAT DECLARATION (الإقرار الضريبي وضريبة القيمة المضافة 15%) */}
      {(activeTab === 'vat-declaration' || activeTab === 'tax') && (() => {
        const liveInvNetTotal = liveInvoices.reduce((s, inv) => s + extractInvoiceNetPreVat(inv), 0);
        const liveInvVatTotal = liveInvoices.reduce((s, inv) => s + extractInvoiceVatAmount(inv), 0);
        const manualRev = finIncData.musanedRev + finIncData.rentalRev;
        const stdSales = liveInvoices.length > 0 ? liveInvNetTotal : manualRev;
        const stdSalesVat =
          liveInvoices.length > 0
            ? liveInvVatTotal
            : Math.round(stdSales * 0.15 * 100) / 100;
        const corpSales = 0;
        const corpSalesVat = 0;
        const exemptSales = 0;

        // Input VAT ONLY from posted 110801 Input VAT GL lines + qualifying taxable purchase vouchers
        // (strictly excluding VAT settlements, payroll/EOSB, gov fees, and foreign agent transfers!)
        const postedInputVatRefs = new Set<string>();
        let glInputVat = 0;
        engineJournals.forEach((ej) => {
          if (ej.status !== 'POSTED' || ej.sourceModule === 'VAT_SETTLEMENT') return;
          ej.lines.forEach((l) => {
            if (l.accountCode === '110801' && (Number(l.debit) || 0) > 0) {
              glInputVat += Number(l.debit) || 0;
              if (ej.sourceReference) postedInputVatRefs.add(String(ej.sourceReference).trim());
              postedInputVatRefs.add(ej.entryNumber);
            }
          });
        });

        let voucherTaxableNet = 0;
        let voucherInputVat = 0;
        vouchers.forEach((v) => {
          if (v.type !== 'صرف') return;
          const textProbe = `${v.payee_payer || ''} ${v.voucher_no || ''} ${v.treasury || ''}`;
          if (NON_TAXABLE_VOUCHER_EXCLUDE_RX.test(textProbe)) return;
          if (
            (v.voucher_no && postedInputVatRefs.has(v.voucher_no)) ||
            (v.journal_ref && postedInputVatRefs.has(v.journal_ref))
          ) {
            return;
          }
          const gross = Number(v.amount) || 0;
          if (gross <= 0) return;
          const net =
            v.subtotal !== undefined && Number(v.subtotal) > 0
              ? Number(v.subtotal)
              : Math.round((gross / 1.15) * 100) / 100;
          const vat =
            v.vat_amount !== undefined && Number(v.vat_amount) >= 0
              ? Number(v.vat_amount)
              : Math.round((gross - net) * 100) / 100;
          voucherTaxableNet += net;
          voucherInputVat += vat;
        });

        const hasExplicitInputVatActivity = glInputVat > 0 || voucherInputVat > 0;
        const domesticTaxableFallbackBase = Math.max(0, finIncData.shelterCost + finIncData.sellingExp);
        const localPurchases = hasExplicitInputVatActivity
          ? Math.round((voucherTaxableNet + (glInputVat / 0.15)) * 100) / 100
          : Math.round(domesticTaxableFallbackBase * 100) / 100;
        const localPurchasesVat = hasExplicitInputVatActivity
          ? Math.round((glInputVat + voucherInputVat) * 100) / 100
          : Math.round(domesticTaxableFallbackBase * 0.15 * 100) / 100;

        const customsImports = 0;
        const customsImportsVat = 0;
        const totalOutputVat = Math.round((stdSalesVat + corpSalesVat) * 100) / 100;
        const totalInputVat = Math.round((localPurchasesVat + customsImportsVat) * 100) / 100;
        const netVatDue = Math.round((totalOutputVat - totalInputVat) * 100) / 100;
        const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return (
        <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-[#e0e0e0]">
            <div>
              <div className="flex items-center gap-2">
                <span className="pill-tag-mint text-[11px]">ZATCA VAT RETURN 15%</span>
                <span className="pill-tag-shade text-[11px]">هيئة الزكاة والضريبة والجمارك</span>
              </div>
              <h3 className="text-base font-bold text-[#141414] mt-1 mb-0 flex items-center gap-2">
                <Receipt className="w-5 h-5 text-[#141414]" />
                <span>الإقرار الضريبي لضريبة القيمة المضافة (ZATCA Phase 2)</span>
              </h3>
              <p className="text-xs text-[#707070] mt-1">
                حساب ضريبة المخرجات (على الصافي قبل الضريبة) وضريبة المدخلات المؤهلة وصافي الضريبة لـ {activeCompany.name}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-full px-3 py-1">
                <span className="text-xs font-bold text-[#141414]">الفترة الضريبية:</span>
                <select
                  value={vatPeriod}
                  onChange={(e) => setVatPeriod(e.target.value)}
                  className="bg-transparent text-xs font-bold text-[#141414] focus:outline-none"
                >
                  <option value="Q1-2026">الربع الأول 2026 (يناير - مارس)</option>
                  <option value="Q2-2026">الربع الثاني 2026 (أبريل - يونيو)</option>
                  <option value="Q3-2026">الربع الثالث 2026 (يوليو - سبتمبر)</option>
                  <option value="Q4-2026">الربع الرابع 2026 (أكتوبر - ديسمبر)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  exportData(
                    'vat-declaration',
                    [
                      { 'البند الضريبي': 'المبيعات الخاضعة للنسبة الأساسية 15% (صافي قبل الضريبة)', 'المبلغ الخاضع': stdSales, 'مبلغ الضريبة': stdSalesVat },
                      { 'البند الضريبي': 'المبيعات للجهات والشركات', 'المبلغ الخاضع': corpSales, 'مبلغ الضريبة': corpSalesVat },
                      { 'البند الضريبي': 'الصادرات المعفاة', 'المبلغ الخاضع': exemptSales, 'مبلغ الضريبة': 0.00 },
                      { 'البند الضريبي': 'المشتريات المحلية الخاضعة 15%', 'المبلغ الخاضع': localPurchases, 'مبلغ الضريبة': localPurchasesVat },
                      { 'البند الضريبي': 'الاستيرادات الجمركية', 'المبلغ الخاضع': customsImports, 'مبلغ الضريبة': customsImportsVat },
                      { 'البند الضريبي': 'صافي الضريبة المستحقة / (المستردة)', 'المبلغ الخاضع': 0, 'مبلغ الضريبة': netVatDue },
                    ],
                    'print',
                    `نموذج الإقرار الضريبي (${vatPeriod}) - ${activeCompany.name}`
                  );
                  addNotification({
                    title: 'طباعة الإقرار الضريبي',
                    message: `تم إعداد نموذج الإقرار الضريبي (${vatPeriod}) للطباعة الرسمية.`,
                    type: 'info',
                  });
                }}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '11.5px' }}
              >
                <Printer className="w-3.5 h-3.5 ml-1" />
                <span>طباعة نموذج الإقرار ZATCA</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  exportData(
                    'vat-declaration',
                    [
                      { 'البند الضريبي': 'المبيعات الخاضعة للنسبة الأساسية 15% (صافي قبل الضريبة)', 'المبلغ الخاضع': stdSales, 'مبلغ الضريبة': stdSalesVat },
                      { 'البند الضريبي': 'المبيعات للجهات والشركات', 'المبلغ الخاضع': corpSales, 'مبلغ الضريبة': corpSalesVat },
                      { 'البند الضريبي': 'الصادرات المعفاة', 'المبلغ الخاضع': exemptSales, 'مبلغ الضريبة': 0.00 },
                      { 'البند الضريبي': 'المشتريات المحلية الخاضعة 15%', 'المبلغ الخاضع': localPurchases, 'مبلغ الضريبة': localPurchasesVat },
                      { 'البند الضريبي': 'الاستيرادات الجمركية', 'المبلغ الخاضع': customsImports, 'مبلغ الضريبة': customsImportsVat },
                      { 'البند الضريبي': 'صافي الضريبة المستحقة / (المستردة)', 'المبلغ الخاضع': 0, 'مبلغ الضريبة': netVatDue },
                    ],
                    'excel',
                    `الإقرار_الضريبي_${vatPeriod}_${activeCompany.name}`
                  );
                  addNotification({
                    title: 'تصدير الإقرار الضريبي',
                    message: 'تم تصدير جدول الإقرار الضريبي إلى ملف Excel.',
                    type: 'success',
                  });
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '11.5px' }}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                <span>تصدير Excel</span>
              </button>
            </div>
          </div>

          {/* ZATCA Phase 2 Fatoora Integration Banner */}
          <div className="p-4 bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-6 h-6 text-[#141414] shrink-0" />
              <div>
                <h4 className="text-xs font-bold text-[#141414] m-0">الربط الإلكتروني والتكامل مع منصة فاتورة (ZATCA Fatoora API)</h4>
                <p className="text-[11px] text-[#141414] mt-0.5">
                  كافة الفواتير الضريبية المبسطة والإشعارات الدائنة والمدينة مشفرة بختم التشفير الرقمي والـ QR Code المتوافق مع متطلبات المرحلة الثانية.
                </p>
              </div>
            </div>
            <span className="pill-tag-mint text-xs">الحالة: متصل ومعتمد</span>
          </div>

          {/* Detailed VAT Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
            {/* 1. Output VAT */}
            <div className="bg-white rounded-2xl border border-[#e0e0e0] p-5 space-y-3">
              <h4 className="font-bold text-xs text-[#141414] pb-2 border-b border-[#e0e0e0] flex items-center justify-between">
                <span>1. ضريبة المخرجات على المبيعات والخدمات (Output VAT — 210301)</span>
                <span className="pill-tag-mint text-[10.5px]">المجموع: {fmt(totalOutputVat)} ⃁</span>
              </h4>

              <div className="space-y-2">
                <div className="p-3 bg-[#f3f3f3] rounded-xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#141414] block">
                      {isKasTrade ? 'صافي مبيعات المعارض والتوريدات الخاضعة (15%)' : 'صافي إيرادات وعقود الاستقدام والتأجير الخاضعة (15%)'}
                    </span>
                    <span className="text-[10px] text-[#707070] font-mono">الوعاء الصافي قبل الضريبة: {fmt(stdSales)} ⃁</span>
                  </div>
                  <span className="font-mono font-bold text-[#141414] text-xs">{fmt(stdSalesVat)} ⃁</span>
                </div>

                <div className="p-3 bg-[#f3f3f3] rounded-xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#141414] block">مبيعات الشركات والجهات الخاضعة (15%)</span>
                    <span className="text-[10px] text-[#707070] font-mono">الوعاء الصافي: {fmt(corpSales)} ⃁</span>
                  </div>
                  <span className="font-mono font-bold text-[#141414] text-xs">{fmt(corpSalesVat)} ⃁</span>
                </div>

                <div className="p-3 bg-[#f3f3f3] rounded-xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#141414] block">خدمات وصادرات معفاة / بنسبة الصفر (0%)</span>
                    <span className="text-[10px] text-[#707070] font-mono">المبلغ: {fmt(exemptSales)} ⃁</span>
                  </div>
                  <span className="font-mono font-bold text-[#707070] text-xs">0.00 ⃁</span>
                </div>
              </div>
            </div>

            {/* 2. Input VAT */}
            <div className="bg-white rounded-2xl border border-[#e0e0e0] p-5 space-y-3">
              <h4 className="font-bold text-xs text-[#141414] pb-2 border-b border-[#e0e0e0] flex items-center justify-between">
                <span>2. ضريبة المدخلات المؤهلة للخصم (Input VAT — 110801)</span>
                <span className="pill-tag-shade text-[10.5px]">المجموع: {fmt(totalInputVat)} ⃁</span>
              </h4>

              <div className="space-y-2">
                <div className="p-3 bg-[#f3f3f3] rounded-xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#141414] block">مشتريات ومصروفات محلية خاضعة بضريبة مدخلات (15%)</span>
                    <span className="text-[10px] text-[#707070] font-mono">الوعاء الصافي المؤهل: {fmt(localPurchases)} ⃁</span>
                  </div>
                  <span className="font-mono font-bold text-[#141414] text-xs">{fmt(localPurchasesVat)} ⃁</span>
                </div>

                <div className="p-3 bg-[#f3f3f3] rounded-xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#141414] block">استيرادات خاضعة بالبيان الجمركي (15%)</span>
                    <span className="text-[10px] text-[#707070] font-mono">المبلغ الخاضع: {fmt(customsImports)} ⃁</span>
                  </div>
                  <span className="font-mono font-bold text-[#141414] text-xs">{fmt(customsImportsVat)} ⃁</span>
                </div>

                <div className="p-3 bg-[#f3f3f3] rounded-xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#141414] block">مدفوعات مستثناة خارج نطاق ضريبة المدخلات</span>
                    <span className="text-[10px] text-[#707070] font-mono">الرواتب، نهاية الخدمة، الرسوم الحكومية، وحوالات الوكلاء الخارجيين</span>
                  </div>
                  <span className="font-mono font-bold text-[#707070] text-xs">0.00 ⃁</span>
                </div>
              </div>
            </div>
          </div>

          {/* Final Net VAT Box */}
          <div className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] p-6 rounded-3xl flex items-center justify-between flex-wrap gap-4">
            <div>
              <span className="text-xs text-[#707070] font-semibold block">
                {netVatDue >= 0
                  ? 'صافي ضريبة القيمة المضافة المستحقة للسداد لهيئة الزكاة (Net Tax Payable):'
                  : 'صافي رصيد ضريبة المدخلات الدائن القابل للاسترداد من الهيئة (Net VAT Refundable):'}
              </span>
              <div className="text-3xl font-light font-mono text-[#141414] mt-1">
                {fmt(netVatDue)} ⃁
              </div>
              <p className="text-[11px] text-[#707070] mt-1">
                ضريبة المخرجات ({fmt(totalOutputVat)} ⃁) - ضريبة المدخلات ({fmt(totalInputVat)} ⃁) = {fmt(netVatDue)} ⃁
              </p>
            </div>

            <button
              type="button"
              onClick={async () => {
                if (Math.abs(netVatDue) < 0.01) {
                  addNotification({
                    title: 'لا يوجد رصيد ضريبي للتسوية',
                    message: `صافي الإقرار الضريبي للفترة (${vatPeriod}) يساوي 0.00 ⃁؛ لا يلزم إصدار قيد سداد.`,
                    type: 'info',
                  });
                  return;
                }

                const settlementDate = new Date().toISOString().slice(0, 10);
                const absVat = Math.round(Math.abs(netVatDue) * 100) / 100;
                const isPayable = netVatDue > 0;

                const res = journalEngine.createJournalEntry(activeCompany.id, {
                  entryDate: settlementDate,
                  entryType: 'AUTOMATIC',
                  sourceModule: 'VAT_SETTLEMENT',
                  sourceReference: `VAT-${vatPeriod}`,
                  description: isPayable
                    ? `سداد صافي إقرار ضريبة القيمة المضافة (${vatPeriod}) لهيئة الزكاة والضريبة والجمارك ZATCA`
                    : `إثبات استرداد رصيد ضريبة المدخلات الدائن (${vatPeriod}) من هيئة الزكاة والضريبة والجمارك ZATCA`,
                  branchName: 'الإدارة المالية',
                  createdBy: 'المحاسب المالي',
                  autoPost: true,
                  lines: isPayable
                    ? [
                        {
                          accountCode: '210301',
                          accountName: 'ضريبة القيمة المضافة المستحقة — مخرجات (ZATCA)',
                          debit: absVat,
                          credit: 0,
                          description: `تسوية وسداد التزام الإقرار الضريبي ${vatPeriod}`,
                        },
                        {
                          accountCode: '110201',
                          accountName: 'مصرف الراجحي — الحساب الجاري الرئيسي',
                          debit: 0,
                          credit: absVat,
                          description: `سداد فاتورة سداد ضريبة القيمة المضافة ${vatPeriod}`,
                        },
                      ]
                    : [
                        {
                          accountCode: '110201',
                          accountName: 'مصرف الراجحي — الحساب الجاري الرئيسي',
                          debit: absVat,
                          credit: 0,
                          description: `استرداد ضريبة مدخلات دائنة من ZATCA — إقرار ${vatPeriod}`,
                        },
                        {
                          accountCode: '110801',
                          accountName: 'ضريبة القيمة المضافة على المدخلات — قابلة للاسترداد',
                          debit: 0,
                          credit: absVat,
                          description: `إقفال رصيد ضريبة المدخلات المستردة للفترة ${vatPeriod}`,
                        },
                      ],
                });

                if (res.error || !res.entry) {
                  addNotification({
                    title: 'تعذر ترحيل تسوية الإقرار الضريبي',
                    message: res.error || 'الفترة المالية مقفلة أو تعذر ترحيل القيد.',
                    type: 'warning',
                  });
                  return;
                }

                const newV: Voucher = {
                  id: `v-vat-${Date.now()}`,
                  voucher_no: `${isPayable ? 'صرف ضريبي' : 'قبض استرداد ضريبي'} #${vouchers.length + 1}`,
                  type: isPayable ? 'صرف' : 'قبض',
                  date: settlementDate,
                  payee_payer: `هيئة الزكاة والضريبة والجمارك ZATCA - إقرار ${vatPeriod}`,
                  treasury: 'مصرف الراجحي - الحساب التشغيلي',
                  amount: absVat,
                  status: 'معتمد',
                  journal_ref: res.entry.entryNumber,
                  company_id: activeCompany.id,
                  _autoJournalPosted: true,
                  skipAutoJournal: true,
                };
                await realErpDataStore.addRecord<Voucher>(
                  financeVouchersStorageKey,
                  newV,
                  vouchers
                );
                loadFinanceRecords();

                addNotification({
                  title: isPayable
                    ? 'تم تقديم الإقرار وسداد الضريبة وترحيل القيد'
                    : 'تم تقديم طلب استرداد ضريبة المدخلات وترحيل القيد',
                  message: `تم ترحيل القيد المتوازن (${res.entry.entryNumber}) وإصدار السند (${newV.voucher_no}) بمبلغ ${fmt(absVat)} ⃁.`,
                  type: 'success',
                });
              }}
              className="button-white-pill"
              style={{ padding: '8px 24px', fontSize: '13px', background: '#141414', color: '#ffffff', fontWeight: 700 }}
            >
              {netVatDue >= 0
                ? 'تقديم الإقرار وسداد الفاتورة إلكترونياً'
                : 'تقديم الإقرار وتسجيل استرداد ضريبة المدخلات'}
            </button>
          </div>
        </div>
        );
      })()}

      {/* TAB: IFRS ENGINE & GROUP CONSOLIDATION / 34 DIAGNOSTICS */}
      {activeTab === 'ifrs-engine' && (
        <IfrsFinancialEngineWorkspace
          initialSection={
            storeActiveTab === 'ifrs-engine' || storeActiveTab === 'group-consolidation'
              ? 'statements'
              : 'diagnostics'
          }
          initialStatementView={
            storeActiveTab === 'ifrs-engine' || storeActiveTab === 'group-consolidation'
              ? 'group-consolidation'
              : 'balance-sheet'
          }
        />
      )}

      {/* TAB: FINANCIAL RATIOS & IMPROVEMENT PLAN */}
      {activeTab === 'financial-ratios' && (
        <IfrsFinancialEngineWorkspace initialSection="ratios-plan" />
      )}

      {/* TAB: ODOO 16+ ACCOUNTING CONFIGURATION & AUTOMATION */}
      {activeTab === 'odoo-accounting' && (
        <OdooAccountingConfigWorkspace
          companyId={activeCompany.id as any}
          companyName={activeCompany.name}
          initialSubTab={odooInitialSubTab}
          onJournalPosted={loadFinanceRecords}
        />
      )}

      {/* MODAL: FINANCIAL DRILL-DOWN */}
      {selectedAccountForDrilldown && (() => {
        const targetCode = String(selectedAccountForDrilldown.code || '').trim();
        const isHeaderTarget = finCoaAccounts.find((a) => a.code === targetCode)?.isHeader ?? false;
        const accountDrilldownRows = engineJournals.flatMap((ej) => {
          const matchingLines = ej.lines.filter((l) => {
            const rawCode = String(l.accountCode || '').trim();
            if (rawCode === targetCode) return true;
            if (isHeaderTarget && rawCode.startsWith(targetCode)) return true;
            const resolved = chartOfAccountsService.getAccountByCode(
              activeCompany.id,
              rawCode,
              l.accountName
            )?.code;
            if (!resolved) return false;
            return resolved === targetCode || (isHeaderTarget && resolved.startsWith(targetCode));
          });
          if (matchingLines.length === 0) return [];
          const lineDebit = matchingLines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
          const lineCredit = matchingLines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
          return [
            {
              id: `${ej.id}-${targetCode}`,
              ref_no: ej.entryNumber,
              date: ej.date || ej.entryDate,
              description: matchingLines[0]?.description || ej.description,
              debit: Math.round(lineDebit * 100) / 100,
              credit: Math.round(lineCredit * 100) / 100,
              amount: Math.round(Math.max(lineDebit, lineCredit) * 100) / 100,
            },
          ];
        });

        return (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setSelectedAccountForDrilldown(null); }}>
            <div className="w-full max-w-2xl bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto max-h-[90vh]">
              <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileCheck className="w-4 h-4 text-[#141414]" />
                  <h3 className="font-bold text-sm text-[#141414] m-0">
                    كشف حساب تفصيلي: {selectedAccountForDrilldown.name} ({selectedAccountForDrilldown.code})
                  </h3>
                </div>
                <button
                  onClick={() => setSelectedAccountForDrilldown(null)}
                  className="text-[#707070] hover:text-[#141414]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="grid grid-cols-3 gap-3 bg-[#f3f3f3] p-3 rounded-2xl border border-[#e0e0e0] text-xs">
                  <div>
                    <span className="text-[#707070] block font-bold">رمز الحساب:</span>
                    <span className="font-mono font-bold text-[#141414]">{selectedAccountForDrilldown.code}</span>
                  </div>
                  <div>
                    <span className="text-[#707070] block font-bold">النوع:</span>
                    <span className="font-bold text-[#141414]">{selectedAccountForDrilldown.type || 'أصول'}</span>
                  </div>
                  <div>
                    <span className="text-[#707070] block font-bold">الرصيد التراكمي:</span>
                    <span className="font-mono font-bold text-[#141414]">
                      {Number(selectedAccountForDrilldown.balance || 0).toLocaleString()} ⃁
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-[#141414]">
                    سجل القيود المحاسبية المرتبطة بهذا الحساب ({accountDrilldownRows.length} حركة):
                  </h4>
                  <div className="divide-y divide-[#e0e0e0] border border-[#e0e0e0] rounded-2xl overflow-hidden text-xs max-h-60 overflow-y-auto">
                    {accountDrilldownRows.length === 0 ? (
                      <div className="p-6 text-center text-[#707070] bg-white">
                        لا توجد قيود يومية مرحلة على الحساب ({selectedAccountForDrilldown.code}) خلال الفترة الحالية.
                      </div>
                    ) : (
                      accountDrilldownRows.map((row) => (
                        <div key={row.id} className="p-3 bg-white hover:bg-[#f3f3f3] flex items-center justify-between gap-3">
                          <div>
                            <span className="font-mono font-bold text-[#141414]">{row.ref_no}</span>
                            <p className="text-[11px] text-[#707070] mt-0.5">{row.description}</p>
                          </div>
                          <div className="text-left font-mono shrink-0">
                            <span className="font-bold text-[#141414] block">
                              {row.debit > 0 ? `مدين: ${row.debit.toLocaleString()} ⃁` : ''}
                              {row.debit > 0 && row.credit > 0 ? ' | ' : ''}
                              {row.credit > 0 ? `دائن: ${row.credit.toLocaleString()} ⃁` : ''}
                            </span>
                            <span className="text-[10px] text-[#707070]">{row.date}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[#e0e0e0]">
                  <button
                    type="button"
                    onClick={() =>
                      exportData(
                        'journals',
                        accountDrilldownRows,
                        'excel',
                        `كشف_حساب_${selectedAccountForDrilldown.code}_${activeCompany.name}`
                      )
                    }
                    className="button-white-pill"
                    style={{ padding: '6px 16px', fontSize: '11.5px', background: '#141414', color: '#ffffff' }}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 ml-1" />
                    <span>تصدير كشف الحساب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAccountForDrilldown(null)}
                    className="button-outline-on-light"
                    style={{ padding: '6px 16px', fontSize: '11.5px' }}
                  >
                    إغلاق
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Add Voucher Modal */}
      {showAddVoucherModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowAddVoucherModal(false); }}>
          <div className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto max-h-[90vh]">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#141414] m-0">إصدار سند مالي جديد (قبض / صرف)</h3>
              <button onClick={() => setShowAddVoucherModal(false)} className="text-[#707070] hover:text-[#141414]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateVoucher} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">نوع السند *</label>
                <select
                  value={voucherForm.type}
                  onChange={(e) => setVoucherForm({ ...voucherForm, type: e.target.value as any })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option value="قبض">سند قبض (مقبوضات نقدية/بنكية)</option>
                  <option value="صرف">سند صرف (مصروفات/مستحقات)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">اسم الدافع / المستفيد *</label>
                <input
                  type="text"
                  value={voucherForm.payee_payer}
                  onChange={(e) => setVoucherForm({ ...voucherForm, payee_payer: e.target.value })}
                  placeholder="اسم العميل، المورد، أو الموظف..."
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">الخزينة / الحساب البنكي</label>
                <select
                  value={voucherForm.treasury}
                  onChange={(e) => setVoucherForm({ ...voucherForm, treasury: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option>بنك الراجحي - الحساب التشغيلي</option>
                  <option>بنك الرياض - حساب الاستقدام</option>
                  <option>بنك مساند الموحد</option>
                  <option>الصندوق الرئيسي (نقدي)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">تاريخ السند *</label>
                <input
                  type="date"
                  value={voucherForm.date}
                  onChange={(e) => setVoucherForm({ ...voucherForm, date: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs font-mono text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">المبلغ بالريال السعودي *</label>
                <input
                  type="number"
                  step="0.01"
                  value={voucherForm.amount}
                  onChange={(e) => setVoucherForm({ ...voucherForm, amount: e.target.value })}
                  placeholder="0.00"
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none font-mono font-bold"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddVoucherModal(false)}
                  className="button-outline-on-light"
                  style={{ minHeight: '34px', padding: '6px 16px', fontSize: '12px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ minHeight: '34px', padding: '6px 20px', fontSize: '12px' }}
                >
                  حفظ واعتماد السند
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Journal Modal */}
      {showAddJournalModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowAddJournalModal(false); }}>
          <div className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto max-h-[90vh]">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#141414] m-0">تسجيل قيد محاسبي يومي جديد</h3>
              <button onClick={() => setShowAddJournalModal(false)} className="text-[#707070] hover:text-[#141414]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateJournal} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">الفرع المسؤول / مركز التكلفة</label>
                <select
                  value={journalForm.branch}
                  onChange={(e) => setJournalForm({ ...journalForm, branch: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option>فرع الرياض الرئيسي</option>
                  <option>فرع جدة</option>
                  <option>فرع الخبر والدمام</option>
                  <option>مركز الإيواء</option>
                  <option>الإدارة العامة</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">البيان والشرح التفصيلي للقيد *</label>
                <textarea
                  rows={3}
                  value={journalForm.description}
                  onChange={(e) => setJournalForm({ ...journalForm, description: e.target.value })}
                  placeholder="مثال: قيد إثبات استحقاق فاتورة رقم..."
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl p-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">تاريخ القيد *</label>
                <input
                  type="date"
                  value={journalForm.date}
                  onChange={(e) => setJournalForm({ ...journalForm, date: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs font-mono text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">المبلغ الإجمالي للقيد (⃁) *</label>
                <input
                  type="number"
                  step="0.01"
                  value={journalForm.amount}
                  onChange={(e) => setJournalForm({ ...journalForm, amount: e.target.value })}
                  placeholder="0.00"
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none font-mono font-bold"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddJournalModal(false)}
                  className="button-outline-on-light"
                  style={{ minHeight: '34px', padding: '6px 16px', fontSize: '12px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ minHeight: '34px', padding: '6px 20px', fontSize: '12px' }}
                >
                  ترحيل القيد
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Bank Adjustment Modal */}
      {showAddAdjustmentModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowAddAdjustmentModal(false); }}>
          <div className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto max-h-[90vh]">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#141414] m-0">تسجيل تسوية بنكية جديدة (Bank Adjustment)</h3>
              <button onClick={() => setShowAddAdjustmentModal(false)} className="text-[#707070] hover:text-[#141414]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newAdjustment.desc || !newAdjustment.amount) return;
                setBankAdjustments([
                  ...bankAdjustments,
                  {
                    id: `adj-${Date.now()}`,
                    desc: newAdjustment.desc,
                    amount: parseFloat(newAdjustment.amount) || 0,
                    type: newAdjustment.type,
                  },
                ]);
                setShowAddAdjustmentModal(false);
                setNewAdjustment({ desc: '', amount: '', type: 'fee' });
                addNotification({
                  title: 'إضافة تسوية بنكية',
                  message: `تم إضافة تسوية (${newAdjustment.desc}) بنجاح.`,
                  type: 'success',
                });
              }}
              className="p-6 space-y-4"
            >
              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">نوع التسوية</label>
                <select
                  value={newAdjustment.type}
                  onChange={(e) => setNewAdjustment({ ...newAdjustment, type: e.target.value as any })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option value="fee">مصاريف ورسوم بنكية (-)</option>
                  <option value="interest">أرباح وعوائد بنكية (+)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">البيان والشرح *</label>
                <input
                  type="text"
                  placeholder="مثال: رسوم كشف حساب / رسوم نقاط بيع POS..."
                  value={newAdjustment.desc}
                  onChange={(e) => setNewAdjustment({ ...newAdjustment, desc: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">تاريخ السند *</label>
                <input
                  type="date"
                  value={voucherForm.date}
                  onChange={(e) => setVoucherForm({ ...voucherForm, date: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs font-mono text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">المبلغ بالريال السعودي *</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={newAdjustment.amount}
                  onChange={(e) => setNewAdjustment({ ...newAdjustment, amount: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] font-mono font-bold focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddAdjustmentModal(false)}
                  className="button-outline-on-light"
                  style={{ minHeight: '34px', padding: '6px 16px', fontSize: '12px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ minHeight: '34px', padding: '6px 20px', fontSize: '12px' }}
                >
                  حفظ التسوية
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Official Voucher Modal */}
      {selectedVoucherForPrint && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setSelectedVoucherForPrint(null); }}>
          <div className="w-full max-w-2xl bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto text-[#141414] font-sans max-h-[90vh]">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between print:hidden">
              <div className="flex items-center gap-2">
                <Printer className="w-4 h-4 text-[#141414]" />
                <h3 className="font-bold text-sm text-[#141414] m-0">معاينة وطباعة سند مالي معتمد</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    exportData(
                      'vouchers',
                      [selectedVoucherForPrint],
                      'pdf',
                      `سند ${selectedVoucherForPrint.type} رقم ${selectedVoucherForPrint.voucher_no} - ${activeCompany.name}`
                    )
                  }
                  className="button-outline-on-light"
                  style={{ padding: '4px 12px', fontSize: '11px' }}
                >
                  <FileText className="w-3.5 h-3.5 ml-1" />
                  <span>PDF</span>
                </button>
                <button
                  onClick={() =>
                    exportData(
                      'vouchers',
                      [selectedVoucherForPrint],
                      'print',
                      `سند ${selectedVoucherForPrint.type} رقم ${selectedVoucherForPrint.voucher_no} - ${activeCompany.name}`
                    )
                  }
                  className="button-white-pill"
                  style={{ padding: '4px 14px', fontSize: '11px', background: '#141414', color: '#ffffff', fontWeight: 700 }}
                >
                  <Printer className="w-3.5 h-3.5 ml-1" />
                  <span>طباعة فورية</span>
                </button>
                <button onClick={() => setSelectedVoucherForPrint(null)} className="text-[#707070] hover:text-[#141414]">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Official Printable Voucher Content */}
            <div className="p-8 space-y-6 bg-white border border-[#e0e0e0] m-4 rounded-2xl">
              {/* Header */}
              <div className="flex items-center justify-between border-b-2 border-[#141414] pb-4">
                <div>
                  <h2 className="text-lg font-bold text-[#141414] m-0">{activeCompany.name}</h2>
                  <p className="text-xs text-[#707070] mt-0.5 font-mono">
                    س.ت: {(activeCompany as any).crNumber || COMPANY_LEGAL_META[activeCompany.id]?.cr || COMPANY_LEGAL_META.SAF.cr} | الرقم الضريبي: {(activeCompany as any).vatNumber || COMPANY_LEGAL_META[activeCompany.id]?.vat || COMPANY_LEGAL_META.SAF.vat}
                  </p>
                  <p className="text-xs text-[#707070]">المملكة العربية السعودية - الرياض</p>
                </div>
                <div className="text-left">
                  <div className="text-base font-bold text-[#141414] font-mono border-2 border-[#141414] px-3 py-1 rounded-xl">
                    سند {selectedVoucherForPrint.type}
                  </div>
                  <div className="text-xs font-mono text-[#707070] mt-1 font-bold">{selectedVoucherForPrint.voucher_no}</div>
                  <div className="text-xs font-mono text-[#707070]">{selectedVoucherForPrint.date}</div>
                </div>
              </div>

              {/* Body */}
              <div className="space-y-3 text-xs">
                <div className="p-3 bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] flex justify-between items-center">
                  <span className="font-bold text-[#141414]">
                    {selectedVoucherForPrint.type === 'قبض' ? 'استلمنا من المكرم / السادة:' : 'صرفنا إلى المكرم / السادة:'}
                  </span>
                  <span className="font-bold text-sm text-[#141414]">{selectedVoucherForPrint.payee_payer}</span>
                </div>

                <div className="p-3 bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] flex justify-between items-center">
                  <span className="font-bold text-[#141414]">المبلغ وقدره:</span>
                  <span className="font-mono font-bold text-base text-[#141414]">
                    {selectedVoucherForPrint.amount.toLocaleString()} ⃁
                  </span>
                </div>

                <div className="p-3 bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] flex justify-between items-center">
                  <span className="font-bold text-[#141414]">الحساب المالي / الخزينة:</span>
                  <span className="font-semibold text-[#141414]">{selectedVoucherForPrint.treasury}</span>
                </div>

                <div className="p-3 bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] flex justify-between items-center">
                  <span className="font-bold text-[#141414]">حالة السند:</span>
                  <span className="pill-tag-mint text-xs">معتمد ومرحل للأستاذ العام</span>
                </div>
              </div>

              {/* Signatures */}
              <div className="grid grid-cols-4 gap-4 pt-8 border-t border-[#e0e0e0] text-center text-xs">
                <div>
                  <span className="text-[#707070] block font-bold mb-8">منظم السند</span>
                  <span className="border-t border-[#adadad] pt-1 block font-mono text-[10px]">المحاسب المالي</span>
                </div>
                <div>
                  <span className="text-[#707070] block font-bold mb-8">المراجع المالي</span>
                  <span className="border-t border-[#adadad] pt-1 block font-mono text-[10px]">تدقيق الحسابات</span>
                </div>
                <div>
                  <span className="text-[#707070] block font-bold mb-8">المدير المالي</span>
                  <span className="border-t border-[#adadad] pt-1 block font-mono text-[10px]">الاعتماد والصرف</span>
                </div>
                <div>
                  <span className="text-[#707070] block font-bold mb-8">توقيع المستلم</span>
                  <span className="border-t border-[#adadad] pt-1 block font-mono text-[10px]">الاسم والختم</span>
                </div>
              </div>
            </div>

            <div className="p-4 bg-[#f3f3f3] border-t border-[#e0e0e0] flex justify-end gap-2 print:hidden">
              <button
                onClick={() => setSelectedVoucherForPrint(null)}
                className="button-outline-on-light"
                style={{ padding: '6px 16px', fontSize: '11.5px' }}
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Official Journal Modal */}
      {selectedJournalForPrint && (() => {
        const matchedEngineJournal = engineJournals.find(
          (ej) =>
            ej.id === selectedJournalForPrint.id ||
            ej.entryNumber === selectedJournalForPrint.ref_no
        );
        const printableLines =
          matchedEngineJournal && matchedEngineJournal.lines.length > 0
            ? matchedEngineJournal.lines.map((l) => {
                const resolvedAcc = chartOfAccountsService.getAccountByCode(
                  activeCompany.id,
                  l.accountCode,
                  l.accountName
                );
                return {
                  accountCode: l.accountCode,
                  accountName: l.accountName || resolvedAcc?.nameAr || 'حساب أستاذ عام',
                  debit: Number(l.debit) || 0,
                  credit: Number(l.credit) || 0,
                };
              })
            : [
                {
                  accountCode: '110201',
                  accountName:
                    finCoaAccounts.find((a) => a.code === '110201')?.nameAr ||
                    'مصرف الراجحي — الحساب الجاري الرئيسي',
                  debit: selectedJournalForPrint.amount,
                  credit: 0,
                },
                {
                  accountCode: '410101',
                  accountName:
                    finCoaAccounts.find((a) => a.code === '410101')?.nameAr ||
                    'الإيرادات التشغيلية الرئيسية',
                  debit: 0,
                  credit: selectedJournalForPrint.amount,
                },
              ];
        const totalPrintableDebit = printableLines.reduce((s, l) => s + l.debit, 0);
        const totalPrintableCredit = printableLines.reduce((s, l) => s + l.credit, 0);
        const legalMeta = COMPANY_LEGAL_META[activeCompany.id] || COMPANY_LEGAL_META.SAF;
        const companyCr = (activeCompany as any).crNumber || legalMeta.cr;
        const companyVat = (activeCompany as any).vatNumber || legalMeta.vat;

        return (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setSelectedJournalForPrint(null); }}>
            <div className="w-full max-w-3xl bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto text-[#141414] font-sans max-h-[90vh]">
              <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between print:hidden">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#141414]" />
                  <h3 className="font-bold text-sm text-[#141414] m-0">معاينة وطباعة قيد اليومية (Double-Entry Journal)</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      exportData(
                        'journals',
                        [selectedJournalForPrint],
                        'pdf',
                        `قيد يومية ${selectedJournalForPrint.ref_no} - ${activeCompany.name}`
                      )
                    }
                    className="button-outline-on-light"
                    style={{ padding: '4px 12px', fontSize: '11px' }}
                  >
                    <FileText className="w-3.5 h-3.5 ml-1" />
                    <span>PDF</span>
                  </button>
                  <button
                    onClick={() =>
                      exportData(
                        'journals',
                        [selectedJournalForPrint],
                        'print',
                        `قيد يومية ${selectedJournalForPrint.ref_no} - ${activeCompany.name}`
                      )
                    }
                    className="button-white-pill"
                    style={{ padding: '4px 14px', fontSize: '11px', background: '#141414', color: '#ffffff', fontWeight: 700 }}
                  >
                    <Printer className="w-3.5 h-3.5 ml-1" />
                    <span>طباعة القيد</span>
                  </button>
                  <button onClick={() => setSelectedJournalForPrint(null)} className="text-[#707070] hover:text-[#141414]">
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="p-8 space-y-6 bg-white border border-[#e0e0e0] m-4 rounded-2xl">
                <div className="flex items-center justify-between border-b-2 border-[#141414] pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#141414] m-0">{activeCompany.name}</h2>
                    <p className="text-xs text-[#707070] font-mono mt-0.5">
                      س.ت: {companyCr} | الرقم الضريبي: {companyVat}
                    </p>
                    <p className="text-xs text-[#707070] mt-0.5">دفتر القيود اليومية العامة — القيد المزدوج المعتمد</p>
                  </div>
                  <div className="text-left">
                    <div className="text-sm font-bold text-[#141414] font-mono border border-[#141414] px-3 py-1 rounded-xl">
                      قيد يومية: {selectedJournalForPrint.ref_no}
                    </div>
                    <div className="text-xs font-mono text-[#707070] mt-1">التاريخ: {selectedJournalForPrint.date}</div>
                    <div className="text-xs text-[#707070] font-bold">الفرع: {selectedJournalForPrint.branch}</div>
                  </div>
                </div>

                <div className="p-3 bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] text-xs">
                  <span className="font-bold text-[#141414] block mb-1">البيان والشرح المحاسبي:</span>
                  <span className="text-[#141414] font-medium">{selectedJournalForPrint.description}</span>
                </div>

                {/* Actual Double-Entry Journal Lines Table */}
                <div className="border border-[#e0e0e0] rounded-xl overflow-hidden">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#f3f3f3] font-bold border-b border-[#e0e0e0]">
                      <tr>
                        <th className="p-2.5">رمز الحساب</th>
                        <th className="p-2.5">اسم الحساب المحاسبي</th>
                        <th className="p-2.5">مدين (Debit)</th>
                        <th className="p-2.5">دائن (Credit)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e0e0e0] font-mono">
                      {printableLines.map((line, idx) => (
                        <tr key={`${line.accountCode}-${idx}`}>
                          <td className="p-2.5 font-bold">{line.accountCode}</td>
                          <td className="p-2.5 font-sans">{line.accountName}</td>
                          <td className="p-2.5 font-bold text-[#141414]">
                            {line.debit > 0
                              ? `${line.debit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ⃁`
                              : '0.00'}
                          </td>
                          <td className="p-2.5 font-bold text-[#141414]">
                            {line.credit > 0
                              ? `${line.credit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ⃁`
                              : '0.00'}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#f3f3f3] font-bold border-t-2 border-[#141414]">
                        <td colSpan={2} className="p-2.5 font-sans text-left pl-4">الإجمالي المتوازن:</td>
                        <td className="p-2.5 text-[#141414]">
                          {totalPrintableDebit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ⃁
                        </td>
                        <td className="p-2.5 text-[#141414]">
                          {totalPrintableCredit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ⃁
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-3 gap-4 pt-8 border-t border-[#e0e0e0] text-center text-xs">
                  <div>
                    <span className="text-[#707070] block font-bold mb-8">معد القيد</span>
                    <span className="border-t border-[#adadad] pt-1 block font-mono text-[10px]">المحاسب المسؤول</span>
                  </div>
                  <div>
                    <span className="text-[#707070] block font-bold mb-8">المراجع المالي</span>
                    <span className="border-t border-[#adadad] pt-1 block font-mono text-[10px]">التدقيق والترحيل</span>
                  </div>
                  <div>
                    <span className="text-[#707070] block font-bold mb-8">اعتماد الإدارة المالية</span>
                    <span className="border-t border-[#adadad] pt-1 block font-mono text-[10px]">المدير المالي</span>
                  </div>
                </div>
              </div>

              <div className="p-4 bg-[#f3f3f3] border-t border-[#e0e0e0] flex justify-end gap-2 print:hidden">
                <button
                  onClick={() => setSelectedJournalForPrint(null)}
                  className="button-outline-on-light"
                  style={{ padding: '6px 16px', fontSize: '11.5px' }}
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default FinancePage;

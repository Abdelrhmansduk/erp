import React, { useState, useEffect, useMemo } from 'react';
import { useModalEscape } from '../hooks/useModalEscape';
import {
  DollarSign,
  Plus,
  Search,
  FileSpreadsheet,
  Printer,
  Trash2,
  Edit2,
  ArrowUpRight,
  ArrowDownLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  X,
  BookOpen,
  ShieldCheck,
  Lock,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Sliders,
  Scale,
  PieChart,
  TrendingUp,
  FolderTree,
  Receipt,
  FileText,
  UploadCloud
} from 'lucide-react';
import { SmaccFormModal } from '../components/smacc/SmaccFormModal';
import { UniversalDocumentExtractorModal } from '../components/common/UniversalDocumentExtractorModal';
import { useAppStore } from '../stores/appStore';
import { useCompany } from '../contexts/CompanyContext';
import { exportData } from '../services/exportService';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { chartOfAccountsService, AccountItem } from '../services/accounting/chartOfAccountsService';
import { journalEngine } from '../services/accounting/journalEngine';
import { IFRS_MAPPING_CODES } from '../services/accounting/ifrsFinancialEngineService';
import { enterpriseAccountingSuiteService } from '../services/accounting/enterpriseAccountingSuiteService';
import { getCompanyIfrsClassifications, isKasTradeCompany } from '../services/accounting/ifrsExtendedReferenceData';
import { scopeRecordsForCompany } from '../services/kasTradeScope';
import { realErpDataStore } from '../services/realErpDataStore';
import { IfrsFinancialEngineWorkspace } from '../components/finance/IfrsFinancialEngineWorkspace';

export interface SmaccAccountNode {
  code: string;
  name: string;
  nameEn?: string;
  type: 'أصول' | 'خصوم' | 'حقوق ملكية' | 'إيرادات' | 'مصروفات';
  nature: 'مدين' | 'دائن';
  balance: number;
  level: number;
  parentCode?: string;
  ifrsCode?: string;
  ifrsSubCode?: string;
  ifrsItemName?: string;
  ifrsSubItemName?: string;
  ifrsSection?: string;
  ifrsRef?: string;
  cashFlowType?: string;
  children?: SmaccAccountNode[];
}

export interface SmaccJournalRecord {
  id: string;
  company_id: string;
  entry_number?: string;
  ref_no: string;
  entry_date?: string;
  date: string;
  branch: string;
  branch_name?: string;
  description: string;
  total_debit: number;
  total_credit: number;
  status: 'معتمد' | 'مسودة' | 'ملغي' | string;
  _autoJournalPosted?: boolean;
  lines: Array<{
    accountCode: string;
    accountName: string;
    debit: number;
    credit: number;
    description?: string;
    memo?: string;
    costCenter?: string;
    costCenterCode?: string;
  }>;
  created_at: string;
}

export interface VoucherRecord {
  id: string;
  company_id: string;
  voucher_no: string;
  voucher_number?: string;
  date: string;
  type: 'قبض' | 'صرف';
  account_code: string;
  amount: number;
  payee: string;
  beneficiary?: string;
  treasury: string;
  payment_method?: string;
  cost_center: string;
  branch?: string;
  notes: string;
  description?: string;
  status: 'معتمد' | 'معلق' | string;
  _autoJournalPosted?: boolean;
  created_at: string;
}

const DEFAULT_MOCK_JOURNALS: SmaccJournalRecord[] = [];

const DEFAULT_MOCK_VOUCHERS: VoucherRecord[] = [];

export const SmaccAccountingPage: React.FC = () => {
  useModalEscape();
  const { activeTab: storeActiveTab, setActiveTab: setGlobalActiveTab, addNotification } = useAppStore();
  const { activeCompanyId, activeCompany } = useCompany();
  const isKasTrade = isKasTradeCompany(activeCompanyId);

  const companyIfrsClassifications = useMemo(
    () => getCompanyIfrsClassifications(activeCompanyId),
    [activeCompanyId]
  );

  const mapStoreTabToSmaccTab = (
    tabKey: string
  ): 'coa' | 'cost-centers' | 'journals' | 'vouchers' | 'ledger' | 'trial-balance' | 'income-statement' | 'balance-sheet' | 'fiscal-closing' | 'ifrs-engine' | 'financial-ratios' => {
    switch (tabKey) {
      case 'receipt-vouchers':
      case 'payment-vouchers':
      case 'vouchers':
      case 'smacc-cash':
      case 'finance-smacc-cash':
        return 'vouchers';
      case 'journals':
      case 'smacc-gl':
      case 'finance-smacc-gl':
        return 'journals';
      case 'general-ledger':
      case 'account-statements':
      case 'smacc-ar':
      case 'finance-smacc-ar':
      case 'smacc-ap':
      case 'finance-smacc-ap':
        return 'ledger';
      case 'trial-balance':
      case 'smacc-reports':
      case 'finance-smacc-reports':
        return 'trial-balance';
      case 'income-statement':
        return 'income-statement';
      case 'balance-sheet':
        return 'balance-sheet';
      case 'cost-centers':
      case 'smacc-cost':
      case 'finance-smacc-cost':
        return 'cost-centers';
      case 'period-closing':
      case 'fiscal-closing':
        return 'fiscal-closing';
      case 'ifrs-engine':
        return 'ifrs-engine';
      case 'financial-ratios':
        return 'financial-ratios';
      default:
        return 'coa';
    }
  };

  const resolveInitialLedgerAccount = (tabKey: string): string => {
    if (tabKey === 'smacc-ar' || tabKey === 'finance-smacc-ar') return '110401';
    if (tabKey === 'smacc-ap' || tabKey === 'finance-smacc-ap') return '210101';
    return '110101';
  };

  const [activeTab, setActiveTab] = useState<
    'coa' | 'cost-centers' | 'journals' | 'vouchers' | 'ledger' | 'trial-balance' | 'income-statement' | 'balance-sheet' | 'fiscal-closing' | 'ifrs-engine' | 'financial-ratios'
  >(() => mapStoreTabToSmaccTab(storeActiveTab));

  const [searchQuery, setSearchQuery] = useState('');
  const [showSmaccClosingCols, setShowSmaccClosingCols] = useState<boolean>(true);
  const [selectedLedgerAccount, setSelectedLedgerAccount] = useState(() =>
    resolveInitialLedgerAccount(storeActiveTab)
  );
  const [ledgerDateFrom, setLedgerDateFrom] = useState('2026-01-01');
  const [ledgerDateTo, setLedgerDateTo] = useState('2026-12-31');
  const [closingFiscalYear] = useState('2026');

  // Modals state
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isJournalModalOpen, setIsJournalModalOpen] = useState(false);
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [showBatchExtractor, setShowBatchExtractor] = useState(false);
  const [voucherType, setVoucherType] = useState<'قبض' | 'صرف'>('قبض');
  const [selectedJournalForPreview, setSelectedJournalForPreview] = useState<SmaccJournalRecord | null>(null);
  const [selectedVoucherForPreview, setSelectedVoucherForPreview] = useState<VoucherRecord | null>(null);

  // Accounts state from chartOfAccountsService
  const [rawAccounts, setRawAccounts] = useState<AccountItem[]>([]);
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({ '1': true, '2': true, '3': true, '4': true, '5': true, '11': true });

  // Persistence for Journals, Vouchers, and Cost Centers (Strictly Isolated Per Company)
  const [journals, setJournals] = useState<SmaccJournalRecord[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [liveCostCenters, setLiveCostCenters] = useState<any[]>([]);

  // Load Accounts & Persisted Data (Isolated by activeCompanyId)
  const loadData = async () => {
    const accs = chartOfAccountsService.getAccountsByCompany(activeCompanyId);
    setRawAccounts(accs);

    try {
      const engineJvs = journalEngine.getJournalsByCompany(activeCompanyId);
      const storedJournals = await realErpDataStore.getRecords<any>(
        'company_journal_entries',
        [],
        activeCompanyId
      );

      const dedupMap = new Map<string, SmaccJournalRecord>();
      const seenRefs = new Set<string>();

      engineJvs.forEach((ej) => {
        const entryNo = String(ej.entryNumber || ej.id).trim();
        const srcRef = String(ej.sourceReference || '').trim();
        const statusAr =
          ej.status === 'POSTED'
            ? 'معتمد'
            : ej.status === 'DRAFT'
            ? 'مسودة'
            : ej.status === 'REVERSED'
            ? 'ملغي'
            : 'معتمد';
        const mapped: SmaccJournalRecord = {
          id: ej.id,
          company_id: ej.companyId,
          entry_number: entryNo,
          ref_no: entryNo,
          entry_date: ej.entryDate,
          date: ej.entryDate || ej.date || '',
          branch: ej.branchName || 'الفرع الرئيسي',
          branch_name: ej.branchName || 'الفرع الرئيسي',
          description: ej.description || '',
          total_debit: Number(ej.totalDebit) || 0,
          total_credit: Number(ej.totalCredit) || 0,
          status: statusAr,
          _autoJournalPosted: true,
          lines: (Array.isArray(ej.lines) ? ej.lines : []).map((l) => ({
            accountCode: l.accountCode,
            accountName: l.accountName,
            debit: Number(l.debit) || 0,
            credit: Number(l.credit) || 0,
            description: l.description || '',
            memo: l.description || '',
            costCenter: l.costCenterCode || '',
            costCenterCode: l.costCenterCode || '',
          })),
          created_at: ej.createdAt || new Date().toISOString(),
        };
        dedupMap.set(entryNo, mapped);
        seenRefs.add(entryNo);
        if (srcRef) seenRefs.add(srcRef);
      });

      const scopedStoredJvs = scopeRecordsForCompany(
        [...(storedJournals || []), ...DEFAULT_MOCK_JOURNALS],
        activeCompanyId
      );
      scopedStoredJvs.forEach((sj: any) => {
        const compId = String(sj.company_id || sj.companyId || 'SAF');
        if (activeCompanyId !== 'all' && compId !== activeCompanyId) return;
        const entryNo = String(sj.entry_number || sj.entryNumber || sj.ref_no || sj.id || '').trim();
        const refNo = String(sj.ref_no || sj.entry_number || sj.entryNumber || sj.id || '').trim();
        if (!entryNo || seenRefs.has(entryNo) || (refNo && seenRefs.has(refNo))) return;

        const normDate = String(sj.entry_date || sj.entryDate || sj.date || '').slice(0, 10);
        const normDebit = Number(sj.total_debit ?? sj.totalDebit ?? sj.amount ?? 0) || 0;
        const normCredit = Number(sj.total_credit ?? sj.totalCredit ?? normDebit) || 0;
        const rawLines = Array.isArray(sj.lines) ? sj.lines : [];
        const normStatus =
          sj.status === 'POSTED' || sj.status === 'مرحل'
            ? 'معتمد'
            : sj.status === 'DRAFT'
            ? 'مسودة'
            : sj.status || 'معتمد';

        seenRefs.add(entryNo);
        if (refNo) seenRefs.add(refNo);
        dedupMap.set(entryNo, {
          id: String(sj.id || entryNo),
          company_id: compId === 'all' ? 'SAF' : compId,
          entry_number: entryNo,
          ref_no: refNo || entryNo,
          entry_date: normDate,
          date: normDate,
          branch: String(sj.branch || sj.branch_name || sj.branchName || 'الفرع الرئيسي'),
          branch_name: String(sj.branch_name || sj.branch || sj.branchName || 'الفرع الرئيسي'),
          description: String(sj.description || ''),
          total_debit: normDebit,
          total_credit: normCredit,
          status: normStatus,
          _autoJournalPosted: true,
          lines: rawLines.map((l: any) => ({
            accountCode: String(l.accountCode || l.account_code || ''),
            accountName: String(l.accountName || l.account_name || ''),
            debit: Number(l.debit) || 0,
            credit: Number(l.credit) || 0,
            description: String(l.description || l.memo || ''),
            memo: String(l.memo || l.description || ''),
            costCenter: String(l.costCenter || l.costCenterCode || l.cost_center || ''),
            costCenterCode: String(l.costCenterCode || l.costCenter || l.cost_center || ''),
          })),
          created_at: String(sj.created_at || sj.createdAt || new Date().toISOString()),
        });
      });

      const mergedJournals = Array.from(dedupMap.values()).toSorted((a, b) =>
        String(b.date || '').localeCompare(String(a.date || ''))
      );
      setJournals(mergedJournals);

      const [storedVouchers, legacyVouchers, storedCostCenters] = await Promise.all([
        realErpDataStore.getRecords<any>('finance_vouchers', [], activeCompanyId),
        realErpDataStore.getRecords<any>('vouchers', [], activeCompanyId),
        realErpDataStore.getRecords<any>('cost_centers', [], activeCompanyId),
      ]);

      const vouDedup = new Map<string, VoucherRecord>();
      scopeRecordsForCompany(
        [...(legacyVouchers || []), ...(storedVouchers || []), ...DEFAULT_MOCK_VOUCHERS],
        activeCompanyId
      ).forEach((v: any) => {
        const compId = String(v.company_id || v.companyId || 'SAF');
        if (activeCompanyId !== 'all' && compId !== activeCompanyId) return;
        const vNo = String(v.voucher_no || v.voucher_number || v.id || '').trim();
        if (!vNo) return;
        const rawType = String(v.type || v.voucher_type || '');
        const isReceipt = rawType.includes('قبض') || rawType.toUpperCase().includes('RECEIPT');
        const payeeVal = String(v.payee || v.beneficiary || v.payee_payer || '');
        const treasuryVal = String(v.treasury || v.payment_method || 'بنك الراجحي الرئيسي');
        const ccVal = String(v.cost_center || v.branch || 'الفرع الرئيسي');
        const notesVal = String(v.notes || v.description || '');
        vouDedup.set(vNo, {
          id: String(v.id || vNo),
          company_id: compId === 'all' ? 'SAF' : compId,
          voucher_no: vNo,
          voucher_number: vNo,
          date: String(v.date || '').slice(0, 10),
          type: isReceipt ? 'قبض' : 'صرف',
          account_code: String(v.account_code || (isReceipt ? '110401' : '210101')),
          amount: Number(v.amount) || 0,
          payee: payeeVal,
          beneficiary: payeeVal,
          treasury: treasuryVal,
          payment_method: treasuryVal,
          cost_center: ccVal,
          branch: ccVal,
          notes: notesVal,
          description: notesVal,
          status: String(v.status || 'معتمد'),
          _autoJournalPosted: true,
          created_at: String(v.created_at || new Date().toISOString()),
        });
      });
      setVouchers(Array.from(vouDedup.values()));
      setLiveCostCenters(scopeRecordsForCompany(storedCostCenters || [], activeCompanyId));
    } catch (e) {
      console.warn('Could not fetch real journals/vouchers:', e);
    }
  };

  useEffect(() => {
    void loadData();
    const handleDataUpdated = () => {
      void loadData();
    };
    window.addEventListener('erp-data-updated', handleDataUpdated);
    window.addEventListener('alsulaim_erp_journals_updated', handleDataUpdated);
    window.addEventListener('erp_journals_updated', handleDataUpdated);
    window.addEventListener('alsulaim_erp_accounting_synced', handleDataUpdated);
    window.addEventListener('alsulaim_erp_storage_hydrated', handleDataUpdated);
    return () => {
      window.removeEventListener('erp-data-updated', handleDataUpdated);
      window.removeEventListener('alsulaim_erp_journals_updated', handleDataUpdated);
      window.removeEventListener('erp_journals_updated', handleDataUpdated);
      window.removeEventListener('alsulaim_erp_accounting_synced', handleDataUpdated);
      window.removeEventListener('alsulaim_erp_storage_hydrated', handleDataUpdated);
    };
  }, [activeCompanyId]);

  useEffect(() => {
    setActiveTab(mapStoreTabToSmaccTab(storeActiveTab));
    if (
      storeActiveTab === 'receipt-vouchers' ||
      storeActiveTab === 'smacc-cash' ||
      storeActiveTab === 'finance-smacc-cash'
    ) {
      setVoucherType('قبض');
    } else if (storeActiveTab === 'payment-vouchers') {
      setVoucherType('صرف');
    } else if (storeActiveTab === 'smacc-ar' || storeActiveTab === 'finance-smacc-ar') {
      setSelectedLedgerAccount('110401');
    } else if (storeActiveTab === 'smacc-ap' || storeActiveTab === 'finance-smacc-ap') {
      setSelectedLedgerAccount('210101');
    }
  }, [storeActiveTab]);

  // Convert raw accounts list to Unified COA Tree Hierarchy
  const accountTree: SmaccAccountNode[] = useMemo(() => {
    const list = rawAccounts.length > 0 ? rawAccounts : [];
    const map = new Map<string, SmaccAccountNode>();

    list.forEach(a => {
      map.set(a.code, {
        code: a.code,
        name: a.nameAr,
        nameEn: a.nameEn,
        type: a.category,
        nature: a.nature,
        balance: a.balance || 0,
        level: a.level || 1,
        parentCode: a.parentCode,
        ifrsCode: a.ifrsCode,
        ifrsSubCode: a.ifrsSubCode,
        ifrsItemName: a.ifrsItemName,
        ifrsSubItemName: a.ifrsSubItemName,
        ifrsSection: a.ifrsSection,
        ifrsRef: a.ifrsRef,
        cashFlowType: a.cashFlowType,
        children: []
      });
    });

    const roots: SmaccAccountNode[] = [];
    map.forEach(node => {
      if (node.parentCode && map.has(node.parentCode)) {
        map.get(node.parentCode)!.children!.push(node);
      } else {
        roots.push(node);
      }
    });

    // Roll up balances recursively (respecting contra-account nature sign)
    const rollup = (node: SmaccAccountNode): number => {
      if (!node.children || node.children.length === 0) return node.balance;
      const childrenSum = node.children.reduce(
        (sum, c) => sum + rollup(c) * (c.nature === node.nature ? 1 : -1),
        0
      );
      node.balance = node.balance !== 0 ? node.balance : childrenSum;
      return node.balance;
    };
    roots.forEach(r => rollup(r));

    return roots;
  }, [rawAccounts]);

  // Toggle tree expand/collapse
  const toggleNode = (code: string) => {
    setExpandedNodes(prev => ({ ...prev, [code]: !prev[code] }));
  };

  // New Account Form State
  const [newAccount, setNewAccount] = useState<{
    code: string;
    name: string;
    nameEn: string;
    type: 'أصول' | 'خصوم' | 'حقوق ملكية' | 'إيرادات' | 'مصروفات';
    nature: 'مدين' | 'دائن';
    parentCode: string;
    ifrsSubCode: string;
    openingBalance: string;
  }>({
    code: '',
    name: '',
    nameEn: '',
    type: 'أصول',
    nature: 'مدين',
    parentCode: '11',
    ifrsSubCode: 'A-10-08',
    openingBalance: '0',
  });

  // New Voucher Form State
  const [newVoucher, setNewVoucher] = useState({
    voucherNo: `VOU-2026-${String(Math.floor(Math.random() * 900) + 100)}`,
    date: new Date().toISOString().slice(0, 10),
    accountCode: '110401',
    amount: '',
    payeeName: '',
    treasury: 'بنك الراجحي الرئيسي',
    costCenter: 'فرع الرياض الرئيسي',
    notes: '',
  });

  // New Journal Entry Form State
  const [journalHeader, setJournalHeader] = useState({
    refNo: `JV-2026-${String(Math.floor(Math.random() * 900) + 100)}`,
    date: new Date().toISOString().slice(0, 10),
    branch: 'الفرع الرئيسي - الرياض',
    description: '',
  });

  const [journalLines, setJournalLines] = useState<Array<{
    accountCode: string;
    accountName: string;
    debit: string;
    credit: string;
    memo: string;
    costCenter: string;
  }>>([
    { accountCode: '110201', accountName: 'مصرف الراجحي - الحساب التشغيلي الرئيسي', debit: '10000', credit: '0', memo: 'إيداع تحصيل', costCenter: 'CC-OPS-01' },
    { accountCode: '410101', accountName: 'إيرادات استقدام العمالة المنزلية - عقود مساند للأفراد', debit: '0', credit: '10000', memo: 'إثبات إيراد عقد', costCenter: 'CC-OPS-01' },
  ]);

  const totalDebit = journalLines.reduce((acc, line) => acc + (parseFloat(line.debit) || 0), 0);
  const totalCredit = journalLines.reduce((acc, line) => acc + (parseFloat(line.credit) || 0), 0);
  const isJournalBalanced = Math.abs(totalDebit - totalCredit) < 0.01 && totalDebit > 0;

  const handleAddJournalLine = () => {
    setJournalLines(prev => [
      ...prev,
      { accountCode: '110101', accountName: 'الصندوق الرئيسي - الخزينة المركزية بالرياض', debit: '0', credit: '0', memo: '', costCenter: 'CC-OPS-01' }
    ]);
  };

  const handleRemoveJournalLine = (index: number) => {
    if (journalLines.length > 2) {
      setJournalLines(prev => prev.filter((_, i) => i !== index));
    }
  };

  // Save Account Handler
  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAccount.code || !newAccount.name) {
      addNotification({
        title: 'تنبيه إدخال',
        message: 'يرجى كتابة رمز واسم الحساب بدقة.',
        type: 'warning',
      });
      return;
    }

    const parentLevel = newAccount.parentCode ? (rawAccounts.find(a => a.code === newAccount.parentCode)?.level || 1) : 1;
    const computedLevel = Math.min(5, Math.max(1, newAccount.parentCode ? parentLevel + 1 : 1)) as 1 | 2 | 3 | 4 | 5;

    const created = chartOfAccountsService.addAccount(activeCompanyId, {
      code: newAccount.code,
      nameAr: newAccount.name,
      nameEn: newAccount.nameEn || newAccount.name,
      category: newAccount.type,
      nature: newAccount.nature,
      statementType: (newAccount.type === 'أصول' || newAccount.type === 'خصوم' || newAccount.type === 'حقوق ملكية')
        ? 'قائمة المركز المالي (ميزانية)'
        : 'قائمة الدخل (أرباح وخسائر)',
      level: computedLevel,
      parentCode: newAccount.parentCode || undefined,
      openingBalance: parseFloat(newAccount.openingBalance) || 0,
      currency: 'SAR',
      isActive: true,
      isHeader: false,
      ifrsSubCode: newAccount.ifrsSubCode,
    });

    if (created) {
      setRawAccounts(chartOfAccountsService.getAccountsByCompany(activeCompanyId));
      setIsAccountModalOpen(false);
      addNotification({
        title: 'إضافة حساب جديد',
        message: `تمت إضافة الحساب (${newAccount.name} - #${newAccount.code}) بالتصنيف المعتمد (${created.ifrsSubCode}) في شجرة الحسابات بنجاح.`,
        type: 'success',
      });
      setNewAccount({
        code: '',
        name: '',
        nameEn: '',
        type: 'أصول',
        nature: 'مدين',
        parentCode: '11',
        ifrsSubCode: 'A-10-08',
        openingBalance: '0',
      });
    } else {
      addNotification({
        title: 'خطأ في الإضافة',
        message: 'رمز الحساب مستخدم بالفعل في شجرة الحسابات.',
        type: 'error',
      });
    }
  };

  // Inline Update Account Handler
  const handleInlineUpdateSmaccAccount = (code: string, patch: Partial<AccountItem>) => {
    chartOfAccountsService.updateAccount(activeCompanyId, code, patch);
    setRawAccounts(chartOfAccountsService.getAccountsByCompany(activeCompanyId));
  };

  // Delete Account Handler
  const handleDeleteAccount = (code: string, name: string) => {
    if (window.confirm(`هل أنت متأكد من حذف الحساب (${name} - #${code})؟`)) {
      const success = chartOfAccountsService.deleteAccount(activeCompanyId, code);
      if (success) {
        setRawAccounts(chartOfAccountsService.getAccountsByCompany(activeCompanyId));
        addNotification({
          title: 'حذف الحساب',
          message: `تم حذف الحساب (#${code}) بنجاح.`,
          type: 'info'
        });
      } else {
        addNotification({
          title: 'تعذر الحذف',
          message: 'لا يمكن حذف حساب رئيسي يحتوي على حسابات فرعية أو حركات مالية.',
          type: 'error'
        });
      }
    }
  };

  // Save Journal Entry Handler
  const handleSaveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    const hasSimultaneousDebitCredit = journalLines.some(
      (l) => (parseFloat(l.debit) || 0) > 0 && (parseFloat(l.credit) || 0) > 0
    );
    if (hasSimultaneousDebitCredit) {
      addNotification({
        title: 'خطأ في أسطر القيد',
        message: 'لا يمكن إدخال مبلغ مدين ومبلغ دائن في نفس السطر المحاسبي في آن واحد.',
        type: 'error',
      });
      return;
    }

    const hasHeaderAccount = journalLines.some((l) => {
      const acc = rawAccounts.find((a) => a.code === l.accountCode);
      return Boolean(acc?.isHeader);
    });
    if (hasHeaderAccount) {
      addNotification({
        title: 'حساب تجميعي غير مسموح',
        message: 'يجب الترحيل إلى الحسابات الفرعية التشغيلية (المستوى الرابع) فقط وليس الحسابات الرئيسية.',
        type: 'error',
      });
      return;
    }

    if (!isJournalBalanced) {
      addNotification({
        title: 'خطأ في توازن القيد',
        message: `يجب أن يتساوى إجمالي المدين (${totalDebit} ⃁) مع إجمالي الدائن (${totalCredit} ⃁) لاعتماد القيد.`,
        type: 'error',
      });
      return;
    }

    const writeCompanyId = activeCompanyId === 'all' ? 'SAF' : activeCompanyId;
    const activeLines = journalLines.filter(
      (l) => (parseFloat(l.debit) || 0) > 0 || (parseFloat(l.credit) || 0) > 0
    );

    const jeRes = journalEngine.createJournalEntry(writeCompanyId, {
      entryDate: journalHeader.date,
      entryType: 'MANUAL',
      sourceModule: 'SMACC_GENERAL_LEDGER',
      sourceReference: journalHeader.refNo,
      description: journalHeader.description || `قيد يومية مزدوج رقم ${journalHeader.refNo}`,
      branchName: journalHeader.branch,
      createdBy: 'المحاسب العام - النظام المالي والمحاسبي الموحد',
      lines: activeLines.map((l) => ({
        accountCode: l.accountCode,
        accountName: l.accountName,
        debit: parseFloat(l.debit) || 0,
        credit: parseFloat(l.credit) || 0,
        description: l.memo,
        costCenterCode: l.costCenter,
      })),
      autoPost: true,
    });

    if (jeRes.error || !jeRes.entry) {
      addNotification({
        title: 'رفض ترحيل القيد المحاسبي',
        message: jeRes.error || 'تعذر ترحيل القيد المحاسبي للفترة المحددة.',
        type: 'error',
      });
      return;
    }

    const canonicalNo = jeRes.entry.entryNumber;
    const newJv: SmaccJournalRecord = {
      id: jeRes.entry.id,
      company_id: writeCompanyId,
      entry_number: canonicalNo,
      ref_no: canonicalNo,
      entry_date: jeRes.entry.entryDate,
      date: jeRes.entry.entryDate,
      branch: journalHeader.branch,
      branch_name: journalHeader.branch,
      description: jeRes.entry.description,
      total_debit: jeRes.entry.totalDebit,
      total_credit: jeRes.entry.totalCredit,
      status: 'معتمد',
      _autoJournalPosted: true,
      lines: jeRes.entry.lines.map((l) => ({
        accountCode: l.accountCode,
        accountName: l.accountName,
        debit: l.debit,
        credit: l.credit,
        description: l.description || '',
        memo: l.description || '',
        costCenter: l.costCenterCode || '',
        costCenterCode: l.costCenterCode || '',
      })),
      created_at: jeRes.entry.createdAt,
    };

    await realErpDataStore.addRecord('company_journal_entries', newJv);
    await loadData();

    setIsJournalModalOpen(false);
    addNotification({
      title: 'ترحيل قيد اليومية',
      message: `تم ترحيل قيد اليومية (${newJv.ref_no}) بإجمالي متوازن ${totalDebit.toLocaleString()} ⃁ بنجاح.`,
      type: 'success',
    });

    setJournalHeader({
      refNo: `JV-2026-${String(Math.floor(Math.random() * 900) + 100)}`,
      date: new Date().toISOString().slice(0, 10),
      branch: 'الفرع الرئيسي - الرياض',
      description: '',
    });
  };

  // Save Voucher Handler
  const handleSaveVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(newVoucher.amount) || 0;
    if (amountNum <= 0) {
      addNotification({ title: 'خطأ في المبلغ', message: 'يرجى إدخال مبلغ صحيح للسند.', type: 'warning' });
      return;
    }

    const writeCompanyId = activeCompanyId === 'all' ? 'SAF' : activeCompanyId;
    const isCash = newVoucher.treasury.includes('نقد') || newVoucher.treasury.includes('صندوق');
    const voucherDesc = `سند ${voucherType} رقم ${newVoucher.voucherNo} - ${newVoucher.payeeName}${
      newVoucher.notes ? ` (${newVoucher.notes})` : ''
    }`;

    const voucherPostRes = journalEngine.autoPostOperationalTransaction({
      companyId: writeCompanyId,
      transactionType: voucherType === 'قبض' ? 'RECEIPT_VOUCHER' : 'PAYMENT_VOUCHER',
      referenceNumber: newVoucher.voucherNo,
      partyName: newVoucher.payeeName,
      description: voucherDesc,
      amount: amountNum,
      paymentChannel: isCash ? 'CASH' : 'BANK',
      costCenterCode: newVoucher.costCenter,
      branchName: newVoucher.costCenter,
      entryDate: newVoucher.date,
      createdBy: 'أمين الخزينة - النظام المالي والمحاسبي الموحد',
    });

    if (voucherPostRes.error || !voucherPostRes.entry) {
      addNotification({
        title: 'رفض ترحيل السند',
        message: voucherPostRes.error || 'تعذر ترحيل السند في الفترة المحاسبية المحددة.',
        type: 'error',
      });
      return;
    }

    const counterpartyLeaf = voucherType === 'قبض' ? '110401' : '210101';
    const newVou: VoucherRecord = {
      id: `vou-${Date.now()}`,
      company_id: writeCompanyId,
      voucher_no: newVoucher.voucherNo,
      voucher_number: newVoucher.voucherNo,
      date: newVoucher.date,
      type: voucherType,
      account_code: counterpartyLeaf,
      amount: amountNum,
      payee: newVoucher.payeeName,
      beneficiary: newVoucher.payeeName,
      treasury: newVoucher.treasury,
      payment_method: newVoucher.treasury,
      cost_center: newVoucher.costCenter,
      branch: newVoucher.costCenter,
      notes: newVoucher.notes || voucherDesc,
      description: newVoucher.notes || voucherDesc,
      status: 'معتمد',
      _autoJournalPosted: true,
      created_at: new Date().toISOString(),
    };

    const postedEntry = voucherPostRes.entry;
    const canonicalJv: SmaccJournalRecord = {
      id: postedEntry.id,
      company_id: writeCompanyId,
      entry_number: postedEntry.entryNumber,
      ref_no: postedEntry.entryNumber,
      entry_date: postedEntry.entryDate,
      date: postedEntry.entryDate,
      branch: newVou.cost_center,
      branch_name: newVou.cost_center,
      description: postedEntry.description,
      total_debit: postedEntry.totalDebit,
      total_credit: postedEntry.totalCredit,
      status: 'معتمد',
      _autoJournalPosted: true,
      lines: postedEntry.lines.map((l) => ({
        accountCode: l.accountCode,
        accountName: l.accountName,
        debit: l.debit,
        credit: l.credit,
        description: l.description || newVou.notes,
        memo: l.description || newVou.notes,
        costCenter: l.costCenterCode || newVou.cost_center,
        costCenterCode: l.costCenterCode || newVou.cost_center,
      })),
      created_at: postedEntry.createdAt,
    };

    await realErpDataStore.addRecord('finance_vouchers', newVou);
    await realErpDataStore.addRecord('company_journal_entries', canonicalJv);
    await loadData();

    setIsVoucherModalOpen(false);
    addNotification({
      title: `اعتماد سند ${voucherType}`,
      message: `تم اعتماد سند ${voucherType} رقم (${newVou.voucher_no}) بقيمة ${amountNum.toLocaleString()} ⃁ وترحيل القيد المحاسبي (${postedEntry.entryNumber}) آلياً.`,
      type: 'success',
    });

    setNewVoucher({
      voucherNo: `VOU-2026-${String(Math.floor(Math.random() * 900) + 100)}`,
      date: new Date().toISOString().slice(0, 10),
      accountCode: '110401',
      amount: '',
      payeeName: '',
      treasury: 'بنك الراجحي الرئيسي',
      costCenter: 'فرع الرياض الرئيسي',
      notes: '',
    });
  };

  // General Ledger Dynamic Calculation (starting strictly from openingBalance, chronologically sorted, filtered by date range)
  const ledgerEntries = useMemo(() => {
    const selectedAcc = rawAccounts.find((a) => a.code === selectedLedgerAccount);
    const isDebitNature = (selectedAcc?.nature || 'مدين') === 'مدين';
    const baseOpeningBal = Number(selectedAcc?.openingBalance) || 0;

    const rawMovements: Array<{
      date: string;
      createdAt: string;
      refNo: string;
      desc: string;
      debit: number;
      credit: number;
    }> = [];

    journals
      .filter((jv) => jv.status !== 'ملغي' && jv.status !== 'مسودة')
      .forEach((jv) => {
        const jvDate = String(jv.date || jv.entry_date || '').slice(0, 10);
        jv.lines?.forEach((line) => {
          const lineMatches = selectedAcc?.isHeader
            ? String(line.accountCode || '').startsWith(selectedLedgerAccount)
            : line.accountCode === selectedLedgerAccount;
          if (lineMatches) {
            rawMovements.push({
              date: jvDate,
              createdAt: String(jv.created_at || ''),
              refNo: jv.ref_no || jv.entry_number || jv.id,
              desc: line.memo || line.description || jv.description,
              debit: Number(line.debit) || 0,
              credit: Number(line.credit) || 0,
            });
          }
        });
      });

    // Sort chronologically ascending
    rawMovements.sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      return a.createdAt.localeCompare(b.createdAt);
    });

    // Calculate brought-forward balance up to ledgerDateFrom
    let broughtForward = baseOpeningBal;
    const inRangeMovements: typeof rawMovements = [];
    for (const mv of rawMovements) {
      if (ledgerDateFrom && mv.date && mv.date < ledgerDateFrom) {
        broughtForward = isDebitNature
          ? broughtForward + mv.debit - mv.credit
          : broughtForward + mv.credit - mv.debit;
      } else if (ledgerDateTo && mv.date && mv.date > ledgerDateTo) {
        continue;
      } else {
        inRangeMovements.push(mv);
      }
    }

    const roundedBf = Math.round(broughtForward * 100) / 100;
    const matchedEntries: Array<{
      date: string;
      refNo: string;
      desc: string;
      debit: number;
      credit: number;
      cumulative: number;
    }> = [
      {
        date: ledgerDateFrom || '2026-01-01',
        refNo: 'OB-2026',
        desc: 'رصيد أول المدة الافتتاحي المرحل',
        debit: isDebitNature ? Math.max(0, roundedBf) : Math.max(0, -roundedBf),
        credit: !isDebitNature ? Math.max(0, roundedBf) : Math.max(0, -roundedBf),
        cumulative: roundedBf,
      },
    ];

    let running = roundedBf;
    for (const mv of inRangeMovements) {
      running = isDebitNature
        ? Math.round((running + mv.debit - mv.credit) * 100) / 100
        : Math.round((running + mv.credit - mv.debit) * 100) / 100;
      matchedEntries.push({
        date: mv.date,
        refNo: mv.refNo,
        desc: mv.desc,
        debit: mv.debit,
        credit: mv.credit,
        cumulative: running,
      });
    }

    return matchedEntries;
  }, [selectedLedgerAccount, rawAccounts, journals, ledgerDateFrom, ledgerDateTo]);

  // Financial Statements Dynamic Rollups (using leaf accounts only to prevent parent/child double counting)
  const leafAccountsOnly = rawAccounts.filter(a => !a.isHeader);
  const totalAssets = leafAccountsOnly
    .filter(a => a.category === 'أصول')
    .reduce((sum, a) => sum + (a.nature === 'مدين' ? (a.balance || 0) : -(a.balance || 0)), 0);
  const totalLiabilities = leafAccountsOnly
    .filter(a => a.category === 'خصوم')
    .reduce((sum, a) => sum + (a.nature === 'دائن' ? (a.balance || 0) : -(a.balance || 0)), 0);
  const totalEquity = leafAccountsOnly
    .filter(a => a.category === 'حقوق ملكية')
    .reduce((sum, a) => sum + (a.nature === 'دائن' ? (a.balance || 0) : -(a.balance || 0)), 0);
  const totalRevenues = leafAccountsOnly
    .filter(a => a.category === 'إيرادات')
    .reduce((sum, a) => sum + (a.nature === 'دائن' ? (a.balance || 0) : -(a.balance || 0)), 0);
  const totalExpenses = leafAccountsOnly
    .filter(a => a.category === 'مصروفات')
    .reduce((sum, a) => sum + (a.nature === 'مدين' ? (a.balance || 0) : -(a.balance || 0)), 0);
  const directCostOfRevenues = leafAccountsOnly
    .filter(a => a.ifrsCode === 'R-02')
    .reduce((sum, a) => sum + (a.nature === 'مدين' ? (a.balance || 0) : -(a.balance || 0)), 0);
  const netProfit = totalRevenues - totalExpenses;

  const trialBalanceExportRows = useMemo(
    () =>
      leafAccountsOnly.map((a) => {
        const openBal = Number(a.openingBalance) || 0;
        const openingDebit = a.nature === 'مدين' ? Math.max(0, openBal) : Math.max(0, -openBal);
        const openingCredit = a.nature === 'دائن' ? Math.max(0, openBal) : Math.max(0, -openBal);
        const periodDebit = Number(a.currentDebit) || 0;
        const periodCredit = Number(a.currentCredit) || 0;
        const bal = Number(a.balance) || 0;
        const closingDebit = a.nature === 'مدين' ? Math.max(0, bal) : Math.max(0, -bal);
        const closingCredit = a.nature === 'دائن' ? Math.max(0, bal) : Math.max(0, -bal);
        return {
          code: a.code,
          name: a.nameAr,
          type: `${a.category} (${a.ifrsCode || '-'})`,
          openingDebit,
          openingCredit,
          periodDebit,
          periodCredit,
          closingDebit,
          closingCredit,
        };
      }),
    [leafAccountsOnly]
  );

  const incomeStatementExportRows = useMemo(() => {
    const grossProfit = totalRevenues - directCostOfRevenues;
    const operatingAndOtherExpenses = totalExpenses - directCostOfRevenues;
    return [
      {
        code: 'R-01',
        category: 'الإيرادات التشغيلية (IFRS 15)',
        title: '1. إجمالي الإيرادات التشغيلية والعوائد المكتسبة (R-01 / R-05 / R-08)',
        amount: totalRevenues,
      },
      {
        code: 'R-02',
        category: 'تكلفة الإيرادات (IAS 1.99)',
        title: '2. (-) تكلفة الإيرادات والتشغيل المباشرة (R-02)',
        amount: -directCostOfRevenues,
      },
      {
        code: 'GP',
        category: 'مجمل الربح',
        title: '= مجمل الربح التشغيلي (Gross Profit)',
        amount: grossProfit,
      },
      {
        code: 'R-03..R-10',
        category: 'المصروفات التشغيلية والإدارية والزكاة',
        title: '3. (-) مصروفات البيع والتسويق والعمومية والإهلاك والتمويل والزكاة',
        amount: -operatingAndOtherExpenses,
      },
      {
        code: 'NET',
        category: 'صافي الربح (IAS 1 / IFRS 18)',
        title: '=== صافي أرباح الفترة والدخل الشامل ===',
        amount: netProfit,
      },
    ];
  }, [totalRevenues, directCostOfRevenues, totalExpenses, netProfit]);

  const balanceSheetExportRows = useMemo(() => {
    const contraAssetCodes = new Set(['110501', '120401', '120402']);
    const contraEquityCodes = new Set(['320201']);
    return [
      ...leafAccountsOnly
        .filter((a) => a.category === 'أصول')
        .map((a) => {
          const isContra = a.nature === 'دائن' || contraAssetCodes.has(a.code);
          const sign = isContra ? -1 : 1;
          return {
            code: a.ifrsCode || a.code,
            main_category: isContra ? 'مقابل أصول (يخصم)' : 'الأصول',
            item_name: a.nameAr,
            previous_year: (Number(a.openingBalance) || 0) * sign,
            current_value: (Number(a.balance) || 0) * sign,
          };
        }),
      {
        code: 'ASSETS',
        main_category: 'إجمالي الأصول',
        item_name: '=== إجمالي الأصول الصافية (Total Net Assets) ===',
        previous_year: leafAccountsOnly
          .filter((a) => a.category === 'أصول')
          .reduce(
            (s, a) =>
              s +
              (Number(a.openingBalance) || 0) *
                (a.nature === 'دائن' || contraAssetCodes.has(a.code) ? -1 : 1),
            0
          ),
        current_value: totalAssets,
      },
      ...leafAccountsOnly
        .filter((a) => a.category === 'خصوم' || a.category === 'حقوق ملكية')
        .map((a) => {
          const isContra = a.nature === 'مدين' || contraEquityCodes.has(a.code);
          const sign = isContra ? -1 : 1;
          return {
            code: a.ifrsCode || a.code,
            main_category: a.category,
            item_name: a.nameAr,
            previous_year: (Number(a.openingBalance) || 0) * sign,
            current_value: (Number(a.balance) || 0) * sign,
          };
        }),
      {
        code: 'E-03',
        main_category: 'حقوق ملكية',
        item_name: 'صافي أرباح الفترة الجارية المرحلة',
        previous_year: 0,
        current_value: netProfit,
      },
      {
        code: 'EQ+LIAB',
        main_category: 'إجمالي الخصوم والملكية',
        item_name: '=== إجمالي الخصوم وحقوق الملكية ===',
        previous_year: leafAccountsOnly
          .filter((a) => a.category === 'خصوم' || a.category === 'حقوق ملكية')
          .reduce(
            (s, a) =>
              s +
              (Number(a.openingBalance) || 0) *
                (a.nature === 'مدين' || contraEquityCodes.has(a.code) ? -1 : 1),
            0
          ),
        current_value: totalLiabilities + totalEquity + netProfit,
      },
    ];
  }, [leafAccountsOnly, totalAssets, totalLiabilities, totalEquity, netProfit]);

  const computedCostCenters = useMemo(() => {
    const fallbackSeeds = isKasTrade
      ? [
          { code: 'CC-KAS-SHW', name: 'المعرض التجاري الرئيسي — الرياض', manager_name: 'بلال اللبودي', budget: 0, actual_spent: 0 },
          { code: 'CC-KAS-IML', name: 'قطاع الأميال والعقود التجارية', manager_name: 'ماجد الصالح', budget: 0, actual_spent: 0 },
          { code: 'CC-KAS-ETM', name: 'إدارة المنافسات وتوريدات اعتماد', manager_name: 'فيصل الحسن', budget: 0, actual_spent: 0 },
        ]
      : [
          { code: 'CC-OPS-01', name: 'مركز عمليات الاستقدام والتفويج', manager_name: 'فهد العتيبي', budget: 0, actual_spent: 0 },
          { code: 'CC-RENT-02', name: 'مركز عقود التأجير والتشغيل المرن', manager_name: 'محمد مصطفى', budget: 0, actual_spent: 0 },
          { code: 'CC-SHELTER-03', name: 'مركز تشغيل وإيواء الكوادر بالرياض', manager_name: 'سهام الشاذلي', budget: 0, actual_spent: 0 },
        ];

    const baseList = liveCostCenters.length > 0 ? liveCostCenters : fallbackSeeds;
    const postedEngineJvs = journalEngine
      .getJournalsByCompany(activeCompanyId)
      .filter((j) => j.status === 'POSTED');

    return baseList.map((rawCc: any) => {
      const code = String(rawCc.code || rawCc.id || 'CC-01');
      const name = String(rawCc.name || rawCc.name_ar || 'مركز تكلفة');
      const budget = Number(rawCc.budget ?? rawCc.budget_limit ?? 0) || 0;
      const storedSpent = Number(rawCc.actual_spent ?? rawCc.total_expenses ?? 0) || 0;

      let glExpenseNet = 0;
      let selfPostedOnCc = 0;
      postedEngineJvs.forEach((j) => {
        const isCcDirect =
          j.sourceModule === 'COST_CENTER_EXPENSE' || j.sourceModule === 'HR_COST_CENTER_ALLOCATION';
        j.lines.forEach((l) => {
          const matchesCc =
            l.costCenterCode === code ||
            (!l.costCenterCode && j.costCenterCode === code) ||
            l.costCenterName === name;
          if (matchesCc && String(l.accountCode || '').startsWith('5')) {
            const netExp = (Number(l.debit) || 0) - (Number(l.credit) || 0);
            glExpenseNet += netExp;
            if (isCcDirect) selfPostedOnCc += netExp;
          }
        });
      });

      const unpostedBaseline = Math.max(0, storedSpent - Math.max(0, selfPostedOnCc));
      const actual_spent = Math.round((Math.max(0, glExpenseNet) + unpostedBaseline) * 100) / 100;

      return {
        code,
        name,
        manager_name: String(rawCc.manager_name || 'مشرف المركز'),
        budget,
        actual_spent,
      };
    });
  }, [liveCostCenters, activeCompanyId, isKasTrade, journals.length]);

  const handleExecuteFiscalYearClosing = async () => {
    const writeCompanyId = activeCompanyId === 'all' ? 'SAF' : activeCompanyId;
    const closingDate = `${closingFiscalYear}-12-31`;
    const closingPeriodYm = `${closingFiscalYear}-12`;
    const closingRef = `CLOSE-${writeCompanyId}-${closingFiscalYear}`;

    const existingJvs = journalEngine.getJournalsByCompany(writeCompanyId);
    const alreadyClosed = existingJvs.some(
      (j) =>
        j.status === 'POSTED' &&
        (j.entryType === 'CLOSING' || j.sourceReference === closingRef) &&
        String(j.entryDate || '').startsWith(closingFiscalYear)
    );
    if (alreadyClosed) {
      addNotification({
        title: 'تم إقفال السنة المالية مسبقاً',
        message: `تم تنفيذ وترحيل قيد إقفال السنة المالية (${closingFiscalYear}) لهذه الشركة مسبقاً ولا يُسمح بازدواجية الإقفال.`,
        type: 'warning',
      });
      return;
    }

    if (journalEngine.isPeriodLocked(writeCompanyId, closingDate)) {
      addNotification({
        title: 'الفترة المالية مقفلة',
        message: `الفترة المحاسبية (${closingPeriodYm}) مقفلة مالياً — لا يمكن ترحيل قيد إقفال جديد.`,
        type: 'error',
      });
      return;
    }

    const companyLeafAccounts = chartOfAccountsService
      .getAccountsByCompany(writeCompanyId)
      .filter((a) => !a.isHeader && (a.category === 'إيرادات' || a.category === 'مصروفات'));

    const tempClosingLines: Array<{
      accountCode: string;
      accountName: string;
      debit: number;
      credit: number;
      description: string;
    }> = [];

    let totalDebitHalalas = 0;
    let totalCreditHalalas = 0;

    for (const acc of companyLeafAccounts) {
      const bal = Math.round((Number(acc.balance) || 0) * 100) / 100;
      if (Math.abs(bal) < 0.01) continue;

      if (acc.nature === 'دائن') {
        if (bal > 0) {
          tempClosingLines.push({
            accountCode: acc.code,
            accountName: acc.nameAr,
            debit: bal,
            credit: 0,
            description: `إقفال رصيد حساب إيرادات نهاية السنة ${closingFiscalYear}`,
          });
          totalDebitHalalas += Math.round(bal * 100);
        } else {
          const absBal = Math.abs(bal);
          tempClosingLines.push({
            accountCode: acc.code,
            accountName: acc.nameAr,
            debit: 0,
            credit: absBal,
            description: `إقفال رصيد عكسي لحساب إيرادات نهاية السنة ${closingFiscalYear}`,
          });
          totalCreditHalalas += Math.round(absBal * 100);
        }
      } else {
        if (bal > 0) {
          tempClosingLines.push({
            accountCode: acc.code,
            accountName: acc.nameAr,
            debit: 0,
            credit: bal,
            description: `إقفال رصيد حساب مصروفات نهاية السنة ${closingFiscalYear}`,
          });
          totalCreditHalalas += Math.round(bal * 100);
        } else {
          const absBal = Math.abs(bal);
          tempClosingLines.push({
            accountCode: acc.code,
            accountName: acc.nameAr,
            debit: absBal,
            credit: 0,
            description: `إقفال رصيد عكسي لحساب مصروفات نهاية السنة ${closingFiscalYear}`,
          });
          totalDebitHalalas += Math.round(absBal * 100);
        }
      }
    }

    if (tempClosingLines.length === 0) {
      addNotification({
        title: 'لا توجد أرصدة مؤقتة للإقفال',
        message: 'جميع حسابات الإيرادات والمصروفات للفترة تساوي صفراً حالياً.',
        type: 'warning',
      });
      return;
    }

    const netDiffHalalas = totalDebitHalalas - totalCreditHalalas;
    if (netDiffHalalas > 0) {
      tempClosingLines.push({
        accountCode: '320101',
        accountName: 'الأرباح المبقاة المتراكمة وصافي فائض الدخل المرحل',
        debit: 0,
        credit: netDiffHalalas / 100,
        description: `ترحيل صافي ربح السنة المالية ${closingFiscalYear} إلى الأرباح المبقاة`,
      });
    } else if (netDiffHalalas < 0) {
      tempClosingLines.push({
        accountCode: '320101',
        accountName: 'الأرباح المبقاة المتراكمة وصافي فائض الدخل المرحل',
        debit: Math.abs(netDiffHalalas) / 100,
        credit: 0,
        description: `ترحيل صافي خسارة السنة المالية ${closingFiscalYear} إلى الأرباح المبقاة`,
      });
    }

    const closeRes = journalEngine.createJournalEntry(writeCompanyId, {
      entryDate: closingDate,
      entryType: 'CLOSING',
      sourceModule: 'FISCAL_YEAR_CLOSING',
      sourceReference: closingRef,
      description: `قيد إقفال السنة المالية ${closingFiscalYear} وترحيل صافي النتيجة إلى الأرباح المبقاة (320101)`,
      branchName: 'المركز المالي الرئيسي',
      createdBy: 'المدير المالي - الإقفال السنوي',
      lines: tempClosingLines,
      autoPost: true,
    });

    if (closeRes.error || !closeRes.entry) {
      addNotification({
        title: 'تعذر تنفيذ الإقفال السنوي',
        message: closeRes.error || 'حدث خطأ أثناء إنشاء قيد الإقفال السنوي.',
        type: 'error',
      });
      return;
    }

    await realErpDataStore.addRecord('company_journal_entries', {
      id: closeRes.entry.id,
      company_id: writeCompanyId,
      entry_number: closeRes.entry.entryNumber,
      ref_no: closeRes.entry.entryNumber,
      entry_date: closeRes.entry.entryDate,
      date: closeRes.entry.entryDate,
      branch: 'المركز المالي الرئيسي',
      branch_name: 'المركز المالي الرئيسي',
      description: closeRes.entry.description,
      total_debit: closeRes.entry.totalDebit,
      total_credit: closeRes.entry.totalCredit,
      status: 'معتمد',
      _autoJournalPosted: true,
      lines: closeRes.entry.lines.map((l) => ({
        accountCode: l.accountCode,
        accountName: l.accountName,
        debit: l.debit,
        credit: l.credit,
        description: l.description || '',
        memo: l.description || '',
      })),
      created_at: closeRes.entry.createdAt,
    });

    journalEngine.lockFiscalPeriod(writeCompanyId, closingPeriodYm);
    await loadData();

    addNotification({
      title: 'تم إقفال السنة المالية وقفل الفترة المحاسبية',
      message: `تم ترحيل قيد الإقفال السنوي (${closeRes.entry.entryNumber}) إلى حساب الأرباح المبقاة (320101) وقفل الفترة (${closingPeriodYm}) رسمياً.`,
      type: 'success',
    });
  };

  // Render Account Node Tree Item
  const renderAccountNode = (node: SmaccAccountNode, depth = 0) => {
    const isExpanded = expandedNodes[node.code] ?? (depth < 2);
    const hasChildren = node.children && node.children.length > 0;

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const match =
        node.code.toLowerCase().includes(q) ||
        node.name.toLowerCase().includes(q) ||
        (node.ifrsCode || '').toLowerCase().includes(q) ||
        (node.ifrsSubCode || '').toLowerCase().includes(q) ||
        (node.ifrsItemName || '').toLowerCase().includes(q) ||
        (node.ifrsSubItemName || '').toLowerCase().includes(q) ||
        (node.ifrsSection || '').toLowerCase().includes(q);
      if (
        !match &&
        !node.children?.some(
          c =>
            c.name.toLowerCase().includes(q) ||
            c.code.toLowerCase().includes(q) ||
            (c.ifrsCode || '').toLowerCase().includes(q) ||
            (c.ifrsSubCode || '').toLowerCase().includes(q)
        )
      ) {
        return null;
      }
    }

    return (
      <React.Fragment key={node.code}>
        <tr className={`hover:bg-[#f3f3f3] transition-colors ${depth === 0 ? 'bg-[#f3f3f3] font-bold' : depth === 1 ? 'bg-white font-semibold' : 'bg-white text-[#141414]'}`}>
          <td className="p-3 font-mono text-xs">
            <div className="flex items-center gap-1.5" style={{ paddingRight: `${depth * 20}px` }}>
              {hasChildren ? (
                <button
                  type="button"
                  aria-label={isExpanded ? `طي حساب ${node.name}` : `توسيع حساب ${node.name}`}
                  onClick={() => toggleNode(node.code)}
                  className="p-1 text-[#707070] hover:text-[#141414] rounded"
                >
                  {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              ) : (
                <span className="w-5" />
              )}
              <span className="font-bold text-[#141414]">{node.code}</span>
            </div>
          </td>
          <td className="p-3 min-w-[210px]">
            <input
              type="text"
              value={node.name}
              onChange={(e) => handleInlineUpdateSmaccAccount(node.code, { nameAr: e.target.value })}
              className={`w-full bg-transparent hover:bg-[#f3f3f3] focus:bg-white border border-transparent focus:border-[#141414] rounded-lg px-2 py-0.5 ${
                depth === 0 ? 'text-[#141414] font-bold text-sm' : depth === 1 ? 'text-[#141414] font-semibold text-xs' : 'text-[#141414] text-xs'
              }`}
            />
            {node.nameEn !== undefined && (
              <input
                type="text"
                value={node.nameEn || ''}
                onChange={(e) => handleInlineUpdateSmaccAccount(node.code, { nameEn: e.target.value })}
                placeholder="English Name..."
                className="w-full bg-transparent hover:bg-[#f3f3f3] focus:bg-white border border-transparent focus:border-[#e0e0e0] rounded px-2 py-0.5 text-[10px] text-[#707070] font-mono block mt-0.5"
              />
            )}
          </td>
          <td className="p-3">
            <select
              value={node.type}
              onChange={(e) => {
                const nextType = e.target.value as AccountItem['category'];
                const isContraAsset =
                  node.code.startsWith('1105') ||
                  node.code.startsWith('1204') ||
                  node.ifrsCode === 'A-02' ||
                  node.ifrsCode === 'A-08';
                const isContraEquity =
                  node.code.startsWith('3202') || node.ifrsCode === 'E-04';
                let nextNature: 'مدين' | 'دائن';
                if (nextType === node.type) {
                  nextNature = node.nature;
                } else if (nextType === 'أصول' && isContraAsset) {
                  nextNature = 'دائن';
                } else if (nextType === 'حقوق ملكية' && isContraEquity) {
                  nextNature = 'مدين';
                } else {
                  nextNature =
                    nextType === 'خصوم' || nextType === 'حقوق ملكية' || nextType === 'إيرادات'
                      ? 'دائن'
                      : 'مدين';
                }
                handleInlineUpdateSmaccAccount(node.code, {
                  category: nextType,
                  nature: nextNature,
                });
              }}
              className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-lg py-1 px-2 text-[10.5px] font-bold text-[#141414]"
            >
              <option value="أصول">أصول ({node.type === 'أصول' ? node.nature : 'مدين'})</option>
              <option value="خصوم">خصوم ({node.type === 'خصوم' ? node.nature : 'دائن'})</option>
              <option value="حقوق ملكية">حقوق ملكية ({node.type === 'حقوق ملكية' ? node.nature : 'دائن'})</option>
              <option value="إيرادات">إيرادات ({node.type === 'إيرادات' ? node.nature : 'دائن'})</option>
              <option value="مصروفات">مصروفات ({node.type === 'مصروفات' ? node.nature : 'مدين'})</option>
            </select>
          </td>
          <td className="p-3">
            <span className="font-mono font-bold text-[11px] bg-[#f3f3f3] text-[#141414] px-2 py-0.5 rounded">
              {node.ifrsCode} — {node.ifrsItemName}
            </span>
            <div className="text-[10px] text-[#707070] mt-0.5">{node.ifrsSection}</div>
          </td>
          <td className="p-3 min-w-[200px]">
            <select
              value={node.ifrsSubCode || node.ifrsCode || ''}
              onChange={(e) => handleInlineUpdateSmaccAccount(node.code, { ifrsSubCode: e.target.value })}
              className="w-full bg-[#f3f3f3] focus:bg-white border border-[#e0e0e0] focus:border-[#141414] rounded-lg py-1 px-1.5 font-mono text-[11px] font-semibold text-[#141414]"
            >
              {companyIfrsClassifications.map((ext) => (
                <option key={ext.code} value={ext.code}>
                  {ext.code} - {ext.nameAr}
                </option>
              ))}
            </select>
            <span className="text-[10px] font-mono text-[#707070] block mt-0.5">{node.ifrsRef} • {node.cashFlowType}</span>
          </td>
          <td className="p-3 font-mono font-bold text-xs text-left pl-4">
            <input
              type="number"
              value={Math.round(node.balance * 100) / 100}
              onChange={(e) =>
                handleInlineUpdateSmaccAccount(node.code, { balance: parseFloat(e.target.value) || 0 })
              }
              className="w-28 bg-[#f3f3f3] focus:bg-white border border-[#e0e0e0] focus:border-[#141414] rounded-lg py-1 px-2 font-mono font-bold text-xs text-[#141414] text-left"
            />
          </td>
          <td className="p-3 text-center">
            <div className="flex items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setNewAccount({
                    code: `${node.code}01`,
                    name: '',
                    nameEn: '',
                    type: node.type,
                    nature: node.nature,
                    parentCode: node.code,
                    ifrsSubCode: node.ifrsSubCode || node.ifrsCode || 'A-10-08',
                    openingBalance: '0',
                  });
                  setIsAccountModalOpen(true);
                }}
                className="button-outline-on-light"
                style={{ padding: '2px 8px', fontSize: '10px', minHeight: '24px' }}
                title="إضافة حساب فرعي"
              >
                + فرعي
              </button>
              {depth > 0 && (
                <button
                  type="button"
                  onClick={() => handleDeleteAccount(node.code, node.name)}
                  className="p-1 text-[#707070] hover:text-[#141414] rounded"
                  title="حذف الحساب"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </td>
        </tr>

        {hasChildren && isExpanded && node.children!.map(child => renderAccountNode(child, depth + 1))}
      </React.Fragment>
    );
  };

  return (
    <div className="space-y-6 text-right dir-rtl">
      {/* Top Gallery-White Header Banner */}
      <div
        className="bg-white rounded-3xl p-6 border border-[#e0e0e0]"
      >
        <div className="flex flex-row items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3.5">
            <BusinessIllustration
              type="smacc-finance"
              size="sm"
              showBackground={false}
              className="!w-16 !h-14 shrink-0"
            />
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="pill-tag-mint text-[11px]">FINANCIAL ERP V2</span>
                <span className="pill-tag-shade text-[11px]">
                  {activeCompany.name} ({activeCompanyId === 'all' ? 'GROUP' : activeCompanyId})
                </span>
              </div>
              <h1 className="text-xl md:text-2xl font-bold text-[#141414] m-0">
                المنظومة المالية والمحاسبية الموحدة — 6 أنظمة متكاملة
              </h1>
              <p className="text-xs text-[#707070] mt-1 font-sans">
                عزل محاسبي مستقل لكل شركة • دليل الحسابات الشجري الخماسي، قيود اليومية المزدوجة، سندات القبض والصرف، المبيعات و ZATCA، المشتريات، المخزون والأصول، ومراكز التكلفة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setShowBatchExtractor(true)}
              className="button-outline-on-light"
              style={{ padding: '6px 14px', fontSize: '11px', minHeight: '34px' }}
            >
              <UploadCloud className="w-4 h-4 ml-1 text-[#141414]" />
              <span>استيراد فواتير / مستندات / نظام محاسبي منفصل (100 صورة / PDF / Word / Excel)</span>
            </button>
            <button
              onClick={() => {
                loadData();
                addNotification({ title: 'تحديث البيانات', message: 'تمت مزامنة الحسابات والقيود والسندات بنجاح.', type: 'info' });
              }}
              className="button-outline-on-light"
              style={{ padding: '6px 14px', fontSize: '11px', minHeight: '34px' }}
            >
              <RefreshCw className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>مزامنة الحسابات</span>
            </button>
            <button
              onClick={() => setIsJournalModalOpen(true)}
              className="button-primary-pill"
              style={{ padding: '6px 16px', fontSize: '11px', minHeight: '34px' }}
            >
              <Plus className="w-3.5 h-3.5 ml-1 text-[#ffffff]" />
              <span>تسجيل قيد محاسبي</span>
            </button>
          </div>
        </div>

        {/* Tab Navigation Menu */}
        <div className="flex flex-wrap items-center bg-[#f3f3f3] p-1.5 rounded-full border border-[#e0e0e0] gap-1 text-xs mt-6 overflow-x-auto">
          {[
            { id: 'coa', label: '1. شجرة الحسابات (COA)' },
            { id: 'journals', label: '2. قيود اليومية المزدوجة' },
            { id: 'vouchers', label: '3. سندات القبض والصرف' },
            { id: 'ledger', label: '4. دفتر الأستاذ العام' },
            { id: 'trial-balance', label: '5. ميزان المراجعة' },
            { id: 'income-statement', label: '6. قائمة الدخل (P&L)' },
            { id: 'balance-sheet', label: '7. المركز المالي' },
            { id: 'cost-centers', label: '8. مراكز التكلفة' },
            { id: 'fiscal-closing', label: '9. الإقفال السنوي' },
            { id: 'ifrs-engine', label: '10. محرك القوائم والفحوصات IFRS (211 حساباً)' },
            { id: 'financial-ratios', label: '11. النسب المالية وخطة التحسين' },
          ].map(tab => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                style={{
                  padding: '6px 14px',
                  borderRadius: '9999px',
                  fontWeight: isActive ? 700 : 500,
                  background: isActive ? '#141414' : 'transparent',
                  color: isActive ? '#ffffff' : '#141414',
                  border: 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 6-Division Financial Architecture Quick Navigation Strip (Per-Company Isolated) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {[
          {
            code: 'FIN-01',
            title: '1. الأستاذ العام والحسابات',
            subtitle: 'شجرة الحسابات والقيود والقوائم',
            emoji: '',
            onClick: () => setActiveTab('coa'),
            active: ['coa', 'journals', 'ledger', 'trial-balance', 'income-statement', 'balance-sheet', 'fiscal-closing'].includes(activeTab),
          },
          {
            code: 'FIN-02',
            title: '2. النقدية والبنوك والسندات',
            subtitle: 'سندات القبض والصرف والخزائن',
            emoji: '',
            onClick: () => setActiveTab('vouchers'),
            active: activeTab === 'vouchers',
          },
          {
            code: 'FIN-03',
            title: '3. المبيعات والفوترة ZATCA',
            subtitle: 'فواتير العملاء والربط الضريبي',
            emoji: '',
            onClick: () => setGlobalActiveTab('zatca', 'الفاتورة الإلكترونية ZATCA المرحلة 2'),
            active: false,
          },
          {
            code: 'FIN-04',
            title: isKasTrade ? '4. المشتريات والموردون التجاريون' : '4. المشتريات والوكلاء',
            subtitle: 'مستحقات الموردين وأوامر الصرف',
            emoji: '',
            onClick: () => setGlobalActiveTab('financial-requests', 'المطالبات وأوامر الصرف المعتمدة'),
            active: false,
          },
          {
            code: 'FIN-05',
            title: '5. المخزون والأصول الثابتة',
            subtitle: 'سجل الأصول والمستودعات والباقات',
            emoji: '',
            onClick: () => setGlobalActiveTab('smacc-inventory', 'سجل الأصول الثابتة والمخزون والمستودعات'),
            active: false,
          },
          {
            code: 'FIN-06',
            title: '6. مراكز التكلفة والتقارير',
            subtitle: `تحليل مراكز تكلفة (${activeCompanyId === 'all' ? 'المجموعة' : activeCompanyId})`,
            emoji: '',
            onClick: () => setActiveTab('cost-centers'),
            active: activeTab === 'cost-centers',
          },
        ].map((div) => (
          <button
            key={div.code}
            type="button"
            onClick={div.onClick}
            className={`text-right p-3 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
              div.active
                ? 'bg-[#f3f3f3] border-[#e0e0e0] '
                : 'bg-white hover:bg-[#f3f3f3] border-[#e0e0e0]'
            }`}
          >
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-base">{div.emoji}</span>
              <span className="px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold bg-[#141414] text-[#ffffff]">
                {div.code}
              </span>
            </div>
            <div>
              <div className="text-xs font-bold text-[#141414] leading-snug">{div.title}</div>
              <div className="text-[10.5px] text-[#707070] mt-0.5 line-clamp-1">{div.subtitle}</div>
            </div>
          </button>
        ))}
      </div>

      {/* 1. CHART OF ACCOUNTS TAB */}
      {activeTab === 'coa' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 absolute right-3 top-2.5 text-[#707070]" />
              <input
                type="text"
                aria-label="البحث بالرمز أو اسم الحساب"
                placeholder="البحث بالرمز، الاسم، أو كود التصنيف (A-01, R-01)..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 pr-9 pl-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  const { accounts, addedCount } = chartOfAccountsService.syncAndCompleteMissingAccounts(activeCompanyId);
                  setRawAccounts(accounts);
                  const exp: Record<string, boolean> = {};
                  accounts.filter(a => a.isHeader && a.level <= 3).forEach(a => {
                    exp[a.code] = true;
                  });
                  setExpandedNodes(exp);
                  addNotification({
                    title: 'ترتيب واستكمال الشجرة القياسية',
                    message: addedCount > 0
                      ? `تم استكمال (${addedCount}) حساباً ومستوى قياسياً ناقصاً وترتيب الشجرة (4 مستويات) بنجاح.`
                      : `تمت مراجعة وترتيب الشجرة القياسية (${accounts.length} حساباً في 4 مستويات) وإعادة احتساب الأرصدة التجميعية.`,
                    type: 'success',
                  });
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <RefreshCw className="w-4 h-4 ml-1 text-[#141414]" />
                <span>ترتيب واستكمال الشجرة القياسية ({rawAccounts.length} حساب)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const exp: Record<string, boolean> = {};
                  rawAccounts.forEach(a => { exp[a.code] = true; });
                  setExpandedNodes(exp);
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 12px', fontSize: '12px', minHeight: '34px' }}
              >
                <span>توسيع الكل</span>
              </button>
              <button
                type="button"
                onClick={() => setExpandedNodes({ '1': true, '2': true, '3': true, '4': true, '5': true })}
                className="button-outline-on-light"
                style={{ padding: '6px 12px', fontSize: '12px', minHeight: '34px' }}
              >
                <span>طي للمستوى الرئيسي</span>
              </button>
              <button
                onClick={() => {
                  setNewAccount({
                    code: '',
                    name: '',
                    nameEn: '',
                    type: 'أصول',
                    nature: 'مدين',
                    parentCode: '11',
                    ifrsSubCode: 'A-10-08',
                    openingBalance: '0',
                  });
                  setIsAccountModalOpen(true);
                }}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Plus className="w-4 h-4 ml-1" />
                <span>إضافة حساب جديد</span>
              </button>
              <button
                onClick={() => {
                  exportData('chart_of_accounts', rawAccounts, 'excel', `دليل الحسابات - ${activeCompany.name}`);
                  addNotification({ title: 'تصدير الدليل', message: 'تم تصدير دليل الحسابات بنجاح إلى ملف Excel.', type: 'success' });
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileSpreadsheet className="w-4 h-4 ml-1 text-[#141414]" />
                <span>تصدير الدليل Excel</span>
              </button>
            </div>
          </div>

          {/* Tree View Table */}
          <div className="bg-white rounded-2xl border border-[#e0e0e0] overflow-hidden ">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3">رمز الحساب الهرمي</th>
                  <th className="p-3">اسم الحساب في الدليل</th>
                  <th className="p-3">التصنيف والطبيعة</th>
                  <th className="p-3">البند الرئيسي بالقوائم (34 رمزاً)</th>
                  <th className="p-3">التصنيف الفرعي الموسع (314 بنداً)</th>
                  <th className="p-3 text-left pl-4">الرصيد الدفتري الحالي</th>
                  <th className="p-3 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {accountTree.map(rootNode => renderAccountNode(rootNode, 0))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'coa' && (
        <div className="mt-6">
          <IfrsFinancialEngineWorkspace initialSection="coa-tree" />
        </div>
      )}

      {/* 2. JOURNALS TAB */}
      {activeTab === 'journals' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">سجل القيود المحاسبية والترحيل المزدوج (Journals)</h3>
              <p className="text-xs text-[#707070] m-0">كافة القيود اليومية المرحلة والمسودات مع التدقيق الآلي للتوازن</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsJournalModalOpen(true)}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Plus className="w-4 h-4 ml-1" />
                <span>إضافة قيد محاسبي جديد</span>
              </button>
              <button
                onClick={() => {
                  exportData('journals', journals, 'excel', `سجل القيود المحاسبية - ${activeCompany.name}`);
                  addNotification({ title: 'تصدير القيود', message: 'تم تصدير سجل القيود المحاسبية إلى Excel بنجاح.', type: 'success' });
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileSpreadsheet className="w-4 h-4 ml-1 text-[#141414]" />
                <span>تصدير القيود Excel</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#e0e0e0] overflow-hidden ">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3">رقم القيد</th>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">الفرع / المركز</th>
                  <th className="p-3">البيان والشرح المحاسبي</th>
                  <th className="p-3 font-mono">المدين</th>
                  <th className="p-3 font-mono">الدائن</th>
                  <th className="p-3">الحالة</th>
                  <th className="p-3 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {journals.map(j => (
                  <tr key={j.id} className="hover:bg-[#f3f3f3]">
                    <td className="p-3 font-mono font-bold text-[#141414]">{j.ref_no}</td>
                    <td className="p-3 font-mono text-[#707070]">{j.date}</td>
                    <td className="p-3 text-[#141414]">{j.branch}</td>
                    <td className="p-3 font-semibold text-[#141414] max-w-xs truncate">{j.description}</td>
                    <td className="p-3 font-mono font-bold text-[#141414]">{j.total_debit.toLocaleString()} ⃁</td>
                    <td className="p-3 font-mono font-bold text-[#141414]">{j.total_credit.toLocaleString()} ⃁</td>
                    <td className="p-3">
                      <span className="pill-tag-mint text-[10.5px]">{j.status}</span>
                    </td>
                    <td className="p-3 text-center">
                      <button
                        onClick={() => setSelectedJournalForPreview(j)}
                        className="button-outline-on-light"
                        style={{ padding: '3px 10px', fontSize: '11px', minHeight: '26px' }}
                      >
                        <Eye className="w-3.5 h-3.5 ml-1" />
                        <span>معاينة وطباعة</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. VOUCHERS TAB */}
      {activeTab === 'vouchers' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">سندات القبض وسندات الصرف الرسمية</h3>
              <p className="text-xs text-[#707070] m-0">توثيق المتحصلات والمصروفات مع الترحيل الآلي الفوري للقيود</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => {
                  setVoucherType('قبض');
                  setIsVoucherModalOpen(true);
                }}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px', background: '#141414', color: '#ffffff', borderColor: '#141414' }}
              >
                <ArrowDownLeft className="w-4 h-4 ml-1" />
                <span>+ سند قبض جديد</span>
              </button>
              <button
                onClick={() => {
                  setVoucherType('صرف');
                  setIsVoucherModalOpen(true);
                }}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', background: '#141414', color: '#ffffff', borderColor: '#141414' }}
              >
                <ArrowUpRight className="w-4 h-4 ml-1" />
                <span>+ سند صرف جديد</span>
              </button>
              <ExportDropdown
                sectionKey="vouchers"
                data={vouchers}
                customTitle={`سندات القبض والصرف - ${activeCompany.name}`}
                buttonLabel="تصدير السندات (10 صيغ)"
              />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#e0e0e0] overflow-hidden ">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3">رقم السند</th>
                  <th className="p-3">النوع</th>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">المستفيد / المستلم منه</th>
                  <th className="p-3">الخزينة / الحساب</th>
                  <th className="p-3 font-mono">المبلغ</th>
                  <th className="p-3">البيان والملاحظات</th>
                  <th className="p-3 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {vouchers.map(v => (
                  <tr key={v.id} className="hover:bg-[#f3f3f3]">
                    <td className="p-3 font-mono font-bold text-[#141414]">{v.voucher_no}</td>
                    <td className="p-3">
                      <span className={`pill-tag-${v.type === 'قبض' ? 'mint' : 'shade'} text-[10.5px]`}>
                        سند {v.type}
                      </span>
                    </td>
                    <td className="p-3 font-mono text-[#707070]">{v.date}</td>
                    <td className="p-3 font-semibold text-[#141414]">
                      <div className="flex items-center gap-2">
                        <CorporateAvatar
                          name={v.payee}
                          departmentId="finance"
                          size="xs"
                          status="verified"
                        />
                        <span>{v.payee}</span>
                      </div>
                    </td>
                    <td className="p-3 text-[#141414]">{v.treasury}</td>
                    <td className="p-3 font-mono font-bold text-[#141414]">{v.amount.toLocaleString()} ⃁</td>
                    <td className="p-3 text-[#707070] max-w-xs truncate">{v.notes}</td>
                    <td className="p-3 text-center">
                      <button
                        onClick={() => setSelectedVoucherForPreview(v)}
                        className="button-outline-on-light"
                        style={{ padding: '3px 10px', fontSize: '11px', minHeight: '26px' }}
                      >
                        <Printer className="w-3.5 h-3.5 ml-1" />
                        <span>طباعة السند</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. GENERAL LEDGER TAB */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-3 flex-wrap">
              <label className="text-xs font-bold text-[#141414]">اختر الحساب لكشف الأستاذ:</label>
              <select
                value={selectedLedgerAccount}
                onChange={e => setSelectedLedgerAccount(e.target.value)}
                className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] font-semibold focus:border-[#141414] focus:outline-none"
              >
                {leafAccountsOnly.map(a => (
                  <option key={a.code} value={a.code}>
                    {a.code} - {a.nameAr}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2 flex-wrap">
                <label className="text-xs font-bold text-[#707070]">من:</label>
                <input
                  type="date"
                  aria-label="من تاريخ"
                  value={ledgerDateFrom}
                  onChange={(e) => setLedgerDateFrom(e.target.value)}
                  className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1 px-3 text-xs font-mono text-[#141414] focus:border-[#141414] focus:outline-none"
                />
                <label className="text-xs font-bold text-[#707070]">إلى:</label>
                <input
                  type="date"
                  aria-label="إلى تاريخ"
                  value={ledgerDateTo}
                  onChange={(e) => setLedgerDateTo(e.target.value)}
                  className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1 px-3 text-xs font-mono text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  exportData(
                    'general-ledger',
                    ledgerEntries,
                    'excel',
                    `كشف حساب دفتر الأستاذ (${selectedLedgerAccount}) - ${activeCompany.name}`
                  );
                  addNotification({ title: 'تصدير كشف الحساب', message: 'تم تصدير كشف حساب دفتر الأستاذ العام بنجاح.', type: 'success' });
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileSpreadsheet className="w-4 h-4 ml-1 text-[#141414]" />
                <span>تصدير كشف الحساب Excel</span>
              </button>
              <button
                onClick={() => {
                  exportData('general-ledger', ledgerEntries, 'pdf', `كشف حساب دفتر الأستاذ (${selectedLedgerAccount}) - ${activeCompany.name}`);
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileText className="w-4 h-4 ml-1 text-[#141414]" />
                <span>تصدير PDF</span>
              </button>
              <button
                onClick={() => {
                  exportData('general-ledger', ledgerEntries, 'print', `كشف حساب دفتر الأستاذ (${selectedLedgerAccount}) - ${activeCompany.name}`);
                }}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Printer className="w-4 h-4 ml-1" />
                <span>طباعة الكشف</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#e0e0e0] overflow-hidden ">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">رقم القيد / المرجع</th>
                  <th className="p-3">البيان والشرح التفصيلي</th>
                  <th className="p-3 font-mono">مدين</th>
                  <th className="p-3 font-mono">دائن</th>
                  <th className="p-3 font-mono text-left pl-4">الرصيد التراكمي (Balance)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {ledgerEntries.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[#f3f3f3]">
                    <td className="p-3 font-mono text-[#707070]">{row.date}</td>
                    <td className="p-3 font-mono font-bold text-[#141414]">{row.refNo}</td>
                    <td className="p-3 font-medium text-[#141414]">{row.desc}</td>
                    <td className="p-3 font-mono font-bold text-[#141414]">{row.debit > 0 ? `${row.debit.toLocaleString()} ⃁` : '-'}</td>
                    <td className="p-3 font-mono font-bold text-[#141414]">{row.credit > 0 ? `${row.credit.toLocaleString()} ⃁` : '-'}</td>
                    <td className="p-3 font-mono font-bold text-[#141414] text-left pl-4">{row.cumulative.toLocaleString()} ⃁</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. TRIAL BALANCE TAB */}
      {activeTab === 'trial-balance' && (
        <div className="space-y-6">
          <div className="bg-white p-4 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">
                ميزان المراجعة بالمجاميع والأرصدة (الرصيد النهائي مدين ودائن مع إمكانية الإخفاء)
              </h3>
              <p className="text-xs text-[#707070] m-0">
                تحقق توازن الحسابات الإجمالية ومطابقة جانبي المدين والدائن للأرصدة الافتتاحية والحركات والرصيد النهائي
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowSmaccClosingCols((v) => !v)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                  showSmaccClosingCols
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                }`}
              >
                {showSmaccClosingCols ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>
                  {showSmaccClosingCols
                    ? 'إخفاء الرصيد النهائي (مدين / دائن)'
                    : 'إظهار الرصيد النهائي (مدين / دائن)'}
                </span>
              </button>
              <button
                onClick={() => {
                  exportData('trial-balance', trialBalanceExportRows, 'excel', `ميزان المراجعة - ${activeCompany.name}`);
                  addNotification({ title: 'تصدير ميزان المراجعة', message: 'تم التصدير بنجاح.', type: 'success' });
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileSpreadsheet className="w-4 h-4 ml-1 text-[#141414]" />
                <span>تصدير ميزان المراجعة Excel</span>
              </button>
              <ExportDropdown
                sectionKey="trial-balance"
                data={trialBalanceExportRows}
                customTitle={`ميزان المراجعة - ${activeCompany.name}`}
                buttonLabel="جميع صيغ التصدير"
                variant="outline-light"
              />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#e0e0e0] overflow-hidden ">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3">رمز الحساب</th>
                  <th className="p-3">اسم الحساب</th>
                  <th className="p-3">النوع والطبيعة</th>
                  <th className="p-3">التصنيف المعتمد (Excel IFRS 34 / 314)</th>
                  <th className="p-3">المعيار والتدفق</th>
                  {showSmaccClosingCols && (
                    <th className="p-3 font-mono font-bold bg-[#f3f3f3] text-[#141414] border-x border-[#e0e0e0]">الرصيد النهائي مدين</th>
                  )}
                  {showSmaccClosingCols && (
                    <th className="p-3 font-mono font-bold bg-[#f3f3f3] text-[#141414] border-x border-[#e0e0e0]">الرصيد النهائي دائن</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {leafAccountsOnly.map(a => (
                  <tr key={a.code} className="hover:bg-[#f3f3f3]">
                    <td className="p-3 font-mono font-bold text-[#141414]">{a.code}</td>
                    <td className="p-3 font-semibold text-[#141414]">{a.nameAr}</td>
                    <td className="p-3">
                      <span className="pill-tag-shade text-[10px]">
                        {a.category} ({a.nature})
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="font-mono font-bold text-[11px] text-[#141414]">
                        {a.ifrsSubCode} — {a.ifrsSubItemName}
                      </div>
                      <div className="text-[10px] text-[#707070] mt-0.5">
                        {a.ifrsCode} ({a.ifrsItemName}) • {a.ifrsSection}
                      </div>
                    </td>
                    <td className="p-3">
                      <span className="font-mono font-bold text-[11px] text-[#141414] block">{a.ifrsRef}</span>
                      <span className="text-[10px] text-[#707070]">{a.cashFlowType}</span>
                    </td>
                    {showSmaccClosingCols && (
                      <td className="p-3 font-mono font-bold text-[#141414] bg-[#ffffff]">
                        {a.nature === 'مدين' ? `${(a.balance || 0).toLocaleString()} ⃁` : '-'}
                      </td>
                    )}
                    {showSmaccClosingCols && (
                      <td className="p-3 font-mono font-bold text-[#141414] bg-[#ffffff]">
                        {a.nature === 'دائن' ? `${(a.balance || 0).toLocaleString()} ⃁` : '-'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#f3f3f3] text-[#141414] font-bold border-t-2 border-[#141414]">
                <tr>
                  <td colSpan={5} className="p-3">إجمالي الأرصدة النهائية للحسابات الفرعية (متزن)</td>
                  {showSmaccClosingCols && (
                    <td className="p-3 font-mono">
                      {leafAccountsOnly.filter(a => a.nature === 'مدين').reduce((s, a) => s + (a.balance || 0), 0).toLocaleString()} ⃁
                    </td>
                  )}
                  {showSmaccClosingCols && (
                    <td className="p-3 font-mono">
                      {leafAccountsOnly.filter(a => a.nature === 'دائن').reduce((s, a) => s + (a.balance || 0), 0).toLocaleString()} ⃁
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Complete 211-Account IFRS Smart Trial Balance */}
          <IfrsFinancialEngineWorkspace initialSection="trial-balance" />
        </div>
      )}

      {/* 6. INCOME STATEMENT TAB */}
      {activeTab === 'income-statement' && (
        <div className="space-y-6">
          <div className="bg-white p-4 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">
                قائمة الدخل الشاملة والأرباح والخسائر المكتملة (IAS 1 / IFRS 18 Income Statement)
              </h3>
              <p className="text-xs text-[#707070] m-0">
                كافة بنود الإيرادات، تكلفة الإيرادات، مجمل الربح، المصروفات التشغيلية، EBITDA، الإهلاك، الزكاة، وصافي الربح والدخل الشامل
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => {
                  exportData('income-statement', incomeStatementExportRows, 'excel', `قائمة الدخل الشاملة - ${activeCompany.name}`);
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileSpreadsheet className="w-4 h-4 ml-1 text-[#141414]" />
                <span>تصدير Excel</span>
              </button>
              <button
                onClick={() => {
                  exportData('income-statement', incomeStatementExportRows, 'pdf', `قائمة الدخل الشاملة - ${activeCompany.name}`);
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileText className="w-4 h-4 ml-1 text-[#141414]" />
                <span>تصدير PDF</span>
              </button>
              <button
                onClick={() => {
                  exportData('income-statement', incomeStatementExportRows, 'print', `قائمة الدخل الشاملة - ${activeCompany.name}`);
                }}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Printer className="w-4 h-4 ml-1" />
                <span>طباعة قائمة الدخل</span>
              </button>
            </div>
          </div>

          <div className="card-pricing p-6 bg-white rounded-2xl space-y-3 border border-[#e0e0e0] text-xs">
            <div className="flex justify-between items-center pb-2.5 border-b border-[#e0e0e0]">
              <span className="font-bold text-sm text-[#141414]">1. إجمالي الإيرادات التشغيلية والعوائد المكتسبة (R-01 / R-05 / R-08 | IFRS 15)</span>
              <span className="font-mono font-bold text-[#141414] text-sm">+{totalRevenues.toLocaleString()} ⃁</span>
            </div>
            <div className="flex justify-between items-center pb-2.5 border-b border-[#e0e0e0]">
              <span className="font-semibold text-[#141414]">2. (-) تكلفة الإيرادات والتشغيل المباشرة (R-02 | IAS 1.99)</span>
              <span className="font-mono font-bold text-[#141414]">
                ({directCostOfRevenues.toLocaleString()}) ⃁
              </span>
            </div>
            <div className="flex justify-between items-center p-3 bg-[#f3f3f3] rounded-xl font-bold text-[#141414]">
              <span>= مجمل الربح التشغيلي (Gross Profit)</span>
              <span className="font-mono">
                {(totalRevenues - directCostOfRevenues).toLocaleString()} ⃁
              </span>
            </div>
            <div className="flex justify-between items-center pb-2.5 border-b border-[#e0e0e0]">
              <span className="font-semibold text-[#141414]">3. (-) مصروفات البيع والتسويق والعمومية والإهلاك والتمويل والزكاة (R-03..R-10)</span>
              <span className="font-mono font-bold text-[#141414]">
                ({(totalExpenses - directCostOfRevenues).toLocaleString()}) ⃁
              </span>
            </div>
            <div className="flex justify-between items-center p-4 bg-[#f3f3f3] text-[#141414] border-2 border-[#141414] rounded-2xl">
              <span className="font-bold text-base">= صافي أرباح الفترة التشغيلية والدخل الشامل (Net Profit — IAS 1 / IFRS 18):</span>
              <span className="font-mono font-bold text-[#141414] text-lg">
                {netProfit.toLocaleString()} ⃁
              </span>
            </div>
          </div>

          {/* Complete Interactive Expandable IFRS Income Statement */}
          <IfrsFinancialEngineWorkspace initialSection="statements" initialStatementView="income-statement" />
        </div>
      )}

      {/* 7. BALANCE SHEET TAB */}
      {activeTab === 'balance-sheet' && (
        <div className="space-y-6">
          <div className="bg-white p-4 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">
                قائمة المركز المالي والميزانية العمومية القابلة للتوسع وإضافة حقول الأصول (IAS 1 Balance Sheet)
              </h3>
              <p className="text-xs text-[#707070] m-0">
                إجمالي الأصول والخصوم وحقوق الملكية مع إمكانية إضافة حقول جديدة للأصول وتعديل وتوسيع الأقسام
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => {
                  exportData('balance-sheet', balanceSheetExportRows, 'excel', `قائمة المركز المالي - ${activeCompany.name}`);
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileSpreadsheet className="w-4 h-4 ml-1 text-[#141414]" />
                <span>تصدير Excel</span>
              </button>
              <button
                onClick={() => {
                  exportData('balance-sheet', balanceSheetExportRows, 'pdf', `قائمة المركز المالي - ${activeCompany.name}`);
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 14px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileText className="w-4 h-4 ml-1 text-[#141414]" />
                <span>تصدير PDF</span>
              </button>
              <button
                onClick={() => {
                  exportData('balance-sheet', balanceSheetExportRows, 'print', `قائمة المركز المالي - ${activeCompany.name}`);
                }}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Printer className="w-4 h-4 ml-1" />
                <span>طباعة الميزانية العمومية</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card-pricing p-5 bg-white rounded-2xl border border-[#e0e0e0]">
              <h4 className="font-bold text-sm text-[#141414] pb-2 border-b border-[#e0e0e0]">جانب الأصول (Assets — IAS 1 / IAS 16)</h4>
              <div className="mt-4 space-y-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#707070]">الأصول المتداولة وغير المتداولة (البنوك، الخزائن، الأصول الثابتة)</span>
                  <span className="font-mono font-bold text-[#141414]">{totalAssets.toLocaleString()} ⃁</span>
                </div>
                <div className="pt-3 border-t border-[#e0e0e0] flex justify-between font-bold text-sm text-[#141414]">
                  <span>إجمالي الأصول:</span>
                  <span className="font-mono text-[#141414]">{totalAssets.toLocaleString()} ⃁</span>
                </div>
              </div>
            </div>

            <div className="card-pricing p-5 bg-white rounded-2xl border border-[#e0e0e0]">
              <h4 className="font-bold text-sm text-[#141414] pb-2 border-b border-[#e0e0e0]">جانب الخصوم وحقوق الملكية (Liabilities & Equity)</h4>
              <div className="mt-4 space-y-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#707070]">الالتزامات والخصوم المتداولة وغير المتداولة</span>
                  <span className="font-mono font-bold text-[#141414]">{totalLiabilities.toLocaleString()} ⃁</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#707070]">رأس المال وحقوق الملكية</span>
                  <span className="font-mono font-bold text-[#141414]">{totalEquity.toLocaleString()} ⃁</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#707070]">أرباح الفترة التشغيلية</span>
                  <span className="font-mono font-bold text-[#141414]">{netProfit.toLocaleString()} ⃁</span>
                </div>
                <div className="pt-3 border-t border-[#e0e0e0] flex justify-between font-bold text-sm text-[#141414]">
                  <span>إجمالي الخصوم وحقوق الملكية:</span>
                  <span className="font-mono text-[#141414]">{(totalLiabilities + totalEquity + netProfit).toLocaleString()} ⃁</span>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Expandable IFRS Balance Sheet with Custom Asset Fields */}
          <IfrsFinancialEngineWorkspace initialSection="statements" />
        </div>
      )}

      {/* 8. COST CENTERS TAB */}
      {activeTab === 'cost-centers' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">مراكز التكلفة التشغيلية والتحليل المالي</h3>
              <p className="text-xs text-[#707070] m-0">توزيع الإيرادات والمصروفات حسب الفروع ومراكز النشاط</p>
            </div>
            <div className="flex items-center gap-2">
              <ExportDropdown
                sectionKey="cost-centers"
                data={computedCostCenters}
                customTitle={`تقرير مراكز التكلفة التشغيلية - ${activeCompany.name}`}
                buttonLabel="تصدير مراكز التكلفة (12 صيغة)"
                variant="outline-light"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {computedCostCenters.map(cc => (
              <div key={cc.code} className="card-pricing p-5 bg-white rounded-2xl border border-[#e0e0e0]">
                <span className="pill-tag-shade text-[10.5px]">{cc.code}</span>
                <h4 className="font-bold text-sm text-[#141414] mt-2">{cc.name}</h4>
                <div className="mt-3 space-y-1.5 text-xs text-[#707070]">
                  <div className="flex justify-between">
                    <span>الميزانية المرصودة:</span>
                    <span className="font-mono font-bold text-[#141414]">{(Number(cc.budget) || 0).toLocaleString()} ⃁</span>
                  </div>
                  <div className="flex justify-between">
                    <span>المنصرف الفعلي:</span>
                    <span className="font-mono font-bold text-[#141414]">{(Number(cc.actual_spent) || 0).toLocaleString()} ⃁</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-[#e0e0e0] font-bold text-[#141414]">
                    <span>الوفر المتبقي:</span>
                    <span className="font-mono">{((Number(cc.budget) || 0) - (Number(cc.actual_spent) || 0)).toLocaleString()} ⃁</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 9. FISCAL CLOSING TAB */}
      {activeTab === 'fiscal-closing' && (
        <div className="card-pricing p-6 bg-white rounded-2xl border border-[#e0e0e0] space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#141414] text-white flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">إقفال السنة المالية وترحيل الأرباح والخسائر</h3>
              <p className="text-xs text-[#707070] m-0">إقفال الحسابات المؤقتة وترحيل صافي الربح إلى الأرباح المبقاة (حساب الأرباح المبقاة 320101)</p>
            </div>
          </div>

          <div className="p-4 bg-[#f3f3f3] rounded-2xl space-y-2 text-xs border border-[#e0e0e0]">
            <div className="flex justify-between">
              <span className="text-[#707070]">السنة المالية:</span>
              <span className="font-mono font-bold text-[#141414]">{closingFiscalYear}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#707070]">صافي الربح المعد للترحيل:</span>
              <span className="font-mono font-bold text-[#141414]">{netProfit.toLocaleString()} ⃁</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#707070]">حساب الإقفال المرحل إليه:</span>
              <span className="font-semibold text-[#141414]">320101 - الأرباح المبقاة المتراكمة (Retained Earnings)</span>
            </div>
          </div>

          <button
            onClick={() => {
              if (window.confirm('هل أنت متأكد من تنفيذ إجراء الإقفال المحاسبي للسنة؟ سيتم ترحيل قيد الإقفال وقفل التعديل على قيود الفترة.')) {
                void handleExecuteFiscalYearClosing();
              }
            }}
            className="button-primary-pill"
            style={{ padding: '8px 24px', fontSize: '12.5px', minHeight: '38px' }}
          >
            اعتماد الإقفال وترحيل الأرصدة الافتتاحية
          </button>
        </div>
      )}

      {/* 10. IFRS ENGINE & 34 AUDIT CHECKS TAB */}
      {activeTab === 'ifrs-engine' && (
        <IfrsFinancialEngineWorkspace initialSection="diagnostics" />
      )}

      {/* 11. FINANCIAL RATIOS & STRATEGIC PLAN TAB */}
      {activeTab === 'financial-ratios' && (
        <IfrsFinancialEngineWorkspace initialSection="ratios-plan" />
      )}

      {/* MODAL 1: Add New Account */}
      <SmaccFormModal
        isOpen={isAccountModalOpen}
        onClose={() => setIsAccountModalOpen(false)}
        title="إضافة حساب جديد في شجرة الحسابات"
        subtitle="حدد الرمز والاسم والحساب الأب وطبيعة الحساب"
        onSubmit={handleSaveAccount}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">رمز الحساب (Code)</label>
            <input
              type="text"
              required
              placeholder="مثال: 1105"
              value={newAccount.code}
              onChange={e => setNewAccount({ ...newAccount, code: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">اسم الحساب بالعربية</label>
            <input
              type="text"
              required
              placeholder="مثال: بنك الإنماء التشغيلي"
              value={newAccount.name}
              onChange={e => setNewAccount({ ...newAccount, name: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">التصنيف الرئيسي</label>
            <select
              value={newAccount.type}
              onChange={e => setNewAccount({ ...newAccount, type: e.target.value as any })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            >
              <option value="أصول">أصول (Assets)</option>
              <option value="خصوم">خصوم (Liabilities)</option>
              <option value="حقوق ملكية">حقوق ملكية (Equity)</option>
              <option value="إيرادات">إيرادات (Revenues)</option>
              <option value="مصروفات">مصروفات (Expenses)</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">طبيعة الحساب</label>
            <select
              value={newAccount.nature}
              onChange={e => setNewAccount({ ...newAccount, nature: e.target.value as any })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            >
              <option value="مدين">مدين (Debit)</option>
              <option value="دائن">دائن (Credit)</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">الحساب الأب (Parent)</label>
            <select
              value={newAccount.parentCode}
              onChange={e => setNewAccount({ ...newAccount, parentCode: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
            >
              {rawAccounts.map(a => (
                <option key={a.code} value={a.code}>
                  {a.code} - {a.nameAr}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">الرصيد الافتتاحي (⃁)</label>
            <input
              type="number"
              value={newAccount.openingBalance}
              onChange={e => setNewAccount({ ...newAccount, openingBalance: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label className="text-xs text-[#141414] block mb-1 font-semibold">
              التصنيف المعياري في القوائم المالية (34 بنداً رئيسياً و 314 بنداً موسعاً — Excel IFRS)
            </label>
            <select
              value={newAccount.ifrsSubCode}
              onChange={e => setNewAccount({ ...newAccount, ifrsSubCode: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
            >
              <optgroup label="البنود الرئيسية للقوائم (34 رمزاً A-01..R-10)">
                {IFRS_MAPPING_CODES.map(c => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.nameAr} ({c.sectionAr})
                  </option>
                ))}
              </optgroup>
              <optgroup label="دليل التصنيف الموسع التفصيلي (314 بنداً فرعياً)">
                {companyIfrsClassifications.filter(x => x.level === 3).map(x => (
                  <option key={x.code} value={x.code}>
                    {x.code} — {x.nameAr} [{x.ifrsRef}]
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
        </div>
      </SmaccFormModal>

      {/* MODAL 2: Add Journal Entry */}
      <SmaccFormModal
        isOpen={isJournalModalOpen}
        onClose={() => setIsJournalModalOpen(false)}
        title="تسجيل قيد محاسبي مزدوج جديد"
        subtitle="تحقق من توازن إجمالي المدين مع إجمالي الدائن"
        size="xl"
        onSubmit={handleSaveJournal}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-[#141414] block mb-1 font-semibold">رقم المرجع</label>
              <input
                type="text"
                value={journalHeader.refNo}
                onChange={e => setJournalHeader({ ...journalHeader, refNo: e.target.value })}
                className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414] font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-[#141414] block mb-1 font-semibold">التاريخ</label>
              <input
                type="date"
                value={journalHeader.date}
                onChange={e => setJournalHeader({ ...journalHeader, date: e.target.value })}
                className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414]"
              />
            </div>
            <div>
              <label className="text-xs text-[#141414] block mb-1 font-semibold">الفرع المسؤول</label>
              <input
                type="text"
                value={journalHeader.branch}
                onChange={e => setJournalHeader({ ...journalHeader, branch: e.target.value })}
                className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414]"
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">البيان والشرح المحاسبي للقيد *</label>
            <input
              type="text"
              required
              placeholder="شرح وتفاصيل العملية المحاسبية..."
              value={journalHeader.description}
              onChange={e => setJournalHeader({ ...journalHeader, description: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414]"
            />
          </div>

          <div className="border border-[#e0e0e0] rounded-2xl overflow-hidden">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#f3f3f3] font-bold border-b border-[#e0e0e0] text-[#141414]">
                <tr>
                  <th className="p-2">رمز الحساب</th>
                  <th className="p-2">اسم الحساب</th>
                  <th className="p-2">مدين</th>
                  <th className="p-2">دائن</th>
                  <th className="p-2">ملاحظات</th>
                  <th className="p-2 text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {journalLines.map((line, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        value={line.accountCode}
                        onChange={e => {
                          const val = e.target.value;
                          const acc = leafAccountsOnly.find(a => a.code === val);
                          setJournalLines(prev => prev.map((l, i) => i === idx ? { ...l, accountCode: val, accountName: acc ? acc.nameAr : l.accountName } : l));
                        }}
                        className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-lg p-1 text-xs font-mono text-[#141414]"
                      >
                        {leafAccountsOnly.map(a => (
                          <option key={a.code} value={a.code}>{a.code} - {a.nameAr}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 font-semibold text-[#141414]">{line.accountName}</td>
                    <td className="p-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.debit}
                        onChange={e => {
                          const val = e.target.value;
                          const num = parseFloat(val) || 0;
                          setJournalLines(prev =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, debit: val, credit: num > 0 ? '0' : l.credit } : l
                            )
                          );
                        }}
                        className="w-24 bg-[#f3f3f3] border border-[#e0e0e0] rounded-lg p-1 text-xs font-mono font-bold text-[#141414]"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.credit}
                        onChange={e => {
                          const val = e.target.value;
                          const num = parseFloat(val) || 0;
                          setJournalLines(prev =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, credit: val, debit: num > 0 ? '0' : l.debit } : l
                            )
                          );
                        }}
                        className="w-24 bg-[#f3f3f3] border border-[#e0e0e0] rounded-lg p-1 text-xs font-mono font-bold text-[#141414]"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        placeholder="ملاحظات..."
                        value={line.memo}
                        onChange={e => {
                          const val = e.target.value;
                          setJournalLines(prev => prev.map((l, i) => i === idx ? { ...l, memo: val } : l));
                        }}
                        className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-lg p-1 text-xs"
                      />
                    </td>
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveJournalLine(idx)}
                        className="text-[#707070] hover:text-[#141414]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="p-3 bg-[#f3f3f3] border-t border-[#e0e0e0] flex justify-between items-center">
              <button
                type="button"
                onClick={handleAddJournalLine}
                className="button-outline-on-light"
                style={{ padding: '4px 12px', fontSize: '11px', minHeight: '28px' }}
              >
                + إضافة سطر قيد جديد
              </button>
              <div className="flex items-center gap-4 text-xs font-bold">
                <span>إجمالي المدين: <strong className="text-[#141414] font-mono">{totalDebit.toFixed(2)} ⃁</strong></span>
                <span>إجمالي الدائن: <strong className="text-[#141414] font-mono">{totalCredit.toFixed(2)} ⃁</strong></span>
                <span className={`pill-tag-${isJournalBalanced ? 'mint' : 'shade'}`}>
                  {isJournalBalanced ? 'القيد متوازن' : 'غير متوازن'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </SmaccFormModal>

      {/* MODAL 3: Add Voucher */}
      <SmaccFormModal
        isOpen={isVoucherModalOpen}
        onClose={() => setIsVoucherModalOpen(false)}
        title={`تسجيل سند ${voucherType} رسمي`}
        subtitle="ربط الخزينة والجهة والترحيل الآلي للقيد"
        onSubmit={handleSaveVoucher}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">رقم السند</label>
            <input
              type="text"
              value={newVoucher.voucherNo}
              onChange={e => setNewVoucher({ ...newVoucher, voucherNo: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414] font-mono"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">التاريخ</label>
            <input
              type="date"
              value={newVoucher.date}
              onChange={e => setNewVoucher({ ...newVoucher, date: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414]"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">{voucherType === 'قبض' ? 'المستلم منه' : 'المستفيد'}</label>
            <input
              type="text"
              required
              placeholder="اسم العميل أو الجهة..."
              value={newVoucher.payeeName}
              onChange={e => setNewVoucher({ ...newVoucher, payeeName: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414]"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">الخزينة / الحساب البنكي</label>
            <select
              value={newVoucher.treasury}
              onChange={e => setNewVoucher({ ...newVoucher, treasury: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414]"
            >
              <option value="بنك الراجحي الرئيسي">بنك الراجحي الرئيسي</option>
              <option value={isKasTrade ? 'بنك الرياض - حساب التجارة والمنافسات' : 'بنك الرياض - حساب الاستقدام'}>
                {isKasTrade ? 'بنك الرياض - حساب التجارة والمنافسات' : 'بنك الرياض - حساب الاستقدام'}
              </option>
              <option value="الصندوق الرئيسي (نقدي)">الصندوق الرئيسي (نقدي)</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">المبلغ (⃁) *</label>
            <input
              type="number"
              required
              placeholder="0.00"
              value={newVoucher.amount}
              onChange={e => setNewVoucher({ ...newVoucher, amount: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414] font-mono font-bold"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">مركز التكلفة</label>
            <select
              value={newVoucher.costCenter}
              onChange={e => setNewVoucher({ ...newVoucher, costCenter: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414]"
            >
              <option value="فرع الرياض الرئيسي">فرع الرياض الرئيسي</option>
              <option value={isKasTrade ? 'المعرض التجاري الرئيسي' : 'فرع جدة'}>
                {isKasTrade ? 'المعرض التجاري الرئيسي' : 'فرع جدة'}
              </option>
              <option value={isKasTrade ? 'قطاع الأميال والمستودعات' : 'مركز الإيواء والضيافة'}>
                {isKasTrade ? 'قطاع الأميال والمستودعات' : 'مركز الإيواء والضيافة'}
              </option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="text-xs text-[#141414] block mb-1 font-semibold">البيان والشرح</label>
            <input
              type="text"
              placeholder="البيان التفصيلي للعملية..."
              value={newVoucher.notes}
              onChange={e => setNewVoucher({ ...newVoucher, notes: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-1.5 px-3 text-xs text-[#141414]"
            />
          </div>
        </div>
      </SmaccFormModal>

      {/* PREVIEW MODAL 1: View Journal */}
      {selectedJournalForPreview && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setSelectedJournalForPreview(null); }}>
          <div className="w-full max-w-2xl bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto text-[#141414] font-sans max-h-[90vh]">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between print:hidden">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#141414]" />
                <h3 className="font-bold text-sm text-[#141414] m-0">معاينة وطباعة قيد اليومية: {selectedJournalForPreview.ref_no}</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportData('journals', [selectedJournalForPreview], 'pdf', `قيد يومية ${selectedJournalForPreview.ref_no} - ${activeCompany.name}`)}
                  className="button-outline-on-light"
                  style={{ padding: '4px 12px', fontSize: '11px' }}
                >
                  <FileText className="w-3.5 h-3.5 ml-1" />
                  <span>PDF</span>
                </button>
                <button
                  onClick={() => exportData('journals', [selectedJournalForPreview], 'print', `قيد يومية ${selectedJournalForPreview.ref_no} - ${activeCompany.name}`)}
                  className="button-white-pill"
                  style={{ padding: '4px 14px', fontSize: '11px', background: '#141414', color: '#ffffff', fontWeight: 700 }}
                >
                  <Printer className="w-3.5 h-3.5 ml-1" />
                  <span>طباعة القيد</span>
                </button>
                <button onClick={() => setSelectedJournalForPreview(null)} className="text-[#707070] hover:text-[#141414]">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-4 bg-white border border-[#e0e0e0] m-4 rounded-2xl">
              <div className="flex items-center justify-between border-b-2 border-[#141414] pb-3">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">{activeCompany.name}</h2>
                  <p className="text-[11px] text-[#707070] font-mono">
                    س.ت: {(activeCompany as any).crNumber || (activeCompany as any).cr_number || '1010892019'} | الرقم الضريبي: {(activeCompany as any).taxNumber || (activeCompany as any).vat_number || '310928374100003'}
                  </p>
                </div>
                <div className="text-left font-mono">
                  <span className="font-bold text-sm block">{selectedJournalForPreview.ref_no}</span>
                  <span className="text-xs text-[#707070] block">{selectedJournalForPreview.date}</span>
                </div>
              </div>

              <div className="p-2.5 bg-[#f3f3f3] rounded-xl text-xs">
                <span className="font-bold text-[#141414] block">البيان:</span>
                <span className="text-[#141414] font-medium">{selectedJournalForPreview.description}</span>
              </div>

              <div className="border border-[#e0e0e0] rounded-xl overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-[#f3f3f3] font-bold border-b border-[#e0e0e0]">
                    <tr>
                      <th className="p-2">رمز الحساب</th>
                      <th className="p-2">اسم الحساب</th>
                      <th className="p-2 font-mono">مدين</th>
                      <th className="p-2 font-mono">دائن</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e0e0e0] font-mono">
                    {selectedJournalForPreview.lines?.map((l, i) => (
                      <tr key={i}>
                        <td className="p-2 font-bold">{l.accountCode}</td>
                        <td className="p-2 font-sans font-medium">{l.accountName}</td>
                        <td className="p-2 font-bold text-[#141414]">{l.debit > 0 ? `${l.debit.toLocaleString()} ⃁` : '-'}</td>
                        <td className="p-2 font-bold text-[#141414]">{l.credit > 0 ? `${l.credit.toLocaleString()} ⃁` : '-'}</td>
                      </tr>
                    ))}
                    <tr className="bg-[#f3f3f3] font-bold border-t-2 border-[#141414]">
                      <td colSpan={2} className="p-2 font-sans text-left pl-4">الإجمالي المتوازن:</td>
                      <td className="p-2 font-bold text-[#141414]">{selectedJournalForPreview.total_debit.toLocaleString()} ⃁</td>
                      <td className="p-2 font-bold text-[#141414]">{selectedJournalForPreview.total_credit.toLocaleString()} ⃁</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-6 border-t border-[#e0e0e0] text-center text-xs text-[#707070]">
                <div>مُعد القيد: المحاسب المالي</div>
                <div>المراجع: تدقيق الحسابات</div>
                <div>الاعتماد: المدير المالي</div>
              </div>
            </div>

            <div className="p-3 bg-[#f3f3f3] border-t border-[#e0e0e0] flex justify-end gap-2 print:hidden">
              <button onClick={() => setSelectedJournalForPreview(null)} className="button-outline-on-light" style={{ padding: '4px 14px', fontSize: '11px' }}>
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PREVIEW MODAL 2: View Voucher */}
      {selectedVoucherForPreview && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setSelectedVoucherForPreview(null); }}>
          <div className="w-full max-w-2xl bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto text-[#141414] font-sans max-h-[90vh]">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between print:hidden">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#141414]" />
                <h3 className="font-bold text-sm text-[#141414] m-0">سند {selectedVoucherForPreview.type} رقم: {selectedVoucherForPreview.voucher_no}</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportData('vouchers', [selectedVoucherForPreview], 'pdf', `سند ${selectedVoucherForPreview.type} رقم ${selectedVoucherForPreview.voucher_no} - ${activeCompany.name}`)}
                  className="button-outline-on-light"
                  style={{ padding: '4px 12px', fontSize: '11px' }}
                >
                  <FileText className="w-3.5 h-3.5 ml-1" />
                  <span>PDF</span>
                </button>
                <button
                  onClick={() => exportData('vouchers', [selectedVoucherForPreview], 'print', `سند ${selectedVoucherForPreview.type} رقم ${selectedVoucherForPreview.voucher_no} - ${activeCompany.name}`)}
                  className="button-white-pill"
                  style={{ padding: '4px 14px', fontSize: '11px', background: '#141414', color: '#ffffff', fontWeight: 700 }}
                >
                  <Printer className="w-3.5 h-3.5 ml-1" />
                  <span>طباعة السند</span>
                </button>
                <button onClick={() => setSelectedVoucherForPreview(null)} className="text-[#707070] hover:text-[#141414]">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-4 bg-white border border-[#e0e0e0] m-4 rounded-2xl">
              <div className="flex items-center justify-between border-b-2 border-[#141414] pb-3">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">{activeCompany.name}</h2>
                  <p className="text-[11px] text-[#707070] font-mono">
                    س.ت: {(activeCompany as any).crNumber || (activeCompany as any).cr_number || '1010892019'} | الرقم الضريبي: {(activeCompany as any).taxNumber || (activeCompany as any).vat_number || '310928374100003'}
                  </p>
                </div>
                <div className="text-left font-mono">
                  <span className="font-bold text-sm block border border-[#141414] px-2 py-0.5 rounded-lg">سند {selectedVoucherForPreview.type}</span>
                  <span className="text-xs text-[#707070] block mt-1">{selectedVoucherForPreview.date}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs bg-[#f3f3f3] p-3 rounded-xl">
                <div><span className="text-[#707070]">المستفيد / المستلم منه:</span> <strong className="text-[#141414] block">{selectedVoucherForPreview.payee}</strong></div>
                <div><span className="text-[#707070]">المبلغ بالأرقام:</span> <strong className="text-[#141414] font-mono text-sm block">{selectedVoucherForPreview.amount.toLocaleString()} ⃁</strong></div>
                <div><span className="text-[#707070]">الخزينة / الحساب:</span> <span className="font-semibold block">{selectedVoucherForPreview.treasury}</span></div>
                <div><span className="text-[#707070]">مركز التكلفة:</span> <span className="font-semibold block">{selectedVoucherForPreview.cost_center}</span></div>
              </div>

              <div className="p-3 bg-[#f3f3f3] rounded-xl text-xs">
                <span className="text-[#707070] block mb-0.5">البيان والشرح:</span>
                <span className="font-medium text-[#141414]">{selectedVoucherForPreview.notes}</span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-6 border-t border-[#e0e0e0] text-center text-xs text-[#707070]">
                <div>توقيع المحاسب</div>
                <div>توقيع أمين الصندوق</div>
                <div>توقيع المستلم / المستفيد</div>
              </div>
            </div>

            <div className="p-3 bg-[#f3f3f3] border-t border-[#e0e0e0] flex justify-end gap-2 print:hidden">
              <button onClick={() => setSelectedVoucherForPreview(null)} className="button-outline-on-light" style={{ padding: '4px 14px', fontSize: '11px' }}>
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      <UniversalDocumentExtractorModal
        isOpen={showBatchExtractor}
        onClose={() => setShowBatchExtractor(false)}
        defaultEntityKey="auto"
        onImportSuccess={() => {
          loadData();
        }}
      />
    </div>
  );
};

export default SmaccAccountingPage;

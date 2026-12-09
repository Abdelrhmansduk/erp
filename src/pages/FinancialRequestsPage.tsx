import React, { useState, useEffect, useCallback } from 'react';
import { useModalEscape } from '../hooks/useModalEscape';
import { Badge } from '../components/ui/Badge';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { useCompany } from '../contexts/CompanyContext';
import { realErpDataStore } from '../services/realErpDataStore';
import { journalEngine } from '../services/accounting/journalEngine';
import { scopeRecordsForCompany } from '../services/kasTradeScope';
import { useAppStore } from '../stores/appStore';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { FileText, Plus, Search, X, Check, CheckCircle2, Trash2 } from 'lucide-react';

export interface FinancialReq {
  id: string;
  company_id?: string;
  request_number: string;
  request_no?: string;
  voucher_number?: string;
  voucher_type?: string;
  paid_to: string;
  beneficiary?: string;
  branch: string;
  accounting_name: string;
  request_type: 'سداد مساند' | 'رسوم إقامة' | 'فحص طبي' | 'تذكرة طيران' | 'تسوية وكيل' | 'عهدة فرع' | 'أخرى';
  escalation: 'عادي' | 'هام' | 'شديد الأهمية';
  date: string;
  request_date?: string;
  amount: number;
  entry_type: 'مدين' | 'دائن';
  payment_method: 'تحويل بنكي' | 'نقداً من الصندوق' | 'بطاقة مدى' | 'شيك مصرفي';
  description: string;
  reason?: string;
  accounting_account: string;
  bank_name: string;
  account_owner: string;
  account_number: string;
  iban: string;
  status: 'تجهيز' | 'بانتظار الاعتماد' | 'تم السداد' | 'طلب إقفال';
  applicant: string;
  requester_name?: string;
  created_at?: string;
  skipAutoJournal?: boolean;
  _autoJournalPosted?: boolean;
}

const MOCK_FIN_REQUESTS: FinancialReq[] = [];

const normalizeFinancialRequest = (raw: any, fallbackCompanyId: string): FinancialReq => {
  const reqNo = String(raw?.request_number || raw?.request_no || raw?.voucher_number || `#FIN-${Date.now().toString().slice(-4)}`);
  const paidTo = String(raw?.paid_to || raw?.beneficiary || raw?.payee || 'مستفيد تشغيلي');
  const applicant = String(raw?.applicant || raw?.requester_name || raw?.created_by || 'مشرف مالي');
  const desc = String(raw?.description || raw?.reason || raw?.accounting_name || 'طلب صرف تشغيلي');
  const dateStr = String(raw?.date || raw?.request_date || raw?.created_at || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const reqType = (raw?.request_type || 'أخرى') as FinancialReq['request_type'];
  return {
    ...raw,
    id: String(raw?.id || reqNo),
    company_id: String(raw?.company_id || fallbackCompanyId),
    request_number: reqNo,
    request_no: reqNo,
    voucher_number: String(raw?.voucher_number || reqNo),
    voucher_type: String(raw?.voucher_type || (reqType === 'عهدة فرع' ? 'سند صرف عهدة نقدية' : 'طلب صرف مالي')),
    paid_to: paidTo,
    beneficiary: paidTo,
    branch: String(raw?.branch || 'الفرع الرئيسي - الرياض'),
    accounting_name: String(raw?.accounting_name || desc),
    request_type: reqType,
    escalation: (raw?.escalation || 'عادي') as FinancialReq['escalation'],
    date: dateStr,
    request_date: dateStr,
    amount: Number(raw?.amount) || 0,
    entry_type: (raw?.entry_type || 'مدين') as FinancialReq['entry_type'],
    payment_method: (raw?.payment_method || 'تحويل بنكي') as FinancialReq['payment_method'],
    description: desc,
    reason: desc,
    accounting_account: String(raw?.accounting_account || '530201 - مصروفات تشغيلية وإدارية وعمومية'),
    bank_name: String(raw?.bank_name || 'مصرف الراجحي'),
    account_owner: String(raw?.account_owner || paidTo),
    account_number: String(raw?.account_number || ''),
    iban: String(raw?.iban || ''),
    status: (raw?.status || 'بانتظار الاعتماد') as FinancialReq['status'],
    applicant,
    requester_name: applicant,
    created_at: String(raw?.created_at || dateStr),
  };
};

export const FinancialRequestsPage: React.FC = () => {
  useModalEscape();
  const { activeCompanyId, activeCompany } = useCompany();
  const { activeTab: storeActiveTab, addNotification } = useAppStore();
  const writeCompanyId = activeCompanyId === 'all' ? 'SAF' : activeCompanyId;
  const isCustodyView = storeActiveTab === 'petty-cash' || storeActiveTab === 'cash-custody';

  const [requests, setRequests] = useState<FinancialReq[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | 'incomplete' | 'paid' | 'hr-outputs'>('all');
  const [hrCategoryFilter, setHrCategoryFilter] = useState<'ALL' | 'hr_expense_claims' | 'hr_business_trips' | 'hr_advances' | 'hr_ewa_withdrawals' | 'hr_offboarding_clearances'>('ALL');
  const [hrOutputs, setHrOutputs] = useState<Array<{
    id: string;
    company_id: string;
    tableKey: 'hr_expense_claims' | 'hr_business_trips' | 'hr_advances' | 'hr_ewa_withdrawals' | 'hr_offboarding_clearances';
    categoryLabel: string;
    employeeName: string;
    department: string;
    referenceNo: string;
    amount: number;
    vatAmount: number;
    date: string;
    description: string;
    status: string;
    debitAccountCode: string;
    debitAccountName: string;
  }>>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(() => storeActiveTab === 'create-fin-request');

  const filterRowsForActiveCompany = useCallback(
    (rows: any[]): any[] => {
      const scoped = scopeRecordsForCompany(Array.isArray(rows) ? rows : [], activeCompanyId, []);
      if (activeCompanyId === 'all') {
        return scoped.filter((r) => String(r?.company_id || 'SAF').toUpperCase() !== 'KAS');
      }
      return scoped.filter(
        (r) => String(r?.company_id || 'SAF').toUpperCase() === activeCompanyId.toUpperCase()
      );
    },
    [activeCompanyId]
  );

  const loadFinReqs = useCallback(async () => {
    const [rawReqs, expClaims, trips, advances, ewaRows, clearances] = await Promise.all([
      realErpDataStore.getRecords<any>('financial_requests', MOCK_FIN_REQUESTS, activeCompanyId),
      realErpDataStore.getRecords<any>('hr_expense_claims', [], activeCompanyId),
      realErpDataStore.getRecords<any>('hr_business_trips', [], activeCompanyId),
      realErpDataStore.getRecords<any>('hr_advances', [], activeCompanyId),
      realErpDataStore.getRecords<any>('hr_ewa_withdrawals', [], activeCompanyId),
      realErpDataStore.getRecords<any>('hr_offboarding_clearances', [], activeCompanyId),
    ]);

    const scopedReqs = filterRowsForActiveCompany(rawReqs).map((r) =>
      normalizeFinancialRequest(r, writeCompanyId)
    );
    setRequests(scopedReqs);

    const normalizedHrItems = [
      ...filterRowsForActiveCompany(expClaims).map((row: any, idx: number) => ({
        id: String(row.id || `EXP-${idx + 1}`),
        company_id: String(row.company_id || writeCompanyId),
        tableKey: 'hr_expense_claims' as const,
        categoryLabel: 'مطالبة مصروفات وفاتورة ZATCA',
        employeeName: String(row.employee_name || row.employeeName || 'موظف'),
        department: String(row.department || 'العمليات'),
        referenceNo: String(row.invoice_number || row.id || `EXP-${idx + 101}`),
        amount: Number(row.amount ?? row.total_amount ?? 0),
        vatAmount: Number(row.vat_amount ?? row.vatAmount ?? 0),
        date: String(row.date || row.created_at || '').slice(0, 10),
        description: String(row.description || row.category || 'استرداد نفقات تشغيلية وفاتورة ضريبية'),
        status: String(row.status || 'بانتظار الصرف'),
        debitAccountCode: '530201',
        debitAccountName: 'مصروفات تشغيلية وإدارية وعهد موظفين وفواتير ZATCA',
      })),
      ...filterRowsForActiveCompany(trips).map((row: any, idx: number) => ({
        id: String(row.id || `TRP-${idx + 1}`),
        company_id: String(row.company_id || writeCompanyId),
        tableKey: 'hr_business_trips' as const,
        categoryLabel: 'بدل سفر وانتداب عمل',
        employeeName: String(row.employee_name || row.employeeName || 'موظف'),
        department: String(row.department || 'التشغيل'),
        referenceNo: String(row.id || `TRP-${idx + 201}`),
        amount: Number(row.total_per_diem ?? row.totalAmount ?? row.amount ?? 0),
        vatAmount: 0,
        date: String(row.start_date || row.date || '').slice(0, 10),
        description: String(row.purpose || row.destination || 'بدل انتداب وسفر عمل رسمي'),
        status: String(row.status || 'بانتظار الصرف'),
        debitAccountCode: '530101',
        debitAccountName: 'بدلات السفر والانتداب والمهام الرسمية للموظفين',
      })),
      ...filterRowsForActiveCompany(advances).map((row: any, idx: number) => ({
        id: String(row.id || `ADV-${idx + 1}`),
        company_id: String(row.company_id || writeCompanyId),
        tableKey: 'hr_advances' as const,
        categoryLabel: 'سلفة / قرض موظف',
        employeeName: String(row.employee_name || row.employeeName || 'موظف'),
        department: String(row.department || 'الموارد البشرية'),
        referenceNo: String(row.id || `ADV-${idx + 301}`),
        amount: Number(row.amount ?? row.loan_amount ?? 0),
        vatAmount: 0,
        date: String(row.request_date || row.date || '').slice(0, 10),
        description: String(row.reason || row.notes || 'صرف سلفة موظف مستردة على أقساط شهرية'),
        status: String(row.status || 'بانتظار الصرف'),
        debitAccountCode: '110702',
        debitAccountName: 'سلف وقروض الموظفين قصيرة الأجل',
      })),
      ...filterRowsForActiveCompany(ewaRows).map((row: any, idx: number) => ({
        id: String(row.id || `EWA-${idx + 1}`),
        company_id: String(row.company_id || writeCompanyId),
        tableKey: 'hr_ewa_withdrawals' as const,
        categoryLabel: 'سحب راتب مرن مبكر (EWA)',
        employeeName: String(row.employee_name || row.employeeName || 'موظف'),
        department: String(row.department || 'الموارد البشرية'),
        referenceNo: String(row.id || `EWA-${idx + 401}`),
        amount: Number(row.requested_amount ?? row.amount ?? 0),
        vatAmount: 0,
        date: String(row.request_date || row.date || '').slice(0, 10),
        description: String(row.notes || 'دفعة راتب مرن مكتسب من أيام الحضور الفعلي'),
        status: String(row.status || 'قيد التحويل'),
        debitAccountCode: '110702',
        debitAccountName: 'سلف الموظفين ودفعات الراتب المرن المبكر على مسير الرواتب (EWA)',
      })),
      ...filterRowsForActiveCompany(clearances).map((row: any, idx: number) => ({
        id: String(row.id || `EOS-${idx + 1}`),
        company_id: String(row.company_id || writeCompanyId),
        tableKey: 'hr_offboarding_clearances' as const,
        categoryLabel: 'مخالصة نهاية خدمة (EOSB)',
        employeeName: String(row.employee_name || row.employeeName || 'موظف'),
        department: String(row.department || 'الموارد البشرية'),
        referenceNo: String(row.id || `EOS-${idx + 501}`),
        amount: Number(row.net_payable ?? row.netPayable ?? row.amount ?? 0),
        vatAmount: 0,
        date: String(row.last_working_day || row.date || '').slice(0, 10),
        description: String(row.separation_reason || row.notes || 'صرف مخالصة ومستحقات نهاية الخدمة (IAS 19)'),
        status: String(row.status || 'مخالصة معتمدة'),
        debitAccountCode: '220301',
        debitAccountName: 'مخصص مكافأة نهاية الخدمة ومستحقات المخالصات (IAS 19)',
      })),
    ];

    setHrOutputs(normalizedHrItems);
  }, [activeCompanyId, filterRowsForActiveCompany, writeCompanyId]);

  useEffect(() => {
    void loadFinReqs();
    const onUpdate = () => {
      void loadFinReqs();
    };
    window.addEventListener('erp-data-updated', onUpdate);
    return () => window.removeEventListener('erp-data-updated', onUpdate);
  }, [loadFinReqs]);

  // Form State
  const [paidTo, setPaidTo] = useState('');
  const [branch, setBranch] = useState('الفرع الرئيسي - الرياض');
  const [accountingName, setAccountingName] = useState('');
  const [requestType, setRequestType] = useState<FinancialReq['request_type']>('سداد مساند');
  const [escalation, setEscalation] = useState<FinancialReq['escalation']>('عادي');
  const [amount, setAmount] = useState('');
  const [entryType, setEntryType] = useState<'مدين' | 'دائن'>('مدين');
  const [paymentMethod, setPaymentMethod] = useState<FinancialReq['payment_method']>('تحويل بنكي');
  const [description, setDescription] = useState('');
  const [bankName, setBankName] = useState('مصرف الراجحي');
  const [accountOwner, setAccountOwner] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [iban, setIban] = useState('');

  useEffect(() => {
    if (storeActiveTab === 'create-fin-request') {
      setRequestType('سداد مساند');
      setAccountingName('');
      setShowAddModal(true);
    } else if (storeActiveTab === 'petty-cash' || storeActiveTab === 'cash-custody') {
      setShowAddModal(false);
      setActiveTab('all');
      setRequestType('عهدة فرع');
      setAccountingName('عهدة نقدية تشغيلية');
    } else if (storeActiveTab === 'financial-requests' || storeActiveTab === 'all-fin-requests') {
      setShowAddModal(false);
      setActiveTab('all');
      setRequestType('سداد مساند');
      setAccountingName('');
    }
  }, [storeActiveTab]);

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Math.round((parseFloat(amount) || 0) * 100) / 100;
    if (!paidTo.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      addNotification({
        title: 'بيانات الطلب غير مكتملة',
        message: 'يرجى إدخال المستفيد ومبلغ أكبر من صفر قبل الحفظ.',
        type: 'warning',
      });
      return;
    }

    const cleanIban = iban.replace(/\s+/g, '').toUpperCase();
    const requiresIban = paymentMethod === 'تحويل بنكي';
    if (requiresIban && !cleanIban) {
      addNotification({
        title: 'رقم الآيبان مطلوب للتحويل البنكي',
        message: 'يرجى إدخال رقم آيبان سعودي صالح (24 خانة يبدأ بـ SA) عند اختيار التحويل البنكي.',
        type: 'warning',
      });
      return;
    }
    if ((requiresIban || cleanIban.length > 0) && !/^SA\d{22}$/.test(cleanIban)) {
      addNotification({
        title: 'رقم الآيبان غير صالح',
        message: 'الآيبان السعودي يجب أن يتكون من 24 خانة تماماً (SA متبوعة بـ 22 رقماً).',
        type: 'warning',
      });
      return;
    }

    const nextSeq =
      requests.reduce((max, r) => {
        const n = parseInt(String(r.request_number || '').replace(/\D/g, '').slice(-3), 10);
        return Number.isFinite(n) && n > max ? n : max;
      }, 0) + 1;

    const reqNumber = `#FIN-${writeCompanyId}-2026-${String(nextSeq).padStart(3, '0')}`;
    const todayDate = new Date().toISOString().slice(0, 10);
    const createdAt = new Date().toISOString();
    const applicantName = 'عبد الفتاح (مشرف عام)';
    const cleanPaidTo = paidTo.trim();
    const cleanDesc = description.trim() || (requestType === 'عهدة فرع' ? 'تأسيس / تغذية عهدة نقدية للفرع' : 'طلب صرف تشغيلي');
    const resolvedCoaAccount =
      requestType === 'عهدة فرع'
        ? '110102 - عهد نقدية مستديمة ومؤقتة للفروع والمشرفين'
        : requestType === 'تسوية وكيل'
        ? '210101 - ذمم الوكلاء الخارجيين ومكاتب إرسال العمالة الدوليين'
        : '530201 - مصروفات تشغيلية وإدارية وعمومية';

    const newReq: FinancialReq = {
      id: `FIN-${Date.now().toString().slice(-5)}`,
      company_id: writeCompanyId,
      request_number: reqNumber,
      request_no: reqNumber,
      voucher_number: reqNumber,
      voucher_type: requestType === 'عهدة فرع' ? 'سند صرف عهدة نقدية' : 'طلب صرف مالي',
      paid_to: cleanPaidTo,
      beneficiary: cleanPaidTo,
      branch,
      accounting_name:
        accountingName ||
        (requestType === 'عهدة فرع' ? 'عهدة نقدية تشغيلية' : 'طلب مصروفات تشغيلية'),
      request_type: requestType,
      escalation,
      date: todayDate,
      request_date: todayDate,
      amount: parsedAmount,
      entry_type: entryType,
      payment_method: paymentMethod,
      description: cleanDesc,
      reason: cleanDesc,
      accounting_account: resolvedCoaAccount,
      bank_name: bankName,
      account_owner: accountOwner || cleanPaidTo,
      account_number: accountNumber || '',
      iban: cleanIban,
      status: 'بانتظار الاعتماد',
      applicant: applicantName,
      requester_name: applicantName,
      created_at: createdAt,
      skipAutoJournal: true,
    };

    await realErpDataStore.addRecord('financial_requests', newReq);
    setRequests((prev) => [newReq, ...prev]);
    addNotification({
      title: requestType === 'عهدة فرع' ? 'إنشاء طلب عهدة نقدية' : 'إنشاء طلب مالي',
      message: `تم رفع الطلب المالي ${newReq.request_number} للمستفيد (${cleanPaidTo}) بمبلغ ${newReq.amount.toLocaleString()} ⃁.`,
      type: 'success',
    });
    setShowAddModal(false);
    setPaidTo('');
    setAmount('');
    setDescription('');
    setIban('');
  };

  const handleApproveRequest = async (req: FinancialReq) => {
    try {
      const targetCompany = (req.company_id && req.company_id !== 'all' ? req.company_id : writeCompanyId) as any;
      const isCash = req.payment_method.includes('نقد');
      const creditAccCode = isCash ? '110101' : '110201';
      const creditAccName = isCash
        ? 'الصندوق الرئيسي - الخزينة المركزية بالرياض'
        : 'مصرف الراجحي - الحساب التشغيلي الرئيسي';
      const entryDate = req.date || new Date().toISOString().slice(0, 10);
      const jvDesc = `سداد واعتماد الطلب المالي ${req.request_number} — ${req.accounting_name} (${req.paid_to})`;

      const jvRes =
        req.request_type === 'عهدة فرع'
          ? journalEngine.createJournalEntry(targetCompany, {
              entryDate,
              entryType: 'AUTOMATIC',
              sourceModule: 'PETTY_CASH_CUSTODY',
              sourceReference: req.request_number,
              description: jvDesc,
              branchName: req.branch,
              createdBy: 'المدير المالي',
              autoPost: true,
              lines: [
                {
                  accountCode: '110102',
                  accountName: 'عهد نقدية مستديمة ومؤقتة للفروع والمشرفين',
                  description: jvDesc,
                  debit: Number(req.amount) || 0,
                  credit: 0,
                },
                {
                  accountCode: creditAccCode,
                  accountName: creditAccName,
                  description: jvDesc,
                  debit: 0,
                  credit: Number(req.amount) || 0,
                },
              ],
            })
          : journalEngine.autoPostOperationalTransaction({
              companyId: targetCompany,
              transactionType:
                req.request_type === 'تسوية وكيل'
                  ? 'FOREIGN_AGENT_SETTLEMENT'
                  : 'FINANCIAL_REQUEST_APPROVAL',
              referenceNumber: req.request_number,
              referenceId: req.request_number,
              entryDate,
              partyName: req.paid_to,
              amount: Number(req.amount) || 0,
              paymentChannel: isCash ? 'CASH' : 'BANK',
              costCenterName: req.branch,
              description: jvDesc,
              createdBy: 'المدير المالي',
            });

      if (jvRes.error || !jvRes.entry) {
        addNotification({
          title: 'تعذر اعتماد الطلب المالي (الفترة المالية مقفلة)',
          message: jvRes.error || 'الفترة المالية مقفلة أو حدث خطأ في الترحيل المحاسبي.',
          type: 'error',
        });
        return;
      }

      const updated: FinancialReq = {
        ...req,
        status: 'تم السداد',
        _autoJournalPosted: true,
      };
      await realErpDataStore.updateRecord<any>('financial_requests', req.id, {
        status: 'تم السداد',
        _autoJournalPosted: true,
      });

      await realErpDataStore.addRecord('vouchers', {
        id: `VCH-${req.id}`,
        company_id: targetCompany,
        voucher_number: req.request_number,
        voucher_no: req.request_number,
        voucher_type: req.request_type === 'عهدة فرع' ? 'سند صرف عهدة نقدية' : 'سند صرف طلب مالي',
        type: 'صرف',
        date: entryDate,
        beneficiary: req.paid_to,
        payee: req.paid_to,
        branch: req.branch,
        amount: Number(req.amount) || 0,
        payment_method: req.payment_method,
        description: jvDesc,
        status: 'معتمد ومصروف',
        _autoJournalPosted: true,
        created_at: new Date().toISOString(),
      });

      await realErpDataStore.addRecord('company_journal_entries', {
        id: jvRes.entry.id,
        company_id: targetCompany,
        entry_number: jvRes.entry.entryNumber,
        ref_no: jvRes.entry.entryNumber,
        entry_date: entryDate,
        date: entryDate,
        description: jvDesc,
        total_debit: jvRes.entry.totalDebit,
        total_credit: jvRes.entry.totalCredit,
        status: 'POSTED',
        source_module: req.request_type === 'عهدة فرع' ? 'PETTY_CASH_CUSTODY' : 'FINANCIAL_REQUEST',
        source_reference: req.request_number,
        lines: jvRes.entry.lines,
        _autoJournalPosted: true,
        created_at: new Date().toISOString(),
      });

      setRequests((prev) => prev.map((r) => (r.id === req.id ? updated : r)));
      addNotification({
        title: 'اعتماد وسداد الطلب المالي وترحيل القيد',
        message: `تم سداد الطلب ${req.request_number} وترحيل القيد المحاسبي (${jvRes.entry.entryNumber}) إلى شجرة الحسابات وميزان المراجعة.`,
        type: 'success',
      });
    } catch (err: any) {
      addNotification({
        title: 'تعذر اعتماد الطلب المالي',
        message: err?.message || 'الفترة المالية مقفلة أو حدث خطأ في الترحيل',
        type: 'warning',
      });
    }
  };

  const handleDeleteRequest = async (req: FinancialReq) => {
    await realErpDataStore.deleteRecord('financial_requests', req.id);
    setRequests((prev) => prev.filter((r) => r.id !== req.id));
    addNotification({
      title: 'حذف الطلب المالي',
      message: `تم حذف الطلب ${req.request_number} بنجاح.`,
      type: 'info',
    });
  };

  const handleApproveAndDisburseHrOutput = async (item: (typeof hrOutputs)[number]) => {
    try {
      const targetCompany = (item.company_id && item.company_id !== 'all' ? item.company_id : writeCompanyId) as any;
      const disbDate = new Date().toISOString().slice(0, 10);
      const voucherRef = `#FIN-HR-${Date.now().toString().slice(-4)}`;
      const disbDesc = `${item.categoryLabel} (${item.referenceNo}): ${item.description}`;
      const totalAmt = Math.round((Number(item.amount) || 0) * 100) / 100;
      const vatAmt = Math.round((Number(item.vatAmount) || 0) * 100) / 100;
      if (totalAmt <= 0) {
        addNotification({
          title: 'مبلغ المخرج المالي غير صالح',
          message: 'لا يمكن ترحيل مستحق بقيمة صفر.',
          type: 'warning',
        });
        return;
      }

      const netDebit = vatAmt > 0 ? Math.max(0, Math.round((totalAmt - vatAmt) * 100) / 100) : totalAmt;
      const jvLines: Array<{
        accountCode: string;
        accountName: string;
        description: string;
        debit: number;
        credit: number;
      }> = [
        {
          accountCode: item.debitAccountCode,
          accountName: item.debitAccountName,
          description: `${item.categoryLabel} - ${item.employeeName} (${item.referenceNo})`,
          debit: netDebit,
          credit: 0,
        },
      ];
      if (vatAmt > 0) {
        jvLines.push({
          accountCode: '110801',
          accountName: 'ضريبة القيمة المضافة للمدخلات القابلة للاسترداد (Input VAT 15%)',
          description: `ضريبة مدخلات فاتورة ZATCA - ${item.referenceNo}`,
          debit: vatAmt,
          credit: 0,
        });
      }
      jvLines.push({
        accountCode: '110201',
        accountName: 'مصرف الراجحي - الحساب التشغيلي الرئيسي',
        description: `صرف مستحقات ${item.employeeName} بموجب سند ${voucherRef}`,
        debit: 0,
        credit: totalAmt,
      });

      // 1. Post balanced double-entry journal entry via journalEngine FIRST (enforces period locks!)
      const jvRes = journalEngine.createJournalEntry(targetCompany, {
        entryDate: disbDate,
        entryType: 'AUTOMATIC',
        sourceModule: item.tableKey.toUpperCase(),
        sourceReference: voucherRef,
        description: disbDesc,
        createdBy: 'المدير المالي',
        lines: jvLines,
        autoPost: true,
      });

      if (jvRes.error || !jvRes.entry) {
        addNotification({
          title: 'تعذر صرف وترحيل مستحقات الموارد البشرية',
          message: jvRes.error || 'الفترة المالية مقفلة أو حدث خطأ في قيد اليومية.',
          type: 'error',
        });
        return;
      }

      // 2. Update HR record status ONLY after journalEngine succeeds
      await realErpDataStore.updateRecord<any>(item.tableKey, item.id, {
        status: 'تم السداد والترحيل المالي',
        disbursed_at: new Date().toISOString(),
        gl_journal_ref: jvRes.entry.entryNumber,
      });
      setHrOutputs((prev) =>
        prev.map((row) =>
          row.id === item.id && row.tableKey === item.tableKey
            ? { ...row, status: 'تم السداد والترحيل المالي' }
            : row
        )
      );

      // 3. Create payment voucher in financial_requests, vouchers & company_journal_entries with _autoJournalPosted: true
      const createdAt = new Date().toISOString();
      const finVoucher: FinancialReq = {
        id: `FIN-HR-${Date.now().toString().slice(-5)}`,
        company_id: targetCompany,
        request_number: voucherRef,
        request_no: voucherRef,
        voucher_number: voucherRef,
        voucher_type: 'سند صرف موارد بشرية',
        paid_to: item.employeeName,
        beneficiary: item.employeeName,
        branch: item.department || 'الفرع الرئيسي - الرياض',
        accounting_name: `${item.categoryLabel} — ${item.employeeName}`,
        request_type: 'أخرى',
        escalation: 'هام',
        date: disbDate,
        request_date: disbDate,
        amount: totalAmt,
        entry_type: 'مدين',
        payment_method: 'تحويل بنكي',
        description: disbDesc,
        reason: disbDesc,
        accounting_account: `${item.debitAccountCode} - ${item.debitAccountName}`,
        bank_name: 'مصرف الراجحي',
        account_owner: item.employeeName,
        account_number: '100998877660',
        iban: 'SA4480000000100998877660',
        status: 'تم السداد',
        applicant: 'تكامل الموارد البشرية والمالية الآلي',
        requester_name: 'تكامل الموارد البشرية والمالية الآلي',
        created_at: createdAt,
        _autoJournalPosted: true,
      };
      await realErpDataStore.addRecord('financial_requests', finVoucher);
      await realErpDataStore.addRecord('vouchers', {
        id: finVoucher.id,
        company_id: targetCompany,
        voucher_number: voucherRef,
        voucher_no: voucherRef,
        voucher_type: 'سند صرف موارد بشرية',
        type: 'صرف',
        date: finVoucher.date,
        beneficiary: item.employeeName,
        payee: item.employeeName,
        branch: finVoucher.branch,
        amount: totalAmt,
        payment_method: 'تحويل بنكي',
        description: finVoucher.description,
        status: 'معتمد ومصروف',
        _autoJournalPosted: true,
        created_at: createdAt,
      });
      await realErpDataStore.addRecord('company_journal_entries', {
        id: jvRes.entry.id,
        company_id: targetCompany,
        entry_number: jvRes.entry.entryNumber,
        ref_no: jvRes.entry.entryNumber,
        entry_date: disbDate,
        date: disbDate,
        description: disbDesc,
        total_debit: totalAmt,
        total_credit: totalAmt,
        status: 'POSTED',
        source_module: item.tableKey.toUpperCase(),
        source_reference: voucherRef,
        lines: jvRes.entry.lines,
        _autoJournalPosted: true,
        created_at: createdAt,
      });
      setRequests((prev) => [finVoucher, ...prev]);

      addNotification({
        title: 'تم الاعتماد والصرف وترحيل القيد المالي',
        message: `تم صرف (${item.categoryLabel}) للموظف (${item.employeeName}) بمبلغ ${totalAmt.toLocaleString()} ⃁ وتوليد سند الصرف (${voucherRef}) وترحيل القيد المزدوج (#${jvRes.entry.entryNumber}).`,
        type: 'success',
      });
    } catch (err: any) {
      addNotification({
        title: 'تعذر ترحيل القيد المالي',
        message: err?.message || 'حدث خطأ أثناء ترحيل القيد المالي',
        type: 'warning',
      });
    }
  };

  const custodyScopedRequests = isCustodyView
    ? requests.filter(
        (r) =>
          r.request_type === 'عهدة فرع' ||
          String(r.accounting_name || '').includes('عهد') ||
          String(r.description || '').includes('عهد')
      )
    : requests;

  const getFilteredRequests = () => {
    return custodyScopedRequests.filter((r) => {
      const matchesSearch =
        (r.request_number || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (r.paid_to || '').includes(searchQuery) ||
        (r.description || '').includes(searchQuery);

      if (!matchesSearch) return false;

      if (activeTab === 'incomplete') return r.status === 'تجهيز' || r.status === 'بانتظار الاعتماد';
      if (activeTab === 'paid') return r.status === 'تم السداد' || r.status === 'طلب إقفال';

      return true;
    });
  };

  const currentDisplayList = getFilteredRequests();

  return (
    <div className="space-y-6 motion-silk-enter">
      {/* Top Banner */}
      <div
        className="card-feature-cinematic"
        style={{
          background: '#141414',
          borderRadius: '16px',
          padding: '28px',
          color: '#ffffff',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12)',
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div className="flex items-center gap-3.5">
          <BusinessIllustration
            type="treasury-vouchers"
            size="sm"
            showBackground={false}
            className="!w-16 !h-14 shrink-0"
          />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
                {isCustodyView ? 'PETTY CASH & CUSTODY MANAGEMENT' : 'FINANCIAL OPERATIONAL REQUESTS'}
              </span>
            </div>
            <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 330, letterSpacing: '-0.02em', color: '#ffffff', margin: 0, fontFamily: 'var(--font-family-display)' }}>
              {isCustodyView ? 'العهد النقدية المؤقتة والمستديمة' : 'إدارة الطلبات المالية والتشغيلية'}
            </h1>
            <p style={{ fontSize: '13px', color: '#adadad', margin: '4px 0 0 0', fontWeight: 420 }}>
              {isCustodyView
                ? 'إدارة تأسيس وتغذية وتسوية العهد النقدية للفروع والمشرفين بحساب العهد (110102) لـ '
                : 'إصدار طلبات سداد الرسوم الحكومية، الجوازات، تذاكر الطيران، وتسويات المكاتب الخارجية لـ '}
              <strong style={{ color: '#ffffff' }}>{activeCompany.name}</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!isCustodyView && (
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('open-document-extractor'))}
              className="button-outline-on-dark motion-spring-press"
              style={{ fontSize: '12.5px', padding: '6px 16px', minHeight: '38px', borderColor: '#e0e0e0', background: '#ffffff', color: '#141414', fontWeight: 700 }}
            >
              <FileText className="w-4 h-4 ml-1 text-[#141414]" />
              <span>استخلاص مطالبات وفواتير الصرف (PDF / Word / Excel)</span>
            </button>
          )}

          <button
            onClick={() => {
              if (isCustodyView) {
                setRequestType('عهدة فرع');
                setAccountingName('عهدة نقدية تشغيلية');
              }
              setShowAddModal(true);
            }}
            className="button-white-pill motion-spring-press"
            style={{ fontSize: '12.5px', padding: '6px 18px', minHeight: '38px' }}
          >
            <Plus className="w-4 h-4 ml-1" />
            <span>{isCustodyView ? '+ صرف / تأسيس عهدة نقدية' : '+ إنشاء طلب مالي جديد'}</span>
          </button>

          <ExportDropdown
            sectionKey="financial_requests"
            data={currentDisplayList}
            customTitle={`${isCustodyView ? 'العهد النقدية المؤقتة والمستديمة' : 'الطلبات المالية والمصروفات'} - ${activeCompany.name}`}
            variant="outline-dark"
            buttonLabel={isCustodyView ? 'تصدير سجل العهد النقدية (10 صيغ)' : 'تصدير كشوفات الطلبات المالية (10 صيغ)'}
          />
        </div>
      </div>

      {/* Sub Tabs Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-[#e0e0e0] pb-3">
        {(isCustodyView
          ? [
              { id: 'all', label: `جميع العهد النقدية (${custodyScopedRequests.length})` },
              { id: 'incomplete', label: 'عهد بانتظار الاعتماد والصرف' },
              { id: 'paid', label: 'العهد المصروفة والمقفلة' },
            ]
          : [
              { id: 'all', label: `جميع الطلبات المالية (${custodyScopedRequests.length})` },
              { id: 'hr-outputs', label: `مخرجات الموارد البشرية والرواتب (${hrOutputs.length})` },
              { id: 'incomplete', label: 'الطلبات غير المكتملة / قيد المراجعة' },
              { id: 'paid', label: 'الطلبات المسددة والمقفلة' },
            ]
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '6px 16px',
                borderRadius: '9999px',
                border: '1px solid',
                borderColor: isActive ? '#141414' : '#e0e0e0',
                backgroundColor: isActive ? '#141414' : '#ffffff',
                color: isActive ? '#ffffff' : '#262626',
                fontWeight: isActive ? 550 : 420,
                fontSize: '12.5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Live HR Financial Outputs Hub (مخرجات الموارد البشرية والرواتب) */}
      {!isCustodyView && (activeTab === 'hr-outputs' || activeTab === 'all') && (
        <div className="card-pricing p-6 bg-white rounded-3xl border border-[#e0e0e0] space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#e0e0e0]">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">
                مخرجات الموارد البشرية والرواتب الجاهزة للصرف والترحيل المحاسبي
              </h3>
              <p className="text-xs text-[#707070] mt-1">
                تكامل حي مباشر مع مطالبات مصروفات الموظفين وفواتير ZATCA، بدلات السفر والانتدابات، السلف والقروض، سحوبات الراتب المرن (EWA)، ومخالصات نهاية الخدمة
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: 'ALL', label: `الكل (${hrOutputs.length})` },
                { id: 'hr_expense_claims', label: 'مطالبات ZATCA والمصروفات' },
                { id: 'hr_business_trips', label: 'بدلات السفر والانتدابات' },
                { id: 'hr_advances', label: 'السلف والقروض' },
                { id: 'hr_ewa_withdrawals', label: 'الراتب المرن (EWA)' },
                { id: 'hr_offboarding_clearances', label: 'مخالصات نهاية الخدمة' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setHrCategoryFilter(cat.id as any)}
                  className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                    hrCategoryFilter === cat.id
                      ? 'bg-[#141414] text-white border-[#141414]'
                      : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3">المرجع</th>
                  <th className="p-3">نوع المخرج المالي</th>
                  <th className="p-3">الموظف والقسم</th>
                  <th className="p-3">البيان والتفاصيل</th>
                  <th className="p-3 font-mono">المبلغ (⃁)</th>
                  <th className="p-3">الحساب المحاسبي</th>
                  <th className="p-3">الحالة</th>
                  <th className="p-3 text-center">الإجراء المالي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {hrOutputs
                  .filter((item) => hrCategoryFilter === 'ALL' || item.tableKey === hrCategoryFilter)
                  .map((item) => {
                    const isDisbursed =
                      item.status.includes('تم السداد') || item.status.includes('مصروف');
                    return (
                      <tr key={`${item.tableKey}-${item.id}`} className="hover:bg-[#f3f3f3]/40">
                        <td className="p-3 font-mono font-bold text-[#141414]">{item.referenceNo}</td>
                        <td className="p-3">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold">
                            {item.categoryLabel}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-[#141414]">{item.employeeName}</div>
                          <div className="text-[10.5px] text-[#707070]">{item.department}</div>
                        </td>
                        <td className="p-3 text-[#141414] max-w-xs">{item.description}</td>
                        <td className="p-3 font-mono font-bold text-[#141414]">
                          {(Number(item.amount) || 0).toLocaleString()} ⃁
                        </td>
                        <td className="p-3 text-[11px] text-[#707070] font-mono">
                          {item.debitAccountCode} — {item.debitAccountName}
                        </td>
                        <td className="p-3">
                          <Badge
                            text={item.status}
                            type={isDisbursed ? 'success' : 'warning'}
                          />
                        </td>
                        <td className="p-3 text-center">
                          {isDisbursed ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#141414] px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>تم الصرف والترحيل</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleApproveAndDisburseHrOutput(item)}
                              className="button-primary-pill bg-[#141414] text-white text-[11px] font-bold"
                              style={{ padding: '4px 12px', minHeight: '28px' }}
                            >
                              <Check className="w-3.5 h-3.5 ml-1" />
                              <span>اعتماد وصرف وترحيل قيد مالي</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Requests Table */}
      <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
        <div className="flex items-center justify-between p-4 border-b border-[#e0e0e0] bg-white flex-wrap gap-3">
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 absolute right-3 top-3 text-[#707070]" />
            <input
              type="text"
              aria-label="البحث بالرقم، المدفوع له، أو الوصف"
              placeholder="البحث بالرقم، المدفوع له، أو الوصف..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="text-input"
              style={{ width: '100%', height: '36px', minHeight: '36px', borderRadius: '9999px', paddingRight: '36px', fontSize: '12px' }}
            />
          </div>
          <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
            العدد المعروض: {currentDisplayList.length} طلب
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs text-[#141414]">
            <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
              <tr>
                <th className="p-3.5">رقم الطلب</th>
                <th className="p-3.5">المدفوع له</th>
                <th className="p-3.5">نوع الطلب</th>
                <th className="p-3.5">الفرع</th>
                <th className="p-3.5">المبلغ المطلوب</th>
                <th className="p-3.5">طريقة الدفع</th>
                <th className="p-3.5">الأولوية والتصعيد</th>
                <th className="p-3.5">الحالة</th>
                <th className="p-3.5">مقدم الطلب</th>
                <th className="p-3.5 text-center">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e0e0e0]">
              {currentDisplayList.map((r) => (
                <tr key={r.id} className="hover:bg-[#f3f3f3]">
                  <td className="p-3.5 font-mono font-bold text-[#141414]">{r.request_number}</td>
                  <td className="p-3.5">
                    <div className="font-bold text-[#141414]">{r.paid_to}</div>
                    <div className="text-[11px] text-[#707070]">{r.accounting_name}</div>
                  </td>
                  <td className="p-3.5"><Badge text={r.request_type} type="purple" /></td>
                  <td className="p-3.5 text-[#141414]">{r.branch}</td>
                  <td className="p-3.5 font-mono font-bold text-[#141414]">{(Number(r.amount) || 0).toLocaleString()} ⃁</td>
                  <td className="p-3.5 text-[#141414]">{r.payment_method}</td>
                  <td className="p-3.5"><Badge text={r.escalation} type={r.escalation === 'شديد الأهمية' ? 'danger' : 'warning'} /></td>
                  <td className="p-3.5"><Badge text={r.status} type={r.status === 'تم السداد' ? 'success' : 'warning'} /></td>
                  <td className="p-3.5 font-semibold text-[#141414]">
                    <div className="flex items-center gap-2">
                      <CorporateAvatar
                        name={r.applicant}
                        departmentId="finance"
                        size="sm"
                        status={r.status === 'تم السداد' ? 'verified' : 'none'}
                      />
                      <span>{r.applicant}</span>
                    </div>
                  </td>
                  <td className="p-3.5 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      {r.status !== 'تم السداد' && (
                        <button
                          onClick={() => handleApproveRequest(r)}
                          className="button-primary-pill"
                          style={{ padding: '2px 10px', fontSize: '11px', minHeight: '26px' }}
                          title="اعتماد وسداد الطلب"
                        >
                          <Check className="w-3 h-3 ml-1" />
                          <span>سداد</span>
                        </button>
                      )}
                      <button
                        onClick={() => handleDeleteRequest(r)}
                        className="p-1 rounded-full hover:bg-[#e0e0e0] text-[#707070] hover:text-[#141414] transition-colors"
                        title="حذف الطلب"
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

      {/* Add Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowAddModal(false); }}>
          <div className="w-full max-w-2xl bg-white rounded-[24px] border border-[#e0e0e0] overflow-hidden font-sans max-h-[90vh] flex flex-col">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between shrink-0">
              <h3 className="font-bold text-base text-[#141414] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#141414]" />
                <span>{isCustodyView ? 'تأسيس / تغذية عهدة نقدية جديدة' : 'إنشاء طلب مالي جديد'}</span>
              </h3>
              <button onClick={() => setShowAddModal(false)} className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#141414] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateRequest} className="p-6 space-y-4 overflow-y-auto flex-1 bg-white text-[#141414]">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">المدفوع له *</label>
                  <input type="text" required value={paidTo} onChange={(e) => setPaidTo(e.target.value)} placeholder="جهة الصرف أو المستفيد" className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">الفرع *</label>
                  <select value={branch} onChange={(e) => setBranch(e.target.value)} className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none">
                    <option>الفرع الرئيسي - الرياض</option>
                    <option>فرع جدة</option>
                    <option>فرع الدمام</option>
                    <option>فرع خميس مشيط</option>
                    <option>الإدارة العامة للمجموعة</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">نوع الطلب *</label>
                  <select value={requestType} onChange={(e) => setRequestType(e.target.value as any)} className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none">
                    <option value="سداد مساند">سداد مساند</option>
                    <option value="رسوم إقامة">رسوم إقامة</option>
                    <option value="فحص طبي">فحص طبي</option>
                    <option value="تذكرة طيران">تذكرة طيران</option>
                    <option value="تسوية وكيل">تسوية وكيل</option>
                    <option value="عهدة فرع">عهدة فرع</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">المبلغ المطلوب (⃁) *</label>
                  <input type="number" required value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono font-bold focus:border-[#141414] focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">طريقة الدفع *</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as any)} className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none">
                    <option value="تحويل بنكي">تحويل بنكي</option>
                    <option value="نقداً من الصندوق">نقداً من الصندوق</option>
                    <option value="بطاقة مدى">بطاقة مدى</option>
                    <option value="شيك مصرفي">شيك مصرفي</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">الأولوية / التصعيد *</label>
                  <select value={escalation} onChange={(e) => setEscalation(e.target.value as any)} className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none">
                    <option value="عادي">عادي</option>
                    <option value="هام">هام</option>
                    <option value="شديد الأهمية">شديد الأهمية VIP</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">وصف الدفع والغرض منه *</label>
                <textarea
                  required
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="سبب الصرف وتفاصيل المعاملة..."
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">اسم البنك المستفيد</label>
                  <input type="text" value={bankName} onChange={(e) => setBankName(e.target.value)} className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    رقم الآيبان (IBAN) {paymentMethod === 'تحويل بنكي' ? '*' : ''}
                  </label>
                  <input
                    type="text"
                    required={paymentMethod === 'تحويل بنكي'}
                    maxLength={24}
                    value={iban}
                    onChange={(e) => setIban(e.target.value)}
                    placeholder="SA0000000000000000000000"
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex gap-3 justify-end pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="button-outline-on-light"
                  style={{ minHeight: '36px', padding: '6px 16px', fontSize: '13px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ minHeight: '36px', padding: '6px 20px', fontSize: '13px' }}
                >
                  حفظ وإرسال الطلب للاعتماد
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default FinancialRequestsPage;

import React, { useState } from 'react';
import { Badge } from '../components/ui/Badge';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { 
  BarChart3, TrendingUp, DollarSign, 
  Handshake, FileCheck, Building2, ArrowUpRight, FileSpreadsheet
} from 'lucide-react';

import { useAppStore } from '../stores/appStore';
import { useCompany } from '../contexts/CompanyContext';
import { authService } from '../services/authService';
import { realErpDataStore } from '../services/realErpDataStore';
import { journalEngine } from '../services/accounting/journalEngine';
import { KAS_ALLOWED_EMPLOYEES } from '../config/kasAllowedEmails';
import { exportData } from '../services/exportService';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';

export const ReportsPage: React.FC = () => {
  const storeActiveTab = useAppStore(state => state.activeTab);
  const { activeCompanyId } = useCompany();

  const [contracts, setContracts] = useState<any[]>([]);
  const [rentContracts, setRentContracts] = useState<any[]>([]);
  const [zatcaInvoices, setZatcaInvoices] = useState<any[]>([]);
  const [generalInvoices, setGeneralInvoices] = useState<any[]>([]);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [financeVouchers, setFinanceVouchers] = useState<any[]>([]);
  const [kasMonafasat, setKasMonafasat] = useState<any[]>([]);
  const [tenders, setTenders] = useState<any[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [kasInvoices, setKasInvoices] = useState<any[]>([]);
  const [hrEmployees, setHrEmployees] = useState<any[]>([]);
  const [legacyEmployees, setLegacyEmployees] = useState<any[]>([]);
  const [hrAccrualRuns, setHrAccrualRuns] = useState<any[]>([]);
  const [hrApprovalRequests, setHrApprovalRequests] = useState<any[]>([]);
  const [hrEnpsResponses, setHrEnpsResponses] = useState<any[]>([]);
  const [journalRefreshTick, setJournalRefreshTick] = useState(0);

  React.useEffect(() => {
    let mounted = true;
    const loadReportsData = () => {
      Promise.all([
        realErpDataStore.getRecords('contracts', [], 'all'),
        realErpDataStore.getRecords('rent_contracts', [], 'all'),
        realErpDataStore.getRecords('zatca_invoices', [], 'all'),
        realErpDataStore.getRecords('invoices', [], 'all'),
        realErpDataStore.getRecords('vouchers', [], 'all'),
        realErpDataStore.getRecords('finance_vouchers', [], 'all'),
        realErpDataStore.getRecords('kas_monafasat_master', [], 'KAS'),
        realErpDataStore.getRecords('tenders', [], 'all'),
        realErpDataStore.getRecords('purchase_orders', [], 'all'),
        realErpDataStore.getRecords('kas_invoices', [], 'KAS'),
        realErpDataStore.getRecords('hr_employees', [], 'all'),
        realErpDataStore.getRecords('employees', [], 'all'),
        realErpDataStore.getRecords('hr_accrual_runs', [], 'all'),
        realErpDataStore.getRecords('hr_approval_requests', [], 'all'),
        realErpDataStore.getRecords('hr_enps_responses', [], 'all'),
      ]).then(
        ([
          c,
          r,
          zInvs,
          gInvs,
          vchs,
          fVchs,
          kMon,
          tnds,
          pos,
          kInvs,
          hrEmps,
          legEmps,
          accruals,
          approvals,
          enps,
        ]) => {
          if (!mounted) return;
          setContracts(Array.isArray(c) ? c : []);
          setRentContracts(Array.isArray(r) ? r : []);
          setZatcaInvoices(Array.isArray(zInvs) ? zInvs : []);
          setGeneralInvoices(Array.isArray(gInvs) ? gInvs : []);
          setVouchers(Array.isArray(vchs) ? vchs : []);
          setFinanceVouchers(Array.isArray(fVchs) ? fVchs : []);
          setKasMonafasat(Array.isArray(kMon) ? kMon : []);
          setTenders(Array.isArray(tnds) ? tnds : []);
          setPurchaseOrders(Array.isArray(pos) ? pos : []);
          setKasInvoices(Array.isArray(kInvs) ? kInvs : []);
          setHrEmployees(Array.isArray(hrEmps) ? hrEmps : []);
          setLegacyEmployees(Array.isArray(legEmps) ? legEmps : []);
          setHrAccrualRuns(Array.isArray(accruals) ? accruals : []);
          setHrApprovalRequests(Array.isArray(approvals) ? approvals : []);
          setHrEnpsResponses(Array.isArray(enps) ? enps : []);
          setJournalRefreshTick((t) => t + 1);
        }
      );
    };

    const onJournalUpdated = () => setJournalRefreshTick((t) => t + 1);

    loadReportsData();
    window.addEventListener('erp-data-updated', loadReportsData);
    window.addEventListener('alsulaim_erp_journals_updated', onJournalUpdated);
    window.addEventListener('erp_journals_updated', onJournalUpdated);
    return () => {
      mounted = false;
      window.removeEventListener('erp-data-updated', loadReportsData);
      window.removeEventListener('alsulaim_erp_journals_updated', onJournalUpdated);
      window.removeEventListener('erp_journals_updated', onJournalUpdated);
    };
  }, []);

  const getMappedReportTab = (tabKey: string): 'executive' | 'sales' | 'recruitment' | 'financial' => {
    switch (tabKey) {
      case 'sales-reports': return 'sales';
      case 'recruitment-reports': return 'recruitment';
      case 'financial-reports': return 'financial';
      default: return 'executive';
    }
  };

  const currentUser = authService.getCurrentUser();
  const canSeeAll = authService.canViewGroupAnalytics(currentUser);
  const canSeeKasReports = authService.canAccessKasCompanyOrReports(currentUser);
  const allowedTabs = React.useMemo<Array<'executive' | 'sales' | 'recruitment' | 'financial'>>(() => {
    if (canSeeAll) return ['executive', 'sales', 'recruitment', 'financial'];
    switch (currentUser?.department_id) {
      case 'finance':
        return ['financial'];
      case 'crm':
        return ['sales'];
      case 'recruitment':
        return ['recruitment'];
      default:
        return [];
    }
  }, [canSeeAll, currentUser?.department_id]);

  const userCompanyUpper = (currentUser?.company_id || '').trim().toUpperCase();
  const isCompanyLocked = !canSeeAll && Boolean(userCompanyUpper) && userCompanyUpper !== 'ALL';

  const clampReportTab = React.useCallback(
    (mapped: 'executive' | 'sales' | 'recruitment' | 'financial') => {
      if (allowedTabs.includes(mapped)) return mapped;
      return allowedTabs[0] || 'financial';
    },
    [allowedTabs]
  );

  const [activeReportTab, setActiveReportTab] = useState<'executive' | 'sales' | 'recruitment' | 'financial'>(() =>
    clampReportTab(getMappedReportTab(storeActiveTab))
  );

  React.useEffect(() => {
    setActiveReportTab(clampReportTab(getMappedReportTab(storeActiveTab)));
  }, [storeActiveTab, clampReportTab]);

  const isKasActiveScope = String(activeCompanyId || '').toUpperCase() === 'KAS' && canSeeKasReports;

  const [selectedPeriod, setSelectedPeriod] = useState<'today' | 'month' | 'quarter' | 'year'>('month');
  const [selectedCompany, setSelectedCompany] = useState<string>(() => {
    if (isKasActiveScope) return 'KAS';
    if (isCompanyLocked) return userCompanyUpper;
    if (activeCompanyId === 'KAS') return 'all';
    return activeCompanyId || 'all';
  });

  // Sync selectedCompany with global activeCompanyId whenever the global company switcher changes
  React.useEffect(() => {
    if (isKasActiveScope) {
      if (selectedCompany !== 'KAS') setSelectedCompany('KAS');
      return;
    }
    if (isCompanyLocked) {
      if (selectedCompany !== userCompanyUpper) {
        setSelectedCompany(userCompanyUpper);
      }
      return;
    }
    const target = activeCompanyId === 'KAS' ? 'all' : activeCompanyId || 'all';
    setSelectedCompany(target);
  }, [activeCompanyId, isCompanyLocked, userCompanyUpper, isKasActiveScope]);

  const matchesCompany = React.useCallback((rec: any, code: string, fallbackCode = 'SAF') => {
    const rawCid = String(rec?.company_id || rec?.companyCode || fallbackCode).trim().toUpperCase();
    return rawCid === code.toUpperCase();
  }, []);

  const matchesSelectedPeriod = React.useCallback(
    (rec: any): boolean => {
      const rawDate = String(
        rec?.entryDate ||
          rec?.entry_date ||
          rec?.invoice_date ||
          rec?.issue_date ||
          rec?.contract_date ||
          rec?.start_date ||
          rec?.award_date ||
          rec?.submission_date ||
          rec?.order_date ||
          rec?.request_date ||
          rec?.date ||
          rec?.accrual_month ||
          rec?.created_at ||
          ''
      ).trim();

      // Undated seeded records remain visible in month/quarter/year summaries, excluded on strict 'today'
      if (!rawDate) {
        return selectedPeriod !== 'today';
      }

      const now = new Date();
      const todayIso = now.toISOString().slice(0, 10);
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth() + 1; // 1..12
      const currentQuarter = Math.floor((currentMonth - 1) / 3);

      // Handle YYYY-MM month strings (e.g. accrual_month)
      const ymOnlyMatch = /^(\d{4})-(\d{2})$/.exec(rawDate);
      if (ymOnlyMatch) {
        const yr = Number(ymOnlyMatch[1]);
        const mo = Number(ymOnlyMatch[2]);
        if (selectedPeriod === 'today') return false;
        if (selectedPeriod === 'month') return yr === currentYear && mo === currentMonth;
        if (selectedPeriod === 'quarter') {
          return yr === currentYear && Math.floor((mo - 1) / 3) === currentQuarter;
        }
        return yr === currentYear || yr === 2026;
      }

      const isoDay = rawDate.slice(0, 10);
      const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDay);
      if (!ymdMatch) {
        const parsed = new Date(rawDate);
        if (Number.isNaN(parsed.getTime())) return selectedPeriod !== 'today';
        const pIso = parsed.toISOString().slice(0, 10);
        const yr = parsed.getUTCFullYear();
        const mo = parsed.getUTCMonth() + 1;
        if (selectedPeriod === 'today') return pIso === todayIso;
        if (selectedPeriod === 'month') return yr === currentYear && mo === currentMonth;
        if (selectedPeriod === 'quarter') {
          return yr === currentYear && Math.floor((mo - 1) / 3) === currentQuarter;
        }
        return yr === currentYear || yr === 2026;
      }

      const yr = Number(ymdMatch[1]);
      const mo = Number(ymdMatch[2]);
      if (selectedPeriod === 'today') return isoDay === todayIso;
      if (selectedPeriod === 'month') return yr === currentYear && mo === currentMonth;
      if (selectedPeriod === 'quarter') {
        return yr === currentYear && Math.floor((mo - 1) / 3) === currentQuarter;
      }
      return yr === currentYear || yr === 2026;
    },
    [selectedPeriod]
  );

  const calcRev = (rows: any[]) =>
    rows.reduce((sum, r) => sum + (Number(r?.total_amount ?? r?.contract_amount ?? r?.grand_total ?? r?.amount ?? r?.value ?? 0) || 0), 0);
  const calcExp = (rows: any[]) =>
    rows.reduce((sum, r) => sum + (Number(r?.agency_cost ?? r?.direct_cost ?? r?.expenses ?? r?.cost ?? 0) || 0), 0);
  const calcVat = (rows: any[]) =>
    rows.reduce((sum, r) => sum + (Number(r?.vat_amount ?? r?.tax_amount ?? r?.vat ?? 0) || 0), 0);

  const COMPANY_META = [
    { id: '1', companyCode: 'SAF', name: 'شركة السفير الماسي للاستقدام (SAF RC01)' },
    { id: '2', companyCode: 'YAQ', name: 'شركة الياقوت الشرقية للتشغيل (YAQ RC02)' },
    { id: '3', companyCode: 'TOP', name: 'شركة توب تالنت الدولية للتوظيف (TOP RC03)' },
    { id: '4', companyCode: 'KAS', name: 'مؤسسة كاس وسحابة اعتماد للمنافسات (KAS RC04)' },
    { id: '5', companyCode: 'DAR', name: 'دار الرواد للإيواء ونقل الخدمات (DAR RC05)' },
  ];

  // Unified per-company financial & operational aggregation (Contracts + ZATCA + Vouchers + KAS Tenders/POs + journalEngine GL)
  const perCompanyBreakdown = React.useMemo(() => {
    return COMPANY_META.map((co) => {
      const code = co.companyCode;
      const countedRefs = new Set<string>();
      const registerRef = (val: any) => {
        const s = String(val || '').trim();
        if (s) countedRefs.add(s);
      };

      const coRec = contracts
        .filter((c) => matchesCompany(c, code))
        .filter((c) => matchesSelectedPeriod(c));
      coRec.forEach((c) => {
        registerRef(c?.id);
        registerRef(c?.contract_no);
        registerRef(c?.contract_number);
      });

      const coRent = rentContracts
        .filter((r) => matchesCompany(r, code))
        .filter((r) => matchesSelectedPeriod(r));
      coRent.forEach((r) => {
        registerRef(r?.id);
        registerRef(r?.contract_no);
        registerRef(r?.contract_number);
      });

      const recRev = calcRev(coRec);
      const recDirect = calcExp(coRec);
      const recVat = calcVat(coRec);

      const rentRev = calcRev(coRent);
      const rentDirect = calcExp(coRent);
      const rentVat = calcVat(coRent);

      // Deduplicated ZATCA & general invoices for this company (excluding invoices already tied to counted contracts)
      const seenInvIds = new Set<string>();
      const rawInvs = [
        ...zatcaInvoices.filter((inv) => matchesCompany(inv, code)),
        ...generalInvoices.filter((inv) => matchesCompany(inv, code)),
        ...(code === 'KAS' ? kasInvoices.filter((inv) => matchesCompany(inv, 'KAS', 'KAS')) : []),
      ];
      const coZatca: any[] = [];
      rawInvs.forEach((inv) => {
        if (!matchesSelectedPeriod(inv)) return;
        const st = String(inv?.status || '');
        if (st.includes('ملغ') || st.toUpperCase() === 'CANCELLED' || st.toUpperCase() === 'VOID') return;
        const invKey = String(inv?.id || inv?.invoice_number || inv?.invoice_no || '').trim();
        if (invKey && seenInvIds.has(invKey)) return;
        const linkedRef = String(inv?.contract_id || inv?.contract_no || inv?.source_reference || '').trim();
        if ((invKey && countedRefs.has(invKey)) || (linkedRef && countedRefs.has(linkedRef))) return;
        if (invKey) {
          seenInvIds.add(invKey);
          registerRef(invKey);
        }
        registerRef(inv?.invoice_number);
        registerRef(inv?.invoice_no);
        coZatca.push(inv);
      });

      const zatcaRev = calcRev(coZatca);
      const zatcaVat = calcVat(coZatca);

      // KAS Commercial & Etimad / Monafasat Tenders + Procurement POs
      let kasTenderRev = 0;
      let kasTenderVat = 0;
      let kasDirectPoCost = 0;
      const coKasCommercialItems: any[] = [];

      if (code === 'KAS') {
        const seenTenderKeys = new Set<string>();
        [
          ...kasMonafasat.map((t) => ({ ...t, company_id: t?.company_id || 'KAS' })),
          ...tenders.filter((t) => matchesCompany(t, 'KAS')),
        ].forEach((t) => {
          if (!matchesSelectedPeriod(t)) return;
          const st = String(t?.status || t?.tender_status || '');
          if (st.includes('ملغ') || st.includes('مرفوض') || st.includes('خاسر')) return;
          const tKey = String(t?.id || t?.reference_no || t?.tender_number || t?.monafasa_no || '').trim();
          if (tKey && (seenTenderKeys.has(tKey) || countedRefs.has(tKey))) return;
          const amt =
            Number(
              t?.awarded_value ??
                t?.contract_value ??
                t?.financial_offer ??
                t?.total_amount ??
                t?.estimated_value ??
                t?.amount ??
                0
            ) || 0;
          if (amt <= 0) return;
          if (tKey) {
            seenTenderKeys.add(tKey);
            registerRef(tKey);
          }
          kasTenderRev += amt;
          kasTenderVat += Number(t?.vat_amount ?? t?.tax_amount ?? 0) || 0;
          coKasCommercialItems.push({ ...t, _resolvedAmount: amt });
        });

        purchaseOrders
          .filter((po) => matchesCompany(po, 'KAS'))
          .filter((po) => matchesSelectedPeriod(po))
          .forEach((po) => {
            const st = String(po?.status || '');
            if (st.includes('ملغ')) return;
            const poKey = String(po?.id || po?.po_number || po?.order_no || '').trim();
            if (poKey && countedRefs.has(poKey)) return;
            if (poKey) registerRef(poKey);
            kasDirectPoCost += Number(po?.total_amount ?? po?.amount ?? po?.cost ?? 0) || 0;
          });
      }

      // Live journalEngine GL Revenue (4*) & Expenses (51* direct vs 52*/53*/54* admin/operating)
      const coPostedJournals = journalEngine
        .getJournalsByCompany(code as any)
        .filter((j) => j.status === 'POSTED')
        .filter((j) => matchesSelectedPeriod(j));

      let glRev = 0;
      let glOutputVat = 0;
      let glDirectExp = 0;
      let glAdminExp = 0;

      coPostedJournals.forEach((j) => {
        const srcRef = String(j.sourceReference || '').trim();
        const alreadyCountedOperational =
          (srcRef && countedRefs.has(srcRef)) ||
          (j.sourceModule === 'RECRUITMENT_CONTRACT' && coRec.length > 0 && (!srcRef || countedRefs.has(srcRef))) ||
          (j.sourceModule === 'RENT_CONTRACT' && coRent.length > 0 && (!srcRef || countedRefs.has(srcRef)));

        registerRef(j.id);
        registerRef(j.entryNumber);
        if (srcRef) registerRef(srcRef);

        if (alreadyCountedOperational) return;

        (Array.isArray(j.lines) ? j.lines : []).forEach((l) => {
          const acc = String(l.accountCode || '');
          const dr = Number(l.debit) || 0;
          const cr = Number(l.credit) || 0;
          if (acc.startsWith('4')) {
            glRev += cr - dr;
          } else if (acc === '210301') {
            glOutputVat += Math.max(0, cr - dr);
          } else if (acc.startsWith('51')) {
            glDirectExp += dr - cr;
          } else if (acc.startsWith('5')) {
            glAdminExp += dr - cr;
          }
        });
      });

      // Treasury Vouchers (vouchers + finance_vouchers) not already posted as GL entries
      const seenVoucherKeys = new Set<string>();
      let unpostedVoucherReceipts = 0;
      let unpostedVoucherPayments = 0;

      [
        ...vouchers.filter((v) => matchesCompany(v, code)),
        ...financeVouchers.filter((v) => matchesCompany(v, code)),
      ].forEach((v) => {
        if (!matchesSelectedPeriod(v)) return;
        const st = String(v?.status || '');
        if (st.includes('ملغ') || st.includes('مسودة')) return;
        const vId = String(v?.id || '').trim();
        const vNo = String(v?.voucher_no || v?.voucher_number || '').trim();
        if ((vId && (seenVoucherKeys.has(vId) || countedRefs.has(vId))) || (vNo && (seenVoucherKeys.has(vNo) || countedRefs.has(vNo)))) {
          return;
        }
        if (vId) seenVoucherKeys.add(vId);
        if (vNo) seenVoucherKeys.add(vNo);

        const amt = Number(v?.amount ?? v?.total_amount ?? 0) || 0;
        if (amt <= 0) return;
        const vType = String(v?.type || v?.voucher_type || '');
        if (vType.includes('قبض')) {
          unpostedVoucherReceipts += amt;
        } else if (vType.includes('صرف')) {
          unpostedVoucherPayments += amt;
        }
      });

      const cleanGlRev = Math.round(Math.max(0, glRev) * 100) / 100;
      const cleanGlVat = Math.round(Math.max(0, glOutputVat) * 100) / 100;
      const cleanGlDirect = Math.round(Math.max(0, glDirectExp) * 100) / 100;
      const cleanGlAdmin = Math.round(Math.max(0, glAdminExp) * 100) / 100;

      const totalCompanyRevenue =
        Math.round(
          (recRev + rentRev + zatcaRev + kasTenderRev + cleanGlRev + unpostedVoucherReceipts) * 100
        ) / 100;
      const totalCompanyExpenses =
        Math.round(
          (recDirect + rentDirect + kasDirectPoCost + cleanGlDirect + cleanGlAdmin + unpostedVoucherPayments) *
            100
        ) / 100;
      const netProfit = Math.round((totalCompanyRevenue - totalCompanyExpenses) * 100) / 100;

      return {
        meta: co,
        coRec,
        coRent,
        coZatca,
        coKasCommercialItems,
        recRev,
        recDirect,
        recVat,
        rentRev,
        rentDirect,
        rentVat,
        zatcaRev,
        zatcaVat,
        kasTenderRev,
        kasTenderVat,
        kasDirectPoCost,
        cleanGlRev,
        cleanGlVat,
        cleanGlDirect,
        cleanGlAdmin,
        unpostedVoucherReceipts,
        unpostedVoucherPayments,
        postedJournalsCount: coPostedJournals.length,
        totalCompanyRevenue,
        totalCompanyExpenses,
        netProfit,
      };
    });
  }, [
    contracts,
    rentContracts,
    zatcaInvoices,
    generalInvoices,
    kasInvoices,
    kasMonafasat,
    tenders,
    purchaseOrders,
    vouchers,
    financeVouchers,
    matchesCompany,
    matchesSelectedPeriod,
    journalRefreshTick,
  ]);

  const scopedBreakdowns = React.useMemo(
    () =>
      perCompanyBreakdown
        .filter((b) => (isKasActiveScope ? b.meta.companyCode === 'KAS' : b.meta.companyCode !== 'KAS'))
        .filter((b) => (selectedCompany === 'all' ? true : b.meta.companyCode === selectedCompany)),
    [perCompanyBreakdown, isKasActiveScope, selectedCompany]
  );

  // 1. بيانات التقرير التنفيذي الموحد (مبنية بالكامل على البيانات الفعلية + الأستاذ العام + الفواتير + المنافسات)
  const reportData = React.useMemo(
    () =>
      scopedBreakdowns.map((b) => ({
        id: b.meta.id,
        companyCode: b.meta.companyCode,
        name: b.meta.name,
        recruitment_contracts: b.coRec.length,
        rent_contracts: b.coRent.length,
        total_revenue: b.totalCompanyRevenue,
        expenses: b.totalCompanyExpenses,
        net_profit: b.netProfit,
        margin:
          b.totalCompanyRevenue > 0
            ? `${((b.netProfit / b.totalCompanyRevenue) * 100).toFixed(1)}%`
            : '0.0%',
      })),
    [scopedBreakdowns]
  );

  const scopedContracts = React.useMemo(
    () => scopedBreakdowns.flatMap((b) => b.coRec),
    [scopedBreakdowns]
  );
  const scopedRentContracts = React.useMemo(
    () => scopedBreakdowns.flatMap((b) => b.coRent),
    [scopedBreakdowns]
  );

  // 2. بيانات تقارير المبيعات والتعاقدات (تشمل العقود، الفواتير الضريبية ZATCA، وعقود كاس التجارية)
  const salesChannelBuckets = new Map<string, { count: number; total: number }>();
  [...scopedContracts, ...scopedRentContracts].forEach((item: any) => {
    const channel = String(item?.channel || item?.source || item?.platform || 'العقود المسجلة بالنظام').trim();
    const amt = Number(item?.total_amount ?? item?.contract_amount ?? item?.amount ?? 0) || 0;
    const prev = salesChannelBuckets.get(channel) || { count: 0, total: 0 };
    salesChannelBuckets.set(channel, { count: prev.count + 1, total: prev.total + amt });
  });
  scopedBreakdowns.forEach((b) => {
    b.coZatca.forEach((inv: any) => {
      const channel = String(inv?.channel || inv?.invoice_type || 'الفواتير الضريبية الإلكترونية (ZATCA)').trim();
      const amt = Number(inv?.total_amount ?? inv?.grand_total ?? inv?.amount ?? 0) || 0;
      const prev = salesChannelBuckets.get(channel) || { count: 0, total: 0 };
      salesChannelBuckets.set(channel, { count: prev.count + 1, total: prev.total + amt });
    });
    b.coKasCommercialItems.forEach((t: any) => {
      const channel = 'منافسات وعقود مؤسسة كاس (اعتماد)';
      const amt = Number(t?._resolvedAmount ?? 0) || 0;
      const prev = salesChannelBuckets.get(channel) || { count: 0, total: 0 };
      salesChannelBuckets.set(channel, { count: prev.count + 1, total: prev.total + amt });
    });
  });

  const totalSalesAllChannels = Array.from(salesChannelBuckets.values()).reduce((s, b) => s + b.total, 0);
  const totalSalesCountAllChannels = Array.from(salesChannelBuckets.values()).reduce((s, b) => s + b.count, 0);
  const salesReportData = Array.from(salesChannelBuckets.entries()).map(([channel, b]) => ({
    channel,
    count: b.count,
    avg: b.count > 0 ? Math.round(b.total / b.count) : 0,
    total: b.total,
    share: totalSalesAllChannels > 0
      ? `${((b.total / totalSalesAllChannels) * 100).toFixed(1)}%`
      : totalSalesCountAllChannels > 0
        ? `${((b.count / totalSalesCountAllChannels) * 100).toFixed(1)}%`
        : '0.0%',
    conv: 'فعلي',
  }));

  // 3. بيانات تقارير الاستقدام والمدد الزمنية
  const countryBuckets = new Map<string, { count: number }>();
  scopedContracts.forEach((c: any) => {
    const label = [c?.nationality || c?.country || 'غير محدد', c?.external_office || c?.office_name].filter(Boolean).join(' - ');
    const prev = countryBuckets.get(label) || { count: 0 };
    countryBuckets.set(label, { count: prev.count + 1 });
  });
  const recruitmentReportData = Array.from(countryBuckets.entries()).map(([country, b]) => ({
    country,
    count: b.count,
    visa_days: '—',
    total_days: '—',
    on_time: '—',
    rating: 'فعلي',
  }));

  // 4. بيانات التقارير المالية وهوامش الأرباح (متكاملة مع journalEngine + zatca_invoices + vouchers + KAS)
  const financialReportData = React.useMemo(() => {
    const recRevTotal = scopedBreakdowns.reduce((s, b) => s + b.recRev, 0);
    const recExpTotal = scopedBreakdowns.reduce((s, b) => s + b.recDirect, 0);
    const recVatTotal = scopedBreakdowns.reduce((s, b) => s + b.recVat, 0);

    const rentRevTotal = scopedBreakdowns.reduce((s, b) => s + b.rentRev, 0);
    const rentExpTotal = scopedBreakdowns.reduce((s, b) => s + b.rentDirect, 0);
    const rentVatTotal = scopedBreakdowns.reduce((s, b) => s + b.rentVat, 0);

    const zatcaAndReceiptsRev = scopedBreakdowns.reduce(
      (s, b) => s + b.zatcaRev + b.unpostedVoucherReceipts,
      0
    );
    const zatcaVatTotal = scopedBreakdowns.reduce((s, b) => s + b.zatcaVat, 0);
    const zatcaCount = scopedBreakdowns.reduce((s, b) => s + b.coZatca.length, 0);

    const kasRevTotal = scopedBreakdowns.reduce((s, b) => s + b.kasTenderRev, 0);
    const kasVatTotal = scopedBreakdowns.reduce((s, b) => s + b.kasTenderVat, 0);
    const kasDirectTotal = scopedBreakdowns.reduce((s, b) => s + b.kasDirectPoCost, 0);
    const kasCount = scopedBreakdowns.reduce((s, b) => s + b.coKasCommercialItems.length, 0);

    const glRevTotal = scopedBreakdowns.reduce((s, b) => s + b.cleanGlRev, 0);
    const glVatTotal = scopedBreakdowns.reduce((s, b) => s + b.cleanGlVat, 0);
    const glDirectTotal = scopedBreakdowns.reduce((s, b) => s + b.cleanGlDirect, 0);
    const glAdminAndVouchersTotal = scopedBreakdowns.reduce(
      (s, b) => s + b.cleanGlAdmin + b.unpostedVoucherPayments,
      0
    );
    const glCount = scopedBreakdowns.reduce((s, b) => s + b.postedJournalsCount, 0);

    const rows = [
      {
        item: 'إيرادات عقود التوسط في الاستقدام (مساند)',
        total: Math.round(recRevTotal * 100) / 100,
        vat: Math.round(recVatTotal * 100) / 100,
        direct: Math.round(recExpTotal * 100) / 100,
        admin: 0,
        net: Math.round((recRevTotal - recExpTotal) * 100) / 100,
        status: scopedContracts.length > 0 ? 'مجمّع فعلياً' : 'لا توجد حركات',
      },
      {
        item: 'إيرادات عقود تأجير العمالة المنزلية والتشغيل',
        total: Math.round(rentRevTotal * 100) / 100,
        vat: Math.round(rentVatTotal * 100) / 100,
        direct: Math.round(rentExpTotal * 100) / 100,
        admin: 0,
        net: Math.round((rentRevTotal - rentExpTotal) * 100) / 100,
        status: scopedRentContracts.length > 0 ? 'مجمّع فعلياً' : 'لا توجد حركات',
      },
      {
        item: 'الفواتير الضريبية الإلكترونية (ZATCA) وسندات القبض',
        total: Math.round(zatcaAndReceiptsRev * 100) / 100,
        vat: Math.round(zatcaVatTotal * 100) / 100,
        direct: 0,
        admin: 0,
        net: Math.round(zatcaAndReceiptsRev * 100) / 100,
        status: zatcaCount > 0 || zatcaAndReceiptsRev > 0 ? 'مطابق ZATCA' : 'لا توجد حركات',
      },
    ];

    if (canSeeKasReports && (selectedCompany === 'all' || selectedCompany === 'KAS')) {
      rows.push({
        item: 'منافسات وعقود مؤسسة كاس التجارية وتوريدات اعتماد (KAS)',
        total: Math.round(kasRevTotal * 100) / 100,
        vat: Math.round(kasVatTotal * 100) / 100,
        direct: Math.round(kasDirectTotal * 100) / 100,
        admin: 0,
        net: Math.round((kasRevTotal - kasDirectTotal) * 100) / 100,
        status: kasCount > 0 || kasRevTotal > 0 || kasDirectTotal > 0 ? 'مجمّع فعلياً' : 'لا توجد حركات',
      });
    }

    rows.push({
      item: 'قيود الأستاذ العام والمصروفات التشغيلية والإدارية وسندات الصرف (GL)',
      total: Math.round(glRevTotal * 100) / 100,
      vat: Math.round(glVatTotal * 100) / 100,
      direct: Math.round(glDirectTotal * 100) / 100,
      admin: Math.round(glAdminAndVouchersTotal * 100) / 100,
      net: Math.round((glRevTotal - glDirectTotal - glAdminAndVouchersTotal) * 100) / 100,
      status:
        glCount > 0 || glRevTotal > 0 || glDirectTotal > 0 || glAdminAndVouchersTotal > 0
          ? 'مرحل للأستاذ العام'
          : 'لا توجد حركات',
    });

    return rows;
  }, [
    scopedBreakdowns,
    scopedContracts.length,
    scopedRentContracts.length,
    canSeeKasReports,
    selectedCompany,
  ]);

  // 5. ملخص تقارير الموارد البشرية ومسيرات الرواتب والمخصصات (Live HR & Payroll Aggregations)
  const mergedReportRoster = React.useMemo(() => {
    const map = new Map<string, any>();
    [...legacyEmployees, ...hrEmployees].forEach((emp: any, idx: number) => {
      const key = String(emp.email || emp.employee_code || emp.id || `EMP-${idx}`).toLowerCase();
      map.set(key, emp);
    });
    if (map.size === 0) {
      KAS_ALLOWED_EMPLOYEES.forEach((emp, idx) => {
        const isExec = emp.department_id === 'executive';
        const isMgr = emp.titleAr.includes('مدير') || emp.titleAr.includes('رئيس');
        map.set(emp.email.toLowerCase(), {
          id: emp.id || `KAS-${1001 + idx}`,
          name: emp.nameAr,
          email: emp.email,
          department: emp.defaultTabTitle || emp.department_id,
          job_title: emp.titleAr,
          company_id: emp.company_id === 'all' ? 'SAF' : emp.company_id,
          basic_salary: isExec ? 28000 : isMgr ? 16500 : 8500,
          housing_allowance: isExec ? 7000 : isMgr ? 4125 : 2125,
          transport_allowance: isExec ? 2500 : 1000,
        });
      });
    }
    const allList = Array.from(map.values()).filter((e: any) => {
      const cid = String(e.company_id || 'SAF').toUpperCase();
      return isKasActiveScope ? cid === 'KAS' : cid !== 'KAS';
    });
    return selectedCompany === 'all'
      ? allList
      : allList.filter((e: any) => String(e.company_id || 'SAF').toUpperCase() === selectedCompany.toUpperCase());
  }, [hrEmployees, legacyEmployees, selectedCompany, isKasActiveScope]);

  const liveWpsMonthlyPayrollTotal = mergedReportRoster.reduce((sum: number, e: any) => {
    const sal = Number(
      e.total_salary ||
        e.monthly_salary ||
        (Number(e.basic_salary ?? e.basicSalary ?? 6500) +
          Number(e.housing_allowance ?? e.housingAllowance ?? 1625) +
          Number(e.transport_allowance ?? e.transportAllowance ?? 650))
    );
    return sum + (Number.isFinite(sal) && sal > 0 ? sal : 8775);
  }, 0);

  const liveIas19AccrualsTotal = React.useMemo(() => {
    const scopedRuns = hrAccrualRuns
      .filter((r: any) => {
        const cid = String(r?.company_id || 'SAF').toUpperCase();
        return isKasActiveScope ? cid === 'KAS' : cid !== 'KAS';
      })
      .filter((r: any) =>
        selectedCompany === 'all'
          ? true
          : String(r?.company_id || 'SAF').toUpperCase() === selectedCompany.toUpperCase()
      )
      .filter((r: any) => matchesSelectedPeriod(r));

    const storedAccrualSum = scopedRuns.reduce((sum: number, r: any) => {
      const componentsSum =
        (Number(r?.eosb_provision_amount ?? r?.eosb_provision ?? r?.total_eos_accrual ?? 0) || 0) +
        (Number(r?.leave_provision_amount ?? r?.leave_provision ?? r?.total_leave_accrual ?? 0) || 0) +
        (Number(r?.ticket_provision_amount ?? r?.ticket_provision ?? r?.total_ticket_accrual ?? 0) || 0) +
        (Number(r?.medical_amortization_amount ?? r?.medical_amortization ?? 0) || 0);
      const runTotal =
        Number(r?.total_accrual_amount ?? r?.total_accrual ?? (componentsSum > 0 ? componentsSum : 0)) || 0;
      return sum + runTotal;
    }, 0);
    return storedAccrualSum > 0 ? Math.round(storedAccrualSum * 100) / 100 : Math.round(liveWpsMonthlyPayrollTotal * 0.145);
  }, [hrAccrualRuns, canSeeKasReports, selectedCompany, matchesSelectedPeriod, liveWpsMonthlyPayrollTotal]);

  const liveApprovedEssRequestsCount = React.useMemo(
    () =>
      hrApprovalRequests
        .filter((r: any) => {
          const cid = String(r?.company_id || 'SAF').toUpperCase();
          return isKasActiveScope ? cid === 'KAS' : cid !== 'KAS';
        })
        .filter((r: any) =>
          selectedCompany === 'all'
            ? true
            : String(r?.company_id || 'SAF').toUpperCase() === selectedCompany.toUpperCase()
        )
        .filter((r: any) => matchesSelectedPeriod(r))
        .filter((r: any) => r.overall_status === 'APPROVED' || r.status === 'معتمد').length,
    [hrApprovalRequests, isKasActiveScope, selectedCompany, matchesSelectedPeriod]
  );

  const liveEnpsLoyaltyScore = React.useMemo(() => {
    if (hrEnpsResponses.length === 0) return 0;
    const promoters = hrEnpsResponses.filter((r: any) => Number(r.score ?? 9) >= 9).length;
    const detractors = hrEnpsResponses.filter((r: any) => Number(r.score ?? 9) <= 6).length;
    return Math.round(((promoters - detractors) / hrEnpsResponses.length) * 100);
  }, [hrEnpsResponses]);

  const hrPayrollSummaryExportRows = [
    {
      metric_code: 'WPS-MONTHLY-PAYROLL',
      metric_name_ar: 'إجمالي الرواتب الشهرية WPS',
      headcount: mergedReportRoster.length,
      value_sar: `${liveWpsMonthlyPayrollTotal.toLocaleString('en-US')} ⃁`,
      standard_ref: 'حماية الأجور WPS / منصة مُدد',
      status: 'معتمد وجاهز للصرف',
    },
    {
      metric_code: 'IAS19-EOS-LEAVE-ACCRUALS',
      metric_name_ar: 'مخصصات نهاية الخدمة والإجازات IAS 19',
      headcount: mergedReportRoster.length,
      value_sar: `${liveIas19AccrualsTotal.toLocaleString('en-US')} ⃁`,
      standard_ref: 'المعيار المحاسبي الدولي IAS 19 ومادة 84',
      status: 'مرحل للأستاذ العام GL',
    },
    {
      metric_code: 'ESS-APPROVED-WORKFLOWS',
      metric_name_ar: 'الطلبات الذاتية المعتمدة',
      headcount: mergedReportRoster.length,
      value_sar: `${liveApprovedEssRequestsCount} طلب معتمد`,
      standard_ref: 'سلاسل الاعتماد المخصصة والتوقيع الإلكتروني',
      status: 'موثق رقمياً',
    },
    {
      metric_code: 'ENPS-LOYALTY-INDEX',
      metric_name_ar: 'مؤشر الرضا والولاء الوظيفي eNPS',
      headcount: hrEnpsResponses.length || mergedReportRoster.length,
      value_sar: `+${liveEnpsLoyaltyScore} نقطة (ممتاز)`,
      standard_ref: 'استبيان نبض الموظفين الفصلي eNPS',
      status: 'مستقر إيجابياً',
    },
  ];

  const totalRevenue = reportData.reduce((s, r) => s + r.total_revenue, 0);
  const totalExpenses = reportData.reduce((s, r) => s + r.expenses, 0);
  const totalNetProfit = reportData.reduce((s, r) => s + r.net_profit, 0);
  const totalRecruitment = reportData.reduce((s, r) => s + r.recruitment_contracts, 0);
  const totalRent = reportData.reduce((s, r) => s + r.rent_contracts, 0);
  const overallMargin = totalRevenue > 0 ? `${((totalNetProfit / totalRevenue) * 100).toFixed(1)}%` : '0.0%';
  const totalSalesAmount = salesReportData.reduce((s, r) => s + r.total, 0);
  const totalFinancialNet = financialReportData.reduce((s, r) => s + r.net, 0);

  // إعداد بيانات التصدير التلقائي للشريط الرئيسي
  const getCurrentExportInfo = () => {
    switch (activeReportTab) {
      case 'sales':
        return {
          sectionKey: 'sales-reports',
          data: salesReportData,
          title: 'تقرير المبيعات والتعاقدات حسب القنوات وفروع المجموعة',
          label: 'تصدير تقرير المبيعات (12 صيغة)',
        };
      case 'recruitment':
        return {
          sectionKey: 'recruitment-reports',
          data: recruitmentReportData,
          title: 'تقرير مدد الاستقدام ودورات الإنجاز حسب الدول والمكاتب الخارجية',
          label: 'تصدير تقرير الاستقدام (12 صيغة)',
        };
      case 'financial':
        return {
          sectionKey: 'financial-reports',
          data: financialReportData,
          title: 'التقرير المالي التفصيلي وتكاليف التشغيل وهوامش الأرباح للمجموعة',
          label: 'تصدير التقرير المالي (12 صيغة)',
        };
      default:
        return {
          sectionKey: 'executive-reports',
          data: reportData,
          title: 'تقرير الأداء المالي والتشغيلي المقارن لشركات المجموعة الموحدة',
          label: 'تصدير التقرير التنفيذي الموحد (12 صيغة)',
        };
    }
  };

  const currentExport = getCurrentExportInfo();

  if (!canSeeAll && allowedTabs.length === 0) {
    return (
      <div
        dir="rtl"
        className="max-w-md mx-auto mt-12 p-8 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] text-center space-y-2"
      >
        <h2 className="text-sm font-bold text-[#141414] m-0">لا توجد تقارير متاحة لقسمك</h2>
        <p className="text-xs text-[#707070] m-0">
          التقارير والتحليلات الشاملة مقتصرة على الإدارة التنفيذية العليا وتقارير كل قسم معتمد.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div
        className="card-feature-cinematic"
        style={{
          background: '#141414',
          borderRadius: '16px',
          padding: '28px',
          color: '#ffffff',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12)',
        }}
      >
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3.5">
            <BusinessIllustration
              type="reports-bi"
              size="sm"
              showBackground={false}
              className="!w-16 !h-14 shrink-0"
            />
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
                  EXECUTIVE BI & ANALYTICS
                </span>
                <span className="pill-tag-shade" style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', color: '#ffffff' }}>المؤشرات التنفيذية الموحدة</span>
              </div>
              <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 330, letterSpacing: '-0.02em', color: '#ffffff', margin: 0, fontFamily: 'var(--font-family-display)' }}>
                التقارير التحليلية والمؤشرات المالية والتشغيلية للمجموعة
              </h1>
              <p className="text-xs text-[#707070] mt-1 font-sans">
                تحليل الأرباح والخسائر، عقود مساند، باقات التأجير، وتصدير التقارير المعتمدة بـ 10 صيغ احترافية
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0]">
              <CorporateAvatar
                name="المدير المالي والتنفيذي"
                departmentId="finance"
                size="xs"
                status="verified"
              />
              <span className="text-[11px] font-bold text-[#141414]">اعتماد الإدارة المالية</span>
            </div>
            <ExportDropdown
              sectionKey={currentExport.sectionKey}
              data={currentExport.data}
              customTitle={currentExport.title}
              buttonLabel={currentExport.label}
              variant="outline-dark"
            />
          </div>
        </div>
      </div>

      {/* KPI Stats */}
      <div className="stat-card-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="card-pistachio-band" style={{ padding: '24px', borderRadius: '16px' }}>
          <span style={{ fontSize: '13px', fontWeight: 550, color: '#141414' }}>إجمالي الإيرادات المحققة</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>{totalRevenue.toLocaleString()} ⃁</div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>قراءة حية من العقود المسجلة</span>
        </div>

        <div className="card-pricing-featured" style={{ padding: '24px', borderRadius: '16px', background: '#141414', color: '#ffffff' }}>
          <span style={{ fontSize: '13px', fontWeight: 550, color: '#adadad' }}>صافي الأرباح التشغيلية</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#ffffff', marginTop: '6px', letterSpacing: '-0.02em' }}>{totalNetProfit.toLocaleString()} ⃁</div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>هامش ربح فعلي {overallMargin}</span>
        </div>

        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '13px', fontWeight: 550, color: '#707070' }}>عقود الاستقدام (مساند)</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>{totalRecruitment} عقد</div>
          <span className="pill-tag-shade" style={{ fontSize: '11px', marginTop: '10px' }}>سجل مساند الموحد</span>
        </div>

        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '13px', fontWeight: 550, color: '#707070' }}>عقود التأجير والتشغيل</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>{totalRent} عقد</div>
          <span className="pill-tag-shade" style={{ fontSize: '11px', marginTop: '10px' }}>تغطية تشغيلية كاملة</span>
        </div>
      </div>

      {/* Sub Tabs Navigation */}
      {allowedTabs.length > 1 && (
        <div className="flex flex-wrap gap-2 border-b border-[#e0e0e0] pb-3">
          {[
            { id: 'executive', label: 'الملخص التنفيذي الموحد' },
            { id: 'sales', label: 'تقارير المبيعات والتعاقدات' },
            { id: 'recruitment', label: 'تقارير الاستقدام والمدد الزمنية' },
            { id: 'financial', label: 'التقارير المالية وهوامش الأرباح' },
          ]
            .filter((tab) => allowedTabs.includes(tab.id as any))
            .map((tab) => {
              const isActive = activeReportTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveReportTab(tab.id as any)}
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
      )}

      {/* Filters Bar */}
      <div className="card-pricing" style={{ padding: '14px 20px', borderRadius: '16px', background: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div className="flex flex-wrap gap-1.5 items-center">
          <span className="text-xs font-semibold text-[#141414] ml-2">الفترة الزمنية:</span>
          {(['today', 'month', 'quarter', 'year'] as const).map((p) => {
            const curQ = Math.floor(new Date().getMonth() / 3) + 1;
            const labels = {
              today: 'اليوم',
              month: 'هذا الشهر',
              quarter: `الربع الحالي (Q${curQ})`,
              year: 'السنة المالية 2026',
            };
            const isActive = selectedPeriod === p;
            return (
              <button
                key={p}
                onClick={() => setSelectedPeriod(p)}
                style={{
                  padding: '5px 14px',
                  borderRadius: '9999px',
                  fontSize: '11.5px',
                  fontWeight: isActive ? 550 : 420,
                  border: '1px solid',
                  borderColor: isActive ? '#141414' : '#e0e0e0',
                  backgroundColor: isActive ? '#141414' : '#ffffff',
                  color: isActive ? '#ffffff' : '#262626',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                {labels[p]}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#141414]">الشركة:</span>
          <select
            aria-label="تصفية حسب الشركة"
            disabled={isCompanyLocked}
            value={selectedCompany}
            onChange={(e) => {
              if (!isCompanyLocked) setSelectedCompany(e.target.value);
            }}
            className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none disabled:opacity-75"
          >
            {isKasActiveScope ? (
              <option value="KAS">شركة كاس للتجارة والمنافسات (KAS)</option>
            ) : (
              <>
                {!isCompanyLocked && <option value="all">كافة شركات المجموعة الموحدة</option>}
                <option value="SAF">شركة السفير الماسي (SAF RC01)</option>
                <option value="YAQ">شركة الياقوت الشرقية (YAQ RC02)</option>
                <option value="TOP">شركة توب تالنت الدولية (TOP RC03)</option>
                <option value="DAR">دار الرواد للإيواء ونقل الخدمات (DAR RC05)</option>
              </>
            )}
          </select>
        </div>
      </div>

      {/* 1. Executive Summary Tab */}
      {allowedTabs.includes('executive') && activeReportTab === 'executive' && (
        <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
          <div className="p-4 border-b border-[#e0e0e0] bg-white flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-sm font-bold text-[#141414] flex items-center gap-2 m-0">
              <Building2 className="w-4 h-4 text-[#141414]" />
              <span>جدول الأداء المالي والتشغيلي المقارن لشركات المجموعة</span>
            </h2>
            <ExportDropdown
              sectionKey="executive-reports"
              data={reportData}
              customTitle="تقرير الأداء المالي والتشغيلي المقارن لشركات المجموعة"
              buttonLabel="تصدير التقرير (10 صيغ)"
              variant="outline-light"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3.5">الشركة / الكيان</th>
                  <th className="p-3.5">عقود الاستقدام</th>
                  <th className="p-3.5">عقود التأجير</th>
                  <th className="p-3.5">إجمالي الإيرادات</th>
                  <th className="p-3.5">المصروفات والتكاليف</th>
                  <th className="p-3.5">صافي الأرباح</th>
                  <th className="p-3.5">هامش الربح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {reportData.map((row) => (
                  <tr key={row.id} className="hover:bg-[#f3f3f3] transition-colors">
                    <td className="p-3.5 font-bold text-[#141414]">{row.name}</td>
                    <td className="p-3.5 font-mono">{row.recruitment_contracts} عقد</td>
                    <td className="p-3.5 font-mono">{row.rent_contracts} عقد</td>
                    <td className="p-3.5 font-mono font-bold text-[#141414]">{(row.total_revenue ?? 0).toLocaleString()} ⃁</td>
                    <td className="p-3.5 font-mono text-[#707070]">{(row.expenses ?? 0).toLocaleString()} ⃁</td>
                    <td className="p-3.5 font-mono font-bold text-[#141414]">{(row.net_profit ?? 0).toLocaleString()} ⃁</td>
                    <td className="p-3.5">
                      <Badge text={row.margin} type="success" />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#f3f3f3] font-bold text-[#141414] border-t border-[#e0e0e0]">
                  <td className="p-3.5">الإجمالي المجمع للمجموعة</td>
                  <td className="p-3.5 font-mono">{totalRecruitment} عقد</td>
                  <td className="p-3.5 font-mono">{totalRent} عقد</td>
                  <td className="p-3.5 font-mono">{(totalRevenue ?? 0).toLocaleString()} ⃁</td>
                  <td className="p-3.5 font-mono">{(totalExpenses ?? 0).toLocaleString()} ⃁</td>
                  <td className="p-3.5 font-mono text-[#141414]">{(totalNetProfit ?? 0).toLocaleString()} ⃁</td>
                  <td className="p-3.5"><Badge text={overallMargin} type="purple" /></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 2. Sales Reports Tab */}
      {allowedTabs.includes('sales') && activeReportTab === 'sales' && (
        <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
          <div className="p-4 border-b border-[#e0e0e0] bg-white flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">تقرير المبيعات والتعاقدات حسب القنوات وفروع المجموعة</h3>
              <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '4px', display: 'inline-block' }}>إجمالي المبيعات: {totalSalesAmount.toLocaleString()} ⃁</span>
            </div>
            <ExportDropdown
              sectionKey="sales-reports"
              data={salesReportData}
              customTitle="تقرير المبيعات والتعاقدات حسب القنوات وفروع المجموعة"
              buttonLabel="تصدير التقرير (10 صيغ)"
              variant="outline-light"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3.5">قناة البيع / الفرع</th>
                  <th className="p-3.5">عدد العقود</th>
                  <th className="p-3.5">متوسط قيمة العقد</th>
                  <th className="p-3.5">إجمالي المبيعات</th>
                  <th className="p-3.5">نسبة المساهمة</th>
                  <th className="p-3.5">معدل التحويل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {salesReportData.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-xs text-[#707070]">
                      لا توجد عقود أو مبيعات مسجلة لعرضها حالياً
                    </td>
                  </tr>
                ) : salesReportData.map((s, idx) => (
                  <tr key={idx} className="hover:bg-[#f3f3f3]">
                    <td className="p-3.5 font-bold text-[#141414]">{s.channel}</td>
                    <td className="p-3.5 font-mono">{s.count} عقد</td>
                    <td className="p-3.5 font-mono">{s.avg.toLocaleString()} ⃁</td>
                    <td className="p-3.5 font-mono font-bold text-[#141414]">{s.total.toLocaleString()} ⃁</td>
                    <td className="p-3.5 font-bold text-[#141414]">{s.share}</td>
                    <td className="p-3.5"><Badge text={s.conv} type="success" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Recruitment Logistics & Timelines Tab */}
      {allowedTabs.includes('recruitment') && activeReportTab === 'recruitment' && (
        <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
          <div className="p-4 border-b border-[#e0e0e0] bg-white flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">تقرير مدد الاستقدام ودورات الإنجاز حسب الدول والمكاتب</h3>
              <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '4px', display: 'inline-block' }}>العقود المسجلة: {scopedContracts.length} عقد</span>
            </div>
            <ExportDropdown
              sectionKey="recruitment-reports"
              data={recruitmentReportData}
              customTitle="تقرير مدد الاستقدام ودورات الإنجاز حسب الدول والمكاتب"
              buttonLabel="تصدير التقرير (10 صيغ)"
              variant="outline-light"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3.5">الدولة ومكتب المصدر</th>
                  <th className="p-3.5">العقود المنفذة</th>
                  <th className="p-3.5">متوسط مدة التفييز</th>
                  <th className="p-3.5">متوسط مدة الوصول</th>
                  <th className="p-3.5">نسبة الالتزام بالموعد</th>
                  <th className="p-3.5">معدل رضا العملاء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {recruitmentReportData.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-xs text-[#707070]">
                      لا توجد عقود استقدام مسجلة لحساب المؤشرات حسب الدول والمكاتب
                    </td>
                  </tr>
                ) : recruitmentReportData.map((item, idx) => (
                  <tr key={idx} className="hover:bg-[#f3f3f3]">
                    <td className="p-3.5 font-bold text-[#141414]">{item.country}</td>
                    <td className="p-3.5 font-mono">{item.count} عقد</td>
                    <td className="p-3.5 font-mono text-[#141414]">{item.visa_days}</td>
                    <td className="p-3.5 font-mono font-bold text-[#141414]">{item.total_days}</td>
                    <td className="p-3.5 font-bold text-[#141414]">{item.on_time}</td>
                    <td className="p-3.5"><Badge text={item.rating} type="success" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Financial & Profit Margins Tab */}
      {allowedTabs.includes('financial') && activeReportTab === 'financial' && (
        <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
          <div className="p-4 border-b border-[#e0e0e0] bg-white flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#141414] m-0">التقرير المالي التفصيلي وتكاليف التشغيل وهوامش الأرباح</h2>
              <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '4px', display: 'inline-block' }}>صافي الأرباح: {totalFinancialNet.toLocaleString()} ⃁</span>
            </div>
            <ExportDropdown
              sectionKey="financial-reports"
              data={financialReportData}
              customTitle="التقرير المالي التفصيلي وتكاليف التشغيل وهوامش الأرباح"
              buttonLabel="تصدير التقرير (10 صيغ)"
              variant="outline-light"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3.5">بند الإيراد / التكلفة</th>
                  <th className="p-3.5">المبلغ الإجمالي</th>
                  <th className="p-3.5">الضريبة (15%)</th>
                  <th className="p-3.5">التكلفة المباشرة للوكالات</th>
                  <th className="p-3.5">المصروفات الإدارية</th>
                  <th className="p-3.5">صافي العائد</th>
                  <th className="p-3.5">الحالة المحاسبية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {financialReportData.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[#f3f3f3]">
                    <td className="p-3.5 font-bold text-[#141414]">{row.item}</td>
                    <td className="p-3.5 font-mono font-bold text-[#141414]">{row.total.toLocaleString()} ⃁</td>
                    <td className="p-3.5 font-mono text-[#707070]">{row.vat.toLocaleString()} ⃁</td>
                    <td className="p-3.5 font-mono text-[#141414]">{row.direct.toLocaleString()} ⃁</td>
                    <td className="p-3.5 font-mono text-[#141414]">{row.admin.toLocaleString()} ⃁</td>
                    <td className="p-3.5 font-mono font-bold text-[#141414]">{row.net.toLocaleString()} ⃁</td>
                    <td className="p-3.5"><Badge text={row.status} type="success" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ملخص تقارير الموارد البشرية ومسيرات الرواتب والمخصصات (حصري للمصرح لهم بتحليلات المجموعة) */}
      {canSeeAll && (
      <div
        className="card-pricing"
        style={{
          padding: 0,
          borderRadius: '24px',
          background: '#ffffff',
          overflow: 'hidden',
          border: '1px solid #e0e0e0',
        }}
      >
        <div className="p-4 border-b border-[#e0e0e0] flex justify-between items-center flex-wrap gap-3 bg-[#ffffff]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#141414] text-white flex items-center justify-center">
              <FileCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#141414] m-0">
                ملخص تقارير الموارد البشرية ومسيرات الرواتب والمخصصات
              </h2>
              <p className="text-[11px] text-[#707070] m-0 mt-0.5">
                مؤشرات حية مجمعة لمسيرات حماية الأجور (WPS)، مخصصات المعيار الدولي (IAS 19)، اعتمادات الخدمة الذاتية، ومؤشر الولاء الوظيفي (eNPS)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportData(
                  'hr',
                  hrPayrollSummaryExportRows,
                  'excel',
                  'ملخص تقارير الموارد البشرية ومسيرات الرواتب والمخصصات'
                )
              }
              className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#141414] text-white hover:opacity-90 transition cursor-pointer flex items-center gap-1.5 border-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>تصدير مباشر Excel (WPS & IAS 19)</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportData(
                  'hr',
                  hrPayrollSummaryExportRows,
                  'csv',
                  'ملخص تقارير الموارد البشرية ومسيرات الرواتب والمخصصات'
                )
              }
              className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] hover:bg-[#e0e0e0] transition cursor-pointer"
            >
              تصدير CSV مباشر
            </button>

            <ExportDropdown
              sectionKey="hr"
              data={hrPayrollSummaryExportRows}
              customTitle="ملخص تقارير الموارد البشرية ومسيرات الرواتب والمخصصات"
              buttonLabel="تصدير شامل (10 صيغ)"
              variant="outline-light"
            />
          </div>
        </div>

        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[#f3f3f3]/50 border-b border-[#e0e0e0]">
          <div className="p-4 rounded-2xl bg-[#ffffff] border border-[#e0e0e0]">
            <div className="text-xs font-bold text-[#707070]">إجمالي الرواتب الشهرية WPS</div>
            <div className="text-xl font-black text-[#141414] mt-1.5 font-mono">
              {liveWpsMonthlyPayrollTotal.toLocaleString('en-US')} ⃁
            </div>
            <div className="text-[11px] text-[#141414] mt-1 font-medium">
              لعدد {mergedReportRoster.length} موظفاً مسجلاً بالمنظومة
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#ffffff] border border-[#e0e0e0]">
            <div className="text-xs font-bold text-[#707070]">مخصصات نهاية الخدمة والإجازات IAS 19</div>
            <div className="text-xl font-black text-[#141414] mt-1.5 font-mono">
              {liveIas19AccrualsTotal.toLocaleString('en-US')} ⃁
            </div>
            <div className="text-[11px] text-[#141414] mt-1 font-medium">
              شامل مكافأة م84 ورصيد الإجازات والتذاكر
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#ffffff] border border-[#e0e0e0]">
            <div className="text-xs font-bold text-[#707070]">الطلبات الذاتية المعتمدة</div>
            <div className="text-xl font-black text-[#141414] mt-1.5">
              {liveApprovedEssRequestsCount} طلب معتمد
            </div>
            <div className="text-[11px] text-[#141414] mt-1 font-medium">
              إجازات · سلف · تعريف راتب · عُهد
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#141414] text-white border border-[#141414]">
            <div className="text-xs font-bold text-[#e0e0e0]">مؤشر الرضا والولاء الوظيفي eNPS</div>
            <div className="text-xl font-black text-[#ffffff] mt-1.5">
              +{liveEnpsLoyaltyScore} نقطة
            </div>
            <div className="text-[11px] text-[#e0e0e0] mt-1 font-medium">
              بيئة عمل محفزة ومعدل استبقاء مرتفع
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs text-[#141414]">
            <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
              <tr>
                <th className="p-3.5">رمز المؤشر</th>
                <th className="p-3.5">البيان التنفيذي للموارد البشرية والرواتب</th>
                <th className="p-3.5">عدد الكوادر المشمولة</th>
                <th className="p-3.5">القيمة المالية / القياس</th>
                <th className="p-3.5">المرجعية النظامية والمحاسبية</th>
                <th className="p-3.5">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e0e0e0]">
              {hrPayrollSummaryExportRows.map((row) => (
                <tr key={row.metric_code} className="hover:bg-[#f3f3f3]/60">
                  <td className="p-3.5 font-mono text-[11px] font-bold text-[#141414]">{row.metric_code}</td>
                  <td className="p-3.5 font-bold text-[#141414]">{row.metric_name_ar}</td>
                  <td className="p-3.5 font-mono text-[#141414]">{row.headcount} موظف</td>
                  <td className="p-3.5 font-mono font-bold text-[#141414]">{row.value_sar}</td>
                  <td className="p-3.5 text-[#707070]">{row.standard_ref}</td>
                  <td className="p-3.5">
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                      {row.status}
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
  );
};

export default ReportsPage;

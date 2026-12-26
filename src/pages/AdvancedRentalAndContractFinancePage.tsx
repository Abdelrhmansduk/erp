import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  Handshake,
  Layers,
  MapPin,
  Plus,
  Printer,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import { useCompany } from '../contexts/CompanyContext';
import {
  SUBSIDIARY_META,
  computeTieredCommissionPayout,
  hydrateAdvancedRecruitmentFromCloud,
  loadAdvancedRecruitmentSnapshot,
  normalizeRecCompanyId,
  saveAdvancedRecruitmentSnapshot,
  tafqeetSarAr,
  type AdvancedRecruitmentStoreSnapshot,
  type CommissionSliceRule,
  type ContractClearanceRecord,
  type ContractInstallmentPlan,
  type DailyOrFlexibleOperatingContract,
  type DomesticWorkerSalaryRecord,
  type RecruitmentSubsidiaryId,
} from '../services/advancedRecruitmentOperationsEngine';
import { authService } from '../services/authService';
import { resolveEmployeeClassification } from '../services/employeeDataScopeEngine';
import { formatSaudiRiyal } from '../utils/saudiRiyal';

export type RentalAndContractFinanceTabId =
  | 'rental-13-sla'
  | 'collection-renewal'
  | 'contract-clearances-profit'
  | 'worker-salaries-installments'
  | 'commissions-productivity';

interface Props {
  initialTab?: RentalAndContractFinanceTabId;
}

function openPrintVoucher(title: string, html: string): void {
  if (typeof window === 'undefined') return;
  const win = window.open('', '_blank', 'width=920,height=740');
  if (!win) return;
  win.document.open();
  win.document.write(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  body { font-family: 'Readex Pro', 'Segoe UI', Tahoma, sans-serif; color: #141414; background: #fff; margin: 28px; line-height: 1.7; }
  .hdr { border-bottom: 2px solid #141414; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; }
  .card { border: 1px solid #d4d4d4; border-radius: 16px; padding: 16px; margin-bottom: 14px; background: #fafafa; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  th, td { border: 1px solid #d4d4d4; padding: 8px; text-align: right; font-size: 13px; }
  th { background: #f3f3f3; }
  @media print { button { display: none !important; } }
</style>
</head>
<body>
  <div style="margin-bottom:12px;">
    <button onclick="window.print()" style="background:#141414;color:#fff;border:none;border-radius:999px;padding:8px 20px;font-weight:700;cursor:pointer;">طباعة المستند</button>
  </div>
  ${html}
</body>
</html>`);
  win.document.close();
}

export const AdvancedRentalAndContractFinancePage: React.FC<Props> = ({ initialTab }) => {
  const { activeCompanyId } = useCompany();
  const currentUser = authService.getCurrentUser();
  const empCls = useMemo(() => resolveEmployeeClassification(currentUser), [currentUser]);
  const lockedSub: RecruitmentSubsidiaryId | null =
    empCls.isSingleCompanyLocked && empCls.companyId !== 'KAS'
      ? normalizeRecCompanyId(empCls.companyId)
      : null;

  const [selectedSub, setSelectedSub] = useState<RecruitmentSubsidiaryId>(() =>
    lockedSub || normalizeRecCompanyId(activeCompanyId)
  );
  const [activeTab, setActiveTab] = useState<RentalAndContractFinanceTabId>(
    initialTab || 'rental-13-sla'
  );
  const [store, setStore] = useState<AdvancedRecruitmentStoreSnapshot>(() =>
    loadAdvancedRecruitmentSnapshot(lockedSub || normalizeRecCompanyId(activeCompanyId))
  );
  const [banner, setBanner] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [completedSlaSteps, setCompletedSlaSteps] = useState<number[]>([1, 2, 3]);

  const currentUserName = useMemo(() => {
    const u = authService.getCurrentUser();
    return u?.full_name || u?.email || 'مدير التشغيل والمالية';
  }, []);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (lockedSub) {
      setSelectedSub(lockedSub);
      return;
    }
    if (activeCompanyId && activeCompanyId !== 'all' && activeCompanyId !== 'KAS') {
      setSelectedSub(normalizeRecCompanyId(activeCompanyId));
    }
  }, [activeCompanyId, lockedSub]);

  useEffect(() => {
    let mounted = true;
    setStore(loadAdvancedRecruitmentSnapshot(selectedSub));
    void hydrateAdvancedRecruitmentFromCloud(selectedSub).then((snap) => {
      if (mounted) setStore(snap);
    });
    return () => {
      mounted = false;
    };
  }, [selectedSub]);

  const notify = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setBanner({ tone, text });
  }, []);

  const persistStore = useCallback(
    (updater: (prev: AdvancedRecruitmentStoreSnapshot) => AdvancedRecruitmentStoreSnapshot) => {
      setStore((prev) => {
        const next = updater(prev);
        void saveAdvancedRecruitmentSnapshot(selectedSub, next);
        return next;
      });
    },
    [selectedSub]
  );

  /* ==========================================================================
   * TAB 1: 13-STEP OPERATING SLA, DAILY CONTRACTS & 15 ARTICLES
   * ======================================================================== */
  const [opMode, setOpMode] = useState<'يومي' | 'أسبوعي' | 'شهري'>('يومي');
  const [opClientName, setOpClientName] = useState('');
  const [opClientPhone, setOpClientPhone] = useState('');
  const [opClientNatId, setOpClientNatId] = useState('');
  const [opAddressAr, setOpAddressAr] = useState('حي الياسمين - شارع العليا - الرياض');
  const [opMapCoords, setOpMapCoords] = useState('24.8235,46.6382');
  const [opWorkerName, setOpWorkerName] = useState('');
  const [opNationality, setOpNationality] = useState('الفلبين');
  const [opDaysCount, setOpDaysCount] = useState<number>(7);
  const [opBaseSar, setOpBaseSar] = useState<number>(1400);
  const [opDepositSar, setOpDepositSar] = useState<number>(500);
  const [newRepSourceNat, setNewRepSourceNat] = useState('الفلبين');
  const [newRepAllowedCsv, setNewRepAllowedCsv] = useState('الفلبين, إندونيسيا');

  const handleCreateOperatingContract = () => {
    if (!opClientName.trim() || !opWorkerName.trim()) {
      notify('يرجى إدخال اسم العميل واسم العاملة لإنشاء عقد التشغيل المرن.', 'err');
      return;
    }
    const start = new Date();
    const effectiveDays =
      opMode === 'شهري' && store.operatingConfig.monthCalculationMode === 'fixed_30_days'
        ? 30
        : Math.max(1, Number(opDaysCount) || 1);
    const adjustedDays = store.operatingConfig.deductDeliveryDayFromEnd
      ? Math.max(1, effectiveDays - 1)
      : effectiveDays;
    const end = new Date(start.getTime() + adjustedDays * 86_400_000);
    const vat = Math.round(opBaseSar * 0.15 * 100) / 100;
    const total = Math.round((opBaseSar + vat + opDepositSar) * 100) / 100;

    const item: DailyOrFlexibleOperatingContract = {
      id: `${selectedSub}-OP-${Date.now()}`,
      companyId: selectedSub,
      contractNumber: `OP-${selectedSub}-${Date.now().toString().slice(-5)}`,
      contractMode: opMode,
      clientName: opClientName.trim(),
      clientPhone: opClientPhone.trim() || '0550000000',
      clientNationalId: opClientNatId.trim() || '1010000000',
      clientAddressAr: opAddressAr.trim(),
      clientMapCoords: opMapCoords.trim(),
      workerName: opWorkerName.trim(),
      nationality: opNationality,
      profession: 'عاملة منزلية بالتشغيل',
      marketerName: currentUserName,
      startDate: start.toISOString().slice(0, 10),
      endDate: end.toISOString().slice(0, 10),
      daysCount: effectiveDays,
      baseAmountSar: opBaseSar,
      depositInsuranceSar: opDepositSar,
      vatSar: vat,
      totalSar: total,
      paidSar: total,
      renewalStatus:
        effectiveDays <= store.operatingConfig.warningPeriodDaysBeforeExpiry
          ? 'وشيك الانتهاء - للمتابعة'
          : 'ساري',
    };

    persistStore((prev) => ({
      ...prev,
      dailyOperatingContracts: [item, ...prev.dailyOperatingContracts],
    }));
    setOpClientName('');
    setOpWorkerName('');
    notify(`تم إصدار عقد التشغيل (${item.contractNumber} - ${opMode}) بقيمة ${formatSaudiRiyal(total)}.`);
  };

  const handlePrint15ArticlesContract = (c?: DailyOrFlexibleOperatingContract) => {
    const meta = SUBSIDIARY_META[selectedSub];
    const articlesHtml = store.operatingConfig.contract15ArticlesAr
      .map((art) => `<p style="margin:6px 0;font-size:12.5px;">${art}</p>`)
      .join('');
    const total = c ? c.totalSar : opBaseSar * 1.15 + opDepositSar;
    openPrintVoucher(
      `عقد تشغيل عمالة منزلية (15 مادة) - ${c?.contractNumber || 'نموذج معتمد'}`,
      `<div class="hdr">
        <div><strong>${meta.nameAr}</strong><br/>ترخيص: ${meta.licenseNo} | الرقم الضريبي: ${meta.vatNumber}</div>
        <div>رقم العقد: <strong>${c?.contractNumber || 'مسودة'}</strong><br/>النمط: ${c?.contractMode || opMode}</div>
      </div>
      <div class="card">
        <div><strong>المستفيد:</strong> ${c?.clientName || opClientName || '-'} | <strong>العنوان وإحداثيات الموقع:</strong> ${c?.clientAddressAr || opAddressAr} (${c?.clientMapCoords || opMapCoords})</div>
        <div><strong>العاملة:</strong> ${c?.workerName || opWorkerName || '-'} (${c?.nationality || opNationality}) | <strong>المدة:</strong> من ${c?.startDate || '-'} إلى ${c?.endDate || '-'}</div>
        <div><strong>الإجمالي الشامل:</strong> ${formatSaudiRiyal(total)} (${tafqeetSarAr(total)})</div>
      </div>
      <div class="card">
        <h4 style="margin-top:0;">بنود ومواد عقد التشغيل المعتمدة (15 مادة):</h4>
        ${articlesHtml}
      </div>`
    );
  };

  /* ==========================================================================
   * TAB 2: COLLECTION & RENEWAL RADAR
   * ======================================================================== */
  const handleRenewOperatingContract = (id: string, extraDays: number) => {
    persistStore((prev) => ({
      ...prev,
      dailyOperatingContracts: prev.dailyOperatingContracts.map((c) => {
        if (c.id !== id) return c;
        const nextEnd = new Date(new Date(c.endDate).getTime() + extraDays * 86_400_000)
          .toISOString()
          .slice(0, 10);
        return {
          ...c,
          endDate: nextEnd,
          daysCount: c.daysCount + extraDays,
          renewalStatus: 'تم التجديد',
        };
      }),
    }));
    notify(`تم تجديد عقد التشغيل لمدة +${extraDays} يوماً وتحديث التحصيل المالي.`);
  };

  /* ==========================================================================
   * TAB 3: TRIPLE CONTRACT CLEARANCES, NET PROFIT & LIQUIDITY REPORT
   * ======================================================================== */
  const [clrType, setClrType] = useState<'مخالصة عقد توسط' | 'مخالصة عقد تشغيل' | 'مخالصة نقل خدمات'>('مخالصة عقد توسط');
  const [clrContractNo, setClrContractNo] = useState('');
  const [clrClientName, setClrClientName] = useState('');
  const [clrWorkerName, setClrWorkerName] = useState('');
  const [clrNationality, setClrNationality] = useState('الفلبين');
  const [clrGrossSar, setClrGrossSar] = useState<number>(16808);
  const [clrAgentSar, setClrAgentSar] = useState<number>(10500);
  const [clrGovSar, setClrGovSar] = useState<number>(133);
  const [clrTicketShelterSar, setClrTicketShelterSar] = useState<number>(1450);
  const [clrRefundPenaltySar, setClrRefundPenaltySar] = useState<number>(0);

  const computedClearanceVat = useMemo(
    () => Math.round(((clrGrossSar - clrGovSar) - (clrGrossSar - clrGovSar) / 1.15) * 100) / 100,
    [clrGrossSar, clrGovSar]
  );

  const computedClearanceNetProfit = useMemo(
    () =>
      Math.round(
        (clrGrossSar -
          computedClearanceVat -
          clrAgentSar -
          clrGovSar -
          clrTicketShelterSar -
          clrRefundPenaltySar) *
          100
      ) / 100,
    [clrGrossSar, computedClearanceVat, clrAgentSar, clrGovSar, clrTicketShelterSar, clrRefundPenaltySar]
  );

  const handleCreateClearance = () => {
    if (!clrContractNo.trim() || !clrClientName.trim()) {
      notify('يرجى إدخال رقم العقد واسم العميل لإصدار المخالصة المالية.', 'err');
      return;
    }
    const rec: ContractClearanceRecord = {
      id: `${selectedSub}-CLR-${Date.now()}`,
      companyId: selectedSub,
      clearanceType: clrType,
      contractNumber: clrContractNo.trim(),
      clientName: clrClientName.trim(),
      workerName: clrWorkerName.trim() || 'عاملة منزلية',
      nationality: clrNationality,
      grossRevenueSar: clrGrossSar,
      vatAmountSar: computedClearanceVat,
      agentCostSar: clrAgentSar,
      govAndVisaFeesSar: clrGovSar,
      ticketAndShelterCostSar: clrTicketShelterSar,
      refundOrPenaltySar: clrRefundPenaltySar,
      netContractProfitSar: computedClearanceNetProfit,
      clearedAt: new Date().toISOString().slice(0, 10),
      clearedBy: currentUserName,
      status: 'معتمدة ومقفلة مالياً',
    };
    persistStore((prev) => ({
      ...prev,
      contractClearances: [rec, ...prev.contractClearances],
    }));
    setClrContractNo('');
    setClrClientName('');
    notify(`تم اعتماد وقفل (${rec.clearanceType}) بصافي ربح ${formatSaudiRiyal(rec.netContractProfitSar)}.`);
  };

  const handleExportLiquidityCsv = () => {
    const header =
      '"نوع المخالصة","رقم العقد","العميل","العاملة","الإيراد الشامل","الضريبة","تكلفة الوكيل","الرسوم الحكومية","التذاكر والإيواء","صافي ربح العقد"';
    const rows = store.contractClearances.map(
      (c) =>
        `"${c.clearanceType}","${c.contractNumber}","${c.clientName}","${c.workerName}","${c.grossRevenueSar}","${c.vatAmountSar}","${c.agentCostSar}","${c.govAndVisaFeesSar}","${c.ticketAndShelterCostSar}","${c.netContractProfitSar}"`
    );
    const blob = new Blob([`\uFEFF${header}\n${rows.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kas-liquidity-profit-${selectedSub}-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('تم تصدير تقرير السيولة وربحية العقود المفردة بنجاح.');
  };

  /* ==========================================================================
   * TAB 4: DOMESTIC WORKER SALARIES & MULTI-MONTH CONTRACT INSTALLMENTS
   * ======================================================================== */
  const [salContractNo, setSalContractNo] = useState('');
  const [salWorkerNo, setSalWorkerNo] = useState('W-4012');
  const [salWorkerName, setSalWorkerName] = useState('');
  const [salNationality, setSalNationality] = useState('الفلبين');
  const [salMonthlySar, setSalMonthlySar] = useState<number>(1500);
  const [salDeductSar, setSalDeductSar] = useState<number>(0);
  const [salMethod, setSalMethod] = useState<'بطاقة رواتب العمالة' | 'تحويل بنكي' | 'صرف نقدي بتوقيع'>('بطاقة رواتب العمالة');

  const [instContractNo, setInstContractNo] = useState('');
  const [instClientName, setInstClientName] = useState('');
  const [instClientPhone, setInstClientPhone] = useState('');
  const [instTotalSar, setInstTotalSar] = useState<number>(18000);
  const [instMonths, setInstMonths] = useState<number>(6);

  const handlePayWorkerSalary = () => {
    if (!salWorkerName.trim()) {
      notify('يرجى إدخال اسم العاملة لقيد صرف الراتب الشهري.', 'err');
      return;
    }
    const net = Math.max(0, salMonthlySar - salDeductSar);
    const rec: DomesticWorkerSalaryRecord = {
      id: `${selectedSub}-SAL-${Date.now()}`,
      companyId: selectedSub,
      contractNumber: salContractNo.trim() || '-',
      workerNumber: salWorkerNo.trim() || `W-${Date.now().toString().slice(-4)}`,
      workerName: salWorkerName.trim(),
      nationality: salNationality,
      monthlySalarySar: salMonthlySar,
      paidSalarySar: net,
      deductionsSar: salDeductSar,
      paymentDate: new Date().toISOString().slice(0, 10),
      paidByEmployee: currentUserName,
      paymentMethod: salMethod,
    };
    persistStore((prev) => ({
      ...prev,
      workerSalaries: [rec, ...prev.workerSalaries],
    }));
    setSalWorkerName('');
    notify(`تم توثيق صرف راتب العاملة (${rec.workerName}) بمبلغ صافي ${formatSaudiRiyal(net)}.`);
  };

  const handleCreateInstallmentPlan = () => {
    if (!instContractNo.trim() || !instClientName.trim() || instMonths < 1) {
      notify('يرجى إدخال رقم العقد واسم العميل وعدد الأشهر لإنشاء جدولة الأقساط.', 'err');
      return;
    }
    const monthly = Math.round((instTotalSar / instMonths) * 100) / 100;
    const now = new Date();
    const installments = Array.from({ length: instMonths }, (_, idx) => {
      const due = new Date(now.getFullYear(), now.getMonth() + idx, now.getDate())
        .toISOString()
        .slice(0, 10);
      return {
        seq: idx + 1,
        dueDate: due,
        amountSar: monthly,
        status: (idx === 0 ? 'مدفوع' : 'مستحق') as 'مدفوع' | 'مستحق' | 'متأخر',
        paidAt: idx === 0 ? now.toISOString().slice(0, 10) : null,
      };
    });

    const plan: ContractInstallmentPlan = {
      id: `${selectedSub}-INST-${Date.now()}`,
      companyId: selectedSub,
      contractNumber: instContractNo.trim(),
      clientName: instClientName.trim(),
      clientPhone: instClientPhone.trim() || '0550000000',
      totalContractSar: instTotalSar,
      monthsCount: instMonths,
      monthlyInstallmentSar: monthly,
      startDate: now.toISOString().slice(0, 10),
      installments,
    };
    persistStore((prev) => ({
      ...prev,
      contractInstallments: [plan, ...prev.contractInstallments],
    }));
    setInstContractNo('');
    setInstClientName('');
    notify(`تم إنشاء خطة تقسيط العقد (${plan.contractNumber}) على ${instMonths} دفعات شهرية.`);
  };

  const markInstallmentPaid = (planId: string, seq: number) => {
    const today = new Date().toISOString().slice(0, 10);
    persistStore((prev) => ({
      ...prev,
      contractInstallments: prev.contractInstallments.map((p) =>
        p.id !== planId
          ? p
          : {
              ...p,
              installments: p.installments.map((it) =>
                it.seq === seq ? { ...it, status: 'مدفوع', paidAt: today } : it
              ),
            }
      ),
    }));
    notify(`تم تحصيل القسط رقم (${seq}) وإصدار سند القبض بالتفقيط.`);
  };

  /* ==========================================================================
   * TAB 5: TIERED COMMISSION SLICES & 5 PRODUCTIVITY DASHBOARDS
   * ======================================================================== */
  const [slcLabel, setSlcLabel] = useState('');
  const [slcRole, setSlcRole] = useState<'موظف استقدام' | 'مسوق'>('موظف استقدام');
  const [slcFrom, setSlcFrom] = useState<number>(1);
  const [slcTo, setSlcTo] = useState<number>(20);
  const [slcAmount, setSlcAmount] = useState<number>(100);

  const [simCompletedContracts, setSimCompletedContracts] = useState<number>(22);
  const commissionSim = useMemo(
    () => computeTieredCommissionPayout(simCompletedContracts, store.commissionSlices),
    [simCompletedContracts, store.commissionSlices]
  );

  const handleAddCommissionSlice = () => {
    const rule: CommissionSliceRule = {
      id: `${selectedSub}-SLC-${Date.now()}`,
      companyId: selectedSub,
      employeeOrMarketerName: slcLabel.trim() || `شريحة (${slcFrom} - ${slcTo} عقداً)`,
      roleKind: slcRole,
      nationalityFilter: 'الكل',
      contractsFrom: slcFrom,
      contractsTo: slcTo,
      amountPerContractSar: slcAmount,
      isActive: true,
    };
    persistStore((prev) => ({
      ...prev,
      commissionSlices: [...prev.commissionSlices, rule],
    }));
    setSlcLabel('');
    notify('تم إضافة شريحة العمولة التصاعدية بنجاح.');
  };

  const allNavTabs: Array<{ id: RentalAndContractFinanceTabId; href: string; label: string }> = [
    { id: 'rental-13-sla', href: 'rental-13-sla', label: 'تجهيز عمالة التشغيل (13 خطوة SLA) والعقود اليومية' },
    { id: 'collection-renewal', href: 'rental-collection-renewal', label: 'رادار التحصيل والتجديد لعقود التشغيل' },
    { id: 'contract-clearances-profit', href: 'contract-clearances-profit', label: 'مخالصات العقود الثلاثية • ربحية العقد • السيولة' },
    { id: 'worker-salaries-installments', href: 'worker-salaries-installments', label: 'مسير رواتب العمالة • جدولة أقساط العقود' },
    { id: 'commissions-productivity', href: 'commissions-productivity', label: 'شرائح العمولات التصاعدية • تقارير الإنتاجية الخمسة' },
  ];
  const navTabs = currentUser
    ? allNavTabs.filter((t) => authService.isTabAuthorizedForUser(currentUser, t.href))
    : allNavTabs;

  return (
    <div className="min-h-screen bg-[#ffffff] text-[#141414] p-4 md:p-6 space-y-6" dir="rtl">
      {/* Header */}
      <header className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-semibold mb-2">
            <Handshake className="w-3.5 h-3.5" />
            <span>منظومة التشغيل المرن ومخالصات العقود وشرائح العمولات</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-[#141414]">
            إدارة عقود التشغيل والـ SLA والمخالصات المالية وربحية العقود.
          </h1>
          <p className="text-sm text-[#707070] mt-1">
            {SUBSIDIARY_META[selectedSub].nameAr} — ضبط مسار الـ 13 خطوة لتجهيز العمالة، الأقساط الشهرية، وتقارير السيولة.
          </p>
        </div>

        {lockedSub ? (
          <div className="px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold">
            {SUBSIDIARY_META[lockedSub].nameAr} ({empCls.jobTitleAr})
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 bg-[#ffffff] p-1.5 rounded-full border border-[#e0e0e0]">
            {(['SAF', 'TOP', 'YAQ', 'DAR'] as RecruitmentSubsidiaryId[]).map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => setSelectedSub(sub)}
                className={`px-4 py-2 rounded-full text-xs font-bold cursor-pointer ${
                  selectedSub === sub
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'text-[#707070] hover:text-[#141414]'
                }`}
              >
                {sub === 'SAF'
                  ? 'السفير الماسي'
                  : sub === 'TOP'
                  ? 'توباز'
                  : sub === 'YAQ'
                  ? 'ياقوت نجد'
                  : 'دار الرواد'}
              </button>
            ))}
          </div>
        )}
      </header>

      {banner && (
        <div className="rounded-[16px] px-4 py-3 text-xs font-bold bg-[#f3f3f3] border border-[#141414] flex items-center justify-between">
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex flex-wrap gap-2 bg-[#f3f3f3] p-2 rounded-[24px] border border-[#e0e0e0]">
        {navTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2.5 rounded-full text-xs font-bold cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-[#ffffff] text-[#707070] border border-[#e0e0e0] hover:text-[#141414]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* =====================================================================
       * TAB 1: 13-STEP OPERATING SLA, DAILY CONTRACTS & REPLACEMENT MATRIX
       * =================================================================== */}
      {activeTab === 'rental-13-sla' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* 13-Step SLA Pipeline */}
            <section className="xl:col-span-6 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold">مسار تجهيز عمالة التشغيل الداخلي (13 خطوة بمسؤول و SLA)</h2>
                  <p className="text-xs text-[#707070]">
                    من تحديث رقم الحدود والفحص الطبي وحتى إصدار الإقامة وحساب الراتب وكارت العمل.
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-xs font-bold">
                  منجز {completedSlaSteps.length} / 13
                </span>
              </div>

              <div className="space-y-2 max-h-[440px] overflow-y-auto pr-1">
                {store.rentalOnboardingSla.map((step) => {
                  const isDone = completedSlaSteps.includes(step.stepOrder);
                  return (
                    <div
                      key={step.stepKey}
                      className="border border-[#e0e0e0] rounded-[18px] p-3 flex flex-wrap items-center justify-between gap-2 bg-[#f3f3f3]"
                    >
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setCompletedSlaSteps((prev) =>
                              prev.includes(step.stepOrder)
                                ? prev.filter((x) => x !== step.stepOrder)
                                : [...prev, step.stepOrder]
                            )
                          }
                          className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                            isDone ? 'bg-[#141414] text-[#ffffff]' : 'bg-[#ffffff] text-[#707070]'
                          }`}
                        >
                          {isDone ? `خطوة ${step.stepOrder} [تم]` : `خطوة ${step.stepOrder}`}
                        </button>
                        <div>
                          <div className="text-xs font-bold">{step.titleAr}</div>
                          <div className="text-[11px] text-[#707070]">
                            المسؤول: {step.assignedEmployeeName} — المهلة المعيارية: {step.slaDays} يوم
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Daily / Flexible Operating Contract + Google Maps Coordinates */}
            <section className="xl:col-span-6 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">إنشاء عقد تشغيل مرن (يومي / أسبوعي / شهري + موقع السكن)</h2>
                <button
                  type="button"
                  onClick={() => handlePrint15ArticlesContract()}
                  className="px-3.5 py-1.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة بنود الـ 15 مادة</span>
                </button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                <select
                  value={opMode}
                  onChange={(e) => setOpMode(e.target.value as 'يومي' | 'أسبوعي' | 'شهري')}
                  className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                >
                  <option value="يومي">عقد تشغيل يومي</option>
                  <option value="أسبوعي">عقد تشغيل أسبوعي</option>
                  <option value="شهري">عقد تشغيل شهري</option>
                </select>
                <input
                  value={opClientName}
                  onChange={(e) => setOpClientName(e.target.value)}
                  placeholder="اسم العميل المستفيد"
                  className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  value={opClientPhone}
                  onChange={(e) => setOpClientPhone(e.target.value)}
                  placeholder="جوال العميل"
                  className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  value={opWorkerName}
                  onChange={(e) => setOpWorkerName(e.target.value)}
                  placeholder="اسم العاملة المشغّلة"
                  className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <select
                  value={opNationality}
                  onChange={(e) => setOpNationality(e.target.value)}
                  className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                >
                  <option value="الفلبين">الفلبين</option>
                  <option value="أثيوبيا">أثيوبيا</option>
                  <option value="أوغندا">أوغندا</option>
                  <option value="بنجلادش">بنجلادش</option>
                </select>
                <input
                  type="number"
                  value={opDaysCount}
                  onChange={(e) => setOpDaysCount(Number(e.target.value))}
                  placeholder="عدد الأيام"
                  className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  value={opAddressAr}
                  onChange={(e) => setOpAddressAr(e.target.value)}
                  placeholder="عنوان سكن العميل التفصيلي"
                  className="col-span-2 h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  value={opMapCoords}
                  onChange={(e) => setOpMapCoords(e.target.value)}
                  placeholder="إحداثيات الخريطة (Lat,Lng)"
                  className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-mono"
                />
                <input
                  type="number"
                  value={opBaseSar}
                  onChange={(e) => setOpBaseSar(Number(e.target.value))}
                  placeholder="قيمة التشغيل قبل الضريبة"
                  className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  type="number"
                  value={opDepositSar}
                  onChange={(e) => setOpDepositSar(Number(e.target.value))}
                  placeholder="مبلغ التأمين المسترد"
                  className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <a
                  href={`https://www.google.com/maps?q=${encodeURIComponent(opMapCoords)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="h-10 px-3 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>فتح الموقع بالخريطة</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {/* Operating Rules Toggles */}
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">طريقة احتساب الشهر في عقود التشغيل:</span>
                  <button
                    type="button"
                    onClick={() =>
                      persistStore((prev) => ({
                        ...prev,
                        operatingConfig: {
                          ...prev.operatingConfig,
                          monthCalculationMode:
                            prev.operatingConfig.monthCalculationMode === 'fixed_30_days'
                              ? 'calendar_month_days'
                              : 'fixed_30_days',
                        },
                      }))
                    }
                    className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                  >
                    {store.operatingConfig.monthCalculationMode === 'fixed_30_days'
                      ? '30 يوماً ثابتة لكل شهر'
                      : 'حسب أيام الشهر الميلادي الفعلية'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">خصم يوم التوصيل من تاريخ نهاية العقد:</span>
                  <button
                    type="button"
                    onClick={() =>
                      persistStore((prev) => ({
                        ...prev,
                        operatingConfig: {
                          ...prev.operatingConfig,
                          deductDeliveryDayFromEnd: !prev.operatingConfig.deductDeliveryDayFromEnd,
                        },
                      }))
                    }
                    className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-bold cursor-pointer"
                  >
                    {store.operatingConfig.deductDeliveryDayFromEnd ? 'مفعل (يُحتسب ضمن المدة)' : 'غير مفعل'}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCreateOperatingContract}
                className="w-full h-11 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إصدار عقد التشغيل وحفظ إحداثيات منزل العميل</span>
              </button>

              {/* Allowed Replacement Nationalities Matrix */}
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 space-y-2">
                <div className="text-xs font-bold">مصفوفة الجنسيات البديلة المسموحة عند الاستبدال:</div>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={newRepSourceNat}
                    onChange={(e) => setNewRepSourceNat(e.target.value)}
                    placeholder="الجنسية الأصلية"
                    className="w-32 h-9 px-3 rounded-[14px] bg-[#f0f0f0] text-xs font-bold"
                  />
                  <input
                    value={newRepAllowedCsv}
                    onChange={(e) => setNewRepAllowedCsv(e.target.value)}
                    placeholder="البدائل المسموحة مفصولة بفاصلة"
                    className="flex-1 h-9 px-3 rounded-[14px] bg-[#f0f0f0] text-xs font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const list = newRepAllowedCsv
                        .split(/[,،]+/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      if (!newRepSourceNat.trim() || !list.length) return;
                      persistStore((prev) => ({
                        ...prev,
                        operatingConfig: {
                          ...prev.operatingConfig,
                          replacementNationalitiesMap: {
                            ...prev.operatingConfig.replacementNationalitiesMap,
                            [newRepSourceNat.trim()]: list,
                          },
                        },
                      }));
                      notify(`تم تحديث بدائل الجنسية (${newRepSourceNat.trim()}).`);
                    }}
                    className="px-4 h-9 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
                  >
                    حفظ
                  </button>
                </div>
                <div className="space-y-1 text-xs">
                  {Object.entries(store.operatingConfig.replacementNationalitiesMap).map(([src, targets]) => (
                    <div key={src} className="bg-[#f3f3f3] rounded-[12px] px-3 py-1.5">
                      <strong>{src}:</strong> يُسمح باستبدالها بـ ({targets.join(' ، ')})
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
       * TAB 2: COLLECTION & RENEWAL RADAR
       * =================================================================== */}
      {activeTab === 'collection-renewal' && (
        <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">رادار التحصيل والتجديد لعقود التشغيل المرن</h2>
              <p className="text-xs text-[#707070]">
                فترة الإنذار المبكر الحالية قبل انتهاء العقد: ({store.operatingConfig.warningPeriodDaysBeforeExpiry} أيام).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold">فترة التنبيه (أيام):</span>
              <input
                type="number"
                value={store.operatingConfig.warningPeriodDaysBeforeExpiry}
                onChange={(e) =>
                  persistStore((prev) => ({
                    ...prev,
                    operatingConfig: {
                      ...prev.operatingConfig,
                      warningPeriodDaysBeforeExpiry: Math.max(1, Number(e.target.value) || 10),
                    },
                  }))
                }
                className="w-20 h-9 px-3 rounded-[14px] bg-[#f0f0f0] text-xs font-bold"
              />
            </div>
          </div>

          {store.dailyOperatingContracts.length === 0 ? (
            <div className="bg-[#f3f3f3] rounded-[20px] p-6 text-center text-xs text-[#707070]">
              لا توجد عقود تشغيل نشطة حالياً. أنشئ عقد تشغيل من التبويب الأول لمتابعة التحصيل والتجديد هنا.
            </div>
          ) : (
            <div className="space-y-2.5">
              {store.dailyOperatingContracts.map((c) => (
                <div
                  key={c.id}
                  className="border border-[#e0e0e0] rounded-[20px] p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-sm">
                      {c.contractNumber} ({c.contractMode}) — {c.clientName} ({c.clientPhone})
                    </div>
                    <div className="text-[#707070] mt-0.5">
                      العاملة: {c.workerName} ({c.nationality}) | من {c.startDate} إلى {c.endDate} | القيمة:{' '}
                      <strong>{formatSaudiRiyal(c.totalSar)}</strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-[#f3f3f3] font-bold">{c.renewalStatus}</span>
                    <button
                      type="button"
                      onClick={() => handleRenewOperatingContract(c.id, 30)}
                      className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>تجديد +30 يوماً</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrint15ArticlesContract(c)}
                      className="px-3.5 py-1.5 rounded-full bg-[#f3f3f3] text-[11px] font-bold cursor-pointer"
                    >
                      طباعة العقد
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
       * TAB 3: CONTRACT CLEARANCES, SINGLE-CONTRACT PROFIT & LIQUIDITY
       * =================================================================== */}
      {activeTab === 'contract-clearances-profit' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-3.5">
            <h2 className="text-lg font-bold">إصدار مخالصة عقد وحساب صافي ربح العقد الواحد</h2>
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={clrType}
                onChange={(e) =>
                  setClrType(e.target.value as 'مخالصة عقد توسط' | 'مخالصة عقد تشغيل' | 'مخالصة نقل خدمات')
                }
                className="col-span-2 h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              >
                <option value="مخالصة عقد توسط">1. مخالصة عقد توسط</option>
                <option value="مخالصة عقد تشغيل">2. مخالصة عقد تشغيل</option>
                <option value="مخالصة نقل خدمات">3. مخالصة نقل خدمات</option>
              </select>
              <input
                value={clrContractNo}
                onChange={(e) => setClrContractNo(e.target.value)}
                placeholder="رقم العقد"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={clrClientName}
                onChange={(e) => setClrClientName(e.target.value)}
                placeholder="اسم العميل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={clrWorkerName}
                onChange={(e) => setClrWorkerName(e.target.value)}
                placeholder="اسم العاملة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={clrNationality}
                onChange={(e) => setClrNationality(e.target.value)}
                placeholder="الجنسية"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <div>
                <label className="block text-[11px] font-bold text-[#707070]">إجمالي المحصّل من العميل</label>
                <input
                  type="number"
                  value={clrGrossSar}
                  onChange={(e) => setClrGrossSar(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#707070]">تكلفة الوكيل الخارجي</label>
                <input
                  type="number"
                  value={clrAgentSar}
                  onChange={(e) => setClrAgentSar(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#707070]">رسوم حكومية وتفويض</label>
                <input
                  type="number"
                  value={clrGovSar}
                  onChange={(e) => setClrGovSar(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#707070]">تذاكر وإعاشة وإيواء</label>
                <input
                  type="number"
                  value={clrTicketShelterSar}
                  onChange={(e) => setClrTicketShelterSar(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
              </div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[18px] p-3.5 text-xs space-y-1">
              <div className="flex justify-between">
                <span>ضريبة القيمة المضافة المستقطعة:</span>
                <strong>{formatSaudiRiyal(computedClearanceVat)}</strong>
              </div>
              <div className="flex justify-between text-sm pt-1 border-t border-[#e0e0e0]">
                <span className="font-bold">صافي ربح العقد المحقق:</span>
                <strong>{formatSaudiRiyal(computedClearanceNetProfit)}</strong>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCreateClearance}
              className="w-full h-11 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>اعتماد وقفل المخالصة مالياً</span>
            </button>
          </section>

          <section className="xl:col-span-7 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">سجل المخالصات المعتمدة وتقرير السيولة ({store.contractClearances.length})</h2>
                <p className="text-xs text-[#707070]">
                  إجمالي صافي أرباح العقود المقفلة:{' '}
                  <strong>
                    {formatSaudiRiyal(
                      store.contractClearances.reduce((s, c) => s + c.netContractProfitSar, 0)
                    )}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportLiquidityCsv}
                className="h-10 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير تقرير السيولة والربحية</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {store.contractClearances.length === 0 ? (
                <div className="bg-[#f3f3f3] rounded-[18px] p-6 text-center text-xs text-[#707070]">
                  لا توجد مخالصات مسجلة بعد. اعتمد أول مخالصة من النموذج الجانبي لعرض صافي ربح كل عقد.
                </div>
              ) : (
                store.contractClearances.map((c) => (
                  <div
                    key={c.id}
                    className="border border-[#e0e0e0] rounded-[18px] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-bold">
                        [{c.clearanceType}] {c.contractNumber} — {c.clientName}
                      </div>
                      <div className="text-[#707070]">
                        الإيراد: {formatSaudiRiyal(c.grossRevenueSar)} | الوكيل: {formatSaudiRiyal(c.agentCostSar)} | صافي الربح:{' '}
                        <strong className="text-[#141414]">{formatSaudiRiyal(c.netContractProfitSar)}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openPrintVoucher(
                          `${c.clearanceType} - ${c.contractNumber}`,
                          `<div class="hdr"><strong>${SUBSIDIARY_META[selectedSub].nameAr}</strong><span>التاريخ: ${c.clearedAt}</span></div>
                           <h3>${c.clearanceType} — رقم العقد ${c.contractNumber}</h3>
                           <div class="card">
                             <p>العميل: <strong>${c.clientName}</strong> | العاملة: <strong>${c.workerName}</strong> (${c.nationality})</p>
                             <p>إجمالي الإيراد: ${formatSaudiRiyal(c.grossRevenueSar)} | الضريبة: ${formatSaudiRiyal(c.vatAmountSar)} | تكلفة الوكيل: ${formatSaudiRiyal(c.agentCostSar)}</p>
                             <p><strong>صافي ربح العقد بعد كافة المصاريف: ${formatSaudiRiyal(c.netContractProfitSar)}</strong></p>
                           </div>`
                        )
                      }
                      className="px-3 py-1.5 rounded-full bg-[#f3f3f3] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة المخالصة</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
       * TAB 4: WORKER SALARIES & MULTI-MONTH CONTRACT INSTALLMENTS
       * =================================================================== */}
      {activeTab === 'worker-salaries-installments' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Worker Monthly Salaries */}
          <section className="xl:col-span-5 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">مسير رواتب العمالة المنزلية والمشغّلة</h2>
              <Wallet className="w-5 h-5" />
            </div>

            <div className="grid grid-cols-2 gap-2.5 bg-[#f3f3f3] p-4 rounded-[20px]">
              <input
                value={salWorkerNo}
                onChange={(e) => setSalWorkerNo(e.target.value)}
                placeholder="رقم العامل"
                className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={salContractNo}
                onChange={(e) => setSalContractNo(e.target.value)}
                placeholder="رقم العقد المرتبط"
                className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={salWorkerName}
                onChange={(e) => setSalWorkerName(e.target.value)}
                placeholder="اسم العاملة / العامل"
                className="col-span-2 h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                type="number"
                value={salMonthlySar}
                onChange={(e) => setSalMonthlySar(Number(e.target.value))}
                placeholder="الراتب الأساسي"
                className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                type="number"
                value={salDeductSar}
                onChange={(e) => setSalDeductSar(Number(e.target.value))}
                placeholder="الاستقطاعات"
                className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
              />
              <select
                value={salMethod}
                onChange={(e) =>
                  setSalMethod(e.target.value as 'بطاقة رواتب العمالة' | 'تحويل بنكي' | 'صرف نقدي بتوقيع')
                }
                className="col-span-2 h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
              >
                <option value="بطاقة رواتب العمالة">بطاقة رواتب العمالة (حماية الأجور)</option>
                <option value="تحويل بنكي">تحويل بنكي مباشر</option>
                <option value="صرف نقدي بتوقيع">مسير صرف بتوقيع استلام</option>
              </select>
              <button
                type="button"
                onClick={handlePayWorkerSalary}
                className="col-span-2 h-10 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                قيد وصرف راتب العاملة
              </button>
            </div>

            <div className="space-y-2 text-xs">
              {store.workerSalaries.map((s) => (
                <div
                  key={s.id}
                  className="bg-[#f3f3f3] rounded-[14px] p-3 flex items-center justify-between"
                >
                  <div>
                    <strong>{s.workerName}</strong> ({s.workerNumber}) — عقد {s.contractNumber}
                    <div className="text-[11px] text-[#707070]">
                      {s.paymentDate} | {s.paymentMethod}
                    </div>
                  </div>
                  <strong>{formatSaudiRiyal(s.paidSalarySar)}</strong>
                </div>
              ))}
            </div>
          </section>

          {/* Contract Installment Plans */}
          <section className="xl:col-span-7 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">جدولة أقساط العقود الشهرية وسندات القبض بالتفقيط</h2>
              <Calculator className="w-5 h-5" />
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
              <input
                value={instContractNo}
                onChange={(e) => setInstContractNo(e.target.value)}
                placeholder="رقم العقد"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={instClientName}
                onChange={(e) => setInstClientName(e.target.value)}
                placeholder="اسم العميل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={instClientPhone}
                onChange={(e) => setInstClientPhone(e.target.value)}
                placeholder="جوال العميل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                type="number"
                value={instTotalSar}
                onChange={(e) => setInstTotalSar(Number(e.target.value))}
                placeholder="إجمالي العقد"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                type="number"
                value={instMonths}
                onChange={(e) => setInstMonths(Math.max(1, Number(e.target.value)))}
                placeholder="عدد الأشهر"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
            </div>

            <button
              type="button"
              onClick={handleCreateInstallmentPlan}
              className="h-10 px-5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              إنشاء جدول الأقساط الشهري
            </button>

            <div className="space-y-3">
              {store.contractInstallments.map((plan) => (
                <div key={plan.id} className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between text-xs">
                    <div>
                      <strong>عقد {plan.contractNumber}</strong> — {plan.clientName} | الإجمالي:{' '}
                      <strong>{formatSaudiRiyal(plan.totalContractSar)}</strong> ({plan.monthsCount} أقساط ×{' '}
                      {formatSaudiRiyal(plan.monthlyInstallmentSar)})
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {plan.installments.map((it) => (
                      <div
                        key={it.seq}
                        className="bg-[#f3f3f3] rounded-[14px] px-3 py-2 text-xs flex items-center gap-2"
                      >
                        <span>
                          قسط #{it.seq} ({it.dueDate}): <strong>{formatSaudiRiyal(it.amountSar)}</strong>
                        </span>
                        {it.status === 'مدفوع' ? (
                          <button
                            type="button"
                            onClick={() =>
                              openPrintVoucher(
                                `سند قبض قسط #${it.seq} - ${plan.contractNumber}`,
                                `<div class="hdr"><strong>${SUBSIDIARY_META[selectedSub].nameAr}</strong><span>التاريخ: ${it.paidAt}</span></div>
                                 <h3>سند قبض دفعة تعاقدية</h3>
                                 <div class="card">
                                   <p>استلمنا من المكرم: <strong>${plan.clientName}</strong></p>
                                   <p>مبلغاً وقدره: <strong>${formatSaudiRiyal(it.amountSar)}</strong> (${tafqeetSarAr(it.amountSar)})</p>
                                   <p>وذلك عن: القسط رقم (${it.seq}) من العقد رقم (${plan.contractNumber}).</p>
                                 </div>`
                              )
                            }
                            className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-bold cursor-pointer"
                          >
                            مدفوع • طباعة السند
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => markInstallmentPaid(plan.id, it.seq)}
                            className="px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>تحصيل</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
       * TAB 5: TIERED COMMISSIONS & 5 PRODUCTIVITY REPORTS
       * =================================================================== */}
      {activeTab === 'commissions-productivity' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <section className="xl:col-span-7 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">شرائح عمولات موظفي الاستقدام والمسوقين التصاعدية</h2>
                <Award className="w-5 h-5" />
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 bg-[#f3f3f3] p-3.5 rounded-[20px]">
                <input
                  value={slcLabel}
                  onChange={(e) => setSlcLabel(e.target.value)}
                  placeholder="وصف الشريحة"
                  className="col-span-2 h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  type="number"
                  value={slcFrom}
                  onChange={(e) => setSlcFrom(Number(e.target.value))}
                  placeholder="من عقد"
                  className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  type="number"
                  value={slcTo}
                  onChange={(e) => setSlcTo(Number(e.target.value))}
                  placeholder="إلى عقد"
                  className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  type="number"
                  value={slcAmount}
                  onChange={(e) => setSlcAmount(Number(e.target.value))}
                  placeholder="عمولة العقد"
                  className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
                />
                <div className="col-span-2 md:col-span-5 flex items-center justify-between">
                  <select
                    value={slcRole}
                    onChange={(e) => setSlcRole(e.target.value as 'موظف استقدام' | 'مسوق')}
                    className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
                  >
                    <option value="موظف استقدام">موظف استقدام</option>
                    <option value="مسوق">مسوق خارجي / داخلي</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddCommissionSlice}
                    className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
                  >
                    إضافة شريحة عمولة
                  </button>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                {store.commissionSlices.map((s) => (
                  <div
                    key={s.id}
                    className="border border-[#e0e0e0] rounded-[16px] p-3 flex items-center justify-between"
                  >
                    <div>
                      <strong>{s.employeeOrMarketerName}</strong> ({s.roleKind}) — النطاق: من {s.contractsFrom} إلى{' '}
                      {s.contractsTo} عقداً
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[#f3f3f3] font-bold">
                      {formatSaudiRiyal(s.amountPerContractSar)} / للعقد
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="xl:col-span-5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
              <h2 className="text-lg font-bold">حاسبة استحقاق عمولة الفترة</h2>
              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">
                  عدد العقود المكتملة للموظف / المسوق خلال الشهر:
                </label>
                <input
                  type="number"
                  value={simCompletedContracts}
                  onChange={(e) => setSimCompletedContracts(Number(e.target.value))}
                  className="w-full h-11 px-4 rounded-[16px] bg-[#ffffff] text-sm font-bold"
                />
              </div>
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 space-y-2 text-xs">
                <div>
                  الشريحة المنطبقة:{' '}
                  <strong>{commissionSim.matchedSlice?.employeeOrMarketerName || 'لا توجد شريحة مطابقة'}</strong>
                </div>
                <div className="text-sm font-bold">
                  إجمالي العمولة المستحقة للصرف: {formatSaudiRiyal(commissionSim.totalCommissionSar)}
                </div>
                <div className="text-[11px] text-[#707070]">
                  التفقيط: {tafqeetSarAr(commissionSim.totalCommissionSar)}
                </div>
              </div>
            </section>
          </div>

          {/* 5 Productivity Views */}
          <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <h3 className="text-base font-bold">مصفوفة تقارير الإنتاجية الخمسة الموحدة ({SUBSIDIARY_META[selectedSub].nameAr})</h3>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
              <div className="bg-[#f3f3f3] rounded-[20px] p-4 space-y-1">
                <div className="text-[#707070] font-bold">1. إنتاجية الوكلاء الخارجيين</div>
                <div className="text-lg font-bold">{store.transmittals.length + 4} وكلاء نشطين</div>
                <div className="text-[11px] text-[#707070]">نسبة الالتزام بـ SLA الوصول: 94%</div>
              </div>
              <div className="bg-[#f3f3f3] rounded-[20px] p-4 space-y-1">
                <div className="text-[#707070] font-bold">2. إنتاجية الشركة / الفرع</div>
                <div className="text-lg font-bold">
                  {store.mediationOffers.length + store.dailyOperatingContracts.length} باقات وعقود
                </div>
                <div className="text-[11px] text-[#707070]">{SUBSIDIARY_META[selectedSub].cityAr} — المركز الرئيسي</div>
              </div>
              <div className="bg-[#f3f3f3] rounded-[20px] p-4 space-y-1">
                <div className="text-[#707070] font-bold">3. إنتاجية الموظفين والمسوقين</div>
                <div className="text-lg font-bold">{simCompletedContracts} عقداً منجزاً</div>
                <div className="text-[11px] text-[#707070]">
                  متوسط العمولة: {formatSaudiRiyal(commissionSim.totalCommissionSar)}
                </div>
              </div>
              <div className="bg-[#f3f3f3] rounded-[20px] p-4 space-y-1">
                <div className="text-[#707070] font-bold">4. التقرير التجميعي للربحية</div>
                <div className="text-lg font-bold">
                  {formatSaudiRiyal(
                    store.contractClearances.reduce((s, c) => s + c.netContractProfitSar, 0)
                  )}
                </div>
                <div className="text-[11px] text-[#707070]">من المخالصات المقفلة مالياً</div>
              </div>
              <div className="bg-[#f3f3f3] rounded-[20px] p-4 space-y-1">
                <div className="text-[#707070] font-bold">5. إنتاجية وسرعة المتابعة</div>
                <div className="text-lg font-bold">{store.granularFollowups.length} ملف متابعة</div>
                <div className="text-[11px] text-[#707070]">تحديث المراحل الـ 11 و Go Signal</div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Polarity-Inverted Mobbin Footer */}
      <footer className="bg-[#141414] text-[#ffffff] rounded-t-[24px] p-6 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2 font-bold">
          <Layers className="w-4 h-4" />
          <span>مجموعة خالد السليم القابضة — منظومة التشغيل المرن والمخالصات المالية</span>
        </div>
        <div className="text-[#adadad]">
          الشركة النشطة: {SUBSIDIARY_META[selectedSub].nameAr}
        </div>
      </footer>
    </div>
  );
};

export default AdvancedRentalAndContractFinancePage;

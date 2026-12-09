import React, { useState, useEffect, useMemo } from 'react';
import {
  Calculator,
  Layers,
  PieChart,
  CheckCircle2,
  BookOpen,
  Calendar,
  Plus,
  Trash2,
  ShieldCheck,
} from 'lucide-react';
import {
  WpsPayrollEngine,
  type CostCenterAllocation,
  type PayGroupType,
} from '../../services/wpsPayrollEngine';
import { journalEngine } from '../../services/accounting/journalEngine';
import { realErpDataStore } from '../../services/realErpDataStore';
import { ExportDropdown } from '../common/ExportDropdown';
import { useAppStore } from '../../stores/appStore';

export interface AccrualEmployeeSummary {
  id: string;
  employee_code: string;
  name: string;
  department: string;
  hire_date: string;
  salary: number;
  pay_group?: PayGroupType | string;
  cost_center_allocations?: CostCenterAllocation[];
  annual_ticket_allowance?: number;
  medical_insurance_annual_cost?: number;
  status: string;
}

export interface PersistedAccrualRun {
  id: string;
  company_id: string;
  accrual_month: string;
  employees_count: number;
  eosb_provision: number;
  eosb_provision_amount: number;
  leave_provision: number;
  leave_provision_amount: number;
  ticket_provision: number;
  ticket_provision_amount: number;
  medical_amortization: number;
  medical_amortization_amount: number;
  total_accrual: number;
  total_accrual_amount: number;
  gl_journal_ref: string;
  status: string;
  created_at: string;
}

const normalizePersistedAccrualRun = (raw: any, fallbackCompany: string): PersistedAccrualRun => {
  const eosb = Number(raw?.eosb_provision_amount ?? raw?.eosb_provision ?? raw?.total_eos_accrual ?? 0) || 0;
  const leave = Number(raw?.leave_provision_amount ?? raw?.leave_provision ?? raw?.total_leave_accrual ?? 0) || 0;
  const ticket = Number(raw?.ticket_provision_amount ?? raw?.ticket_provision ?? raw?.total_ticket_accrual ?? 0) || 0;
  const medical = Number(raw?.medical_amortization_amount ?? raw?.medical_amortization ?? 0) || 0;
  const total =
    Number(
      raw?.total_accrual_amount ??
        raw?.total_accrual ??
        Math.round((eosb + leave + ticket + medical) * 100) / 100
    ) || 0;
  return {
    ...raw,
    id: String(raw?.id || `ACC-${Date.now()}`),
    company_id: String(raw?.company_id || fallbackCompany).toUpperCase(),
    accrual_month: String(raw?.accrual_month || new Date().toISOString().slice(0, 7)),
    employees_count: Number(raw?.employees_count ?? 0) || 0,
    eosb_provision: eosb,
    eosb_provision_amount: eosb,
    leave_provision: leave,
    leave_provision_amount: leave,
    ticket_provision: ticket,
    ticket_provision_amount: ticket,
    medical_amortization: medical,
    medical_amortization_amount: medical,
    total_accrual: total,
    total_accrual_amount: total,
    gl_journal_ref: String(raw?.gl_journal_ref || ''),
    status: String(raw?.status || 'مرحل للأستاذ العام'),
    created_at: String(raw?.created_at || new Date().toISOString().slice(0, 10)).slice(0, 10),
  };
};

const normalizeEmployeeAllocations = (rawAllocs: any): CostCenterAllocation[] => {
  if (!Array.isArray(rawAllocs) || rawAllocs.length === 0) return [];
  return rawAllocs
    .map((a: any) => {
      const code = String(a?.code || a?.costCenterCode || '').trim();
      const name = String(a?.name || a?.costCenterName || code).trim();
      const percent = Number(a?.percent ?? a?.percentage ?? 0) || 0;
      return {
        code,
        name,
        percent,
        costCenterCode: code,
        costCenterName: name,
        percentage: percent,
      };
    })
    .filter((a) => Boolean(a.code) && a.percent > 0);
};

interface HrAccountingAccrualsHubProps {
  employees: AccrualEmployeeSummary[];
  companyCode: string;
  companyName: string;
  payrollMonth: string;
  onUpdateEmployeeAllocation?: (
    employeeId: string,
    payGroup: PayGroupType,
    allocations: CostCenterAllocation[]
  ) => void;
}

const STANDARD_COST_CENTERS: Array<{ code: string; name: string }> = [
  { code: 'CC-HQ-ADM', name: 'الإدارة العامة والمركز الرئيسي' },
  { code: 'CC-OPS-RYD', name: 'عمليات واستقدام فرع الرياض' },
  { code: 'CC-SHL-01', name: 'مركز الإيواء النموذجي والضيافة' },
  { code: 'CC-KAS-GOV', name: 'مشاريع المنافسات الحكومية (اعتماد)' },
  { code: 'CC-FIN-IT', name: 'المالية والتحول الرقمي' },
];

const PAY_GROUPS: PayGroupType[] = [
  'الإدارة العامة',
  'الفروع والتشغيل',
  'مراكز الإيواء',
  'الكوادر الميدانية',
];

export const HrAccountingAccrualsHub: React.FC<HrAccountingAccrualsHubProps> = ({
  employees,
  companyCode,
  companyName,
  payrollMonth,
  onUpdateEmployeeAllocation,
}) => {
  const { addNotification } = useAppStore();
  const isAllCompanies = !companyCode || companyCode.toUpperCase() === 'ALL';
  const safeCompany = (isAllCompanies ? 'SAF' : companyCode.toUpperCase()) as any;

  const [activeSubTab, setActiveSubTab] = useState<'ACCRUALS' | 'COST_CENTERS' | 'LEAVE_PAYOUT'>(
    'ACCRUALS'
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(
    payrollMonth || new Date().toISOString().slice(0, 7)
  );
  const [accrualRuns, setAccrualRuns] = useState<PersistedAccrualRun[]>([]);
  const [liveCostCenters, setLiveCostCenters] = useState<Array<{ code: string; name: string }>>([]);

  // Cost Center Split Editor State
  const [selectedEmpId, setSelectedEmpId] = useState<string>(employees[0]?.id || '');
  const [selectedPayGroup, setSelectedPayGroup] = useState<PayGroupType>('الإدارة العامة');
  const [allocRows, setAllocRows] = useState<CostCenterAllocation[]>([
    {
      code: 'CC-HQ-ADM',
      name: 'الإدارة العامة والمركز الرئيسي',
      percent: 60,
      costCenterCode: 'CC-HQ-ADM',
      costCenterName: 'الإدارة العامة والمركز الرئيسي',
      percentage: 60,
    },
    {
      code: 'CC-OPS-RYD',
      name: 'عمليات واستقدام فرع الرياض',
      percent: 40,
      costCenterCode: 'CC-OPS-RYD',
      costCenterName: 'عمليات واستقدام فرع الرياض',
      percentage: 40,
    },
  ]);

  // Advance Leave Salary Payout State
  const [leaveEmpId, setLeaveEmpId] = useState<string>(employees[0]?.id || '');
  const [approvedLeaveDays, setApprovedLeaveDays] = useState<number>(21);
  const [ticketPayout, setTicketPayout] = useState<number>(2400);

  useEffect(() => {
    if (payrollMonth) {
      setSelectedMonth(payrollMonth);
    }
  }, [payrollMonth]);

  // Sync selected employee IDs when employees list changes (e.g. company switch)
  useEffect(() => {
    if (employees.length === 0) {
      setSelectedEmpId('');
      setLeaveEmpId('');
      return;
    }
    if (!selectedEmpId || !employees.some((e) => e.id === selectedEmpId)) {
      setSelectedEmpId(employees[0].id);
    }
    if (!leaveEmpId || !employees.some((e) => e.id === leaveEmpId)) {
      setLeaveEmpId(employees[0].id);
    }
  }, [employees, selectedEmpId, leaveEmpId]);

  // Sync PayGroup & saved cost_center_allocations whenever the selected employee changes
  useEffect(() => {
    const emp = employees.find((e) => e.id === selectedEmpId);
    if (!emp) return;
    if (emp.pay_group && PAY_GROUPS.includes(emp.pay_group as PayGroupType)) {
      setSelectedPayGroup(emp.pay_group as PayGroupType);
    } else {
      setSelectedPayGroup('الإدارة العامة');
    }
    const savedAllocs = normalizeEmployeeAllocations(emp.cost_center_allocations);
    if (savedAllocs.length > 0) {
      setAllocRows(savedAllocs);
    } else {
      setAllocRows([
        {
          code: 'CC-HQ-ADM',
          name: 'الإدارة العامة والمركز الرئيسي',
          percent: 60,
          costCenterCode: 'CC-HQ-ADM',
          costCenterName: 'الإدارة العامة والمركز الرئيسي',
          percentage: 60,
        },
        {
          code: 'CC-OPS-RYD',
          name: 'عمليات واستقدام فرع الرياض',
          percent: 40,
          costCenterCode: 'CC-OPS-RYD',
          costCenterName: 'عمليات واستقدام فرع الرياض',
          percentage: 40,
        },
      ]);
    }
  }, [selectedEmpId, employees]);

  useEffect(() => {
    let mounted = true;
    const targetFilter = isAllCompanies ? 'all' : safeCompany;
    Promise.all([
      realErpDataStore.getRecords<any>('hr_accrual_runs', [], targetFilter),
      realErpDataStore.getRecords<any>('cost_centers', [], targetFilter),
    ]).then(([rows, ccs]) => {
      if (!mounted) return;
      const normalizedRuns = (Array.isArray(rows) ? rows : [])
        .map((r) => normalizePersistedAccrualRun(r, safeCompany))
        .filter((r) =>
          isAllCompanies
            ? r.company_id.toUpperCase() !== 'KAS'
            : r.company_id.toUpperCase() === String(safeCompany).toUpperCase()
        );
      setAccrualRuns(normalizedRuns);

      const scopedCcs = (Array.isArray(ccs) ? ccs : [])
        .filter((c) => {
          const cid = String(c?.company_id || 'SAF').toUpperCase();
          return isAllCompanies ? cid !== 'KAS' : cid === String(safeCompany).toUpperCase();
        })
        .map((c) => ({
          code: String(c?.code || c?.id || '').trim(),
          name: String(c?.name || c?.name_ar || 'مركز تكلفة').trim(),
        }))
        .filter((c) => Boolean(c.code));
      setLiveCostCenters(scopedCcs);
    });
    return () => {
      mounted = false;
    };
  }, [companyCode, isAllCompanies, safeCompany]);

  const availableCostCenters = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    STANDARD_COST_CENTERS.forEach((cc) => map.set(cc.code, cc));
    liveCostCenters.forEach((cc) => map.set(cc.code, cc));
    allocRows.forEach((row) => {
      if (row.code && !map.has(row.code)) {
        map.set(row.code, { code: row.code, name: row.name || row.code });
      }
    });
    return Array.from(map.values());
  }, [liveCostCenters, allocRows]);

  const liveAccrualPreview = useMemo(
    () =>
      WpsPayrollEngine.buildMonthlyHrAccrualsJournal(selectedMonth, safeCompany, employees),
    [selectedMonth, safeCompany, employees]
  );

  const allocTotalPercent = useMemo(
    () =>
      Math.round(
        allocRows.reduce((s, r) => s + (Number(r.percent ?? r.percentage) || 0), 0) * 100
      ) / 100,
    [allocRows]
  );

  const selectedLeaveEmp = useMemo(
    () => employees.find((e) => e.id === leaveEmpId) || employees[0],
    [employees, leaveEmpId]
  );

  const advanceLeavePreview = useMemo(
    () =>
      WpsPayrollEngine.calculateAdvanceLeavePayout(
        selectedLeaveEmp?.salary || 0,
        approvedLeaveDays,
        ticketPayout
      ),
    [selectedLeaveEmp, approvedLeaveDays, ticketPayout]
  );

  const handlePostMonthlyAccruals = async () => {
    if (employees.length === 0 || liveAccrualPreview.employeesCount <= 0) {
      addNotification({
        type: 'warning',
        title: 'لا يوجد موظفون نشطون لاحتساب المخصصات',
        message: 'لا يمكن ترحيل قيد مخصصات IAS 19 بدون كوادر نشطة في هذه المنشأة.',
      });
      return;
    }

    const jp = liveAccrualPreview.journalPayload;
    if (!jp.lines || jp.lines.length < 2 || jp.totalDebit <= 0 || !jp.isBalanced) {
      addNotification({
        type: 'warning',
        title: 'قيمة قيد المخصصات غير صالحة',
        message: 'لا توجد مبالغ مخصصات مستحقة قابلة للترحيل لهذا الشهر.',
      });
      return;
    }

    const existing = accrualRuns.find(
      (r) =>
        r.accrual_month === selectedMonth &&
        String(r.company_id || '').toUpperCase() === String(safeCompany).toUpperCase()
    );
    if (existing) {
      addNotification({
        type: 'warning',
        title: 'دورة المخصصات مرحلة مسبقاً',
        message: `تم ترحيل قيد مخصصات شهر ${selectedMonth} مسبقاً بالمرجع (${existing.gl_journal_ref}).`,
      });
      return;
    }

    const jvRef = `JV-ACC-${safeCompany}-${selectedMonth}`;
    const jvRes = journalEngine.createJournalEntry(safeCompany, {
      entryDate: jp.entryDate,
      entryType: 'AUTOMATIC',
      sourceModule: 'HR_PAYROLL',
      sourceReference: jvRef,
      description: jp.description,
      createdBy: 'محرك المخصصات المالي للموارد البشرية (IAS 19)',
      autoPost: true,
      lines: jp.lines.map((l) => ({
        accountCode: l.accountCode,
        accountName: l.accountName,
        debit: l.debit,
        credit: l.credit,
        costCenterCode: l.costCenterCode || 'CC-HR-ACC',
        description: l.memo,
      })),
    });

    if (jvRes.error || !jvRes.entry) {
      addNotification({
        type: 'error',
        title: 'تعذر ترحيل قيد المخصصات الشهرية',
        message: jvRes.error || `الفترة المحاسبية لشهر ${selectedMonth} مقفلة مالياً — لم يتم تسجيل الدورة كمرحلة.`,
      });
      return;
    }

    const postedRef = jvRes.entry.entryNumber || jvRef;
    await realErpDataStore.addRecord('company_journal_entries', {
      id: jvRes.entry.id,
      company_id: safeCompany,
      entry_number: postedRef,
      ref_no: postedRef,
      entry_date: jp.entryDate,
      date: jp.entryDate,
      branch: 'المركز المالي الرئيسي',
      description: jp.description,
      total_debit: jp.totalDebit,
      total_credit: jp.totalCredit,
      status: 'POSTED',
      source_module: 'HR_PAYROLL',
      source_reference: jvRef,
      lines: jvRes.entry.lines,
      _autoJournalPosted: true,
      created_at: new Date().toISOString(),
    });

    const newRun: PersistedAccrualRun = {
      id: `ACC-${safeCompany}-${selectedMonth}-${Date.now().toString().slice(-4)}`,
      company_id: String(safeCompany),
      accrual_month: selectedMonth,
      employees_count: liveAccrualPreview.employeesCount,
      eosb_provision: liveAccrualPreview.eosbProvisionAmount,
      eosb_provision_amount: liveAccrualPreview.eosbProvisionAmount,
      leave_provision: liveAccrualPreview.leaveProvisionAmount,
      leave_provision_amount: liveAccrualPreview.leaveProvisionAmount,
      ticket_provision: liveAccrualPreview.ticketProvisionAmount,
      ticket_provision_amount: liveAccrualPreview.ticketProvisionAmount,
      medical_amortization: liveAccrualPreview.medicalAmortizationAmount,
      medical_amortization_amount: liveAccrualPreview.medicalAmortizationAmount,
      total_accrual: liveAccrualPreview.totalAccrualAmount,
      total_accrual_amount: liveAccrualPreview.totalAccrualAmount,
      gl_journal_ref: postedRef,
      status: 'مرحل للأستاذ العام',
      created_at: new Date().toISOString().slice(0, 10),
    };

    await realErpDataStore.addRecord('hr_accrual_runs', newRun);
    setAccrualRuns((prev) => [newRun, ...prev]);

    addNotification({
      type: 'success',
      title: 'تم ترحيل قيد المخصصات الشهرية المتوازن (IAS 19)',
      message: `إجمالي المخصصات المرحلة للأستاذ العام بتاريخ (${jp.entryDate}): ⃁ ${newRun.total_accrual_amount.toLocaleString()} بمرجع (${postedRef}).`,
    });
  };

  const handleSaveCostCenterSplit = async () => {
    if (allocRows.length === 0) {
      addNotification({
        type: 'error',
        title: 'لا توجد مراكز تكلفة محددة',
        message: 'يرجى إضافة مركز تكلفة واحد على الأقل قبل الحفظ.',
      });
      return;
    }

    const hasInvalidPct = allocRows.some((r) => {
      const pct = Number(r.percent ?? r.percentage);
      return !Number.isFinite(pct) || pct <= 0 || pct > 100;
    });
    if (hasInvalidPct) {
      addNotification({
        type: 'error',
        title: 'نسبة توزيع غير صالحة',
        message: 'يجب أن تكون نسبة كل مركز تكلفة أكبر من 0% وألا تتجاوز 100%.',
      });
      return;
    }

    const seenCodes = new Set<string>();
    for (const row of allocRows) {
      const normCode = String(row.code || row.costCenterCode || '').trim().toUpperCase();
      if (!normCode) {
        addNotification({
          type: 'error',
          title: 'مركز تكلفة غير محدد',
          message: 'يرجى اختيار رمز مركز التكلفة لكل سطر.',
        });
        return;
      }
      if (seenCodes.has(normCode)) {
        addNotification({
          type: 'error',
          title: 'تكرار مركز التكلفة',
          message: `لا يمكن تكرار نفس مركز التكلفة (${normCode}) لنفس الموظف — ادمج النسبة في سطر واحد.`,
        });
        return;
      }
      seenCodes.add(normCode);
    }

    if (Math.abs(allocTotalPercent - 100) > 0.01) {
      addNotification({
        type: 'error',
        title: 'عدم اتزان نسب مراكز التكلفة',
        message: `يجب أن يساوي مجموع نسب التوزيع 100% تماماً دون زيادة أو نقصان (المجموع الحالي: ${allocTotalPercent}%).`,
      });
      return;
    }

    const emp = employees.find((e) => e.id === selectedEmpId);
    if (!emp) return;

    const dualSchemaAllocs: CostCenterAllocation[] = allocRows.map((r) => {
      const code = String(r.code || r.costCenterCode || '').trim();
      const name = String(r.name || r.costCenterName || code).trim();
      const pct = Math.round((Number(r.percent ?? r.percentage) || 0) * 100) / 100;
      return {
        code,
        name,
        percent: pct,
        costCenterCode: code,
        costCenterName: name,
        percentage: pct,
      };
    });

    const primaryAlloc = dualSchemaAllocs[0];
    const updatedEmpPayload = {
      pay_group: selectedPayGroup,
      cost_center_code: primaryAlloc?.code || '',
      cost_center: primaryAlloc?.name || '',
      allocation_percent: 100,
      cost_center_allocations: dualSchemaAllocs,
    };

    await Promise.all([
      realErpDataStore.updateRecord('hr_employees', emp.id, updatedEmpPayload as any),
      realErpDataStore.updateRecord('employees', emp.id, updatedEmpPayload as any),
    ]);

    setAllocRows(dualSchemaAllocs);
    if (onUpdateEmployeeAllocation) {
      onUpdateEmployeeAllocation(emp.id, selectedPayGroup, dualSchemaAllocs);
    }

    addNotification({
      type: 'success',
      title: 'حفظ توزيع مراكز التكلفة ومجموعة الرواتب',
      message: `تم ربط الموظف (${emp.name}) بمجموعة (${selectedPayGroup}) وتوزيع راتبه بنسبة 100% على (${dualSchemaAllocs.length}) مراكز تكلفة.`,
    });
  };

  const handlePostAdvanceLeaveSalary = async () => {
    if (!selectedLeaveEmp || advanceLeavePreview.totalUpfrontPayout <= 0) return;
    const todayIso = new Date().toISOString().slice(0, 10);
    const jvRef = `JV-LVPAY-${selectedLeaveEmp.employee_code || selectedLeaveEmp.id}-${Date.now().toString().slice(-4)}`;
    const amt = advanceLeavePreview.totalUpfrontPayout;
    const desc = `صرف مستحقات الإجازة السنوية مقدماً (${approvedLeaveDays} يوماً) وتذكرة السفر للموظف ${selectedLeaveEmp.name}`;

    const jvRes = journalEngine.createJournalEntry(safeCompany, {
      entryDate: todayIso,
      entryType: 'AUTOMATIC',
      sourceModule: 'HR_PAYROLL',
      sourceReference: jvRef,
      description: desc,
      createdBy: 'إدارة الموارد البشرية والمالية',
      autoPost: true,
      lines: [
        {
          accountCode: '210201',
          accountName: 'الرواتب والأجور المستحقة ومخصصات الإجازات والتذاكر',
          debit: amt,
          credit: 0,
          costCenterCode: 'CC-HR-ACC',
          description: `تسوية مخصص راتب إجازة (${approvedLeaveDays} يوماً) + تذكرة سفر`,
        },
        {
          accountCode: '110201',
          accountName: 'مصرف الراجحي - الحساب التشغيلي الرئيسي',
          debit: 0,
          credit: amt,
          costCenterCode: 'CC-HR-ACC',
          description: `تحويل بنكي مقدم لمستحقات إجازة الموظف ${selectedLeaveEmp.name}`,
        },
      ],
    });

    if (jvRes.error || !jvRes.entry) {
      addNotification({
        type: 'error',
        title: 'تعذر صرف راتب الإجازة مقدماً',
        message: jvRes.error || 'الفترة المحاسبية مقفلة مالياً — لا يمكن ترحيل قيد الصرف.',
      });
      return;
    }

    const postedRef = jvRes.entry.entryNumber || jvRef;
    await realErpDataStore.addRecord('company_journal_entries', {
      id: jvRes.entry.id,
      company_id: safeCompany,
      entry_number: postedRef,
      ref_no: postedRef,
      entry_date: todayIso,
      date: todayIso,
      branch: 'المركز المالي الرئيسي',
      description: desc,
      total_debit: amt,
      total_credit: amt,
      status: 'POSTED',
      source_module: 'HR_PAYROLL',
      source_reference: jvRef,
      lines: jvRes.entry.lines,
      _autoJournalPosted: true,
      created_at: new Date().toISOString(),
    });

    addNotification({
      type: 'success',
      title: 'تم صرف راتب الإجازة مقدماً وترحيل القيد',
      message: `صُرف مبلغ ⃁ ${amt.toLocaleString()} للموظف ${selectedLeaveEmp.name} وقُيد على حساب المخصصات (210201) بالمرجع (${postedRef}).`,
    });
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Banner */}
      <div className="rounded-[24px] bg-[#141414] text-[#ffffff] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#262626] text-xs font-bold text-[#ffffff] mb-2">
            <Calculator className="w-3.5 h-3.5" />
            <span>المركز المالي للموارد البشرية والمخصصات (IAS 19)</span>
          </div>
          <h3 className="text-lg font-bold text-[#ffffff] m-0">
            المخصصات الشهرية (IAS 19)، تقسيم مراكز التكلفة، وصرف راتب الإجازة مقدماً — {companyName}
          </h3>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {(
            [
              { id: 'ACCRUALS', label: 'المخصصات الشهرية الآلية (IAS 19)' },
              { id: 'COST_CENTERS', label: 'مجموعات الرواتب وتوزيع مراكز التكلفة' },
              { id: 'LEAVE_PAYOUT', label: 'صرف راتب الإجازة والتذاكر مقدماً' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveSubTab(t.id)}
              className={`px-4 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                activeSubTab === t.id
                  ? 'bg-[#ffffff] text-[#141414]'
                  : 'bg-[#262626] text-[#ffffff] hover:bg-[#262626]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {activeSubTab === 'ACCRUALS' && (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
              <div className="text-xs text-[#707070] mb-1">مخصص نهاية الخدمة الشهري (220301)</div>
              <div className="text-xl font-black font-mono text-[#141414]">
                ⃁ {liveAccrualPreview.eosbProvisionAmount.toLocaleString()}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">وفق معيار IAS 19 والمادة 84</div>
            </div>

            <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
              <div className="text-xs text-[#707070] mb-1">مخصص الإجازات السنوية المستحقة</div>
              <div className="text-xl font-black font-mono text-[#141414]">
                ⃁ {liveAccrualPreview.leaveProvisionAmount.toLocaleString()}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">1.75 إلى 2.5 يوم شهرياً (المادة 109)</div>
            </div>

            <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
              <div className="text-xs text-[#707070] mb-1">مخصص تذاكر السفر السنوية</div>
              <div className="text-xl font-black font-mono text-[#141414]">
                ⃁ {liveAccrualPreview.ticketProvisionAmount.toLocaleString()}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">استحقاق شهري تراكمي (1/12)</div>
            </div>

            <div className="rounded-[24px] bg-[#f3f3f3] border border-[#141414] p-5">
              <div className="text-xs font-bold text-[#141414] mb-1">
                إطفاء التأمين الطبي المقدم (110701)
              </div>
              <div className="text-xl font-black font-mono text-[#141414]">
                ⃁ {liveAccrualPreview.medicalAmortizationAmount.toLocaleString()}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">
                إجمالي قيد الشهر: ⃁ {liveAccrualPreview.totalAccrualAmount.toLocaleString()}
              </div>
            </div>
          </div>

          {/* Journal Preview + Post Button */}
          <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#e0e0e0] pb-4">
              <div className="flex items-center gap-3">
                <BookOpen className="w-5 h-5 text-[#141414]" />
                <div>
                  <h4 className="text-sm font-black text-[#141414] m-0">
                    معاينة قيد الاستحقاق الشهري المزدوج الجاهز للترحيل للأستاذ العام
                  </h4>
                  <p className="text-xs text-[#707070] m-0 mt-0.5">
                    عدد الموظفين المشمولين: {liveAccrualPreview.employeesCount} موظفاً نشطاً
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3.5 py-2 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-mono font-bold text-[#141414]"
                />
                <ExportDropdown sectionKey="hr_accrual_runs" data={accrualRuns} />
                <button
                  type="button"
                  onClick={handlePostMonthlyAccruals}
                  className="px-5 py-2.5 rounded-full bg-[#141414] text-[#ffffff] hover:bg-[#262626] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>اعتماد وترحيل قيد المخصصات للأستاذ العام</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#e0e0e0] text-[#707070]">
                    <th className="py-2.5 px-3 font-bold">رمز الحساب (المستوى 4)</th>
                    <th className="py-2.5 px-3 font-bold">اسم الحساب في شجرة الحسابات</th>
                    <th className="py-2.5 px-3 font-bold">مدين (⃁)</th>
                    <th className="py-2.5 px-3 font-bold">دائن (⃁)</th>
                    <th className="py-2.5 px-3 font-bold">البيان المحاسبي</th>
                  </tr>
                </thead>
                <tbody>
                  {liveAccrualPreview.journalPayload.lines.map((line, i) => (
                    <tr key={i} className="border-b border-[#f0f0f0]">
                      <td className="py-2.5 px-3 font-mono font-bold text-[#141414]">
                        {line.accountCode}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-[#141414]">{line.accountName}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-[#141414]">
                        {line.debit > 0 ? `⃁ ${line.debit.toLocaleString()}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-[#141414]">
                        {line.credit > 0 ? `⃁ ${line.credit.toLocaleString()}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#707070]">{line.memo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'COST_CENTERS' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PieChart className="w-5 h-5 text-[#141414]" />
                <h4 className="text-sm font-black text-[#141414] m-0">
                  تخصيص نسب مراكز التكلفة المتعددة للموظف (Multi-Cost-Center Split)
                </h4>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold font-mono ${
                  Math.abs(allocTotalPercent - 100) < 0.01
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'bg-[#f3f3f3] text-[#141414] border border-[#141414]'
                }`}
              >
                المجموع: {allocTotalPercent}%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1">اختر الموظف</label>
                <select
                  value={selectedEmpId}
                  onChange={(e) => setSelectedEmpId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414]"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} — ⃁ {emp.salary.toLocaleString()} ({emp.department})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1">
                  مجموعة الرواتب (Pay Group)
                </label>
                <select
                  value={selectedPayGroup}
                  onChange={(e) => setSelectedPayGroup(e.target.value as PayGroupType)}
                  className="w-full px-3.5 py-2.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414]"
                >
                  {PAY_GROUPS.map((pg) => (
                    <option key={pg} value={pg}>
                      {pg}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              {allocRows.map((row, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-[16px] bg-[#f3f3f3] flex items-center gap-3 flex-wrap sm:flex-nowrap"
                >
                  <select
                    value={row.code}
                    onChange={(e) => {
                      const found = availableCostCenters.find((c) => c.code === e.target.value);
                      if (!found) return;
                      setAllocRows((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? {
                                ...r,
                                code: found.code,
                                name: found.name,
                                costCenterCode: found.code,
                                costCenterName: found.name,
                              }
                            : r
                        )
                      );
                    }}
                    className="flex-1 px-3 py-2 rounded-[12px] bg-[#ffffff] border border-[#e0e0e0] text-xs font-bold text-[#141414]"
                  >
                    {availableCostCenters.map((cc) => (
                      <option key={cc.code} value={cc.code}>
                        {cc.code} — {cc.name}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={row.percent}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        setAllocRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, percent: val, percentage: val } : r
                          )
                        );
                      }}
                      className="w-20 px-3 py-2 rounded-[12px] bg-[#ffffff] border border-[#e0e0e0] text-xs font-mono font-bold text-center text-[#141414]"
                    />
                    <span className="text-xs font-bold text-[#707070]">%</span>
                  </div>

                  {allocRows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setAllocRows((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] hover:bg-[#e0e0e0] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => {
                  const usedCodes = new Set(allocRows.map((r) => r.code));
                  const nextCenter =
                    availableCostCenters.find((c) => !usedCodes.has(c.code)) ||
                    availableCostCenters[0] || {
                      code: 'CC-SHL-01',
                      name: 'مركز الإيواء النموذجي والضيافة',
                    };
                  const remPct = Math.max(1, Math.round((100 - allocTotalPercent) * 100) / 100);
                  setAllocRows((prev) => [
                    ...prev,
                    {
                      code: nextCenter.code,
                      name: nextCenter.name,
                      percent: remPct,
                      costCenterCode: nextCenter.code,
                      costCenterName: nextCenter.name,
                      percentage: remPct,
                    },
                  ]);
                }}
                className="px-4 py-2 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة مركز تكلفة مشترك</span>
              </button>

              <button
                type="button"
                onClick={handleSaveCostCenterSplit}
                className="px-6 py-2.5 rounded-full bg-[#141414] text-[#ffffff] hover:bg-[#262626] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>حفظ التوزيع وتطبيقه في قيد الرواتب</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#141414]" />
              <h4 className="text-sm font-black text-[#141414] m-0">
                ملخص مجموعات الرواتب المعتمدة (Pay Groups)
              </h4>
            </div>
            <div className="space-y-2.5">
              {PAY_GROUPS.map((pg, idx) => {
                const count = employees.filter(
                  (e) => (e.pay_group || PAY_GROUPS[idx % PAY_GROUPS.length]) === pg
                ).length;
                return (
                  <div
                    key={pg}
                    className="p-4 rounded-[16px] bg-[#ffffff] border border-[#e0e0e0] flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#141414]">{pg}</div>
                      <div className="text-[11px] text-[#707070]">
                        مسير مستقل وملف حماية أجور (SIF 4.0) مخصص
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold">
                      {count} موظف
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'LEAVE_PAYOUT' && (
        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-6 max-w-3xl space-y-5">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#141414]" />
            <h4 className="text-sm font-black text-[#141414] m-0">
              حاسبة وصرف راتب الإجازة السنوية والتذاكر مقدماً (المادة 109 من نظام العمل)
            </h4>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#141414] mb-1">الموظف المستحق</label>
              <select
                value={leaveEmpId}
                onChange={(e) => setLeaveEmpId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414]"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} (⃁ {emp.salary.toLocaleString()})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#141414] mb-1">
                عدد أيام الإجازة المعتمدة
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={approvedLeaveDays}
                onChange={(e) => setApprovedLeaveDays(Number(e.target.value) || 1)}
                className="w-full px-3.5 py-2.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-mono font-bold text-[#141414]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#141414] mb-1">
                بدل تذكرة السفر المرافق (⃁)
              </label>
              <input
                type="number"
                min={0}
                value={ticketPayout}
                onChange={(e) => setTicketPayout(Number(e.target.value) || 0)}
                className="w-full px-3.5 py-2.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-mono font-bold text-[#141414]"
              />
            </div>
          </div>

          <div className="p-5 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] grid grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-[#707070] block">أجر اليوم الفعلي</span>
              <strong className="text-sm font-mono text-[#141414]">
                ⃁ {advanceLeavePreview.dailyRate.toLocaleString()}
              </strong>
            </div>
            <div>
              <span className="text-[#707070] block">راتب أيام الإجازة</span>
              <strong className="text-sm font-mono text-[#141414]">
                ⃁ {advanceLeavePreview.leaveSalaryAmount.toLocaleString()}
              </strong>
            </div>
            <div>
              <span className="text-[#707070] block">إجمالي الصرف المقدم</span>
              <strong className="text-base font-black font-mono text-[#141414]">
                ⃁ {advanceLeavePreview.totalUpfrontPayout.toLocaleString()}
              </strong>
            </div>
          </div>

          <button
            type="button"
            onClick={handlePostAdvanceLeaveSalary}
            className="px-6 py-3 rounded-full bg-[#141414] text-[#ffffff] hover:bg-[#262626] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>اعتماد الصرف البنكي وترحيل قيد تسوية مخصص الإجازات (210201)</span>
          </button>
        </div>
      )}
    </div>
  );
};

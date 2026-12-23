import React, { useState, useEffect, useMemo } from 'react';
import { useModalEscape } from '../hooks/useModalEscape';
import { exportData } from '../services/exportService';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { useCostCenters, useTableMutation } from '../hooks/queries/useErpQueries';
import { useCompany } from '../contexts/CompanyContext';
import { useAppStore } from '../stores/appStore';
import { 
  PieChart, Plus, FileSpreadsheet, FileText, Search, X, Trash2, 
  DollarSign, ArrowDownRight, CheckCircle2, Users, BookOpen, Sliders
} from 'lucide-react';
import { realErpDataStore } from '../services/realErpDataStore';
import { journalEngine } from '../services/accounting/journalEngine';
import { isKasTradeCompany, scopeRecordsForCompany } from '../services/kasTradeScope';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';

export interface CostCenterAllocationItem {
  code: string;
  name: string;
  percent: number;
  costCenterCode: string;
  costCenterName: string;
  percentage: number;
}

export interface AllocatedEmployeeSummary {
  employeeId: string;
  name: string;
  jobTitle: string;
  department: string;
  percentage: number;
  monthlyGrossSalary: number;
  monthlyIas19Accrual: number;
  weightedMonthlyCost: number;
  rawEmployee: Record<string, any>;
}

export interface CostCenterRecord {
  id: string;
  company_id: string;
  code: string;
  name: string;
  manager_name?: string;
  budget: number;
  actual_spent: number;
  created_at: string;
}

const DEFAULT_MOCK_COST_CENTERS: CostCenterRecord[] = [
  {
    id: 'cc-1',
    company_id: 'SAF',
    code: 'CC-OPS-01',
    name: 'مركز تكلفة عمليات الاستقدام ومساند',
    manager_name: 'إدارة الاستقدام والتشغيل',
    budget: 0,
    actual_spent: 0,
    created_at: new Date().toISOString(),
  },
  {
    id: 'cc-2',
    company_id: 'SAF',
    code: 'CC-RENT-02',
    name: 'مركز تكلفة عقود التأجير والتشغيل',
    manager_name: 'إدارة التأجير والتشغيل المرن',
    budget: 0,
    actual_spent: 0,
    created_at: new Date().toISOString(),
  },
  {
    id: 'cc-3',
    company_id: 'SAF',
    code: 'CC-SHELTER-03',
    name: 'مركز إيواء وتغذية الرياض',
    manager_name: 'إدارة الإيواء والحركة',
    budget: 0,
    actual_spent: 0,
    created_at: new Date().toISOString(),
  },
];

const KAS_DEFAULT_COST_CENTERS: CostCenterRecord[] = [
  {
    id: 'kas-cc-1',
    company_id: 'KAS',
    code: 'CC-KAS-SHW',
    name: 'معرض السيارات الرئيسي — الرياض',
    manager_name: 'باسل خالد اللبودى',
    budget: 0,
    actual_spent: 0,
    created_at: new Date().toISOString(),
  },
  {
    id: 'kas-cc-2',
    company_id: 'KAS',
    code: 'CC-KAS-IML',
    name: 'قطاع الأميال والعقود التجارية',
    manager_name: 'ماجد عبدالرحمن الصالح',
    budget: 0,
    actual_spent: 0,
    created_at: new Date().toISOString(),
  },
  {
    id: 'kas-cc-3',
    company_id: 'KAS',
    code: 'CC-KAS-ETM',
    name: 'إدارة المنافسات وتوريدات اعتماد',
    manager_name: 'فيصل الحسن',
    budget: 0,
    actual_spent: 0,
    created_at: new Date().toISOString(),
  },
];

export const CostCentersPage: React.FC = () => {
  useModalEscape();
  const { activeCompanyId, activeCompany } = useCompany();
  const isKasTrade = isKasTradeCompany(activeCompanyId);
  const { data: rawCostCenters = [], isLoading } = useCostCenters();
  const { createItem, updateItem, deleteItem } = useTableMutation('cost_centers');
  const { addNotification } = useAppStore();

  const LEGACY_DEMO_CC_MANAGERS = new Set(['فهد العتيبي', 'محمد مصطفى', 'سهام الشاذلي']);
  const costCenters: CostCenterRecord[] = scopeRecordsForCompany(
    rawCostCenters.length > 0 ? rawCostCenters : DEFAULT_MOCK_COST_CENTERS,
    activeCompanyId,
    KAS_DEFAULT_COST_CENTERS
  ).map((c: any) => {
    const rawMgr = String(c.manager_name || '').trim();
    return {
      ...c,
      code: String(c.code || c.id || 'CC-00'),
      name: String(c.name || c.name_ar || 'مركز تكلفة'),
      manager_name: LEGACY_DEMO_CC_MANAGERS.has(rawMgr) ? 'إدارة القسم المختص' : rawMgr || undefined,
      budget: Number(c.budget ?? c.annual_budget ?? 0),
      actual_spent: Number(c.actual_spent ?? c.spent ?? 0),
    };
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);

  // Record Expense State
  const [selectedCostCenterForExpense, setSelectedCostCenterForExpense] = useState<CostCenterRecord | null>(null);
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDescription, setExpenseDescription] = useState('');
  const [expenseBeneficiary, setExpenseBeneficiary] = useState('');
  const [expensePaymentMethod, setExpensePaymentMethod] = useState('تحويل بنكي');

  const [name, setName] = useState('');
  const [managerName, setManagerName] = useState('');
  const [budget, setBudget] = useState('50000');

  // Live HR Employees & Journal Entries for Cost Center Allocation (Gap #2)
  const companyCode = activeCompanyId !== 'all' ? activeCompanyId : 'SAF';
  const [liveEmployees, setLiveEmployees] = useState<Record<string, any>[]>([]);
  const [liveStoreJournals, setLiveStoreJournals] = useState<Record<string, any>[]>([]);
  const [selectedCostCenterForDetails, setSelectedCostCenterForDetails] = useState<CostCenterRecord | null>(null);
  const [assignEmployeeId, setAssignEmployeeId] = useState<string>('');
  const [assignPercentage, setAssignPercentage] = useState<string>('50');
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let mounted = true;
    const loadLiveCostCenterSources = async () => {
      try {
        const [hrEmps, legacyEmps, storeJvs, finJvs] = await Promise.all([
          realErpDataStore.getRecords('hr_employees', [], activeCompanyId),
          realErpDataStore.getRecords('employees', [], activeCompanyId),
          realErpDataStore.getRecords('company_journal_entries', [], activeCompanyId),
          realErpDataStore.getRecords('finance_journals', [], activeCompanyId),
        ]);
        if (!mounted) return;

        const filterForActiveCompany = (rows: any[]) => {
          const scoped = scopeRecordsForCompany(Array.isArray(rows) ? rows : [], activeCompanyId, []);
          if (activeCompanyId === 'all') {
            return scoped.filter((r) => String(r?.company_id || 'SAF').toUpperCase() !== 'KAS');
          }
          return scoped.filter(
            (r) => String(r?.company_id || 'SAF').toUpperCase() === activeCompanyId.toUpperCase()
          );
        };

        const mergedMap = new Map<string, Record<string, any>>();
        [...filterForActiveCompany(legacyEmps), ...filterForActiveCompany(hrEmps)].forEach((emp: any) => {
          const key = String(emp?.id || emp?.employee_id || emp?.national_id || emp?.name || '');
          if (key) {
            mergedMap.set(key, { ...mergedMap.get(key), ...emp, id: emp.id || key });
          }
        });
        const empList = Array.from(mergedMap.values());
        setLiveEmployees(empList);
        setAssignEmployeeId((prev) => {
          if (empList.length === 0) return '';
          if (prev && empList.some((e) => String(e.id) === prev)) return prev;
          return String(empList[0].id);
        });
        setLiveStoreJournals([
          ...filterForActiveCompany(storeJvs),
          ...filterForActiveCompany(finJvs),
        ]);
      } catch {
        // Fallback if store read fails
      }
    };
    void loadLiveCostCenterSources();
    return () => {
      mounted = false;
    };
  }, [activeCompanyId, companyCode, refreshTick]);

  const engineJournals = useMemo(() => {
    return journalEngine.getJournalsByCompany(activeCompanyId);
  }, [activeCompanyId, refreshTick, costCenters.length]);

  const costCenterMetricsMap = useMemo(() => {
    const map: Record<
      string,
      {
        allocatedEmployees: AllocatedEmployeeSummary[];
        totalWeightedMonthlyCost: number;
        totalWeightedGrossSalary: number;
        totalWeightedIas19Accrual: number;
        totalPostedJournalsAmount: number;
        postedJournalItems: Array<{
          id: string;
          entryNumber: string;
          entryDate: string;
          description: string;
          amount: number;
          sourceModule: string;
        }>;
      }
    > = {};

    // Pre-resolve primary department fallback per unassigned employee so an employee is NEVER assigned >100% or by modulo
    const deptFallbackCenterByEmpId = new Map<string, string>();
    liveEmployees.forEach((emp) => {
      const hasExplicitAllocs =
        Array.isArray(emp.cost_center_allocations) && emp.cost_center_allocations.length > 0;
      const hasExplicitCode = Boolean(
        String(emp.cost_center_code || '').trim() || String(emp.cost_center || '').trim()
      );
      if (hasExplicitAllocs || hasExplicitCode) return;

      const deptStr = String(emp.department || emp.branch || emp.job_title || '');
      if (!deptStr) return;
      const matchedCc = costCenters.find(
        (cc) =>
          (cc.code.includes('OPS') &&
            (deptStr.includes('استقدام') || deptStr.includes('عمليات') || deptStr.includes('مساند'))) ||
          (cc.code.includes('RENT') &&
            (deptStr.includes('تأجير') || deptStr.includes('تشغيل') || deptStr.includes('سائق'))) ||
          (cc.code.includes('SHELTER') &&
            (deptStr.includes('إيواء') || deptStr.includes('تغذية') || deptStr.includes('رعاية')))
      );
      if (matchedCc) {
        deptFallbackCenterByEmpId.set(String(emp.id), matchedCc.code);
      }
    });

    costCenters.forEach((cc) => {
      const allocatedEmployees: AllocatedEmployeeSummary[] = [];
      let sumWeightedGross = 0;
      let sumWeightedIas19 = 0;

      liveEmployees.forEach((emp) => {
        const rawAllocs: any[] = Array.isArray(emp.cost_center_allocations)
          ? emp.cost_center_allocations
          : [];
        let matchedPct = 0;

        if (rawAllocs.length > 0) {
          const matchingRows = rawAllocs.filter(
            (a) =>
              String(a.costCenterCode || a.code || '').toLowerCase() === cc.code.toLowerCase() ||
              String(a.costCenterName || a.name || '').trim() === cc.name.trim()
          );
          if (matchingRows.length > 0) {
            matchedPct = matchingRows.reduce(
              (s, a) => s + (Number(a.percentage ?? a.percent ?? 0) || 0),
              0
            );
          }
        } else if (
          String(emp.cost_center_code || '').toLowerCase() === cc.code.toLowerCase() ||
          String(emp.cost_center || '').trim() === cc.name.trim()
        ) {
          matchedPct = Math.min(100, Math.max(0, Number(emp.allocation_percent ?? 100) || 0));
        } else if (deptFallbackCenterByEmpId.get(String(emp.id)) === cc.code) {
          matchedPct = 100;
        }

        if (matchedPct > 0) {
          const basic = Number(emp.basic_salary ?? emp.salary ?? 5500);
          const housing = Number(emp.housing_allowance ?? Math.round(basic * 0.25));
          const transport = Number(emp.transport_allowance ?? Math.round(basic * 0.1));
          const other = Number(emp.other_allowances ?? 0);
          const monthlyGrossSalary = basic + housing + transport + other;

          // IAS 19 Monthly Accrual: EOSB (basic+housing+transport)/24 + Annual Leave (21/360) + Ticket (200)
          const monthlyEosbAccrual = monthlyGrossSalary / 24;
          const monthlyLeaveAccrual = (monthlyGrossSalary * 21) / 360;
          const monthlyTicketAccrual = Number(emp.annual_ticket_amount ?? 2400) / 12;
          const monthlyIas19Accrual =
            Math.round((monthlyEosbAccrual + monthlyLeaveAccrual + monthlyTicketAccrual) * 100) / 100;

          const weight = matchedPct / 100;
          sumWeightedGross += monthlyGrossSalary * weight;
          sumWeightedIas19 += monthlyIas19Accrual * weight;
          const weightedMonthlyCost =
            Math.round((monthlyGrossSalary + monthlyIas19Accrual) * weight * 100) / 100;

          allocatedEmployees.push({
            employeeId: String(emp.id),
            name: String(emp.name || emp.full_name || 'موظف'),
            jobTitle: String(emp.job_title || emp.role || 'موظف'),
            department: String(emp.department || emp.branch || 'الإدارة العامة'),
            percentage: matchedPct,
            monthlyGrossSalary,
            monthlyIas19Accrual,
            weightedMonthlyCost,
            rawEmployee: emp,
          });
        }
      });

      const totalWeightedMonthlyCost =
        Math.round(allocatedEmployees.reduce((sum, item) => sum + item.weightedMonthlyCost, 0) * 100) / 100;
      const totalWeightedGrossSalary = Math.round(sumWeightedGross * 100) / 100;
      const totalWeightedIas19Accrual =
        Math.round((totalWeightedMonthlyCost - totalWeightedGrossSalary) * 100) / 100;

      // Collect posted journal entries for this cost center (deduplicated across journalEngine + store)
      const postedJournalItems: Array<{
        id: string;
        entryNumber: string;
        entryDate: string;
        description: string;
        amount: number;
        sourceModule: string;
      }> = [];
      const seenJournalKeys = new Set<string>();

      engineJournals
        .filter((j: any) => !j.status || j.status === 'POSTED')
        .forEach((j: any) => {
          const allLines = Array.isArray(j.lines) ? j.lines : [];
          const matchedLines = allLines.filter(
            (l: any) =>
              l.costCenterCode === cc.code ||
              l.costCenterName === cc.name ||
              (!l.costCenterCode && j.costCenterCode === cc.code)
          );
          if (matchedLines.length > 0) {
            const expOrAssetDebit = matchedLines
              .filter((l: any) => !String(l.accountCode || '').startsWith('4'))
              .reduce((s: number, l: any) => s + (Number(l.debit || 0) - Number(l.credit || 0)), 0);
            const revCredit = matchedLines
              .filter((l: any) => String(l.accountCode || '').startsWith('4'))
              .reduce((s: number, l: any) => s + (Number(l.credit || 0) - Number(l.debit || 0)), 0);
            const lineDebitSum = matchedLines.reduce((s: number, l: any) => s + Number(l.debit || 0), 0);
            const lineCreditSum = matchedLines.reduce((s: number, l: any) => s + Number(l.credit || 0), 0);
            const amt =
              Math.round(
                (expOrAssetDebit > 0
                  ? expOrAssetDebit
                  : revCredit > 0
                  ? revCredit
                  : Math.max(lineDebitSum, lineCreditSum)) * 100
              ) / 100;

            const jId = String(j.id || j.entryNumber || '');
            const entryNo = String(j.entryNumber || jId);
            const srcRef = String(j.sourceReference || '');
            const isDup =
              (jId && seenJournalKeys.has(jId)) ||
              (entryNo && seenJournalKeys.has(entryNo)) ||
              (srcRef && seenJournalKeys.has(`ref:${srcRef}`));

            if (!isDup && amt > 0) {
              if (jId) seenJournalKeys.add(jId);
              if (entryNo) seenJournalKeys.add(entryNo);
              if (srcRef) seenJournalKeys.add(`ref:${srcRef}`);
              postedJournalItems.push({
                id: jId || entryNo,
                entryNumber: entryNo,
                entryDate: String(j.entryDate || new Date().toISOString().slice(0, 10)),
                description: String(j.description || 'قيد يومية على مركز التكلفة'),
                amount: amt,
                sourceModule: String(j.sourceModule || 'JOURNAL_ENGINE'),
              });
            }
          }
        });

      liveStoreJournals.forEach((sj: any) => {
        const jId = String(sj.id || '');
        const entryNo = String(sj.entry_number || sj.ref_no || jId);
        const srcRef = String(sj.source_reference || '');
        const isDup =
          (jId && seenJournalKeys.has(jId)) ||
          (entryNo && seenJournalKeys.has(entryNo)) ||
          (srcRef && seenJournalKeys.has(`ref:${srcRef}`));
        if (isDup) return;

        const sjLines = Array.isArray(sj.lines) ? sj.lines : [];
        const matchedLines = sjLines.filter(
          (l: any) =>
            (l.costCenterCode || l.cost_center_code) === cc.code ||
            (l.costCenterName || l.cost_center_name) === cc.name
        );
        const sjCc = String(sj.cost_center_code || sj.costCenterCode || '');
        const headerMatches = sjCc === cc.code || String(sj.cost_center_name || '') === cc.name;

        let amt = 0;
        if (matchedLines.length > 0) {
          const lineDebit = matchedLines.reduce((s: number, l: any) => s + Number(l.debit || 0), 0);
          const lineCredit = matchedLines.reduce((s: number, l: any) => s + Number(l.credit || 0), 0);
          amt = Math.round(Math.max(lineDebit, lineCredit) * 100) / 100;
        } else if (headerMatches && sjLines.length === 0) {
          amt = Math.round((Number(sj.total_debit ?? sj.amount ?? 0) || 0) * 100) / 100;
        }

        if ((jId || entryNo) && amt > 0) {
          if (jId) seenJournalKeys.add(jId);
          if (entryNo) seenJournalKeys.add(entryNo);
          if (srcRef) seenJournalKeys.add(`ref:${srcRef}`);
          postedJournalItems.push({
            id: jId || entryNo,
            entryNumber: entryNo,
            entryDate: String(sj.entry_date || sj.date || new Date().toISOString().slice(0, 10)),
            description: String(sj.description || 'قيد محاسبي مرحل'),
            amount: amt,
            sourceModule: String(sj.source_module || 'HR_FINANCE'),
          });
        }
      });

      const totalPostedJournalsAmount =
        Math.round(postedJournalItems.reduce((s, item) => s + item.amount, 0) * 100) / 100;

      map[cc.code] = {
        allocatedEmployees,
        totalWeightedMonthlyCost,
        totalWeightedGrossSalary,
        totalWeightedIas19Accrual,
        totalPostedJournalsAmount,
        postedJournalItems,
      };
    });

    return map;
  }, [costCenters, liveEmployees, engineJournals, liveStoreJournals]);

  const handleSaveEmployeeAllocation = async (
    targetCc: CostCenterRecord,
    employeeId: string,
    newPct: number
  ) => {
    const rawNumeric = Number(newPct);
    if (!Number.isFinite(rawNumeric) || rawNumeric < 0 || rawNumeric > 100) {
      addNotification({
        title: 'نسبة التحميل غير صالحة',
        message: 'يجب أن تكون نسبة تحميل مركز التكلفة بين 0% و 100%.',
        type: 'warning',
      });
      return;
    }
    const cleanPct = Math.round(rawNumeric * 100) / 100;
    const emp = liveEmployees.find((e) => String(e.id) === String(employeeId));
    if (!emp) return;

    const existingAllocs: CostCenterAllocationItem[] = Array.isArray(emp.cost_center_allocations)
      ? emp.cost_center_allocations
          .map((a: any) => {
            const cCode = String(a.costCenterCode || a.code || '').trim();
            const cName = String(a.costCenterName || a.name || cCode).trim();
            const pct = Number(a.percentage ?? a.percent ?? 0) || 0;
            return {
              code: cCode,
              name: cName,
              percent: pct,
              costCenterCode: cCode,
              costCenterName: cName,
              percentage: pct,
            };
          })
          .filter((a: CostCenterAllocationItem) => Boolean(a.code) && a.percent > 0)
      : emp.cost_center_code
      ? [
          {
            code: String(emp.cost_center_code),
            name: String(emp.cost_center || emp.cost_center_code),
            percent: Number(emp.allocation_percent ?? 100) || 0,
            costCenterCode: String(emp.cost_center_code),
            costCenterName: String(emp.cost_center || emp.cost_center_code),
            percentage: Number(emp.allocation_percent ?? 100) || 0,
          },
        ]
      : [];

    const otherAllocs = existingAllocs.filter(
      (a) => a.costCenterCode.toLowerCase() !== targetCc.code.toLowerCase()
    );
    const otherTotal = Math.round(
      otherAllocs.reduce((sum, a) => sum + (Number(a.percentage) || 0), 0) * 100
    ) / 100;

    if (otherTotal + cleanPct > 100.001) {
      const maxRemaining = Math.max(0, Math.round((100 - otherTotal) * 100) / 100);
      addNotification({
        title: 'تجاوز سقف التوزيع الكلي (100%)',
        message: `إجمالي نسب تحميل الموظف (${emp.name || emp.full_name}) على المراكز الأخرى يبلغ (${otherTotal}%). الحد الأقصى المتاح لهذا المركز هو (${maxRemaining}%).`,
        type: 'error',
      });
      return;
    }

    const updatedAllocs: CostCenterAllocationItem[] =
      cleanPct > 0
        ? [
            ...otherAllocs,
            {
              code: targetCc.code,
              name: targetCc.name,
              percent: cleanPct,
              costCenterCode: targetCc.code,
              costCenterName: targetCc.name,
              percentage: cleanPct,
            },
          ]
        : otherAllocs;

    const primaryAlloc = updatedAllocs[0];
    const updatedFields = {
      cost_center_code: primaryAlloc ? primaryAlloc.code : '',
      cost_center: primaryAlloc ? primaryAlloc.name : '',
      allocation_percent: updatedAllocs.reduce((s, a) => s + a.percent, 0),
      cost_center_allocations: updatedAllocs,
    };

    await realErpDataStore.updateRecord<any>('hr_employees', String(emp.id), updatedFields);
    await realErpDataStore.updateRecord<any>('employees', String(emp.id), updatedFields);

    setLiveEmployees((prev) =>
      prev.map((item) => (String(item.id) === String(emp.id) ? { ...item, ...updatedFields } : item))
    );
    setRefreshTick((t) => t + 1);

    addNotification({
      title: 'تحديث توزيع مركز التكلفة للموظف',
      message: `تم اعتماد تحميل الموظف (${emp.name || emp.full_name}) بنسبة ${cleanPct}% على (${targetCc.name} - ${targetCc.code}) بإجمالي توزيع (${updatedFields.allocation_percent}%).`,
      type: 'success',
    });
  };

  const handlePostCostCenterHrAccrualJournal = async (targetCc: CostCenterRecord) => {
    const metrics = costCenterMetricsMap[targetCc.code];
    if (!metrics || metrics.totalWeightedMonthlyCost <= 0) return;

    const targetCompany = (activeCompanyId !== 'all' ? activeCompanyId : 'SAF') as any;
    const totalAmt = metrics.totalWeightedMonthlyCost;
    const grossPart = Math.max(0, metrics.totalWeightedGrossSalary);
    const ias19Part = Math.max(0, Math.round((totalAmt - grossPart) * 100) / 100);
    const entryDate = new Date().toISOString().slice(0, 10);
    const refNo = `CC-HR-${targetCc.code}-${Date.now().toString().slice(-4)}`;
    const desc = `تحميل رواتب ومخصصات IAS 19 لعدد (${metrics.allocatedEmployees.length}) موظفين على ${targetCc.name} [${targetCc.code}]`;

    const jvLines: Array<{
      accountCode: string;
      accountName: string;
      description: string;
      debit: number;
      credit: number;
      costCenterCode: string;
      costCenterName: string;
    }> = [];

    if (grossPart > 0) {
      jvLines.push(
        {
          accountCode: '530101',
          accountName: 'الرواتب الأساسية وبدلات السكن والنقل للموظفين الإداريين',
          description: `${desc} — الرواتب والبدلات`,
          debit: grossPart,
          credit: 0,
          costCenterCode: targetCc.code,
          costCenterName: targetCc.name,
        },
        {
          accountCode: '210201',
          accountName: 'الرواتب والأجور المستحقة وأمانات التأمينات الاجتماعية (WPS & GOSI)',
          description: `${desc} — رواتب مستحقة`,
          debit: 0,
          credit: grossPart,
          costCenterCode: targetCc.code,
          costCenterName: targetCc.name,
        }
      );
    }
    if (ias19Part > 0) {
      jvLines.push(
        {
          accountCode: '530102',
          accountName: 'حصة الشركة في التأمينات الاجتماعية والتأمين الطبي ومكافأة نهاية الخدمة',
          description: `${desc} — مخصصات IAS 19`,
          debit: ias19Part,
          credit: 0,
          costCenterCode: targetCc.code,
          costCenterName: targetCc.name,
        },
        {
          accountCode: '220301',
          accountName: 'مخصص مكافأة نهاية الخدمة للكادر الإداري والعمليات (تقييم اكتواري IAS 19)',
          description: `${desc} — مخصص مكافأة نهاية الخدمة`,
          debit: 0,
          credit: ias19Part,
          costCenterCode: targetCc.code,
          costCenterName: targetCc.name,
        }
      );
    }

    const res = journalEngine.createJournalEntry(targetCompany, {
      entryDate,
      entryType: 'AUTOMATIC',
      sourceModule: 'HR_COST_CENTER_ALLOCATION',
      sourceReference: refNo,
      description: desc,
      costCenterCode: targetCc.code,
      createdBy: 'محرك توزيع مراكز التكلفة وIAS 19',
      autoPost: true,
      lines: jvLines,
    });

    if (res.error || !res.entry) {
      addNotification({
        title: 'تعذر ترحيل قيد تحميل الكوادر (الفترة مقفلة)',
        message: res.error || 'الفترة المحاسبية مقفلة مالياً — لم يتم تعديل مصروفات المركز.',
        type: 'error',
      });
      return;
    }

    await realErpDataStore.addRecord('company_journal_entries', {
      id: res.entry.id,
      company_id: targetCompany,
      entry_number: res.entry.entryNumber,
      ref_no: res.entry.entryNumber,
      entry_date: entryDate,
      date: entryDate,
      entry_type: 'AUTOMATIC',
      source_module: 'HR_COST_CENTER_ALLOCATION',
      source_reference: refNo,
      description: desc,
      total_debit: totalAmt,
      total_credit: totalAmt,
      status: 'POSTED',
      cost_center_code: targetCc.code,
      cost_center_name: targetCc.name,
      lines: res.entry.lines,
      _autoJournalPosted: true,
      created_by: 'محرك توزيع مراكز التكلفة وIAS 19',
      created_at: new Date().toISOString(),
    });

    await updateItem.mutateAsync({
      id: targetCc.id,
      data: {
        actual_spent: Math.round(((targetCc.actual_spent || 0) + totalAmt) * 100) / 100,
      },
    });

    setRefreshTick((t) => t + 1);
    addNotification({
      title: 'تم ترحيل قيد تحميل الكوادر ومخصصات IAS 19',
      message: `تم ترحيل القيد (${res.entry.entryNumber}) بقيمة ${totalAmt.toLocaleString()} ⃁ على مركز التكلفة (${targetCc.code}).`,
      type: 'success',
    });
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCostCenterForExpense || !expenseAmount) return;

    const amt = Math.round((parseFloat(expenseAmount) || 0) * 100) / 100;
    if (amt <= 0) {
      addNotification({
        title: 'قيمة المصروف غير صالحة',
        message: 'يرجى إدخال مبلغ مصروف أكبر من صفر.',
        type: 'warning',
      });
      return;
    }

    const entryDate = new Date().toISOString().slice(0, 10);
    const targetCompany = (activeCompanyId !== 'all' ? activeCompanyId : 'SAF') as any;
    const voucherId = `VOUCH-CC-${Date.now().toString().slice(-5)}`;
    const voucherNo = `PAY-CC-${Date.now().toString().slice(-4)}`;
    const jvDesc = `قيد مصروف مركز تكلفة (${selectedCostCenterForExpense.name}): ${expenseDescription || 'مصروفات تشغيلية'}`;

    // 1. Post balanced double-entry Journal Entry via journalEngine FIRST and enforce period locks
    const postedRes = journalEngine.autoPostOperationalTransaction({
      companyId: targetCompany,
      transactionType: 'COST_CENTER_EXPENSE',
      referenceNumber: voucherNo,
      entryDate,
      description: jvDesc,
      amount: amt,
      paymentChannel: expensePaymentMethod.includes('نقد') ? 'CASH' : 'BANK',
      costCenterCode: selectedCostCenterForExpense.code,
      createdBy: 'إدارة مراكز التكلفة',
    });

    if (postedRes.error || !postedRes.entry) {
      addNotification({
        title: 'تعذر قيد المصروف (الفترة المالية مقفلة)',
        message: postedRes.error || 'لا يمكن قيد المصروف في فترة محاسبية مقفلة.',
        type: 'error',
      });
      return;
    }

    // 2. Update cost center actual_spent only after journalEngine succeeds
    const newSpent = Math.round(((selectedCostCenterForExpense.actual_spent || 0) + amt) * 100) / 100;
    await updateItem.mutateAsync({
      id: selectedCostCenterForExpense.id,
      data: {
        actual_spent: newSpent,
      },
    });

    // 3. Register disbursement voucher with _autoJournalPosted: true to prevent 2x auto-posting
    const voucher = {
      id: voucherId,
      voucher_number: voucherNo,
      voucher_no: voucherNo,
      voucher_type: 'سند صرف',
      type: 'صرف',
      date: entryDate,
      beneficiary: expenseBeneficiary || selectedCostCenterForExpense.name,
      payee: expenseBeneficiary || selectedCostCenterForExpense.name,
      amount: amt,
      payment_method: expensePaymentMethod,
      cost_center: selectedCostCenterForExpense.code,
      branch: selectedCostCenterForExpense.name,
      description: `مصروف مسجل على ${selectedCostCenterForExpense.name} [${selectedCostCenterForExpense.code}]: ${expenseDescription}`,
      status: 'معتمد ومصروف',
      created_by: 'إدارة مراكز التكلفة',
      company_id: targetCompany,
      _autoJournalPosted: true,
      created_at: new Date().toISOString(),
    };
    await realErpDataStore.addRecord('vouchers', voucher);

    const newJournal = {
      id: postedRes.entry.id,
      company_id: targetCompany,
      entry_number: postedRes.entry.entryNumber,
      ref_no: postedRes.entry.entryNumber,
      entry_date: entryDate,
      date: entryDate,
      entry_type: 'AUTOMATIC',
      source_module: 'EXPENSE',
      source_reference: voucherNo,
      description: jvDesc,
      total_debit: amt,
      total_credit: amt,
      status: 'POSTED',
      branch_name: 'فرع الرياض الرئيسي',
      cost_center_code: selectedCostCenterForExpense.code,
      lines: postedRes.entry.lines,
      _autoJournalPosted: true,
      created_by: 'النظام المحاسبي الآلي',
      approved_by: 'المدير المالي',
      created_at: new Date().toISOString(),
    };
    await realErpDataStore.addRecord('company_journal_entries', newJournal);

    setRefreshTick((t) => t + 1);
    addNotification({
      title: 'تسجيل مصروف وترحيل القيد لميزان المراجعة',
      message: `تم قيد مصروف بقيمة ${amt.toLocaleString()} ⃁ على (${selectedCostCenterForExpense.name}) وترحيل القيد المزدوج (#${newJournal.entry_number}) إلى شجرة الحسابات وميزان المراجعة IFRS.`,
      type: 'success',
    });

    setSelectedCostCenterForExpense(null);
    setExpenseAmount('');
    setExpenseDescription('');
    setExpenseBeneficiary('');
  };

  const handleAddCostCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name) return;

    const companyCode = activeCompanyId !== 'all' ? activeCompanyId : 'SAF';
    const code = `CC-${companyCode}-${String(costCenters.length + 1).padStart(2, '0')}`;

    const newRecord = {
      company_id: companyCode,
      code,
      name,
      manager_name: managerName || 'مشرف القسم',
      budget: parseFloat(budget) || 0,
      actual_spent: 0,
    };

    await createItem.mutateAsync(newRecord);
    setShowAddModal(false);
    setName('');
    setManagerName('');
    setBudget('0');
  };

  const filteredCostCenters = costCenters.filter(
    (c) =>
      c.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.name.includes(searchQuery) ||
      (c.manager_name && c.manager_name.includes(searchQuery))
  );

  const totalBudget = costCenters.reduce((sum, c) => sum + (c.budget || 0), 0);
  const totalSpent = costCenters.reduce((sum, c) => sum + (c.actual_spent || 0), 0);
  const remainingBudget = totalBudget - totalSpent;

  return (
    <div className="space-y-6 motion-silk-enter">
      {/* Header */}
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
            type="inventory-custody"
            size="sm"
            showBackground={false}
            className="!w-16 !h-14 shrink-0"
          />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>ANALYTICAL ACCOUNTING</span>
            </div>
            <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 330, letterSpacing: '-0.02em', color: '#ffffff', margin: 0, fontFamily: 'var(--font-family-display)' }}>
              مراكز التكلفة والمحاسبة التحليلية
            </h1>
            <p style={{ fontSize: '13px', color: '#adadad', margin: '4px 0 0 0', fontWeight: 420 }}>
              إدارة الميزانيات المعتمدة والمصروفات الفعلية per Cost Center لـ{' '}
              <strong style={{ color: '#ffffff' }}>{activeCompany.name}</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setShowAddModal(true)}
            className="button-white-pill motion-spring-press"
            style={{ fontSize: '12.5px', padding: '6px 18px', minHeight: '38px' }}
          >
            <Plus className="w-4 h-4 ml-1" />
            <span>+ إضافة مركز تكلفة جديد</span>
          </button>
          <ExportDropdown
            sectionKey="cost_centers"
            data={filteredCostCenters}
            customTitle={`مراكز التكلفة - ${activeCompany.name}`}
            variant="outline-dark"
            buttonLabel="تصدير التقارير (10 صيغ)"
          />
        </div>
      </div>

      {/* KPI Cards */}
      <div className="stat-card-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '13px', color: '#707070', fontWeight: 550 }}>إجمالي الميزانيات المخصصة</span>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>{totalBudget.toLocaleString()} ⃁</div>
          <span className="pill-tag-shade" style={{ fontSize: '11px', marginTop: '10px' }}>{costCenters.length} مراكز نشطة</span>
        </div>

        <div className="card-pricing-featured" style={{ padding: '24px', borderRadius: '16px', background: '#141414', color: '#ffffff' }}>
          <span style={{ fontSize: '13px', color: '#adadad', fontWeight: 550 }}>إجمالي المنصرف الفعلي</span>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#ffffff', marginTop: '6px', letterSpacing: '-0.02em' }}>{totalSpent.toLocaleString()} ⃁</div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>
            معدل الصرف: {totalBudget > 0 ? ((totalSpent / totalBudget) * 100).toFixed(1) : 0}%
          </span>
        </div>

        <div className="card-pistachio-band" style={{ padding: '24px', borderRadius: '16px' }}>
          <span style={{ fontSize: '13px', color: '#141414', fontWeight: 550 }}>المتبقي من الميزانية المعتمدة</span>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>{remainingBudget.toLocaleString()} ⃁</div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>سيولة متبقية</span>
        </div>

        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '13px', color: '#707070', fontWeight: 550 }}>إجمالي التحميل الشهري للكوادر (HR + IAS 19)</span>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>
            {Object.values(costCenterMetricsMap)
              .reduce((s, m) => s + m.totalWeightedMonthlyCost, 0)
              .toLocaleString()}{' '}
            ⃁
          </div>
          <span className="pill-tag-shade" style={{ fontSize: '11px', marginTop: '10px' }}>
            {liveEmployees.length} موظف موزع على المراكز
          </span>
        </div>
      </div>

      {/* Table Card */}
      <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
        <div className="flex items-center justify-between p-4 border-b border-[#e0e0e0] bg-white flex-wrap gap-3">
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 absolute right-3 top-3 text-[#707070]" />
            <input
              type="text"
              aria-label="ابحث بكود المركز، الاسم، أو المسؤول"
              placeholder="ابحث بكود المركز، الاسم، أو المسؤول..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="text-input"
              style={{ width: '100%', height: '36px', minHeight: '36px', borderRadius: '9999px', paddingRight: '36px', fontSize: '12px' }}
            />
          </div>
          <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
            العدد: {filteredCostCenters.length} مراكز
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs text-[#141414]">
            <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
              <tr>
                <th className="p-3.5">كود المركز</th>
                <th className="p-3.5">اسم مركز التكلفة</th>
                <th className="p-3.5">المسؤول</th>
                <th className="p-3.5">الكوادر والرواتب المحملة (IAS 19)</th>
                <th className="p-3.5">القيود المرحلة</th>
                <th className="p-3.5">الميزانية المعتمدة</th>
                <th className="p-3.5">المنصرف الفعلي</th>
                <th className="p-3.5">المتبقي</th>
                <th className="p-3.5">نسبة الاستهلاك</th>
                <th className="p-3.5 text-center">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e0e0e0]">
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-[#707070]">
                    جاري استرجاع مراكز التكلفة...
                  </td>
                </tr>
              ) : filteredCostCenters.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-[#707070]">
                    لا توجد مراكز تكلفة مسجلة
                  </td>
                </tr>
              ) : (
                filteredCostCenters.map((c) => {
                  const spentPct = c.budget > 0 ? Math.min(100, Math.round((c.actual_spent / c.budget) * 100)) : 0;
                  const remaining = c.budget - c.actual_spent;
                  const ccMetrics = costCenterMetricsMap[c.code] || {
                    allocatedEmployees: [],
                    totalWeightedMonthlyCost: 0,
                    totalPostedJournalsAmount: 0,
                    postedJournalItems: [],
                  };

                  return (
                    <tr key={c.id} className="hover:bg-[#f3f3f3] transition-colors">
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{c.code}</td>
                      <td className="p-3.5 font-bold text-[#141414]">{c.name}</td>
                      <td className="p-3.5 text-[#141414]">
                        <div className="flex items-center gap-2">
                          <CorporateAvatar
                            name={c.manager_name || 'مشرف القسم'}
                            departmentId="finance"
                            size="xs"
                            status="verified"
                          />
                          <span>{c.manager_name || 'غير محدد'}</span>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-[#141414]">
                            {ccMetrics.allocatedEmployees.length} موظف • {ccMetrics.totalWeightedMonthlyCost.toLocaleString()} ⃁/شهرياً
                          </span>
                          <span className="text-[10.5px] text-[#707070]">
                            شامل الرواتب ومخصص IAS 19
                          </span>
                        </div>
                      </td>
                      <td className="p-3.5 font-mono">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-[#141414]">
                            {ccMetrics.totalPostedJournalsAmount.toLocaleString()} ⃁
                          </span>
                          <span className="text-[10px] text-[#707070] font-sans">
                            {ccMetrics.postedJournalItems.length} قيود مرحلة
                          </span>
                        </div>
                      </td>
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{c.budget.toLocaleString()} ⃁</td>
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{c.actual_spent.toLocaleString()} ⃁</td>
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{remaining.toLocaleString()} ⃁</td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 bg-[#f3f3f3] h-2 rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#141414]"
                              style={{ width: `${spentPct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono font-bold text-[#141414]">{spentPct}%</span>
                        </div>
                      </td>
                      <td className="p-3.5 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          <button
                            onClick={() => setSelectedCostCenterForDetails(c)}
                            className="button-primary-pill bg-[#141414] text-white flex items-center gap-1 font-bold"
                            style={{ padding: '3px 10px', fontSize: '11px', minHeight: '26px' }}
                            title="تفصيل الكوادر والقيود المحملة على مركز التكلفة"
                          >
                            <Users className="w-3 h-3 text-white" />
                            <span>الكوادر والقيود ({ccMetrics.allocatedEmployees.length})</span>
                          </button>
                          <button
                            onClick={() => setSelectedCostCenterForExpense(c)}
                            className="button-outline-on-light text-[#141414] hover:bg-[#e0e0e0] flex items-center gap-1 font-bold"
                            style={{ padding: '3px 8px', fontSize: '11px', minHeight: '26px' }}
                            title="تسجيل مصروف وقيد سند صرف"
                          >
                            <DollarSign className="w-3 h-3 text-[#141414]" />
                            <span>تسجيل مصروف</span>
                          </button>
                          <button
                            onClick={() => {
                              deleteItem.mutate(c.id);
                              addNotification({
                                title: 'حذف مركز التكلفة',
                                message: `تم حذف مركز التكلفة (${c.name}) بنجاح.`,
                                type: 'info',
                              });
                            }}
                            aria-label="حذف المركز"
                            className="p-1 text-[#707070] hover:text-[#141414] transition-colors"
                            title="حذف المركز"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cost Center & Branch Profitability Matrix (قائمة الدخل التحليلية ومصفوفة ربحية مراكز التكلفة والفروع — Cost Center P&L) */}
      <div className="bg-white p-6 rounded-3xl border border-[#e0e0e0] space-y-4">
        <div className="flex items-center justify-between border-b border-[#e0e0e0] pb-4 flex-wrap gap-3">
          <div>
            <h3 className="text-base font-bold text-[#141414] m-0">
              قائمة الدخل التحليلية ومصفوفة ربحية مراكز التكلفة والفروع (Cost Center & Branch P&L Matrix)
            </h3>
            <p className="text-xs text-[#707070] mt-0.5">
              قياس الإيرادات المولدة، المصروفات الفعلية، وصافي هامش المساهمة الربحية لكل مركز تكلفة وفرع تشغيلي مرتبط بدفتر اليومية العام
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold">
            مرتبط لحظياً بمحرك القيود (IFRS 8 — القطاعات التشغيلية)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
              <tr>
                <th className="p-3">كود المركز</th>
                <th className="p-3">مركز التكلفة / القطاع التشغيلي</th>
                <th className="p-3 font-mono">الإيرادات المحققة (⃁)</th>
                <th className="p-3 font-mono">المصروفات المباشرة والتشغيلية (⃁)</th>
                <th className="p-3 font-mono bg-[#f3f3f3]">صافي المساهمة الربحية (⃁)</th>
                <th className="p-3 font-mono">هامش الربحية %</th>
                <th className="p-3 font-mono">الموازنة المعتمدة (⃁)</th>
                <th className="p-3 text-center">تقييم الكفاءة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e0e0e0]">
              {(() => {
                const companyJournals = engineJournals.filter((j: any) => j.status === 'POSTED');
                return filteredCostCenters.map((cc) => {
                  let ledgerRev = 0;
                  let ledgerExp = 0;
                  let selfPostedCcExp = 0;

                  companyJournals.forEach((j: any) => {
                    const isSelfRecorded =
                      j.sourceModule === 'COST_CENTER_EXPENSE' ||
                      j.sourceModule === 'HR_COST_CENTER_ALLOCATION';
                    (Array.isArray(j.lines) ? j.lines : []).forEach((l: any) => {
                      if (l.costCenterCode !== cc.code) return;
                      const acc = String(l.accountCode || '');
                      if (acc.startsWith('4')) {
                        ledgerRev += (Number(l.credit) || 0) - (Number(l.debit) || 0);
                      } else if (acc.startsWith('5')) {
                        const netExp = (Number(l.debit) || 0) - (Number(l.credit) || 0);
                        ledgerExp += netExp;
                        if (isSelfRecorded) {
                          selfPostedCcExp += netExp;
                        }
                      }
                    });
                  });

                  const totalRev = Math.round(Math.max(0, ledgerRev) * 100) / 100;
                  // Prevent 2x double-counting: actual_spent is already reflected in selfPostedCcExp when posted via CostCentersPage
                  const unpostedBaseline = Math.max(0, (Number(cc.actual_spent) || 0) - Math.max(0, selfPostedCcExp));
                  const totalExp = Math.round((Math.max(0, ledgerExp) + unpostedBaseline) * 100) / 100;
                  const netContribution = Math.round((totalRev - totalExp) * 100) / 100;
                  const marginPct = totalRev > 0 ? (netContribution / totalRev) * 100 : 0;

                  return (
                    <tr key={`pnl_${cc.id}`} className="hover:bg-[#f3f3f3]/40">
                      <td className="p-3 font-mono font-bold text-[#141414]">{cc.code}</td>
                      <td className="p-3 font-bold text-[#141414]">{cc.name}</td>
                      <td className="p-3 font-mono font-semibold text-[#141414]">{totalRev.toLocaleString()} ⃁</td>
                      <td className="p-3 font-mono text-[#707070]">{totalExp.toLocaleString()} ⃁</td>
                      <td className="p-3 font-mono font-bold bg-[#f3f3f3] text-[#141414]">
                        {netContribution.toLocaleString()} ⃁
                      </td>
                      <td className="p-3 font-mono font-bold text-[#141414]">{marginPct.toFixed(1)}%</td>
                      <td className="p-3 font-mono text-[#707070]">{cc.budget.toLocaleString()} ⃁</td>
                      <td className="p-3 text-center">
                        <span className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold">
                          {marginPct >= 35 ? 'مركز ربحية ممتاز' : marginPct >= 15 ? 'أداء متوازن' : 'يتطلب ضبط تكاليف'}
                        </span>
                      </td>
                    </tr>
                  );
                });
              })()}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Cost Center Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowAddModal(false); }}>
          <div className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto font-sans max-h-[90vh]">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-base text-[#141414] flex items-center gap-2">
                <PieChart className="w-4 h-4 text-[#141414]" />
                <span>إضافة مركز تكلفة تحليلي جديد</span>
              </h3>
              <button onClick={() => setShowAddModal(false)} className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#141414] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddCostCenter} className="p-6 space-y-4 bg-white text-[#141414]">
              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">اسم مركز التكلفة *</label>
                <input
                  type="text"
                  placeholder={isKasTrade ? 'مثال: المعرض التجاري، مستودعات كاس، قطاع الأميال...' : 'مثال: مركز تكلفة فرع جدة، إيواء الرياض...'}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">اسم المشرف / المسؤول</label>
                <input
                  type="text"
                  placeholder="اسم مدير المركز..."
                  value={managerName}
                  onChange={(e) => setManagerName(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">الميزانية التقديرية المعتمدة (⃁) *</label>
                <input
                  type="number"
                  placeholder="50000"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono font-bold focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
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
                  حفظ واعتماد المركز
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Record Expense Modal */}
      {selectedCostCenterForExpense && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setSelectedCostCenterForExpense(null); }}>
          <div className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto font-sans animate-in fade-in zoom-in-95 max-h-[90vh]">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-[#141414]" />
                <h3 className="font-bold text-base text-[#141414] m-0">
                  قيد وتسجيل مصروف على مركز التكلفة
                </h3>
              </div>
              <button 
                onClick={() => setSelectedCostCenterForExpense(null)} 
                className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#141414] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-xs">
              <div className="text-[#707070] font-medium">مركز التكلفة المحدد:</div>
              <div className="font-bold text-[#141414] text-sm mt-0.5">{selectedCostCenterForExpense.name} ({selectedCostCenterForExpense.code})</div>
              <div className="flex justify-between mt-2 pt-2 border-t border-[#e0e0e0] font-mono text-[11px]">
                <span>الميزانية: {selectedCostCenterForExpense.budget.toLocaleString()} ⃁</span>
                <span className="text-[#141414]">المنصرف: {selectedCostCenterForExpense.actual_spent.toLocaleString()} ⃁</span>
                <span className="text-[#141414] font-bold">المتبقي: {(selectedCostCenterForExpense.budget - selectedCostCenterForExpense.actual_spent).toLocaleString()} ⃁</span>
              </div>
            </div>

            <form onSubmit={handleRecordExpense} className="p-6 space-y-4 bg-white text-[#141414] text-xs">
              <div>
                <label className="block font-bold text-[#141414] mb-1">مبلغ المصروف (⃁) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="2500"
                  value={expenseAmount}
                  onChange={(e) => setExpenseAmount(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono font-bold focus:border-[#141414] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-[#141414] mb-1">بيان وشرح المصروف *</label>
                <input
                  type="text"
                  required
                  placeholder={isKasTrade ? 'سداد فواتير موردين، شحن بضائع، مصاريف معارض...' : 'سداد فواتير، رسوم حكومية، مستلزمات إيواء...'}
                  value={expenseDescription}
                  onChange={(e) => setExpenseDescription(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#141414] mb-1">المستفيد / الجهة</label>
                  <input
                    type="text"
                    placeholder="اسم المورد أو المستفيد..."
                    value={expenseBeneficiary}
                    onChange={(e) => setExpenseBeneficiary(e.target.value)}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#141414] mb-1">طريقة الصرف</label>
                  <select
                    value={expensePaymentMethod}
                    onChange={(e) => setExpensePaymentMethod(e.target.value)}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  >
                    <option value="تحويل بنكي">تحويل بنكي</option>
                    <option value="نقداً من الخزينة">نقداً من الخزينة</option>
                    <option value="شيك بنكي">شيك بنكي</option>
                    <option value="بطاقة مدى">بطاقة مدى</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setSelectedCostCenterForExpense(null)}
                  className="button-outline-on-light"
                  style={{ minHeight: '36px', padding: '6px 16px', fontSize: '13px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill bg-[#141414] hover:bg-[#262626] text-white font-bold"
                  style={{ minHeight: '36px', padding: '6px 20px', fontSize: '13px' }}
                >
                  قيد المصروف وتوليد سند صرف
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Interactive Modal: تفصيل الكوادر والقيود المحملة على مركز التكلفة */}
      {selectedCostCenterForDetails && (() => {
        const detailsMetrics = costCenterMetricsMap[selectedCostCenterForDetails.code] || {
          allocatedEmployees: [],
          totalWeightedMonthlyCost: 0,
          totalPostedJournalsAmount: 0,
          postedJournalItems: [],
        };
        return (
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4"
            dir="rtl"
            data-erp-modal-overlay="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedCostCenterForDetails(null);
            }}
          >
            <div className="w-full max-w-4xl bg-white rounded-[24px] border border-[#e0e0e0] overflow-y-auto font-sans max-h-[90vh]">
              <div className="p-5 bg-[#141414] text-white flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base text-white m-0 flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-white" />
                    <span>تفصيل الكوادر والقيود المحملة على مركز التكلفة</span>
                  </h3>
                  <p className="text-xs text-[#adadad] mt-1">
                    {selectedCostCenterForDetails.name} ({selectedCostCenterForDetails.code}) — إدارة نسب تحميل رواتب الموظفين ومخصصات IAS 19 والقيود المالية
                  </p>
                </div>
                <button
                  onClick={() => setSelectedCostCenterForDetails(null)}
                  className="p-1.5 rounded-full text-[#adadad] hover:text-white hover:bg-[#141414] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-6 bg-white text-[#141414]">
                {/* Summary Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
                    <div className="text-xs text-[#707070] font-bold">عدد الكوادر المحملة</div>
                    <div className="text-2xl font-bold font-mono text-[#141414] mt-1">
                      {detailsMetrics.allocatedEmployees.length} موظف
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
                    <div className="text-xs text-[#707070] font-bold">التكلفة الشهرية المرجحة (رواتب + IAS 19)</div>
                    <div className="text-2xl font-bold font-mono text-[#141414] mt-1">
                      {detailsMetrics.totalWeightedMonthlyCost.toLocaleString()} ⃁
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
                    <div className="text-xs text-[#707070] font-bold">إجمالي القيود المرحلة على المركز</div>
                    <div className="text-2xl font-bold font-mono text-[#141414] mt-1">
                      {detailsMetrics.totalPostedJournalsAmount.toLocaleString()} ⃁
                    </div>
                  </div>
                </div>

                {/* Assign or Update Employee Cost Center Percentage directly in realErpDataStore */}
                <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h4 className="text-xs font-bold text-[#141414] m-0">
                      تخصيص أو تعديل نسبة تحميل موظف على هذا المركز في قاعدة البيانات الحية:
                    </h4>
                    <button
                      type="button"
                      onClick={() => void handlePostCostCenterHrAccrualJournal(selectedCostCenterForDetails)}
                      className="button-primary-pill bg-[#141414] text-white text-xs font-bold"
                      style={{ padding: '5px 14px', minHeight: '30px' }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 ml-1" />
                      <span>ترحيل قيد تحميل الرواتب وIAS 19 للمركز ({detailsMetrics.totalWeightedMonthlyCost.toLocaleString()} ⃁)</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-[11px] font-bold text-[#707070] mb-1">الموظف</label>
                      <select
                        value={assignEmployeeId}
                        onChange={(e) => setAssignEmployeeId(e.target.value)}
                        className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs font-bold text-[#141414]"
                      >
                        {liveEmployees.map((emp) => (
                          <option key={String(emp.id)} value={String(emp.id)}>
                            {emp.name || emp.full_name} — ({emp.job_title || emp.department || 'موظف'})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#707070] mb-1">نسبة التحميل على المركز (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={assignPercentage}
                        onChange={(e) => setAssignPercentage(e.target.value)}
                        className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 px-3 text-xs font-mono font-bold text-[#141414]"
                      />
                    </div>
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!assignEmployeeId) return;
                          void handleSaveEmployeeAllocation(
                            selectedCostCenterForDetails,
                            assignEmployeeId,
                            Number(assignPercentage)
                          );
                        }}
                        className="w-full button-primary-pill bg-[#141414] text-white text-xs font-bold justify-center"
                        style={{ minHeight: '36px' }}
                      >
                        حفظ واعتماد نسبة التحميل
                      </button>
                    </div>
                  </div>
                </div>

                {/* Allocated Employees Table */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-[#141414]">
                    الكوادر المحملة حالياً على ({selectedCostCenterForDetails.name}):
                  </h4>
                  <div className="overflow-x-auto border border-[#e0e0e0] rounded-2xl">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                        <tr>
                          <th className="p-3">الموظف</th>
                          <th className="p-3">المسمى والقسم</th>
                          <th className="p-3 font-mono">الراتب الإجمالي (⃁)</th>
                          <th className="p-3 font-mono">مخصص IAS 19 الشهري (⃁)</th>
                          <th className="p-3 font-mono">نسبة التحميل %</th>
                          <th className="p-3 font-mono">التكلفة المحملة (⃁)</th>
                          <th className="p-3 text-center">تعديل مباشر</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e0e0e0]">
                        {detailsMetrics.allocatedEmployees.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-6 text-center text-[#707070]">
                              لا يوجد موظفون محملون حالياً على هذا المركز. استخدم النموذج أعلاه لإسناد موظف.
                            </td>
                          </tr>
                        ) : (
                          detailsMetrics.allocatedEmployees.map((item) => (
                            <tr key={item.employeeId} className="hover:bg-[#f3f3f3]/40">
                              <td className="p-3 font-bold text-[#141414]">{item.name}</td>
                              <td className="p-3 text-[#707070]">
                                {item.jobTitle} • {item.department}
                              </td>
                              <td className="p-3 font-mono font-bold text-[#141414]">
                                {item.monthlyGrossSalary.toLocaleString()} ⃁
                              </td>
                              <td className="p-3 font-mono text-[#707070]">
                                {item.monthlyIas19Accrual.toLocaleString()} ⃁
                              </td>
                              <td className="p-3 font-mono font-bold text-[#141414]">
                                <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0]">
                                  {item.percentage}%
                                </span>
                              </td>
                              <td className="p-3 font-mono font-bold text-[#141414]">
                                {item.weightedMonthlyCost.toLocaleString()} ⃁
                              </td>
                              <td className="p-3 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  {[25, 50, 100].map((pctVal) => (
                                    <button
                                      key={pctVal}
                                      type="button"
                                      onClick={() =>
                                        void handleSaveEmployeeAllocation(
                                          selectedCostCenterForDetails,
                                          item.employeeId,
                                          pctVal
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-mono font-bold border ${
                                        item.percentage === pctVal
                                          ? 'bg-[#141414] text-white border-[#141414]'
                                          : 'bg-white text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
                                      }`}
                                    >
                                      {pctVal}%
                                    </button>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Posted Journal Entries Table */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-[#141414] flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-[#141414]" />
                    <span>سجل القيود المحاسبية المرحلة على مركز التكلفة ({detailsMetrics.postedJournalItems.length}):</span>
                  </h4>
                  <div className="overflow-x-auto border border-[#e0e0e0] rounded-2xl">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                        <tr>
                          <th className="p-3">رقم القيد</th>
                          <th className="p-3">التاريخ</th>
                          <th className="p-3">المصدر</th>
                          <th className="p-3">البيان المحاسبي</th>
                          <th className="p-3 font-mono">المبلغ المحمل (⃁)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e0e0e0]">
                        {detailsMetrics.postedJournalItems.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="p-5 text-center text-[#707070]">
                              لا توجد قيود يومية مرحلة على هذا المركز حتى الآن.
                            </td>
                          </tr>
                        ) : (
                          detailsMetrics.postedJournalItems.map((jv) => (
                            <tr key={jv.id} className="hover:bg-[#f3f3f3]/40">
                              <td className="p-3 font-mono font-bold text-[#141414]">{jv.entryNumber}</td>
                              <td className="p-3 font-mono text-[#707070]">{jv.entryDate}</td>
                              <td className="p-3">
                                <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-bold">
                                  {jv.sourceModule}
                                </span>
                              </td>
                              <td className="p-3 text-[#141414]">{jv.description}</td>
                              <td className="p-3 font-mono font-bold text-[#141414]">
                                {jv.amount.toLocaleString()} ⃁
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default CostCentersPage;

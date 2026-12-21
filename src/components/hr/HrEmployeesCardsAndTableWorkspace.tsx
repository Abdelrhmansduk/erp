import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  LayoutGrid,
  Building2,
  List,
  UserCheck,
  FileSignature,
  FileText,
  TrendingUp,
  Tv,
  Edit3,
  Trash2,
  MoreHorizontal,
  Mail,
  Fingerprint,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  RotateCcw,
  RotateCw,
  CheckSquare,
  Square,
  X,
} from 'lucide-react';
import type { EmployeeRecord } from '../../pages/HRPage';
import type { CompanyEntity } from '../../types';
import { EmployeePhotoAvatar } from '../auth/EmployeePhotoAvatar';
import { RecordQuickActions } from '../common/RecordQuickActions';
import { maskNationalId } from '../../utils/pdplMasking';

export type HrEmployeesViewMode = 'cards' | 'grouped' | 'table';
export type HrProfileCompletionFilter = 'ALL' | 'COMPLETE' | 'INCOMPLETE';

const VIEW_MODE_STORAGE_KEY = 'ALSULAIM_HR_EMPLOYEES_VIEW_MODE';

const COMPANY_SHORT_NAMES: Record<string, string> = {
  SAF: 'السفير الماسي',
  DAR: 'دار الرواد',
  KAS: 'كاس للتجارة',
  TOP: 'توباز للاستقدام',
  YAQ: 'ياقوت نجد',
  HQ: 'الإدارة المركزية',
};

function readInitialViewMode(): HrEmployeesViewMode {
  if (typeof window === 'undefined' || !window.localStorage) return 'cards';
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved === 'cards' || saved === 'grouped' || saved === 'table') {
      return saved;
    }
  } catch {
    // ignore storage restriction
  }
  return 'cards';
}

export function isEmployeeProfileIncomplete(emp: EmployeeRecord): {
  incomplete: boolean;
  missingLabel: string;
} {
  const missingNatId = !String(emp.national_id || '').trim();
  const missingSalary = !(Number(emp.salary || 0) > 0);
  if (missingNatId && missingSalary) {
    return { incomplete: true, missingLabel: 'الهوية والراتب' };
  }
  if (missingNatId) {
    return { incomplete: true, missingLabel: 'رقم الهوية' };
  }
  if (missingSalary) {
    return { incomplete: true, missingLabel: 'الراتب التعاقدي' };
  }
  return { incomplete: false, missingLabel: '' };
}

interface HrEmployeesCardsAndTableWorkspaceProps {
  filteredEmployees: EmployeeRecord[];
  allGroupEmployees: EmployeeRecord[];
  activeCompanyId: string;
  isSessionCompanyLocked: boolean;
  visibleCompanyOptions: CompanyEntity[];
  effectiveCompanyCode: string;
  revealPii: boolean;
  onToggleRevealPii: () => void;
  onSelectCompany: (companyCode: string) => void;
  onOpen360: (emp: EmployeeRecord) => void;
  onOpenEdit: (emp: EmployeeRecord) => void;
  onOpenStudioLetter: (emp: EmployeeRecord) => void;
  onOpenSalaryCertificate: (emp: EmployeeRecord) => void;
  onOpenPromotion: (emp: EmployeeRecord) => void;
  onOpenWelcomeTv: (emp: EmployeeRecord) => void;
  onOpenDirectEmail?: (emp: EmployeeRecord) => void;
  onDeleteEmployee: (emp: EmployeeRecord, reason?: string) => void;
  onBulkDeleteEmployees?: (employees: EmployeeRecord[], reason?: string) => void;
  onOpenRecycleBin?: () => void;
  recycleBinCount?: number;
  undoCount?: number;
  lastUndoLabel?: string | null;
  canRedo?: boolean;
  lastRedoLabel?: string | null;
  onUndoLastAction?: () => void;
  onRedoLastAction?: () => void;
}

const DELETE_REASON_PRESETS_AR = [
  'انتهاء العلاقة التعاقدية / استقالة نظامية',
  'تكرار في إدخال السجل الوظيفي',
  'نقل الموظف إلى شركة شقيقة ضمن المجموعة',
  'إيقاف مؤقت مع حفظ الأرشيف في سلة الاسترجاع',
];

export const HrEmployeesCardsAndTableWorkspace: React.FC<
  HrEmployeesCardsAndTableWorkspaceProps
> = ({
  filteredEmployees,
  allGroupEmployees,
  activeCompanyId,
  isSessionCompanyLocked,
  visibleCompanyOptions,
  effectiveCompanyCode,
  revealPii,
  onToggleRevealPii,
  onSelectCompany,
  onOpen360,
  onOpenEdit,
  onOpenStudioLetter,
  onOpenSalaryCertificate,
  onOpenPromotion,
  onOpenWelcomeTv,
  onOpenDirectEmail,
  onDeleteEmployee,
  onBulkDeleteEmployees,
  onOpenRecycleBin,
  recycleBinCount = 0,
  undoCount = 0,
  lastUndoLabel,
  canRedo = false,
  lastRedoLabel,
  onUndoLastAction,
  onRedoLastAction,
}) => {
  const [viewMode, setViewMode] = useState<HrEmployeesViewMode>(readInitialViewMode);
  const [completionFilter, setCompletionFilter] = useState<HrProfileCompletionFilter>('ALL');
  const [openMenuEmpId, setOpenMenuEmpId] = useState<string | null>(null);
  const [collapsedCompanies, setCollapsedCompanies] = useState<Record<string, boolean>>({});
  const [selectedEmpIds, setSelectedEmpIds] = useState<Set<string>>(() => new Set());
  const [pendingDeleteTargets, setPendingDeleteTargets] = useState<EmployeeRecord[] | null>(null);
  const [deleteReasonDraft, setDeleteReasonDraft] = useState<string>('');
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const handleSetViewMode = (mode: HrEmployeesViewMode) => {
    setViewMode(mode);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
      }
    } catch {
      // ignore storage restriction
    }
  };

  useEffect(() => {
    if (!openMenuEmpId) return;
    const handleOutside = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (menuContainerRef.current && target && !menuContainerRef.current.contains(target)) {
        setOpenMenuEmpId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openMenuEmpId]);

  const completionCounts = useMemo(() => {
    let complete = 0;
    let incomplete = 0;
    for (const emp of filteredEmployees) {
      if (isEmployeeProfileIncomplete(emp).incomplete) {
        incomplete += 1;
      } else {
        complete += 1;
      }
    }
    return { complete, incomplete };
  }, [filteredEmployees]);

  const displayedEmployees = useMemo(() => {
    if (completionFilter === 'ALL') return filteredEmployees;
    return filteredEmployees.filter((emp) => {
      const inc = isEmployeeProfileIncomplete(emp).incomplete;
      return completionFilter === 'INCOMPLETE' ? inc : !inc;
    });
  }, [filteredEmployees, completionFilter]);

  useEffect(() => {
    const validIds = new Set(filteredEmployees.map((e) => e.id));
    setSelectedEmpIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [filteredEmployees]);

  const selectedEmployeesList = useMemo(
    () => displayedEmployees.filter((e) => selectedEmpIds.has(e.id)),
    [displayedEmployees, selectedEmpIds]
  );

  const toggleSelectEmp = (empId: string) => {
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      if (next.has(empId)) {
        next.delete(empId);
      } else {
        next.add(empId);
      }
      return next;
    });
  };

  const toggleSelectAllDisplayed = () => {
    if (displayedEmployees.length === 0) return;
    const allSelected = displayedEmployees.every((e) => selectedEmpIds.has(e.id));
    if (allSelected) {
      setSelectedEmpIds(new Set());
    } else {
      setSelectedEmpIds(new Set(displayedEmployees.map((e) => e.id)));
    }
  };

  const openConfirmDeleteDialog = (targets: EmployeeRecord[]) => {
    if (!targets || targets.length === 0) return;
    setDeleteReasonDraft('');
    setPendingDeleteTargets(targets);
  };

  const handleConfirmDeleteSubmit = () => {
    if (!pendingDeleteTargets || pendingDeleteTargets.length === 0) return;
    const effectiveReason =
      deleteReasonDraft.trim() || 'نقل ملف الموظف إلى سلة المحذوفات القابلة للاسترجاع (30 يوماً)';
    if (pendingDeleteTargets.length === 1) {
      onDeleteEmployee(pendingDeleteTargets[0], effectiveReason);
    } else if (onBulkDeleteEmployees) {
      onBulkDeleteEmployees(pendingDeleteTargets, effectiveReason);
    } else {
      for (const emp of pendingDeleteTargets) {
        onDeleteEmployee(emp, effectiveReason);
      }
    }
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      for (const t of pendingDeleteTargets) next.delete(t.id);
      return next;
    });
    setPendingDeleteTargets(null);
    setDeleteReasonDraft('');
  };

  const companySummaryCards = useMemo(() => {
    const totalAll = allGroupEmployees.length;
    const totalAllPayroll = allGroupEmployees.reduce((s, e) => s + Number(e.salary || 0), 0);
    const items = visibleCompanyOptions.map((comp) => {
      const rows = allGroupEmployees.filter((e) => (e.company_id || 'SAF') === comp.code);
      const activeCount = rows.filter((e) => e.status === 'نشط').length;
      const payrollSum = rows.reduce((s, e) => s + Number(e.salary || 0), 0);
      return {
        code: comp.code,
        shortName: COMPANY_SHORT_NAMES[comp.code] || comp.name,
        fullName: comp.name,
        count: rows.length,
        activeCount,
        payrollSum,
      };
    });
    return { totalAll, totalAllPayroll, items };
  }, [allGroupEmployees, visibleCompanyOptions]);

  const groupedByCompany = useMemo(() => {
    const order = ['SAF', 'DAR', 'KAS', 'TOP', 'YAQ', 'HQ'];
    const buckets = new Map<string, EmployeeRecord[]>();
    for (const emp of displayedEmployees) {
      const code = (emp.company_id || 'SAF').toUpperCase();
      const list = buckets.get(code) || [];
      list.push(emp);
      buckets.set(code, list);
    }
    const sortedKeys = Array.from(buckets.keys()).sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
    return sortedKeys.map((code) => {
      const compMeta = visibleCompanyOptions.find((c) => c.code === code);
      const rows = buckets.get(code) || [];
      const payroll = rows.reduce((s, e) => s + Number(e.salary || 0), 0);
      return {
        code,
        titleAr: compMeta?.name || COMPANY_SHORT_NAMES[code] || code,
        shortAr: COMPANY_SHORT_NAMES[code] || code,
        employees: rows,
        payroll,
      };
    });
  }, [displayedEmployees, visibleCompanyOptions]);

  const renderEmployeeCard = (emp: EmployeeRecord) => {
    const compCode = (emp.company_id || 'SAF').toUpperCase();
    const compShort = COMPANY_SHORT_NAMES[compCode] || compCode;
    const { incomplete, missingLabel } = isEmployeeProfileIncomplete(emp);
    const isMenuOpen = openMenuEmpId === emp.id;
    const rawNatId = String(emp.national_id || '').trim();
    const formattedNatId = rawNatId
      ? revealPii
        ? rawNatId
        : maskNationalId(rawNatId)
      : 'غير مسجل';

    const isSelectedForBulk = selectedEmpIds.has(emp.id);

    return (
      <div
        key={emp.id}
        className={`bg-[#ffffff] border rounded-[24px] p-4 flex flex-col justify-between gap-3 transition-colors relative ${
          isSelectedForBulk
            ? 'border-[#141414] ring-1 ring-[#141414]'
            : 'border-[#e0e0e0] hover:border-[#141414]'
        }`}
      >
        {/* Layer 1: Card Header (Select + Avatar + Name + Company & Status Badges) */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <button
              type="button"
              onClick={() => toggleSelectEmp(emp.id)}
              aria-label={`تحديد الموظف ${emp.name}`}
              aria-pressed={isSelectedForBulk}
              className="mt-1 shrink-0 text-[#707070] hover:text-[#141414] cursor-pointer"
              title="تحديد الموظف للإجراءات الجماعية"
            >
              {isSelectedForBulk ? (
                <CheckSquare className="w-4 h-4 text-[#141414]" />
              ) : (
                <Square className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onOpen360(emp)}
              className="flex items-center gap-2.5 text-right min-w-0 cursor-pointer group"
              title="فتح ملف الموظف الشامل 360°"
            >
            <EmployeePhotoAvatar
              name={emp.name}
              email={emp.email}
              role={emp.job_title}
              departmentId={emp.department}
              size="md"
              status={emp.status === 'نشط' ? 'online' : 'none'}
            />
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#141414] group-hover:underline truncate">
                {emp.name}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap mt-1">
                <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-bold">
                  {compShort} ({compCode})
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-mono font-bold text-[#141414]">
                  {emp.employee_code}
                </span>
              </div>
            </div>
            </button>
          </div>

          <span
            className={`shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${
              emp.status === 'نشط'
                ? 'bg-[#f3f3f3] text-[#141414] border border-[#141414]'
                : 'bg-[#f3f3f3] text-[#707070] border border-[#e0e0e0]'
            }`}
          >
            {emp.status || 'نشط'}
          </span>
        </div>

        {/* Layer 2: Role, Department, Corporate Email & Financial/ID Tile */}
        <div className="space-y-2">
          <div>
            <div className="text-xs font-bold text-[#141414] truncate">{emp.job_title}</div>
            <div className="text-[11px] text-[#707070] truncate">
              {emp.department} • {emp.branch}
            </div>
            {emp.email && (
              <div
                dir="ltr"
                className="text-[11px] font-mono text-[#707070] truncate text-right mt-0.5"
              >
                {emp.email}
              </div>
            )}
          </div>

          <div className="bg-[#f3f3f3] rounded-[16px] px-3 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold text-[#707070]">الهوية / الإقامة</div>
              <div className="text-xs font-mono font-bold text-[#141414] truncate">
                {formattedNatId}
              </div>
            </div>
            <div className="text-left shrink-0">
              <div className="text-[10px] font-semibold text-[#707070]">الراتب الإجمالي</div>
              <div className="text-xs font-mono font-bold text-[#141414] tabular-nums">
                {Number(emp.salary ?? 0).toLocaleString('en-US')} ⃁
              </div>
            </div>
          </div>

          {incomplete ? (
            <div className="bg-[#f3f3f3] border border-dashed border-[#707070] rounded-full px-3 py-1 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#141414] truncate">
                <AlertCircle className="w-3 h-3 shrink-0 text-[#141414]" />
                <span>بانتظار استكمال: {missingLabel}</span>
              </span>
              <button
                type="button"
                onClick={() => onOpenEdit(emp)}
                className="shrink-0 px-2.5 py-0.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[10px] font-bold cursor-pointer"
              >
                استكمال الآن
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between text-[10.5px] text-[#707070] px-1">
              <span className="inline-flex items-center gap-1 font-semibold text-[#141414]">
                <CheckCircle2 className="w-3 h-3 text-[#141414]" />
                <span>ملف مكتمل وموقّع</span>
              </span>
              <span className="font-mono">التعيين: {emp.hire_date}</span>
            </div>
          )}
        </div>

        {/* Layer 3: Compact 3-Control Footer (360 File + Official Letter + More Popover) */}
        <div
          className="pt-2.5 border-t border-[#f0f0f0] flex items-center justify-between gap-1.5"
          data-no-dyn-enhancer="true"
        >
          <button
            type="button"
            onClick={() => onOpen360(emp)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer transition-colors"
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>ملف 360°</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenStudioLetter(emp)}
            className="inline-flex items-center justify-center gap-1 h-8 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-semibold cursor-pointer transition-colors"
            title="إصدار خطاب رسمي أو شهادة تعريف"
          >
            <FileSignature className="w-3.5 h-3.5" />
            <span>خطاب / تعريف</span>
          </button>

          <div className="relative" ref={isMenuOpen ? menuContainerRef : undefined}>
            <button
              type="button"
              aria-label={`المزيد من الإجراءات للموظف ${emp.name}`}
              aria-expanded={isMenuOpen}
              onClick={() => setOpenMenuEmpId((prev) => (prev === emp.id ? null : emp.id))}
              className={`inline-flex items-center justify-center w-8 h-8 rounded-full border transition-colors cursor-pointer ${
                isMenuOpen
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
              }`}
              title="المزيد من الإجراءات"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {isMenuOpen && (
              <div className="absolute left-0 bottom-10 z-30 w-56 bg-[#ffffff] border border-[#141414] rounded-[20px] p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuEmpId(null);
                    onOpenEdit(emp);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-[12px] hover:bg-[#f3f3f3] text-right text-xs font-bold text-[#141414] cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 shrink-0" />
                  <span>تعديل البيانات واستكمال الملف</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuEmpId(null);
                    onOpenSalaryCertificate(emp);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-[12px] hover:bg-[#f3f3f3] text-right text-xs font-semibold text-[#141414] cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>إصدار تعريف بالراتب فوري</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuEmpId(null);
                    onOpenPromotion(emp);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-[12px] hover:bg-[#f3f3f3] text-right text-xs font-semibold text-[#141414] cursor-pointer"
                >
                  <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                  <span>ترقية وتعديل درجة أو راتب</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuEmpId(null);
                    onOpenWelcomeTv(emp);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-[12px] hover:bg-[#f3f3f3] text-right text-xs font-semibold text-[#141414] cursor-pointer"
                >
                  <Tv className="w-3.5 h-3.5 shrink-0" />
                  <span>ترحيب وبث على شاشات TV</span>
                </button>

                {onOpenDirectEmail && emp.email && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuEmpId(null);
                      onOpenDirectEmail(emp);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-[12px] hover:bg-[#f3f3f3] text-right text-xs font-semibold text-[#141414] cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span>مراسلة رسمية من HR@kas.sa</span>
                  </button>
                )}

                <div className="border-t border-[#e0e0e0] my-1" />

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuEmpId(null);
                    openConfirmDeleteDialog([emp]);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-[12px] hover:bg-[#f3f3f3] text-right text-xs font-semibold text-[#707070] hover:text-[#141414] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>حذف / نقل إلى سلة الاسترجاع</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* Interactive 5-Company Distribution Cards Strip */}
      {!isSessionCompanyLocked && (
        <div
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5"
          data-no-dyn-enhancer="true"
        >
          <button
            type="button"
            onClick={() => onSelectCompany('all')}
            className={`rounded-[20px] p-3 text-right border transition-colors cursor-pointer flex flex-col justify-between gap-1.5 ${
              !activeCompanyId || activeCompanyId === 'all'
                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                : 'bg-[#ffffff] hover:bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-bold truncate">جميع الشركات</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  !activeCompanyId || activeCompanyId === 'all'
                    ? 'bg-[#262626] text-[#ffffff]'
                    : 'bg-[#f3f3f3] text-[#141414]'
                }`}
              >
                ALL
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-xl font-bold font-mono tabular-nums">
                {companySummaryCards.totalAll}
              </span>
              <span
                className={`text-[10.5px] font-mono ${
                  !activeCompanyId || activeCompanyId === 'all'
                    ? 'text-[#e0e0e0]'
                    : 'text-[#707070]'
                }`}
              >
                {companySummaryCards.totalAllPayroll.toLocaleString('en-US')} ⃁
              </span>
            </div>
          </button>

          {companySummaryCards.items.map((comp) => {
            const isSelected = activeCompanyId === comp.code;
            return (
              <button
                key={comp.code}
                type="button"
                onClick={() => onSelectCompany(comp.code)}
                title={comp.fullName}
                className={`rounded-[20px] p-3 text-right border transition-colors cursor-pointer flex flex-col justify-between gap-1.5 ${
                  isSelected
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#ffffff] hover:bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold truncate">{comp.shortName}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                      isSelected
                        ? 'bg-[#262626] text-[#ffffff]'
                        : 'bg-[#f3f3f3] text-[#141414]'
                    }`}
                  >
                    {comp.code}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-1">
                  <span className="text-xl font-bold font-mono tabular-nums">{comp.count}</span>
                  <span
                    className={`text-[10.5px] font-mono ${
                      isSelected ? 'text-[#e0e0e0]' : 'text-[#707070]'
                    }`}
                  >
                    {comp.payrollSum > 0
                      ? `${comp.payrollSum.toLocaleString('en-US')} ⃁`
                      : `${comp.activeCount} نشط`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Compact View Mode & Data Completion Toolbar (Zero Duplicate Search/Status) */}
      <div
        className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
        data-no-dyn-enhancer="true"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCompletionFilter('ALL')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
              completionFilter === 'ALL'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414]'
            }`}
          >
            الكل ({filteredEmployees.length})
          </button>
          <button
            type="button"
            onClick={() => setCompletionFilter('COMPLETE')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
              completionFilter === 'COMPLETE'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>مكتمل البيانات ({completionCounts.complete})</span>
          </button>
          <button
            type="button"
            onClick={() => setCompletionFilter('INCOMPLETE')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
              completionFilter === 'INCOMPLETE'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414]'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5" />
            <span>بانتظار استكمال الهوية/الراتب ({completionCounts.incomplete})</span>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onUndoLastAction && (
            <button
              type="button"
              onClick={onUndoLastAction}
              disabled={undoCount === 0}
              data-slot="hr-employees-undo-btn"
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-bold transition-colors ${
                undoCount > 0
                  ? 'bg-[#141414] hover:bg-[#262626] border-[#141414] text-[#ffffff] cursor-pointer'
                  : 'bg-[#f3f3f3] border-[#e0e0e0] text-[#707070] opacity-60 cursor-not-allowed'
              }`}
              title={
                lastUndoLabel
                  ? `التراجع عن آخر إجراء (Ctrl+Z): ${lastUndoLabel}`
                  : 'لا يوجد إجراء سابق للتراجع عنه حالياً (Ctrl+Z)'
              }
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>تراجع عن الإجراء{undoCount > 0 ? ` (${undoCount})` : ''}</span>
            </button>
          )}

          {onRedoLastAction && canRedo && (
            <button
              type="button"
              onClick={onRedoLastAction}
              data-slot="hr-employees-redo-btn"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-xs font-bold cursor-pointer"
              title={
                lastRedoLabel
                  ? `إعادة تطبيق الإجراء (Ctrl+Y): ${lastRedoLabel}`
                  : 'إعادة تطبيق الإجراء (Ctrl+Y)'
              }
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>إعادة الإجراء</span>
            </button>
          )}

          {onOpenRecycleBin && (
            <button
              type="button"
              onClick={onOpenRecycleBin}
              data-slot="hr-employees-recycle-bin-btn"
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-bold transition-colors cursor-pointer ${
                recycleBinCount > 0
                  ? 'bg-[#f3f3f3] hover:bg-[#e0e0e0] border-[#141414] text-[#141414]'
                  : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] border-[#e0e0e0] text-[#141414]'
              }`}
              title="فتح سلة المحذوفات لاسترجاع ملفات الموظفين المحذوفين (صالحة لمدة 30 يوماً)"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>سلة الاسترجاع ({recycleBinCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleSelectAllDisplayed}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-semibold cursor-pointer"
            title="تحديد أو إلغاء تحديد الموظفين المعروضين لتنفيذ حذف جماعي آمن"
          >
            {displayedEmployees.length > 0 &&
            displayedEmployees.every((e) => selectedEmpIds.has(e.id)) ? (
              <CheckSquare className="w-3.5 h-3.5" />
            ) : (
              <Square className="w-3.5 h-3.5" />
            )}
            <span>
              {selectedEmpIds.size > 0
                ? `المحدد (${selectedEmpIds.size})`
                : 'تحديد متعدد'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleRevealPii}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-semibold cursor-pointer"
            title="إظهار أو تقنيع أرقام الهوية وفق نظام حماية البيانات الشخصية PDPL"
          >
            {revealPii ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{revealPii ? 'تقنيع الهوية' : 'إظهار الهوية'}</span>
          </button>

          {/* Segmented View Switcher: Cards | Grouped by Company | Table */}
          <div
            role="group"
            aria-label="نمط عرض سجل الموظفين"
            className="inline-flex items-center bg-[#f3f3f3] border border-[#e0e0e0] rounded-full p-0.5"
          >
            <button
              type="button"
              onClick={() => handleSetViewMode('cards')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-[#141414] text-[#ffffff]'
                  : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>بطاقات</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetViewMode('grouped')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                viewMode === 'grouped'
                  ? 'bg-[#141414] text-[#ffffff]'
                  : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>تجميع بالشركة</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-[#141414] text-[#ffffff]'
                  : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>جدول</span>
            </button>
          </div>
        </div>
      </div>

      {/* Bulk Selection Action Strip */}
      {selectedEmployeesList.length > 0 && (
        <div
          className="bg-[#141414] text-[#ffffff] rounded-[20px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
          data-no-dyn-enhancer="true"
        >
          <div className="flex items-center gap-2 text-xs font-bold">
            <CheckSquare className="w-4 h-4 text-[#ffffff]" />
            <span>
              تم تحديد ({selectedEmployeesList.length}) موظف — يمكنك نقلهم دفعة واحدة إلى سلة الاسترجاع مع إمكانية التراجع الفوري
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={toggleSelectAllDisplayed}
              className="px-3 py-1 rounded-full bg-[#262626] hover:bg-[#707070] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              {displayedEmployees.every((e) => selectedEmpIds.has(e.id))
                ? 'إلغاء تحديد الكل'
                : `تحديد كل المعروض (${displayedEmployees.length})`}
            </button>
            <button
              type="button"
              onClick={() => openConfirmDeleteDialog(selectedEmployeesList)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف المحددين لسلة الاسترجاع ({selectedEmployeesList.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedEmpIds(new Set())}
              className="px-3 py-1 rounded-full bg-[#262626] hover:bg-[#707070] text-[#ffffff] text-xs font-semibold cursor-pointer"
            >
              إغلاق التحديد
            </button>
          </div>
        </div>
      )}

      {/* Empty Filter State */}
      {displayedEmployees.length === 0 && (
        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-8 text-center space-y-2">
          <div className="text-sm font-bold text-[#141414]">
            لا توجد بطاقات موظفين مطابقة لخيارات البحث أو التصفية الحالية
          </div>
          <div className="text-xs text-[#707070]">
            جرب تغيير الشركة المختارة أو التبديل إلى تبويب الكل ({filteredEmployees.length}).
          </div>
        </div>
      )}

      {/* Mode 1: Clean Responsive Cards Grid */}
      {viewMode === 'cards' && displayedEmployees.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3.5">
          {displayedEmployees.map((emp) => renderEmployeeCard(emp))}
        </div>
      )}

      {/* Mode 2: Grouped by Company Cards */}
      {viewMode === 'grouped' && displayedEmployees.length > 0 && (
        <div className="space-y-4">
          {groupedByCompany.map((group) => {
            const isCollapsed = Boolean(collapsedCompanies[group.code]);
            return (
              <div
                key={group.code}
                className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-4 space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] text-xs font-mono font-bold">
                      {group.code}
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-[#141414] m-0">{group.titleAr}</h3>
                      <p className="text-[11px] text-[#707070] m-0">
                        عدد الكادر: {group.employees.length} موظف • إجمالي الرواتب المسجلة:{' '}
                        {group.payroll.toLocaleString('en-US')} ⃁
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedCompanies((prev) => ({
                        ...prev,
                        [group.code]: !prev[group.code],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
                  >
                    {isCollapsed ? (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        <span>عرض البطاقات ({group.employees.length})</span>
                      </>
                    ) : (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" />
                        <span>طي القسم</span>
                      </>
                    )}
                  </button>
                </div>

                {!isCollapsed && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3.5 pt-2 border-t border-[#f0f0f0]">
                    {group.employees.map((emp) => renderEmployeeCard(emp))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Mode 3: Dense Table View */}
      {viewMode === 'table' && displayedEmployees.length > 0 && (
        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#707070] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3 w-10 text-center bg-[#f3f3f3]">
                    <button
                      type="button"
                      onClick={toggleSelectAllDisplayed}
                      aria-label="تحديد جميع الموظفين"
                      className="inline-flex items-center justify-center text-[#141414] cursor-pointer"
                    >
                      {displayedEmployees.length > 0 &&
                      displayedEmployees.every((e) => selectedEmpIds.has(e.id)) ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="p-3.5 sticky right-0 z-10 bg-[#f3f3f3]">كود واسم الموظف</th>
                  <th className="p-3.5">رقم الهوية</th>
                  <th className="p-3.5">المسمى والدرجة</th>
                  <th className="p-3.5">القسم والفرع</th>
                  <th className="p-3.5">الراتب الإجمالي</th>
                  <th className="p-3.5">التوقيع القانوني</th>
                  <th className="p-3.5">الحالة</th>
                  <th className="p-3.5 text-center sticky left-0 z-10 bg-[#f3f3f3] border-r border-[#e0e0e0]">
                    الإجراءات والملف الشامل
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {displayedEmployees.map((emp) => {
                  const rawNatId = String(emp.national_id || '').trim();
                  const formattedNatId = rawNatId
                    ? revealPii
                      ? rawNatId
                      : maskNationalId(rawNatId)
                    : 'غير مسجل';
                  return (
                    <tr
                      key={emp.id}
                      className={`group transition-colors ${
                        selectedEmpIds.has(emp.id) ? 'bg-[#f3f3f3]' : 'hover:bg-[#f3f3f3]'
                      }`}
                    >
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => toggleSelectEmp(emp.id)}
                          aria-label={`تحديد ${emp.name}`}
                          className="inline-flex items-center justify-center text-[#707070] hover:text-[#141414] cursor-pointer"
                        >
                          {selectedEmpIds.has(emp.id) ? (
                            <CheckSquare className="w-4 h-4 text-[#141414]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="p-3.5 sticky right-0 z-10 bg-[#ffffff] group-hover:bg-[#f3f3f3] border-l border-[#e0e0e0]">
                        <button
                          type="button"
                          onClick={() => onOpen360(emp)}
                          className="flex items-center gap-2.5 text-right group cursor-pointer"
                          title="اضغط لفتح ملف الموظف الشامل 360°"
                        >
                          <EmployeePhotoAvatar
                            name={emp.name}
                            email={emp.email}
                            role={emp.job_title}
                            departmentId={emp.department}
                            size="sm"
                            status={emp.status === 'نشط' ? 'online' : 'none'}
                          />
                          <div>
                            <div className="font-bold text-[#141414] group-hover:underline flex items-center gap-1.5 flex-wrap">
                              <span>{emp.name}</span>
                              <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-mono text-[#141414]">
                                {emp.employee_code}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-mono">
                                {emp.company_id || 'SAF'}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#707070] font-mono">
                              تاريخ التعيين: {emp.hire_date}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="p-3.5 font-mono text-[#707070]">{formattedNatId}</td>
                      <td className="p-3.5">
                        <div className="font-bold text-[#141414]">{emp.job_title}</div>
                        <div className="text-[11px] text-[#707070] font-medium">
                          {emp.grade || 'الدرجة الثالثة'}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="font-semibold text-[#141414]">{emp.department}</div>
                        <div className="text-[11px] text-[#707070]">{emp.branch}</div>
                      </td>
                      <td className="p-3.5 font-mono font-bold text-[#141414] tabular-nums">
                        {Number(emp.salary ?? 0).toLocaleString('en-US')} ⃁
                      </td>
                      <td className="p-3.5">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] text-[11px] font-bold">
                          <Fingerprint className="w-3 h-3 text-[#141414]" />
                          <span>موقّع ومعتمد</span>
                        </span>
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            emp.status === 'نشط'
                              ? 'bg-[#141414] text-[#ffffff]'
                              : 'bg-[#f3f3f3] text-[#707070] border border-[#e0e0e0]'
                          }`}
                        >
                          {emp.status}
                        </span>
                      </td>
                      <td className="p-3.5 text-center sticky left-0 z-10 bg-[#ffffff] group-hover:bg-[#f3f3f3] border-r border-[#e0e0e0]">
                        <div
                          className="flex items-center justify-center gap-1.5 flex-wrap"
                          data-no-dyn-enhancer="true"
                        >
                          <button
                            type="button"
                            onClick={() => onOpen360(emp)}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold cursor-pointer transition-colors"
                            title="فتح ملف الموظف الشامل 360°"
                          >
                            <UserCheck className="w-3 h-3" />
                            <span>ملف 360°</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenStudioLetter(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-semibold cursor-pointer transition-colors"
                            title="استوديو الخطابات الرسمية باسم شركة الموظف"
                          >
                            <FileSignature className="w-3 h-3" />
                            <span>خطاب رسمي</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPromotion(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-semibold cursor-pointer transition-colors"
                            title="ترقية الموظف"
                          >
                            <TrendingUp className="w-3 h-3" />
                            <span>ترقية</span>
                          </button>
                          <RecordQuickActions
                            sharePayload={{
                              title: `بيان الموظف الرسمي — ${emp.name}`,
                              recipientName: emp.name,
                              recipientPhone: emp.phone,
                              recipientEmail: emp.email,
                              referenceNumber: emp.employee_code,
                              entityOrRecord: emp,
                              entityCode: emp.company_id || effectiveCompanyCode,
                              moduleName: 'hr_employees',
                              department: 'hr',
                              summaryLines: [
                                { label: 'المسمى الوظيفي', value: emp.job_title },
                                { label: 'الإدارة', value: emp.department },
                                { label: 'الفرع', value: emp.branch },
                                { label: 'رصيد الإجازات', value: `${emp.leave_balance ?? 21} يوم` },
                              ],
                            }}
                            onEdit={() => onOpenEdit(emp)}
                            onDelete={(reason) => onDeleteEmployee(emp, reason)}
                            deleteConfirmTitle={`نقل ملف الموظف (${emp.name}) إلى سلة المحذوفات المؤقتة`}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Safe Employee Delete Confirmation Modal (Single & Bulk — Card, Grouped & Bulk Bar) */}
      {pendingDeleteTargets && pendingDeleteTargets.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[100350] bg-[#141414]/60 backdrop-blur-xs flex items-center justify-center p-4 font-sans"
          dir="rtl"
          onClick={() => setPendingDeleteTargets(null)}
        >
          <div
            className="w-full max-w-lg bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#141414] text-[#ffffff] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-[#ffffff]" />
                <h3 className="text-sm font-bold m-0">
                  {pendingDeleteTargets.length === 1
                    ? `تأكيد حذف ونقل ملف الموظف (${pendingDeleteTargets[0].name})`
                    : `تأكيد حذف ونقل (${pendingDeleteTargets.length}) موظفين إلى سلة الاسترجاع`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteTargets(null)}
                aria-label="إغلاق"
                className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs text-[#141414]">
              <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1">
                {pendingDeleteTargets.length === 1 ? (
                  <>
                    <div className="font-bold text-sm text-[#141414]">
                      {pendingDeleteTargets[0].name}{' '}
                      <span className="font-mono text-xs text-[#707070]">
                        ({pendingDeleteTargets[0].employee_code})
                      </span>
                    </div>
                    <div className="text-[#707070]">
                      {pendingDeleteTargets[0].job_title} • {pendingDeleteTargets[0].department} •{' '}
                      {COMPANY_SHORT_NAMES[(pendingDeleteTargets[0].company_id || 'SAF').toUpperCase()] ||
                        pendingDeleteTargets[0].company_id}
                    </div>
                  </>
                ) : (
                  <div className="space-y-1">
                    <div className="font-bold text-[#141414]">
                      الموظفون المحددون ({pendingDeleteTargets.length}):
                    </div>
                    <div className="text-[#707070] leading-relaxed">
                      {pendingDeleteTargets
                        .slice(0, 6)
                        .map((e) => `${e.name} (${e.employee_code})`)
                        .join(' ، ')}
                      {pendingDeleteTargets.length > 6
                        ? ` ... و(${pendingDeleteTargets.length - 6}) آخرين`
                        : ''}
                    </div>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#141414] text-[11.5px] leading-relaxed">
                سيتم حفظ نسخة كاملة من الملف الوظيفي والمالي في <strong>سلة الاسترجاع لمدة 30 يوماً</strong> مع تعليق صلاحية الدخول مؤقتاً، ويمكنك <strong>التراجع الفوري عن الإجراء (Ctrl+Z)</strong> في أي لحظة.
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-[#141414]">
                  سبب الحذف / الأرشفة (لسجل التدقيق):
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DELETE_REASON_PRESETS_AR.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDeleteReasonDraft(preset)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                        deleteReasonDraft === preset
                          ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                          : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={deleteReasonDraft}
                  onChange={(e) => setDeleteReasonDraft(e.target.value)}
                  placeholder="أو اكتب سبب الحذف المخصص..."
                  className="w-full h-10 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] px-3 text-xs text-[#141414] focus:outline-none focus:border-[#141414]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setPendingDeleteTargets(null)}
                  className="px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteSubmit}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>نقل إلى سلة الاسترجاع</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

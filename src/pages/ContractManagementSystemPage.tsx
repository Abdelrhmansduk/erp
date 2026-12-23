import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSignature,
  FileSpreadsheet,
  Printer,
  UploadCloud,
  Plus,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Building2,
  Users,
  Search,
  ArrowLeft,
  Check,
  X,
  Trash2,
  Sliders,
  BarChart3,
} from 'lucide-react';
import { useAuthContext } from '../contexts/AuthContext';
import { useCompany } from '../contexts/CompanyContext';
import { useAppStore } from '../stores/appStore';
import { isKhalidAnalyticsOnlyUser } from '../config/executiveAnalyticsAccess';
import { authService } from '../services/authService';
import { realErpDataStore } from '../services/realErpDataStore';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { Badge } from '../components/ui/Badge';
import { SAUDI_RIYAL_SYMBOL } from '../utils/saudiRiyal';
import {
  AGING_BUCKET_LABELS_AR,
  CONTRACT_COMPANIES_META,
  GENDER_LABELS_AR,
  buildExecutiveContractsReportSummary,
  buildMatrixFlatExportRows,
  classifyContractAgingBucket,
  cloneExecutiveMatrix,
  computeContractDaysElapsed,
  exportExecutiveContractsMatrixExcel,
  loadContractCalculationMode,
  loadManagedOverlayContracts,
  loadReportPeriodLabel,
  loadSavedBaselineMatrix,
  loadUnifiedLiveActiveContracts,
  parseContractsExcelRows,
  printExecutiveContractsReportPdf,
  resetToOfficialReferenceMatrix,
  saveBaselineMatrix,
  saveContractCalculationMode,
  saveManagedOverlayContracts,
  saveReportPeriodLabel,
  type ContractAgingBucket,
  type ContractCalculationMode,
  type ContractCompanyCode,
  type ContractGenderCategory,
  type ExecutiveContractsMatrixStore,
  type ManagedActiveContractRecord,
} from '../services/contractManagementEngine';

type SystemViewTab = 'executive_report' | 'contracts_registry' | 'matrix_calibration';

export const ContractManagementSystemPage: React.FC = () => {
  const { user } = useAuthContext();
  const { activeCompanyId } = useCompany();
  const { setActiveTab, addNotification } = useAppStore();

  const analyticsOnlyViewer = isKhalidAnalyticsOnlyUser(user?.email);
  const canViewExecutiveCenter = authService.canViewGroupAnalytics(user);

  const [viewTab, setViewTab] = useState<SystemViewTab>('executive_report');
  const [calcMode, setCalcMode] = useState<ContractCalculationMode>(() =>
    loadContractCalculationMode()
  );
  const [periodLabel, setPeriodLabel] = useState<string>(() => loadReportPeriodLabel());
  const [baselineMatrix, setBaselineMatrix] = useState<ExecutiveContractsMatrixStore>(() =>
    loadSavedBaselineMatrix()
  );
  const [draftMatrix, setDraftMatrix] = useState<ExecutiveContractsMatrixStore>(() =>
    cloneExecutiveMatrix(loadSavedBaselineMatrix())
  );
  const [liveContracts, setLiveContracts] = useState<ManagedActiveContractRecord[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Registry filters
  const [companyFilter, setCompanyFilter] = useState<'ALL' | ContractCompanyCode>(() => {
    const upper = String(activeCompanyId || '').toUpperCase();
    if (upper === 'SAF' || upper === 'TOP' || upper === 'DAR' || upper === 'YAQ') {
      return 'ALL';
    }
    return 'ALL';
  });
  const [genderFilter, setGenderFilter] = useState<'ALL' | ContractGenderCategory>('ALL');
  const [bucketFilter, setBucketFilter] = useState<'ALL' | ContractAgingBucket>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Add Contract Modal
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [formCompany, setFormCompany] = useState<ContractCompanyCode>('SAF');
  const [formGender, setFormGender] = useState<ContractGenderCategory>('female');
  const [formClientName, setFormClientName] = useState<string>('');
  const [formClientPhone, setFormClientPhone] = useState<string>('');
  const [formWorkerName, setFormWorkerName] = useState<string>('');
  const [formNationality, setFormNationality] = useState<string>('الفلبين');
  const [formProfession, setFormProfession] = useState<string>('عاملة منزلية');
  const [formContractDate, setFormContractDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [formStage, setFormStage] = useState<string>('تفييز');
  const [formRequiresArrival, setFormRequiresArrival] = useState<boolean>(false);
  const [formAmount, setFormAmount] = useState<string>('17250');
  const [formOffice, setFormOffice] = useState<string>("PLATINUM BROTHERS INT'L");

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshContractsData = useCallback(async () => {
    setIsLoading(true);
    try {
      const unified = await loadUnifiedLiveActiveContracts();
      setLiveContracts(unified);
      const savedMat = loadSavedBaselineMatrix();
      setBaselineMatrix(savedMat);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshContractsData();
    const handleSync = () => {
      void refreshContractsData();
    };
    window.addEventListener('erp-data-updated', handleSync);
    window.addEventListener('erp-active-contracts-updated', handleSync);
    return () => {
      window.removeEventListener('erp-data-updated', handleSync);
      window.removeEventListener('erp-active-contracts-updated', handleSync);
    };
  }, [refreshContractsData]);

  const reportSummary = useMemo(
    () =>
      buildExecutiveContractsReportSummary({
        mode: calcMode,
        baselineMatrix,
        liveRecords: liveContracts,
        periodLabelAr: periodLabel,
      }),
    [calcMode, baselineMatrix, liveContracts, periodLabel]
  );

  const flatExportRows = useMemo(() => buildMatrixFlatExportRows(reportSummary), [reportSummary]);

  const filteredRegistryContracts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveContracts.filter((rec) => {
      if (companyFilter !== 'ALL' && rec.company_id !== companyFilter) return false;
      if (genderFilter !== 'ALL' && rec.gender !== genderFilter) return false;
      if (bucketFilter !== 'ALL' && rec.aging_bucket !== bucketFilter) return false;
      if (!q) return true;
      return (
        rec.contract_number.toLowerCase().includes(q) ||
        rec.musaned_number.toLowerCase().includes(q) ||
        rec.client_name.toLowerCase().includes(q) ||
        rec.worker_name.toLowerCase().includes(q) ||
        rec.nationality.toLowerCase().includes(q)
      );
    });
  }, [liveContracts, companyFilter, genderFilter, bucketFilter, searchQuery]);

  const handleModeChange = (nextMode: ContractCalculationMode) => {
    setCalcMode(nextMode);
    saveContractCalculationMode(nextMode);
  };

  const handleDrillDown = (
    comp: 'ALL' | ContractCompanyCode,
    gender: 'ALL' | ContractGenderCategory,
    bucket: 'ALL' | ContractAgingBucket
  ) => {
    setCompanyFilter(comp);
    setGenderFilter(gender);
    setBucketFilter(bucket);
    setViewTab('contracts_registry');
  };

  const handleAddContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formClientName.trim()) return;

    const daysElapsed = computeContractDaysElapsed(formContractDate);
    const bucket = classifyContractAgingBucket({
      daysElapsed,
      requiresArrivalConfirmation: formRequiresArrival,
      arrivalConfirmed: false,
      stage: formStage,
    });
    const contractNo = `${formCompany}-AC-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;
    const musanedNo = `MSN-${Date.now().toString().slice(-6)}`;
    const numericAmount = Math.max(0, Number(formAmount) || 0);

    const newManaged: ManagedActiveContractRecord = {
      id: contractNo,
      company_id: formCompany,
      contract_number: contractNo,
      musaned_number: musanedNo,
      client_name: formClientName.trim(),
      client_phone: formClientPhone.trim(),
      worker_name: formWorkerName.trim() || 'حسب المواصفات',
      nationality: formNationality,
      profession: formProfession || (formGender === 'male' ? 'سائق خاص' : 'عاملة منزلية'),
      gender: formGender,
      contract_date: formContractDate,
      days_elapsed: daysElapsed,
      aging_bucket: bucket,
      stage: formStage,
      arrival_confirmed: false,
      requires_arrival_confirmation: bucket === 'arrival_confirmation_required',
      amount: numericAmount,
      external_office: formOffice,
      branch: 'فرع الرياض الرئيسي',
      source: 'manual_or_excel',
      include_in_hybrid_delta: true,
    };

    const existingOverlay = loadManagedOverlayContracts();
    saveManagedOverlayContracts([newManaged, ...existingOverlay]);

    await realErpDataStore.addRecord('contracts', {
      id: contractNo,
      company_id: formCompany,
      contract_number: contractNo,
      musaned_number: musanedNo,
      client_name: newManaged.client_name,
      client_phone: newManaged.client_phone,
      maid_name: newManaged.worker_name,
      nationality: newManaged.nationality,
      profession: newManaged.profession,
      external_office: newManaged.external_office,
      amount: Math.round((numericAmount / 1.15) * 100) / 100,
      tax_amount: Math.round((numericAmount - numericAmount / 1.15) * 100) / 100,
      total_amount: numericAmount,
      contract_date: formContractDate,
      stage: formRequiresArrival ? 'وصول' : (formStage as any),
      warranty_status: 'ساري (90 يوماً)',
      payment_status: 'تم التحصيل',
      branch: 'فرع الرياض الرئيسي',
      skipAutoJournal: numericAmount === 0,
      created_at: new Date().toISOString(),
    });

    await refreshContractsData();
    setShowAddModal(false);
    setFormClientName('');
    setFormClientPhone('');
    setFormWorkerName('');
    addNotification({
      title: 'تسجيل عقد ساري جديد',
      message: `تم تسجيل العقد #${contractNo} وتصنيفه آلياً ضمن (${AGING_BUCKET_LABELS_AR[bucket]} — ${GENDER_LABELS_AR[formGender]}).`,
      type: 'success',
    });
  };

  const handleConfirmArrival = async (rec: ManagedActiveContractRecord) => {
    const overlays = loadManagedOverlayContracts();
    const existsInOverlay = overlays.some((o) => o.id === rec.id);
    if (existsInOverlay) {
      const updated = overlays.map((o) =>
        o.id === rec.id
          ? {
              ...o,
              arrival_confirmed: true,
              requires_arrival_confirmation: false,
              stage: 'مكتمل',
            }
          : o
      );
      saveManagedOverlayContracts(updated);
    } else if (calcMode === 'hybrid_baseline_plus_live') {
      // Decrement baseline arrival_confirmation_required bucket for that company & gender when confirming baseline arrival
      const nextMat = cloneExecutiveMatrix(baselineMatrix);
      const curr = nextMat[rec.company_id][rec.gender].arrival_confirmation_required;
      if (curr > 0) {
        nextMat[rec.company_id][rec.gender].arrival_confirmation_required = curr - 1;
        saveBaselineMatrix(nextMat);
        setBaselineMatrix(nextMat);
        setDraftMatrix(cloneExecutiveMatrix(nextMat));
      }
    }

    if (rec.source === 'contracts') {
      await realErpDataStore
        .updateRecord('contracts', rec.id, {
          stage: 'مكتمل',
          arrival_date: new Date().toISOString().slice(0, 10),
        })
        .catch(() => {});
    }

    await refreshContractsData();
    addNotification({
      title: 'تأكيد وصول العمالة وإقفال المتابعة',
      message: `تم تأكيد الوصول للعقد #${rec.contract_number} وتحديث إحصاءات العقود السارية فوراً.`,
      type: 'success',
    });
  };

  const handleDeleteOverlayRecord = (rec: ManagedActiveContractRecord) => {
    const overlays = loadManagedOverlayContracts().filter((o) => o.id !== rec.id);
    saveManagedOverlayContracts(overlays);
    void refreshContractsData();
    addNotification({
      title: 'حذف السجل من القائمة المضافة',
      message: `تمت إزالة العقد #${rec.contract_number} وتحديث المؤشرات.`,
      type: 'info',
    });
  };

  const handleMatrixCellChange = (
    comp: ContractCompanyCode,
    gender: ContractGenderCategory,
    bucket: ContractAgingBucket,
    rawVal: string
  ) => {
    const num = Math.max(0, Math.trunc(Number(rawVal.replace(/\D/g, '')) || 0));
    setDraftMatrix((prev) => ({
      ...prev,
      [comp]: {
        ...prev[comp],
        [gender]: {
          ...prev[comp][gender],
          [bucket]: num,
        },
      },
    }));
  };

  const handleSaveCalibratedMatrix = () => {
    saveBaselineMatrix(draftMatrix);
    saveReportPeriodLabel(periodLabel);
    setBaselineMatrix(cloneExecutiveMatrix(draftMatrix));
    addNotification({
      title: 'حفظ ومزامنة مصفوفة العقود السارية',
      message: 'تم اعتماد وحفظ إحصاءات الشركات الأربع وتحديث الرسوم البيانية والتقرير التنفيذي.',
      type: 'success',
    });
    setViewTab('executive_report');
  };

  const handleRestoreOfficial2060 = () => {
    const restored = resetToOfficialReferenceMatrix();
    setBaselineMatrix(restored);
    setDraftMatrix(cloneExecutiveMatrix(restored));
    handleModeChange('hybrid_baseline_plus_live');
    addNotification({
      title: 'مزامنة التقرير المرجعي المعتمد (2,060 عقد)',
      message: 'تمت استعادة ومطابقة أرقام التقرير الإحصائي التنفيذي المعتمد للشركات الأربع بدقة 100%.',
      type: 'success',
    });
  };

  const handleExcelFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      const parsed = parseContractsExcelRows(rows);

      if (parsed.kind === 'matrix' && parsed.matrix) {
        saveBaselineMatrix(parsed.matrix);
        setBaselineMatrix(parsed.matrix);
        setDraftMatrix(cloneExecutiveMatrix(parsed.matrix));
        handleModeChange('custom_matrix');
        addNotification({
          title: 'استيراد مصفوفة التقرير التنفيذي بنجاح',
          message: `تم تحديث إحصاءات الشركات من ملف (${file.name}) لعدد ${parsed.importedCount} صفوف.`,
          type: 'success',
        });
        setViewTab('executive_report');
      } else if (parsed.contracts && parsed.contracts.length > 0) {
        const existing = loadManagedOverlayContracts();
        saveManagedOverlayContracts([...parsed.contracts, ...existing]);
        await refreshContractsData();
        addNotification({
          title: 'استيراد وتصنيف العقود السارية آلياً',
          message: `تم استيراد وتصنيف ${parsed.importedCount} عقد حسب الشركة والجنس والمدة الزمنية من (${file.name}).`,
          type: 'success',
        });
        setViewTab('executive_report');
      } else {
        addNotification({
          title: 'لم يتم العثور على صفوف صالحة',
          message: 'يرجى التأكد من احتواء ملف Excel على أعمدة الشركة والجنس والمدد أو بيانات العقود.',
          type: 'warning',
        });
      }
    } catch {
      addNotification({
        title: 'تعذر قراءة ملف Excel',
        message: 'يرجى التأكد من رفع ملف بصيغة .xlsx أو .csv صالح.',
        type: 'error',
      });
    }
  };

  const maxCompanyChartTotal = useMemo(
    () =>
      Math.max(
        1,
        ...reportSummary.chartSortedCompanies.map((c) => c.companyTotal.total)
      ),
    [reportSummary.chartSortedCompanies]
  );

  const fmtCell = (val: number, dashWhenZero = false): string =>
    dashWhenZero && val === 0 ? '—' : val.toLocaleString('en-US');

  return (
    <div className="space-y-6" dir="rtl">
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleExcelFileUpload}
        className="hidden"
      />

      {/* Top Executive Header Banner */}
      <div
        className="rounded-[24px] p-6 sm:p-7 border border-[#262626]"
        style={{ background: '#141414', color: '#ffffff' }}
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-[30%] bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <FileSignature className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap mb-1.5">
                <span className="px-3 py-0.5 rounded-full text-[11px] font-bold bg-white text-[#141414]">
                  {periodLabel}
                </span>
                <span className="px-3 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 text-[#e0e0e0] border border-white/15">
                  4 شركات استقدام • {reportSummary.grandTotal.toLocaleString('en-US')} عقد ساري
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-white m-0">
                نظام إدارة العقود — عدد العقود السارية حسب نوع العقد.
              </h1>
              <p className="text-xs sm:text-sm text-[#adadad] m-0 mt-1">
                تقرير وإحصاءات العقود السارية حسب الشركات والجنس (رجالي / نسائي) والمدد الزمنية ومتابعة تأكيد الوصول
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => printExecutiveContractsReportPdf(reportSummary)}
              className="px-4 py-2 rounded-full text-xs font-bold bg-white text-[#141414] hover:bg-[#f0f0f0] transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة التقرير التنفيذي PDF</span>
            </button>

            <button
              type="button"
              onClick={() => exportExecutiveContractsMatrixExcel(reportSummary, liveContracts)}
              className="px-4 py-2 rounded-full text-xs font-bold bg-[#262626] text-white border border-white/20 hover:bg-[#333333] transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>تصدير Excel (3 أوراق)</span>
            </button>

            <ExportDropdown
              sectionKey="active_contracts_matrix"
              data={flatExportRows}
              variant="outline-dark"
              customTitle="عدد العقود السارية حسب نوع العقد والشركات والمدد"
            />

            {!analyticsOnlyViewer && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 rounded-full text-xs font-bold bg-[#262626] text-white border border-white/20 hover:bg-[#333333] transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>استيراد Excel</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="px-4 py-2 rounded-full text-xs font-bold bg-white text-[#141414] hover:bg-[#f0f0f0] transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة عقد ساري</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Navigation Sub-Tabs + Cross-Module Links */}
        <div className="mt-5 pt-4 border-t border-white/15 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setViewTab('executive_report')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                viewTab === 'executive_report'
                  ? 'bg-white text-[#141414]'
                  : 'bg-white/10 text-[#e0e0e0] hover:bg-white/20'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>التقرير الإحصائي التنفيذي</span>
            </button>

            <button
              type="button"
              onClick={() => setViewTab('contracts_registry')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                viewTab === 'contracts_registry'
                  ? 'bg-white text-[#141414]'
                  : 'bg-white/10 text-[#e0e0e0] hover:bg-white/20'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>سجل العقود السارية والتفاصيل ({liveContracts.length})</span>
            </button>

            {!analyticsOnlyViewer && (
              <button
                type="button"
                onClick={() => {
                  setDraftMatrix(cloneExecutiveMatrix(baselineMatrix));
                  setViewTab('matrix_calibration');
                }}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  viewTab === 'matrix_calibration'
                    ? 'bg-white text-[#141414]'
                    : 'bg-white/10 text-[#e0e0e0] hover:bg-white/20'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>معايرة ومزامنة إحصاءات الشركات</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!analyticsOnlyViewer && (
              <button
                type="button"
                onClick={() => setActiveTab('recruitment-contracts', 'سجل عقود الاستقدام السارية (مساند)')}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/10 text-white hover:bg-white/20 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <span>سجل عقود مساند الموثقة</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}

            {canViewExecutiveCenter && (
              <button
                type="button"
                onClick={() => setActiveTab('group-command-center', 'مركز القيادة الموحد للمجموعة')}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/10 text-white hover:bg-white/20 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>مركز القيادة التنفيذي</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Data Source Mode Bar */}
      <div className="rounded-[24px] bg-white border border-[#e0e0e0] px-5 py-3.5 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-[#141414]">مصدر احتساب الأرقام:</span>
          {(
            [
              {
                key: 'hybrid_baseline_plus_live',
                label: 'المزامنة الهجينة المعتمدة (التقرير الربعي + التحديثات الحية)',
              },
              {
                key: 'live_records_only',
                label: `السجلات التفصيلية المسجلة فقط (${liveContracts.length})`,
              },
              {
                key: 'custom_matrix',
                label: 'مصفوفة التقرير التنفيذي المعايرة',
              },
            ] as Array<{ key: ContractCalculationMode; label: string }>
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => handleModeChange(opt.key)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                calcMode === opt.key
                  ? 'bg-[#141414] text-white'
                  : 'bg-[#f3f3f3] text-[#707070] hover:bg-[#e0e0e0] hover:text-[#141414]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {!analyticsOnlyViewer && (
          <button
            type="button"
            onClick={handleRestoreOfficial2060}
            className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] hover:border-[#141414] transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>مزامنة إحصائية التقرير المرفق (2,060 عقد)</span>
          </button>
        )}
      </div>

      {/* 4 Top Executive KPI Cards (Matching the Uploaded Report) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Grand Total */}
        <button
          type="button"
          onClick={() => handleDrillDown('ALL', 'ALL', 'ALL')}
          className="rounded-[24px] p-6 bg-[#141414] text-white border border-[#141414] text-right transition-colors hover:bg-[#262626] cursor-pointer flex flex-col justify-between"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-[#adadad]">الإجمالي الكلي</span>
            <FileSignature className="w-4 h-4 text-[#adadad]" />
          </div>
          <div className="text-4xl font-bold tracking-tight my-2 font-mono">
            {reportSummary.grandTotal.toLocaleString('en-US')}
          </div>
          <div className="flex items-center justify-between text-xs text-[#e0e0e0]">
            <span>عقد ساري معتمد</span>
            <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold">
              4 شركات
            </span>
          </div>
        </button>

        {/* KPI 2: Under 60 Days */}
        <button
          type="button"
          onClick={() => handleDrillDown('ALL', 'ALL', 'under_60')}
          className="rounded-[24px] p-6 bg-white text-[#141414] border border-[#e0e0e0] hover:border-[#141414] text-right transition-colors cursor-pointer flex flex-col justify-between"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-bold text-[#707070]">أقل من 60 يوم</span>
            <CheckCircle2 className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-4xl font-bold tracking-tight my-2 font-mono text-[#141414]">
            {reportSummary.buckets.under_60.toLocaleString('en-US')}
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-[#141414]">
              {reportSummary.buckets.under_60_pct}% من العقود
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] text-[11px] font-semibold">
              ضمن المدة الطبيعية
            </span>
          </div>
        </button>

        {/* KPI 3: Over 60 Days */}
        <button
          type="button"
          onClick={() => handleDrillDown('ALL', 'ALL', 'over_60')}
          className="rounded-[24px] p-6 bg-white text-[#141414] border border-[#e0e0e0] hover:border-[#141414] text-right transition-colors cursor-pointer flex flex-col justify-between"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-bold text-[#707070]">أكثر من 60 يوم</span>
            <Clock className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-4xl font-bold tracking-tight my-2 font-mono text-[#141414]">
            {reportSummary.buckets.over_60.toLocaleString('en-US')}
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-[#141414]">
              {reportSummary.buckets.over_60_pct}% من العقود
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#707070] text-[11px] font-semibold">
              60 إلى 90 يوماً
            </span>
          </div>
        </button>

        {/* KPI 4: Over 90 Days & Arrival Confirmation Required */}
        <button
          type="button"
          onClick={() => handleDrillDown('ALL', 'ALL', 'over_90')}
          className="rounded-[24px] p-6 bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] hover:border-[#141414] text-right transition-colors cursor-pointer flex flex-col justify-between"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-bold text-[#141414]">
              أكثر من 90 يوم ومطلوب تأكيد الوصول
            </span>
            <AlertTriangle className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="flex items-baseline gap-2.5 my-2">
            <span className="text-4xl font-bold tracking-tight font-mono text-[#141414]">
              {reportSummary.buckets.over_90.toLocaleString('en-US')}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#e0e0e0] text-[11px] font-bold text-[#141414]">
              أكثر من 90 يوم ({reportSummary.buckets.over_90_pct}%)
            </span>
          </div>
          <div className="text-xs font-bold text-[#141414]">
            + {reportSummary.buckets.arrival_confirmation_required.toLocaleString('en-US')} مطلوب تأكيد الوصول ({reportSummary.buckets.arrival_confirmation_pct}%)
          </div>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* VIEW 1: EXECUTIVE STATISTICAL REPORT (Matrix + Stacked Bars + Gender) */}
      {/* ===================================================================== */}
      {viewTab === 'executive_report' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Main Matrix Table (8 columns in RTL -> right side) */}
          <div className="xl:col-span-8 rounded-[24px] bg-white border border-[#e0e0e0] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#e0e0e0] flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-base font-bold text-[#141414] m-0">
                  جدول إحصاءات العقود السارية حسب الشركات والجنس والمدد الزمنية
                </h2>
                <p className="text-xs text-[#707070] m-0 mt-0.5">
                  اضغط على أي رقم في الجدول لاستعراض السجلات المطابقة، أو افتح تبويب المعايرة لتحديث الإحصاءات
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-xs font-bold text-[#141414]">
                الإجمالي: {reportSummary.grandTotal.toLocaleString('en-US')} عقد
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-center border-collapse">
                <thead>
                  <tr className="bg-[#141414] text-white font-bold">
                    <th className="py-3.5 px-4 text-right">الشركة</th>
                    <th className="py-3.5 px-3">الجنس</th>
                    <th className="py-3.5 px-3">أقل من 60 يوم</th>
                    <th className="py-3.5 px-3">أكثر من 60 يوم</th>
                    <th className="py-3.5 px-3">أكثر من 90 يوم</th>
                    <th className="py-3.5 px-3">مطلوب تأكيد الوصول</th>
                    <th className="py-3.5 px-4">الإجمالي الكلي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0] text-[#141414]">
                  {reportSummary.companyRows.map((comp) => (
                    <React.Fragment key={comp.companyId}>
                      {/* Male Row */}
                      <tr className="hover:bg-[#fafafa] transition-colors">
                        <td
                          rowSpan={2}
                          className="py-3 px-4 text-right font-bold text-[#141414] bg-white border-l border-[#e0e0e0] align-middle"
                        >
                          <button
                            type="button"
                            onClick={() => handleDrillDown(comp.companyId, 'ALL', 'ALL')}
                            className="text-right font-bold text-[#141414] hover:underline cursor-pointer"
                          >
                            {comp.companyNameAr}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#707070]">رجالي</td>
                        <td className="py-2.5 px-3 font-mono font-semibold">
                          <button
                            type="button"
                            onClick={() => handleDrillDown(comp.companyId, 'male', 'under_60')}
                            className="hover:underline cursor-pointer"
                          >
                            {fmtCell(comp.male.under_60)}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold">
                          <button
                            type="button"
                            onClick={() => handleDrillDown(comp.companyId, 'male', 'over_60')}
                            className="hover:underline cursor-pointer"
                          >
                            {fmtCell(comp.male.over_60)}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold">
                          <button
                            type="button"
                            onClick={() => handleDrillDown(comp.companyId, 'male', 'over_90')}
                            className="hover:underline cursor-pointer"
                          >
                            {fmtCell(comp.male.over_90)}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold">
                          <button
                            type="button"
                            onClick={() =>
                              handleDrillDown(
                                comp.companyId,
                                'male',
                                'arrival_confirmation_required'
                              )
                            }
                            className="hover:underline cursor-pointer"
                          >
                            {fmtCell(comp.male.arrival_confirmation_required, true)}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 font-mono font-bold">
                          {fmtCell(comp.male.total)}
                        </td>
                      </tr>

                      {/* Female Row */}
                      <tr className="hover:bg-[#fafafa] transition-colors">
                        <td className="py-2.5 px-3 font-semibold text-[#707070]">نسائي</td>
                        <td className="py-2.5 px-3 font-mono font-semibold">
                          <button
                            type="button"
                            onClick={() => handleDrillDown(comp.companyId, 'female', 'under_60')}
                            className="hover:underline cursor-pointer"
                          >
                            {fmtCell(comp.female.under_60)}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold">
                          <button
                            type="button"
                            onClick={() => handleDrillDown(comp.companyId, 'female', 'over_60')}
                            className="hover:underline cursor-pointer"
                          >
                            {fmtCell(comp.female.over_60)}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold">
                          <button
                            type="button"
                            onClick={() => handleDrillDown(comp.companyId, 'female', 'over_90')}
                            className="hover:underline cursor-pointer"
                          >
                            {fmtCell(comp.female.over_90)}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold">
                          <button
                            type="button"
                            onClick={() =>
                              handleDrillDown(
                                comp.companyId,
                                'female',
                                'arrival_confirmation_required'
                              )
                            }
                            className="hover:underline cursor-pointer"
                          >
                            {fmtCell(comp.female.arrival_confirmation_required, true)}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 font-mono font-bold">
                          {fmtCell(comp.female.total)}
                        </td>
                      </tr>

                      {/* Company Subtotal Row */}
                      <tr className="bg-[#f3f3f3] font-bold border-b-2 border-[#e0e0e0]">
                        <td colSpan={2} className="py-2.5 px-4 text-right text-[#141414]">
                          إجمالي الشركة
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          {fmtCell(comp.companyTotal.under_60)}
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          {fmtCell(comp.companyTotal.over_60)}
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          {fmtCell(comp.companyTotal.over_90)}
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          {fmtCell(comp.companyTotal.arrival_confirmation_required, true)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[#141414]">
                          {fmtCell(comp.companyTotal.total)}
                        </td>
                      </tr>
                    </React.Fragment>
                  ))}

                  {/* Grand Total Footer Row */}
                  <tr className="bg-[#141414] text-white font-bold text-sm">
                    <td className="py-3.5 px-4 text-right">الإجمالي الكلي</td>
                    <td className="py-3.5 px-3">—</td>
                    <td className="py-3.5 px-3 font-mono">
                      {fmtCell(reportSummary.buckets.under_60)}
                    </td>
                    <td className="py-3.5 px-3 font-mono">
                      {fmtCell(reportSummary.buckets.over_60)}
                    </td>
                    <td className="py-3.5 px-3 font-mono">
                      {fmtCell(reportSummary.buckets.over_90)}
                    </td>
                    <td className="py-3.5 px-3 font-mono">
                      {fmtCell(reportSummary.buckets.arrival_confirmation_required)}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-base">
                      {fmtCell(reportSummary.grandTotal)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Left Visual Analytics Column (4 columns) */}
          <div className="xl:col-span-4 space-y-6">
            {/* Chart 1: Company & Duration Stacked Horizontal Bars */}
            <div className="rounded-[24px] bg-white border border-[#e0e0e0] p-6">
              <h3 className="text-base font-bold text-[#141414] m-0">
                توزيع العقود حسب الشركات والمدد
              </h3>
              <div className="flex flex-wrap items-center gap-3 mt-3 mb-5 text-[11px] font-semibold text-[#707070]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#141414]" />
                  <span>أقل من 60 يوم</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#4b4b4b]" />
                  <span>أكثر من 60 يوم</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#8c8c8c]" />
                  <span>أكثر من 90 يوم</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#cfcfcf]" />
                  <span>مطلوب تأكيد الوصول</span>
                </span>
              </div>

              <div className="space-y-4">
                {reportSummary.chartSortedCompanies.map((comp) => {
                  const tot = comp.companyTotal.total;
                  const barScalePct = Math.max(
                    10,
                    Math.round((tot / maxCompanyChartTotal) * 100)
                  );
                  const u60Pct = tot > 0 ? (comp.companyTotal.under_60 / tot) * 100 : 0;
                  const o60Pct = tot > 0 ? (comp.companyTotal.over_60 / tot) * 100 : 0;
                  const o90Pct = tot > 0 ? (comp.companyTotal.over_90 / tot) * 100 : 0;
                  const arrPct =
                    tot > 0
                      ? (comp.companyTotal.arrival_confirmation_required / tot) * 100
                      : 0;

                  return (
                    <div key={comp.companyId} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          onClick={() => handleDrillDown(comp.companyId, 'ALL', 'ALL')}
                          className="font-bold text-[#141414] hover:underline cursor-pointer"
                        >
                          {comp.shortNameAr}
                        </button>
                        <span className="font-mono font-bold text-[#141414]">
                          {tot.toLocaleString('en-US')} عقد
                        </span>
                      </div>
                      <div className="w-full bg-[#f3f3f3] rounded-xl h-7 p-0.5 flex items-center">
                        <div
                          className="h-full rounded-lg overflow-hidden flex transition-all"
                          style={{ width: `${barScalePct}%` }}
                          title={`${comp.shortNameAr}: <60 (${comp.companyTotal.under_60}) | >60 (${comp.companyTotal.over_60}) | >90 (${comp.companyTotal.over_90}) | تأكيد وصول (${comp.companyTotal.arrival_confirmation_required})`}
                        >
                          {u60Pct > 0 && (
                            <div
                              style={{ width: `${u60Pct}%`, background: '#141414' }}
                              className="h-full"
                            />
                          )}
                          {o60Pct > 0 && (
                            <div
                              style={{ width: `${o60Pct}%`, background: '#4b4b4b' }}
                              className="h-full border-r border-white/40"
                            />
                          )}
                          {o90Pct > 0 && (
                            <div
                              style={{ width: `${o90Pct}%`, background: '#8c8c8c' }}
                              className="h-full border-r border-white/40"
                            />
                          )}
                          {arrPct > 0 && (
                            <div
                              style={{ width: `${arrPct}%`, background: '#cfcfcf' }}
                              className="h-full border-r border-white/40"
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Chart 2: Gender Breakdown Card */}
            <div className="rounded-[24px] bg-white border border-[#e0e0e0] p-6">
              <h3 className="text-base font-bold text-[#141414] m-0 mb-4">
                تحليل العقود حسب الجنس
              </h3>

              <div className="space-y-5">
                {/* Male */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <button
                      type="button"
                      onClick={() => handleDrillDown('ALL', 'male', 'ALL')}
                      className="font-bold text-[#141414] hover:underline cursor-pointer"
                    >
                      رجالي
                    </button>
                    <div className="font-mono">
                      <span className="font-bold text-sm text-[#141414]">
                        {reportSummary.genderTotals.maleCount.toLocaleString('en-US')}
                      </span>{' '}
                      <span className="text-[#707070]">
                        عقد من {reportSummary.grandTotal.toLocaleString('en-US')} ({reportSummary.genderTotals.malePct}%)
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-3 rounded-full bg-[#f0f0f0] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#141414] transition-all"
                      style={{ width: `${reportSummary.genderTotals.malePct}%` }}
                    />
                  </div>
                </div>

                {/* Female */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <button
                      type="button"
                      onClick={() => handleDrillDown('ALL', 'female', 'ALL')}
                      className="font-bold text-[#141414] hover:underline cursor-pointer"
                    >
                      نسائي
                    </button>
                    <div className="font-mono">
                      <span className="font-bold text-sm text-[#141414]">
                        {reportSummary.genderTotals.femaleCount.toLocaleString('en-US')}
                      </span>{' '}
                      <span className="text-[#707070]">
                        عقد من {reportSummary.grandTotal.toLocaleString('en-US')} ({reportSummary.genderTotals.femalePct}%)
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-3 rounded-full bg-[#f0f0f0] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#525252] transition-all"
                      style={{ width: `${reportSummary.genderTotals.femalePct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: DETAILED ACTIVE CONTRACTS REGISTRY & ARRIVAL CONFIRMATION     */}
      {/* ===================================================================== */}
      {viewTab === 'contracts_registry' && (
        <div className="rounded-[24px] bg-white border border-[#e0e0e0] overflow-hidden">
          <div className="p-5 border-b border-[#e0e0e0] space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="text-base font-bold text-[#141414] m-0">
                  سجل العقود السارية والتصنيف الزمني التفصيلي
                </h2>
                <p className="text-xs text-[#707070] m-0 mt-0.5">
                  يعرض العقود التفصيلية المسجلة في قاعدة البيانات أو المستوردة عبر Excel مع التصنيف الآلي للمدة والجنس وتأكيد الوصول
                </p>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 absolute right-3 top-2.5 text-[#707070]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث برقم العقد، العميل، العاملة..."
                  className="w-full bg-[#f0f0f0] rounded-full py-2 pr-9 pl-3 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
            </div>

            {/* Filter Chips */}
            <div className="flex items-center gap-2 flex-wrap">
              <select
                aria-label="فلتر الشركة"
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value as any)}
                className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#141414] focus:outline-none"
              >
                <option value="ALL">جميع الشركات الأربع</option>
                {CONTRACT_COMPANIES_META.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nameAr}
                  </option>
                ))}
              </select>

              <select
                aria-label="فلتر الجنس"
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value as any)}
                className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#141414] focus:outline-none"
              >
                <option value="ALL">الجنس: الكل (رجالي ونسائي)</option>
                <option value="male">رجالي فقط</option>
                <option value="female">نسائي فقط</option>
              </select>

              <select
                aria-label="فلتر المدة الزمنية"
                value={bucketFilter}
                onChange={(e) => setBucketFilter(e.target.value as any)}
                className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#141414] focus:outline-none"
              >
                <option value="ALL">المدة: جميع الفئات الزمنية</option>
                <option value="under_60">أقل من 60 يوم</option>
                <option value="over_60">أكثر من 60 يوم (60 - 90)</option>
                <option value="over_90">أكثر من 90 يوم</option>
                <option value="arrival_confirmation_required">مطلوب تأكيد الوصول</option>
              </select>

              {(companyFilter !== 'ALL' || genderFilter !== 'ALL' || bucketFilter !== 'ALL' || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setCompanyFilter('ALL');
                    setGenderFilter('ALL');
                    setBucketFilter('ALL');
                    setSearchQuery('');
                  }}
                  className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#141414] text-white cursor-pointer"
                >
                  إعادة ضبط الفلاتر
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3.5">رقم العقد / مساند</th>
                  <th className="p-3.5">الشركة</th>
                  <th className="p-3.5">العميل</th>
                  <th className="p-3.5">العاملة / السائق</th>
                  <th className="p-3.5">الجنس</th>
                  <th className="p-3.5">تاريخ العقد والمدة</th>
                  <th className="p-3.5">الفئة الزمنية</th>
                  <th className="p-3.5">القيمة</th>
                  {!analyticsOnlyViewer && <th className="p-3.5 text-center">إجراء</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {isLoading ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[#707070]">
                      جاري تحميل العقود السارية...
                    </td>
                  </tr>
                ) : filteredRegistryContracts.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[#707070]">
                      لا توجد سجلات عقود تفصيلية مطابقة للفلتر الحالي. يمكنك استيراد كشف العقود التفصيلي عبر زر (استيراد Excel) أو تسجيل عقد جديد.
                    </td>
                  </tr>
                ) : (
                  filteredRegistryContracts.map((rec) => {
                    const compMeta = CONTRACT_COMPANIES_META.find((c) => c.code === rec.company_id);
                    return (
                      <tr key={rec.id} className="hover:bg-[#f9f9f9] transition-colors">
                        <td className="p-3.5 font-mono font-bold">
                          <div>{rec.contract_number}</div>
                          {rec.musaned_number !== rec.contract_number && (
                            <div className="text-[11px] text-[#707070]">{rec.musaned_number}</div>
                          )}
                        </td>
                        <td className="p-3.5 font-semibold">
                          {compMeta?.shortNameAr || rec.company_id}
                        </td>
                        <td className="p-3.5">
                          <div className="font-bold">{rec.client_name}</div>
                          {rec.client_phone && (
                            <div className="text-[#707070] font-mono">{rec.client_phone}</div>
                          )}
                        </td>
                        <td className="p-3.5">
                          <div className="font-bold">{rec.worker_name}</div>
                          <div className="text-[#707070]">
                            {rec.nationality} • {rec.profession}
                          </div>
                        </td>
                        <td className="p-3.5">
                          <Badge
                            text={GENDER_LABELS_AR[rec.gender]}
                            type={rec.gender === 'male' ? 'info' : 'purple'}
                          />
                        </td>
                        <td className="p-3.5 font-mono">
                          <div>{rec.contract_date}</div>
                          <div className="text-[11px] text-[#707070]">{rec.days_elapsed} يوم</div>
                        </td>
                        <td className="p-3.5">
                          <Badge
                            text={AGING_BUCKET_LABELS_AR[rec.aging_bucket]}
                            type={
                              rec.aging_bucket === 'over_90'
                                ? 'danger'
                                : rec.aging_bucket === 'arrival_confirmation_required' ||
                                    rec.aging_bucket === 'over_60'
                                  ? 'warning'
                                  : 'success'
                            }
                          />
                        </td>
                        <td className="p-3.5 font-mono font-bold">
                          {rec.amount > 0
                            ? `${SAUDI_RIYAL_SYMBOL} ${rec.amount.toLocaleString('en-US')}`
                            : '—'}
                        </td>
                        {!analyticsOnlyViewer && (
                          <td className="p-3.5 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {rec.aging_bucket === 'arrival_confirmation_required' && (
                                <button
                                  type="button"
                                  onClick={() => void handleConfirmArrival(rec)}
                                  className="px-3 py-1 rounded-full text-[11px] font-bold bg-[#141414] text-white hover:bg-[#262626] cursor-pointer"
                                >
                                  تأكيد الوصول
                                </button>
                              )}
                              {rec.source === 'manual_or_excel' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOverlayRecord(rec)}
                                  className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#e0e0e0] cursor-pointer"
                                  title="حذف السجل"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: MATRIX CALIBRATION & EXCEL IMPORT                             */}
      {/* ===================================================================== */}
      {viewTab === 'matrix_calibration' && !analyticsOnlyViewer && (
        <div className="rounded-[24px] bg-white border border-[#e0e0e0] p-6 space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="text-base font-bold text-[#141414] m-0">
                معايرة مصفوفة العقود السارية للشركات الأربع
              </h2>
              <p className="text-xs text-[#707070] m-0 mt-1">
                يمكنك تحديث أرقام أي شركة مباشرة أو استيراد ملف Excel (جدول إحصائي أو سجل عقود تفصيلي) ثم الحفظ والمزامنة
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="text"
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                aria-label="عنوان الفترة الزمنية للتقرير"
                className="bg-[#f0f0f0] rounded-full px-4 py-1.5 text-xs font-semibold text-[#141414] w-64 focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <button
                type="button"
                onClick={handleRestoreOfficial2060}
                className="px-4 py-2 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] hover:border-[#141414] cursor-pointer"
              >
                استعادة التقرير المرجعي (2,060)
              </button>
              <button
                type="button"
                onClick={handleSaveCalibratedMatrix}
                className="px-5 py-2 rounded-full text-xs font-bold bg-[#141414] text-white hover:bg-[#262626] flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>حفظ واعتماد الإحصاءات</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-center border-collapse">
              <thead>
                <tr className="bg-[#141414] text-white font-bold">
                  <th className="p-3 text-right">الشركة</th>
                  <th className="p-3">الجنس</th>
                  <th className="p-3">أقل من 60 يوم</th>
                  <th className="p-3">أكثر من 60 يوم</th>
                  <th className="p-3">أكثر من 90 يوم</th>
                  <th className="p-3">مطلوب تأكيد الوصول</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {CONTRACT_COMPANIES_META.map((comp) => (
                  <React.Fragment key={comp.code}>
                    {(['male', 'female'] as ContractGenderCategory[]).map((g, gIdx) => (
                      <tr key={`${comp.code}-${g}`}>
                        {gIdx === 0 && (
                          <td
                            rowSpan={2}
                            className="p-3 text-right font-bold text-[#141414] bg-[#fafafa] border-l border-[#e0e0e0]"
                          >
                            {comp.nameAr}
                          </td>
                        )}
                        <td className="p-2.5 font-semibold text-[#707070]">
                          {GENDER_LABELS_AR[g]}
                        </td>
                        {(
                          [
                            'under_60',
                            'over_60',
                            'over_90',
                            'arrival_confirmation_required',
                          ] as ContractAgingBucket[]
                        ).map((b) => (
                          <td key={b} className="p-2">
                            <input
                              type="number"
                              min={0}
                              value={draftMatrix[comp.code][g][b]}
                              onChange={(e) =>
                                handleMatrixCellChange(comp.code, g, b, e.target.value)
                              }
                              className="w-24 bg-[#f0f0f0] rounded-2xl py-1.5 px-2 text-center font-mono font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Active Contract Modal */}
      {showAddModal && !analyticsOnlyViewer && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setShowAddModal(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-[24px] border border-[#e0e0e0] max-h-[90vh] overflow-y-auto"
          >
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] flex items-center justify-between">
              <h3 className="font-bold text-base text-[#141414] m-0 flex items-center gap-2">
                <Plus className="w-4 h-4" />
                <span>إضافة عقد استقدام ساري جديد</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#e0e0e0] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddContract} className="p-6 space-y-4 text-[#141414]">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">الشركة *</label>
                  <select
                    value={formCompany}
                    onChange={(e) => setFormCompany(e.target.value as ContractCompanyCode)}
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    {CONTRACT_COMPANIES_META.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.nameAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">نوع العقد (الجنس) *</label>
                  <select
                    value={formGender}
                    onChange={(e) => {
                      const g = e.target.value as ContractGenderCategory;
                      setFormGender(g);
                      setFormProfession(g === 'male' ? 'سائق خاص' : 'عاملة منزلية');
                    }}
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    <option value="female">نسائي</option>
                    <option value="male">رجالي</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">اسم العميل *</label>
                  <input
                    type="text"
                    required
                    value={formClientName}
                    onChange={(e) => setFormClientName(e.target.value)}
                    placeholder="اسم العميل..."
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">جوال العميل</label>
                  <input
                    type="text"
                    value={formClientPhone}
                    onChange={(e) => setFormClientPhone(e.target.value)}
                    placeholder="+9665..."
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">العاملة / السائق</label>
                  <input
                    type="text"
                    value={formWorkerName}
                    onChange={(e) => setFormWorkerName(e.target.value)}
                    placeholder="الاسم..."
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">الجنسية</label>
                  <select
                    value={formNationality}
                    onChange={(e) => setFormNationality(e.target.value)}
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    <option>الفلبين</option>
                    <option>إندونيسيا</option>
                    <option>إثيوبيا</option>
                    <option>كينيا</option>
                    <option>أوغندا</option>
                    <option>سريلانكا</option>
                    <option>الهند</option>
                    <option>بنجلاديش</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">المهنة</label>
                  <input
                    type="text"
                    value={formProfession}
                    onChange={(e) => setFormProfession(e.target.value)}
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">تاريخ العقد *</label>
                  <input
                    type="date"
                    required
                    value={formContractDate}
                    onChange={(e) => setFormContractDate(e.target.value)}
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">المرحلة الحالية</label>
                  <select
                    value={formStage}
                    onChange={(e) => setFormStage(e.target.value)}
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    <option value="عقود جديدة">عقود جديدة</option>
                    <option value="مساند">مساند</option>
                    <option value="تفويض">تفويض</option>
                    <option value="تفييز">تفييز</option>
                    <option value="تذكرة">تذكرة</option>
                    <option value="وصول">وصول</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    القيمة الإجمالية ({SAUDI_RIYAL_SYMBOL})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">المكتب الخارجي</label>
                <input
                  type="text"
                  value={formOffice}
                  onChange={(e) => setFormOffice(e.target.value)}
                  className="w-full bg-[#f0f0f0] rounded-2xl py-2 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={formRequiresArrival}
                  onChange={(e) => setFormRequiresArrival(e.target.checked)}
                  className="rounded"
                />
                <span>تصنيف العقد ضمن فئة (مطلوب تأكيد الوصول)</span>
              </label>

              <div className="flex justify-end gap-3 pt-4 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full text-xs font-bold bg-[#141414] text-white hover:bg-[#262626] flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>حفظ وتصنيف العقد</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Footer Note */}
      <div className="flex items-center justify-between text-xs text-[#707070] px-2">
        <span>المصدر: نظام إدارة عقود الاستقدام | تقرير إحصائي تنفيذي</span>
        <span>الشركات المشمولة: السفير الماسي • توباز للاستقدام • دار الرواد • ياقوت نجد</span>
      </div>
    </div>
  );
};

export default ContractManagementSystemPage;

import React, { useMemo, useState } from 'react';
import {
  Building2,
  BedDouble,
  Users,
  Wrench,
  ShieldCheck,
  Plus,
  Search,
  AlertTriangle,
  CheckCircle2,
  LogOut,
  ArrowRightLeft,
  Calculator,
  FileText,
  Home,
} from 'lucide-react';
import { useCompany } from '../contexts/CompanyContext';
import { useAppStore } from '../stores/appStore';
import { authService } from '../services/authService';
import { ExportDropdown } from '../components/common/ExportDropdown';
import {
  useEmployees,
  useHousingAssignments,
  useHousingMaintenanceTickets,
  useHousingProperties,
  useHousingRooms,
  useHousingUtilityAndSafetyLogs,
  useTableMutation,
} from '../hooks/queries/useErpQueries';
import {
  assignEmployeeToHousingRoom,
  checkOutEmployeeFromHousing,
  computeHousingOverviewMetrics,
  computeMonthlyPropertyRent,
  postHousingMonthlyJournalEntry,
  recomputeRoomOccupancy,
  scanHousingLeaseAndCapacityAlerts,
  transferEmployeeHousingRoom,
  type HousingAssignment,
  type HousingEmployeeInput,
  type HousingMaintenanceStatus,
  type HousingMaintenanceTicket,
  type HousingProperty,
  type HousingRoom,
  type HousingUtilityOrSafetyLog,
} from '../services/employeeHousingEngine';
import {
  HousingLogModal,
  HousingPropertyModal,
  HousingRoomModal,
  MaintenanceTicketModal,
  StaffCheckInModal,
  TransferRoomModal,
} from '../components/hr/EmployeeHousingModals';
import { formatSaudiRiyal } from '../utils/saudiRiyal';

type HousingTabId =
  | 'overview'
  | 'properties'
  | 'rooms'
  | 'assignments'
  | 'maintenance'
  | 'logs';

const TAB_ITEMS: Array<{ id: HousingTabId; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'لوحة المؤشرات', icon: <Home className="w-4 h-4" /> },
  { id: 'properties', label: 'المباني والعقود', icon: <Building2 className="w-4 h-4" /> },
  { id: 'rooms', label: 'الغرف والأسِرّة', icon: <BedDouble className="w-4 h-4" /> },
  { id: 'assignments', label: 'تسكين الموظفين', icon: <Users className="w-4 h-4" /> },
  { id: 'maintenance', label: 'الصيانة والبلاغات', icon: <Wrench className="w-4 h-4" /> },
  { id: 'logs', label: 'الفواتير والسلامة', icon: <FileText className="w-4 h-4" /> },
];

export const EmployeeHousingPage: React.FC = () => {
  const { activeCompanyId } = useCompany();
  const effectiveCompany = activeCompanyId === 'all' ? 'SAF' : activeCompanyId || 'SAF';
  const currentUser = authService.getCurrentUser();
  const actorName = currentUser?.full_name || currentUser?.username || 'مدير الموارد البشرية';
  const { addNotification } = useAppStore();

  const { data: rawProperties = [] } = useHousingProperties();
  const { data: rawRooms = [] } = useHousingRooms();
  const { data: rawAssignments = [] } = useHousingAssignments();
  const { data: rawTickets = [] } = useHousingMaintenanceTickets();
  const { data: rawLogs = [] } = useHousingUtilityAndSafetyLogs();
  const { data: rawEmployees = [] } = useEmployees();

  const propMut = useTableMutation<HousingProperty>('hr_housing_properties');
  const roomMut = useTableMutation<HousingRoom>('hr_housing_rooms');
  const ticketMut = useTableMutation<HousingMaintenanceTicket>('hr_housing_maintenance_tickets');
  const logMut = useTableMutation<HousingUtilityOrSafetyLog>('hr_housing_utility_and_safety_logs');

  const properties = rawProperties as unknown as HousingProperty[];
  const assignments = rawAssignments as unknown as HousingAssignment[];
  const tickets = rawTickets as unknown as HousingMaintenanceTicket[];
  const logs = rawLogs as unknown as HousingUtilityOrSafetyLog[];
  const employees = rawEmployees as unknown as HousingEmployeeInput[];

  const rooms = useMemo(
    () => recomputeRoomOccupancy(rawRooms as unknown as HousingRoom[], assignments),
    [rawRooms, assignments]
  );

  const metrics = useMemo(
    () => computeHousingOverviewMetrics(properties, rooms, assignments, tickets, logs),
    [properties, rooms, assignments, tickets, logs]
  );

  const alerts = useMemo(
    () => scanHousingLeaseAndCapacityAlerts(properties, rooms, tickets, logs),
    [properties, rooms, tickets, logs]
  );

  const propMap = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties]);
  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);

  const [activeTab, setActiveTab] = useState<HousingTabId>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [showPropModal, setShowPropModal] = useState(false);
  const [editingProperty, setEditingProperty] = useState<HousingProperty | null>(null);
  const [showRoomModal, setShowRoomModal] = useState(false);
  const [showCheckInModal, setShowCheckInModal] = useState(false);
  const [transferTarget, setTransferTarget] = useState<HousingAssignment | null>(null);
  const [showTicketModal, setShowTicketModal] = useState(false);
  const [showLogModal, setShowLogModal] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  const notifyAction = (title: string, message: string) => {
    setFeedbackBanner(message);
    addNotification({ title, message, type: 'success', category: 'hr' });
  };

  const filteredAssignments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return assignments;
    return assignments.filter(
      (a) =>
        a.employee_name?.toLowerCase().includes(q) ||
        a.employee_code?.toLowerCase().includes(q) ||
        (propMap.get(a.property_id)?.name_ar || '').toLowerCase().includes(q) ||
        (roomMap.get(a.room_id)?.room_number || '').toLowerCase().includes(q)
    );
  }, [assignments, searchQuery, propMap, roomMap]);

  const exportConfig = useMemo(() => {
    if (activeTab === 'properties') {
      return { sectionKey: 'hr_housing_properties', data: properties };
    }
    if (activeTab === 'rooms') {
      return { sectionKey: 'hr_housing_rooms', data: rooms };
    }
    if (activeTab === 'maintenance') {
      return { sectionKey: 'hr_housing_maintenance_tickets', data: tickets };
    }
    if (activeTab === 'logs') {
      return { sectionKey: 'hr_housing_utility_and_safety_logs', data: logs };
    }
    return { sectionKey: 'hr_housing_assignments', data: assignments };
  }, [activeTab, properties, rooms, tickets, logs, assignments]);

  const handleSaveProperty = async (payload: Partial<HousingProperty>) => {
    if (payload.id && properties.some((p) => p.id === payload.id)) {
      await propMut.updateItem.mutateAsync({ id: payload.id, data: payload });
      notifyAction('سكن الموظفين', `تم تحديث بيانات المبنى: ${payload.name_ar}`);
    } else {
      await propMut.createItem.mutateAsync({
        id: `HSE-PROP-${Date.now()}`,
        ...payload,
      });
      notifyAction('سكن الموظفين', `تم تسجيل المبنى وعقد السكن: ${payload.name_ar}`);
    }
  };

  const handlePostMonthlyJournal = async (property: HousingProperty) => {
    const periodMonth = new Date().toISOString().slice(0, 7);
    const propUtility = logs
      .filter((l) => l.property_id === property.id && l.record_type === 'UTILITY_BILL' && l.billing_month === periodMonth)
      .reduce((s, l) => s + Number(l.amount_sar || 0), 0);
    const propMaint = tickets
      .filter((t) => t.property_id === property.id && t.status === 'مغلق')
      .reduce((s, t) => s + Number(t.actual_cost_sar || t.estimated_cost_sar || 0), 0);

    const res = await postHousingMonthlyJournalEntry({
      companyId: property.company_id || effectiveCompany,
      property,
      periodMonth,
      utilityAmountSar: propUtility,
      maintenanceAmountSar: propMaint,
      createdBy: actorName,
    });
    if (res.error) {
      setFeedbackBanner(res.error);
      return;
    }
    notifyAction(
      'الترحيل المحاسبي للسكن',
      `تم ترحيل قيد مصروفات سكن "${property.name_ar}" رقم ${res.entry?.entryNumber} بإجمالي ${formatSaudiRiyal(res.entry?.totalDebit || 0)}.`
    );
  };

  return (
    <div className="space-y-6 pb-10" dir="rtl">
      {/* Header Card */}
      <section className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-6 sm:p-7">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-semibold text-[#141414]">
              <Building2 className="w-3.5 h-3.5" />
              <span>إدارة سكن الموظفين والمجمعات السكنية • مرتبطة بالرواتب والعهد والنظام المالي والمحاسبي الموحد</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141414] m-0">
              قسم إدارة سكن الموظفين.
            </h1>
            <p className="text-sm text-[#707070] m-0">
              متابعة عقود إيجار السكن، السعة السريرية، تسكين الموظفين، أثر بدل السكن في مسيرات الرواتب، وحراسة حضور نفس المبنى.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <ExportDropdown sectionKey={exportConfig.sectionKey} data={exportConfig.data} />
            <button
              type="button"
              onClick={() => {
                setEditingProperty(null);
                setShowPropModal(true);
              }}
              className="h-10 px-4 rounded-full border border-[#e0e0e0] bg-[#ffffff] hover:bg-[#f3f3f3] text-xs font-semibold text-[#141414] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>مبنى / عقد إيجار</span>
            </button>
            <button
              type="button"
              onClick={() => setShowRoomModal(true)}
              disabled={properties.length === 0}
              className="h-10 px-4 rounded-full border border-[#e0e0e0] bg-[#ffffff] hover:bg-[#f3f3f3] disabled:opacity-40 text-xs font-semibold text-[#141414] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BedDouble className="w-3.5 h-3.5" />
              <span>إضافة غرفة</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCheckInModal(true)}
              disabled={rooms.length === 0 || employees.length === 0}
              className="h-10 px-5 rounded-full bg-[#141414] hover:bg-[#262626] disabled:opacity-40 text-xs font-bold text-[#ffffff] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>تسكين موظف</span>
            </button>
          </div>
        </div>

        {feedbackBanner && (
          <div className="mt-4 px-4 py-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between gap-2 text-xs font-semibold text-[#141414]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedbackBanner}</span>
            </div>
            <button type="button" onClick={() => setFeedbackBanner(null)} className="text-[#707070] hover:text-[#141414] cursor-pointer">
              إغلاق
            </button>
          </div>
        )}

        {/* Navigation Pills */}
        <div className="mt-6 flex flex-wrap items-center gap-2 p-1.5 rounded-full bg-[#f3f3f3]">
          {TAB_ITEMS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'text-[#707070] hover:text-[#141414] hover:bg-[#ffffff]/70'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-5">
          <span className="text-xs font-semibold text-[#707070]">المباني والغرف السكنية</span>
          <div className="mt-2 text-2xl font-bold text-[#141414]">
            {metrics.activeProperties} مبنى · {metrics.totalRooms} غرفة
          </div>
          <p className="text-xs text-[#707070] mt-1 m-0">
            إشغال {metrics.occupancyRatePct}% ({metrics.occupiedBeds} / {metrics.totalBeds} سرير)
          </p>
        </div>

        <div className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-5">
          <span className="text-xs font-semibold text-[#707070]">الموظفون المسكّنون حالياً</span>
          <div className="mt-2 text-2xl font-bold text-[#141414]">{metrics.activeResidentsCount} موظفاً</div>
          <p className="text-xs text-[#707070] mt-1 m-0">
            منهم {metrics.sameBuildingResidentsCount} ضمن سكن نفس مبنى المقر
          </p>
        </div>

        <div className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-5">
          <span className="text-xs font-semibold text-[#707070]">الإيجار والتشغيل الشهري</span>
          <div className="mt-2 text-2xl font-bold text-[#141414]">{formatSaudiRiyal(metrics.monthlyRentCostSar)}</div>
          <p className="text-xs text-[#707070] mt-1 m-0">
            خدمات وصيانة: {formatSaudiRiyal(metrics.monthlyUtilitiesAndMaintenanceSar)}
          </p>
        </div>

        <div className="rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0] p-5">
          <span className="text-xs font-semibold text-[#141414]">الوفر والاسترداد الشهري</span>
          <div className="mt-2 text-2xl font-bold text-[#141414]">
            {formatSaudiRiyal(metrics.replacedAllowanceSavingsSar + metrics.monthlyDeductionRecoverySar)}
          </div>
          <p className="text-xs text-[#707070] mt-1 m-0">
            بدلات مستعاض عنها: {formatSaudiRiyal(metrics.replacedAllowanceSavingsSar)} · استقطاعات: {formatSaudiRiyal(metrics.monthlyDeductionRecoverySar)}
          </p>
        </div>
      </section>

      {/* OVERVIEW TAB */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#141414] m-0 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                <span>رادار تنبيهات السكن والعقود ({alerts.length})</span>
              </h2>
              <span className="px-2.5 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-semibold text-[#141414]">
                مراقبة تلقائية
              </span>
            </div>
            {alerts.length === 0 ? (
              <div className="p-6 rounded-[16px] bg-[#f3f3f3] text-center text-xs text-[#707070]">
                لا توجد عقود موشكة على الانتهاء خلال 90 يوماً أو تجاوزات سعة أو بلاغات صيانة عاجلة حالياً.
              </div>
            ) : (
              <div className="space-y-2.5">
                {alerts.map((al) => (
                  <div key={al.id} className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#141414]">{al.titleAr}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-semibold">
                        {al.severity === 'critical' ? 'حرج' : 'تنبيه'}
                      </span>
                    </div>
                    <p className="text-xs text-[#707070] mt-1 m-0">{al.messageAr}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-6 space-y-4">
            <h2 className="text-base font-bold text-[#141414] m-0 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              <span>التكامل التلقائي مع منظومات ERP</span>
            </h2>
            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-[16px] bg-[#f3f3f3]">
                <strong className="text-[#141414] block">1. مسيرات الرواتب وحماية الأجور (WPS & المادة 92)</strong>
                <span className="text-[#707070]">تعديل بدل السكن تلقائياً عند التسكين العيني، أو فرض استقطاع شهري مقيد بسقف 50% من الأجر.</span>
              </div>
              <div className="p-3.5 rounded-[16px] bg-[#f3f3f3]">
                <strong className="text-[#141414] block">2. بوابة إخلاء الطرف ونهاية الخدمة (EOSB Gate)</strong>
                <span className="text-[#707070]">إصدار عهدة مفتاح/غرفة تلقائياً ومنع إغلاق المخالصة النهائية قبل إخلاء السكن.</span>
              </div>
              <div className="p-3.5 rounded-[16px] bg-[#f3f3f3]">
                <strong className="text-[#141414] block">3. حارس الحضور الذكي لنفس المبنى (Same-Building Guard)</strong>
                <span className="text-[#707070]">تمييز الموظفين القاطنين في نفس مبنى الإدارة عن شبكات المكاتب لمنع تسجيل الحضور من الغرف.</span>
              </div>
              <div className="p-3.5 rounded-[16px] bg-[#f3f3f3]">
                <strong className="text-[#141414] block">4. الترحيل المزدوج إلى النظام المالي الموحد &amp; IFRS 16</strong>
                <span className="text-[#707070]">إطفاء الإيجارات المدفوعة مقدماً (`110701`) أو عقود `IFRS 16` (`220201`) ومصروفات السكن (`530101`).</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PROPERTIES TAB */}
      {activeTab === 'properties' && (
        <section className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#141414] m-0">المباني السكنية وعقود الإيجار ({properties.length})</h2>
          </div>
          {properties.length === 0 ? (
            <div className="p-10 rounded-[16px] bg-[#f3f3f3] text-center space-y-3">
              <p className="text-sm font-semibold text-[#141414] m-0">لا توجد مباني سكنية مسجلة للموظفين حتى الآن</p>
              <button
                type="button"
                onClick={() => setShowPropModal(true)}
                className="h-10 px-5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                + إضافة أول مبنى سكني للموظفين
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#e0e0e0] text-[#707070]">
                    <th className="py-3 px-2 font-semibold">الكود والمبنى</th>
                    <th className="py-3 px-2 font-semibold">المدينة والفرع</th>
                    <th className="py-3 px-2 font-semibold">عقد إيجار / النمط</th>
                    <th className="py-3 px-2 font-semibold">الانتهاء</th>
                    <th className="py-3 px-2 font-semibold">الإيجار الشهري</th>
                    <th className="py-3 px-2 font-semibold">نفس المبنى</th>
                    <th className="py-3 px-2 font-semibold">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {properties.map((p) => (
                    <tr key={p.id} className="border-b border-[#f0f0f0]">
                      <td className="py-3 px-2">
                        <div className="font-bold text-[#141414]">{p.name_ar}</div>
                        <div className="text-[11px] text-[#707070]">{p.property_code}</div>
                      </td>
                      <td className="py-3 px-2 text-[#141414]">{p.city} — {p.branch_name}</td>
                      <td className="py-3 px-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] font-semibold">
                          {p.ejar_contract_no || p.ownership_type}
                        </span>
                      </td>
                      <td className="py-3 px-2 text-[#707070]">{p.lease_end_date || 'مملوك / غير محدد'}</td>
                      <td className="py-3 px-2 font-bold text-[#141414]">
                        {formatSaudiRiyal(computeMonthlyPropertyRent(p))}
                      </td>
                      <td className="py-3 px-2">
                        {p.is_same_building_as_office ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-semibold">نعم (مقر مشترك)</span>
                        ) : (
                          <span className="text-[#707070]">مستقل</span>
                        )}
                      </td>
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handlePostMonthlyJournal(p)}
                            className="h-8 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[11px] font-semibold text-[#141414] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Calculator className="w-3 h-3" />
                            <span>ترحيل قيد محاسبي</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProperty(p);
                              setShowPropModal(true);
                            }}
                            className="h-8 px-3 rounded-full border border-[#e0e0e0] text-[11px] font-semibold text-[#141414] cursor-pointer"
                          >
                            تعديل
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ROOMS TAB */}
      {activeTab === 'rooms' && (
        <section className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#141414] m-0">توزيع الوحدات والغرف والأسِرّة ({rooms.length})</h2>
          </div>
          {rooms.length === 0 ? (
            <div className="p-10 rounded-[16px] bg-[#f3f3f3] text-center text-xs text-[#707070]">
              أضف مبنى سكنياً أولاً ثم أنشئ الغرف والأسِرّة التابعة له.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {rooms.map((r) => {
                const prop = propMap.get(r.property_id);
                const pct = r.bed_capacity > 0 ? Math.min(100, Math.round((r.occupied_beds / r.bed_capacity) * 100)) : 0;
                return (
                  <div key={r.id} className="rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-sm font-bold text-[#141414]">غرفة {r.room_number} · {r.room_type}</div>
                        <div className="text-[11px] text-[#707070]">{prop?.name_ar || '-'} • {r.floor_label}</div>
                      </div>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${r.status === 'متاحة' ? 'bg-[#ffffff] text-[#141414] border border-[#e0e0e0]' : 'bg-[#141414] text-[#ffffff]'}`}>
                        {r.status}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-semibold text-[#141414]">
                        <span>الإشغال السريري ({r.gender_scope})</span>
                        <span>{r.occupied_beds} / {r.bed_capacity}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#e0e0e0] overflow-hidden">
                        <div className="h-full bg-[#141414]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-[#e0e0e0] text-[11px]">
                      <span className="text-[#707070]">تكلفة السرير: {formatSaudiRiyal(r.monthly_cost_per_bed)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void roomMut.updateItem.mutateAsync({
                            id: r.id,
                            data: { status: r.status === 'تحت الصيانة' ? 'متاحة' : 'تحت الصيانة' },
                          })
                        }
                        className="font-semibold text-[#141414] hover:underline cursor-pointer"
                      >
                        {r.status === 'تحت الصيانة' ? 'إعادة للإتاحة' : 'تحويل للصيانة'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ASSIGNMENTS TAB */}
      {activeTab === 'assignments' && (
        <section className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="text-base font-bold text-[#141414] m-0">سجل تسكين الموظفين وإخلاء الطرف ({filteredAssignments.length})</h2>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالموظف أو الغرفة أو المبنى..."
                className="w-full h-10 pr-10 pl-4 rounded-full bg-[#f0f0f0] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] focus:outline-none text-xs"
              />
            </div>
          </div>

          {filteredAssignments.length === 0 ? (
            <div className="p-10 rounded-[16px] bg-[#f3f3f3] text-center text-xs text-[#707070]">
              لا توجد عمليات تسكين مطابقة. اضغط على "+ تسكين موظف" لبدء التسكين وربط البدل/الاستقطاع.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#e0e0e0] text-[#707070]">
                    <th className="py-3 px-2 font-semibold">الموظف</th>
                    <th className="py-3 px-2 font-semibold">المبنى والغرفة</th>
                    <th className="py-3 px-2 font-semibold">تاريخ الدخول</th>
                    <th className="py-3 px-2 font-semibold">سياسة بدل السكن</th>
                    <th className="py-3 px-2 font-semibold">الاستقطاع الشهري</th>
                    <th className="py-3 px-2 font-semibold">الحالة</th>
                    <th className="py-3 px-2 font-semibold">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAssignments.map((a) => {
                    const prop = propMap.get(a.property_id);
                    const room = roomMap.get(a.room_id);
                    return (
                      <tr key={a.id} className="border-b border-[#f0f0f0]">
                        <td className="py-3 px-2">
                          <div className="font-bold text-[#141414]">{a.employee_name}</div>
                          <div className="text-[11px] text-[#707070]">{a.employee_code || a.employee_email || a.employee_id}</div>
                        </td>
                        <td className="py-3 px-2">
                          <div className="font-semibold text-[#141414]">{prop?.name_ar || a.property_id}</div>
                          <div className="text-[11px] text-[#707070]">غرفة {room?.room_number || a.room_id} · {a.key_card_no}</div>
                        </td>
                        <td className="py-3 px-2 text-[#141414]">{a.check_in_date}</td>
                        <td className="py-3 px-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] font-semibold">
                            {a.allowance_mode === 'REPLACE_ALLOWANCE'
                              ? 'بديلاً عن بدل السكن'
                              : a.allowance_mode === 'MONTHLY_DEDUCTION'
                                ? 'استقطاع شهري م92'
                                : 'ميزة عينية مجانية'}
                          </span>
                        </td>
                        <td className="py-3 px-2 font-bold text-[#141414]">
                          {formatSaudiRiyal(a.monthly_deduction_sar)}
                        </td>
                        <td className="py-3 px-2">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${a.status === 'نشط' ? 'bg-[#141414] text-[#ffffff]' : 'bg-[#f3f3f3] text-[#707070]'}`}>
                            {a.status} ({a.clearance_status})
                          </span>
                        </td>
                        <td className="py-3 px-2">
                          {a.status === 'نشط' && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setTransferTarget(a)}
                                className="h-8 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[11px] font-semibold text-[#141414] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                                <span>نقل</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void checkOutEmployeeFromHousing({
                                    companyId: a.company_id || effectiveCompany,
                                    assignment: a,
                                  }).then(() =>
                                    notifyAction(
                                      'إخلاء سكن موظف',
                                      `تم إخلاء سكن ${a.employee_name} وإغلاق عهدة المفتاح واستعادة بدل السكن إن وجد.`
                                    )
                                  )
                                }
                                className="h-8 px-3 rounded-full border border-[#e0e0e0] hover:bg-[#141414] hover:text-[#ffffff] text-[11px] font-semibold text-[#141414] inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <LogOut className="w-3 h-3" />
                                <span>إخلاء</span>
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* MAINTENANCE TAB */}
      {activeTab === 'maintenance' && (
        <section className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#141414] m-0">تذاكر الصيانة والنظافة السكنية ({tickets.length})</h2>
            <button
              type="button"
              onClick={() => setShowTicketModal(true)}
              disabled={properties.length === 0}
              className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>بلاغ صيانة جديد</span>
            </button>
          </div>
          {tickets.length === 0 ? (
            <div className="p-10 rounded-[16px] bg-[#f3f3f3] text-center text-xs text-[#707070]">
              لا توجد بلاغات صيانة مفتوحة حالياً.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#e0e0e0] text-[#707070]">
                    <th className="py-3 px-2 font-semibold">رقم البلاغ والعنوان</th>
                    <th className="py-3 px-2 font-semibold">المبنى / الغرفة</th>
                    <th className="py-3 px-2 font-semibold">التصنيف والأولوية</th>
                    <th className="py-3 px-2 font-semibold">التكلفة</th>
                    <th className="py-3 px-2 font-semibold">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((t) => {
                    const prop = propMap.get(t.property_id);
                    const room = t.room_id ? roomMap.get(t.room_id) : undefined;
                    return (
                      <tr key={t.id} className="border-b border-[#f0f0f0]">
                        <td className="py-3 px-2">
                          <div className="font-bold text-[#141414]">{t.title_ar}</div>
                          <div className="text-[11px] text-[#707070]">{t.ticket_no} · المبلّغ: {t.reported_by_name}</div>
                        </td>
                        <td className="py-3 px-2">{prop?.name_ar || '-'} {room ? `— غرفة ${room.room_number}` : ''}</td>
                        <td className="py-3 px-2">{t.category} · <strong className="text-[#141414]">{t.priority}</strong></td>
                        <td className="py-3 px-2 font-bold">{formatSaudiRiyal(t.actual_cost_sar || t.estimated_cost_sar)}</td>
                        <td className="py-3 px-2">
                          <select
                            className="h-8 px-3 rounded-full bg-[#f3f3f3] text-xs font-semibold text-[#141414]"
                            value={t.status}
                            onChange={(e) =>
                              void ticketMut.updateItem.mutateAsync({
                                id: t.id,
                                data: {
                                  status: e.target.value as HousingMaintenanceStatus,
                                  resolved_at: e.target.value === 'مغلق' ? new Date().toISOString() : undefined,
                                },
                              })
                            }
                          >
                            <option value="جديد">جديد</option>
                            <option value="قيد المعالجة">قيد المعالجة</option>
                            <option value="بانتظار قطع غيار">بانتظار قطع غيار</option>
                            <option value="مغلق">مغلق</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* UTILITIES & SAFETY LOGS TAB */}
      {activeTab === 'logs' && (
        <section className="rounded-[24px] bg-[#ffffff] border border-[#f0f0f0] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#141414] m-0">فواتير الخدمات والسلامة السكنية والزوار ({logs.length})</h2>
            <button
              type="button"
              onClick={() => setShowLogModal(true)}
              disabled={properties.length === 0}
              className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>تسجيل فاتورة / فحص / تصريح</span>
            </button>
          </div>
          {logs.length === 0 ? (
            <div className="p-10 rounded-[16px] bg-[#f3f3f3] text-center text-xs text-[#707070]">
              لا توجد فواتير خدمات أو جولات سلامة مسجلة بعد.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#e0e0e0] text-[#707070]">
                    <th className="py-3 px-2 font-semibold">النوع والمرجع</th>
                    <th className="py-3 px-2 font-semibold">المبنى</th>
                    <th className="py-3 px-2 font-semibold">الفترة / التاريخ</th>
                    <th className="py-3 px-2 font-semibold">المبلغ</th>
                    <th className="py-3 px-2 font-semibold">النتيجة / الحالة</th>
                    <th className="py-3 px-2 font-semibold">ملاحظات</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id} className="border-b border-[#f0f0f0]">
                      <td className="py-3 px-2">
                        <div className="font-bold text-[#141414]">
                          {l.record_type === 'UTILITY_BILL'
                            ? 'فاتورة خدمات'
                            : l.record_type === 'SAFETY_INSPECTION'
                              ? 'فحص سلامة'
                              : l.record_type === 'VISITOR_PERMIT'
                                ? 'تصريح زائر'
                                : 'مخالفة سكنية'}
                        </div>
                        <div className="text-[11px] text-[#707070]">{l.reference_no || l.id}</div>
                      </td>
                      <td className="py-3 px-2">{propMap.get(l.property_id)?.name_ar || '-'}</td>
                      <td className="py-3 px-2">{l.billing_month || l.due_date || '-'}</td>
                      <td className="py-3 px-2 font-bold">{formatSaudiRiyal(l.amount_sar)}</td>
                      <td className="py-3 px-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] font-semibold">{l.result_status}</span>
                      </td>
                      <td className="py-3 px-2 text-[#707070]">{l.notes || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modals */}
      {showPropModal && (
        <HousingPropertyModal
          companyId={effectiveCompany}
          initial={editingProperty}
          onClose={() => {
            setShowPropModal(false);
            setEditingProperty(null);
          }}
          onSave={handleSaveProperty}
        />
      )}

      {showRoomModal && (
        <HousingRoomModal
          companyId={effectiveCompany}
          properties={properties}
          onClose={() => setShowRoomModal(false)}
          onSave={async (payload) => {
            await roomMut.createItem.mutateAsync({ id: `HSE-RM-${Date.now()}`, ...payload });
            notifyAction('سكن الموظفين', `تمت إضافة الغرفة ${payload.room_number} بنجاح.`);
          }}
        />
      )}

      {showCheckInModal && (
        <StaffCheckInModal
          employees={employees}
          properties={properties}
          rooms={rooms}
          onClose={() => setShowCheckInModal(false)}
          onAssign={async (p) => {
            const res = await assignEmployeeToHousingRoom({
              companyId: p.property.company_id || effectiveCompany,
              ...p,
            });
            if (res.ok) {
              notifyAction('تسكين موظف', `تم تسكين ${p.employee.name} في غرفة ${p.room.room_number} وإصدار العهدة.`);
            }
            return res;
          }}
        />
      )}

      {transferTarget && (
        <TransferRoomModal
          assignment={transferTarget}
          properties={properties}
          rooms={rooms}
          onClose={() => setTransferTarget(null)}
          onTransfer={async (targetProperty, targetRoom) => {
            const emp =
              employees.find((e) => e.id === transferTarget.employee_id) ||
              ({
                id: transferTarget.employee_id,
                employee_code: transferTarget.employee_code,
                name: transferTarget.employee_name,
                email: transferTarget.employee_email,
                housing_allowance: transferTarget.original_housing_allowance_sar,
              } as HousingEmployeeInput);
            const res = await transferEmployeeHousingRoom({
              companyId: transferTarget.company_id || effectiveCompany,
              currentAssignment: transferTarget,
              targetProperty,
              targetRoom,
              employee: emp,
            });
            if (res.ok) {
              notifyAction('نقل سكن موظف', `تم نقل ${transferTarget.employee_name} إلى غرفة ${targetRoom.room_number}.`);
            }
            return res;
          }}
        />
      )}

      {showTicketModal && (
        <MaintenanceTicketModal
          companyId={effectiveCompany}
          properties={properties}
          rooms={rooms}
          reporterName={actorName}
          onClose={() => setShowTicketModal(false)}
          onSave={async (payload) => {
            await ticketMut.createItem.mutateAsync(payload);
            notifyAction('بلاغ صيانة سكنية', `تم تسجيل التذكرة ${payload.ticket_no}.`);
          }}
        />
      )}

      {showLogModal && (
        <HousingLogModal
          companyId={effectiveCompany}
          properties={properties}
          defaultInspector={actorName}
          onClose={() => setShowLogModal(false)}
          onSave={async (payload) => {
            await logMut.createItem.mutateAsync(payload);
            notifyAction('سجلات السكن', `تم حفظ السجل (${payload.reference_no}) بنجاح.`);
          }}
        />
      )}
    </div>
  );
};

export default EmployeeHousingPage;

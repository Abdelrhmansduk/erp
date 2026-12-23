import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Edit,
  ExternalLink,
  PlaneLanding,
  Plus,
  Search,
  Trash2,
  Truck,
  UploadCloud,
  X,
} from 'lucide-react';
import { ExportDropdown } from '../common/ExportDropdown';
import { useAppStore } from '../../stores/appStore';
import {
  type ArrivalFlightMatrixRow,
  type DualAlertPayload,
  computeArrivalMatrixTotals,
  fleetAndMovementService,
  formatArrivalDateWithDay,
  getOfficialDriversDirectory,
  resolveWeekdayShortEn,
} from '../../services/fleetAndMovementService';

export const ArrivalScheduleMatrixPanel: React.FC = () => {
  const { addNotification } = useAppStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const driversDirectory = useMemo(() => getOfficialDriversDirectory(), []);

  const [rows, setRows] = useState<ArrivalFlightMatrixRow[]>([]);
  const [loading, setLoading] = useState(false);

  // Column Filters matching Excel autofilters
  const [searchQuery, setSearchQuery] = useState('');
  const [airportFilter, setAirportFilter] = useState<string>('ALL');
  const [nationalityFilter, setNationalityFilter] = useState<string>('ALL');
  const [delegateFilter, setDelegateFilter] = useState<string>('ALL');
  const [officeColumnFilter, setOfficeColumnFilter] = useState<
    'ALL' | 'SAFIR' | 'TOPAZ' | 'YAQOOT' | 'ROWAD'
  >('ALL');

  // Add/Edit Modal
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [sendAlertOnSave, setSendAlertOnSave] = useState(true);

  // Dual Alert Preview Modal
  const [alertModal, setAlertModal] = useState<{
    row: ArrivalFlightMatrixRow;
    payload: DualAlertPayload;
  } | null>(null);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [form, setForm] = useState({
    arrival_date: todayIso,
    arrival_time: '07:55',
    airport: 'الرياض',
    flight_number: 'XY 348',
    nationality: 'اثيوبيا',
    safir_count: 0,
    topaz_count: 0,
    yaqoot_count: 0,
    rowad_count: 0,
    delegate_name: 'محمود سليمان',
    delegate_email: 'm.soliman.driver@kas.sa',
    delegate_phone: '0540010066',
    notes: '',
  });

  const loadMatrix = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fleetAndMovementService.listArrivalMatrix();
      setRows(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatrix();
  }, [loadMatrix]);

  const distinctAirports = useMemo(
    () => Array.from(new Set(rows.map((r) => r.airport).filter(Boolean))),
    [rows]
  );
  const distinctNationalities = useMemo(
    () => Array.from(new Set(rows.map((r) => r.nationality).filter(Boolean))),
    [rows]
  );
  const distinctDelegates = useMemo(
    () => Array.from(new Set(rows.map((r) => r.delegate_name).filter(Boolean))),
    [rows]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (airportFilter !== 'ALL' && r.airport !== airportFilter) return false;
      if (nationalityFilter !== 'ALL' && r.nationality !== nationalityFilter) return false;
      if (delegateFilter === 'UNASSIGNED' && String(r.delegate_name || '').trim() !== '') {
        return false;
      }
      if (
        delegateFilter !== 'ALL' &&
        delegateFilter !== 'UNASSIGNED' &&
        r.delegate_name !== delegateFilter
      ) {
        return false;
      }
      if (officeColumnFilter === 'SAFIR' && !(r.safir_count > 0)) return false;
      if (officeColumnFilter === 'TOPAZ' && !(r.topaz_count > 0)) return false;
      if (officeColumnFilter === 'YAQOOT' && !(r.yaqoot_count > 0)) return false;
      if (officeColumnFilter === 'ROWAD' && !(r.rowad_count > 0)) return false;

      if (!q) return true;
      return (
        r.flight_number.toLowerCase().includes(q) ||
        r.airport.toLowerCase().includes(q) ||
        r.nationality.toLowerCase().includes(q) ||
        r.delegate_name.toLowerCase().includes(q) ||
        r.arrival_date.toLowerCase().includes(q)
      );
    });
  }, [rows, searchQuery, airportFilter, nationalityFilter, delegateFilter, officeColumnFilter]);

  const totals = useMemo(() => computeArrivalMatrixTotals(filteredRows), [filteredRows]);

  const handleOpenNew = () => {
    setEditingId(null);
    setForm({
      arrival_date: todayIso,
      arrival_time: '07:55',
      airport: 'الرياض',
      flight_number: '',
      nationality: 'اثيوبيا',
      safir_count: 0,
      topaz_count: 0,
      yaqoot_count: 0,
      rowad_count: 0,
      delegate_name: 'محمود سليمان',
      delegate_email: 'm.soliman.driver@kas.sa',
      delegate_phone: '0540010066',
      notes: '',
    });
    setSendAlertOnSave(true);
    setShowModal(true);
  };

  const handleEdit = (r: ArrivalFlightMatrixRow) => {
    setEditingId(r.id);
    setForm({
      arrival_date: r.arrival_date,
      arrival_time: r.arrival_time,
      airport: r.airport,
      flight_number: r.flight_number,
      nationality: r.nationality,
      safir_count: r.safir_count,
      topaz_count: r.topaz_count,
      yaqoot_count: r.yaqoot_count,
      rowad_count: r.rowad_count,
      delegate_name: r.delegate_name,
      delegate_email: r.delegate_email,
      delegate_phone: r.delegate_phone,
      notes: r.notes,
    });
    setSendAlertOnSave(false);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.arrival_date || !form.flight_number.trim()) {
      addNotification({
        title: 'بيانات الرحلة مطلوبة',
        message: 'يرجى إدخال التاريخ ورقم الرحلة.',
        type: 'warning',
      });
      return;
    }

    const existing = editingId ? rows.find((x) => x.id === editingId) : undefined;
    const saved = await fleetAndMovementService.saveArrivalMatrixRow({
      id: editingId || undefined,
      company_id: 'DAR',
      arrival_date: form.arrival_date,
      arrival_time: form.arrival_time.replace('/', ':'),
      airport: form.airport.trim(),
      flight_number: form.flight_number.trim().toUpperCase(),
      nationality: form.nationality.trim(),
      safir_count: Number(form.safir_count) || 0,
      topaz_count: Number(form.topaz_count) || 0,
      yaqoot_count: Number(form.yaqoot_count) || 0,
      rowad_count: Number(form.rowad_count) || 0,
      delegate_name: form.delegate_name.trim(),
      delegate_email: form.delegate_email,
      delegate_phone: form.delegate_phone,
      alert_sent: existing?.alert_sent || false,
      alert_sent_at: existing?.alert_sent_at || '',
      reception_status: existing?.reception_status || 'مجدولة',
      notes: form.notes.trim(),
    });

    setRows(saved);
    setShowModal(false);

    const target =
      (editingId && saved.find((r) => r.id === editingId)) ||
      saved.find(
        (r) =>
          r.arrival_date === form.arrival_date &&
          r.flight_number.toUpperCase() === form.flight_number.trim().toUpperCase()
      );

    if (sendAlertOnSave && target) {
      const { updatedRows, dualPayload } =
        await fleetAndMovementService.dispatchDualAlertsForArrivalFlight(target);
      setRows(updatedRows);
      setAlertModal({ row: target, payload: dualPayload });
      addNotification({
        title: 'تم حفظ الرحلة وإبلاغ المندوب وسكن الإيواء',
        message: `أُرسل إشعار وصول الرحلة (${target.flight_number}) لعدد (${target.total_count}) عاملات.`,
        type: 'success',
      });
    } else {
      addNotification({
        title: 'تم حفظ جدول الوصول',
        message: `تم تحديث رحلة (${form.flight_number}) في جدول مواعيد الوصول.`,
        type: 'success',
      });
    }
  };

  const handleDispatchAlert = async (row: ArrivalFlightMatrixRow) => {
    const { updatedRows, dualPayload } =
      await fleetAndMovementService.dispatchDualAlertsForArrivalFlight(row);
    setRows(updatedRows);
    setAlertModal({ row, payload: dualPayload });
    addNotification({
      title: 'تم إرسال الرسالة للمندوب وسكن الإيواء',
      message: `تم إشعار المندوب (${row.delegate_name || 'المناوب'}) وسكن الإيواء بموعد وصول رحلة (${row.flight_number}).`,
      type: 'success',
    });
  };

  const handleAdvanceReceptionStatus = async (row: ArrivalFlightMatrixRow) => {
    const nextStatus =
      row.reception_status === 'مجدولة' || row.reception_status === 'تم إبلاغ المندوب والسكن'
        ? 'تم الاستلام من المطار'
        : 'وصلن لسكن الإيواء';
    const updated = await fleetAndMovementService.saveArrivalMatrixRow({
      ...row,
      reception_status: nextStatus,
    });
    setRows(updated);
    addNotification({
      title: 'تم تحديث حالة الاستقبال',
      message: `رحلة ${row.flight_number}: ${nextStatus}.`,
      type: 'success',
    });
  };

  const handleDelete = async (id: string) => {
    const updated = await fleetAndMovementService.deleteArrivalMatrixRow(id);
    setRows(updated);
    addNotification({
      title: 'حذف رحلة وصول',
      message: 'تم حذف الرحلة من جدول مواعيد الوصول.',
      type: 'info',
    });
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });

      let imported = 0;
      let latestList = rows;

      for (const r of rawRows) {
        const rawDate = String(r['التاريخ'] || r['date'] || '').trim();
        const flight = String(r['رقم الرحله'] || r['رقم الرحلة'] || r['flight'] || '').trim();
        if (!rawDate && !flight) continue;

        const isoDate = rawDate.slice(0, 10);
        const dayLabel = rawDate.length > 10 ? rawDate.slice(10).trim() : resolveWeekdayShortEn(isoDate);

        latestList = await fleetAndMovementService.saveArrivalMatrixRow({
          company_id: 'DAR',
          arrival_date: isoDate || todayIso,
          day_label: dayLabel,
          arrival_time: String(r['الساعه'] || r['الساعة'] || '08:00').replace('/', ':').trim(),
          airport: String(r['المطار'] || 'الرياض').trim(),
          flight_number: flight || 'FLIGHT',
          nationality: String(r['الجنسيه'] || r['الجنسية'] || 'اثيوبيا').trim(),
          safir_count: Number(r['السفير'] || 0) || 0,
          topaz_count: Number(r['توباز'] || 0) || 0,
          yaqoot_count: Number(r['ياقوت'] || 0) || 0,
          rowad_count: Number(r['الرواد'] || r['دار الرواد'] || 0) || 0,
          delegate_name: String(r['المندوب'] || '').trim(),
          delegate_email: '',
          delegate_phone: '',
          alert_sent: false,
          alert_sent_at: '',
          reception_status: 'مجدولة',
          notes: 'مستوردة من شيت جدول مواعيد الوصول',
        });
        imported += 1;
      }

      setRows(latestList);
      addNotification({
        title: 'تم استيراد جدول مواعيد الوصول',
        message: `تم استيراد (${imported}) رحلة وصول وتحديث مجاميع المكاتب الأربعة.`,
        type: 'success',
      });
    } catch {
      addNotification({
        title: 'تعذر قراءة ملف Excel',
        message: 'تأكد من صحة تنسيق ملف Excel.',
        type: 'error',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Live Office Summary Cards (السفير: 54 | توباز: 26 | ياقوت: 28 | الرواد: 2 | الإجمالي: 110) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => setOfficeColumnFilter('ALL')}
          className={`rounded-[20px] p-4 border text-right transition-colors ${
            officeColumnFilter === 'ALL'
              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
              : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
          }`}
        >
          <div className="text-[11px] opacity-75 font-semibold">الإجمالي الكلي للوصول</div>
          <div className="text-2xl font-bold mt-1">{totals.grandTotal}</div>
          <div className="text-[10px] opacity-75 mt-0.5">{totals.flightsCount} رحلة مجدولة</div>
        </button>

        <button
          type="button"
          onClick={() => setOfficeColumnFilter(officeColumnFilter === 'SAFIR' ? 'ALL' : 'SAFIR')}
          className={`rounded-[20px] p-4 border text-right transition-colors ${
            officeColumnFilter === 'SAFIR'
              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
              : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
          }`}
        >
          <div className="text-[11px] opacity-75 font-semibold">مكتب السفير</div>
          <div className="text-2xl font-bold mt-1">{totals.safirTotal}</div>
          <div className="text-[10px] opacity-75 mt-0.5">عاملة قادمة</div>
        </button>

        <button
          type="button"
          onClick={() => setOfficeColumnFilter(officeColumnFilter === 'TOPAZ' ? 'ALL' : 'TOPAZ')}
          className={`rounded-[20px] p-4 border text-right transition-colors ${
            officeColumnFilter === 'TOPAZ'
              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
              : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
          }`}
        >
          <div className="text-[11px] opacity-75 font-semibold">شركة توباز</div>
          <div className="text-2xl font-bold mt-1">{totals.topazTotal}</div>
          <div className="text-[10px] opacity-75 mt-0.5">عاملة قادمة</div>
        </button>

        <button
          type="button"
          onClick={() => setOfficeColumnFilter(officeColumnFilter === 'YAQOOT' ? 'ALL' : 'YAQOOT')}
          className={`rounded-[20px] p-4 border text-right transition-colors ${
            officeColumnFilter === 'YAQOOT'
              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
              : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
          }`}
        >
          <div className="text-[11px] opacity-75 font-semibold">شركة ياقوت</div>
          <div className="text-2xl font-bold mt-1">{totals.yaqootTotal}</div>
          <div className="text-[10px] opacity-75 mt-0.5">عاملة قادمة</div>
        </button>

        <button
          type="button"
          onClick={() => setOfficeColumnFilter(officeColumnFilter === 'ROWAD' ? 'ALL' : 'ROWAD')}
          className={`rounded-[20px] p-4 border text-right transition-colors ${
            officeColumnFilter === 'ROWAD'
              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
              : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
          }`}
        >
          <div className="text-[11px] opacity-75 font-semibold">دار الرواد</div>
          <div className="text-2xl font-bold mt-1">{totals.rowadTotal}</div>
          <div className="text-[10px] opacity-75 mt-0.5">عاملة قادمة</div>
        </button>

        <button
          type="button"
          onClick={() =>
            setDelegateFilter(delegateFilter === 'UNASSIGNED' ? 'ALL' : 'UNASSIGNED')
          }
          className={`rounded-[20px] p-4 border text-right transition-colors ${
            delegateFilter === 'UNASSIGNED'
              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
              : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
          }`}
        >
          <div className="text-[11px] opacity-75 font-semibold">رحلات بدون مندوب</div>
          <div className="text-2xl font-bold mt-1">{totals.unassignedDelegateCount}</div>
          <div className="text-[10px] opacity-75 mt-0.5">تحتاج تعيين مندوب</div>
        </button>
      </div>

      {/* Main Matrix Card */}
      <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برقم الرحلة، التاريخ، المندوب..."
                className="w-full bg-[#f0f0f0] text-[#141414] rounded-[16px] pr-10 pl-4 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>

            <select
              value={airportFilter}
              onChange={(e) => setAirportFilter(e.target.value)}
              className="bg-[#f0f0f0] text-[#141414] rounded-[16px] px-3 py-2 text-xs font-semibold"
            >
              <option value="ALL">المطار: الكل</option>
              {distinctAirports.map((ap) => (
                <option key={ap} value={ap}>
                  مطار {ap}
                </option>
              ))}
            </select>

            <select
              value={nationalityFilter}
              onChange={(e) => setNationalityFilter(e.target.value)}
              className="bg-[#f0f0f0] text-[#141414] rounded-[16px] px-3 py-2 text-xs font-semibold"
            >
              <option value="ALL">الجنسية: الكل</option>
              {distinctNationalities.map((nat) => (
                <option key={nat} value={nat}>
                  {nat}
                </option>
              ))}
            </select>

            <select
              value={delegateFilter}
              onChange={(e) => setDelegateFilter(e.target.value)}
              className="bg-[#f0f0f0] text-[#141414] rounded-[16px] px-3 py-2 text-xs font-semibold"
            >
              <option value="ALL">المندوب: الكل</option>
              <option value="UNASSIGNED">بدون مندوب معين</option>
              {distinctDelegates.map((del) => (
                <option key={del} value={del}>
                  {del}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleImportExcel}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-semibold text-[#141414] hover:bg-[#e0e0e0] flex items-center gap-1.5"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>استيراد شيت الوصول (Excel)</span>
            </button>

            <button
              type="button"
              onClick={handleOpenNew}
              className="px-5 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة رحلة وصول</span>
            </button>

            <ExportDropdown
              sectionKey="arrival_flights_matrix"
              data={filteredRows}
              customTitle="جدول مواعيد الوصول الموحد (السفير - توباز - ياقوت - الرواد)"
            />
          </div>
        </div>

        {/* Exact Replica Matrix Table */}
        <div className="overflow-x-auto border border-[#e0e0e0] rounded-[18px]">
          <table className="w-full text-center border-collapse">
            <thead>
              {/* Top Totals Row right above Office Headers (Exact Match to Excel Sheet) */}
              <tr className="bg-[#141414] text-[#ffffff] text-xs font-bold border-b border-[#262626]">
                <th colSpan={5} className="py-2.5 px-3 text-right">
                  <div className="flex items-center gap-2">
                    <PlaneLanding className="w-4 h-4" />
                    <span>جدول مواعيد الوصول — مجاميع المكاتب المعتمدة</span>
                  </div>
                </th>
                <th className="py-2.5 px-3 border-r border-[#262626] text-sm">{totals.safirTotal}</th>
                <th className="py-2.5 px-3 border-r border-[#262626] text-sm">{totals.topazTotal}</th>
                <th className="py-2.5 px-3 border-r border-[#262626] text-sm">{totals.yaqootTotal}</th>
                <th className="py-2.5 px-3 border-r border-[#262626] text-sm">{totals.rowadTotal}</th>
                <th className="py-2.5 px-3 border-r border-[#262626] text-base underline">
                  {totals.grandTotal}
                </th>
                <th colSpan={2} className="py-2.5 px-3 border-r border-[#262626] text-[11px] font-normal text-[#adadad]">
                  إشعار فوري للمندوب وسكن الإيواء
                </th>
              </tr>

              {/* Column Headers Row */}
              <tr className="bg-[#f3f3f3] text-[#141414] text-xs font-bold border-b border-[#e0e0e0]">
                <th className="py-3 px-3 text-right">التاريخ</th>
                <th className="py-3 px-2.5 border-r border-[#e0e0e0]">الساعة</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0]">المطار</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0]">رقم الرحلة</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0]">الجنسية</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0]">السفير</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0]">توباز</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0]">ياقوت</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0]">الرواد</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0] bg-[#e0e0e0]/60">الإجمالي</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0]">المندوب</th>
                <th className="py-3 px-3 border-r border-[#e0e0e0]">الإشعار والتنفيذ</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#e0e0e0] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={12} className="py-10 text-center text-[#707070]">
                    جاري تحميل جدول مواعيد الوصول...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-10 text-center text-[#707070]">
                    لا توجد رحلات وصول مطابقة للفلتر الحالي.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const rowTotal =
                    (Number(row.safir_count) || 0) +
                    (Number(row.topaz_count) || 0) +
                    (Number(row.yaqoot_count) || 0) +
                    (Number(row.rowad_count) || 0);
                  const noDelegate = !String(row.delegate_name || '').trim();

                  return (
                    <tr key={row.id} className="hover:bg-[#f3f3f3]/70 transition-colors">
                      <td className="py-2.5 px-3 text-right font-semibold text-[#141414] whitespace-nowrap" dir="ltr">
                        {formatArrivalDateWithDay(row.arrival_date, row.day_label)}
                      </td>
                      <td className="py-2.5 px-2.5 border-r border-[#f0f0f0] font-semibold text-[#141414]" dir="ltr">
                        {row.arrival_time}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#f0f0f0] font-semibold text-[#141414]">
                        {row.airport}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#f0f0f0] font-bold text-[#141414]" dir="ltr">
                        {row.flight_number}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#f0f0f0] text-[#262626]">
                        {row.nationality}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#f0f0f0] font-bold text-[#141414]">
                        {row.safir_count > 0 ? row.safir_count : ''}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#f0f0f0] font-bold text-[#141414]">
                        {row.topaz_count > 0 ? row.topaz_count : ''}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#f0f0f0] font-bold text-[#141414]">
                        {row.yaqoot_count > 0 ? row.yaqoot_count : ''}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#f0f0f0] font-bold text-[#141414]">
                        {row.rowad_count > 0 ? row.rowad_count : ''}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#e0e0e0] bg-[#f3f3f3] font-bold text-sm text-[#141414]">
                        {rowTotal}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#f0f0f0]">
                        {noDelegate ? (
                          <button
                            type="button"
                            onClick={() => handleEdit(row)}
                            className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#141414] text-[11px] font-bold text-[#141414]"
                          >
                            + تعيين مندوب
                          </button>
                        ) : (
                          <span className="font-bold text-[#141414]">{row.delegate_name}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#f0f0f0]">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleDispatchAlert(row)}
                            className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-semibold hover:bg-[#262626] inline-flex items-center gap-1"
                            title="إرسال رسالة للمندوب وسكن الإيواء"
                          >
                            <Bell className="w-3 h-3" />
                            <span>{row.alert_sent ? 'أُرسل التنبيه' : 'إبلاغ المندوب والسكن'}</span>
                          </button>

                          {row.reception_status !== 'وصلن لسكن الإيواء' ? (
                            <button
                              type="button"
                              onClick={() => handleAdvanceReceptionStatus(row)}
                              className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-semibold text-[#141414] hover:bg-[#e0e0e0]"
                            >
                              {row.reception_status === 'تم الاستلام من المطار'
                                ? 'تسكين بالإيواء'
                                : 'تأكيد استلام المطار'}
                            </button>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[10px] font-bold text-[#141414]">
                              تم التسكين
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => handleEdit(row)}
                            className="p-1 rounded-full border border-[#e0e0e0] text-[#262626] hover:bg-[#f3f3f3]"
                            title="تعديل"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(row.id)}
                            className="p-1 rounded-full border border-[#e0e0e0] text-[#707070] hover:bg-[#f3f3f3]"
                            title="حذف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* ADD / EDIT ARRIVAL FLIGHT MODAL */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-[#141414]/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] max-w-xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4">
              <div>
                <h3 className="text-base font-bold text-[#141414]">
                  {editingId ? 'تعديل رحلة في جدول مواعيد الوصول' : 'إضافة رحلة جديدة لجدول مواعيد الوصول'}
                </h3>
                <p className="text-xs text-[#707070] mt-0.5">
                  توزيع أعداد العاملات على المكاتب الأربعة (السفير • توباز • ياقوت • الرواد) وتعيين المندوب
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-2 rounded-full bg-[#f3f3f3] text-[#141414]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">التاريخ *</label>
                  <input
                    type="date"
                    required
                    value={form.arrival_date}
                    onChange={(e) => setForm((p) => ({ ...p, arrival_date: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">الساعة *</label>
                  <input
                    type="time"
                    required
                    value={form.arrival_time}
                    onChange={(e) => setForm((p) => ({ ...p, arrival_time: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">المطار *</label>
                  <select
                    value={form.airport}
                    onChange={(e) => setForm((p) => ({ ...p, airport: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                  >
                    <option value="الرياض">الرياض</option>
                    <option value="جدة">جدة</option>
                    <option value="الدمام">الدمام</option>
                    <option value="المدينة المنورة">المدينة المنورة</option>
                    <option value="أبها">أبها</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    رقم الرحلة *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.flight_number}
                    onChange={(e) => setForm((p) => ({ ...p, flight_number: e.target.value }))}
                    placeholder="XY 686 / SV 861"
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">الجنسية</label>
                  <input
                    type="text"
                    value={form.nationality}
                    onChange={(e) => setForm((p) => ({ ...p, nationality: e.target.value }))}
                    placeholder="اثيوبيا / الفلبين / الهند"
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    المندوب / السائق
                  </label>
                  <select
                    value={form.delegate_name}
                    onChange={(e) => {
                      const val = e.target.value;
                      const matched = driversDirectory.find(
                        (d) =>
                          d.nameAr.includes(val) ||
                          (val === 'Mansour' && d.email === 'm.rahman.driver@kas.sa') ||
                          (val === 'محمود سليمان' && d.email === 'm.soliman.driver@kas.sa')
                      );
                      setForm((p) => ({
                        ...p,
                        delegate_name: val,
                        delegate_email: matched?.email || '',
                        delegate_phone: matched?.defaultPhone || p.delegate_phone,
                      }));
                    }}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                  >
                    <option value="">-- غير معين بعد --</option>
                    <option value="محمود سليمان">محمود سليمان</option>
                    <option value="Mansour">Mansour (منصور رحمن)</option>
                    <option value="عبدالرحمن السائق">عبدالرحمن السائق</option>
                    <option value="جوريل كونديس انكاجاس">جوريل كونديس انكاجاس</option>
                  </select>
                </div>
              </div>

              {/* 4 Office Counters */}
              <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[18px] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#141414]">
                    توزيع عدد العاملات حسب مكتب الاستقدام
                  </span>
                  <span className="text-xs font-bold text-[#141414]">
                    الإجمالي التلقائي:{' '}
                    {(Number(form.safir_count) || 0) +
                      (Number(form.topaz_count) || 0) +
                      (Number(form.yaqoot_count) || 0) +
                      (Number(form.rowad_count) || 0)}{' '}
                    عاملات
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">السفير</label>
                    <input
                      type="number"
                      min={0}
                      value={form.safir_count}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, safir_count: Number(e.target.value) }))
                      }
                      className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-[12px] px-3 py-2 text-center font-bold text-sm text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">توباز</label>
                    <input
                      type="number"
                      min={0}
                      value={form.topaz_count}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, topaz_count: Number(e.target.value) }))
                      }
                      className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-[12px] px-3 py-2 text-center font-bold text-sm text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">ياقوت</label>
                    <input
                      type="number"
                      min={0}
                      value={form.yaqoot_count}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, yaqoot_count: Number(e.target.value) }))
                      }
                      className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-[12px] px-3 py-2 text-center font-bold text-sm text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#141414] mb-1">الرواد</label>
                    <input
                      type="number"
                      min={0}
                      value={form.rowad_count}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, rowad_count: Number(e.target.value) }))
                      }
                      className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-[12px] px-3 py-2 text-center font-bold text-sm text-[#141414]"
                    />
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2.5 bg-[#f3f3f3] p-3 rounded-[16px] border border-[#e0e0e0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendAlertOnSave}
                  onChange={(e) => setSendAlertOnSave(e.target.checked)}
                  className="w-4 h-4 accent-[#141414]"
                />
                <span className="text-xs font-semibold text-[#141414]">
                  إرسال رسالة فورية للمندوب وسكن الإيواء بتفاصيل الرحلة وأعداد كل مكتب عند الحفظ
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-5 py-2.5 rounded-full border border-[#e0e0e0] text-xs font-semibold text-[#262626]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>حفظ الرحلة في جدول الوصول</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DUAL ALERT PREVIEW MODAL */}
      {alertModal && (
        <div className="fixed inset-0 z-50 bg-[#141414]/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] max-w-3xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#141414] text-[#ffffff] flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#141414]">
                    إشعار وصول رحلة ({alertModal.row.flight_number}) — سكن الإيواء + المندوب
                  </h3>
                  <p className="text-xs text-[#707070]">
                    إجمالي العاملات: {alertModal.row.total_count} • المطار: {alertModal.row.airport}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAlertModal(null)}
                className="p-2 rounded-full bg-[#f3f3f3] text-[#141414]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[20px] p-4 space-y-3">
                <div className="text-xs font-bold text-[#141414]">1. رسالة سكن الإيواء</div>
                <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed bg-[#ffffff] p-3 rounded-[14px] border border-[#e0e0e0] text-[#141414]">
                  {alertModal.payload.shelterMessageAr}
                </pre>
                <div className="flex items-center gap-2">
                  <a
                    href={alertModal.payload.shelterWhatsAppUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold text-center inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>واتساب سكن الإيواء</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(alertModal.payload.shelterMessageAr);
                    }}
                    className="p-2 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[20px] p-4 space-y-3">
                <div className="text-xs font-bold text-[#141414]">
                  2. رسالة المندوب ({alertModal.row.delegate_name || 'المناوب'})
                </div>
                <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed bg-[#ffffff] p-3 rounded-[14px] border border-[#e0e0e0] text-[#141414]">
                  {alertModal.payload.driverMessageAr}
                </pre>
                <div className="flex items-center gap-2">
                  <a
                    href={alertModal.payload.driverWhatsAppUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold text-center inline-flex items-center justify-center gap-1.5"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    <span>واتساب المندوب</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(alertModal.payload.driverMessageAr);
                    }}
                    className="p-2 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

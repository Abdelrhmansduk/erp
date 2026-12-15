import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import type { HospLocation, HospStation } from '../../types/hospitality';
import {
  FileSpreadsheet,
  Layers,
  Printer,
  RefreshCw,
  RotateCcw,
  Star,
} from '../../hospitality/shared/HospIcons';
import {
  formatDurationBetweenAr,
  formatHospitalityTimestamp,
} from '../../hospitality/shared/hospitalityDateTime';
import { hospErrorMessage } from '../../hospitality/shared/hospitalityLogic';
import {
  listLocations,
  listStations,
  loadHospitalityAnalytics,
  seedDefaultIngredients,
  type HospAnalyticsFilters,
  type HospAnalyticsSummary,
} from '../../services/hospitalityService';
import {
  Button,
  Card,
  DetailedTimestamp,
  EmptyRow,
  Field,
  FilterChip,
  Notice,
  Pill,
  SelectInput,
  TextInput,
  type Feedback,
} from './HospUi';

type DatePresetKey = 'today' | 'week' | 'this_month' | 'last_month' | 'quarter' | 'year';

const STATUS_LABELS_AR: Record<string, string> = {
  scheduled: 'مجدول',
  new: 'جديد',
  preparing: 'قيد التحضير',
  ready: 'جاهز للتوصيل',
  out_for_delivery: 'في الطريق',
  delivered: 'تم التوصيل',
  cancel_requested: 'طلب إلغاء',
  cancelled: 'ملغى',
};

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function computePresetRange(preset: DatePresetKey): { from: string; to: string } {
  const now = new Date();
  const today = isoDate(now);
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'week') {
    const start = new Date(now.getTime() - 6 * 86_400_000);
    return { from: isoDate(start), to: today };
  }
  if (preset === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: isoDate(start), to: today };
  }
  if (preset === 'last_month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: isoDate(start), to: isoDate(end) };
  }
  if (preset === 'quarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const start = new Date(now.getFullYear(), qStartMonth, 1);
    return { from: isoDate(start), to: today };
  }
  const yearStart = new Date(now.getFullYear(), 0, 1);
  return { from: isoDate(yearStart), to: today };
}

export function HospitalityReportsPanel({
  companyId,
  companyLabel,
  canManage = false,
}: {
  companyId: string;
  companyLabel: string;
  canManage?: boolean;
}) {
  const [fromDate, setFromDate] = useState(() => computePresetRange('this_month').from);
  const [toDate, setToDate] = useState(() => computePresetRange('this_month').to);
  const [activePreset, setActivePreset] = useState<DatePresetKey | 'custom'>('this_month');

  // Multi-dimensional filters
  const [locations, setLocations] = useState<HospLocation[]>([]);
  const [stations, setStations] = useState<HospStation[]>([]);
  const [filterLocationId, setFilterLocationId] = useState('');
  const [filterCostCenter, setFilterCostCenter] = useState('');
  const [filterStationId, setFilterStationId] = useState('');
  const [filterStatus, setFilterStatus] = useState<NonNullable<HospAnalyticsFilters['status']>>('all');

  const [report, setReport] = useState<HospAnalyticsSummary | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [loading, setLoading] = useState(false);

  const loadMeta = useCallback(async () => {
    try {
      const [locs, sts] = await Promise.all([listLocations(companyId), listStations(companyId)]);
      setLocations(locs);
      setStations(sts);
    } catch {
      // non-blocking
    }
  }, [companyId]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const load = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const data = await loadHospitalityAnalytics(companyId, fromDate, toDate, {
        locationId: filterLocationId || undefined,
        costCenterCode: filterCostCenter || undefined,
        stationId: filterStationId || undefined,
        status: filterStatus,
      });
      setReport(data);
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setLoading(false);
    }
  }, [companyId, fromDate, toDate, filterLocationId, filterCostCenter, filterStationId, filterStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyPreset = (preset: DatePresetKey) => {
    const r = computePresetRange(preset);
    setFromDate(r.from);
    setToDate(r.to);
    setActivePreset(preset);
  };

  const distinctCostCenters = useMemo(() => {
    const set = new Set<string>();
    for (const l of locations) {
      if (l.cost_center_code?.trim()) set.add(l.cost_center_code.trim());
    }
    return [...set].sort();
  }, [locations]);

  const hasDimensionFilters =
    Boolean(filterLocationId) || Boolean(filterCostCenter) || Boolean(filterStationId) || filterStatus !== 'all';

  const resetFilters = () => {
    setFilterLocationId('');
    setFilterCostCenter('');
    setFilterStationId('');
    setFilterStatus('all');
    applyPreset('this_month');
  };

  const handleAutoSeedRecipes = async () => {
    setFeedback(null);
    try {
      const res = await seedDefaultIngredients(companyId, false);
      setFeedback({
        tone: 'success',
        text: `تم ربط مقادير المواد الخام القياسية لعدد (${res.added_items}) صنف وتحديث التقرير فورا.`,
      });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  const exportExcel = () => {
    if (!report) return;
    const wb = XLSX.utils.book_new();
    const generatedStamp = formatHospitalityTimestamp(new Date().toISOString()).exportStamp;

    const summaryRows = [
      ['الشركة', companyLabel],
      ['رمز الشركة', companyId],
      ['من تاريخ', fromDate],
      ['إلى تاريخ', toDate],
      ['تاريخ ووقت إصدار التقرير التفصيلي', generatedStamp],
      ['إجمالي الطلبات الفعالة', report.totalOrders],
      ['الطلبات المسلمة', report.deliveredOrders],
      ['الطلبات الملغاة', report.cancelledOrders],
      ['إجمالي الأكواب والأصناف المقدمة', report.totalCupsAndItems],
      ['إجمالي التكلفة (⃁)', report.totalCost],
      ['متوسط وقت التحضير (دقيقة)', report.avgPrepMinutes],
      ['متوسط وقت التوصيل (دقيقة)', report.avgDeliveryMinutes],
      ['نسبة الاعتذار (%)', report.apologyRatePct],
      ['متوسط تقييم الضيوف (من 5)', report.avgRating],
      ['عدد التقييمات المسجلة', report.ratedOrdersCount],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'ملخص_الضيافة');

    const byLocRows = [
      ['المكتب / القاعة', 'مركز التكلفة', 'عدد الطلبات', 'إجمالي الأصناف', 'التكلفة (⃁)'],
      ...report.byLocation.map(r => [r.locationName, r.costCenterCode, r.ordersCount, r.itemsQty, r.totalCost]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(byLocRows), 'حسب_المكاتب_والمراكز');

    const topRows = [
      ['الصنف', 'الكمية المقدمة', 'التكلفة (⃁)', 'مرات الاعتذار'],
      ...report.topItems.map(r => [r.nameAr, r.qty, r.totalCost, r.apologies]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(topRows), 'الأصناف_الأكثر_طلبا');

    const matRows = [
      ['المادة الخام', 'الاستهلاك التقديري'],
      ...report.rawMaterials.map(r => [r.materialNameAr, r.totalQty]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(matRows), 'المواد_الخام');

    const apologyRows = [
      ['رقم الطلب', 'المكتب / القاعة', 'الصنف المعتذر عنه', 'الكمية', 'سبب الاعتذار', 'التاريخ والوقت التفصيلي'],
      ...report.apologyLog.map(a => [
        `#${a.dailyNumber}`,
        a.locationName,
        a.itemNameAr,
        a.qty,
        a.reason,
        formatHospitalityTimestamp(a.createdAt).exportStamp,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(apologyRows), 'سجل_الاعتذارات');

    const detailedOrderRows = [
      [
        'رقم الطلب',
        'تاريخ العمل',
        'المكتب / القاعة',
        'مركز التكلفة',
        'اسم الضيف',
        'الحالة',
        'الأصناف',
        'التكلفة (⃁)',
        'التقييم (من 5)',
        'تاريخ ووقت الإنشاء التفصيلي',
        'تاريخ ووقت الجاهزية',
        'تاريخ ووقت التسليم',
        'مدة الإنجاز الكلية',
      ],
      ...report.detailedOrders.map(o => [
        `#${o.dailyNumber}`,
        o.businessDate,
        o.locationName,
        o.costCenterCode,
        o.guestName ?? '-',
        STATUS_LABELS_AR[o.status] ?? o.status,
        o.itemsSummary,
        o.totalCost,
        o.rating ?? '-',
        formatHospitalityTimestamp(o.createdAt).exportStamp,
        o.readyAt ? formatHospitalityTimestamp(o.readyAt).exportStamp : '-',
        o.deliveredAt ? formatHospitalityTimestamp(o.deliveredAt).exportStamp : '-',
        formatDurationBetweenAr(o.createdAt, o.deliveredAt ?? o.cancelledAt),
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailedOrderRows), 'سجل_الطلبات_التفصيلي');

    XLSX.writeFile(wb, `hospitality-report-${companyId}-${fromDate}-to-${toDate}.xlsx`);
  };

  const printArabicOfficialPdf = () => {
    if (!report) return;
    const win = window.open('', '_blank', 'width=1024,height=860');
    if (!win) return;
    const issued = formatHospitalityTimestamp(new Date().toISOString());
    const locRowsHtml = report.byLocation
      .map(
        r =>
          `<tr><td>${r.locationName}</td><td>${r.costCenterCode}</td><td>${r.ordersCount}</td><td>${r.itemsQty}</td><td>${r.totalCost.toFixed(2)} &#x20C1;</td></tr>`
      )
      .join('');
    const orderRowsHtml = report.detailedOrders
      .slice(0, 60)
      .map(o => {
        const ts = formatHospitalityTimestamp(o.createdAt);
        return `<tr>
          <td>#${o.dailyNumber}</td>
          <td>${ts.gregorianFull}<br/><small>${ts.hijriDate} - ${ts.timeWithSeconds}</small></td>
          <td>${o.locationName} (${o.costCenterCode})</td>
          <td>${o.itemsSummary}</td>
          <td>${STATUS_LABELS_AR[o.status] ?? o.status}</td>
          <td>${o.totalCost.toFixed(2)} &#x20C1;</td>
        </tr>`;
      })
      .join('');

    win.document.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>تقرير إدارة الضيافة الرسمي - ${companyLabel}</title>
  <style>
    body { font-family: 'Readex Pro', 'Segoe UI', Tahoma, Arial, sans-serif; color: #141414; background: #fff; margin: 0; padding: 28px; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #141414; padding-bottom: 16px; margin-bottom: 20px; }
    h1 { font-size: 20px; margin: 0 0 6px; }
    h2 { font-size: 15px; margin: 22px 0 8px; }
    .meta { font-size: 12px; color: #555; line-height: 1.6; }
    .kpis { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #e0e0e0; border-radius: 14px; padding: 10px 12px; }
    .kpi .lbl { font-size: 11px; color: #707070; }
    .kpi .val { font-size: 17px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px; }
    th, td { border-bottom: 1px solid #e5e5e5; padding: 8px 6px; text-align: right; vertical-align: top; }
    th { background: #f3f3f3; font-weight: 700; }
    small { color: #707070; font-size: 10px; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>تقرير إدارة الضيافة وطلبات المكاتب - ${companyLabel} (${companyId})</h1>
      <div class="meta">الفترة التحليلية: من ${fromDate} إلى ${toDate}</div>
    </div>
    <div class="meta" style="text-align:left">
      <div>تاريخ الإصدار: ${issued.gregorianFull}</div>
      <div>الموافق: ${issued.hijriDate} - ${issued.timeWithSeconds}</div>
    </div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">إجمالي الطلبات</div><div class="val">${report.totalOrders} (${report.deliveredOrders} مسلم)</div></div>
    <div class="kpi"><div class="lbl">الأكواب والأصناف</div><div class="val">${report.totalCupsAndItems}</div></div>
    <div class="kpi"><div class="lbl">إجمالي التكلفة</div><div class="val">${report.totalCost.toFixed(2)} &#x20C1;</div></div>
    <div class="kpi"><div class="lbl">متوسط التحضير</div><div class="val">${report.avgPrepMinutes} د</div></div>
    <div class="kpi"><div class="lbl">متوسط التوصيل</div><div class="val">${report.avgDeliveryMinutes} د</div></div>
    <div class="kpi"><div class="lbl">تقييم الضيوف</div><div class="val">${report.ratedOrdersCount ? `${report.avgRating} / 5` : '-'}</div></div>
  </div>
  <h2>توزيع الاستهلاك والتكاليف حسب المكاتب ومراكز التكلفة</h2>
  <table>
    <thead><tr><th>المكان / القاعة</th><th>مركز التكلفة</th><th>عدد الطلبات</th><th>الأصناف</th><th>التكلفة</th></tr></thead>
    <tbody>${locRowsHtml || '<tr><td colspan="5">لا توجد سجلات خلال الفترة.</td></tr>'}</tbody>
  </table>
  <h2>سجل الطلبات التفصيلي بالتاريخ والوقت</h2>
  <table>
    <thead><tr><th>#</th><th>التاريخ والوقت التفصيلي</th><th>المكتب والمركز</th><th>الأصناف</th><th>الحالة</th><th>التكلفة</th></tr></thead>
    <tbody>${orderRowsHtml || '<tr><td colspan="6">لا توجد طلبات خلال الفترة.</td></tr>'}</tbody>
  </table>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['today', 'اليوم'],
                ['week', 'آخر 7 أيام'],
                ['this_month', 'هذا الشهر'],
                ['last_month', 'الشهر الماضي'],
                ['quarter', 'الربع الحالي'],
                ['year', 'السنة الحالية'],
              ] as Array<[DatePresetKey, string]>
            ).map(([key, lbl]) => (
              <FilterChip key={key} active={activePreset === key} onClick={() => applyPreset(key)}>
                {lbl}
              </FilterChip>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {(hasDimensionFilters || activePreset !== 'this_month') && (
              <Button variant="soft" className="text-xs" onClick={resetFilters}>
                <RotateCcw className="h-3.5 w-3.5" />
                إعادة ضبط التصفية
              </Button>
            )}
            <Button variant="soft" onClick={() => void load()} disabled={loading}>
              <RefreshCw className="h-4 w-4" />
              تحديث التقرير
            </Button>
            <Button variant="outline" disabled={!report} onClick={exportExcel}>
              <FileSpreadsheet className="h-4 w-4" />
              تصدير Excel تفصيلي (6 أوراق)
            </Button>
            <Button variant="primary" disabled={!report} onClick={printArabicOfficialPdf}>
              <Printer className="h-4 w-4" />
              طباعة / PDF عربي رسمي
            </Button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-6">
          <Field label="من تاريخ">
            <TextInput
              type="date"
              dir="ltr"
              value={fromDate}
              onChange={e => {
                setFromDate(e.target.value);
                setActivePreset('custom');
              }}
            />
          </Field>
          <Field label="إلى تاريخ">
            <TextInput
              type="date"
              dir="ltr"
              value={toDate}
              onChange={e => {
                setToDate(e.target.value);
                setActivePreset('custom');
              }}
            />
          </Field>
          <Field label="تصفية بالمكتب / القاعة">
            <SelectInput value={filterLocationId} onChange={e => setFilterLocationId(e.target.value)}>
              <option value="">كل المكاتب والقاعات</option>
              {locations.map(l => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="تصفية بمركز التكلفة">
            <SelectInput value={filterCostCenter} onChange={e => setFilterCostCenter(e.target.value)}>
              <option value="">كل مراكز التكلفة</option>
              {distinctCostCenters.map(cc => (
                <option key={cc} value={cc}>
                  {cc}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="تصفية بالقسم المحضر">
            <SelectInput value={filterStationId} onChange={e => setFilterStationId(e.target.value)}>
              <option value="">كل الأقسام (بار + مطبخ)</option>
              {stations.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="حالة الطلبات">
            <SelectInput
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value as NonNullable<HospAnalyticsFilters['status']>)}
            >
              <option value="all">كل الحالات</option>
              <option value="delivered">المسلمة فقط</option>
              <option value="active">النشطة قيد التنفيذ</option>
              <option value="cancelled">الملغاة فقط</option>
            </SelectInput>
          </Field>
        </div>
      </Card>

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
            <KpiTile label="إجمالي الطلبات" value={String(report.totalOrders)} sub={`${report.deliveredOrders} مسلَّم / ${report.cancelledOrders} ملغى`} />
            <KpiTile label="الأكواب والأصناف" value={String(report.totalCupsAndItems)} sub="وحدة ضيافة مقدمة" />
            <KpiTile label="إجمالي التكلفة" value={`${report.totalCost.toFixed(2)} ⃁`} sub="للأصناف المقدمة" />
            <KpiTile label="متوسط التحضير" value={`${report.avgPrepMinutes} د`} sub="من الطلب للجاهزية" />
            <KpiTile label="متوسط التوصيل" value={`${report.avgDeliveryMinutes} د`} sub="من الجاهزية للتسليم" />
            <KpiTile label="نسبة الاعتذار" value={`${report.apologyRatePct}%`} sub={`${report.apologyLog.length} حالة اعتذار`} />
            <KpiTile
              label="تقييم الضيوف"
              value={report.ratedOrdersCount > 0 ? `${report.avgRating} / 5` : '-'}
              sub={`${report.ratedOrdersCount} تقييم مسجل`}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h3 className="mb-3 text-base font-semibold">الاستهلاك حسب المكتب / مركز التكلفة</h3>
              {report.byLocation.length === 0 ? (
                <EmptyRow>لا توجد بيانات خلال الفترة المحددة.</EmptyRow>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                      <th className="py-2 font-semibold">المكان</th>
                      <th className="py-2 font-semibold">مركز التكلفة</th>
                      <th className="py-2 font-semibold">الطلبات</th>
                      <th className="py-2 font-semibold">الأصناف</th>
                      <th className="py-2 font-semibold">التكلفة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byLocation.map(r => (
                      <tr key={r.locationId} className="border-b border-[#f0f0f0]">
                        <td className="py-2.5 font-semibold">{r.locationName}</td>
                        <td className="py-2.5 font-mono text-xs text-[#707070]">{r.costCenterCode}</td>
                        <td className="py-2.5">{r.ordersCount}</td>
                        <td className="py-2.5">{r.itemsQty}</td>
                        <td className="py-2.5 font-semibold">{r.totalCost.toFixed(2)} ⃁</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card>
              <h3 className="mb-3 text-base font-semibold">الأصناف الأكثر طلبا والاعتذارات</h3>
              {report.topItems.length === 0 ? (
                <EmptyRow>لا توجد بيانات خلال الفترة المحددة.</EmptyRow>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                      <th className="py-2 font-semibold">الصنف</th>
                      <th className="py-2 font-semibold">الكمية</th>
                      <th className="py-2 font-semibold">التكلفة</th>
                      <th className="py-2 font-semibold">الاعتذارات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.topItems.slice(0, 15).map(r => (
                      <tr key={r.menuItemId} className="border-b border-[#f0f0f0]">
                        <td className="py-2.5 font-semibold">{r.nameAr}</td>
                        <td className="py-2.5">{r.qty}</td>
                        <td className="py-2.5">{r.totalCost.toFixed(2)} ⃁</td>
                        <td className="py-2.5">
                          {r.apologies > 0 ? <Pill tone="bad">{r.apologies}</Pill> : <span className="text-[#707070]">0</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">تقدير استهلاك المواد الخام (بن / حليب / تمر / ماء)</h3>
                {canManage && report.rawMaterials.length === 0 && (
                  <Button variant="outline" className="py-1 text-xs" onClick={() => void handleAutoSeedRecipes()}>
                    <Layers className="h-3.5 w-3.5" />
                    تعبئة مقادير المواد الخام تلقائيا
                  </Button>
                )}
              </div>
              {report.rawMaterials.length === 0 ? (
                <EmptyRow>
                  لم تُربط مقادير مواد خام بالأصناف المقدمة بعد. يمكنك تعبئتها بضغطة واحدة من الزر أعلاه أو من تبويب المنيو.
                </EmptyRow>
              ) : (
                <ul className="divide-y divide-[#f0f0f0] text-sm">
                  {report.rawMaterials.map(m => (
                    <li key={m.materialNameAr} className="flex items-center justify-between py-2.5">
                      <span className="font-semibold">{m.materialNameAr}</span>
                      <span className="rounded-full bg-[#f3f3f3] px-3 py-1 font-mono text-xs font-semibold">
                        {m.totalQty.toLocaleString('en-US')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <h3 className="mb-3 text-base font-semibold">ذروة الطلب حسب الساعة</h3>
              {report.hourlyBuckets.length === 0 ? (
                <EmptyRow>لا توجد بيانات ذروة خلال الفترة المحددة.</EmptyRow>
              ) : (
                <div className="flex flex-col gap-2">
                  {report.hourlyBuckets.map(b => {
                    const max = Math.max(...report.hourlyBuckets.map(x => x.qty), 1);
                    const pct = Math.round((b.qty / max) * 100);
                    return (
                      <div key={b.hour} className="flex items-center gap-3 text-xs">
                        <span dir="ltr" className="w-14 font-mono font-semibold">
                          {String(b.hour).padStart(2, '0')}:00
                        </span>
                        <div className="h-3 flex-1 overflow-hidden rounded-full bg-[#f3f3f3]">
                          <div className="h-full rounded-full bg-[#141414]" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="w-10 text-left font-semibold">{b.qty}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          {/* Guest Ratings & Apology Detailed Log */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-base font-semibold">
                  <Star className="h-4 w-4" />
                  تقييمات الضيوف ومؤشر الرضا ({report.ratedOrdersCount})
                </h3>
                {report.ratedOrdersCount > 0 && (
                  <Pill tone={report.avgRating >= 4 ? 'ok' : 'warn'}>المتوسط العام: {report.avgRating} / 5</Pill>
                )}
              </div>
              {report.ratedOrdersCount === 0 ? (
                <EmptyRow>لم يتم تسجيل تقييمات من تابلتات الزوار خلال الفترة المحددة.</EmptyRow>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    {[5, 4, 3, 2, 1].map(star => {
                      const cnt = report.ratingBreakdown[star] ?? 0;
                      const pct = Math.round((cnt / Math.max(report.ratedOrdersCount, 1)) * 100);
                      return (
                        <div key={star} className="flex items-center gap-2 text-xs">
                          <span className="w-16 font-semibold">{star} درجات</span>
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#f3f3f3]">
                            <div className="h-full rounded-full bg-[#141414]" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="w-12 text-left text-[#707070]">
                            {cnt} ({pct}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {report.lowRatedOrders.length > 0 && (
                    <div className="border-t border-[#f0f0f0] pt-2.5">
                      <div className="mb-2 text-xs font-semibold text-[#b42318]">
                        طلبات بتقييم منخفض للمتابعة ({report.lowRatedOrders.length}):
                      </div>
                      <ul className="divide-y divide-[#f0f0f0] text-xs">
                        {report.lowRatedOrders.slice(0, 8).map(lr => (
                          <li key={lr.orderId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                            <div>
                              <span className="font-semibold">#{lr.dailyNumber} - {lr.locationName}</span>
                              <div className="text-[#707070]">{lr.itemsSummary}</div>
                              <DetailedTimestamp value={lr.createdAt} compact />
                            </div>
                            <Pill tone="bad">تقييم: {lr.rating} / 5</Pill>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </Card>

            <Card>
              <h3 className="mb-3 text-base font-semibold">سجل الاعتذارات ونفاد الأصناف التفصيلي ({report.apologyLog.length})</h3>
              {report.apologyLog.length === 0 ? (
                <EmptyRow>سجل مثالي: لا توجد أي حالات اعتذار عن أصناف خلال الفترة المحددة.</EmptyRow>
              ) : (
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#e0e0e0] text-right text-[#707070]">
                        <th className="py-2 font-semibold">الطلب والمكان</th>
                        <th className="py-2 font-semibold">الصنف والسبب</th>
                        <th className="py-2 font-semibold">التاريخ التفصيلي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.apologyLog.slice(0, 25).map((ap, idx) => (
                        <tr key={`${ap.orderId}-${idx}`} className="border-b border-[#f0f0f0] align-top">
                          <td className="py-2 font-semibold">
                            #{ap.dailyNumber} - {ap.locationName}
                          </td>
                          <td className="py-2">
                            <div className="font-semibold">{ap.qty}x {ap.itemNameAr}</div>
                            <div className="text-[#b42318]">{ap.reason}</div>
                          </td>
                          <td className="py-2">
                            <DetailedTimestamp value={ap.createdAt} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          {/* Detailed Order Timestamps Table */}
          <Card>
            <h3 className="mb-3 text-base font-semibold">
              كشف الطلبات التفصيلي بالتواريخ والأزمنة ({report.detailedOrders.length})
            </h3>
            {report.detailedOrders.length === 0 ? (
              <EmptyRow>لا توجد طلبات مطابقة خلال الفترة المحددة.</EmptyRow>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                      <th className="py-2 font-semibold">#</th>
                      <th className="py-2 font-semibold">المكتب ومركز التكلفة</th>
                      <th className="py-2 font-semibold">الأصناف</th>
                      <th className="py-2 font-semibold">الحالة والتكلفة</th>
                      <th className="py-2 font-semibold">تاريخ ووقت الإنشاء التفصيلي</th>
                      <th className="py-2 font-semibold">تاريخ التسليم / الإغلاق</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.detailedOrders.slice(0, 50).map(o => (
                      <tr key={o.orderId} className="border-b border-[#f0f0f0] align-top">
                        <td className="py-2.5 font-semibold">#{o.dailyNumber}</td>
                        <td className="py-2.5">
                          <div className="font-semibold">{o.locationName}</div>
                          <div className="font-mono text-xs text-[#707070]">{o.costCenterCode}</div>
                        </td>
                        <td className="py-2.5 text-xs">
                          <div>{o.itemsSummary}</div>
                          {o.guestName && <div className="text-[#707070]">الضيف: {o.guestName}</div>}
                        </td>
                        <td className="py-2.5">
                          <div className="flex flex-col items-start gap-1">
                            <Pill tone={o.status === 'delivered' ? 'ok' : o.status === 'cancelled' ? 'bad' : 'neutral'}>
                              {STATUS_LABELS_AR[o.status] ?? o.status}
                            </Pill>
                            <span className="text-xs font-semibold">{o.totalCost.toFixed(2)} ⃁</span>
                          </div>
                        </td>
                        <td className="py-2.5">
                          <DetailedTimestamp value={o.createdAt} />
                        </td>
                        <td className="py-2.5">
                          {o.deliveredAt || o.cancelledAt ? (
                            <DetailedTimestamp
                              value={o.deliveredAt ?? o.cancelledAt}
                              endValue={o.deliveredAt ?? o.cancelledAt}
                            />
                          ) : (
                            <span className="text-xs text-[#adadad]">قيد التنفيذ</span>
                          )}
                          {(o.deliveredAt || o.cancelledAt) && (
                            <div className="mt-0.5 text-[11px] font-semibold text-[#146c43]">
                              إجمالي الزمن: {formatDurationBetweenAr(o.createdAt, o.deliveredAt ?? o.cancelledAt)}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function KpiTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-[#707070]">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
      <div className="mt-0.5 text-[11px] text-[#707070]">{sub}</div>
    </Card>
  );
}

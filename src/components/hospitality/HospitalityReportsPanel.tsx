import { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { FileSpreadsheet, FileText, RefreshCw } from '../../hospitality/shared/HospIcons';
import { hospErrorMessage } from '../../hospitality/shared/hospitalityLogic';
import { loadHospitalityAnalytics, type HospAnalyticsSummary } from '../../services/hospitalityService';
import { Button, Card, EmptyRow, Field, Notice, TextInput } from './HospUi';

export function HospitalityReportsPanel({ companyId, companyLabel }: { companyId: string; companyLabel: string }) {
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [report, setReport] = useState<HospAnalyticsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport(await loadHospitalityAnalytics(companyId, fromDate, toDate));
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [companyId, fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportExcel = () => {
    if (!report) return;
    const wb = XLSX.utils.book_new();

    const summaryRows = [
      ['الشركة', companyLabel],
      ['من تاريخ', fromDate],
      ['إلى تاريخ', toDate],
      ['إجمالي الطلبات', report.totalOrders],
      ['الطلبات المسلمة', report.deliveredOrders],
      ['إجمالي الأكواب والأصناف', report.totalCupsAndItems],
      ['إجمالي التكلفة (SAR)', report.totalCost],
      ['متوسط وقت التحضير (دقيقة)', report.avgPrepMinutes],
      ['متوسط وقت التوصيل (دقيقة)', report.avgDeliveryMinutes],
      ['نسبة الاعتذار (%)', report.apologyRatePct],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Summary');

    const byLocRows = [
      ['المكتب / القاعة', 'مركز التكلفة', 'عدد الطلبات', 'إجمالي الأصناف', 'التكلفة (SAR)'],
      ...report.byLocation.map(r => [r.locationName, r.costCenterCode, r.ordersCount, r.itemsQty, r.totalCost]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(byLocRows), 'ByLocation');

    const topRows = [
      ['الصنف', 'الكمية المقدمة', 'التكلفة (SAR)', 'مرات الاعتذار'],
      ...report.topItems.map(r => [r.nameAr, r.qty, r.totalCost, r.apologies]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(topRows), 'TopItems');

    const matRows = [
      ['المادة الخام', 'الاستهلاك التقديري'],
      ...report.rawMaterials.map(r => [r.materialNameAr, r.totalQty]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(matRows), 'RawMaterials');

    XLSX.writeFile(wb, `hospitality-report-${companyId}-${fromDate}-to-${toDate}.xlsx`);
  };

  const exportPdf = () => {
    if (!report) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    let y = 18;
    doc.setFontSize(15);
    doc.text(`KAS Hospitality Report - ${companyId}`, 14, y);
    y += 8;
    doc.setFontSize(10);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, y);
    y += 10;

    const lines = [
      `Total Orders: ${report.totalOrders} (Delivered: ${report.deliveredOrders})`,
      `Total Drinks & Items Served: ${report.totalCupsAndItems}`,
      `Total Estimated Cost: ${report.totalCost.toFixed(2)} SAR`,
      `Avg Preparation Time: ${report.avgPrepMinutes} min | Avg Delivery Time: ${report.avgDeliveryMinutes} min`,
      `Apology Rate: ${report.apologyRatePct}%`,
    ];
    for (const line of lines) {
      doc.text(line, 14, y);
      y += 6;
    }

    y += 6;
    doc.setFontSize(12);
    doc.text('Cost Allocation by Cost Center / Location:', 14, y);
    y += 7;
    doc.setFontSize(9);
    for (const loc of report.byLocation.slice(0, 25)) {
      doc.text(`- CC: ${loc.costCenterCode} | Orders: ${loc.ordersCount} | Qty: ${loc.itemsQty} | Cost: ${loc.totalCost.toFixed(2)} SAR`, 16, y);
      y += 5.5;
      if (y > 275) {
        doc.addPage();
        y = 18;
      }
    }

    doc.save(`hospitality-report-${companyId}-${fromDate}-to-${toDate}.pdf`);
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          <Field label="من تاريخ">
            <TextInput type="date" dir="ltr" value={fromDate} onChange={e => setFromDate(e.target.value)} />
          </Field>
          <Field label="إلى تاريخ">
            <TextInput type="date" dir="ltr" value={toDate} onChange={e => setToDate(e.target.value)} />
          </Field>
          <div className="flex items-end">
            <Button variant="soft" onClick={() => void load()} disabled={loading}>
              <RefreshCw className="h-4 w-4" />
              تحديث التقرير
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!report} onClick={exportExcel}>
            <FileSpreadsheet className="h-4 w-4" />
            تصدير Excel
          </Button>
          <Button variant="outline" disabled={!report} onClick={exportPdf}>
            <FileText className="h-4 w-4" />
            تصدير PDF
          </Button>
        </div>
      </Card>

      {error && <Notice tone="error">{error}</Notice>}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <KpiTile label="إجمالي الطلبات" value={String(report.totalOrders)} sub={`${report.deliveredOrders} مسلَّم`} />
            <KpiTile label="الأكواب والأصناف" value={String(report.totalCupsAndItems)} sub="وحدة ضيافة" />
            <KpiTile label="إجمالي التكلفة" value={`${report.totalCost.toFixed(2)} ⃁`} sub="للأصناف المقدمة" />
            <KpiTile label="متوسط التحضير" value={`${report.avgPrepMinutes} د`} sub="من الطلب للجاهزية" />
            <KpiTile label="متوسط التوصيل" value={`${report.avgDeliveryMinutes} د`} sub="من الجاهزية للتسليم" />
            <KpiTile label="نسبة الاعتذار" value={`${report.apologyRatePct}%`} sub="أصناف نافدة" />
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
              <h3 className="mb-3 text-base font-semibold">الأصناف الأكثر طلبا</h3>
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
                    {report.topItems.slice(0, 12).map(r => (
                      <tr key={r.menuItemId} className="border-b border-[#f0f0f0]">
                        <td className="py-2.5 font-semibold">{r.nameAr}</td>
                        <td className="py-2.5">{r.qty}</td>
                        <td className="py-2.5">{r.totalCost.toFixed(2)} ⃁</td>
                        <td className="py-2.5 text-[#707070]">{r.apologies}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h3 className="mb-3 text-base font-semibold">تقدير استهلاك المواد الخام (بن / حليب / تمر / ماء)</h3>
              {report.rawMaterials.length === 0 ? (
                <EmptyRow>لا توجد مقادير مواد مرتبطة بالأصناف المقدمة.</EmptyRow>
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
        </>
      )}
    </div>
  );
}

function KpiTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-[#707070]">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      <div className="mt-0.5 text-xs text-[#707070]">{sub}</div>
    </Card>
  );
}

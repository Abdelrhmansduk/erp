import { useCallback, useEffect, useState } from 'react';
import type { HospMonthlyPosting, HospMonthlyPreview } from '../../types/hospitality';
import { AlertTriangle, ReceiptText, RefreshCw } from '../../hospitality/shared/HospIcons';
import { hospErrorMessage } from '../../hospitality/shared/hospitalityLogic';
import {
  generateMonthlyJournal,
  listMonthlyPostings,
  previewMonthlyJournal,
} from '../../services/hospitalityService';
import { Button, Card, EmptyRow, Field, Notice, Pill, TextInput, type Feedback } from './HospUi';

export function MonthlyPostingsPanel({ companyId, canManage }: { companyId: string; canManage: boolean }) {
  const [monthInput, setMonthInput] = useState(() => new Date().toISOString().slice(0, 7));
  const [preview, setPreview] = useState<HospMonthlyPreview | null>(null);
  const [history, setHistory] = useState<HospMonthlyPosting[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const periodDate = `${monthInput}-01`;

  const load = useCallback(async () => {
    setFeedback(null);
    try {
      const [hist, prev] = await Promise.all([
        listMonthlyPostings(companyId),
        canManage ? previewMonthlyJournal(companyId, periodDate) : Promise.resolve(null),
      ]);
      setHistory(hist);
      setPreview(prev);
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  }, [companyId, periodDate, canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  const generate = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const created = await generateMonthlyJournal(companyId, periodDate);
      setFeedback({
        tone: 'success',
        text: `تم إنشاء مسودة القيد المحاسبي الشهري بمبلغ ${Number(created.total_cost).toFixed(2)} ⃁ في دفتر القيود المحاسبية (بحالة مسودة بانتظار اعتماد المحاسب).`,
      });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <Card className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="الشهر المحاسبي">
            <TextInput type="month" dir="ltr" value={monthInput} onChange={e => setMonthInput(e.target.value)} />
          </Field>
          <Button variant="soft" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" />
            معاينة التوزيع
          </Button>
        </div>

        {canManage && preview && (
          <Button
            disabled={busy || preview.total_cost <= 0 || Boolean(preview.existing_posting)}
            onClick={() => void generate()}
          >
            <ReceiptText className="h-4 w-4" />
            {preview.existing_posting
              ? 'تم إصدار قيد هذا الشهر مسبقا'
              : busy
                ? 'جار توليد مسودة القيد...'
                : 'توليد مسودة القيد الشهري المتوازن'}
          </Button>
        )}
      </Card>

      {preview && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold">معاينة القيد لشهر {monthInput}</h3>
              <p className="text-xs text-[#707070]">
                مدين: حساب مصروف الضيافة ({preview.expense_account_code}) | دائن: الحساب الوسيط ({preview.clearing_account_code})
              </p>
            </div>
            <Pill tone={preview.total_cost > 0 ? 'ok' : 'neutral'}>
              إجمالي القيد: {Number(preview.total_cost).toFixed(2)} ⃁
            </Pill>
          </div>

          {preview.unmapped_locations_count > 0 && (
            <div className="mb-3 flex items-center gap-2 rounded-2xl bg-[#fff4e5] px-4 py-2.5 text-xs font-semibold text-[#8a4b00]">
              <AlertTriangle className="h-4 w-4" />
              <span>
                تنبيه: يوجد {preview.unmapped_locations_count} مكان بدون مركز تكلفة مخصص؛ تم تجميعها في المركز الافتراضي ({preview.default_cost_center_code}).
              </span>
            </div>
          )}

          {preview.lines.length === 0 ? (
            <EmptyRow>لا توجد طلبات مسلَّمة ذات تكلفة خلال شهر {monthInput}.</EmptyRow>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                  <th className="py-2 font-semibold">الحساب</th>
                  <th className="py-2 font-semibold">مركز التكلفة</th>
                  <th className="py-2 font-semibold">عدد الأماكن</th>
                  <th className="py-2 font-semibold">الأصناف المسلمة</th>
                  <th className="py-2 font-semibold">مدين</th>
                  <th className="py-2 font-semibold">دائن</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.map(line => (
                  <tr key={`${line.cost_center_code}-${line.is_fallback}`} className="border-b border-[#f0f0f0]">
                    <td className="py-2.5 font-mono text-xs">{preview.expense_account_code} - مصروفات الضيافة</td>
                    <td className="py-2.5 font-mono text-xs font-semibold">
                      {line.cost_center_code} {line.is_fallback && <span className="text-[#8a4b00]">(افتراضي)</span>}
                    </td>
                    <td className="py-2.5">{line.locations_count}</td>
                    <td className="py-2.5">{line.items_qty}</td>
                    <td className="py-2.5 font-semibold">{Number(line.amount).toFixed(2)} ⃁</td>
                    <td className="py-2.5 text-[#707070]">0.00</td>
                  </tr>
                ))}
                <tr className="bg-[#fafafa] font-semibold">
                  <td className="py-2.5 font-mono text-xs">{preview.clearing_account_code} - الحساب الوسيط</td>
                  <td className="py-2.5 font-mono text-xs">{preview.default_cost_center_code}</td>
                  <td className="py-2.5">-</td>
                  <td className="py-2.5">-</td>
                  <td className="py-2.5 text-[#707070]">0.00</td>
                  <td className="py-2.5">{Number(preview.total_cost).toFixed(2)} ⃁</td>
                </tr>
              </tbody>
            </table>
          )}
        </Card>
      )}

      <Card>
        <h3 className="mb-3 text-base font-semibold">سجل القيود الشهرية المصدرة ({history.length})</h3>
        {history.length === 0 ? (
          <EmptyRow>لم يُصدر أي قيد شهري بعد.</EmptyRow>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                <th className="py-2 font-semibold">الفترة</th>
                <th className="py-2 font-semibold">رقم القيد</th>
                <th className="py-2 font-semibold">المبلغ</th>
                <th className="py-2 font-semibold">الحالة</th>
                <th className="py-2 font-semibold">تاريخ الإنشاء</th>
              </tr>
            </thead>
            <tbody>
              {history.map(h => (
                <tr key={h.id} className="border-b border-[#f0f0f0]">
                  <td className="py-2.5 font-mono text-xs font-semibold">{h.period.slice(0, 7)}</td>
                  <td className="py-2.5 font-mono text-xs">{String(h.details?.entry_number ?? h.journal_id ?? '-')}</td>
                  <td className="py-2.5 font-semibold">{Number(h.total_cost).toFixed(2)} ⃁</td>
                  <td className="py-2.5">
                    <Pill tone={h.status === 'posted' ? 'ok' : h.status === 'cancelled' ? 'bad' : 'warn'}>
                      {h.status === 'posted' ? 'معتمد' : h.status === 'cancelled' ? 'ملغى' : 'مسودة'}
                    </Pill>
                  </td>
                  <td className="py-2.5 text-xs text-[#707070]">{new Date(h.created_at).toLocaleDateString('ar-SA')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

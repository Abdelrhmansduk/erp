import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HospMonthlyPosting, HospMonthlyPreview } from '../../types/hospitality';
import {
  AlertTriangle,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from '../../hospitality/shared/HospIcons';
import { hospErrorMessage } from '../../hospitality/shared/hospitalityLogic';
import {
  deleteDraftMonthlyPosting,
  generateMonthlyJournal,
  listMonthlyPostings,
  previewMonthlyJournal,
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

export function MonthlyPostingsPanel({ companyId, canManage }: { companyId: string; canManage: boolean }) {
  const [monthInput, setMonthInput] = useState(() => new Date().toISOString().slice(0, 7));
  const [preview, setPreview] = useState<HospMonthlyPreview | null>(null);
  const [history, setHistory] = useState<HospMonthlyPosting[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'posted' | 'cancelled'>('all');
  const [yearFilter, setYearFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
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

  const handleDeleteDraft = async (posting: HospMonthlyPosting) => {
    if (posting.status === 'posted') {
      setFeedback({ tone: 'error', text: 'لا يمكن حذف قيد شهري معتمد ومرحل في الأستاذ العام.' });
      return;
    }
    if (
      !window.confirm(
        `حذف مسودة القيد الشهري للفترة (${posting.period.slice(0, 7)}) وإلغاء مسودة القيد المرتبطة لإعادة الاحتساب؟`
      )
    ) {
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await deleteDraftMonthlyPosting(posting.id);
      setFeedback({
        tone: 'success',
        text: `تم حذف مسودة قيد شهر (${posting.period.slice(0, 7)}). يمكنك الآن مراجعة التوزيع وإعادة توليد المسودة.`,
      });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const distinctYears = useMemo(() => {
    const s = new Set<string>();
    for (const h of history) s.add(h.period.slice(0, 4));
    return [...s].sort().reverse();
  }, [history]);

  const visibleHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter(h => {
      if (statusFilter !== 'all' && h.status !== statusFilter) return false;
      if (yearFilter && !h.period.startsWith(yearFilter)) return false;
      if (q) {
        const entryNo = String(h.details?.entry_number ?? h.journal_id ?? '').toLowerCase();
        return h.period.toLowerCase().includes(q) || entryNo.includes(q);
      }
      return true;
    });
  }, [history, statusFilter, yearFilter, searchQuery]);

  const hasFilters = statusFilter !== 'all' || Boolean(yearFilter) || Boolean(searchQuery.trim());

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
          <div className="flex flex-wrap items-center gap-2">
            {preview.existing_posting && preview.existing_posting.status !== 'posted' && (
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => void handleDeleteDraft(preview.existing_posting as HospMonthlyPosting)}
              >
                <Trash2 className="h-4 w-4" />
                حذف المسودة الحالية وإعادة الاحتساب
              </Button>
            )}
            <Button
              disabled={busy || preview.total_cost <= 0 || Boolean(preview.existing_posting)}
              onClick={() => void generate()}
            >
              <ReceiptText className="h-4 w-4" />
              {preview.existing_posting
                ? preview.existing_posting.status === 'posted'
                  ? 'قيد هذا الشهر معتمد ومرحل'
                  : 'تم إصدار مسودة هذا الشهر'
                : busy
                  ? 'جار توليد مسودة القيد...'
                  : 'توليد مسودة القيد الشهري المتوازن'}
            </Button>
          </div>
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
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">سجل القيود الشهرية المصدرة ({visibleHistory.length})</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip active={statusFilter === 'all'} count={history.length} onClick={() => setStatusFilter('all')}>
              الكل
            </FilterChip>
            <FilterChip
              active={statusFilter === 'draft'}
              count={history.filter(h => h.status === 'draft').length}
              onClick={() => setStatusFilter('draft')}
            >
              مسودة
            </FilterChip>
            <FilterChip
              active={statusFilter === 'posted'}
              count={history.filter(h => h.status === 'posted').length}
              onClick={() => setStatusFilter('posted')}
            >
              معتمد
            </FilterChip>
            {hasFilters && (
              <Button
                variant="soft"
                className="py-1 text-xs"
                onClick={() => {
                  setStatusFilter('all');
                  setYearFilter('');
                  setSearchQuery('');
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                إعادة ضبط التصفية
              </Button>
            )}
          </div>
        </div>

        {history.length > 0 && (
          <div className="mb-3 grid gap-2 md:grid-cols-[1fr_180px]">
            <div className="relative">
              <Search className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 text-[#707070]" />
              <TextInput
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="بحث برقم القيد أو الشهر (مثال: 2026-12)..."
                className="pr-10"
              />
            </div>
            <SelectInput value={yearFilter} onChange={e => setYearFilter(e.target.value)}>
              <option value="">كل السنوات</option>
              {distinctYears.map(yr => (
                <option key={yr} value={yr}>
                  سنة {yr}
                </option>
              ))}
            </SelectInput>
          </div>
        )}

        {visibleHistory.length === 0 ? (
          <EmptyRow>{hasFilters ? 'لا توجد قيود مطابقة للفلتر.' : 'لم يُصدر أي قيد شهري بعد.'}</EmptyRow>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                  <th className="py-2 font-semibold">الفترة</th>
                  <th className="py-2 font-semibold">رقم القيد</th>
                  <th className="py-2 font-semibold">المبلغ</th>
                  <th className="py-2 font-semibold">الحالة</th>
                  <th className="py-2 font-semibold">تاريخ الإنشاء التفصيلي</th>
                  <th className="py-2 font-semibold">آخر تحديث</th>
                  {canManage && <th className="py-2 font-semibold">تحكم</th>}
                </tr>
              </thead>
              <tbody>
                {visibleHistory.map(h => (
                  <tr key={h.id} className="border-b border-[#f0f0f0] align-top">
                    <td className="py-2.5 font-mono text-xs font-semibold">{h.period.slice(0, 7)}</td>
                    <td className="py-2.5 font-mono text-xs">{String(h.details?.entry_number ?? h.journal_id ?? '-')}</td>
                    <td className="py-2.5 font-semibold">{Number(h.total_cost).toFixed(2)} ⃁</td>
                    <td className="py-2.5">
                      <Pill tone={h.status === 'posted' ? 'ok' : h.status === 'cancelled' ? 'bad' : 'warn'}>
                        {h.status === 'posted' ? 'معتمد' : h.status === 'cancelled' ? 'ملغى' : 'مسودة'}
                      </Pill>
                    </td>
                    <td className="py-2.5">
                      <DetailedTimestamp value={h.created_at} />
                    </td>
                    <td className="py-2.5">
                      <DetailedTimestamp value={h.updated_at} />
                    </td>
                    {canManage && (
                      <td className="py-2.5">
                        {h.status !== 'posted' ? (
                          <Button
                            variant="danger"
                            className="px-3 py-1 text-xs"
                            disabled={busy}
                            onClick={() => void handleDeleteDraft(h)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            حذف المسودة
                          </Button>
                        ) : (
                          <span className="text-xs text-[#707070]">مقفول ماليا</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

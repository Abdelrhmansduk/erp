import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HospOpeningHours, HospStation, HospStationKind, HospWeekday } from '../../types/hospitality';
import { CalendarClock, Lock, LockOpen, Plus, RotateCcw, Search, Trash2 } from '../../hospitality/shared/HospIcons';
import {
  STATION_KIND_LABELS_AR,
  WEEKDAY_LABELS_AR,
  WEEKDAY_ORDER,
  extractCleanSchedule,
  getStationOpenMode,
  hospErrorMessage,
  isStationOpen,
} from '../../hospitality/shared/hospitalityLogic';
import {
  archiveStation,
  listStations,
  reassignAndDeleteAdmin,
  restoreStation,
  saveStation,
  setStationOpenModeAdmin,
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

type DayShifts = Array<[string, string]>;
type ScheduleMap = Record<HospWeekday, DayShifts>;

const WORK_WEEKDAYS: HospWeekday[] = ['sun', 'mon', 'tue', 'wed', 'thu'];
const WEEKEND_DAYS: HospWeekday[] = ['fri', 'sat'];

function cloneSchedule(src: Partial<Record<HospWeekday, DayShifts>>): ScheduleMap {
  const out = {} as ScheduleMap;
  for (const day of WEEKDAY_ORDER) {
    const list = src[day];
    out[day] = Array.isArray(list) ? list.map(([a, b]) => [a, b === '23:59' ? '24:00' : b]) : [];
  }
  return out;
}

const PRESET_OFFICIAL: ScheduleMap = {
  sun: [['08:00', '17:00']],
  mon: [['08:00', '17:00']],
  tue: [['08:00', '17:00']],
  wed: [['08:00', '17:00']],
  thu: [['08:00', '17:00']],
  fri: [],
  sat: [],
};

const PRESET_EXTENDED: ScheduleMap = {
  sun: [['07:00', '23:00']],
  mon: [['07:00', '23:00']],
  tue: [['07:00', '23:00']],
  wed: [['07:00', '23:00']],
  thu: [['07:00', '23:00']],
  fri: [['13:00', '23:00']],
  sat: [['09:00', '23:00']],
};

const PRESET_ALL_DAY: ScheduleMap = {
  sun: [['00:00', '24:00']],
  mon: [['00:00', '24:00']],
  tue: [['00:00', '24:00']],
  wed: [['00:00', '24:00']],
  thu: [['00:00', '24:00']],
  fri: [['00:00', '24:00']],
  sat: [['00:00', '24:00']],
};

const PRESET_SPLIT_SHIFTS: ScheduleMap = {
  sun: [['08:00', '12:30'], ['16:00', '22:00']],
  mon: [['08:00', '12:30'], ['16:00', '22:00']],
  tue: [['08:00', '12:30'], ['16:00', '22:00']],
  wed: [['08:00', '12:30'], ['16:00', '22:00']],
  thu: [['08:00', '12:30'], ['16:00', '22:00']],
  fri: [['16:00', '23:00']],
  sat: [['16:00', '23:00']],
};

const PRESET_EVENING: ScheduleMap = {
  sun: [['16:00', '24:00']],
  mon: [['16:00', '24:00']],
  tue: [['16:00', '24:00']],
  wed: [['16:00', '24:00']],
  thu: [['16:00', '24:00']],
  fri: [['16:00', '24:00']],
  sat: [['16:00', '24:00']],
};

function formatTimeLabelAr(hhmm: string): string {
  if (hhmm === '24:00' || hhmm === '23:59') return '12:00 ص - نهاية اليوم (24:00)';
  if (hhmm === '00:00') return '12:00 ص - بداية اليوم (00:00)';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = mStr ?? '00';
  if (Number.isNaN(h)) return hhmm;
  const period = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${period} (${hhmm})`;
}

function formatShortTimeAr(hhmm: string): string {
  if (hhmm === '24:00' || hhmm === '23:59') return '12:00 ص';
  if (hhmm === '00:00') return '12:00 ص';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = mStr ?? '00';
  if (Number.isNaN(h)) return hhmm;
  const period = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === '00' ? `${h12} ${period}` : `${h12}:${m} ${period}`;
}

const START_TIME_OPTIONS: string[] = [];
const END_TIME_OPTIONS: string[] = [];
for (let h = 0; h < 24; h++) {
  for (const m of ['00', '30']) {
    const val = `${String(h).padStart(2, '0')}:${m}`;
    START_TIME_OPTIONS.push(val);
    if (val !== '00:00') END_TIME_OPTIONS.push(val);
  }
}
END_TIME_OPTIONS.push('24:00');

function withCurrentOption(options: string[], current: string): string[] {
  if (!current || options.includes(current)) return options;
  return [...options, current].sort();
}

function is24HourDay(shifts: DayShifts): boolean {
  return (
    shifts.length === 1 &&
    shifts[0][0] === '00:00' &&
    (shifts[0][1] === '24:00' || shifts[0][1] === '23:59')
  );
}

function summarizeScheduleAr(hours: HospOpeningHours): string {
  const clean = cloneSchedule(extractCleanSchedule(hours));
  if (WEEKDAY_ORDER.every(d => is24HourDay(clean[d]))) {
    return 'مفتوح 24 ساعة طوال الأسبوع';
  }
  if (WEEKDAY_ORDER.every(d => clean[d].length === 0)) {
    return 'لا توجد فترات مجدولة';
  }
  const formatShifts = (shifts: DayShifts) =>
    is24HourDay(shifts)
      ? '24 ساعة'
      : shifts.map(([a, b]) => `${formatShortTimeAr(a)} - ${formatShortTimeAr(b)}`).join(' + ');

  const workSig = JSON.stringify(clean.sun);
  const sameWorkdays = WORK_WEEKDAYS.every(d => JSON.stringify(clean[d]) === workSig);
  const sameAllDays = sameWorkdays && WEEKEND_DAYS.every(d => JSON.stringify(clean[d]) === workSig);

  if (sameAllDays && clean.sun.length > 0) {
    return `طوال الأسبوع: ${formatShifts(clean.sun)}`;
  }
  if (sameWorkdays) {
    const workPart =
      clean.sun.length > 0 ? `الأحد - الخميس (${formatShifts(clean.sun)})` : 'الأحد - الخميس (مغلق)';
    const friPart = clean.fri.length > 0 ? `الجمعة (${formatShifts(clean.fri)})` : '';
    const satPart = clean.sat.length > 0 ? `السبت (${formatShifts(clean.sat)})` : '';
    const weekendClosed = clean.fri.length === 0 && clean.sat.length === 0 ? 'الجمعة والسبت: مغلق' : [friPart, satPart].filter(Boolean).join(' | ');
    return `${workPart} | ${weekendClosed}`;
  }
  const openDaysCount = WEEKDAY_ORDER.filter(d => clean[d].length > 0).length;
  return `دوام مخصص (${openDaysCount} أيام عمل في الأسبوع)`;
}

interface Draft {
  name: string;
  kind: HospStationKind;
  warn_minutes: number;
  late_minutes: number;
  schedule: ScheduleMap;
}

const createEmptyDraft = (): Draft => ({
  name: '',
  kind: 'bar',
  warn_minutes: 5,
  late_minutes: 10,
  schedule: cloneSchedule(PRESET_EXTENDED),
});

export function StationsPanel({
  companyId,
  timezone = 'Asia/Riyadh',
  canManage = true,
}: {
  companyId: string;
  timezone?: string;
  canManage?: boolean;
}) {
  const [rows, setRows] = useState<HospStation[]>([]);
  const [draft, setDraft] = useState<Draft>(createEmptyDraft);
  const [quickStart, setQuickStart] = useState('08:00');
  const [quickEnd, setQuickEnd] = useState('17:00');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'open' | 'closed' | HospStationKind>('all');
  const [deleteModal, setDeleteModal] = useState<{ source: HospStation; targetId: string } | null>(null);
  const [syncAllCompanies, setSyncAllCompanies] = useState(true);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const load = useCallback(async () => {
    try {
      setRows(await listStations(companyId));
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>, success?: string) => {
    setFeedback(null);
    try {
      await fn();
      if (success) setFeedback({ tone: 'success', text: success });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  const applyQuickRangeToDays = (days: HospWeekday[]) => {
    if (quickStart === quickEnd) {
      setFeedback({ tone: 'error', text: 'يرجى اختيار وقت نهاية مختلف عن وقت البداية.' });
      return;
    }
    const next = cloneSchedule(draft.schedule);
    for (const day of days) {
      next[day] = [[quickStart, quickEnd]];
    }
    setDraft({ ...draft, schedule: next });
  };

  const setDayStatus = (day: HospWeekday, status: 'closed' | 'open_24h' | 'custom') => {
    const next = cloneSchedule(draft.schedule);
    if (status === 'closed') {
      next[day] = [];
    } else if (status === 'open_24h') {
      next[day] = [['00:00', '24:00']];
    } else if (next[day].length === 0 || is24HourDay(next[day])) {
      next[day] = [[quickStart, quickEnd !== quickStart ? quickEnd : '17:00']];
    }
    setDraft({ ...draft, schedule: next });
  };

  const updateDayShift = (day: HospWeekday, shiftIndex: number, bound: 0 | 1, value: string) => {
    const next = cloneSchedule(draft.schedule);
    const list: DayShifts = next[day] ? next[day].map(([a, b]) => [a, b]) : [['08:00', '17:00']];
    const current: [string, string] = list[shiftIndex]
      ? [list[shiftIndex][0], list[shiftIndex][1]]
      : ['08:00', '17:00'];
    current[bound] = value;
    list[shiftIndex] = current;
    next[day] = list;
    setDraft({ ...draft, schedule: next });
  };

  const addSecondShift = (day: HospWeekday) => {
    const next = cloneSchedule(draft.schedule);
    const existing = next[day];
    if (existing.length >= 2) return;
    const firstEnd = existing[0]?.[1] ?? '12:00';
    const suggestedStart = firstEnd < '16:00' ? '16:00' : '18:00';
    next[day] = [...existing, [suggestedStart, '22:00']];
    setDraft({ ...draft, schedule: next });
  };

  const removeShift = (day: HospWeekday, shiftIndex: number) => {
    const next = cloneSchedule(draft.schedule);
    next[day] = next[day].filter((_, idx) => idx !== shiftIndex);
    setDraft({ ...draft, schedule: next });
  };

  const copyDayToTargets = (sourceDay: HospWeekday, targets: HospWeekday[]) => {
    const next = cloneSchedule(draft.schedule);
    const sourceShifts = next[sourceDay].map(([a, b]) => [a, b] as [string, string]);
    for (const d of targets) {
      next[d] = sourceShifts.map(([a, b]) => [a, b]);
    }
    setDraft({ ...draft, schedule: next });
  };

  const submit = () => {
    if (!draft.name.trim()) {
      setFeedback({ tone: 'error', text: 'اسم القسم مطلوب' });
      return;
    }
    if (draft.late_minutes < draft.warn_minutes) {
      setFeedback({ tone: 'error', text: 'مدة التأخير يجب أن تكون أكبر من أو تساوي مدة التنبيه' });
      return;
    }
    const opening: HospOpeningHours = {};
    for (const day of WEEKDAY_ORDER) {
      const shifts = draft.schedule[day];
      for (const [start, end] of shifts) {
        if (!start || !end || start === end) {
          setFeedback({
            tone: 'error',
            text: `يرجى التأكد من أن وقت البداية يختلف عن وقت النهاية في يوم ${WEEKDAY_LABELS_AR[day]}.`,
          });
          return;
        }
      }
      opening[day] = shifts;
    }
    void run(async () => {
      await saveStation(
        companyId,
        {
          name: draft.name,
          kind: draft.kind,
          warn_minutes: draft.warn_minutes,
          late_minutes: draft.late_minutes,
          opening_hours: opening,
        },
        editingId ?? undefined,
        { syncAllCompanies }
      );
      setDraft(createEmptyDraft());
      setEditingId(null);
    }, editingId ? (syncAllCompanies ? 'تم تعديل القسم وتوحيد جدول أوقات العمل على كافة الشركات.' : 'تم تعديل القسم وحفظ جدول أوقات العمل.') : (syncAllCompanies ? 'تمت إضافة القسم وتعميمه على كافة الشركات.' : 'تمت إضافة القسم.'));
  };

  const edit = (row: HospStation) => {
    setEditingId(row.id);
    const cleanSchedule = cloneSchedule(extractCleanSchedule(row.opening_hours));
    const firstOpen = WEEKDAY_ORDER.map(d => cleanSchedule[d][0]).find(Boolean);
    if (firstOpen && !(firstOpen[0] === '00:00' && firstOpen[1] === '24:00')) {
      setQuickStart(firstOpen[0]);
      setQuickEnd(firstOpen[1]);
    }
    setDraft({
      name: row.name,
      kind: row.kind,
      warn_minutes: row.warn_minutes,
      late_minutes: row.late_minutes,
      schedule: cleanSchedule,
    });
  };

  const quickApplyPresetToExistingStation = (row: HospStation, preset: ScheduleMap, labelAr: string) => {
    void run(async () => {
      await saveStation(
        companyId,
        {
          name: row.name,
          kind: row.kind,
          warn_minutes: row.warn_minutes,
          late_minutes: row.late_minutes,
          opening_hours: cloneSchedule(preset),
        },
        row.id,
        { syncAllCompanies }
      );
    }, `تم ضبط دوام "${row.name}" إلى: ${labelAr}${syncAllCompanies ? ' على كافة الشركات' : ''}.`);
  };

  const archive = (row: HospStation) => {
    if (!window.confirm(`أرشفة "${row.name}"؟ سيتم إلغاء تابلتات هذا القسم.`)) return;
    void run(async () => {
      const result = await archiveStation(row.id, { syncAllCompanies });
      if (!result.ok) {
        if (result.active_menu_items) {
          throw new Error(`لا يمكن الأرشفة: يوجد ${result.active_menu_items} صنف نشط مرتبط بهذا القسم. انقلها لقسم آخر أو أرشفها أولا.`);
        }
        throw new Error(`لا يمكن الأرشفة: يوجد ${result.open_items ?? 0} صنف قيد التحضير.`);
      }
    }, 'تمت أرشفة القسم.');
  };

  const activeStations = rows.filter(r => !r.archived_at);
  const closedStations = activeStations.filter(s => !isStationOpen(s.opening_hours, new Date(), timezone));

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter(r => {
      if (!showArchived && r.archived_at) return false;
      const openNow = !r.archived_at && isStationOpen(r.opening_hours, new Date(), timezone);
      if (stateFilter === 'open' && !openNow) return false;
      if (stateFilter === 'closed' && (r.archived_at || openNow)) return false;
      if ((stateFilter === 'bar' || stateFilter === 'kitchen' || stateFilter === 'other') && r.kind !== stateFilter) {
        return false;
      }
      if (q && !r.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, showArchived, searchQuery, stateFilter, timezone]);

  const hasActiveFilters = Boolean(searchQuery.trim()) || stateFilter !== 'all' || showArchived;
  const resetFilters = () => {
    setSearchQuery('');
    setStateFilter('all');
    setShowArchived(false);
  };

  const handleSmartDeleteStation = async (row: HospStation) => {
    setFeedback(null);
    try {
      if (!window.confirm(`حذف القسم "${row.name}" نهائيا؟`)) return;
      await reassignAndDeleteAdmin(companyId, 'station', row.id, null, { syncAllCompanies });
      setFeedback({ tone: 'success', text: `تم حذف القسم "${row.name}" نهائيا.` });
      await load();
    } catch {
      const others = rows.filter(r => r.id !== row.id && !r.archived_at);
      setDeleteModal({ source: row, targetId: others[0]?.id ?? '' });
    }
  };

  const confirmReassignStation = async () => {
    if (!deleteModal) return;
    await run(async () => {
      const res = await reassignAndDeleteAdmin(
        companyId,
        'station',
        deleteModal.source.id,
        deleteModal.targetId || null,
        { syncAllCompanies }
      );
      setDeleteModal(null);
      setFeedback({
        tone: 'success',
        text: `تم نقل (${res.moved_count}) صنف وأجهزة القسم إلى القسم البديل وحذف "${deleteModal.source.name}" نهائيا.`,
      });
    });
  };

  const openAllClosedNow = () => {
    if (closedStations.length === 0) return;
    void run(async () => {
      await Promise.all(
        closedStations.map(st => setStationOpenModeAdmin(st, 'force_open', timezone, { syncAllCompanies }))
      );
    }, 'تم فتح جميع الأقسام المغلقة لاستقبال طلبات الضيافة فورا.');
  };

  return (
    <div className="flex flex-col gap-4">
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <Card className="flex flex-wrap items-center justify-between gap-3 bg-[#fafafa]">
        <div>
          <div className="text-sm font-semibold text-[#141414]">
            توحيد أوقات العمل والفتح والإغلاق عبر كافة الشركات
          </div>
          <div className="text-xs text-[#707070]">
            عند التفعيل، أي تعديل على ساعات الدوام أو الفتح/الإغلاق الفوري للكوفي بار والمطبخ يطبق تلقائيا على جميع الشركات مرة واحدة.
          </div>
        </div>
        {canManage && (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#141414] border border-[#e0e0e0]">
            <input
              type="checkbox"
              checked={syncAllCompanies}
              onChange={e => setSyncAllCompanies(e.target.checked)}
            />
            <span>{syncAllCompanies ? 'مفعل: تطبيق الأوقات على كل الشركات' : 'الشركة الحالية فقط'}</span>
          </label>
        )}
      </Card>

      {closedStations.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#fff4e5] px-4 py-3 text-sm text-[#8a4b00]">
          <div className="font-semibold">
            يوجد حاليا {closedStations.length} قسم مغلق خارج أوقات العمل ({closedStations.map(s => s.name).join('، ')}).
          </div>
          {canManage && (
            <Button onClick={openAllClosedNow}>
              <LockOpen className="h-4 w-4" />
              فتح جميع الأقسام المغلقة الآن
            </Button>
          )}
        </div>
      )}

      <Card>
        <h3 className="mb-4 text-base font-semibold">{editingId ? 'تعديل قسم وأوقات العمل' : 'إضافة قسم جديد'}</h3>
        <div className="grid gap-3 md:grid-cols-4">
          <Field label="الاسم">
            <TextInput
              value={draft.name}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
              placeholder="مثال: الكوفي بار - الطابق 2"
            />
          </Field>
          <Field label="النوع">
            <SelectInput
              value={draft.kind}
              onChange={e => setDraft({ ...draft, kind: e.target.value as HospStationKind })}
            >
              {(Object.keys(STATION_KIND_LABELS_AR) as HospStationKind[]).map(k => (
                <option key={k} value={k}>
                  {STATION_KIND_LABELS_AR[k]}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="تنبيه أصفر بعد (دقيقة)">
            <TextInput
              type="number"
              min={1}
              max={240}
              value={draft.warn_minutes}
              onChange={e => setDraft({ ...draft, warn_minutes: Number(e.target.value) })}
            />
          </Field>
          <Field label="تأخير أحمر بعد (دقيقة)">
            <TextInput
              type="number"
              min={1}
              max={480}
              value={draft.late_minutes}
              onChange={e => setDraft({ ...draft, late_minutes: Number(e.target.value) })}
            />
          </Field>
        </div>

        {/* Visual Working Hours Selector */}
        <div className="mt-5 rounded-3xl bg-[#f3f3f3] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-[#141414]">
                <CalendarClock className="h-4 w-4" />
                <span>جدول أوقات العمل الأسبوعية (اختيار سريع بدون كتابة)</span>
              </h4>
              <p className="mt-0.5 text-xs text-[#707070]">
                اختر قالبا جاهزا بضغطة واحدة، أو حدد الساعات من القائمة المنسدلة لكل يوم أو لمجموعة أيام.
              </p>
            </div>
          </div>

          {canManage && (
            <>
              {/* 1-Click Templates */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, schedule: cloneSchedule(PRESET_ALL_DAY) })}
                  className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
                >
                  مفتوح 24/7 طوال الأسبوع
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickStart('08:00');
                    setQuickEnd('17:00');
                    setDraft({ ...draft, schedule: cloneSchedule(PRESET_OFFICIAL) });
                  }}
                  className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
                >
                  دوام رسمي (8 ص - 5 م | أحد - خميس)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickStart('07:00');
                    setQuickEnd('23:00');
                    setDraft({ ...draft, schedule: cloneSchedule(PRESET_EXTENDED) });
                  }}
                  className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
                >
                  دوام ممتد (7 ص - 11 م)
                </button>
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, schedule: cloneSchedule(PRESET_SPLIT_SHIFTS) })}
                  className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
                >
                  فترتين صباحي ومسائي (8ص-12:30م + 4م-10م)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickStart('16:00');
                    setQuickEnd('24:00');
                    setDraft({ ...draft, schedule: cloneSchedule(PRESET_EVENING) });
                  }}
                  className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
                >
                  دوام مسائي (4 م - 12 ص)
                </button>
              </div>

              {/* Bulk Range Applicator */}
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3">
                <span className="text-xs font-semibold text-[#141414]">تحديد وقت سريع:</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[#707070]">من</span>
                  <select
                    value={quickStart}
                    onChange={e => setQuickStart(e.target.value)}
                    className="rounded-xl bg-[#f3f3f3] px-3 py-1.5 text-xs font-semibold text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    {withCurrentOption(START_TIME_OPTIONS, quickStart).map(t => (
                      <option key={t} value={t}>
                        {formatTimeLabelAr(t)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[#707070]">إلى</span>
                  <select
                    value={quickEnd}
                    onChange={e => setQuickEnd(e.target.value)}
                    className="rounded-xl bg-[#f3f3f3] px-3 py-1.5 text-xs font-semibold text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    {withCurrentOption(END_TIME_OPTIONS, quickEnd).map(t => (
                      <option key={t} value={t}>
                        {formatTimeLabelAr(t)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyQuickRangeToDays(WORK_WEEKDAYS)}
                    className="rounded-full bg-[#141414] px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    تطبيق على الأحد - الخميس
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickRangeToDays(WEEKDAY_ORDER)}
                    className="rounded-full bg-[#f3f3f3] px-3.5 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#e0e0e0]"
                  >
                    تطبيق على كل الأسبوع
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = cloneSchedule(draft.schedule);
                      next.fri = [];
                      next.sat = [];
                      setDraft({ ...draft, schedule: next });
                    }}
                    className="rounded-full bg-[#f3f3f3] px-3.5 py-1.5 text-xs font-semibold text-[#707070] hover:bg-[#e0e0e0] hover:text-[#141414]"
                  >
                    إغلاق الجمعة والسبت
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Per-Day Visual Rows */}
          <div className="mt-3 flex flex-col gap-2">
            {WEEKDAY_ORDER.map(day => {
              const shifts = draft.schedule[day];
              const closed = shifts.length === 0;
              const allDay = is24HourDay(shifts);
              const dayMode: 'closed' | 'open_24h' | 'custom' = closed
                ? 'closed'
                : allDay
                  ? 'open_24h'
                  : 'custom';

              return (
                <div
                  key={day}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-white px-3.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="w-16 text-sm font-semibold text-[#141414]">{WEEKDAY_LABELS_AR[day]}</span>

                    {/* Status Segmented Pills */}
                    <div className="inline-flex rounded-full bg-[#f3f3f3] p-0.5 text-xs font-semibold">
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() => setDayStatus(day, 'custom')}
                        className={`rounded-full px-3 py-1 transition ${
                          dayMode === 'custom' ? 'bg-[#141414] text-white' : 'text-[#707070]'
                        }`}
                      >
                        ساعات محددة
                      </button>
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() => setDayStatus(day, 'open_24h')}
                        className={`rounded-full px-3 py-1 transition ${
                          dayMode === 'open_24h' ? 'bg-[#141414] text-white' : 'text-[#707070]'
                        }`}
                      >
                        24 ساعة
                      </button>
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() => setDayStatus(day, 'closed')}
                        className={`rounded-full px-3 py-1 transition ${
                          dayMode === 'closed' ? 'bg-[#141414] text-white' : 'text-[#707070]'
                        }`}
                      >
                        مغلق
                      </button>
                    </div>
                  </div>

                  {/* Time Selectors */}
                  <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                    {dayMode === 'closed' && (
                      <span className="rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-medium text-[#707070]">
                        مغلق طوال اليوم
                      </span>
                    )}

                    {dayMode === 'open_24h' && (
                      <span className="rounded-full bg-[#eaf6ef] px-3 py-1 text-xs font-semibold text-[#146c43]">
                        مفتوح 24 ساعة (12:00 ص - 12:00 ص)
                      </span>
                    )}

                    {dayMode === 'custom' &&
                      shifts.map(([startVal, endVal], idx) => (
                        <div
                          key={`${day}-${idx}`}
                          className="flex flex-wrap items-center gap-1.5 rounded-xl bg-[#f3f3f3] px-2.5 py-1.5"
                        >
                          {shifts.length > 1 && (
                            <span className="text-[11px] font-semibold text-[#707070]">
                              فترة {idx + 1}:
                            </span>
                          )}
                          <select
                            disabled={!canManage}
                            value={startVal}
                            onChange={e => updateDayShift(day, idx, 0, e.target.value)}
                            className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                          >
                            {withCurrentOption(START_TIME_OPTIONS, startVal).map(t => (
                              <option key={t} value={t}>
                                {formatTimeLabelAr(t)}
                              </option>
                            ))}
                          </select>
                          <span className="text-xs text-[#707070]">إلى</span>
                          <select
                            disabled={!canManage}
                            value={endVal}
                            onChange={e => updateDayShift(day, idx, 1, e.target.value)}
                            className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                          >
                            {withCurrentOption(END_TIME_OPTIONS, endVal).map(t => (
                              <option key={t} value={t}>
                                {formatTimeLabelAr(t)}
                              </option>
                            ))}
                          </select>
                          {canManage && shifts.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeShift(day, idx)}
                              title="حذف الفترة"
                              className="rounded-full p-1 text-[#b42318] hover:bg-white"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}

                    {canManage && dayMode === 'custom' && shifts.length < 2 && (
                      <button
                        type="button"
                        onClick={() => addSecondShift(day)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-2.5 py-1 text-[11px] font-semibold text-[#141414] hover:bg-[#e0e0e0]"
                      >
                        <Plus className="h-3 w-3" />
                        <span>فترة ثانية</span>
                      </button>
                    )}

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => copyDayToTargets(day, WEEKDAY_ORDER)}
                        className="rounded-full bg-[#f3f3f3] px-2.5 py-1 text-[11px] font-medium text-[#707070] hover:bg-[#e0e0e0] hover:text-[#141414]"
                      >
                        تعميم على الكل
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <Button disabled={!canManage} onClick={submit}>
            {editingId ? 'حفظ التعديل وأوقات العمل' : 'إضافة القسم'}
          </Button>
          {editingId && (
            <Button
              variant="soft"
              onClick={() => {
                setEditingId(null);
                setDraft(createEmptyDraft());
              }}
            >
              إلغاء
            </Button>
          )}
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">الأقسام والتحكم الفوري بالفتح وأوقات العمل ({visible.length})</h3>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3.5 py-1.5 text-xs font-semibold text-[#141414]">
              <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />
              عرض المؤرشف ({rows.filter(r => r.archived_at).length})
            </label>
            {hasActiveFilters && (
              <Button variant="soft" className="text-xs" onClick={resetFilters}>
                <RotateCcw className="h-3.5 w-3.5" />
                إعادة ضبط التصفية
              </Button>
            )}
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip active={stateFilter === 'all'} count={activeStations.length} onClick={() => setStateFilter('all')}>
              الكل
            </FilterChip>
            <FilterChip
              active={stateFilter === 'open'}
              count={activeStations.length - closedStations.length}
              onClick={() => setStateFilter('open')}
            >
              مفتوح الآن
            </FilterChip>
            <FilterChip
              active={stateFilter === 'closed'}
              count={closedStations.length}
              tone={closedStations.length > 0 ? 'warn' : 'default'}
              onClick={() => setStateFilter('closed')}
            >
              مغلق الآن
            </FilterChip>
            <FilterChip active={stateFilter === 'bar'} onClick={() => setStateFilter('bar')}>
              الكوفي بار
            </FilterChip>
            <FilterChip active={stateFilter === 'kitchen'} onClick={() => setStateFilter('kitchen')}>
              المطبخ
            </FilterChip>
          </div>

          <div className="relative min-w-[220px]">
            <Search className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 text-[#707070]" />
            <TextInput
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="بحث باسم القسم..."
              className="pr-10"
            />
          </div>
        </div>
        {visible.length === 0 ? (
          <EmptyRow>لا توجد أقسام بعد. أضف الكوفي بار والمطبخ.</EmptyRow>
        ) : (
          <ul className="divide-y divide-[#f0f0f0]">
            {visible.map(row => {
              const isOpenNow = !row.archived_at && isStationOpen(row.opening_hours, new Date(), timezone);
              const mode = getStationOpenMode(row.opening_hours);
              return (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      <span>{row.name}</span>
                      {row.archived_at ? (
                        <Pill tone="bad">مؤرشف</Pill>
                      ) : isOpenNow ? (
                        <Pill tone="ok">{mode === 'force_open' ? 'مفتوح يدويا (تجاوز الجدول)' : 'مفتوح الآن'}</Pill>
                      ) : (
                        <Pill tone={mode === 'force_closed' ? 'bad' : 'warn'}>
                          {mode === 'force_closed' ? 'مغلق مؤقتا يدويا' : 'مغلق الآن (خارج الدوام)'}
                        </Pill>
                      )}
                    </div>
                    <div className="mt-1 text-xs font-medium text-[#141414]">
                      الدوام: {summarizeScheduleAr(row.opening_hours)}
                    </div>
                    <div className="mt-0.5 text-xs text-[#707070]">
                      {STATION_KIND_LABELS_AR[row.kind]} - تنبيه بعد {row.warn_minutes} د، تأخير بعد {row.late_minutes} د
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#707070]">
                      <span>أضيف:</span>
                      <DetailedTimestamp value={row.created_at} timeZone={timezone} compact />
                      {row.updated_at && (
                        <>
                          <span>| آخر تحديث:</span>
                          <DetailedTimestamp value={row.updated_at} timeZone={timezone} compact />
                        </>
                      )}
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex flex-col items-end gap-1.5">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {row.archived_at ? (
                          <Button variant="soft" onClick={() => void run(() => restoreStation(row.id, { syncAllCompanies }), 'تمت استعادة القسم.')}>
                            استعادة القسم
                          </Button>
                        ) : (
                          <>
                            {!isOpenNow ? (
                              <>
                                <Button
                                  onClick={() =>
                                    void run(
                                      () => setStationOpenModeAdmin(row, 'force_open', timezone, { syncAllCompanies }).then(() => {}),
                                      `تم فتح "${row.name}" لاستقبال الطلبات فورا${syncAllCompanies ? ' في كافة الشركات' : ''}.`
                                    )
                                  }
                                >
                                  <LockOpen className="h-3.5 w-3.5" />
                                  فتح القسم الآن
                                </Button>
                                <Button
                                  variant="soft"
                                  onClick={() =>
                                    void run(
                                      () => setStationOpenModeAdmin(row, 'open_today', timezone, { syncAllCompanies }).then(() => {}),
                                      `تم تمديد دوام "${row.name}" اليوم حتى منتصف الليل${syncAllCompanies ? ' في كافة الشركات' : ''}.`
                                    )
                                  }
                                >
                                  فتح اليوم حتى 24:00
                                </Button>
                              </>
                            ) : (
                              <Button
                                variant="outline"
                                onClick={() =>
                                  void run(
                                    () => setStationOpenModeAdmin(row, 'force_closed', timezone, { syncAllCompanies }).then(() => {}),
                                    `تم إغلاق "${row.name}" مؤقتا مع حفظ جدول الدوام${syncAllCompanies ? ' في كافة الشركات' : ''}.`
                                  )
                                }
                              >
                                <Lock className="h-3.5 w-3.5" />
                                إغلاق مؤقت
                              </Button>
                            )}

                            {mode !== 'schedule' && (
                              <Button
                                variant="soft"
                                onClick={() =>
                                  void run(
                                    () => setStationOpenModeAdmin(row, 'schedule', timezone, { syncAllCompanies }).then(() => {}),
                                    `تمت إعادة "${row.name}" إلى جدول أوقات العمل التلقائي${syncAllCompanies ? ' في كافة الشركات' : ''}.`
                                  )
                                }
                              >
                                جدول تلقائي
                              </Button>
                            )}

                            <Button variant="soft" onClick={() => edit(row)}>
                              تخصيص الأوقات
                            </Button>
                            <Button variant="outline" onClick={() => archive(row)}>
                              أرشفة
                            </Button>
                          </>
                        )}
                        <Button variant="danger" onClick={() => void handleSmartDeleteStation(row)}>
                          <Trash2 className="h-3.5 w-3.5" />
                          حذف
                        </Button>
                      </div>

                      {!row.archived_at && (
                        <div className="flex flex-wrap items-center justify-end gap-1 text-[11px]">
                          <span className="text-[#707070]">تغيير سريع للدوام:</span>
                          <button
                            type="button"
                            onClick={() => quickApplyPresetToExistingStation(row, PRESET_ALL_DAY, 'مفتوح 24/7')}
                            className="rounded-full bg-[#f3f3f3] px-2.5 py-0.5 font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
                          >
                            24/7
                          </button>
                          <button
                            type="button"
                            onClick={() => quickApplyPresetToExistingStation(row, PRESET_OFFICIAL, 'دوام رسمي 8ص-5م')}
                            className="rounded-full bg-[#f3f3f3] px-2.5 py-0.5 font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
                          >
                            8 ص - 5 م
                          </button>
                          <button
                            type="button"
                            onClick={() => quickApplyPresetToExistingStation(row, PRESET_EXTENDED, 'دوام ممتد 7ص-11م')}
                            className="rounded-full bg-[#f3f3f3] px-2.5 py-0.5 font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
                          >
                            7 ص - 11 م
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="flex w-full max-w-lg flex-col gap-3 rounded-[24px] bg-white p-6">
            <h3 className="text-base font-semibold">نقل الأصناف والأجهزة وحذف القسم "{deleteModal.source.name}"</h3>
            <p className="text-xs text-[#707070]">
              هذا القسم مرتبط بأصناف في المنيو أو طلبات سابقة. اختر قسما بديلا لنقل الأصناف والأجهزة إليه تلقائيا ثم حذف القسم دون أي تعارض.
            </p>
            {activeStations.filter(s => s.id !== deleteModal.source.id).length > 0 ? (
              <Field label="القسم البديل">
                <SelectInput
                  value={deleteModal.targetId}
                  onChange={e => setDeleteModal({ ...deleteModal, targetId: e.target.value })}
                >
                  {activeStations
                    .filter(s => s.id !== deleteModal.source.id)
                    .map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({STATION_KIND_LABELS_AR[s.kind]})
                      </option>
                    ))}
                </SelectInput>
              </Field>
            ) : (
              <Notice tone="info">أضف قسما نشطا آخر أولا للتمكن من نقل أصناف المنيو إليه قبل الحذف النهائي.</Notice>
            )}
            <div className="mt-2 flex flex-wrap justify-end gap-2">
              <Button variant="soft" onClick={() => setDeleteModal(null)}>
                إلغاء
              </Button>
              {deleteModal.targetId && (
                <Button variant="danger" onClick={() => void confirmReassignStation()}>
                  نقل الأصناف وحذف القسم نهائيا
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

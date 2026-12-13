import { useMemo, useState } from 'react';
import type { HospBootstrapStation } from '../../types/hospitality';
import { CalendarClock, CopyPlus, Minus, Pencil, Plus, SquircleIcon, Trash2, UserRound, X } from '../shared/HospIcons';
import { findNextCommonOpenSlot, isStationOpen } from '../shared/hospitalityLogic';
import type { CartEntry, HospLang } from './ItemCustomizerModal';

interface Props {
  entries: CartEntry[];
  lang: HospLang;
  isMeetingRoom: boolean;
  stations?: HospBootstrapStation[];
  timezone?: string;
  maxItemsPerOrder?: number;
  addingToOrderNo?: number | null;
  busy: boolean;
  error: string | null;
  initialGuestName?: string;
  onChangeEntries: (entries: CartEntry[]) => void;
  onEditEntry?: (entry: CartEntry) => void;
  onSubmit: (opts: { guestName: string; note: string; scheduledFor: string | null }) => void;
  onClose: () => void;
}

export function CartDrawer({
  entries,
  lang,
  isMeetingRoom,
  stations = [],
  timezone = 'Asia/Riyadh',
  maxItemsPerOrder = 50,
  addingToOrderNo,
  busy,
  error,
  initialGuestName = '',
  onChangeEntries,
  onEditEntry,
  onSubmit,
  onClose,
}: Props) {
  const isAr = lang === 'ar';

  const requiredStationIds = useMemo(
    () => Array.from(new Set(entries.map(e => e.item.station_id))),
    [entries]
  );

  const closedStationsNow = useMemo(() => {
    const now = new Date();
    return stations.filter(
      s => requiredStationIds.includes(s.id) && !isStationOpen(s.opening_hours, now, timezone)
    );
  }, [stations, requiredStationIds, timezone]);

  const mustScheduleForClosedStation = closedStationsNow.length > 0 && !addingToOrderNo;

  const suggestedOpenSlot = useMemo(
    () => findNextCommonOpenSlot(stations, requiredStationIds, timezone),
    [stations, requiredStationIds, timezone]
  );

  const quickOpenTimeChips = useMemo(() => {
    const chips: Array<{ hhmm: string; label: string }> = [];
    const seen = new Set<string>();
    const stepMs = 30 * 60_000;
    const baseMs = Math.ceil((Date.now() + 25 * 60_000) / stepMs) * stepMs;
    const relevant =
      requiredStationIds.length > 0
        ? stations.filter(s => requiredStationIds.includes(s.id))
        : stations;

    for (let i = 0; i < 96 && chips.length < 6; i++) {
      const cand = new Date(baseMs + i * stepMs);
      const allOpen =
        relevant.length === 0 || relevant.every(s => isStationOpen(s.opening_hours, cand, timezone));
      if (!allOpen) continue;
      const hh = String(cand.getHours()).padStart(2, '0');
      const mm = String(cand.getMinutes()).padStart(2, '0');
      const hhmm = `${hh}:${mm}`;
      if (seen.has(hhmm)) continue;
      seen.add(hhmm);
      const hNum = cand.getHours();
      const h12 = hNum % 12 === 0 ? 12 : hNum % 12;
      const period = isAr ? (hNum < 12 ? 'ص' : 'م') : hNum < 12 ? 'AM' : 'PM';
      chips.push({ hhmm, label: `${h12}:${mm} ${period}` });
    }
    return chips;
  }, [stations, requiredStationIds, timezone, isAr]);

  const [guestName, setGuestName] = useState(initialGuestName);
  const [note, setNote] = useState('');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>(() =>
    mustScheduleForClosedStation ? 'later' : 'now'
  );
  const [scheduleTime, setScheduleTime] = useState(() => {
    if (suggestedOpenSlot && mustScheduleForClosedStation) {
      return suggestedOpenSlot.hhmm;
    }
    // Fix minute-rounding rollover: round timestamp to next 15-minute boundary so :46..:59 advances the hour cleanly
    const stepMs = 15 * 60_000;
    const rounded = new Date(Math.ceil((Date.now() + 30 * 60_000) / stepMs) * stepMs);
    return `${String(rounded.getHours()).padStart(2, '0')}:${String(rounded.getMinutes()).padStart(2, '0')}`;
  });
  const [localError, setLocalError] = useState<string | null>(null);

  const effectiveScheduleMode = mustScheduleForClosedStation ? 'later' : scheduleMode;
  const totalQty = entries.reduce((sum, e) => sum + e.qty, 0);

  const updateQty = (key: string, delta: number) => {
    setLocalError(null);
    onChangeEntries(
      entries
        .map(e => (e.key === key ? { ...e, qty: e.qty + delta } : e))
        .filter(e => e.qty > 0)
    );
  };

  const duplicateForAnotherGuest = (entry: CartEntry) => {
    setLocalError(null);
    onChangeEntries([
      ...entries,
      {
        ...entry,
        key: `${Date.now()}-${Math.random()}`,
        qty: 1,
        guestLabel: '',
      },
    ]);
  };

  const resolveScheduledDate = (): Date | null => {
    if (addingToOrderNo || effectiveScheduleMode !== 'later' || !scheduleTime) return null;
    const [hh, mm] = scheduleTime.split(':').map(Number);
    if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
    const target = new Date();
    target.setHours(hh, mm, 0, 0);
    if (target.getTime() < Date.now() + 16 * 60_000) {
      target.setDate(target.getDate() + 1);
    }
    // If stations are still closed on that day (e.g. weekend), advance up to 6 days to the next open day at that hour
    if (stations.length > 0) {
      for (let d = 0; d < 6; d++) {
        const allOpen = requiredStationIds.every(sid => {
          const st = stations.find(s => s.id === sid);
          return !st || isStationOpen(st.opening_hours, target, timezone);
        });
        if (allOpen) break;
        target.setDate(target.getDate() + 1);
      }
    }
    return target;
  };

  const handleConfirmSubmit = () => {
    setLocalError(null);
    if (totalQty > maxItemsPerOrder) {
      setLocalError(
        isAr
          ? `الحد الأقصى للطلب الواحد هو ${maxItemsPerOrder} صنفا (المختار حاليا ${totalQty}).`
          : `Maximum ${maxItemsPerOrder} items per order (currently ${totalQty}).`
      );
      return;
    }

    const unavailableEntry = entries.find(e => !e.item.is_available);
    if (unavailableEntry) {
      setLocalError(
        isAr
          ? `الصنف "${unavailableEntry.item.name_ar}" أصبح غير متوفر حاليا. يرجى إزالته من السلة.`
          : `"${unavailableEntry.item.name_en || unavailableEntry.item.name_ar}" is currently unavailable.`
      );
      return;
    }

    if (addingToOrderNo && closedStationsNow.length > 0) {
      setLocalError(
        isAr
          ? `القسم (${closedStationsNow.map(s => s.name).join('، ')}) مغلق حاليا ولا يمكن إضافة دفعة فورية عليه.`
          : `Station (${closedStationsNow.map(s => s.name).join(', ')}) is currently closed.`
      );
      return;
    }

    const scheduledDate = resolveScheduledDate();
    if (effectiveScheduleMode === 'later' && scheduledDate && stations.length > 0) {
      const closedAtTarget = stations.filter(
        s => requiredStationIds.includes(s.id) && !isStationOpen(s.opening_hours, scheduledDate, timezone)
      );
      if (closedAtTarget.length > 0) {
        setLocalError(
          isAr
            ? `القسم (${closedAtTarget.map(s => s.name).join('، ')}) مغلق في الساعة المختارة (${scheduleTime}).${
                suggestedOpenSlot ? ` أقرب وقت عمل متاح: ${suggestedOpenSlot.hhmm}.` : ''
              }`
            : `Station is closed at ${scheduleTime}.${
                suggestedOpenSlot ? ` Next open time: ${suggestedOpenSlot.hhmm}.` : ''
              }`
        );
        return;
      }
    }

    onSubmit({
      guestName: guestName.trim(),
      note: note.trim(),
      scheduledFor: scheduledDate ? scheduledDate.toISOString() : null,
    });
  };

  const showSchedulingCard = !addingToOrderNo && (isMeetingRoom || mustScheduleForClosedStation || scheduleMode === 'later');

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50"
      dir={isAr ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
    >
      <div className="flex h-full w-full max-w-lg flex-col bg-white">
        <div className="flex items-center justify-between border-b border-[#f0f0f0] px-6 py-4">
          <div>
            <h2 className="text-xl font-semibold">
              {addingToOrderNo
                ? isAr
                  ? `إضافة على الطلب #${addingToOrderNo}`
                  : `Add to Order #${addingToOrderNo}`
                : isAr
                  ? `سلة الضيافة (${totalQty})`
                  : `Your Order (${totalQty})`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#f3f3f3]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {mustScheduleForClosedStation && (
            <div className="mb-4 rounded-2xl bg-[#fff4e5] p-3.5 text-xs font-semibold text-[#8a4b00]">
              {isAr
                ? `القسم (${closedStationsNow.map(s => s.name).join('، ')}) خارج أوقات العمل حاليا. يمكنك جدولة الطلب ليُحضر فور فتح القسم.`
                : `Station (${closedStationsNow.map(s => s.name).join(', ')}) is currently outside working hours. Schedule your order below.`}
            </div>
          )}

          <ul className="flex flex-col gap-3">
            {entries.map(e => {
              const title = !isAr && e.item.name_en ? e.item.name_en : e.item.name_ar;
              const mods = isAr ? e.modifierLabelsAr : e.modifierLabelsEn;
              return (
                <li key={e.key} className="rounded-2xl bg-[#f3f3f3] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <SquircleIcon icon={e.item.icon_key} size="md" />
                      <div>
                        <div className="font-semibold">{title}</div>
                        {mods.length > 0 && <div className="mt-0.5 text-xs text-[#707070]">{mods.join(' - ')}</div>}
                        {e.guestLabel && (
                          <div className="mt-1 inline-block rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold">
                            {e.guestLabel}
                          </div>
                        )}
                        {e.note && <div className="mt-1 text-xs text-[#707070]">{e.note}</div>}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateQty(e.key, -1)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white"
                      >
                        {e.qty === 1 ? <Trash2 className="h-3.5 w-3.5 text-[#b42318]" /> : <Minus className="h-3.5 w-3.5" />}
                      </button>
                      <span className="min-w-6 text-center font-semibold">{e.qty}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(e.key, 1)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-3">
                    {onEditEntry && (
                      <button
                        type="button"
                        onClick={() => onEditEntry(e)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#141414] hover:underline"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>{isAr ? 'تعديل التخصيص' : 'Edit customization'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => duplicateForAnotherGuest(e)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#707070] hover:text-[#141414]"
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                      <span>{isAr ? 'نسخ لضيف آخر' : 'Duplicate for another guest'}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {!addingToOrderNo && (
            <div className="mt-6 flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <UserRound className="h-3.5 w-3.5" />
                  {isAr ? 'الاسم الكريم (اختياري)' : 'Your name (optional)'}
                </span>
                <input
                  className="hosp-input text-base"
                  maxLength={80}
                  value={guestName}
                  onChange={e => setGuestName(e.target.value)}
                  placeholder={isAr ? 'اختياري - لتسهيل التقديم' : 'Optional'}
                />
              </label>

              {!showSchedulingCard ? (
                <button
                  type="button"
                  onClick={() => setScheduleMode('later')}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#f3f3f3] px-4 py-2.5 text-xs font-semibold text-[#141414]"
                >
                  <CalendarClock className="h-4 w-4" />
                  <span>{isAr ? 'جدولة التقديم لوقت لاحق' : 'Schedule for a later time'}</span>
                </button>
              ) : (
                <div className="rounded-2xl bg-[#f3f3f3] p-4">
                  <div className="mb-2 flex items-center justify-between gap-1.5 text-xs font-semibold">
                    <span className="flex items-center gap-1.5">
                      <CalendarClock className="h-4 w-4" />
                      <span>{isAr ? 'وقت التقديم' : 'Serving time'}</span>
                    </span>
                    {suggestedOpenSlot && mustScheduleForClosedStation && (
                      <button
                        type="button"
                        onClick={() => setScheduleTime(suggestedOpenSlot.hhmm)}
                        className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#141414]"
                      >
                        {isAr ? `أقرب موعد: ${suggestedOpenSlot.hhmm}` : `Next open: ${suggestedOpenSlot.hhmm}`}
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={mustScheduleForClosedStation}
                      onClick={() => setScheduleMode('now')}
                      className={`flex-1 rounded-full py-2 text-sm font-semibold ${
                        effectiveScheduleMode === 'now'
                          ? 'bg-[#141414] text-white'
                          : mustScheduleForClosedStation
                            ? 'cursor-not-allowed bg-white/50 text-[#adadad]'
                            : 'bg-white'
                      }`}
                    >
                      {isAr ? 'الآن فورا' : 'Right now'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setScheduleMode('later')}
                      className={`flex-1 rounded-full py-2 text-sm font-semibold ${
                        effectiveScheduleMode === 'later' ? 'bg-[#141414] text-white' : 'bg-white'
                      }`}
                    >
                      {isAr ? 'جدولة لوقت محدد' : 'Schedule time'}
                    </button>
                  </div>
                  {effectiveScheduleMode === 'later' && (
                    <div className="mt-3 flex flex-col gap-2">
                      {quickOpenTimeChips.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {quickOpenTimeChips.map(chip => (
                            <button
                              key={chip.hhmm}
                              type="button"
                              onClick={() => {
                                setLocalError(null);
                                setScheduleTime(chip.hhmm);
                              }}
                              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                                scheduleTime === chip.hhmm
                                  ? 'bg-[#141414] text-white'
                                  : 'bg-white text-[#141414]'
                              }`}
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                      )}
                      <input
                        type="time"
                        dir="ltr"
                        value={scheduleTime}
                        onChange={e => {
                          setLocalError(null);
                          setScheduleTime(e.target.value);
                        }}
                        className="hosp-input bg-white text-center font-mono text-lg"
                      />
                    </div>
                  )}
                </div>
              )}

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">{isAr ? 'ملاحظة عامة على الطلب (اختياري)' : 'Order note (optional)'}</span>
                <input
                  className="hosp-input text-sm"
                  maxLength={200}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder={isAr ? 'مثال: التقديم بهدوء أثناء الاجتماع' : 'e.g. knock gently during meeting'}
                />
              </label>
            </div>
          )}

          {(localError || error) && (
            <p role="alert" className="mt-4 rounded-2xl bg-[#fdecea] p-3 text-sm text-[#b42318]">
              {localError || error}
            </p>
          )}
        </div>

        <div className="border-t border-[#f0f0f0] p-5">
          <button
            type="button"
            disabled={entries.length === 0 || busy}
            onClick={handleConfirmSubmit}
            className="hosp-btn-primary w-full"
          >
            {busy
              ? isAr
                ? 'جار إرسال الطلب'
                : 'Sending...'
              : addingToOrderNo
                ? isAr
                  ? 'إرسال الإضافة الآن'
                  : 'Send add-on now'
                : effectiveScheduleMode === 'later'
                  ? isAr
                    ? `تأكيد الجدولة (${scheduleTime})`
                    : `Confirm Schedule (${scheduleTime})`
                  : isAr
                    ? 'تأكيد وإرسال الطلب'
                    : 'Confirm & send order'}
          </button>
        </div>
      </div>
    </div>
  );
}

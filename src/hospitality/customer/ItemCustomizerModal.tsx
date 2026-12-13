import { useMemo, useState } from 'react';
import type { HospBootstrapItem } from '../../types/hospitality';
import { Armchair, Check, HospGlyph, MessageSquareText, Minus, Plus, X } from '../shared/HospIcons';
import { MenuItemMedia } from '../shared/MenuItemMedia';

export type HospLang = 'ar' | 'en';

export interface CartEntry {
  key: string;
  item: HospBootstrapItem;
  qty: number;
  modifierIds: string[];
  modifierLabelsAr: string[];
  modifierLabelsEn: string[];
  note: string;
  guestLabel: string;
}

interface Props {
  item: HospBootstrapItem;
  lang: HospLang;
  isMeetingRoom: boolean;
  stationClosedNotice?: string | null;
  initialEntry?: CartEntry | null;
  onAdd: (entry: CartEntry) => void;
  onClose: () => void;
}

export function ItemCustomizerModal({
  item,
  lang,
  isMeetingRoom,
  stationClosedNotice,
  initialEntry,
  onAdd,
  onClose,
}: Props) {
  const isAr = lang === 'ar';
  const locName = (r: { name_ar: string; name_en: string | null }) => (!isAr && r.name_en ? r.name_en : r.name_ar);

  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    const initialSet = new Set(initialEntry?.modifierIds ?? []);

    for (const g of item.modifier_groups) {
      const availMods = g.modifiers.filter(m => m.is_available !== false);
      const effMin = Math.min(g.min_select, availMods.length);

      if (initialEntry) {
        const restored = availMods.filter(m => initialSet.has(m.id)).map(m => m.id);
        if (restored.length >= effMin) {
          init[g.id] = restored.slice(0, g.max_select);
          continue;
        }
      }

      const defaults = availMods.filter(m => m.is_default).map(m => m.id);
      if (defaults.length >= effMin && defaults.length > 0) {
        init[g.id] = defaults.slice(0, g.max_select);
      } else if (effMin >= 1) {
        init[g.id] = availMods.slice(0, effMin).map(m => m.id);
      } else {
        init[g.id] = [];
      }
    }
    return init;
  });

  const [qty, setQty] = useState(initialEntry?.qty ?? 1);
  const [note, setNote] = useState(initialEntry?.note ?? '');
  const [guestLabel, setGuestLabel] = useState(initialEntry?.guestLabel ?? '');
  const [showSeatPicker, setShowSeatPicker] = useState(isMeetingRoom || Boolean(initialEntry?.guestLabel));

  const toggleModifier = (groupId: string, modId: string, effMinSelect: number, maxSelect: number) => {
    setSelectedByGroup(prev => {
      const cur = prev[groupId] ?? [];
      if (maxSelect === 1) {
        if (cur.includes(modId)) {
          return effMinSelect === 0 ? { ...prev, [groupId]: [] } : prev;
        }
        return { ...prev, [groupId]: [modId] };
      }
      if (cur.includes(modId)) {
        if (cur.length <= effMinSelect) return prev;
        return { ...prev, [groupId]: cur.filter(x => x !== modId) };
      }
      if (cur.length >= maxSelect) return prev;
      return { ...prev, [groupId]: [...cur, modId] };
    });
  };

  const valid = useMemo(
    () =>
      item.modifier_groups.every(g => {
        const availCount = g.modifiers.filter(m => m.is_available !== false).length;
        const effMin = Math.min(g.min_select, availCount);
        const count = (selectedByGroup[g.id] ?? []).length;
        return count >= effMin && count <= g.max_select;
      }),
    [item.modifier_groups, selectedByGroup]
  );

  const seatChips = isAr
    ? ['ضيف 1', 'ضيف 2', 'ضيف 3', 'مقعد 1', 'مقعد 2', 'مقعد 3', 'مقعد 4', 'مقعد 5', 'مقعد 6']
    : ['Guest 1', 'Guest 2', 'Guest 3', 'Seat 1', 'Seat 2', 'Seat 3', 'Seat 4', 'Seat 5', 'Seat 6'];

  const confirm = () => {
    if (!valid) return;
    const modifierIds: string[] = [];
    const modifierLabelsAr: string[] = [];
    const modifierLabelsEn: string[] = [];
    for (const g of item.modifier_groups) {
      const chosen = new Set(selectedByGroup[g.id] ?? []);
      for (const m of g.modifiers) {
        if (m.is_available !== false && chosen.has(m.id)) {
          modifierIds.push(m.id);
          modifierLabelsAr.push(m.name_ar);
          modifierLabelsEn.push(m.name_en || m.name_ar);
        }
      }
    }
    onAdd({
      key: initialEntry?.key ?? `${Date.now()}-${Math.random()}`,
      item,
      qty,
      modifierIds,
      modifierLabelsAr,
      modifierLabelsEn,
      note: note.trim(),
      guestLabel: guestLabel.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 md:items-center md:p-6"
      dir={isAr ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] bg-white">
        <div className="relative">
          <MenuItemMedia imageUrl={item.image_url} iconKey={item.icon_key} alt={locName(item)} className="max-h-56" />
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="absolute end-4 top-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#141414]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <h2 className="text-2xl font-semibold">{locName(item)}</h2>
          {item.description && <p className="mt-1 text-sm text-[#707070]">{item.description}</p>}

          {stationClosedNotice && (
            <div className="mt-3 rounded-2xl bg-[#fff4e5] px-4 py-2.5 text-xs font-semibold text-[#8a4b00]">
              {stationClosedNotice}
            </div>
          )}

          {item.modifier_groups.map(group => {
            if (group.modifiers.length === 0) return null;
            const availMods = group.modifiers.filter(m => m.is_available !== false);
            const effMin = Math.min(group.min_select, availMods.length);
            const chosen = selectedByGroup[group.id] ?? [];
            const selectionHint =
              effMin >= 1
                ? group.max_select > 1
                  ? isAr
                    ? `مطلوب (${effMin} إلى ${group.max_select})`
                    : `Required (${effMin}-${group.max_select})`
                  : isAr
                    ? 'مطلوب'
                    : 'Required'
                : group.max_select > 1
                  ? isAr
                    ? `اختياري (حتى ${group.max_select})`
                    : `Optional (up to ${group.max_select})`
                  : isAr
                    ? 'اختياري'
                    : 'Optional';

            return (
              <div key={group.id} className="mt-5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-sm font-semibold">{locName(group)}</span>
                  <span className="text-xs text-[#707070]">{selectionHint}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {group.modifiers.map(mod => {
                    const modAvail = mod.is_available !== false;
                    const active = modAvail && chosen.includes(mod.id);
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        disabled={!modAvail}
                        onClick={() => toggleModifier(group.id, mod.id, effMin, group.max_select)}
                        className={`inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition-colors ${
                          !modAvail
                            ? 'cursor-not-allowed bg-[#f3f3f3] text-[#adadad] line-through opacity-70'
                            : active
                              ? 'bg-[#141414] text-white'
                              : 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e8e8e8]'
                        }`}
                      >
                        {mod.icon_key ? <HospGlyph icon={mod.icon_key} className="h-4 w-4" /> : active && <Check className="h-4 w-4" />}
                        <span>{locName(mod)}</span>
                        {!modAvail && (
                          <span className="text-[11px] font-normal">({isAr ? 'نافد' : 'Out'})</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="mt-5">
            {!showSeatPicker ? (
              <button
                type="button"
                onClick={() => setShowSeatPicker(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-4 py-2 text-xs font-semibold text-[#141414]"
              >
                <Armchair className="h-3.5 w-3.5" />
                <span>{isAr ? 'تحديد اسم الضيف أو رقم المقعد (اختياري)' : 'Assign guest name or seat (optional)'}</span>
              </button>
            ) : (
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                  <Armchair className="h-4 w-4" />
                  <span>{isAr ? 'اسم الضيف أو رقم المقعد' : 'Guest name or seat number'}</span>
                </div>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {seatChips.map(chip => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setGuestLabel(guestLabel === chip ? '' : chip)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                        guestLabel === chip ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3]'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <input
                  className="hosp-input text-sm"
                  maxLength={60}
                  value={guestLabel}
                  onChange={e => setGuestLabel(e.target.value)}
                  placeholder={isAr ? 'مثال: مقعد 3 أو أ. عبدالله' : 'e.g. Seat 3 or Guest name'}
                />
              </div>
            )}
          </div>

          <div className="mt-5">
            <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
              <MessageSquareText className="h-4 w-4" />
              <span>{isAr ? 'ملاحظة خاصة على الصنف (اختياري)' : 'Special note (optional)'}</span>
            </div>
            <input
              className="hosp-input text-sm"
              maxLength={140}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder={isAr ? 'مثال: بدون رغوة، حار إضافي، ثلج قليل' : 'e.g. extra hot, light ice'}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-[#f0f0f0] bg-white p-5">
          <div className="flex items-center gap-3 rounded-full bg-[#f3f3f3] px-3 py-1.5">
            <button
              type="button"
              onClick={() => setQty(q => Math.max(1, q - 1))}
              aria-label={isAr ? 'إنقاص' : 'Decrease'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-8 text-center text-xl font-semibold">{qty}</span>
            <button
              type="button"
              onClick={() => setQty(q => Math.min(25, q + 1))}
              aria-label={isAr ? 'زيادة' : 'Increase'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <button type="button" disabled={!valid} onClick={confirm} className="hosp-btn-primary flex-1">
            {initialEntry
              ? isAr
                ? `حفظ التعديل (${qty})`
                : `Save changes (${qty})`
              : isAr
                ? `إضافة إلى الطلب (${qty})`
                : `Add to order (${qty})`}
          </button>
        </div>
      </div>
    </div>
  );
}

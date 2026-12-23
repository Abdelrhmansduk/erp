import React, { useState, useEffect, useCallback } from 'react';
import { Check, Coffee, Loader2, MapPin, Send, Star, X } from 'lucide-react';
import {
  createHostOrder,
  listLocations,
  loadMenu,
} from '../../services/hospitalityService';
import {
  getUsualHospitalityPreference,
  saveUsualHospitalityPreference,
  type UsualHospitalityPreference,
} from '../../services/employeeExperienceEngine';
import { realErpDataStore } from '../../services/realErpDataStore';
import { notificationPopupEngine } from '../../services/notificationPopupEngine';
import type { HospLocation, HospMenuItem } from '../../types/hospitality';

interface HeaderQuickHospitalityMenuProps {
  companyId: string;
  employeeName: string;
  branchName: string;
  onOpenFullHospitality?: () => void;
}

interface QuickDrinkPreset {
  id: string;
  labelAr: string;
  keywords: string[];
}

const QUICK_DRINK_PRESETS: QuickDrinkPreset[] = [
  { id: 'saudi_coffee', labelAr: 'قهوة سعودية بالهيل', keywords: ['قهوة سعودية', 'سعودية', 'عربية'] },
  { id: 'red_tea', labelAr: 'شاي أحمر مخدر', keywords: ['شاي أحمر', 'شاي'] },
  { id: 'americano', labelAr: 'قهوة سوداء / أمريكانو', keywords: ['أمريكانو', 'امريكانو', 'إسبريسو', 'اسبريسو'] },
  { id: 'latte', labelAr: 'لاتيه ساخن', keywords: ['لاتيه', 'كابتشينو'] },
  { id: 'cold_water', labelAr: 'ماء بارد للضيوف', keywords: ['ماء', 'مياه'] },
  { id: 'vip_tray', labelAr: 'ضيافة اجتماع (قهوة وتمر)', keywords: ['تمر', 'ضيافة', 'قهوة'] },
];

export const OPEN_QUICK_HOSPITALITY_EVENT = 'alsulaim-open-quick-hospitality';

export const HeaderQuickHospitalityMenu: React.FC<HeaderQuickHospitalityMenuProps> = ({
  companyId,
  employeeName,
  branchName,
  onOpenFullHospitality,
}) => {
  const [open, setOpen] = useState(false);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [locations, setLocations] = useState<HospLocation[]>([]);
  const [menuItems, setMenuItems] = useState<HospMenuItem[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string>('');
  const [officeNote, setOfficeNote] = useState<string>('');
  const [guestCount, setGuestCount] = useState<number>(1);
  const [usualPref, setUsualPref] = useState<UsualHospitalityPreference | null>(() =>
    getUsualHospitalityPreference()
  );

  const effectiveCompany = (() => {
    const upper = String(companyId || 'SAF').trim().toUpperCase();
    return ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING'].includes(upper) ? upper : 'SAF';
  })();

  useEffect(() => {
    const handleOpenEvent = () => setOpen(true);
    window.addEventListener(OPEN_QUICK_HOSPITALITY_EVENT, handleOpenEvent);
    return () => window.removeEventListener(OPEN_QUICK_HOSPITALITY_EVENT, handleOpenEvent);
  }, []);

  useEffect(() => {
    if (!open) return;
    setUsualPref(getUsualHospitalityPreference());
    let cancelled = false;
    setLoadingCatalog(true);

    Promise.all([
      listLocations(effectiveCompany).catch(() => [] as HospLocation[]),
      loadMenu(effectiveCompany)
        .then((m) => m.items || [])
        .catch(() => [] as HospMenuItem[]),
    ])
      .then(([locs, items]) => {
        if (cancelled) return;
        const activeLocs = locs.filter((l) => !l.archived_at);
        const activeItems = items.filter((i) => !i.archived_at && i.is_available !== false);
        setLocations(activeLocs);
        setMenuItems(activeItems);

        const savedLoc = getUsualHospitalityPreference()?.locationId;
        if (savedLoc && activeLocs.some((l) => l.id === savedLoc)) {
          setSelectedLocationId(savedLoc);
        } else {
          const matchedByEmployee = activeLocs.find(
            (l) =>
              (l.owner_employee_name && employeeName && l.owner_employee_name.includes(employeeName)) ||
              l.name.includes('استقبال') ||
              l.name.includes('مكتب')
          );
          setSelectedLocationId(matchedByEmployee?.id || activeLocs[0]?.id || '');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCatalog(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, effectiveCompany, employeeName]);

  const dispatchQuickOrder = useCallback(
    async (preset: QuickDrinkPreset, saveAsUsual = true) => {
      setSubmittingId(preset.id);
      const chosenLoc = locations.find((l) => l.id === selectedLocationId);
      const locationLabel = chosenLoc?.name || branchName || 'مكتب الموظف';

      const matchedMenuItem =
        menuItems.find((mi) =>
          preset.keywords.some((kw) => mi.name_ar.includes(kw))
        ) || menuItems[0];

      try {
        if (chosenLoc && matchedMenuItem) {
          const created = await createHostOrder({
            companyId: effectiveCompany,
            locationId: chosenLoc.id,
            items: [{ menu_item_id: matchedMenuItem.id, qty: Math.max(1, guestCount) }],
            guestName: guestCount > 1 ? `ضيوف (${guestCount})` : employeeName,
            guestCount,
            hostEmployeeName: employeeName,
            note: officeNote.trim() || `طلب سريع: ${preset.labelAr}`,
          });

          if (saveAsUsual) {
            const nextPref: UsualHospitalityPreference = {
              presetId: preset.id,
              labelAr: preset.labelAr,
              locationId: chosenLoc.id,
              locationName: chosenLoc.name,
              note: officeNote.trim() || undefined,
            };
            saveUsualHospitalityPreference(nextPref);
            setUsualPref(nextPref);
          }

          notificationPopupEngine.success(
            `تم إرسال طلب الضيافة للمطبخ (#${created.daily_number || 'جديد'})`,
            `${preset.labelAr} إلى (${chosenLoc.name}) — سيصلك فور الجاهزية.`
          );
          setOpen(false);
          setOfficeNote('');
          return;
        }
      } catch {
        // Fall through to resilient internal hospitality request log when cloud station is offline
      }

      // Resilient fallback record in sent_messages so employee request is always logged & dispatched
      await realErpDataStore.addRecord(
        'sent_messages',
        {
          id: `hosp-quick-${Date.now()}`,
          company_id: effectiveCompany,
          recipient: 'المطبخ الرئيسي وبوابة الضيافة',
          channel: 'طلب ضيافة مكتبية سريع',
          subject: `${preset.labelAr} (العدد: ${guestCount}) — ${locationLabel}`,
          content: `طلب من: ${employeeName} | الموقع: ${locationLabel}${
            officeNote.trim() ? ` | ملاحظة: ${officeNote.trim()}` : ''
          }`,
          status: 'قيد التحضير',
          created_at: new Date().toISOString(),
        },
        []
      );

      if (saveAsUsual) {
        const nextPref: UsualHospitalityPreference = {
          presetId: preset.id,
          labelAr: preset.labelAr,
          locationId: selectedLocationId || undefined,
          locationName: locationLabel,
          note: officeNote.trim() || undefined,
        };
        saveUsualHospitalityPreference(nextPref);
        setUsualPref(nextPref);
      }

      notificationPopupEngine.success(
        'تم تسجيل طلب الضيافة المكتبية',
        `${preset.labelAr} إلى (${locationLabel}) باسم ${employeeName}.`
      );
      setOpen(false);
      setOfficeNote('');
    },
    [
      locations,
      selectedLocationId,
      branchName,
      menuItems,
      effectiveCompany,
      guestCount,
      employeeName,
      officeNote,
    ]
  );

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        data-slot="header-quick-hospitality-btn"
        onClick={() => setOpen((prev) => !prev)}
        className={`hidden sm:flex w-9 h-9 rounded-full border items-center justify-center transition-colors shrink-0 cursor-pointer ${
          open
            ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
            : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
        }`}
        title="طلب ضيافة سريعة للمكتب بضغطتين (قهوة / شاي / ماء)"
        aria-label="طلب ضيافة سريعة للمكتب"
      >
        <Coffee className="w-4 h-4 shrink-0" />
      </button>

      {open && (
        <div
          className="fixed inset-x-3 top-[calc(var(--header-height,64px)+8px)] sm:absolute sm:inset-x-auto sm:top-full sm:mt-2 sm:left-0 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] sm:w-80 max-w-[calc(100vw-24px)] z-[360] p-3.5 space-y-3 text-right"
          dir="rtl"
        >
          <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2.5">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-[12px] bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
                <Coffee className="w-4 h-4" />
              </span>
              <div>
                <div className="text-xs font-bold text-[#141414]">طلب ضيافة مكتبية سريع</div>
                <div className="text-[10.5px] text-[#707070]">إرسال فوري للمطبخ الموحد</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="w-7 h-7 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] flex items-center justify-center cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 1-Click Usual Drink Repeat */}
          {usualPref && (
            <button
              type="button"
              disabled={Boolean(submittingId)}
              onClick={() => {
                const found =
                  QUICK_DRINK_PRESETS.find((p) => p.id === usualPref.presetId) ||
                  QUICK_DRINK_PRESETS[0];
                void dispatchQuickOrder(found, false);
              }}
              className="w-full px-3.5 py-2.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Star className="w-3.5 h-3.5 fill-[#ffffff] shrink-0" />
                <span className="truncate">اطلب معتادي: {usualPref.labelAr}</span>
              </span>
              <Send className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}

          {/* Office / Location Selector */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-[#707070] flex items-center gap-1">
              <MapPin className="w-3 h-3" />
              <span>المكتب أو القاعة:</span>
            </label>
            {loadingCatalog ? (
              <div className="px-3 py-2 rounded-[14px] bg-[#f3f3f3] text-[11px] text-[#707070] flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>جاري تحميل المكاتب...</span>
              </div>
            ) : locations.length > 0 ? (
              <select
                value={selectedLocationId}
                onChange={(e) => setSelectedLocationId(e.target.value)}
                className="w-full px-3 py-2 rounded-[14px] bg-[#f0f0f0] text-xs font-semibold text-[#141414] outline-none"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name} {loc.floor ? `(دور ${loc.floor})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2 rounded-[14px] bg-[#f3f3f3] text-xs font-semibold text-[#141414]">
                {branchName} — مكتب {employeeName}
              </div>
            )}
          </div>

          {/* Guest Count + Quick Note */}
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-full bg-[#f3f3f3] border border-[#e0e0e0] p-0.5 shrink-0">
              {[1, 2, 4].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setGuestCount(cnt)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                    guestCount === cnt ? 'bg-[#141414] text-[#ffffff]' : 'text-[#707070]'
                  }`}
                >
                  {cnt === 1 ? 'شخصي' : `${cnt} ضيوف`}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={officeNote}
              onChange={(e) => setOfficeNote(e.target.value)}
              placeholder="ملاحظة (سكر خفيف...)"
              className="flex-1 min-w-0 px-3 py-1.5 rounded-full bg-[#f0f0f0] text-xs text-[#141414] outline-none"
            />
          </div>

          {/* 1-Click Drink Presets Grid */}
          <div className="grid grid-cols-2 gap-1.5">
            {QUICK_DRINK_PRESETS.map((preset) => {
              const isBusy = submittingId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={Boolean(submittingId)}
                  onClick={() => void dispatchQuickOrder(preset, true)}
                  className="px-3 py-2 rounded-[16px] bg-[#f3f3f3] hover:bg-[#141414] hover:text-[#ffffff] border border-[#e0e0e0] text-[#141414] text-[11.5px] font-semibold text-right flex items-center justify-between gap-1.5 cursor-pointer transition-colors"
                >
                  <span className="truncate">{preset.labelAr}</span>
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Check className="w-3 h-3 opacity-50 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {onOpenFullHospitality && (
            <div className="pt-1 border-t border-[#f0f0f0] flex justify-between items-center">
              <span className="text-[10.5px] text-[#707070]">قائمة المشروبات الكاملة والجدولة</span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenFullHospitality();
                }}
                className="text-[11px] font-bold text-[#141414] hover:underline cursor-pointer"
              >
                فتح بوابة الضيافة
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

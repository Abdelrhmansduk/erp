import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  HospCompanySettings,
  HospLocation,
  HospMenuItem,
  HospModifier,
  HospModifierGroup,
  HospServiceRequestType,
  HospStation,
} from '../../types/hospitality';
import { AlertTriangle, Coffee, LockOpen, Plus, RefreshCw, Trash2 } from '../../hospitality/shared/HospIcons';
import { HospitalityLottie } from '../../hospitality/shared/HospitalityLottie';
import { hospErrorMessage, isStationOpen } from '../../hospitality/shared/hospitalityLogic';
import {
  createHostOrder,
  forceCloseOrder,
  listLiveAndRecentOrders,
  listLocations,
  listStations,
  loadMenu,
  setStationOpenModeAdmin,
  type HospLiveOrderRow,
} from '../../services/hospitalityService';
import { Button, Card, EmptyRow, Field, Notice, Pill, SelectInput, TextInput, type Feedback } from './HospUi';

interface Props {
  companyId: string;
  settings: HospCompanySettings;
  canManage: boolean;
}

const STATUS_LABELS: Record<string, string> = {
  scheduled: 'مجدول لاجتماع',
  new: 'جديد',
  preparing: 'قيد التحضير',
  ready: 'جاهز للتوصيل',
  out_for_delivery: 'في الطريق',
  delivered: 'تم التوصيل',
  cancel_requested: 'طلب إلغاء',
  cancelled: 'ملغى',
};

const SERVICE_LABELS_AR: Record<HospServiceRequestType, string> = {
  water_refill: 'طلب خدمة سريع: ماء ضيافة إضافي',
  napkins_utensils: 'طلب خدمة سريع: مناديل وأدوات',
  clear_table: 'طلب خدمة سريع: رفع صينية الضيافة',
  call_attendant: 'طلب خدمة سريع: استدعاء مضيف',
};

interface HostDraftLine {
  menu_item_id: string;
  name: string;
  qty: number;
  modifier_ids: string[];
  modifiers_label: string;
  item_note: string;
  guest_label: string;
}

export function LiveOperationsPanel({ companyId, settings, canManage }: Props) {
  const [orders, setOrders] = useState<HospLiveOrderRow[]>([]);
  const [locations, setLocations] = useState<HospLocation[]>([]);
  const [stations, setStations] = useState<HospStation[]>([]);
  const [menuItems, setMenuItems] = useState<HospMenuItem[]>([]);
  const [modGroups, setModGroups] = useState<HospModifierGroup[]>([]);
  const [modifiers, setModifiers] = useState<HospModifier[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [hostOpen, setHostOpen] = useState(false);

  // Host order form state
  const [locationId, setLocationId] = useState('');
  const [guestName, setGuestName] = useState('');
  const [hostName, setHostName] = useState('');
  const [note, setNote] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [selectedQty, setSelectedQty] = useState(1);
  const [itemNote, setItemNote] = useState('');
  const [guestLabel, setGuestLabel] = useState('');
  const [selectedModByGroup, setSelectedModByGroup] = useState<Record<string, string[]>>({});
  const [draftLines, setDraftLines] = useState<HostDraftLine[]>([]);

  const computeDefaultModsForItem = useCallback(
    (itemId: string, groupsList: HospModifierGroup[], modsList: HospModifier[]): Record<string, string[]> => {
      const next: Record<string, string[]> = {};
      for (const g of groupsList.filter(x => x.menu_item_id === itemId)) {
        const avail = modsList.filter(m => m.group_id === g.id && !m.archived_at && m.is_available !== false);
        const effMin = Math.min(g.min_select, avail.length);
        const defs = avail.filter(m => m.is_default).map(m => m.id);
        if (defs.length >= effMin && defs.length > 0) {
          next[g.id] = defs.slice(0, g.max_select);
        } else if (effMin >= 1) {
          next[g.id] = avail.slice(0, effMin).map(m => m.id);
        } else {
          next[g.id] = [];
        }
      }
      return next;
    },
    []
  );

  const load = useCallback(async () => {
    try {
      const [ords, locs, sts, menu] = await Promise.all([
        listLiveAndRecentOrders(companyId, 60),
        listLocations(companyId),
        listStations(companyId),
        loadMenu(companyId),
      ]);
      setOrders(ords);
      const activeLocs = locs.filter(l => !l.archived_at);
      setLocations(activeLocs);
      setStations(sts.filter(s => !s.archived_at));
      const activeItems = menu.items.filter(i => !i.archived_at && i.is_available);
      setMenuItems(activeItems);
      setModGroups(menu.groups);
      setModifiers(menu.modifiers);
      setLocationId(prev => prev || activeLocs[0]?.id || '');
      setSelectedItemId(prev => {
        const nextId = prev && activeItems.some(a => a.id === prev) ? prev : activeItems[0]?.id || '';
        if (nextId && nextId !== prev) {
          setSelectedModByGroup(computeDefaultModsForItem(nextId, menu.groups, menu.modifiers));
        }
        return nextId;
      });
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  }, [companyId, computeDefaultModsForItem]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(id);
  }, [load]);

  const handleSelectHostItem = (itemId: string) => {
    setSelectedItemId(itemId);
    setSelectedModByGroup(computeDefaultModsForItem(itemId, modGroups, modifiers));
  };

  const toggleHostModifier = (group: HospModifierGroup, modId: string) => {
    const availCount = modifiers.filter(m => m.group_id === group.id && !m.archived_at && m.is_available !== false).length;
    const effMin = Math.min(group.min_select, availCount);
    setSelectedModByGroup(prev => {
      const cur = prev[group.id] ?? [];
      if (group.max_select === 1) {
        if (cur.includes(modId)) {
          return effMin === 0 ? { ...prev, [group.id]: [] } : prev;
        }
        return { ...prev, [group.id]: [modId] };
      }
      if (cur.includes(modId)) {
        if (cur.length <= effMin) return prev;
        return { ...prev, [group.id]: cur.filter(x => x !== modId) };
      }
      if (cur.length >= group.max_select) return prev;
      return { ...prev, [group.id]: [...cur, modId] };
    });
  };

  const locName = (id: string) => locations.find(l => l.id === id)?.name ?? 'مكان';

  const openOrders = useMemo(
    () => orders.filter(o => o.status !== 'delivered' && o.status !== 'cancelled'),
    [orders]
  );

  const closedStations = useMemo(
    () => stations.filter(s => !isStationOpen(s.opening_hours, new Date(), settings.timezone)),
    [stations, settings.timezone]
  );

  const stuckThresholdMs = (settings.stuck_order_minutes || 15) * 60_000;
  const now = Date.now();
  const stuckOrders = openOrders.filter(o => o.status !== 'scheduled' && now - Date.parse(o.created_at) >= stuckThresholdMs);

  const currentItemGroups = useMemo(
    () => modGroups.filter(g => g.menu_item_id === selectedItemId),
    [modGroups, selectedItemId]
  );

  const addDraftLine = () => {
    const mi = menuItems.find(i => i.id === selectedItemId);
    if (!mi) return;
    const chosenIds: string[] = [];
    const chosenLabels: string[] = [];
    for (const g of currentItemGroups) {
      const groupChosen = new Set(selectedModByGroup[g.id] ?? []);
      const avail = modifiers.filter(m => m.group_id === g.id && !m.archived_at && m.is_available !== false);
      const effMin = Math.min(g.min_select, avail.length);
      if (groupChosen.size < effMin) {
        setFeedback({ tone: 'error', text: `يرجى اختيار "${g.name_ar}" للصنف قبل الإضافة.` });
        return;
      }
      for (const m of avail) {
        if (groupChosen.has(m.id)) {
          chosenIds.push(m.id);
          chosenLabels.push(m.name_ar);
        }
      }
    }
    setDraftLines(prev => [
      ...prev,
      {
        menu_item_id: mi.id,
        name: mi.name_ar,
        qty: Math.max(1, selectedQty),
        modifier_ids: chosenIds,
        modifiers_label: chosenLabels.join(' - '),
        item_note: itemNote.trim(),
        guest_label: guestLabel.trim(),
      },
    ]);
    setSelectedQty(1);
    setItemNote('');
    setGuestLabel('');
  };

  const submitHost = async () => {
    if (!locationId || draftLines.length === 0) {
      setFeedback({ tone: 'error', text: 'اختر المكان وأضف صنفا واحدا على الأقل.' });
      return;
    }
    setFeedback(null);
    try {
      const created = await createHostOrder({
        companyId,
        locationId,
        items: draftLines.map(l => ({
          menu_item_id: l.menu_item_id,
          qty: l.qty,
          modifier_ids: l.modifier_ids,
          note: l.item_note || null,
          guest_label: l.guest_label || null,
        })),
        guestName: guestName.trim() || undefined,
        hostEmployeeName: hostName.trim() || undefined,
        note: note.trim() || undefined,
      });
      setDraftLines([]);
      setGuestName('');
      setNote('');
      setHostOpen(false);
      setFeedback({ tone: 'success', text: `تم إرسال طلب الضيافة رقم #${created.daily_number} إلى الأقسام فورا.` });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  const handleOpenAllClosedStations = async () => {
    setFeedback(null);
    try {
      await Promise.all(closedStations.map(st => setStationOpenModeAdmin(st, 'force_open', settings.timezone)));
      setFeedback({ tone: 'success', text: 'تم فتح جميع الأقسام المغلقة لاستقبال طلبات الزوار فورا.' });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  const handleForceClose = async (orderId: string, action: 'deliver' | 'cancel') => {
    setFeedback(null);
    try {
      await forceCloseOrder(orderId, action, 'إغلاق إداري من المتابعة الحية');
      setFeedback({ tone: 'success', text: action === 'deliver' ? 'تم ختم الطلب كمسلَّم.' : 'تم إلغاء الطلب.' });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      {closedStations.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#fff4e5] px-4 py-3 text-sm text-[#8a4b00]">
          <span className="font-semibold">
            تنبيه الدوام: القسم ({closedStations.map(s => s.name).join('، ')}) مغلق حاليا أمام الطلبات الفورية للزوار.
          </span>
          {canManage && (
            <Button onClick={() => void handleOpenAllClosedStations()}>
              <LockOpen className="h-4 w-4" />
              فتح الأقسام المغلقة الآن
            </Button>
          )}
        </div>
      )}

      {stuckOrders.length > 0 && (
        <div className="flex items-center gap-2 rounded-2xl bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b42318]">
          <AlertTriangle className="h-5 w-5" />
          <span>
            يوجد {stuckOrders.length} طلب تجاوز مهلة التحضير ({settings.stuck_order_minutes} دقيقة) بدون إغلاق.
          </span>
        </div>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">المتابعة الحية للطلبات ({openOrders.length} نشط)</h3>
          <p className="text-xs text-[#707070]">مراقبة الطلبات المفتوحة أو إرسال طلب ضيافة مخصص نيابة عن زائر أو قاعة اجتماعات.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="soft" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" />
            تحديث
          </Button>
          {canManage && (
            <Button onClick={() => setHostOpen(v => !v)}>
              <Coffee className="h-4 w-4" />
              {hostOpen ? 'إغلاق نموذج الطلب' : 'طلب ضيافة نيابة عن زائر'}
            </Button>
          )}
        </div>
      </Card>

      {hostOpen && canManage && (
        <Card className="bg-[#fafafa]">
          <h4 className="mb-3 text-sm font-semibold">إرسال طلب ضيافة مباشر إلى الكوفي بار / المطبخ (مع التخصيص الكامل)</h4>
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="المكتب / القاعة">
              <SelectInput value={locationId} onChange={e => setLocationId(e.target.value)}>
                <option value="">اختر المكان</option>
                {locations.map(l => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="اسم الضيف (اختياري)">
              <TextInput value={guestName} onChange={e => setGuestName(e.target.value)} placeholder="مثال: أ. محمد" />
            </Field>
            <Field label="الموظف المستضيف (اختياري)">
              <TextInput value={hostName} onChange={e => setHostName(e.target.value)} />
            </Field>
            <Field label="ملاحظة عامة على الطلب (اختياري)">
              <TextInput value={note} onChange={e => setNote(e.target.value)} />
            </Field>
          </div>

          <div className="mt-3 grid gap-2 md:grid-cols-5">
            <SelectInput value={selectedItemId} onChange={e => handleSelectHostItem(e.target.value)}>
              {menuItems.map(mi => (
                <option key={mi.id} value={mi.id}>
                  {mi.name_ar}
                </option>
              ))}
            </SelectInput>
            <TextInput
              type="number"
              min={1}
              max={50}
              value={selectedQty}
              onChange={e => setSelectedQty(Number(e.target.value))}
              placeholder="الكمية"
            />
            <TextInput
              value={guestLabel}
              onChange={e => setGuestLabel(e.target.value)}
              placeholder="المقعد / الضيف (اختياري)"
            />
            <TextInput
              value={itemNote}
              onChange={e => setItemNote(e.target.value)}
              placeholder="ملاحظة للصنف (اختياري)"
            />
            <Button variant="soft" onClick={addDraftLine}>
              <Plus className="h-4 w-4" />
              إضافة للقائمة
            </Button>
          </div>

          {currentItemGroups.length > 0 && (
            <div className="mt-3 flex flex-col gap-2 rounded-2xl bg-white p-3">
              {currentItemGroups.map(g => {
                const availMods = modifiers.filter(m => m.group_id === g.id && !m.archived_at && m.is_available !== false);
                if (availMods.length === 0) return null;
                const chosen = selectedModByGroup[g.id] ?? [];
                return (
                  <div key={g.id} className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="min-w-24 font-semibold text-[#707070]">{g.name_ar}:</span>
                    {availMods.map(m => {
                      const active = chosen.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleHostModifier(g, m.id)}
                          className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                            active ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414]'
                          }`}
                        >
                          {m.name_ar}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}

          {draftLines.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {draftLines.map((l, idx) => (
                <span key={idx} className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold">
                  <span>
                    {l.qty}x {l.name}
                    {l.modifiers_label ? ` (${l.modifiers_label})` : ''}
                    {l.guest_label ? ` [${l.guest_label}]` : ''}
                    {l.item_note ? ` - ${l.item_note}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraftLines(prev => prev.filter((_, i) => i !== idx))}
                    className="text-[#b42318]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
              <Button onClick={() => void submitHost()}>إرسال الطلب الآن</Button>
            </div>
          )}
        </Card>
      )}

      <Card>
        <h3 className="mb-3 text-base font-semibold">آخر الطلبات ({orders.length})</h3>
        {orders.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[#f3f3f3]/60 py-8 text-center">
            <HospitalityLottie scene="espresso" className="mb-2 h-32 w-48" />
            <EmptyRow>لا توجد طلبات مسجلة لهذه الشركة بعد.</EmptyRow>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                  <th className="py-2 font-semibold">#</th>
                  <th className="py-2 font-semibold">المكتب والجهاز المرسل</th>
                  <th className="py-2 font-semibold">الضيف</th>
                  <th className="py-2 font-semibold">الأصناف / الخدمة</th>
                  <th className="py-2 font-semibold">الحالة</th>
                  <th className="py-2 font-semibold">الوقت</th>
                  {canManage && <th className="py-2 font-semibold">تحكم</th>}
                </tr>
              </thead>
              <tbody>
                {orders.map(o => {
                  const isOpen = o.status !== 'delivered' && o.status !== 'cancelled';
                  const isStuck = isOpen && o.status !== 'scheduled' && now - Date.parse(o.created_at) >= stuckThresholdMs;
                  const summaryText =
                    o.order_kind === 'service' && o.service_type
                      ? SERVICE_LABELS_AR[o.service_type] ?? o.service_type
                      : o.items.map(i => `${i.qty}x ${i.name_snapshot}`).join('، ') || '-';
                  return (
                    <tr key={o.id} className="border-b border-[#f0f0f0]">
                      <td className="py-3 font-semibold">#{o.daily_number}</td>
                      <td className="py-3">
                        <div className="font-semibold text-[#141414]">{locName(o.location_id)}</div>
                        {o.device_name && (
                          <div className="mt-0.5 text-[11px] font-medium text-[#707070]">
                            الجهاز: {o.device_name}
                          </div>
                        )}
                      </td>
                      <td className="py-3 text-[#707070]">{o.guest_name_snapshot || '-'}</td>
                      <td className="py-3 text-xs">{summaryText}</td>
                      <td className="py-3">
                        <Pill
                          tone={
                            isStuck || o.status === 'cancelled'
                              ? 'bad'
                              : o.status === 'delivered'
                                ? 'ok'
                                : o.status === 'ready' || o.status === 'out_for_delivery'
                                  ? 'warn'
                                  : 'neutral'
                          }
                        >
                          {STATUS_LABELS[o.status] ?? o.status}
                          {isStuck ? ' (متأخر)' : ''}
                        </Pill>
                      </td>
                      <td className="py-3 text-xs text-[#707070]">
                        {new Date(o.created_at).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      {canManage && (
                        <td className="py-3">
                          {isOpen && (
                            <div className="flex gap-1.5">
                              <Button variant="soft" onClick={() => void handleForceClose(o.id, 'deliver')}>
                                تم التسليم
                              </Button>
                              <Button variant="danger" onClick={() => void handleForceClose(o.id, 'cancel')}>
                                إلغاء
                              </Button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

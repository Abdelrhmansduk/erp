import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  HospCompanySettings,
  HospLocation,
  HospMenuItem,
  HospModifier,
  HospModifierGroup,
  HospServiceRequestType,
  HospStation,
} from '../../types/hospitality';
import {
  AlertTriangle,
  Clock,
  Coffee,
  LockOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  getHospCompanyShortLabel,
} from '../../hospitality/shared/HospIcons';
import { HospitalityLottie } from '../../hospitality/shared/HospitalityLottie';
import {
  formatDurationBetweenAr,
  formatHospitalityTimestamp,
} from '../../hospitality/shared/hospitalityDateTime';
import { hospErrorMessage, isStationOpen } from '../../hospitality/shared/hospitalityLogic';
import { hospSounds, unlockHospitalityAudio } from '../../hospitality/shared/soundEngine';
import {
  createHostOrder,
  deleteOrdersAdmin,
  forceCloseOrder,
  listAllStations,
  listLiveAndRecentOrders,
  listLocations,
  listStations,
  loadMenu,
  setStationOpenModeAdmin,
  type HospLiveOrderRow,
} from '../../services/hospitalityService';
import {
  BulkSelectionBar,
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

const ITEM_STATUS_LABELS: Record<string, string> = {
  new: 'بانتظار التحضير',
  preparing: 'قيد التحضير',
  ready: 'جاهز',
  unavailable: 'معتذر عنه (نافد)',
  cancelled: 'ملغى',
};

const SERVICE_LABELS_AR: Record<HospServiceRequestType, string> = {
  water_refill: 'طلب خدمة سريع: ماء ضيافة إضافي',
  napkins_utensils: 'طلب خدمة سريع: مناديل وأدوات',
  clear_table: 'طلب خدمة سريع: رفع صينية الضيافة',
  call_attendant: 'طلب خدمة سريع: استدعاء مضيف',
};

type StatusFilter = 'all' | 'active' | 'stuck' | 'scheduled' | 'delivered' | 'cancelled';
type KindFilter = 'all' | 'order' | 'service';
type DatePreset = 'all' | 'today' | 'yesterday' | 'week' | 'month';

interface HostDraftLine {
  menu_item_id: string;
  name: string;
  qty: number;
  modifier_ids: string[];
  modifiers_label: string;
  item_note: string;
  guest_label: string;
}

interface VipBundlePreset {
  key: string;
  labelAr: string;
  guestCountLabel: string;
  items: Array<{ matchKeywords: string[]; fallbackIcon?: string; qty: number; note?: string }>;
}

const VIP_MEETING_BUNDLES: VipBundlePreset[] = [
  {
    key: 'saudi_welcome_vip',
    labelAr: 'ضيافة مكتب سريعة (قهوة سعودية + تمر + ماء)',
    guestCountLabel: 'ضيف تنفيذي',
    items: [
      { matchKeywords: ['قهوة سعودية', 'saudi'], fallbackIcon: 'saudi_coffee', qty: 1 },
      { matchKeywords: ['تمر', 'خلاص', 'سكري'], fallbackIcon: 'sweets_dates', qty: 1 },
      { matchKeywords: ['ماء', 'مياه', 'water'], fallbackIcon: 'water_juice', qty: 2 },
    ],
  },
  {
    key: 'exec_meeting_5',
    labelAr: 'باقة اجتماع تنفيذي (5 ضيوف)',
    guestCountLabel: 'اجتماع 5 ضيوف',
    items: [
      { matchKeywords: ['قهوة سعودية', 'saudi'], fallbackIcon: 'saudi_coffee', qty: 2, note: 'تقديم دلة اجتماع' },
      { matchKeywords: ['تمر', 'خلاص', 'سكري'], fallbackIcon: 'sweets_dates', qty: 2 },
      { matchKeywords: ['شاي', 'نعناع'], fallbackIcon: 'tea_herbs', qty: 3 },
      { matchKeywords: ['ماء', 'مياه', 'water'], fallbackIcon: 'water_juice', qty: 5 },
    ],
  },
  {
    key: 'board_meeting_10',
    labelAr: 'باقة مجلس إدارة متكاملة (10 ضيوف)',
    guestCountLabel: 'اجتماع مجلس الإدارة (10 ضيوف)',
    items: [
      { matchKeywords: ['قهوة سعودية', 'saudi'], fallbackIcon: 'saudi_coffee', qty: 3, note: 'تقديم ضيافة رسمية' },
      { matchKeywords: ['تمر', 'خلاص', 'سكري'], fallbackIcon: 'sweets_dates', qty: 3 },
      { matchKeywords: ['ساندوتش', 'مخبوزات', 'كرواسون'], fallbackIcon: 'light_bites', qty: 4 },
      { matchKeywords: ['شاي', 'كرك', 'نعناع'], fallbackIcon: 'tea_herbs', qty: 5 },
      { matchKeywords: ['ماء', 'مياه', 'water'], fallbackIcon: 'water_juice', qty: 10 },
    ],
  },
];

function riyadhDateStr(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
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
  const [now, setNow] = useState(() => Date.now());

  // Filtering, search, limit & selection state
  const [groupKitchenScope, setGroupKitchenScope] = useState<boolean>(true);
  const [fetchLimit, setFetchLimit] = useState<number>(150);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [filterLocationId, setFilterLocationId] = useState('');
  const [filterDeviceName, setFilterDeviceName] = useState('');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [slaAudioEnabled, setSlaAudioEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kas-hosp-admin-sla-chime') === '1';
    } catch {
      return false;
    }
  });
  const alertedStuckIdsRef = useRef<Set<string>>(new Set());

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
      const [ords, locs, sts, allSts, menu] = await Promise.all([
        listLiveAndRecentOrders(groupKitchenScope ? 'ALL' : companyId, fetchLimit),
        listLocations(companyId),
        listStations(companyId),
        listAllStations().catch(() => [] as HospStation[]),
        loadMenu(companyId),
      ]);
      setOrders(ords);
      setNow(Date.now());
      setLocations(locs);
      setStations((allSts.length > 0 ? allSts : sts).filter(s => !s.archived_at));
      const activeLocs = locs.filter(l => !l.archived_at);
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
      setSelectedIds(prev => prev.filter(id => ords.some(o => o.id === id)));
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  }, [companyId, groupKitchenScope, fetchLimit, computeDefaultModsForItem]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(id);
  }, [load]);

  const activeLocations = useMemo(() => locations.filter(l => !l.archived_at), [locations]);
  const locObj = useCallback((id: string) => locations.find(l => l.id === id), [locations]);
  const locName = useCallback(
    (id: string, fallbackName?: string | null) => {
      const l = locObj(id);
      if (l) return l.floor ? `${l.name} (طابق ${l.floor})` : l.name;
      return fallbackName || 'مكان مؤرشف';
    },
    [locObj]
  );
  const stationName = useCallback((id?: string) => stations.find(s => s.id === id)?.name ?? '-', [stations]);

  const stuckThresholdMs = (settings.stuck_order_minutes || 15) * 60_000;
  const isOrderOpen = useCallback((o: HospLiveOrderRow) => o.status !== 'delivered' && o.status !== 'cancelled', []);
  const isOrderStuck = useCallback(
    (o: HospLiveOrderRow) => isOrderOpen(o) && o.status !== 'scheduled' && now - Date.parse(o.created_at) >= stuckThresholdMs,
    [isOrderOpen, now, stuckThresholdMs]
  );

  const openOrders = useMemo(() => orders.filter(isOrderOpen), [orders, isOrderOpen]);
  const stuckOrders = useMemo(() => orders.filter(isOrderStuck), [orders, isOrderStuck]);
  const cancelledCount = useMemo(() => orders.filter(o => o.status === 'cancelled').length, [orders]);
  const scheduledCount = useMemo(() => orders.filter(o => o.status === 'scheduled').length, [orders]);
  const deliveredCount = useMemo(() => orders.filter(o => o.status === 'delivered').length, [orders]);

  // Admin SLA breach gentle chime when enabled and a new stuck order appears
  useEffect(() => {
    if (!slaAudioEnabled || stuckOrders.length === 0) return;
    let hasNewBreach = false;
    for (const st of stuckOrders) {
      if (!alertedStuckIdsRef.current.has(st.id)) {
        alertedStuckIdsRef.current.add(st.id);
        hasNewBreach = true;
      }
    }
    if (hasNewBreach) {
      hospSounds.attentionRingBurst(false);
    }
  }, [slaAudioEnabled, stuckOrders]);

  const toggleSlaAudio = () => {
    const next = !slaAudioEnabled;
    setSlaAudioEnabled(next);
    try {
      localStorage.setItem('kas-hosp-admin-sla-chime', next ? '1' : '0');
    } catch {
      // ignore
    }
    if (next) {
      unlockHospitalityAudio();
      hospSounds.orderArriving();
    }
  };

  const distinctDevices = useMemo(() => {
    const names = new Set<string>();
    for (const o of orders) {
      if (o.device_name) names.add(o.device_name);
    }
    return [...names].sort();
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayStr = riyadhDateStr(0);
    const yesterdayStr = riyadhDateStr(-1);
    const weekAgoStr = riyadhDateStr(-7);
    const monthStartStr = `${todayStr.slice(0, 7)}-01`;

    return orders.filter(o => {
      if (statusFilter === 'active' && !isOrderOpen(o)) return false;
      if (statusFilter === 'stuck' && !isOrderStuck(o)) return false;
      if (statusFilter === 'scheduled' && o.status !== 'scheduled') return false;
      if (statusFilter === 'delivered' && o.status !== 'delivered') return false;
      if (statusFilter === 'cancelled' && o.status !== 'cancelled') return false;

      const okind = o.order_kind ?? 'order';
      if (kindFilter !== 'all' && okind !== kindFilter) return false;
      if (filterLocationId && o.location_id !== filterLocationId) return false;
      if (filterDeviceName && (o.device_name ?? '') !== filterDeviceName) return false;

      if (datePreset === 'today' && o.business_date !== todayStr) return false;
      if (datePreset === 'yesterday' && o.business_date !== yesterdayStr) return false;
      if (datePreset === 'week' && o.business_date < weekAgoStr) return false;
      if (datePreset === 'month' && o.business_date < monthStartStr) return false;

      if (q) {
        const numMatch = `#${o.daily_number}` === q || String(o.daily_number) === q.replace(/^#/, '');
        if (numMatch) return true;
        const locText = locName(o.location_id, o.location_name).toLowerCase();
        const compText = `${o.company_id ?? ''} ${getHospCompanyShortLabel(o.company_id) ?? ''}`.toLowerCase();
        const devText = (o.device_name ?? '').toLowerCase();
        const guestText = (o.guest_name_snapshot ?? '').toLowerCase();
        const itemsText = o.items.map(i => i.name_snapshot.toLowerCase()).join(' ');
        const srvText = o.service_type ? (SERVICE_LABELS_AR[o.service_type] ?? '').toLowerCase() : '';
        return (
          locText.includes(q) ||
          compText.includes(q) ||
          devText.includes(q) ||
          guestText.includes(q) ||
          itemsText.includes(q) ||
          srvText.includes(q) ||
          (o.note ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [
    orders,
    searchQuery,
    statusFilter,
    kindFilter,
    filterLocationId,
    filterDeviceName,
    datePreset,
    isOrderOpen,
    isOrderStuck,
    locName,
  ]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    statusFilter !== 'all' ||
    kindFilter !== 'all' ||
    Boolean(filterLocationId) ||
    Boolean(filterDeviceName) ||
    datePreset !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setKindFilter('all');
    setFilterLocationId('');
    setFilterDeviceName('');
    setDatePreset('all');
  };

  const closedStations = useMemo(
    () => stations.filter(s => !isStationOpen(s.opening_hours, new Date(), settings.timezone)),
    [stations, settings.timezone]
  );

  const currentItemGroups = useMemo(
    () => modGroups.filter(g => g.menu_item_id === selectedItemId),
    [modGroups, selectedItemId]
  );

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

  const applyVipMeetingBundle = (bundle: VipBundlePreset) => {
    if (menuItems.length === 0) {
      setFeedback({ tone: 'error', text: 'لا توجد أصناف متاحة حاليا في المنيو لتجهيز الباقة.' });
      return;
    }
    const lines: HostDraftLine[] = [];
    for (const spec of bundle.items) {
      const match =
        menuItems.find(mi => spec.matchKeywords.some(kw => mi.name_ar.toLowerCase().includes(kw) || (mi.name_en ?? '').toLowerCase().includes(kw))) ??
        (spec.fallbackIcon ? menuItems.find(mi => mi.icon_key === spec.fallbackIcon) : undefined);
      if (!match) continue;
      const defMap = computeDefaultModsForItem(match.id, modGroups, modifiers);
      const chosenIds = Object.values(defMap).flat();
      const chosenLabels = modifiers.filter(m => chosenIds.includes(m.id)).map(m => m.name_ar);
      lines.push({
        menu_item_id: match.id,
        name: match.name_ar,
        qty: spec.qty,
        modifier_ids: chosenIds,
        modifiers_label: chosenLabels.join(' - '),
        item_note: spec.note ?? '',
        guest_label: '',
      });
    }
    if (lines.length === 0) {
      setFeedback({ tone: 'error', text: 'لم يتم العثور على أصناف مطابقة لهذه الباقة في منيو الشركة الحالي.' });
      return;
    }
    setDraftLines(lines);
    if (!guestName.trim()) setGuestName(bundle.guestCountLabel);
    setFeedback({ tone: 'info', text: `تمت تعبئة "${bundle.labelAr}" (${lines.length} أصناف). اختر القاعة أو المكتب ثم اضغط إرسال الطلب.` });
  };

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

  const handleBulkClose = async (action: 'deliver' | 'cancel') => {
    const openSelected = orders.filter(o => selectedIds.includes(o.id) && isOrderOpen(o));
    if (openSelected.length === 0) {
      setFeedback({ tone: 'info', text: 'لا توجد طلبات مفتوحة ضمن العناصر المحددة.' });
      return;
    }
    if (!window.confirm(`تأكيد ${action === 'deliver' ? 'ختم كمسلم' : 'إلغاء'} لعدد (${openSelected.length}) طلب مفتوح؟`)) return;
    setFeedback(null);
    try {
      for (const ord of openSelected) {
        await forceCloseOrder(ord.id, action, 'إجراء جماعي من المتابعة الحية');
      }
      setSelectedIds([]);
      setFeedback({
        tone: 'success',
        text: `تم ${action === 'deliver' ? 'ختم التسليم' : 'الإلغاء'} لعدد (${openSelected.length}) طلب بنجاح.`,
      });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  const handleDeleteOrders = async (
    mode: 'selected' | 'purge_cancelled' | 'purge_unposted_all',
    ids?: string[]
  ) => {
    if (mode === 'selected') {
      const targets = ids ?? selectedIds;
      if (targets.length === 0) return;
      if (
        !window.confirm(
          `حذف (${targets.length}) طلب نهائيا من السجلات والتقارير؟ لا يمكن التراجع عن الحذف (يمنع النظام حذف أي طلب مرحل ماليا).`
        )
      ) {
        return;
      }
      setFeedback(null);
      try {
        const byComp = new Map<string, string[]>();
        for (const tid of targets) {
          const ord = orders.find(o => o.id === tid);
          const comp = ord?.company_id || companyId;
          byComp.set(comp, [...(byComp.get(comp) ?? []), tid]);
        }
        let deletedTotal = 0;
        for (const [comp, idsForComp] of byComp.entries()) {
          const res = await deleteOrdersAdmin(comp, 'selected', idsForComp);
          deletedTotal += res.deleted_count;
        }
        setSelectedIds(prev => prev.filter(x => !targets.includes(x)));
        setFeedback({ tone: 'success', text: `تم حذف (${deletedTotal}) طلب نهائيا.` });
        await load();
      } catch (e) {
        setFeedback({ tone: 'error', text: hospErrorMessage(e) });
      }
      return;
    }

    if (mode === 'purge_cancelled') {
      if (!window.confirm('تصفية وحذف جميع الطلبات الملغاة لهذه الشركة نهائيا؟')) return;
      setFeedback(null);
      try {
        const res = await deleteOrdersAdmin(companyId, 'purge_cancelled');
        setFeedback({
          tone: 'success',
          text: `تمت تصفية وحذف (${res.deleted_count}) طلب ملغى.${res.skipped_posted_count > 0 ? ` (تم استثناء ${res.skipped_posted_count} في أشهر مرحلة ماليا)` : ''}`,
        });
        await load();
      } catch (e) {
        setFeedback({ tone: 'error', text: hospErrorMessage(e) });
      }
      return;
    }

    const confirmWord = window.prompt(
      `تحذير: سيتم تصفية وحذف جميع طلبات الشركة (${companyId}) غير المرحلة ماليا وإعادة ترقيم الطلبات اليومية من #1.\nللتأكيد اكتب رمز الشركة (${companyId}):`,
      ''
    );
    if (!confirmWord || confirmWord.trim().toUpperCase() !== companyId.toUpperCase()) return;
    setFeedback(null);
    try {
      const res = await deleteOrdersAdmin(companyId, 'purge_unposted_all');
      setSelectedIds([]);
      setFeedback({
        tone: 'success',
        text: `تمت تصفية (${res.deleted_count}) طلب تجريبي غير مرحل وإعادة ضبط عداد الطلبات اليومي.`,
      });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const allVisibleSelected =
    filteredOrders.length > 0 && filteredOrders.every(o => selectedIds.includes(o.id));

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
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b42318]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5" />
            <span>
              يوجد {stuckOrders.length} طلب تجاوز مهلة التحضير ({settings.stuck_order_minutes} دقيقة) بدون إغلاق.
            </span>
          </div>
          <Button variant="outline" className="bg-white text-xs" onClick={() => setStatusFilter('stuck')}>
            عرض المتأخر فقط
          </Button>
        </div>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">
            المتابعة الحية وسجل الطلبات التفصيلي ({openOrders.length} نشط / {orders.length} محمل)
          </h3>
          <p className="text-xs text-[#707070]">
            مراقبة الطلبات بالتاريخ والوقت التفصيلي والخط الزمني للمراحل، مع الفلترة والحذف وتصفية الطلبات التجريبية.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-[#f3f3f3] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setGroupKitchenScope(true)}
              className={`rounded-full px-3 py-1.5 transition-colors ${
                groupKitchenScope ? 'bg-[#141414] text-white' : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              المطبخ الموحّد (كل الشركات)
            </button>
            <button
              type="button"
              onClick={() => setGroupKitchenScope(false)}
              className={`rounded-full px-3 py-1.5 transition-colors ${
                !groupKitchenScope ? 'bg-[#141414] text-white' : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              {getHospCompanyShortLabel(companyId) ?? companyId} فقط
            </button>
          </div>
          <Button variant="soft" onClick={toggleSlaAudio} title="تنبيه صوتي للمشرف عند تجاوز طلب مهلة التأخير">
            {slaAudioEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            {slaAudioEnabled ? 'جرس تأخير SLA: مفعل' : 'جرس تأخير SLA: صامت'}
          </Button>
          <Button variant="soft" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" />
            تحديث
          </Button>
          {canManage && (
            <Button onClick={() => setHostOpen(v => !v)}>
              <Coffee className="h-4 w-4" />
              {hostOpen ? 'إغلاق نموذج الطلب' : 'طلب ضيافة / باقة اجتماع'}
            </Button>
          )}
        </div>
      </Card>

      {hostOpen && canManage && (
        <Card className="bg-[#fafafa]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">إرسال طلب ضيافة مباشر أو باقة اجتماع جاهزة بضغطة واحدة</h4>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#707070]">
                <Users className="h-3.5 w-3.5" />
                باقات سريعة:
              </span>
              {VIP_MEETING_BUNDLES.map(b => (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => applyVipMeetingBundle(b)}
                  className="rounded-full border border-[#e0e0e0] bg-white px-3 py-1 text-xs font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
                >
                  {b.labelAr}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-4">
            <Field label="المكتب / القاعة">
              <SelectInput value={locationId} onChange={e => setLocationId(e.target.value)}>
                <option value="">اختر المكان</option>
                {activeLocations.map(l => (
                  <option key={l.id} value={l.id}>
                    {l.name} {l.floor ? `- طابق ${l.floor}` : ''}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="اسم الضيف / الاجتماع (اختياري)">
              <TextInput value={guestName} onChange={e => setGuestName(e.target.value)} placeholder="مثال: أ. محمد / اجتماع الإدارة" />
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
              <Button variant="outline" onClick={() => setDraftLines([])}>
                تفريغ السلة
              </Button>
              <Button onClick={() => void submitHost()}>إرسال الطلب الآن</Button>
            </div>
          )}
        </Card>
      )}

      {/* Filter, Search & Quick Purge Card */}
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip active={statusFilter === 'all'} count={orders.length} onClick={() => setStatusFilter('all')}>
              الكل
            </FilterChip>
            <FilterChip active={statusFilter === 'active'} count={openOrders.length} onClick={() => setStatusFilter('active')}>
              نشط الآن
            </FilterChip>
            <FilterChip
              active={statusFilter === 'stuck'}
              count={stuckOrders.length}
              tone="danger"
              onClick={() => setStatusFilter('stuck')}
            >
              متأخر SLA
            </FilterChip>
            <FilterChip active={statusFilter === 'scheduled'} count={scheduledCount} onClick={() => setStatusFilter('scheduled')}>
              مجدول
            </FilterChip>
            <FilterChip active={statusFilter === 'delivered'} count={deliveredCount} onClick={() => setStatusFilter('delivered')}>
              تم التوصيل
            </FilterChip>
            <FilterChip active={statusFilter === 'cancelled'} count={cancelledCount} onClick={() => setStatusFilter('cancelled')}>
              ملغى
            </FilterChip>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'today', 'yesterday', 'week', 'month'] as DatePreset[]).map(dp => {
              const labels: Record<DatePreset, string> = {
                all: 'كل التواريخ',
                today: 'اليوم',
                yesterday: 'أمس',
                week: 'آخر 7 أيام',
                month: 'هذا الشهر',
              };
              return (
                <FilterChip key={dp} active={datePreset === dp} onClick={() => setDatePreset(dp)}>
                  {labels[dp]}
                </FilterChip>
              );
            })}
          </div>
        </div>

        <div className="grid gap-2.5 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 text-[#707070]" />
            <TextInput
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="بحث برقم الطلب (#15)، الضيف، المكتب، الجهاز، أو المشروب..."
              className="pr-10"
            />
          </div>
          <SelectInput value={filterLocationId} onChange={e => setFilterLocationId(e.target.value)}>
            <option value="">كل المكاتب والقاعات</option>
            {locations.map(l => (
              <option key={l.id} value={l.id}>
                {l.name} {l.floor ? `(طابق ${l.floor})` : ''}
              </option>
            ))}
          </SelectInput>
          <SelectInput value={filterDeviceName} onChange={e => setFilterDeviceName(e.target.value)}>
            <option value="">كل الأجهزة المرسلة</option>
            {distinctDevices.map(dn => (
              <option key={dn} value={dn}>
                {dn}
              </option>
            ))}
          </SelectInput>
          <div className="flex gap-2">
            <SelectInput value={kindFilter} onChange={e => setKindFilter(e.target.value as KindFilter)}>
              <option value="all">كل الأنواع</option>
              <option value="order">مشروبات ومأكولات</option>
              <option value="service">نداءات خدمة سريعة</option>
            </SelectInput>
            <SelectInput
              value={String(fetchLimit)}
              onChange={e => setFetchLimit(Number(e.target.value))}
              title="عدد الطلبات المحملة"
            >
              <option value="80">80 طلب</option>
              <option value="150">150 طلب</option>
              <option value="400">400 طلب</option>
            </SelectInput>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f0f0f0] pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[#707070]">
            <span>
              نتائج العرض: <strong className="text-[#141414]">{filteredOrders.length}</strong> من {orders.length} طلب
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-3 py-1 font-semibold text-[#141414] hover:bg-[#e0e0e0]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                إعادة ضبط التصفية
              </button>
            )}
          </div>

          {canManage && orders.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {cancelledCount > 0 && (
                <Button
                  variant="outline"
                  className="px-3 py-1 text-xs"
                  onClick={() => void handleDeleteOrders('purge_cancelled')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  تصفية الطلبات الملغاة ({cancelledCount})
                </Button>
              )}
              <Button
                variant="danger"
                className="px-3 py-1 text-xs"
                onClick={() => void handleDeleteOrders('purge_unposted_all')}
              >
                <Trash2 className="h-3.5 w-3.5" />
                تصفية الطلبات التجريبية غير المرحلة
              </Button>
            </div>
          )}
        </div>
      </Card>

      {canManage && (
        <BulkSelectionBar
          selectedCount={selectedIds.length}
          totalVisibleCount={filteredOrders.length}
          onSelectAllVisible={() => setSelectedIds(filteredOrders.map(o => o.id))}
          onClearSelection={() => setSelectedIds([])}
        >
          <Button variant="soft" className="px-3 py-1 text-xs" onClick={() => void handleBulkClose('deliver')}>
            ختم المفتوح كمسلَّم
          </Button>
          <Button variant="soft" className="px-3 py-1 text-xs" onClick={() => void handleBulkClose('cancel')}>
            إلغاء المفتوح
          </Button>
          <Button
            variant="danger"
            className="px-3 py-1 text-xs"
            onClick={() => void handleDeleteOrders('selected')}
          >
            <Trash2 className="h-3.5 w-3.5" />
            حذف المحدد نهائيا ({selectedIds.length})
          </Button>
        </BulkSelectionBar>
      )}

      <Card>
        <h3 className="mb-3 text-base font-semibold">سجل الطلبات التفصيلي ({filteredOrders.length})</h3>
        {filteredOrders.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[#f3f3f3]/60 py-8 text-center">
            <HospitalityLottie scene="espresso" className="mb-2 h-32 w-48" />
            <EmptyRow>
              {hasActiveFilters
                ? 'لا توجد طلبات تطابق معايير الفلترة الحالية.'
                : 'لا توجد طلبات مسجلة لهذه الشركة بعد.'}
            </EmptyRow>
            {hasActiveFilters && (
              <Button variant="soft" onClick={resetFilters}>
                إعادة ضبط التصفية
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                  {canManage && (
                    <th className="w-9 py-2">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={e =>
                          setSelectedIds(e.target.checked ? filteredOrders.map(o => o.id) : [])
                        }
                        aria-label="تحديد كل الطلبات المعروضة"
                      />
                    </th>
                  )}
                  <th className="py-2 font-semibold">#</th>
                  <th className="py-2 font-semibold">المكتب والجهاز المرسل</th>
                  <th className="py-2 font-semibold">الضيف</th>
                  <th className="py-2 font-semibold">الأصناف / الخدمة</th>
                  <th className="py-2 font-semibold">الحالة والتقييم</th>
                  <th className="py-2 font-semibold">التاريخ والوقت التفصيلي</th>
                  <th className="py-2 font-semibold">المراحل والتحكم</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map(o => {
                  const isOpen = isOrderOpen(o);
                  const isStuck = isOrderStuck(o);
                  const isExpanded = expandedOrderId === o.id;
                  const checked = selectedIds.includes(o.id);
                  const earliestItemStarted = o.items
                    .map(it => it.started_at)
                    .filter((v): v is string => Boolean(v))
                    .sort()[0];
                  const prepStartedAt = o.acknowledged_at || earliestItemStarted || null;
                  const summaryText =
                    o.order_kind === 'service' && o.service_type
                      ? SERVICE_LABELS_AR[o.service_type] ?? o.service_type
                      : o.items.map(i => `${i.qty}x ${i.name_snapshot}`).join('، ') || '-';

                  return (
                    <Fragment key={o.id}>
                      <tr className={`border-b border-[#f0f0f0] align-top ${checked ? 'bg-[#fafafa]' : ''}`}>
                        {canManage && (
                          <td className="py-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSelectRow(o.id)}
                              aria-label={`تحديد الطلب رقم ${o.daily_number}`}
                            />
                          </td>
                        )}
                        <td className="py-3 font-semibold">
                          <div>#{o.daily_number}</div>
                          <div className="mt-0.5 font-mono text-[10px] text-[#707070]">{o.business_date}</div>
                        </td>
                        <td className="py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {o.company_id && (
                              <span className="rounded-full border border-[#141414] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#141414]">
                                {getHospCompanyShortLabel(o.company_id) ?? o.company_id}
                              </span>
                            )}
                            <span className="font-semibold text-[#141414]">{locName(o.location_id, o.location_name)}</span>
                          </div>
                          {o.device_name && (
                            <div className="mt-0.5 text-[11px] font-medium text-[#707070]">
                              الجهاز: {o.device_name}
                            </div>
                          )}
                          {o.delivered_by_device_name && (
                            <div className="mt-0.5 text-[11px] text-[#146c43]">
                              المندوب: {o.delivered_by_device_name}
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-xs text-[#707070]">
                          <div className="font-semibold text-[#141414]">{o.guest_name_snapshot || '-'}</div>
                          {o.note && <div className="mt-0.5 text-[11px] text-[#8a4b00]">ملاحظة: {o.note}</div>}
                        </td>
                        <td className="py-3 text-xs">
                          <div>{summaryText}</div>
                          {o.scheduled_for && (
                            <div className="mt-1 rounded-xl bg-[#fff4e5] px-2.5 py-1 text-[11px] font-semibold text-[#8a4b00]">
                              موعد مجدول: {formatHospitalityTimestamp(o.scheduled_for, settings.timezone).gregorianFull} -{' '}
                              {formatHospitalityTimestamp(o.scheduled_for, settings.timezone).timeWithSeconds}
                            </div>
                          )}
                        </td>
                        <td className="py-3">
                          <div className="flex flex-col items-start gap-1">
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
                            {typeof o.guest_rating === 'number' && (
                              <Pill tone={o.guest_rating >= 4 ? 'ok' : o.guest_rating === 3 ? 'warn' : 'bad'}>
                                تقييم الضيف: {o.guest_rating} / 5
                              </Pill>
                            )}
                            {o.is_on_hold && <Pill tone="warn">معلق مؤقتا بالمطبخ</Pill>}
                          </div>
                        </td>
                        <td className="py-3">
                          <DetailedTimestamp
                            value={o.created_at}
                            endValue={o.delivered_at ?? o.cancelled_at ?? null}
                            endLabel={o.status === 'cancelled' ? 'ألغي بعد' : 'أنجز خلال'}
                            showRelative={isOpen}
                            nowMs={now}
                            timeZone={settings.timezone}
                          />
                        </td>
                        <td className="py-3">
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              variant={isExpanded ? 'primary' : 'outline'}
                              className="px-3 py-1 text-xs"
                              onClick={() => setExpandedOrderId(isExpanded ? null : o.id)}
                            >
                              <Clock className="h-3.5 w-3.5" />
                              {isExpanded ? 'إخفاء المراحل' : 'المراحل والتاريخ'}
                            </Button>
                            {canManage && isOpen && (
                              <>
                                <Button
                                  variant="soft"
                                  className="px-3 py-1 text-xs"
                                  onClick={() => void handleForceClose(o.id, 'deliver')}
                                >
                                  تم التسليم
                                </Button>
                                <Button
                                  variant="outline"
                                  className="px-3 py-1 text-xs text-[#b42318]"
                                  onClick={() => void handleForceClose(o.id, 'cancel')}
                                >
                                  إلغاء
                                </Button>
                              </>
                            )}
                            {canManage && (
                              <Button
                                variant="danger"
                                className="px-2.5 py-1 text-xs"
                                title="حذف الطلب نهائيا"
                                onClick={() => void handleDeleteOrders('selected', [o.id])}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="border-b border-[#e0e0e0] bg-[#f8f8f8]">
                          <td colSpan={canManage ? 8 : 7} className="p-4">
                            <div className="grid gap-4 lg:grid-cols-2">
                              <div className="rounded-2xl bg-white p-4">
                                <h4 className="mb-3 text-xs font-semibold text-[#141414]">
                                  الخط الزمني التفصيلي لمراحل الطلب #{o.daily_number}
                                </h4>
                                <ol className="flex flex-col gap-2.5 text-xs">
                                  <TimelineStageRow
                                    title="1. إنشاء وإرسال الطلب"
                                    timestamp={o.created_at}
                                    sub={o.device_name ? `عبر: ${o.device_name}` : undefined}
                                    timeZone={settings.timezone}
                                  />
                                  {o.scheduled_for && (
                                    <TimelineStageRow
                                      title="الموعد المجدول للتقديم"
                                      timestamp={o.scheduled_for}
                                      timeZone={settings.timezone}
                                    />
                                  )}
                                  <TimelineStageRow
                                    title="2. استلام المطبخ/البار وبدء التحضير"
                                    timestamp={prepStartedAt}
                                    durationFrom={o.created_at}
                                    durationLabel="زمن الاستجابة"
                                    timeZone={settings.timezone}
                                  />
                                  <TimelineStageRow
                                    title="3. جاهزية الصينية للتوصيل"
                                    timestamp={o.ready_at}
                                    durationFrom={prepStartedAt ?? o.created_at}
                                    durationLabel="مدة التحضير"
                                    timeZone={settings.timezone}
                                  />
                                  <TimelineStageRow
                                    title="4. استلام مندوب الضيافة للتوصيل"
                                    timestamp={o.picked_up_at ?? null}
                                    durationFrom={o.ready_at}
                                    durationLabel="انتظار الاستلام"
                                    sub={o.delivered_by_device_name ? `جهاز التوصيل: ${o.delivered_by_device_name}` : undefined}
                                    timeZone={settings.timezone}
                                  />
                                  {o.status === 'cancelled' || o.cancelled_at ? (
                                    <TimelineStageRow
                                      title="5. إلغاء الطلب"
                                      timestamp={o.cancelled_at ?? o.cancel_requested_at ?? null}
                                      durationFrom={o.created_at}
                                      durationLabel="منذ الإنشاء"
                                      tone="bad"
                                      timeZone={settings.timezone}
                                    />
                                  ) : (
                                    <TimelineStageRow
                                      title="5. التسليم النهائي للمكتب / الضيف"
                                      timestamp={o.delivered_at}
                                      durationFrom={o.created_at}
                                      durationLabel="إجمالي زمن الخدمة الكلي"
                                      tone="ok"
                                      timeZone={settings.timezone}
                                    />
                                  )}
                                </ol>
                              </div>

                              <div className="rounded-2xl bg-white p-4">
                                <h4 className="mb-3 text-xs font-semibold text-[#141414]">
                                  تفاصيل الأصناف والأقسام وتوقيت كل صنف ({o.items.length})
                                </h4>
                                {o.items.length === 0 ? (
                                  <p className="text-xs text-[#707070]">
                                    {o.order_kind === 'service' && o.service_type
                                      ? SERVICE_LABELS_AR[o.service_type]
                                      : 'لا توجد أصناف مسجلة.'}
                                  </p>
                                ) : (
                                  <ul className="divide-y divide-[#f0f0f0] text-xs">
                                    {o.items.map(it => (
                                      <li key={it.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                                        <div>
                                          <div className="font-semibold text-[#141414]">
                                            {it.qty}x {it.name_snapshot}{' '}
                                            <span className="font-normal text-[#707070]">
                                              ({stationName(it.station_id)} - {(it.unit_cost * it.qty).toFixed(2)} ⃁)
                                            </span>
                                          </div>
                                          {it.guest_label && (
                                            <div className="text-[11px] text-[#707070]">الضيف/المقعد: {it.guest_label}</div>
                                          )}
                                          {it.unavailable_reason && (
                                            <div className="text-[11px] font-semibold text-[#b42318]">
                                              سبب الاعتذار: {it.unavailable_reason}
                                            </div>
                                          )}
                                          {(it.started_at || it.ready_at) && (
                                            <div className="mt-0.5 text-[11px] text-[#707070]">
                                              {it.started_at
                                                ? `بدأ: ${formatHospitalityTimestamp(it.started_at, settings.timezone).timeWithSeconds}`
                                                : ''}
                                              {it.ready_at
                                                ? ` | جهز: ${formatHospitalityTimestamp(it.ready_at, settings.timezone).timeWithSeconds} (${formatDurationBetweenAr(it.started_at ?? it.created_at, it.ready_at)})`
                                                : ''}
                                            </div>
                                          )}
                                        </div>
                                        <Pill
                                          tone={
                                            it.status === 'ready'
                                              ? 'ok'
                                              : it.status === 'unavailable' || it.status === 'cancelled'
                                                ? 'bad'
                                                : 'neutral'
                                          }
                                        >
                                          {ITEM_STATUS_LABELS[it.status] ?? it.status}
                                        </Pill>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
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

function TimelineStageRow({
  title,
  timestamp,
  durationFrom,
  durationLabel,
  sub,
  tone = 'neutral',
  timeZone,
}: {
  title: string;
  timestamp: string | null | undefined;
  durationFrom?: string | null;
  durationLabel?: string;
  sub?: string;
  tone?: 'neutral' | 'ok' | 'bad';
  timeZone?: string;
}) {
  const fmt = formatHospitalityTimestamp(timestamp, timeZone);
  const dur = timestamp && durationFrom ? formatDurationBetweenAr(durationFrom, timestamp) : '-';
  const dotColor = !fmt.valid
    ? 'bg-[#e0e0e0]'
    : tone === 'bad'
      ? 'bg-[#b42318]'
      : tone === 'ok'
        ? 'bg-[#146c43]'
        : 'bg-[#141414]';

  return (
    <li className="flex items-start justify-between gap-3 rounded-xl bg-[#fafafa] px-3 py-2">
      <div className="flex items-start gap-2">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
        <div>
          <div className="font-semibold text-[#141414]">{title}</div>
          {sub && <div className="text-[11px] text-[#707070]">{sub}</div>}
          {fmt.valid && dur !== '-' && durationLabel && (
            <div className="mt-0.5 text-[11px] font-semibold text-[#146c43]">
              {durationLabel}: {dur}
            </div>
          )}
        </div>
      </div>
      <div className="text-left">
        {fmt.valid ? (
          <>
            <div className="font-semibold text-[#141414]">{fmt.timeWithSeconds}</div>
            <div className="text-[11px] text-[#707070]">{fmt.gregorianFull}</div>
            <div className="text-[10px] text-[#707070]">{fmt.hijriDate}</div>
          </>
        ) : (
          <span className="text-[11px] text-[#adadad]">لم تتم بعد</span>
        )}
      </div>
    </li>
  );
}

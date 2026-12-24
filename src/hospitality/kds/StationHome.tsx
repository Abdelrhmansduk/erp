import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  HospBootstrap,
  HospKdsCard,
  HospKdsCardItem,
  HospKdsServiceRequest,
  HospServiceRequestType,
  HospStationQueue,
} from '../../types/hospitality';
import { DeliveryHome } from '../delivery/DeliveryHome';
import {
  controlStationOrder,
  fetchStationQueue,
  resolveStationCancel,
  setStationItemsStatus,
  setStationOpenModeFromKds,
  toggleStationMenuItem,
  toggleStationModifier,
} from '../shared/deviceClient';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  Check,
  HospGlyph,
  Lock,
  LockOpen,
  MapPin,
  PackageX,
  PauseCircle,
  Play,
  Printer,
  RefreshCw,
  RotateCcw,
  SquircleIcon,
  Tablet,
  Timer,
  Truck,
  Undo2,
  Volume2,
  WifiOff,
  X,
  getHospCompanyShortLabel,
} from '../shared/HospIcons';
import { formatHospitalityTimestamp } from '../shared/hospitalityDateTime';
import {
  LOCATION_KIND_LABELS_AR,
  getStationOpenMode,
  hospErrorMessage,
  isStationOpen,
} from '../shared/hospitalityLogic';
import { HospitalityLottie } from '../shared/HospitalityLottie';
import {
  hospSounds,
  isAudioUnlocked,
  isContinuousAttentionRingActive,
  isSoundMuted,
  setSoundMuted,
  setSoundVolumeMode,
  startContinuousAttentionRing,
  stopContinuousAttentionRing,
  subscribeAudioState,
  unlockHospitalityAudio,
} from '../shared/soundEngine';
import {
  HOSP_BG_TICK_EVENT,
  dispatchHospitalityBackgroundNotification,
  syncHospitalityAppBadge,
} from '../shared/hospBackgroundEngine';
import { HospSamePairingAppBanner } from '../shared/HospSamePairingAppBanner';

interface Props {
  data: HospBootstrap;
  connected: boolean;
  syncSeq: number;
  lastEvent: string;
  onMenuRefresh: () => Promise<void>;
  onOpenInstallModal?: () => void;
}

const APOLOGY_PRESETS = [
  'نفد الصنف حاليا',
  'نفد الحليب النباتي البديل',
  'ماكينة التحضير قيد التنظيف حاليا',
  'نعتذر لانتهاء وقت تحضير هذا الصنف',
];

const SERVICE_LABELS_AR: Record<HospServiceRequestType, string> = {
  water_refill: 'طلب ماء ضيافة إضافي',
  napkins_utensils: 'طلب مناديل وأدوات ضيافة',
  clear_table: 'ترتيب / رفع صينية الضيافة',
  call_attendant: 'استدعاء مضيف الضيافة للمكتب',
};

type KdsFilter = 'all' | 'unstarted' | 'preparing' | 'late' | 'hold';

const KDS_ALL_STATIONS_STORAGE_KEY = 'hosp.kds.all_stations.v1';

function readStoredAllStationsMode(): boolean {
  try {
    const raw = localStorage.getItem(KDS_ALL_STATIONS_STORAGE_KEY);
    if (raw === '0') return false;
    if (raw === '1') return true;
  } catch {
    // ignore
  }
  return true;
}

export function StationHome({ data, connected, syncSeq, onMenuRefresh, onOpenInstallModal }: Props) {
  const station = data.station;
  const [allStationsMode, setAllStationsMode] = useState<boolean>(() => readStoredAllStationsMode());
  const [audioReady, setAudioReady] = useState(() => isAudioUnlocked());
  const [soundMuted, setMutedState] = useState(() => isSoundMuted());
  const [stockSearch, setStockSearch] = useState('');

  useEffect(() => {
    return subscribeAudioState(() => {
      setAudioReady(isAudioUnlocked());
      setMutedState(isSoundMuted());
    });
  }, []);

  const [tab, setTab] = useState<'active' | 'scheduled' | 'stock' | 'delivery'>('active');
  const [filter, setFilter] = useState<KdsFilter>('all');
  const [companyFilter, setCompanyFilter] = useState<string>('ALL');
  const [queue, setQueue] = useState<HospStationQueue>({
    unstaffed_station_ids: [],
    active_orders: [],
    service_requests: [],
    scheduled_orders: [],
    batch_summary: [],
  });

  const unstaffedIds = queue.unstaffed_station_ids ?? [];
  const servedStations = useMemo(() => {
    if (allStationsMode) return data.menu.stations;
    return data.menu.stations.filter(s => s.id === station?.id || unstaffedIds.includes(s.id));
  }, [allStationsMode, data.menu.stations, station?.id, unstaffedIds]);

  const stationMenu = data.menu.stations.find(s => s.id === station?.id);
  const open = useMemo(() => {
    const targets = servedStations.length > 0 ? servedStations : stationMenu ? [stationMenu] : [];
    if (targets.length === 0) return false;
    return targets.every(s => isStationOpen(s.opening_hours, new Date(), data.company.timezone));
  }, [servedStations, stationMenu, data.company.timezone]);
  const openMode = getStationOpenMode(stationMenu?.opening_hours);
  const stationItems = useMemo(() => {
    if (allStationsMode) return data.menu.items;
    return data.menu.items.filter(i => i.station_id === station?.id || unstaffedIds.includes(i.station_id));
  }, [allStationsMode, data.menu.items, station?.id, unstaffedIds]);

  const toggleAllStationsMode = () => {
    const next = !allStationsMode;
    setAllStationsMode(next);
    try {
      localStorage.setItem(KDS_ALL_STATIONS_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  };
  const [nowMs, setNowMs] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undoTarget, setUndoTarget] = useState<{ itemIds: string[]; prevStatus: 'new' | 'preparing'; label: string } | null>(null);
  const [apologyItem, setApologyItem] = useState<{ item: HospKdsCardItem; locationName: string } | null>(null);
  const [apologyReason, setApologyReason] = useState(APOLOGY_PRESETS[0]);
  const [alsoDisableStock, setAlsoDisableStock] = useState(false);
  const [printSlipCard, setPrintSlipCard] = useState<HospKdsCard | null>(null);

  const undoTimer = useRef<number | undefined>(undefined);
  const knownOrders = useRef<Set<string> | null>(null);
  const knownRounds = useRef<Set<string>>(new Set());
  const knownCancels = useRef<Set<string>>(new Set());
  const knownServices = useRef<Set<string>>(new Set());

  const loadQueue = useCallback(async () => {
    try {
      const q = await fetchStationQueue(allStationsMode);
      if (knownOrders.current !== null) {
        let playedCancel = false;
        let playedRound = false;
        let playedNew = false;

        for (const card of q.active_orders) {
          if (card.order_status === 'cancel_requested' && !knownCancels.current.has(card.order_id)) {
            playedCancel = true;
          }
          if (!knownOrders.current.has(card.order_id)) {
            playedNew = true;
          } else {
            for (const it of card.items) {
              if (it.round_no > 1 && !knownRounds.current.has(`${card.order_id}:${it.round_no}`)) {
                playedRound = true;
              }
            }
          }
        }
        for (const svc of q.service_requests ?? []) {
          if (!knownServices.current.has(svc.order_id)) {
            playedNew = true;
          }
        }

        if (playedCancel) {
          hospSounds.cancelRequest();
          void dispatchHospitalityBackgroundNotification({
            title: 'طلب إلغاء ضيافة',
            body: 'يوجد طلب إلغاء جديد بانتظار المراجعة في شاشة المطبخ والبار.',
            tag: 'hosp-kds-cancel',
            requireInteraction: true,
          });
        } else if (playedRound) {
          hospSounds.addRound();
          void dispatchHospitalityBackgroundNotification({
            title: 'إضافة أصناف جديدة لطلب ضيافة',
            body: 'أضاف الزائر جولة أصناف جديدة إلى طلب قائم.',
            tag: 'hosp-kds-round',
            requireInteraction: true,
          });
        } else if (playedNew) {
          hospSounds.kitchenOrderAlarm();
          const newest = q.active_orders[0];
          void dispatchHospitalityBackgroundNotification({
            title: 'طلب ضيافة جديد وارد الآن',
            body: newest
              ? `المكان: ${newest.location_name} — طلب رقم #${newest.daily_number}`
              : 'وصل طلب ضيافة أو نداء خدمة جديد إلى القسم.',
            tag: 'hosp-kds-new',
            requireInteraction: true,
          });
        }
      }

      knownOrders.current = new Set(q.active_orders.map(c => c.order_id));
      knownCancels.current = new Set(q.active_orders.filter(c => c.order_status === 'cancel_requested').map(c => c.order_id));
      knownServices.current = new Set((q.service_requests ?? []).map(s => s.order_id));
      const rounds = new Set<string>();
      q.active_orders.forEach(c => c.items.forEach(it => rounds.add(`${c.order_id}:${it.round_no}`)));
      knownRounds.current = rounds;

      setQueue(q);
      setError(null);
    } catch (e) {
      setError(hospErrorMessage(e));
    }
  }, [allStationsMode]);

  useEffect(() => {
    void loadQueue();
    const poll = window.setInterval(() => void loadQueue(), 10_000);
    return () => window.clearInterval(poll);
  }, [loadQueue, syncSeq]);

  // 1-second ticker for live SLA timers
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Orders & service calls that have NOT been started or acknowledged yet -> continuous attention ring!
  const ringingCards = useMemo(
    () =>
      queue.active_orders.filter(
        c =>
          (!c.acknowledged_at && c.items.some(i => i.status === 'new')) ||
          c.order_status === 'cancel_requested'
      ),
    [queue.active_orders]
  );

  const ringingServices = useMemo(
    () => (queue.service_requests ?? []).filter(s => !s.acknowledged_at && s.order_status === 'new'),
    [queue.service_requests]
  );

  const totalRingingCount = ringingCards.length + ringingServices.length;

  useEffect(() => {
    syncHospitalityAppBadge(totalRingingCount);
    const ringEnabled = data.company.ring_until_started !== false;
    if (ringEnabled && totalRingingCount > 0) {
      startContinuousAttentionRing();
    } else {
      stopContinuousAttentionRing();
    }
    return () => {
      if (totalRingingCount === 0) stopContinuousAttentionRing();
    };
  }, [totalRingingCount, data.company.ring_until_started]);

  // Keep ringing audible on background Web Worker ticks when minimized/locked
  useEffect(() => {
    const onBgRingPulse = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden' &&
        isContinuousAttentionRingActive()
      ) {
        hospSounds.attentionRingBurst(true);
      }
    };
    window.addEventListener(HOSP_BG_TICK_EVENT, onBgRingPulse);
    return () => window.removeEventListener(HOSP_BG_TICK_EVENT, onBgRingPulse);
  }, []);

  useEffect(() => () => stopContinuousAttentionRing(), []);

  // Offline alarm on KDS whenever connection drops
  useEffect(() => {
    if (connected) return;
    hospSounds.offlineAlert();
    const id = window.setInterval(() => hospSounds.offlineAlert(), 25_000);
    return () => window.clearInterval(id);
  }, [connected]);

  const warnMinutes = station?.warn_minutes ?? 5;
  const lateMinutes = station?.late_minutes ?? 10;

  const formatTimer = useCallback(
    (iso: string) => {
      const elapsedSec = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000));
      const mins = Math.floor(elapsedSec / 60);
      const secs = elapsedSec % 60;
      const tone = mins >= lateMinutes ? 'late' : mins >= warnMinutes ? 'warn' : 'ok';
      return {
        text: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
        tone,
        mins,
      };
    },
    [nowMs, warnMinutes, lateMinutes]
  );

  const activeCompanies = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of queue.active_orders) {
      if (c.company_id) counts.set(c.company_id, (counts.get(c.company_id) ?? 0) + 1);
    }
    for (const s of queue.service_requests ?? []) {
      if (s.company_id) counts.set(s.company_id, (counts.get(s.company_id) ?? 0) + 1);
    }
    return [...counts.entries()];
  }, [queue.active_orders, queue.service_requests]);

  const filteredCards = useMemo(() => {
    return queue.active_orders.filter(c => {
      if (companyFilter !== 'ALL' && c.company_id !== companyFilter) return false;
      if (filter === 'unstarted') return c.items.some(i => i.status === 'new');
      if (filter === 'preparing') return c.items.some(i => i.status === 'preparing');
      if (filter === 'late') return formatTimer(c.oldest_item_at).tone === 'late';
      if (filter === 'hold') return Boolean(c.is_on_hold);
      return true;
    });
  }, [queue.active_orders, companyFilter, filter, formatTimer]);

  const acknowledgeAndStartAllRinging = async () => {
    void unlockHospitalityAudio();
    stopContinuousAttentionRing();
    setBusy(true);
    try {
      const newItemIds = ringingCards.flatMap(c => c.items.filter(i => i.status === 'new').map(i => i.id));
      if (newItemIds.length > 0) {
        await setStationItemsStatus({ itemIds: newItemIds, status: 'preparing' });
      }
      for (const svc of ringingServices) {
        await controlStationOrder(svc.order_id, 'start_service');
      }
      await loadQueue();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const progressCard = async (card: HospKdsCard) => {
    void unlockHospitalityAudio();
    const newItems = card.items.filter(i => i.status === 'new').map(i => i.id);
    const prepItems = card.items.filter(i => i.status === 'preparing').map(i => i.id);
    const targetIds = newItems.length > 0 ? newItems : prepItems;
    const nextStatus = newItems.length > 0 ? 'preparing' : 'ready';
    const prevStatus = newItems.length > 0 ? 'new' : 'preparing';
    if (targetIds.length === 0) return;

    setBusy(true);
    try {
      await setStationItemsStatus({ itemIds: targetIds, status: nextStatus });
      window.clearTimeout(undoTimer.current);
      setUndoTarget({
        itemIds: targetIds,
        prevStatus,
        label: nextStatus === 'ready' ? `تم تجهيز طلب ${card.location_name}` : `بدأ تحضير طلب ${card.location_name}`,
      });
      undoTimer.current = window.setTimeout(() => setUndoTarget(null), 10_000);
      await loadQueue();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const progressSingleItem = async (card: HospKdsCard, item: HospKdsCardItem) => {
    void unlockHospitalityAudio();
    const nextStatus = item.status === 'new' ? 'preparing' : item.status === 'preparing' ? 'ready' : 'preparing';
    const prevStatus = item.status === 'new' ? 'new' : 'preparing';
    setBusy(true);
    try {
      await setStationItemsStatus({ itemIds: [item.id], status: nextStatus });
      if (nextStatus === 'ready') {
        window.clearTimeout(undoTimer.current);
        setUndoTarget({
          itemIds: [item.id],
          prevStatus,
          label: `تم تجهيز "${item.name_ar}" (${card.location_name})`,
        });
        undoTimer.current = window.setTimeout(() => setUndoTarget(null), 10_000);
      }
      await loadQueue();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleOrderControl = async (
    orderId: string,
    control: 'acknowledge' | 'hold' | 'resume' | 'ping_runner' | 'start_service' | 'complete_service'
  ) => {
    void unlockHospitalityAudio();
    setBusy(true);
    try {
      await controlStationOrder(orderId, control);
      await loadQueue();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!undoTarget) return;
    const target = undoTarget;
    setUndoTarget(null);
    window.clearTimeout(undoTimer.current);
    setBusy(true);
    try {
      await setStationItemsStatus({ itemIds: target.itemIds, status: target.prevStatus });
      await loadQueue();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const submitApology = async () => {
    if (!apologyItem) return;
    setBusy(true);
    try {
      await setStationItemsStatus({
        itemIds: [apologyItem.item.id],
        status: 'unavailable',
        reason: apologyReason.trim() || APOLOGY_PRESETS[0],
        alsoMarkUnavailable: alsoDisableStock,
      });
      setApologyItem(null);
      setAlsoDisableStock(false);
      await loadQueue();
      if (alsoDisableStock) await onMenuRefresh();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelDecision = async (orderId: string, approve: boolean) => {
    setBusy(true);
    try {
      await resolveStationCancel(orderId, approve);
      await loadQueue();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStock = async (menuItemId: string, nextAvailable: boolean) => {
    setBusy(true);
    try {
      await toggleStationMenuItem(menuItemId, nextAvailable);
      await onMenuRefresh();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleModifierStock = async (modifierId: string, nextAvailable: boolean) => {
    setBusy(true);
    try {
      await toggleStationModifier(modifierId, nextAvailable);
      await onMenuRefresh();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleEnableAllStationStock = async () => {
    const unavailableItems = stationItems.filter(i => !i.is_available);
    const unavailableMods = stationItems.flatMap(i =>
      i.modifier_groups.flatMap(g => g.modifiers.filter(m => m.is_available === false))
    );
    if (unavailableItems.length === 0 && unavailableMods.length === 0) return;
    setBusy(true);
    try {
      await Promise.all([
        ...unavailableItems.map(i => toggleStationMenuItem(i.id, true)),
        ...unavailableMods.map(m => toggleStationModifier(m.id, true)),
      ]);
      await onMenuRefresh();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSetStationOpenMode = async (mode: 'force_open' | 'open_today' | 'force_closed' | 'schedule') => {
    setBusy(true);
    try {
      await setStationOpenModeFromKds(mode);
      await onMenuRefresh();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const activateLoudKitchenSound = async () => {
    setSoundMuted(false);
    setSoundVolumeMode('kitchen_max');
    await unlockHospitalityAudio();
    hospSounds.kitchenOrderAlarm();
  };

  const allServiceRequests: HospKdsServiceRequest[] = queue.service_requests ?? [];
  const serviceRequests = useMemo(
    () =>
      companyFilter === 'ALL'
        ? allServiceRequests
        : allServiceRequests.filter(s => s.company_id === companyFilter),
    [allServiceRequests, companyFilter]
  );

  return (
    <div className="flex h-full flex-col gap-4 p-5 landscape:gap-2.5 landscape:p-3.5">
      <HospSamePairingAppBanner
        data={data}
        variant="station"
        onOpenInstallModal={onOpenInstallModal}
      />

      {!connected && (
        <div role="alert" className="flex items-center gap-2 rounded-2xl bg-[#fdecea] px-4 py-3 font-semibold text-[#b42318]">
          <WifiOff className="h-5 w-5" />
          <span>تنبيه: انقطع اتصال التابلت بالخادم. تحقق من شبكة الواي فاي حتى لا تتأخر طلبات الزوار.</span>
        </div>
      )}

      {(soundMuted || !audioReady) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#fff4e5] px-4 py-3 text-sm text-[#8a4b00]">
          <div className="flex items-center gap-2 font-semibold">
            <Volume2 className="h-5 w-5" />
            <span>
              {soundMuted
                ? 'صوت جرس المطبخ مكتوم حاليا. اضغط لتشغيل الجرس العالي فور وصول الطلبات.'
                : 'اضغط مرة واحدة لتفعيل جرس المطبخ العالي وتجاوز قفل الصوت التلقائي للمتصفح.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void activateLoudKitchenSound()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white"
          >
            <BellRing className="h-3.5 w-3.5" />
            تفعيل وتجربة جرس المطبخ العالي
          </button>
        </div>
      )}

      {/* Continuous Ringing Alert Banner */}
      {totalRingingCount > 0 && (
        <div
          role="alert"
          className="hosp-ring-banner flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5 text-white landscape:px-4 landscape:py-2.5"
        >
          <div className="flex items-center gap-3">
            <BellRing className="h-6 w-6 animate-bounce" />
            <div>
              <div className="text-base font-semibold">
                رنين تنبيه متواصل: يوجد {totalRingingCount} طلب جديد بانتظار الانتباه وبدء التحضير
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {ringingCards.map(rc => {
                  const compLabel = getHospCompanyShortLabel(rc.company_id);
                  return (
                    <span
                      key={rc.order_id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold text-white"
                    >
                      <span>#{rc.daily_number}</span>
                      {compLabel && <span>[{compLabel}]</span>}
                      <span>{rc.location_name}</span>
                      {rc.floor && <span>(ط {rc.floor})</span>}
                      {rc.device_name && <span>| الجهاز: {rc.device_name}</span>}
                    </span>
                  );
                })}
                {ringingServices.map(rs => {
                  const compLabel = getHospCompanyShortLabel(rs.company_id);
                  return (
                    <span
                      key={rs.order_id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold text-white"
                    >
                      <span>خدمة #{rs.daily_number}</span>
                      {compLabel && <span>[{compLabel}]</span>}
                      <span>{rs.location_name}</span>
                      {rs.floor && <span>(ط {rs.floor})</span>}
                      {rs.device_name && <span>| الجهاز: {rs.device_name}</span>}
                    </span>
                  );
                })}
              </div>
              <div className="mt-1 text-xs text-white/80">
                يستمر الرنين تلقائيا حتى يتم الضغط على "بدء التحضير" أو "تم الانتباه".
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void acknowledgeAndStartAllRinging()}
            className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#141414]"
          >
            <Play className="h-4 w-4" />
            <span>استلام وبدء التحضير للكل</span>
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 landscape:gap-2">
        <nav className="flex flex-wrap gap-1.5 rounded-full bg-[#f3f3f3] p-1" role="tablist">
          <button
            type="button"
            onClick={() => setTab('active')}
            className={`rounded-full px-5 py-2.5 text-sm font-semibold landscape:px-4 landscape:py-1.5 landscape:text-xs ${tab === 'active' ? 'bg-[#141414] text-white' : ''}`}
          >
            المطبخ الرئيسي الموحّد ({queue.active_orders.length + allServiceRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('scheduled')}
            className={`inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-semibold landscape:px-4 landscape:py-1.5 landscape:text-xs ${
              tab === 'scheduled' ? 'bg-[#141414] text-white' : ''
            }`}
          >
            <CalendarClock className="h-4 w-4 landscape:h-3.5 landscape:w-3.5" />
            المجدولة ({queue.scheduled_orders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-semibold landscape:px-4 landscape:py-1.5 landscape:text-xs ${
              tab === 'stock' ? 'bg-[#141414] text-white' : ''
            }`}
          >
            <PackageX className="h-4 w-4 landscape:h-3.5 landscape:w-3.5" />
            توفر الأصناف ({stationItems.filter(i => !i.is_available).length} نافد)
          </button>
          <button
            type="button"
            onClick={() => setTab('delivery')}
            className={`inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-semibold landscape:px-4 landscape:py-1.5 landscape:text-xs ${
              tab === 'delivery' ? 'bg-[#141414] text-white' : ''
            }`}
          >
            <Truck className="h-4 w-4 landscape:h-3.5 landscape:w-3.5" />
            التوصيل
          </button>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          {data.menu.stations.length > 1 && (
            <button
              type="button"
              onClick={toggleAllStationsMode}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                allStationsMode
                  ? 'bg-[#141414] text-white'
                  : 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e5e5e5]'
              }`}
              title="التبديل بين استلام جميع طلبات الضيافة (مطبخ + بار) أو طلبات هذا القسم فقط"
            >
              {allStationsMode
                ? 'استلام: كل الطلبات (مطبخ + بار)'
                : unstaffedIds.length > 0
                  ? 'استلام: قسمي + الأقسام غير المربوطة'
                  : `استلام: ${station?.name ?? 'قسمي فقط'}`}
            </button>
          )}
          <span className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${open ? 'bg-[#eaf6ef] text-[#146c43]' : 'bg-[#fff4e5] text-[#8a4b00]'}`}>
            {open
              ? openMode === 'force_open'
                ? 'مفتوح يدويا (يستقبل الطلبات)'
                : 'ضمن أوقات العمل'
              : openMode === 'force_closed'
                ? 'مغلق مؤقتا يدويا'
                : 'خارج أوقات العمل (مغلق)'}
          </span>
          {!open ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSetStationOpenMode('force_open')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white hover:bg-[#262626]"
            >
              <LockOpen className="h-3.5 w-3.5" />
              فتح القسم الآن
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSetStationOpenMode('force_closed')}
              className="hosp-btn-soft inline-flex items-center gap-1.5 py-2 text-xs"
            >
              <Lock className="h-3.5 w-3.5" />
              إغلاق مؤقت
            </button>
          )}
          {openMode !== 'schedule' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSetStationOpenMode('schedule')}
              className="hosp-btn-soft py-2 text-xs"
            >
              جدول تلقائي
            </button>
          )}
          <button type="button" onClick={() => void loadQueue()} className="hosp-btn-soft inline-flex items-center gap-1.5 py-2 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            تحديث
          </button>
        </div>
      </div>

      {error && <p className="rounded-2xl bg-[#fdecea] px-4 py-2.5 text-sm text-[#b42318]">{error}</p>}

      {tab === 'active' && (
        <>
          {/* Filter controls & Batch aggregation */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', `الكل (${queue.active_orders.length})`],
                  ['unstarted', `بانتظار البدء (${queue.active_orders.filter(c => c.items.some(i => i.status === 'new')).length})`],
                  ['preparing', `قيد التحضير (${queue.active_orders.filter(c => c.items.some(i => i.status === 'preparing')).length})`],
                  ['late', `متأخر (${queue.active_orders.filter(c => formatTimer(c.oldest_item_at).tone === 'late').length})`],
                  ['hold', `معلّق (${queue.active_orders.filter(c => c.is_on_hold).length})`],
                ] as Array<[KdsFilter, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    filter === id ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeCompanies.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCompanyFilter('ALL')}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                    companyFilter === 'ALL' ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414]'
                  }`}
                >
                  كل الشركات
                </button>
                {activeCompanies.map(([compCode, cnt]) => (
                  <button
                    key={compCode}
                    type="button"
                    onClick={() => setCompanyFilter(compCode)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                      companyFilter === compCode ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414]'
                    }`}
                  >
                    {getHospCompanyShortLabel(compCode) ?? compCode} ({cnt})
                  </button>
                ))}
              </div>
            )}
          </div>

          {queue.batch_summary.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto rounded-2xl bg-[#f3f3f3] px-4 py-2.5">
              <span className="shrink-0 text-xs font-semibold text-[#707070]">التحضير الدفعي المجمع:</span>
              {queue.batch_summary.map((b, idx) => (
                <span
                  key={`${b.menu_item_id}-${idx}`}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-sm font-semibold"
                >
                  <HospGlyph icon={b.icon_key} className="h-4 w-4" />
                  <span>
                    {b.total_qty}x {b.name_ar}
                  </span>
                  {b.modifiers_label && <span className="text-xs font-normal text-[#707070]">({b.modifiers_label})</span>}
                </span>
              ))}
            </div>
          )}

          {/* Quick Office Service Requests */}
          {serviceRequests.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {serviceRequests.map(svc => (
                <div
                  key={svc.order_id}
                  className={`flex items-center justify-between gap-3 rounded-2xl border-2 p-4 ${
                    !svc.acknowledged_at ? 'border-[#b42318] bg-[#fdecea]/50' : 'border-[#e6e6e6] bg-white'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#707070]">
                      <span>طلب خدمة سريع #{svc.daily_number}</span>
                      {svc.company_id && (
                        <span className="rounded-full bg-[#141414] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          {getHospCompanyShortLabel(svc.company_id)}
                        </span>
                      )}
                      {svc.location_kind && (
                        <span className="rounded-full bg-[#f3f3f3] px-2 py-0.5 text-[11px] text-[#141414]">
                          {LOCATION_KIND_LABELS_AR[svc.location_kind] ?? svc.location_kind}
                        </span>
                      )}
                      {svc.floor && (
                        <span className="rounded-full bg-[#f3f3f3] px-2 py-0.5 text-[11px] text-[#141414]">
                          الطابق {svc.floor}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-lg font-semibold">{svc.location_name}</div>
                    {svc.device_name && (
                      <div className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-2.5 py-0.5 text-[11px] font-semibold text-[#141414]">
                        <Tablet className="h-3 w-3" />
                        <span>الجهاز: {svc.device_name}</span>
                      </div>
                    )}
                    <div className="mt-1 text-sm font-semibold text-[#141414]">
                      {SERVICE_LABELS_AR[svc.service_type] ?? svc.service_type}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {svc.order_status === 'new' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleOrderControl(svc.order_id, 'start_service')}
                        className="rounded-full bg-[#f3f3f3] px-3.5 py-2 text-xs font-semibold text-[#141414]"
                      >
                        استلام
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleOrderControl(svc.order_id, 'complete_service')}
                      className="rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white"
                    >
                      تم التنفيذ
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {filteredCards.length === 0 ? (
            <div className="hosp-card flex flex-1 flex-col items-center justify-center py-14 text-center">
              <HospitalityLottie
                scene={station?.kind === 'kitchen' ? 'iced_ready' : 'espresso'}
                className="h-44 w-64"
              />
              <p className="mt-3 text-2xl font-semibold">لا توجد طلبات ضمن هذا العرض</p>
              <p className="mt-1 text-sm text-[#707070]">عند وصول أي طلب جديد سيعمل جرس المطبخ العالي تلقائيا حتى بدء التحضير.</p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 landscape:grid-cols-2 landscape:gap-3.5 lg:landscape:grid-cols-3 2xl:landscape:grid-cols-4">
              {filteredCards.map(card => {
                const timer = formatTimer(card.oldest_item_at);
                const hasNew = card.items.some(i => i.status === 'new');
                const hasPrep = card.items.some(i => i.status === 'preparing');
                const isRinging = !card.acknowledged_at && hasNew;
                const maxRound = Math.max(...card.items.map(i => i.round_no));

                return (
                  <article
                    key={card.order_id}
                    className={`flex flex-col rounded-[24px] bg-white p-5 landscape:p-4 ${
                      isRinging || timer.tone === 'late'
                        ? 'border-2 border-[#b42318]'
                        : card.order_status === 'cancel_requested' || card.is_on_hold
                          ? 'border-2 border-[#8a4b00]'
                          : 'border border-[#e6e6e6]'
                    }`}
                  >
                    {/* Header: Order #, Location, SLA Timer */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[#141414] px-3 py-0.5 text-sm font-semibold text-white">
                            #{card.daily_number}
                          </span>
                          {card.company_id && (
                            <span className="rounded-full border border-[#141414] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#141414]">
                              {getHospCompanyShortLabel(card.company_id)}
                            </span>
                          )}
                          {isRinging && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#fdecea] px-2.5 py-0.5 text-xs font-semibold text-[#b42318]">
                              <BellRing className="h-3 w-3" />
                              بانتظار الانتباه
                            </span>
                          )}
                          {maxRound > 1 && (
                            <span className="rounded-full bg-[#fff4e5] px-2.5 py-0.5 text-xs font-semibold text-[#8a4b00]">
                              إضافة #{maxRound}
                            </span>
                          )}
                          {(card.other_stations_pending ?? 0) > 0 && (
                            <span className="rounded-full bg-[#f3f3f3] px-2.5 py-0.5 text-[11px] font-semibold text-[#707070]">
                              القسم الآخر يحضر ({card.other_stations_pending})
                            </span>
                          )}
                        </div>

                        <h3 className="mt-2 text-2xl font-semibold leading-tight">{card.location_name}</h3>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-2.5 py-0.5 text-xs font-semibold text-[#141414]">
                            <MapPin className="h-3 w-3" />
                            <span>
                              {LOCATION_KIND_LABELS_AR[card.location_kind] ?? 'مكتب'}
                              {card.floor ? ` - الطابق ${card.floor}` : ''}
                              {card.zone ? ` (${card.zone})` : ''}
                            </span>
                          </span>
                          {card.device_name && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#141414] px-2.5 py-0.5 text-xs font-semibold text-white">
                              <Tablet className="h-3 w-3" />
                              <span>الجهاز: {card.device_name}</span>
                            </span>
                          )}
                        </div>
                        {(card.guest_name || card.host_employee_name) && (
                          <div className="mt-1 text-xs text-[#707070]">
                            {[
                              card.host_employee_name ? `المستضيف: ${card.host_employee_name}` : null,
                              card.guest_name ? `الضيف: ${card.guest_name}` : null,
                            ]
                              .filter(Boolean)
                              .join(' - ')}
                          </div>
                        )}
                        <div className="mt-1 text-[11px] font-medium text-[#707070]">
                          {(() => {
                            const ts = formatHospitalityTimestamp(card.oldest_item_at, data.company.timezone);
                            return `${ts.gregorianFull} (${ts.hijriDate}) - ${ts.timeWithSeconds}`;
                          })()}
                        </div>
                      </div>

                      <span
                        dir="ltr"
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-sm font-semibold ${
                          timer.tone === 'late'
                            ? 'bg-[#fdecea] text-[#b42318]'
                            : timer.tone === 'warn'
                              ? 'bg-[#fff4e5] text-[#8a4b00]'
                              : 'bg-[#eaf6ef] text-[#146c43]'
                        }`}
                      >
                        <Timer className="h-4 w-4" />
                        {timer.text}
                      </span>
                    </div>

                    {/* Kitchen Quick Toolbar: Acknowledge, Hold/Sync, Ping Runner, Print Tray Slip */}
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-y border-[#f0f0f0] py-2">
                      {isRinging && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleOrderControl(card.order_id, 'acknowledge')}
                          className="inline-flex items-center gap-1 rounded-full bg-[#fdecea] px-3 py-1.5 text-xs font-semibold text-[#b42318]"
                        >
                          <BellRing className="h-3.5 w-3.5" />
                          إيقاف الرنين (تم الانتباه)
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleOrderControl(card.order_id, card.is_on_hold ? 'resume' : 'hold')
                        }
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ${
                          card.is_on_hold ? 'bg-[#8a4b00] text-white' : 'bg-[#f3f3f3] text-[#141414]'
                        }`}
                      >
                        <PauseCircle className="h-3.5 w-3.5" />
                        {card.is_on_hold ? 'استئناف التحضير' : 'تعليق / مزامنة'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleOrderControl(card.order_id, 'ping_runner')}
                        className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-3 py-1.5 text-xs font-semibold text-[#141414]"
                      >
                        <Truck className="h-3.5 w-3.5" />
                        نداء التوصيل
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrintSlipCard(card)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-3 py-1.5 text-xs font-semibold text-[#141414]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        بطاقة الصينية
                      </button>
                    </div>

                    {card.order_status === 'cancel_requested' && (
                      <div className="mt-3 rounded-2xl bg-[#fff4e5] p-3">
                        <div className="text-xs font-semibold text-[#8a4b00]">طلب إلغاء من الزائر</div>
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleCancelDecision(card.order_id, true)}
                            className="flex-1 rounded-full bg-[#b42318] py-2 text-xs font-semibold text-white"
                          >
                            موافقة على الإلغاء
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleCancelDecision(card.order_id, false)}
                            className="flex-1 rounded-full bg-white py-2 text-xs font-semibold text-[#141414]"
                          >
                            رفض (تم التحضير)
                          </button>
                        </div>
                      </div>
                    )}

                    {card.order_note && (
                      <div className="mt-3 rounded-xl bg-[#f3f3f3] px-3 py-2 text-xs font-semibold">
                        ملاحظة الطلب: {card.order_note}
                      </div>
                    )}

                    {/* Per-Item Granular Kitchen Controls */}
                    <ul className="my-3 flex-1 divide-y divide-[#f0f0f0] landscape:my-2 landscape:max-h-[45vh] landscape:overflow-y-auto landscape:pe-1">
                      {card.items.map(item => (
                        <li key={item.id} className="py-3 landscape:py-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5">
                              <SquircleIcon icon={item.icon_key} size="sm" active={item.status === 'preparing'} />
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5 text-lg font-semibold leading-snug">
                                  <span>
                                    {item.qty}x {item.name_ar}
                                  </span>
                                  {item.station_name && item.station_id && item.station_id !== station?.id && (
                                    <span className="rounded-full bg-[#f3f3f3] px-2 py-0.5 text-[11px] font-semibold text-[#707070]">
                                      {item.station_name}
                                    </span>
                                  )}
                                  {item.round_no > 1 && (
                                    <span className="rounded-full bg-[#fff4e5] px-2 py-0.5 text-xs text-[#8a4b00]">
                                      إضافة #{item.round_no}
                                    </span>
                                  )}
                                </div>
                                {item.modifiers.length > 0 && (
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {item.modifiers.map((m, idx) => (
                                      <span
                                        key={`${item.id}-m-${idx}`}
                                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                          m.icon_key === 'milk_plant' || m.icon_key === 'sugar_none'
                                            ? 'border border-[#141414] bg-white text-[#141414]'
                                            : 'bg-[#f3f3f3] text-[#141414]'
                                        }`}
                                      >
                                        {m.icon_key && <HospGlyph icon={m.icon_key} className="h-3 w-3" />}
                                        {m.name_ar}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {item.guest_label && (
                                  <div className="mt-1 inline-block rounded-full bg-[#141414] px-2.5 py-0.5 text-xs font-semibold text-white">
                                    {item.guest_label}
                                  </div>
                                )}
                                {item.note && <div className="mt-1 text-xs font-semibold text-[#8a4b00]">{item.note}</div>}
                              </div>
                            </div>

                            {/* Individual Item Stage Controls */}
                            <div className="flex shrink-0 flex-col items-end gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void progressSingleItem(card, item)}
                                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ${
                                  item.status === 'new'
                                    ? 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e5e5e5]'
                                    : item.status === 'preparing'
                                      ? 'bg-[#141414] text-white'
                                      : 'bg-[#eaf6ef] text-[#146c43]'
                                }`}
                              >
                                {item.status === 'new' ? (
                                  <>
                                    <Play className="h-3 w-3" />
                                    <span>استلام</span>
                                  </>
                                ) : item.status === 'preparing' ? (
                                  <>
                                    <Check className="h-3 w-3" />
                                    <span>جاهز</span>
                                  </>
                                ) : (
                                  <>
                                    <RotateCcw className="h-3 w-3" />
                                    <span>تم (إعادة)</span>
                                  </>
                                )}
                              </button>

                              {item.status !== 'ready' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setApologyReason(APOLOGY_PRESETS[0]);
                                    setAlsoDisableStock(false);
                                    setApologyItem({ item, locationName: card.location_name });
                                  }}
                                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#b42318] hover:bg-[#fdecea]"
                                >
                                  اعتذار
                                </button>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>

                    {/* Whole-Card Primary Action Button */}
                    {(hasNew || hasPrep) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void progressCard(card)}
                        className={`inline-flex w-full items-center justify-center gap-2 rounded-full py-4 text-lg font-semibold transition-colors landscape:py-3 landscape:text-base ${
                          hasNew ? 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e5e5e5]' : 'bg-[#141414] text-white hover:bg-[#262626]'
                        }`}
                      >
                        {hasNew ? (
                          <>
                            <Play className="h-5 w-5" />
                            <span>استلام الطلب وبدء التحضير</span>
                          </>
                        ) : (
                          <>
                            <Check className="h-5 w-5" />
                            <span>جاهز للتوصيل (الكل)</span>
                          </>
                        )}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === 'scheduled' && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {queue.scheduled_orders.length === 0 ? (
            <div className="hosp-card col-span-full flex flex-col items-center justify-center py-14 text-center text-lg text-[#707070]">
              <HospitalityLottie scene="filter_v60" className="mb-2 h-40 w-56" />
              <span>لا توجد طلبات اجتماعات مجدولة حاليا.</span>
            </div>
          ) : (
            queue.scheduled_orders.map(card => (
              <div key={card.order_id} className="hosp-card p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold">#{card.daily_number}</span>
                    {card.company_id && (
                      <span className="rounded-full border border-[#141414] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#141414]">
                        {getHospCompanyShortLabel(card.company_id)}
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-3.5 py-1 text-xs font-semibold text-white">
                    <CalendarClock className="h-3.5 w-3.5" />
                    {new Date(card.scheduled_for).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <h3 className="mt-2 text-xl font-semibold">{card.location_name}</h3>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                  {card.floor && (
                    <span className="rounded-full bg-[#f3f3f3] px-2.5 py-0.5 font-semibold text-[#141414]">
                      الطابق {card.floor}
                    </span>
                  )}
                  {card.device_name && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-2.5 py-0.5 font-semibold text-[#141414]">
                      <Tablet className="h-3 w-3" />
                      <span>الجهاز: {card.device_name}</span>
                    </span>
                  )}
                </div>
                <ul className="my-3 divide-y divide-[#f0f0f0] text-sm">
                  {card.items.map(it => (
                    <li key={it.id} className="flex justify-between py-2">
                      <span className="font-semibold">
                        {it.qty}x {it.name_ar}
                      </span>
                      {it.guest_label && <span className="text-xs text-[#707070]">{it.guest_label}</span>}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void setStationItemsStatus({ itemIds: card.items.map(i => i.id), status: 'preparing' }).then(() => {
                      setTab('active');
                      void loadQueue();
                    })
                  }
                  className="hosp-btn-soft w-full text-sm"
                >
                  بدء التحضير مبكرا الآن
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'stock' && (
        <div className="hosp-card p-5 landscape:p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 landscape:mb-3">
            <div>
              <h3 className="text-lg font-semibold landscape:text-base">إيقاف وإتاحة أصناف وخيارات المطبخ الرئيسي الموحّد فورا</h3>
              <p className="text-xs text-[#707070]">
                ينعكس التحديث فورا على جميع شركات المجموعة وتابلتات المكاتب وقاعات الاجتماعات. يمكنك إيقاف صنف كامل أو خيار تخصيص محدد (مثل حليب شوفان).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={stockSearch}
                onChange={e => setStockSearch(e.target.value)}
                placeholder="بحث عن صنف..."
                className="rounded-full bg-[#f0f0f0] px-4 py-2 text-xs outline-none focus:ring-2 focus:ring-[#141414]"
              />
              {(stationItems.some(i => !i.is_available) ||
                stationItems.some(i => i.modifier_groups.some(g => g.modifiers.some(m => m.is_available === false)))) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleEnableAllStationStock()}
                  className="rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white"
                >
                  إعادة إتاحة جميع المتوقف
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 landscape:grid-cols-2 lg:landscape:grid-cols-3 xl:landscape:grid-cols-4">
            {stationItems
              .filter(i => {
                const q = stockSearch.trim().toLowerCase();
                if (!q) return true;
                return i.name_ar.toLowerCase().includes(q) || (i.name_en ?? '').toLowerCase().includes(q);
              })
              .map(item => {
                const allMods = item.modifier_groups.flatMap(g => g.modifiers);
                return (
                  <div key={item.id} className="flex flex-col justify-between gap-3 rounded-2xl bg-[#f3f3f3] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <SquircleIcon icon={item.icon_key} size="sm" />
                        <div>
                          <div className="font-semibold">{item.name_ar}</div>
                          <div className={`text-xs font-semibold ${item.is_available ? 'text-[#146c43]' : 'text-[#b42318]'}`}>
                            {item.is_available ? 'متوفر للزوار' : 'متوقف (نافد)'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleStock(item.id, !item.is_available)}
                        className={`rounded-full px-4 py-2 text-xs font-semibold ${
                          item.is_available ? 'bg-white text-[#b42318]' : 'bg-[#141414] text-white'
                        }`}
                      >
                        {item.is_available ? 'إيقاف (نفد)' : 'إعادة إتاحة'}
                      </button>
                    </div>

                    {allMods.length > 0 && (
                      <div className="border-t border-[#e5e5e5] pt-2">
                        <div className="mb-1.5 text-[11px] font-semibold text-[#707070]">خيارات التخصيص (اضغط لإيقاف/إتاحة خيار):</div>
                        <div className="flex flex-wrap gap-1.5">
                          {allMods.map(mod => {
                            const modAvail = mod.is_available !== false;
                            return (
                              <button
                                key={mod.id}
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleModifierStock(mod.id, !modAvail)}
                                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                  modAvail
                                    ? 'bg-white text-[#141414] hover:bg-[#e8e8e8]'
                                    : 'bg-[#fdecea] text-[#b42318] line-through'
                                }`}
                              >
                                {mod.name_ar} {!modAvail ? '(نافد)' : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {tab === 'delivery' && <DeliveryHome data={data} syncSeq={syncSeq} embedded />}

      {undoTarget && (
        <div className="fixed bottom-5 start-1/2 z-40 flex -translate-x-1/2 items-center gap-4 rounded-full bg-[#141414] px-6 py-3.5 text-sm font-semibold text-white">
          <span>{undoTarget.label}</span>
          <button
            type="button"
            onClick={() => void handleUndo()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141414]"
          >
            <Undo2 className="h-3.5 w-3.5" />
            تراجع
          </button>
        </div>
      )}

      {/* Printable Tray Ticket Modal */}
      {printSlipCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-[24px] bg-white p-6">
            <div className="flex items-center justify-between border-b border-[#e6e6e6] pb-3">
              <div>
                <div className="text-xs text-[#707070]">بطاقة صينية الضيافة</div>
                <div className="text-2xl font-semibold">
                  #{printSlipCard.daily_number} - {printSlipCard.location_name}
                </div>
              </div>
              <button type="button" onClick={() => setPrintSlipCard(null)} className="rounded-full bg-[#f3f3f3] p-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-[#707070]">
              <span>
                {[
                  printSlipCard.company_id ? getHospCompanyShortLabel(printSlipCard.company_id) : null,
                  LOCATION_KIND_LABELS_AR[printSlipCard.location_kind] ?? null,
                  printSlipCard.floor ? `الطابق ${printSlipCard.floor}` : null,
                  printSlipCard.zone,
                  printSlipCard.device_name ? `الجهاز: ${printSlipCard.device_name}` : null,
                  printSlipCard.guest_name ? `الضيف: ${printSlipCard.guest_name}` : null,
                ]
                  .filter(Boolean)
                  .join(' | ')}
              </span>
            </div>
            <ul className="my-4 divide-y divide-[#efefef] text-sm">
              {printSlipCard.items.map(it => (
                <li key={it.id} className="py-2">
                  <div className="flex justify-between font-semibold">
                    <span>
                      {it.qty}x {it.name_ar}
                    </span>
                    {it.guest_label && <span>[{it.guest_label}]</span>}
                  </div>
                  {it.modifiers.length > 0 && (
                    <div className="text-xs text-[#707070]">{it.modifiers.map(m => m.name_ar).join(' - ')}</div>
                  )}
                  {it.note && <div className="text-xs text-[#8a4b00]">{it.note}</div>}
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="hosp-btn-primary inline-flex flex-1 items-center justify-center gap-2 py-3 text-sm"
              >
                <Printer className="h-4 w-4" />
                طباعة البطاقة
              </button>
              <button type="button" onClick={() => setPrintSlipCard(null)} className="hosp-btn-soft py-3 text-sm">
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {apologyItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-[24px] bg-white p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-lg font-semibold">
                <AlertTriangle className="h-5 w-5 text-[#b42318]" />
                <span>اعتذار عن "{apologyItem.item.name_ar}"</span>
              </div>
              <button type="button" onClick={() => setApologyItem(null)} className="rounded-full bg-[#f3f3f3] p-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[#707070]">سيصل الاعتذار فورا إلى تابلت {apologyItem.locationName}.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {APOLOGY_PRESETS.map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setApologyReason(preset)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    apologyReason === preset ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              className="hosp-input mt-3 text-sm"
              value={apologyReason}
              onChange={e => setApologyReason(e.target.value)}
              placeholder="سبب الاعتذار"
            />
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={alsoDisableStock} onChange={e => setAlsoDisableStock(e.target.checked)} />
              إيقاف هذا الصنف من قائمة كل المكاتب أيضا (نفد المخزون)
            </label>
            <div className="mt-5 flex gap-2">
              <button type="button" disabled={busy} onClick={() => void submitApology()} className="hosp-btn-primary flex-1">
                إرسال الاعتذار
              </button>
              <button type="button" onClick={() => setApologyItem(null)} className="hosp-btn-soft">
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

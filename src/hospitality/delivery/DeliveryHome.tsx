import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  HospBootstrap,
  HospDeliveryPreparingOrder,
  HospDeliveryQueue,
  HospDeliveryServiceRequest,
  HospOrderSerialized,
  HospOrderSerializedItem,
} from '../../types/hospitality';
import { fetchDeliveryQueue, updateDeliveryOrders } from '../shared/deviceClient';
import {
  AlertTriangle,
  Armchair,
  BellRing,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Footprints,
  GlassWater,
  HospGlyph,
  Languages,
  Layers,
  MapPin,
  MessageSquareText,
  PackageCheck,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  SquircleIcon,
  Star,
  Tablet,
  Timer,
  Truck,
  Undo2,
  Utensils,
  X,
  getHospCompanyShortLabel,
} from '../shared/HospIcons';
import { HospitalityLottie } from '../shared/HospitalityLottie';
import { hospErrorMessage } from '../shared/hospitalityLogic';
import {
  hospSounds,
  isContinuousAttentionRingActive,
  startContinuousAttentionRing,
  stopContinuousAttentionRing,
  unlockHospitalityAudio,
} from '../shared/soundEngine';
import {
  HOSP_BG_TICK_EVENT,
  dispatchHospitalityBackgroundNotification,
  syncHospitalityAppBadge,
} from '../shared/hospBackgroundEngine';
import { HospSamePairingAppBanner } from '../shared/HospSamePairingAppBanner';
import {
  DELIVERY_LANGUAGES,
  DELIVERY_UI,
  readStoredDeliveryLang,
  translateGuestSeatLabel,
  translateItemOrModifier,
  writeStoredDeliveryLang,
  type DeliveryLang,
} from './deliveryI18n';

interface Props {
  data: HospBootstrap;
  syncSeq: number;
  embedded?: boolean;
  onOpenInstallModal?: () => void;
}

type DeliveryTab = 'all' | 'ready' | 'en_route' | 'services' | 'history';

interface TrayGroup {
  locationId: string;
  companyId: string | null;
  locationName: string;
  locationKind: HospOrderSerialized['location_kind'];
  floorRaw: string | null;
  floorLabel: string;
  zone: string | null;
  deviceNames: string[];
  guestName: string | null;
  hostName: string | null;
  orders: HospOrderSerialized[];
  readyIds: string[];
  enRouteIds: string[];
  allIds: string[];
  isPinged: boolean;
  oldestWaitIso: string;
  notes: string[];
  readyItems: HospOrderSerializedItem[];
}

export function DeliveryHome({ data, syncSeq, embedded = false, onOpenInstallModal }: Props) {
  const [lang, setLang] = useState<DeliveryLang>(() => readStoredDeliveryLang());
  const langMeta = DELIVERY_LANGUAGES.find(l => l.code === lang) ?? DELIVERY_LANGUAGES[0];
  const t = DELIVERY_UI[lang];

  const [tab, setTab] = useState<DeliveryTab>('all');
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [queue, setQueue] = useState<HospDeliveryQueue>({
    orders: [],
    service_requests: [],
    preparing_addons: [],
    preparing_orders: [],
    recent_delivered: [],
  });
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [checkedAccessories, setCheckedAccessories] = useState<Record<string, boolean>>({});
  const [slipTray, setSlipTray] = useState<TrayGroup | null>(null);
  const [undoState, setUndoState] = useState<{
    orderIds: string[];
    revertTo: 'ready' | 'out_for_delivery';
    label: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const undoTimer = useRef<number | undefined>(undefined);
  const knownDeliveryAlertIdsRef = useRef<Set<string>>(new Set());
  const initialDeliveryLoadDoneRef = useRef(false);

  const selectLanguage = (next: DeliveryLang) => {
    setLang(next);
    writeStoredDeliveryLang(next);
  };

  const load = useCallback(async () => {
    try {
      const q = await fetchDeliveryQueue();
      const incomingIds = new Set<string>([
        ...q.orders.filter(o => o.status === 'ready').map(o => `r:${o.id}:${o.runner_pinged_at ?? ''}`),
        ...(q.service_requests ?? []).filter(s => s.order_status === 'new').map(s => `s:${s.order_id}`),
      ]);
      if (initialDeliveryLoadDoneRef.current && !embedded) {
        let hasBrandNew = false;
        for (const key of incomingIds) {
          if (!knownDeliveryAlertIdsRef.current.has(key)) {
            hasBrandNew = true;
            break;
          }
        }
        if (hasBrandNew) {
          hospSounds.kitchenOrderAlarm();
          const firstReady = q.orders.find(o => o.status === 'ready');
          void dispatchHospitalityBackgroundNotification({
            title: 'صينية ضيافة جاهزة للتوصيل الآن',
            body: firstReady
              ? `توصيل إلى: ${firstReady.location_name} — طلب #${firstReady.daily_number}`
              : 'يوجد طلب ضيافة أو نداء خدمة جاهز للتوصيل فوراً.',
            tag: 'hosp-delivery-ready',
            requireInteraction: true,
          });
        }
      }
      knownDeliveryAlertIdsRef.current = incomingIds;
      initialDeliveryLoadDoneRef.current = true;
      setQueue(q);
      setError(null);
    } catch (e) {
      setError(hospErrorMessage(e));
    }
  }, [embedded]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(id);
  }, [load, syncSeq]);

  // 1-second live SLA waiting clock
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const serviceRequests: HospDeliveryServiceRequest[] = useMemo(
    () => queue.service_requests ?? [],
    [queue.service_requests]
  );
  const preparingOrders: HospDeliveryPreparingOrder[] = useMemo(
    () => queue.preparing_orders ?? [],
    [queue.preparing_orders]
  );
  const recentDelivered: HospOrderSerialized[] = useMemo(
    () => queue.recent_delivered ?? [],
    [queue.recent_delivered]
  );

  const readyOrders = useMemo(() => queue.orders.filter(o => o.status === 'ready'), [queue.orders]);
  const enRouteOrders = useMemo(() => queue.orders.filter(o => o.status === 'out_for_delivery'), [queue.orders]);
  const pingedOrders = useMemo(() => queue.orders.filter(o => Boolean(o.runner_pinged_at)), [queue.orders]);
  const unpickedServices = useMemo(
    () => serviceRequests.filter(s => s.order_status === 'new'),
    [serviceRequests]
  );

  // Continuous ringing on standalone delivery devices (and when Barista pings runner!)
  const urgentAlertCount = readyOrders.length + unpickedServices.length + pingedOrders.length;
  const shouldRingAudio =
    !embedded &&
    data.company.ring_until_started !== false &&
    (readyOrders.length > 0 || unpickedServices.length > 0 || pingedOrders.length > 0);

  useEffect(() => {
    if (!embedded) syncHospitalityAppBadge(urgentAlertCount);
    if (shouldRingAudio) {
      startContinuousAttentionRing();
    } else if (!embedded) {
      stopContinuousAttentionRing();
    }
  }, [shouldRingAudio, embedded, urgentAlertCount]);

  useEffect(() => {
    if (embedded) return;
    const onBgPulse = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden' &&
        isContinuousAttentionRingActive()
      ) {
        hospSounds.attentionRingBurst(false);
      }
    };
    window.addEventListener(HOSP_BG_TICK_EVENT, onBgPulse);
    return () => window.removeEventListener(HOSP_BG_TICK_EVENT, onBgPulse);
  }, [embedded]);

  useEffect(
    () => () => {
      if (!embedded) stopContinuousAttentionRing();
    },
    [embedded]
  );

  const formatFloorLabel = useCallback(
    (floor: string | null) => (floor ? `${t.floorPrefix} ${floor}` : t.groundFloor),
    [t.floorPrefix, t.groundFloor]
  );

  const formatTimer = useCallback(
    (iso: string | null | undefined) => {
      if (!iso) return { text: '00:00', tone: 'ok' as const, mins: 0 };
      const sec = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000));
      const mins = Math.floor(sec / 60);
      const rem = sec % 60;
      const tone: 'ok' | 'warn' | 'late' = mins >= 6 ? 'late' : mins >= 3 ? 'warn' : 'ok';
      return {
        text: `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`,
        tone,
        mins,
      };
    },
    [nowMs]
  );

  // Average delivery duration in minutes today (ready_at -> delivered_at)
  const avgDeliveryMins = useMemo(() => {
    const diffs = recentDelivered
      .filter(o => o.ready_at && o.delivered_at)
      .map(o => Math.max(0.5, (Date.parse(o.delivered_at!) - Date.parse(o.ready_at!)) / 60_000));
    if (diffs.length === 0) return 0;
    const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    return Math.round(avg * 10) / 10;
  }, [recentDelivered]);

  // Distinct floors across active orders + service requests
  const availableFloors = useMemo(() => {
    const set = new Set<string>();
    for (const o of queue.orders) set.add(o.floor ?? '__GROUND__');
    for (const s of serviceRequests) set.add(s.floor ?? '__GROUND__');
    return [...set].sort();
  }, [queue.orders, serviceRequests]);

  // Filter & group active orders by Floor -> Office Tray
  const floors = useMemo(() => {
    const q = search.trim().toLowerCase();
    const relevantOrders = queue.orders.filter(o => {
      if (tab === 'ready' && o.status !== 'ready') return false;
      if (tab === 'en_route' && o.status !== 'out_for_delivery') return false;
      if (tab === 'services' || tab === 'history') return false;
      const fKey = o.floor ?? '__GROUND__';
      if (floorFilter !== 'ALL' && fKey !== floorFilter) return false;
      if (!q) return true;
      return (
        o.location_name.toLowerCase().includes(q) ||
        (getHospCompanyShortLabel(o.company_id, 'ar') ?? '').toLowerCase().includes(q) ||
        o.company_id.toLowerCase().includes(q) ||
        (o.device_name ?? '').toLowerCase().includes(q) ||
        (o.guest_name ?? '').toLowerCase().includes(q) ||
        (o.host_employee_name ?? '').toLowerCase().includes(q) ||
        String(o.daily_number).includes(q)
      );
    });

    const byFloor = new Map<string, Map<string, HospOrderSerialized[]>>();
    for (const o of relevantOrders) {
      const fKey = o.floor ?? '__GROUND__';
      if (!byFloor.has(fKey)) byFloor.set(fKey, new Map());
      const locMap = byFloor.get(fKey)!;
      locMap.set(o.location_id, [...(locMap.get(o.location_id) ?? []), o]);
    }

    return [...byFloor.entries()].map(([fKey, locMap]) => {
      const sampleFloor = fKey === '__GROUND__' ? null : fKey;
      const floorLabel = formatFloorLabel(sampleFloor);
      const trays: TrayGroup[] = [...locMap.values()].map(orders => {
        const first = orders[0];
        const readyIds = orders.filter(o => o.status === 'ready').map(o => o.id);
        const enRouteIds = orders.filter(o => o.status === 'out_for_delivery').map(o => o.id);
        const waitTimestamps = orders.map(o => o.ready_at || o.created_at);
        const oldestWaitIso = waitTimestamps.sort()[0] ?? first.created_at;
        const notes = orders.map(o => o.note?.trim()).filter((x): x is string => Boolean(x));
        const readyItems = orders.flatMap(o => o.items).filter(i => i.status === 'ready');
        const deviceNames = Array.from(
          new Set(orders.map(o => o.device_name?.trim()).filter((x): x is string => Boolean(x)))
        );

        return {
          locationId: first.location_id,
          companyId: first.company_id ?? null,
          locationName: first.location_name,
          locationKind: first.location_kind,
          floorRaw: first.floor,
          floorLabel,
          zone: first.zone,
          deviceNames,
          guestName: orders.find(o => o.guest_name)?.guest_name ?? null,
          hostName: orders.find(o => o.host_employee_name)?.host_employee_name ?? null,
          orders,
          readyIds,
          enRouteIds,
          allIds: orders.map(o => o.id),
          isPinged: orders.some(o => Boolean(o.runner_pinged_at)),
          oldestWaitIso,
          notes,
          readyItems,
        };
      });

      return { fKey, floorLabel, trays };
    });
  }, [queue.orders, tab, floorFilter, search, formatFloorLabel]);

  const filteredServices = useMemo(() => {
    if (tab === 'ready' || tab === 'en_route' || tab === 'history') return [];
    const q = search.trim().toLowerCase();
    return serviceRequests.filter(s => {
      const fKey = s.floor ?? '__GROUND__';
      if (floorFilter !== 'ALL' && fKey !== floorFilter) return false;
      if (!q) return true;
      return (
        s.location_name.toLowerCase().includes(q) ||
        (getHospCompanyShortLabel(s.company_id, 'ar') ?? '').toLowerCase().includes(q) ||
        (s.company_id ?? '').toLowerCase().includes(q) ||
        (s.device_name ?? '').toLowerCase().includes(q) ||
        (s.guest_name ?? '').toLowerCase().includes(q) ||
        String(s.daily_number).includes(q)
      );
    });
  }, [serviceRequests, tab, floorFilter, search]);

  const act = async (
    orderIds: string[],
    status: 'ready' | 'out_for_delivery' | 'delivered',
    undoMeta?: { revertTo: 'ready' | 'out_for_delivery'; label: string }
  ) => {
    if (orderIds.length === 0) return;
    void unlockHospitalityAudio();
    if (!embedded && (status === 'out_for_delivery' || status === 'delivered')) {
      stopContinuousAttentionRing();
    }
    setBusy(true);
    try {
      await updateDeliveryOrders(orderIds, status);
      if (undoMeta) {
        window.clearTimeout(undoTimer.current);
        setUndoState({ orderIds, revertTo: undoMeta.revertTo, label: undoMeta.label });
        undoTimer.current = window.setTimeout(() => setUndoState(null), 12_000);
      }
      await load();
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const pickupAllUrgent = async () => {
    const ids = [
      ...readyOrders.map(o => o.id),
      ...unpickedServices.map(s => s.order_id),
    ];
    await act(ids, 'out_for_delivery');
  };

  const handleUndo = async () => {
    if (!undoState) return;
    const target = undoState;
    setUndoState(null);
    window.clearTimeout(undoTimer.current);
    await act(target.orderIds, target.revertTo);
  };

  const toggleItemCheck = (itemId: string) => {
    setCheckedItems(prev => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const checkAllOnTray = (tray: TrayGroup, accKeys: string[]) => {
    const allChecked =
      tray.readyItems.every(i => checkedItems[i.id]) && accKeys.every(k => checkedAccessories[k]);
    const nextVal = !allChecked;
    setCheckedItems(prev => {
      const copy = { ...prev };
      for (const i of tray.readyItems) copy[i.id] = nextVal;
      return copy;
    });
    setCheckedAccessories(prev => {
      const copy = { ...prev };
      for (const k of accKeys) copy[k] = nextVal;
      return copy;
    });
  };

  const computeAccessories = (items: HospOrderSerializedItem[]) => {
    const list: Array<{ key: string; label: string }> = [];
    const hasCoffee = items.some(i => i.icon_key === 'saudi_coffee' || i.icon_key === 'hot_coffee');
    const hasHotDrink = items.some(i => i.icon_key === 'hot_coffee' || i.icon_key === 'tea_herbs');
    const hasFood = items.some(i => i.icon_key === 'sweets_dates' || i.icon_key === 'light_bites');

    if (hasCoffee) list.push({ key: 'water', label: t.accessoryWater });
    if (hasFood || items.length >= 2) list.push({ key: 'napkins', label: t.accessoryNapkins });
    if (hasHotDrink) list.push({ key: 'stirrer', label: t.accessoryStirrer });
    return list;
  };

  const serviceIcon = (type: HospDeliveryServiceRequest['service_type']) => {
    switch (type) {
      case 'water_refill':
        return GlassWater;
      case 'napkins_utensils':
        return Utensils;
      case 'clear_table':
        return Sparkles;
      default:
        return BellRing;
    }
  };

  return (
    <div
      dir={langMeta.dir}
      className={embedded ? 'flex flex-col gap-3.5' : 'mx-auto flex max-w-6xl flex-col gap-4 p-5 landscape:max-w-7xl landscape:gap-3 landscape:p-4'}
    >
      {!embedded && (
        <HospSamePairingAppBanner
          data={data}
          variant="delivery"
          onOpenInstallModal={onOpenInstallModal}
        />
      )}

      {/* 1. Multilingual Switcher Strip (8 Runner Languages) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#efefef] bg-[#fafafa] px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 px-2 text-xs font-semibold text-[#707070]">
            <Languages className="h-4 w-4 text-[#141414]" />
          </span>
          {DELIVERY_LANGUAGES.map(l => (
            <button
              key={l.code}
              type="button"
              onClick={() => selectLanguage(l.code)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                lang === l.code ? 'bg-[#141414] text-white' : 'bg-white text-[#141414] hover:bg-[#eaeaea]'
              }`}
            >
              {l.nativeLabel}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#eaeaea]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>{t.refresh}</span>
        </button>
      </div>

      {/* 2. Urgent Pickup / Barista Ping Alert Banner */}
      {(readyOrders.length > 0 || unpickedServices.length > 0 || pingedOrders.length > 0) && (
        <div
          role="alert"
          className="hosp-ring-banner flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5 text-white landscape:px-4 landscape:py-2.5"
        >
          <div className="flex items-center gap-3">
            <BellRing className="h-6 w-6 shrink-0 animate-bounce" />
            <div>
              <div className="text-base font-semibold">
                {t.ringAlertTitle(readyOrders.length + unpickedServices.length || urgentAlertCount)}
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {readyOrders.map(ro => {
                  const compLabel = getHospCompanyShortLabel(ro.company_id, lang);
                  return (
                    <span
                      key={ro.id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold text-white"
                    >
                      <span>#{ro.daily_number}</span>
                      {compLabel && <span>[{compLabel}]</span>}
                      <span>{ro.location_name}</span>
                      <span>({formatFloorLabel(ro.floor)})</span>
                      {ro.device_name && (
                        <span>
                          | {t.deviceLabel}: {ro.device_name}
                        </span>
                      )}
                    </span>
                  );
                })}
                {unpickedServices.map(us => {
                  const compLabel = getHospCompanyShortLabel(us.company_id, lang);
                  return (
                    <span
                      key={us.order_id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold text-white"
                    >
                      <span>#{us.daily_number}</span>
                      {compLabel && <span>[{compLabel}]</span>}
                      <span>{us.location_name}</span>
                      {us.device_name && (
                        <span>
                          | {t.deviceLabel}: {us.device_name}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
              <div className="mt-1 text-xs text-white/80">{t.ringAlertSub}</div>
            </div>
          </div>

          {(readyOrders.length > 0 || unpickedServices.length > 0) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void pickupAllUrgent()}
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#141414] hover:bg-[#f0f0f0]"
            >
              <PackageCheck className="h-4 w-4" />
              <span>{t.pickupAllReadyNow}</span>
            </button>
          )}
        </div>
      )}

      {/* 3. Header + 5 Live Operational KPIs */}
      <div className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-center">
        <div>
          <h2 className="text-2xl font-semibold leading-tight landscape:text-xl">{t.title}</h2>
          <p className="mt-0.5 text-xs text-[#707070]">{t.subtitle}</p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <div className="rounded-2xl border border-[#efefef] bg-white px-3.5 py-2">
            <div className="text-[11px] font-semibold text-[#707070]">{t.kpiReady}</div>
            <div className="mt-0.5 text-xl font-semibold text-[#141414]">{readyOrders.length}</div>
          </div>
          <div className="rounded-2xl border border-[#efefef] bg-white px-3.5 py-2">
            <div className="text-[11px] font-semibold text-[#707070]">{t.kpiEnRoute}</div>
            <div className="mt-0.5 text-xl font-semibold text-[#141414]">{enRouteOrders.length}</div>
          </div>
          <div className="rounded-2xl border border-[#efefef] bg-white px-3.5 py-2">
            <div className="text-[11px] font-semibold text-[#707070]">{t.kpiServices}</div>
            <div className="mt-0.5 text-xl font-semibold text-[#141414]">{serviceRequests.length}</div>
          </div>
          <div className="rounded-2xl border border-[#efefef] bg-white px-3.5 py-2">
            <div className="text-[11px] font-semibold text-[#707070]">{t.kpiDeliveredToday}</div>
            <div className="mt-0.5 text-xl font-semibold text-[#146c43]">{recentDelivered.length}</div>
          </div>
          <div className="col-span-2 rounded-2xl border border-[#efefef] bg-white px-3.5 py-2 sm:col-span-1">
            <div className="text-[11px] font-semibold text-[#707070]">{t.kpiAvgMinutes}</div>
            <div className="mt-0.5 text-xl font-semibold text-[#141414]">
              {avgDeliveryMins > 0 ? `${avgDeliveryMins} ${t.minShort}` : '--'}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Stage Tabs + Search + Floor Filter */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <nav className="flex flex-wrap gap-1 rounded-full bg-[#f3f3f3] p-1" role="tablist">
            {(
              [
                ['all', `${t.tabAll} (${queue.orders.length + serviceRequests.length})`],
                ['ready', `${t.tabReady} (${readyOrders.length})`],
                ['en_route', `${t.tabEnRoute} (${enRouteOrders.length})`],
                ['services', `${t.tabServices} (${serviceRequests.length})`],
                ['history', `${t.tabHistory} (${preparingOrders.length}/${recentDelivered.length})`],
              ] as Array<[DeliveryTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                  tab === id ? 'bg-[#141414] text-white' : 'text-[#141414] hover:bg-[#e5e5e5]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="relative min-w-[220px] max-w-xs flex-1">
            <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#707070]" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full rounded-full bg-[#f0f0f0] py-2 pe-4 ps-9 text-xs outline-none focus:ring-2 focus:ring-[#141414]"
            />
          </div>
        </div>

        {availableFloors.length > 1 && tab !== 'history' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFloorFilter('ALL')}
              className={`rounded-full px-3.5 py-1 text-xs font-semibold ${
                floorFilter === 'ALL' ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414]'
              }`}
            >
              {t.allFloors}
            </button>
            {availableFloors.map(fKey => {
              const label = formatFloorLabel(fKey === '__GROUND__' ? null : fKey);
              return (
                <button
                  key={fKey}
                  type="button"
                  onClick={() => setFloorFilter(fKey)}
                  className={`rounded-full px-3.5 py-1 text-xs font-semibold ${
                    floorFilter === fKey ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {error && <p className="rounded-2xl bg-[#fdecea] p-3 text-sm text-[#b42318]">{error}</p>}

      {/* 5. Quick Office Service Requests Section */}
      {filteredServices.length > 0 && (
        <section className="grid gap-3 md:grid-cols-2 lg:landscape:grid-cols-3">
          {filteredServices.map(svc => {
            const Icon = serviceIcon(svc.service_type);
            const timer = formatTimer(svc.created_at);
            const isAccepted = svc.order_status === 'out_for_delivery' || svc.order_status === 'preparing';

            return (
              <div
                key={svc.order_id}
                className={`flex flex-col justify-between gap-3 rounded-[24px] border-2 bg-white p-4 ${
                  !isAccepted ? 'border-[#b42318]' : 'border-[#141414]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-3">
                    <SquircleIcon size="md" active={!isAccepted}>
                      <Icon className="h-5 w-5" />
                    </SquircleIcon>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[#141414] px-2.5 py-0.5 text-xs font-semibold text-white">
                          #{svc.daily_number}
                        </span>
                        {svc.company_id && (
                          <span className="rounded-full border border-[#141414] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#141414]">
                            {getHospCompanyShortLabel(svc.company_id, lang)}
                          </span>
                        )}
                        <span className="rounded-full bg-[#f3f3f3] px-2.5 py-0.5 text-[11px] font-semibold">
                          {t.locationKinds[svc.location_kind] ?? svc.location_kind}
                        </span>
                        <span className="rounded-full bg-[#f3f3f3] px-2.5 py-0.5 text-[11px] font-semibold">
                          {formatFloorLabel(svc.floor)}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-lg font-semibold leading-snug">{svc.location_name}</h3>
                      {svc.device_name && (
                        <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-2.5 py-0.5 text-[11px] font-semibold text-[#141414]">
                          <Tablet className="h-3 w-3" />
                          <span>
                            {t.deviceLabel}: {svc.device_name}
                          </span>
                        </div>
                      )}
                      <p className="mt-1 text-sm font-semibold text-[#141414]">
                        {t.services[svc.service_type] ?? svc.service_type}
                      </p>
                      {svc.note && <p className="mt-1 text-xs text-[#8a4b00]">{svc.note}</p>}
                    </div>
                  </div>

                  <span
                    dir="ltr"
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-xs font-semibold ${
                      timer.tone === 'late'
                        ? 'bg-[#fdecea] text-[#b42318]'
                        : timer.tone === 'warn'
                          ? 'bg-[#fff4e5] text-[#8a4b00]'
                          : 'bg-[#eaf6ef] text-[#146c43]'
                    }`}
                  >
                    <Timer className="h-3.5 w-3.5" />
                    {timer.text}
                  </span>
                </div>

                <div className="flex gap-2">
                  {!isAccepted && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void act([svc.order_id], 'out_for_delivery', {
                          revertTo: 'ready',
                          label: t.undoPickedUpToast(svc.location_name),
                        })
                      }
                      className="flex-1 rounded-full bg-[#f3f3f3] py-2.5 text-xs font-semibold text-[#141414] hover:bg-[#e5e5e5]"
                    >
                      {t.acceptServiceBtn}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void act([svc.order_id], 'delivered', {
                        revertTo: 'out_for_delivery',
                        label: t.undoDeliveredToast(svc.location_name),
                      })
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#141414] py-2.5 text-xs font-semibold text-white hover:bg-[#262626]"
                  >
                    <CheckCheck className="h-4 w-4" />
                    <span>{t.completeServiceBtn}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* 6. Upcoming Preparing Pipeline & Delivered History Tab */}
      {tab === 'history' ? (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Upcoming Orders Preparing in Bar/Kitchen */}
          <section className="hosp-card p-5 lg:col-span-5">
            <div className="mb-3 flex items-center gap-2">
              <Clock className="h-5 w-5" />
              <h3 className="text-base font-semibold">{t.preparingPipelineTitle}</h3>
            </div>
            {preparingOrders.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#707070]">{t.preparingPipelineEmpty}</p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {preparingOrders.map(po => (
                  <li key={po.id} className="flex items-center justify-between gap-3 rounded-2xl bg-[#f3f3f3] p-3.5">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold">
                          #{po.daily_number}
                        </span>
                        {po.company_id && (
                          <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[#141414]">
                            {getHospCompanyShortLabel(po.company_id, lang)}
                          </span>
                        )}
                        <span className="text-xs text-[#707070]">{formatFloorLabel(po.floor)}</span>
                      </div>
                      <div className="mt-1 font-semibold">{po.location_name}</div>
                      {po.device_name && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#707070]">
                          <Tablet className="h-3 w-3" />
                          <span>
                            {t.deviceLabel}: {po.device_name}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="text-end">
                      <span
                        className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${
                          po.is_on_hold ? 'bg-[#fff4e5] text-[#8a4b00]' : 'bg-white text-[#141414]'
                        }`}
                      >
                        {po.is_on_hold ? t.statusOnHold : `${po.ready_qty}/${po.total_qty} ${t.statusPreparing}`}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Delivered Today Log + Undo */}
          <section className="hosp-card p-5 lg:col-span-7">
            <div className="mb-3 flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-[#146c43]" />
              <h3 className="text-base font-semibold">{t.deliveredTodayTitle}</h3>
            </div>
            {recentDelivered.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#707070]">{t.deliveredTodayEmpty}</p>
            ) : (
              <ul className="divide-y divide-[#efefef]">
                {recentDelivered.map(ord => {
                  const deliveredAgoMs = ord.delivered_at ? nowMs - Date.parse(ord.delivered_at) : Infinity;
                  const canRevert = deliveredAgoMs <= 14 * 60_000;
                  const durMin =
                    ord.ready_at && ord.delivered_at
                      ? Math.max(1, Math.round((Date.parse(ord.delivered_at) - Date.parse(ord.ready_at)) / 60_000))
                      : null;

                  return (
                    <li key={ord.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#f3f3f3] px-2.5 py-0.5 text-xs font-semibold">
                            #{ord.daily_number}
                          </span>
                          {ord.company_id && (
                            <span className="rounded-full border border-[#e0e0e0] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#141414]">
                              {getHospCompanyShortLabel(ord.company_id, lang)}
                            </span>
                          )}
                          <span className="font-semibold">{ord.location_name}</span>
                          <span className="text-xs text-[#707070]">{formatFloorLabel(ord.floor)}</span>
                          {ord.device_name && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-2.5 py-0.5 text-[11px] font-semibold text-[#141414]">
                              <Tablet className="h-3 w-3" />
                              <span>
                                {t.deviceLabel}: {ord.device_name}
                              </span>
                            </span>
                          )}
                          {durMin !== null && (
                            <span className="rounded-full bg-[#eaf6ef] px-2.5 py-0.5 text-xs font-semibold text-[#146c43]">
                              {durMin} {t.minShort}
                            </span>
                          )}
                          {ord.guest_rating && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#141414] px-2.5 py-0.5 text-xs font-semibold text-white">
                              <Star className="h-3 w-3" />
                              {ord.guest_rating}/5
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-[#707070]">
                          {ord.order_kind === 'service' && ord.service_type
                            ? t.services[ord.service_type]
                            : ord.items
                                .map(i => `${i.qty}x ${translateItemOrModifier(i.name_ar, i.name_en, lang).primary}`)
                                .join(' | ')}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {ord.delivered_at && (
                          <span className="text-xs text-[#707070]" dir="ltr">
                            {new Date(ord.delivered_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                        {canRevert && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void act([ord.id], 'out_for_delivery')}
                            className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-3 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#e5e5e5]"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{t.revertDeliveryBtn}</span>
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      ) : floors.length === 0 && filteredServices.length === 0 ? (
        <div className="hosp-card flex flex-col items-center justify-center py-12 text-center">
          <HospitalityLottie scene="iced_ready" className="h-36 w-52" />
          <p className="mt-3 text-xl font-semibold">{t.emptyTitle}</p>
          <p className="mt-1 text-sm text-[#707070]">{t.emptySub}</p>
        </div>
      ) : (
        /* 7. Floor-Grouped Office Trays with Checklist, Seat Map & Batch Controls */
        <div className="flex flex-col gap-5">
          {floors.map(({ fKey, floorLabel, trays }) => {
            const readyIdsOnFloor = trays.flatMap(tr => tr.readyIds);
            const enRouteIdsOnFloor = trays.flatMap(tr => tr.enRouteIds);

            return (
              <section key={fKey} className="hosp-card p-5 landscape:p-4">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 border-b border-[#f0f0f0] pb-3">
                  <div className="flex items-center gap-2 text-lg font-semibold">
                    <Layers className="h-5 w-5" />
                    <span>{floorLabel}</span>
                    <span className="rounded-full bg-[#f3f3f3] px-3 py-0.5 text-xs">
                      {trays.length} {t.destinationsUnit}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {readyIdsOnFloor.length > 1 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void act(readyIdsOnFloor, 'out_for_delivery', {
                            revertTo: 'ready',
                            label: t.undoPickedUpToast(floorLabel),
                          })
                        }
                        className="hosp-btn-soft inline-flex items-center gap-2 py-2 text-xs"
                      >
                        <PackageCheck className="h-4 w-4" />
                        <span>{t.pickupFloorBatch(floorLabel, readyIdsOnFloor.length)}</span>
                      </button>
                    )}

                    {enRouteIdsOnFloor.length > 1 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void act(enRouteIdsOnFloor, 'delivered', {
                            revertTo: 'out_for_delivery',
                            label: t.undoDeliveredToast(floorLabel),
                          })
                        }
                        className="hosp-btn-primary inline-flex items-center gap-2 py-2 text-xs"
                      >
                        <CheckCheck className="h-4 w-4" />
                        <span>{t.deliverFloorBatch(floorLabel, enRouteIdsOnFloor.length)}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2 lg:landscape:grid-cols-3">
                  {trays.map(tray => {
                    const timer = formatTimer(tray.oldestWaitIso);
                    const siblingPreparing = preparingOrders.find(p => p.location_id === tray.locationId);
                    const accessories = computeAccessories(tray.readyItems);
                    const accKeys = accessories.map(a => `${tray.locationId}:${a.key}`);
                    const checkedCount =
                      tray.readyItems.filter(i => checkedItems[i.id]).length +
                      accKeys.filter(k => checkedAccessories[k]).length;
                    const totalCheckable = tray.readyItems.length + accKeys.length;
                    const isAllEnRoute = tray.readyIds.length === 0 && tray.enRouteIds.length > 0;

                    return (
                      <article
                        key={tray.locationId}
                        className={`flex flex-col justify-between rounded-[24px] p-4 transition-colors ${
                          tray.isPinged
                            ? 'border-2 border-[#b42318] bg-[#fdecea]/25'
                            : isAllEnRoute
                              ? 'border-2 border-[#141414] bg-[#fafafa]'
                              : 'border border-[#e6e6e6] bg-[#f7f7f7]'
                        }`}
                      >
                        <div>
                          {/* Urgent Barista Ping Badge */}
                          {tray.isPinged && (
                            <div className="mb-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#b42318] px-3 py-1 text-xs font-semibold text-white">
                              <BellRing className="h-3.5 w-3.5 animate-bounce" />
                              <span>{t.urgentBarPing}</span>
                            </div>
                          )}

                          {/* Destination Header */}
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {tray.companyId && (
                                  <span className="rounded-full border border-[#141414] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#141414]">
                                    {getHospCompanyShortLabel(tray.companyId, lang)}
                                  </span>
                                )}
                                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#141414]">
                                  {t.locationKinds[tray.locationKind] ?? tray.locationKind}
                                </span>
                                {isAllEnRoute ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#141414] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                                    <Footprints className="h-3 w-3" />
                                    {t.statusEnRoute}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf6ef] px-2.5 py-0.5 text-[11px] font-semibold text-[#146c43]">
                                    <Truck className="h-3 w-3" />
                                    {t.statusReady}
                                  </span>
                                )}
                                {tray.orders.map(o => (
                                  <span key={o.id} className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold">
                                    #{o.daily_number}
                                  </span>
                                ))}
                              </div>

                              <h3 className="mt-2 flex items-center gap-1.5 text-xl font-semibold leading-snug">
                                <MapPin className="h-5 w-5 shrink-0" />
                                <span>{tray.locationName}</span>
                              </h3>

                              {tray.deviceNames.length > 0 && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {tray.deviceNames.map(dName => (
                                    <span
                                      key={dName}
                                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#141414]"
                                    >
                                      <Tablet className="h-3 w-3" />
                                      <span>
                                        {t.deviceLabel}: {dName}
                                      </span>
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#707070]">
                                {tray.zone && <span>{tray.zone}</span>}
                                {tray.guestName && (
                                  <span>
                                    {t.guestLabel}: <strong className="text-[#141414]">{tray.guestName}</strong>
                                  </span>
                                )}
                                {tray.hostName && (
                                  <span>
                                    {t.hostLabel}: <strong className="text-[#141414]">{tray.hostName}</strong>
                                  </span>
                                )}
                              </div>
                            </div>

                            <span
                              dir="ltr"
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 font-mono text-xs font-semibold ${
                                timer.tone === 'late'
                                  ? 'bg-[#fdecea] text-[#b42318]'
                                  : timer.tone === 'warn'
                                    ? 'bg-[#fff4e5] text-[#8a4b00]'
                                    : 'bg-white text-[#146c43]'
                              }`}
                            >
                              <Timer className="h-3.5 w-3.5" />
                              {timer.text}
                            </span>
                          </div>

                          {/* Serving Notes */}
                          {tray.notes.length > 0 && (
                            <div className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-[#fff4e5] px-3 py-2 text-xs font-semibold text-[#8a4b00]">
                              <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <div>
                                <span>{t.orderNoteLabel}: </span>
                                <span>{tray.notes.join(' | ')}</span>
                              </div>
                            </div>
                          )}

                          {/* Cross-Station / Sibling Preparing Sync Warning */}
                          {siblingPreparing && (
                            <div className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#8a4b00] border border-[#f5d8a8]">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>
                                {t.preparingSiblingWarn(
                                  siblingPreparing.daily_number,
                                  siblingPreparing.ready_qty,
                                  siblingPreparing.total_qty
                                )}
                              </span>
                            </div>
                          )}

                          {/* Tray Checklist Header */}
                          <div className="mt-3 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#707070]">
                            <span>{t.trayChecklistHint}</span>
                            {totalCheckable > 0 && (
                              <button
                                type="button"
                                onClick={() => checkAllOnTray(tray, accKeys)}
                                className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#141414] hover:bg-[#eaeaea]"
                              >
                                {t.checkAllItems} ({checkedCount}/{totalCheckable})
                              </button>
                            )}
                          </div>

                          {/* Interactive Tray Items List */}
                          <ul className="mt-1.5 divide-y divide-[#efefef] rounded-2xl bg-white px-3 py-1">
                            {tray.readyItems.map(item => {
                              const trName = translateItemOrModifier(item.name_ar, item.name_en, lang);
                              const seatLabel = translateGuestSeatLabel(item.guest_label, lang);
                              const isChecked = Boolean(checkedItems[item.id]);

                              return (
                                <li key={item.id} className="py-2.5">
                                  <button
                                    type="button"
                                    onClick={() => toggleItemCheck(item.id)}
                                    className="flex w-full items-start justify-between gap-2 text-start"
                                  >
                                    <div className="flex items-start gap-2.5">
                                      <span
                                        className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                          isChecked
                                            ? 'border-[#146c43] bg-[#146c43] text-white'
                                            : 'border-[#cccccc] bg-white'
                                        }`}
                                      >
                                        {isChecked && <Check className="h-3 w-3" />}
                                      </span>

                                      <div>
                                        <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#141414]">
                                          <HospGlyph icon={item.icon_key} className="h-4 w-4 shrink-0" />
                                          <span>
                                            {item.qty}x {trName.primary}
                                          </span>
                                          {item.round_no > 1 && (
                                            <span className="rounded-full bg-[#fff4e5] px-2 py-0.5 text-[10px] font-semibold text-[#8a4b00]">
                                              +{item.round_no}
                                            </span>
                                          )}
                                        </div>

                                        {trName.secondary && (
                                          <div className="text-[11px] text-[#707070]" dir="rtl">
                                            {trName.secondary}
                                          </div>
                                        )}

                                        {item.modifiers.length > 0 && (
                                          <div className="mt-1 flex flex-wrap gap-1">
                                            {item.modifiers.map((m, mIdx) => {
                                              const trMod = translateItemOrModifier(m.name_ar, m.name_en, lang);
                                              return (
                                                <span
                                                  key={`${item.id}-m-${mIdx}`}
                                                  className="rounded-full bg-[#f3f3f3] px-2 py-0.5 text-[11px] font-semibold text-[#141414]"
                                                >
                                                  {trMod.primary}
                                                </span>
                                              );
                                            })}
                                          </div>
                                        )}

                                        {item.note && (
                                          <div className="mt-1 text-[11px] font-semibold text-[#8a4b00]">{item.note}</div>
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex shrink-0 flex-col items-end gap-1">
                                      {seatLabel && (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-[#141414] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                                          <Armchair className="h-3 w-3" />
                                          {seatLabel}
                                        </span>
                                      )}
                                      {item.station_name && (
                                        <span className="rounded-full bg-[#f3f3f3] px-2 py-0.5 text-[10px] font-semibold text-[#707070]">
                                          {item.station_name}
                                        </span>
                                      )}
                                    </div>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>

                          {/* Recommended Tray Accessories Chips */}
                          {accessories.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {accessories.map(acc => {
                                const accKey = `${tray.locationId}:${acc.key}`;
                                const done = Boolean(checkedAccessories[accKey]);
                                return (
                                  <button
                                    key={acc.key}
                                    type="button"
                                    onClick={() =>
                                      setCheckedAccessories(prev => ({ ...prev, [accKey]: !prev[accKey] }))
                                    }
                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                      done
                                        ? 'bg-[#eaf6ef] text-[#146c43]'
                                        : 'bg-white text-[#707070] hover:text-[#141414]'
                                    }`}
                                  >
                                    {done && <Check className="h-3 w-3" />}
                                    <span>{acc.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Tray Action Toolbar */}
                        <div className="mt-3.5 flex flex-col gap-2 border-t border-[#e8e8e8] pt-3">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSlipTray(tray)}
                              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#eaeaea]"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              <span>{t.traySlipBtn}</span>
                            </button>

                            {isAllEnRoute && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void act(tray.enRouteIds, 'ready')}
                                className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#707070] hover:text-[#141414]"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>{t.returnToCounterBtn}</span>
                              </button>
                            )}
                          </div>

                          <div className="flex gap-2">
                            {tray.readyIds.length > 0 && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void act(tray.readyIds, 'out_for_delivery', {
                                    revertTo: 'ready',
                                    label: t.undoPickedUpToast(tray.locationName),
                                  })
                                }
                                className="flex-1 rounded-full bg-white py-2.5 text-xs font-semibold text-[#141414] border border-[#141414] hover:bg-[#f0f0f0]"
                              >
                                {t.pickupTrayBtn(tray.readyIds.length)}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void act(tray.allIds, 'delivered', {
                                  revertTo: tray.enRouteIds.length > 0 ? 'out_for_delivery' : 'ready',
                                  label: t.undoDeliveredToast(tray.locationName),
                                })
                              }
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#141414] py-2.5 text-xs font-semibold text-white hover:bg-[#262626]"
                            >
                              <CheckCheck className="h-4 w-4" />
                              <span>{t.deliverToOfficeBtn}</span>
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* 8. Floating 12-Second Undo Toast */}
      {undoState && (
        <div className="fixed bottom-5 start-1/2 z-40 flex -translate-x-1/2 items-center gap-4 rounded-full bg-[#141414] px-6 py-3.5 text-sm font-semibold text-white">
          <span>{undoState.label}</span>
          <button
            type="button"
            onClick={() => void handleUndo()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141414]"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>{t.undoBtn}</span>
          </button>
        </div>
      )}

      {/* 9. Printable Tray Routing & Seat Distribution Modal */}
      {slipTray && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-[24px] bg-white p-6">
            <div className="flex items-start justify-between border-b border-[#efefef] pb-3">
              <div>
                <div className="text-xs font-semibold text-[#707070]">{t.slipModalTitle}</div>
                <h3 className="mt-0.5 text-2xl font-semibold">{slipTray.locationName}</h3>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#707070]">
                  {slipTray.companyId && (
                    <span className="font-semibold text-[#141414]">
                      {getHospCompanyShortLabel(slipTray.companyId, lang)} |
                    </span>
                  )}
                  <span>{slipTray.floorLabel}</span>
                  {slipTray.zone && <span>| {slipTray.zone}</span>}
                  {slipTray.deviceNames.length > 0 && (
                    <span>
                      | {t.deviceLabel}: <strong className="text-[#141414]">{slipTray.deviceNames.join(', ')}</strong>
                    </span>
                  )}
                  {slipTray.guestName && (
                    <span>
                      | {t.guestLabel}: {slipTray.guestName}
                    </span>
                  )}
                  {slipTray.hostName && (
                    <span>
                      | {t.hostLabel}: {slipTray.hostName}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSlipTray(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f3f3]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4">
              {slipTray.notes.length > 0 && (
                <div className="mb-3 rounded-2xl bg-[#fff4e5] p-3 text-xs font-semibold text-[#8a4b00]">
                  {t.orderNoteLabel}: {slipTray.notes.join(' | ')}
                </div>
              )}

              <div className="mb-2 text-xs font-semibold text-[#707070]">{t.slipSeatDistribution}</div>

              {(() => {
                const bySeat = new Map<string, HospOrderSerializedItem[]>();
                for (const item of slipTray.readyItems) {
                  const seat = translateGuestSeatLabel(item.guest_label, lang) || t.slipGeneralTray;
                  bySeat.set(seat, [...(bySeat.get(seat) ?? []), item]);
                }
                return (
                  <div className="flex flex-col gap-3">
                    {[...bySeat.entries()].map(([seat, items]) => (
                      <div key={seat} className="rounded-2xl border border-[#efefef] bg-[#fafafa] p-3.5">
                        <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-[#141414]">
                          <Armchair className="h-4 w-4" />
                          <span>{seat}</span>
                        </div>
                        <ul className="divide-y divide-[#ebebeb] text-sm">
                          {items.map(it => {
                            const trName = translateItemOrModifier(it.name_ar, it.name_en, lang);
                            return (
                              <li key={it.id} className="py-1.5">
                                <div className="flex justify-between font-semibold">
                                  <span>
                                    {it.qty}x {trName.primary}
                                  </span>
                                  {trName.secondary && (
                                    <span className="text-xs font-normal text-[#707070]" dir="rtl">
                                      {trName.secondary}
                                    </span>
                                  )}
                                </div>
                                {it.modifiers.length > 0 && (
                                  <div className="text-xs text-[#707070]">
                                    {it.modifiers
                                      .map(m => translateItemOrModifier(m.name_ar, m.name_en, lang).primary)
                                      .join(' - ')}
                                  </div>
                                )}
                                {it.note && <div className="text-xs text-[#8a4b00]">{it.note}</div>}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            <div className="flex gap-2 border-t border-[#efefef] pt-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="hosp-btn-primary inline-flex flex-1 items-center justify-center gap-2 py-3 text-sm"
              >
                <Printer className="h-4 w-4" />
                <span>{t.printBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => setSlipTray(null)}
                className="hosp-btn-soft py-3 text-sm"
              >
                {t.closeBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

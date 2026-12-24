import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  HospBootstrap,
  HospBootstrapItem,
  HospLocationState,
  HospOrderDraftItem,
  HospOrderSerialized,
  HospServiceRequestType,
} from '../../types/hospitality';
import {
  acknowledgeApology,
  endGuestSession,
  fetchLocationState,
  rateDeliveredOrder,
  requestOrderCancel,
  submitOrderRound,
  submitServiceRequest,
  submitVisitorOrder,
} from '../shared/deviceClient';
import {
  ArrowRight,
  BellRing,
  Clock,
  Coffee,
  Flame,
  GlassWater,
  HospGlyph,
  Languages,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Users,
  getHospCompanyBranding,
} from '../shared/HospIcons';
import {
  extractClientMenuConfig,
  filterAndSortClientCategories,
  filterAndSortClientItems,
  hospErrorMessage,
  isStationOpen,
  resolveInitialClientCategoryId,
} from '../shared/hospitalityLogic';
import { HospitalityLottie } from '../shared/HospitalityLottie';
import { MenuItemMedia } from '../shared/MenuItemMedia';
import {
  dispatchHospitalityBackgroundNotification,
  syncHospitalityAppBadge,
} from '../shared/hospBackgroundEngine';
import { HospSamePairingAppBanner } from '../shared/HospSamePairingAppBanner';
import { hospSounds } from '../shared/soundEngine';
import { CartDrawer } from './CartDrawer';
import { ItemCustomizerModal, type CartEntry, type HospLang } from './ItemCustomizerModal';
import { OrderStatusTracker } from './OrderStatusTracker';
import { PromoBannerCarousel } from './PromoBannerCarousel';

const T = {
  ar: {
    morning: 'صباح الخير',
    evening: 'مساء الخير',
    welcomeSub: 'يسعدنا خدمتك. اختر مشروبك أو ضيافتك وستصلك فورا إلى مكانك.',
    start: 'اطلب ضيافتك الآن',
    meetingStart: 'طلب جماعي / جدولة اجتماع',
    trackActive: 'متابعة طلبي الحالي',
    unavailable: 'غير متوفر حاليا',
    closed: 'مغلق الآن - اضغط للجدولة',
    allClosed: 'أوقات عمل الضيافة انتهت حاليا. يمكنك جدولة طلبك لوقت العمل القادم.',
    showAvailableOnly: 'المتوفر الآن فقط',
    showAllItems: 'إظهار كل الأصناف',
    closedScheduleNotice: 'هذا القسم خارج أوقات العمل حاليا — سيُجدول طلبك تلقائيا لأقرب وقت عمل.',
    empty: 'لا توجد أصناف مطابقة حاليا.',
    all: 'الكل',
    favorites: 'مفضلات هذا المكتب',
    popular: 'الأكثر طلبا',
    search: 'ابحث عن قهوة، شاي، عصير أو حلى...',
    back: 'الرئيسية',
    cart: 'مراجعة وإرسال الطلب',
    customize: 'تخصيص',
    quickWater: 'طلب ماء سريعا',
    callHost: 'استدعاء مضيف',
    serviceSent: 'تم إرسال طلب الخدمة لمقدم الضيافة.',
    queuedBanner: 'تم حفظ طلبك محليا وسيُرسل تلقائيا فور عودة الإنترنت.',
  },
  en: {
    morning: 'Good morning',
    evening: 'Good afternoon',
    welcomeSub: 'Welcome. Choose your drink or snack and it will be served right here.',
    start: 'Order Hospitality',
    meetingStart: 'Group / Meeting Order',
    trackActive: 'Track My Order',
    unavailable: 'Currently unavailable',
    closed: 'Closed now — Tap to schedule',
    allClosed: 'Hospitality stations are currently outside working hours. You may schedule an order.',
    showAvailableOnly: 'Available now only',
    showAllItems: 'Show all items',
    closedScheduleNotice: 'This station is currently outside working hours — your order will be scheduled automatically.',
    empty: 'No matching items right now.',
    all: 'All',
    favorites: 'Office Favorites',
    popular: 'Most Popular',
    search: 'Search coffee, tea, juice or sweets...',
    back: 'Home',
    cart: 'Review & Send Order',
    customize: 'Customize',
    quickWater: 'Quick Water',
    callHost: 'Call Host',
    serviceSent: 'Hospitality attendant notified.',
    queuedBanner: 'Saved offline — will be sent automatically as soon as Wi-Fi reconnects.',
  },
} as const;

interface Props {
  data: HospBootstrap;
  syncSeq: number;
  lastEvent: string;
  onMenuRefresh: () => Promise<void>;
  onOpenInstallModal?: () => void;
}

/** Builds default modifier selection for 1-tap instant cart additions (skipping unavailable modifiers). */
function buildDefaultModifiers(item: HospBootstrapItem): {
  ids: string[];
  labelsAr: string[];
  labelsEn: string[];
} {
  const ids: string[] = [];
  const labelsAr: string[] = [];
  const labelsEn: string[] = [];
  for (const g of item.modifier_groups) {
    const avail = g.modifiers.filter(m => m.is_available !== false);
    const effMin = Math.min(g.min_select, avail.length);
    const defaults = avail.filter(m => m.is_default).slice(0, g.max_select);
    const chosen = defaults.length >= effMin ? defaults : avail.slice(0, effMin);
    for (const m of chosen) {
      ids.push(m.id);
      labelsAr.push(m.name_ar);
      labelsEn.push(m.name_en || m.name_ar);
    }
  }
  return { ids, labelsAr, labelsEn };
}

export function LocationHome({ data, syncSeq, onOpenInstallModal }: Props) {
  const languages = data.company.languages.filter((l): l is HospLang => l === 'ar' || l === 'en');
  const [lang, setLang] = useState<HospLang>(languages[0] ?? 'ar');
  const isAr = lang === 'ar';
  const t = T[lang];

  const [view, setView] = useState<'welcome' | 'menu' | 'track'>('welcome');
  const [meetingMode, setMeetingMode] = useState(data.location?.kind === 'meeting_room');
  const clientMenuConfig = useMemo(
    () => extractClientMenuConfig(data.company.promo_slides),
    [data.company.promo_slides]
  );
  const visibleCategories = useMemo(
    () => filterAndSortClientCategories(data.menu.categories, clientMenuConfig, data.location?.id),
    [data.menu.categories, clientMenuConfig, data.location?.id]
  );
  const visibleCategoryIds = useMemo(
    () => new Set(visibleCategories.map(c => c.id)),
    [visibleCategories]
  );
  const visibleMenuItems = useMemo(
    () => filterAndSortClientItems(data.menu.items, visibleCategories),
    [data.menu.items, visibleCategories]
  );
  const defaultCategoryId = useMemo(() => {
    const resolved = resolveInitialClientCategoryId(visibleCategories, clientMenuConfig);
    return resolved === 'ALL' ? 'all' : resolved;
  }, [visibleCategories, clientMenuConfig]);

  const [categoryId, setCategoryId] = useState<string>(() => defaultCategoryId);
  const [search, setSearch] = useState('');
  const [onlyAvailableNow, setOnlyAvailableNow] = useState(false);
  const [customizing, setCustomizing] = useState<HospBootstrapItem | null>(null);
  const [editingCartEntry, setEditingCartEntry] = useState<CartEntry | null>(null);
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [addingToOrder, setAddingToOrder] = useState<HospOrderSerialized | null>(null);

  const [locState, setLocState] = useState<HospLocationState>({
    session: null,
    orders: [],
    favorite_item_ids: [],
    popular_item_ids: [],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queuedNotice, setQueuedNotice] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(prev => (prev === msg ? null : prev)), 3200);
  };

  const brand = getHospCompanyBranding(data.company.company_id);
  const logoUrl = data.company.logo_url || brand.logoUrl;
  const isMorning = new Date().getHours() < 12;
  const welcomeTitle = isAr
    ? data.company.welcome_title_ar || `${isMorning ? t.morning : t.evening} — أهلا بك في ضيافة ${brand.shortAr}.`
    : data.company.welcome_title_en || `${isMorning ? t.morning : t.evening} — Welcome to ${brand.nameEn}.`;

  const prevOrderStatusesRef = useRef<Map<string, string> | null>(null);

  const loadState = useCallback(async () => {
    try {
      const s = await fetchLocationState();
      const prevMap = prevOrderStatusesRef.current;
      const nextMap = new Map<string, string>();

      for (const ord of s.orders) {
        const hasUnackedUnavailable =
          !ord.apology_ack_at && ord.items.some(it => it.status === 'unavailable');
        const key = `${ord.id}`;
        const sig = `${ord.status}|${hasUnackedUnavailable ? 'unavail' : 'ok'}`;
        nextMap.set(key, sig);

        if (prevMap && prevMap.has(key) && prevMap.get(key) !== sig) {
          const [prevStatus, prevUnavail] = (prevMap.get(key) || '').split('|');
          if (hasUnackedUnavailable && prevUnavail !== 'unavail') {
            hospSounds.orderArriving();
            void dispatchHospitalityBackgroundNotification({
              title: 'تنبيه بخصوص طلب الضيافة',
              body: `أحد أصناف الطلب رقم #${ord.daily_number} غير متوفر حالياً — يمكنك اختيار بديل من التطبيق.`,
              tag: `hosp-client-unavail-${ord.id}`,
            });
          } else if (ord.status !== prevStatus) {
            const statusTextAr =
              ord.status === 'preparing'
                ? `طلبك رقم #${ord.daily_number} قيد التحضير الآن.`
                : ord.status === 'ready' || ord.status === 'out_for_delivery'
                  ? `ضيافتك (طلب #${ord.daily_number}) جاهزة وفي الطريق إليك الآن.`
                  : ord.status === 'delivered'
                    ? `تم تقديم طلب الضيافة رقم #${ord.daily_number} — بالعافية.`
                    : '';
            if (statusTextAr) {
              hospSounds.orderArriving();
              void dispatchHospitalityBackgroundNotification({
                title: 'تحديث طلب الضيافة الخاص بك',
                body: statusTextAr,
                tag: `hosp-client-order-${ord.id}`,
              });
            }
          }
        }
      }

      prevOrderStatusesRef.current = nextMap;
      const openOrdersCount = s.orders.filter(
        o => o.status !== 'delivered' && o.status !== 'cancelled'
      ).length;
      syncHospitalityAppBadge(openOrdersCount);

      setLocState(s);
      if (openOrdersCount > 0) {
        setView(prev => (prev === 'welcome' ? 'track' : prev));
      }
    } catch {
      // keep previous state when offline
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState, syncSeq]);

  const hasOpenOrder = useMemo(
    () => locState.orders.some(o => o.status !== 'delivered' && o.status !== 'cancelled'),
    [locState.orders]
  );

  // Idle reset to Welcome ONLY when no active order is open
  useEffect(() => {
    if (view === 'welcome' || hasOpenOrder) return;
    const ms = Math.max(30, data.company.idle_seconds) * 1000;
    let timer = window.setTimeout(() => {
      setCart([]);
      setCartOpen(false);
      setCustomizing(null);
      setAddingToOrder(null);
      setView('welcome');
    }, ms);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setCart([]);
        setCartOpen(false);
        setCustomizing(null);
        setAddingToOrder(null);
        setView('welcome');
      }, ms);
    };
    window.addEventListener('pointerdown', reset);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
    };
  }, [view, hasOpenOrder, data.company.idle_seconds]);

  const openStations = useMemo(() => {
    const now = new Date();
    return new Set(
      data.menu.stations.filter(s => isStationOpen(s.opening_hours, now, data.company.timezone)).map(s => s.id)
    );
  }, [data.menu.stations, data.company.timezone]);

  const nameOf = (row: { name_ar: string; name_en: string | null }) => (!isAr && row.name_en ? row.name_en : row.name_ar);

  useEffect(() => {
    if (categoryId === 'all' && !clientMenuConfig.show_all_tab) {
      setCategoryId(defaultCategoryId);
      return;
    }
    if (categoryId !== 'all' && !visibleCategoryIds.has(categoryId)) {
      setCategoryId(defaultCategoryId);
    }
  }, [categoryId, clientMenuConfig.show_all_tab, visibleCategoryIds, defaultCategoryId]);

  const favoriteItems = useMemo(
    () =>
      locState.favorite_item_ids
        .map(id => visibleMenuItems.find(i => i.id === id))
        .filter((x): x is HospBootstrapItem => Boolean(x)),
    [locState.favorite_item_ids, visibleMenuItems]
  );

  const popularItems = useMemo(
    () =>
      locState.popular_item_ids
        .map(id => visibleMenuItems.find(i => i.id === id))
        .filter((x): x is HospBootstrapItem => Boolean(x)),
    [locState.popular_item_ids, visibleMenuItems]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleMenuItems.filter(i => {
      if (categoryId !== 'all' && i.category_id !== categoryId) return false;
      if (onlyAvailableNow && (!i.is_available || !openStations.has(i.station_id))) return false;
      if (!q) return true;
      return (
        i.name_ar.toLowerCase().includes(q) ||
        (i.name_en ?? '').toLowerCase().includes(q) ||
        (i.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [visibleMenuItems, categoryId, search, onlyAvailableNow, openStations]);

  const totalCartQty = cart.reduce((sum, c) => sum + c.qty, 0);

  const cartQtyByItem = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of cart) {
      map.set(c.item.id, (map.get(c.item.id) ?? 0) + c.qty);
    }
    return map;
  }, [cart]);

  const openItemForOrder = (item: HospBootstrapItem) => {
    if (!item.is_available) {
      showToast(t.unavailable);
      return;
    }
    if (!openStations.has(item.station_id) && addingToOrder) {
      showToast(t.closed);
      return;
    }
    setEditingCartEntry(null);
    setCustomizing(item);
  };

  const quickAddOneTap = (item: HospBootstrapItem) => {
    if (!item.is_available) {
      showToast(t.unavailable);
      return;
    }
    const stationOpen = openStations.has(item.station_id);
    if (!stationOpen && addingToOrder) {
      showToast(t.closed);
      return;
    }
    if (!stationOpen) {
      setMeetingMode(true);
      showToast(t.closedScheduleNotice);
    }
    if (meetingMode && item.modifier_groups.length > 0) {
      setEditingCartEntry(null);
      setCustomizing(item);
      return;
    }
    const defs = buildDefaultModifiers(item);
    setCart(prev => {
      const matchIdx = prev.findIndex(
        e =>
          e.item.id === item.id &&
          !e.note &&
          !e.guestLabel &&
          e.modifierIds.join(',') === defs.ids.join(',')
      );
      if (matchIdx >= 0) {
        return prev.map((e, i) => (i === matchIdx ? { ...e, qty: Math.min(25, e.qty + 1) } : e));
      }
      return [
        ...prev,
        {
          key: `${Date.now()}-${Math.random()}`,
          item,
          qty: 1,
          modifierIds: defs.ids,
          modifierLabelsAr: defs.labelsAr,
          modifierLabelsEn: defs.labelsEn,
          note: '',
          guestLabel: '',
        },
      ];
    });
  };

  const quickDecrementItem = (itemId: string) => {
    setCart(prev => {
      const idx = [...prev].reverse().findIndex(e => e.item.id === itemId);
      if (idx < 0) return prev;
      const realIdx = prev.length - 1 - idx;
      return prev
        .map((e, i) => (i === realIdx ? { ...e, qty: e.qty - 1 } : e))
        .filter(e => e.qty > 0);
    });
  };

  const toDraftItems = (entries: CartEntry[]): HospOrderDraftItem[] =>
    entries.map(e => ({
      menu_item_id: e.item.id,
      qty: e.qty,
      modifier_ids: e.modifierIds,
      note: e.note || null,
      guest_label: e.guestLabel || null,
    }));

  const handleSubmitCart = async (opts: { guestName: string; note: string; scheduledFor: string | null }) => {
    setBusy(true);
    setError(null);
    try {
      const items = toDraftItems(cart);
      if (addingToOrder) {
        const res = await submitOrderRound({ orderId: addingToOrder.id, items });
        setQueuedNotice(res.queuedOffline);
      } else {
        const res = await submitVisitorOrder({
          items,
          sessionId: locState.session?.id ?? null,
          scheduledFor: opts.scheduledFor,
          note: opts.note || null,
          guestName: opts.guestName || null,
        });
        setQueuedNotice(res.queuedOffline);
      }
      setCart([]);
      setCartOpen(false);
      setAddingToOrder(null);
      await loadState();
      setView('track');
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickService = async (serviceType: HospServiceRequestType) => {
    setBusy(true);
    try {
      await submitServiceRequest({
        serviceType,
        sessionId: locState.session?.id ?? null,
      });
      showToast(t.serviceSent);
      await loadState();
      setView('track');
    } catch (e) {
      showToast(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleReorderSame = async (order: HospOrderSerialized) => {
    const draftItems: HospOrderDraftItem[] = order.items
      .filter(i => i.status !== 'cancelled' && i.status !== 'unavailable')
      .map(i => ({
        menu_item_id: i.menu_item_id,
        qty: i.qty,
        modifier_ids: i.modifiers.map(m => m.modifier_id).filter((x): x is string => Boolean(x)),
        note: i.note,
        guest_label: i.guest_label,
      }));
    if (draftItems.length === 0) return;
    setBusy(true);
    try {
      await submitVisitorOrder({
        items: draftItems,
        sessionId: locState.session?.id ?? null,
        guestName: order.guest_name,
      });
      await loadState();
    } catch (e) {
      showToast(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRateOrder = async (orderId: string, rating: number) => {
    try {
      await rateDeliveredOrder(orderId, rating);
      await loadState();
    } catch {
      // ignore
    }
  };

  const handleCancelOrder = async (order: HospOrderSerialized) => {
    setBusy(true);
    try {
      await requestOrderCancel(order.id);
      await loadState();
    } catch (e) {
      showToast(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleAckApology = async (order: HospOrderSerialized, pickReplacement: boolean) => {
    await acknowledgeApology(order.id).catch(() => {});
    await loadState();
    if (pickReplacement) {
      setAddingToOrder(order.status === 'cancelled' ? null : order);
      setView('menu');
    }
  };

  const handleEndVisit = async () => {
    if (locState.session?.id) {
      await endGuestSession(locState.session.id).catch(() => {});
    }
    setCart([]);
    setAddingToOrder(null);
    setQueuedNotice(false);
    setLocState(s => ({ ...s, session: null, orders: [] }));
    setView('welcome');
  };

  const langToggle = languages.length > 1 && (
    <button
      type="button"
      onClick={() => setLang(isAr ? 'en' : 'ar')}
      className="inline-flex items-center gap-2 rounded-full bg-[#f3f3f3] px-4 py-2 text-sm font-semibold"
    >
      <Languages className="h-4 w-4" />
      <span>{isAr ? 'English' : 'العربية'}</span>
    </button>
  );

  if (view === 'welcome') {
    const allClosed = openStations.size === 0 && data.menu.stations.length > 0;
    const hasWelcomePromos = (data.company.promo_slides ?? []).some(
      s => s.is_active && (s.placement === 'both' || s.placement === 'welcome') && s.title_ar?.trim()
    );

    return (
      <div
        className={`mx-auto flex min-h-full w-full max-w-6xl flex-col items-center justify-center gap-6 p-6 text-center md:p-8 ${
          hasWelcomePromos
            ? 'landscape:grid landscape:grid-cols-12 landscape:items-center landscape:gap-8 landscape:px-8 landscape:py-4 landscape:text-start'
            : 'landscape:gap-4 landscape:px-8 landscape:py-4'
        }`}
        dir={isAr ? 'rtl' : 'ltr'}
      >
        {toast && (
          <div className="fixed start-1/2 top-16 z-50 -translate-x-1/2 rounded-full bg-[#141414] px-6 py-3 text-sm font-semibold text-white">
            {toast}
          </div>
        )}

        <div
          className={`flex flex-col items-center gap-5 ${
            hasWelcomePromos ? 'landscape:col-span-7 landscape:items-start landscape:gap-4' : 'landscape:gap-3.5'
          }`}
        >
          <div className="flex flex-wrap items-center justify-center gap-3 landscape:justify-start">
            <img
              src={logoUrl}
              alt={brand.shortAr}
              onError={e => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
              className="h-20 w-20 rounded-[28%] bg-[#f3f3f3] object-contain p-2.5 md:h-24 md:w-24 landscape:h-16 landscape:w-16 landscape:p-2"
            />
            <div className="flex flex-wrap items-center gap-2">
              {data.location?.owner_employee_name && (
                <span className="rounded-full bg-[#f3f3f3] px-4 py-2 text-xs font-semibold text-[#141414]">
                  {isAr ? `ضيافة مكتب ${data.location.owner_employee_name}` : `Hosted by ${data.location.owner_employee_name}`}
                </span>
              )}
              {langToggle}
            </div>
          </div>

          <HospitalityLottie
            scene={data.location?.kind === 'meeting_room' ? 'filter_v60' : 'espresso'}
            className="h-36 w-52 md:h-44 md:w-64 landscape:h-28 landscape:w-44"
          />

          <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold leading-snug md:text-5xl landscape:text-3xl xl:landscape:text-4xl">
              {welcomeTitle}
            </h1>
            <p className="mt-2 text-lg font-light text-[#707070] md:text-xl landscape:mt-1.5 landscape:text-base">
              {t.welcomeSub}
            </p>
          </div>

          {allClosed && (
            <p className="rounded-full bg-[#fff4e5] px-5 py-2 text-sm font-semibold text-[#8a4b00]">{t.allClosed}</p>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 landscape:justify-start">
            <button
              type="button"
              onClick={() => {
                setMeetingMode(data.location?.kind === 'meeting_room');
                setCategoryId(defaultCategoryId);
                setView('menu');
              }}
              className="hosp-btn-primary inline-flex items-center gap-3 px-9 py-4 text-xl md:text-2xl landscape:px-7 landscape:py-3.5 landscape:text-lg"
            >
              <Coffee className="h-6 w-6 landscape:h-5 landscape:w-5" />
              <span>{t.start}</span>
            </button>

            {(data.location?.kind === 'meeting_room' || allClosed) && (
              <button
                type="button"
                onClick={() => {
                  setMeetingMode(true);
                  setCategoryId(defaultCategoryId);
                  setView('menu');
                }}
                className="hosp-btn-soft inline-flex items-center gap-2.5 px-7 py-4 text-lg landscape:px-5 landscape:py-3 landscape:text-base"
              >
                <Users className="h-5 w-5" />
                <span>{t.meetingStart}</span>
              </button>
            )}

            {locState.orders.length > 0 && (
              <button
                type="button"
                onClick={() => setView('track')}
                className="hosp-btn-soft inline-flex items-center gap-2 px-6 py-4 text-lg landscape:px-5 landscape:py-3 landscape:text-base"
              >
                <span>{t.trackActive}</span>
                <ArrowRight className="h-5 w-5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1 landscape:justify-start">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleQuickService('water_refill')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-4 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e5e5e5]"
            >
              <GlassWater className="h-3.5 w-3.5" />
              <span>{t.quickWater}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleQuickService('call_attendant')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-4 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e5e5e5]"
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>{t.callHost}</span>
            </button>
          </div>

          <div className="w-full max-w-2xl pt-2">
            <HospSamePairingAppBanner
              data={data}
              variant="location"
              lang={lang}
              onOpenInstallModal={onOpenInstallModal}
            />
          </div>
        </div>

        {hasWelcomePromos && (
          <div className="flex w-full justify-center landscape:col-span-5">
            <PromoBannerCarousel
              slides={data.company.promo_slides ?? []}
              items={visibleMenuItems}
              placement="welcome"
              lang={lang}
              onSelectLinkedItem={item => {
                if (!item.is_available) {
                  showToast(t.unavailable);
                  return;
                }
                setCategoryId(defaultCategoryId);
                setView('menu');
                openItemForOrder(item);
              }}
            />
          </div>
        )}
      </div>
    );
  }

  if (view === 'track') {
    return (
      <div>
        {toast && (
          <div className="fixed start-1/2 top-20 z-50 -translate-x-1/2 rounded-full bg-[#141414] px-6 py-3 text-sm font-semibold text-white">
            {toast}
          </div>
        )}
        {queuedNotice && (
          <div className="mx-auto mt-4 max-w-3xl rounded-2xl bg-[#fff4e5] px-4 py-3 text-sm font-semibold text-[#8a4b00]">
            {t.queuedBanner}
          </div>
        )}
        <div className="mx-auto mt-4 max-w-4xl px-4">
          <HospSamePairingAppBanner
            data={data}
            variant="location"
            lang={lang}
            compact
            onOpenInstallModal={onOpenInstallModal}
          />
        </div>
        <OrderStatusTracker
          orders={locState.orders}
          lang={lang}
          busy={busy}
          onAddMoreToOrder={order => {
            setAddingToOrder(order);
            setView('menu');
          }}
          onReorderSame={order => void handleReorderSame(order)}
          onNewOrder={() => {
            setAddingToOrder(null);
            setView('menu');
          }}
          onCancelOrder={order => void handleCancelOrder(order)}
          onAckApology={(order, pick) => void handleAckApology(order, pick)}
          onQuickService={type => void handleQuickService(type)}
          onRateOrder={(orderId, rating) => void handleRateOrder(orderId, rating)}
          onEndVisit={() => void handleEndVisit()}
        />
      </div>
    );
  }

  const renderCard = (item: HospBootstrapItem, badgeText?: string) => {
    const stationOpen = openStations.has(item.station_id);
    const outOfStock = !item.is_available;
    const closedCannotAddRound = !stationOpen && Boolean(addingToOrder);
    const hardDisabled = outOfStock || closedCannotAddRound;
    const unavailableLabel = outOfStock ? t.unavailable : !stationOpen && !meetingMode ? t.closed : null;
    const inCartQty = cartQtyByItem.get(item.id) ?? 0;

    return (
      <div
        key={item.id}
        className={`hosp-card flex flex-col overflow-hidden transition-colors ${
          inCartQty > 0 ? 'border-2 border-[#141414]' : ''
        } ${outOfStock ? 'opacity-60' : ''}`}
      >
        <button
          type="button"
          disabled={hardDisabled}
          onClick={() => openItemForOrder(item)}
          className="text-start"
        >
          <MenuItemMedia
            imageUrl={item.image_url}
            iconKey={item.icon_key}
            alt={nameOf(item)}
            unavailableLabel={unavailableLabel}
            badgeText={badgeText}
          />
        </button>

        <div className="flex flex-1 flex-col justify-between gap-3 p-4 landscape:gap-2 landscape:p-3">
          <button
            type="button"
            disabled={hardDisabled}
            onClick={() => openItemForOrder(item)}
            className="text-start"
          >
            <div className="text-lg font-semibold leading-snug landscape:text-base">{nameOf(item)}</div>
            {item.description && (
              <div className="mt-0.5 line-clamp-2 text-xs text-[#707070] landscape:line-clamp-1">{item.description}</div>
            )}
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-2.5 py-1 text-[11px] font-semibold text-[#707070]">
                <Clock className="h-3 w-3" />
                {isAr ? `~${item.prep_minutes || 5} د` : `~${item.prep_minutes || 5}m`}
              </span>
              {!hardDisabled && item.modifier_groups.length > 0 && (
                <button
                  type="button"
                  onClick={() => openItemForOrder(item)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#f3f3f3] px-2.5 py-1 text-[11px] font-semibold text-[#141414] hover:bg-[#e5e5e5]"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>{t.customize}</span>
                </button>
              )}
            </div>

            {!hardDisabled &&
              (inCartQty > 0 ? (
                <div className="flex items-center gap-1.5 rounded-full bg-[#141414] px-2 py-1 text-white">
                  <button
                    type="button"
                    onClick={() => quickDecrementItem(item.id)}
                    aria-label="Decrease"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/15"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-5 text-center text-sm font-semibold">{inCartQty}</span>
                  <button
                    type="button"
                    onClick={() => quickAddOneTap(item)}
                    aria-label="Increase"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/15"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => quickAddOneTap(item)}
                  aria-label={nameOf(item)}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#141414] text-white hover:bg-[#262626]"
                >
                  <Plus className="h-5 w-5" />
                </button>
              ))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="pb-28 landscape:pb-24" dir={isAr ? 'rtl' : 'ltr'}>
      {toast && (
        <div className="fixed start-1/2 top-16 z-50 -translate-x-1/2 rounded-full bg-[#141414] px-6 py-3 text-sm font-semibold text-white">
          {toast}
        </div>
      )}

      <div className="px-6 pt-3 landscape:px-5 landscape:pt-2">
        <HospSamePairingAppBanner
          data={data}
          variant="location"
          lang={lang}
          compact
          onOpenInstallModal={onOpenInstallModal}
        />
      </div>

      <div className="sticky top-0 z-20 border-b border-[#f0f0f0] bg-white/95 px-6 py-3.5 backdrop-blur landscape:px-5 landscape:py-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="hosp-btn-soft text-sm"
              onClick={() => {
                setAddingToOrder(null);
                setView(locState.orders.length > 0 ? 'track' : 'welcome');
              }}
            >
              {locState.orders.length > 0 ? t.trackActive : t.back}
            </button>
            {addingToOrder && (
              <span className="rounded-full bg-[#141414] px-3.5 py-1.5 text-xs font-semibold text-white">
                {isAr ? `إضافة على الطلب #${addingToOrder.daily_number}` : `Adding to #${addingToOrder.daily_number}`}
              </span>
            )}
          </div>

          <div className="relative min-w-[200px] max-w-sm flex-1">
            <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#707070]" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t.search}
              className="w-full rounded-full bg-[#f0f0f0] py-2.5 pe-4 ps-10 text-sm outline-none focus:ring-2 focus:ring-[#141414] landscape:py-2"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleQuickService('water_refill')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3.5 py-2 text-xs font-semibold text-[#141414] landscape:py-1.5"
            >
              <GlassWater className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t.quickWater}</span>
            </button>
            <button
              type="button"
              onClick={() => setOnlyAvailableNow(v => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold landscape:py-1.5 ${
                onlyAvailableNow ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3]'
              }`}
            >
              <span>{onlyAvailableNow ? t.showAvailableOnly : t.showAllItems}</span>
            </button>
            <button
              type="button"
              onClick={() => setMeetingMode(m => !m)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold landscape:py-1.5 ${
                meetingMode ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3]'
              }`}
            >
              <Users className="h-4 w-4" />
              <span>{isAr ? 'اجتماع' : 'Meeting'}</span>
            </button>
            {langToggle}
          </div>
        </div>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-1 landscape:mt-2">
          {clientMenuConfig.show_all_tab && (
            <button
              type="button"
              onClick={() => setCategoryId('all')}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full px-5 py-2.5 text-base font-semibold landscape:px-4 landscape:py-1.5 landscape:text-sm ${
                categoryId === 'all' ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3]'
              }`}
            >
              <Coffee className="h-4 w-4" />
              <span>{t.all}</span>
            </button>
          )}
          {visibleCategories.map(c => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategoryId(c.id)}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full px-5 py-2.5 text-base font-semibold landscape:px-4 landscape:py-1.5 landscape:text-sm ${
                categoryId === c.id ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3]'
              }`}
            >
              <HospGlyph icon={c.icon_key} className="h-4 w-4" />
              <span>{nameOf(c)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="p-6 landscape:px-5 landscape:py-4">
        <PromoBannerCarousel
          slides={data.company.promo_slides ?? []}
          items={visibleMenuItems}
          placement="menu"
          lang={lang}
          onSelectLinkedItem={item => openItemForOrder(item)}
        />

        {categoryId === 'all' && !search && favoriteItems.length > 0 && (
          <section className="mb-7 landscape:mb-5">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold landscape:mb-2.5 landscape:text-base">
              <Star className="h-5 w-5 landscape:h-4 landscape:w-4" />
              <span>{t.favorites}</span>
            </h2>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 landscape:grid-cols-3 landscape:gap-3.5 lg:landscape:grid-cols-4 xl:landscape:grid-cols-5">
              {favoriteItems.map(item => renderCard(item, t.favorites))}
            </div>
          </section>
        )}

        {categoryId === 'all' && !search && popularItems.length > 0 && (
          <section className="mb-7 landscape:mb-5">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold landscape:mb-2.5 landscape:text-base">
              <Flame className="h-5 w-5 landscape:h-4 landscape:w-4" />
              <span>{t.popular}</span>
            </h2>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 landscape:grid-cols-3 landscape:gap-3.5 lg:landscape:grid-cols-4 xl:landscape:grid-cols-5">
              {popularItems.slice(0, 4).map(item => renderCard(item, t.popular))}
            </div>
          </section>
        )}

        {filteredItems.length === 0 ? (
          <div className="hosp-card flex flex-col items-center justify-center py-12 text-center">
            <img
              src="/hospitality/illustrations/empty-menu-selection.svg"
              alt={t.empty}
              className="h-36 w-52 rounded-2xl object-cover"
            />
            <p className="mt-3 text-xl text-[#707070]">{t.empty}</p>
            {onlyAvailableNow && (
              <button
                type="button"
                onClick={() => setOnlyAvailableNow(false)}
                className="hosp-btn-soft mt-4 text-sm"
              >
                {t.showAllItems}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 landscape:grid-cols-3 landscape:gap-3.5 lg:landscape:grid-cols-4 xl:landscape:grid-cols-5">
            {filteredItems.map(item => renderCard(item))}
          </div>
        )}
      </div>

      {totalCartQty > 0 && (
        <div className="fixed inset-x-0 bottom-5 z-30 flex justify-center px-6 landscape:inset-x-auto landscape:bottom-4 landscape:end-6 landscape:px-0">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="hosp-btn-primary flex w-full max-w-lg items-center justify-between px-7 py-4 text-lg landscape:min-w-[340px] landscape:px-6 landscape:py-3.5 landscape:text-base"
          >
            <span className="inline-flex items-center gap-2.5">
              <ShoppingBag className="h-5 w-5" />
              <span>{t.cart}</span>
            </span>
            <span className="rounded-full bg-white px-3.5 py-0.5 text-base font-semibold text-[#141414]">
              {totalCartQty}
            </span>
          </button>
        </div>
      )}

      {customizing && (
        <ItemCustomizerModal
          item={customizing}
          lang={lang}
          isMeetingRoom={meetingMode}
          initialEntry={editingCartEntry}
          stationClosedNotice={
            !openStations.has(customizing.station_id) ? t.closedScheduleNotice : null
          }
          onClose={() => {
            setCustomizing(null);
            setEditingCartEntry(null);
          }}
          onAdd={entry => {
            if (!openStations.has(entry.item.station_id)) {
              setMeetingMode(true);
            }
            setCart(prev => {
              if (editingCartEntry) {
                return prev.map(e => (e.key === editingCartEntry.key ? entry : e));
              }
              const sameIdx = prev.findIndex(
                e =>
                  e.item.id === entry.item.id &&
                  e.note === entry.note &&
                  e.guestLabel === entry.guestLabel &&
                  e.modifierIds.join(',') === entry.modifierIds.join(',')
              );
              if (sameIdx >= 0) {
                return prev.map((e, idx) =>
                  idx === sameIdx ? { ...e, qty: Math.min(25, e.qty + entry.qty) } : e
                );
              }
              return [...prev, entry];
            });
            setCustomizing(null);
            if (editingCartEntry) {
              setEditingCartEntry(null);
              setCartOpen(true);
            }
          }}
        />
      )}

      {cartOpen && (
        <CartDrawer
          entries={cart}
          lang={lang}
          isMeetingRoom={meetingMode}
          stations={data.menu.stations}
          timezone={data.company.timezone}
          maxItemsPerOrder={data.company.max_items_per_order}
          addingToOrderNo={addingToOrder?.daily_number ?? null}
          busy={busy}
          error={error}
          initialGuestName={locState.session?.guest_name ?? ''}
          onChangeEntries={setCart}
          onEditEntry={entry => {
            setCartOpen(false);
            setEditingCartEntry(entry);
            setCustomizing(entry.item);
          }}
          onSubmit={opts => void handleSubmitCart(opts)}
          onClose={() => setCartOpen(false)}
        />
      )}
    </div>
  );
}

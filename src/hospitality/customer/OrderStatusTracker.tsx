import { useEffect, useRef, useState } from 'react';
import type { HospOrderSerialized, HospServiceRequestType } from '../../types/hospitality';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Footprints,
  GlassWater,
  PauseCircle,
  PlusCircle,
  RotateCcw,
  Sparkles,
  SquircleIcon,
  Star,
  Utensils,
  XCircle,
} from '../shared/HospIcons';
import { hospSounds } from '../shared/soundEngine';
import { HospitalityLottie } from '../shared/HospitalityLottie';
import { resolveOrderLottieScene } from '../shared/hospitalityLottiePack';
import type { HospLang } from './ItemCustomizerModal';

interface Props {
  orders: HospOrderSerialized[];
  lang: HospLang;
  busy: boolean;
  onAddMoreToOrder: (order: HospOrderSerialized) => void;
  onReorderSame: (order: HospOrderSerialized) => void;
  onNewOrder: () => void;
  onCancelOrder: (order: HospOrderSerialized) => void;
  onAckApology: (order: HospOrderSerialized, pickReplacement: boolean) => void;
  onQuickService: (type: HospServiceRequestType) => void;
  onRateOrder: (orderId: string, rating: number) => void;
  onEndVisit: () => void;
}

const SERVICE_LABELS_AR: Record<HospServiceRequestType, string> = {
  water_refill: 'طلب ماء ضيافة إضافي',
  napkins_utensils: 'طلب مناديل وأدوات ضيافة',
  clear_table: 'طلب ترتيب / رفع الضيافة من الطاولة',
  call_attendant: 'استدعاء مضيف الضيافة للمكتب',
};

const SERVICE_LABELS_EN: Record<HospServiceRequestType, string> = {
  water_refill: 'Extra hospitality water',
  napkins_utensils: 'Napkins & cutlery',
  clear_table: 'Clear hospitality tray',
  call_attendant: 'Call hospitality attendant',
};

export function OrderStatusTracker({
  orders,
  lang,
  busy,
  onAddMoreToOrder,
  onReorderSame,
  onNewOrder,
  onCancelOrder,
  onAckApology,
  onQuickService,
  onRateOrder,
  onEndVisit,
}: Props) {
  const isAr = lang === 'ar';
  const announcedDelivery = useRef<Set<string>>(new Set());
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    for (const o of orders) {
      if (o.status === 'out_for_delivery' && !announcedDelivery.current.has(o.id)) {
        announcedDelivery.current.add(o.id);
        hospSounds.orderArriving();
      }
    }
  }, [orders]);

  if (orders.length === 0) return null;

  const apologyOrder = orders.find(o => !o.apology_ack_at && o.items.some(i => i.status === 'unavailable'));
  const hasOpenOrders = orders.some(o => o.status !== 'delivered' && o.status !== 'cancelled');

  // 5-stage hospitality journey
  const steps = isAr
    ? [
        { label: 'تم إرسال الطلب', Icon: Check },
        { label: 'استلمه الباريستا / يحضر', Icon: ChefHat },
        { label: 'جاهز على صينية التقديم', Icon: BellRing },
        { label: 'في الطريق إلى مكتبك', Icon: Footprints },
        { label: 'تم التقديم', Icon: CheckCircle2 },
      ]
    : [
        { label: 'Sent', Icon: Check },
        { label: 'Preparing', Icon: ChefHat },
        { label: 'Tray Ready', Icon: BellRing },
        { label: 'On the Way', Icon: Footprints },
        { label: 'Served', Icon: CheckCircle2 },
      ];

  const getStageIndex = (o: HospOrderSerialized): number => {
    if (o.status === 'delivered') return 4;
    if (o.status === 'out_for_delivery') return 3;
    if (o.status === 'ready') return 2;
    if (o.status === 'preparing' || o.status === 'cancel_requested' || o.acknowledged_at) return 1;
    return 0;
  };

  const itemStatusLabel = (status: string) => {
    if (isAr) {
      return (
        {
          new: 'في الانتظار',
          preparing: 'قيد التحضير الآن',
          ready: 'جاهز على الصينية',
          unavailable: 'غير متوفر',
          cancelled: 'ملغى',
        }[status] ?? status
      );
    }
    return status;
  };

  const quickServices: Array<{ type: HospServiceRequestType; labelAr: string; labelEn: string; Icon: typeof GlassWater }> = [
    { type: 'water_refill', labelAr: 'ماء إضافي', labelEn: 'Extra Water', Icon: GlassWater },
    { type: 'napkins_utensils', labelAr: 'مناديل وأدوات', labelEn: 'Napkins', Icon: Utensils },
    { type: 'clear_table', labelAr: 'رفع الصينية', labelEn: 'Clear Tray', Icon: Sparkles },
    { type: 'call_attendant', labelAr: 'استدعاء مضيف', labelEn: 'Call Host', Icon: BellRing },
  ];

  return (
    <div
      className="mx-auto flex max-w-3xl flex-col gap-5 p-6 landscape:grid landscape:max-w-6xl landscape:grid-cols-12 landscape:items-start landscape:gap-5 landscape:p-5"
      dir={isAr ? 'rtl' : 'ltr'}
    >
      <div className="flex flex-col gap-5 landscape:col-span-8 landscape:gap-4">
        {orders.map(order => {
        if (order.order_kind === 'service' && order.service_type) {
          const svcTitle = isAr ? SERVICE_LABELS_AR[order.service_type] : SERVICE_LABELS_EN[order.service_type];
          return (
            <section key={order.id} className="hosp-card flex items-center justify-between gap-4 p-5">
              <div className="flex items-center gap-3">
                <SquircleIcon size="md" active={order.status !== 'delivered'}>
                  <BellRing className="h-5 w-5" />
                </SquircleIcon>
                <div>
                  <div className="font-semibold">{svcTitle}</div>
                  <div className="text-xs text-[#707070]">
                    {order.acknowledged_at || order.status === 'preparing'
                      ? isAr
                        ? 'استلم مقدم الضيافة طلبك وهو في الطريق'
                        : 'Acknowledged by hospitality attendant'
                      : isAr
                        ? 'جاري تنبيه مقدم الضيافة...'
                        : 'Notifying attendant...'}
                  </div>
                </div>
              </div>
              <span className="rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold">#{order.daily_number}</span>
            </section>
          );
        }

        const allItemsApologized =
          order.items.length > 0 && order.items.every(i => i.status === 'unavailable');
        const idx = getStageIndex(order);
        const canCancel = order.status === 'scheduled' || order.status === 'new' || order.status === 'preparing';
        const canAddMore = order.status !== 'cancelled';
        const elapsedMin = Math.max(0, Math.floor((nowMs - Date.parse(order.created_at)) / 60000));
        const estTotalMin = Math.max(4, ...order.items.map(i => (i as { prep_minutes?: number }).prep_minutes ?? 5)) + 2;
        const estRemaining = Math.max(1, estTotalMin - elapsedMin);

        return (
          <section key={order.id} className="hosp-card p-6 landscape:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#707070]">
                  {order.parent_order_id
                    ? isAr
                      ? 'طلب إضافي مرتبط'
                      : 'Linked add-on order'
                    : isAr
                      ? 'رقم طلب الضيافة'
                      : 'Hospitality Order'}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-4xl font-semibold landscape:text-3xl">#{order.daily_number}</span>
                  {order.status !== 'delivered' && order.status !== 'cancelled' && order.status !== 'scheduled' && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold text-[#141414]">
                      <Clock className="h-3.5 w-3.5" />
                      {isAr ? `الوقت المتوقع ~${estRemaining} د` : `Est. ~${estRemaining} min`}
                    </span>
                  )}
                </div>
              </div>

              {order.is_on_hold && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fff4e5] px-4 py-2 text-xs font-semibold text-[#8a4b00]">
                  <PauseCircle className="h-4 w-4" />
                  {order.hold_reason || (isAr ? 'بانتظار استكمال بقية الأصناف لتقديمها معا' : 'Syncing tray items')}
                </span>
              )}
              {order.status === 'out_for_delivery' && (
                <span className="inline-flex items-center gap-2 rounded-full bg-[#141414] px-4 py-2 text-sm font-semibold text-white">
                  <Footprints className="h-4 w-4" />
                  {isAr ? 'مقدم الضيافة في الطريق إليك الآن' : 'Your order is on the way'}
                </span>
              )}
              {order.status === 'delivered' && (
                <span className="inline-flex items-center gap-2 rounded-full bg-[#eaf6ef] px-4 py-2 text-sm font-semibold text-[#146c43]">
                  <CheckCircle2 className="h-4 w-4" />
                  {isAr ? 'تم التقديم - بالعافية' : 'Served - Enjoy'}
                </span>
              )}
              {order.status === 'cancel_requested' && (
                <span className="rounded-full bg-[#fff4e5] px-4 py-2 text-sm font-semibold text-[#8a4b00]">
                  {isAr ? 'بانتظار موافقة الباريستا على الإلغاء' : 'Cancel pending approval'}
                </span>
              )}
              {order.status === 'cancelled' && (
                <span className="rounded-full bg-[#fdecea] px-4 py-2 text-sm font-semibold text-[#b42318]">
                  {allItemsApologized
                    ? isAr
                      ? 'نعتذر - الصنف غير متوفر حاليا'
                      : 'Unavailable - Apology sent'
                    : isAr
                      ? 'ملغى'
                      : 'Cancelled'}
                </span>
              )}
              {order.status === 'scheduled' && order.scheduled_for && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-4 py-2 text-sm font-semibold">
                  <CalendarClock className="h-4 w-4" />
                  {isAr ? 'مجدول للساعة ' : 'Scheduled for '}
                  {new Date(order.scheduled_for).toLocaleTimeString(isAr ? 'ar-SA' : 'en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>

            {order.status !== 'cancelled' && (() => {
              const stageLottie = resolveOrderLottieScene(order.status);
              return (
                <>
                  <div className="mt-5 flex flex-col items-center gap-3 rounded-2xl bg-[#f3f3f3] p-4 sm:flex-row landscape:mt-4 landscape:p-3">
                    <HospitalityLottie scene={stageLottie.scene} className="h-24 w-36 shrink-0 landscape:h-20 landscape:w-32" />
                    <div className="text-center sm:text-start">
                      <div className="text-sm font-semibold text-[#141414]">
                        {steps[Math.min(idx, steps.length - 1)]?.label}
                      </div>
                      <p className="mt-1 text-xs text-[#707070]">
                        {isAr ? stageLottie.captionAr : stageLottie.captionEn}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-5 gap-1.5 sm:gap-2 landscape:mt-3">
                    {steps.map((step, i) => {
                      const done = idx >= i;
                      const current = idx === i;
                      const Icon = step.Icon;
                      return (
                        <div
                          key={step.label}
                          className={`flex flex-col items-center justify-center rounded-2xl p-2.5 text-center transition-colors landscape:flex-row landscape:gap-1.5 landscape:px-2.5 landscape:py-2 ${
                            current ? 'bg-[#141414] text-white' : done ? 'bg-[#f3f3f3] text-[#141414]' : 'bg-[#fafafa] text-[#adadad]'
                          }`}
                        >
                          <Icon className="h-5 w-5 shrink-0 landscape:h-4 landscape:w-4" />
                          <span className="mt-1.5 text-[11px] font-semibold leading-tight sm:text-xs landscape:mt-0">
                            {step.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}

            <ul
              className={`mt-5 divide-y divide-[#f0f0f0] landscape:mt-4 ${
                order.items.length >= 4 ? 'landscape:grid landscape:grid-cols-2 landscape:gap-x-5 landscape:divide-y-0' : ''
              }`}
            >
              {order.items.map(item => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex items-center gap-3">
                    <SquircleIcon icon={item.icon_key} size="sm" active={item.status === 'preparing'} />
                    <div>
                      <div className="font-semibold">
                        {item.qty}x {!isAr && item.name_en ? item.name_en : item.name_ar}
                        {item.round_no > 1 && (
                          <span className="ms-2 rounded-full bg-[#f3f3f3] px-2 py-0.5 text-xs">
                            {isAr ? `إضافة #${item.round_no}` : `Add-on #${item.round_no}`}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#707070]">
                        {item.station_name && <span>{item.station_name}</span>}
                        {item.modifiers.length > 0 && (
                          <span>
                            ({item.modifiers.map(m => (!isAr && m.name_en ? m.name_en : m.name_ar)).join(' - ')})
                          </span>
                        )}
                      </div>
                      {item.guest_label && <div className="text-xs font-semibold text-[#141414]">{item.guest_label}</div>}
                      {item.unavailable_reason && (
                        <div className="mt-0.5 text-xs font-semibold text-[#b42318]">
                          {isAr ? 'اعتذار: ' : 'Apology: '}
                          {item.unavailable_reason}
                        </div>
                      )}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      item.status === 'unavailable' || item.status === 'cancelled'
                        ? 'bg-[#fdecea] text-[#b42318]'
                        : item.status === 'ready'
                          ? 'bg-[#eaf6ef] text-[#146c43]'
                          : item.status === 'preparing'
                            ? 'bg-[#141414] text-white'
                            : 'bg-[#f3f3f3] text-[#141414]'
                    }`}
                  >
                    {itemStatusLabel(item.status)}
                  </span>
                </li>
              ))}
            </ul>

            {order.status === 'delivered' && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#f7f7f7] px-4 py-3">
                <span className="text-sm font-semibold">
                  {order.guest_rating
                    ? isAr
                      ? 'شكرا لتقييمك لخدمة الضيافة.'
                      : 'Thank you for rating our hospitality.'
                    : isAr
                      ? 'كيف كانت جودة الضيافة والتقديم؟'
                      : 'How was your hospitality experience?'}
                </span>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map(star => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => onRateOrder(order.id, star)}
                      aria-label={`Rate ${star}`}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                        (order.guest_rating ?? 0) >= star ? 'bg-[#141414] text-white' : 'bg-white text-[#707070]'
                      }`}
                    >
                      <Star className="h-4 w-4" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-2.5">
              {canAddMore && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAddMoreToOrder(order)}
                  className="hosp-btn-primary inline-flex items-center gap-2 text-base"
                >
                  <PlusCircle className="h-5 w-5" />
                  {isAr ? 'إضافة على طلبي' : 'Add to order'}
                </button>
              )}
              {allItemsApologized && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onNewOrder}
                  className="hosp-btn-primary inline-flex items-center gap-2 text-base"
                >
                  <PlusCircle className="h-5 w-5" />
                  {isAr ? 'اختيار صنف بديل الآن' : 'Choose replacement item'}
                </button>
              )}
              {order.status === 'delivered' && order.items.some(i => i.status !== 'unavailable' && i.status !== 'cancelled') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onReorderSame(order)}
                  className="hosp-btn-soft inline-flex items-center gap-2 text-sm"
                >
                  <RotateCcw className="h-4 w-4" />
                  {isAr ? 'تكرار نفس الطلب' : 'Reorder same'}
                </button>
              )}
              {canCancel && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCancelOrder(order)}
                  className="hosp-btn-soft inline-flex items-center gap-2 text-sm text-[#b42318]"
                >
                  <XCircle className="h-4 w-4" />
                  {order.status === 'preparing'
                    ? isAr
                      ? 'طلب إلغاء'
                      : 'Request cancel'
                    : isAr
                      ? 'إلغاء الطلب'
                      : 'Cancel order'}
                </button>
              )}
            </div>
          </section>
        );
      })}
      </div>

      {/* Quick Hospitality Service Sidebar (right/end column in landscape) */}
      <aside className="flex flex-col gap-4 landscape:sticky landscape:top-4 landscape:col-span-4">
        <section className="hosp-card p-5">
          <div className="mb-3 text-sm font-semibold">
            {isAr ? 'خدمات ضيافة سريعة بلمسة واحدة' : 'One-Tap Hospitality Assistance'}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 landscape:grid-cols-2">
            {quickServices.map(svc => {
              const Icon = svc.Icon;
              return (
                <button
                  key={svc.type}
                  type="button"
                  disabled={busy}
                  onClick={() => onQuickService(svc.type)}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-[#f3f3f3] px-3 py-3 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{isAr ? svc.labelAr : svc.labelEn}</span>
                </button>
              );
            })}
          </div>
        </section>

        <div className="flex flex-wrap justify-between gap-2.5 landscape:flex-col">
          <button type="button" onClick={onNewOrder} className="hosp-btn-soft w-full text-center">
            {isAr ? 'تصفح قائمة الضيافة' : 'Browse menu'}
          </button>
          {!hasOpenOrders && (
            <button type="button" onClick={onEndVisit} className="hosp-btn-soft w-full text-center">
              {isAr ? 'إنهاء الزيارة والعودة للرئيسية' : 'Finish visit'}
            </button>
          )}
        </div>
      </aside>

      {apologyOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-[24px] bg-white p-6 text-center">
            <div className="mx-auto mb-3 flex justify-center">
              <SquircleIcon size="lg">
                <AlertTriangle className="h-7 w-7 text-[#b42318]" />
              </SquircleIcon>
            </div>
            <h3 className="text-xl font-semibold">{isAr ? 'نعتذر عن عدم توفر صنف.' : 'Item unavailable.'}</h3>
            <div className="mt-3 rounded-2xl bg-[#fdecea] p-3 text-sm text-[#b42318]">
              {apologyOrder.items
                .filter(i => i.status === 'unavailable')
                .map(i => `${i.name_ar}: ${i.unavailable_reason || ''}`)
                .join(' | ')}
            </div>
            <div className="mt-5 flex flex-col gap-2">
              <button type="button" onClick={() => onAckApology(apologyOrder, true)} className="hosp-btn-primary">
                {isAr ? 'اختيار صنف بديل الآن' : 'Choose a replacement'}
              </button>
              <button type="button" onClick={() => onAckApology(apologyOrder, false)} className="hosp-btn-soft">
                {isAr ? 'متابعة بدون بديل' : 'Continue'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

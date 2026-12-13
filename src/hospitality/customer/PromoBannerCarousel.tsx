import { useEffect, useMemo, useState } from 'react';
import type { HospBootstrapItem, HospPromoSlide } from '../../types/hospitality';
import { ArrowRight, Megaphone, Sparkles, SquircleIcon } from '../shared/HospIcons';
import { MenuItemMedia } from '../shared/MenuItemMedia';
import type { HospLang } from './ItemCustomizerModal';

interface Props {
  slides: HospPromoSlide[];
  items: HospBootstrapItem[];
  placement: 'welcome' | 'menu';
  lang: HospLang;
  onSelectLinkedItem: (item: HospBootstrapItem) => void;
}

/**
 * Editorial promotional showcase for the customer tablet (Welcome & Menu screens).
 * Auto-rotates active promotional texts/cards managed from ERP Hospitality Admin.
 */
export function PromoBannerCarousel({
  slides,
  items,
  placement,
  lang,
  onSelectLinkedItem,
}: Props) {
  const isAr = lang === 'ar';

  const visibleSlides = useMemo(
    () =>
      (slides ?? []).filter(
        s => s.is_active && (s.placement === 'both' || s.placement === placement) && s.title_ar?.trim()
      ),
    [slides, placement]
  );

  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
  }, [visibleSlides.length]);

  useEffect(() => {
    if (visibleSlides.length <= 1) return;
    const id = window.setInterval(() => {
      setIndex(i => (i + 1) % visibleSlides.length);
    }, 7000);
    return () => window.clearInterval(id);
  }, [visibleSlides.length]);

  if (visibleSlides.length === 0) return null;

  const current = visibleSlides[index % visibleSlides.length];
  const linkedItem =
    (current.linked_menu_item_id && items.find(i => i.id === current.linked_menu_item_id && i.is_available)) ||
    (current.linked_item_name_ar && items.find(i => i.name_ar === current.linked_item_name_ar && i.is_available)) ||
    null;

  const badge = (!isAr && current.badge_en ? current.badge_en : current.badge_ar) || (isAr ? 'توصية الضيافة' : 'Featured');
  const title = !isAr && current.title_en ? current.title_en : current.title_ar;
  const subtitle = !isAr && current.subtitle_en ? current.subtitle_en : current.subtitle_ar;
  const visualUrl = current.image_url || linkedItem?.image_url || null;
  const iconKey = current.icon_key || linkedItem?.icon_key || 'saudi_coffee';

  if (placement === 'welcome') {
    return (
      <div className="w-full max-w-2xl overflow-hidden rounded-[24px] border border-[#ebebeb] bg-[#f7f7f7] text-start landscape:max-w-none">
        <div className="grid items-center gap-4 p-5 sm:grid-cols-[170px_1fr] landscape:grid-cols-1 landscape:gap-3.5 landscape:p-5 xl:landscape:grid-cols-[165px_1fr]">
          <div className="overflow-hidden rounded-2xl border border-[#eaeaea] bg-white">
            {visualUrl ? (
              <MenuItemMedia
                imageUrl={visualUrl}
                iconKey={iconKey}
                alt={title}
                aspectClass="aspect-[4/3] landscape:aspect-[16/9] xl:landscape:aspect-[4/3]"
              />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center bg-white landscape:aspect-[16/9]">
                <SquircleIcon icon={iconKey} size="lg" />
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-3 py-1 text-xs font-semibold text-white">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{badge}</span>
              </span>
              <h3 className="mt-2 text-lg font-semibold leading-snug text-[#141414] landscape:text-base xl:landscape:text-lg">
                {title}
              </h3>
              {subtitle && <p className="mt-1 text-sm font-light text-[#707070] landscape:text-xs">{subtitle}</p>}
            </div>

            <div className="mt-2 flex items-center justify-between gap-3">
              {linkedItem ? (
                <button
                  type="button"
                  onClick={() => onSelectLinkedItem(linkedItem)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white hover:bg-[#262626]"
                >
                  <span>{isAr ? `اطلب "${linkedItem.name_ar}" الآن` : `Order ${linkedItem.name_en || linkedItem.name_ar}`}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <span />
              )}

              {visibleSlides.length > 1 && (
                <div className="flex items-center gap-1.5">
                  {visibleSlides.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      onClick={() => setIndex(idx)}
                      className={`h-2 rounded-full transition-all ${
                        idx === index % visibleSlides.length ? 'w-6 bg-[#141414]' : 'w-2 bg-[#d0d0d0]'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-6 overflow-hidden rounded-[24px] bg-[#141414] p-5 text-white landscape:mb-4 landscape:px-5 landscape:py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-1 items-center gap-4">
          {visualUrl ? (
            <img
              src={visualUrl}
              alt={title}
              className="hidden h-20 w-28 shrink-0 rounded-2xl bg-white object-cover sm:block landscape:h-14 landscape:w-24"
              loading="lazy"
            />
          ) : (
            <div className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 sm:flex landscape:h-12 landscape:w-12">
              <Megaphone className="h-6 w-6 text-white landscape:h-5 landscape:w-5" />
            </div>
          )}

          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold text-white">
              <Sparkles className="h-3 w-3" />
              {badge}
            </span>
            <h3 className="mt-1 text-lg font-semibold leading-snug landscape:text-base">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-white/75">{subtitle}</p>}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {linkedItem && (
            <button
              type="button"
              onClick={() => onSelectLinkedItem(linkedItem)}
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#141414] hover:bg-[#f0f0f0]"
            >
              <span>{isAr ? 'اطلبه الآن' : 'Order now'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}

          {visibleSlides.length > 1 && (
            <div className="flex items-center gap-1.5">
              {visibleSlides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Slide ${idx + 1}`}
                  onClick={() => setIndex(idx)}
                  className={`h-2 rounded-full transition-all ${
                    idx === index % visibleSlides.length ? 'w-5 bg-white' : 'w-2 bg-white/35'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

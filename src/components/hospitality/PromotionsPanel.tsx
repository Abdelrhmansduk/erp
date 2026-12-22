import { useEffect, useMemo, useState } from 'react';
import {
  HOSP_COMPANY_IDS,
  type HospBootstrapItem,
  type HospCompanySettings,
  type HospMenuItem,
  type HospPromoSlide,
} from '../../types/hospitality';
import { PromoBannerCarousel } from '../../hospitality/customer/PromoBannerCarousel';
import {
  CopyPlus,
  HOSP_ICON_OPTIONS,
  Megaphone,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  SquircleIcon,
  Trash2,
} from '../../hospitality/shared/HospIcons';
import {
  extractClientMenuConfig,
  hospErrorMessage,
  mergeClientMenuConfigIntoPromoSlides,
  stripInternalPromoConfigSlides,
} from '../../hospitality/shared/hospitalityLogic';
import { cloneCompanyCatalog, listCompanySettings, loadMenu, updateCompanySettings } from '../../services/hospitalityService';
import {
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
import { ImagePickerField } from './ImagePickerField';

interface Props {
  settings: HospCompanySettings;
  companyId: string;
  canManage: boolean;
  onSaved: (settings: HospCompanySettings) => void;
}

interface PromoPreset {
  key: string;
  labelAr: string;
  slide: Omit<HospPromoSlide, 'id'>;
}

const PROMO_PRESETS: PromoPreset[] = [
  {
    key: 'saudi_coffee',
    labelAr: 'قالب: قهوة الضيافة السعودية',
    slide: {
      badge_ar: 'ضيافة الأصالة',
      badge_en: 'Signature Hospitality',
      title_ar: 'القهوة السعودية الشقراء بالهيل والزعفران مع تمر الخلاص الفاخر.',
      title_en: 'Authentic Saudi Blonde Coffee with Cardamom, Saffron & Premium Dates.',
      subtitle_ar: 'تحضر طازجة وتقدم إلى مكتبك أو قاعة اجتماعك خلال دقائق.',
      subtitle_en: 'Freshly brewed and served right to your office or meeting room.',
      icon_key: 'saudi_coffee',
      image_url: '/hospitality/catalog/saudi-coffee-dallah.svg',
      linked_menu_item_id: null,
      linked_item_name_ar: 'قهوة سعودية بالهيل والزعفران',
      placement: 'both',
      is_active: true,
    },
  },
  {
    key: 'cold_season',
    labelAr: 'قالب: مشروب الموسم البارد',
    slide: {
      badge_ar: 'مشروب الموسم',
      badge_en: 'Seasonal Refreshment',
      title_ar: 'انتعش بآيس سبانيش لاتيه أو كولد برو محضر على البارد بخيارات الحليب النباتي.',
      title_en: 'Refresh with Iced Spanish Latte or Slow-Steeped Cold Brew with Oat Milk.',
      subtitle_ar: 'اطلبه بلمسة واحدة مع تخصيص درجة السكر والحليب.',
      subtitle_en: 'Order in one tap with custom sweetness and milk options.',
      icon_key: 'iced_drink',
      image_url: '/hospitality/catalog/iced-spanish-latte.svg',
      linked_menu_item_id: null,
      linked_item_name_ar: 'آيس سبانيش لاتيه',
      placement: 'both',
      is_active: true,
    },
  },
  {
    key: 'meeting_tray',
    labelAr: 'قالب: ضيافة الاجتماعات',
    slide: {
      badge_ar: 'قاعات الاجتماعات',
      badge_en: 'Meeting Room Hospitality',
      title_ar: 'تستضيف اجتماعا؟ اطلب ضيافة جماعية محددة برقم المقعد أو جدولها مسبقا.',
      title_en: 'Hosting a meeting? Order per seat or schedule refreshments ahead of time.',
      subtitle_ar: 'تصل صينية المشروبات والمخبوزات متزامنة في الموعد المحدد.',
      subtitle_en: 'Prepared together and delivered right on schedule.',
      icon_key: 'light_bites',
      image_url: '/hospitality/catalog/meeting-mini-sandwiches.svg',
      linked_menu_item_id: null,
      linked_item_name_ar: 'تشكيلة ميني ساندوتش اجتماعات',
      placement: 'both',
      is_active: true,
    },
  },
];

function createEmptySlide(): HospPromoSlide {
  return {
    id: `promo-${crypto.randomUUID().slice(0, 8)}`,
    badge_ar: 'توصية الضيافة',
    badge_en: 'Featured',
    title_ar: '',
    title_en: '',
    subtitle_ar: '',
    subtitle_en: '',
    icon_key: 'saudi_coffee',
    image_url: '/hospitality/catalog/saudi-coffee-dallah.svg',
    linked_menu_item_id: null,
    linked_item_name_ar: null,
    placement: 'both',
    is_active: true,
  };
}

const PLACEMENT_LABELS: Record<HospPromoSlide['placement'], string> = {
  both: 'شاشة الترحيب + أعلى المنيو',
  welcome: 'شاشة الترحيب فقط',
  menu: 'أعلى شاشة المنيو فقط',
};

export function PromotionsPanel({ settings, companyId, canManage, onSaved }: Props) {
  const [slides, setSlides] = useState<HospPromoSlide[]>(() =>
    stripInternalPromoConfigSlides(settings.promo_slides)
  );
  const [menuItems, setMenuItems] = useState<HospMenuItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => stripInternalPromoConfigSlides(settings.promo_slides)[0]?.id ?? null
  );
  const [previewPlacement, setPreviewPlacement] = useState<'welcome' | 'menu'>('welcome');
  const [previewLang, setPreviewLang] = useState<'ar' | 'en'>('ar');
  const [slideFilter, setSlideFilter] = useState<'all' | 'active' | 'hidden'>('all');
  const [slideSearch, setSlideSearch] = useState('');
  const [cloneSource, setCloneSource] = useState<string>(() => HOSP_COMPANY_IDS.find(c => c !== companyId) ?? 'SAF');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  useEffect(() => {
    const incoming = stripInternalPromoConfigSlides(settings.promo_slides);
    setSlides(incoming);
    setSelectedId(prev => (prev && incoming.some(s => s.id === prev) ? prev : incoming[0]?.id ?? null));
  }, [settings.company_id, settings.promo_slides]);

  useEffect(() => {
    let alive = true;
    loadMenu(companyId)
      .then(data => {
        if (alive) {
          setMenuItems(data.items.filter(i => !i.archived_at));
        }
      })
      .catch(() => {
        // non-blocking for promo editing
      });
    return () => {
      alive = false;
    };
  }, [companyId]);

  const previewBootstrapItems = useMemo<HospBootstrapItem[]>(
    () =>
      menuItems.map(i => ({
        id: i.id,
        category_id: i.category_id,
        station_id: i.station_id,
        name_ar: i.name_ar,
        name_en: i.name_en,
        description: i.description,
        image_url: i.image_url,
        icon_key: i.icon_key,
        prep_minutes: i.prep_minutes,
        is_available: i.is_available,
        sort_order: i.sort_order,
        modifier_groups: [],
      })),
    [menuItems]
  );

  const activeSlide = slides.find(s => s.id === selectedId) ?? slides[0] ?? null;

  const updateSlide = (id: string, patch: Partial<HospPromoSlide>) => {
    setSlides(prev => prev.map(s => (s.id === id ? { ...s, ...patch } : s)));
  };

  const addBlankSlide = () => {
    const next = createEmptySlide();
    setSlides(prev => [...prev, next]);
    setSelectedId(next.id);
  };

  const addPresetSlide = (preset: PromoPreset) => {
    const matchedItem = preset.slide.linked_item_name_ar
      ? menuItems.find(i => i.name_ar === preset.slide.linked_item_name_ar)
      : undefined;
    const next: HospPromoSlide = {
      ...preset.slide,
      id: `promo-${crypto.randomUUID().slice(0, 8)}`,
      linked_menu_item_id: matchedItem?.id ?? null,
    };
    setSlides(prev => [...prev, next]);
    setSelectedId(next.id);
  };

  const moveSlide = (id: string, dir: -1 | 1) => {
    setSlides(prev => {
      const idx = prev.findIndex(s => s.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeSlide = (id: string) => {
    const target = slides.find(s => s.id === id);
    if (!window.confirm(`حذف البطاقة الترويجية "${target?.title_ar || target?.badge_ar || id}"؟ (تذكر الضغط على حفظ ونشر لتطبيق التغيير)`)) {
      return;
    }
    setSlides(prev => {
      const next = prev.filter(s => s.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const clearAllSlides = () => {
    if (slides.length === 0) return;
    if (!window.confirm(`تصفية وحذف جميع البطاقات الترويجية (${slides.length})؟`)) return;
    setSlides([]);
    setSelectedId(null);
  };

  const restoreDefaultTemplates = () => {
    const built: HospPromoSlide[] = PROMO_PRESETS.map(p => {
      const matched = p.slide.linked_item_name_ar
        ? menuItems.find(i => i.name_ar === p.slide.linked_item_name_ar)
        : undefined;
      return {
        ...p.slide,
        id: `promo-${crypto.randomUUID().slice(0, 8)}`,
        linked_menu_item_id: matched?.id ?? null,
      };
    });
    setSlides(built);
    setSelectedId(built[0]?.id ?? null);
    setFeedback({ tone: 'info', text: 'تمت استعادة القوالب السعودية الثلاثة. اضغط حفظ ونشر لتعميمها على التابلتات.' });
  };

  const handleClonePromosFromCompany = async () => {
    if (!cloneSource || cloneSource === companyId) return;
    if (!window.confirm(`نسخ البطاقات الترويجية من شركة (${cloneSource}) ونشرها فورا لهذه الشركة؟`)) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await cloneCompanyCatalog({
        sourceCompanyId: cloneSource,
        companyId,
        includeMenu: false,
        includeIngredients: false,
        includePromos: true,
      });
      const latestAll = await listCompanySettings();
      const updated = latestAll.find(s => s.company_id === companyId);
      if (updated) onSaved(updated);
      setFeedback({ tone: 'success', text: `تم نسخ ونشر (${res.promos_copied}) بطاقة ترويجية من (${cloneSource}).` });
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const filteredSlides = useMemo(() => {
    const q = slideSearch.trim().toLowerCase();
    return slides.filter(s => {
      if (slideFilter === 'active' && !s.is_active) return false;
      if (slideFilter === 'hidden' && s.is_active) return false;
      if (q) {
        return (
          s.title_ar.toLowerCase().includes(q) ||
          (s.title_en ?? '').toLowerCase().includes(q) ||
          s.badge_ar.toLowerCase().includes(q) ||
          (s.subtitle_ar ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [slides, slideFilter, slideSearch]);

  const saveAll = async () => {
    const invalid = slides.find(s => !s.title_ar.trim());
    if (invalid) {
      setSelectedId(invalid.id);
      setFeedback({ tone: 'error', text: 'يرجى كتابة النص الترويجي الرئيسي (عربي) لكل بطاقة قبل الحفظ.' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const cleaned: HospPromoSlide[] = slides.map(s => {
        const linked = s.linked_menu_item_id ? menuItems.find(i => i.id === s.linked_menu_item_id) : undefined;
        return {
          id: s.id,
          badge_ar: s.badge_ar.trim() || 'توصية الضيافة',
          badge_en: s.badge_en?.trim() || null,
          title_ar: s.title_ar.trim(),
          title_en: s.title_en?.trim() || null,
          subtitle_ar: s.subtitle_ar?.trim() || null,
          subtitle_en: s.subtitle_en?.trim() || null,
          icon_key: s.icon_key || 'saudi_coffee',
          image_url: s.image_url?.trim() || null,
          linked_menu_item_id: s.linked_menu_item_id || null,
          linked_item_name_ar: linked?.name_ar ?? s.linked_item_name_ar ?? null,
          placement: s.placement,
          is_active: Boolean(s.is_active),
        };
      });

      const preservedWithMenuCfg = mergeClientMenuConfigIntoPromoSlides(
        cleaned,
        extractClientMenuConfig(settings.promo_slides)
      );
      const saved = await updateCompanySettings(companyId, { promo_slides: preservedWithMenuCfg });
      onSaved(saved);
      setFeedback({
        tone: 'success',
        text: 'تم حفظ النصوص والبطاقات الترويجية وتحديث تابلتات الضيافة لحظيا.',
      });
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <SquircleIcon size="sm">
                <Megaphone className="h-4 w-4" />
              </SquircleIcon>
              <h3 className="text-base font-semibold text-[#141414]">
                النصوص والبطاقات الترويجية لشاشة طلب العميل
              </h3>
            </div>
            <p className="mt-1 text-xs text-[#707070]">
              تظهر هذه الرسائل الترويجية بتدوير تلقائي على تابلت الزائر في شاشة الترحيب وأعلى قائمة الطلب، مع إمكانية ربط كل عرض بصنف يطلبه الزائر بلمسة واحدة.
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#707070]">
              <span>آخر حفظ ونشر لإعدادات العروض:</span>
              <DetailedTimestamp value={settings.updated_at} timeZone={settings.timezone} compact />
            </div>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={addBlankSlide}>
                <Plus className="h-4 w-4" />
                إضافة نص ترويجي جديد
              </Button>
              <Button variant="outline" onClick={() => void saveAll()} disabled={busy}>
                {busy ? 'جار الحفظ والمزامنة...' : 'حفظ ونشر على التابلتات'}
              </Button>
            </div>
          )}
        </div>

        {canManage && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0f0f0] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#707070]">إضافة سريعة من القوالب:</span>
              {PROMO_PRESETS.map(preset => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => addPresetSlide(preset)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#e5e5e5]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{preset.labelAr}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={cloneSource}
                onChange={e => setCloneSource(e.target.value)}
                className="rounded-full bg-[#f0f0f0] px-3 py-1.5 text-xs font-semibold text-[#141414]"
              >
                {HOSP_COMPANY_IDS.filter(c => c !== companyId).map(c => (
                  <option key={c} value={c}>
                    نسخ من: {c}
                  </option>
                ))}
              </select>
              <Button variant="soft" className="py-1.5 text-xs" disabled={busy} onClick={() => void handleClonePromosFromCompany()}>
                <CopyPlus className="h-3.5 w-3.5" />
                نسخ العروض
              </Button>
              <Button variant="soft" className="py-1.5 text-xs" onClick={restoreDefaultTemplates}>
                <RotateCcw className="h-3.5 w-3.5" />
                استعادة الافتراضي
              </Button>
              {slides.length > 0 && (
                <Button variant="danger" className="py-1.5 text-xs" onClick={clearAllSlides}>
                  <Trash2 className="h-3.5 w-3.5" />
                  تصفية الكل
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Live Tablet Preview */}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-[#141414]">معاينة حية كما تظهر على تابلت العميل</h4>
            <p className="text-xs text-[#707070]">
              عدد البطاقات النشطة حاليا: {slides.filter(s => s.is_active && s.title_ar.trim()).length} من أصل {slides.length}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPreviewPlacement('welcome')}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                previewPlacement === 'welcome' ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414]'
              }`}
            >
              شاشة الترحيب
            </button>
            <button
              type="button"
              onClick={() => setPreviewPlacement('menu')}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                previewPlacement === 'menu' ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414]'
              }`}
            >
              أعلى المنيو
            </button>
            <button
              type="button"
              onClick={() => setPreviewLang(l => (l === 'ar' ? 'en' : 'ar'))}
              className="rounded-full border border-[#e0e0e0] bg-white px-3 py-1 text-xs font-semibold text-[#141414]"
            >
              {previewLang === 'ar' ? 'معاينة English' : 'معاينة العربية'}
            </button>
          </div>
        </div>

        <div
          dir={previewLang === 'ar' ? 'rtl' : 'ltr'}
          className="flex justify-center rounded-[20px] border border-dashed border-[#e0e0e0] bg-[#fafafa] p-4"
        >
          {slides.some(s => s.is_active && (s.placement === 'both' || s.placement === previewPlacement) && s.title_ar.trim()) ? (
            <div className="w-full">
              <PromoBannerCarousel
                slides={slides}
                items={previewBootstrapItems}
                placement={previewPlacement}
                lang={previewLang}
                onSelectLinkedItem={item =>
                  setFeedback({
                    tone: 'info',
                    text: `معاينة: عند ضغط العميل على الزر يتم فتح أو طلب "${item.name_ar}" فورا.`,
                  })
                }
              />
            </div>
          ) : (
            <EmptyRow>لا توجد بطاقة ترويجية نشطة لهذا الموضع حاليا.</EmptyRow>
          )}
        </div>
      </Card>

      {/* Slide List & Detailed Editor */}
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <Card className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h4 className="text-sm font-semibold text-[#141414]">قائمة العروض ({filteredSlides.length})</h4>
            <div className="flex gap-1">
              <FilterChip active={slideFilter === 'all'} onClick={() => setSlideFilter('all')}>
                الكل
              </FilterChip>
              <FilterChip active={slideFilter === 'active'} onClick={() => setSlideFilter('active')}>
                النشط
              </FilterChip>
              <FilterChip active={slideFilter === 'hidden'} onClick={() => setSlideFilter('hidden')}>
                المخفي
              </FilterChip>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-[#707070]" />
            <TextInput
              value={slideSearch}
              onChange={e => setSlideSearch(e.target.value)}
              placeholder="بحث في النصوص الترويجية..."
              className="py-2 pr-9 text-xs"
            />
          </div>

          {filteredSlides.length === 0 ? (
            <EmptyRow>
              {slides.length === 0
                ? 'لم تتم إضافة نصوص ترويجية بعد. استخدم زر الإضافة أو القوالب الجاهزة أعلاه.'
                : 'لا توجد بطاقات تطابق التصفية الحالية.'}
            </EmptyRow>
          ) : (
            <div className="flex flex-col gap-2">
              {filteredSlides.map(s => {
                const idx = slides.findIndex(x => x.id === s.id);
                const selected = activeSlide?.id === s.id;
                return (
                  <div
                    key={s.id}
                    className={`rounded-2xl border p-3 transition-colors ${
                      selected ? 'border-[#141414] bg-[#f7f7f7]' : 'border-[#ececec] bg-white hover:border-[#cfcfcf]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(s.id)}
                      className="flex w-full items-start gap-2.5 text-start"
                    >
                      <SquircleIcon icon={s.icon_key || 'saudi_coffee'} size="sm" active={selected} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#707070]">
                            {s.badge_ar || 'توصية الضيافة'}
                          </span>
                          <Pill tone={s.is_active ? 'ok' : 'neutral'}>{s.is_active ? 'نشط' : 'مخفي'}</Pill>
                        </div>
                        <p className="mt-1 line-clamp-2 text-sm font-semibold text-[#141414]">
                          {s.title_ar.trim() || 'نص ترويجي بدون عنوان'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#707070]">{PLACEMENT_LABELS[s.placement]}</p>
                      </div>
                    </button>

                    {canManage && (
                      <div className="mt-2.5 flex items-center justify-between border-t border-[#efefef] pt-2 text-xs">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveSlide(s.id, -1)}
                            className="rounded-full bg-[#f0f0f0] px-2.5 py-1 font-semibold disabled:opacity-40"
                          >
                            لأعلى
                          </button>
                          <button
                            type="button"
                            disabled={idx === slides.length - 1}
                            onClick={() => moveSlide(s.id, 1)}
                            className="rounded-full bg-[#f0f0f0] px-2.5 py-1 font-semibold disabled:opacity-40"
                          >
                            لأسفل
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateSlide(s.id, { is_active: !s.is_active })}
                            className="rounded-full bg-[#f0f0f0] px-2.5 py-1 font-semibold text-[#141414]"
                          >
                            {s.is_active ? 'إخفاء' : 'تفعيل'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSlide(s.id)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#fdecea] px-2.5 py-1 font-semibold text-[#b42318]"
                          >
                            <Trash2 className="h-3 w-3" />
                            حذف
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          {!activeSlide ? (
            <EmptyRow>اختر بطاقة ترويجية من القائمة أو أنشئ بطاقة جديدة لتحرير تفاصيلها.</EmptyRow>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] pb-3">
                <h4 className="text-base font-semibold text-[#141414]">تحرير البطاقة الترويجية</h4>
                <label className="inline-flex items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={activeSlide.is_active}
                    onChange={e => updateSlide(activeSlide.id, { is_active: e.target.checked })}
                  />
                  البطاقة نشطة وظاهرة للعملاء
                </label>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <Field label="الشارة العلوية (عربي)" hint="مثال: ضيافة اليوم، مشروب الموسم، ركن القهوة المختصة">
                  <TextInput
                    disabled={!canManage}
                    maxLength={48}
                    value={activeSlide.badge_ar}
                    onChange={e => updateSlide(activeSlide.id, { badge_ar: e.target.value })}
                    placeholder="ضيافة الأصالة"
                  />
                </Field>

                <Field label="Badge (English - اختياري)">
                  <TextInput
                    dir="ltr"
                    disabled={!canManage}
                    maxLength={48}
                    value={activeSlide.badge_en ?? ''}
                    onChange={e => updateSlide(activeSlide.id, { badge_en: e.target.value })}
                    placeholder="Signature Hospitality"
                  />
                </Field>

                <div className="md:col-span-2">
                  <Field label="النص الترويجي الرئيسي (عربي - إلزامي)">
                    <TextInput
                      disabled={!canManage}
                      maxLength={160}
                      value={activeSlide.title_ar}
                      onChange={e => updateSlide(activeSlide.id, { title_ar: e.target.value })}
                      placeholder="مثال: جرب القهوة السعودية الشقراء بالهيل والزعفران مع تمر الخلاص الفاخر."
                    />
                  </Field>
                </div>

                <div className="md:col-span-2">
                  <Field label="Promotional Headline (English - اختياري)">
                    <TextInput
                      dir="ltr"
                      disabled={!canManage}
                      maxLength={160}
                      value={activeSlide.title_en ?? ''}
                      onChange={e => updateSlide(activeSlide.id, { title_en: e.target.value })}
                      placeholder="Authentic Saudi Blonde Coffee with Cardamom & Premium Dates."
                    />
                  </Field>
                </div>

                <Field label="سطر وصفي مساند (عربي - اختياري)">
                  <TextInput
                    disabled={!canManage}
                    maxLength={160}
                    value={activeSlide.subtitle_ar ?? ''}
                    onChange={e => updateSlide(activeSlide.id, { subtitle_ar: e.target.value })}
                    placeholder="تحضر طازجة وتقدم إلى مكتبك خلال دقائق."
                  />
                </Field>

                <Field label="Supporting Subtitle (English - اختياري)">
                  <TextInput
                    dir="ltr"
                    disabled={!canManage}
                    maxLength={160}
                    value={activeSlide.subtitle_en ?? ''}
                    onChange={e => updateSlide(activeSlide.id, { subtitle_en: e.target.value })}
                    placeholder="Freshly brewed and served to your office."
                  />
                </Field>

                <Field label="موضع الظهور على تابلت العميل">
                  <SelectInput
                    disabled={!canManage}
                    value={activeSlide.placement}
                    onChange={e =>
                      updateSlide(activeSlide.id, {
                        placement: e.target.value as HospPromoSlide['placement'],
                      })
                    }
                  >
                    <option value="both">شاشة الترحيب + أعلى شاشة المنيو</option>
                    <option value="welcome">شاشة الترحيب فقط</option>
                    <option value="menu">أعلى شاشة المنيو فقط</option>
                  </SelectInput>
                </Field>

                <Field
                  label="ربط بصنف للطلب المباشر بلمسة واحدة (اختياري)"
                  hint="عند الربط يظهر للعميل زر اطلبه الآن مباشرة داخل العرض"
                >
                  <SelectInput
                    disabled={!canManage}
                    value={activeSlide.linked_menu_item_id ?? ''}
                    onChange={e => {
                      const id = e.target.value || null;
                      const found = id ? menuItems.find(i => i.id === id) : undefined;
                      updateSlide(activeSlide.id, {
                        linked_menu_item_id: id,
                        linked_item_name_ar: found?.name_ar ?? null,
                        ...(found && !activeSlide.image_url ? { image_url: found.image_url } : {}),
                        ...(found?.icon_key ? { icon_key: found.icon_key } : {}),
                      });
                    }}
                  >
                    <option value="">بدون ربط بصنف محدد (رسالة ترويجية عامة)</option>
                    {menuItems.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.name_ar} {!item.is_available ? '(نافد حاليا)' : ''}
                      </option>
                    ))}
                  </SelectInput>
                </Field>

                <Field label="أيقونة العرض المساندة">
                  <SelectInput
                    disabled={!canManage}
                    value={activeSlide.icon_key ?? 'saudi_coffee'}
                    onChange={e => updateSlide(activeSlide.id, { icon_key: e.target.value })}
                  >
                    {HOSP_ICON_OPTIONS.map(opt => (
                      <option key={opt.key} value={opt.key}>
                        {opt.labelAr}
                      </option>
                    ))}
                  </SelectInput>
                </Field>

                <div className="md:col-span-2">
                  <Field label="صورة العرض الترويجي (رفع من الجهاز أو اختيار من المعرض الجاهز)">
                    <ImagePickerField
                      companyId={companyId}
                      value={activeSlide.image_url}
                      iconKey={activeSlide.icon_key}
                      disabled={!canManage}
                      onChange={(url, suggestedIcon) =>
                        updateSlide(activeSlide.id, {
                          image_url: url || null,
                          ...(suggestedIcon ? { icon_key: suggestedIcon } : {}),
                        })
                      }
                    />
                  </Field>
                </div>
              </div>

              {canManage && (
                <div className="flex justify-end border-t border-[#f0f0f0] pt-3">
                  <Button onClick={() => void saveAll()} disabled={busy}>
                    {busy ? 'جار الحفظ...' : 'حفظ كافة العروض الترويجية'}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

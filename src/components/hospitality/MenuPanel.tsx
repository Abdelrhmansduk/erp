import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  HOSP_COMPANY_IDS,
  type HospCategory,
  type HospCompanySettings,
  type HospItemIngredient,
  type HospMenuItem,
  type HospModifier,
  type HospModifierGroup,
  type HospStation,
} from '../../types/hospitality';
import {
  CopyPlus,
  HOSP_ICON_OPTIONS,
  HospGlyph,
  Layers,
  Pencil,
  RotateCcw,
  Search,
  SquircleIcon,
  Trash2,
  WandSparkles,
  getHospCompanyShortLabel,
} from '../../hospitality/shared/HospIcons';
import { hospErrorMessage } from '../../hospitality/shared/hospitalityLogic';
import { MenuItemMedia } from '../../hospitality/shared/MenuItemMedia';
import {
  bulkUpdateMenuItems,
  cloneCompanyCatalog,
  deleteItemIngredient,
  deleteMenuRow,
  enableAllCompanyMenuItems,
  listStations,
  loadMenu,
  reassignAndDeleteAdmin,
  saveCategory,
  saveItemIngredient,
  saveMenuItem,
  saveModifier,
  saveModifierGroup,
  seedDefaultIngredients,
  seedDefaultSaudiMenu,
  setArchived,
  setMenuItemAvailability,
  setModifierAvailability,
  setModifierDefault,
  type HospMenuData,
  type HospMenuItemDraft,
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
import { ImagePickerField } from './ImagePickerField';

const COMPANY_NAMES_AR: Record<string, string> = {
  SAF: 'السفير الماسي (SAF)',
  YAQ: 'ياقوت نجد (YAQ)',
  TOP: 'توباز (TOP)',
  KAS: 'كاس التجارية (KAS)',
  DAR: 'دار الرواد (DAR)',
  HOLDING: 'المجموعة القابضة (HOLDING)',
};

interface ModifierTemplate {
  key: string;
  labelAr: string;
  group: { name_ar: string; name_en: string; min_select: number; max_select: number };
  options: Array<{
    name_ar: string;
    name_en: string;
    icon_key: string | null;
    extra_cost: number;
    is_default: boolean;
  }>;
}

const MODIFIER_TEMPLATES: ModifierTemplate[] = [
  {
    key: 'size',
    labelAr: 'قالب الحجم (صغير / وسط / كبير)',
    group: { name_ar: 'الحجم', name_en: 'Size', min_select: 1, max_select: 1 },
    options: [
      { name_ar: 'صغير', name_en: 'Small', icon_key: 'size_s', extra_cost: 0, is_default: false },
      { name_ar: 'وسط', name_en: 'Medium', icon_key: 'size_m', extra_cost: 0, is_default: true },
      { name_ar: 'كبير', name_en: 'Large', icon_key: 'size_l', extra_cost: 1, is_default: false },
    ],
  },
  {
    key: 'milk',
    labelAr: 'قالب نوع الحليب (طازج / قليل / شوفان / لوز)',
    group: { name_ar: 'نوع الحليب', name_en: 'Milk Type', min_select: 1, max_select: 1 },
    options: [
      { name_ar: 'كامل الدسم', name_en: 'Full Cream', icon_key: 'milk_dairy', extra_cost: 0, is_default: true },
      { name_ar: 'قليل الدسم', name_en: 'Low Fat', icon_key: 'milk_dairy', extra_cost: 0, is_default: false },
      { name_ar: 'حليب شوفان', name_en: 'Oat Milk', icon_key: 'milk_plant', extra_cost: 1.5, is_default: false },
      { name_ar: 'حليب لوز', name_en: 'Almond Milk', icon_key: 'milk_plant', extra_cost: 1.5, is_default: false },
    ],
  },
  {
    key: 'sugar',
    labelAr: 'قالب السكر (بدون / خفيف / وسط / ستيفيا)',
    group: { name_ar: 'مستوى السكر', name_en: 'Sugar Level', min_select: 1, max_select: 1 },
    options: [
      { name_ar: 'بدون سكر', name_en: 'No Sugar', icon_key: 'sugar_none', extra_cost: 0, is_default: true },
      { name_ar: 'سكر خفيف', name_en: 'Light Sugar', icon_key: 'sugar_level', extra_cost: 0, is_default: false },
      { name_ar: 'سكر وسط', name_en: 'Medium Sugar', icon_key: 'sugar_level', extra_cost: 0, is_default: false },
      { name_ar: 'بديل ستيفيا', name_en: 'Stevia', icon_key: 'sugar_level', extra_cost: 0, is_default: false },
    ],
  },
  {
    key: 'temp',
    labelAr: 'قالب الحرارة والثلج (ساخن / دافئ / مثلج / ثلج قليل)',
    group: { name_ar: 'درجة التقديم', name_en: 'Serving Temp', min_select: 1, max_select: 1 },
    options: [
      { name_ar: 'ساخن', name_en: 'Hot', icon_key: 'temp_hot', extra_cost: 0, is_default: true },
      { name_ar: 'دافئ معتدل', name_en: 'Warm', icon_key: 'temp_hot', extra_cost: 0, is_default: false },
      { name_ar: 'بارد بالثلج', name_en: 'Iced', icon_key: 'temp_iced', extra_cost: 0, is_default: false },
      { name_ar: 'ثلج قليل', name_en: 'Light Ice', icon_key: 'temp_iced', extra_cost: 0, is_default: false },
    ],
  },
  {
    key: 'extras',
    labelAr: 'قالب إضافات اختيارية (شوت إضافي / فانيلا / كراميل)',
    group: { name_ar: 'إضافات اختيارية', name_en: 'Optional Extras', min_select: 0, max_select: 3 },
    options: [
      { name_ar: 'شوت إسبريسو إضافي', name_en: 'Extra Espresso Shot', icon_key: 'extra_shot', extra_cost: 2, is_default: false },
      { name_ar: 'نكهة فانيلا', name_en: 'Vanilla Syrup', icon_key: 'sugar_level', extra_cost: 1.5, is_default: false },
      { name_ar: 'نكهة كراميل', name_en: 'Caramel Syrup', icon_key: 'sugar_level', extra_cost: 1.5, is_default: false },
    ],
  },
];

const emptyItem = (categoryId: string, stationId: string): HospMenuItemDraft => ({
  category_id: categoryId,
  station_id: stationId,
  name_ar: '',
  name_en: '',
  description: '',
  image_url: '',
  icon_key: 'hot_coffee',
  prep_minutes: 5,
  unit_cost: 0,
  is_available: true,
  sort_order: 0,
});

export function MenuPanel({
  companyId,
  canManage = true,
  allCompanies,
}: {
  companyId: string;
  canManage?: boolean;
  allCompanies?: HospCompanySettings[];
}) {
  const cloneSourceOptions = useMemo(() => {
    if (allCompanies && allCompanies.length > 0) {
      return allCompanies
        .filter(c => c.company_id !== companyId)
        .map(c => ({
          id: c.company_id,
          label: c.company_name_ar?.trim()
            ? `${c.company_name_ar.trim()} (${c.company_id})`
            : (COMPANY_NAMES_AR[c.company_id] ?? c.company_id),
        }));
    }
    return HOSP_COMPANY_IDS.filter(c => c !== companyId).map(c => ({
      id: c,
      label: COMPANY_NAMES_AR[c] ?? c,
    }));
  }, [allCompanies, companyId]);
  const [menu, setMenu] = useState<HospMenuData>({ categories: [], items: [], groups: [], modifiers: [], ingredients: [] });
  const [stations, setStations] = useState<HospStation[]>([]);
  const [categoryId, setCategoryId] = useState<string>('ALL');
  const [categoryDraft, setCategoryDraft] = useState({ id: '', name_ar: '', name_en: '', icon_key: 'hot_coffee', sort_order: 0 });
  const [itemDraft, setItemDraft] = useState<HospMenuItemDraft | null>(null);
  const [itemEditingId, setItemEditingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [recipeExpandedId, setRecipeExpandedId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available' | 'unavailable'>('all');
  const [stationFilter, setStationFilter] = useState<string>('');
  const [qualityFilter, setQualityFilter] = useState<'all' | 'no_recipe' | 'zero_cost' | 'no_mods' | 'no_image'>('all');
  const [sortBy, setSortBy] = useState<'order' | 'cost_desc' | 'prep_asc' | 'name'>('order');
  const [itemSearch, setItemSearch] = useState('');
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [seeding, setSeeding] = useState(false);
  const [seedingRecipes, setSeedingRecipes] = useState(false);
  const [cloneModal, setCloneModal] = useState<{
    sourceCompanyId: string;
    includeMenu: boolean;
    includeIngredients: boolean;
    includePromos: boolean;
    overwritePrices: boolean;
  } | null>(null);
  const [reassignModal, setReassignModal] = useState<{
    entity: 'category' | 'menu_item';
    sourceId: string;
    sourceName: string;
    targetId: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const load = useCallback(async () => {
    try {
      const [m, s] = await Promise.all([loadMenu(companyId), listStations(companyId)]);
      setMenu(m);
      setStations(s.filter(x => !x.archived_at));
      setCategoryId(prev =>
        prev === 'ALL' || (prev && m.categories.some(c => c.id === prev))
          ? prev
          : m.categories.find(c => !c.archived_at)?.id ?? 'ALL'
      );
      setSelectedItemIds(prev => prev.filter(id => m.items.some(it => it.id === id)));
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>, success?: string) => {
    setFeedback(null);
    try {
      await fn();
      if (success) setFeedback({ tone: 'success', text: success });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  const handleSeedSaudiMenu = async () => {
    setSeeding(true);
    setFeedback(null);
    try {
      const res = await seedDefaultSaudiMenu(companyId);
      await load();
      setFeedback({
        tone: 'success',
        text:
          res.added_items > 0
            ? `تم تجهيز قائمة الضيافة السعودية الافتراضية (${res.added_items} صنفا بالصور والأيقونات والتخصيصات والأقسام).`
            : 'جميع أصناف القائمة السعودية الافتراضية موجودة بالفعل.',
      });
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setSeeding(false);
    }
  };

  const handleSeedRecipes = async (overwrite = false) => {
    setSeedingRecipes(true);
    setFeedback(null);
    try {
      const res = await seedDefaultIngredients(companyId, overwrite);
      await load();
      setFeedback({
        tone: 'success',
        text:
          res.added_items > 0
            ? `تم تجهيز مقادير المواد الخام تلقائيا لعدد (${res.added_items}) صنفا (${res.added_rows} مكون خام).`
            : 'جميع الأصناف النشطة تحتوي على مقادير مواد خام بالفعل.',
      });
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setSeedingRecipes(false);
    }
  };

  const handleCloneCatalog = async () => {
    if (!cloneModal) return;
    await run(async () => {
      const res = await cloneCompanyCatalog({
        sourceCompanyId: cloneModal.sourceCompanyId,
        companyId,
        includeMenu: cloneModal.includeMenu,
        includeIngredients: cloneModal.includeIngredients,
        includePromos: cloneModal.includePromos,
        overwritePrices: cloneModal.overwritePrices,
      });
      setCloneModal(null);
      setFeedback({
        tone: 'success',
        text: `اكتمل النسخ من (${cloneModal.sourceCompanyId}): تمت إضافة ${res.categories_added} تصنيف و${res.items_added} صنف وتحديث ${res.items_updated} صنف ونسخ ${res.promos_copied} عرض ترويجي.`,
      });
    });
  };

  const categories = menu.categories.filter(c => showArchived || !c.archived_at);
  const ingredientsList = menu.ingredients ?? [];
  const unavailableTotalCount = useMemo(
    () => menu.items.filter(i => !i.archived_at && !i.is_available).length,
    [menu.items]
  );

  const items = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    const filtered = menu.items.filter(i => {
      if (!showArchived && i.archived_at) return false;
      if (categoryId && categoryId !== 'ALL' && !q && availabilityFilter !== 'unavailable' && i.category_id !== categoryId) {
        return false;
      }
      if (availabilityFilter === 'available' && !i.is_available) return false;
      if (availabilityFilter === 'unavailable' && i.is_available) return false;
      if (stationFilter && i.station_id !== stationFilter) return false;
      if (qualityFilter === 'zero_cost' && i.unit_cost > 0) return false;
      if (qualityFilter === 'no_image' && Boolean(i.image_url?.trim())) return false;
      if (qualityFilter === 'no_mods' && menu.groups.some(g => g.menu_item_id === i.id)) return false;
      if (qualityFilter === 'no_recipe' && ingredientsList.some(ing => ing.menu_item_id === i.id)) return false;
      if (q) {
        return (
          i.name_ar.toLowerCase().includes(q) ||
          (i.name_en ?? '').toLowerCase().includes(q) ||
          (i.description ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'cost_desc') return b.unit_cost - a.unit_cost;
      if (sortBy === 'prep_asc') return (a.prep_minutes ?? 5) - (b.prep_minutes ?? 5);
      if (sortBy === 'name') return a.name_ar.localeCompare(b.name_ar, 'ar');
      return a.sort_order - b.sort_order || a.name_ar.localeCompare(b.name_ar, 'ar');
    });
  }, [
    menu.items,
    menu.groups,
    ingredientsList,
    categoryId,
    showArchived,
    availabilityFilter,
    stationFilter,
    qualityFilter,
    sortBy,
    itemSearch,
  ]);

  const hasActiveFilters =
    Boolean(itemSearch.trim()) ||
    availabilityFilter !== 'all' ||
    Boolean(stationFilter) ||
    qualityFilter !== 'all' ||
    sortBy !== 'order' ||
    showArchived;

  const resetFilters = () => {
    setItemSearch('');
    setAvailabilityFilter('all');
    setStationFilter('');
    setQualityFilter('all');
    setSortBy('order');
    setShowArchived(false);
  };

  const stationName = (id: string) => stations.find(s => s.id === id)?.name ?? '-';
  const categoryName = (id: string) => menu.categories.find(c => c.id === id)?.name_ar ?? '-';

  const handleSmartDeleteCategory = async (cat: HospCategory) => {
    setFeedback(null);
    try {
      if (!window.confirm(`حذف التصنيف "${cat.name_ar}" نهائيا؟`)) return;
      await reassignAndDeleteAdmin(companyId, 'category', cat.id, null);
      setCategoryId('ALL');
      setFeedback({ tone: 'success', text: `تم حذف التصنيف "${cat.name_ar}" نهائيا.` });
      await load();
    } catch {
      const others = menu.categories.filter(c => c.id !== cat.id && !c.archived_at);
      setReassignModal({
        entity: 'category',
        sourceId: cat.id,
        sourceName: cat.name_ar,
        targetId: others[0]?.id ?? '',
      });
    }
  };

  const handleSmartDeleteItem = async (item: HospMenuItem) => {
    setFeedback(null);
    try {
      if (!window.confirm(`حذف الصنف "${item.name_ar}" نهائيا؟`)) return;
      await reassignAndDeleteAdmin(companyId, 'menu_item', item.id, null);
      setFeedback({ tone: 'success', text: `تم حذف الصنف "${item.name_ar}" نهائيا.` });
      await load();
    } catch {
      const others = menu.items.filter(it => it.id !== item.id && !it.archived_at);
      setReassignModal({
        entity: 'menu_item',
        sourceId: item.id,
        sourceName: item.name_ar,
        targetId: others[0]?.id ?? '',
      });
    }
  };

  const confirmReassignModal = async () => {
    if (!reassignModal) return;
    await run(async () => {
      const res = await reassignAndDeleteAdmin(
        companyId,
        reassignModal.entity,
        reassignModal.sourceId,
        reassignModal.targetId || null
      );
      if (reassignModal.entity === 'category' && categoryId === reassignModal.sourceId) {
        setCategoryId(reassignModal.targetId || 'ALL');
      }
      setReassignModal(null);
      setFeedback({
        tone: 'success',
        text: `تم نقل (${res.moved_count}) سجل مرتبط وحذف "${reassignModal.sourceName}" نهائيا.`,
      });
    });
  };

  const handleBulkDeleteItems = () => {
    if (selectedItemIds.length === 0) return;
    if (
      !window.confirm(
        `حذف (${selectedItemIds.length}) صنف محدد نهائيا؟ (الأصناف المرتبطة بطلبات تاريخية ستؤرشف تلقائيا للحفاظ على سجل التكلفة)`
      )
    ) {
      return;
    }
    void run(async () => {
      let deleted = 0;
      let archived = 0;
      for (const id of selectedItemIds) {
        try {
          await reassignAndDeleteAdmin(companyId, 'menu_item', id, null);
          deleted += 1;
        } catch {
          await setArchived('hosp_menu_items', id, true);
          archived += 1;
        }
      }
      setSelectedItemIds([]);
      setFeedback({
        tone: 'success',
        text: `اكتمل الإجراء: تم حذف (${deleted}) صنف نهائيا${archived > 0 ? ` وأرشفة (${archived}) صنف مرتبط بطلبات سابقة` : ''}.`,
      });
    });
  };

  const handleBulkMoveStation = (targetStationId: string) => {
    if (!targetStationId || selectedItemIds.length === 0) return;
    void run(async () => {
      await bulkUpdateMenuItems(selectedItemIds, { station_id: targetStationId });
      setSelectedItemIds([]);
    }, `تم نقل (${selectedItemIds.length}) صنف إلى القسم المحدد.`);
  };

  const handleBulkMoveCategory = (targetCatId: string) => {
    if (!targetCatId || selectedItemIds.length === 0) return;
    void run(async () => {
      await bulkUpdateMenuItems(selectedItemIds, { category_id: targetCatId });
      setSelectedItemIds([]);
    }, `تم نقل (${selectedItemIds.length}) صنف إلى التصنيف المحدد.`);
  };

  const handleBulkCost = () => {
    if (selectedItemIds.length === 0) return;
    const raw = window.prompt(`أدخل تكلفة الوحدة الجديدة (⃁) لعدد (${selectedItemIds.length}) صنف محدد:`, '3.50');
    if (raw === null) return;
    const val = Number(raw);
    if (Number.isNaN(val) || val < 0) return;
    void run(async () => {
      await bulkUpdateMenuItems(selectedItemIds, { unit_cost: val });
      setSelectedItemIds([]);
    }, `تم تحديث التكلفة لعدد (${selectedItemIds.length}) صنف.`);
  };

  const submitCategory = () => {
    if (!categoryDraft.name_ar.trim()) {
      setFeedback({ tone: 'error', text: 'اسم التصنيف بالعربية مطلوب' });
      return;
    }
    void run(async () => {
      const saved = await saveCategory(companyId, categoryDraft, categoryDraft.id || undefined);
      setCategoryId(saved.id);
      setCategoryDraft({ id: '', name_ar: '', name_en: '', icon_key: 'hot_coffee', sort_order: 0 });
    }, 'تم حفظ التصنيف.');
  };

  const submitItem = () => {
    if (!itemDraft) return;
    if (!itemDraft.name_ar.trim() || !itemDraft.station_id) {
      setFeedback({ tone: 'error', text: 'اسم الصنف والقسم المسؤول مطلوبان' });
      return;
    }
    void run(async () => {
      await saveMenuItem(companyId, itemDraft, itemEditingId ?? undefined);
      setItemDraft(null);
      setItemEditingId(null);
    }, 'تم حفظ الصنف.');
  };

  const editItem = (item: HospMenuItem) => {
    setItemEditingId(item.id);
    setItemDraft({
      category_id: item.category_id,
      station_id: item.station_id,
      name_ar: item.name_ar,
      name_en: item.name_en ?? '',
      description: item.description ?? '',
      image_url: item.image_url ?? '',
      icon_key: item.icon_key ?? 'hot_coffee',
      prep_minutes: item.prep_minutes ?? 5,
      unit_cost: item.unit_cost,
      is_available: item.is_available,
      sort_order: item.sort_order,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      {canManage && (
        <Card className="flex flex-wrap items-center justify-between gap-3 bg-[#fafafa]">
          <div>
            <div className="text-sm font-semibold">تجهيز المنيو السعودي، مقادير المواد الخام، والنسخ بين شركات المجموعة</div>
            <div className="text-xs text-[#707070]">
              توليد القائمة الافتراضية (24 صنفا)، تعبئة مقادير استهلاك البن والحليب والتمر للتقارير، أو نسخ المنيو والعروض من شركة شقيقة بضغطة واحدة.
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {unavailableTotalCount > 0 && (
              <Button
                onClick={() =>
                  void run(
                    () => enableAllCompanyMenuItems(companyId),
                    `تمت إعادة إتاحة جميع الأصناف المتوقفة (${unavailableTotalCount}).`
                  )
                }
              >
                إعادة إتاحة الأصناف المتوقفة ({unavailableTotalCount})
              </Button>
            )}
            <Button variant="outline" disabled={seedingRecipes} onClick={() => void handleSeedRecipes(false)}>
              <Layers className="h-4 w-4" />
              {seedingRecipes ? 'جار تجهيز المقادير...' : 'تعبئة مقادير المواد الخام تلقائيا'}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const other = cloneSourceOptions[0]?.id ?? HOSP_COMPANY_IDS.find(c => c !== companyId) ?? 'SAF';
                setCloneModal({
                  sourceCompanyId: other,
                  includeMenu: true,
                  includeIngredients: true,
                  includePromos: true,
                  overwritePrices: false,
                });
              }}
            >
              <CopyPlus className="h-4 w-4" />
              نسخ المنيو والعروض من شركة شقيقة
            </Button>
            <Button variant="outline" disabled={seeding} onClick={() => void handleSeedSaudiMenu()}>
              <WandSparkles className="h-4 w-4" />
              {seeding ? 'جار التجهيز...' : 'القائمة السعودية الافتراضية (24 صنفا)'}
            </Button>
          </div>
        </Card>
      )}

      {stations.length === 0 && (
        <Notice>أضف قسما واحدا على الأقل (بار أو مطبخ) أو اضغط زر القائمة السعودية الافتراضية أعلاه.</Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-[290px_1fr]">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold">التصنيفات</h3>
            <label className="flex items-center gap-1.5 text-xs text-[#707070]">
              <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />
              المؤرشف
            </label>
          </div>
          <ul className="mb-4 flex flex-col gap-1">
            <li>
              <button
                type="button"
                onClick={() => setCategoryId('ALL')}
                className={`flex w-full items-center justify-between rounded-2xl px-3 py-2.5 text-right text-sm font-semibold ${
                  categoryId === 'ALL' ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e5e5e5]'
                }`}
              >
                <span>كل التصنيفات معا</span>
                <span className="text-xs opacity-80">{menu.items.filter(i => showArchived || !i.archived_at).length}</span>
              </button>
            </li>
            {categories.map(c => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryId(c.id);
                    if (availabilityFilter === 'unavailable') setAvailabilityFilter('all');
                  }}
                  className={`flex w-full items-center justify-between rounded-2xl px-3 py-2.5 text-right text-sm font-semibold ${
                    categoryId === c.id && availabilityFilter !== 'unavailable' ? 'bg-[#141414] text-white' : 'hover:bg-[#f3f3f3]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <HospGlyph icon={c.icon_key} className="h-4 w-4" />
                    <span>{c.name_ar}</span>
                  </span>
                  {c.archived_at ? (
                    <span className="text-xs opacity-70">مؤرشف</span>
                  ) : (
                    <span className="text-xs opacity-70">
                      {menu.items.filter(i => i.category_id === c.id && !i.archived_at).length}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {categories.length === 0 && <EmptyRow>لا توجد تصنيفات.</EmptyRow>}
          </ul>

          {canManage && (
            <div className="flex flex-col gap-2 border-t border-[#f0f0f0] pt-3">
              <TextInput
                placeholder="اسم التصنيف (عربي)"
                value={categoryDraft.name_ar}
                onChange={e => setCategoryDraft({ ...categoryDraft, name_ar: e.target.value })}
              />
              <TextInput
                placeholder="Category name (English)"
                dir="ltr"
                value={categoryDraft.name_en}
                onChange={e => setCategoryDraft({ ...categoryDraft, name_en: e.target.value })}
              />
              <SelectInput
                value={categoryDraft.icon_key}
                onChange={e => setCategoryDraft({ ...categoryDraft, icon_key: e.target.value })}
              >
                {HOSP_ICON_OPTIONS.map(opt => (
                  <option key={opt.key} value={opt.key}>
                    أيقونة: {opt.labelAr}
                  </option>
                ))}
              </SelectInput>
              <div className="flex flex-wrap gap-2">
                <Button onClick={submitCategory}>{categoryDraft.id ? 'حفظ' : 'إضافة تصنيف'}</Button>
                {categoryId && categoryId !== 'ALL' && !categoryDraft.id && (
                  <Button
                    variant="soft"
                    onClick={() => {
                      const c = menu.categories.find(x => x.id === categoryId);
                      if (c)
                        setCategoryDraft({
                          id: c.id,
                          name_ar: c.name_ar,
                          name_en: c.name_en ?? '',
                          icon_key: c.icon_key ?? 'hot_coffee',
                          sort_order: c.sort_order,
                        });
                    }}
                  >
                    تعديل المحدد
                  </Button>
                )}
                {categoryDraft.id && (
                  <Button
                    variant="soft"
                    onClick={() => setCategoryDraft({ id: '', name_ar: '', name_en: '', icon_key: 'hot_coffee', sort_order: 0 })}
                  >
                    إلغاء
                  </Button>
                )}
              </div>
              {categoryId && categoryId !== 'ALL' && (
                <div className="flex flex-wrap gap-2">
                  {menu.categories.find(c => c.id === categoryId)?.archived_at ? (
                    <Button variant="outline" onClick={() => void run(() => setArchived('hosp_categories', categoryId, false), 'تمت الاستعادة.')}>
                      استعادة التصنيف
                    </Button>
                  ) : (
                    <Button variant="outline" onClick={() => void run(() => setArchived('hosp_categories', categoryId, true), 'تمت أرشفة التصنيف.')}>
                      أرشفة التصنيف
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    onClick={() => {
                      const cat = menu.categories.find(c => c.id === categoryId);
                      if (cat) void handleSmartDeleteCategory(cat);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    حذف
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {canManage && items.length > 0 && (
                <input
                  type="checkbox"
                  checked={items.length > 0 && items.every(i => selectedItemIds.includes(i.id))}
                  onChange={e => setSelectedItemIds(e.target.checked ? items.map(i => i.id) : [])}
                  aria-label="تحديد كل الأصناف المعروضة"
                />
              )}
              <h3 className="text-base font-semibold">الأصناف ({items.length})</h3>
              <div className="flex rounded-full bg-[#f3f3f3] p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setAvailabilityFilter('all')}
                  className={`rounded-full px-3 py-1 ${availabilityFilter === 'all' ? 'bg-white text-[#141414]' : 'text-[#707070]'}`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  onClick={() => setAvailabilityFilter('available')}
                  className={`rounded-full px-3 py-1 ${availabilityFilter === 'available' ? 'bg-white text-[#141414]' : 'text-[#707070]'}`}
                >
                  المتوفر
                </button>
                <button
                  type="button"
                  onClick={() => setAvailabilityFilter('unavailable')}
                  className={`rounded-full px-3 py-1 ${availabilityFilter === 'unavailable' ? 'bg-white text-[#b42318]' : 'text-[#707070]'}`}
                >
                  النافد ({unavailableTotalCount})
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasActiveFilters && (
                <Button variant="soft" className="text-xs" onClick={resetFilters}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  إعادة ضبط التصفية
                </Button>
              )}
              {canManage && (
                <Button
                  disabled={menu.categories.filter(c => !c.archived_at).length === 0 || stations.length === 0}
                  onClick={() => {
                    setItemEditingId(null);
                    const targetCatId =
                      categoryId && categoryId !== 'ALL'
                        ? categoryId
                        : menu.categories.find(c => !c.archived_at)?.id ?? '';
                    const cat = menu.categories.find(c => c.id === targetCatId);
                    setItemDraft({ ...emptyItem(targetCatId, stations[0]?.id ?? ''), icon_key: cat?.icon_key ?? 'hot_coffee' });
                  }}
                >
                  إضافة صنف
                </Button>
              )}
            </div>
          </div>

          {/* Extended Filter & Sort Row */}
          <div className="mb-4 flex flex-col gap-2.5 rounded-2xl bg-[#fafafa] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <FilterChip active={!stationFilter} onClick={() => setStationFilter('')}>
                  كل الأقسام
                </FilterChip>
                {stations.map(st => (
                  <FilterChip key={st.id} active={stationFilter === st.id} onClick={() => setStationFilter(st.id)}>
                    {st.name}
                  </FilterChip>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <FilterChip active={qualityFilter === 'all'} onClick={() => setQualityFilter('all')}>
                  كل الأصناف
                </FilterChip>
                <FilterChip active={qualityFilter === 'no_recipe'} onClick={() => setQualityFilter('no_recipe')}>
                  بدون مقادير خام
                </FilterChip>
                <FilterChip active={qualityFilter === 'zero_cost'} onClick={() => setQualityFilter('zero_cost')}>
                  بتكلفة صفرية
                </FilterChip>
                <FilterChip active={qualityFilter === 'no_mods'} onClick={() => setQualityFilter('no_mods')}>
                  بدون تخصيصات
                </FilterChip>
                <FilterChip active={qualityFilter === 'no_image'} onClick={() => setQualityFilter('no_image')}>
                  بدون صورة
                </FilterChip>
              </div>
            </div>

            <div className="grid gap-2 md:grid-cols-[1fr_220px]">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 text-[#707070]" />
                <TextInput
                  value={itemSearch}
                  onChange={e => setItemSearch(e.target.value)}
                  placeholder="بحث فوري في كل الأصناف (عربي / English / الوصف)..."
                  className="bg-white pr-10"
                />
              </div>
              <SelectInput
                value={sortBy}
                onChange={e => setSortBy(e.target.value as typeof sortBy)}
                className="bg-white"
              >
                <option value="order">الترتيب: العرض الافتراضي</option>
                <option value="cost_desc">الترتيب: الأعلى تكلفة</option>
                <option value="prep_asc">الترتيب: الأسرع تحضيرا</option>
                <option value="name">الترتيب: الأبجدية</option>
              </SelectInput>
            </div>
          </div>

          {canManage && (
            <div className="mb-4">
              <BulkSelectionBar
                selectedCount={selectedItemIds.length}
                totalVisibleCount={items.length}
                onSelectAllVisible={() => setSelectedItemIds(items.map(i => i.id))}
                onClearSelection={() => setSelectedItemIds([])}
              >
                <select
                  defaultValue=""
                  onChange={e => {
                    if (e.target.value) handleBulkMoveStation(e.target.value);
                    e.target.value = '';
                  }}
                  className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#141414]"
                >
                  <option value="">نقل لقسم...</option>
                  {stations.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  defaultValue=""
                  onChange={e => {
                    if (e.target.value) handleBulkMoveCategory(e.target.value);
                    e.target.value = '';
                  }}
                  className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#141414]"
                >
                  <option value="">نقل لتصنيف...</option>
                  {menu.categories
                    .filter(c => !c.archived_at)
                    .map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name_ar}
                      </option>
                    ))}
                </select>
                <Button
                  variant="soft"
                  className="px-3 py-1 text-xs"
                  onClick={() =>
                    void run(async () => {
                      await bulkUpdateMenuItems(selectedItemIds, { is_available: true });
                      setSelectedItemIds([]);
                    }, 'تمت إتاحة الأصناف المحددة.')
                  }
                >
                  إتاحة
                </Button>
                <Button
                  variant="soft"
                  className="px-3 py-1 text-xs"
                  onClick={() =>
                    void run(async () => {
                      await bulkUpdateMenuItems(selectedItemIds, { is_available: false });
                      setSelectedItemIds([]);
                    }, 'تم إيقاف الأصناف المحددة.')
                  }
                >
                  إيقاف (نفد)
                </Button>
                <Button variant="soft" className="px-3 py-1 text-xs" onClick={handleBulkCost}>
                  تعديل التكلفة
                </Button>
                <Button
                  variant="soft"
                  className="px-3 py-1 text-xs"
                  onClick={() =>
                    void run(async () => {
                      await bulkUpdateMenuItems(selectedItemIds, { archived: true });
                      setSelectedItemIds([]);
                    }, 'تمت أرشفة الأصناف المحددة.')
                  }
                >
                  أرشفة
                </Button>
                <Button variant="danger" className="px-3 py-1 text-xs" onClick={handleBulkDeleteItems}>
                  <Trash2 className="h-3.5 w-3.5" />
                  حذف ({selectedItemIds.length})
                </Button>
              </BulkSelectionBar>
            </div>
          )}

          {itemDraft && canManage && (
            <div className="mb-4 rounded-2xl bg-[#f3f3f3] p-4">
              <div className="grid gap-3 md:grid-cols-3">
                <Field label="الاسم (عربي)">
                  <TextInput value={itemDraft.name_ar} onChange={e => setItemDraft({ ...itemDraft, name_ar: e.target.value })} />
                </Field>
                <Field label="Name (English)">
                  <TextInput dir="ltr" value={itemDraft.name_en ?? ''} onChange={e => setItemDraft({ ...itemDraft, name_en: e.target.value })} />
                </Field>
                <Field label="القسم المسؤول">
                  <SelectInput value={itemDraft.station_id} onChange={e => setItemDraft({ ...itemDraft, station_id: e.target.value })}>
                    {stations.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label="التصنيف">
                  <SelectInput value={itemDraft.category_id} onChange={e => setItemDraft({ ...itemDraft, category_id: e.target.value })}>
                    {menu.categories
                      .filter(c => !c.archived_at)
                      .map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name_ar}
                        </option>
                      ))}
                  </SelectInput>
                </Field>
                <Field label="الأيقونة الاحتياطية والرمزية">
                  <SelectInput
                    value={itemDraft.icon_key ?? 'hot_coffee'}
                    onChange={e => setItemDraft({ ...itemDraft, icon_key: e.target.value })}
                  >
                    {HOSP_ICON_OPTIONS.map(opt => (
                      <option key={opt.key} value={opt.key}>
                        {opt.labelAr}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label="التكلفة للوحدة (للقيد الشهري)">
                  <TextInput
                    type="number"
                    min={0}
                    step="0.01"
                    dir="ltr"
                    value={itemDraft.unit_cost}
                    onChange={e => setItemDraft({ ...itemDraft, unit_cost: Number(e.target.value) })}
                  />
                </Field>
                <div className="md:col-span-2">
                  <Field label="الوصف المختصر (اختياري)">
                    <TextInput value={itemDraft.description ?? ''} onChange={e => setItemDraft({ ...itemDraft, description: e.target.value })} />
                  </Field>
                </div>
                <Field label="وقت التحضير التقديري (دقيقة)">
                  <TextInput
                    type="number"
                    min={1}
                    max={120}
                    dir="ltr"
                    value={itemDraft.prep_minutes}
                    onChange={e => setItemDraft({ ...itemDraft, prep_minutes: Number(e.target.value) })}
                  />
                </Field>
                <div className="md:col-span-3">
                  <Field label="حالة الظهور والتوفر عند الحفظ">
                    <label className="inline-flex items-center gap-2 text-sm font-normal text-[#141414]">
                      <input
                        type="checkbox"
                        checked={itemDraft.is_available}
                        onChange={e => setItemDraft({ ...itemDraft, is_available: e.target.checked })}
                      />
                      متاح للطلب فور الحفظ على تابلتات الزوار
                    </label>
                  </Field>
                </div>
                <div className="md:col-span-3">
                  <Field label="صورة الصنف أو رسم Lottie المتحرك">
                    <ImagePickerField
                      companyId={companyId}
                      value={itemDraft.image_url}
                      iconKey={itemDraft.icon_key}
                      onChange={(url, suggestedIcon) =>
                        setItemDraft({
                          ...itemDraft,
                          image_url: url,
                          icon_key: suggestedIcon ?? itemDraft.icon_key,
                        })
                      }
                    />
                  </Field>
                </div>
              </div>
              <div className="mt-4 flex gap-2">
                <Button onClick={submitItem}>{itemEditingId ? 'حفظ التعديل' : 'إضافة الصنف'}</Button>
                <Button
                  variant="soft"
                  onClick={() => {
                    setItemDraft(null);
                    setItemEditingId(null);
                  }}
                >
                  إلغاء
                </Button>
              </div>
            </div>
          )}

          {items.length === 0 ? (
            <EmptyRow>
              {availabilityFilter === 'unavailable'
                ? 'جميع الأصناف متوفرة حاليا (لا يوجد أي صنف متوقف).'
                : categoryId
                  ? 'لا توجد أصناف مطابقة في هذا العرض.'
                  : 'أضف تصنيفا أو حمّل القائمة السعودية الافتراضية.'}
            </EmptyRow>
          ) : (
            <ul className="divide-y divide-[#f0f0f0]">
              {items.map(item => {
                const itemGroupsCount = menu.groups.filter(g => g.menu_item_id === item.id).length;
                const itemIngredients = ingredientsList.filter(ing => ing.menu_item_id === item.id);
                const checked = selectedItemIds.includes(item.id);
                return (
                  <li key={item.id} className={`py-3.5 ${checked ? 'rounded-2xl bg-[#fafafa] px-2' : ''}`}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {canManage && (
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedItemIds(prev =>
                                prev.includes(item.id) ? prev.filter(x => x !== item.id) : [...prev, item.id]
                              )
                            }
                            aria-label={`تحديد الصنف ${item.name_ar}`}
                          />
                        )}
                        <div className="w-20 shrink-0 overflow-hidden rounded-2xl border border-[#efefef]">
                          <MenuItemMedia imageUrl={item.image_url} iconKey={item.icon_key} />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                            <span>{item.name_ar}</span>
                            {item.name_en && <span className="text-sm font-normal text-[#707070]">/ {item.name_en}</span>}
                            {item.archived_at ? (
                              <Pill tone="bad">مؤرشف</Pill>
                            ) : !item.is_available ? (
                              <Pill tone="warn">غير متوفر (نافد)</Pill>
                            ) : (
                              <Pill tone="ok">متوفر</Pill>
                            )}
                            {itemGroupsCount > 0 && <Pill>{itemGroupsCount} تخصيص</Pill>}
                            {itemIngredients.length > 0 && <Pill>{itemIngredients.length} مقادير خام</Pill>}
                          </div>
                          {item.description && <div className="text-xs text-[#707070]">{item.description}</div>}
                          <div className="mt-0.5 text-xs text-[#707070]">
                            {categoryId === 'ALL' ? `${categoryName(item.category_id)} - ` : ''}
                            {stationName(item.station_id)} - التكلفة {item.unit_cost.toFixed(2)} ⃁ - تحضير {item.prep_minutes ?? 5} د
                          </div>
                          {item.created_at && (
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#707070]">
                              <span>أضيف:</span>
                              <DetailedTimestamp value={item.created_at} compact />
                              {item.archived_at && (
                                <>
                                  <span className="font-semibold text-[#b42318]">| أرشف:</span>
                                  <DetailedTimestamp value={item.archived_at} compact />
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {canManage && (
                        <div className="flex flex-wrap gap-1.5">
                          {!item.archived_at && (
                            <>
                              <Button
                                variant={item.is_available ? 'soft' : 'primary'}
                                className="px-3 py-1.5 text-xs"
                                onClick={() =>
                                  void run(
                                    () => setMenuItemAvailability(item.id, !item.is_available),
                                    item.is_available ? `تم إيقاف "${item.name_ar}" مؤقتا.` : `تمت إعادة إتاحة "${item.name_ar}".`
                                  )
                                }
                              >
                                {item.is_available ? 'إيقاف (نفد)' : 'إعادة إتاحة'}
                              </Button>
                              <Button variant="soft" className="px-3 py-1.5 text-xs" onClick={() => editItem(item)}>
                                تعديل
                              </Button>
                              <Button
                                variant={expanded === item.id ? 'primary' : 'outline'}
                                className="px-3 py-1.5 text-xs"
                                onClick={() => {
                                  setExpanded(expanded === item.id ? null : item.id);
                                  if (expanded !== item.id) setRecipeExpandedId(null);
                                }}
                              >
                                التخصيصات ({itemGroupsCount})
                              </Button>
                              <Button
                                variant={recipeExpandedId === item.id ? 'primary' : 'outline'}
                                className="px-3 py-1.5 text-xs"
                                onClick={() => {
                                  setRecipeExpandedId(recipeExpandedId === item.id ? null : item.id);
                                  if (recipeExpandedId !== item.id) setExpanded(null);
                                }}
                              >
                                المقادير ({itemIngredients.length})
                              </Button>
                            </>
                          )}
                          <Button
                            variant="outline"
                            className="px-3 py-1.5 text-xs"
                            onClick={() =>
                              void run(
                                () => setArchived('hosp_menu_items', item.id, !item.archived_at),
                                item.archived_at ? 'تمت الاستعادة.' : 'تمت الأرشفة.'
                              )
                            }
                          >
                            {item.archived_at ? 'استعادة' : 'أرشفة'}
                          </Button>
                          <Button
                            variant="danger"
                            className="px-3 py-1.5 text-xs"
                            onClick={() => void handleSmartDeleteItem(item)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            حذف
                          </Button>
                        </div>
                      )}
                    </div>
                    {expanded === item.id && <ModifierEditor companyId={companyId} item={item} menu={menu} run={run} />}
                    {recipeExpandedId === item.id && (
                      <RecipeEditor companyId={companyId} item={item} ingredients={itemIngredients} run={run} />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      {cloneModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="flex w-full max-w-lg flex-col gap-3 rounded-[24px] bg-white p-6">
            <h3 className="text-base font-semibold">نسخ المنيو والمقادير والعروض من شركة شقيقة</h3>
            <p className="text-xs text-[#707070]">
              يوفر إعادة إدخال الأصناف والصور والتخصيصات والمقادير في الشركة الحالية ({COMPANY_NAMES_AR[companyId] ?? getHospCompanyShortLabel(companyId) ?? companyId}) مع دمج الأصناف الجديدة دون حذف أصنافك الحالية.
            </p>
            <Field label="الشركة المصدر للنسخ منها">
              <SelectInput
                value={cloneModal.sourceCompanyId}
                onChange={e => setCloneModal({ ...cloneModal, sourceCompanyId: e.target.value })}
              >
                {cloneSourceOptions.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <div className="flex flex-col gap-2 rounded-2xl bg-[#f3f3f3] p-3.5 text-xs font-semibold">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cloneModal.includeMenu}
                  onChange={e => setCloneModal({ ...cloneModal, includeMenu: e.target.checked })}
                />
                نسخ التصنيفات والأصناف والصور وخيارات التخصيص
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cloneModal.includeIngredients}
                  onChange={e => setCloneModal({ ...cloneModal, includeIngredients: e.target.checked })}
                />
                نسخ مقادير المواد الخام (لتقارير استهلاك البن والحليب والتمر)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cloneModal.includePromos}
                  onChange={e => setCloneModal({ ...cloneModal, includePromos: e.target.checked })}
                />
                نسخ البطاقات الترويجية وربطها بأصناف الشركة الحالية
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cloneModal.overwritePrices}
                  onChange={e => setCloneModal({ ...cloneModal, overwritePrices: e.target.checked })}
                />
                تحديث التكلفة والصور للأصناف المتطابقة بالاسم
              </label>
            </div>
            <div className="mt-2 flex justify-end gap-2">
              <Button variant="soft" onClick={() => setCloneModal(null)}>
                إلغاء
              </Button>
              <Button onClick={() => void handleCloneCatalog()}>بدء النسخ الآن</Button>
            </div>
          </div>
        </div>
      )}

      {reassignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="flex w-full max-w-lg flex-col gap-3 rounded-[24px] bg-white p-6">
            <h3 className="text-base font-semibold">
              نقل السجلات المرتبطة وحذف "{reassignModal.sourceName}"
            </h3>
            <p className="text-xs text-[#707070]">
              {reassignModal.entity === 'category'
                ? 'يحتوي هذا التصنيف على أصناف مرتبطة به. اختر تصنيفا بديلا لنقل الأصناف إليه تلقائيا ثم حذف التصنيف.'
                : 'هذا الصنف مرتبط بطلبات ضيافة سابقة. لحذفه نهائيا اختر صنفا بديلا لنقل سجل الطلبات التاريخية إليه، أو أرشف الصنف لإخفائه من المنيو.'}
            </p>
            <Field label={reassignModal.entity === 'category' ? 'التصنيف البديل' : 'الصنف البديل'}>
              <SelectInput
                value={reassignModal.targetId}
                onChange={e => setReassignModal({ ...reassignModal, targetId: e.target.value })}
              >
                {reassignModal.entity === 'category'
                  ? menu.categories
                      .filter(c => c.id !== reassignModal.sourceId && !c.archived_at)
                      .map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name_ar}
                        </option>
                      ))
                  : menu.items
                      .filter(it => it.id !== reassignModal.sourceId && !it.archived_at)
                      .map(it => (
                        <option key={it.id} value={it.id}>
                          {it.name_ar}
                        </option>
                      ))}
              </SelectInput>
            </Field>
            <div className="mt-2 flex flex-wrap justify-end gap-2">
              <Button variant="soft" onClick={() => setReassignModal(null)}>
                إلغاء
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  const table = reassignModal.entity === 'category' ? 'hosp_categories' : 'hosp_menu_items';
                  const id = reassignModal.sourceId;
                  setReassignModal(null);
                  void run(() => setArchived(table, id, true), 'تمت الأرشفة بنجاح.');
                }}
              >
                أرشفة بدلا من الحذف
              </Button>
              {reassignModal.targetId && (
                <Button variant="danger" onClick={() => void confirmReassignModal()}>
                  نقل السجلات والحذف النهائي
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const RAW_MATERIAL_PRESETS: Array<{ name_ar: string; unit: string; qty: number }> = [
  { name_ar: 'بن إسبريسو مختص (جم)', unit: 'جم', qty: 18 },
  { name_ar: 'بن قهوة سعودية شقراء (جم)', unit: 'جم', qty: 12 },
  { name_ar: 'هيل مطحون فاخر (جم)', unit: 'جم', qty: 3 },
  { name_ar: 'حليب طازج كامل الدسم (مل)', unit: 'مل', qty: 200 },
  { name_ar: 'حليب شوفان نباتي (مل)', unit: 'مل', qty: 200 },
  { name_ar: 'تمر ضيافة ملكي فاخر (جم)', unit: 'جم', qty: 65 },
  { name_ar: 'شاي وأعشاب طبيعية (جم)', unit: 'جم', qty: 4 },
  { name_ar: 'مياه نقية مفلترة (مل)', unit: 'مل', qty: 200 },
  { name_ar: 'أكواب وأغطية ضيافة (قطعة)', unit: 'قطعة', qty: 1 },
];

function RecipeEditor({
  companyId,
  item,
  ingredients,
  run,
}: {
  companyId: string;
  item: HospMenuItem;
  ingredients: HospItemIngredient[];
  run: (fn: () => Promise<void>, success?: string) => Promise<void>;
}) {
  const [nameAr, setNameAr] = useState('');
  const [unit, setUnit] = useState('جم');
  const [qty, setQty] = useState<number>(18);

  const addIngredient = (materialName: string, u: string, q: number) => {
    if (!materialName.trim() || q <= 0) return;
    void run(async () => {
      await saveItemIngredient(companyId, {
        menu_item_id: item.id,
        material_name_ar: materialName.trim(),
        unit: u.trim() || 'جم',
        qty_per_unit: q,
      });
      setNameAr('');
    }, 'تمت إضافة المكون الخام لمقادير الصنف.');
  };

  return (
    <div className="mt-3 rounded-2xl bg-[#f3f3f3] p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#141414]">
          مقادير المواد الخام للصنف "{item.name_ar}" (تحتسب تلقائيا في تقرير استهلاك المواد الخام):
        </span>
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {RAW_MATERIAL_PRESETS.map(p => (
          <button
            key={p.name_ar}
            type="button"
            onClick={() => addIngredient(p.name_ar, p.unit, p.qty)}
            className="rounded-full border border-[#e0e0e0] bg-white px-3 py-1 text-xs font-semibold text-[#141414] hover:bg-[#141414] hover:text-white"
          >
            + {p.name_ar} ({p.qty})
          </button>
        ))}
      </div>

      {ingredients.length === 0 ? (
        <p className="mb-3 text-xs text-[#707070]">
          لم تضف مقادير لهذا الصنف بعد. اضغط على أحد المكونات السريعة أعلاه أو أضف مكونا مخصصا أدناه.
        </p>
      ) : (
        <div className="mb-3 flex flex-wrap gap-2">
          {ingredients.map(ing => (
            <span
              key={ing.id}
              className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141414]"
            >
              <span>
                {ing.material_name_ar}: {ing.qty_per_unit} {ing.unit}
              </span>
              <button
                type="button"
                onClick={() => void run(() => deleteItemIngredient(ing.id), 'تم حذف المكون الخام.')}
                className="text-[#b42318]"
                title="حذف المكون"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="grid gap-2 md:grid-cols-[1fr_140px_140px_auto]">
        <TextInput
          value={nameAr}
          onChange={e => setNameAr(e.target.value)}
          placeholder="اسم المادة الخام (مثال: سيروب كراميل)"
          className="bg-white"
        />
        <TextInput
          type="number"
          min={0.01}
          step="0.5"
          dir="ltr"
          value={qty}
          onChange={e => setQty(Number(e.target.value))}
          placeholder="الكمية للوحدة"
          className="bg-white"
        />
        <SelectInput value={unit} onChange={e => setUnit(e.target.value)} className="bg-white">
          <option value="جم">جرام (جم)</option>
          <option value="مل">مليلتر (مل)</option>
          <option value="قطعة">قطعة</option>
          <option value="عبوة">عبوة</option>
        </SelectInput>
        <Button onClick={() => addIngredient(nameAr, unit, qty)}>إضافة المكون</Button>
      </div>
    </div>
  );
}

interface ModDraftState {
  id?: string;
  name_ar: string;
  name_en: string;
  icon_key: string;
  extra_cost: number;
  is_default: boolean;
}

const EMPTY_MOD_DRAFT: ModDraftState = {
  name_ar: '',
  name_en: '',
  icon_key: '',
  extra_cost: 0,
  is_default: false,
};

function ModifierEditor({
  companyId,
  item,
  menu,
  run,
}: {
  companyId: string;
  item: HospMenuItem;
  menu: HospMenuData;
  run: (fn: () => Promise<void>, success?: string) => Promise<void>;
}) {
  const groups = menu.groups.filter(g => g.menu_item_id === item.id);
  const [groupDraft, setGroupDraft] = useState({ id: '', name_ar: '', name_en: '', min_select: 1, max_select: 1 });
  const [modDrafts, setModDrafts] = useState<Record<string, ModDraftState>>({});
  const [showArchivedMods, setShowArchivedMods] = useState(false);

  const applyTemplate = (tpl: ModifierTemplate) => {
    if (groups.some(g => g.name_ar === tpl.group.name_ar)) {
      void run(async () => {
        throw new Error(`مجموعة "${tpl.group.name_ar}" مضافة بالفعل لهذا الصنف.`);
      });
      return;
    }
    void run(async () => {
      const createdGroup = await saveModifierGroup(companyId, {
        menu_item_id: item.id,
        name_ar: tpl.group.name_ar,
        name_en: tpl.group.name_en,
        min_select: tpl.group.min_select,
        max_select: tpl.group.max_select,
        sort_order: groups.length,
      });
      for (let idx = 0; idx < tpl.options.length; idx++) {
        const opt = tpl.options[idx];
        await saveModifier(companyId, {
          group_id: createdGroup.id,
          name_ar: opt.name_ar,
          name_en: opt.name_en,
          icon_key: opt.icon_key,
          extra_cost: opt.extra_cost,
          is_default: opt.is_default,
          is_available: true,
          sort_order: idx,
        });
      }
    }, `تمت إضافة قالب "${tpl.group.name_ar}" وجميع خياراته للصنف.`);
  };

  const submitGroup = () => {
    if (!groupDraft.name_ar.trim()) return;
    const safeMax = Math.max(1, groupDraft.max_select, groupDraft.min_select);
    void run(
      async () => {
        const existingSort = groups.find(g => g.id === groupDraft.id)?.sort_order ?? groups.length;
        await saveModifierGroup(
          companyId,
          {
            menu_item_id: item.id,
            name_ar: groupDraft.name_ar,
            name_en: groupDraft.name_en || null,
            min_select: Math.max(0, groupDraft.min_select),
            max_select: safeMax,
            sort_order: existingSort,
          },
          groupDraft.id || undefined
        );
        setGroupDraft({ id: '', name_ar: '', name_en: '', min_select: 1, max_select: 1 });
      },
      groupDraft.id ? 'تم تحديث مجموعة التخصيص.' : 'تمت إضافة مجموعة التخصيص.'
    );
  };

  const toggleGroupRequired = (g: HospModifierGroup) => {
    const nextMin = g.min_select >= 1 ? 0 : 1;
    const nextMax = Math.max(g.max_select, nextMin, 1);
    void run(
      () =>
        saveModifierGroup(
          companyId,
          {
            menu_item_id: item.id,
            name_ar: g.name_ar,
            name_en: g.name_en,
            min_select: nextMin,
            max_select: nextMax,
            sort_order: g.sort_order,
          },
          g.id
        ).then(() => {}),
      nextMin >= 1 ? `أصبحت مجموعة "${g.name_ar}" إلزامية.` : `أصبحت مجموعة "${g.name_ar}" اختيارية.`
    );
  };

  const submitModifier = (group: HospModifierGroup) => {
    const draft = modDrafts[group.id] ?? EMPTY_MOD_DRAFT;
    const name = draft.name_ar.trim();
    if (!name) return;
    const groupMods = menu.modifiers.filter(m => m.group_id === group.id);
    const existing = draft.id ? groupMods.find(m => m.id === draft.id) : undefined;
    const isDefault = draft.id ? draft.is_default : draft.is_default || groupMods.filter(m => !m.archived_at).length === 0;

    void run(
      async () => {
        if (isDefault && group.max_select === 1) {
          for (const other of groupMods.filter(m => m.is_default && m.id !== draft.id)) {
            await setModifierDefault(group.id, other.id, false, 1);
          }
        }
        await saveModifier(
          companyId,
          {
            group_id: group.id,
            name_ar: name,
            name_en: draft.name_en.trim() || null,
            icon_key: draft.icon_key || null,
            extra_cost: Number(draft.extra_cost) || 0,
            is_default: isDefault,
            is_available: existing ? existing.is_available !== false : true,
            sort_order: existing?.sort_order ?? groupMods.length,
          },
          draft.id
        );
        setModDrafts(d => ({ ...d, [group.id]: EMPTY_MOD_DRAFT }));
      },
      draft.id ? 'تم حفظ تعديل الخيار.' : 'تمت إضافة خيار التخصيص.'
    );
  };

  const startEditModifier = (group: HospModifierGroup, m: HospModifier) => {
    setModDrafts(d => ({
      ...d,
      [group.id]: {
        id: m.id,
        name_ar: m.name_ar,
        name_en: m.name_en ?? '',
        icon_key: m.icon_key ?? '',
        extra_cost: m.extra_cost,
        is_default: m.is_default,
      },
    }));
  };

  const archivedModsCount = menu.modifiers.filter(
    m => m.archived_at && groups.some(g => g.id === m.group_id)
  ).length;

  return (
    <div className="mt-3 rounded-2xl bg-[#f3f3f3] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-[#141414]">قوالب التخصيص الجاهزة (إضافة بضغطة واحدة):</div>
        {archivedModsCount > 0 && (
          <label className="flex items-center gap-1.5 text-xs text-[#707070]">
            <input type="checkbox" checked={showArchivedMods} onChange={e => setShowArchivedMods(e.target.checked)} />
            عرض الخيارات المؤرشفة ({archivedModsCount})
          </label>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5">
        {MODIFIER_TEMPLATES.map(tpl => (
          <Button key={tpl.key} variant="outline" className="bg-white py-1 text-xs" onClick={() => applyTemplate(tpl)}>
            <WandSparkles className="h-3.5 w-3.5" />
            {tpl.labelAr}
          </Button>
        ))}
      </div>

      {groups.length === 0 && (
        <p className="mb-3 text-sm text-[#707070]">
          لا توجد تخصيصات مفعلة لهذا الصنف حاليا. اختر أحد القوالب أعلاه أو أنشئ مجموعة تخصيص مخصصة أدناه.
        </p>
      )}

      {groups.map(g => {
        const mods = menu.modifiers.filter(m => m.group_id === g.id && (showArchivedMods || !m.archived_at));
        const curDraft = modDrafts[g.id] ?? EMPTY_MOD_DRAFT;
        return (
          <div key={g.id} className="mb-3 rounded-2xl bg-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                <span>{g.name_ar}</span>
                {g.name_en && <span className="text-xs font-normal text-[#707070]">/ {g.name_en}</span>}
                <Pill tone={g.min_select >= 1 ? 'ok' : 'neutral'}>
                  {g.min_select >= 1 ? `إلزامي (${g.min_select}-${g.max_select})` : `اختياري (حتى ${g.max_select})`}
                </Pill>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button variant="soft" className="py-1 text-xs" onClick={() => toggleGroupRequired(g)}>
                  {g.min_select >= 1 ? 'تحويل لاختياري' : 'تحويل لإلزامي'}
                </Button>
                <Button
                  variant="soft"
                  className="py-1 text-xs"
                  onClick={() =>
                    setGroupDraft({
                      id: g.id,
                      name_ar: g.name_ar,
                      name_en: g.name_en ?? '',
                      min_select: g.min_select,
                      max_select: g.max_select,
                    })
                  }
                >
                  <Pencil className="h-3 w-3" />
                  تعديل المجموعة
                </Button>
                <Button
                  variant="danger"
                  className="py-1 text-xs"
                  onClick={() => {
                    if (window.confirm(`حذف مجموعة "${g.name_ar}" وجميع خياراتها؟`)) {
                      void run(() => deleteMenuRow('hosp_modifier_groups', g.id), 'تم حذف المجموعة.');
                    }
                  }}
                >
                  حذف المجموعة
                </Button>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-2">
              {mods.map(m => {
                const isAvail = m.is_available !== false && !m.archived_at;
                return (
                  <div
                    key={m.id}
                    className={`inline-flex flex-wrap items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      m.archived_at
                        ? 'bg-[#fdecea]/60 text-[#707070]'
                        : !isAvail
                          ? 'bg-[#fff4e5] text-[#8a4b00]'
                          : m.is_default
                            ? 'border border-[#141414] bg-[#f3f3f3] text-[#141414]'
                            : 'bg-[#f3f3f3] text-[#141414]'
                    }`}
                  >
                    {m.icon_key && <SquircleIcon icon={m.icon_key} size="sm" />}
                    <span className={!isAvail ? 'line-through' : ''}>{m.name_ar}</span>
                    {m.name_en && <span className="font-normal text-[#707070]">({m.name_en})</span>}
                    {m.extra_cost > 0 && <span className="text-[#707070]">+{m.extra_cost.toFixed(2)} ⃁</span>}
                    {m.is_default && <span className="rounded-full bg-[#141414] px-2 py-0.5 text-[10px] text-white">افتراضي</span>}

                    {m.archived_at ? (
                      <button
                        type="button"
                        onClick={() => void run(() => setArchived('hosp_modifiers', m.id, false), `تمت استعادة "${m.name_ar}".`)}
                        className="ms-1 rounded-full bg-white px-2 py-0.5 text-[11px] text-[#141414]"
                      >
                        استعادة
                      </button>
                    ) : (
                      <span className="ms-1 inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            void run(
                              () => setModifierAvailability(m.id, !isAvail),
                              isAvail ? `تم إيقاف "${m.name_ar}" مؤقتا.` : `تمت إتاحة "${m.name_ar}".`
                            )
                          }
                          className={`rounded-full bg-white px-2 py-0.5 text-[11px] ${
                            isAvail ? 'text-[#8a4b00]' : 'text-[#146c43]'
                          }`}
                        >
                          {isAvail ? 'نفد' : 'إتاحة'}
                        </button>
                        {!m.is_default && (
                          <button
                            type="button"
                            onClick={() =>
                              void run(
                                () => setModifierDefault(g.id, m.id, true, g.max_select),
                                `تم تعيين "${m.name_ar}" كخيار افتراضي.`
                              )
                            }
                            className="rounded-full bg-white px-2 py-0.5 text-[11px] text-[#141414]"
                          >
                            افتراضي
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startEditModifier(g, m)}
                          aria-label={`تعديل ${m.name_ar}`}
                          className="rounded-full bg-white px-2 py-0.5 text-[11px] text-[#141414]"
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          aria-label={`أرشفة ${m.name_ar}`}
                          className="rounded-full bg-white px-2 py-0.5 text-[11px] text-[#b42318]"
                          onClick={() => void run(() => setArchived('hosp_modifiers', m.id, true), `تمت أرشفة "${m.name_ar}".`)}
                        >
                          أرشفة
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-3 grid gap-2 md:grid-cols-6">
              <TextInput
                placeholder="اسم الخيار (عربي)"
                value={curDraft.name_ar}
                onChange={e => setModDrafts(d => ({ ...d, [g.id]: { ...curDraft, name_ar: e.target.value } }))}
              />
              <TextInput
                dir="ltr"
                placeholder="Option (English)"
                value={curDraft.name_en}
                onChange={e => setModDrafts(d => ({ ...d, [g.id]: { ...curDraft, name_en: e.target.value } }))}
              />
              <SelectInput
                value={curDraft.icon_key}
                onChange={e => setModDrafts(d => ({ ...d, [g.id]: { ...curDraft, icon_key: e.target.value } }))}
              >
                <option value="">بدون أيقونة</option>
                {HOSP_ICON_OPTIONS.map(opt => (
                  <option key={opt.key} value={opt.key}>
                    {opt.labelAr}
                  </option>
                ))}
              </SelectInput>
              <TextInput
                type="number"
                min={0}
                step="0.25"
                dir="ltr"
                placeholder="تكلفة إضافية"
                value={curDraft.extra_cost}
                onChange={e => setModDrafts(d => ({ ...d, [g.id]: { ...curDraft, extra_cost: Number(e.target.value) } }))}
              />
              <label className="flex items-center gap-1.5 px-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={curDraft.is_default}
                  onChange={e => setModDrafts(d => ({ ...d, [g.id]: { ...curDraft, is_default: e.target.checked } }))}
                />
                خيار افتراضي
              </label>
              <div className="flex gap-1.5">
                <Button variant="soft" className="flex-1 justify-center" onClick={() => submitModifier(g)}>
                  {curDraft.id ? 'حفظ الخيار' : 'إضافة الخيار'}
                </Button>
                {curDraft.id && (
                  <Button variant="outline" onClick={() => setModDrafts(d => ({ ...d, [g.id]: EMPTY_MOD_DRAFT }))}>
                    إلغاء
                  </Button>
                )}
              </div>
            </div>
          </div>
        );
      })}

      <div className="rounded-2xl border border-[#e5e5e5] bg-white/70 p-3">
        <div className="mb-2 text-xs font-semibold text-[#141414]">
          {groupDraft.id ? 'تعديل مجموعة التخصيص المحددة' : 'إنشاء مجموعة تخصيص جديدة'}
        </div>
        <div className="grid gap-2 md:grid-cols-5">
          <TextInput
            placeholder="اسم المجموعة، مثال: الحجم"
            value={groupDraft.name_ar}
            onChange={e => setGroupDraft({ ...groupDraft, name_ar: e.target.value })}
          />
          <TextInput
            placeholder="Group name (English)"
            dir="ltr"
            value={groupDraft.name_en}
            onChange={e => setGroupDraft({ ...groupDraft, name_en: e.target.value })}
          />
          <Field label="أقل اختيار (0 = اختياري)">
            <TextInput
              type="number"
              min={0}
              value={groupDraft.min_select}
              onChange={e => setGroupDraft({ ...groupDraft, min_select: Number(e.target.value) })}
            />
          </Field>
          <Field label="أكثر اختيار (1 = فردي)">
            <TextInput
              type="number"
              min={1}
              value={groupDraft.max_select}
              onChange={e => setGroupDraft({ ...groupDraft, max_select: Number(e.target.value) })}
            />
          </Field>
          <div className="flex items-end gap-1.5">
            <Button onClick={submitGroup}>{groupDraft.id ? 'حفظ المجموعة' : 'إضافة مجموعة'}</Button>
            {groupDraft.id && (
              <Button
                variant="soft"
                onClick={() => setGroupDraft({ id: '', name_ar: '', name_en: '', min_select: 1, max_select: 1 })}
              >
                إلغاء
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

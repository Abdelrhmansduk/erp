/**
 * Unified Hospitality Iconography & Visual Asset Registry (`Iconsax Bulk` + `Lucide React`).
 *
 * Follows:
 *  - `iconsax-library` skill: single cohesive `Bulk` (two-opacity 24x24 vector) style for
 *    categories, drinks, foods, and modifiers.
 *  - `ui-ux-design-system` skill (Mobbin): monochrome `#141414` ink on `#f3f3f3` / `#ffffff`
 *    inside `30%` squircle tiles (`.app-icon-squircle`), zero emojis.
 */
import type { ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  Armchair,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Ban,
  BellRing,
  Building2,
  CalendarClock,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ChefHat,
  Clock,
  CloudUpload,
  Coffee,
  Copy,
  CopyPlus,
  Croissant,
  CupSoda,
  Droplets,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Flame,
  Footprints,
  GlassWater,
  GripVertical,
  ImagePlus,
  Images,
  Languages,
  Layers,
  Leaf,
  Link2,
  Lock,
  LockOpen,
  MapPin,
  Maximize2,
  Megaphone,
  MessageSquareText,
  Milk,
  Minimize2,
  Minus,
  PackageCheck,
  PackageX,
  PauseCircle,
  Pencil,
  Play,
  Plus,
  PlusCircle,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Sandwich,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sprout,
  Star,
  SwitchCamera,
  Tablet,
  Timer,
  Trash2,
  Truck,
  Undo2,
  UserRound,
  Users,
  Utensils,
  Volume2,
  VolumeX,
  WandSparkles,
  Wifi,
  WifiOff,
  X,
  XCircle,
  Zap,
} from 'lucide-react';

export {
  Activity,
  AlertTriangle,
  Armchair,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Ban,
  BellRing,
  Building2,
  CalendarClock,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ChefHat,
  Clock,
  CloudUpload,
  Coffee,
  Copy,
  CopyPlus,
  Croissant,
  CupSoda,
  Droplets,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Flame,
  Footprints,
  GlassWater,
  GripVertical,
  ImagePlus,
  Images,
  Languages,
  Layers,
  Leaf,
  Link2,
  Lock,
  LockOpen,
  MapPin,
  Maximize2,
  Megaphone,
  MessageSquareText,
  Milk,
  Minimize2,
  Minus,
  PackageCheck,
  PackageX,
  PauseCircle,
  Pencil,
  Play,
  Plus,
  PlusCircle,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Sandwich,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sprout,
  Star,
  SwitchCamera,
  Tablet,
  Timer,
  Trash2,
  Truck,
  Undo2,
  UserRound,
  Users,
  Utensils,
  Volume2,
  VolumeX,
  WandSparkles,
  Wifi,
  WifiOff,
  X,
  XCircle,
  Zap,
};

export type HospIconKey =
  | 'saudi_coffee'
  | 'hot_coffee'
  | 'iced_drink'
  | 'tea_herbs'
  | 'water_juice'
  | 'sweets_dates'
  | 'light_bites'
  | 'favorites'
  | 'most_ordered'
  | 'temp_hot'
  | 'temp_iced'
  | 'size_s'
  | 'size_m'
  | 'size_l'
  | 'milk_dairy'
  | 'milk_plant'
  | 'sugar_none'
  | 'sugar_level'
  | 'extra_shot'
  | 'guest_seat';

export const HOSP_ICON_OPTIONS: Array<{ key: HospIconKey; labelAr: string; labelEn: string }> = [
  { key: 'saudi_coffee', labelAr: 'قهوة سعودية (دلة)', labelEn: 'Saudi Coffee (Dallah)' },
  { key: 'hot_coffee', labelAr: 'قهوة ساخنة وإسبريسو', labelEn: 'Hot Coffee & Espresso' },
  { key: 'iced_drink', labelAr: 'مشروبات باردة ومثلجة', labelEn: 'Iced Drinks' },
  { key: 'tea_herbs', labelAr: 'شاي وأعشاب', labelEn: 'Tea & Infusions' },
  { key: 'water_juice', labelAr: 'ماء وعصائر طازجة', labelEn: 'Water & Juices' },
  { key: 'sweets_dates', labelAr: 'تمر وحلويات ومخبوزات', labelEn: 'Dates & Pastries' },
  { key: 'light_bites', labelAr: 'ساندوتشات وسناكات', labelEn: 'Light Bites & Snacks' },
  { key: 'temp_hot', labelAr: 'ساخن', labelEn: 'Hot' },
  { key: 'temp_iced', labelAr: 'بارد / مثلج', labelEn: 'Iced' },
  { key: 'size_s', labelAr: 'حجم صغير', labelEn: 'Small' },
  { key: 'size_m', labelAr: 'حجم وسط', labelEn: 'Medium' },
  { key: 'size_l', labelAr: 'حجم كبير', labelEn: 'Large' },
  { key: 'milk_dairy', labelAr: 'حليب طازج', labelEn: 'Dairy Milk' },
  { key: 'milk_plant', labelAr: 'حليب نباتي (شوفان/لوز)', labelEn: 'Plant Milk' },
  { key: 'sugar_none', labelAr: 'بدون سكر', labelEn: 'No Sugar' },
  { key: 'sugar_level', labelAr: 'درجة السكر', labelEn: 'Sugar Level' },
  { key: 'extra_shot', labelAr: 'شوت إضافي', labelEn: 'Extra Shot' },
];

/**
 * Custom Iconsax-Bulk style 24x24 SVG glyphs (two-tone opacity layers, crisp 24x24 grid).
 */
export function HospGlyph({ icon, className = 'h-6 w-6' }: { icon?: string | null; className?: string }) {
  switch (icon) {
    case 'saudi_coffee':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M9.5 7.5h5l.9 3.6c.8 3.2.9 6.6-.3 8.8-.5.9-1.5 1.6-3.1 1.6s-2.6-.7-3.1-1.6c-1.2-2.2-1.1-5.6-.3-8.8L9.5 7.5Z"
            fill="currentColor"
            fillOpacity="0.24"
          />
          <path
            d="M12 2.5l-1.5 3h3l-1.5-3Zm-2.8 3h5.6l.5 2H9.2l.5-2Zm-.7 4.2c-1.9-.3-3.2-1.6-4-3.1-.3 1.9.7 4.2 3.3 5.1l.7-2Zm6.8.2c2.1.2 2.5 3.6.3 4.6"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'hot_coffee':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 9.5h11v4.8a5.5 5.5 0 0 1-11 0V9.5Z" fill="currentColor" fillOpacity="0.24" />
          <path
            d="M5 9.5h11v4.8a5.5 5.5 0 0 1-11 0V9.5Zm11 1.5h1.8a2.5 2.5 0 0 1 0 5H16M8 4.5v2m3-2.5v2.5m3-2v2M4.5 21h12"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'iced_drink':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M7.2 8.5h9.6l-1.1 11a2 2 0 0 1-2 1.8h-3.4a2 2 0 0 1-2-1.8l-1.1-11Z" fill="currentColor" fillOpacity="0.22" />
          <path
            d="M6 8.5h12M7.2 8.5l1.1 11a2 2 0 0 0 2 1.8h3.4a2 2 0 0 0 2-1.8l1.1-11M14.5 3l-2.2 12.5M9.5 12.5h2v2h-2v-2Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'tea_herbs':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M6 10h10v4.5a5 5 0 0 1-10 0V10Z" fill="currentColor" fillOpacity="0.22" />
          <path
            d="M6 10h10v4.5a5 5 0 0 1-10 0V10Zm10 1.5h1.6a2.2 2.2 0 0 1 0 4.4H16M11 4c2.5 0 4 1.5 4 4-2.5 0-4-1.5-4-4ZM5 21h12"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'water_juice':
      return <GlassWater className={className} strokeWidth={1.85} />;
    case 'sweets_dates':
      return <Croissant className={className} strokeWidth={1.85} />;
    case 'light_bites':
      return <Sandwich className={className} strokeWidth={1.85} />;
    case 'favorites':
      return <Star className={className} strokeWidth={1.85} />;
    case 'most_ordered':
      return <Flame className={className} strokeWidth={1.85} />;
    case 'temp_hot':
      return <Flame className={className} strokeWidth={1.85} />;
    case 'temp_iced':
      return <Snowflake className={className} strokeWidth={1.85} />;
    case 'size_s':
      return <Coffee className="h-4 w-4" strokeWidth={1.9} />;
    case 'size_m':
      return <Coffee className="h-5 w-5" strokeWidth={1.9} />;
    case 'size_l':
      return <Coffee className="h-6 w-6" strokeWidth={1.9} />;
    case 'milk_dairy':
      return <Milk className={className} strokeWidth={1.85} />;
    case 'milk_plant':
      return <Sprout className={className} strokeWidth={1.85} />;
    case 'sugar_none':
      return <Ban className={className} strokeWidth={1.85} />;
    case 'sugar_level':
      return <Droplets className={className} strokeWidth={1.85} />;
    case 'extra_shot':
      return <Zap className={className} strokeWidth={1.85} />;
    case 'guest_seat':
      return <Armchair className={className} strokeWidth={1.85} />;
    default:
      return <Coffee className={className} strokeWidth={1.85} />;
  }
}

/** Mobbin 30% squircle container for category & item icons. */
export function SquircleIcon({
  icon,
  active = false,
  size = 'md',
  children,
}: {
  icon?: string | null;
  active?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children?: ReactNode;
}) {
  const dims = {
    sm: 'h-8 w-8',
    md: 'h-10 w-10',
    lg: 'h-14 w-14',
    xl: 'h-20 w-20',
  }[size];
  const glyphSize = {
    sm: 'h-4 w-4',
    md: 'h-5 w-5',
    lg: 'h-7 w-7',
    xl: 'h-10 w-10',
  }[size];
  return (
    <span
      style={{ borderRadius: '30%' }}
      className={`inline-flex shrink-0 items-center justify-center transition-colors ${dims} ${
        active ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414]'
      }`}
    >
      {children ?? <HospGlyph icon={icon} className={glyphSize} />}
    </span>
  );
}

/** Official company logos & bilingual titles for tablet welcome screens. */
export const HOSP_COMPANY_BRANDING: Record<
  string,
  { nameAr: string; nameEn: string; shortAr: string; logoUrl: string }
> = {
  HOLDING: {
    nameAr: 'مجموعة خالد السليم القابضة',
    nameEn: 'Khalid Al-Sulaim Holding Group',
    shortAr: 'القابضة',
    logoUrl: '/hospitality/logos/group-logo.png',
  },
  SAF: {
    nameAr: 'شركة السفير الماسي للاستقدام',
    nameEn: 'Al-Safir Al-Masi Recruitment',
    shortAr: 'السفير الماسي',
    logoUrl: '/hospitality/logos/saf.png',
  },
  YAQ: {
    nameAr: 'شركة ياقوت نجد للاستقدام والتأجير',
    nameEn: 'Yaqoot Najd Recruitment',
    shortAr: 'ياقوت نجد',
    logoUrl: '/hospitality/logos/yaq.png',
  },
  TOP: {
    nameAr: 'شركة توباز للاستقدام',
    nameEn: 'Topaz Recruitment',
    shortAr: 'توباز',
    logoUrl: '/hospitality/logos/top.png',
  },
  KAS: {
    nameAr: 'شركة خالد السليم التجارية (كاس)',
    nameEn: 'KAS Trading Company',
    shortAr: 'كاس التجارية',
    logoUrl: '/hospitality/logos/khalid-alsulaim-trading-group.png',
  },
  DAR: {
    nameAr: 'دار الرواد للاستقدام والإيواء',
    nameEn: 'Dar Al-Ruwad Hospitality & Care',
    shortAr: 'دار الرواد',
    logoUrl: '/hospitality/logos/dar.png',
  },
};

const DYNAMIC_HOSP_BRANDING: Record<
  string,
  {
    nameAr: string;
    nameEn: string;
    shortAr: string;
    logoUrl: string;
  }
> = {};

function deriveShortArabicCompanyName(fullAr: string, fallback: string): string {
  const cleaned = fullAr
    .replace(/^(شركة|مؤسسة|مجموعة|فرع)\s+/u, '')
    .trim();
  return cleaned || fullAr.trim() || fallback;
}

/**
 * Registers custom or database-renamed hospitality companies at runtime so ERP tabs,
 * Live Operations, Visitor iPads, Unified Main Kitchen KDS, and Delivery tablets
 * automatically display the exact Arabic/English name and logo of any newly added company.
 */
export function registerDynamicHospCompanies(
  input:
    | Array<{
        company_id: string;
        company_name_ar?: string | null;
        company_name_en?: string | null;
        logo_url?: string | null;
      }>
    | Record<
        string,
        {
          name_ar?: string | null;
          name_en?: string | null;
          logo_url?: string | null;
        }
      >
    | null
    | undefined
): void {
  if (!input) return;
  const entries: Array<{
    code: string;
    nameAr?: string | null;
    nameEn?: string | null;
    logoUrl?: string | null;
  }> = Array.isArray(input)
    ? input.map(row => ({
        code: (row.company_id ?? '').trim().toUpperCase(),
        nameAr: row.company_name_ar,
        nameEn: row.company_name_en,
        logoUrl: row.logo_url,
      }))
    : Object.entries(input).map(([key, val]) => ({
        code: key.trim().toUpperCase(),
        nameAr: val?.name_ar,
        nameEn: val?.name_en,
        logoUrl: val?.logo_url,
      }));

  for (const item of entries) {
    if (!item.code) continue;
    const base = HOSP_COMPANY_BRANDING[item.code];
    const prev = DYNAMIC_HOSP_BRANDING[item.code];
    const trimmedAr = item.nameAr?.trim() || '';
    const trimmedEn = item.nameEn?.trim() || '';
    const trimmedLogo = item.logoUrl?.trim() || '';

    const nameAr = trimmedAr || prev?.nameAr || base?.nameAr || item.code;
    const nameEn = trimmedEn || prev?.nameEn || base?.nameEn || item.code;
    const shortAr =
      base && (!trimmedAr || trimmedAr === base.nameAr || trimmedAr === base.shortAr)
        ? base.shortAr
        : trimmedAr
          ? deriveShortArabicCompanyName(trimmedAr, item.code)
          : prev?.shortAr || base?.shortAr || item.code;
    const logoUrl = trimmedLogo || prev?.logoUrl || base?.logoUrl || '/hospitality/logos/group-logo.png';

    DYNAMIC_HOSP_BRANDING[item.code] = { nameAr, nameEn, shortAr, logoUrl };
  }
}

export function getHospCompanyBranding(companyId?: string | null): {
  nameAr: string;
  nameEn: string;
  shortAr: string;
  logoUrl: string;
} {
  const code = (companyId ?? '').trim().toUpperCase() || 'HOLDING';
  return (
    DYNAMIC_HOSP_BRANDING[code] ??
    HOSP_COMPANY_BRANDING[code] ?? {
      nameAr: code,
      nameEn: code,
      shortAr: code,
      logoUrl: '/hospitality/logos/group-logo.png',
    }
  );
}

export function getHospCompanyShortLabel(companyId?: string | null, lang = 'ar'): string | null {
  if (!companyId) return null;
  const code = companyId.trim().toUpperCase();
  const entry = DYNAMIC_HOSP_BRANDING[code] ?? HOSP_COMPANY_BRANDING[code];
  if (!entry) return code;
  return lang === 'ar' ? entry.shortAr : entry.nameEn.split(' ').slice(0, 2).join(' ');
}

/** Built-in 24 studio product visuals selectable in one click inside MenuPanel. */
export const HOSP_CATALOG_GALLERY: Array<{
  url: string;
  labelAr: string;
  iconKey: HospIconKey;
}> = [
  { url: '/hospitality/catalog/saudi-coffee-dallah.svg', labelAr: 'قهوة سعودية بالدلة والفنجان', iconKey: 'saudi_coffee' },
  { url: '/hospitality/catalog/espresso-single.svg', labelAr: 'إسبريسو', iconKey: 'hot_coffee' },
  { url: '/hospitality/catalog/americano-hot.svg', labelAr: 'أمريكانو ساخن', iconKey: 'hot_coffee' },
  { url: '/hospitality/catalog/cappuccino-foam.svg', labelAr: 'كابتشينو', iconKey: 'hot_coffee' },
  { url: '/hospitality/catalog/caffe-latte-hot.svg', labelAr: 'لاتيه ساخن', iconKey: 'hot_coffee' },
  { url: '/hospitality/catalog/flat-white.svg', labelAr: 'فلات وايت', iconKey: 'hot_coffee' },
  { url: '/hospitality/catalog/spanish-latte-hot.svg', labelAr: 'سبانيش لاتيه ساخن', iconKey: 'hot_coffee' },
  { url: '/hospitality/catalog/v60-pour-over.svg', labelAr: 'قهوة مقطرة V60', iconKey: 'hot_coffee' },
  { url: '/hospitality/catalog/iced-latte.svg', labelAr: 'آيس لاتيه', iconKey: 'iced_drink' },
  { url: '/hospitality/catalog/iced-spanish-latte.svg', labelAr: 'آيس سبانيش لاتيه', iconKey: 'iced_drink' },
  { url: '/hospitality/catalog/iced-americano.svg', labelAr: 'آيس أمريكانو', iconKey: 'iced_drink' },
  { url: '/hospitality/catalog/cold-brew.svg', labelAr: 'كولد برو', iconKey: 'iced_drink' },
  { url: '/hospitality/catalog/iced-matcha.svg', labelAr: 'آيس ماتشا لاتيه', iconKey: 'iced_drink' },
  { url: '/hospitality/catalog/red-tea-glass.svg', labelAr: 'شاي أحمر مخدر', iconKey: 'tea_herbs' },
  { url: '/hospitality/catalog/mint-tea.svg', labelAr: 'شاي بالنعناع الطازج', iconKey: 'tea_herbs' },
  { url: '/hospitality/catalog/karak-tea.svg', labelAr: 'شاي كرك بالهيل', iconKey: 'tea_herbs' },
  { url: '/hospitality/catalog/green-tea.svg', labelAr: 'شاي أخضر', iconKey: 'tea_herbs' },
  { url: '/hospitality/catalog/ginger-herbal.svg', labelAr: 'زنجبيل وليمون دافئ', iconKey: 'tea_herbs' },
  { url: '/hospitality/catalog/mineral-water.svg', labelAr: 'ماء ضيافة معدني', iconKey: 'water_juice' },
  { url: '/hospitality/catalog/fresh-orange-juice.svg', labelAr: 'عصير برتقال طازج', iconKey: 'water_juice' },
  { url: '/hospitality/catalog/lemon-mint-juice.svg', labelAr: 'عصير ليمون بالنعناع', iconKey: 'water_juice' },
  { url: '/hospitality/catalog/saudi-dates-tahini.svg', labelAr: 'تمر سكري وخلاص مع طحينة', iconKey: 'sweets_dates' },
  { url: '/hospitality/catalog/mini-croissant-plate.svg', labelAr: 'ميني كرواسون زبدة', iconKey: 'sweets_dates' },
  { url: '/hospitality/catalog/meeting-mini-sandwiches.svg', labelAr: 'تشكيلة ميني ساندوتش اجتماعات', iconKey: 'light_bites' },
];

/** Editorial Menu Vector Illustrations Pack (inspired by IconScout Menu Illustrations) for Menu, Promos & Empty States. */
export const HOSP_MENU_ILLUSTRATIONS_PACK: Array<{
  url: string;
  labelAr: string;
  labelEn: string;
  iconKey: HospIconKey;
}> = [
  {
    url: '/hospitality/illustrations/digital-tablet-menu.svg',
    labelAr: 'تابلت قائمة الضيافة الرقمية',
    labelEn: 'Digital Hospitality Tablet Menu',
    iconKey: 'saudi_coffee',
  },
  {
    url: '/hospitality/illustrations/waiter-presenting-menu.svg',
    labelAr: 'مضيف يقدم قائمة الضيافة والقهوة',
    labelEn: 'Host Presenting Hospitality Menu',
    iconKey: 'hot_coffee',
  },
  {
    url: '/hospitality/illustrations/specialty-coffee-menu-board.svg',
    labelAr: 'لوحة منيو القهوة المختصة والتصنيفات',
    labelEn: 'Specialty Coffee Menu Board',
    iconKey: 'hot_coffee',
  },
  {
    url: '/hospitality/illustrations/breakfast-bakery-menu.svg',
    labelAr: 'قائمة المخبوزات والضيافة الخفيفة',
    labelEn: 'Bakery & Light Bites Menu',
    iconKey: 'sweets_dates',
  },
  {
    url: '/hospitality/illustrations/qr-table-menu-order.svg',
    labelAr: 'طلب الضيافة السريع للمكتب والقاعات',
    labelEn: 'Office & Meeting Table Menu Stand',
    iconKey: 'light_bites',
  },
  {
    url: '/hospitality/illustrations/empty-menu-selection.svg',
    labelAr: 'كتيب تصفح تصنيفات المنيو',
    labelEn: 'Open Menu Booklet Illustration',
    iconKey: 'tea_herbs',
  },
];

/**
 * Coffee Shop Lottie Animation Pack Registry for Khalid Al-Sulaim ERP Hospitality Division.
 *
 * Inspired by IconScout Coffee Shop Animation Pack (`coffee-shop-animation-pack_170010`):
 * 4 dedicated barista & specialty coffee Lottie JSON scenes mapped across the
 * Hospitality workflow (Visitor Welcome, Live Order Status, Barista KDS, Delivery Trays,
 * and ERP Admin Live Operations & Settings).
 *
 * Supports hot-swapping any scene either by:
 *  1) Replacing the `.json` file in `public/hospitality/lottie/*.json` with a downloaded
 *     Bodymovin Lottie JSON asset from IconScout, or
 *  2) Uploading a `.json` Lottie file directly in Hospitality Settings (`SettingsPanel`).
 */
import type { HospOrderStatus } from '../../types/hospitality';
import type { HospIconKey } from './HospIcons';
import { isValidLottieData, type LottieAnimationData } from './lottieSvgEngine';

export type HospLottieScene = 'espresso' | 'milk_pour' | 'filter_v60' | 'iced_ready';

export interface HospLottiePackEntry {
  scene: HospLottieScene;
  url: string;
  titleAr: string;
  titleEn: string;
  usageAr: string;
  fallbackIcon: HospIconKey;
  iconScoutRefId: string;
}

export const HOSP_LOTTIE_PACK: Record<HospLottieScene, HospLottiePackEntry> = {
  espresso: {
    scene: 'espresso',
    url: '/hospitality/lottie/barista-espresso.json',
    titleAr: 'باريستا ماكينة الإسبريسو',
    titleEn: 'Barista Preparing Espresso',
    usageAr: 'شاشة ترحيب الزوار، استلام الطلب الجديد، ووضع استعداد شاشة البار (KDS)',
    fallbackIcon: 'hot_coffee',
    iconScoutRefId: '6772750',
  },
  milk_pour: {
    scene: 'milk_pour',
    url: '/hospitality/lottie/barista-milk-pour.json',
    titleAr: 'باريستا تبخير وصب الحليب',
    titleEn: 'Barista Pouring Steamed Milk',
    usageAr: 'مرحلة تحضير المشروبات الساخنة واللاتيه في متتبع حالة الطلب الحي',
    fallbackIcon: 'milk_dairy',
    iconScoutRefId: '6772751',
  },
  filter_v60: {
    scene: 'filter_v60',
    url: '/hospitality/lottie/barista-filter-v60.json',
    titleAr: 'باريستا القهوة المقطرة V60',
    titleEn: 'Barista Brewing Filter Coffee',
    usageAr: 'طلبات الاجتماعات المجدولة، والقهوة المختصة، وحالات البحث الفارغة',
    fallbackIcon: 'saudi_coffee',
    iconScoutRefId: '6772752',
  },
  iced_ready: {
    scene: 'iced_ready',
    url: '/hospitality/lottie/barista-iced-ready.json',
    titleAr: 'تقديم المشروب الجاهز وركن المخبوزات',
    titleEn: 'Barista Presenting Ready Drink',
    usageAr: 'جاهزية الطلب، التوصيل للمكتب، واستعداد صواني التوصيل',
    fallbackIcon: 'iced_drink',
    iconScoutRefId: '6772749',
  },
};

export const HOSP_LOTTIE_PACK_LIST: HospLottiePackEntry[] = [
  HOSP_LOTTIE_PACK.espresso,
  HOSP_LOTTIE_PACK.milk_pour,
  HOSP_LOTTIE_PACK.filter_v60,
  HOSP_LOTTIE_PACK.iced_ready,
];

/** Maps live order status to the matching barista Lottie scene & bilingual caption. */
export function resolveOrderLottieScene(status: HospOrderStatus): {
  scene: HospLottieScene;
  captionAr: string;
  captionEn: string;
} {
  switch (status) {
    case 'scheduled':
      return {
        scene: 'filter_v60',
        captionAr: 'طلبك مجدول وسيبدأ الباريستا بتقطير وتحضير الضيافة في الموعد المحدد.',
        captionEn: 'Scheduled — our barista will freshly brew your order right on time.',
      };
    case 'new':
      return {
        scene: 'espresso',
        captionAr: 'استلم الكوفي بار طلبك ويجري تجهيز ماكينة التحضير الآن.',
        captionEn: 'Order received at the coffee bar — warming up preparation now.',
      };
    case 'preparing':
    case 'cancel_requested':
      return {
        scene: 'milk_pour',
        captionAr: 'يقوم الباريستا بتحضير مشروبك وضيافتك بعناية الآن.',
        captionEn: 'Our barista is crafting your drink and hospitality right now.',
      };
    case 'ready':
    case 'out_for_delivery':
    case 'delivered':
      return {
        scene: 'iced_ready',
        captionAr:
          status === 'delivered'
            ? 'تم تقديم ضيافتك بنجاح - نتمنى لك أوقاتا طيبة.'
            : status === 'out_for_delivery'
              ? 'مشروبك جاهز وفي طريقه إلى مكتبك الآن.'
              : 'اكتمل التحضير على الكاونتر وجاهز للتوصيل فورا.',
        captionEn:
          status === 'delivered'
            ? 'Hospitality served — enjoy your drink.'
            : status === 'out_for_delivery'
              ? 'Freshly prepared and on the way to your office.'
              : 'Ready at the counter for immediate delivery.',
      };
    case 'cancelled':
    default:
      return {
        scene: 'espresso',
        captionAr: 'الكوفي بار جاهز لاستقبال طلبك الجديد في أي وقت.',
        captionEn: 'Coffee bar is ready whenever you would like to place a new order.',
      };
  }
}

export function isLottieJsonUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const clean = url.split('?')[0]?.split('#')[0]?.trim().toLowerCase() ?? '';
  return clean.endsWith('.json');
}

const CUSTOM_LOTTIE_STORAGE_PREFIX = 'kas_hosp_lottie_override_v1:';
const CUSTOM_LOTTIE_EVENT = 'kas-hosp-lottie-updated';

function storageKey(scene: HospLottieScene): string {
  return `${CUSTOM_LOTTIE_STORAGE_PREFIX}${scene}`;
}

export function readCustomHospitalityLottie(scene: HospLottieScene): LottieAnimationData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey(scene));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidLottieData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function hasCustomHospitalityLottie(scene: HospLottieScene): boolean {
  return readCustomHospitalityLottie(scene) !== null;
}

export function saveCustomHospitalityLottie(scene: HospLottieScene, jsonText: string): LottieAnimationData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('ملف JSON غير صالح. تأكد من رفع ملف Lottie JSON قياسي.');
  }
  if (!isValidLottieData(parsed)) {
    throw new Error('الملف لا يطابق بنية Bodymovin / Lottie JSON (الحقول w, h, fr, op, layers مطلوبة).');
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(storageKey(scene), JSON.stringify(parsed));
    window.dispatchEvent(new CustomEvent(CUSTOM_LOTTIE_EVENT, { detail: { scene } }));
  }
  return parsed;
}

export function clearCustomHospitalityLottie(scene: HospLottieScene): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(storageKey(scene));
  window.dispatchEvent(new CustomEvent(CUSTOM_LOTTIE_EVENT, { detail: { scene } }));
}

export function subscribeCustomHospitalityLottie(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(CUSTOM_LOTTIE_EVENT, listener);
  return () => window.removeEventListener(CUSTOM_LOTTIE_EVENT, listener);
}

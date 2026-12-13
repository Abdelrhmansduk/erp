import type { HospLocationKind, HospServiceRequestType } from '../../types/hospitality';

export type DeliveryLang = 'ar' | 'en' | 'ur' | 'hi' | 'bn' | 'tl' | 'ne' | 'am';

export interface DeliveryLangMeta {
  code: DeliveryLang;
  nativeLabel: string;
  dir: 'rtl' | 'ltr';
}

export const DELIVERY_LANGUAGES: DeliveryLangMeta[] = [
  { code: 'ar', nativeLabel: 'العربية', dir: 'rtl' },
  { code: 'en', nativeLabel: 'English', dir: 'ltr' },
  { code: 'ur', nativeLabel: 'اردو', dir: 'rtl' },
  { code: 'hi', nativeLabel: 'हिन्दी', dir: 'ltr' },
  { code: 'bn', nativeLabel: 'বাংলা', dir: 'ltr' },
  { code: 'tl', nativeLabel: 'Filipino', dir: 'ltr' },
  { code: 'ne', nativeLabel: 'नेपाली', dir: 'ltr' },
  { code: 'am', nativeLabel: 'አማርኛ', dir: 'ltr' },
];

const LANG_STORAGE_KEY = 'hosp.delivery.lang.v1';

export function readStoredDeliveryLang(): DeliveryLang {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY) as DeliveryLang | null;
    if (raw && DELIVERY_LANGUAGES.some(l => l.code === raw)) return raw;
  } catch {
    // ignore
  }
  return 'ar';
}

export function writeStoredDeliveryLang(lang: DeliveryLang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore
  }
}

export interface DeliveryTranslations {
  title: string;
  subtitle: string;
  refresh: string;
  searchPlaceholder: string;
  allFloors: string;
  floorPrefix: string;
  groundFloor: string;
  destinationsUnit: string;
  // Tabs
  tabAll: string;
  tabReady: string;
  tabEnRoute: string;
  tabServices: string;
  tabHistory: string;
  // KPIs
  kpiReady: string;
  kpiEnRoute: string;
  kpiServices: string;
  kpiDeliveredToday: string;
  kpiAvgMinutes: string;
  minShort: string;
  // Alert Banner
  ringAlertTitle: (count: number) => string;
  ringAlertSub: string;
  pickupAllReadyNow: string;
  urgentBarPing: string;
  // Card & Tray details
  guestLabel: string;
  hostLabel: string;
  deviceLabel: string;
  orderNoteLabel: string;
  preparingSiblingWarn: (orderNo: number, readyQty: number, totalQty: number) => string;
  trayChecklistHint: string;
  accessoryWater: string;
  accessoryNapkins: string;
  accessoryStirrer: string;
  checkAllItems: string;
  traySlipBtn: string;
  // Actions
  pickupFloorBatch: (floor: string, count: number) => string;
  deliverFloorBatch: (floor: string, count: number) => string;
  pickupTrayBtn: (count: number) => string;
  deliverToOfficeBtn: string;
  returnToCounterBtn: string;
  acceptServiceBtn: string;
  completeServiceBtn: string;
  undoBtn: string;
  undoPickedUpToast: (loc: string) => string;
  undoDeliveredToast: (loc: string) => string;
  // Empty & History & Preparing pipeline
  emptyTitle: string;
  emptySub: string;
  preparingPipelineTitle: string;
  preparingPipelineEmpty: string;
  deliveredTodayTitle: string;
  deliveredTodayEmpty: string;
  revertDeliveryBtn: string;
  // Tray Slip Modal
  slipModalTitle: string;
  slipSeatDistribution: string;
  slipGeneralTray: string;
  printBtn: string;
  closeBtn: string;
  // Service Types
  services: Record<HospServiceRequestType, string>;
  locationKinds: Record<HospLocationKind, string>;
  statusReady: string;
  statusEnRoute: string;
  statusPreparing: string;
  statusOnHold: string;
  statusDelivered: string;
}

export const DELIVERY_UI: Record<DeliveryLang, DeliveryTranslations> = {
  ar: {
    title: 'مركز توصيل الضيافة وصواني المكاتب',
    subtitle: 'مجمعة تلقائيا حسب الطابق والمكتب مع قائمة فحص الصينية وتوزيع المقاعد وتنبيهات الاستلام.',
    refresh: 'تحديث',
    searchPlaceholder: 'ابحث برقم المكتب أو القاعة أو اسم الضيف...',
    allFloors: 'كل الطوابق',
    floorPrefix: 'الطابق',
    groundFloor: 'الطابق الأرضي / الاستقبال',
    destinationsUnit: 'وجهة',
    tabAll: 'كل النشط',
    tabReady: 'جاهز للاستلام',
    tabEnRoute: 'في الطريق معي',
    tabServices: 'طلبات الخدمة',
    tabHistory: 'قيد التحضير والسجل',
    kpiReady: 'جاهز على الكاونتر',
    kpiEnRoute: 'في الطريق للمكاتب',
    kpiServices: 'خدمات سريعة',
    kpiDeliveredToday: 'تم توصيله اليوم',
    kpiAvgMinutes: 'متوسط التوصيل',
    minShort: 'د',
    ringAlertTitle: n => `تنبيه توصيل فوري: يوجد ${n} صينية أو طلب خدمة بانتظار الاستلام الآن`,
    ringAlertSub: 'يتوقف الرنين الصوتي تلقائيا فور استلام الطلب للانطلاق نحو المكتب.',
    pickupAllReadyNow: 'استلام كل الجاهز والانطلاق',
    urgentBarPing: 'نداء عاجل من البار / المطبخ',
    guestLabel: 'الضيف',
    hostLabel: 'المستضيف',
    deviceLabel: 'الجهاز',
    orderNoteLabel: 'تعليمات التقديم',
    preparingSiblingWarn: (no, r, tot) =>
      `تنبيه دمج: يوجد طلب آخر (#${no}) لنفس المكتب قيد التحضير (${r}/${tot} جاهز) — يمكنك انتظار اكتماله لتوحيد الصينية.`,
    trayChecklistHint: 'اضغط على الأصناف لفحص اكتمال الصينية قبل الانطلاق:',
    accessoryWater: '+ ماء مرافق',
    accessoryNapkins: '+ مناديل ضيافة',
    accessoryStirrer: '+ ملاعق / سكر',
    checkAllItems: 'تأكيد فحص الكل',
    traySlipBtn: 'بطاقة المقاعد والصينية',
    pickupFloorBatch: (f, n) => `استلام جولة ${f} (${n})`,
    deliverFloorBatch: (f, n) => `تسليم كل المستلم في ${f} (${n})`,
    pickupTrayBtn: n => `استلمت الصينية (${n}) — في الطريق`,
    deliverToOfficeBtn: 'تم التسليم للمكتب',
    returnToCounterBtn: 'إعادة للكاونتر',
    acceptServiceBtn: 'استلمت — في الطريق',
    completeServiceBtn: 'تم تنفيذ الخدمة',
    undoBtn: 'تراجع',
    undoPickedUpToast: loc => `تم استلام صينية ${loc}`,
    undoDeliveredToast: loc => `تم تسليم ضيافة ${loc}`,
    emptyTitle: 'لا توجد طلبات جاهزة للتوصيل في هذا العرض',
    emptySub: 'ستظهر الصواني وطلبات الخدمة هنا مع رنين تنبيه فوري بمجرد جاهزيتها.',
    preparingPipelineTitle: 'طلبات قيد التحضير حاليا في البار والمطبخ (قادمة قريبا)',
    preparingPipelineEmpty: 'لا توجد طلبات قيد التحضير حاليا.',
    deliveredTodayTitle: 'سجل الطلبات المسلَّمة اليوم',
    deliveredTodayEmpty: 'لم يتم تسليم أي طلبات خلال هذه الوردية بعد.',
    revertDeliveryBtn: 'استرجاع (لم يسلَّم)',
    slipModalTitle: 'بطاقة توجيه الصينية وتوزيع المقاعد',
    slipSeatDistribution: 'توزيع الأصناف حسب المقعد / الضيف',
    slipGeneralTray: 'تقديم عام على صينية المكتب',
    printBtn: 'طباعة البطاقة',
    closeBtn: 'إغلاق',
    services: {
      water_refill: 'تزويد ماء ضيافة إضافي',
      napkins_utensils: 'تزويد مناديل وأدوات ضيافة',
      clear_table: 'رفع وترتيب صينية الضيافة من الطاولة',
      call_attendant: 'حضور مضيف الضيافة إلى المكتب',
    },
    locationKinds: {
      office: 'مكتب',
      meeting_room: 'قاعة اجتماعات',
      reception: 'استقبال',
      other: 'مرفق',
    },
    statusReady: 'جاهز للاستلام',
    statusEnRoute: 'في الطريق',
    statusPreparing: 'قيد التحضير',
    statusOnHold: 'معلّق للمزامنة',
    statusDelivered: 'تم التسليم',
  },

  en: {
    title: 'Hospitality Delivery & Runner Hub',
    subtitle: 'Grouped by floor & office with tray verification checklist, seat map, and instant pickup alerts.',
    refresh: 'Refresh',
    searchPlaceholder: 'Search office, meeting room, or guest name...',
    allFloors: 'All Floors',
    floorPrefix: 'Floor',
    groundFloor: 'Ground Floor / Reception',
    destinationsUnit: 'stops',
    tabAll: 'All Active',
    tabReady: 'Ready to Pick Up',
    tabEnRoute: 'On My Tray',
    tabServices: 'Service Calls',
    tabHistory: 'Upcoming & History',
    kpiReady: 'Ready at Counter',
    kpiEnRoute: 'Out for Delivery',
    kpiServices: 'Service Calls',
    kpiDeliveredToday: 'Delivered Today',
    kpiAvgMinutes: 'Avg Delivery',
    minShort: 'm',
    ringAlertTitle: n => `Delivery Alert: ${n} ready tray(s) or office service call(s) waiting for pickup`,
    ringAlertSub: 'Continuous alert stops automatically as soon as you pick up the tray.',
    pickupAllReadyNow: 'Pick Up All Ready Trays',
    urgentBarPing: 'Urgent Call from Bar / Kitchen',
    guestLabel: 'Guest',
    hostLabel: 'Host',
    deviceLabel: 'Device',
    orderNoteLabel: 'Serving Note',
    preparingSiblingWarn: (no, r, tot) =>
      `Tray Sync: Order #${no} for this same office is still preparing (${r}/${tot} ready) — wait briefly to combine onto one tray.`,
    trayChecklistHint: 'Tap items to verify tray contents before leaving counter:',
    accessoryWater: '+ Side Water',
    accessoryNapkins: '+ Napkins',
    accessoryStirrer: '+ Stirrer / Sugar',
    checkAllItems: 'Verify All',
    traySlipBtn: 'Seat Map & Tray Slip',
    pickupFloorBatch: (f, n) => `Pick Up ${f} Run (${n})`,
    deliverFloorBatch: (f, n) => `Mark ${f} Delivered (${n})`,
    pickupTrayBtn: n => `Pick Up Tray (${n}) — En Route`,
    deliverToOfficeBtn: 'Delivered to Office',
    returnToCounterBtn: 'Return to Counter',
    acceptServiceBtn: 'Accept — On My Way',
    completeServiceBtn: 'Service Completed',
    undoBtn: 'Undo',
    undoPickedUpToast: loc => `Picked up tray for ${loc}`,
    undoDeliveredToast: loc => `Delivered to ${loc}`,
    emptyTitle: 'No trays waiting in this view right now',
    emptySub: 'Ready orders and office service requests appear here instantly with sound alerts.',
    preparingPipelineTitle: 'Currently Preparing in Bar & Kitchen (Coming Soon)',
    preparingPipelineEmpty: 'No orders are currently being prepared.',
    deliveredTodayTitle: 'Delivered Today Log',
    deliveredTodayEmpty: 'No deliveries recorded in this shift yet.',
    revertDeliveryBtn: 'Undo Delivery',
    slipModalTitle: 'Tray Routing & Seat Distribution Slip',
    slipSeatDistribution: 'Items by Seat / Guest',
    slipGeneralTray: 'General Office Tray Service',
    printBtn: 'Print Slip',
    closeBtn: 'Close',
    services: {
      water_refill: 'Bring Extra Hospitality Water',
      napkins_utensils: 'Bring Napkins & Cutlery',
      clear_table: 'Clear Tray & Tidy Office Table',
      call_attendant: 'Hospitality Attendant Requested at Office',
    },
    locationKinds: {
      office: 'Office',
      meeting_room: 'Meeting Room',
      reception: 'Reception',
      other: 'Area',
    },
    statusReady: 'Ready for Pickup',
    statusEnRoute: 'On the Way',
    statusPreparing: 'Preparing',
    statusOnHold: 'On Hold (Sync)',
    statusDelivered: 'Delivered',
  },

  ur: {
    title: 'مہمان نوازی ڈیلیوری اور ٹرے سینٹر',
    subtitle: 'منزل اور دفتر کے لحاظ سے ترتیب شدہ آرڈرز، ٹرے چیک لسٹ اور فوری الرٹ کے ساتھ۔',
    refresh: 'ریفریش',
    searchPlaceholder: 'دفتر، میٹنگ روم یا مہمان کا نام تلاش کریں...',
    allFloors: 'تمام منزلیں',
    floorPrefix: 'منزل',
    groundFloor: 'گراؤنڈ فلور / استقبالیہ',
    destinationsUnit: 'مقامات',
    tabAll: 'تمام فعال',
    tabReady: 'اٹھانے کے لیے تیار',
    tabEnRoute: 'میرے پاس راستے میں',
    tabServices: 'فوری سروس کالز',
    tabHistory: 'تیاری میں اور ریکارڈ',
    kpiReady: 'کاؤنٹر پر تیار',
    kpiEnRoute: 'راستے میں',
    kpiServices: 'سروس کالز',
    kpiDeliveredToday: 'آج مکمل شدہ',
    kpiAvgMinutes: 'اوسط وقت',
    minShort: 'منٹ',
    ringAlertTitle: n => `فوری الرٹ: ${n} تیار ٹرے یا سروس کال اٹھانے کے انتظار میں ہے`,
    ringAlertSub: 'ٹرے وصول کرتے ہی گھنٹی خودکار طور پر بند ہو جائے گی۔',
    pickupAllReadyNow: 'تمام تیار ٹرے وصول کریں',
    urgentBarPing: 'بار / کچن سے فوری بلاوا',
    guestLabel: 'مہمان',
    hostLabel: 'میزبان',
    deviceLabel: 'ڈیوائس',
    orderNoteLabel: 'ہدایت برائے پیشکش',
    preparingSiblingWarn: (no, r, tot) =>
      `ٹرے یکجا نوٹ: اسی دفتر کا آرڈر #${no} ابھی تیار ہو رہا ہے (${r}/${tot} تیار) — ایک ساتھ لے جانے کے لیے انتظار کر سکتے ہیں۔`,
    trayChecklistHint: 'روانگی سے پہلے ٹرے کی اشیاء پر کلک کر کے تصدیق کریں:',
    accessoryWater: '+ پانی کی بوتل',
    accessoryNapkins: '+ ٹشو / نیپکن',
    accessoryStirrer: '+ چمچ / چینی',
    checkAllItems: 'سب کی تصدیق',
    traySlipBtn: 'سیٹ نقشہ اور پرچی',
    pickupFloorBatch: (f, n) => `${f} کے آرڈرز اٹھائیں (${n})`,
    deliverFloorBatch: (f, n) => `${f} سب پہنچا دیے (${n})`,
    pickupTrayBtn: n => `ٹرے اٹھا لی (${n}) — روانہ`,
    deliverToOfficeBtn: 'دفتر میں پہنچا دیا',
    returnToCounterBtn: 'واپس کاؤنٹر پر',
    acceptServiceBtn: 'وصول — راستے میں',
    completeServiceBtn: 'سروس مکمل ہو گئی',
    undoBtn: 'واپس لیں',
    undoPickedUpToast: loc => `${loc} کی ٹرے وصول کر لی گئی`,
    undoDeliveredToast: loc => `${loc} میں آرڈر پہنچا دیا گیا`,
    emptyTitle: 'اس وقت ڈیلیوری کے لیے کوئی تیار ٹرے موجود نہیں',
    emptySub: 'آرڈر تیار ہوتے ہی آواز کے ساتھ یہاں ظاہر ہو جائے گا۔',
    preparingPipelineTitle: 'بار اور کچن میں تیار ہونے والے آرڈرز',
    preparingPipelineEmpty: 'اس وقت کوئی آرڈر زیرِ تیاری نہیں۔',
    deliveredTodayTitle: 'آج کے مکمل شدہ آرڈرز کا ریکارڈ',
    deliveredTodayEmpty: 'آج ابھی تک کوئی آرڈر ڈیلیور نہیں ہوا۔',
    revertDeliveryBtn: 'واپس فعال کریں',
    slipModalTitle: 'ٹرے اور نشستوں کی تفصیل',
    slipSeatDistribution: 'نشست / مہمان کے مطابق اشیاء',
    slipGeneralTray: 'دفتر کی عمومی ٹرے',
    printBtn: 'پرنٹ کریں',
    closeBtn: 'بند کریں',
    services: {
      water_refill: 'اضافی پانی پہنچائیں',
      napkins_utensils: 'ٹشو پیپر اور برتن پہنچائیں',
      clear_table: 'میز سے خالی ٹرے اور برتن سمیٹ لیں',
      call_attendant: 'مہمان داری اسٹاف کو دفتر بلایا گیا ہے',
    },
    locationKinds: {
      office: 'دفتر',
      meeting_room: 'میٹنگ روم',
      reception: 'استقبالیہ',
      other: 'حصہ',
    },
    statusReady: 'تیار ہے',
    statusEnRoute: 'راستے میں',
    statusPreparing: 'تیار ہو رہا ہے',
    statusOnHold: 'روکا گیا',
    statusDelivered: 'پہنچا دیا گیا',
  },

  hi: {
    title: 'हॉस्पिटैलिटी डिलीवरी और ट्रे सेंटर',
    subtitle: 'मंज़िल और ऑफ़िस के अनुसार समूहित ऑर्डर, ट्रे चेकलिस्ट और तुरंत अलर्ट के साथ।',
    refresh: 'रीफ़्रेश',
    searchPlaceholder: 'ऑफ़िस, मीटिंग रूम या मेहमान का नाम खोजें...',
    allFloors: 'सभी मंज़िलें',
    floorPrefix: 'मंज़िल',
    groundFloor: 'ग्राउंड फ़्लोर / रिसेप्शन',
    destinationsUnit: 'ऑफ़िस',
    tabAll: 'सभी सक्रिय',
    tabReady: 'पिकअप के लिए तैयार',
    tabEnRoute: 'मेरे पास रास्ते में',
    tabServices: 'सर्विस कॉल',
    tabHistory: 'तैयारी में और रिकॉर्ड',
    kpiReady: 'काउंटर पर तैयार',
    kpiEnRoute: 'रास्ते में',
    kpiServices: 'सर्विस कॉल',
    kpiDeliveredToday: 'आज डिलीवर किए',
    kpiAvgMinutes: 'औसत समय',
    minShort: 'मि',
    ringAlertTitle: n => `डिलीवरी अलर्ट: ${n} तैयार ट्रे या सर्विस कॉल पिकअप की प्रतीक्षा में है`,
    ringAlertSub: 'ट्रे पिकअप करते ही घंटी अपने आप बंद हो जाएगी।',
    pickupAllReadyNow: 'सभी तैयार ट्रे पिकअप करें',
    urgentBarPing: 'बार / किचन से तुरंत बुलावा',
    guestLabel: 'मेहमान',
    hostLabel: 'होस्ट',
    deviceLabel: 'डिवाइस',
    orderNoteLabel: 'परोसने का निर्देश',
    preparingSiblingWarn: (no, r, tot) =>
      `ट्रे सूचना: इसी ऑफ़िस का ऑर्डर #${no} अभी तैयार हो रहा है (${r}/${tot} तैयार) — एक साथ ले जाने के लिए प्रतीक्षा कर सकते हैं।`,
    trayChecklistHint: 'जाने से पहले आइटम पर टैप करके ट्रे जांचें:',
    accessoryWater: '+ पानी',
    accessoryNapkins: '+ नैपकिन / टिश्यू',
    accessoryStirrer: '+ चम्मच / चीनी',
    checkAllItems: 'सभी जांचें',
    traySlipBtn: 'सीट और ट्रे पर्ची',
    pickupFloorBatch: (f, n) => `${f} राउंड पिकअप करें (${n})`,
    deliverFloorBatch: (f, n) => `${f} सभी डिलीवर करें (${n})`,
    pickupTrayBtn: n => `ट्रे ले ली (${n}) — रास्ते में`,
    deliverToOfficeBtn: 'ऑफ़िस में दे दिया',
    returnToCounterBtn: 'वापस काउंटर पर',
    acceptServiceBtn: 'स्वीकार — रास्ते में',
    completeServiceBtn: 'सर्विस पूरी हुई',
    undoBtn: 'वापस लें',
    undoPickedUpToast: loc => `${loc} की ट्रे पिकअप की गई`,
    undoDeliveredToast: loc => `${loc} में डिलीवर किया गया`,
    emptyTitle: 'इस दृश्य में अभी कोई तैयार ट्रे नहीं है',
    emptySub: 'ऑर्डर तैयार होते ही आवाज़ के साथ यहाँ दिखाई देगा।',
    preparingPipelineTitle: 'बार और किचन में बन रहे ऑर्डर (जल्द आने वाले)',
    preparingPipelineEmpty: 'अभी कोई ऑर्डर तैयारी में नहीं है।',
    deliveredTodayTitle: 'आज डिलीवर किए गए ऑर्डर',
    deliveredTodayEmpty: 'आज अभी तक कोई डिलीवरी नहीं हुई।',
    revertDeliveryBtn: 'डिलीवरी वापस लें',
    slipModalTitle: 'ट्रे रूट और सीट वितरण पर्ची',
    slipSeatDistribution: 'सीट / मेहमान के अनुसार आइटम',
    slipGeneralTray: 'सामान्य ऑफ़िस ट्रे सेवा',
    printBtn: 'प्रिंट करें',
    closeBtn: 'बंद करें',
    services: {
      water_refill: 'अतिरिक्त पानी पहुँचाएँ',
      napkins_utensils: 'नैपकिन और कटलरी पहुँचाएँ',
      clear_table: 'टेबल से खाली ट्रे साफ़ करें',
      call_attendant: 'ऑफ़िस में हॉस्पिटैलिटी स्टाफ़ को बुलाया गया है',
    },
    locationKinds: {
      office: 'ऑफ़िस',
      meeting_room: 'मीटिंग रूम',
      reception: 'रिसेप्शन',
      other: 'स्थान',
    },
    statusReady: 'पिकअप तैयार',
    statusEnRoute: 'रास्ते में',
    statusPreparing: 'बन रहा है',
    statusOnHold: 'होल्ड पर',
    statusDelivered: 'डिलीवर हुआ',
  },

  bn: {
    title: 'হসপিটালিটি ডেলিভারি ও ট্রে সেন্টার',
    subtitle: 'ফ্লোর ও অফিস অনুযায়ী সাজানো অর্ডার, ট্রে চেকলিস্ট ও তাৎক্ষণিক অ্যালার্ট।',
    refresh: 'রিফ্রেশ',
    searchPlaceholder: 'অফিস, মিটিং রুম বা অতিথির নাম খুঁজুন...',
    allFloors: 'সব ফ্লোর',
    floorPrefix: 'তলা',
    groundFloor: 'গ্রাউন্ড ফ্লোর / রিসেপশন',
    destinationsUnit: 'অফিস',
    tabAll: 'সব সক্রিয়',
    tabReady: 'নেওয়ার জন্য প্রস্তুত',
    tabEnRoute: 'আমার কাছে পথে',
    tabServices: 'সার্ভিস কল',
    tabHistory: 'প্রস্তুত হচ্ছে ও ইতিহাস',
    kpiReady: 'কাউন্টারে প্রস্তুত',
    kpiEnRoute: 'ডেলিভারির পথে',
    kpiServices: 'সার্ভিস কল',
    kpiDeliveredToday: 'আজ ডেলিভারি',
    kpiAvgMinutes: 'গড় সময়',
    minShort: 'মি',
    ringAlertTitle: n => `ডেলিভারি অ্যালার্ট: ${n}টি প্রস্তুত ট্রে বা সার্ভিস কল অপেক্ষায় আছে`,
    ringAlertSub: 'ট্রে রিসিভ করলেই রিং স্বয়ংক্রিয়ভাবে বন্ধ হয়ে যাবে।',
    pickupAllReadyNow: 'সব প্রস্তুত ট্রে নিন',
    urgentBarPing: 'বার / কিচেন থেকে জরুরি কল',
    guestLabel: 'অতিথি',
    hostLabel: 'হোস্ট',
    deviceLabel: 'ডিভাইস',
    orderNoteLabel: 'পরিবেশন নোট',
    preparingSiblingWarn: (no, r, tot) =>
      `ট্রে একত্র নোট: একই অফিসের অর্ডার #${no} তৈরি হচ্ছে (${r}/${tot} প্রস্তুত) — একসাথে নিতে একটু অপেক্ষা করতে পারেন।`,
    trayChecklistHint: 'রওনা হওয়ার আগে আইটেমে ট্যাপ করে ট্রে যাচাই করুন:',
    accessoryWater: '+ পানি',
    accessoryNapkins: '+ টিস্যু / ন্যাপকিন',
    accessoryStirrer: '+ চামচ / চিনি',
    checkAllItems: 'সব যাচাই করুন',
    traySlipBtn: 'সিট ম্যাপ ও স্লিপ',
    pickupFloorBatch: (f, n) => `${f} রাউন্ড নিন (${n})`,
    deliverFloorBatch: (f, n) => `${f} সব ডেলিভারি সম্পন্ন (${n})`,
    pickupTrayBtn: n => `ট্রে নিয়েছি (${n}) — পথে আছি`,
    deliverToOfficeBtn: 'অফিসে পৌঁছে দিয়েছি',
    returnToCounterBtn: 'কাউন্টারে ফেরত',
    acceptServiceBtn: 'নিয়েছি — পথে আছি',
    completeServiceBtn: 'সার্ভিস সম্পন্ন',
    undoBtn: 'বাতিল (আনডু)',
    undoPickedUpToast: loc => `${loc}-এর ট্রে নেওয়া হয়েছে`,
    undoDeliveredToast: loc => `${loc}-এ ডেলিভারি সম্পন্ন`,
    emptyTitle: 'এই তালিকায় এখন কোনো প্রস্তুত ট্রে নেই',
    emptySub: 'অর্ডার প্রস্তুত হলেই শব্দের সাথে সাথে এখানে দেখা যাবে।',
    preparingPipelineTitle: 'বার ও কিচেনে তৈরি হচ্ছে (শীঘ্রই আসবে)',
    preparingPipelineEmpty: 'এখন কোনো অর্ডার তৈরি হচ্ছে না।',
    deliveredTodayTitle: 'আজকের সম্পন্ন ডেলিভারি তালিকা',
    deliveredTodayEmpty: 'আজ এখনো কোনো ডেলিভারি সম্পন্ন হয়নি।',
    revertDeliveryBtn: 'ডেলিভারি ফেরত নিন',
    slipModalTitle: 'ট্রে ও সিট বিতরণ স্লিপ',
    slipSeatDistribution: 'সিট / অতিথি অনুযায়ী আইটেম',
    slipGeneralTray: 'সাধারণ অফিস ট্রে সার্ভিস',
    printBtn: 'প্রিন্ট করুন',
    closeBtn: 'বন্ধ করুন',
    services: {
      water_refill: 'অতিরিক্ত পানি পৌঁছে দিন',
      napkins_utensils: 'টিস্যু ও চামচ পৌঁছে দিন',
      clear_table: 'টেবিল থেকে খালি ট্রে পরিষ্কার করুন',
      call_attendant: 'অফিসে হসপিটালিটি স্টাফ ডাকা হয়েছে',
    },
    locationKinds: {
      office: 'অফিস',
      meeting_room: 'মিটিং রুম',
      reception: 'রিসেপশন',
      other: 'স্থান',
    },
    statusReady: 'প্রস্তুত',
    statusEnRoute: 'পথে আছে',
    statusPreparing: 'তৈরি হচ্ছে',
    statusOnHold: 'হোল্ডে আছে',
    statusDelivered: 'ডেলিভারি সম্পন্ন',
  },

  tl: {
    title: 'Hospitality Delivery at Tray Hub',
    subtitle: 'Naka-grupo ayon sa palapag at opisina na may checklist ng tray, seat map, at agarang alerto.',
    refresh: 'I-refresh',
    searchPlaceholder: 'Maghanap ng opisina, meeting room, o bisita...',
    allFloors: 'Lahat ng Palapag',
    floorPrefix: 'Palapag',
    groundFloor: 'Ground Floor / Reception',
    destinationsUnit: 'opisina',
    tabAll: 'Lahat ng Aktibo',
    tabReady: 'Handa nang Kunin',
    tabEnRoute: 'Dala Ko Na',
    tabServices: 'Service Calls',
    tabHistory: 'Ginagawa at Rekord',
    kpiReady: 'Handa sa Counter',
    kpiEnRoute: 'Papunta Na',
    kpiServices: 'Service Calls',
    kpiDeliveredToday: 'Naihatid Ngayon',
    kpiAvgMinutes: 'Ave. Oras',
    minShort: 'm',
    ringAlertTitle: n => `Delivery Alert: ${n} handang tray o service call ang naghihintay kunin`,
    ringAlertSub: 'Kusang hihinto ang tunog kapag kinuha mo na ang tray.',
    pickupAllReadyNow: 'Kunin Lahat ng Handang Tray',
    urgentBarPing: 'Agararang Tawag mula sa Bar / Kusina',
    guestLabel: 'Bisita',
    hostLabel: 'Host',
    deviceLabel: 'Device',
    orderNoteLabel: 'Paalala sa Paghahain',
    preparingSiblingWarn: (no, r, tot) =>
      `Paalala sa Tray: Ang Order #${no} para sa opisinang ito ay ginagawa pa (${r}/${tot} handa) — maaaring maghintay saglit para pagsamahin.`,
    trayChecklistHint: 'I-tap ang mga item upang suriin ang laman ng tray bago umalis:',
    accessoryWater: '+ Tubig',
    accessoryNapkins: '+ Tissue / Napkin',
    accessoryStirrer: '+ Kutsarita / Asukal',
    checkAllItems: 'Suriin Lahat',
    traySlipBtn: 'Seat Map at Tray Slip',
    pickupFloorBatch: (f, n) => `Kunin Lahat sa ${f} (${n})`,
    deliverFloorBatch: (f, n) => `Naihatid Lahat sa ${f} (${n})`,
    pickupTrayBtn: n => `Kinuha ang Tray (${n}) — Papunta Na`,
    deliverToOfficeBtn: 'Naihatid na sa Opisina',
    returnToCounterBtn: 'Ibalik sa Counter',
    acceptServiceBtn: 'Tanggapin — Papunta Na',
    completeServiceBtn: 'Tapos na ang Serbisyo',
    undoBtn: 'I-undo',
    undoPickedUpToast: loc => `Kinuha na ang tray para sa ${loc}`,
    undoDeliveredToast: loc => `Naihatid na sa ${loc}`,
    emptyTitle: 'Walang handang tray sa view na ito ngayon',
    emptySub: 'Lalabas agad dito ang mga handang order na may tunog ng alerto.',
    preparingPipelineTitle: 'Kasalukuyang Ginagawa sa Bar at Kusina',
    preparingPipelineEmpty: 'Walang order na ginagawa ngayon.',
    deliveredTodayTitle: 'Mga Naihatid Ngayong Araw',
    deliveredTodayEmpty: 'Wala pang naihatid sa shift na ito.',
    revertDeliveryBtn: 'I-undo ang Paghatid',
    slipModalTitle: 'Tray Slip at Pamamahagi sa Upuan',
    slipSeatDistribution: 'Mga Item Ayon sa Upuan / Bisita',
    slipGeneralTray: 'Pangkalahatang Tray ng Opisina',
    printBtn: 'I-print',
    closeBtn: 'Isara',
    services: {
      water_refill: 'Magdala ng Karagdagang Tubig',
      napkins_utensils: 'Magdala ng Tissue at Kubyertos',
      clear_table: 'Linisin at Kunin ang Tray sa Mesa',
      call_attendant: 'Kailangan ng Hospitality Staff sa Opisina',
    },
    locationKinds: {
      office: 'Opisina',
      meeting_room: 'Meeting Room',
      reception: 'Reception',
      other: 'Lugar',
    },
    statusReady: 'Handa nang Kunin',
    statusEnRoute: 'Papunta Na',
    statusPreparing: 'Ginagawa',
    statusOnHold: 'Naka-hold',
    statusDelivered: 'Naihatid Na',
  },

  ne: {
    title: 'अतिथि सत्कार डेलिभरी तथा ट्रे केन्द्र',
    subtitle: 'तल्ला र अफिस अनुसार मिलाइएको अर्डर, ट्रे चेकलिस्ट र तुरुन्त अलर्ट सहित।',
    refresh: 'रिफ्रेस',
    searchPlaceholder: 'अफिस, मिटिङ रुम वा पाहुनाको नाम खोज्नुहोस्...',
    allFloors: 'सबै तल्ला',
    floorPrefix: 'तल्ला',
    groundFloor: 'भुइँ तल्ला / रिसेप्सन',
    destinationsUnit: 'अफिस',
    tabAll: 'सबै सक्रिय',
    tabReady: 'लैजान तयार',
    tabEnRoute: 'मेरो साथमा बाटोमा',
    tabServices: 'सेवा कल',
    tabHistory: 'बन्दै गरेको र रेकर्ड',
    kpiReady: 'काउन्टरमा तयार',
    kpiEnRoute: 'बाटोमा',
    kpiServices: 'सेवा कल',
    kpiDeliveredToday: 'आज पुर्‍याइएको',
    kpiAvgMinutes: 'औसत समय',
    minShort: 'मि',
    ringAlertTitle: n => `डेलिभरी अलर्ट: ${n} तयार ट्रे वा सेवा कल पिकअपको प्रतीक्षामा छ`,
    ringAlertSub: 'ट्रे बुझ्ने बित्तिकै घण्टी आफैं बन्द हुनेछ।',
    pickupAllReadyNow: 'सबै तयार ट्रे लिनुहोस्',
    urgentBarPing: 'बार / किचनबाट जरुरी बोलावट',
    guestLabel: 'पाहुना',
    hostLabel: 'होस्ट',
    deviceLabel: 'डिभाइस',
    orderNoteLabel: 'पस्कने निर्देशन',
    preparingSiblingWarn: (no, r, tot) =>
      `ट्रे सूचना: यही अफिसको अर्डर #${no} बन्दैछ (${r}/${tot} तयार) — सँगै लैजान एकैछिन पर्खन सक्नुहुन्छ।`,
    trayChecklistHint: 'जानुअघि आइटममा ট्याप गरेर ट्रे जाँच्नुहोस्:',
    accessoryWater: '+ पानी',
    accessoryNapkins: '+ टिस्यु / न्यापकिन',
    accessoryStirrer: '+ चम्चा / चिनी',
    checkAllItems: 'सबै जाँच्नुहोस्',
    traySlipBtn: 'सिट नक्सा र पर्ची',
    pickupFloorBatch: (f, n) => `${f} राउन्ड लिनुहोस् (${n})`,
    deliverFloorBatch: (f, n) => `${f} सबै पुर्‍याइयो (${n})`,
    pickupTrayBtn: n => `ट्रे लिएँ (${n}) — बाटोमा`,
    deliverToOfficeBtn: 'अफिसमा पुर्‍याइयो',
    returnToCounterBtn: 'काउन्टरमा फर्काउनुहोस्',
    acceptServiceBtn: 'स्वीकार — बाटोमा',
    completeServiceBtn: 'सेवा पूरा भयो',
    undoBtn: 'फिर्ता (अनडु)',
    undoPickedUpToast: loc => `${loc} को ट्रे लिइयो`,
    undoDeliveredToast: loc => `${loc} मा पुर्‍याइयो`,
    emptyTitle: 'अहिले डेलिभरीको लागि कुनै तयार ट्रे छैन',
    emptySub: 'अर्डर तयार हुने बित्तिकै आवाज सहित यहाँ देखिनेछ।',
    preparingPipelineTitle: 'बार र किचनमा बन्दै गरेका अर्डरहरू',
    preparingPipelineEmpty: 'अहिले कुनै अर्डर बन्दै छैन।',
    deliveredTodayTitle: 'आज पुर्‍याइएका अर्डरहरू',
    deliveredTodayEmpty: 'आज अहिलेसम्म कुनै डेलिभरी भएको छैन।',
    revertDeliveryBtn: 'डेलिभरी फिर्ता लिनुहोस्',
    slipModalTitle: 'ट्रे र सिट वितरण पर्ची',
    slipSeatDistribution: 'सिट / पाहुना अनुसार आइटम',
    slipGeneralTray: 'सामान्य अफिस ट्रे सेवा',
    printBtn: 'प्रिन्ट गर्नुहोस्',
    closeBtn: 'बन्द गर्नुहोस्',
    services: {
      water_refill: 'थप पानी पुर्‍याउनुहोस्',
      napkins_utensils: 'टिस्यु र चम्चा पुर्‍याउनुहोस्',
      clear_table: 'टेबलबाट खाली ट्रे उठाउनुहोस्',
      call_attendant: 'अफिसमा अतिथि सत्कार स्टाफ बोलाइएको छ',
    },
    locationKinds: {
      office: 'अफिस',
      meeting_room: 'मिटिङ रुम',
      reception: 'रिसेप्सन',
      other: 'स्थान',
    },
    statusReady: 'लैजान तयार',
    statusEnRoute: 'बाटोमा',
    statusPreparing: 'बन्दैछ',
    statusOnHold: 'होल्डमा',
    statusDelivered: 'पुर्‍याइयो',
  },

  am: {
    title: 'የመስተንግዶ ማድረሻ እና ትሬይ ማዕከል',
    subtitle: 'በፎቅ እና በቢሮ የተደራጁ ትዕዛዞች፣ ከትሬይ ማረጋገጫ ዝርዝር እና ፈጣን ማንቂያ ጋር።',
    refresh: 'አድስ',
    searchPlaceholder: 'ቢሮ፣ የስብሰባ አዳራሽ ወይም የእንግዳ ስም ይፈልጉ...',
    allFloors: 'ሁሉም ፎቆች',
    floorPrefix: 'ፎቅ',
    groundFloor: 'ምድር ቤት / እንግዳ መቀበያ',
    destinationsUnit: 'ቢሮዎች',
    tabAll: 'ሁሉም ንቁ',
    tabReady: 'ለመውሰድ ዝግጁ',
    tabEnRoute: 'በመንገድ ላይ (በእጄ)',
    tabServices: 'የአገልግሎት ጥሪዎች',
    tabHistory: 'በዝግጅት ላይ እና ታሪክ',
    kpiReady: 'ካውንተር ላይ ዝግጁ',
    kpiEnRoute: 'በመንገድ ላይ',
    kpiServices: 'ፈጣን ጥሪዎች',
    kpiDeliveredToday: 'ዛሬ የደረሱ',
    kpiAvgMinutes: 'አማካይ ጊዜ',
    minShort: 'ደ',
    ringAlertTitle: n => `የማድረስ ማንቂያ፡ ${n} ዝግጁ ትሬይ ወይም የአገልግሎት ጥሪ ይጠብቃል`,
    ringAlertSub: 'ትሬዩን እንደተረከቡ የደወል ድምፁ ወዲያውኑ ይቆማል።',
    pickupAllReadyNow: 'ሁሉንም ዝግጁ ትሬዮች ውሰድ',
    urgentBarPing: 'ከባር / ኩሽና አስቸኳይ ጥሪ',
    guestLabel: 'እንግዳ',
    hostLabel: 'ጋባዥ',
    deviceLabel: 'መሣሪያ',
    orderNoteLabel: 'የማቅረቢያ ማስታወሻ',
    preparingSiblingWarn: (no, r, tot) =>
      `የትሬይ ማስታወሻ፡ ለዚሁ ቢሮ ትዕዛዝ #${no} እየተዘጋጀ ነው (${r}/${tot} ዝግጁ) — አንድ ላይ ለመውሰድ ትንሽ መጠበቅ ይችላሉ።`,
    trayChecklistHint: 'ከመሄድዎ በፊት እቃዎቹን በመንካት ትሬዩን ያረጋግጡ፡',
    accessoryWater: '+ ውሃ',
    accessoryNapkins: '+ ሶፍት / ናፕኪን',
    accessoryStirrer: '+ ማንኪያ / ስኳር',
    checkAllItems: 'ሁሉንም አረጋግጥ',
    traySlipBtn: 'የወንበር ካርታ እና ወረቀት',
    pickupFloorBatch: (f, n) => `የ${f} ትዕዛዞችን ውሰድ (${n})`,
    deliverFloorBatch: (f, n) => `የ${f} ሁሉም ደርሷል (${n})`,
    pickupTrayBtn: n => `ትሬይ ወስጃለሁ (${n}) — በመንገድ ላይ`,
    deliverToOfficeBtn: 'ለቢሮው ደርሷል',
    returnToCounterBtn: 'ወደ ካውንተር መልስ',
    acceptServiceBtn: 'ተቀብያለሁ — በመንገድ ላይ',
    completeServiceBtn: 'አገልግሎቱ ተጠናቋል',
    undoBtn: 'መልስ (Undo)',
    undoPickedUpToast: loc => `የ${loc} ትሬይ ተወስዷል`,
    undoDeliveredToast: loc => `ለ${loc} ደርሷል`,
    emptyTitle: 'በአሁኑ ሰዓት ለማድረስ የተዘጋጀ ትሬይ የለም',
    emptySub: 'ትዕዛዞች ልክ እንደተዘጋጁ በድምፅ ማንቂያ እዚህ ይታያሉ።',
    preparingPipelineTitle: 'በባር እና ኩሽና እየተዘጋጁ ያሉ ትዕዛዞች',
    preparingPipelineEmpty: 'በአሁኑ ጊዜ እየተዘጋጀ ያለ ትዕዛዝ የለም።',
    deliveredTodayTitle: 'ዛሬ የደረሱ ትዕዛዞች መዝገብ',
    deliveredTodayEmpty: 'በዚህ ፈረቃ እስካሁን የተደረሰ ትዕዛዝ የለም።',
    revertDeliveryBtn: 'ማድረሱን መልስ',
    slipModalTitle: 'የትሬይ አቅጣጫ እና የወንበር ክፍፍል',
    slipSeatDistribution: 'እቃዎች በወንበር / በእንግዳ',
    slipGeneralTray: 'አጠቃላይ የቢሮ ትሬይ አገልግሎት',
    printBtn: 'አትም',
    closeBtn: 'ዝጋ',
    services: {
      water_refill: 'ተጨማሪ የመስተንግዶ ውሃ ያድርሱ',
      napkins_utensils: 'ሶፍት እና ማንኪያ ያድርሱ',
      clear_table: 'ከጠረጴዛው ላይ ባዶ ትሬይ ያንሱ',
      call_attendant: 'የመስተንግዶ ባለሙያ ወደ ቢሮ ተጠርቷል',
    },
    locationKinds: {
      office: 'ቢሮ',
      meeting_room: 'የስብሰባ አዳራሽ',
      reception: 'እንግዳ መቀበያ',
      other: 'ክፍል',
    },
    statusReady: 'ለመውሰድ ዝግጁ',
    statusEnRoute: 'በመንገድ ላይ',
    statusPreparing: 'በዝግጅት ላይ',
    statusOnHold: 'ቆሟል',
    statusDelivered: 'ደርሷል',
  },
};

/**
 * Built-in multilingual glossary for standard Saudi hospitality menu items & modifiers
 * so non-Arabic runners read crystal-clear native labels alongside the original Arabic name.
 */
const ITEM_AND_MODIFIER_GLOSSARY: Record<
  string,
  Partial<Record<Exclude<DeliveryLang, 'ar'>, string>>
> = {
  // 24 Default Saudi Hospitality Menu Items
  'قهوة سعودية بالهيل والزعفران': {
    en: 'Saudi Blonde Coffee (Cardamom & Saffron)',
    ur: 'سعودی قہوہ (الائچی اور زعفران)',
    hi: 'सऊदी कॉफ़ी (इलायची और केसर)',
    bn: 'সৌদি কফি (এলাচ ও জাফরান)',
    tl: 'Saudi Coffee (Cardamom at Saffron)',
    ne: 'साउदी कफी (अलैंची र केसर)',
    am: 'የሳዑዲ ቡና (ሄል እና زعفران)',
  },
  'إسبريسو': {
    en: 'Espresso',
    ur: 'ایسپریسو',
    hi: 'एस्प्रेसो',
    bn: 'এসপ্রেসো',
    tl: 'Espresso',
    ne: 'एस्प्रेसो',
    am: 'ኤስፕሬሶ',
  },
  'أمريكانو ساخن': {
    en: 'Hot Americano',
    ur: 'گرم امریکانو کافی',
    hi: 'हॉट अमेरिकानो',
    bn: 'হট আমেরিকানো',
    tl: 'Hot Americano',
    ne: 'तातो अमेरिकानो',
    am: 'ትኩስ አሜሪካኖ',
  },
  'كابتشينو': {
    en: 'Cappuccino',
    ur: 'کیپوچینو',
    hi: 'कैपुचीनो',
    bn: 'ক্যাপুচিনো',
    tl: 'Cappuccino',
    ne: 'क्यापुचिनो',
    am: 'ካፑቺኖ',
  },
  'لاتيه ساخن': {
    en: 'Hot Caffe Latte',
    ur: 'گرم کیفے لاتے',
    hi: 'हॉट कैफ़े लाते',
    bn: 'হট ক্যাফে লাতে',
    tl: 'Hot Caffe Latte',
    ne: 'तातो लाते कफी',
    am: 'ትኩስ ላቴ',
  },
  'فلات وايت': {
    en: 'Flat White',
    ur: 'فلیٹ وائٹ کافی',
    hi: 'फ़्लैट व्हाइट',
    bn: 'ফ্ল্যাট হোয়াইট',
    tl: 'Flat White',
    ne: 'फ्ल्याट ह्वाइट',
    am: 'ፍላት ዋይት',
  },
  'سبانيش لاتيه ساخن': {
    en: 'Hot Spanish Latte',
    ur: 'گرم اسپینش لاتے',
    hi: 'हॉट स्पैनिश लाते',
    bn: 'হট স্প্যানিশ লাতে',
    tl: 'Hot Spanish Latte',
    ne: 'तातो स्पेनिस लाते',
    am: 'ትኩስ ስፓኒሽ ላቴ',
  },
  'قهوة مقطرة V60': {
    en: 'V60 Pour-Over Coffee',
    ur: 'فلٹر کافی V60',
    hi: 'V60 फ़िल्टर कॉफ़ी',
    bn: 'V60 ড্রিপ কফি',
    tl: 'V60 Drip Coffee',
    ne: 'V60 फिल्टर कफी',
    am: 'V60 የተጣራ ቡና',
  },
  'آيس لاتيه': {
    en: 'Iced Latte',
    ur: 'آئس لاتے (ٹھنڈی)',
    hi: 'आइस्ड लाते',
    bn: 'আইসড লাতে',
    tl: 'Iced Latte',
    ne: 'आइस्ड लाते',
    am: 'ቀዝቃዛ አይስ ላቴ',
  },
  'آيس سبانيش لاتيه': {
    en: 'Iced Spanish Latte',
    ur: 'آئس اسپینش لاتے',
    hi: 'आइस्ड स्पैनिश लाते',
    bn: 'আইসড স্প্যানিশ লাতে',
    tl: 'Iced Spanish Latte',
    ne: 'आइस्ड स्पेनिस लाते',
    am: 'ቀዝቃዛ ስፓኒሽ ላቴ',
  },
  'آيس أمريكانو': {
    en: 'Iced Americano',
    ur: 'آئس امریکانو',
    hi: 'आइस्ड अमेरिकानो',
    bn: 'আইসড আমেরিকানো',
    tl: 'Iced Americano',
    ne: 'आइस्ड अमेरिकानो',
    am: 'ቀዝቃዛ አሜሪካኖ',
  },
  'كولد برو': {
    en: 'Cold Brew',
    ur: 'کولڈ برو کافی',
    hi: 'कोल्ड ब्रू कॉफ़ी',
    bn: 'কোল্ড ব্রু কফি',
    tl: 'Cold Brew',
    ne: 'कोल्ड ब्रु कफी',
    am: 'ኮልድ ብሩ ቡና',
  },
  'آيس ماتشا لاتيه': {
    en: 'Iced Matcha Latte',
    ur: 'آئس ماچا لاتے',
    hi: 'आइस्ड माचा लाते',
    bn: 'আইসড মাচা লাতে',
    tl: 'Iced Matcha Latte',
    ne: 'आइस्ड माचा लाते',
    am: 'ቀዝቃዛ ማቻ ላቴ',
  },
  'شاي أحمر مخدر': {
    en: 'Traditional Red Tea',
    ur: 'سرخ چائے (دم والی)',
    hi: 'लाल चाय',
    bn: 'লাল চা',
    tl: 'Black / Red Tea',
    ne: 'रातो चिया',
    am: 'ቀይ ሻይ',
  },
  'شاي بالنعناع الطازج': {
    en: 'Fresh Mint Tea',
    ur: 'تازہ پودینہ چائے',
    hi: 'ताज़ा पुदीना चाय',
    bn: 'পুদিনা চা',
    tl: 'Fresh Mint Tea',
    ne: 'पुदिना चिया',
    am: 'ሻይ በናና (ሚንት)',
  },
  'شاي كرك بالهيل': {
    en: 'Cardamom Karak Tea',
    ur: 'الائچی والی کڑک چائے',
    hi: 'इलायची कड़क चाय',
    bn: 'এলাচ কড়ক চা',
    tl: 'Karak Milk Tea',
    ne: 'अलैंची कडक चिया',
    am: 'ካራክ ወተት ሻይ',
  },
  'شاي أخضر': {
    en: 'Green Tea',
    ur: 'سبز چائے (گرین ٹی)',
    hi: 'ग्रीन टी (हरी चाय)',
    bn: 'গ্রিন টি (সবুজ চা)',
    tl: 'Green Tea',
    ne: 'ग्रिन टी (हरियो चिया)',
    am: 'አረንጓዴ ሻይ',
  },
  'زنجبيل وليمون دافئ': {
    en: 'Warm Ginger & Lemon',
    ur: 'گرم ادرک اور لیموں قہوہ',
    hi: 'गर्म अदरक और नींबू',
    bn: 'গরম আদা ও লেবু পানীয়',
    tl: 'Mainit na Luya at Lemon',
    ne: 'तातो अदुवा र कागती',
    am: 'ትኩስ ዝንጅብል በሎሚ',
  },
  'ماء ضيافة معدني': {
    en: 'Mineral Water Bottle',
    ur: 'منرل واٹر (پانی کی بوتل)',
    hi: 'मिनरल वाटर बोतल',
    bn: 'মিনারেল ওয়াটার বোতল',
    tl: 'Mineral Water',
    ne: 'मिनरल पानी बोतल',
    am: 'የታሸገ ውሃ',
  },
  'عصير برتقال طازج': {
    en: 'Fresh Orange Juice',
    ur: 'تازہ مالٹے کا جوس',
    hi: 'ताज़ा संतरे का जूस',
    bn: 'তাজা কমলার জুস',
    tl: 'Fresh Orange Juice',
    ne: 'ताजा सुन्तला जुस',
    am: 'ትኩስ የብርቱካን ጭማቂ',
  },
  'عصير ليمون بالنعناع': {
    en: 'Fresh Lemon Mint Juice',
    ur: 'لیموں پودینہ جوس',
    hi: 'नींबू पुदीना जूस',
    bn: 'লেবু পুদিনা জুস',
    tl: 'Lemon Mint Juice',
    ne: 'कागती पुदिना जुस',
    am: 'የሎሚ እና ሚንት ጭማቂ',
  },
  'تمر سكري وخلاص مع طحينة': {
    en: 'Premium Dates Plate with Tahini',
    ur: 'کھجور اور طحینہ پلیٹ',
    hi: 'खजूर और तहिनी प्लेट',
    bn: 'খেজুর ও তাহিনি প্লেট',
    tl: 'Dates at Tahini Plate',
    ne: 'खजुर र ताहिनी प्लेट',
    am: 'ቴምር ከጣሂና ጋር',
  },
  'ميني كرواسون زبدة': {
    en: 'Mini Butter Croissants',
    ur: 'منی بٹر کروسون',
    hi: 'मिनी बटर क्रोसां',
    bn: 'মিনি বাটার ক্রসাঁ',
    tl: 'Mini Butter Croissant',
    ne: 'मिनी बटर क्रोसान्ट',
    am: 'ሚኒ ክሮሳንት',
  },
  'تشكيلة ميني ساندوتش اجتماعات': {
    en: 'Meeting Mini Sandwich Platter',
    ur: 'منی سینڈوچ پلیٹر (میٹنگ)',
    hi: 'मिनी सैंडविच प्लैटर',
    bn: 'মিনি স্যান্ডউইচ প্ল্যাটার',
    tl: 'Mini Sandwich Platter',
    ne: 'मिनी स्यान्डविच प्लेटर',
    am: 'ሚኒ ሳንድዊች ጥምር',
  },

  // Common Modifiers
  'صغير': { en: 'Small', ur: 'چھوٹا', hi: 'छोटा', bn: 'ছোট', tl: 'Maliit', ne: 'सानो', am: 'ትንሽ' },
  'وسط': { en: 'Medium', ur: 'درمیانہ', hi: 'मीडियम', bn: 'মাঝারি', tl: 'Katamtaman', ne: 'मध्यम', am: 'መካከለኛ' },
  'كبير': { en: 'Large', ur: 'بڑا', hi: 'बड़ा', bn: 'বড়', tl: 'Malaki', ne: 'ठूलो', am: 'ትልቅ' },
  'بدون سكر': { en: 'No Sugar', ur: 'بغیر چینی', hi: 'बिना चीनी', bn: 'চিনি ছাড়া', tl: 'Walang Asukal', ne: 'चिनी बिना', am: 'ያለ ስኳር' },
  'سكر خفيف': { en: 'Light Sugar', ur: 'ہلکی چینی', hi: 'कम चीनी', bn: 'কম চিনি', tl: 'Kaunting Asukal', ne: 'कम चिनी', am: 'ትንሽ ስኳር' },
  'سكر وسط': { en: 'Medium Sugar', ur: 'درمیانی چینی', hi: 'सामान्य चीनी', bn: 'মাঝারি চিনি', tl: 'Katamtamang Asukal', ne: 'ठिक्क चिनी', am: 'መካከለኛ ስኳር' },
  'سكر زيادة': { en: 'Extra Sugar', ur: 'زیادہ چینی', hi: 'ज़्यादा चीनी', bn: 'বেশি চিনি', tl: 'Dagdag Asukal', ne: 'बढी चिनी', am: 'ተጨማሪ ስኳር' },
  'حليب كامل الدسم': { en: 'Whole Milk', ur: 'فل کریم دودھ', hi: 'फुल क्रीम दूध', bn: 'ফুল ক্রিম দুধ', tl: 'Whole Milk', ne: 'पूरा क्रिम दूध', am: 'ሙሉ ወተት' },
  'حليب قليل الدسم': { en: 'Low-Fat Milk', ur: 'کم چکنائی والا دودھ', hi: 'लो-फ़ैट दूध', bn: 'লো-ফ্যাট দুধ', tl: 'Low-Fat Milk', ne: 'कम चिल्लो दूध', am: 'ዝቅተኛ ቅባት ወተት' },
  'حليب شوفان': { en: 'Oat Milk', ur: 'اوٹ ملک (جئی کا دودھ)', hi: 'ओट मिल्क', bn: 'ওট মিল্ক', tl: 'Oat Milk', ne: 'ओट मिल्क', am: 'የአጃ ወተት' },
  'حليب لوز': { en: 'Almond Milk', ur: 'بادام کا دودھ', hi: 'बादाम दूध', bn: 'আমন্ড মিল্ক', tl: 'Almond Milk', ne: 'बदाम दूध', am: 'የአልሞንድ ወተት' },
  'شوت إسبريسو إضافي': { en: 'Extra Espresso Shot', ur: 'اضافی ایسپریسو شاٹ', hi: 'एक्स्ट्रा शॉट', bn: 'অতিরিক্ত শট', tl: 'Extra Shot', ne: 'एक्स्ट्रा शट', am: 'ተጨማሪ ሾት' },
  'ساخن': { en: 'Hot', ur: 'گرم', hi: 'गर्म', bn: 'গরম', tl: 'Mainit', ne: 'तातो', am: 'ትኩስ' },
  'مثلج': { en: 'Iced', ur: 'برف کے ساتھ (ٹھنڈا)', hi: 'ठंडा / आइस्ड', bn: 'বরফসহ ঠান্ডা', tl: 'Malamig / Iced', ne: 'चिसो / आइस', am: 'በበረዶ' },
};

const SEAT_PREFIX: Record<DeliveryLang, string> = {
  ar: 'مقعد',
  en: 'Seat',
  ur: 'نشست',
  hi: 'सीट',
  bn: 'সিট',
  tl: 'Upuan',
  ne: 'सिट',
  am: 'ወንበር',
};

const GUEST_PREFIX: Record<DeliveryLang, string> = {
  ar: 'ضيف',
  en: 'Guest',
  ur: 'مہمان',
  hi: 'मेहमान',
  bn: 'অতিথি',
  tl: 'Bisita',
  ne: 'पाहुना',
  am: 'እንግዳ',
};

export function translateItemOrModifier(
  nameAr: string,
  nameEn: string | null | undefined,
  lang: DeliveryLang
): { primary: string; secondary: string | null } {
  const trimmedAr = (nameAr || '').trim();
  if (lang === 'ar') {
    return { primary: trimmedAr, secondary: null };
  }
  const entry = ITEM_AND_MODIFIER_GLOSSARY[trimmedAr];
  if (lang === 'en') {
    const en = nameEn?.trim() || entry?.en || trimmedAr;
    return { primary: en, secondary: en !== trimmedAr ? trimmedAr : null };
  }
  const localized = entry?.[lang] || nameEn?.trim() || entry?.en || trimmedAr;
  return {
    primary: localized,
    secondary: localized !== trimmedAr ? trimmedAr : null,
  };
}

export function translateGuestSeatLabel(label: string | null | undefined, lang: DeliveryLang): string | null {
  if (!label) return null;
  const trimmed = label.trim();
  if (!trimmed || lang === 'ar') return trimmed;

  const seatMatch = trimmed.match(/^(?:مقعد|Seat)\s*(\d+)$/i);
  if (seatMatch) {
    return `${SEAT_PREFIX[lang]} ${seatMatch[1]}`;
  }
  const guestMatch = trimmed.match(/^(?:ضيف|Guest)\s*(\d+)$/i);
  if (guestMatch) {
    return `${GUEST_PREFIX[lang]} ${guestMatch[1]}`;
  }
  return trimmed;
}

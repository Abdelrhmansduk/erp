# غلاف تطبيق أندرويد لتابلتات الضيافة (`android-hospitality`)

يغلف هذا المجلد تطبيق التابلت المنشور على `https://cafe.kas-erp.com` (والمبني محليا في `../dist-hospitality`) إلى حزمة أندرويد `APK` مخصصة لتابلتات المكاتب وقاعات الاجتماعات والكوفي بار والمطبخ.

## 1. خيار التثبيت الفوري بدون بناء APK (Kiosk PWA)

تطبيق `https://cafe.kas-erp.com` يدعم `Web App Manifest` بوضع ملء الشاشة (`display: fullscreen`) ويدعم `Screen Wake Lock API` لإبقاء الشاشة مضاءة تلقائيا:

1. افتح `https://cafe.kas-erp.com` في متصفح Chrome على تابلت أندرويد.
2. من قائمة المتصفح اختر **الإضافة إلى الشاشة الرئيسية / تثبيت التطبيق**.
3. فعّل **تثبيت الشاشة (`Screen Pinning`)** من إعدادات أندرويد -> الأمان -> تثبيت التطبيقات.
4. استثنِ التطبيق من موفر البطارية، وامسح رمز QR من صفحة الضيافة في ERP.

## 2. بناء ملف APK أصلي عبر Capacitor

يتطلب وجود Android Studio / Android SDK وJDK 17 على جهاز البناء:

```powershell
cd android-hospitality
npm install
npx cap add android
npm run sync
npm run apk:release
```

ينتج الملف في:
`android-hospitality/android/app/build/outputs/apk/release/app-release.apk`

## 3. إعداد التابلت قبل التسليم للمكتب أو البار

- أندرويد 9 أو أحدث، ذاكرة 3GB فأكثر.
- شاحن دائم وحامل مكتبي أو جداري.
- ضبط رمز `admin_pin` في تبويب الإعدادات داخل ERP لقفل شاشة الصيانة المخفية (الضغط المطول 5 ثوان على اسم المكان أعلى التابلت).

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Smartphone } from 'lucide-react';
import {
  Activity,
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  Layers,
  Link2,
  Tablet,
  Volume2,
  X,
} from './HospIcons';
import { HOSP_PUBLIC_ORIGIN } from './hospitalityLogic';
import { buildSamePairingAppUrl, readDeviceToken, readSavedPairingCode } from './deviceClient';
import {
  buildAndroidApkDeepLink,
  dispatchHospitalityBackgroundNotification,
  downloadHospitalityAndroidApk,
  downloadHospitalityAppLauncher,
  getHospitalityBackgroundState,
  requestHospitalityNotificationPermission,
  setHospitalityBackgroundMode,
  subscribeHospitalityBackgroundState,
  triggerHospitalityAppInstall,
  type HospBackgroundState,
} from './hospBackgroundEngine';
import { hospSounds, unlockHospitalityAudio } from './soundEngine';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  roleLabelAr?: string;
  pairedTargetLabel?: string;
  explicitPairCode?: string | null;
}

export function HospInstallAndBackgroundModal({
  isOpen,
  onClose,
  roleLabelAr = 'تطبيق الضيافة والعميل',
  pairedTargetLabel,
  explicitPairCode,
}: Props) {
  const [bgState, setBgState] = useState<HospBackgroundState>(() =>
    getHospitalityBackgroundState()
  );
  const [installQrUrl, setInstallQrUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<boolean>(false);

  const hasActivePairing = Boolean(
    explicitPairCode || readDeviceToken() || readSavedPairingCode()
  );
  const installUrl = hasActivePairing
    ? buildSamePairingAppUrl({
        includeInstallModal: true,
        includeApkAutoDownload: true,
        explicitPairCode,
      })
    : `${HOSP_PUBLIC_ORIGIN}/?install=1&apk=1`;
  const directLaunchUrl = hasActivePairing
    ? buildSamePairingAppUrl({ includeInstallModal: false, explicitPairCode })
    : HOSP_PUBLIC_ORIGIN;
  const displayInstallUrl = installUrl.split('#')[0];

  const handleDownloadAndroidApk = async () => {
    setBusyAction(true);
    setStatusFeedback(null);
    try {
      await downloadHospitalityAndroidApk({
        pairedTargetLabel,
        explicitPairCode,
      });
      setStatusFeedback(
        pairedTargetLabel
          ? `بدأ تنزيل ملف التطبيق (kas-hospitality.apk) مربوطاً تلقائياً بـ (${pairedTargetLabel}) — افتح ملف الـ APK بعد اكتمال التنزيل لتثبيته.`
          : 'بدأ تنزيل حزمة تطبيق الأندرويد (kas-hospitality.apk) — افتح الملف لتثبيته على جهازك.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  useEffect(() => {
    return subscribeHospitalityBackgroundState(setBgState);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    QRCode.toDataURL(installUrl, { width: 200, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (active) setInstallQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, installUrl]);

  if (!isOpen) return null;

  const handleNativeInstall = async () => {
    setBusyAction(true);
    setStatusFeedback(null);
    try {
      const outcome = await triggerHospitalityAppInstall();
      if (outcome === 'accepted') {
        setStatusFeedback('تم تثبيت تطبيق الضيافة والعميل بنجاح على جهازك.');
      } else if (outcome === 'unavailable') {
        if (bgState.isAppleMobileOrTablet) {
          if (hasActivePairing) {
            try {
              window.history.replaceState(null, '', directLaunchUrl);
            } catch {
              // ignore
            }
          }
          setStatusFeedback(
            'على أجهزة الآيباد والآيفون: اضغط زر المشاركة في المتصفح ثم اختر (إضافة إلى الشاشة الرئيسية) ليفتح بنفس الربط الحالي.'
          );
        } else {
          downloadHospitalityAppLauncher('hospitality', {
            targetUrl: directLaunchUrl,
            pairedTargetLabel,
            explicitPairCode,
          });
          setStatusFeedback(
            pairedTargetLabel
              ? `تم تنزيل مشغل التطبيق مربوطاً جاهزاً بـ (${pairedTargetLabel}).`
              : 'تم تنزيل ملف مشغل التطبيق المباشر على جهازك.'
          );
        }
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleBackground = async () => {
    setBusyAction(true);
    setStatusFeedback(null);
    try {
      const next = !bgState.backgroundModeEnabled;
      await setHospitalityBackgroundMode(next, roleLabelAr);
      setStatusFeedback(
        next
          ? 'تم تفعيل العمل المستمر والتنبيهات الصوتية والإشعارات في الخلفية بنجاح.'
          : 'تم إيقاف وضع العمل في الخلفية.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleTestBackgroundAlert = async () => {
    setBusyAction(true);
    try {
      await unlockHospitalityAudio();
      const perm = await requestHospitalityNotificationPermission();
      hospSounds.orderArriving();
      const sent = await dispatchHospitalityBackgroundNotification({
        title: 'تطبيق الضيافة والعميل — نشط في الخلفية',
        body: 'التنبيهات الصوتية وإشعارات النظام في الخلفية تعمل بنجاح.',
        tag: 'hosp-bg-test',
        forceEvenWhenVisible: true,
      });
      setStatusFeedback(
        sent
          ? 'تم إرسال إشعار النظام وتشغيل النغمة بنجاح — التطبيق جاهز للعمل في الخلفية.'
          : perm === 'denied'
            ? 'تم تشغيل النغمة، لكن إشعارات المتصفح محظورة من إعدادات الجهاز. يرجى السماح بالإشعارات.'
            : 'تم تشغيل النغمة وتفعيل محرك الخلفية بنجاح.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const copyInstallUrl = async () => {
    try {
      await navigator.clipboard?.writeText(installUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="تحميل تطبيق الضيافة والعميل والعمل في الخلفية"
      dir="rtl"
    >
      <div className="w-full max-w-2xl rounded-[24px] border border-[#e0e0e0] bg-white p-6 text-[#141414] my-auto space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#f0f0f0] pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold text-[#141414]">
              <Download className="h-3.5 w-3.5" />
              <span>تثبيت التطبيق المستقل + العمل في الخلفية</span>
            </div>
            <h2 className="text-xl font-semibold text-[#141414] m-0">
              تحميل تطبيق الضيافة والعميل وتفعيل التشغيل في الخلفية.
            </h2>
            <p className="text-xs text-[#707070] m-0">
              ثبّت التطبيق على التابلت أو الجوال أو الكمبيوتر ليستمر باستقبال الطلبات وتحديثات العميل والأجراس الصوتية حتى عند تصغير الشاشة أو فتح تطبيق آخر.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3f3f3] text-[#141414] hover:bg-[#e5e5e5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {statusFeedback && (
          <div className="rounded-2xl border border-[#141414] bg-[#f3f3f3] px-4 py-3 text-xs font-semibold text-[#141414]">
            {statusFeedback}
          </div>
        )}

        {/* Section 1: App Installation & Direct Download */}
        <div className="rounded-[20px] border border-[#e0e0e0] bg-[#f3f3f3] p-4">
          <div className="grid gap-4 md:grid-cols-[1fr_156px] md:items-center">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Tablet className="h-4 w-4 text-[#141414]" />
                <h3 className="text-sm font-semibold m-0">
                  1. تحميل وتثبيت تطبيق الضيافة والمطبخ والعميل
                </h3>
                {hasActivePairing && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#141414] border border-[#e0e0e0]">
                    <Link2 className="h-3 w-3" />
                    <span>بنفس الربط: {pairedTargetLabel || 'الجهاز الحالي'}</span>
                  </span>
                )}
              </div>

              {bgState.isNativeAndroidApk ? (
                <div className="inline-flex items-center gap-2 rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>يعمل الآن داخل تطبيق الأندرويد الأصلي (APK) بالخلفية</span>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleDownloadAndroidApk()}
                    className="inline-flex items-center gap-2 rounded-full bg-[#141414] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#262626]"
                  >
                    <Download className="h-4 w-4" />
                    <span>تحميل تطبيق الأندرويد (APK — بنفس الربط)</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleNativeInstall()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-4 py-2.5 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    <span>تثبيت للآيباد / الآيفون / المتصفح</span>
                  </button>

                  {hasActivePairing && (
                    <a
                      href={buildAndroidApkDeepLink({ explicitPairCode })}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-4 py-2.5 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8] no-underline"
                    >
                      <Tablet className="h-3.5 w-3.5" />
                      <span>فتح في تطبيق APK المثبّت</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      downloadHospitalityAppLauncher('kitchen', {
                        targetUrl: directLaunchUrl,
                        pairedTargetLabel,
                        explicitPairCode,
                      });
                      setStatusFeedback(
                        pairedTargetLabel
                          ? `تم تنزيل مشغل الكمبيوتر مربوطاً بـ (${pairedTargetLabel}).`
                          : 'تم تنزيل مشغل سطح المكتب بنجاح.'
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-4 py-2.5 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
                  >
                    <Tablet className="h-3.5 w-3.5" />
                    <span>تنزيل مشغل الكمبيوتر</span>
                  </button>
                </div>
              )}

              {bgState.isAppleMobileOrTablet && !bgState.isStandaloneInstalled && (
                <p className="rounded-xl bg-white p-2.5 text-[11.5px] text-[#141414] border border-[#e0e0e0] m-0">
                  لتثبيت التطبيق على شاشة الآيباد أو الآيفون الرئيسية: اضغط أيقونة <strong>المشاركة (Share)</strong> أعلى أو أسفل المتصفح ثم اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void copyInstallUrl()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[11.5px] font-semibold text-[#141414] border border-[#e0e0e0]"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedLink ? 'تم نسخ رابط نفس الربط' : 'نسخ رابط التحميل بنفس الربط'}</span>
                </button>
                <span dir="ltr" className="font-mono text-[11px] text-[#707070]">
                  {displayInstallUrl}
                </span>
              </div>
            </div>

            {installQrUrl && (
              <div className="mx-auto flex flex-col items-center rounded-2xl border border-[#e0e0e0] bg-white p-2.5 text-center">
                <img
                  src={installQrUrl}
                  alt="باركود تحميل تطبيق الضيافة والعميل"
                  className="h-32 w-32"
                />
                <span className="mt-1 text-[10.5px] font-semibold text-[#707070]">
                  {hasActivePairing
                    ? 'امسح لتحميل تطبيق APK بنفس الربط'
                    : 'امسح لتحميل تطبيق APK على الجوال أو التابلت'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Section 2: Background Execution Controls & Live Status */}
        <div className="rounded-[20px] border border-[#e0e0e0] bg-white p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold m-0 flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#141414]" />
                <span>2. محرك العمل المستمر والتنبيهات في الخلفية</span>
              </h3>
              <p className="text-xs text-[#707070] m-0 mt-0.5">
                يحافظ على اتصال التابلت وجوال العميل في الخلفية دون تجميد مع إشعارات فورية ونغمات تنبيه.
              </p>
            </div>

            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleToggleBackground()}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                bgState.backgroundModeEnabled
                  ? 'bg-[#141414] text-white'
                  : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>
                {bgState.backgroundModeEnabled
                  ? 'العمل في الخلفية: مفعل'
                  : 'تفعيل العمل في الخلفية'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-2xl bg-[#f3f3f3] p-3 flex items-center justify-between">
              <span className="font-semibold">مؤقت المزامنة الخلفي (Web Worker)</span>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold border border-[#e0e0e0]">
                {bgState.backgroundModeEnabled ? 'نشط كل 12 ثانية' : 'متوقف'}
              </span>
            </div>

            <div className="rounded-2xl bg-[#f3f3f3] p-3 flex items-center justify-between">
              <span className="font-semibold">عامل الخدمة بدون إنترنت (Service Worker)</span>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold border border-[#e0e0e0]">
                {bgState.serviceWorkerReady ? 'مفعل وجاهز' : 'وضع المتصفح'}
              </span>
            </div>

            <div className="rounded-2xl bg-[#f3f3f3] p-3 flex items-center justify-between">
              <span className="font-semibold">بقاء الصوت نشطاً بالخلفية (Keep-Alive)</span>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold border border-[#e0e0e0]">
                {bgState.backgroundKeepAliveRunning ? 'نشط' : 'يتفعل فور اللمس'}
              </span>
            </div>

            <div className="rounded-2xl bg-[#f3f3f3] p-3 flex items-center justify-between gap-2">
              <span className="font-semibold">إشعارات النظام في الخلفية</span>
              {bgState.notificationPermission === 'granted' ? (
                <span className="rounded-full bg-[#141414] text-white px-2.5 py-0.5 text-[11px] font-semibold">
                  مسموح ومفعل
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void requestHospitalityNotificationPermission()}
                  className="rounded-full bg-[#141414] text-white px-3 py-1 text-[11px] font-semibold"
                >
                  السماح بالإشعارات
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleTestBackgroundAlert()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e5e5e5] px-4 py-2 text-xs font-semibold text-[#141414]"
            >
              <BellRing className="h-3.5 w-3.5" />
              <Volume2 className="h-3.5 w-3.5" />
              <span>اختبار إشعار ونغمة الخلفية الآن</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-[#141414] px-5 py-2 text-xs font-semibold text-white"
            >
              تم
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

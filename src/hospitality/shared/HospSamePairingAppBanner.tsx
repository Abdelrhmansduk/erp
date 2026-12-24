import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Smartphone } from 'lucide-react';
import type { HospBootstrap } from '../../types/hospitality';
import {
  Check,
  CheckCircle2,
  Coffee,
  Copy,
  Link2,
  QrCode,
  Tablet,
  X,
} from './HospIcons';
import { buildSamePairingAppUrl } from './deviceClient';
import {
  downloadHospitalityAppLauncher,
  getHospitalityBackgroundState,
  subscribeHospitalityBackgroundState,
  triggerHospitalityAppInstall,
  type HospBackgroundState,
} from './hospBackgroundEngine';

export type HospAppBannerVariant = 'station' | 'delivery' | 'location';

interface Props {
  data: HospBootstrap;
  variant: HospAppBannerVariant;
  lang?: 'ar' | 'en';
  compact?: boolean;
  onOpenInstallModal?: () => void;
}

function getTargetLabel(data: HospBootstrap, lang: 'ar' | 'en' = 'ar'): string {
  if (data.device.role === 'station') {
    return data.station?.name || data.device.name || (lang === 'ar' ? 'المطبخ الرئيسي' : 'Main Kitchen');
  }
  if (data.device.role === 'location') {
    return data.location?.name || data.device.name || (lang === 'ar' ? 'جناح الضيافة' : 'Hospitality Suite');
  }
  return data.device.name || (lang === 'ar' ? 'فريق تقديم الضيافة' : 'Hospitality Delivery');
}

function getWittyCopy(
  variant: HospAppBannerVariant,
  targetLabel: string,
  lang: 'ar' | 'en'
): {
  badge: string;
  headline: string;
  subline: string;
  installBtn: string;
  installedBadge: string;
  qrBtn: string;
  copyBtn: string;
  copiedBtn: string;
  qrCaption: string;
  minimizedPill: string;
} {
  if (lang === 'en') {
    return {
      badge: `Same Pairing: ${targetLabel}`,
      headline:
        'Keep your coffee one tap away — install the Hospitality App with this exact link, sit back, and let the cup come to you.',
      subline: `Pre-linked directly to (${targetLabel}) and active in the background for live order alerts with zero pairing codes needed.`,
      installBtn: 'Install App (Same Link)',
      installedBadge: 'Installed & Linked',
      qrBtn: 'Mobile QR & Background',
      copyBtn: 'Copy Same-Link URL',
      copiedBtn: 'Link Copied',
      qrCaption: 'Scan for same link',
      minimizedPill: 'Download App (Same Pairing)',
    };
  }

  if (variant === 'station') {
    return {
      badge: `بنفس الربط الحالي: ${targetLabel}`,
      headline: 'خلّ المطبخ في جيبك.. قبل لا تبرد القهوة ويشره علينا الضيف.',
      subline: `حمّل تطبيق المطبخ الآن بنفس ربط (${targetLabel}) — شغّال ويرنّ في الخلفية أول ما ينزل الطلب بدون إعادة ربط ولا إدخال كود.`,
      installBtn: 'تحميل التطبيق بنفس الربط',
      installedBadge: 'مثبّت ومربوط بالمطبخ',
      qrBtn: 'باركود الجوال والعمل بالخلفية',
      copyBtn: 'نسخ رابط نفس الربط',
      copiedBtn: 'تم نسخ الرابط',
      qrCaption: 'امسح بنفس الربط',
      minimizedPill: 'خانة تحميل تطبيق المطبخ (بنفس الربط)',
    };
  }

  if (variant === 'delivery') {
    return {
      badge: `بنفس الربط الحالي: ${targetLabel}`,
      headline: 'خلّ صينية الضيافة تسبق خطوتك.. وحمّل التطبيق بنفس ربطك، الفنجال الحار ما ينتظر.',
      subline: `ثبّت تطبيق التقديم بنفس ربط (${targetLabel}) ليصلك جرس الطلبات الجاهزة بالخلفية وين ما كنت بين الأدوار والمكاتب.`,
      installBtn: 'تحميل التطبيق بنفس الربط',
      installedBadge: 'مثبّت ومربوط بالتوصيل',
      qrBtn: 'باركود الجوال والعمل بالخلفية',
      copyBtn: 'نسخ رابط نفس الربط',
      copiedBtn: 'تم نسخ الرابط',
      qrCaption: 'امسح بنفس الربط',
      minimizedPill: 'خانة تحميل تطبيق الضيافة (بنفس الربط)',
    };
  }

  return {
    badge: `بنفس الربط الحالي: ${targetLabel}`,
    headline: 'قهوتك على بعد لمسة.. حمّل تطبيق الضيافة بنفس ربط مكتبك، لا تقوم ولا تتعب نفسك، فنجالك يوصلك لمكانك.',
    subline: `يفتح مربوطاً جاهزاً بـ (${targetLabel}) ويعمل في الخلفية لمتابعة تحضير ضيافتك لحظة بلحظة بدون أي رمز ربط جديد.`,
    installBtn: 'تحميل التطبيق بنفس الربط',
    installedBadge: 'مثبّت بنفس ربط المكتب',
    qrBtn: 'باركود الجوال والعمل بالخلفية',
    copyBtn: 'نسخ رابط نفس الربط',
    copiedBtn: 'تم نسخ الرابط',
    qrCaption: 'امسح بنفس الربط',
    minimizedPill: 'خانة تحميل تطبيق الضيافة (بنفس الربط)',
  };
}

export function HospSamePairingAppBanner({
  data,
  variant,
  lang = 'ar',
  compact = false,
  onOpenInstallModal,
}: Props) {
  const storageKey = `kas-hosp-banner-min-${variant}`;
  const [minimized, setMinimized] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });
  const [bgState, setBgState] = useState<HospBackgroundState>(() =>
    getHospitalityBackgroundState()
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    return subscribeHospitalityBackgroundState(setBgState);
  }, []);

  const targetLabel = useMemo(() => getTargetLabel(data, lang), [data, lang]);
  const copy = useMemo(
    () => getWittyCopy(variant, targetLabel, lang),
    [variant, targetLabel, lang]
  );

  const samePairingQrUrl = useMemo(
    () => buildSamePairingAppUrl({ includeInstallModal: true }),
    [data.device.id]
  );
  const samePairingDirectUrl = useMemo(
    () => buildSamePairingAppUrl({ includeInstallModal: false }),
    [data.device.id]
  );

  useEffect(() => {
    if (minimized || compact) return;
    let active = true;
    QRCode.toDataURL(samePairingQrUrl, {
      width: 132,
      margin: 1,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [samePairingQrUrl, minimized, compact]);

  const toggleMinimized = (next: boolean) => {
    setMinimized(next);
    try {
      if (next) sessionStorage.setItem(storageKey, '1');
      else sessionStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  };

  const handleInstallSamePairing = async () => {
    setFeedback(null);
    const outcome = await triggerHospitalityAppInstall();
    if (outcome === 'accepted') {
      setFeedback(
        lang === 'ar'
          ? `تم تثبيت التطبيق بنفس ربط (${targetLabel}) بنجاح.`
          : `Installed directly with (${targetLabel}) pairing.`
      );
      return;
    }

    if (outcome === 'unavailable') {
      if (bgState.isAppleMobileOrTablet) {
        // Put the same-pairing hash in the current URL bar so iPad/iPhone "Add to Home Screen" captures the exact pairing!
        try {
          window.history.replaceState(null, '', samePairingDirectUrl);
        } catch {
          // ignore
        }
        if (onOpenInstallModal) {
          onOpenInstallModal();
        } else {
          setFeedback(
            lang === 'ar'
              ? 'تم تجهيز الرابط بنفس الربط — اضغط زر المشاركة في المتصفح ثم اختر (إضافة إلى الشاشة الرئيسية).'
              : 'Ready with same pairing — tap Share in Safari then Add to Home Screen.'
          );
        }
        return;
      }

      const mode =
        variant === 'station' ? 'kitchen' : variant === 'location' ? 'client' : 'hospitality';
      downloadHospitalityAppLauncher(mode, {
        targetUrl: samePairingDirectUrl,
        pairedTargetLabel: targetLabel,
      });
      setFeedback(
        lang === 'ar'
          ? `تم تنزيل مشغّل التطبيق مربوطاً جاهزاً بـ (${targetLabel}).`
          : `Downloaded app launcher pre-linked to (${targetLabel}).`
      );
    }
  };

  const handleCopySameLink = async () => {
    try {
      await navigator.clipboard?.writeText(samePairingQrUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  if (minimized) {
    return (
      <div className="flex justify-start" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <button
          type="button"
          onClick={() => toggleMinimized(false)}
          className="inline-flex items-center gap-2 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] px-4 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#e5e5e5]"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{copy.minimizedPill}</span>
        </button>
      </div>
    );
  }

  if (compact) {
    return (
      <div
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#e0e0e0] bg-[#f3f3f3] px-4 py-2.5 text-[#141414]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[30%] bg-[#141414] text-white">
            <Coffee className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold leading-snug text-[#141414]">
              {copy.headline}
            </div>
            <div className="text-[11px] text-[#707070] truncate">{copy.badge}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleInstallSamePairing()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#262626]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{copy.installBtn}</span>
          </button>
          {onOpenInstallModal && (
            <button
              type="button"
              onClick={onOpenInstallModal}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-3 py-1.5 text-xs font-semibold text-[#141414] hover:bg-[#eaeaea]"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>{copy.qrBtn}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => toggleMinimized(true)}
            aria-label="إخفاء مؤقت"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#707070] border border-[#e0e0e0] hover:text-[#141414]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      aria-label={copy.minimizedPill}
      className="w-full rounded-[24px] border border-[#e0e0e0] bg-[#f3f3f3] p-4 text-start text-[#141414] landscape:p-3.5"
    >
      <div className="flex flex-col gap-3.5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[30%] bg-[#141414] text-white">
            {variant === 'station' ? (
              <Tablet className="h-5 w-5" />
            ) : variant === 'delivery' ? (
              <Smartphone className="h-5 w-5" />
            ) : (
              <Coffee className="h-5 w-5" />
            )}
          </div>

          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-3 py-0.5 text-[11px] font-semibold text-[#141414]">
                <Link2 className="h-3 w-3" />
                <span>{copy.badge}</span>
              </span>
              {bgState.isStandaloneInstalled && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#141414] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>{copy.installedBadge}</span>
                </span>
              )}
            </div>

            <h3 className="m-0 text-sm sm:text-base font-semibold leading-snug text-[#141414]">
              {copy.headline}
            </h3>

            <p className="m-0 text-xs leading-relaxed text-[#707070]">{copy.subline}</p>

            {feedback && (
              <div className="rounded-xl border border-[#141414] bg-white px-3 py-1.5 text-xs font-semibold text-[#141414]">
                {feedback}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleInstallSamePairing()}
                className="inline-flex items-center gap-2 rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white hover:bg-[#262626]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{copy.installBtn}</span>
              </button>

              {onOpenInstallModal && (
                <button
                  type="button"
                  onClick={onOpenInstallModal}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-4 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>{copy.qrBtn}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopySameLink()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-3.5 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? copy.copiedBtn : copy.copyBtn}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between md:justify-end gap-2.5 shrink-0">
          {qrDataUrl && (
            <button
              type="button"
              onClick={onOpenInstallModal}
              title={copy.qrBtn}
              className="flex flex-col items-center rounded-2xl border border-[#e0e0e0] bg-white p-2 text-center hover:border-[#141414]"
            >
              <img
                src={qrDataUrl}
                alt={copy.qrCaption}
                className="h-16 w-16"
              />
              <span className="mt-1 text-[10px] font-semibold text-[#707070]">
                {copy.qrCaption}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => toggleMinimized(true)}
            aria-label="طي خانة التحميل"
            title="طي الخانة"
            className="inline-flex h-8 w-8 items-center justify-center self-start rounded-full border border-[#e0e0e0] bg-white text-[#707070] hover:text-[#141414]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}

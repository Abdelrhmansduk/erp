import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';
import { Check, Copy, Lock, Maximize2, Minimize2, QrCode, RefreshCw, SquircleIcon, Tablet } from './HospIcons';
import { pollDeviceClaim, startDeviceClaim, type HospDeviceClaimSession } from './deviceClient';
import { useFullscreenState } from './fullscreen';
import { HospitalityLottie } from './HospitalityLottie';
import { QrScannerModal } from './QrScannerModal';
import {
  buildClaimQrPayload,
  extractPairingCodeFromInput,
  formatClaimCode,
  formatPairingCode,
  hospErrorMessage,
  isValidPairingCode,
  normalizePairingCode,
} from './hospitalityLogic';

interface Props {
  onPair: (code: string) => Promise<void>;
  onCancel?: () => void;
  message?: string;
  initialCode?: string;
  /** When set (re-pairing a live tablet), require this PIN before allowing re-pair. */
  requiredPin?: string | null;
  onOpenInstallModal?: () => void;
}

type PairingTab = 'scan_or_code' | 'show_ipad_qr';

export function PairingScreen({ onPair, onCancel, message, initialCode, requiredPin, onOpenInstallModal }: Props) {
  const [pinUnlocked, setPinUnlocked] = useState(!requiredPin);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  const [tab, setTab] = useState<PairingTab>('scan_or_code');
  const [code, setCode] = useState(initialCode ? formatPairingCode(initialCode) : '');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoSubmitted = useRef(false);

  // Reverse Self-Claim state (iPad displays QR + 6-char code for ERP admin to scan/type)
  const [claimSession, setClaimSession] = useState<HospDeviceClaimSession | null>(null);
  const [claimQrUrl, setClaimQrUrl] = useState<string | null>(null);
  const [claimLoading, setClaimLoading] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimCopied, setClaimCopied] = useState(false);
  const [claimRemainingMs, setClaimRemainingMs] = useState(0);

  const { isFullscreen, toggleFullscreen } = useFullscreenState();

  const submit = useCallback(
    async (value: string) => {
      const parsed = extractPairingCodeFromInput(value) ?? normalizePairingCode(value);
      if (!isValidPairingCode(parsed) || busy) return;
      setBusy(true);
      setError(null);
      try {
        await onPair(parsed);
      } catch (e) {
        setError(hospErrorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [busy, onPair]
  );

  useEffect(() => {
    if (pinUnlocked && initialCode && !autoSubmitted.current) {
      autoSubmitted.current = true;
      void submit(initialCode);
    }
  }, [initialCode, pinUnlocked, submit]);

  const initSelfClaim = useCallback(async (forceNewCode = false) => {
    setClaimLoading(true);
    setClaimError(null);
    setClaimCopied(false);
    try {
      const session = await startDeviceClaim(forceNewCode);
      const qrDataUrl = await QRCode.toDataURL(buildClaimQrPayload(session.code), {
        width: 280,
        margin: 1,
        errorCorrectionLevel: 'M',
      });
      setClaimSession(session);
      setClaimQrUrl(qrDataUrl);
      setClaimRemainingMs(Math.max(0, Date.parse(session.expires_at) - Date.now()));
    } catch (e) {
      setClaimError(hospErrorMessage(e));
    } finally {
      setClaimLoading(false);
    }
  }, []);

  useEffect(() => {
    if (pinUnlocked && tab === 'show_ipad_qr' && !claimSession && !claimLoading && !claimError) {
      void initSelfClaim();
    }
  }, [pinUnlocked, tab, claimSession, claimLoading, claimError, initSelfClaim]);

  useEffect(() => {
    if (!claimSession) return;
    const tickId = window.setInterval(() => {
      setClaimRemainingMs(Math.max(0, Date.parse(claimSession.expires_at) - Date.now()));
    }, 1000);
    return () => window.clearInterval(tickId);
  }, [claimSession]);

  useEffect(() => {
    if (!pinUnlocked || tab !== 'show_ipad_qr' || !claimSession || busy) return;
    if (Date.parse(claimSession.expires_at) <= Date.now()) return;

    let cancelled = false;
    const pollId = window.setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await pollDeviceClaim(claimSession.code, claimSession.claimSecret);
        if (cancelled) return;
        if (res.status === 'approved' && res.pairing_code) {
          window.clearInterval(pollId);
          setCode(formatPairingCode(res.pairing_code));
          await submit(res.pairing_code);
        } else if (res.status === 'expired') {
          // Silently renew the exact same barcode without changing it on the tablet screen!
          void initSelfClaim(false);
        }
      } catch {
        // Keep polling across transient Wi-Fi blips
      }
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(pollId);
    };
  }, [pinUnlocked, tab, claimSession, busy, submit, initSelfClaim]);

  if (!pinUnlocked) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8">
        <div className="hosp-card w-full max-w-md p-8 text-center">
          <div className="mx-auto mb-4 flex justify-center">
            <SquircleIcon size="lg">
              <Lock className="h-7 w-7" />
            </SquircleIcon>
          </div>
          <h2 className="text-2xl font-semibold">صيانة الجهاز.</h2>
          <p className="mt-2 text-sm text-[#707070]">أدخل رمز PIN الإداري لإعادة ربط هذا التابلت.</p>
          <form
            className="mt-6 flex flex-col gap-3"
            onSubmit={e => {
              e.preventDefault();
              if (pinInput.trim() === String(requiredPin).trim()) {
                setPinUnlocked(true);
                setPinError(false);
              } else {
                setPinError(true);
              }
            }}
          >
            <input
              type="password"
              dir="ltr"
              inputMode="numeric"
              maxLength={12}
              value={pinInput}
              onChange={e => setPinInput(e.target.value)}
              placeholder="PIN"
              className="hosp-input text-center font-mono text-2xl"
              aria-label="رمز PIN الإداري"
            />
            {pinError && <p className="text-sm text-[#b42318]">رمز PIN غير صحيح</p>}
            <button type="submit" className="hosp-btn-primary">
              متابعة
            </button>
            {onCancel && (
              <button type="button" className="hosp-btn-soft" onClick={onCancel}>
                إلغاء
              </button>
            )}
          </form>
        </div>
      </div>
    );
  }

  const claimExpired = Boolean(claimSession && claimRemainingMs <= 0);

  return (
    <div className="relative flex min-h-full flex-col items-center justify-center p-6 landscape:p-4">
      <div className="absolute end-5 top-4 flex items-center gap-2">
        {onOpenInstallModal && (
          <button
            type="button"
            onClick={onOpenInstallModal}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white hover:bg-[#262626]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تحميل التطبيق والعمل بالخلفية</span>
          </button>
        )}
        <button
          type="button"
          onClick={toggleFullscreen}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-4 py-2 text-xs font-semibold text-[#141414]"
        >
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          <span>{isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة'}</span>
        </button>
      </div>
      <div className="hosp-card w-full max-w-xl p-8 text-center landscape:grid landscape:max-w-3xl landscape:grid-cols-[230px_1fr] landscape:items-center landscape:gap-8 landscape:p-7 landscape:text-start">
        <div className="flex flex-col items-center landscape:items-center landscape:border-e landscape:border-[#f0f0f0] landscape:pe-6 landscape:text-center">
          <HospitalityLottie scene="espresso" className="h-32 w-48 landscape:h-28 landscape:w-40" />
          <h1 className="mt-2 text-3xl font-semibold landscape:text-2xl">ربط الآيباد.</h1>
          <p className="mt-2 text-base font-light text-[#707070] landscape:text-xs">
            امسح باركود النظام أو أدخل الرمز، أو اعرض باركود هذا الآيباد لإضافته مباشرة من شاشة الضيافة في ERP.
          </p>
        </div>

        <div>
          {message && <p className="mb-4 rounded-2xl bg-[#f3f3f3] p-3.5 text-sm">{message}</p>}

          <div
            className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-[#f3f3f3] p-1"
            role="tablist"
            aria-label="طريقة ربط الآيباد"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'scan_or_code'}
              onClick={() => {
                setTab('scan_or_code');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition-colors ${
                tab === 'scan_or_code' ? 'bg-[#141414] text-white' : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>مسح باركود / إدخال رمز</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'show_ipad_qr'}
              onClick={() => {
                setTab('show_ipad_qr');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition-colors ${
                tab === 'show_ipad_qr' ? 'bg-[#141414] text-white' : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              <Tablet className="h-3.5 w-3.5" />
              <span>باركود ورمز هذا الآيباد</span>
            </button>
          </div>

          {tab === 'scan_or_code' ? (
            <>
              <div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setScannerOpen(true)}
                  className="hosp-btn-soft inline-flex w-full items-center justify-center gap-2 py-3.5 text-base landscape:py-3"
                >
                  <QrCode className="h-5 w-5" />
                  مسح باركود QR بالكاميرا أو صورة
                </button>
              </div>

              <form
                className="mt-4 flex flex-col gap-3.5"
                onSubmit={e => {
                  e.preventDefault();
                  void submit(code);
                }}
              >
                <input
                  className="hosp-input text-center font-mono text-2xl tracking-normal landscape:text-xl"
                  dir="ltr"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="XXXX-XXXX-XXXX"
                  value={code}
                  maxLength={14}
                  onPaste={e => {
                    const text = e.clipboardData?.getData('text') ?? '';
                    const extracted = extractPairingCodeFromInput(text);
                    if (extracted) {
                      e.preventDefault();
                      setCode(formatPairingCode(extracted));
                    }
                  }}
                  onChange={e => {
                    const rawVal = e.target.value;
                    const extracted = extractPairingCodeFromInput(rawVal);
                    setCode(formatPairingCode(extracted ?? rawVal));
                  }}
                  aria-label="رمز الربط"
                />
                {error && (
                  <p role="alert" className="text-sm text-[#b42318]">
                    {error}
                  </p>
                )}
                <div className="flex gap-2">
                  <button type="submit" className="hosp-btn-primary flex-1" disabled={!isValidPairingCode(code) || busy}>
                    {busy ? 'جار الربط...' : 'ربط الآيباد'}
                  </button>
                  {onCancel && (
                    <button type="button" className="hosp-btn-soft" onClick={onCancel} disabled={busy}>
                      إلغاء
                    </button>
                  )}
                </div>
              </form>
            </>
          ) : (
            <div className="flex flex-col items-center rounded-[20px] border border-[#e0e0e0] bg-[#fafafa] p-4 text-center">
              {claimLoading ? (
                <p className="py-10 text-sm text-[#707070]">جار توليد باركود ورمز الآيباد...</p>
              ) : claimError ? (
                <div className="flex flex-col items-center gap-3 py-4">
                  <p role="alert" className="text-sm text-[#b42318]">
                    {claimError}
                  </p>
                  <button type="button" onClick={() => void initSelfClaim()} className="hosp-btn-primary">
                    إعادة المحاولة
                  </button>
                </div>
              ) : claimSession ? (
                <>
                  <p className="text-xs text-[#707070]">
                    من نظام ERP (إدارة الضيافة &larr; الأجهزة)، اختر &quot;إضافة آيباد بالباركود أو الرمز&quot; وامسح هذا الباركود أو أدخل الرمز:
                  </p>
                  {claimQrUrl && (
                    <div className={`my-3 rounded-2xl border border-[#e0e0e0] bg-white p-2 ${claimExpired ? 'opacity-25' : ''}`}>
                      <img src={claimQrUrl} alt="باركود تعريف الآيباد الجديد" className="h-40 w-40 landscape:h-36 landscape:w-36" />
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <span
                      dir="ltr"
                      className="rounded-2xl bg-white px-4 py-1.5 font-mono text-2xl font-semibold tracking-wider text-[#141414] border border-[#e0e0e0]"
                    >
                      {formatClaimCode(claimSession.code)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(formatClaimCode(claimSession.code)).then(() => {
                          setClaimCopied(true);
                          window.setTimeout(() => setClaimCopied(false), 2000);
                        });
                      }}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#f3f3f3] text-[#141414]"
                      aria-label="نسخ رمز الآيباد"
                      title="نسخ الرمز"
                    >
                      {claimCopied ? <Check className="h-4 w-4 text-[#146c43]" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-[#707070]">
                    {busy
                      ? 'تم اعتماد التابلت — جار فتح شاشة الضيافة وتثبيت الاتصال الدائم...'
                      : 'باركود التابلت ثابت وبانتظار التفعيل من الإدارة — سيتم الدخول وتثبيت الاتصال تلقائيا دون فصل'}
                  </p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      disabled={claimLoading || busy}
                      onClick={() => void initSelfClaim(true)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-4 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>تغيير رمز التابلت يدويا</span>
                    </button>
                    {onCancel && (
                      <button
                        type="button"
                        onClick={onCancel}
                        disabled={busy}
                        className="inline-flex items-center rounded-full bg-[#f3f3f3] px-4 py-2 text-xs font-semibold text-[#141414]"
                      >
                        إلغاء
                      </button>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {scannerOpen && (
        <QrScannerModal
          mode="pair"
          onClose={() => setScannerOpen(false)}
          onDetected={detected => {
            setScannerOpen(false);
            setCode(formatPairingCode(detected));
            void submit(detected);
          }}
        />
      )}
    </div>
  );
}

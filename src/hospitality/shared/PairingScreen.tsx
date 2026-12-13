import { useEffect, useRef, useState } from 'react';
import { Lock, Maximize2, Minimize2, QrCode, SquircleIcon } from './HospIcons';
import { useFullscreenState } from './fullscreen';
import { HospitalityLottie } from './HospitalityLottie';
import { QrScannerModal } from './QrScannerModal';
import { formatPairingCode, hospErrorMessage, isValidPairingCode, normalizePairingCode } from './hospitalityLogic';

interface Props {
  onPair: (code: string) => Promise<void>;
  onCancel?: () => void;
  message?: string;
  initialCode?: string;
  /** When set (re-pairing a live tablet), require this PIN before allowing re-pair. */
  requiredPin?: string | null;
}

export function PairingScreen({ onPair, onCancel, message, initialCode, requiredPin }: Props) {
  const [pinUnlocked, setPinUnlocked] = useState(!requiredPin);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  const [code, setCode] = useState(initialCode ? formatPairingCode(initialCode) : '');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoSubmitted = useRef(false);
  const { isFullscreen, toggleFullscreen } = useFullscreenState();

  const submit = async (value: string) => {
    if (!isValidPairingCode(value) || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onPair(normalizePairingCode(value));
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (pinUnlocked && initialCode && !autoSubmitted.current) {
      autoSubmitted.current = true;
      void submit(initialCode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode, pinUnlocked]);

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

  return (
    <div className="relative flex min-h-full flex-col items-center justify-center p-6 landscape:p-4">
      <button
        type="button"
        onClick={toggleFullscreen}
        className="absolute end-5 top-4 inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-4 py-2 text-xs font-semibold text-[#141414]"
      >
        {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        <span>{isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة'}</span>
      </button>
      <div className="hosp-card w-full max-w-xl p-8 text-center landscape:grid landscape:max-w-3xl landscape:grid-cols-[230px_1fr] landscape:items-center landscape:gap-8 landscape:p-7 landscape:text-start">
        <div className="flex flex-col items-center landscape:items-center landscape:border-e landscape:border-[#f0f0f0] landscape:pe-6 landscape:text-center">
          <HospitalityLottie scene="espresso" className="h-32 w-48 landscape:h-28 landscape:w-40" />
          <h1 className="mt-2 text-3xl font-semibold landscape:text-2xl">ربط الجهاز.</h1>
          <p className="mt-2 text-base font-light text-[#707070] landscape:text-xs">
            امسح رمز QR من صفحة الضيافة في نظام ERP، أو اكتب رمز الربط المكون من 12 حرفا.
          </p>
        </div>

        <div>
          {message && <p className="mb-4 rounded-2xl bg-[#f3f3f3] p-3.5 text-sm">{message}</p>}

          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() => setScannerOpen(true)}
              className="hosp-btn-soft inline-flex w-full items-center justify-center gap-2 py-3.5 text-base landscape:py-3"
            >
              <QrCode className="h-5 w-5" />
              مسح رمز QR بالكاميرا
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
              onChange={e => setCode(formatPairingCode(e.target.value))}
              aria-label="رمز الربط"
            />
            {error && (
              <p role="alert" className="text-sm text-[#b42318]">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <button type="submit" className="hosp-btn-primary flex-1" disabled={!isValidPairingCode(code) || busy}>
                {busy ? 'جار الربط' : 'ربط الجهاز'}
              </button>
              {onCancel && (
                <button type="button" className="hosp-btn-soft" onClick={onCancel} disabled={busy}>
                  إلغاء
                </button>
              )}
            </div>
          </form>
        </div>
      </div>

      {scannerOpen && (
        <QrScannerModal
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

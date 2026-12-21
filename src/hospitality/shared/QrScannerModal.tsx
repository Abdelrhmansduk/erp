import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import jsQR from 'jsqr';
import { Camera, ImagePlus, SwitchCamera, X } from './HospIcons';
import { extractClaimCode, extractPairingCodeFromInput } from './hospitalityLogic';

interface Props {
  onDetected: (code: string) => void;
  onClose: () => void;
  /** 'pair' scans 12-char ERP pairing QR/URLs; 'claim' scans 6-char iPad self-claim QR codes. */
  mode?: 'pair' | 'claim';
}

/**
 * In-app live camera + photo QR scanner using `jsqr` with iPadOS Safari & Kiosk
 * compatibility (automatic camera constraint fallback + image capture decoder).
 */
export function QrScannerModal({ onDetected, onClose, mode = 'pair' }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [decodingPhoto, setDecodingPhoto] = useState(false);

  const parseCandidate = useCallback(
    (raw: string): string | null => {
      return mode === 'claim' ? extractClaimCode(raw) : extractPairingCodeFromInput(raw);
    },
    [mode]
  );

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let lastScan = 0;

    const stopStream = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach(t => t.stop());
    };

    const tick = (ts: number) => {
      if (!active) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA && ts - lastScan >= 110) {
        lastScan = ts;
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (w > 0 && h > 0) {
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const img = ctx.getImageData(0, 0, w, h);
            const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
            if (hit?.data) {
              const code = parseCandidate(hit.data);
              if (code) {
                stopStream();
                onDetected(code);
                return;
              }
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    async function start() {
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(
          mode === 'claim'
            ? 'البث المباشر للكاميرا غير متاح في هذا المتصفح. التقط صورة للباركود بالزر أدناه أو أدخل الرمز المكون من 6 أحرف.'
            : 'البث المباشر للكاميرا غير متاح في هذا المتصفح. التقط صورة للباركود بالزر أدناه أو أدخل الرمز المكون من 12 حرفا.'
        );
        return;
      }
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode }, width: { ideal: 960 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
        if (!active) {
          stopStream();
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        rafId = window.requestAnimationFrame(tick);
      } catch {
        if (active) {
          setError('تعذر فتح البث المباشر للكاميرا. يمكنك التقاط صورة للباركود بالزر أدناه أو إدخال الرمز يدويا.');
        }
      }
    }

    void start();
    return () => {
      active = false;
      stopStream();
    };
  }, [facingMode, mode, onDetected, parseCandidate]);

  const handleImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);
    setDecodingPhoto(true);
    try {
      const objectUrl = URL.createObjectURL(file);
      try {
        const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('تعذر قراءة الصورة'));
          el.src = objectUrl;
        });
        const maxDim = 1400;
        const scale = Math.min(1, maxDim / Math.max(imgEl.naturalWidth || 1, imgEl.naturalHeight || 1));
        const w = Math.max(1, Math.round((imgEl.naturalWidth || 640) * scale));
        const h = Math.max(1, Math.round((imgEl.naturalHeight || 480) * scale));
        const decodeCanvas = document.createElement('canvas');
        decodeCanvas.width = w;
        decodeCanvas.height = h;
        const ctx = decodeCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('تعذر تجهيز قارئ الصورة');
        ctx.drawImage(imgEl, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const hit = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' });
        const detected = hit?.data ? parseCandidate(hit.data) : null;
        if (detected) {
          onDetected(detected);
          return;
        }
        setPhotoError(
          mode === 'claim'
            ? 'لم يتم العثور على باركود آيباد صالح في الصورة. قرب الكاميرا من الباركود أو اكتب الرمز المكون من 6 أحرف.'
            : 'لم يتم العثور على باركود ربط صالح في الصورة. قرب الكاميرا من الباركود أو اكتب الرمز المكون من 12 حرفا.'
        );
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      setPhotoError('تعذرت قراءة الصورة المختارة. حاول مرة أخرى أو أدخل الرمز يدويا.');
    } finally {
      setDecodingPhoto(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="مسح رمز QR"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-[24px] border border-[#e0e0e0] bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-base font-semibold text-[#141414]">
            <Camera className="h-5 w-5" />
            <span>{mode === 'claim' ? 'امسح باركود الآيباد الجديد' : 'وجّه الكاميرا نحو باركود الربط'}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFacingMode(m => (m === 'environment' ? 'user' : 'environment'))}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3.5 py-2 text-xs font-semibold text-[#141414]"
            >
              <SwitchCamera className="h-4 w-4" />
              تبديل الكاميرا
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f3f3] text-[#141414]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {error ? (
          <p role="alert" className="rounded-2xl bg-[#fdecea] p-4 text-sm text-[#b42318]">
            {error}
          </p>
        ) : (
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#141414]">
            <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-48 w-48 rounded-3xl border-2 border-white/90" />
            </div>
            <canvas ref={canvasRef} className="hidden" />
          </div>
        )}

        <div className="mt-3 flex flex-col gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={e => void handleImageFile(e)}
          />
          <button
            type="button"
            disabled={decodingPhoto}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#f3f3f3] px-4 py-2.5 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8] disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" />
            <span>{decodingPhoto ? 'جار قراءة الباركود من الصورة...' : 'مسح من صورة / التقاط بالكاميرا'}</span>
          </button>
          {photoError && (
            <p role="alert" className="rounded-2xl bg-[#fdecea] px-3.5 py-2.5 text-xs text-[#b42318]">
              {photoError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

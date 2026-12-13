import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, SwitchCamera, X } from './HospIcons';
import { extractPairingCodeFromUrl, isValidPairingCode, normalizePairingCode } from './hospitalityLogic';

interface Props {
  onDetected: (code: string) => void;
  onClose: () => void;
}

/**
 * In-app live camera QR scanner using `jsqr` so Android tablets locked in Kiosk
 * mode can scan pairing QR codes without exiting to the external Camera app.
 */
export function QrScannerModal({ onDetected, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let lastScan = 0;

    const stopStream = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach(t => t.stop());
    };

    const parseCandidate = (raw: string): string | null => {
      const fromUrl = extractPairingCodeFromUrl(raw.trim());
      if (fromUrl) return fromUrl;
      const norm = normalizePairingCode(raw);
      return isValidPairingCode(norm) ? norm : null;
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
            const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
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
        setError('الكاميرا غير مدعومة في هذا المتصفح. اكتب الرمز المكون من 12 حرفا يدويا.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 960 }, height: { ideal: 720 } },
          audio: false,
        });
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
          setError('تعذر فتح الكاميرا. اسمح بصلاحية الكاميرا أو أدخل الرمز يدويا.');
        }
      }
    }

    void start();
    return () => {
      active = false;
      stopStream();
    };
  }, [facingMode, onDetected]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="مسح رمز QR">
      <div className="w-full max-w-lg overflow-hidden rounded-[24px] bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-lg font-semibold">
            <Camera className="h-5 w-5" />
            <span>وجّه الكاميرا نحو رمز QR</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFacingMode(m => (m === 'environment' ? 'user' : 'environment'))}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3.5 py-2 text-xs font-semibold"
            >
              <SwitchCamera className="h-4 w-4" />
              تبديل الكاميرا
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f3f3]"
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
            <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-48 w-48 rounded-3xl border-2 border-white/90" />
            </div>
            <canvas ref={canvasRef} className="hidden" />
          </div>
        )}
      </div>
    </div>
  );
}

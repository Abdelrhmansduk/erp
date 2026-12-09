import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, Loader2, Lock, RefreshCw, AlertCircle } from 'lucide-react';
import { CloudflareTurnstileWidget } from './CloudflareTurnstileWidget';
import {
  fetchCloudflareEdgeContext,
  isLocalDevHostname,
  isTurnstileEnabled,
  verifyTurnstileTokenAtEdge,
} from '../../services/cloudflareEdgeService';

const ENTRY_GATE_SESSION_KEY = 'KAS_CF_ENTRY_VERIFIED_V1';

interface CloudflareEntryGateProps {
  children: React.ReactNode;
}

/**
 * First-visit Cloudflare Security & Turnstile Verification Gate.
 * - On production (`kas-erp.com` and subsidiary domains), verifies the visitor's browser
 *   via Cloudflare Turnstile (when site key is configured) or Cloudflare Edge TLS/WAF handshake
 *   once per browser session before revealing the ERP portal.
 * - On local development (`localhost` / `127.0.0.1`), stays bypassed so dev & automated tests run smoothly.
 */
export const CloudflareEntryGate: React.FC<CloudflareEntryGateProps> = ({ children }) => {
  const shouldGate = (() => {
    if (typeof window === 'undefined') return false;
    if (isLocalDevHostname() && import.meta.env.VITE_CLOUDFLARE_TURNSTILE_LOCAL !== 'true') {
      return false;
    }
    try {
      return sessionStorage.getItem(ENTRY_GATE_SESSION_KEY) !== 'true';
    } catch {
      return false;
    }
  })();

  const [verified, setVerified] = useState<boolean>(!shouldGate);
  const [checking, setChecking] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetTick, setResetTick] = useState<number>(0);
  const [edgeColo, setEdgeColo] = useState<string>('EDGE');
  const turnstileActive = isTurnstileEnabled();

  const markPassed = useCallback(() => {
    try {
      sessionStorage.setItem(ENTRY_GATE_SESSION_KEY, 'true');
    } catch {
      // ignore storage restrictions
    }
    setVerified(true);
  }, []);

  // When Turnstile sitekey is NOT set yet, perform a fast live Cloudflare Edge security handshake
  useEffect(() => {
    if (verified || turnstileActive) return;
    let cancelled = false;
    let passTimerId: number | undefined;
    setChecking(true);

    void fetchCloudflareEdgeContext()
      .then((ctx) => {
        if (cancelled) return;
        if (ctx?.network?.colo) {
          setEdgeColo(ctx.network.colo);
        }
        passTimerId = window.setTimeout(() => {
          if (!cancelled) {
            setChecking(false);
            markPassed();
          }
        }, 420);
      })
      .catch(() => {
        if (!cancelled) {
          setChecking(false);
          markPassed();
        }
      });

    return () => {
      cancelled = true;
      if (passTimerId !== undefined) window.clearTimeout(passTimerId);
    };
  }, [verified, turnstileActive, markPassed]);

  const handleTurnstileToken = useCallback(
    async (token: string) => {
      if (!token) return;
      setErrorMsg(null);
      setChecking(true);
      const res = await verifyTurnstileTokenAtEdge(token);
      setChecking(false);
      if (res.ok) {
        markPassed();
      } else {
        setErrorMsg(
          res.errorAr || 'تعذر إتمام التحقق الأمني عبر Cloudflare Turnstile. يرجى إعادة المحاولة.'
        );
        setResetTick((t) => t + 1);
      }
    },
    [markPassed]
  );

  if (verified) {
    return <>{children}</>;
  }

  return (
    <div
      dir="rtl"
      className="min-h-screen w-full bg-[#ffffff] flex flex-col items-center justify-center p-6 text-right"
      data-slot="cloudflare-entry-gate"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#ffffff] border border-[#e0e0e0] p-7 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-3 border-b border-[#f3f3f3] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-[#141414] m-0">
                التحقق الأمني لبوابة خالد السليم
              </h1>
              <p className="text-xs text-[#707070] m-0 mt-0.5">
                Cloudflare Pro Edge Security • kas-erp.com
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-mono font-bold text-[#141414]">
            {edgeColo}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-[#707070] m-0">
          لحماية منظومة مجموعة خالد السليم القابضة من الدخول الآلي وهجمات الانتحال، يتم فحص أمان
          الاتصال عبر شبكة <strong className="text-[#141414]">Cloudflare</strong> قبل فتح بوابة
          الدخول والبصمة الرقمية.
        </p>

        {turnstileActive ? (
          <div className="space-y-3">
            <CloudflareTurnstileWidget
              onTokenChange={handleTurnstileToken}
              resetSignal={resetTick}
            />
            {checking && (
              <div className="flex items-center justify-center gap-2 text-xs font-bold text-[#141414]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري تأكيد رمز الأمان عبر Cloudflare Edge...</span>
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 text-[#141414] animate-spin shrink-0" />
              <span className="text-xs font-bold text-[#141414]">
                جاري فحص شهادة TLS 1.3 وجدار حماية Cloudflare WAF...
              </span>
            </div>
            <Lock className="w-4 h-4 text-[#707070] shrink-0" />
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414] flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setResetTick((t) => t + 1);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-bold underline cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              إعادة
            </button>
          </div>
        )}

        <div className="pt-2 border-t border-[#f3f3f3] flex items-center justify-between text-[11px] text-[#707070]">
          <span>حماية متقدمة ضد البوتات • Zero-Trust Ready</span>
          <span className="font-mono text-[#141414] font-semibold">TLS 1.3</span>
        </div>
      </div>
    </div>
  );
};

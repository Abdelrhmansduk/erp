import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  AlertCircle,
} from 'lucide-react';
import {
  computeRollingDesktopQrToken,
  confirmDesktopQrFromPhoneLanding,
  resolveDesktopQrScanOnPhone,
  type DesktopQrChallengeSession,
} from '../../services/officeDesktopAttendanceBridgeService';

export interface DeskQrPhoneScanPageProps {
  deskQrParam: string;
  onOpenPortal?: () => void;
}

export const DeskQrPhoneScanPage: React.FC<DeskQrPhoneScanPageProps> = ({
  deskQrParam,
  onOpenPortal,
}) => {
  const [loading, setLoading] = useState(true);
  const [errorAr, setErrorAr] = useState('');
  const [actionErrorAr, setActionErrorAr] = useState('');
  const [challenge, setChallenge] = useState<DesktopQrChallengeSession | null>(null);
  const [tickMs, setTickMs] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmedOk, setConfirmedOk] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const [camActive, setCamActive] = useState(false);

  const stopRearCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const loadScanChallenge = useCallback(async () => {
    setLoading(true);
    setErrorAr('');
    setActionErrorAr('');
    try {
      const res = await resolveDesktopQrScanOnPhone(deskQrParam);
      if (!isMountedRef.current) return;
      if (!res.ok || !res.challenge) {
        setChallenge(null);
        setErrorAr(res.reasonAr || 'تعذر التحقق من باركود كمبيوتر الشركة.');
      } else {
        setChallenge(res.challenge);
        if (res.challenge.status === 'VERIFIED') {
          setConfirmedOk(true);
        }
      }
    } catch {
      if (isMountedRef.current) {
        setErrorAr('حدث خطأ أثناء الاتصال بالخادم لقراءة بيانات الباركود.');
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [deskQrParam]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      stopRearCamera();
    };
  }, [stopRearCamera]);

  useEffect(() => {
    void loadScanChallenge();
  }, [loadScanChallenge]);

  useEffect(() => {
    const id = window.setInterval(() => setTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const liveToken = useMemo(() => {
    if (!challenge) return null;
    return computeRollingDesktopQrToken({
      challengeId: challenge.id,
      challengeSecret: challenge.challenge_secret,
      employeeKey: challenge.employee_key,
      nowMs: tickMs,
    });
  }, [challenge, tickMs]);

  const handleCopyCode = async () => {
    if (!liveToken?.postScanUnlockCode) return;
    setActionErrorAr('');
    try {
      if (!navigator.clipboard?.writeText) {
        setActionErrorAr('تعذر النسخ التلقائي — يرجى تحديد الكود ونسخه يدوياً.');
        return;
      }
      await navigator.clipboard.writeText(liveToken.postScanUnlockCode);
      if (!isMountedRef.current) return;
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        if (isMountedRef.current) {
          setCopied(false);
        }
      }, 1800);
    } catch {
      if (isMountedRef.current) {
        setActionErrorAr('تعذر نسخ الكود إلى الحافظة — يمكنك قراءته وإدخاله على الكمبيوتر.');
      }
    }
  };

  const handleStartRearCamera = async () => {
    setActionErrorAr('');
    stopRearCamera();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamActive(false);
        setActionErrorAr('كاميرا الهاتف غير متاحة في هذا المتصفح — يمكنك المتابعة وتأكيد الفتح مباشرة.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (!isMountedRef.current) {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      if (isMountedRef.current) {
        setCamActive(true);
      }
    } catch {
      if (isMountedRef.current) {
        setCamActive(false);
        setActionErrorAr('تعذر تشغيل كاميرا الهاتف (يرجى السماح بالصلاحية أو المتابعة بدون كاميرا).');
      }
    }
  };

  const handleConfirmUnlockComputer = async () => {
    if (!challenge || confirming) return;
    setConfirming(true);
    setActionErrorAr('');
    try {
      let snap: string | null = null;
      if (camActive && videoRef.current && videoRef.current.videoWidth > 0) {
        const c = document.createElement('canvas');
        c.width = 480;
        c.height = 270;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(videoRef.current, 0, 0, c.width, c.height);
          snap = c.toDataURL('image/jpeg', 0.75);
        }
      }
      const res = await confirmDesktopQrFromPhoneLanding({
        challenge,
        snapshotDataUrl: snap,
      });
      if (!isMountedRef.current) return;
      if (!res.ok) {
        setActionErrorAr(res.reasonAr || 'تعذر تأكيد الفتح من الهاتف.');
      } else {
        setConfirmedOk(true);
      }
    } catch {
      if (isMountedRef.current) {
        setActionErrorAr('حدث خطأ غير متوقع أثناء إرسال تأكيد فتح الكمبيوتر. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      if (isMountedRef.current) {
        setConfirming(false);
      }
    }
  };

  return (
    <div
      dir="rtl"
      data-slot="desk-qr-phone-scan-page"
      className="min-h-screen min-h-[100dvh] w-full bg-[#f7f7f7] text-[#141414] flex flex-col justify-between p-3 sm:p-6 overflow-y-auto"
    >
      <div className="w-full max-w-xl mx-auto my-auto bg-[#ffffff] border border-[#e0e0e0] rounded-[28px] overflow-x-hidden shrink-0">
        <div className="px-5 py-4 bg-[#141414] text-[#ffffff] flex items-center justify-between gap-3 rounded-t-[27px]">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[14px] bg-[#262626] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-[#ffffff]" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold m-0">
                تأكيد مسح باركود الحضور من الهاتف
              </h1>
              <p className="text-[11px] text-[#adadad] m-0">
                منظومة خالد السليم — التحقق المحلي والمطابقة الفورية بدون AI
              </p>
            </div>
          </div>
          <ShieldCheck className="w-5 h-5 text-[#ffffff] shrink-0" />
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {loading ? (
            <div className="py-12 text-center space-y-3">
              <RefreshCw className="w-7 h-7 mx-auto animate-spin text-[#141414]" />
              <p className="text-sm font-bold text-[#141414] m-0">
                جاري قراءة الباركود والتحقق من جلسة الكمبيوتر...
              </p>
            </div>
          ) : errorAr || !challenge || !liveToken ? (
            <div className="space-y-4">
              <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#141414] flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 shrink-0 text-[#141414] mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-bold text-[#141414]">تنبيه التحقق من الباركود</div>
                  <p className="text-xs text-[#525252] leading-relaxed m-0">
                    {errorAr || 'لم يتم العثور على جلسة باركود صالحة.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void loadScanChallenge()}
                  className="flex-1 h-11 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>إعادة فحص الباركود</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenPortal) {
                      onOpenPortal();
                      return;
                    }
                    let hasSession = false;
                    try {
                      hasSession =
                        typeof window !== 'undefined' &&
                        window.sessionStorage?.getItem('ALSULAIM_SESSION_AUTHENTICATED_V2') === 'true';
                    } catch {
                      hasSession = false;
                    }
                    window.location.assign(hasSession ? '/launcher' : '/login');
                  }}
                  className="h-11 px-4 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
                >
                  الانتقال للبوابة الرئيسية
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Verified Session Header */}
              <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <div className="text-[11px] font-semibold text-[#707070]">
                    جلسة كمبيوتر المكتب الممسوحة:
                  </div>
                  <div className="text-sm font-bold text-[#141414] mt-0.5">
                    {challenge.employee_name} • {challenge.company_id}
                  </div>
                  <div className="text-[11px] font-mono text-[#707070] mt-0.5">
                    {challenge.id} • IP: {challenge.desktop_ip}
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  {challenge.direction === 'CHECK_OUT' ? 'توثيق انصراف' : 'توثيق دخول'}
                </span>
              </div>

              {/* POST-SCAN ENTRY CODE BOX */}
              <div className="p-5 rounded-[22px] bg-[#ffffff] border-2 border-[#141414] text-center space-y-3">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-bold text-[#141414]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>تم مسح الباركود — أدخل هذا الكود على شاشة الكمبيوتر:</span>
                </div>

                <div
                  dir="ltr"
                  data-slot="phone-post-scan-entry-code"
                  className="py-3 px-5 rounded-[18px] bg-[#141414] text-[#ffffff] font-mono text-3xl sm:text-4xl font-bold tracking-[0.28em] select-all"
                >
                  {liveToken.postScanUnlockCode}
                </div>

                <div className="w-full h-1.5 rounded-full bg-[#e0e0e0] overflow-hidden">
                  <div
                    className="h-full bg-[#141414] transition-all duration-700"
                    style={{
                      width: `${Math.round((liveToken.secondsRemaining / 15) * 100)}%`,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                  <span className="text-[11px] text-[#707070] font-mono">
                    يتجدد الكود خلال {liveToken.secondsRemaining} ثانية
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="h-8 px-3.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'تم النسخ' : 'نسخ الكود'}</span>
                  </button>
                </div>
              </div>

              {actionErrorAr && (
                <div
                  role="alert"
                  className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#141414] text-xs text-[#141414] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#141414]" />
                  <span className="font-bold leading-relaxed">{actionErrorAr}</span>
                </div>
              )}

              {/* Optional quick rear camera capture + instant remote confirm */}
              {camActive && (
                <div className="rounded-[18px] overflow-hidden border border-[#e0e0e0] bg-[#141414] aspect-video">
                  <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                </div>
              )}

              {confirmedOk ? (
                <div className="p-4 rounded-[18px] bg-[#141414] text-[#ffffff] text-center space-y-1">
                  <div className="text-sm font-bold inline-flex items-center gap-1.5 justify-center">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>تم إرسال تأكيد الفتح — يُفتح النظام على الكمبيوتر الآن!</span>
                  </div>
                  <p className="text-[11px] text-[#adadad] m-0">
                    يمكنك أيضاً إدخال الكود ({liveToken.postScanUnlockCode}) يدوياً على الكمبيوتر.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {!camActive && (
                    <button
                      type="button"
                      onClick={() => void handleStartRearCamera()}
                      className="h-11 px-4 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>فتح كاميرا الهاتف (اختياري)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={confirming}
                    onClick={() => void handleConfirmUnlockComputer()}
                    className={`${
                      camActive ? 'sm:col-span-2' : ''
                    } h-11 px-4 rounded-full bg-[#141414] hover:bg-[#262626] disabled:opacity-60 text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer`}
                  >
                    <Monitor className="w-4 h-4" />
                    <span>
                      {confirming ? 'جاري فتح الكمبيوتر...' : 'تأكيد وفتح الكمبيوتر مباشرة'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DeskQrPhoneScanPage;

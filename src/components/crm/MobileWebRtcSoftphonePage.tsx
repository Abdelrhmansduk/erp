import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  Mic,
  MicOff,
  Volume2,
  ShieldCheck,
  Radio,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { normalizeSaudiMobile } from '../../services/recruitmentVoiceAgent';
import {
  ActiveWebrtcVoiceSession,
  fetchSoftphoneSession,
  formatCallDurationClock,
  hangupSoftphoneCall,
  pollSoftphoneInbox,
  startIncomingRingtone,
  startOutboundRingback,
  stopSoftphoneTones,
  unlockSoftphoneAudio,
  type WebrtcIncomingCallPayload,
} from '../../services/webrtcSoftphoneClient';

const COMPANY_OPTIONS: Array<{ code: string; nameAr: string }> = [
  { code: 'SAF', nameAr: 'شركة السفير الماسي للاستقدام' },
  { code: 'TOP', nameAr: 'شركة توباز للاستقدام' },
  { code: 'YAQ', nameAr: 'شركة ياقوت نجد للتأجير والتشغيل' },
  { code: 'DAR', nameAr: 'دار الرواد للإيواء ونقل الخدمات' },
];

interface Props {
  initialPhone?: string;
  initialCompanyId?: string;
}

export const MobileWebRtcSoftphonePage: React.FC<Props> = ({
  initialPhone = '0543389314',
  initialCompanyId = 'SAF',
}) => {
  const [phoneInput, setPhoneInput] = useState(initialPhone || '0543389314');
  const [companyId, setCompanyId] = useState(
    COMPANY_OPTIONS.some((c) => c.code === (initialCompanyId || '').toUpperCase())
      ? (initialCompanyId || 'SAF').toUpperCase()
      : 'SAF'
  );
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [erpOnline, setErpOnline] = useState(false);
  const [incomingCall, setIncomingCall] = useState<WebrtcIncomingCallPayload | null>(null);
  const [callStage, setCallStage] = useState<'idle' | 'dialing' | 'connected'>('idle');
  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const rtcRef = useRef<ActiveWebrtcVoiceSession | null>(null);
  const connectedAtRef = useRef<number | null>(null);

  const normalizedPhone = normalizeSaudiMobile(phoneInput);
  const currentCompanyName =
    COMPANY_OPTIONS.find((c) => c.code === companyId)?.nameAr || COMPANY_OPTIONS[0].nameAr;

  // Keep mobile screen awake while softphone is open
  useEffect(() => {
    let wakeLock: { release?: () => Promise<void> } | null = null;
    const acquireWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
        };
        if (document.visibilityState === 'visible' && nav.wakeLock) {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // WakeLock optional
      }
    };
    void acquireWakeLock();
    document.addEventListener('visibilitychange', acquireWakeLock);

    const onFirstGesture = () => {
      void unlockSoftphoneAudio().then((ok) => {
        if (ok) setAudioUnlocked(true);
      });
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true });

    return () => {
      document.removeEventListener('visibilitychange', acquireWakeLock);
      window.removeEventListener('pointerdown', onFirstGesture);
      void wakeLock?.release?.();
      stopSoftphoneTones();
      rtcRef.current?.dispose();
    };
  }, []);

  const cleanupCallLocal = useCallback((noticeText?: string) => {
    stopSoftphoneTones();
    rtcRef.current?.dispose();
    rtcRef.current = null;
    connectedAtRef.current = null;
    setActiveCallId(null);
    setIncomingCall(null);
    setCallStage('idle');
    setMuted(false);
    setElapsedSec(0);
    if (noticeText) setStatusNotice(noticeText);
  }, []);

  // Poll inbox for incoming calls from ERP desk & broadcast phone presence every 1.8s
  useEffect(() => {
    if (!normalizedPhone) return;
    let cancelled = false;

    const tick = async () => {
      const inbox = await pollSoftphoneInbox({
        role: 'phone',
        companyId,
        phone: normalizedPhone,
      });
      if (cancelled || !inbox) return;
      setErpOnline(Boolean(inbox.erpOnline));

      if (callStage === 'idle') {
        if (inbox.incomingCall) {
          setIncomingCall((prev) => {
            if (!prev || prev.callId !== inbox.incomingCall?.callId) {
              startIncomingRingtone();
            }
            return inbox.incomingCall;
          });
        } else {
          setIncomingCall((prev) => {
            if (prev) stopSoftphoneTones();
            return null;
          });
        }
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), 1800);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [callStage, companyId, normalizedPhone]);

  // Poll active call session state (`dialing` / `connected`) every 1.2s
  useEffect(() => {
    if (!activeCallId) return;
    let cancelled = false;

    const pollSession = async () => {
      const state = await fetchSoftphoneSession(activeCallId);
      if (cancelled || !state) return;

      if (rtcRef.current && state.answerSdp) {
        await rtcRef.current.applyRemoteAnswerAndCandidates(state);
      }

      if (state.status === 'connected' && callStage !== 'connected') {
        stopSoftphoneTones();
        connectedAtRef.current = state.connectedAtMs || Date.now();
        setCallStage('connected');
      } else if (state.status === 'ended') {
        cleanupCallLocal(
          state.endedReason === 'declined'
            ? 'تم رفض المكالمة أو انتهاؤها من الطرف الآخر.'
            : 'انتهت المكالمة الصوتية.'
        );
      }
    };

    void pollSession();
    const interval = window.setInterval(() => void pollSession(), 1200);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activeCallId, callStage, cleanupCallLocal]);

  // Live duration clock while connected
  useEffect(() => {
    if (callStage !== 'connected') return;
    const start = connectedAtRef.current || Date.now();
    connectedAtRef.current = start;
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [callStage]);

  const handleCallErpReception = async () => {
    if (!normalizedPhone) {
      setErrorMsg('يرجى إدخال رقم جوال سعودي صحيح (مثال: 0543389314).');
      return;
    }
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      const okAudio = await unlockSoftphoneAudio();
      if (okAudio) setAudioUnlocked(true);
      setCallStage('dialing');
      startOutboundRingback();

      const { session, targetOnline } = await ActiveWebrtcVoiceSession.startCaller({
        companyId,
        phone: normalizedPhone,
        direction: 'inbound',
        callerLabel: `جوال ${phoneInput.trim()}`,
        onRemoteConnected: () => {
          stopSoftphoneTones();
          if (!connectedAtRef.current) connectedAtRef.current = Date.now();
          setCallStage('connected');
        },
      });
      rtcRef.current = session;
      setActiveCallId(session.callId);
      if (!targetOnline) {
        setStatusNotice(
          'جار الرنين على شاشة الاستقبال في النظام... تأكد من فتح تبويب (الوكيل الصوتي الذكي) على الكمبيوتر.'
        );
      }
    } catch (err) {
      cleanupCallLocal();
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'تعذر الوصول للميكروفون. اسمح للمتصفح باستخدام الميكروفون ثم أعد المحاولة.'
      );
    }
  };

  const handleAnswerIncoming = async () => {
    if (!incomingCall) return;
    setErrorMsg(null);
    setStatusNotice(null);
    stopSoftphoneTones();
    try {
      const session = await ActiveWebrtcVoiceSession.answerIncoming({
        incoming: incomingCall,
        onRemoteConnected: () => {
          if (!connectedAtRef.current) connectedAtRef.current = Date.now();
          setCallStage('connected');
        },
      });
      rtcRef.current = session;
      connectedAtRef.current = Date.now();
      setActiveCallId(incomingCall.callId);
      setIncomingCall(null);
      setCallStage('connected');
    } catch (err) {
      cleanupCallLocal();
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر فتح الميكروفون للرد على المكالمة.'
      );
    }
  };

  const handleDeclineIncoming = async () => {
    if (!incomingCall) return;
    const cid = incomingCall.callId;
    cleanupCallLocal('تم رفض المكالمة الواردة.');
    await hangupSoftphoneCall(cid, 'declined');
  };

  const handleHangup = async () => {
    const cid = activeCallId;
    cleanupCallLocal('تم إنهاء المكالمة.');
    if (cid) {
      await hangupSoftphoneCall(cid, 'completed');
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    rtcRef.current?.setMuted(next);
  };

  return (
    <div
      className="min-h-screen bg-[#f3f3f3] text-[#141414] flex flex-col items-center justify-center p-4"
      dir="rtl"
    >
      <div className="w-full max-w-md rounded-[24px] bg-white border border-[#e0e0e0] p-6 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f3f3f3] text-xs font-bold text-[#141414]">
            <Radio className="w-3.5 h-3.5" />
            <span>الهاتف الصوتي المجاني المباشر (WebRTC)</span>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-[11px] font-bold ${
              erpOnline ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#707070]'
            }`}
          >
            {erpOnline ? 'شاشة الاستقبال متصلة' : 'بانتظار فتح شاشة الاستقبال'}
          </span>
        </div>

        <div>
          <h1 className="text-lg font-bold text-[#141414] m-0">
            مجموعة خالد السليم القابضة — خط الاتصال والاستقبال المجاني.
          </h1>
          <p className="text-xs text-[#707070] mt-1 mb-0 leading-relaxed">
            اتصال واستقبال صوتي ثنائي الاتجاه عالي الوضوح عبر الإنترنت مجاناً بالكامل دون أي رسوم شريحة أو مفاتيح اتصالات خارجية.
          </p>
        </div>

        {/* Audio Unlock Prompt for iOS Safari / Android */}
        {!audioUnlocked && callStage === 'idle' && !incomingCall && (
          <button
            type="button"
            onClick={() => {
              void unlockSoftphoneAudio().then(() => setAudioUnlocked(true));
            }}
            className="w-full py-2.5 px-4 rounded-2xl bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center justify-center gap-2 transition-colors"
          >
            <Volume2 className="w-4 h-4" />
            <span>اضغط هنا مرة واحدة لتفعيل جرس الرنين الصوتي على الجوال</span>
          </button>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-[#fdecea] text-[#b42318] text-xs font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusNotice && !errorMsg && (
          <div className="p-3.5 rounded-2xl bg-[#f3f3f3] text-[#141414] text-xs font-semibold flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusNotice}</span>
          </div>
        )}

        {/* Incoming Call Full Card */}
        {incomingCall && callStage === 'idle' && (
          <div className="p-5 rounded-[24px] bg-[#141414] text-white space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-white/15 flex items-center justify-center">
                <PhoneIncoming className="w-5 h-5 text-white animate-pulse" />
              </div>
              <div>
                <div className="text-[11px] text-[#adadad] font-semibold">
                  مكالمة صوتية واردة الآن من النظام
                </div>
                <div className="text-base font-bold">{currentCompanyName}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handleAnswerIncoming()}
                className="py-3 px-4 rounded-full bg-white text-[#141414] text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <PhoneCall className="w-4 h-4" />
                <span>رد على المكالمة</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeclineIncoming()}
                className="py-3 px-4 rounded-full bg-white/15 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <PhoneOff className="w-4 h-4" />
                <span>رفض</span>
              </button>
            </div>
          </div>
        )}

        {/* Active Call Controls (Dialing or Connected) */}
        {callStage !== 'idle' ? (
          <div className="p-6 rounded-[24px] bg-[#141414] text-white text-center space-y-4">
            <div className="text-xs text-[#adadad] font-semibold">
              {callStage === 'dialing' ? 'جار الرنين على موظف الاستقبال...' : 'مكالمة صوتية متصلة الآن'}
            </div>
            <div className="text-base font-bold">{currentCompanyName}</div>
            <div className="text-3xl font-mono font-bold tracking-wider">
              {callStage === 'connected' ? formatCallDurationClock(elapsedSec) : '•••'}
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleToggleMute}
                className={`py-3 px-5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
                  muted ? 'bg-white text-[#141414]' : 'bg-white/15 text-white'
                }`}
              >
                {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{muted ? 'إلغاء الكتم' : 'كتم الميكروفون'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleHangup()}
                className="py-3 px-6 rounded-full bg-[#b42318] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <PhoneOff className="w-4 h-4" />
                <span>إنهاء</span>
              </button>
            </div>
          </div>
        ) : (
          !incomingCall && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">
                  رقم جوالك المسجل للاستقبال والاتصال
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="0543389314"
                  className="w-full rounded-2xl bg-[#f0f0f0] py-3 px-4 text-sm font-bold text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">
                  الشركة / القسم المطلوب الاتصال به
                </label>
                <select
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                  className="w-full rounded-2xl bg-[#f0f0f0] py-3 px-4 text-xs font-bold text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  {COMPANY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.nameAr}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => void handleCallErpReception()}
                className="w-full py-3.5 px-5 rounded-full bg-[#141414] hover:bg-[#262626] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <PhoneCall className="w-4 h-4" />
                <span>اتصال صوتي مجاني بالنظام الآن</span>
              </button>

              <div className="p-3.5 rounded-2xl bg-[#f3f3f3] text-[11px] text-[#707070] leading-relaxed flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#141414] shrink-0 mt-0.5" />
                <span>
                  أبقِ هذه الصفحة مفتوحة على جوالك ({phoneInput || '0543389314'}) لتجربة <strong>الاستقبال</strong> أيضاً: بمجرد ضغط زر الاتصال المجاني من شاشة الكمبيوتر في النظام، سيرن جوالك هنا فوراً للتحدث مباشرة.
                </span>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
};

export default MobileWebRtcSoftphonePage;

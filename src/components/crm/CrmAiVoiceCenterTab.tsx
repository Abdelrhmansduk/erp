import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Send,
  ShieldCheck,
  Clock,
  BookmarkCheck,
  MessageCircle,
  UserCheck,
  Sparkles,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  QrCode,
  Radio,
  Smartphone,
} from 'lucide-react';
import {
  isAudioSpeaking,
  speakDynamicSpeech,
  stopAllAudio,
  subscribeAudioState,
} from '../../services/audioVoiceService';
import { buildPdplSafeCvAdCard, type CrmLead } from '../../services/crmMarketingEngine';
import { realErpDataStore } from '../../services/realErpDataStore';
import {
  buildSoftHoldPatch,
  buildWhatsAppCardsMessage,
  evaluateOutboundWindow,
  fetchVoiceGatewayStatus,
  handleUtterance,
  hashPhone,
  isDncBlocked,
  loadVoiceCenterData,
  normalizeSaudiMobile,
  persistCallOutcome,
  runLiveVoiceCallFlowTest,
  sendWhatsAppCvCardsViaCloudApi,
  startCall,
  triggerUnifonicOutboundCall,
  type AgentAction,
  type CallerLookupClient,
  type CallerLookupContract,
  type MatchableCv,
  type OutboundDialCandidate,
  type VoiceCallDirection,
  type VoiceCallFlowTestResponse,
  type VoiceCallSession,
  type VoiceCenterWorkspaceData,
  type VoiceGatewayStatusResponse,
} from '../../services/recruitmentVoiceAgent';
import { formatSaudiRiyal } from '../../utils/saudiRiyal';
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
import {
  enqueueGsmHangup,
  enqueueGsmOutboundCall,
  fetchGsmGatewayStatus,
  issueGsmGatewayPairingToken,
  type GsmGatewayStatusResponse,
} from '../../services/gsmAndroidGatewayClient';

interface CrmAiVoiceCenterTabProps {
  activeCompanyId: string;
  onWorkspaceMutated?: () => Promise<void> | void;
  onNotify: (
    title: string,
    message: string,
    type?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

interface BrowserSpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognitionInstance;

function getSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

const SIMULATOR_FALLBACK_CVS: MatchableCv[] = [
  {
    id: 'SIM-CV-101',
    company_id: 'SAF',
    cv_code: 'CV-SAF-101',
    maid_name: 'Maria Cruz',
    maid_name_ar: 'ماريا كروز',
    nationality: 'الفلبين',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    age: 31,
    salary: 1500,
    religion: 'مسلمة',
    experience_years: 5,
    skills: ['طبخ', 'رعاية أطفال', 'تنظيف'],
    arabic_stars: 4,
    english_stars: 5,
  },
  {
    id: 'SIM-CV-102',
    company_id: 'SAF',
    cv_code: 'CV-SAF-102',
    maid_name: 'Fatima Noor',
    maid_name_ar: 'فاطمة نور',
    nationality: 'الفلبين',
    job: 'مربية أطفال',
    type: 'استقدام',
    status: 'متاح',
    age: 29,
    salary: 1600,
    religion: 'مسلمة',
    experience_years: 4,
    skills: ['رعاية أطفال', 'طبخ', 'ترتيب'],
    arabic_stars: 4,
    english_stars: 5,
  },
  {
    id: 'SIM-CV-103',
    company_id: 'SAF',
    cv_code: 'CV-SAF-103',
    maid_name: 'Siti Rahma',
    maid_name_ar: 'سيتي رحمة',
    nationality: 'إندونيسيا',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    age: 33,
    salary: 1700,
    religion: 'مسلمة',
    experience_years: 6,
    skills: ['طبخ', 'رعاية مسنين', 'تنظيف'],
    arabic_stars: 5,
  },
  {
    id: 'SIM-CV-104',
    company_id: 'SAF',
    cv_code: 'CV-SAF-DRV1',
    maid_name: 'Rajesh Kumar',
    maid_name_ar: 'راجيش كومار',
    nationality: 'الهند',
    job: 'سائق خاص',
    type: 'استقدام',
    status: 'متاح',
    age: 35,
    salary: 1800,
    religion: 'مسلمة',
    experience_years: 7,
    skills: ['قيادة'],
    arabic_stars: 4,
  },
  {
    id: 'SIM-CV-105',
    company_id: 'YAQ',
    cv_code: 'CV-YAQ-201',
    maid_name: 'Amina Hassan',
    maid_name_ar: 'أمينة حسن',
    nationality: 'كينيا',
    job: 'عاملة منزلية',
    type: 'تأجير',
    status: 'متاح',
    age: 28,
    salary: 2600,
    religion: 'مسلمة',
    experience_years: 3,
    skills: ['تنظيف', 'طبخ'],
    arabic_stars: 3,
  },
];

const OUTCOME_LABELS_AR: Record<string, string> = {
  matched: 'تمت المطابقة والترشيح',
  soft_hold: 'حجز مبدئي (ساعتان)',
  transferred: 'تحويل دافئ لمستشار',
  info_only: 'استعلام عقود / معلومات',
  opt_out: 'طلب عدم اتصال (DNC)',
  no_match_waitlist: 'قائمة انتظار ذكية',
  abandoned: 'مكالمة غير مكتملة',
};

const QUICK_SCENARIOS: Array<{ label: string; utterance: string }> = [
  {
    label: 'عاملة فلبينية مسلمة + طبخ',
    utterance: 'أبي استقدام عاملة منزلية مسلمة من الفلبين تعرف تطبخ وخبرة ٤ سنوات وعندي تأشيرة جاهزة',
  },
  {
    label: 'سائق خاص (تبديل لفارس)',
    utterance: 'أحتاج استقدام سائق خاص من الهند خبرة بالخليج ويتكلم عربي',
  },
  {
    label: 'حجز الخيار الأول',
    utterance: 'ممتاز، احجز الأولى لو سمحت',
  },
  {
    label: 'تحويل لموظف المبيعات',
    utterance: 'حولني على موظف المبيعات لو سمحت',
  },
  {
    label: 'عدم الاتصال (DNC)',
    utterance: 'غير مهتم، لا تتصلون علي مرة ثانية',
  },
];

export const CrmAiVoiceCenterTab: React.FC<CrmAiVoiceCenterTabProps> = ({
  activeCompanyId,
  onWorkspaceMutated,
  onNotify,
}) => {
  const [workspace, setWorkspace] = useState<VoiceCenterWorkspaceData | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<VoiceGatewayStatusResponse | null>(null);
  const [bankCvs, setBankCvs] = useState<MatchableCv[]>([]);
  const [loading, setLoading] = useState(false);

  const [callerPhoneInput, setCallerPhoneInput] = useState('0543389314');
  const [direction, setDirection] = useState<VoiceCallDirection>('inbound');
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(() => isAudioSpeaking());
  const [isListeningMic, setIsListeningMic] = useState(false);

  const [activeSession, setActiveSession] = useState<VoiceCallSession | null>(null);
  const [collectedActions, setCollectedActions] = useState<AgentAction[]>([]);
  const [utteranceInput, setUtteranceInput] = useState('');
  const [savingCall, setSavingCall] = useState(false);
  const [testingE2e, setTestingE2e] = useState(false);
  const [e2eResult, setE2eResult] = useState<VoiceCallFlowTestResponse | null>(null);

  // Free Live Two-Way WebRTC Desk Softphone State
  const [phoneOnline, setPhoneOnline] = useState(false);
  const [incomingRtcCall, setIncomingRtcCall] = useState<WebrtcIncomingCallPayload | null>(null);
  const [rtcStage, setRtcStage] = useState<'idle' | 'dialing' | 'connected'>('idle');
  const [rtcCallId, setRtcCallId] = useState<string | null>(null);
  const [rtcMuted, setRtcMuted] = useState(false);
  const [rtcElapsedSec, setRtcElapsedSec] = useState(0);
  const [softphoneQrUrl, setSoftphoneQrUrl] = useState<string>('');
  const rtcSessionRef = useRef<ActiveWebrtcVoiceSession | null>(null);
  const rtcConnectedAtRef = useRef<number | null>(null);

  // Rooted / Universal Android GSM Gateway State
  const [gsmStatus, setGsmStatus] = useState<GsmGatewayStatusResponse | null>(null);
  const [gsmPairingCode, setGsmPairingCode] = useState<string | null>(null);
  const [gsmApkQrUrl, setGsmApkQrUrl] = useState<string>('');
  const [gsmTargetPhone, setGsmTargetPhone] = useState<string>('');
  const [gsmPersona, setGsmPersona] = useState<'faris' | 'noura'>('faris');
  const [gsmPcBridgeEnabled, setGsmPcBridgeEnabled] = useState<boolean>(true);
  const [activeGsmBridgeSid, setActiveGsmBridgeSid] = useState<string | null>(null);
  const bridgedSidRef = useRef<string | null>(null);
  const prevSpeakingRef = useRef<boolean>(false);
  const [gsmIssuingCode, setGsmIssuingCode] = useState(false);
  const [gsmDialing, setGsmDialing] = useState(false);

  const resolvedVoiceCompany = useMemo(() => {
    const upper = (activeCompanyId || '').trim().toUpperCase();
    return !upper || upper === 'ALL' || upper === 'KAS' ? 'SAF' : upper;
  }, [activeCompanyId]);

  const mobileSoftphoneLink = useMemo(() => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://kas-erp.com';
    const cleanDigits = callerPhoneInput.trim() || '0543389314';
    return `${origin}/call?phone=${encodeURIComponent(cleanDigits)}&company=${encodeURIComponent(resolvedVoiceCompany)}`;
  }, [callerPhoneInput, resolvedVoiceCompany]);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(mobileSoftphoneLink, { width: 168, margin: 1 })
      .then((url) => {
        if (active) setSoftphoneQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mobileSoftphoneLink]);

  const latestApkVer = gsmStatus?.latestApkVersion || '1.6.0';
  const apkDownloadLink = useMemo(() => {
    if (gsmStatus?.apkDownloadUrl) return gsmStatus.apkDownloadUrl;
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://kas-erp.com';
    return `${origin}/downloads/kas-ai-gsm-gateway.apk?v=1.6`;
  }, [gsmStatus?.apkDownloadUrl]);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(apkDownloadLink, { width: 168, margin: 1 })
      .then((url) => {
        if (active) setGsmApkQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [apkDownloadLink]);

  useEffect(() => {
    let cancelled = false;
    const pollGsm = async () => {
      const st = await fetchGsmGatewayStatus(resolvedVoiceCompany);
      if (!cancelled && st) setGsmStatus(st);
    };
    void pollGsm();
    const isActiveOrRinging =
      gsmStatus?.gateway?.callState && gsmStatus.gateway.callState !== 'IDLE';
    const intervalMs = isActiveOrRinging ? 1300 : 3200;
    const id = window.setInterval(() => void pollGsm(), intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [gsmStatus?.gateway?.callState, resolvedVoiceCompany]);

  const handleIssueGsmPairingCode = useCallback(async () => {
    setGsmIssuingCode(true);
    try {
      const res = await issueGsmGatewayPairingToken({
        companyId: resolvedVoiceCompany,
        simPhone: '0543389314',
      });
      if (res.ok && res.pairingCode) {
        setGsmPairingCode(res.pairingCode);
        onNotify(
          'تم إصدار رمز ربط الهاتف المروت',
          `أدخل الرمز (${res.pairingCode}) في تطبيق المقسم على الهاتف المروت لربطه بشركة ${resolvedVoiceCompany}.`,
          'success'
        );
      } else {
        onNotify('تعذر إصدار رمز الربط', res.error || 'تحقق من جلستك السحابية.', 'warning');
      }
    } finally {
      setGsmIssuingCode(false);
    }
  }, [onNotify, resolvedVoiceCompany]);

  const handleEnqueueGsmSimCall = useCallback(async () => {
    const rawTarget = gsmTargetPhone.trim() || callerPhoneInput.trim();
    const normalized = normalizeSaudiMobile(rawTarget);
    if (!normalized) {
      onNotify('رقم العميل غير صالح', 'اكتب رقم جوال آخر (غير رقم شريحة المقسم نفسها) بصيغة 05XXXXXXXX.', 'warning');
      return;
    }
    setGsmDialing(true);
    try {
      await unlockSoftphoneAudio().catch(() => {});
      const res = await enqueueGsmOutboundCall({
        companyId: resolvedVoiceCompany,
        phone: normalized,
        persona: gsmPersona,
      });
      if (res.ok) {
        onNotify(
          res.gatewayOnline ? 'يرن الآن لدى العميل — بانتظار فتح الخط' : 'تم إدراج المكالمة في طابور الهاتف',
          gsmPcBridgeEnabled
            ? `هاتف المقسم يتصل الآن بالعميل — فور فتح العميل للخط سيتحدث (${gsmPersona === 'faris' ? 'فارس' : 'نورة'}) تلقائيا من سماعة هذا الكمبيوتر ليصل صوته للعميل بوضوح تام (ضع الهاتف بجانب سماعة الكمبيوتر).`
            : res.messageAr || 'تم إرسال الأمر لبوابة الشريحة.',
          res.gatewayOnline ? 'success' : 'info'
        );
        const st = await fetchGsmGatewayStatus(resolvedVoiceCompany);
        if (st) setGsmStatus(st);
      } else {
        onNotify('تعذر إرسال أمر الاتصال', res.messageAr || 'حدث خطأ.', 'warning');
      }
    } finally {
      setGsmDialing(false);
    }
  }, [callerPhoneInput, gsmPcBridgeEnabled, gsmPersona, gsmTargetPhone, onNotify, resolvedVoiceCompany]);

  const cleanupErpRtcCall = useCallback(() => {
    stopSoftphoneTones();
    rtcSessionRef.current?.dispose();
    rtcSessionRef.current = null;
    rtcConnectedAtRef.current = null;
    setRtcCallId(null);
    setIncomingRtcCall(null);
    setRtcStage('idle');
    setRtcMuted(false);
    setRtcElapsedSec(0);
  }, []);

  useEffect(() => {
    return () => {
      stopSoftphoneTones();
      rtcSessionRef.current?.dispose();
    };
  }, []);

  // Poll incoming calls from Mobile Softphone & check if 0543389314 is online
  useEffect(() => {
    let cancelled = false;
    const normWatch = normalizeSaudiMobile(callerPhoneInput) || '0543389314';

    const pollErpInbox = async () => {
      const inbox = await pollSoftphoneInbox({
        role: 'erp',
        companyId: resolvedVoiceCompany,
        phone: normWatch,
      });
      if (cancelled || !inbox) return;
      setPhoneOnline(Boolean(inbox.phoneOnline));

      if (rtcStage === 'idle') {
        if (inbox.incomingCall) {
          setIncomingRtcCall((prev) => {
            if (!prev || prev.callId !== inbox.incomingCall?.callId) {
              startIncomingRingtone();
            }
            return inbox.incomingCall;
          });
        } else {
          setIncomingRtcCall((prev) => {
            if (prev) stopSoftphoneTones();
            return null;
          });
        }
      }
    };

    void pollErpInbox();
    const timer = window.setInterval(() => void pollErpInbox(), 1800);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [callerPhoneInput, resolvedVoiceCompany, rtcStage]);

  const refreshCenter = useCallback(async () => {
    setLoading(true);
    try {
      const [centerData, cvsRows, gwStatus] = await Promise.all([
        loadVoiceCenterData(activeCompanyId),
        realErpDataStore.getRecords<MatchableCv>('cvs', []),
        fetchVoiceGatewayStatus(),
      ]);
      setWorkspace(centerData);
      setBankCvs(cvsRows);
      setGatewayStatus(gwStatus);
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId]);

  useEffect(() => {
    void refreshCenter();
  }, [refreshCenter]);

  // Poll active WebRTC call state
  useEffect(() => {
    if (!rtcCallId) return;
    let cancelled = false;

    const tick = async () => {
      const state = await fetchSoftphoneSession(rtcCallId);
      if (cancelled || !state) return;

      if (rtcSessionRef.current && state.answerSdp) {
        await rtcSessionRef.current.applyRemoteAnswerAndCandidates(state);
      }
      if (state.status === 'connected' && rtcStage !== 'connected') {
        stopSoftphoneTones();
        rtcConnectedAtRef.current = state.connectedAtMs || Date.now();
        setRtcStage('connected');
      } else if (state.status === 'ended') {
        cleanupErpRtcCall();
        void refreshCenter();
        onNotify(
          'انتهت المكالمة الصوتية الحية',
          state.endedReason === 'declined'
            ? 'تم اعتذار أو رفض المكالمة من الجوال.'
            : 'انتهت المكالمة وتم توثيقها مجانا في سجل المكالمات.',
          'info'
        );
      }
    };

    void tick();
    const id = window.setInterval(() => void tick(), 1200);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [cleanupErpRtcCall, onNotify, refreshCenter, rtcCallId, rtcStage]);

  useEffect(() => {
    if (rtcStage !== 'connected') return;
    const started = rtcConnectedAtRef.current || Date.now();
    rtcConnectedAtRef.current = started;
    const id = window.setInterval(() => {
      setRtcElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [rtcStage]);

  const handleStartFreeWebrtcOutbound = useCallback(async () => {
    const normalized = normalizeSaudiMobile(callerPhoneInput);
    if (!normalized) {
      onNotify('رقم جوال غير صالح', 'يرجى إدخال رقم سعودي صحيح بصيغة 05XXXXXXXX.', 'warning');
      return;
    }
    stopAllAudio();
    try {
      await unlockSoftphoneAudio();
      setRtcStage('dialing');
      startOutboundRingback();
      const { session, targetOnline, phoneMasked } = await ActiveWebrtcVoiceSession.startCaller({
        companyId: resolvedVoiceCompany,
        phone: normalized,
        direction: 'outbound',
        callerLabel: `استقبال ${resolvedVoiceCompany}`,
        onRemoteConnected: () => {
          stopSoftphoneTones();
          if (!rtcConnectedAtRef.current) rtcConnectedAtRef.current = Date.now();
          setRtcStage('connected');
        },
      });
      rtcSessionRef.current = session;
      setRtcCallId(session.callId);
      onNotify(
        targetOnline ? 'يرن الآن على جوال العميل' : 'بانتظار فتح رابط الهاتف على الجوال',
        targetOnline
          ? `جوال (${phoneMasked}) يرن الآن صوتيا — اقبل المكالمة من شاشة الجوال للتحدث.`
          : `افتح رابط الهاتف المجاني أو امسح رمز QR من الجوال (${callerPhoneInput}) ليستقبل الرنين فورا.`,
        targetOnline ? 'success' : 'info'
      );
    } catch (err) {
      cleanupErpRtcCall();
      onNotify(
        'تعذر بدء المكالمة الصوتية',
        err instanceof Error ? err.message : 'تأكد من السماح للمتصفح باستخدام الميكروفون.',
        'error'
      );
    }
  }, [callerPhoneInput, cleanupErpRtcCall, onNotify, resolvedVoiceCompany]);

  const handleAnswerFreeWebrtcInbound = useCallback(async () => {
    if (!incomingRtcCall) return;
    stopAllAudio();
    stopSoftphoneTones();
    try {
      const session = await ActiveWebrtcVoiceSession.answerIncoming({
        incoming: incomingRtcCall,
        onRemoteConnected: () => {
          if (!rtcConnectedAtRef.current) rtcConnectedAtRef.current = Date.now();
          setRtcStage('connected');
        },
      });
      rtcSessionRef.current = session;
      rtcConnectedAtRef.current = Date.now();
      setRtcCallId(incomingRtcCall.callId);
      setIncomingRtcCall(null);
      setRtcStage('connected');
    } catch (err) {
      cleanupErpRtcCall();
      onNotify(
        'تعذر الرد على المكالمة',
        err instanceof Error ? err.message : 'تأكد من السماح للمتصفح باستخدام الميكروفون.',
        'error'
      );
    }
  }, [cleanupErpRtcCall, incomingRtcCall, onNotify]);

  const handleDeclineFreeWebrtcInbound = useCallback(async () => {
    if (!incomingRtcCall) return;
    const cid = incomingRtcCall.callId;
    cleanupErpRtcCall();
    await hangupSoftphoneCall(cid, 'declined');
    void refreshCenter();
  }, [cleanupErpRtcCall, incomingRtcCall, refreshCenter]);

  const handleHangupFreeWebrtc = useCallback(async () => {
    const cid = rtcCallId;
    cleanupErpRtcCall();
    if (cid) {
      await hangupSoftphoneCall(cid, 'completed');
      void refreshCenter();
    }
  }, [cleanupErpRtcCall, refreshCenter, rtcCallId]);

  const handleToggleRtcMute = useCallback(() => {
    setRtcMuted((prev) => {
      const next = !prev;
      rtcSessionRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const recognitionRef = useRef<BrowserSpeechRecognitionInstance | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const outboundWindow = useMemo(() => evaluateOutboundWindow(new Date()), []);

  useEffect(() => {
    const unsub = subscribeAudioState((speaking) => setIsSpeaking(speaking));
    return () => {
      unsub();
      stopAllAudio();
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeSession?.turns.length]);

  const effectiveCvs = useMemo(() => {
    if (bankCvs.length > 0) return bankCvs;
    const targetComp =
      activeCompanyId && activeCompanyId !== 'all' ? activeCompanyId.toUpperCase() : 'SAF';
    return SIMULATOR_FALLBACK_CVS.map((cv) =>
      cv.company_id === 'YAQ' && targetComp === 'YAQ'
        ? cv
        : { ...cv, company_id: targetComp === 'KAS' ? 'SAF' : targetComp }
    );
  }, [bankCvs, activeCompanyId]);

  const speakIfEnabled = useCallback(
    (text: string, persona: 'faris' | 'noura') => {
      if (!voiceOutputEnabled) return;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
        setIsListeningMic(false);
      }
      void speakDynamicSpeech(text, persona);
    },
    [voiceOutputEnabled]
  );

  const handleStartCall = useCallback(
    async (
      overridePhone?: string,
      overrideDirection?: VoiceCallDirection,
      campaignHintAr?: string,
      overridePersona?: 'faris' | 'noura',
      skipTimeGuard?: boolean
    ) => {
      const targetPhone = overridePhone ?? callerPhoneInput;
      const targetDir = overrideDirection ?? direction;
      const normalized = normalizeSaudiMobile(targetPhone) || '+966500000000';

      if (targetDir === 'outbound' && !skipTimeGuard) {
        const winVerdict = evaluateOutboundWindow(new Date());
        if (!winVerdict.allowed) {
          onNotify('موقوف نظامياً (CST)', winVerdict.reasonAr, 'error');
          return;
        }
        const pHash = await hashPhone(normalized);
        if (workspace && isDncBlocked(pHash, workspace.dncHashSet)) {
          onNotify(
            'رقم مدرج في قائمة عدم الإزعاج (DNC)',
            'لا يمكن إجراء اتصال تسويقي صادر لهذا الرقم التزاماً بنظام حماية البيانات الشخصية.',
            'error'
          );
          return;
        }
      }

      const [clients, contracts, leads] = await Promise.all([
        realErpDataStore.getRecords<CallerLookupClient>('clients', []),
        realErpDataStore.getRecords<CallerLookupContract>('contracts', []),
        realErpDataStore.getRecords<CrmLead>('crm_leads', []),
      ]);

      const resolvedCompany =
        activeCompanyId === 'all' || activeCompanyId.toUpperCase() === 'KAS'
          ? 'SAF'
          : activeCompanyId.toUpperCase();

      const { session, greetingAr } = startCall({
        companyId: resolvedCompany,
        callerPhone: normalized,
        direction: targetDir,
        campaignHintAr,
        data: { clients, contracts, leads },
      });

      const finalPersona = overridePersona || session.persona;
      const adjustedGreeting =
        finalPersona === 'faris'
          ? greetingAr
              .replace(/معك المساعدة الذكية نورة/g, 'معك المستشار الذكي فارس')
              .replace(/معك نورة/g, 'معك فارس')
          : greetingAr
              .replace(/معك المستشار الذكي فارس/g, 'معك المساعدة الذكية نورة')
              .replace(/معك فارس/g, 'معك نورة');

      const adjustedTurns = session.turns.map((t, idx) =>
        idx === 0 ? { ...t, text: adjustedGreeting } : t
      );
      const finalSession: VoiceCallSession = {
        ...session,
        persona: finalPersona,
        turns: adjustedTurns,
      };

      setCallerPhoneInput(normalized);
      setDirection(targetDir);
      setActiveSession(finalSession);
      setCollectedActions([]);
      setVoiceOutputEnabled(true);
      speakDynamicSpeech(adjustedGreeting, finalPersona);
    },
    [activeCompanyId, callerPhoneInput, direction, onNotify, workspace]
  );

  const submitCallerUtterance = useCallback(
    (rawText: string) => {
      if (!activeSession) return;
      const trimmed = rawText.trim();
      if (!trimmed) return;

      const { session: nextSession, replyAr, actions } = handleUtterance(
        activeSession,
        trimmed,
        effectiveCvs
      );

      setActiveSession(nextSession);
      setCollectedActions((prev) => [...prev, ...actions]);
      setUtteranceInput('');
      speakIfEnabled(replyAr, nextSession.persona);
    },
    [activeSession, effectiveCvs, speakIfEnabled]
  );

  const handleToggleMic = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || !activeSession) return;

    if (isListeningMic && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListeningMic(false);
      return;
    }

    stopAllAudio();
    const rec = new Ctor();
    rec.lang = 'ar-SA';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript.trim()) {
        submitCallerUtterance(transcript);
      }
    };
    rec.onerror = () => setIsListeningMic(false);
    rec.onend = () => setIsListeningMic(false);
    recognitionRef.current = rec;
    setIsListeningMic(true);
    rec.start();
  }, [activeSession, isListeningMic, submitCallerUtterance]);

  const handleManualSoftHold = useCallback(
    async (cv: MatchableCv) => {
      if (!activeSession) return;
      const label = `${activeSession.persona === 'faris' ? 'فارس' : 'نورة'} AI (${activeSession.callerPhoneMasked})`;
      const patch = buildSoftHoldPatch(cv.id, label, 2);
      if (bankCvs.some((r) => r.id === cv.id)) {
        await realErpDataStore.updateRecord<MatchableCv>('cvs', cv.id, patch);
      }
      const holdAction: AgentAction = {
        type: 'soft_hold',
        cvId: cv.id,
        cvCode: cv.cv_code ?? undefined,
      };
      setActiveSession((prev) =>
        prev ? { ...prev, heldCvId: cv.id, outcome: 'soft_hold' } : prev
      );
      setCollectedActions((prev) => [...prev, holdAction, { type: 'create_or_update_lead' }]);
      onNotify(
        'تم تثبيت الحجز المبدئي (ساعتان)',
        `تم قفل السيرة الذاتية (${cv.cv_code || cv.id}) مؤقتاً لمدة ساعتين لصالح المتصل.`,
        'success'
      );
    },
    [activeSession, bankCvs, onNotify]
  );

  const handleEndAndPersistCall = useCallback(async () => {
    if (bridgedSidRef.current) {
      bridgedSidRef.current = null;
      setActiveGsmBridgeSid(null);
      void enqueueGsmHangup(resolvedVoiceCompany);
    }
    if (!activeSession) return;
    setSavingCall(true);
    stopAllAudio();
    try {
      const finalizedSession: VoiceCallSession = {
        ...activeSession,
        endedAtIso: activeSession.endedAtIso || new Date().toISOString(),
      };
      await persistCallOutcome(
        finalizedSession,
        finalizedSession.latestMatches,
        collectedActions
      );
      setActiveSession(null);
      setCollectedActions([]);
      await refreshCenter();
      await onWorkspaceMutated?.();
      onNotify(
        'تم توثيق المكالمة وتحديث خط الأنابيب',
        'حُفظ سجل المكالمة المعالج بـ PDPL وتم تحديث الفرصة البيعية في الـ CRM.',
        'success'
      );
    } finally {
      setSavingCall(false);
    }
  }, [activeSession, collectedActions, onNotify, onWorkspaceMutated, refreshCenter, resolvedVoiceCompany]);

  const startBridgeMicListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || !activeSession || !bridgedSidRef.current) return;
    if (isAudioSpeaking() || isListeningMic) return;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    const rec = new Ctor();
    rec.lang = 'ar-SA';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript.trim()) {
        submitCallerUtterance(transcript);
      }
    };
    rec.onerror = () => setIsListeningMic(false);
    rec.onend = () => {
      setIsListeningMic(false);
      // Re-arm listening while GSM call remains IN_CALL and assistant is not speaking
      window.setTimeout(() => {
        if (bridgedSidRef.current && !isAudioSpeaking()) {
          startBridgeMicListening();
        }
      }, 650);
    };
    recognitionRef.current = rec;
    setIsListeningMic(true);
    try {
      rec.start();
    } catch {
      setIsListeningMic(false);
    }
  }, [activeSession, isListeningMic, submitCallerUtterance]);

  // Auto-Bridge Hook 1: Start Faris/Noura from PC speaker the exact moment customer answers (`IN_CALL`), and auto-save on hangup (`IDLE`)
  useEffect(() => {
    if (!gsmPcBridgeEnabled) return;
    const callSt = gsmStatus?.gateway?.callState || 'IDLE';
    const liveCall = gsmStatus?.gateway?.activeCall;

    if (callSt === 'IN_CALL') {
      const sid = liveCall?.callSid || `GSM-LIVE-${gsmStatus?.gateway?.lastSeenMs || 'active'}`;
      if (bridgedSidRef.current !== sid) {
        bridgedSidRef.current = sid;
        setActiveGsmBridgeSid(sid);
        const remoteNum =
          liveCall?.remotePhone ||
          gsmTargetPhone.trim() ||
          callerPhoneInput.trim() ||
          '0500000000';
        const dir: VoiceCallDirection =
          liveCall?.direction === 'outbound' ? 'outbound' : 'inbound';
        void handleStartCall(remoteNum, dir, undefined, gsmPersona, true);
      }
    } else if (callSt === 'IDLE' && bridgedSidRef.current) {
      bridgedSidRef.current = null;
      setActiveGsmBridgeSid(null);
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListeningMic(false);
      stopAllAudio();
      if (activeSession) {
        void handleEndAndPersistCall();
      }
    }
  }, [
    activeSession,
    callerPhoneInput,
    gsmPcBridgeEnabled,
    gsmPersona,
    gsmStatus?.gateway?.activeCall,
    gsmStatus?.gateway?.callState,
    gsmStatus?.gateway?.lastSeenMs,
    gsmTargetPhone,
    handleEndAndPersistCall,
    handleStartCall,
  ]);

  // Auto-Bridge Hook 2: Automatically switch to listening to the customer whenever Faris/Noura finishes speaking
  useEffect(() => {
    const wasSpeaking = prevSpeakingRef.current;
    prevSpeakingRef.current = isSpeaking;
    if (wasSpeaking && !isSpeaking && bridgedSidRef.current && gsmPcBridgeEnabled && activeSession) {
      const t = window.setTimeout(() => {
        if (bridgedSidRef.current && !isAudioSpeaking()) {
          startBridgeMicListening();
        }
      }, 420);
      return () => window.clearTimeout(t);
    }
  }, [activeSession, gsmPcBridgeEnabled, isSpeaking, startBridgeMicListening]);

  const canSendWhatsApp = useMemo(() => {
    if (!activeSession) return false;
    if (activeSession.outcome === 'opt_out') return false;
    if (activeSession.callerProfile.marketingConsent === false) return false;
    return Boolean(activeSession.callerPhoneNormalized);
  }, [activeSession]);

  const handleOpenWhatsAppCards = useCallback(async () => {
    if (!activeSession || !activeSession.callerPhoneNormalized) return;
    const pHash = await hashPhone(activeSession.callerPhoneNormalized);
    if (workspace && isDncBlocked(pHash, workspace.dncHashSet)) {
      onNotify(
        'موقوف بموجب PDPL / DNC',
        'العميل مدرج في قائمة عدم الاتصال ولا يمكن إرسال رسائل تسويقية له.',
        'error'
      );
      return;
    }

    if (gatewayStatus?.whatsappCloudConfigured) {
      const cloudOut = await sendWhatsAppCvCardsViaCloudApi({
        companyId: activeSession.companyId,
        phone: activeSession.callerPhoneNormalized,
        matches: activeSession.latestMatches,
      });
      if (cloudOut.ok) {
        onNotify(
          'تم الإرسال عبر WhatsApp Cloud API',
          `أُرسلت بطاقات السير الذاتية الآمنة مباشرة إلى ${cloudOut.recipientMasked || activeSession.callerPhoneMasked}.`,
          'success'
        );
        return;
      }
    }

    const digits = activeSession.callerPhoneNormalized.replace(/^\+/, '');
    const msg = buildWhatsAppCardsMessage(
      activeSession.latestMatches,
      activeSession.companyId
    );
    const url = `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }, [activeSession, gatewayStatus?.whatsappCloudConfigured, onNotify, workspace]);

  const handleDialFromOutboundQueue = useCallback(
    (item: OutboundDialCandidate) => {
      void handleStartCall(item.phone, 'outbound', item.reasonAr);
    },
    [handleStartCall]
  );

  const handleLiveUnifonicDial = useCallback(
    async (item: OutboundDialCandidate) => {
      const res = await triggerUnifonicOutboundCall({
        companyId: item.companyId,
        phone: item.phone,
        leadId: item.leadId,
      });
      if (res.ok) {
        onNotify(
          'تم إطلاق مكالمة Unifonic الصوتية الحية',
          `رقم المكالمة (${res.callSid}) قيد الرنين الآن للعميل ${item.displayName}.`,
          'success'
        );
        void refreshCenter();
      } else {
        onNotify(
          'تنبيه بوابة Unifonic Voice',
          res.messageAr || 'تعذر إطلاق المكالمة عبر بوابة Unifonic.',
          res.code === 'UNIFONIC_NOT_CONFIGURED' ? 'info' : 'warning'
        );
      }
    },
    [onNotify, refreshCenter]
  );

  const handleDirectInputUnifonicDial = useCallback(async () => {
    const normalized = normalizeSaudiMobile(callerPhoneInput);
    if (!normalized) {
      onNotify('رقم جوال غير صالح', 'يرجى إدخال رقم سعودي صحيح بصيغة 05XXXXXXXX.', 'warning');
      return;
    }
    const resolvedCompany =
      activeCompanyId === 'all' || activeCompanyId.toUpperCase() === 'KAS'
        ? 'SAF'
        : activeCompanyId.toUpperCase();
    const res = await triggerUnifonicOutboundCall({
      companyId: resolvedCompany,
      phone: normalized,
    });
    if (res.ok) {
      onNotify(
        'تم إطلاق مكالمة Unifonic الصوتية الحية',
        `رقم المكالمة (${res.callSid}) قيد الرنين الآن للرقم ${res.callerPhoneMasked || normalized}.`,
        'success'
      );
      void refreshCenter();
    } else {
      onNotify(
        'حالة الاتصال الشبكي (Unifonic Voice)',
        res.messageAr || 'تعذر إطلاق المكالمة الشبكية.',
        res.code === 'UNIFONIC_NOT_CONFIGURED' ? 'info' : 'warning'
      );
    }
  }, [activeCompanyId, callerPhoneInput, onNotify, refreshCenter]);

  const handleRunCloudE2eTest = useCallback(async () => {
    const normalized = normalizeSaudiMobile(callerPhoneInput);
    if (!normalized) {
      onNotify('رقم جوال غير صالح', 'يرجى إدخال رقم سعودي صحيح بصيغة 05XXXXXXXX.', 'warning');
      return;
    }
    const resolvedCompany =
      activeCompanyId === 'all' || activeCompanyId.toUpperCase() === 'KAS'
        ? 'SAF'
        : activeCompanyId.toUpperCase();
    setTestingE2e(true);
    try {
      const res = await runLiveVoiceCallFlowTest({
        companyId: resolvedCompany,
        phone: normalized,
      });
      setE2eResult(res);
      if (res.ok && res.inboundTest) {
        speakIfEnabled(res.inboundTest.greetingAr, res.inboundTest.persona);
        await refreshCenter();
        await onWorkspaceMutated?.();
        onNotify(
          'اكتمل اختبار الاتصال والاستقبال السحابي',
          `تم فحص الاستقبال والاتصال الصادر وتوثيق السجل للرقم (${res.phoneMasked || normalized}).`,
          'success'
        );
      } else {
        onNotify(
          'تنبيه فحص الاتصال السحابي',
          res.messageAr || res.error || 'تعذر إتمام الفحص السحابي.',
          'warning'
        );
      }
    } finally {
      setTestingE2e(false);
    }
  }, [activeCompanyId, callerPhoneInput, onNotify, onWorkspaceMutated, refreshCenter, speakIfEnabled]);

  const copyWebhookUrl = useCallback(
    (urlText: string, labelAr: string) => {
      void navigator.clipboard?.writeText(urlText);
      onNotify('تم نسخ رابط الـ Webhook', `تم نسخ رابط (${labelAr}) للحافظة.`, 'info');
    },
    [onNotify]
  );

  const kpis = workspace?.kpis;

  if ((activeCompanyId || '').trim().toUpperCase() === 'KAS') {
    return (
      <div className="p-6 rounded-[24px] bg-white border border-[#e0e0e0] space-y-2" dir="rtl">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#141414]" />
          <span>عزل الكيانات — شركة كاس للتجارة والمنافسات (KAS)</span>
        </div>
        <h2 className="text-base font-bold text-[#141414] m-0">
          وكيل الاستقدام الصوتي ومطابقة سير العمالة غير مرتبط بشركة كاس للتجارة
        </h2>
        <p className="text-xs text-[#707070] m-0 leading-relaxed">
          شركة كاس للتجارة نظام تجاري مستقل تماماً (معارض تجارية، قطاع الأميال، منافسات اعتماد، ومستودعات WMS)، ولا تُعرض بداخله أي بيانات أو سير ذاتية خاصة بشركات الاستقدام.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header & CST Compliance Banner */}
      <div className="p-6 rounded-[24px] bg-white border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-bold text-[#141414] mb-2">
            <PhoneCall className="w-3.5 h-3.5" />
            <span>وكيل الاستقدام الصوتي المزدوج (نورة & فارس)</span>
            <span className="px-2 py-0.5 rounded-full bg-[#0066ff] text-white text-[10px]">
              AI VOICE 2026
            </span>
          </div>
          <h2 className="text-lg font-bold text-[#141414] m-0">
            مركز الاتصال الذكي للاستقبال وجلب العملاء ومطابقة السير الذاتية.
          </h2>
          <p className="text-xs text-[#707070] mt-1 mb-0">
            رد آلي على مدار الساعة، اتصال فوري بعملاء الإعلانات (Speed-to-Lead &lt; 60s)، ومطابقة موزونة (0–100) مع حجز مبدئي ذري وامتثال كامل لضوابط CST وPDPL.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 border ${
              outboundWindow.allowed
                ? 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                : 'bg-[#141414] text-white border-[#141414]'
            }`}
          >
            {outboundWindow.allowed ? (
              <ShieldCheck className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
            <span>
              {outboundWindow.allowed
                ? 'نافذة الاتصال الصادر (CST): مسموح الآن'
                : 'نافذة الاتصال الصادر (CST): موقوف حالياً'}
            </span>
          </span>

          <button
            type="button"
            aria-label="تحديث بيانات مركز الاتصال الذكي"
            onClick={() => void refreshCenter()}
            className="px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* Universal Android GSM SIM AI Gateway Hub (Works on ANY Android 8-15 Phone) */}
      <div className="p-6 rounded-[24px] bg-white border-2 border-[#141414] space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#141414] text-white text-[11px] font-bold">
              <Smartphone className="w-3.5 h-3.5" />
              <span>تطبيق مقسم الأندرويد الشامل (Universal Android APK v{latestApkVer} — يعمل على أي جهاز أندرويد)</span>
            </div>
            <h3 className="text-base font-bold text-[#141414] m-0 pt-1">
              حوّل أي هاتف أندرويد (Android 8 إلى Android 15 — من أي شركة مصنعة) إلى مقسم ذكي يستقبل ويتصل بالعملاء.
            </h3>
            <p className="text-xs text-[#707070] m-0 leading-relaxed">
              متوافق مع جميع الهواتف (سامسونج، شاومي، هونر، هواوي، أوبو، فيفو، موتورولا، بيكسل وغيرها) بدون روت أو مع روت: ثبّت ملف <strong>kas-ai-gsm-gateway.apk</strong>، امنح الخطوة (أ) والخطوة (ب) داخل التطبيق، وأدخل رمز الربط أدناه.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
                gsmStatus?.gateway?.online
                  ? 'bg-[#141414] text-white'
                  : 'bg-[#f3f3f3] text-[#707070] border border-[#e0e0e0]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  gsmStatus?.gateway?.online ? 'bg-[#22c55e]' : 'bg-[#adadad]'
                }`}
              />
               <span>
                 {gsmStatus?.gateway?.online
                   ? `هاتف المقسم متصل (${gsmStatus.gateway.deviceModel || 'Android'} • إصدار الهاتف ${gsmStatus.gateway.appVersion ? `v${gsmStatus.gateway.appVersion}` : 'قديم'} • بطارية ${gsmStatus.gateway.batteryPct}%)`
                   : 'هاتف المقسم غير متصل بعد — ثبّت الـ APK وأدخل رمز الربط'}
               </span>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center p-4 rounded-2xl bg-[#f3f3f3]">
          <div className="md:col-span-3 flex flex-col items-center justify-center bg-white rounded-2xl p-3 border border-[#e0e0e0]">
            {gsmApkQrUrl ? (
              <img
                src={gsmApkQrUrl}
                alt="QR لتنزيل تطبيق مقسم الأندرويد المروت APK"
                className="w-32 h-32 object-contain"
              />
            ) : (
              <div className="w-32 h-32 flex items-center justify-center text-[#707070]">
                <QrCode className="w-8 h-8" />
              </div>
            )}
            <span className="text-[10px] font-bold text-[#707070] mt-1 text-center">
              امسح الكود لتنزيل ملف APK على الهاتف المتروك
            </span>
          </div>

          <div className="md:col-span-9 space-y-3">
            {gsmStatus?.gateway?.online && gsmStatus.gateway.appVersion !== '1.6.0' && (
              <div className="p-3 rounded-2xl bg-[#fdecea] text-[#b42318] text-xs font-bold">
                تحديث صوتي هام (v1.6): حدّث تطبيق الهاتف إلى النسخة (v1.6) من الزر أدناه لتفعيل انتظار فتح العميل للخط فعليا وتفعيل جسر صوت فارس الواضح عبر سماعة الكمبيوتر بدون كتم عازل الصدى!
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={apkDownloadLink}
                download="kas-ai-gsm-gateway-v1.6.apk"
                className="px-4 py-2.5 rounded-full bg-[#141414] hover:bg-[#262626] text-white text-xs font-bold inline-flex items-center gap-1.5 no-underline"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل تحديث التطبيق (v1.6 APK)</span>
              </a>

              <button
                type="button"
                disabled={gsmIssuingCode}
                onClick={() => void handleIssueGsmPairingCode()}
                className="px-4 py-2.5 rounded-full bg-white hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>
                  {gsmIssuingCode ? 'جار إصدار الرمز...' : 'إصدار رمز ربط جديد (GSM-XXXX)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void unlockSoftphoneAudio().catch(() => {});
                  setGsmPcBridgeEnabled((v) => !v);
                }}
                className={`px-3.5 py-2.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
                  gsmPcBridgeEnabled
                    ? 'bg-[#141414] text-white'
                    : 'bg-white text-[#707070] border border-[#e0e0e0]'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>
                  {gsmPcBridgeEnabled
                    ? 'جسر سماعة الكمبيوتر: مفعل (يوصل صوت الوكيل 100%)'
                    : 'جسر سماعة الكمبيوتر: متوقف'}
                </span>
              </button>
            </div>

            {/* Persona Selector + Dedicated Customer Target Number Input */}
            <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-2xl bg-white border border-[#e0e0e0]">
              <div className="inline-flex rounded-full bg-[#f3f3f3] p-1 border border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => {
                    void unlockSoftphoneAudio().catch(() => {});
                    setGsmPersona('faris');
                  }}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${
                    gsmPersona === 'faris' ? 'bg-[#141414] text-white' : 'text-[#707070]'
                  }`}
                >
                  صوت فارس (سعودي)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void unlockSoftphoneAudio().catch(() => {});
                    setGsmPersona('noura');
                  }}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${
                    gsmPersona === 'noura' ? 'bg-[#141414] text-white' : 'text-[#707070]'
                  }`}
                >
                  صوت نورة (سعودية)
                </button>
              </div>

              <input
                type="tel"
                dir="ltr"
                value={gsmTargetPhone}
                onChange={(e) => setGsmTargetPhone(e.target.value)}
                placeholder="اكتب رقم جوال العميل للاتصال به (مثال: 0549522940)"
                className="flex-1 min-w-[200px] rounded-xl bg-[#f0f0f0] py-2 px-3 text-xs font-bold text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <button
                type="button"
                disabled={gsmDialing}
                onClick={() => void handleEnqueueGsmSimCall()}
                className="px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <PhoneOutgoing className="w-3.5 h-3.5" />
                <span>
                  {gsmDialing
                    ? 'جار الإرسال...'
                    : `اتصال شريحة فعلي بصوت ${gsmPersona === 'faris' ? 'فارس' : 'نورة'}`}
                </span>
              </button>
            </div>

            {/* Live GSM Bridge Active/Ringing Status Bar */}
            {gsmStatus?.gateway?.callState && gsmStatus.gateway.callState !== 'IDLE' && (
              <div className="p-3.5 rounded-2xl bg-[#141414] text-white flex items-center justify-between flex-wrap gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold">
                    {gsmStatus.gateway.callState === 'IN_CALL'
                      ? `المكالمة متصلة الآن مع العميل (${gsmStatus.gateway.activeCall?.remotePhoneMasked || ''}) — ضع الهاتف بجانب سماعة هذا الكمبيوتر`
                      : `جاري الرنين الآن (${gsmStatus.gateway.callState}) — سينطلق صوت ${gsmPersona === 'faris' ? 'فارس' : 'نورة'} تلقائيا فور رد العميل`}
                  </div>
                  <div className="text-[11px] text-[#d0d0d0]">
                    {gsmStatus.gateway.callState === 'IN_CALL'
                      ? isSpeaking
                        ? `يتحدث ${gsmPersona === 'faris' ? 'فارس' : 'نورة'} الآن عبر سماعة الكمبيوتر إلى مايك الهاتف...`
                        : isListeningMic
                          ? 'يستمع مايك الكمبيوتر الآن لرد العميل القادم من سبيكر الهاتف...'
                          : activeGsmBridgeSid
                            ? 'الجسر الصوتي نشط ومستعد لتبادل الحديث'
                            : 'جاري بدء الترحيب الصوتي...'
                      : 'لا يتحدث الوكيل أثناء الرنين حتى يفتح العميل الخط فعليا.'}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleEndAndPersistCall()}
                  className="px-4 py-2 rounded-full bg-[#b42318] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  <span>إنهاء مكالمة الشريحة وحفظ</span>
                </button>
              </div>
            )}

            {gsmPairingCode && (
              <div className="p-3 rounded-2xl bg-white border border-[#141414] flex items-center justify-between gap-2">
                <div className="text-xs">
                  <span className="text-[#707070] font-semibold">رمز ربط الهاتف المروت لشركة {resolvedVoiceCompany}: </span>
                  <span dir="ltr" className="font-mono font-bold text-sm text-[#141414]">
                    {gsmPairingCode}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => copyWebhookUrl(gsmPairingCode, 'رمز ربط الهاتف المروت')}
                  className="px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  <span>نسخ الرمز</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
              <div className="p-2.5 rounded-xl bg-white border border-[#e0e0e0]">
                <span className="text-[#707070] block">الإصدار والأذونات على الهاتف</span>
                <span className="font-bold text-[#141414]">
                  {gsmStatus?.gateway?.appVersion
                    ? `v${gsmStatus.gateway.appVersion} • اتصال: ${gsmStatus.gateway.permissions?.callPhone ? 'مفعل' : 'ناقص'} • رد: ${gsmStatus.gateway.permissions?.answerCalls ? 'مفعل' : 'ناقص'}`
                    : 'نسخة قديمة (حدّث إلى v1.6)'}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-[#e0e0e0]">
                <span className="text-[#707070] block">حالة خط الشريحة</span>
                <span className="font-bold text-[#141414]">
                  {gsmStatus?.gateway?.callState || 'IDLE'}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-[#e0e0e0]">
                <span className="text-[#707070] block">أوامر الاتصال الصادر الأخيرة</span>
                <span className="font-bold text-[#141414]">
                  {gsmStatus?.recentCommands?.length ?? 0} أمر في السجل
                </span>
              </div>
            </div>

            {gsmStatus?.gateway?.recentLogs && gsmStatus.gateway.recentLogs.length > 0 && (
              <div className="p-2.5 rounded-xl bg-white border border-[#e0e0e0] text-[11px] font-mono text-[#141414] space-y-0.5">
                {gsmStatus.gateway.recentLogs.slice(0, 3).map((line, i) => (
                  <div key={`${i}-${line}`}>{line}</div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Free Zero-Cost Browser-to-Mobile Live WebRTC Softphone Hub */}
      <div className="p-6 rounded-[24px] bg-white border-2 border-[#141414] space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#141414] text-white text-[11px] font-bold">
              <Radio className="w-3.5 h-3.5" />
              <span>الحل المجاني المباشر (0 ⃁) — هاتف ويب صوتي ثنائي الاتجاه (WebRTC)</span>
            </div>
            <h3 className="text-base font-bold text-[#141414] m-0 pt-1">
              اتصال واستقبال صوتي حي مع جوال ({callerPhoneInput || '0543389314'}) بدون أي اشتراك اتصالات أو مفاتيح خارجية.
            </h3>
            <p className="text-xs text-[#707070] m-0 leading-relaxed">
              امسح رمز الـ QR بكاميرا جوالك ({callerPhoneInput || '0543389314'}) أو افتح الرابط أدناه على الجوال: يمكنك حينها <strong>الاتصال من الجوال ليرن هنا في النظام</strong>، أو <strong>الضغط على اتصال مجاني من هنا ليرن جوالك مباشرة</strong> وتتحدثان بالصوت الحي عبر الميكروفون.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
                phoneOnline
                  ? 'bg-[#141414] text-white'
                  : 'bg-[#f3f3f3] text-[#707070] border border-[#e0e0e0]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${phoneOnline ? 'bg-[#22c55e]' : 'bg-[#adadad]'}`}
              />
              <span>
                {phoneOnline
                  ? `جوال (${callerPhoneInput || '0543389314'}) متصل ومستعد للرنين الآن`
                  : `جوال (${callerPhoneInput || '0543389314'}) غير فاتح لصفحة الهاتف بعد`}
              </span>
            </span>
          </div>
        </div>

        {/* Live Incoming Call Banner on ERP Desktop */}
        {incomingRtcCall && rtcStage === 'idle' && (
          <div className="p-4 rounded-2xl bg-[#141414] text-white flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center">
                <PhoneIncoming className="w-5 h-5 text-white animate-pulse" />
              </div>
              <div>
                <div className="text-[11px] text-[#adadad] font-semibold">
                  مكالمة صوتية مجانية واردة الآن من الجوال
                </div>
                <div className="text-sm font-bold">
                  {incomingRtcCall.callerLabel || incomingRtcCall.phoneMasked} •{' '}
                  <span dir="ltr" className="font-mono">
                    {incomingRtcCall.phoneMasked}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleAnswerFreeWebrtcInbound()}
                className="px-5 py-2.5 rounded-full bg-white text-[#141414] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <PhoneCall className="w-4 h-4" />
                <span>رد والتحدث عبر الميكروفون</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeclineFreeWebrtcInbound()}
                className="px-4 py-2.5 rounded-full bg-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <PhoneOff className="w-4 h-4" />
                <span>رفض</span>
              </button>
            </div>
          </div>
        )}

        {/* Active Live WebRTC Call Bar on ERP Desktop */}
        {rtcStage !== 'idle' && (
          <div className="p-4 rounded-2xl bg-[#141414] text-white flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <PhoneCall className="w-5 h-5 text-white" />
              <div>
                <div className="text-xs font-bold">
                  {rtcStage === 'dialing'
                    ? `جار الرنين الحي على جوال (${callerPhoneInput || '0543389314'})...`
                    : `مكالمة صوتية متصلة الآن مع (${callerPhoneInput || '0543389314'})`}
                </div>
                <div className="text-lg font-mono font-bold">
                  {rtcStage === 'connected' ? formatCallDurationClock(rtcElapsedSec) : 'يرن...'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleRtcMute}
                className={`px-4 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
                  rtcMuted ? 'bg-white text-[#141414]' : 'bg-white/15 text-white'
                }`}
              >
                {rtcMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{rtcMuted ? 'إلغاء الكتم' : 'كتم الميكروفون'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleHangupFreeWebrtc()}
                className="px-5 py-2 rounded-full bg-[#b42318] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>إنهاء المكالمة</span>
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center p-4 rounded-2xl bg-[#f3f3f3]">
          <div className="md:col-span-3 flex flex-col items-center justify-center bg-white rounded-2xl p-3 border border-[#e0e0e0]">
            {softphoneQrUrl ? (
              <img
                src={softphoneQrUrl}
                alt="QR لفتح الهاتف المجاني على الجوال"
                className="w-32 h-32 object-contain"
              />
            ) : (
              <div className="w-32 h-32 flex items-center justify-center text-[#707070]">
                <QrCode className="w-8 h-8" />
              </div>
            )}
            <span className="text-[10px] font-bold text-[#707070] mt-1 text-center">
              امسح الكود بكاميرا جوال {callerPhoneInput || '0543389314'}
            </span>
          </div>

          <div className="md:col-span-9 space-y-3">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-[#141414]">
                رابط الهاتف المجاني المخصص لجوال ({callerPhoneInput || '0543389314'}):
              </span>
              <div className="flex items-center gap-2 bg-white rounded-2xl px-3 py-2 border border-[#e0e0e0]">
                <span dir="ltr" className="font-mono text-xs text-[#141414] truncate flex-1">
                  {mobileSoftphoneLink}
                </span>
                <button
                  type="button"
                  onClick={() => copyWebhookUrl(mobileSoftphoneLink, 'رابط الهاتف المجاني للجوال')}
                  className="px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  <span>نسخ الرابط</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={rtcStage !== 'idle'}
                onClick={() => void handleStartFreeWebrtcOutbound()}
                className="px-5 py-2.5 rounded-full bg-[#141414] hover:bg-[#262626] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                <PhoneOutgoing className="w-4 h-4" />
                <span>اتصال صوتي مجاني الآن بجوال {callerPhoneInput || '0543389314'}</span>
              </button>

              {normalizeSaudiMobile(callerPhoneInput) && (
                <a
                  href={`https://wa.me/${(normalizeSaudiMobile(callerPhoneInput) || '').replace(/^\+/, '')}?text=${encodeURIComponent(`افتح خط الاتصال والاستقبال الصوتي المجاني المباشر مع نظام مجموعة السليم:\n${mobileSoftphoneLink}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-full bg-white hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold inline-flex items-center gap-1.5 no-underline"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>إرسال رابط الهاتف لجوالك عبر واتساب</span>
                </a>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            label: 'إجمالي المكالمات الذكية',
            value: kpis?.totalCalls ?? 0,
            sub: `وارد ${kpis?.inboundCalls ?? 0} • صادر ${kpis?.outboundCalls ?? 0}`,
          },
          {
            label: 'معدل المطابقة الناجحة',
            value: `${kpis?.matchRatePct ?? 0}%`,
            sub: 'ترشيح آلي من بنك السير',
          },
          {
            label: 'حجوزات مبدئية (ساعتان)',
            value: kpis?.softHoldsCount ?? 0,
            sub: 'قفل ذري تلقائي للسيرة',
          },
          {
            label: 'تحويلات دافئة للمبيعات',
            value: kpis?.transfersCount ?? 0,
            sub: 'مع ملخص كامل للموظف',
          },
          {
            label: 'قائمة الانتظار الذكية',
            value: kpis?.waitlistCount ?? 0,
            sub: 'إشعار فور توفر السيرة',
          },
          {
            label: 'سجل عدم الإزعاج (DNC)',
            value: workspace?.dncList.length ?? 0,
            sub: `متوسط المكالمة ${kpis?.avgDurationSec ?? 0}ث`,
          },
        ].map((item) => (
          <div
            key={item.label}
            className="p-4 rounded-[24px] bg-white border border-[#e0e0e0] flex flex-col justify-between"
          >
            <span className="text-[11px] font-semibold text-[#707070]">{item.label}</span>
            <div className="text-2xl font-bold text-[#141414] my-1.5">{item.value}</div>
            <span className="text-[10px] text-[#707070]">{item.sub}</span>
          </div>
        ))}
      </div>

      {/* Main Two-Column Simulator + Live Matches */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left / Primary: Call Reception & Outbound Simulator (7 cols) */}
        <div className="lg:col-span-7 p-6 rounded-[24px] bg-white border border-[#e0e0e0] space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">
                محاكي ومنصة تشغيل المكالمات الحية (استقبال + اتصال صادر)
              </h3>
              <p className="text-[11px] text-[#707070] mt-0.5 mb-0">
                {bankCvs.length > 0
                  ? `متصل مباشرة ببنك السير الذاتية الفعلي (${bankCvs.length} سيرة مسجلة).`
                  : 'بنك السير الذاتية فارغ حالياً — يعمل المحاكي على 5 سير معيارية للمعاينة دون المساس بقاعدة البيانات.'}
              </p>
            </div>

            <button
              type="button"
              aria-label={voiceOutputEnabled ? 'كتم النطق الصوتي' : 'تفعيل النطق الصوتي'}
              onClick={() => {
                if (voiceOutputEnabled) stopAllAudio();
                setVoiceOutputEnabled((v) => !v);
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
                voiceOutputEnabled
                  ? 'bg-[#141414] text-white'
                  : 'bg-[#f3f3f3] text-[#707070]'
              }`}
            >
              {voiceOutputEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span>
                {voiceOutputEnabled
                  ? isSpeaking
                    ? 'يتحدث الآن...'
                    : 'صوت نورة/فارس مفعّل'
                  : 'الصوت مكتوم'}
              </span>
            </button>
          </div>

          {/* Dialer Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end p-4 rounded-2xl bg-[#f3f3f3]">
            <div className="sm:col-span-5">
              <label
                htmlFor="voice-sim-phone"
                className="block text-[11px] font-bold text-[#141414] mb-1"
              >
                رقم جوال المتصل / العميل المستهدف
              </label>
              <input
                id="voice-sim-phone"
                type="tel"
                dir="ltr"
                disabled={Boolean(activeSession)}
                value={callerPhoneInput}
                onChange={(e) => setCallerPhoneInput(e.target.value)}
                placeholder="0543389314"
                className="w-full rounded-2xl bg-white py-2 px-3 text-xs font-semibold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>

            <div className="sm:col-span-4">
              <span className="block text-[11px] font-bold text-[#141414] mb-1">
                مسار المكالمة
              </span>
              <div className="flex rounded-full bg-white p-1 border border-[#e0e0e0]">
                <button
                  type="button"
                  disabled={Boolean(activeSession)}
                  onClick={() => setDirection('inbound')}
                  className={`flex-1 py-1.5 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center justify-center gap-1 ${
                    direction === 'inbound'
                      ? 'bg-[#141414] text-white'
                      : 'text-[#707070]'
                  }`}
                >
                  <PhoneIncoming className="w-3 h-3" />
                  <span>استقبال</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(activeSession)}
                  onClick={() => setDirection('outbound')}
                  className={`flex-1 py-1.5 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center justify-center gap-1 ${
                    direction === 'outbound'
                      ? 'bg-[#141414] text-white'
                      : 'text-[#707070]'
                  }`}
                >
                  <PhoneOutgoing className="w-3 h-3" />
                  <span>اتصال صادر</span>
                </button>
              </div>
            </div>

            <div className="sm:col-span-3">
              {!activeSession ? (
                <button
                  type="button"
                  aria-label="بدء مكالمة ذكية"
                  onClick={() => void handleStartCall()}
                  className="w-full py-2.5 px-4 rounded-full bg-[#141414] hover:bg-[#262626] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>بدء المكالمة</span>
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="إنهاء وحفظ المكالمة"
                  disabled={savingCall}
                  onClick={() => void handleEndAndPersistCall()}
                  className="w-full py-2.5 px-4 rounded-full bg-[#141414] hover:bg-[#262626] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  <span>{savingCall ? 'جارٍ الحفظ...' : 'إنهاء وحفظ'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Direct Test & Carrier Actions for Entered Number */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={testingE2e}
              onClick={() => void handleRunCloudE2eTest()}
              className="px-3.5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {testingE2e
                  ? 'جار اختبار الاستقبال والاتصال...'
                  : 'اختبار الاستقبال والاتصال السحابي (E2E)'}
              </span>
            </button>

            <button
              type="button"
              disabled={!outboundWindow.allowed}
              onClick={() => void handleDirectInputUnifonicDial()}
              className="px-3.5 py-2 rounded-full bg-white hover:bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>رنين شبكي (Unifonic SIP)</span>
            </button>

            {normalizeSaudiMobile(callerPhoneInput) && (
              <>
                <a
                  href={`tel:${normalizeSaudiMobile(callerPhoneInput)}`}
                  className="px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1.5 no-underline transition-colors"
                >
                  <PhoneOutgoing className="w-3.5 h-3.5" />
                  <span>اتصال هاتفي من جهازك</span>
                </a>
                <a
                  href={`https://wa.me/${(normalizeSaudiMobile(callerPhoneInput) || '').replace(/^\+/, '')}?text=${encodeURIComponent('حياكم الله من مجموعة خالد السليم القابضة — نختبر معكم خط التواصل المباشر لخدمة العملاء.')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1.5 no-underline transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>واتساب مباشر للرقم</span>
                </a>
              </>
            )}
          </div>

          {e2eResult?.ok && e2eResult.inboundTest && e2eResult.outboundTest && (
            <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-bold text-[#141414]">
                  نتيجة فحص الاستقبال والاتصال للرقم ({e2eResult.phoneMasked}) — شركة {e2eResult.companyId}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-white text-[10px] font-bold">
                  {e2eResult.auditLogged ? 'موثق في سجل المكالمات' : 'فحص فوري'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="p-3 rounded-xl bg-white space-y-1">
                  <div className="font-bold text-[#141414]">1. اختبار الاستقبال (Inbound IVR)</div>
                  <div className="text-[#707070]">
                    الشخصية: {e2eResult.inboundTest.persona === 'faris' ? 'فارس' : 'نورة'} | مطابقة السير: {e2eResult.inboundTest.matchedCvsCount}
                  </div>
                  <div className="text-[#707070]">
                    رقم التحويل للمستشار:{' '}
                    <span dir="ltr" className="font-mono text-[#141414]">
                      {e2eResult.inboundTest.warmTransferMasked || 'غير مضبوط'}
                    </span>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white space-y-1">
                  <div className="font-bold text-[#141414]">2. اختبار الاتصال الصادر (Outbound)</div>
                  <div className="text-[#707070]">
                    ضوابط CST: {e2eResult.outboundTest.cstAllowed ? 'مسموح الآن' : 'موقوف زمنيا'} | DNC: {e2eResult.outboundTest.dncBlocked ? 'محظور' : 'سليم'}
                  </div>
                  <div className="text-[#707070]">{e2eResult.outboundTest.pstnMessageAr}</div>
                </div>
              </div>
            </div>
          )}

          {/* Active Session Extracted Slots Pills */}
          {activeSession && (
            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
              <span className="px-3 py-1 rounded-full bg-[#141414] text-white font-bold">
                الشخصية: {activeSession.persona === 'faris' ? 'فارس (salim_1)' : 'نورة (noura_1)'}
              </span>
              <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[#141414] font-semibold">
                تصنيف المتصل:{' '}
                {activeSession.callerProfile.kind === 'client'
                  ? 'عميل حالي'
                  : activeSession.callerProfile.kind === 'lead'
                    ? 'فرصة مسجلة'
                    : 'متصل جديد'}
              </span>
              {activeSession.requirements.serviceType && (
                <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[#141414]">
                  الخدمة: {activeSession.requirements.serviceType}
                </span>
              )}
              {activeSession.requirements.job && (
                <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[#141414]">
                  المهنة: {activeSession.requirements.job}
                </span>
              )}
              {activeSession.requirements.nationality && (
                <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[#141414]">
                  الجنسية: {activeSession.requirements.nationality}
                </span>
              )}
              {activeSession.requirements.religion && (
                <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[#141414]">
                  الديانة: {activeSession.requirements.religion}
                </span>
              )}
              {activeSession.requirements.skills.map((sk) => (
                <span
                  key={sk}
                  className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[#141414]"
                >
                  مهارة: {sk}
                </span>
              ))}
            </div>
          )}

          {/* Live Transcript Container */}
          <div
            aria-live="polite"
            aria-label="نص المحادثة الفورية مع الوكيل الصوتي"
            className="h-72 overflow-y-auto p-4 rounded-2xl bg-[#f3f3f3] space-y-3"
          >
            {!activeSession ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[#707070] px-6">
                <PhoneCall className="w-8 h-8 text-[#141414] mb-2 opacity-75" />
                <p className="font-bold text-[#141414] m-0">
                  اضغط «بدء المكالمة» أو اختر عميلاً من قائمة الاتصال الصادر بالأسفل
                </p>
                <p className="mt-1 mb-0">
                  يتعرف الوكيل فوراً على العميل من الجداول الحية، يلقي إفصاح PDPL النظامي، ويطابق طلبه مع السير الذاتية المتاحة.
                </p>
              </div>
            ) : (
              activeSession.turns.map((turn, idx) => {
                const isAgent = turn.speaker === 'agent';
                return (
                  <div
                    key={`${turn.timestampIso}-${idx}`}
                    className={`flex ${isAgent ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[85%] p-3.5 rounded-2xl text-xs leading-relaxed ${
                        isAgent
                          ? 'bg-white border border-[#e0e0e0] text-[#141414]'
                          : 'bg-[#141414] text-white'
                      }`}
                    >
                      <div className="text-[10px] font-bold opacity-70 mb-1">
                        {isAgent
                          ? turn.persona === 'faris'
                            ? 'فارس • المساعد الذكي'
                            : 'نورة • المساعدة الذكية'
                          : `المتصل (${activeSession.callerPhoneMasked})`}
                      </div>
                      <div>{turn.text}</div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={transcriptEndRef} />
          </div>

          {/* Quick Preset Utterance Chips + Text/Mic Input */}
          {activeSession && (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold text-[#707070]">تجربة سريعة:</span>
                {QUICK_SCENARIOS.map((sc) => (
                  <button
                    key={sc.label}
                    type="button"
                    onClick={() => submitCallerUtterance(sc.utterance)}
                    className="px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-[11px] font-semibold transition-colors"
                  >
                    {sc.label}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitCallerUtterance(utteranceInput);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={utteranceInput}
                  onChange={(e) => setUtteranceInput(e.target.value)}
                  placeholder="اكتب ما يقوله المتصل باللهجة السعودية (مثال: أبي عاملة فلبينية مسلمة تعرف تطبخ)..."
                  aria-label="إدخال عبارة المتصل"
                  className="flex-1 rounded-2xl bg-[#f0f0f0] py-2.5 px-4 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />

                {speechSupported && (
                  <button
                    type="button"
                    aria-label={isListeningMic ? 'إيقاف الميكروفون' : 'التحدث بالميكروفون (ar-SA)'}
                    onClick={handleToggleMic}
                    className={`p-2.5 rounded-full transition-colors ${
                      isListeningMic
                        ? 'bg-[#141414] text-white'
                        : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414]'
                    }`}
                  >
                    {isListeningMic ? (
                      <MicOff className="w-4 h-4" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>
                )}

                <button
                  type="submit"
                  aria-label="إرسال عبارة المتصل"
                  className="px-5 py-2.5 rounded-full bg-[#141414] hover:bg-[#262626] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>إرسال</span>
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Right Column: Top-3 Matched CVs + Outbound Speed-to-Lead Queue (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          {/* Matched CVs Panel */}
          <div className="p-6 rounded-[24px] bg-white border border-[#e0e0e0] space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-sm font-bold text-[#141414] m-0">
                  أفضل السير الذاتية المطابقة لحظياً (PDPL-Safe)
                </h3>
                <p className="text-[11px] text-[#707070] mt-0.5 mb-0">
                  تقييم موزون 0–100 بدون كشف أرقام الجوازات أو الهواتف الشخصية.
                </p>
              </div>

              {activeSession && activeSession.latestMatches.length > 0 && (
                <button
                  type="button"
                  disabled={!canSendWhatsApp}
                  title={
                    canSendWhatsApp
                      ? 'إرسال البطاقات الآمنة عبر واتساب'
                      : 'معطّل لعدم توفر موافقة تسويقية أو طلب عدم الاتصال (PDPL Art. 25)'
                  }
                  aria-label="إرسال بطاقات السير الذاتية عبر واتساب"
                  onClick={() => void handleOpenWhatsAppCards()}
                  className={`px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
                    canSendWhatsApp
                      ? 'bg-[#141414] hover:bg-[#262626] text-white'
                      : 'bg-[#f3f3f3] text-[#adadad] cursor-not-allowed'
                  }`}
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>إرسال واتساب</span>
                </button>
              )}
            </div>

            {!activeSession || activeSession.latestMatches.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#f3f3f3] text-center text-xs text-[#707070]">
                <Sparkles className="w-6 h-6 text-[#141414] mx-auto mb-1.5 opacity-70" />
                ستظهر هنا أعلى 3 سير ذاتية تطابقاً فور تحديد المهنة والجنسية في المكالمة.
              </div>
            ) : (
              <div className="space-y-3">
                {activeSession.latestMatches.map((m) => {
                  const safeCard = buildPdplSafeCvAdCard({
                    cv_code: m.cv.cv_code ?? m.cv.id,
                    id: m.cv.id,
                    name: m.cv.maid_name_ar || m.cv.maid_name,
                    nationality: m.cv.nationality,
                    profession: m.cv.job,
                    experience_years: m.cv.experience_years ?? undefined,
                    passport_number: m.cv.passport_number ?? undefined,
                    company_id: activeSession.companyId,
                  });
                  const isHeld = activeSession.heldCvId === m.cv.id;

                  return (
                    <div
                      key={m.cv.id}
                      className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-xs text-[#141414]">
                          #{m.rank} • {safeCard.displayFirstNameOnly}
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-white text-[11px] font-bold">
                          تطابق {m.score}%
                        </span>
                      </div>

                      <div className="text-[11px] text-[#707070]">
                        {safeCard.professionAr} • {safeCard.nationalityAr} •{' '}
                        {safeCard.experienceLabel}
                        {typeof m.cv.salary === 'number' && m.cv.salary > 0
                          ? ` • الراتب ${formatSaudiRiyal(m.cv.salary)}`
                          : ''}
                      </div>

                      {m.reasonsAr.length > 0 && (
                        <div className="flex items-center gap-1 flex-wrap">
                          {m.reasonsAr.map((r) => (
                            <span
                              key={r}
                              className="px-2.5 py-0.5 rounded-full bg-white text-[10px] font-semibold text-[#141414]"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="pt-1 flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[#707070] inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" />
                          <span>بطاقة متوافقة مع PDPL</span>
                        </span>

                        <button
                          type="button"
                          disabled={isHeld}
                          aria-label={`حجز مبدئي ساعتين للسيرة ${safeCard.reservationCode}`}
                          onClick={() => void handleManualSoftHold(m.cv)}
                          className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 ${
                            isHeld
                              ? 'bg-white text-[#141414] border border-[#141414]'
                              : 'bg-[#141414] hover:bg-[#262626] text-white'
                          }`}
                        >
                          {isHeld ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>محجوزة مبدئياً (ساعتان)</span>
                            </>
                          ) : (
                            <>
                              <BookmarkCheck className="w-3.5 h-3.5" />
                              <span>حجز مبدئي ساعتين</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Outbound Speed-to-Lead & Rotting Queue */}
          <div className="p-6 rounded-[24px] bg-white border border-[#e0e0e0] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#141414] m-0">
                قائمة الاتصال الصادر الذكي (جلب وتنشيط العملاء)
              </h3>
              <span className="px-2.5 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-bold text-[#141414]">
                {workspace?.outboundCandidates.length ?? 0} مؤهل
              </span>
            </div>
            <p className="text-[11px] text-[#707070] m-0">
              يستبعد تلقائياً أرقام عدم الإزعاج (DNC)، ومن لم يمنح موافقة تسويقية، ومن تم الاتصال به مرتين.
            </p>

            {!workspace || workspace.outboundCandidates.length === 0 ? (
              <div className="p-4 rounded-2xl bg-[#f3f3f3] text-xs text-[#707070] text-center">
                لا توجد فرص جديدة أو خاملة معلّقة في قائمة الاتصال الصادر حالياً.
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {workspace.outboundCandidates.map((cand) => (
                  <div
                    key={cand.leadId}
                    className="p-3 rounded-2xl bg-[#f3f3f3] flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-[#141414]">
                        {cand.displayName} •{' '}
                        <span dir="ltr" className="font-mono text-[11px]">
                          {cand.phoneMasked}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#707070]">
                        {cand.reasonAr}
                        {cand.preferredNationality ? ` • ${cand.preferredNationality}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(activeSession) || !outboundWindow.allowed}
                        aria-label={`بدء اتصال محاكي بالعميل ${cand.displayName}`}
                        onClick={() => handleDialFromOutboundQueue(cand)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 ${
                          !activeSession && outboundWindow.allowed
                            ? 'bg-[#141414] text-white hover:bg-[#262626]'
                            : 'bg-white text-[#adadad] cursor-not-allowed'
                        }`}
                      >
                        <PhoneOutgoing className="w-3 h-3" />
                        <span>محاكاة</span>
                      </button>

                      <button
                        type="button"
                        disabled={!outboundWindow.allowed}
                        aria-label={`اتصال Unifonic حي بالعميل ${cand.displayName}`}
                        onClick={() => void handleLiveUnifonicDial(cand)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 border border-[#e0e0e0] ${
                          outboundWindow.allowed
                            ? 'bg-white text-[#141414] hover:bg-[#e0e0e0]'
                            : 'bg-white text-[#adadad] cursor-not-allowed'
                        }`}
                      >
                        <Radio className="w-3 h-3" />
                        <span>Unifonic</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Unifonic Voice & WhatsApp Cloud API Gateway Readiness Card */}
      <div className="p-6 rounded-[24px] bg-white border border-[#e0e0e0] space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#141414] m-0">
              بوابة الربط الهاتفي الحي (Unifonic Voice SIP &amp; Meta WhatsApp Cloud API)
            </h3>
            <p className="text-[11px] text-[#707070] mt-0.5 mb-0">
              المسارات الخلفية مفعّلة على `/api/voice-agent/*` ومحمية بتوقيع `HMAC-SHA256`؛ انسخ الروابط أدناه في لوحة تحكم Unifonic وMeta.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap text-[11px] font-bold">
            <span
              className={`px-3 py-1 rounded-full ${
                gatewayStatus?.unifonicConfigured
                  ? 'bg-[#141414] text-white'
                  : 'bg-[#f3f3f3] text-[#707070]'
              }`}
            >
              Unifonic SIP: {gatewayStatus?.unifonicConfigured ? 'متصل وجاهز' : 'بانتظار UNIFONIC_APP_SID'}
            </span>
            <span
              className={`px-3 py-1 rounded-full ${
                gatewayStatus?.whatsappCloudConfigured
                  ? 'bg-[#141414] text-white'
                  : 'bg-[#f3f3f3] text-[#707070]'
              }`}
            >
              WhatsApp Cloud: {gatewayStatus?.whatsappCloudConfigured ? 'متصل وجاهز' : 'وضع الرابط المباشر (wa.me)'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {[
            {
              label: 'Unifonic Inbound Webhook (الاستقبال)',
              url:
                gatewayStatus?.endpoints.inboundWebhook ||
                'https://kas-erp.com/api/voice-agent/unifonic/inbound',
            },
            {
              label: 'Unifonic Status Callback (توثيق المكالمة)',
              url:
                gatewayStatus?.endpoints.statusWebhook ||
                'https://kas-erp.com/api/voice-agent/unifonic/status',
            },
            {
              label: 'Meta WhatsApp Cloud Webhook',
              url:
                gatewayStatus?.endpoints.whatsappWebhook ||
                'https://kas-erp.com/api/voice-agent/whatsapp/webhook',
            },
          ].map((ep) => (
            <div
              key={ep.label}
              className="p-3.5 rounded-2xl bg-[#f3f3f3] flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="font-bold text-[11px] text-[#141414]">{ep.label}</div>
                <div className="font-mono text-[10px] text-[#707070] truncate" dir="ltr">
                  {ep.url}
                </div>
              </div>
              <button
                type="button"
                aria-label={`نسخ رابط ${ep.label}`}
                onClick={() => copyWebhookUrl(ep.url, ep.label)}
                className="p-2 rounded-full bg-white hover:bg-[#e0e0e0] text-[#141414] shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Recent AI Voice Calls Audit Log Table */}
      <div className="p-6 rounded-[24px] bg-white border border-[#e0e0e0] space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#141414] m-0">
              سجل التدقيق للمكالمات الصوتية وقائمة الانتظار
            </h3>
            <p className="text-[11px] text-[#707070] mt-0.5 mb-0">
              جميع النصوص والجوالات معماة تلقائياً وفق المادة 11 من نظام حماية البيانات الشخصية السعودي.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#707070] inline-flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5" />
            <span>عزل الشركات مفعّل ({activeCompanyId.toUpperCase()})</span>
          </span>
        </div>

        {!workspace || workspace.calls.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#f3f3f3] text-center text-xs text-[#707070]">
            لم يتم تسجيل مكالمات صوتية بعد في هذا النطاق. ابدأ مكالمة من المحاكي أعلاه ثم اضغط «إنهاء وحفظ».
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#e0e0e0] text-[#707070] text-right">
                  <th className="py-2.5 px-3 font-bold">الشركة</th>
                  <th className="py-2.5 px-3 font-bold">المسار</th>
                  <th className="py-2.5 px-3 font-bold">رقم المتصل (PDPL)</th>
                  <th className="py-2.5 px-3 font-bold">الشخصية</th>
                  <th className="py-2.5 px-3 font-bold">النتيجة</th>
                  <th className="py-2.5 px-3 font-bold">الملخص الذكي</th>
                  <th className="py-2.5 px-3 font-bold">المدة</th>
                  <th className="py-2.5 px-3 font-bold">التوقيت</th>
                </tr>
              </thead>
              <tbody>
                {workspace.calls.slice(0, 15).map((call) => (
                  <tr key={call.id} className="border-b border-[#f0f0f0]">
                    <td className="py-2.5 px-3 font-bold text-[#141414]">
                      {call.company_id}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[11px] font-semibold text-[#141414]">
                        {call.direction === 'outbound' ? 'صادر' : 'وارد'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono" dir="ltr">
                      {call.caller_phone_masked}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">
                      {call.persona === 'faris' ? 'فارس' : 'نورة'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-white text-[10px] font-bold">
                        {OUTCOME_LABELS_AR[call.outcome] || call.outcome}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#707070] max-w-xs truncate">
                      {call.ai_summary}
                    </td>
                    <td className="py-2.5 px-3 text-[#707070]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {call.duration_sec}ث
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#707070]" dir="ltr">
                      {new Date(call.created_at).toLocaleTimeString('ar-SA', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

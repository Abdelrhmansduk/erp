import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Fingerprint,
  Camera,
  CameraOff,
  QrCode,
  ScanLine,
  CheckCircle2,
  RefreshCw,
  LogOut,
  LogIn,
  ShieldCheck,
  Printer,
  X,
  AlertCircle,
  Clock,
  Building2,
  SwitchCamera,
  Copy,
  Check,
  Globe,
  Smartphone,
  Laptop,
  Monitor,
  Maximize2,
  Minimize2,
  KeyRound,
} from 'lucide-react';
import jsQR from 'jsqr';
import {
  getEmployeeDedicatedAuthenticatorProfile,
  getSecondsRemainingInTotpStep,
  verifyEmployeeSpecificTotpCode,
} from '../../services/googleTwoFactorService';
import { printSpecificElement } from '../../utils/printManager';
import { UserProfile } from '../../services/authService';
import {
  getCachedDeviceTelemetry,
  resolveDeviceTelemetry,
  type DeviceTelemetrySnapshot,
} from '../../services/deviceTelemetryService';
import {
  authenticateWithHardwareBiometric,
  detectPlatformBiometricSupport,
  generateEmployeeBarcodeIdentity,
  getSessionCheckInStamp,
  logCrossEmployeeGateMismatch,
  recordGateAttendanceAction,
  verifyEmployeeBarcodeInput,
  type GateVerificationChannel,
} from '../../services/biometricAttendanceGateService';
import {
  computeRollingDesktopQrToken,
  createDesktopAttendanceQrChallenge,
  evaluateOrAutoAnchorOfficeDesktopIp,
  extractDeskQrPayload,
  registerCurrentDesktopAsOfficeAnchor,
  subscribeToDesktopQrChallenge,
  verifyDesktopQrFromEmployeePhone,
  verifyOfficeEnvironmentFromSnapshot,
  verifyPostScanCodeOnDesktop,
  type DesktopQrChallengeSession,
  type OfficeIpEvaluation,
  type OfficeSceneVerificationResult,
} from '../../services/officeDesktopAttendanceBridgeService';
import { resolveDocumentBranding } from '../../services/entityBrandingService';
import {
  generateRealCode128BarcodeSvg,
  generateRealQrSvg,
} from '../../utils/realBarcodeGenerator';

export type GateModalMode = 'CHECK_IN' | 'CHECK_OUT' | 'BADGE_VIEW';

export interface BiometricCameraAttendanceGateModalProps {
  isOpen: boolean;
  mode: GateModalMode;
  user: UserProfile;
  onVerified: (result: {
    timeHHMM: string;
    workHours: number;
    channel: GateVerificationChannel;
    badgeCode: string;
  }) => void;
  onCancel?: () => void;
  onSwitchAccount?: () => void;
}

type ActiveMethodTab =
  | 'TOTP_AUTHENTICATOR'
  | 'BIOMETRIC'
  | 'BARCODE'
  | 'DESKTOP_PHONE_BRIDGE';

export const BiometricCameraAttendanceGateModal: React.FC<
  BiometricCameraAttendanceGateModalProps
> = ({ isOpen, mode, user, onVerified, onCancel, onSwitchAccount }) => {
  const [activeTab, setActiveTab] = useState<ActiveMethodTab>(
    mode === 'BADGE_VIEW' ? 'BARCODE' : 'TOTP_AUTHENTICATOR'
  );
  const [biometricSupported, setBiometricSupported] = useState<boolean | null>(null);
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'blocked'>('starting');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraErrorAr, setCameraErrorAr] = useState<string>('');
  const [cameraShutterClosed, setCameraShutterClosed] = useState<boolean>(false);
  const [capturedSnapshot, setCapturedSnapshot] = useState<string | null>(null);

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusNoticeAr, setStatusNoticeAr] = useState<string>('');
  const [errorMessageAr, setErrorMessageAr] = useState<string>('');
  const [barcodeInput, setBarcodeInput] = useState<string>('');
  const [opticalScannerSupported, setOpticalScannerSupported] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [deviceTelemetry, setDeviceTelemetry] = useState<DeviceTelemetrySnapshot>(() =>
    getCachedDeviceTelemetry()
  );

  // Trusted Office IP Anchor + Wide-Angle Local Office Scene + Desktop-Phone Rolling QR Bridge states
  const [officeIpEval, setOfficeIpEval] = useState<OfficeIpEvaluation | null>(null);
  const [isAnchoringIp, setIsAnchoringIp] = useState<boolean>(false);
  const [officeSceneResult, setOfficeSceneResult] = useState<OfficeSceneVerificationResult | null>(
    null
  );
  const [isCheckingScene, setIsCheckingScene] = useState<boolean>(false);

  const [desktopChallenge, setDesktopChallenge] = useState<DesktopQrChallengeSession | null>(null);
  const [desktopBridgeError, setDesktopBridgeError] = useState<string>('');
  const [rollingTickMs, setRollingTickMs] = useState<number>(() => Date.now());
  const [phoneBridgeCodeInput, setPhoneBridgeCodeInput] = useState<string>('');
  const [desktopPostScanCodeInput, setDesktopPostScanCodeInput] = useState<string>('');
  const [scannedPhoneEntryCode, setScannedPhoneEntryCode] = useState<string>('');
  const [isCameraFullWindow, setIsCameraFullWindow] = useState<boolean>(false);
  const [totpCodeInput, setTotpCodeInput] = useState<string>('');
  const [showTotpSetupQr, setShowTotpSetupQr] = useState<boolean>(false);
  const [copiedTotpSecret, setCopiedTotpSecret] = useState<boolean>(false);
  const [totpSecondsRemaining, setTotpSecondsRemaining] = useState<number>(() =>
    getSecondsRemainingInTotpStep()
  );

  const [liveDateKey, setLiveDateKey] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [liveTimeStr, setLiveTimeStr] = useState<string>(() =>
    new Date().toLocaleTimeString('ar-SA', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const totpInputRef = useRef<HTMLInputElement | null>(null);
  const isCompletingRef = useRef<boolean>(false);
  const shutterCheckTimerRef = useRef<number | null>(null);
  const copyBadgeTimerRef = useRef<number | null>(null);
  const cameraAttemptIdRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const officeIpEvalRef = useRef<OfficeIpEvaluation | null>(officeIpEval);
  officeIpEvalRef.current = officeIpEval;
  const deviceTelemetryRef = useRef<DeviceTelemetrySnapshot>(deviceTelemetry);
  deviceTelemetryRef.current = deviceTelemetry;
  const userRef = useRef<UserProfile>(user);
  userRef.current = user;
  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (shutterCheckTimerRef.current !== null) {
        window.clearTimeout(shutterCheckTimerRef.current);
        shutterCheckTimerRef.current = null;
      }
      if (copyBadgeTimerRef.current !== null) {
        window.clearTimeout(copyBadgeTimerRef.current);
        copyBadgeTimerRef.current = null;
      }
    };
  }, []);

  const isDesktopPc = deviceTelemetry.deviceType === 'desktop';
  const canManageOfficeAnchor = useMemo(() => {
    const r = String(user.role || '').toLowerCase();
    const em = String(user.email || '').toLowerCase();
    return (
      em === 'khalid@kas.sa' ||
      em === 'a.salif.dev@kas.sa' ||
      em === 'hr@kas.sa' ||
      r.includes('رئيس') ||
      r.includes('مدير') ||
      r.includes('مبرمج') ||
      r.includes('admin') ||
      r.includes('مشرف')
    );
  }, [user.email, user.role]);

  const identity = useMemo(
    () => generateEmployeeBarcodeIdentity(user, new Date()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, liveDateKey]
  );
  const totpProfile = useMemo(
    () => getEmployeeDedicatedAuthenticatorProfile(user),
    [user]
  );
  const entityBranding = useMemo(
    () => resolveDocumentBranding(user, { entityCode: identity.companyCode }),
    [user, identity.companyCode]
  );
  const existingStamp = useMemo(
    () => (isOpen ? getSessionCheckInStamp(user) : null),
    [isOpen, user]
  );

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setDeviceTelemetry(getCachedDeviceTelemetry());
    void resolveDeviceTelemetry()
      .then(async (snap) => {
        if (cancelled) return;
        setDeviceTelemetry(snap);
        const evalIp = await evaluateOrAutoAnchorOfficeDesktopIp(user, snap);
        if (!cancelled) {
          officeIpEvalRef.current = evalIp;
          setOfficeIpEval(evalIp);
        }
      })
      .catch(() => {
        // ignore telemetry probe failures
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, user]);

  const code128Svg = useMemo(
    () =>
      generateRealCode128BarcodeSvg(identity.badgeCode, {
        widthPx: 228,
        heightPx: 52,
        darkColor: '#141414',
        lightColor: '#ffffff',
        showText: true,
      }),
    [identity.badgeCode]
  );

  const qrCodeSvg = useMemo(
    () =>
      generateRealQrSvg(identity.qrPayload, {
        sizePx: 96,
        darkColor: '#141414',
        lightColor: '#ffffff',
        borderStyle: true,
      }),
    [identity.qrPayload]
  );

  const rollingDesktopToken = useMemo(() => {
    if (!desktopChallenge) return null;
    return computeRollingDesktopQrToken({
      challengeId: desktopChallenge.id,
      challengeSecret: desktopChallenge.challenge_secret,
      employeeKey: desktopChallenge.employee_key,
      nowMs: rollingTickMs,
    });
  }, [desktopChallenge, rollingTickMs]);

  const rollingDesktopQrSvg = useMemo(() => {
    if (!rollingDesktopToken) return '';
    return generateRealQrSvg(rollingDesktopToken.qrScanUrl || rollingDesktopToken.qrPayload, {
      sizePx: 204,
      darkColor: '#141414',
      lightColor: '#ffffff',
      borderStyle: true,
    });
  }, [rollingDesktopToken]);

  const stopCameraStream = useCallback(() => {
    cameraAttemptIdRef.current += 1;
    if (shutterCheckTimerRef.current !== null) {
      window.clearTimeout(shutterCheckTimerRef.current);
      shutterCheckTimerRef.current = null;
    }
    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // ignore track stop error
          }
        });
      } catch {
        // ignore
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  /**
   * Opens the live camera in Full 16:9 Wide-Angle (`1280x720`) so desks, office chairs,
   * monitors, and surrounding office items appear clearly around the employee.
   */
  const startCameraStream = useCallback(
    async (preferredFacing: 'user' | 'environment') => {
      stopCameraStream();
      const attemptId = ++cameraAttemptIdRef.current;
      setCameraState('starting');
      setCameraErrorAr('');
      setCameraShutterClosed(false);

      try {
        if (
          typeof navigator === 'undefined' ||
          !navigator.mediaDevices ||
          typeof navigator.mediaDevices.getUserMedia !== 'function'
        ) {
          if (!isMountedRef.current || attemptId !== cameraAttemptIdRef.current) return;
          setCameraState('blocked');
          setCameraErrorAr(
            isDesktopPc
              ? 'لا تتوفر كاميرا على هذا الكمبيوتر المكتبي — يمكنك استخدام خيار (باركود الشاشة ← مسح بالهاتف).'
              : 'الكاميرا غير مدعومة في هذا المتصفح — يمكنك المتابعة عبر البصمة أو الباركود الوظيفي.'
          );
          return;
        }

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: preferredFacing,
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              aspectRatio: { ideal: 16 / 9 },
            },
            audio: false,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: preferredFacing,
                width: { ideal: 1280 },
                height: { ideal: 720 },
                aspectRatio: { ideal: 16 / 9 },
              },
              audio: false,
            });
          } catch {
            // Fallback to standard constraints for legacy webcams
            stream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: preferredFacing,
                width: { ideal: 640 },
                height: { ideal: 480 },
              },
              audio: false,
            });
          }
        }

        if (!isMountedRef.current || attemptId !== cameraAttemptIdRef.current) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              // ignore
            }
          });
          return;
        }

        streamRef.current = stream;
        const firstTrack = stream.getVideoTracks()[0];
        if (firstTrack && (firstTrack.muted || firstTrack.readyState === 'ended')) {
          setCameraShutterClosed(true);
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch {
            // autoPlay handles playback
          }
        }
        if (!isMountedRef.current || attemptId !== cameraAttemptIdRef.current) return;
        setCameraState('active');

        // Sample a 24x14 frame after 900ms to detect closed laptop privacy shutters / disabled OEM webcams
        shutterCheckTimerRef.current = window.setTimeout(() => {
          shutterCheckTimerRef.current = null;
          if (!isMountedRef.current || attemptId !== cameraAttemptIdRef.current) return;
          try {
            const vEl = videoRef.current;
            if (!vEl || vEl.videoWidth <= 0 || vEl.videoHeight <= 0) {
              setCameraShutterClosed(true);
              return;
            }
            const sampleCanvas = document.createElement('canvas');
            sampleCanvas.width = 24;
            sampleCanvas.height = 14;
            const sCtx = sampleCanvas.getContext('2d');
            if (!sCtx) return;
            sCtx.drawImage(vEl, 0, 0, 24, 14);
            const px = sCtx.getImageData(0, 0, 24, 14).data;
            let darkCount = 0;
            const totalPixels = 24 * 14;
            for (let i = 0; i < px.length; i += 4) {
              const lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
              if (lum < 14) darkCount += 1;
            }
            if (darkCount / totalPixels >= 0.92) {
              setCameraShutterClosed(true);
            } else {
              // Automatically inspect office elements locally once frame stabilizes
              try {
                const fullSnap = document.createElement('canvas');
                fullSnap.width = Math.min(480, vEl.videoWidth);
                const r = vEl.videoHeight / Math.max(1, vEl.videoWidth);
                fullSnap.height = Math.max(200, Math.round(fullSnap.width * r));
                const fCtx = fullSnap.getContext('2d');
                if (fCtx) {
                  fCtx.drawImage(vEl, 0, 0, fullSnap.width, fullSnap.height);
                  const dUrl = fullSnap.toDataURL('image/jpeg', 0.78);
                  setCapturedSnapshot(dUrl);
                  void verifyOfficeEnvironmentFromSnapshot(dUrl, 'EMPLOYEE_WIDE')
                    .then((res) => {
                      if (isMountedRef.current && attemptId === cameraAttemptIdRef.current) {
                        setOfficeSceneResult(res);
                      }
                    })
                    .catch(() => {
                      // ignore auto scene inspection errors
                    });
                }
              } catch {
                // ignore auto scene inspection errors
              }
            }
          } catch {
            // ignore canvas sampling restrictions
          }
        }, 900);
      } catch {
        if (!isMountedRef.current || attemptId !== cameraAttemptIdRef.current) return;
        setCameraState('blocked');
        setCameraErrorAr(
          isDesktopPc
            ? 'تعذر فتح كاميرا الكمبيوتر أو الكاميرا ضعيفة/غير متصلة — اختر التبويب (٣. باركود الشاشة ← مسح بالهاتف) لإظهار الباركود ومسحه بجوالك.'
            : 'تعذر فتح الكاميرا تلقائياً (يرجى السماح بصلاحية الكاميرا في المتصفح أو المتابعة عبر الباركود الوظيفي).'
        );
      }
    },
    [isDesktopPc, stopCameraStream]
  );

  /**
   * Captures a wide 16:9 frame (`640x360`) preserving the full desk/chair/office background.
   */
  const captureVideoSnapshot = useCallback((): string | null => {
    try {
      const videoEl = videoRef.current;
      if (!videoEl || cameraState !== 'active' || videoEl.videoWidth <= 0) {
        return capturedSnapshot;
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(640, videoEl.videoWidth);
      const ratio = videoEl.videoHeight / Math.max(1, videoEl.videoWidth);
      canvas.height = Math.max(240, Math.round(canvas.width * ratio));
      const ctx = canvas.getContext('2d');
      if (!ctx) return capturedSnapshot;
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
      setCapturedSnapshot(dataUrl);
      return dataUrl;
    } catch {
      return capturedSnapshot;
    }
  }, [cameraState, capturedSnapshot]);

  const handleInspectOfficeSceneNow = useCallback(async () => {
    const snap = captureVideoSnapshot();
    if (!snap) {
      setErrorMessageAr('يرجى تشغيل الكاميرا أولاً لفحص بيئة المكتب والخلفية.');
      return null;
    }
    setIsCheckingScene(true);
    setErrorMessageAr('');
    try {
      const checkMode =
        activeTab === 'DESKTOP_PHONE_BRIDGE' && !isDesktopPc
          ? 'PHONE_SCANNING_MONITOR'
          : 'EMPLOYEE_WIDE';
      const res = await verifyOfficeEnvironmentFromSnapshot(snap, checkMode);
      setOfficeSceneResult(res);
      return res;
    } catch {
      setErrorMessageAr('تعذر فحص بيئة المكتب من الكاميرا حالياً.');
      return null;
    } finally {
      setIsCheckingScene(false);
    }
  }, [activeTab, captureVideoSnapshot, isDesktopPc]);

  const handleAnchorCurrentDesktopIp = async () => {
    setIsAnchoringIp(true);
    setErrorMessageAr('');
    try {
      const res = await registerCurrentDesktopAsOfficeAnchor({
        user,
        telemetryOverride: deviceTelemetry,
      });
      if (!res.ok) {
        setErrorMessageAr(res.reasonAr || 'تعذر تثبيت عنوان الـ IP.');
        return;
      }
      const nextEval = await evaluateOrAutoAnchorOfficeDesktopIp(user, deviceTelemetry);
      officeIpEvalRef.current = nextEval;
      setOfficeIpEval(nextEval);
      setStatusNoticeAr(
        `تم اعتماد وتثبيت عنوان IP هذا الكمبيوتر (${deviceTelemetry.ipAddress}) كمرجع رسمي لشبكة المكتب بنجاح.`
      );
    } catch {
      setErrorMessageAr('حدث خطأ أثناء تثبيت عنوان الـ IP الرسمي للمكتب.');
    } finally {
      setIsAnchoringIp(false);
    }
  };

  // Live clock + 1s ticker for 15-second rolling QR countdown + midnight rotation
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => {
      const nowObj = new Date();
      setRollingTickMs(nowObj.getTime());
      setTotpSecondsRemaining(getSecondsRemainingInTotpStep(nowObj.getTime()));
      setLiveTimeStr(
        nowObj.toLocaleTimeString('ar-SA', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
      const nextDateKey = `${nowObj.getFullYear()}-${String(nowObj.getMonth() + 1).padStart(2, '0')}-${String(nowObj.getDate()).padStart(2, '0')}`;
      setLiveDateKey((prev) => (prev === nextDateKey ? prev : nextDateKey));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  // Initialize Camera & Hardware Biometric detection immediately upon open
  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      setDesktopChallenge(null);
      setOfficeSceneResult(null);
      isCompletingRef.current = false;
      return;
    }

    isCompletingRef.current = false;
    setErrorMessageAr('');
    setStatusNoticeAr('');
    setBarcodeInput('');
    setPhoneBridgeCodeInput('');
    setCapturedSnapshot(null);
    setOfficeSceneResult(null);
    setDesktopBridgeError('');
    setDesktopPostScanCodeInput('');
    setScannedPhoneEntryCode('');
    setIsCameraFullWindow(false);
    setTotpCodeInput('');
    setShowTotpSetupQr(false);
    setCopiedTotpSecret(false);
    setTotpSecondsRemaining(getSecondsRemainingInTotpStep());

    const hasBarcodeDetector =
      typeof window !== 'undefined' && 'BarcodeDetector' in window;
    setOpticalScannerSupported(hasBarcodeDetector || typeof jsQR === 'function');

    if (mode === 'BADGE_VIEW') {
      setActiveTab('BARCODE');
      return;
    }

    // Default to fast 6-digit Google Authenticator TOTP without popping up Windows Hello or blocking on camera!
    setActiveTab('TOTP_AUTHENTICATOR');
    setCameraState('blocked');
    setStatusNoticeAr(
      mode === 'CHECK_IN'
        ? 'أدخل الرمز المكون من 6 أرقام من تطبيق Google Authenticator على جوالك لتسجيل الحضور فوراً.'
        : 'أدخل الرمز المكون من 6 أرقام من تطبيق Google Authenticator على جوالك لتسجيل الانصراف فوراً.'
    );

    let cancelled = false;
    detectPlatformBiometricSupport()
      .then((supported) => {
        if (!cancelled) {
          setBiometricSupported(supported);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBiometricSupported(false);
        }
      });

    return () => {
      cancelled = true;
      stopCameraStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode]);

  // Start camera stream on demand when user switches to BIOMETRIC, BARCODE, or smartphone DESKTOP_PHONE_BRIDGE
  useEffect(() => {
    if (!isOpen || mode === 'BADGE_VIEW') return;
    if (
      (activeTab === 'BIOMETRIC' || activeTab === 'BARCODE') &&
      !streamRef.current
    ) {
      void startCameraStream(facingMode);
    }
  }, [isOpen, mode, activeTab, facingMode, startCameraStream]);

  // Auto-focus 6-digit Google Authenticator input on TOTP_AUTHENTICATOR tab
  useEffect(() => {
    if (!isOpen || activeTab !== 'TOTP_AUTHENTICATOR' || mode === 'BADGE_VIEW') return;
    const id = window.setTimeout(() => {
      totpInputRef.current?.focus();
    }, 80);
    return () => window.clearTimeout(id);
  }, [isOpen, activeTab, mode]);

  // When switching to DESKTOP_PHONE_BRIDGE tab:
  // - On Desktop PC: create 15s rolling QR challenge & listen for phone scan in real time!
  // - On Smartphone: automatically switch to rear camera (`environment`) to scan the PC monitor!
  useEffect(() => {
    if (!isOpen || mode === 'BADGE_VIEW' || activeTab !== 'DESKTOP_PHONE_BRIDGE') {
      return;
    }

    let cancelled = false;
    let unsubscribeRealtime: (() => void) | undefined;

    if (isDesktopPc) {
      setDesktopBridgeError('');
      void createDesktopAttendanceQrChallenge({
        user: userRef.current,
        direction: mode,
        telemetryOverride: deviceTelemetryRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          if (!res.ok || !res.challenge) {
            setDesktopChallenge(null);
            setDesktopBridgeError(
              res.reasonAr || 'تعذر إنشاء جلسة باركود المكتب على هذا الجهاز.'
            );
            return;
          }
          setDesktopChallenge(res.challenge);
          if (res.officeEval) {
            officeIpEvalRef.current = res.officeEval;
            setOfficeIpEval(res.officeEval);
          }

          unsubscribeRealtime = subscribeToDesktopQrChallenge(
            res.challenge.id,
            async (verifiedRow) => {
              if (cancelled || isCompletingRef.current) return;
              isCompletingRef.current = true;
              setIsProcessing(true);
              let completed = false;
              try {
                const latestOfficeIpEval = res.officeEval ?? officeIpEvalRef.current;
                const result = await recordGateAttendanceAction({
                  user: userRef.current,
                  direction: mode,
                  channel: 'DESKTOP_QR_PHONE_SCAN',
                  cameraCaptured: true,
                  snapshotDataUrl: verifiedRow.office_snapshot_data_url || null,
                  officeIpMatched: true,
                  officeSceneVerified: true,
                  officeSceneVerdict:
                    verifiedRow.office_scene_verdict_ar ||
                    'تم مسح باركود شاشة كمبيوتر الشركة بكاميرا الهاتف من داخل المكتب',
                  officeSceneObjects: verifiedRow.office_scene_objects || [
                    'شاشة كمبيوتر الشركة',
                    'مكتب عمل',
                  ],
                  disableAutoOvertime: latestOfficeIpEval?.disableAutoOvertime ?? true,
                });
                stopCameraStream();
                completed = true;
                onVerifiedRef.current({
                  timeHHMM: result.timeHHMM,
                  workHours: result.workHours,
                  channel: 'DESKTOP_QR_PHONE_SCAN',
                  badgeCode: result.badgeCode,
                });
              } catch {
                if (!cancelled) {
                  setErrorMessageAr(
                    'تعذر توثيق الحضور بعد مسح باركود الشاشة. يرجى المحاولة مرة أخرى.'
                  );
                }
              } finally {
                if (!completed) {
                  isCompletingRef.current = false;
                }
                if (!cancelled) {
                  setIsProcessing(false);
                }
              }
            }
          );
        })
        .catch(() => {
          if (cancelled) return;
          setDesktopChallenge(null);
          setDesktopBridgeError('تعذر الاتصال بخدمة إنشاء باركود كمبيوتر المكتب. يرجى المحاولة مرة أخرى.');
        });
    } else {
      // On Smartphone: switch to rear camera (`environment`) so employee points phone at PC screen + desk
      if (facingMode !== 'environment') {
        setFacingMode('environment');
        void startCameraStream('environment');
      } else if (cameraState !== 'active') {
        void startCameraStream('environment');
      }
    }

    return () => {
      cancelled = true;
      if (unsubscribeRealtime) unsubscribeRealtime();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode, activeTab, isDesktopPc, stopCameraStream, startCameraStream]);

  // Focus barcode input when switching to BARCODE tab
  useEffect(() => {
    if (!isOpen || activeTab !== 'BARCODE' || mode === 'BADGE_VIEW') return;
    const id = window.setTimeout(() => {
      barcodeInputRef.current?.focus();
    }, 120);
    return () => window.clearTimeout(id);
  }, [isOpen, activeTab, mode]);

  const completeGateVerification = useCallback(
    async (channel: GateVerificationChannel) => {
      if (isCompletingRef.current || mode === 'BADGE_VIEW') return;
      isCompletingRef.current = true;
      setIsProcessing(true);
      setErrorMessageAr('');
      let completed = false;

      try {
        const snap = captureVideoSnapshot();
        const cameraCaptured = Boolean(snap || cameraState === 'active');

        // Verify wide-angle office elements locally if a real frame was captured
        let sceneCheck = officeSceneResult;
        if (snap && snap.startsWith('data:image/') && !sceneCheck) {
          sceneCheck = await verifyOfficeEnvironmentFromSnapshot(snap, 'EMPLOYEE_WIDE');
          setOfficeSceneResult(sceneCheck);
        }

        if (
          channel !== 'GOOGLE_AUTHENTICATOR_TOTP' &&
          sceneCheck &&
          !sceneCheck.isOfficeEnvironment
        ) {
          setErrorMessageAr(
            `رفض التحقق المحلي من عناصر المكتب: (${sceneCheck.verdictAr}) — يرجى فتح عدسة الكاميرا وإظهار المكتب والعناصر المحيطة بوضوح.`
          );
          return;
        }

        const latestOfficeIpEval = officeIpEvalRef.current;
        const result = await recordGateAttendanceAction({
          user,
          direction: mode,
          channel,
          cameraCaptured,
          snapshotDataUrl: snap,
          officeIpMatched: latestOfficeIpEval?.ipMatchesOffice,
          officeSceneVerified: sceneCheck?.isOfficeEnvironment,
          officeSceneVerdict: sceneCheck?.verdictAr,
          officeSceneObjects: sceneCheck?.detectedObjectsAr,
          disableAutoOvertime: latestOfficeIpEval?.disableAutoOvertime ?? true,
        });

        stopCameraStream();
        completed = true;
        onVerified({
          timeHHMM: result.timeHHMM,
          workHours: result.workHours,
          channel,
          badgeCode: result.badgeCode,
        });
      } catch {
        setErrorMessageAr('حدث خطأ أثناء تسجيل حركة الحضور والانصراف. يرجى المحاولة مرة أخرى.');
      } finally {
        if (!completed) {
          isCompletingRef.current = false;
        }
        setIsProcessing(false);
      }
    },
    [
      captureVideoSnapshot,
      cameraState,
      mode,
      officeSceneResult,
      onVerified,
      stopCameraStream,
      user,
    ]
  );

  // Handler for Smartphone scanning the Desktop PC's 15-second Rolling QR / 6-digit Screen Code
  const handlePhoneVerifyDesktopQr = useCallback(
    async (rawInput: string) => {
      if (isProcessing || isCompletingRef.current || mode === 'BADGE_VIEW') return;
      setIsProcessing(true);
      setErrorMessageAr('');
      let completed = false;

      try {
        const snap = captureVideoSnapshot();
        const res = await verifyDesktopQrFromEmployeePhone({
          user,
          scannedInput: rawInput,
          phoneLiveSnapshotDataUrl: snap,
          telemetryOverride: deviceTelemetry,
        });

        if (!res.ok) {
          if (res.sceneResult) setOfficeSceneResult(res.sceneResult);
          setErrorMessageAr(res.reasonAr || 'تعذر مطابقة باركود شاشة كمبيوتر المكتب.');
          return;
        }

        if (res.sceneResult) setOfficeSceneResult(res.sceneResult);
        if ((res as { postScanUnlockCode?: string }).postScanUnlockCode) {
          setScannedPhoneEntryCode((res as { postScanUnlockCode?: string }).postScanUnlockCode || '');
        }
        isCompletingRef.current = true;

        const latestOfficeIpEval = officeIpEvalRef.current;
        const gateRes = await recordGateAttendanceAction({
          user,
          direction: mode,
          channel: 'DESKTOP_QR_PHONE_SCAN',
          cameraCaptured: true,
          snapshotDataUrl: snap,
          officeIpMatched: true,
          officeSceneVerified: true,
          officeSceneVerdict:
            res.sceneResult?.verdictAr ||
            'تم مسح باركود شاشة كمبيوتر الشركة بكاميرا الهاتف الحية',
          officeSceneObjects: res.sceneResult?.detectedObjectsAr || [
            'شاشة كمبيوتر الشركة',
            'مكتب عمل',
          ],
          disableAutoOvertime: latestOfficeIpEval?.disableAutoOvertime ?? true,
        });

        stopCameraStream();
        completed = true;
        onVerified({
          timeHHMM: gateRes.timeHHMM,
          workHours: gateRes.workHours,
          channel: 'DESKTOP_QR_PHONE_SCAN',
          badgeCode: gateRes.badgeCode,
        });
      } catch {
        setErrorMessageAr('حدث خطأ أثناء مطابقة باركود شاشة كمبيوتر المكتب. يرجى المحاولة مرة أخرى.');
      } finally {
        if (!completed) {
          isCompletingRef.current = false;
        }
        setIsProcessing(false);
      }
    },
    [
      captureVideoSnapshot,
      deviceTelemetry,
      isProcessing,
      mode,
      onVerified,
      stopCameraStream,
      user,
    ]
  );

  // Continuous live camera Barcode/QR optical detection (supports BarcodeDetector + universal jsQR for iOS/Android!)
  useEffect(() => {
    const isScanningTab =
      activeTab === 'BARCODE' || (activeTab === 'DESKTOP_PHONE_BRIDGE' && !isDesktopPc);
    if (
      !isOpen ||
      mode === 'BADGE_VIEW' ||
      !isScanningTab ||
      cameraState !== 'active'
    ) {
      return;
    }

    const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: any })
      .BarcodeDetector;
    let detector: any = null;
    if (BarcodeDetectorCtor) {
      try {
        detector = new BarcodeDetectorCtor({
          formats: ['qr_code', 'code_128', 'code_39', 'ean_13'],
        });
      } catch {
        try {
          detector = new BarcodeDetectorCtor();
        } catch {
          detector = null;
        }
      }
    }

    const scanCanvas = document.createElement('canvas');
    const handleScannedRawValue = (rawVal: string) => {
      const normalizedDeskQr = extractDeskQrPayload(rawVal);

      // 1. Desktop Rolling QR Code (`https://.../launcher?desk_qr=...` or `KAS-DESK-QR|...`)
      if (normalizedDeskQr.toUpperCase().startsWith('KAS-DESK-QR|')) {
        setPhoneBridgeCodeInput(normalizedDeskQr);
        void handlePhoneVerifyDesktopQr(normalizedDeskQr);
        return true;
      }

      // 2. Standard Employee Daily Badge Code
      if (activeTab === 'BARCODE') {
        const check = verifyEmployeeBarcodeInput(rawVal, user);
        if (check.valid) {
          setBarcodeInput(check.matchedCode);
          void completeGateVerification('BARCODE_CAMERA');
          return true;
        } else if (check.crossEmployeeMismatch) {
          setErrorMessageAr(check.reasonAr || 'الباركود الممسوح يخص موظفاً آخر.');
          void logCrossEmployeeGateMismatch({
            currentUser: user,
            attemptedInput: rawVal,
            otherEmployeeName: check.otherEmployeeName,
            direction: mode === 'CHECK_OUT' ? 'CHECK_OUT' : 'CHECK_IN',
          });
          return true;
        }
      }
      return false;
    };

    let stopped = false;
    const scanTimer = window.setInterval(async () => {
      if (stopped || isCompletingRef.current || !videoRef.current) return;
      const vEl = videoRef.current;
      if (vEl.readyState < 2 || vEl.videoWidth <= 0) return;

      try {
        // Engine 1: Browser BarcodeDetector
        if (detector) {
          const detected = await detector.detect(vEl);
          if (Array.isArray(detected) && detected.length > 0) {
            for (const item of detected) {
              const rawVal = String(item?.rawValue || '').trim();
              if (rawVal && handleScannedRawValue(rawVal)) {
                return;
              }
            }
          }
        }

        // Engine 2: Universal pure-JS jsQR fallback (works on iPhone Safari, Firefox & Desktop webcams)
        if (typeof jsQR === 'function') {
          const w = Math.min(480, vEl.videoWidth);
          const h = Math.max(200, Math.round(w * (vEl.videoHeight / Math.max(1, vEl.videoWidth))));
          scanCanvas.width = w;
          scanCanvas.height = h;
          const ctx = scanCanvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(vEl, 0, 0, w, h);
            const imgData = ctx.getImageData(0, 0, w, h);
            const code = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
            if (code?.data) {
              handleScannedRawValue(String(code.data).trim());
            }
          }
        }
      } catch {
        // ignore transient frame scan errors
      }
    }, 450);

    return () => {
      stopped = true;
      window.clearInterval(scanTimer);
    };
  }, [
    isOpen,
    mode,
    activeTab,
    isDesktopPc,
    cameraState,
    user,
    completeGateVerification,
    handlePhoneVerifyDesktopQr,
  ]);

  const verifyTotpDigitsNow = useCallback(
    async (rawDigits: string) => {
      const digits = rawDigits.replace(/\D/g, '').slice(0, 6);
      if (digits.length !== 6 || isProcessing || isCompletingRef.current) return;
      setIsProcessing(true);
      setErrorMessageAr('');
      try {
        const res = await verifyEmployeeSpecificTotpCode(user, digits);
        if (!res.valid) {
          if (res.crossEmployeeMismatch && mode !== 'BADGE_VIEW') {
            void logCrossEmployeeGateMismatch({
              currentUser: user,
              attemptedInput: `TOTP:${digits}`,
              otherEmployeeName: res.otherEmployeeName,
              direction: mode === 'CHECK_OUT' ? 'CHECK_OUT' : 'CHECK_IN',
            });
          }
          setErrorMessageAr(res.reasonAr);
          setIsProcessing(false);
          return;
        }
        setIsProcessing(false);
        await completeGateVerification('GOOGLE_AUTHENTICATOR_TOTP');
      } catch {
        setErrorMessageAr('تعذر التحقق من رمز Google Authenticator حالياً. يرجى المحاولة مرة أخرى.');
        setIsProcessing(false);
      }
    },
    [completeGateVerification, isProcessing, mode, user]
  );

  const handleTotpFormSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const digits = totpCodeInput.replace(/\D/g, '');
    if (digits.length !== 6) {
      setErrorMessageAr('يرجى إدخال الرمز المكون من 6 أرقام من تطبيق Google Authenticator على جوالك.');
      return;
    }
    await verifyTotpDigitsNow(digits);
  };

  const handleCopyTotpSecret = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(totpProfile.totpSecret);
        if (!isMountedRef.current) return;
        setCopiedTotpSecret(true);
        window.setTimeout(() => {
          if (isMountedRef.current) setCopiedTotpSecret(false);
        }, 1800);
      }
    } catch {
      // ignore
    }
  };

  const handleBiometricVerify = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    setErrorMessageAr('');

    try {
      const bioRes = await authenticateWithHardwareBiometric(user);
      if (bioRes.ok) {
        setIsProcessing(false);
        await completeGateVerification('BIOMETRIC_CAMERA');
        return;
      }

      if (bioRes.fallbackToBarcode) {
        setActiveTab('BARCODE');
        setStatusNoticeAr(
          bioRes.reasonAr ||
            'تعذر الوصول لمستشعر البصمة — تم التفعيل التلقائي للتحقق عبر الباركود الوظيفي.'
        );
      } else if (bioRes.reasonAr) {
        setActiveTab('BARCODE');
        setStatusNoticeAr(
          `${bioRes.reasonAr} — تم تحويلك تلقائياً إلى البطاقة والباركود للدخول السريع أو اختيار باركود الشاشة للهاتف.`
        );
      }
    } catch {
      setActiveTab('BARCODE');
      setStatusNoticeAr(
        'تعذر التحقق عبر مستشعر البصمة حالياً — تم تحويلك تلقائياً إلى التحقق عبر الباركود الوظيفي.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleManualOrScannerBarcodeSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isProcessing) return;

    const validation = verifyEmployeeBarcodeInput(barcodeInput, user);
    if (!validation.valid) {
      if (validation.crossEmployeeMismatch && mode !== 'BADGE_VIEW') {
        void logCrossEmployeeGateMismatch({
          currentUser: user,
          attemptedInput: barcodeInput,
          otherEmployeeName: validation.otherEmployeeName,
          direction: mode === 'CHECK_OUT' ? 'CHECK_OUT' : 'CHECK_IN',
        });
      }
      setErrorMessageAr(
        validation.reasonAr || 'رمز الباركود المدخل غير مطابق لبطاقة الموظف المعتمدة.'
      );
      return;
    }

    await completeGateVerification(
      cameraState === 'active' ? 'BARCODE_CAMERA' : 'BARCODE_SCANNER'
    );
  };

  const handleDigitalBadgeInstantVerify = async () => {
    if (isProcessing) return;
    setBarcodeInput(identity.badgeCode);
    await completeGateVerification(
      cameraState === 'active' ? 'BARCODE_CAMERA' : 'BARCODE_SCANNER'
    );
  };

  const handleToggleFacingMode = () => {
    const next = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(next);
    void startCameraStream(next);
  };

  const handleCopyBadgeCode = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(identity.badgeCode);
        if (!isMountedRef.current) return;
        setCopiedCode(true);
        if (copyBadgeTimerRef.current !== null) {
          window.clearTimeout(copyBadgeTimerRef.current);
        }
        copyBadgeTimerRef.current = window.setTimeout(() => {
          copyBadgeTimerRef.current = null;
          if (isMountedRef.current) {
            setCopiedCode(false);
          }
        }, 1800);
      }
    } catch {
      // ignore
    }
  };

  const handleRefreshDesktopChallenge = async () => {
    setDesktopBridgeError('');
    setDesktopPostScanCodeInput('');
    try {
      const res = await createDesktopAttendanceQrChallenge({
        user,
        direction: mode === 'CHECK_OUT' ? 'CHECK_OUT' : 'CHECK_IN',
        telemetryOverride: deviceTelemetry,
      });
      if (res.ok && res.challenge) {
        setDesktopChallenge(res.challenge);
        if (res.officeEval) {
          officeIpEvalRef.current = res.officeEval;
          setOfficeIpEval(res.officeEval);
        }
      } else if (res.reasonAr) {
        setDesktopBridgeError(res.reasonAr);
      }
    } catch {
      setDesktopBridgeError('تعذر تجديد جلسة باركود الشاشة حالياً. يرجى المحاولة مرة أخرى.');
    }
  };

  const handleDesktopPostScanCodeSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!desktopChallenge || isProcessing || isCompletingRef.current) return;
    setIsProcessing(true);
    setErrorMessageAr('');
    let completed = false;
    try {
      const verifyRes = await verifyPostScanCodeOnDesktop({
        challenge: desktopChallenge,
        enteredCode: desktopPostScanCodeInput,
      });
      if (!verifyRes.ok) {
        setErrorMessageAr(verifyRes.reasonAr || 'الكود المدخل غير مطابق.');
        return;
      }
      isCompletingRef.current = true;
      const snap = captureVideoSnapshot();
      const sceneCheck = snap
        ? await verifyOfficeEnvironmentFromSnapshot(snap, 'EMPLOYEE_WIDE')
        : null;
      const latestOfficeIpEval = officeIpEvalRef.current;
      const result = await recordGateAttendanceAction({
        user,
        direction: mode === 'CHECK_OUT' ? 'CHECK_OUT' : 'CHECK_IN',
        channel: 'DESKTOP_QR_PHONE_SCAN',
        cameraCaptured: Boolean(snap),
        snapshotDataUrl: snap,
        officeIpMatched: latestOfficeIpEval?.ipMatchesOffice ?? true,
        officeSceneVerified: sceneCheck?.isOfficeEnvironment ?? true,
        officeSceneVerdict:
          sceneCheck?.verdictAr ||
          'تم مسح باركود الكمبيوتر بالهاتف وإدخال كود التحقق بنجاح',
        officeSceneObjects: sceneCheck?.detectedObjectsAr || [
          'باركود الهاتف الممسوح',
          'كود تحقق مطابق',
        ],
        disableAutoOvertime: latestOfficeIpEval?.disableAutoOvertime ?? true,
      });
      stopCameraStream();
      completed = true;
      onVerified({
        timeHHMM: result.timeHHMM,
        workHours: result.workHours,
        channel: 'DESKTOP_QR_PHONE_SCAN',
        badgeCode: result.badgeCode,
      });
    } catch {
      setErrorMessageAr('حدث خطأ أثناء تأكيد كود التحقق. يرجى المحاولة مرة أخرى.');
    } finally {
      if (!completed) {
        isCompletingRef.current = false;
      }
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  const isCheckIn = mode === 'CHECK_IN';
  const isCheckOut = mode === 'CHECK_OUT';
  const isBadgeOnly = mode === 'BADGE_VIEW';

  const headerTitle = isBadgeOnly
    ? 'بطاقة الباركود الوظيفي وحالة البصمة للجلسة.'
    : isCheckIn
    ? 'بوابة الحضور السريع عبر Google Authenticator (6 أرقام).'
    : 'بوابة الانصراف السريع عبر Google Authenticator (6 أرقام).';

  const headerSubtitle = isBadgeOnly
    ? 'يمكنك طباعة بطاقة الباركود المعتمدة أو التحقق من IP الجهاز المسجل وحالة مطابقة شبكة المكتب.'
    : isCheckIn
    ? 'أدخل الرمز المكون من 6 أرقام من تطبيق Google Authenticator على جوالك للدخول الفوري خلال ثانيتين — أو استخدم البصمة/الباركود من التبويبات المساندة.'
    : 'أدخل الرمز المكون من 6 أرقام من تطبيق Google Authenticator على جوالك لتوثيق الانصراف الفوري.';

  return (
    <div
      data-slot="biometric-attendance-gate-modal"
      data-gate-mode={mode}
      dir="rtl"
      className={`fixed inset-0 z-[2600] bg-[#141414]/80 backdrop-blur-sm overflow-y-auto overscroll-contain ${
        isBadgeOnly ? 'flex items-start sm:items-center justify-center p-2 sm:p-5' : 'p-0 block'
      }`}
    >
      <div
        data-printable-modal="true"
        className={`w-full bg-[#ffffff] text-[#141414] overflow-x-hidden shrink-0 ${
          isBadgeOnly
            ? 'max-w-5xl rounded-[24px] sm:rounded-[28px] border border-[#e0e0e0] my-auto max-h-[92vh] max-h-[92dvh] overflow-y-auto'
            : 'min-h-screen min-h-[100dvh] max-w-none rounded-none border-0 flex flex-col justify-between pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]'
        }`}
      >
        {/* Top Institutional Header */}
        <div className="px-3.5 sm:px-6 py-3 sm:py-3.5 bg-[#ffffff] border-b border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-[15px] bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
              {isCheckOut ? (
                <LogOut className="w-5 h-5 text-[#ffffff]" color="#ffffff" stroke="#ffffff" />
              ) : isBadgeOnly ? (
                <QrCode className="w-5 h-5 text-[#ffffff]" color="#ffffff" stroke="#ffffff" />
              ) : (
                <Fingerprint className="w-5 h-5 text-[#ffffff]" color="#ffffff" stroke="#ffffff" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-lg font-bold text-[#141414] m-0 leading-snug">
                  {headerTitle}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold font-mono text-[#262626]">
                  {liveTimeStr}
                </span>
              </div>
              <p className="text-[11.5px] sm:text-xs text-[#707070] mt-0.5 leading-relaxed m-0">
                {headerSubtitle}
              </p>
            </div>
          </div>

          {(isCheckOut || isBadgeOnly) && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="h-9 px-3.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#262626] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors no-print"
            >
              <X className="w-3.5 h-3.5 text-[#262626]" data-colored-icon="true" />
              <span>{isCheckOut ? 'إلغاء والبقاء في النظام' : 'إغلاق'}</span>
            </button>
          )}
        </div>

        {/* Employee & Entity Identity Strip + Registered Device IP, Office IP Match & Browser */}
        <div className="px-3.5 sm:px-6 py-2.5 bg-[#f3f3f3] border-b border-[#e0e0e0] space-y-1.5 text-xs shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-[#141414]">
                {user.full_name || user.username || 'موظف معتمد'}
              </span>
              <span className="text-[#707070]">•</span>
              <span className="text-[#707070] font-medium">
                {user.role || user.department_name_ar || 'الإدارة التشغيلية'}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] font-semibold text-[#262626]">
                <Building2 className="w-3 h-3 text-[#262626] shrink-0" data-colored-icon="true" />
                <span>{entityBranding.displayNameAr}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {existingStamp && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  <CheckCircle2 className="w-3 h-3 text-[#ffffff] shrink-0" data-colored-icon="true" />
                  <span>وقت الدخول المسجل: {existingStamp.checkInTime}</span>
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] font-mono font-bold text-[11px] text-[#141414]">
                {identity.badgeCode}
              </span>
            </div>
          </div>

          {/* Live Client IP + Trusted Office Desktop IP Match + Browser/Device */}
          <div
            data-slot="gate-device-ip-browser-strip"
            className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-[#e0e0e0]/80 text-[11px] no-print"
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] font-mono font-bold text-[#141414]">
                <Globe className="w-3 h-3 shrink-0" />
                <span dir="ltr">IP: {deviceTelemetry.ipAddress}</span>
              </span>

              {officeIpEval?.anchor && (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold ${
                    officeIpEval.ipMatchesOffice
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'bg-[#ffffff] text-[#141414] border border-[#141414]'
                  }`}
                >
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>
                    {officeIpEval.ipMatchesOffice
                      ? 'مطابق لـ IP المكتب الأساسي'
                      : `مختلف عن IP المكتب (${officeIpEval.anchor.office_ip_address})`}
                  </span>
                </span>
              )}

              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] font-semibold text-[#141414]">
                {deviceTelemetry.deviceType === 'mobile' || deviceTelemetry.deviceType === 'tablet' ? (
                  <Smartphone className="w-3 h-3 shrink-0" />
                ) : (
                  <Laptop className="w-3 h-3 shrink-0" />
                )}
                <span>
                  {deviceTelemetry.browserLabel} • {deviceTelemetry.osLabel} ({deviceTelemetry.deviceModel})
                </span>
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-[10.5px] text-[#707070]">
                معرف الجهاز: <strong className="text-[#141414]">{deviceTelemetry.deviceFingerprint}</strong>
              </span>
              {isDesktopPc && canManageOfficeAnchor && !officeIpEval?.ipMatchesOffice && (
                <button
                  type="button"
                  disabled={isAnchoringIp}
                  onClick={() => void handleAnchorCurrentDesktopIp()}
                  className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10.5px] font-bold cursor-pointer hover:bg-[#262626]"
                >
                  {isAnchoringIp ? 'جاري التثبيت...' : 'تثبيت IP هذا الكمبيوتر كمرجع للمكتب'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Main Body Grid — Responsive Camera + Verification Controls */}
        <div
          className={`flex-1 p-3 sm:p-4 lg:p-5 grid grid-cols-1 ${
            isBadgeOnly ? 'lg:grid-cols-1' : 'lg:grid-cols-12'
          } gap-3.5 sm:gap-4 items-stretch content-start lg:content-stretch`}
        >
          {/* Column 1: Live Wide-Angle Camera + Local Non-AI Office Elements Verifier */}
          {!isBadgeOnly && (
            <div
              className={
                isCameraFullWindow
                  ? 'fixed inset-0 z-[2800] w-full min-h-screen min-h-[100dvh] overflow-y-auto bg-[#141414] text-[#ffffff] flex flex-col justify-between p-3 sm:p-5 space-y-3 no-print'
                  : `${
                      activeTab === 'TOTP_AUTHENTICATOR' && cameraState !== 'active'
                        ? 'order-2 lg:order-1'
                        : 'order-1'
                    } lg:col-span-7 flex flex-col justify-between bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-3 sm:p-4 space-y-2.5 no-print min-w-0`
              }
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div
                  className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold ${
                    isCameraFullWindow ? 'text-[#ffffff]' : 'text-[#141414]'
                  }`}
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>الكاميرا العريضة الكاملة (فحص محلي لعناصر المكتب)</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                      cameraState === 'active'
                        ? isCameraFullWindow
                          ? 'bg-[#ffffff] text-[#141414]'
                          : 'bg-[#141414] text-[#ffffff]'
                        : 'bg-[#ffffff] text-[#707070] border border-[#e0e0e0]'
                    }`}
                  >
                    {cameraState === 'active'
                      ? 'زاوية عريضة 16:9 نشطة'
                      : cameraState === 'starting'
                      ? 'جاري تشغيل الكاميرا...'
                      : 'كاميرا ضعيفة / غير مفعلة'}
                  </span>
                  <button
                    type="button"
                    data-slot="toggle-camera-full-window-btn"
                    onClick={() => setIsCameraFullWindow((prev) => !prev)}
                    className={`h-7 px-2.5 rounded-full text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      isCameraFullWindow
                        ? 'bg-[#262626] text-[#ffffff] border border-[#525252]'
                        : 'bg-[#ffffff] text-[#141414] border border-[#e0e0e0] hover:bg-[#e0e0e0]'
                    }`}
                  >
                    {isCameraFullWindow ? (
                      <>
                        <Minimize2 className="w-3 h-3 shrink-0" />
                        <span>إرجاع وضع النافذة المقسمة</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3 h-3 shrink-0" />
                        <span>تكبير الكاميرا بكامل الشاشة</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Responsive 16:9 Camera Viewport (adapts to phones, tablets, laptops & desktops without clipping controls) */}
              <div
                className={`relative w-full rounded-[18px] bg-[#141414] overflow-hidden flex items-center justify-center border border-[#262626] flex-1 ${
                  isCameraFullWindow
                    ? 'min-h-[68vh] min-h-[68dvh] h-full'
                    : activeTab === 'TOTP_AUTHENTICATOR' && cameraState !== 'active'
                    ? 'min-h-[175px] sm:min-h-[210px] lg:min-h-[290px] xl:min-h-[360px]'
                    : 'aspect-video min-h-[200px] sm:min-h-[250px] lg:min-h-[310px] xl:min-h-[380px] max-h-[44vh] lg:max-h-[54vh]'
                }`}
              >
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  data-slot="gate-live-camera-video"
                  className={`w-full h-full object-cover ${
                    facingMode === 'user' ? 'scale-x-[-1]' : ''
                  } ${cameraState === 'active' ? 'opacity-100' : 'opacity-0'}`}
                />

                {/* Wide Office Framing Guide */}
                {cameraState === 'active' && (
                  <div className="pointer-events-none absolute inset-2.5 border border-dashed border-[#ffffff]/65 rounded-[14px] flex flex-col justify-between p-2">
                    <div className="flex items-center justify-between gap-1.5 flex-wrap">
                      <span className="text-[10px] font-mono text-[#ffffff] bg-[#141414]/75 px-2 py-0.5 rounded-full">
                        {isCheckIn ? 'WIDE 16:9 • OFFICE CHECK-IN' : 'WIDE 16:9 • OFFICE CHECK-OUT'}
                      </span>
                      <span className="text-[10px] font-bold text-[#ffffff] bg-[#141414]/75 px-2 py-0.5 rounded-full">
                        أظهر المكتب / الكرسي المكتبي بالخلفية
                      </span>
                    </div>
                    <div className="text-[10.5px] font-semibold text-[#ffffff] bg-[#141414]/80 px-2.5 py-1 rounded-full text-center self-center">
                      {cameraShutterClosed
                        ? 'غطاء الكاميرا مغلق أو الكاميرا معطلة في إعدادات Windows — افتح الغطاء أو استخدم خيار باركود الشاشة للهاتف'
                        : activeTab === 'DESKTOP_PHONE_BRIDGE' && !isDesktopPc
                        ? 'وجّه كاميرا الهاتف الخلفية نحو شاشة كمبيوتر المكتب وسطح المكتب'
                        : activeTab === 'BARCODE'
                        ? 'وجّه بطاقة الباركود مع ظهور خلفية المكتب'
                        : 'الكاميرا العريضة ترصد المكتب والكراسي لمنع التحضير من السكن'}
                    </div>
                  </div>
                )}

                {cameraState === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-[#ffffff] p-4 text-center space-y-2">
                    <RefreshCw className="w-7 h-7 animate-spin text-[#ffffff]" />
                    <span className="text-xs font-semibold">
                      جاري فتح الكاميرا العريضة الكاملة (16:9)...
                    </span>
                  </div>
                )}

                {cameraState === 'blocked' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-[#ffffff] p-4 text-center space-y-2.5">
                    {activeTab === 'TOTP_AUTHENTICATOR' && !cameraErrorAr ? (
                      <>
                        <KeyRound className="w-8 h-8 text-[#ffffff]" />
                        <div className="text-xs sm:text-sm font-bold text-[#ffffff]">
                          وضع الدخول السريع بدون كاميرا إجبارية (رمز Google Authenticator)
                        </div>
                        <p className="text-[11.5px] text-[#e0e0e0] max-w-md leading-relaxed m-0">
                          أدخل الـ 6 أرقام من تطبيق Google Authenticator في اللوحة الجانبية للدخول فوراً بدون الحاجة لفتح الكاميرا أو مستشعر بصمة — أو يمكنك تشغيل الكاميرا اختيارياً لتوثيق الصورة.
                        </p>
                        <button
                          type="button"
                          onClick={() => void startCameraStream(facingMode)}
                          className="h-8 px-3.5 rounded-full bg-[#ffffff] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>تشغيل الكاميرا التوثيقية (اختياري)</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <CameraOff className="w-7 h-7 text-[#adadad]" />
                        <p className="text-[11px] text-[#e0e0e0] leading-relaxed m-0">
                          {cameraErrorAr ||
                            'لم يتم تفعيل الكاميرا — اضغط إعادة التشغيل أو استخدم رمز Google Authenticator (6 أرقام).'}
                        </p>
                        <div className="flex items-center gap-1.5 flex-wrap justify-center">
                          <button
                            type="button"
                            onClick={() => void startCameraStream(facingMode)}
                            className="h-8 px-3 rounded-full bg-[#ffffff] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>إعادة تشغيل الكاميرا</span>
                          </button>
                          {isDesktopPc && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('DESKTOP_PHONE_BRIDGE')}
                              className="h-8 px-3 rounded-full bg-[#262626] border border-[#ffffff]/30 text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Monitor className="w-3 h-3" />
                              <span>إظهار باركود الشاشة للهاتف</span>
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Local Office Scene Verification Result Pill */}
              {officeSceneResult && (
                <div
                  className={`p-2.5 rounded-[14px] border text-[11px] space-y-1 ${
                    officeSceneResult.isOfficeEnvironment
                      ? 'bg-[#ffffff] border-[#e0e0e0] text-[#141414]'
                      : 'bg-[#ffffff] border-[#141414] text-[#141414]'
                  }`}
                >
                  <div className="font-bold flex items-center justify-between gap-1">
                    <span>{officeSceneResult.verdictAr}</span>
                    <span className="font-mono text-[10px] text-[#707070]">
                      {officeSceneResult.confidence}%
                    </span>
                  </div>
                  {officeSceneResult.detectedObjectsAr.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {officeSceneResult.detectedObjectsAr.map((obj, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-semibold"
                        >
                          {obj}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Camera Controls Footer + Local Office Background Check Trigger */}
              <div className="flex items-center justify-between flex-wrap gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={handleToggleFacingMode}
                  className="h-8 px-2.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <SwitchCamera className="w-3.5 h-3.5 shrink-0" />
                  <span>{facingMode === 'user' ? 'للكاميرا الخلفية' : 'للكاميرا الأمامية'}</span>
                </button>

                {cameraState === 'active' && (
                  <button
                    type="button"
                    disabled={isCheckingScene}
                    onClick={() => void handleInspectOfficeSceneNow()}
                    className="h-8 px-3 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border border-[#525252]"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>{isCheckingScene ? 'جاري فحص العناصر...' : 'فحص عناصر المكتب محلياً'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void startCameraStream(facingMode)}
                  className="h-8 px-2.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3 h-3 shrink-0" />
                  <span>تحديث</span>
                </button>
              </div>
            </div>
          )}

          {/* Column 2: 4-Mode Segmented Controls (Google Authenticator 6-Digit Primary / Biometric / Barcode / Screen QR) */}
          <div
            className={`${
              isBadgeOnly
                ? 'col-span-1'
                : `${
                    activeTab === 'TOTP_AUTHENTICATOR' && cameraState !== 'active'
                      ? 'order-1 lg:order-2'
                      : 'order-2'
                  } lg:col-span-5`
            } flex flex-col justify-between space-y-3 min-w-0`}
          >
            {!isBadgeOnly && (
              <div
                role="tablist"
                aria-label="وسيلة التحقق من الحضور والانصراف"
                className="p-1 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] grid grid-cols-2 sm:grid-cols-4 gap-1 no-print"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'TOTP_AUTHENTICATOR'}
                  data-slot="gate-tab-totp"
                  onClick={() => {
                    setActiveTab('TOTP_AUTHENTICATOR');
                    setErrorMessageAr('');
                  }}
                  className={`min-h-10 py-1.5 px-2 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'TOTP_AUTHENTICATOR'
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>١. رمز الجوال (6 أرقام)</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'BIOMETRIC'}
                  data-slot="gate-tab-biometric"
                  onClick={() => {
                    setActiveTab('BIOMETRIC');
                    setErrorMessageAr('');
                  }}
                  className={`min-h-10 py-1.5 px-2 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'BIOMETRIC'
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  <Fingerprint className="w-3.5 h-3.5 shrink-0" />
                  <span>٢. البصمة</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'BARCODE'}
                  data-slot="gate-tab-barcode"
                  onClick={() => {
                    setActiveTab('BARCODE');
                    setErrorMessageAr('');
                  }}
                  className={`min-h-10 py-1.5 px-2 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'BARCODE'
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>٣. الباركود</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'DESKTOP_PHONE_BRIDGE'}
                  data-slot="gate-tab-desktop-bridge"
                  onClick={() => {
                    setActiveTab('DESKTOP_PHONE_BRIDGE');
                    setErrorMessageAr('');
                  }}
                  className={`min-h-10 py-1.5 px-2 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'DESKTOP_PHONE_BRIDGE'
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  {isDesktopPc ? (
                    <Monitor className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {isDesktopPc ? '٤. باركود الشاشة' : '٤. مسح الشاشة'}
                  </span>
                </button>
              </div>
            )}

            {/* Status / Fallback Notice */}
            {statusNoticeAr && !isBadgeOnly && (
              <div className="px-3.5 py-2 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs text-[#141414] flex items-start gap-2 no-print">
                <Clock className="w-4 h-4 shrink-0 mt-0.5 text-[#141414]" />
                <span className="leading-relaxed font-medium">{statusNoticeAr}</span>
              </div>
            )}

            {/* Error Alert */}
            {errorMessageAr && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-[16px] bg-[#f3f3f3] border border-[#141414] text-xs text-[#141414] flex items-start gap-2 no-print"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#141414]" />
                <span className="leading-relaxed font-bold">{errorMessageAr}</span>
              </div>
            )}

            {/* TAB 0 (DEFAULT): FAST 6-DIGIT GOOGLE AUTHENTICATOR TOTP */}
            {activeTab === 'TOTP_AUTHENTICATOR' && !isBadgeOnly && (
              <form
                onSubmit={(e) => void handleTotpFormSubmit(e)}
                className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-4 sm:p-5 space-y-4 flex-1 flex flex-col justify-between no-print"
              >
                <div className="space-y-3.5">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-[15px] bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
                      <KeyRound className="w-5 h-5 text-[#ffffff]" data-colored-icon="true" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#141414] m-0">
                        {isCheckIn
                          ? 'الدخول الفوري برمز Google Authenticator (6 أرقام)'
                          : 'الانصراف الفوري برمز Google Authenticator (6 أرقام)'}
                      </h3>
                      <p className="text-xs text-[#707070] mt-0.5 m-0 leading-relaxed">
                        افتح تطبيق <strong>Google Authenticator</strong> على جوالك وأدخل الـ 6 أرقام الخاصة بحسابك الوظيفي — يتم الدخول تلقائياً بمجرد إكمال الرقم السادس.
                      </p>
                    </div>
                  </div>

                  <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label
                        htmlFor="employee-totp-6digit-input"
                        className="font-bold text-[#141414]"
                      >
                        رمز المصادقة المكون من 6 أرقام:
                      </label>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] font-mono text-[11px] font-bold text-[#141414]">
                        يتجدد خلال {totpSecondsRemaining} ثانية
                      </span>
                    </div>

                    <input
                      id="employee-totp-6digit-input"
                      ref={totpInputRef}
                      data-slot="totp-6digit-gate-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={7}
                      dir="ltr"
                      value={totpCodeInput}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setTotpCodeInput(digitsOnly);
                        if (errorMessageAr) setErrorMessageAr('');
                        if (digitsOnly.length === 6) {
                          void verifyTotpDigitsNow(digitsOnly);
                        }
                      }}
                      placeholder="000000"
                      className="w-full h-14 px-4 rounded-[16px] bg-[#ffffff] border border-[#e0e0e0] text-[#141414] font-mono text-2xl font-bold text-center tracking-[0.38em] outline-none focus:border-[#141414] focus:ring-2 focus:ring-[#141414] transition-all"
                    />

                    <div className="w-full h-1.5 rounded-full bg-[#e0e0e0] overflow-hidden">
                      <div
                        className="h-full bg-[#141414] transition-all duration-700"
                        style={{
                          width: `${Math.max(4, Math.round((totpSecondsRemaining / 30) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Optional First-Time Phone Pairing Drawer */}
                  <div className="rounded-[18px] border border-[#e0e0e0] bg-[#ffffff] p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-[#525252]">
                        لم تربط تطبيق Google Authenticator بجوالك بعد؟
                      </span>
                      <button
                        type="button"
                        data-slot="toggle-totp-setup-qr-btn"
                        onClick={() => setShowTotpSetupQr((prev) => !prev)}
                        className="h-8 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[11px] font-bold text-[#141414] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <QrCode className="w-3.5 h-3.5 shrink-0" />
                        <span>{showTotpSetupQr ? 'إخفاء باركود الربط' : 'إظهار باركود الربط لأول مرة'}</span>
                      </button>
                    </div>

                    {showTotpSetupQr && (
                      <div className="pt-2 border-t border-[#f0f0f0] flex flex-col sm:flex-row items-center gap-3">
                        <div
                          className="bg-[#ffffff] p-2 rounded-[14px] border border-[#e0e0e0] shrink-0 max-w-full [&_svg]:max-w-full [&_svg]:h-auto"
                          dangerouslySetInnerHTML={{ __html: totpProfile.qrSvg }}
                        />
                        <div className="flex-1 space-y-2 text-xs min-w-0 w-full">
                          <div className="font-bold text-[#141414]">
                            امسح هذا الباركود لمرة واحدة فقط بتطبيق Google Authenticator:
                          </div>
                          <p className="text-[11px] text-[#707070] leading-relaxed m-0">
                            افتح تطبيق Google Authenticator على الآيفون أو الأندرويد ← اضغط (+) ← مسح رمز QR، ثم اكتب الـ 6 أرقام التي ستظهر لك في الخانة أعلاه.
                          </p>
                          <div className="flex items-center gap-1.5">
                            <code
                              dir="ltr"
                              className="flex-1 px-2.5 py-1.5 rounded-[10px] bg-[#f3f3f3] border border-[#e0e0e0] font-mono text-[10.5px] font-bold text-[#141414] truncate"
                            >
                              {totpProfile.totpSecret}
                            </code>
                            <button
                              type="button"
                              onClick={() => void handleCopyTotpSecret()}
                              className="h-8 px-2.5 rounded-full bg-[#141414] text-[#ffffff] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              {copiedTotpSecret ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedTotpSecret ? 'تم النسخ' : 'نسخ المفتاح'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="submit"
                    data-slot="totp-verify-primary-btn"
                    disabled={isProcessing || totpCodeInput.replace(/\D/g, '').length !== 6}
                    className="w-full min-h-12 py-2.5 px-5 rounded-full bg-[#141414] hover:bg-[#262626] disabled:opacity-50 text-[#ffffff] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    {isCheckIn ? (
                      <LogIn className="w-4 h-4 shrink-0" />
                    ) : (
                      <LogOut className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {isProcessing
                        ? 'جاري التحقق من الرمز...'
                        : isCheckIn
                        ? 'تأكيد الرمز (6 أرقام) وتسجيل الدخول فوراً'
                        : 'تأكيد الرمز (6 أرقام) وتسجيل الخروج فوراً'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {/* TAB 1: HARDWARE BIOMETRIC + WIDE OFFICE CAMERA */}
            {activeTab === 'BIOMETRIC' && !isBadgeOnly && (
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-4 sm:p-5 space-y-4 flex-1 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-[15px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center text-[#141414] shrink-0">
                      <Fingerprint className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-[#141414] m-0">
                        {isCheckIn
                          ? 'التحقق بالبصمة + الكاميرا العريضة ومطابقة IP المكتب'
                          : 'التحقق بالبصمة + الكاميرا العريضة لتسجيل الانصراف'}
                      </h3>
                      <p className="text-xs text-[#707070] mt-0.5 m-0 leading-relaxed">
                        تُفتح الكاميرا بزاوية كاملة (16:9) لرصد المكتب والكراسي في الخلفية ومطابقة الـ IP الأساسي للمكتب لمنع التسجيل من غرف السكن في نفس المبنى.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div className="p-3 rounded-[16px] bg-[#f3f3f3] text-xs space-y-1">
                      <div className="text-[#707070] font-medium">حالة مستشعر البصمة</div>
                      <div className="font-bold text-[#141414]">
                        {biometricSupported === null
                          ? 'جاري الفحص...'
                          : biometricSupported
                          ? 'متاح ومفعّل على الجهاز'
                          : 'غير متوفر — استخدم الباركود أو شاشة المكتب'}
                      </div>
                    </div>
                    <div className="p-3 rounded-[16px] bg-[#f3f3f3] text-xs space-y-1">
                      <div className="text-[#707070] font-medium">حالة مطابقة IP المكتب الأساسي</div>
                      <div className="font-bold text-[#141414]">
                        {officeIpEval?.statusLabelAr || 'جاري التحقق من عنوان الشبكة...'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  <button
                    type="button"
                    data-slot="biometric-verify-primary-btn"
                    disabled={isProcessing}
                    onClick={() => void handleBiometricVerify()}
                    className="w-full min-h-12 py-2.5 px-4 sm:px-6 rounded-full bg-[#141414] hover:bg-[#262626] disabled:opacity-60 text-[#ffffff] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 text-center leading-snug cursor-pointer transition-colors"
                  >
                    {isCheckIn ? (
                      <LogIn className="w-4 h-4 shrink-0" />
                    ) : (
                      <LogOut className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {isProcessing
                        ? 'جاري التحقق من البصمة وبيئة المكتب...'
                        : isCheckIn
                        ? 'تأكيد البصمة والكاميرا المكتبية لتسجيل الدخول'
                        : 'تأكيد البصمة والكاميرا المكتبية لتسجيل الخروج'}
                    </span>
                  </button>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-slot="switch-to-barcode-fallback-btn"
                      onClick={() => {
                        setActiveTab('BARCODE');
                        setErrorMessageAr('');
                      }}
                      className="w-full min-h-10 py-2 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <ScanLine className="w-4 h-4 shrink-0" />
                      <span>عبر البطاقة والباركود ({identity.badgeCode})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('DESKTOP_PHONE_BRIDGE');
                        setErrorMessageAr('');
                      }}
                      className="w-full min-h-10 py-2 px-3 rounded-full bg-[#ffffff] hover:bg-[#f3f3f3] border border-[#141414] text-[#141414] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      {isDesktopPc ? (
                        <Monitor className="w-4 h-4 shrink-0" />
                      ) : (
                        <Smartphone className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {isDesktopPc
                          ? 'كاميرا الكمبيوتر ضعيفة؟ باركود للهاتف'
                          : 'مسح باركود كمبيوتر الشركة بالهاتف'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: BARCODE FALLBACK + PRINTABLE SCANNABLE EMPLOYEE CARD */}
            {(activeTab === 'BARCODE' || isBadgeOnly) && (
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-4 sm:p-5 space-y-4 flex-1 flex flex-col justify-between">
                {!isBadgeOnly && (
                  <form
                    onSubmit={(e) => void handleManualOrScannerBarcodeSubmit(e)}
                    className="space-y-3 no-print"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label
                        htmlFor="employee-barcode-gate-input"
                        className="text-xs font-bold text-[#141414] inline-flex items-center gap-1.5"
                      >
                        <ScanLine className="w-4 h-4 shrink-0" />
                        <span>
                          امسح الباركود بالكاميرا / قارئ الباركود أو أدخل رمز البطاقة:
                        </span>
                      </label>
                      {opticalScannerSupported && cameraState === 'active' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-bold text-[#141414]">
                          المسح البصري التلقائي مفعّل
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="employee-barcode-gate-input"
                        ref={barcodeInputRef}
                        data-slot="barcode-gate-input"
                        type="text"
                        dir="ltr"
                        value={barcodeInput}
                        onChange={(e) => {
                          setBarcodeInput(e.target.value);
                          if (errorMessageAr) setErrorMessageAr('');
                        }}
                        placeholder={`${identity.badgeCode} / ${identity.shortPinCode}`}
                        className="flex-1 h-11 px-4 rounded-[16px] bg-[#f0f0f0] text-[#141414] font-mono text-sm font-bold outline-none focus:bg-[#ffffff] focus:ring-2 focus:ring-[#141414] transition-all"
                      />
                      <button
                        type="submit"
                        data-slot="barcode-submit-btn"
                        disabled={isProcessing}
                        className="h-11 px-5 rounded-full bg-[#141414] hover:bg-[#262626] disabled:opacity-60 text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {isCheckIn ? 'دخول بالباركود' : 'خروج بالباركود'}
                        </span>
                      </button>
                    </div>
                  </form>
                )}

                {/* Scannable Employee Barcode & QR Card */}
                <div
                  data-printable-card="true"
                  className="erp-printable-sheet p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <div className="text-[11px] font-semibold text-[#707070]">
                        بطاقة الباركود الوظيفي المعتمدة — {entityBranding.displayNameAr}
                      </div>
                      <div className="text-sm font-bold text-[#141414]">
                        {user.full_name || user.username} •{' '}
                        <span className="font-mono">{identity.badgeCode}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 no-print">
                      <button
                        type="button"
                        onClick={() => void handleCopyBadgeCode()}
                        className="h-8 px-3 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedCode ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedCode ? 'تم النسخ' : 'نسخ الرمز'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) =>
                          printSpecificElement(
                            e.currentTarget.closest<HTMLElement>('[data-printable-card="true"]')
                          )
                        }
                        className="h-8 px-3 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>طباعة البطاقة</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-[#ffffff] p-3.5 rounded-[16px] border border-[#e0e0e0]">
                    <div className="flex flex-col items-center sm:items-start gap-1.5 max-w-full min-w-0">
                      <div
                        className="max-w-full overflow-hidden [&_svg]:max-w-full [&_svg]:h-auto"
                        dangerouslySetInnerHTML={{ __html: code128Svg }}
                      />
                      <span className="text-[11px] text-[#707070] font-mono text-center sm:text-right">
                        الرمز اليومي المختصر: <strong className="text-[#141414]">{identity.shortPinCode}</strong> •{' '}
                        <span className="text-[#141414] font-semibold">يتجدد تلقائياً كل يوم ({identity.validForDate})</span>
                      </span>
                    </div>
                    <div
                      className="shrink-0 max-w-full [&_svg]:max-w-full [&_svg]:h-auto"
                      dangerouslySetInnerHTML={{ __html: qrCodeSvg }}
                    />
                  </div>

                  {!isBadgeOnly && (
                    <button
                      type="button"
                      data-slot="verify-digital-badge-btn"
                      disabled={isProcessing}
                      onClick={() => void handleDigitalBadgeInstantVerify()}
                      className="w-full h-10 px-4 rounded-full bg-[#141414] hover:bg-[#262626] disabled:opacity-60 text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors no-print"
                    >
                      <QrCode className="w-4 h-4 shrink-0" />
                      <span>
                        {isCheckIn
                          ? 'مسح البطاقة الرقمية المعتمدة مع الكاميرا لتسجيل الدخول فوراً'
                          : 'مسح البطاقة الرقمية المعتمدة مع الكاميرا لتسجيل الخروج فوراً'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: LOW-CAMERA COMPANY DESKTOP QR ⇄ EMPLOYEE PHONE SCAN BRIDGE */}
            {activeTab === 'DESKTOP_PHONE_BRIDGE' && !isBadgeOnly && (
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-4 sm:p-5 space-y-4 flex-1 flex flex-col justify-between no-print">
                {isDesktopPc ? (
                  /* === DESKTOP PC VIEW: SHOWS 15-SECOND ROLLING QR ON COMPANY MONITOR === */
                  <>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 rounded-[14px] bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
                            <Monitor className="w-5 h-5 text-[#ffffff]" data-colored-icon="true" />
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-[#141414] m-0">
                              باركود كمبيوتر الشركة (للأجهزة بدون كاميرا أو ضعيفة الكاميرا)
                            </h3>
                            <p className="text-[11.5px] text-[#707070] m-0">
                              افتح النظام من جوالك واختر (٣. مسح باركود كمبيوتر المكتب) ووجّه كاميرا الجوال نحو هذه الشاشة ليفتح النظام هنا تلقائياً!
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRefreshDesktopChallenge()}
                          className="h-8 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[11px] font-bold text-[#141414] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>تجديد الجلسة</span>
                        </button>
                      </div>

                      {desktopBridgeError && (
                        <div className="p-3 rounded-[16px] bg-[#f3f3f3] border border-[#141414] text-xs font-bold text-[#141414]">
                          {desktopBridgeError}
                        </div>
                      )}
                    </div>

                    {desktopChallenge && rollingDesktopToken && (
                      <div className="p-3.5 sm:p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] flex flex-col xl:flex-row items-center justify-between gap-3.5">
                        <div className="bg-[#ffffff] p-2.5 rounded-[18px] border border-[#e0e0e0] shrink-0 flex flex-col items-center gap-1.5 max-w-full">
                          <div
                            data-slot="desktop-rolling-qr-svg"
                            className="max-w-[180px] sm:max-w-[204px] [&_svg]:max-w-full [&_svg]:h-auto"
                            dangerouslySetInnerHTML={{ __html: rollingDesktopQrSvg }}
                          />
                          <span className="text-[10px] font-mono font-bold text-[#141414]">
                            يتجدد تلقائياً خلال {rollingDesktopToken.secondsRemaining} ثانية
                          </span>
                        </div>

                        <div className="flex-1 space-y-2.5 text-center xl:text-right w-full min-w-0">
                          <div className="text-xs font-bold text-[#141414]">
                            ١. وجّه كاميرا هاتفك وامسح الباركود ليظهر لك كود الدخول على الهاتف
                          </div>
                          <p className="text-[11px] text-[#525252] leading-relaxed m-0">
                            عند مسح الباركود بكاميرا الهاتف سيظهر كود مكوّن من 6 أرقام على شاشة جوالك — أدخله هنا لتسجيل الدخول فوراً (أو أكّد الفتح مباشرة من الهاتف):
                          </p>

                          <form
                            onSubmit={(e) => void handleDesktopPostScanCodeSubmit(e)}
                            className="space-y-2 pt-1"
                          >
                            <label
                              htmlFor="desktop-post-scan-code-input"
                              className="block text-[11px] font-bold text-[#141414]"
                            >
                              ٢. أدخل الكود الظاهر على الهاتف بعد المسح:
                            </label>
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                id="desktop-post-scan-code-input"
                                data-slot="desktop-post-scan-code-input"
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                dir="ltr"
                                value={desktopPostScanCodeInput}
                                onChange={(e) => {
                                  setDesktopPostScanCodeInput(e.target.value);
                                  if (errorMessageAr) setErrorMessageAr('');
                                }}
                                placeholder="أدخل الكود بعد المسح..."
                                className="flex-1 h-11 px-4 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] font-mono text-base font-bold text-center tracking-[0.22em] text-[#141414] outline-none focus:border-[#141414]"
                              />
                              <button
                                type="submit"
                                data-slot="desktop-post-scan-code-submit"
                                disabled={isProcessing || !desktopPostScanCodeInput.trim()}
                                className="h-11 px-4 rounded-full bg-[#141414] hover:bg-[#262626] disabled:opacity-50 text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                              >
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span>تأكيد الكود والدخول</span>
                              </button>
                            </div>
                          </form>

                          <div className="w-full h-1.5 rounded-full bg-[#e0e0e0] overflow-hidden">
                            <div
                              className="h-full bg-[#141414] transition-all duration-700"
                              style={{
                                width: `${Math.round(
                                  (rollingDesktopToken.secondsRemaining / 15) * 100
                                )}%`,
                              }}
                            />
                          </div>
                          <p className="text-[11px] text-[#525252] leading-relaxed m-0">
                            مقفل أمنياً على حسابك (<strong>{user.full_name || user.username}</strong>) وعنوان IP المكتب (<span className="font-mono">{desktopChallenge.desktop_ip}</span>) — لا يظهر الكود إلا بعد مسح الهاتف الفعلي.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="px-3.5 py-2.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between text-xs">
                      <span className="font-bold text-[#141414] inline-flex items-center gap-1.5">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>بانتظار مسح الباركود من هاتفك وإدخال الكود أو الفتح التلقائي على هذا الكمبيوتر...</span>
                      </span>
                    </div>
                  </>
                ) : (
                  /* === SMARTPHONE VIEW: SCANS THE COMPANY DESKTOP MONITOR + OFFICE DESK === */
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handlePhoneVerifyDesktopQr(phoneBridgeCodeInput);
                    }}
                    className="space-y-3.5 flex-1 flex flex-col justify-between"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-[14px] bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
                          <Smartphone className="w-5 h-5 text-[#ffffff]" data-colored-icon="true" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-[#141414] m-0">
                            مسح باركود شاشة كمبيوتر الشركة المكتبي من الهاتف
                          </h3>
                          <p className="text-xs text-[#707070] m-0 leading-relaxed">
                            وجّه كاميرا هاتفك الخلفية مباشرة نحو شاشة كمبيوتر المكتب (بحيث تظهر الشاشة والمكتب في الكاميرا) لمسح الـ QR تلقائياً أو أدخل الرمز المتجدد الظاهر على الشاشة:
                          </p>
                        </div>
                      </div>

                      {scannedPhoneEntryCode && (
                        <div className="p-3.5 rounded-[16px] bg-[#141414] text-[#ffffff] text-center space-y-1">
                          <div className="text-[11px] text-[#adadad] font-semibold">
                            تم مسح باركود الكمبيوتر بنجاح — كود الدخول الناتج:
                          </div>
                          <div
                            dir="ltr"
                            data-slot="scanned-phone-entry-code"
                            className="font-mono text-2xl font-bold tracking-[0.25em]"
                          >
                            {scannedPhoneEntryCode}
                          </div>
                        </div>
                      )}

                      <div className="p-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2">
                        <label
                          htmlFor="phone-desktop-qr-code-input"
                          className="block text-xs font-bold text-[#141414]"
                        >
                          الرمز المتجدد الظاهر الآن على شاشة كمبيوتر الشركة (6 أرقام تتغير كل 15 ثانية):
                        </label>
                        <input
                          id="phone-desktop-qr-code-input"
                          data-slot="phone-desktop-qr-input"
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          value={phoneBridgeCodeInput}
                          onChange={(e) => {
                            setPhoneBridgeCodeInput(e.target.value);
                            if (errorMessageAr) setErrorMessageAr('');
                          }}
                          placeholder="مثال: 482915"
                          className="w-full h-11 px-4 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] font-mono text-base font-bold text-center tracking-widest text-[#141414] outline-none focus:border-[#141414]"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isProcessing || cameraState !== 'active'}
                      className="w-full min-h-12 py-2.5 px-5 rounded-full bg-[#141414] hover:bg-[#262626] disabled:opacity-60 text-[#ffffff] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        {isProcessing
                          ? 'جاري التحقق من شاشة المكتب وفتح الكمبيوتر...'
                          : cameraState !== 'active'
                          ? 'يرجى السماح للكاميرا الخلفية أولاً لتوثيق شاشة المكتب'
                          : isCheckIn
                          ? 'تأكيد مسح شاشة المكتب وفتح كمبيوتر الشركة الآن'
                          : 'تأكيد مسح شاشة المكتب لتوثيق الانصراف الآن'}
                      </span>
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Governance & Account Switch Bar */}
        <div className="px-3.5 sm:px-6 py-3 bg-[#141414] text-[#ffffff] flex flex-wrap items-center justify-between gap-2.5 text-xs shrink-0 no-print">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#ffffff] shrink-0" />
            <span className="text-[#e0e0e0]">
              حماية السكن المشترك مفعّلة: مطابقة IP المكتب الأساسي • كاميرا عريضة 16:9 • جسر باركود الكمبيوتر للهاتف
            </span>
          </div>

          {isCheckIn && onSwitchAccount && (
            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                onSwitchAccount();
              }}
              className="h-8 px-3.5 rounded-full bg-[#262626] hover:bg-[#3f3f46] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تبديل الحساب / العودة لشاشة الدخول</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default BiometricCameraAttendanceGateModal;

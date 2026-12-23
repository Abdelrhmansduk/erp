import React, { useCallback, useEffect, useState } from 'react';
import { Cloud, CloudOff, Fingerprint, KeyRound, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import {
  isDummySupabase,
  isSupabaseConfigured,
  supabase,
  SUPABASE_SESSION_EXPIRED_EVENT,
} from '../../services/supabaseClient';
import {
  ensureSupabaseSession,
  ensureSupabaseSessionFromGoogleToken,
  hasSupabaseSession,
  recoverSupabaseSessionFromEdgeOrGoogle,
  SUPABASE_SESSION_READY_EVENT,
} from '../../services/supabaseSessionBridge';
import { refreshFirebaseIdToken } from '../../services/firebaseClient';
import { getLinkedGoogleAccountForKasEmail } from '../../services/authService';
import { verifyAuthorizedUserBiometricLogin } from '../../services/webAuthnBiometricService';
import {
  hasActiveSupabaseAuthSession,
  realErpDataStore,
} from '../../services/realErpDataStore';
import { notificationPopupEngine } from '../../services/notificationPopupEngine';

export const OPEN_CLOUD_SYNC_MODAL_EVENT = 'kas-open-cloud-sync-modal';

interface CloudSyncSessionActivationBannerProps {
  email: string;
  fullName?: string;
}

export const CloudSyncSessionActivationBanner: React.FC<CloudSyncSessionActivationBannerProps> = ({
  email,
  fullName,
}) => {
  const [checking, setChecking] = useState(true);
  const [needsActivation, setNeedsActivation] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cleanEmail = (email || '').trim().toLowerCase();

  const verifyOrAutoBridge = useCallback(async () => {
    if (
      !cleanEmail ||
      !isSupabaseConfigured ||
      isDummySupabase ||
      import.meta.env?.MODE === 'test'
    ) {
      setChecking(false);
      setNeedsActivation(false);
      return;
    }

    setChecking(true);
    try {
      if ((await hasSupabaseSession(cleanEmail)) && hasActiveSupabaseAuthSession()) {
        // Also verify server-side that the JWT was not revoked (e.g., after password rotation)
        const liveUser = await supabase.auth.getUser().catch(() => null);
        if (liveUser?.data?.user?.id && !liveUser.error) {
          setNeedsActivation(false);
          setModalOpen(false);
          void realErpDataStore.flushPendingSyncQueue();
          return;
        }
      }

      // Attempt silent recovery via verified Edge HttpOnly cookie or Firebase Google ID token
      const edgeOrGoogle = await recoverSupabaseSessionFromEdgeOrGoogle(cleanEmail);
      if (edgeOrGoogle.ok && (await hasSupabaseSession(cleanEmail))) {
        setNeedsActivation(false);
        setModalOpen(false);
        await realErpDataStore.flushPendingSyncQueue();
        return;
      }

      // Fallback check for Firebase Google ID token bridge
      const fbToken = await refreshFirebaseIdToken();
      if (fbToken) {
        const googleBridge = await ensureSupabaseSessionFromGoogleToken(cleanEmail, fbToken);
        if (googleBridge.ok && (await hasSupabaseSession(cleanEmail))) {
          setNeedsActivation(false);
          setModalOpen(false);
          await realErpDataStore.flushPendingSyncQueue();
          return;
        }
      }

      setNeedsActivation(true);
      setModalOpen(false);
    } finally {
      setChecking(false);
    }
  }, [cleanEmail]);

  useEffect(() => {
    void verifyOrAutoBridge();
  }, [verifyOrAutoBridge]);

  useEffect(() => {
    const onSessionReady = () => {
      if (hasActiveSupabaseAuthSession()) {
        setNeedsActivation(false);
        setModalOpen(false);
        setErrorMsg(null);
      }
    };
    const onOpenModal = () => {
      setModalOpen(true);
      setErrorMsg(null);
    };
    const onSessionExpired = () => {
      void verifyOrAutoBridge();
    };
    window.addEventListener(SUPABASE_SESSION_READY_EVENT, onSessionReady);
    window.addEventListener(OPEN_CLOUD_SYNC_MODAL_EVENT, onOpenModal);
    window.addEventListener(SUPABASE_SESSION_EXPIRED_EVENT, onSessionExpired);
    return () => {
      window.removeEventListener(SUPABASE_SESSION_READY_EVENT, onSessionReady);
      window.removeEventListener(OPEN_CLOUD_SYNC_MODAL_EVENT, onOpenModal);
      window.removeEventListener(SUPABASE_SESSION_EXPIRED_EVENT, onSessionExpired);
    };
  }, [verifyOrAutoBridge]);

  const handlePasswordActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = password.trim();
    if (!trimmed) {
      setErrorMsg('يرجى إدخال كلمة المرور المؤسسية المعتمدة لتوثيق الجلسة السحابية.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const linkedGoogle = getLinkedGoogleAccountForKasEmail(cleanEmail)?.googleEmail;
      const res = await ensureSupabaseSession(cleanEmail, trimmed, linkedGoogle);
      if (!res.ok) {
        setErrorMsg(
          res.error === 'Invalid credentials'
            ? 'كلمة المرور المدخلة غير مطابقة لكلمة المرور المؤسسية المعتمدة لهذا الحساب.'
            : `تعذر تفعيل الجلسة السحابية: ${res.error || 'خطأ في الاتصال'}`
        );
        return;
      }
      const syncedCount = await realErpDataStore.flushPendingSyncQueue();
      setPassword('');
      setNeedsActivation(false);
      setModalOpen(false);
      notificationPopupEngine.success(
        'تم تفعيل المزامنة السحابية بنجاح',
        syncedCount > 0
          ? `تم توثيق الجلسة السحابية ورفع ${syncedCount} سجل إلى قاعدة البيانات لتظهر فوراً في الجوال وجميع المتصفحات.`
          : 'تم ربط هذا المتصفح بقاعدة البيانات السحابية بنجاح؛ جميع التعديلات تتزامن الآن لحظياً بين أجهزتك.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometricActivate = async () => {
    setBiometricBusy(true);
    setErrorMsg(null);
    try {
      const bioRes = await verifyAuthorizedUserBiometricLogin(cleanEmail);
      if (!bioRes.success) {
        setErrorMsg(
          bioRes.errorMessage ||
            'تعذر التحقق بالبصمة على هذا الجهاز؛ يرجى إدخال كلمة المرور المؤسسية لمرة واحدة.'
        );
        return;
      }
      if (!hasActiveSupabaseAuthSession()) {
        setErrorMsg('تم التحقق من البصمة محلياً؛ يرجى إدخال كلمة المرور لمرة واحدة لإصدار مفتاح السحابة.');
        return;
      }
      const syncedCount = await realErpDataStore.flushPendingSyncQueue();
      setNeedsActivation(false);
      setModalOpen(false);
      notificationPopupEngine.success(
        'تم تفعيل المزامنة السحابية بالبصمة',
        syncedCount > 0
          ? `تم رفع ${syncedCount} سجل محفوظ في هذا المتصفح إلى قاعدة البيانات السحابية بنجاح.`
          : 'تم ربط الجلسة بقاعدة البيانات السحابية بنجاح.'
      );
    } finally {
      setBiometricBusy(false);
    }
  };

  if (checking || !needsActivation) return null;

  return (
    <>
      {/* Persistent Top Notice Bar when modal is minimized */}
      <div
        dir="rtl"
        className="w-full bg-[#171717] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-[#2E2E2E] z-40"
      >
        <div className="flex items-center gap-2.5 text-xs sm:text-sm">
          <CloudOff className="w-4 h-4 text-[#ffffff] shrink-0" />
          <span className="font-medium">
            تنبيه مزامنة سحابية: جلستك في هذا المتصفح محلية من إصدار سابق — فعّل الربط السحابي لمرة واحدة لرفع ومزامنة البيانات مع الجوال والمتصفحات الأخرى.
          </span>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white text-[#171717] text-xs font-bold hover:bg-[#EBEBEB] transition cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>تفعيل المزامنة ورفع البيانات الآن</span>
        </button>
      </div>

      {modalOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-white border border-[#EBEBEB] overflow-hidden">
            <div className="px-6 pt-6 pb-4 border-b border-[#F0F0F0] flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#171717] text-white flex items-center justify-center shrink-0">
                  <Cloud className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#171717]">
                    تفعيل المزامنة السحابية بين الأجهزة
                  </h3>
                  <p className="text-xs text-[#707070] mt-0.5">
                    ربط مباشر بقاعدة البيانات السحابية دون فقدان أي بيانات محلية
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="إغلاق مؤقت"
                className="p-1.5 rounded-full text-[#707070] hover:bg-[#F5F5F5] hover:text-[#171717] transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePasswordActivate} className="p-6 space-y-4">
              <div className="rounded-2xl bg-[#F7F7F7] border border-[#EBEBEB] p-3.5 text-xs text-[#404040] leading-relaxed">
                جلستك الحالية للحساب{' '}
                <span className="font-bold text-[#171717]">
                  {fullName ? `${fullName} (${cleanEmail})` : cleanEmail}
                </span>{' '}
                محفوظة من جلسة سابقة قبل تفعيل التوثيق السحابي المباشر. أدخل كلمة المرور المؤسسية{' '}
                <strong className="text-[#171717]">لمرة واحدة فقط</strong> ليقوم النظام فوراً برفع جميع البيانات المضافة في هذا المتصفح ومزامنتها مع الجوال والأجهزة الأخرى.
              </div>

              <div>
                <label className="block text-xs font-bold text-[#171717] mb-1.5">
                  كلمة المرور المؤسسية المعتمدة ({cleanEmail})
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    autoComplete="current-password"
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="أدخل كلمة المرور لتوثيق الجلسة السحابية..."
                    className="w-full rounded-2xl border border-[#DEDEDE] bg-white pr-10 pl-4 py-2.5 text-sm text-[#171717] focus:outline-none focus:border-[#171717]"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-2xl bg-[#f3f3f3] border border-[#141414] px-3.5 py-2.5 text-xs text-[#141414] font-semibold">
                  {errorMsg}
                </div>
              )}

              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={submitting || biometricBusy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#171717] text-white py-2.5 px-4 text-sm font-bold hover:bg-[#2E2E2E] disabled:opacity-60 transition cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جاري توثيق السحابة ورفع البيانات...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>تفعيل المزامنة السحابية ورفع البيانات الآن</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={submitting || biometricBusy}
                  onClick={() => void handleBiometricActivate()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[#DEDEDE] bg-[#F7F7F7] text-[#171717] py-2 px-4 text-xs font-bold hover:bg-[#EBEBEB] disabled:opacity-60 transition cursor-pointer"
                >
                  {biometricBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Fingerprint className="w-3.5 h-3.5" />
                  )}
                  <span>أو التفعيل عبر البصمة المسجلة على الجهاز</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};

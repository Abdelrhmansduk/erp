import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { HospBootstrap } from '../types/hospitality';
import {
  HospDeviceRevokedError,
  adoptPairingCredentialsFromUrl,
  bootstrapDevice,
  claimApkSamePairingHandoff,
  flushDeviceOfflineQueue,
  hydrateDeviceCredentialsFromVault,
  pairDevice,
  readCachedBootstrap,
  readDeviceToken,
  sendHeartbeat,
  subscribeToTopics,
  type HospRealtimeStatus,
} from './shared/deviceClient';
import { subscribeOfflineQueueCount } from './shared/hospOfflineQueue';
import { extractPairingCodeFromUrl, hospErrorMessage } from './shared/hospitalityLogic';
import { unlockHospitalityAudio } from './shared/soundEngine';
import { PairingScreen } from './shared/PairingScreen';
import { HospitalityLottie } from './shared/HospitalityLottie';
import { registerDynamicHospCompanies } from './shared/HospIcons';
import { TabletHeader } from './shared/TabletHeader';
import { HospInstallAndBackgroundModal } from './shared/HospInstallAndBackgroundModal';
import {
  HOSP_BG_TICK_EVENT,
  downloadHospitalityAndroidApk,
  isRunningInsideNativeAndroidApk,
  triggerBackgroundOfflineSyncTag,
} from './shared/hospBackgroundEngine';
import { LocationHome } from './customer/LocationHome';
import { StationHome } from './kds/StationHome';
import { DeliveryHome } from './delivery/DeliveryHome';

const HEARTBEAT_MS = 25_000;

type Phase =
  | { kind: 'loading' }
  | { kind: 'unpaired'; message?: string; initialCode?: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: HospBootstrap };

function stripPairingParam(): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('pair');
    url.searchParams.delete('apk');
    url.hash = '';
    window.history.replaceState(null, '', url.toString());
  } catch {
    // ignore
  }
}

export function HospitalityApp() {
  const [phase, setPhase] = useState<Phase>(() => {
    // Boot immediately into the live tablet screen if a token + cached bootstrap snapshot exist
    if (typeof window !== 'undefined' && readDeviceToken()) {
      const cached = readCachedBootstrap();
      if (cached) {
        if (cached.companies) registerDynamicHospCompanies(cached.companies);
        registerDynamicHospCompanies([cached.company]);
        return { kind: 'ready', data: cached };
      }
    }
    return { kind: 'loading' };
  });
  const [online, setOnline] = useState<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [realtime, setRealtime] = useState<HospRealtimeStatus>('connecting');
  const [pendingQueue, setPendingQueue] = useState(0);
  const [syncSeq, setSyncSeq] = useState(0);
  const [lastEvent, setLastEvent] = useState<string>('');
  const [repairOpen, setRepairOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const sp = new URL(window.location.href).searchParams;
      return sp.get('install') === '1' || sp.get('apk') === '1';
    } catch {
      return false;
    }
  });
  const failures = useRef(0);
  const refreshTimer = useRef<number | undefined>(undefined);

  const bumpSync = useCallback((event = 'resync') => {
    setLastEvent(event);
    setSyncSeq(s => s + 1);
  }, []);

  const handleRevoked = useCallback((message?: string) => {
    setRepairOpen(false);
    setPhase({ kind: 'unpaired', message: message ?? hospErrorMessage(new HospDeviceRevokedError()) });
  }, []);

  const refresh = useCallback(async () => {
    try {
      await flushDeviceOfflineQueue();
      const data = await bootstrapDevice();
      if (data.companies) registerDynamicHospCompanies(data.companies);
      registerDynamicHospCompanies([data.company]);
      failures.current = 0;
      setOnline(true);
      setPhase({ kind: 'ready', data });
      bumpSync('bootstrap');
    } catch (error) {
      if (error instanceof HospDeviceRevokedError) {
        handleRevoked();
        return;
      }
      failures.current += 1;
      setOnline(false);
      setPhase(prev => {
        if (prev.kind === 'ready') return prev;
        const cached = readCachedBootstrap();
        if (cached) {
          if (cached.companies) registerDynamicHospCompanies(cached.companies);
          registerDynamicHospCompanies([cached.company]);
          return { kind: 'ready', data: cached };
        }
        return { kind: 'error', message: hospErrorMessage(error) };
      });
    }
  }, [handleRevoked, bumpSync]);

  const doPair = useCallback(async (code: string) => {
    const data = await pairDevice(code);
    if (data.companies) registerDynamicHospCompanies(data.companies);
    registerDynamicHospCompanies([data.company]);
    stripPairingParam();
    failures.current = 0;
    setRepairOpen(false);
    setOnline(true);
    setPhase({ kind: 'ready', data });
    bumpSync('pair');
  }, [bumpSync]);

  // Unlock Web Audio on first touch anywhere on the tablet + keep screen awake (Wake Lock API)
  useEffect(() => {
    const unlock = () => void unlockHospitalityAudio();
    window.addEventListener('pointerdown', unlock, { once: true });

    let wakeLock: { release?: () => Promise<void> } | null = null;
    const requestWake = async () => {
      try {
        const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release?: () => Promise<void> }> } };
        if (document.visibilityState === 'visible' && nav.wakeLock) {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // Wake lock unsupported or denied
      }
    };
    void requestWake();
    document.addEventListener('visibilitychange', requestWake);

    return () => {
      window.removeEventListener('pointerdown', unlock);
      document.removeEventListener('visibilitychange', requestWake);
      void wakeLock?.release?.();
    };
  }, []);

  // Track pending IndexedDB queue count & register SW Background Sync when queued
  useEffect(
    () =>
      subscribeOfflineQueueCount(count => {
        setPendingQueue(count);
        if (count > 0) void triggerBackgroundOfflineSyncTag();
      }),
    []
  );

  // Unthrottled Background Web Worker + Service Worker Wakeup Ticker (runs even when minimized/locked)
  useEffect(() => {
    let lastBgHeartbeatMs = 0;
    const onBgTick = () => {
      if (!readDeviceToken()) return;
      bumpSync('bg_worker_tick');
      const now = Date.now();
      if (now - lastBgHeartbeatMs >= 24_000) {
        lastBgHeartbeatMs = now;
        void sendHeartbeat()
          .then(() => {
            setOnline(true);
            return flushDeviceOfflineQueue();
          })
          .catch(err => {
            if (err instanceof HospDeviceRevokedError) handleRevoked();
          });
      }
    };
    window.addEventListener(HOSP_BG_TICK_EVENT, onBgTick);
    return () => window.removeEventListener(HOSP_BG_TICK_EVENT, onBgTick);
  }, [bumpSync, handleRevoked]);

  // Initial load: hydrate persistent credentials & adopt same-pairing `#dt=` / `?pair=` seamlessly
  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      let wantsAutoApk = false;
      try {
        wantsAutoApk = new URL(window.location.href).searchParams.get('apk') === '1';
      } catch {
        // ignore
      }

      const adopted = adoptPairingCredentialsFromUrl(window.location.href);
      const { token, permanentCode } = await hydrateDeviceCredentialsFromVault();
      if (cancelled) return;

      if (wantsAutoApk && !isRunningInsideNativeAndroidApk()) {
        setInstallModalOpen(true);
        void downloadHospitalityAndroidApk({
          explicitPairCode: adopted.pairCode || permanentCode,
          explicitDeviceToken: adopted.adoptedToken || token,
        });
      }

      // If a live device token was passed in `#dt=...` (from Same-Pairing QR / Launcher / Home-Screen shortcut),
      // strip the hash/pair params immediately and boot directly into the exact same paired session!
      if (adopted.adoptedToken) {
        stripPairingParam();
        void refresh();
        return;
      }

      const urlCode = adopted.pairCode || extractPairingCodeFromUrl(window.location.href);
      if (urlCode) {
        // If this tablet is ALREADY paired with this exact barcode, strip `?pair=` and stay connected seamlessly!
        if (token && permanentCode && urlCode === permanentCode) {
          stripPairingParam();
          void refresh();
          return;
        }

        // Pair automatically on first open when a valid 12-char pairing code is in the URL!
        try {
          await doPair(urlCode);
          if (wantsAutoApk && !isRunningInsideNativeAndroidApk()) {
            void downloadHospitalityAndroidApk();
          }
          return;
        } catch {
          if (token) {
            stripPairingParam();
            void refresh();
            return;
          }
          setPhase({ kind: 'unpaired', initialCode: urlCode });
          return;
        }
      }

      if (!token) {
        // 1. Auto-heal if permanentCode survived without token
        if (permanentCode) {
          try {
            await doPair(permanentCode);
            return;
          } catch {
            // fall through
          }
        }
        // 2. Claim automatic same-pairing APK handoff when a newly installed `kas-hospitality.apk` opens!
        const handoff = await claimApkSamePairingHandoff();
        if (cancelled) return;
        if (handoff.deviceToken) {
          void refresh();
          return;
        }
        if (handoff.pairingCode) {
          try {
            await doPair(handoff.pairingCode);
            return;
          } catch {
            // fall through to unpaired screen
          }
        }
        setPhase({ kind: 'unpaired' });
        return;
      }

      void refresh();
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [doPair, refresh]);

  const ready = phase.kind === 'ready' ? phase.data : null;
  const topicsKey = ready ? Object.values(ready.topics).filter(Boolean).sort().join('|') : '';

  // Heartbeat + offline queue flush
  useEffect(() => {
    if (!ready) return;
    let beatCount = 0;
    const tick = async () => {
      try {
        await sendHeartbeat();
        beatCount += 1;
        const flushed = await flushDeviceOfflineQueue();
        if (failures.current > 0 || flushed.sent > 0 || beatCount % 2 === 0) {
          failures.current = 0;
          void refresh();
        }
        setOnline(true);
      } catch (error) {
        if (error instanceof HospDeviceRevokedError) {
          handleRevoked();
          return;
        }
        failures.current += 1;
        if (failures.current >= 2) setOnline(false);
      }
    };
    const id = window.setInterval(tick, HEARTBEAT_MS);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready?.device.id, refresh, handleRevoked]);

  // Browser connectivity & screen wake-up events
  useEffect(() => {
    const goOnline = () => void refresh();
    const goOffline = () => setOnline(false);
    const onVisChange = () => {
      if (document.visibilityState === 'visible' && readDeviceToken()) {
        void refresh();
      }
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [refresh]);

  // Realtime pings -> immediate child sync (and full bootstrap on menu_changed)
  useEffect(() => {
    if (!topicsKey) return;
    const unsubscribe = subscribeToTopics(
      topicsKey.split('|'),
      event => {
        window.clearTimeout(refreshTimer.current);
        refreshTimer.current = window.setTimeout(() => {
          if (event === 'menu_changed') {
            void refresh();
          } else {
            bumpSync(event);
          }
        }, 220);
      },
      setRealtime
    );
    return () => {
      window.clearTimeout(refreshTimer.current);
      unsubscribe();
    };
  }, [topicsKey, refresh, bumpSync]);

  // Fast HTTP sync fallback whenever Realtime WebSocket is temporarily reconnecting
  useEffect(() => {
    if (!ready || realtime === 'connected') return;
    const fallbackPollId = window.setInterval(() => {
      if (online && readDeviceToken()) {
        bumpSync('poll_fallback');
      }
    }, 12_000);
    return () => window.clearInterval(fallbackPollId);
  }, [ready, realtime, online, bumpSync]);

  if (phase.kind === 'loading') {
    return (
      <CenteredMessage
        title="جار التحميل"
        visual={<HospitalityLottie scene="espresso" className="mb-4 h-40 w-56" />}
      />
    );
  }

  if (phase.kind === 'unpaired') {
    return (
      <>
        <PairingScreen
          onPair={doPair}
          message={phase.message}
          initialCode={phase.initialCode}
          onOpenInstallModal={() => setInstallModalOpen(true)}
        />
        <HospInstallAndBackgroundModal
          isOpen={installModalOpen}
          onClose={() => setInstallModalOpen(false)}
        />
      </>
    );
  }

  if (phase.kind === 'error') {
    return (
      <CenteredMessage title="تعذر الاتصال بالخادم" subtitle={phase.message}>
        <button type="button" className="hosp-btn-primary mt-6" onClick={() => void refresh()}>
          إعادة المحاولة
        </button>
      </CenteredMessage>
    );
  }

  const data = phase.data;
  const connected = online;

  return (
    <div className="flex h-full flex-col">
      <TabletHeader
        data={data}
        connected={connected}
        pendingQueueCount={pendingQueue}
        onLongPress={() => setRepairOpen(true)}
        onOpenInstallModal={() => setInstallModalOpen(true)}
      />
      <main className="flex-1 overflow-y-auto">
        {!data.company.enabled ? (
          <CenteredMessage
            title="خدمة الضيافة متوقفة حاليا"
            subtitle="يرجى التواصل مع مسؤول الضيافة."
            visual={<HospitalityLottie scene="filter_v60" autoplay={false} className="mb-4 h-40 w-56 opacity-80" />}
          />
        ) : data.device.role === 'location' ? (
          <LocationHome
            data={data}
            syncSeq={syncSeq}
            lastEvent={lastEvent}
            onMenuRefresh={refresh}
            onOpenInstallModal={() => setInstallModalOpen(true)}
          />
        ) : data.device.role === 'station' ? (
          <StationHome
            data={data}
            connected={connected}
            syncSeq={syncSeq}
            lastEvent={lastEvent}
            onMenuRefresh={refresh}
            onOpenInstallModal={() => setInstallModalOpen(true)}
          />
        ) : (
          <DeliveryHome
            data={data}
            syncSeq={syncSeq}
            onOpenInstallModal={() => setInstallModalOpen(true)}
          />
        )}
      </main>
      {repairOpen && (
        <div className="fixed inset-0 z-50 bg-white">
          <PairingScreen
            onPair={doPair}
            onCancel={() => setRepairOpen(false)}
            requiredPin={data.company.admin_pin}
            message="إعادة ربط هذا الجهاز. يبقى الربط الحالي فعالا حتى ينجح الربط الجديد."
            onOpenInstallModal={() => setInstallModalOpen(true)}
          />
        </div>
      )}
      <HospInstallAndBackgroundModal
        isOpen={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        pairedTargetLabel={
          data.station?.name ?? data.location?.name ?? data.device.name
        }
        roleLabelAr={
          data.device.role === 'location'
            ? `تطبيق العميل والزائر — ${data.location?.name ?? data.device.name}`
            : data.device.role === 'station'
              ? `تطبيق المطبخ والبار — ${data.station?.name ?? data.device.name}`
              : `تطبيق التوصيل والضيافة — ${data.device.name}`
        }
      />
    </div>
  );
}

function CenteredMessage({
  title,
  subtitle,
  visual,
  children,
}: {
  title: string;
  subtitle?: string;
  visual?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center p-8 text-center">
      {visual}
      <h1 className="text-3xl font-semibold">{title}</h1>
      {subtitle && <p className="mt-3 max-w-lg text-lg font-light text-[#707070]">{subtitle}</p>}
      {children}
    </div>
  );
}

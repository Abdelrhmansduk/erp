import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { HospBootstrap } from '../../types/hospitality';
import {
  BellRing,
  CloudUpload,
  HOSP_COMPANY_BRANDING,
  MapPin,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from './HospIcons';
import { useFullscreenState } from './fullscreen';
import { LOCATION_KIND_LABELS_AR, STATION_KIND_LABELS_AR } from './hospitalityLogic';
import {
  VOLUME_MODE_LABELS_AR,
  cycleSoundVolumeMode,
  getSoundVolumeMode,
  hospSounds,
  isSoundMuted,
  setSoundMuted,
  subscribeAudioState,
  unlockHospitalityAudio,
  type HospSoundVolumeMode,
} from './soundEngine';

import {
  getHospitalityBackgroundState,
  subscribeHospitalityBackgroundState,
} from './hospBackgroundEngine';

const LONG_PRESS_MS = 5_000;

interface Props {
  data: HospBootstrap;
  connected: boolean;
  pendingQueueCount?: number;
  /** Hidden maintenance gesture: press and hold the title for 5 seconds. */
  onLongPress: () => void;
  onOpenInstallModal?: () => void;
}

export function TabletHeader({ data, connected, pendingQueueCount = 0, onLongPress, onOpenInstallModal }: Props) {
  const timer = useRef<number | undefined>(undefined);
  const isStationDevice = data.device.role === 'station';
  const [muted, setMuted] = useState(() => isSoundMuted());
  const [volMode, setVolMode] = useState<HospSoundVolumeMode>(() => getSoundVolumeMode(isStationDevice));
  const [bgState, setBgState] = useState(() => getHospitalityBackgroundState());
  const { isFullscreen, toggleFullscreen } = useFullscreenState();

  useEffect(() => subscribeHospitalityBackgroundState(setBgState), []);

  useEffect(() => {
    return subscribeAudioState(() => {
      setMuted(isSoundMuted());
      setVolMode(getSoundVolumeMode(isStationDevice));
    });
  }, [isStationDevice]);

  const start = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(onLongPress, LONG_PRESS_MS);
  };
  const cancel = () => window.clearTimeout(timer.current);

  const isSharedGroupDevice = data.device.role === 'station' || data.device.role === 'delivery';
  const brand = isSharedGroupDevice
    ? HOSP_COMPANY_BRANDING.HOLDING
    : (HOSP_COMPANY_BRANDING[data.company.company_id] ?? HOSP_COMPANY_BRANDING.HOLDING);
  const logoUrl = isSharedGroupDevice ? HOSP_COMPANY_BRANDING.HOLDING.logoUrl : (data.company.logo_url || brand.logoUrl);
  const title = data.location?.name ?? data.station?.name ?? data.device.name;
  const subtitle = data.location
    ? [
        LOCATION_KIND_LABELS_AR[data.location.kind],
        data.location.floor ? `الطابق ${data.location.floor}` : null,
        data.location.zone,
      ]
        .filter(Boolean)
        .join(' - ')
    : data.station
      ? `${STATION_KIND_LABELS_AR[data.station.kind]} - المطبخ الرئيسي الموحّد لجميع الشركات`
      : 'التوصيل الموحّد - جميع شركات المجموعة';

  const toggleSound = () => {
    const next = !muted;
    setSoundMuted(next);
    setMuted(next);
    if (!next) void unlockHospitalityAudio();
  };

  return (
    <header className="flex items-center justify-between gap-3 border-b border-[#f0f0f0] bg-white px-5 py-3.5 landscape:px-5 landscape:py-2">
      <div
        className="flex min-w-0 select-none items-center gap-3"
        onPointerDown={start}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={e => e.preventDefault()}
      >
        <img
          src={logoUrl}
          alt={brand.shortAr}
          onError={e => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
          className="h-10 w-10 shrink-0 rounded-xl bg-[#f3f3f3] object-contain p-1 landscape:h-9 landscape:w-9"
        />
        <div className="min-w-0 landscape:flex landscape:flex-wrap landscape:items-baseline landscape:gap-2.5">
          <div className="truncate text-xl font-semibold leading-tight landscape:text-lg">{title}</div>
          <div className="mt-0.5 flex items-center gap-1 text-xs text-[#707070] landscape:mt-0">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{subtitle}</span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {pendingQueueCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fff4e5] px-3.5 py-2 text-xs font-semibold text-[#8a4b00] landscape:py-1.5">
            <CloudUpload className="h-4 w-4" />
            بانتظار الإرسال ({pendingQueueCount})
          </span>
        )}

        {onOpenInstallModal && (
          <button
            type="button"
            onClick={onOpenInstallModal}
            title="تحميل وتثبيت التطبيق وإعدادات العمل في الخلفية"
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors landscape:py-1.5 ${
              bgState.isStandaloneInstalled && bgState.backgroundModeEnabled
                ? 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e5e5e5]'
                : 'bg-[#141414] text-white hover:bg-[#262626]'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {bgState.isStandaloneInstalled ? 'العمل بالخلفية' : 'تحميل التطبيق'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
          title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3.5 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e5e5e5] landscape:py-1.5"
        >
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          <span className="hidden sm:inline">{isFullscreen ? 'تصغير' : 'ملء الشاشة'}</span>
        </button>

        {isStationDevice && (
          <button
            type="button"
            onClick={() => {
              if (muted) {
                setSoundMuted(false);
                setMuted(false);
              }
              const next = cycleSoundVolumeMode(volMode);
              setVolMode(next);
              void unlockHospitalityAudio().then(() => {
                hospSounds.kitchenOrderAlarm();
              });
            }}
            title="تغيير مستوى جرس المطبخ وتجربة الصوت"
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors landscape:py-1.5 ${
              !muted && volMode === 'kitchen_max'
                ? 'bg-[#141414] text-white'
                : 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e5e5e5]'
            }`}
          >
            <BellRing className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{VOLUME_MODE_LABELS_AR[volMode]}</span>
          </button>
        )}

        <button
          type="button"
          onClick={toggleSound}
          aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
          className={`inline-flex h-10 w-10 items-center justify-center rounded-full landscape:h-9 landscape:w-9 ${
            muted ? 'bg-[#fdecea] text-[#b42318]' : 'bg-[#f3f3f3] text-[#141414]'
          }`}
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>

        <div
          className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold landscape:px-3.5 landscape:py-1.5 landscape:text-xs ${
            connected ? 'bg-[#f3f3f3] text-[#141414]' : 'bg-[#fdecea] text-[#b42318]'
          }`}
          role="status"
          aria-live="polite"
        >
          {connected ? <Wifi className="h-4 w-4 text-[#1f9d55]" /> : <WifiOff className="h-4 w-4 text-[#b42318]" />}
          {connected ? 'متصل' : 'غير متصل'}
        </div>
      </div>
    </header>
  );
}

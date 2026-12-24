import { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Download, ExternalLink, Smartphone } from 'lucide-react';
import type { HospDevice, HospLocation, HospStation } from '../../types/hospitality';
import {
  Check,
  Coffee,
  Copy,
  Link2,
  QrCode,
  Tablet,
  X,
} from '../../hospitality/shared/HospIcons';
import {
  DEVICE_ROLE_LABELS_AR,
  HOSP_PUBLIC_ORIGIN,
  buildPairingUrl,
  hospErrorMessage,
} from '../../hospitality/shared/hospitalityLogic';
import {
  downloadHospitalityAndroidApk,
  downloadHospitalityAppLauncher,
} from '../../hospitality/shared/hospBackgroundEngine';
import {
  issuePairingCode,
  listAllStations,
  listDevices,
  listLocations,
  listStations,
} from '../../services/hospitalityService';

interface Props {
  companyId: string;
  canManage: boolean;
}

export function ErpHospSamePairingBanner({ companyId, canManage }: Props) {
  const [devices, setDevices] = useState<HospDevice[]>([]);
  const [locations, setLocations] = useState<HospLocation[]>([]);
  const [stations, setStations] = useState<HospStation[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [qrPopup, setQrPopup] = useState<{
    qrUrl: string;
    link: string;
    label: string;
  } | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [minimized, setMinimized] = useState<boolean>(false);

  const loadDevices = useCallback(async () => {
    if (!companyId) return;
    try {
      const [d, l, s, gs] = await Promise.all([
        listDevices(companyId, false),
        listLocations(companyId).catch(() => [] as HospLocation[]),
        listStations(companyId).catch(() => [] as HospStation[]),
        listAllStations().catch(() => [] as HospStation[]),
      ]);
      const active = d
        .filter((x) => !x.revoked_at)
        .sort((a, b) => {
          const score = (row: HospDevice) =>
            (row.paired_at ? 10 : 0) +
            (row.role === 'station' ? 4 : row.role === 'delivery' ? 2 : 1);
          return score(b) - score(a);
        });
      setDevices(active);
      setLocations(l);
      setStations(gs.length > 0 ? gs : s);
      setSelectedDeviceId((prev) =>
        prev && active.some((x) => x.id === prev) ? prev : active[0]?.id ?? ''
      );
    } catch {
      // ignore read errors for restricted roles
    }
  }, [companyId]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) ?? null,
    [devices, selectedDeviceId]
  );

  const resolveDevicePlaceLabel = useCallback(
    (d: HospDevice | null): string => {
      if (!d) return 'تطبيق الضيافة والمطبخ';
      if (d.role === 'station') {
        const st = stations.find((s) => s.id === d.station_id);
        return st ? `${d.name} (${st.name})` : d.name;
      }
      if (d.role === 'location') {
        const loc = locations.find((l) => l.id === d.location_id);
        return loc ? `${d.name} (${loc.name})` : d.name;
      }
      return `${d.name} (التوصيل وتقديم الضيافة)`;
    },
    [locations, stations]
  );

  const wittyHeadline = useMemo(() => {
    if (selectedDevice?.role === 'station') {
      return 'خلّ المطبخ في جيبك.. قبل لا تبرد القهوة ويشره علينا الضيف.';
    }
    if (selectedDevice?.role === 'delivery') {
      return 'خلّ صينية الضيافة تسبق خطوتك.. وحمّل التطبيق كـ APK بنفس ربطك، الفنجال الحار ما ينتظر.';
    }
    return 'قهوتك ومطبخك على بعد لمسة.. حمّل تطبيق الأندرويد (APK) بنفس ربط الجهاز المختار، وخله شغّال بالخلفية قبل لا يبرد الفنجال.';
  }, [selectedDevice?.role]);

  const buildSameLinkForSelected = async (
    includeInstallModal: boolean,
    includeApkAuto = false
  ): Promise<{
    url: string;
    code: string | null;
    label: string;
  }> => {
    const label = resolveDevicePlaceLabel(selectedDevice);
    if (!selectedDevice || !canManage) {
      const qs = includeInstallModal
        ? includeApkAuto
          ? '/?install=1&apk=1'
          : '/?install=1'
        : '';
      return {
        url: `${HOSP_PUBLIC_ORIGIN}${qs}`,
        code: null,
        label,
      };
    }
    const issued = await issuePairingCode(selectedDevice.id, false);
    const basePairUrl = buildPairingUrl(issued.code);
    let url = basePairUrl;
    if (includeInstallModal) url += '&install=1';
    if (includeApkAuto) url += '&apk=1';
    return { url, code: issued.code, label };
  };

  const handleDownloadAndroidApkSamePairing = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const { code, label } = await buildSameLinkForSelected(false, false);
      await downloadHospitalityAndroidApk({
        pairedTargetLabel: label,
        explicitPairCode: code,
      });
      setFeedback(
        `بدأ تنزيل تطبيق الأندرويد (kas-hospitality.apk) مربوطاً جاهزاً بـ (${label}) — ثبّته وافتحه وسيعمل بالخلفية بنفس الربط تلقائياً.`
      );
    } catch (e) {
      setFeedback(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadDesktopLauncherSamePairing = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const { url, code, label } = await buildSameLinkForSelected(false, false);
      const mode =
        selectedDevice?.role === 'station'
          ? 'kitchen'
          : selectedDevice?.role === 'location'
            ? 'client'
            : 'hospitality';
      downloadHospitalityAppLauncher(mode, {
        targetUrl: url,
        pairedTargetLabel: label,
        explicitPairCode: code,
      });
      setFeedback(`تم تنزيل مشغّل سطح المكتب مربوطاً بـ (${label}).`);
    } catch (e) {
      setFeedback(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenWebInstallSamePairing = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const { url } = await buildSameLinkForSelected(true, false);
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      setFeedback(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleShowQrSamePairing = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const { url, label } = await buildSameLinkForSelected(true, true);
      const qrUrl = await QRCode.toDataURL(url, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'M',
      });
      setQrPopup({ qrUrl, link: url, label });
    } catch (e) {
      setFeedback(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCopySamePairingLink = async () => {
    setBusy(true);
    try {
      const { url } = await buildSameLinkForSelected(true, true);
      await navigator.clipboard?.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch (e) {
      setFeedback(hospErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (minimized) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="inline-flex items-center gap-2 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] px-4 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e5e5e5]"
        >
          <Download className="h-3.5 w-3.5" />
          <span>إظهار خانة تحميل تطبيق المطبخ والضيافة (APK بنفس الربط)</span>
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="تحميل تطبيق المطبخ والضيافة APK بنفس الربط"
      className="rounded-[24px] border border-[#e0e0e0] bg-[#f3f3f3] p-4 text-[#141414]"
    >
      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[30%] bg-[#141414] text-white">
            {selectedDevice?.role === 'station' ? (
              <Tablet className="h-5 w-5" />
            ) : selectedDevice?.role === 'delivery' ? (
              <Smartphone className="h-5 w-5" />
            ) : (
              <Coffee className="h-5 w-5" />
            )}
          </div>

          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-3 py-0.5 text-[11px] font-semibold text-[#141414]">
                <Link2 className="h-3 w-3" />
                <span>
                  {selectedDevice
                    ? `تحميل APK بنفس الربط: ${resolveDevicePlaceLabel(selectedDevice)}`
                    : 'تحميل تطبيق الضيافة والمطبخ (APK) والعمل في الخلفية'}
                </span>
              </span>
            </div>

            <h3 className="m-0 text-sm sm:text-base font-semibold text-[#141414]">
              {wittyHeadline}
            </h3>

            <p className="m-0 text-xs text-[#707070]">
              اختر شاشة المطبخ أو البار أو مكتب الضيافة أدناه وحمّل تطبيق الأندرويد (kas-hospitality.apk) أو امسح باركود الجوال ليُثبّت ويفتح مربوطاً بنفس الربط فوراً وشغّالاً بالخلفية دون فصل الشاشة المتصلة.
            </p>

            {feedback && (
              <div className="rounded-xl border border-[#141414] bg-white px-3 py-1.5 text-xs font-semibold text-[#141414]">
                {feedback}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {devices.length > 0 && canManage && (
                <select
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  aria-label="اختيار جهاز المطبخ أو الضيافة لنفس الربط"
                  className="rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-[#141414] border border-[#e0e0e0] outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      [{DEVICE_ROLE_LABELS_AR[d.role]}] {resolveDevicePlaceLabel(d)}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownloadAndroidApkSamePairing()}
                className="inline-flex items-center gap-2 rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white hover:bg-[#262626]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تحميل تطبيق APK (بنفس الربط)</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleShowQrSamePairing()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-3.5 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>باركود الجوال لتحميل APK</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleOpenWebInstallSamePairing()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-3.5 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>نسخة الآيباد / المتصفح</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownloadDesktopLauncherSamePairing()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-3.5 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
              >
                <Tablet className="h-3.5 w-3.5" />
                <span>مشغل الكمبيوتر</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCopySamePairingLink()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e0e0e0] bg-white px-3.5 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'تم نسخ رابط APK' : 'نسخ رابط APK'}</span>
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="طي خانة التحميل"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center self-end lg:self-start rounded-full border border-[#e0e0e0] bg-white text-[#707070] hover:text-[#141414]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {qrPopup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="باركود تحميل تطبيق APK بنفس الربط"
        >
          <div className="w-full max-w-sm rounded-[24px] border border-[#e0e0e0] bg-white p-6 text-center space-y-3">
            <h4 className="m-0 text-base font-semibold text-[#141414]">
              امسح لتحميل تطبيق APK بنفس الربط
            </h4>
            <p className="m-0 text-xs text-[#707070]">{qrPopup.label}</p>
            <div className="mx-auto w-56 rounded-2xl border border-[#e0e0e0] bg-white p-2">
              <img src={qrPopup.qrUrl} alt="باركود APK بنفس الربط" className="h-52 w-52" />
            </div>
            <p className="m-0 text-[11.5px] text-[#707070]">
              ينزّل ملف (kas-hospitality.apk) تلقائياً ويفتحه مربوطاً بهذا الجهاز مع العمل في الخلفية دون فصل أي شاشة متصلة.
            </p>
            <div className="flex justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setQrPopup(null)}
                className="rounded-full bg-[#141414] px-6 py-2 text-xs font-semibold text-white"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

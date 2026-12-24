import { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Download, ExternalLink, Smartphone } from 'lucide-react';
import type {
  HospCompanySettings,
  HospDevice,
  HospDeviceRole,
  HospLocation,
  HospPairingCode,
  HospStation,
} from '../../types/hospitality';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Link2,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Tablet,
  Trash2,
  getHospCompanyShortLabel,
} from '../../hospitality/shared/HospIcons';
import { QrScannerModal } from '../../hospitality/shared/QrScannerModal';
import {
  DEVICE_ROLE_LABELS_AR,
  DEVICE_STATUS_LABELS_AR,
  HOSP_PUBLIC_ORIGIN,
  buildPairingUrl,
  extractClaimCode,
  formatClaimCode,
  formatPairingCode,
  getDeviceStatus,
  hospErrorMessage,
  isValidClaimCode,
  normalizeClaimCode,
  validateDeviceDraft,
  type HospDeviceStatus,
} from '../../hospitality/shared/hospitalityLogic';
import {
  approveDeviceClaim,
  createDevice,
  deleteDevicesAdmin,
  issuePairingCode,
  listAllStations,
  listDevices,
  listLocations,
  listStations,
  revokeDevice,
  updateDevice,
} from '../../services/hospitalityService';
import { downloadHospitalityAppLauncher } from '../../hospitality/shared/hospBackgroundEngine';
import {
  BulkSelectionBar,
  Button,
  Card,
  DetailedTimestamp,
  EmptyRow,
  Field,
  FilterChip,
  Notice,
  Pill,
  SelectInput,
  TextInput,
  type Feedback,
} from './HospUi';

interface Props {
  companyId: string;
  settings: HospCompanySettings;
  canManage?: boolean;
}

const statusTone = { online: 'ok', offline: 'warn', unpaired: 'neutral', revoked: 'bad' } as const;

type AddOnboardingMode = 'issue_qr' | 'claim_ipad';
type ClaimTargetMode = 'new_device' | 'existing_device';

export function DevicesPanel({ companyId, settings, canManage = true }: Props) {
  const [devices, setDevices] = useState<HospDevice[]>([]);
  const [locations, setLocations] = useState<HospLocation[]>([]);
  const [stations, setStations] = useState<HospStation[]>([]);
  const [allGroupStations, setAllGroupStations] = useState<HospStation[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [submitting, setSubmitting] = useState(false);

  // Onboarding mode: (1) Create & show QR/Code immediately, or (2) Scan/enter new iPad's displayed QR/Code
  const [onboardingMode, setOnboardingMode] = useState<AddOnboardingMode>('issue_qr');
  const [claimTargetMode, setClaimTargetMode] = useState<ClaimTargetMode>('new_device');
  const [claimExistingDeviceId, setClaimExistingDeviceId] = useState('');
  const [claimCodeInput, setClaimCodeInput] = useState('');
  const [claimScannerOpen, setClaimScannerOpen] = useState(false);

  // Filters & multi-select
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | HospDeviceRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | HospDeviceStatus>('all');
  const [showRevoked, setShowRevoked] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [draft, setDraft] = useState<{ name: string; role: HospDeviceRole; location_id: string; station_id: string }>({
    name: '',
    role: 'location',
    location_id: '',
    station_id: '',
  });
  const [editing, setEditing] = useState<{ id: string; name: string; target: string } | null>(null);
  const [pairing, setPairing] = useState<{ device: HospDevice; placeLabel: string; code: HospPairingCode; qr: string } | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      const [d, l, s, gs] = await Promise.all([
        listDevices(companyId, true),
        listLocations(companyId),
        listStations(companyId),
        listAllStations().catch(() => [] as HospStation[]),
      ]);
      setDevices(d);
      setLocations(l);
      setStations(s);
      setAllGroupStations(gs.length > 0 ? gs : s);
      setNow(Date.now());
      setSelectedIds(prev => prev.filter(id => d.some(row => row.id === id)));
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  }, [companyId]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(id);
  }, [load]);

  const activeLocations = useMemo(() => locations.filter(l => !l.archived_at), [locations]);
  const activeStations = useMemo(() => stations.filter(s => !s.archived_at), [stations]);
  const nonRevokedDevices = useMemo(() => {
    return [...devices]
      .filter(d => !d.revoked_at)
      .sort((a, b) => Number(Boolean(a.paired_at)) - Number(Boolean(b.paired_at)));
  }, [devices]);

  const placeName = useCallback(
    (d: Pick<HospDevice, 'location_id' | 'station_id' | 'role'>) =>
      d.location_id
        ? locations.find(l => l.id === d.location_id)?.name ?? '-'
        : d.station_id
          ? (stations.find(s => s.id === d.station_id) ?? allGroupStations.find(s => s.id === d.station_id))?.name ?? 'المطبخ الرئيسي الموحّد'
          : 'التوصيل الموحّد - كل الطلبات الجاهزة',
    [locations, stations, allGroupStations]
  );

  const pairedActive = devices.filter(d => d.company_id === companyId && d.paired_at && !d.revoked_at).length;
  const revokedOrUnpairedCount = useMemo(
    () => devices.filter(d => Boolean(d.revoked_at) || !d.paired_at).length,
    [devices]
  );

  const statusCounts = useMemo(() => {
    const counts: Record<HospDeviceStatus, number> = { online: 0, offline: 0, unpaired: 0, revoked: 0 };
    for (const d of devices) {
      counts[getDeviceStatus(d, now)] += 1;
    }
    return counts;
  }, [devices, now]);

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter(d => {
      const st = getDeviceStatus(d, now);
      if (statusFilter === 'all' && !showRevoked && st === 'revoked') return false;
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (roleFilter !== 'all' && d.role !== roleFilter) return false;
      if (q) {
        const target = placeName(d).toLowerCase();
        return (
          d.name.toLowerCase().includes(q) ||
          target.includes(q) ||
          (d.revoke_reason ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [devices, now, statusFilter, showRevoked, roleFilter, searchQuery, placeName]);

  const hasActiveFilters = Boolean(searchQuery.trim()) || roleFilter !== 'all' || statusFilter !== 'all';
  const resetFilters = () => {
    setSearchQuery('');
    setRoleFilter('all');
    setStatusFilter('all');
    setShowRevoked(true);
  };

  const applyIpadPreset = (preset: 'office' | 'meeting' | 'bar' | 'kitchen' | 'delivery') => {
    if (preset === 'office') {
      const loc = activeLocations.find(l => l.kind === 'office') ?? activeLocations[0];
      setDraft({
        role: 'location',
        location_id: loc?.id ?? '',
        station_id: '',
        name: loc ? `آيباد ${loc.name}` : 'آيباد مكتب جديد',
      });
    } else if (preset === 'meeting') {
      const loc = activeLocations.find(l => l.kind === 'meeting_room') ?? activeLocations[0];
      setDraft({
        role: 'location',
        location_id: loc?.id ?? '',
        station_id: '',
        name: loc ? `آيباد ${loc.name}` : 'آيباد قاعة الاجتماعات',
      });
    } else if (preset === 'bar') {
      const st = activeStations.find(s => s.kind === 'bar') ?? activeStations[0];
      setDraft({
        role: 'station',
        location_id: '',
        station_id: st?.id ?? '',
        name: st ? `آيباد ${st.name}` : 'آيباد الكوفي بار',
      });
    } else if (preset === 'kitchen') {
      const st = activeStations.find(s => s.kind === 'kitchen') ?? activeStations[0];
      setDraft({
        role: 'station',
        location_id: '',
        station_id: st?.id ?? '',
        name: st ? `آيباد ${st.name}` : 'آيباد المطبخ',
      });
    } else {
      setDraft({
        role: 'delivery',
        location_id: '',
        station_id: '',
        name: 'آيباد التوصيل والضيافة',
      });
    }
  };

  const run = async (fn: () => Promise<void>, success?: string) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await fn();
      if (success) setFeedback({ tone: 'success', text: success });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setSubmitting(false);
    }
  };

  const issueAndShowQrForDevice = async (device: HospDevice, forceRotate = false) => {
    const code = await issuePairingCode(device.id, forceRotate);
    const qr = await QRCode.toDataURL(buildPairingUrl(code.code), {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
    });
    setPairing({ device, placeLabel: placeName(device), code, qr });
  };

  const addDeviceAndOpenQr = (alsoIssueQr = true) => {
    const error = validateDeviceDraft(draft);
    if (error) {
      setFeedback({ tone: 'error', text: error });
      return;
    }
    void run(
      async () => {
        const created = await createDevice({ company_id: companyId, ...draft });
        setDraft(d => ({ ...d, name: '' }));
        if (alsoIssueQr) {
          await issueAndShowQrForDevice(created);
        }
      },
      alsoIssueQr
        ? 'تمت إضافة الآيباد وإصدار باركود ورمز الربط مباشرة. امسح الباركود بكاميرا الآيباد أو أدخل الرمز.'
        : 'تمت إضافة الجهاز بنجاح. يمكنك إصدار باركود أو رمز الربط في أي وقت.'
    );
  };

  const handleClaimIpadSubmit = async () => {
    const parsedClaimCode = extractClaimCode(claimCodeInput) ?? normalizeClaimCode(claimCodeInput);
    if (!isValidClaimCode(parsedClaimCode)) {
      setFeedback({
        tone: 'error',
        text: 'أدخل رمز الآيباد الصحيح المكون من 6 أحرف (مثال: ABC-DEF) أو امسح الباركود المعروض على شاشة الآيباد.',
      });
      return;
    }

    if (claimTargetMode === 'existing_device') {
      if (!claimExistingDeviceId) {
        setFeedback({ tone: 'error', text: 'اختر الجهاز المراد ربط الآيباد الجديد به.' });
        return;
      }
      await run(async () => {
        await approveDeviceClaim(claimExistingDeviceId, parsedClaimCode);
        setClaimCodeInput('');
      }, 'تم ربط الآيباد بالجهاز المحدد بنجاح — ستفتح شاشة الضيافة على الآيباد تلقائيا خلال ثوان.');
      return;
    }

    const draftErr = validateDeviceDraft(draft);
    if (draftErr) {
      setFeedback({ tone: 'error', text: draftErr });
      return;
    }

    setFeedback(null);
    setSubmitting(true);
    let createdDevice: HospDevice | null = null;
    try {
      createdDevice = await createDevice({ company_id: companyId, ...draft });
      await approveDeviceClaim(createdDevice.id, parsedClaimCode);
      setDraft(d => ({ ...d, name: '' }));
      setClaimCodeInput('');
      setFeedback({
        tone: 'success',
        text: `تمت إضافة الآيباد "${createdDevice.name}" وربطه تلقائيا — ستفتح شاشة الضيافة على الآيباد فورا.`,
      });
      await load();
    } catch (e) {
      await load();
      if (createdDevice) {
        setClaimTargetMode('existing_device');
        setClaimExistingDeviceId(createdDevice.id);
        setFeedback({
          tone: 'error',
          text: `تم إنشاء سجل "${createdDevice.name}"، لكن تعذر تفعيل رمز الآيباد (${hospErrorMessage(e)}). تحقق من الرمز على شاشة الآيباد واضغط تفعيل لإتمام الربط بدون تكرار الجهاز.`,
        });
      } else {
        setFeedback({ tone: 'error', text: hospErrorMessage(e) });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const openPairing = (device: HospDevice) =>
    void run(async () => {
      await issueAndShowQrForDevice(device);
    });

  const revoke = (device: HospDevice) => {
    const reason = window.prompt(`سبب إلغاء الجهاز "${device.name}" (مثال: جهاز تجريبي أو استبدال تابلت)`, '');
    if (reason === null) return;
    void run(() => revokeDevice(device.id, reason || undefined), 'تم إلغاء ربط الجهاز وفقد صلاحية الوصول فورا.');
  };

  const removeSingle = (device: HospDevice) => {
    const isActivePaired = Boolean(device.paired_at && !device.revoked_at);
    const msg = isActivePaired
      ? `الجهاز "${device.name}" مقترن حاليا. هل تريد إلغاء ربطه وحذفه نهائيا من قائمة الأجهزة؟`
      : `حذف الجهاز "${device.name}" نهائيا من السجلات؟`;
    if (!window.confirm(msg)) return;
    void run(async () => {
      await deleteDevicesAdmin(String(device.company_id || companyId), isActivePaired ? 'force_selected' : 'selected', [device.id]);
    }, `تم حذف الجهاز "${device.name}" نهائيا.`);
  };

  const handleBulkRevoke = () => {
    const activeTargets = devices.filter(d => selectedIds.includes(d.id) && d.paired_at && !d.revoked_at);
    if (activeTargets.length === 0) {
      setFeedback({ tone: 'info', text: 'لا توجد أجهزة نشطة مقترنة ضمن المحدد.' });
      return;
    }
    const reason = window.prompt(`سبب إلغاء ربط (${activeTargets.length}) جهاز محدد:`, 'إلغاء جماعي من الإدارة');
    if (reason === null) return;
    void run(async () => {
      for (const dev of activeTargets) {
        await revokeDevice(dev.id, reason || undefined);
      }
      setSelectedIds([]);
    }, `تم إلغاء ربط (${activeTargets.length}) جهاز.`);
  };

  const handleBulkDelete = () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`حذف (${selectedIds.length}) جهاز محدد نهائيا؟ (سيتم فصل أي ارتباط نشط وحذفها تماما)`)) return;
    void run(async () => {
      const byCompany = new Map<string, string[]>();
      for (const id of selectedIds) {
        const dev = devices.find(d => d.id === id);
        const comp = String(dev?.company_id || companyId);
        byCompany.set(comp, [...(byCompany.get(comp) ?? []), id]);
      }
      let totalDeleted = 0;
      for (const [comp, ids] of byCompany.entries()) {
        const res = await deleteDevicesAdmin(comp, 'force_selected', ids);
        totalDeleted += res.deleted_count;
      }
      setSelectedIds([]);
      setFeedback({ tone: 'success', text: `تم حذف (${totalDeleted}) جهاز نهائيا.` });
    });
  };

  const handlePurgeRevoked = () => {
    if (revokedOrUnpairedCount === 0) return;
    if (
      !window.confirm(
        `تصفية وحذف جميع الأجهزة الملغاة وغير المقترنة (${revokedOrUnpairedCount} جهاز) نهائيا مع الإبقاء على التابلتات العاملة فقط؟`
      )
    ) {
      return;
    }
    void run(async () => {
      const res = await deleteDevicesAdmin(companyId, 'purge_revoked');
      setSelectedIds([]);
      setFeedback({ tone: 'success', text: `تمت تصفية وحذف (${res.deleted_count}) جهاز ملغى/غير مقترن.` });
    });
  };

  const saveEdit = () => {
    if (!editing) return;
    const device = devices.find(d => d.id === editing.id);
    if (!device) return;
    void run(async () => {
      await updateDevice(editing.id, {
        name: editing.name,
        ...(device.role === 'location' ? { location_id: editing.target } : {}),
        ...(device.role === 'station' ? { station_id: editing.target } : {}),
      });
      setEditing(null);
    }, 'تم حفظ التعديل.');
  };

  const allVisibleSelected = visible.length > 0 && visible.every(d => selectedIds.includes(d.id));

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3 bg-[#f3f3f3]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#141414]">
              تحميل وتثبيت تطبيق الضيافة وتطبيق العميل (مع العمل والتنبيهات في الخلفية)
            </h3>
            <p className="mt-0.5 text-xs text-[#707070]">
              يدعم التثبيت المباشر على التابلت والجوال والكمبيوتر مع استمرار استقبال الطلبات وتحديثات العميل والأجراس الصوتية في الخلفية حتى عند تصغير الشاشة.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => window.open(`${HOSP_PUBLIC_ORIGIN}/?install=1`, '_blank', 'noopener')}
            >
              <ExternalLink className="h-4 w-4" />
              فتح صفحة تثبيت التطبيق
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                downloadHospitalityAppLauncher('client');
                setFeedback({ tone: 'success', text: 'تم تنزيل ملف مشغل تطبيق العميل والزائر بنجاح.' });
              }}
            >
              <Smartphone className="h-4 w-4" />
              تنزيل مشغل تطبيق العميل
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                downloadHospitalityAppLauncher('hospitality');
                setFeedback({ tone: 'success', text: 'تم تنزيل ملف مشغل تطبيق الضيافة والمطبخ بنجاح.' });
              }}
            >
              <Download className="h-4 w-4" />
              تنزيل مشغل تطبيق الضيافة
            </Button>
          </div>
        </div>
      </Card>

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#141414]">
              إضافة آيباد أو جهاز ضيافة جديد (بالباركود QR أو رمز الربط)
            </h3>
            <p className="mt-0.5 text-xs text-[#707070]">
              يمكنك إصدار باركود ورمز لمسحه من الآيباد، أو مسح الباركود / إدخال الرمز المعروض على شاشة الآيباد الجديد مباشرة. آيباد المطبخ الرئيسي والتوصيل موحّد تلقائيا ويخدم جميع شركات المجموعة معا.
            </p>
          </div>
          <Pill tone={pairedActive >= settings.max_devices ? 'bad' : 'neutral'}>
            الأجهزة المربوطة النشطة: {pairedActive} من {settings.max_devices}
          </Pill>
        </div>

        {/* Mode Switcher */}
        <div
          className="grid gap-1.5 rounded-full bg-[#f3f3f3] p-1 sm:grid-cols-2"
          role="tablist"
          aria-label="طريقة إضافة الآيباد الجديد"
        >
          <button
            type="button"
            role="tab"
            aria-selected={onboardingMode === 'issue_qr'}
            onClick={() => setOnboardingMode('issue_qr')}
            className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
              onboardingMode === 'issue_qr' ? 'bg-[#141414] text-white' : 'text-[#707070] hover:text-[#141414]'
            }`}
          >
            <QrCode className="h-4 w-4" />
            <span>إضافة آيباد وإصدار باركود / رمز الربط</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={onboardingMode === 'claim_ipad'}
            onClick={() => setOnboardingMode('claim_ipad')}
            className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
              onboardingMode === 'claim_ipad' ? 'bg-[#141414] text-white' : 'text-[#707070] hover:text-[#141414]'
            }`}
          >
            <Tablet className="h-4 w-4" />
            <span>ربط آيباد جديد بمسح باركوده أو إدخال رمزه (XXX-XXX)</span>
          </button>
        </div>

        {/* Quick iPad Role Presets */}
        {(onboardingMode === 'issue_qr' || claimTargetMode === 'new_device') && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[#707070]">قوالب إعداد سريع للآيباد:</span>
            <button
              type="button"
              onClick={() => applyIpadPreset('office')}
              className="rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
            >
              آيباد مكتب
            </button>
            <button
              type="button"
              onClick={() => applyIpadPreset('meeting')}
              className="rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
            >
              آيباد قاعة اجتماعات
            </button>
            <button
              type="button"
              onClick={() => applyIpadPreset('bar')}
              className="rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
            >
              آيباد الكوفي بار
            </button>
            <button
              type="button"
              onClick={() => applyIpadPreset('kitchen')}
              className="rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
            >
              آيباد المطبخ
            </button>
            <button
              type="button"
              onClick={() => applyIpadPreset('delivery')}
              className="rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold text-[#141414] hover:bg-[#e8e8e8]"
            >
              آيباد التوصيل
            </button>
          </div>
        )}

        {onboardingMode === 'claim_ipad' && (
          <div className="rounded-[20px] border border-[#e0e0e0] bg-[#fafafa] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#141414]">
                1. افتح <span dir="ltr" className="font-mono">cafe.kas-erp.com</span> على الآيباد الجديد واختر تبويب &quot;باركود ورمز هذا الآيباد&quot;، ثم امسح الباركود أو أدخل الرمز هنا:
              </div>
              <div className="inline-flex rounded-full bg-[#f0f0f0] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setClaimTargetMode('new_device')}
                  className={`rounded-full px-3 py-1 font-semibold ${
                    claimTargetMode === 'new_device' ? 'bg-[#141414] text-white' : 'text-[#707070]'
                  }`}
                >
                  إضافة كآيباد جديد
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setClaimTargetMode('existing_device');
                    if (!claimExistingDeviceId && nonRevokedDevices[0]) {
                      setClaimExistingDeviceId(nonRevokedDevices[0].id);
                    }
                  }}
                  className={`rounded-full px-3 py-1 font-semibold ${
                    claimTargetMode === 'existing_device' ? 'bg-[#141414] text-white' : 'text-[#707070]'
                  }`}
                >
                  ربط بجهاز مضاف مسبقاً
                </button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <Field label="باركود الآيباد (كاميرا أو صورة)">
                <Button
                  variant="outline"
                  disabled={!canManage || submitting}
                  onClick={() => setClaimScannerOpen(true)}
                  className="w-full justify-center"
                >
                  <Camera className="h-4 w-4" />
                  مسح باركود الآيباد
                </Button>
              </Field>
              <Field label="أو رمز الآيباد المعروض (6 أحرف)">
                <TextInput
                  dir="ltr"
                  value={claimCodeInput}
                  maxLength={12}
                  placeholder="ABC-DEF"
                  className="text-center font-mono text-base tracking-wider"
                  onPaste={e => {
                    const pasted = e.clipboardData?.getData('text') ?? '';
                    const extracted = extractClaimCode(pasted);
                    if (extracted) {
                      e.preventDefault();
                      setClaimCodeInput(formatClaimCode(extracted));
                    }
                  }}
                  onChange={e => {
                    const val = e.target.value;
                    const extracted = extractClaimCode(val);
                    setClaimCodeInput(formatClaimCode(extracted ?? val));
                  }}
                />
              </Field>
              {claimTargetMode === 'existing_device' && (
                <Field label="الجهاز المستهدف في النظام">
                  <SelectInput
                    value={claimExistingDeviceId}
                    onChange={e => setClaimExistingDeviceId(e.target.value)}
                  >
                    <option value="">اختر الجهاز...</option>
                    {nonRevokedDevices.map(dev => (
                      <option key={dev.id} value={dev.id}>
                        {dev.name} ({placeName(dev)}) {dev.paired_at ? '- مقترن حاليا' : '- بانتظار الربط'}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
              )}
            </div>

            {claimTargetMode === 'existing_device' && (
              <div className="mt-3 flex justify-end">
                <Button
                  disabled={!canManage || submitting || !isValidClaimCode(claimCodeInput) || !claimExistingDeviceId}
                  onClick={() => void handleClaimIpadSubmit()}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting ? 'جار الربط...' : 'تفعيل وربط الآيباد الآن'}
                </Button>
              </div>
            )}
          </div>
        )}

        {(onboardingMode === 'issue_qr' || claimTargetMode === 'new_device') && (
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="اسم الآيباد / الجهاز">
              <TextInput
                value={draft.name}
                onChange={e => setDraft({ ...draft, name: e.target.value })}
                placeholder="مثال: آيباد مكتب 204"
              />
            </Field>
            <Field label="نوع الجهاز">
              <SelectInput value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value as HospDeviceRole })}>
                {(Object.keys(DEVICE_ROLE_LABELS_AR) as HospDeviceRole[]).map(r => (
                  <option key={r} value={r}>
                    {DEVICE_ROLE_LABELS_AR[r]}
                  </option>
                ))}
              </SelectInput>
            </Field>
            {draft.role === 'location' && (
              <Field label="المكان">
                <SelectInput value={draft.location_id} onChange={e => setDraft({ ...draft, location_id: e.target.value })}>
                  <option value="">اختر المكان</option>
                  {activeLocations.map(l => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            )}
            {draft.role === 'station' && (
              <Field label="القسم">
                <SelectInput value={draft.station_id} onChange={e => setDraft({ ...draft, station_id: e.target.value })}>
                  <option value="">اختر القسم</option>
                  {activeStations.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            )}
            <div className="flex flex-wrap items-end gap-2">
              {onboardingMode === 'issue_qr' ? (
                <>
                  <Button disabled={!canManage || submitting} onClick={() => addDeviceAndOpenQr(true)}>
                    <QrCode className="h-4 w-4" />
                    {submitting ? 'جار الإصدار...' : 'إضافة وإظهار الباركود والرمز'}
                  </Button>
                  <Button variant="soft" disabled={!canManage || submitting} onClick={() => addDeviceAndOpenQr(false)}>
                    حفظ بدون رمز الآن
                  </Button>
                </>
              ) : (
                <Button
                  disabled={!canManage || submitting || !isValidClaimCode(claimCodeInput)}
                  onClick={() => void handleClaimIpadSubmit()}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting ? 'جار الإضافة والربط...' : 'إضافة وربط الآيباد فورا'}
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      {/* Filter, Search & Purge Bar */}
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip active={statusFilter === 'all'} count={devices.length} onClick={() => setStatusFilter('all')}>
              كل الحالات
            </FilterChip>
            <FilterChip active={statusFilter === 'online'} count={statusCounts.online} onClick={() => setStatusFilter('online')}>
              متصل الآن
            </FilterChip>
            <FilterChip
              active={statusFilter === 'offline'}
              count={statusCounts.offline}
              tone="warn"
              onClick={() => setStatusFilter('offline')}
            >
              منقطع
            </FilterChip>
            <FilterChip active={statusFilter === 'unpaired'} count={statusCounts.unpaired} onClick={() => setStatusFilter('unpaired')}>
              بانتظار الربط
            </FilterChip>
            <FilterChip
              active={statusFilter === 'revoked'}
              count={statusCounts.revoked}
              tone="danger"
              onClick={() => setStatusFilter('revoked')}
            >
              ملغى
            </FilterChip>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip active={roleFilter === 'all'} onClick={() => setRoleFilter('all')}>
              كل الأدوار
            </FilterChip>
            {(Object.keys(DEVICE_ROLE_LABELS_AR) as HospDeviceRole[]).map(r => (
              <FilterChip key={r} active={roleFilter === r} onClick={() => setRoleFilter(r)}>
                {DEVICE_ROLE_LABELS_AR[r]}
              </FilterChip>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-[260px] flex-1">
            <Search className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 text-[#707070]" />
            <TextInput
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="بحث باسم الآيباد أو المكتب أو القسم أو سبب الإلغاء..."
              className="pr-10"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3.5 py-2 text-xs font-semibold text-[#141414]">
              <input type="checkbox" checked={showRevoked} onChange={e => setShowRevoked(e.target.checked)} />
              إظهار الملغاة
            </label>
            {hasActiveFilters && (
              <Button variant="soft" className="text-xs" onClick={resetFilters}>
                <RotateCcw className="h-3.5 w-3.5" />
                إعادة ضبط التصفية
              </Button>
            )}
            {canManage && revokedOrUnpairedCount > 0 && (
              <Button variant="danger" className="text-xs" onClick={handlePurgeRevoked}>
                <Trash2 className="h-3.5 w-3.5" />
                تصفية الملغى وغير المقترن ({revokedOrUnpairedCount})
              </Button>
            )}
          </div>
        </div>
      </Card>

      {canManage && (
        <BulkSelectionBar
          selectedCount={selectedIds.length}
          totalVisibleCount={visible.length}
          onSelectAllVisible={() => setSelectedIds(visible.map(d => d.id))}
          onClearSelection={() => setSelectedIds([])}
        >
          <Button variant="soft" className="px-3 py-1 text-xs" onClick={handleBulkRevoke}>
            إلغاء ربط المحدد
          </Button>
          <Button variant="danger" className="px-3 py-1 text-xs" onClick={handleBulkDelete}>
            <Trash2 className="h-3.5 w-3.5" />
            حذف المحدد نهائيا ({selectedIds.length})
          </Button>
        </BulkSelectionBar>
      )}

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-semibold">قائمة الأجهزة والتواريخ التفصيلية ({visible.length})</h3>
        </div>
        {visible.length === 0 ? (
          <EmptyRow>
            {hasActiveFilters ? 'لا توجد أجهزة مطابقة للفلاتر الحالية.' : 'لا توجد أجهزة مضافة بعد.'}
          </EmptyRow>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                  {canManage && (
                    <th className="w-9 py-2">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={e => setSelectedIds(e.target.checked ? visible.map(d => d.id) : [])}
                        aria-label="تحديد كل الأجهزة"
                      />
                    </th>
                  )}
                  <th className="py-2 font-semibold">الجهاز</th>
                  <th className="py-2 font-semibold">النوع والمكان</th>
                  <th className="py-2 font-semibold">الحالة</th>
                  <th className="py-2 font-semibold">تاريخ الإضافة والاقتران</th>
                  <th className="py-2 font-semibold">آخر اتصال / الإلغاء</th>
                  <th className="py-2 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(d => {
                  const status = getDeviceStatus(d, now);
                  const isEditing = editing?.id === d.id;
                  const checked = selectedIds.includes(d.id);
                  return (
                    <tr key={d.id} className={`border-b border-[#f0f0f0] align-top ${checked ? 'bg-[#fafafa]' : ''}`}>
                      {canManage && (
                        <td className="py-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedIds(prev =>
                                prev.includes(d.id) ? prev.filter(x => x !== d.id) : [...prev, d.id]
                              )
                            }
                            aria-label={`تحديد الجهاز ${d.name}`}
                          />
                        </td>
                      )}
                      <td className="py-3">
                        {isEditing ? (
                          <TextInput value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} />
                        ) : (
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-[#141414]">{d.name}</span>
                              {(d.role === 'station' || d.role === 'delivery') && (
                                <span className="rounded-full bg-[#141414] px-2.5 py-0.5 text-[10px] font-semibold text-white">
                                  مشترك لكل الشركات
                                </span>
                              )}
                            </div>
                            {d.app_version && (
                              <div className="mt-0.5 font-mono text-[10px] text-[#707070]">الإصدار: {d.app_version}</div>
                            )}
                            {d.company_id !== companyId && (
                              <div className="mt-0.5 text-[10px] text-[#707070]">
                                مسجل تحت: {getHospCompanyShortLabel(String(d.company_id)) ?? d.company_id}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3">
                        <div className="text-xs font-semibold text-[#141414]">{DEVICE_ROLE_LABELS_AR[d.role]}</div>
                        <div className="mt-0.5 text-xs text-[#707070]">
                          {isEditing && d.role !== 'delivery' ? (
                            <SelectInput value={editing.target} onChange={e => setEditing({ ...editing, target: e.target.value })}>
                              {(d.role === 'location' ? activeLocations : activeStations).map(p => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </SelectInput>
                          ) : (
                            placeName(d)
                          )}
                        </div>
                      </td>
                      <td className="py-3">
                        <Pill tone={statusTone[status]}>{DEVICE_STATUS_LABELS_AR[status]}</Pill>
                      </td>
                      <td className="py-3">
                        <div className="text-[11px] font-semibold text-[#707070]">أضيف:</div>
                        <DetailedTimestamp value={d.created_at} timeZone={settings.timezone} />
                        {d.paired_at && (
                          <div className="mt-1.5 border-t border-[#f0f0f0] pt-1">
                            <div className="text-[11px] font-semibold text-[#146c43]">اقترن في:</div>
                            <DetailedTimestamp value={d.paired_at} timeZone={settings.timezone} />
                          </div>
                        )}
                      </td>
                      <td className="py-3">
                        {d.revoked_at ? (
                          <div>
                            <div className="text-[11px] font-semibold text-[#b42318]">
                              ألغي: {d.revoke_reason || 'بدون سبب'}
                            </div>
                            <DetailedTimestamp value={d.revoked_at} timeZone={settings.timezone} />
                          </div>
                        ) : d.last_seen_at ? (
                          <DetailedTimestamp
                            value={d.last_seen_at}
                            showRelative
                            nowMs={now}
                            timeZone={settings.timezone}
                          />
                        ) : (
                          <span className="text-xs text-[#adadad]">لم يتصل بعد</span>
                        )}
                      </td>
                      <td className="py-3">
                        {!canManage ? (
                          <span className="text-xs text-[#707070]">عرض فقط</span>
                        ) : d.revoked_at ? (
                          <div className="flex flex-wrap gap-1.5">
                            <Button variant="danger" className="px-3 py-1 text-xs" onClick={() => removeSingle(d)}>
                              <Trash2 className="h-3.5 w-3.5" />
                              حذف نهائي
                            </Button>
                          </div>
                        ) : isEditing ? (
                          <div className="flex flex-wrap gap-1.5">
                            <Button className="px-3 py-1 text-xs" onClick={saveEdit}>
                              حفظ
                            </Button>
                            <Button variant="soft" className="px-3 py-1 text-xs" onClick={() => setEditing(null)}>
                              إلغاء
                            </Button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            <Button variant="outline" className="px-3 py-1 text-xs" onClick={() => openPairing(d)}>
                              <QrCode className="h-3.5 w-3.5" />
                              {d.paired_at ? 'عرض الباركود الثابت' : 'باركود ورمز الربط'}
                            </Button>
                            <Button
                              variant="soft"
                              className="px-3 py-1 text-xs"
                              onClick={() => setEditing({ id: d.id, name: d.name, target: d.location_id ?? d.station_id ?? '' })}
                            >
                              تعديل / نقل
                            </Button>
                            {d.paired_at && (
                              <Button variant="outline" className="px-3 py-1 text-xs text-[#b42318]" onClick={() => revoke(d)}>
                                إلغاء الربط
                              </Button>
                            )}
                            <Button variant="danger" className="px-2.5 py-1 text-xs" title="حذف نهائي" onClick={() => removeSingle(d)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {claimScannerOpen && (
        <QrScannerModal
          mode="claim"
          onClose={() => setClaimScannerOpen(false)}
          onDetected={detected => {
            setClaimScannerOpen(false);
            setClaimCodeInput(formatClaimCode(detected));
            setFeedback({
              tone: 'info',
              text: `تم قراءة باركود الآيباد (${formatClaimCode(detected)}). حدد اسم ومكان الآيباد واضغط إضافة وربط الآيباد فورا.`,
            });
          }}
        />
      )}

      {pairing && (
        <PairingDialog
          {...pairing}
          companyId={companyId}
          onRegenerate={async () => {
            if (
              !window.confirm(
                'هل تريد تغيير الباركود الثابت لهذا التابلت وإلغاء الباركود المطبوع السابق؟ (لن يفصل التابلت المتصل حاليا)'
              )
            ) {
              return;
            }
            const nextCode = await issuePairingCode(pairing.device.id, true);
            const nextQr = await QRCode.toDataURL(buildPairingUrl(nextCode.code), {
              width: 320,
              margin: 1,
              errorCorrectionLevel: 'M',
            });
            setPairing(prev => (prev ? { ...prev, code: nextCode, qr: nextQr } : null));
          }}
          onDevicePaired={() => {
            void load();
          }}
          onClose={() => setPairing(null)}
        />
      )}
    </div>
  );
}

function PairingDialog({
  companyId,
  device,
  placeLabel,
  code,
  qr,
  onRegenerate,
  onDevicePaired,
  onClose,
}: {
  companyId: string;
  device: HospDevice;
  placeLabel: string;
  code: HospPairingCode;
  qr: string;
  onRegenerate: () => Promise<void>;
  onDevicePaired: () => void;
  onClose: () => void;
}) {
  const [remaining, setRemaining] = useState(() => Math.max(0, Date.parse(code.expires_at) - Date.now()));
  const [copiedKind, setCopiedKind] = useState<'code' | 'link' | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);
  const [pairedNow, setPairedNow] = useState(false);
  const [baselinePairedAt, setBaselinePairedAt] = useState<string | null>(device.paired_at);

  useEffect(() => {
    setRemaining(Math.max(0, Date.parse(code.expires_at) - Date.now()));
    const id = window.setInterval(() => setRemaining(Math.max(0, Date.parse(code.expires_at) - Date.now())), 1000);
    return () => window.clearInterval(id);
  }, [code.expires_at]);

  // Poll devices list every 3s while dialog is open to auto-confirm as soon as the iPad scans/enters the code
  useEffect(() => {
    if (pairedNow) return;
    let cancelled = false;
    const pollId = window.setInterval(async () => {
      if (cancelled) return;
      try {
        const list = await listDevices(companyId);
        if (cancelled) return;
        const found = list.find(d => d.id === device.id);
        if (found?.paired_at && found.paired_at !== baselinePairedAt) {
          setPairedNow(true);
          onDevicePaired();
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(pollId);
    };
  }, [companyId, device.id, baselinePairedAt, pairedNow, onDevicePaired]);

  const isPermanent =
    Boolean(code.is_permanent) || Date.parse(code.expires_at) - Date.now() > 86400_000 * 30;
  const expired = !isPermanent && remaining <= 0;
  const mm = Math.floor(remaining / 60000);
  const ss = Math.floor((remaining % 60000) / 1000)
    .toString()
    .padStart(2, '0');
  const formattedCode = formatPairingCode(code.code);
  const directUrl = buildPairingUrl(code.code);

  const copyText = async (text: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKind(kind);
      window.setTimeout(() => setCopiedKind(prev => (prev === kind ? null : prev)), 2200);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    setRegenError(null);
    try {
      const list = await listDevices(companyId).catch(() => null);
      const current = list?.find(d => d.id === device.id);
      if (current) setBaselinePairedAt(current.paired_at);
      setPairedNow(false);
      await onRegenerate();
    } catch (e) {
      setRegenError(hospErrorMessage(e));
    } finally {
      setRegenerating(false);
    }
  };

  const printTentCard = () => {
    const win = window.open('', '_blank', 'width=720,height=860');
    if (!win) return;
    win.document.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>بطاقة ربط جهاز الضيافة - ${device.name}</title>
  <style>
    body { font-family: 'Readex Pro', 'Segoe UI', Tahoma, sans-serif; background: #fff; color: #141414; margin: 0; padding: 36px; text-align: center; }
    .card { max-width: 460px; margin: 0 auto; border: 2px solid #141414; border-radius: 28px; padding: 32px 24px; }
    .badge { display: inline-block; background: #141414; color: #fff; border-radius: 999px; padding: 6px 18px; font-size: 13px; font-weight: 700; }
    h1 { font-size: 24px; margin: 16px 0 6px; }
    p { font-size: 14px; color: #555; margin: 4px 0; }
    img { width: 240px; height: 240px; margin: 18px auto; display: block; }
    .code { font-family: monospace; font-size: 26px; font-weight: 700; letter-spacing: 2px; background: #f3f3f3; border-radius: 16px; padding: 12px; direction: ltr; }
    .foot { margin-top: 18px; font-size: 12px; color: #707070; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">منظومة الضيافة الذكية - مجموعة خالد السليم</span>
    <h1>${device.name}</h1>
    <p>${DEVICE_ROLE_LABELS_AR[device.role]} - ${placeLabel}</p>
    <img src="${qr}" alt="QR" />
    <div class="code">${formattedCode}</div>
    <p class="foot">افتح cafe.kas-erp.com على الآيباد وامسح الباركود أو أدخل رمز الاقتران أعلاه</p>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="باركود ورمز ربط الآيباد"
    >
      <div className="w-full max-w-md rounded-[24px] border border-[#e0e0e0] bg-white p-6 text-center">
        <h3 className="text-lg font-semibold text-[#141414]">باركود ورمز ربط &quot;{device.name}&quot;</h3>
        <p className="mt-1 text-xs text-[#707070]">
          {DEVICE_ROLE_LABELS_AR[device.role]} &mdash; {placeLabel}
        </p>

        {pairedNow ? (
          <div className="my-5 rounded-[20px] border border-[#b7dfc8] bg-[#edf7f1] p-5 text-[#146c43]">
            <CheckCircle2 className="mx-auto mb-2 h-9 w-9" />
            <div className="text-base font-semibold">[مكتمل] تم اقتران الآيباد بنجاح!</div>
            <p className="mt-1 text-xs">الجهاز متصل الآن وجاهز لاستقبال وتنفيذ طلبات الضيافة.</p>
          </div>
        ) : (
          <>
            <p className="mt-2 text-xs text-[#707070]">
              امسح الباركود بكاميرا الآيباد مباشرة، أو افتح <span dir="ltr" className="font-mono">cafe.kas-erp.com</span> وأدخل الرمز أدناه:
            </p>
            <div className={`mx-auto my-3 w-60 rounded-2xl border border-[#e0e0e0] bg-white p-2 ${expired ? 'opacity-20' : ''}`}>
              <img src={qr} alt="رمز QR لربط الآيباد" className="h-56 w-56" />
            </div>
            <div
              dir="ltr"
              className="rounded-2xl bg-[#f3f3f3] px-4 py-2.5 font-mono text-2xl font-semibold tracking-wider text-[#141414]"
            >
              {formattedCode}
            </div>

            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Button variant="soft" className="text-xs" onClick={() => void copyText(formattedCode, 'code')}>
                {copiedKind === 'code' ? <Check className="h-3.5 w-3.5 text-[#146c43]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKind === 'code' ? 'تم نسخ الرمز' : 'نسخ الرمز'}
              </Button>
              <Button variant="soft" className="text-xs" onClick={() => void copyText(directUrl, 'link')}>
                {copiedKind === 'link' ? <Check className="h-3.5 w-3.5 text-[#146c43]" /> : <Link2 className="h-3.5 w-3.5" />}
                {copiedKind === 'link' ? 'تم نسخ الرابط' : 'نسخ رابط الربط المباشر'}
              </Button>
              <Button
                variant="soft"
                className="text-xs"
                onClick={() =>
                  downloadHospitalityAppLauncher(
                    device.role === 'station'
                      ? 'kitchen'
                      : device.role === 'location'
                        ? 'client'
                        : 'hospitality',
                    {
                      targetUrl: directUrl,
                      pairedTargetLabel: `${device.name} - ${placeLabel}`,
                      explicitPairCode: code.code,
                    }
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                تحميل التطبيق بهذا الربط
              </Button>
            </div>

            <p className={`mt-2.5 text-xs ${expired ? 'text-[#b42318]' : 'text-[#707070]'}`}>
              {isPermanent
                ? 'باركود ورمز ثابت ودائم لهذا التابلت — لا يتغير ولا تنتهي صلاحيته ولا يفصل التابلت المتصل'
                : expired
                  ? 'انتهت صلاحية الرمز. اضغط زر توليد باركود ورمز جديد.'
                  : `صالح لمدة ${mm}:${ss} — يتم التحقق من اقتران التابلت تلقائيا`}
            </p>
          </>
        )}

        {regenError && <p className="mt-2 text-xs text-[#b42318]">{regenError}</p>}

        {device.paired_at && !pairedNow && (
          <p className="mt-2 rounded-2xl bg-[#f3f3f3] p-2.5 text-xs text-[#141414]">
            هذا التابلت متصل ومربوط حاليا بهذا الباركود الثابت، ولن يفصل اتصاله عند عرض الباركود أو إعادة مسحه.
          </p>
        )}

        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {!pairedNow && (
            <Button variant={expired ? 'primary' : 'soft'} disabled={regenerating} onClick={() => void handleRegenerate()}>
              <RefreshCw className="h-4 w-4" />
              {regenerating ? 'جار التدوير...' : 'تغيير الباركود يدويا'}
            </Button>
          )}
          <Button variant="outline" onClick={printTentCard}>
            <Printer className="h-4 w-4" />
            طباعة بطاقة QR
          </Button>
          <Button variant={pairedNow || !expired ? 'primary' : 'soft'} onClick={onClose}>
            إغلاق
          </Button>
        </div>
      </div>
    </div>
  );
}

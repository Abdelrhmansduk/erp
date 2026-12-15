import { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import type {
  HospCompanySettings,
  HospDevice,
  HospDeviceRole,
  HospLocation,
  HospPairingCode,
  HospStation,
} from '../../types/hospitality';
import {
  Printer,
  QrCode,
  RotateCcw,
  Search,
  Trash2,
} from '../../hospitality/shared/HospIcons';
import {
  DEVICE_ROLE_LABELS_AR,
  DEVICE_STATUS_LABELS_AR,
  buildPairingUrl,
  formatPairingCode,
  getDeviceStatus,
  hospErrorMessage,
  validateDeviceDraft,
  type HospDeviceStatus,
} from '../../hospitality/shared/hospitalityLogic';
import {
  createDevice,
  deleteDevicesAdmin,
  issuePairingCode,
  listDevices,
  listLocations,
  listStations,
  revokeDevice,
  updateDevice,
} from '../../services/hospitalityService';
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

export function DevicesPanel({ companyId, settings, canManage = true }: Props) {
  const [devices, setDevices] = useState<HospDevice[]>([]);
  const [locations, setLocations] = useState<HospLocation[]>([]);
  const [stations, setStations] = useState<HospStation[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);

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
      const [d, l, s] = await Promise.all([listDevices(companyId), listLocations(companyId), listStations(companyId)]);
      setDevices(d);
      setLocations(l);
      setStations(s);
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

  const activeLocations = locations.filter(l => !l.archived_at);
  const activeStations = stations.filter(s => !s.archived_at);
  const placeName = useCallback(
    (d: HospDevice) =>
      d.location_id
        ? locations.find(l => l.id === d.location_id)?.name ?? '-'
        : d.station_id
          ? stations.find(s => s.id === d.station_id)?.name ?? '-'
          : 'كل الطلبات الجاهزة',
    [locations, stations]
  );

  const pairedActive = devices.filter(d => d.paired_at && !d.revoked_at).length;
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

  const run = async (fn: () => Promise<void>, success?: string) => {
    setFeedback(null);
    try {
      await fn();
      if (success) setFeedback({ tone: 'success', text: success });
      await load();
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  const addDevice = () => {
    const error = validateDeviceDraft(draft);
    if (error) {
      setFeedback({ tone: 'error', text: error });
      return;
    }
    void run(async () => {
      await createDevice({ company_id: companyId, ...draft });
      setDraft(d => ({ ...d, name: '' }));
    }, 'تمت إضافة الجهاز. أنشئ رمز ربط وامسحه من التابلت.');
  };

  const openPairing = (device: HospDevice) =>
    void run(async () => {
      const code = await issuePairingCode(device.id);
      const qr = await QRCode.toDataURL(buildPairingUrl(code.code), { width: 320, margin: 1, errorCorrectionLevel: 'M' });
      setPairing({ device, placeLabel: placeName(device), code, qr });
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
      await deleteDevicesAdmin(companyId, isActivePaired ? 'force_selected' : 'selected', [device.id]);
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
      const res = await deleteDevicesAdmin(companyId, 'force_selected', selectedIds);
      setSelectedIds([]);
      setFeedback({ tone: 'success', text: `تم حذف (${res.deleted_count}) جهاز نهائيا.` });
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
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">إضافة جهاز (تابلت مكتب / شاشة بار ومطبخ / مندوب توصيل)</h3>
          <Pill tone={pairedActive >= settings.max_devices ? 'bad' : 'neutral'}>
            الأجهزة المربوطة النشطة: {pairedActive} من {settings.max_devices}
          </Pill>
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          <Field label="اسم الجهاز">
            <TextInput value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="مثال: تابلت مكتب 204" />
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
          <div className="flex items-end">
            <Button disabled={!canManage} onClick={addDevice}>
              إضافة الجهاز
            </Button>
          </div>
        </div>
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
              placeholder="بحث باسم الجهاز أو المكتب أو القسم أو سبب الإلغاء..."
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
                            <div className="font-semibold text-[#141414]">{d.name}</div>
                            {d.app_version && (
                              <div className="mt-0.5 font-mono text-[10px] text-[#707070]">الإصدار: {d.app_version}</div>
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
                              {d.paired_at ? 'إعادة الربط' : 'رمز الربط'}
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

      {pairing && <PairingDialog {...pairing} onClose={() => setPairing(null)} />}
    </div>
  );
}

function PairingDialog({
  device,
  placeLabel,
  code,
  qr,
  onClose,
}: {
  device: HospDevice;
  placeLabel: string;
  code: HospPairingCode;
  qr: string;
  onClose: () => void;
}) {
  const [remaining, setRemaining] = useState(() => Math.max(0, Date.parse(code.expires_at) - Date.now()));
  useEffect(() => {
    const id = window.setInterval(() => setRemaining(Math.max(0, Date.parse(code.expires_at) - Date.now())), 1000);
    return () => window.clearInterval(id);
  }, [code.expires_at]);
  const expired = remaining <= 0;
  const mm = Math.floor(remaining / 60000);
  const ss = Math.floor((remaining % 60000) / 1000)
    .toString()
    .padStart(2, '0');

  const printTentCard = () => {
    const win = window.open('', '_blank', 'width=720,height=860');
    if (!win) return;
    const formattedCode = formatPairingCode(code.code);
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
    <p class="foot">افتح cafe.kas-erp.com على الجهاز وامسح الرمز أو أدخل رمز الاقتران أعلاه</p>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="رمز ربط الجهاز">
      <div className="w-full max-w-md rounded-[24px] bg-white p-6 text-center">
        <h3 className="text-lg font-semibold">ربط "{device.name}"</h3>
        <p className="mt-1 text-sm text-[#707070]">امسح الرمز بكاميرا التابلت، أو افتح cafe.kas-erp.com واكتب الرمز يدويا.</p>
        <div className={`mx-auto my-4 w-64 ${expired ? 'opacity-20' : ''}`}>
          <img src={qr} alt="رمز QR لربط الجهاز" className="h-64 w-64" />
        </div>
        <div dir="ltr" className="font-mono text-2xl font-semibold">
          {formatPairingCode(code.code)}
        </div>
        <p className={`mt-2 text-sm ${expired ? 'text-[#b42318]' : 'text-[#707070]'}`}>
          {expired ? 'انتهت صلاحية الرمز. أنشئ رمزا جديدا.' : `صالح لمدة ${mm}:${ss} ولمرة واحدة فقط`}
        </p>
        {device.paired_at && (
          <p className="mt-2 rounded-2xl bg-[#fff4e5] p-3 text-xs text-[#8a4b00]">
            هذا الجهاز مربوط حاليا. عند استخدام الرمز الجديد يفقد التابلت القديم صلاحيته تلقائيا.
          </p>
        )}
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="outline" onClick={printTentCard}>
            <Printer className="h-4 w-4" />
            طباعة بطاقة QR
          </Button>
          <Button onClick={onClose}>إغلاق</Button>
        </div>
      </div>
    </div>
  );
}

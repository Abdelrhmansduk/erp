import { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import type { HospCompanySettings, HospDevice, HospDeviceRole, HospLocation, HospPairingCode, HospStation } from '../../types/hospitality';
import {
  DEVICE_ROLE_LABELS_AR,
  DEVICE_STATUS_LABELS_AR,
  buildPairingUrl,
  formatPairingCode,
  getDeviceStatus,
  hospErrorMessage,
  validateDeviceDraft,
} from '../../hospitality/shared/hospitalityLogic';
import {
  createDevice,
  deleteDevice,
  issuePairingCode,
  listDevices,
  listLocations,
  listStations,
  revokeDevice,
  updateDevice,
} from '../../services/hospitalityService';
import { Button, Card, EmptyRow, Field, Notice, Pill, SelectInput, TextInput, type Feedback } from './HospUi';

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
  const [showRevoked, setShowRevoked] = useState(false);
  const [draft, setDraft] = useState<{ name: string; role: HospDeviceRole; location_id: string; station_id: string }>({
    name: '',
    role: 'location',
    location_id: '',
    station_id: '',
  });
  const [editing, setEditing] = useState<{ id: string; name: string; target: string } | null>(null);
  const [pairing, setPairing] = useState<{ device: HospDevice; code: HospPairingCode; qr: string } | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      const [d, l, s] = await Promise.all([listDevices(companyId), listLocations(companyId), listStations(companyId)]);
      setDevices(d);
      setLocations(l);
      setStations(s);
      setNow(Date.now());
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
  const placeName = (d: HospDevice) =>
    d.location_id
      ? locations.find(l => l.id === d.location_id)?.name ?? '-'
      : d.station_id
        ? stations.find(s => s.id === d.station_id)?.name ?? '-'
        : 'كل الطلبات الجاهزة';

  const pairedActive = devices.filter(d => d.paired_at && !d.revoked_at).length;
  const visible = useMemo(() => devices.filter(d => showRevoked || !d.revoked_at), [devices, showRevoked]);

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
      setPairing({ device, code, qr });
    });

  const revoke = (device: HospDevice) => {
    const reason = window.prompt(`سبب إلغاء الجهاز "${device.name}" (مثال: جهاز مفقود)`, '');
    if (reason === null) return;
    void run(() => revokeDevice(device.id, reason || undefined), 'تم إلغاء الجهاز وفقد صلاحية الوصول فورا.');
  };

  const remove = (device: HospDevice) => {
    if (!window.confirm(`حذف الجهاز "${device.name}" نهائيا؟`)) return;
    void run(async () => {
      const deleted = await deleteDevice(device.id);
      if (!deleted) throw new Error('لا يمكن حذف جهاز سبق ربطه. استخدم الإلغاء بدلا من الحذف.');
    }, 'تم حذف الجهاز.');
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

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">إضافة جهاز</h3>
          <Pill tone={pairedActive >= settings.max_devices ? 'bad' : 'neutral'}>
            الأجهزة المربوطة: {pairedActive} من {settings.max_devices}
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
            <Button disabled={!canManage} onClick={addDevice}>إضافة الجهاز</Button>
          </div>
        </div>
      </Card>

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-semibold">الأجهزة</h3>
          <label className="flex items-center gap-2 text-sm text-[#707070]">
            <input type="checkbox" checked={showRevoked} onChange={e => setShowRevoked(e.target.checked)} />
            عرض الأجهزة الملغاة
          </label>
        </div>
        {visible.length === 0 ? (
          <EmptyRow>لا توجد أجهزة بعد.</EmptyRow>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                  <th className="py-2 font-semibold">الجهاز</th>
                  <th className="py-2 font-semibold">النوع</th>
                  <th className="py-2 font-semibold">المكان / القسم</th>
                  <th className="py-2 font-semibold">الحالة</th>
                  <th className="py-2 font-semibold">آخر اتصال</th>
                  <th className="py-2 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(d => {
                  const status = getDeviceStatus(d, now);
                  const isEditing = editing?.id === d.id;
                  return (
                    <tr key={d.id} className="border-b border-[#f0f0f0] align-middle">
                      <td className="py-3">
                        {isEditing ? (
                          <TextInput value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} />
                        ) : (
                          <span className="font-semibold">{d.name}</span>
                        )}
                      </td>
                      <td className="py-3">{DEVICE_ROLE_LABELS_AR[d.role]}</td>
                      <td className="py-3">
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
                      </td>
                      <td className="py-3">
                        <Pill tone={statusTone[status]}>{DEVICE_STATUS_LABELS_AR[status]}</Pill>
                      </td>
                      <td className="py-3 text-[#707070]">
                        {d.last_seen_at ? new Date(d.last_seen_at).toLocaleString('ar-SA') : '-'}
                      </td>
                      <td className="py-3">
                        {d.revoked_at ? (
                          <span className="text-xs text-[#707070]">{d.revoke_reason || 'ملغى'}</span>
                        ) : isEditing ? (
                          <div className="flex flex-wrap gap-2">
                            <Button onClick={saveEdit}>حفظ</Button>
                            <Button variant="soft" onClick={() => setEditing(null)}>
                              إلغاء
                            </Button>
                          </div>
                        ) : !canManage ? (
                          <span className="text-xs text-[#707070]">عرض فقط</span>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <Button variant="outline" onClick={() => openPairing(d)}>
                              {d.paired_at ? 'إعادة الربط' : 'رمز الربط'}
                            </Button>
                            <Button
                              variant="soft"
                              onClick={() => setEditing({ id: d.id, name: d.name, target: d.location_id ?? d.station_id ?? '' })}
                            >
                              تعديل / نقل
                            </Button>
                            {d.paired_at ? (
                              <Button variant="danger" onClick={() => revoke(d)}>
                                إلغاء الجهاز
                              </Button>
                            ) : (
                              <Button variant="danger" onClick={() => remove(d)}>
                                حذف
                              </Button>
                            )}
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

function PairingDialog({ device, code, qr, onClose }: { device: HospDevice; code: HospPairingCode; qr: string; onClose: () => void }) {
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
        <Button className="mt-5" onClick={onClose}>
          إغلاق
        </Button>
      </div>
    </div>
  );
}

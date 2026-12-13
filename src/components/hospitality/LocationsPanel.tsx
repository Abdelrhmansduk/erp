import { useCallback, useEffect, useState } from 'react';
import type { HospLocation, HospLocationKind, HospMenuItem } from '../../types/hospitality';
import { Star, X } from '../../hospitality/shared/HospIcons';
import { LOCATION_KIND_LABELS_AR, hospErrorMessage } from '../../hospitality/shared/hospitalityLogic';
import {
  archiveLocation,
  deleteLocation,
  listErpCostCenters,
  listErpEmployees,
  listLocationFavorites,
  listLocations,
  loadMenu,
  restoreLocation,
  saveLocation,
  saveLocationFavorites,
  type HospLocationDraft,
} from '../../services/hospitalityService';
import { Button, Card, EmptyRow, Field, Notice, Pill, SelectInput, TextInput, type Feedback } from './HospUi';

const emptyDraft: HospLocationDraft = {
  name: '',
  kind: 'office',
  floor: '',
  zone: '',
  cost_center_code: '',
  owner_employee_id: '',
  owner_employee_name: '',
};

export function LocationsPanel({ companyId, canManage = true }: { companyId: string; canManage?: boolean }) {
  const [rows, setRows] = useState<HospLocation[]>([]);
  const [costCenters, setCostCenters] = useState<Array<{ code: string; name: string }>>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [menuItems, setMenuItems] = useState<HospMenuItem[]>([]);
  const [draft, setDraft] = useState<HospLocationDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [favModal, setFavModal] = useState<{ location: HospLocation; selected: string[] } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const load = useCallback(async () => {
    try {
      const [locs, ccs, emps, menu] = await Promise.all([
        listLocations(companyId),
        listErpCostCenters(companyId),
        listErpEmployees(companyId),
        loadMenu(companyId),
      ]);
      setRows(locs);
      setCostCenters(ccs);
      setEmployees(emps);
      setMenuItems(menu.items.filter(i => !i.archived_at));
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load]);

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

  const submit = () => {
    if (!draft.name.trim()) {
      setFeedback({ tone: 'error', text: 'اسم المكان مطلوب' });
      return;
    }
    void run(async () => {
      await saveLocation(companyId, draft, editingId ?? undefined);
      setDraft(emptyDraft);
      setEditingId(null);
    }, editingId ? 'تم تعديل المكان.' : 'تمت إضافة المكان.');
  };

  const openFavorites = async (location: HospLocation) => {
    try {
      const ids = await listLocationFavorites(location.id);
      setFavModal({ location, selected: ids });
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    }
  };

  const saveFavs = async () => {
    if (!favModal) return;
    await run(async () => {
      await saveLocationFavorites(companyId, favModal.location.id, favModal.selected);
      setFavModal(null);
    }, 'تم تحديث مفضلات المكتب وستظهر فورا في الشريط السريع لتابلت المكتب.');
  };

  const archive = (row: HospLocation) => {
    if (!window.confirm(`أرشفة "${row.name}"؟ سيتم إلغاء كل تابلتات هذا المكان.`)) return;
    void run(async () => {
      const result = await archiveLocation(row.id);
      if (!result.ok) {
        throw new Error(`لا يمكن الأرشفة: يوجد ${result.open_orders ?? 0} طلب مفتوح لهذا المكان.`);
      }
    }, 'تمت الأرشفة وإلغاء أجهزة المكان.');
  };

  const remove = (row: HospLocation) => {
    if (!window.confirm(`حذف "${row.name}" نهائيا؟ يُسمح بالحذف فقط إذا لم يُستخدم المكان من قبل.`)) return;
    void run(() => deleteLocation(row.id), 'تم الحذف.');
  };

  const visible = rows.filter(r => showArchived || !r.archived_at);

  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <Card>
          <h3 className="mb-4 text-base font-semibold">{editingId ? 'تعديل مكان' : 'إضافة مكان (مكتب / قاعة / استقبال)'}</h3>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="اسم المكان">
              <TextInput value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="مثال: مكتب 204" />
            </Field>
            <Field label="النوع">
              <SelectInput value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as HospLocationKind })}>
                {(Object.keys(LOCATION_KIND_LABELS_AR) as HospLocationKind[]).map(k => (
                  <option key={k} value={k}>
                    {LOCATION_KIND_LABELS_AR[k]}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="الموظف صاحب المكتب (اختياري)">
              {employees.length > 0 ? (
                <SelectInput
                  value={draft.owner_employee_id ?? ''}
                  onChange={e => {
                    const emp = employees.find(x => x.id === e.target.value);
                    setDraft({
                      ...draft,
                      owner_employee_id: emp?.id ?? '',
                      owner_employee_name: emp?.name ?? '',
                    });
                  }}
                >
                  <option value="">بدون ربط بموظف محدد</option>
                  {employees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name}
                    </option>
                  ))}
                </SelectInput>
              ) : (
                <TextInput
                  placeholder="اسم الموظف المستضيف"
                  value={draft.owner_employee_name ?? ''}
                  onChange={e => setDraft({ ...draft, owner_employee_name: e.target.value })}
                />
              )}
            </Field>
            <Field label="الطابق">
              <TextInput value={draft.floor ?? ''} onChange={e => setDraft({ ...draft, floor: e.target.value })} placeholder="مثال: 2" />
            </Field>
            <Field label="المنطقة / الجناح">
              <TextInput value={draft.zone ?? ''} onChange={e => setDraft({ ...draft, zone: e.target.value })} placeholder="مثال: الجناح الشرقي" />
            </Field>
            <Field label="مركز التكلفة (للقيد الشهري)">
              <TextInput
                dir="ltr"
                list={`hosp-cc-list-${companyId}`}
                value={draft.cost_center_code ?? ''}
                onChange={e => setDraft({ ...draft, cost_center_code: e.target.value })}
                placeholder="مثال: CC-204"
              />
              <datalist id={`hosp-cc-list-${companyId}`}>
                {costCenters.map(cc => (
                  <option key={cc.code} value={cc.code}>
                    {cc.name}
                  </option>
                ))}
              </datalist>
            </Field>
          </div>
          <div className="mt-4 flex gap-2">
            <Button onClick={submit}>{editingId ? 'حفظ التعديل' : 'إضافة المكان'}</Button>
            {editingId && (
              <Button
                variant="soft"
                onClick={() => {
                  setEditingId(null);
                  setDraft(emptyDraft);
                }}
              >
                إلغاء
              </Button>
            )}
          </div>
        </Card>
      )}

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-semibold">الأماكن ({rows.filter(r => !r.archived_at).length})</h3>
          <label className="flex items-center gap-2 text-sm text-[#707070]">
            <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />
            عرض المؤرشف
          </label>
        </div>
        {visible.length === 0 ? (
          <EmptyRow>لا توجد أماكن بعد. أضف المكاتب والقاعات التي ستوضع فيها التابلتات.</EmptyRow>
        ) : (
          <ul className="divide-y divide-[#f0f0f0]">
            {visible.map(row => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-semibold">
                    {row.name} {row.archived_at && <Pill tone="bad">مؤرشف</Pill>}
                  </div>
                  <div className="text-xs text-[#707070]">
                    {[
                      LOCATION_KIND_LABELS_AR[row.kind],
                      row.floor ? `الطابق ${row.floor}` : null,
                      row.zone,
                      row.owner_employee_name ? `المسؤول: ${row.owner_employee_name}` : null,
                      row.cost_center_code ? `مركز التكلفة ${row.cost_center_code}` : 'بدون مركز تكلفة',
                    ]
                      .filter(Boolean)
                      .join(' - ')}
                  </div>
                </div>
                {canManage && (
                  <div className="flex flex-wrap gap-2">
                    {row.archived_at ? (
                      <Button variant="soft" onClick={() => void run(() => restoreLocation(row.id), 'تمت الاستعادة.')}>
                        استعادة
                      </Button>
                    ) : (
                      <>
                        <Button variant="outline" onClick={() => void openFavorites(row)}>
                          <Star className="h-3.5 w-3.5" />
                          مفضلات المكتب
                        </Button>
                        <Button
                          variant="soft"
                          onClick={() => {
                            setEditingId(row.id);
                            setDraft({
                              name: row.name,
                              kind: row.kind,
                              floor: row.floor,
                              zone: row.zone,
                              cost_center_code: row.cost_center_code,
                              owner_employee_id: row.owner_employee_id,
                              owner_employee_name: row.owner_employee_name,
                            });
                          }}
                        >
                          تعديل
                        </Button>
                        <Button variant="outline" onClick={() => archive(row)}>
                          أرشفة
                        </Button>
                      </>
                    )}
                    <Button variant="danger" onClick={() => remove(row)}>
                      حذف
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {favModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-[24px] bg-white p-6">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold">مفضلات "{favModal.location.name}"</h3>
                <p className="text-xs text-[#707070]">تظهر في الشريط السريع أعلى شاشة التابلت في هذا المكتب.</p>
              </div>
              <button type="button" onClick={() => setFavModal(null)} className="rounded-full bg-[#f3f3f3] p-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#f0f0f0]">
              {menuItems.map(mi => {
                const checked = favModal.selected.includes(mi.id);
                return (
                  <label key={mi.id} className="flex cursor-pointer items-center justify-between py-2.5 text-sm">
                    <span className="font-semibold">{mi.name_ar}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setFavModal(prev =>
                          !prev
                            ? null
                            : {
                                ...prev,
                                selected: checked
                                  ? prev.selected.filter(id => id !== mi.id)
                                  : [...prev.selected, mi.id],
                              }
                        )
                      }
                    />
                  </label>
                );
              })}
              {menuItems.length === 0 && <EmptyRow>أضف أصنافا إلى المنيو أولا.</EmptyRow>}
            </div>
            <div className="mt-4 flex gap-2">
              <Button onClick={() => void saveFavs()}>حفظ المفضلات ({favModal.selected.length})</Button>
              <Button variant="soft" onClick={() => setFavModal(null)}>
                إلغاء
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

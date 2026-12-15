import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import type { HospLocation, HospLocationKind, HospMenuItem } from '../../types/hospitality';
import {
  CloudUpload,
  FileSpreadsheet,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from '../../hospitality/shared/HospIcons';
import { LOCATION_KIND_LABELS_AR, hospErrorMessage } from '../../hospitality/shared/hospitalityLogic';
import {
  archiveLocation,
  bulkSetLocationsArchived,
  bulkUpdateLocationsCostCenter,
  listErpCostCenters,
  listErpEmployees,
  listLocationFavorites,
  listLocations,
  loadMenu,
  reassignAndDeleteAdmin,
  restoreLocation,
  saveLocation,
  saveLocationFavorites,
  type HospLocationDraft,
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

const emptyDraft: HospLocationDraft = {
  name: '',
  kind: 'office',
  floor: '',
  zone: '',
  cost_center_code: '',
  owner_employee_id: '',
  owner_employee_name: '',
};

type CcFilter = 'all' | 'mapped' | 'unmapped';

export function LocationsPanel({ companyId, canManage = true }: { companyId: string; canManage?: boolean }) {
  const [rows, setRows] = useState<HospLocation[]>([]);
  const [costCenters, setCostCenters] = useState<Array<{ code: string; name: string }>>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [menuItems, setMenuItems] = useState<HospMenuItem[]>([]);
  const [draft, setDraft] = useState<HospLocationDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [favModal, setFavModal] = useState<{ location: HospLocation; selected: string[] } | null>(null);
  const [deleteModal, setDeleteModal] = useState<{ source: HospLocation; targetId: string } | null>(null);

  // Filters & Bulk State
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | HospLocationKind>('all');
  const [floorFilter, setFloorFilter] = useState('');
  const [ccFilter, setCcFilter] = useState<CcFilter>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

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
      setSelectedIds(prev => prev.filter(id => locs.some(l => l.id === id)));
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
    if (!window.confirm(`أرشفة "${row.name}"؟ سيتم إلغاء ربط تابلتات هذا المكان.`)) return;
    void run(async () => {
      const result = await archiveLocation(row.id);
      if (!result.ok) {
        throw new Error(`لا يمكن الأرشفة: يوجد ${result.open_orders ?? 0} طلب مفتوح لهذا المكان.`);
      }
    }, 'تمت الأرشفة وإلغاء أجهزة المكان.');
  };

  const handleSmartDelete = async (row: HospLocation) => {
    setFeedback(null);
    try {
      if (!window.confirm(`حذف "${row.name}" نهائيا؟`)) return;
      await reassignAndDeleteAdmin(companyId, 'location', row.id, null);
      setFeedback({ tone: 'success', text: `تم حذف المكان "${row.name}" نهائيا.` });
      await load();
    } catch {
      const others = rows.filter(r => r.id !== row.id && !r.archived_at);
      setDeleteModal({ source: row, targetId: others[0]?.id ?? '' });
    }
  };

  const confirmReassignAndDelete = async () => {
    if (!deleteModal) return;
    await run(async () => {
      const res = await reassignAndDeleteAdmin(
        companyId,
        'location',
        deleteModal.source.id,
        deleteModal.targetId || null
      );
      setDeleteModal(null);
      setFeedback({
        tone: 'success',
        text: `تم نقل (${res.moved_count}) طلب تاريخي للمكان البديل وحذف "${deleteModal.source.name}" نهائيا.`,
      });
    });
  };

  const handleBulkCostCenter = () => {
    if (selectedIds.length === 0) return;
    const code = window.prompt(
      `أدخل رمز مركز التكلفة المراد تعيينه لعدد (${selectedIds.length}) مكان محدد (اتركه فارغا لمسح المركز):`,
      costCenters[0]?.code ?? 'CC-'
    );
    if (code === null) return;
    void run(async () => {
      await bulkUpdateLocationsCostCenter(selectedIds, code.trim() || null);
      setSelectedIds([]);
    }, `تم تحديث مركز التكلفة لعدد (${selectedIds.length}) مكان.`);
  };

  const handleBulkDeleteLocations = () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`حذف (${selectedIds.length}) مكان محدد نهائيا؟ (الأماكن المرتبطة بطلبات تاريخية ستؤرشف تلقائيا)`)) return;
    void run(async () => {
      let deleted = 0;
      let archived = 0;
      for (const id of selectedIds) {
        try {
          await reassignAndDeleteAdmin(companyId, 'location', id, null);
          deleted += 1;
        } catch {
          const arc = await archiveLocation(id);
          if (arc.ok) archived += 1;
        }
      }
      setSelectedIds([]);
      setFeedback({
        tone: 'success',
        text: `اكتملت التصفية: تم حذف (${deleted}) مكان نهائيا${archived > 0 ? ` وأرشفة (${archived}) مكان لارتباطها بسجل طلبات` : ''}.`,
      });
    });
  };

  const exportLocationsExcel = () => {
    const wb = XLSX.utils.book_new();
    const sheetRows = [
      ['اسم المكان', 'النوع (office/meeting_room/reception/other)', 'الطابق', 'الجناح / المنطقة', 'مركز التكلفة', 'الموظف المسؤول', 'الحالة'],
      ...visible.map(r => [
        r.name,
        r.kind,
        r.floor ?? '',
        r.zone ?? '',
        r.cost_center_code ?? '',
        r.owner_employee_name ?? '',
        r.archived_at ? 'مؤرشف' : 'نشط',
      ]),
    ];
    if (visible.length === 0) {
      sheetRows.push(['مكتب 201', 'office', '2', 'الجناح التنفيذي', 'CC-201', 'أ. خالد', 'نشط']);
      sheetRows.push(['قاعة الاجتماعات الكبرى', 'meeting_room', '3', 'الجناح الرئيسي', 'CC-EXEC', '', 'نشط']);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetRows), 'Locations');
    XLSX.writeFile(wb, `hospitality-locations-${companyId}.xlsx`);
  };

  const handleImportExcel = async (file: File | undefined) => {
    if (!file) return;
    setFeedback(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      let added = 0;
      for (const row of jsonRows) {
        const vals = Object.values(row);
        const rawName = String(row['اسم المكان'] ?? row.name ?? vals[0] ?? '').trim();
        if (!rawName || rawName === 'اسم المكان') continue;
        const rawKind = String(row['النوع (office/meeting_room/reception/other)'] ?? row['النوع'] ?? row.kind ?? vals[1] ?? 'office')
          .trim()
          .toLowerCase();
        const kind: HospLocationKind =
          rawKind === 'meeting_room' || rawKind.includes('قاعة')
            ? 'meeting_room'
            : rawKind === 'reception' || rawKind.includes('استقبال')
              ? 'reception'
              : rawKind === 'other'
                ? 'other'
                : 'office';
        const floor = String(row['الطابق'] ?? row.floor ?? vals[2] ?? '').trim();
        const zone = String(row['الجناح / المنطقة'] ?? row['المنطقة'] ?? row.zone ?? vals[3] ?? '').trim();
        const cc = String(row['مركز التكلفة'] ?? row.cost_center_code ?? vals[4] ?? '').trim();
        const owner = String(row['الموظف المسؤول'] ?? row.owner_employee_name ?? vals[5] ?? '').trim();

        const existing = rows.find(r => !r.archived_at && r.name.trim().toLowerCase() === rawName.toLowerCase());
        await saveLocation(
          companyId,
          {
            name: rawName,
            kind,
            floor: floor || null,
            zone: zone || null,
            cost_center_code: cc || null,
            owner_employee_id: existing?.owner_employee_id ?? null,
            owner_employee_name: owner || existing?.owner_employee_name || null,
          },
          existing?.id
        );
        added += 1;
      }
      await load();
      setFeedback({ tone: 'success', text: `تم استيراد وتحديث (${added}) مكان من ملف Excel بنجاح.` });
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const distinctFloors = useMemo(() => {
    const s = new Set<string>();
    for (const r of rows) {
      if (r.floor?.trim()) s.add(r.floor.trim());
    }
    return [...s].sort();
  }, [rows]);

  const unmappedActiveCount = useMemo(
    () => rows.filter(r => !r.archived_at && !r.cost_center_code?.trim()).length,
    [rows]
  );

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter(r => {
      if (!showArchived && r.archived_at) return false;
      if (kindFilter !== 'all' && r.kind !== kindFilter) return false;
      if (floorFilter && (r.floor ?? '').trim() !== floorFilter) return false;
      if (ccFilter === 'mapped' && !r.cost_center_code?.trim()) return false;
      if (ccFilter === 'unmapped' && Boolean(r.cost_center_code?.trim())) return false;
      if (q) {
        return (
          r.name.toLowerCase().includes(q) ||
          (r.owner_employee_name ?? '').toLowerCase().includes(q) ||
          (r.cost_center_code ?? '').toLowerCase().includes(q) ||
          (r.zone ?? '').toLowerCase().includes(q) ||
          (r.floor ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [rows, showArchived, kindFilter, floorFilter, ccFilter, searchQuery]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || kindFilter !== 'all' || Boolean(floorFilter) || ccFilter !== 'all' || showArchived;

  const resetFilters = () => {
    setSearchQuery('');
    setKindFilter('all');
    setFloorFilter('');
    setCcFilter('all');
    setShowArchived(false);
  };

  const allVisibleSelected = visible.length > 0 && visible.every(r => selectedIds.includes(r.id));

  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">{editingId ? 'تعديل مكان' : 'إضافة مكان (مكتب / قاعة / استقبال)'}</h3>
            <div className="flex flex-wrap gap-2">
              <input
                ref={importInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={e => void handleImportExcel(e.target.files?.[0])}
              />
              <Button variant="outline" className="text-xs" onClick={exportLocationsExcel}>
                <FileSpreadsheet className="h-4 w-4" />
                تصدير / قالب Excel
              </Button>
              <Button variant="soft" className="text-xs" onClick={() => importInputRef.current?.click()}>
                <CloudUpload className="h-4 w-4" />
                استيراد المكاتب من Excel
              </Button>
            </div>
          </div>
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

      {/* Filter & Search Bar */}
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip active={kindFilter === 'all'} count={rows.filter(r => !r.archived_at).length} onClick={() => setKindFilter('all')}>
              كل الأنواع
            </FilterChip>
            {(Object.keys(LOCATION_KIND_LABELS_AR) as HospLocationKind[]).map(k => (
              <FilterChip
                key={k}
                active={kindFilter === k}
                count={rows.filter(r => !r.archived_at && r.kind === k).length}
                onClick={() => setKindFilter(k)}
              >
                {LOCATION_KIND_LABELS_AR[k]}
              </FilterChip>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip active={ccFilter === 'all'} onClick={() => setCcFilter('all')}>
              كل المراكز
            </FilterChip>
            <FilterChip active={ccFilter === 'mapped'} onClick={() => setCcFilter('mapped')}>
              مربوط بمركز تكلفة
            </FilterChip>
            <FilterChip
              active={ccFilter === 'unmapped'}
              count={unmappedActiveCount}
              tone={unmappedActiveCount > 0 ? 'warn' : 'default'}
              onClick={() => setCcFilter('unmapped')}
            >
              بدون مركز تكلفة
            </FilterChip>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-[250px] flex-1">
            <Search className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 text-[#707070]" />
            <TextInput
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="بحث باسم المكتب، الموظف المسؤول، الجناح، أو رمز مركز التكلفة..."
              className="pr-10"
            />
          </div>
          {distinctFloors.length > 0 && (
            <div className="w-44">
              <SelectInput value={floorFilter} onChange={e => setFloorFilter(e.target.value)}>
                <option value="">كل الطوابق</option>
                {distinctFloors.map(fl => (
                  <option key={fl} value={fl}>
                    الطابق {fl}
                  </option>
                ))}
              </SelectInput>
            </div>
          )}
          <label className="flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3.5 py-2 text-xs font-semibold text-[#141414]">
            <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />
            عرض المؤرشف
          </label>
          {hasActiveFilters && (
            <Button variant="soft" className="text-xs" onClick={resetFilters}>
              <RotateCcw className="h-3.5 w-3.5" />
              إعادة ضبط التصفية
            </Button>
          )}
        </div>
      </Card>

      {canManage && (
        <BulkSelectionBar
          selectedCount={selectedIds.length}
          totalVisibleCount={visible.length}
          onSelectAllVisible={() => setSelectedIds(visible.map(r => r.id))}
          onClearSelection={() => setSelectedIds([])}
        >
          <Button variant="soft" className="px-3 py-1 text-xs" onClick={handleBulkCostCenter}>
            تعيين مركز تكلفة للمحدد
          </Button>
          <Button
            variant="soft"
            className="px-3 py-1 text-xs"
            onClick={() =>
              void run(async () => {
                await bulkSetLocationsArchived(selectedIds, true);
                setSelectedIds([]);
              }, 'تمت أرشفة الأماكن المحددة.')
            }
          >
            أرشفة المحدد
          </Button>
          {showArchived && (
            <Button
              variant="soft"
              className="px-3 py-1 text-xs"
              onClick={() =>
                void run(async () => {
                  await bulkSetLocationsArchived(selectedIds, false);
                  setSelectedIds([]);
                }, 'تمت استعادة الأماكن المحددة.')
              }
            >
              استعادة المحدد
            </Button>
          )}
          <Button variant="danger" className="px-3 py-1 text-xs" onClick={handleBulkDeleteLocations}>
            <Trash2 className="h-3.5 w-3.5" />
            حذف المحدد ({selectedIds.length})
          </Button>
        </BulkSelectionBar>
      )}

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {canManage && visible.length > 0 && (
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={e => setSelectedIds(e.target.checked ? visible.map(r => r.id) : [])}
                aria-label="تحديد كل الأماكن المعروضة"
              />
            )}
            <h3 className="text-base font-semibold">الأماكن والمكاتب ({visible.length})</h3>
          </div>
        </div>
        {visible.length === 0 ? (
          <EmptyRow>
            {hasActiveFilters
              ? 'لا توجد أماكن تطابق معايير الفلترة الحالية.'
              : 'لا توجد أماكن بعد. أضف المكاتب والقاعات أو استوردها من ملف Excel.'}
          </EmptyRow>
        ) : (
          <ul className="divide-y divide-[#f0f0f0]">
            {visible.map(row => {
              const checked = selectedIds.includes(row.id);
              return (
                <li key={row.id} className={`flex flex-wrap items-center justify-between gap-3 py-3.5 ${checked ? 'bg-[#fafafa] px-2 rounded-2xl' : ''}`}>
                  <div className="flex items-start gap-3">
                    {canManage && (
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={checked}
                        onChange={() =>
                          setSelectedIds(prev =>
                            prev.includes(row.id) ? prev.filter(x => x !== row.id) : [...prev, row.id]
                          )
                        }
                        aria-label={`تحديد المكان ${row.name}`}
                      />
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                        <span>{row.name}</span>
                        <Pill>{LOCATION_KIND_LABELS_AR[row.kind]}</Pill>
                        {row.cost_center_code ? (
                          <Pill tone="ok">مركز: {row.cost_center_code}</Pill>
                        ) : (
                          <Pill tone="warn">بدون مركز تكلفة</Pill>
                        )}
                        {row.archived_at && <Pill tone="bad">مؤرشف</Pill>}
                      </div>
                      <div className="mt-1 text-xs text-[#707070]">
                        {[
                          row.floor ? `الطابق ${row.floor}` : null,
                          row.zone,
                          row.owner_employee_name ? `المسؤول: ${row.owner_employee_name}` : null,
                        ]
                          .filter(Boolean)
                          .join(' - ') || 'بدون تفاصيل طابق أو جناح'}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-[#707070]">
                        <span>تاريخ الإضافة:</span>
                        <DetailedTimestamp value={row.created_at} compact />
                        {row.archived_at && (
                          <>
                            <span className="font-semibold text-[#b42318]">أرشف في:</span>
                            <DetailedTimestamp value={row.archived_at} compact />
                          </>
                        )}
                      </div>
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
                      <Button variant="danger" onClick={() => void handleSmartDelete(row)}>
                        <Trash2 className="h-3.5 w-3.5" />
                        حذف
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="flex w-full max-w-lg flex-col gap-3 rounded-[24px] bg-white p-6">
            <h3 className="text-base font-semibold">حذف "{deleteModal.source.name}" المرتبط بطلبات سابقة</h3>
            <p className="text-xs text-[#707070]">
              هذا المكان مرتبط بطلبات ضيافة سابقة أو أجهزة مسجلة. لحذفه نهائيا دون فقدان سجل التكاليف التاريخي، اختر مكانا بديلا لنقل السجلات إليه، أو اختر الأرشفة لإخفائه فقط.
            </p>
            {rows.filter(r => r.id !== deleteModal.source.id && !r.archived_at).length > 0 ? (
              <Field label="المكان البديل لنقل الطلبات والأجهزة المرتبطة">
                <SelectInput
                  value={deleteModal.targetId}
                  onChange={e => setDeleteModal({ ...deleteModal, targetId: e.target.value })}
                >
                  {rows
                    .filter(r => r.id !== deleteModal.source.id && !r.archived_at)
                    .map(r => (
                      <option key={r.id} value={r.id}>
                        {r.name} {r.floor ? `(طابق ${r.floor})` : ''}
                      </option>
                    ))}
                </SelectInput>
              </Field>
            ) : (
              <Notice tone="info">لا يوجد مكان نشط آخر للنقل إليه؛ يوصى بأرشفة المكان أو تصفية الطلبات التجريبية أولا.</Notice>
            )}
            <div className="mt-2 flex flex-wrap justify-end gap-2">
              <Button variant="soft" onClick={() => setDeleteModal(null)}>
                إلغاء
              </Button>
              {!deleteModal.source.archived_at && (
                <Button
                  variant="outline"
                  onClick={() => {
                    const src = deleteModal.source;
                    setDeleteModal(null);
                    archive(src);
                  }}
                >
                  أرشفة المكان بدلا من الحذف
                </Button>
              )}
              {deleteModal.targetId && (
                <Button variant="danger" onClick={() => void confirmReassignAndDelete()}>
                  نقل السجلات وحذف المكان نهائيا
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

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
                      onChange={e => {
                        setFavModal(prev =>
                          !prev
                            ? null
                            : {
                                ...prev,
                                selected: e.target.checked
                                  ? [...prev.selected, mi.id]
                                  : prev.selected.filter(x => x !== mi.id),
                              }
                        );
                      }}
                    />
                  </label>
                );
              })}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="soft" onClick={() => setFavModal(null)}>
                إلغاء
              </Button>
              <Button onClick={() => void saveFavs()}>حفظ المفضلات ({favModal.selected.length})</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

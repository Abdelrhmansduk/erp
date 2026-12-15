import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import type { HospAuditLogRow, HospDevice } from '../../types/hospitality';
import {
  FileSpreadsheet,
  RefreshCw,
  RotateCcw,
  Search,
} from '../../hospitality/shared/HospIcons';
import { formatHospitalityTimestamp } from '../../hospitality/shared/hospitalityDateTime';
import { hospErrorMessage } from '../../hospitality/shared/hospitalityLogic';
import { listDevices, listHospitalityAuditLogs } from '../../services/hospitalityService';
import {
  Button,
  Card,
  DetailedTimestamp,
  EmptyRow,
  FilterChip,
  Notice,
  Pill,
  SelectInput,
  TextInput,
  type Feedback,
} from './HospUi';

const ENTITY_LABELS_AR: Record<string, string> = {
  hosp_orders: 'الطلبات والخدمة',
  hosp_order_items: 'أصناف الطلبات (المطبخ/البار)',
  hosp_devices: 'الأجهزة وQR',
  hosp_locations: 'المكاتب والقاعات',
  hosp_location: 'المكاتب والقاعات',
  hosp_stations: 'أقسام البار والمطبخ',
  hosp_station: 'أقسام البار والمطبخ',
  hosp_categories: 'تصنيفات المنيو',
  hosp_category: 'تصنيفات المنيو',
  hosp_menu_items: 'أصناف المنيو',
  hosp_menu_item: 'أصناف المنيو',
  hosp_modifier_groups: 'مجموعات التخصيص',
  hosp_modifiers: 'خيارات التخصيص',
  hosp_item_ingredients: 'مقادير المواد الخام',
  hosp_monthly_postings: 'القيود المحاسبية الشهرية',
  hosp_company_settings: 'إعدادات وعروض الضيافة',
};

const ACTION_LABELS_AR: Record<string, string> = {
  create: 'إضافة سجل',
  update: 'تعديل سجل',
  delete: 'حذف سجل',
  archive: 'أرشفة',
  restore: 'استعادة من الأرشيف',
  create_order: 'إنشاء طلب زائر',
  create_host_order: 'طلب ضيافة من الإدارة',
  create_service_request: 'نداء خدمة سريعة',
  add_round: 'إضافة جولة للطلب',
  item_preparing: 'بدء تحضير في المطبخ/البار',
  item_ready: 'تجهيز صنف للتوصيل',
  item_unavailable: 'اعتذار عن صنف نافد',
  out_for_delivery: 'استلام مندوب للتوصيل',
  delivered: 'تسليم الطلب للمكتب',
  force_close_deliver: 'ختم تسليم إداري',
  force_close_cancel: 'إلغاء إداري للطلب',
  request_cancel: 'طلب إلغاء من التابلت',
  rate_order: 'تقييم الضيف للطلب',
  station_toggle_item: 'تغيير توفر صنف من المطبخ',
  station_toggle_modifier: 'تغيير توفر خيار من المطبخ',
  station_set_open_mode: 'تغيير حالة فتح/إغلاق القسم',
  issue_pairing_code: 'إصدار رمز ربط QR',
  pair_device: 'اقتران جهاز تابلت',
  revoke_device: 'إلغاء ربط جهاز',
  admin_delete_orders: 'حذف / تصفية طلبات',
  admin_delete_devices: 'حذف / تصفية أجهزة',
  reassign_and_delete: 'نقل ارتباطات وحذف سجل',
  generate_monthly_journal: 'إصدار مسودة قيد شهري',
  delete_draft_monthly_journal: 'حذف مسودة قيد شهري',
  seed_default_menu: 'توليد المنيو السعودي الافتراضي',
  seed_default_ingredients: 'توليد مقادير المواد الخام',
  clone_company_catalog: 'نسخ المنيو والعروض بين الشركات',
};

type EntityGroup = 'all' | 'orders' | 'devices' | 'menu' | 'places' | 'accounting';

function matchesEntityGroup(entity: string, group: EntityGroup): boolean {
  if (group === 'all') return true;
  if (group === 'orders') return entity.includes('order');
  if (group === 'devices') return entity.includes('device');
  if (group === 'menu') {
    return (
      entity.includes('menu') ||
      entity.includes('categor') ||
      entity.includes('modifier') ||
      entity.includes('ingredient') ||
      entity.includes('settings')
    );
  }
  if (group === 'places') return entity.includes('location') || entity.includes('station');
  if (group === 'accounting') return entity.includes('posting');
  return true;
}

export function HospitalityAuditLogPanel({
  companyId,
  timeZone = 'Asia/Riyadh',
}: {
  companyId: string;
  timeZone?: string;
}) {
  const [rows, setRows] = useState<HospAuditLogRow[]>([]);
  const [devices, setDevices] = useState<HospDevice[]>([]);
  const [limit, setLimit] = useState<number>(200);
  const [entityGroup, setEntityGroup] = useState<EntityGroup>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const [logs, devs] = await Promise.all([
        listHospitalityAuditLogs(companyId, limit),
        listDevices(companyId),
      ]);
      setRows(logs);
      setDevices(devs);
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setLoading(false);
    }
  }, [companyId, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  const devMap = useMemo(() => new Map(devices.map(d => [d.id, d.name])), [devices]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter(r => {
      if (!matchesEntityGroup(r.entity, entityGroup)) return false;
      const dateShort = formatHospitalityTimestamp(r.at, timeZone).gregorianShort;
      if (fromDate && dateShort < fromDate) return false;
      if (toDate && dateShort > toDate) return false;
      if (q) {
        const actionAr = (ACTION_LABELS_AR[r.action] ?? r.action).toLowerCase();
        const entityAr = (ENTITY_LABELS_AR[r.entity] ?? r.entity).toLowerCase();
        const devName = (r.actor_device_id ? devMap.get(r.actor_device_id) ?? '' : '').toLowerCase();
        const detailsText = JSON.stringify(r.details ?? {}).toLowerCase();
        return (
          actionAr.includes(q) ||
          r.action.toLowerCase().includes(q) ||
          entityAr.includes(q) ||
          (r.actor_email ?? '').toLowerCase().includes(q) ||
          devName.includes(q) ||
          (r.reason ?? '').toLowerCase().includes(q) ||
          detailsText.includes(q)
        );
      }
      return true;
    });
  }, [rows, entityGroup, fromDate, toDate, searchQuery, devMap, timeZone]);

  const hasFilters = entityGroup !== 'all' || Boolean(searchQuery.trim()) || Boolean(fromDate) || Boolean(toDate);
  const resetFilters = () => {
    setEntityGroup('all');
    setSearchQuery('');
    setFromDate('');
    setToDate('');
  };

  const exportAuditExcel = () => {
    const wb = XLSX.utils.book_new();
    const sheetRows = [
      ['التاريخ والوقت التفصيلي', 'القسم / الكيان', 'العملية', 'المنفذ (البريد أو الجهاز)', 'السبب / الملاحظة', 'التفاصيل'],
      ...filtered.map(r => [
        formatHospitalityTimestamp(r.at, timeZone).exportStamp,
        ENTITY_LABELS_AR[r.entity] ?? r.entity,
        ACTION_LABELS_AR[r.action] ?? r.action,
        r.actor_email || (r.actor_device_id ? `جهاز: ${devMap.get(r.actor_device_id) ?? r.actor_device_id}` : 'النظام'),
        r.reason ?? '',
        JSON.stringify(r.details ?? {}),
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetRows), 'سجل_الرقابة');
    XLSX.writeFile(wb, `hospitality-audit-${companyId}.xlsx`);
  };

  return (
    <div className="flex flex-col gap-4">
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">سجل الرقابة والعمليات التفصيلي ({filtered.length})</h3>
            <p className="text-xs text-[#707070]">
              توثيق رقابي كامل بالتاريخ والوقت بالثانية لكل عملية طلب، تحضير، ربط جهاز، فتح/إغلاق دوام، حذف، أو ترحيل محاسبي.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasFilters && (
              <Button variant="soft" className="text-xs" onClick={resetFilters}>
                <RotateCcw className="h-3.5 w-3.5" />
                إعادة ضبط التصفية
              </Button>
            )}
            <Button variant="soft" onClick={() => void load()} disabled={loading}>
              <RefreshCw className="h-4 w-4" />
              تحديث
            </Button>
            <Button variant="outline" disabled={filtered.length === 0} onClick={exportAuditExcel}>
              <FileSpreadsheet className="h-4 w-4" />
              تصدير السجل Excel
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <FilterChip active={entityGroup === 'all'} count={rows.length} onClick={() => setEntityGroup('all')}>
            كل العمليات
          </FilterChip>
          <FilterChip active={entityGroup === 'orders'} onClick={() => setEntityGroup('orders')}>
            الطلبات والمطبخ
          </FilterChip>
          <FilterChip active={entityGroup === 'devices'} onClick={() => setEntityGroup('devices')}>
            الأجهزة والربط
          </FilterChip>
          <FilterChip active={entityGroup === 'menu'} onClick={() => setEntityGroup('menu')}>
            المنيو والعروض
          </FilterChip>
          <FilterChip active={entityGroup === 'places'} onClick={() => setEntityGroup('places')}>
            الأماكن والأقسام
          </FilterChip>
          <FilterChip active={entityGroup === 'accounting'} onClick={() => setEntityGroup('accounting')}>
            القيود الشهرية
          </FilterChip>
        </div>

        <div className="grid gap-2.5 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 text-[#707070]" />
            <TextInput
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="بحث بالعملية، البريد الإلكتروني، اسم الجهاز، أو التفاصيل..."
              className="pr-10"
            />
          </div>
          <TextInput type="date" dir="ltr" value={fromDate} onChange={e => setFromDate(e.target.value)} title="من تاريخ" />
          <TextInput type="date" dir="ltr" value={toDate} onChange={e => setToDate(e.target.value)} title="إلى تاريخ" />
          <SelectInput value={String(limit)} onChange={e => setLimit(Number(e.target.value))}>
            <option value="100">آخر 100 حدث</option>
            <option value="250">آخر 250 حدث</option>
            <option value="500">آخر 500 حدث</option>
          </SelectInput>
        </div>
      </Card>

      <Card>
        {filtered.length === 0 ? (
          <EmptyRow>
            {hasFilters ? 'لا توجد أحداث رقابية تطابق التصفية الحالية.' : 'لا توجد أحداث رقابية مسجلة بعد.'}
          </EmptyRow>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e0e0e0] text-right text-xs text-[#707070]">
                  <th className="py-2 font-semibold">التاريخ والوقت التفصيلي</th>
                  <th className="py-2 font-semibold">النطاق</th>
                  <th className="py-2 font-semibold">العملية</th>
                  <th className="py-2 font-semibold">المنفذ (المسؤول / الجهاز)</th>
                  <th className="py-2 font-semibold">السبب والتفاصيل</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(r => {
                  const isDestructive =
                    r.action.includes('delete') || r.action.includes('revoke') || r.action.includes('cancel');
                  const actorLabel = r.actor_email
                    ? r.actor_email
                    : r.actor_device_id
                      ? `جهاز: ${devMap.get(r.actor_device_id) ?? r.actor_device_id.slice(0, 8)}`
                      : 'تلقائي / النظام';
                  const detailsStr =
                    r.details && Object.keys(r.details).length > 0 ? JSON.stringify(r.details) : '';

                  return (
                    <tr key={r.id} className="border-b border-[#f0f0f0] align-top">
                      <td className="py-2.5">
                        <DetailedTimestamp value={r.at} timeZone={timeZone} />
                      </td>
                      <td className="py-2.5 text-xs font-semibold text-[#141414]">
                        {ENTITY_LABELS_AR[r.entity] ?? r.entity}
                      </td>
                      <td className="py-2.5">
                        <Pill tone={isDestructive ? 'bad' : 'neutral'}>
                          {ACTION_LABELS_AR[r.action] ?? r.action}
                        </Pill>
                      </td>
                      <td className="py-2.5 text-xs">
                        <span className="font-semibold text-[#141414]">{actorLabel}</span>
                      </td>
                      <td className="py-2.5 text-xs text-[#707070]">
                        {r.reason && <div className="font-semibold text-[#141414]">السبب: {r.reason}</div>}
                        {detailsStr && (
                          <div dir="ltr" className="mt-0.5 max-w-md truncate font-mono text-[11px] text-[#707070]" title={detailsStr}>
                            {detailsStr}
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
    </div>
  );
}

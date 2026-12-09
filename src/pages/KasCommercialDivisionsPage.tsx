import React, { useEffect, useMemo, useState } from 'react';
import {
  Car,
  Truck,
  Plus,
  Search,
  CheckCircle2,
  Receipt,
  Users,
  TrendingUp,
  Package,
  FileText,
} from 'lucide-react';
import { useAuthContext } from '../contexts/AuthContext';
import { realErpDataStore } from '../services/realErpDataStore';
import { useAppStore } from '../stores/appStore';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { wmsEngineService } from '../services/wms/wmsEngineService';

// ============================================================================
// 1. STANDALONE KAS CAR SHOWROOM SYSTEM (منظومة معرض السيارات المستقلة — كاس)
// ============================================================================

export interface KasCarShowroomDeal {
  id: string;
  company_id: 'KAS';
  reference_no: string;
  client_name: string;
  client_phone: string;
  vehicle_make_model: string;
  model_year: number;
  vin_number: string;
  plate_or_customs_no: string;
  vehicle_color: string;
  sale_type: 'نقدي (كاش)' | 'تمويل بنكي / تأجير تمويلي' | 'مبيعات أساطيل شركات';
  quantity: number;
  unit_price: number;
  vat_amount: number;
  total_with_vat: number;
  sales_rep: string;
  status: 'عرض سعر سيارة' | 'محجوزة بانتظار التمويل' | 'مباعة ومفوترة';
  created_at: string;
}

// ============================================================================
// 2. STANDALONE KAS AL-IMAL DIVISION SYSTEM (منظومة قطاع الأميال المستقلة — كاس)
// ============================================================================

export interface KasImalDeal {
  id: string;
  company_id: 'KAS';
  reference_no: string;
  client_name: string;
  client_phone: string;
  contract_category: 'تشغيل أميال ولوجستيات' | 'عقود شحن وتوزيع تجاري' | 'توريد بضائع ومستودعات';
  route_or_region: string;
  item_description: string;
  quantity: number;
  unit_price: number;
  vat_amount: number;
  total_with_vat: number;
  sales_rep: string;
  status: 'عرض سعر' | 'قيد التنفيذ والتسليم' | 'مؤكد ومفوتر';
  wms_item_id?: string;
  wms_voucher_no?: string;
  created_at: string;
}

interface LegacyKasCommercialDeal {
  id: string;
  reference_no: string;
  division: 'الأميال' | 'المعرض';
  client_name: string;
  client_phone: string;
  item_description: string;
  quantity: number;
  unit_price: number;
  vat_amount: number;
  total_with_vat: number;
  sales_rep: string;
  status: string;
  wms_item_id?: string;
  wms_voucher_no?: string;
  created_at: string;
}

export const KasCarShowroomPage: React.FC = () => {
  const { user } = useAuthContext();
  const { addNotification } = useAppStore();

  const [cars, setCars] = useState<KasCarShowroomDeal[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | KasCarShowroomDeal['status']>('all');
  const [showAddModal, setShowAddModal] = useState(false);

  const [form, setForm] = useState({
    client_name: '',
    client_phone: '',
    vehicle_make_model: '',
    model_year: 2026,
    vin_number: '',
    plate_or_customs_no: '',
    vehicle_color: 'أبيض لؤلؤي',
    sale_type: 'نقدي (كاش)' as KasCarShowroomDeal['sale_type'],
    quantity: 1,
    unit_price: 95000,
    status: 'عرض سعر سيارة' as KasCarShowroomDeal['status'],
  });

  useEffect(() => {
    let mounted = true;
    Promise.all([
      realErpDataStore.getRecords<KasCarShowroomDeal>('kas_car_showroom_deals', [], 'KAS'),
      realErpDataStore.getRecords<LegacyKasCommercialDeal>('kas_commercial_deals', [], 'KAS'),
    ]).then(([dedicated, legacy]) => {
      if (!mounted) return;
      if (Array.isArray(dedicated) && dedicated.length > 0) {
        setCars(dedicated);
        return;
      }
      const migratedFromLegacy: KasCarShowroomDeal[] = (Array.isArray(legacy) ? legacy : [])
        .filter((d) => d.division === 'المعرض')
        .map((d) => ({
          id: d.id,
          company_id: 'KAS',
          reference_no: d.reference_no.replace(/^SHW-/, 'CAR-'),
          client_name: d.client_name,
          client_phone: d.client_phone,
          vehicle_make_model: d.item_description,
          model_year: 2026,
          vin_number: '—',
          plate_or_customs_no: 'بطاقة جمركية',
          vehicle_color: 'قياسي',
          sale_type: 'نقدي (كاش)',
          quantity: d.quantity || 1,
          unit_price: d.unit_price || 0,
          vat_amount: d.vat_amount || 0,
          total_with_vat: d.total_with_vat || 0,
          sales_rep: d.sales_rep,
          status:
            d.status === 'مؤكد ومفوتر'
              ? 'مباعة ومفوترة'
              : d.status === 'قيد التسليم'
              ? 'محجوزة بانتظار التمويل'
              : 'عرض سعر سيارة',
          created_at: d.created_at,
        }));
      setCars(migratedFromLegacy);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const filteredCars = useMemo(() => {
    return cars.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          c.reference_no.toLowerCase().includes(q) ||
          c.client_name.toLowerCase().includes(q) ||
          c.vehicle_make_model.toLowerCase().includes(q) ||
          c.vin_number.toLowerCase().includes(q) ||
          c.plate_or_customs_no.toLowerCase().includes(q) ||
          c.sales_rep.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [cars, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    const totalSales = filteredCars.reduce((sum, c) => sum + (c.total_with_vat || 0), 0);
    const totalUnits = filteredCars.reduce((sum, c) => sum + (c.quantity || 1), 0);
    const soldCount = filteredCars.filter((c) => c.status === 'مباعة ومفوترة').length;
    const reservedCount = filteredCars.filter((c) => c.status === 'محجوزة بانتظار التمويل').length;
    return { totalSales, totalUnits, soldCount, reservedCount };
  }, [filteredCars]);

  const handleCreateCarSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.client_name.trim() || !form.vehicle_make_model.trim()) return;

    const qty = Math.max(1, Number(form.quantity) || 1);
    const price = Math.max(0, Number(form.unit_price) || 0);
    const subtotal = qty * price;
    const vat = Number((subtotal * 0.15).toFixed(2));
    const total = Number((subtotal + vat).toFixed(2));

    const record: KasCarShowroomDeal = {
      id: `KCAR-${Date.now().toString().slice(-5)}`,
      company_id: 'KAS',
      reference_no: `CAR-2026-${Math.floor(100 + Math.random() * 900)}`,
      client_name: form.client_name.trim(),
      client_phone: form.client_phone.trim() || '0500000000',
      vehicle_make_model: form.vehicle_make_model.trim(),
      model_year: Number(form.model_year) || 2026,
      vin_number: form.vin_number.trim().toUpperCase() || 'قيد التخصيص',
      plate_or_customs_no: form.plate_or_customs_no.trim() || 'بطاقة جمركية',
      vehicle_color: form.vehicle_color.trim() || 'أبيض',
      sale_type: form.sale_type,
      quantity: qty,
      unit_price: price,
      vat_amount: vat,
      total_with_vat: total,
      sales_rep: user?.full_name || 'مبيعات معرض السيارات',
      status: form.status,
      created_at: new Date().toISOString().slice(0, 10),
    };

    await realErpDataStore.addRecord('kas_car_showroom_deals', record);
    setCars((prev) => [record, ...prev]);
    setShowAddModal(false);
    setForm((f) => ({
      ...f,
      client_name: '',
      client_phone: '',
      vehicle_make_model: '',
      vin_number: '',
      plate_or_customs_no: '',
    }));
    addNotification({
      type: 'success',
      title: 'تم تسجيل عملية معرض السيارات',
      message: `تم حفظ سجل السيارة (${record.vehicle_make_model}) برقم ${record.reference_no} وإجمالي ${record.total_with_vat.toLocaleString('en-US')} ⃁.`,
    });
  };

  return (
    <div className="space-y-6" dir="rtl">
      <div className="rounded-[24px] bg-[#141414] text-[#ffffff] p-6 sm:p-8 border border-[#262626]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-2">
              <span className="px-3 py-0.5 rounded-full text-[11px] font-bold bg-[#262626] text-[#ffffff] border border-[#262626]">
                قطاع مستقل — شركة كاس للتجارة (CC-KAS-SHW)
              </span>
              <span className="text-xs text-[#adadad]">معرض السيارات الرئيسي — معزول تماماً عن قطاع الأميال والمنافسات</span>
            </div>
            <h1 className="text-2xl font-bold text-[#ffffff] m-0">
              منظومة معرض السيارات والمبيعات والبطاقات الجمركية (كاس)
            </h1>
            <p className="text-xs sm:text-sm text-[#adadad] mt-1.5 mb-0">
              إدارة مخزون ومبيعات السيارات، أرقام الهياكل (VIN)، البطاقات الجمركية واللوحات، التمويل وعروض الأسعار وفواتير ضريبة القيمة المضافة 15%.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="px-5 py-2.5 rounded-full text-xs font-bold bg-[#ffffff] text-[#141414] hover:bg-[#f3f3f3] transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#141414]" />
              <span>تسجيل بيع / عرض سعر سيارة</span>
            </button>
            <ExportDropdown
              sectionKey="invoices"
              data={filteredCars}
              customTitle="سجل مبيعات معرض السيارات — شركة كاس للتجارة"
              variant="compact"
              buttonLabel="تصدير سجل المعرض"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
          <div className="flex items-center justify-between text-xs text-[#707070] mb-2">
            <span>إجمالي مبيعات معرض السيارات</span>
            <TrendingUp className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-2xl font-bold text-[#141414] font-mono">
            {kpis.totalSales.toLocaleString('en-US')} ⃁
          </div>
        </div>

        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
          <div className="flex items-center justify-between text-xs text-[#707070] mb-2">
            <span>إجمالي المركبات المسجلة</span>
            <Car className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-2xl font-bold text-[#141414] font-mono">{kpis.totalUnits}</div>
        </div>

        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
          <div className="flex items-center justify-between text-xs text-[#707070] mb-2">
            <span>مركبات محجوزة / تمويل</span>
            <FileText className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-2xl font-bold text-[#141414] font-mono">{kpis.reservedCount}</div>
        </div>

        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
          <div className="flex items-center justify-between text-xs text-[#707070] mb-2">
            <span>سيارات مباعة ومفوترة</span>
            <Receipt className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-2xl font-bold text-[#141414] font-mono">{kpis.soldCount}</div>
        </div>
      </div>

      <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex bg-[#f3f3f3] p-1 rounded-full border border-[#e0e0e0] w-fit flex-wrap gap-1">
            {(['all', 'عرض سعر سيارة', 'محجوزة بانتظار التمويل', 'مباعة ومفوترة'] as const).map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                    active ? 'bg-[#141414] text-[#ffffff]' : 'bg-transparent text-[#141414] hover:bg-[#e0e0e0]'
                  }`}
                >
                  {st === 'all' ? 'كافة عمليات معرض السيارات' : st}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث بالسيارة، رقم الهيكل VIN، العميل..."
              className="w-full rounded-full bg-[#f0f0f0] pr-10 pl-4 py-2 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#e0e0e0] text-[#707070]">
                <th className="py-3 px-3 font-bold">المرجع</th>
                <th className="py-3 px-3 font-bold">المركبة والموديل</th>
                <th className="py-3 px-3 font-bold">رقم الهيكل (VIN) / اللوحة</th>
                <th className="py-3 px-3 font-bold">العميل</th>
                <th className="py-3 px-3 font-bold">طريقة البيع</th>
                <th className="py-3 px-3 font-bold">العدد</th>
                <th className="py-3 px-3 font-bold">الإجمالي (شامل الضريبة)</th>
                <th className="py-3 px-3 font-bold">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {filteredCars.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#707070]">
                    لا توجد عمليات مسجلة في معرض السيارات حالياً. اضغط على "تسجيل بيع / عرض سعر سيارة" للإضافة.
                  </td>
                </tr>
              ) : (
                filteredCars.map((car) => (
                  <tr key={car.id} className="border-b border-[#f0f0f0] hover:bg-[#f3f3f3]/50">
                    <td className="py-3.5 px-3 font-mono font-bold text-[#141414]">{car.reference_no}</td>
                    <td className="py-3.5 px-3 font-bold text-[#141414]">
                      <div className="flex items-center gap-1.5">
                        <Car className="w-3.5 h-3.5 text-[#707070]" />
                        <span>
                          {car.vehicle_make_model} ({car.model_year}) — {car.vehicle_color}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[#262626]">
                      <div>{car.vin_number}</div>
                      <div className="text-[10px] text-[#707070]">{car.plate_or_customs_no}</div>
                    </td>
                    <td className="py-3.5 px-3 font-bold text-[#141414]">
                      <div className="flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#707070]" />
                        <span>{car.client_name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-[#262626]">{car.sale_type}</td>
                    <td className="py-3.5 px-3 font-mono font-bold text-[#141414]">{car.quantity}</td>
                    <td className="py-3.5 px-3 font-mono font-bold text-[#141414]">
                      {car.total_with_vat.toLocaleString('en-US')} ⃁
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] font-bold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        {car.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showAddModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowAddModal(false)} className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141414] m-0">تسجيل بيع أو عرض سعر سيارة جديدة</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-3 py-1 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] cursor-pointer"
              >
                إغلاق
              </button>
            </div>

            <form onSubmit={handleCreateCarSale} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">اسم المشتري / الجهة</label>
                  <input
                    type="text"
                    required
                    value={form.client_name}
                    onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">رقم الجوال</label>
                  <input
                    type="text"
                    value={form.client_phone}
                    onChange={(e) => setForm({ ...form, client_phone: e.target.value })}
                    placeholder="05XXXXXXXX"
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-[#141414] mb-1">ماركة وطراز السيارة</label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: تويوتا كامري GLE"
                    value={form.vehicle_make_model}
                    onChange={(e) => setForm({ ...form, vehicle_make_model: e.target.value })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">سنة الموديل</label>
                  <input
                    type="number"
                    min={2018}
                    max={2028}
                    value={form.model_year}
                    onChange={(e) => setForm({ ...form, model_year: Number(e.target.value) })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] font-mono outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">رقم الهيكل (VIN)</label>
                  <input
                    type="text"
                    value={form.vin_number}
                    onChange={(e) => setForm({ ...form, vin_number: e.target.value })}
                    placeholder="JTNB11HK..."
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] font-mono outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">اللوحة / البطاقة الجمركية</label>
                  <input
                    type="text"
                    value={form.plate_or_customs_no}
                    onChange={(e) => setForm({ ...form, plate_or_customs_no: e.target.value })}
                    placeholder="بطاقة جمركية / لوحة"
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">اللون</label>
                  <input
                    type="text"
                    value={form.vehicle_color}
                    onChange={(e) => setForm({ ...form, vehicle_color: e.target.value })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">طريقة البيع</label>
                  <select
                    value={form.sale_type}
                    onChange={(e) => setForm({ ...form, sale_type: e.target.value as KasCarShowroomDeal['sale_type'] })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    <option value="نقدي (كاش)">نقدي (كاش)</option>
                    <option value="تمويل بنكي / تأجير تمويلي">تمويل بنكي / تأجير تمويلي</option>
                    <option value="مبيعات أساطيل شركات">مبيعات أساطيل شركات</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">حالة العملية</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as KasCarShowroomDeal['status'] })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    <option value="عرض سعر سيارة">عرض سعر سيارة</option>
                    <option value="محجوزة بانتظار التمويل">محجوزة بانتظار التمويل</option>
                    <option value="مباعة ومفوترة">مباعة ومفوترة</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">العدد</label>
                  <input
                    type="number"
                    min={1}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] font-mono outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">سعر السيارة قبل الضريبة (⃁)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.unit_price}
                    onChange={(e) => setForm({ ...form, unit_price: Number(e.target.value) })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] font-mono outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full text-xs font-bold bg-[#141414] text-[#ffffff] cursor-pointer"
                >
                  حفظ سجل السيارة والضريبة (15%)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export const KasImalDivisionPage: React.FC = () => {
  const { user } = useAuthContext();
  const { addNotification } = useAppStore();

  const [deals, setDeals] = useState<KasImalDeal[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | KasImalDeal['status']>('all');
  const [showAddModal, setShowAddModal] = useState(false);

  const [form, setForm] = useState({
    client_name: '',
    client_phone: '',
    contract_category: 'تشغيل أميال ولوجستيات' as KasImalDeal['contract_category'],
    route_or_region: 'الرياض — المنطقة الوسطى',
    wms_item_id: '',
    item_description: '',
    quantity: 1,
    unit_price: 2500,
    status: 'عرض سعر' as KasImalDeal['status'],
  });

  const wmsCatalogItems = useMemo(() => {
    try {
      return wmsEngineService.getState('KAS').items.filter((i) => i.status === 'نشط');
    } catch {
      return [];
    }
  }, [showAddModal]);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      realErpDataStore.getRecords<KasImalDeal>('kas_imal_deals', [], 'KAS'),
      realErpDataStore.getRecords<LegacyKasCommercialDeal>('kas_commercial_deals', [], 'KAS'),
    ]).then(([dedicated, legacy]) => {
      if (!mounted) return;
      if (Array.isArray(dedicated) && dedicated.length > 0) {
        setDeals(dedicated);
        return;
      }
      const migratedFromLegacy: KasImalDeal[] = (Array.isArray(legacy) ? legacy : [])
        .filter((d) => d.division === 'الأميال')
        .map((d) => ({
          id: d.id,
          company_id: 'KAS',
          reference_no: d.reference_no,
          client_name: d.client_name,
          client_phone: d.client_phone,
          contract_category: 'تشغيل أميال ولوجستيات',
          route_or_region: 'الرياض',
          item_description: d.item_description,
          quantity: d.quantity || 1,
          unit_price: d.unit_price || 0,
          vat_amount: d.vat_amount || 0,
          total_with_vat: d.total_with_vat || 0,
          sales_rep: d.sales_rep,
          status:
            d.status === 'مؤكد ومفوتر'
              ? 'مؤكد ومفوتر'
              : d.status === 'قيد التسليم'
              ? 'قيد التنفيذ والتسليم'
              : 'عرض سعر',
          wms_item_id: d.wms_item_id,
          wms_voucher_no: d.wms_voucher_no,
          created_at: d.created_at,
        }));
      setDeals(migratedFromLegacy);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const filteredDeals = useMemo(() => {
    return deals.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          d.reference_no.toLowerCase().includes(q) ||
          d.client_name.toLowerCase().includes(q) ||
          d.item_description.toLowerCase().includes(q) ||
          d.route_or_region.toLowerCase().includes(q) ||
          d.sales_rep.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [deals, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    const totalSales = filteredDeals.reduce((sum, d) => sum + (d.total_with_vat || 0), 0);
    const totalContracts = filteredDeals.length;
    const activeExecCount = filteredDeals.filter((d) => d.status === 'قيد التنفيذ والتسليم').length;
    const invoicedCount = filteredDeals.filter((d) => d.status === 'مؤكد ومفوتر').length;
    return { totalSales, totalContracts, activeExecCount, invoicedCount };
  }, [filteredDeals]);

  const handleCreateImalDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.client_name.trim() || !form.item_description.trim()) return;

    const qty = Math.max(1, Number(form.quantity) || 1);
    const price = Math.max(0, Number(form.unit_price) || 0);
    const subtotal = qty * price;
    const vat = Number((subtotal * 0.15).toFixed(2));
    const total = Number((subtotal + vat).toFixed(2));

    let wmsVoucherNo: string | undefined;
    if (form.wms_item_id && (form.status === 'مؤكد ومفوتر' || form.status === 'قيد التنفيذ والتسليم')) {
      const matchedItem = wmsCatalogItems.find((i) => i.id === form.wms_item_id);
      if (matchedItem) {
        const res = wmsEngineService.createAndPostVoucher(
          {
            voucherType: 'GIN',
            voucherDate: new Date().toISOString().slice(0, 10),
            warehouseId: matchedItem.defaultWarehouseId,
            beneficiaryEntity: `قطاع الأميال — ${form.client_name.trim()}`,
            costCenterCode: 'CC-KAS-IML',
            issuePurpose: 'تجارة وشحنات أمازون',
            notes: `صرف آلي لعقد قطاع الأميال — ${form.client_name.trim()}`,
            lines: [
              {
                itemId: matchedItem.id,
                enteredQty: qty,
                enteredUom: matchedItem.baseUom,
                unitCost: matchedItem.avgUnitCost,
              },
            ],
          },
          {
            email: user?.email || 'imal@kas.sa',
            name: user?.full_name || 'مبيعات قطاع الأميال',
          }
        );
        if (res.voucher) {
          wmsVoucherNo = res.voucher.voucherNo;
        } else if (res.error) {
          addNotification({
            type: 'warning',
            title: 'تنبيه صرف المستودع (WMS)',
            message: res.error,
          });
        }
      }
    }

    const record: KasImalDeal = {
      id: `KIML-${Date.now().toString().slice(-5)}`,
      company_id: 'KAS',
      reference_no: `IMAL-2026-${Math.floor(100 + Math.random() * 900)}`,
      client_name: form.client_name.trim(),
      client_phone: form.client_phone.trim() || '0500000000',
      contract_category: form.contract_category,
      route_or_region: form.route_or_region.trim() || 'الرياض',
      item_description: form.item_description.trim(),
      quantity: qty,
      unit_price: price,
      vat_amount: vat,
      total_with_vat: total,
      sales_rep: user?.full_name || 'مبيعات قطاع الأميال',
      status: form.status,
      wms_item_id: form.wms_item_id || undefined,
      wms_voucher_no: wmsVoucherNo,
      created_at: new Date().toISOString().slice(0, 10),
    };

    await realErpDataStore.addRecord('kas_imal_deals', record);
    setDeals((prev) => [record, ...prev]);
    setShowAddModal(false);
    setForm((f) => ({ ...f, wms_item_id: '', client_name: '', client_phone: '', item_description: '' }));
    addNotification({
      type: 'success',
      title: 'تم حفظ عقد قطاع الأميال',
      message: `تم تسجيل عملية قطاع الأميال برقم ${record.reference_no}${
        wmsVoucherNo ? ` وإصدار إذن صرف مخزني (${wmsVoucherNo})` : ''
      } وإجمالي ${record.total_with_vat.toLocaleString('en-US')} ⃁.`,
    });
  };

  return (
    <div className="space-y-6" dir="rtl">
      <div className="rounded-[24px] bg-[#141414] text-[#ffffff] p-6 sm:p-8 border border-[#262626]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-2">
              <span className="px-3 py-0.5 rounded-full text-[11px] font-bold bg-[#262626] text-[#ffffff] border border-[#262626]">
                قطاع مستقل — شركة كاس للتجارة (CC-KAS-IML)
              </span>
              <span className="text-xs text-[#adadad]">قطاع الأميال والعقود التجارية — معزول تماماً عن معرض السيارات والمنافسات</span>
            </div>
            <h1 className="text-2xl font-bold text-[#ffffff] m-0">
              منظومة قطاع الأميال والعقود اللوجستية والتجارية (كاس)
            </h1>
            <p className="text-xs sm:text-sm text-[#adadad] mt-1.5 mb-0">
              إدارة عقود تشغيل الأميال، الشحن والتوزيع التجاري، أوامر صرف المستودعات وفواتير الضريبة المضافة بمعزل تام عن معرض السيارات.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="px-5 py-2.5 rounded-full text-xs font-bold bg-[#ffffff] text-[#141414] hover:bg-[#f3f3f3] transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#141414]" />
              <span>تسجيل عقد / عملية أميال جديدة</span>
            </button>
            <ExportDropdown
              sectionKey="invoices"
              data={filteredDeals}
              customTitle="سجل عقود ومبيعات قطاع الأميال — شركة كاس للتجارة"
              variant="compact"
              buttonLabel="تصدير سجل الأميال"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
          <div className="flex items-center justify-between text-xs text-[#707070] mb-2">
            <span>إجمالي إيرادات قطاع الأميال</span>
            <TrendingUp className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-2xl font-bold text-[#141414] font-mono">
            {kpis.totalSales.toLocaleString('en-US')} ⃁
          </div>
        </div>

        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
          <div className="flex items-center justify-between text-xs text-[#707070] mb-2">
            <span>إجمالي عقود قطاع الأميال</span>
            <Truck className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-2xl font-bold text-[#141414] font-mono">{kpis.totalContracts}</div>
        </div>

        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
          <div className="flex items-center justify-between text-xs text-[#707070] mb-2">
            <span>عقود قيد التنفيذ والتسليم</span>
            <Package className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-2xl font-bold text-[#141414] font-mono">{kpis.activeExecCount}</div>
        </div>

        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5">
          <div className="flex items-center justify-between text-xs text-[#707070] mb-2">
            <span>عقود أميال مفوترة ومعتمدة</span>
            <Receipt className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-2xl font-bold text-[#141414] font-mono">{kpis.invoicedCount}</div>
        </div>
      </div>

      <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex bg-[#f3f3f3] p-1 rounded-full border border-[#e0e0e0] w-fit flex-wrap gap-1">
            {(['all', 'عرض سعر', 'قيد التنفيذ والتسليم', 'مؤكد ومفوتر'] as const).map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                    active ? 'bg-[#141414] text-[#ffffff]' : 'bg-transparent text-[#141414] hover:bg-[#e0e0e0]'
                  }`}
                >
                  {st === 'all' ? 'كافة عقود قطاع الأميال' : st}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث برقم العقد، العميل، المسار، المندوب..."
              className="w-full rounded-full bg-[#f0f0f0] pr-10 pl-4 py-2 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#e0e0e0] text-[#707070]">
                <th className="py-3 px-3 font-bold">رقم عقد الأميال</th>
                <th className="py-3 px-3 font-bold">تصنيف العقد</th>
                <th className="py-3 px-3 font-bold">المسار / المنطقة</th>
                <th className="py-3 px-3 font-bold">العميل</th>
                <th className="py-3 px-3 font-bold">بيان الخدمة / التوريد</th>
                <th className="py-3 px-3 font-bold">المندوب</th>
                <th className="py-3 px-3 font-bold">الإجمالي (شامل الضريبة)</th>
                <th className="py-3 px-3 font-bold">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {filteredDeals.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#707070]">
                    لا توجد عقود مسجلة في قطاع الأميال حالياً. اضغط على "تسجيل عقد / عملية أميال جديدة" للإضافة.
                  </td>
                </tr>
              ) : (
                filteredDeals.map((deal) => (
                  <tr key={deal.id} className="border-b border-[#f0f0f0] hover:bg-[#f3f3f3]/50">
                    <td className="py-3.5 px-3 font-mono font-bold text-[#141414]">{deal.reference_no}</td>
                    <td className="py-3.5 px-3">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] font-bold">
                        {deal.contract_category}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-[#262626]">{deal.route_or_region}</td>
                    <td className="py-3.5 px-3 font-bold text-[#141414]">
                      <div className="flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#707070]" />
                        <span>{deal.client_name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-[#262626] max-w-xs truncate" title={deal.item_description}>
                      <Package className="w-3.5 h-3.5 inline ml-1 text-[#707070]" />
                      {deal.item_description}
                      {deal.wms_voucher_no && (
                        <span className="mr-1.5 px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-mono text-[10px] font-bold text-[#141414]">
                          {deal.wms_voucher_no}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-[#707070]">{deal.sales_rep}</td>
                    <td className="py-3.5 px-3 font-mono font-bold text-[#141414]">
                      {deal.total_with_vat.toLocaleString('en-US')} ⃁
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] font-bold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        {deal.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showAddModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowAddModal(false)} className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141414] m-0">تسجيل عقد أو عملية قطاع الأميال</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-3 py-1 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] cursor-pointer"
              >
                إغلاق
              </button>
            </div>

            <form onSubmit={handleCreateImalDeal} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">تصنيف عقد الأميال</label>
                  <select
                    value={form.contract_category}
                    onChange={(e) =>
                      setForm({ ...form, contract_category: e.target.value as KasImalDeal['contract_category'] })
                    }
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    <option value="تشغيل أميال ولوجستيات">تشغيل أميال ولوجستيات</option>
                    <option value="عقود شحن وتوزيع تجاري">عقود شحن وتوزيع تجاري</option>
                    <option value="توريد بضائع ومستودعات">توريد بضائع ومستودعات</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">حالة العقد</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as KasImalDeal['status'] })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    <option value="عرض سعر">عرض سعر</option>
                    <option value="قيد التنفيذ والتسليم">قيد التنفيذ والتسليم</option>
                    <option value="مؤكد ومفوتر">مؤكد ومفوتر</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">اسم العميل / المنشأة</label>
                  <input
                    type="text"
                    required
                    value={form.client_name}
                    onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">رقم التواصل</label>
                  <input
                    type="text"
                    value={form.client_phone}
                    onChange={(e) => setForm({ ...form, client_phone: e.target.value })}
                    placeholder="05XXXXXXXX"
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1">المسار / النطاق الجغرافي للتشغيل</label>
                <input
                  type="text"
                  value={form.route_or_region}
                  onChange={(e) => setForm({ ...form, route_or_region: e.target.value })}
                  placeholder="مثال: الرياض — الدمام / خط التوزيع السريع"
                  className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1">
                  ربط بصنف من المستودع (WMS) — خصم آلي عند التنفيذ/الفوترة (اختياري)
                </label>
                <select
                  value={form.wms_item_id}
                  onChange={(e) => {
                    const id = e.target.value;
                    const chosen = wmsCatalogItems.find((i) => i.id === id);
                    setForm((prev) => ({
                      ...prev,
                      wms_item_id: id,
                      item_description: prev.item_description.trim()
                        ? prev.item_description
                        : chosen?.nameAr || prev.item_description,
                      unit_price:
                        chosen && chosen.avgUnitCost > 0 && prev.unit_price === 2500
                          ? Number((chosen.avgUnitCost * 1.25).toFixed(2))
                          : prev.unit_price,
                    }));
                  }}
                  className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  <option value="">— بند خدمة أميال / غير مربوط بالمستودع —</option>
                  {wmsCatalogItems.map((it) => {
                    const avail = wmsEngineService
                      .getState('KAS')
                      .quants.filter((q) => q.itemId === it.id)
                      .reduce((s, q) => s + Math.max(0, (q.onHandQty || 0) - (q.reservedQty || 0)), 0);
                    return (
                      <option key={it.id} value={it.id}>
                        {it.sku} — {it.nameAr} (المتاح: {avail} {it.baseUom})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1">بيان العقد / الخدمة</label>
                <input
                  type="text"
                  required
                  value={form.item_description}
                  onChange={(e) => setForm({ ...form, item_description: e.target.value })}
                  className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">الكمية / عدد الشحنات</label>
                  <input
                    type="number"
                    min={1}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] font-mono outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#141414] mb-1">سعر الوحدة قبل الضريبة (⃁)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.unit_price}
                    onChange={(e) => setForm({ ...form, unit_price: Number(e.target.value) })}
                    className="w-full rounded-[16px] bg-[#f0f0f0] px-3.5 py-2.5 text-xs text-[#141414] font-mono outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full text-xs font-bold bg-[#141414] text-[#ffffff] cursor-pointer"
                >
                  حفظ عقد الأميال والضريبة (15%)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Legacy route resolver (`kas-commercial`): strictly routes `.showroom` users ONLY to Car Showroom
 * and `.imal` users ONLY to Al-Imal without ever mixing the two divisions on one screen.
 */
export const KasCommercialDivisionsPage: React.FC = () => {
  const { user } = useAuthContext();
  const email = (user?.email || '').toLowerCase();
  if (email.includes('.showroom@')) {
    return <KasCarShowroomPage />;
  }
  return <KasImalDivisionPage />;
};

export default KasCommercialDivisionsPage;

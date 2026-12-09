import React, { useState } from 'react';
import { X, Building2, BedDouble, UserCheck, Wrench, FileText, ArrowRightLeft } from 'lucide-react';
import type {
  HousingAccountingMode,
  HousingAllowanceMode,
  HousingAssignment,
  HousingEmployeeInput,
  HousingGenderScope,
  HousingLogRecordType,
  HousingMaintenancePriority,
  HousingOwnershipType,
  HousingPaymentCycle,
  HousingProperty,
  HousingRoom,
  HousingRoomType,
} from '../../services/employeeHousingEngine';
import { formatSaudiRiyal } from '../../utils/saudiRiyal';

const MODAL_CARD_CLS =
  'w-full max-w-2xl rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-6 sm:p-7 max-h-[90vh] overflow-y-auto';
const INPUT_CLS =
  'w-full h-11 px-3.5 rounded-[16px] bg-[#f0f0f0] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] focus:outline-none text-sm text-[#141414] transition-colors';
const LABEL_CLS = 'block text-xs font-semibold text-[#141414] mb-1.5';
const PRIMARY_PILL_CLS =
  'h-11 px-6 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50';
const OUTLINE_PILL_CLS =
  'h-11 px-5 rounded-full border border-[#e0e0e0] bg-[#ffffff] hover:bg-[#f3f3f3] text-[#141414] text-xs font-semibold transition-colors cursor-pointer';

export const HousingPropertyModal: React.FC<{
  companyId: string;
  initial?: HousingProperty | null;
  onClose: () => void;
  onSave: (payload: Partial<HousingProperty>) => Promise<void>;
}> = ({ companyId, initial, onClose, onSave }) => {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    property_code: initial?.property_code || `HSE-${Date.now().toString().slice(-4)}`,
    name_ar: initial?.name_ar || '',
    city: initial?.city || 'الرياض',
    district: initial?.district || '',
    branch_name: initial?.branch_name || 'المقر الرئيسي - الرياض',
    ownership_type: (initial?.ownership_type || 'LEASED') as HousingOwnershipType,
    ejar_contract_no: initial?.ejar_contract_no || '',
    landlord_name: initial?.landlord_name || '',
    landlord_phone: initial?.landlord_phone || '',
    lease_start_date: initial?.lease_start_date?.slice(0, 10) || new Date().toISOString().slice(0, 10),
    lease_end_date: initial?.lease_end_date?.slice(0, 10) || '',
    annual_rent: String(initial?.annual_rent ?? 0),
    payment_cycle: (initial?.payment_cycle || 'MONTHLY') as HousingPaymentCycle,
    cost_center_code: initial?.cost_center_code || 'CC-HR-HOUSING',
    electricity_meter: initial?.electricity_meter || '',
    water_meter: initial?.water_meter || '',
    is_same_building_as_office: Boolean(initial?.is_same_building_as_office),
    accounting_mode: (initial?.accounting_mode || 'PREPAID_RENT') as HousingAccountingMode,
    notes: initial?.notes || '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name_ar.trim()) return;
    setSaving(true);
    try {
      await onSave({
        ...initial,
        company_id: initial?.company_id || companyId,
        property_code: form.property_code.trim(),
        name_ar: form.name_ar.trim(),
        city: form.city.trim(),
        district: form.district.trim(),
        branch_name: form.branch_name.trim(),
        ownership_type: form.ownership_type,
        ejar_contract_no: form.ejar_contract_no.trim(),
        landlord_name: form.landlord_name.trim(),
        landlord_phone: form.landlord_phone.trim(),
        lease_start_date: form.lease_start_date || undefined,
        lease_end_date: form.lease_end_date || undefined,
        annual_rent: Number(form.annual_rent || 0),
        payment_cycle: form.payment_cycle,
        cost_center_code: form.cost_center_code.trim(),
        electricity_meter: form.electricity_meter.trim(),
        water_meter: form.water_meter.trim(),
        is_same_building_as_office:
          form.is_same_building_as_office || form.ownership_type === 'SAME_BUILDING',
        accounting_mode:
          form.ownership_type === 'OWNED' ? 'OWNED_ASSET' : form.accounting_mode,
        status: initial?.status || 'نشط',
        notes: form.notes.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" dir="rtl">
      <form onSubmit={handleSubmit} className={MODAL_CARD_CLS}>
        <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[30%] bg-[#141414] text-[#ffffff] flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#141414] m-0">
                {initial ? 'تعديل بيانات المبنى وعقد الإيجار' : 'إضافة مبنى / عقد سكن موظفين جديد'}
              </h3>
              <p className="text-xs text-[#707070] m-0">توثيق منصة إيجار والربط المحاسبي وحضور نفس المبنى</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-full bg-[#f3f3f3] flex items-center justify-center cursor-pointer">
            <X className="w-4 h-4 text-[#141414]" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>اسم المبنى / المجمع السكني *</label>
            <input required className={INPUT_CLS} value={form.name_ar} onChange={(e) => setForm({ ...form, name_ar: e.target.value })} placeholder="مثال: عمارة العليا السكنية للموظفين" />
          </div>
          <div>
            <label className={LABEL_CLS}>كود العقار</label>
            <input className={INPUT_CLS} value={form.property_code} onChange={(e) => setForm({ ...form, property_code: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>المدينة</label>
            <input className={INPUT_CLS} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>الفرع الإداري المرتبط</label>
            <input className={INPUT_CLS} value={form.branch_name} onChange={(e) => setForm({ ...form, branch_name: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>نمط الحيازة والموقع</label>
            <select
              className={INPUT_CLS}
              value={form.ownership_type}
              onChange={(e) =>
                setForm({
                  ...form,
                  ownership_type: e.target.value as HousingOwnershipType,
                  is_same_building_as_office: e.target.value === 'SAME_BUILDING' ? true : form.is_same_building_as_office,
                })
              }
            >
              <option value="LEASED">مستأجر (عقد إيجار مستقل)</option>
              <option value="SAME_BUILDING">سكن في نفس مبنى الإدارة (Same-Building)</option>
              <option value="OWNED">مملوك للشركة</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>المعالجة المحاسبية (النظام المالي والمحاسبي الموحد)</label>
            <select
              className={INPUT_CLS}
              value={form.accounting_mode}
              onChange={(e) => setForm({ ...form, accounting_mode: e.target.value as HousingAccountingMode })}
            >
              <option value="PREPAID_RENT">إيجار مدفوع مقدماً (110701)</option>
              <option value="IFRS16_LEASE">عقد طويل الأجل (IFRS 16 — 120701/220201)</option>
              <option value="OWNED_ASSET">أصل مملوك (بدون إيجار)</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>رقم عقد منصة إيجار (Ejar)</label>
            <input className={INPUT_CLS} value={form.ejar_contract_no} onChange={(e) => setForm({ ...form, ejar_contract_no: e.target.value })} placeholder="EJAR-..." />
          </div>
          <div>
            <label className={LABEL_CLS}>الإيجار السنوي (⃁)</label>
            <input type="number" min="0" step="0.01" className={INPUT_CLS} value={form.annual_rent} onChange={(e) => setForm({ ...form, annual_rent: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>بداية العقد</label>
            <input type="date" className={INPUT_CLS} value={form.lease_start_date} onChange={(e) => setForm({ ...form, lease_start_date: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>انتهاء العقد</label>
            <input type="date" className={INPUT_CLS} value={form.lease_end_date} onChange={(e) => setForm({ ...form, lease_end_date: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>اسم المؤجر / المالك</label>
            <input className={INPUT_CLS} value={form.landlord_name} onChange={(e) => setForm({ ...form, landlord_name: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>رقم جوال المؤجر</label>
            <input className={INPUT_CLS} value={form.landlord_phone} onChange={(e) => setForm({ ...form, landlord_phone: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>عداد الكهرباء</label>
            <input className={INPUT_CLS} value={form.electricity_meter} onChange={(e) => setForm({ ...form, electricity_meter: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>عداد المياه</label>
            <input className={INPUT_CLS} value={form.water_meter} onChange={(e) => setForm({ ...form, water_meter: e.target.value })} />
          </div>
          <div className="sm:col-span-2 flex items-center gap-2.5 p-3 rounded-[16px] bg-[#f3f3f3]">
            <input
              id="same-bldg-check"
              type="checkbox"
              checked={form.is_same_building_as_office}
              onChange={(e) => setForm({ ...form, is_same_building_as_office: e.target.checked })}
              className="w-4 h-4 accent-[#141414]"
            />
            <label htmlFor="same-bldg-check" className="text-xs font-semibold text-[#141414] cursor-pointer">
              تفعيل حارس الحضور الذكي: السكن يقع في نفس مبنى المقر الإداري (Same-Building Office Guard)
            </label>
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL_CLS}>ملاحظات</label>
            <input className={INPUT_CLS} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 mt-6 pt-4 border-t border-[#f0f0f0]">
          <button type="button" onClick={onClose} className={OUTLINE_PILL_CLS}>إلغاء</button>
          <button type="submit" disabled={saving} className={PRIMARY_PILL_CLS}>
            {saving ? 'جاري الحفظ...' : 'حفظ بيانات المبنى'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const HousingRoomModal: React.FC<{
  companyId: string;
  properties: HousingProperty[];
  onClose: () => void;
  onSave: (payload: Partial<HousingRoom>) => Promise<void>;
}> = ({ companyId, properties, onClose, onSave }) => {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    property_id: properties[0]?.id || '',
    unit_code: `U-${Date.now().toString().slice(-3)}`,
    floor_label: 'الدور الأول',
    room_number: '',
    room_type: 'مزدوجة' as HousingRoomType,
    gender_scope: 'موظفين' as HousingGenderScope,
    bed_capacity: '2',
    monthly_cost_per_bed: '1000',
    notes: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.property_id || !form.room_number.trim()) return;
    setSaving(true);
    try {
      await onSave({
        company_id: companyId,
        property_id: form.property_id,
        unit_code: form.unit_code.trim(),
        floor_label: form.floor_label.trim(),
        room_number: form.room_number.trim(),
        room_type: form.room_type,
        gender_scope: form.gender_scope,
        bed_capacity: Math.max(1, Number(form.bed_capacity || 1)),
        occupied_beds: 0,
        monthly_cost_per_bed: Math.max(0, Number(form.monthly_cost_per_bed || 0)),
        amenities: ['تكييف', 'إنترنت', 'سرير وخزانة'],
        status: 'متاحة',
        notes: form.notes.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" dir="rtl">
      <form onSubmit={handleSubmit} className={MODAL_CARD_CLS}>
        <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[30%] bg-[#141414] text-[#ffffff] flex items-center justify-center">
              <BedDouble className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#141414] m-0">إضافة وحدة / غرفة سكنية</h3>
              <p className="text-xs text-[#707070] m-0">تحديد الطاقة السريرية والتكلفة الشهرية التقديرية</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-full bg-[#f3f3f3] flex items-center justify-center cursor-pointer">
            <X className="w-4 h-4 text-[#141414]" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className={LABEL_CLS}>المبنى التابع له *</label>
            <select required className={INPUT_CLS} value={form.property_id} onChange={(e) => setForm({ ...form, property_id: e.target.value })}>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>{p.name_ar} ({p.city})</option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>رقم الغرفة / الشقة *</label>
            <input required className={INPUT_CLS} value={form.room_number} onChange={(e) => setForm({ ...form, room_number: e.target.value })} placeholder="مثال: 104" />
          </div>
          <div>
            <label className={LABEL_CLS}>الطابق / الجناح</label>
            <input className={INPUT_CLS} value={form.floor_label} onChange={(e) => setForm({ ...form, floor_label: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>نوع الغرفة</label>
            <select className={INPUT_CLS} value={form.room_type} onChange={(e) => setForm({ ...form, room_type: e.target.value as HousingRoomType })}>
              <option value="مفردة">مفردة</option>
              <option value="مزدوجة">مزدوجة</option>
              <option value="ثلاثية">ثلاثية</option>
              <option value="رباعية">رباعية</option>
              <option value="جناح إشرافي">جناح إشرافي</option>
              <option value="استوديو عائلي">استوديو عائلي</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>التخصيص</label>
            <select className={INPUT_CLS} value={form.gender_scope} onChange={(e) => setForm({ ...form, gender_scope: e.target.value as HousingGenderScope })}>
              <option value="موظفين">سكن موظفين</option>
              <option value="موظفات">سكن موظفات</option>
              <option value="عائلات">سكن عائلات</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>السعة السريرية (عدد الأسِرّة)</label>
            <input type="number" min="1" max="20" className={INPUT_CLS} value={form.bed_capacity} onChange={(e) => setForm({ ...form, bed_capacity: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>التكلفة الشهرية للسرير (⃁)</label>
            <input type="number" min="0" step="50" className={INPUT_CLS} value={form.monthly_cost_per_bed} onChange={(e) => setForm({ ...form, monthly_cost_per_bed: e.target.value })} />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 mt-6 pt-4 border-t border-[#f0f0f0]">
          <button type="button" onClick={onClose} className={OUTLINE_PILL_CLS}>إلغاء</button>
          <button type="submit" disabled={saving || properties.length === 0} className={PRIMARY_PILL_CLS}>
            {saving ? 'جاري الإضافة...' : 'حفظ الغرفة'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const StaffCheckInModal: React.FC<{
  employees: HousingEmployeeInput[];
  properties: HousingProperty[];
  rooms: HousingRoom[];
  onClose: () => void;
  onAssign: (params: {
    property: HousingProperty;
    room: HousingRoom;
    employee: HousingEmployeeInput;
    allowanceMode: HousingAllowanceMode;
    monthlyDeductionSar: number;
    checkInDate: string;
    keyCardNo: string;
    notes: string;
  }) => Promise<{ ok: boolean; errorAr?: string }>;
}> = ({ employees, properties, rooms, onClose, onAssign }) => {
  const availableRooms = rooms.filter(
    (r) => r.status !== 'تحت الصيانة' && r.status !== 'مغلقة' && r.occupied_beds < r.bed_capacity
  );
  const [selectedEmpId, setSelectedEmpId] = useState(employees[0]?.id || '');
  const [selectedRoomId, setSelectedRoomId] = useState(availableRooms[0]?.id || '');
  const [allowanceMode, setAllowanceMode] = useState<HousingAllowanceMode>('REPLACE_ALLOWANCE');
  const [deduction, setDeduction] = useState('500');
  const [checkInDate, setCheckInDate] = useState(new Date().toISOString().slice(0, 10));
  const [keyCardNo, setKeyCardNo] = useState('');
  const [notes, setNotes] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedEmp = employees.find((e) => e.id === selectedEmpId);
  const selectedRoom = availableRooms.find((r) => r.id === selectedRoomId);
  const selectedProp = properties.find((p) => p.id === selectedRoom?.property_id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmp || !selectedRoom || !selectedProp) return;
    setErrorAr(null);
    setSaving(true);
    try {
      const res = await onAssign({
        property: selectedProp,
        room: selectedRoom,
        employee: selectedEmp,
        allowanceMode,
        monthlyDeductionSar: Number(deduction || 0),
        checkInDate,
        keyCardNo: keyCardNo.trim(),
        notes: notes.trim(),
      });
      if (!res.ok) {
        setErrorAr(res.errorAr || 'تعذر تسكين الموظف');
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" dir="rtl">
      <form onSubmit={handleSubmit} className={MODAL_CARD_CLS}>
        <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[30%] bg-[#141414] text-[#ffffff] flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#141414] m-0">تسكين موظف في سكن الشركة</h3>
              <p className="text-xs text-[#707070] m-0">ربط تلقائي ببدل السكن والرواتب وسجل العهد</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-full bg-[#f3f3f3] flex items-center justify-center cursor-pointer">
            <X className="w-4 h-4 text-[#141414]" />
          </button>
        </div>

        {errorAr && (
          <div className="mb-4 p-3 rounded-[16px] bg-[#f3f3f3] border border-[#141414] text-xs font-bold text-[#141414]">
            {errorAr}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className={LABEL_CLS}>الموظف المراد تسكينه *</label>
            <select required className={INPUT_CLS} value={selectedEmpId} onChange={(e) => setSelectedEmpId(e.target.value)}>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} {emp.employee_code ? `(${emp.employee_code})` : ''} — بدل سكن حالي: {formatSaudiRiyal(emp.housing_allowance || 0)}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL_CLS}>الغرفة المتاحة *</label>
            <select required className={INPUT_CLS} value={selectedRoomId} onChange={(e) => setSelectedRoomId(e.target.value)}>
              {availableRooms.map((r) => {
                const prop = properties.find((p) => p.id === r.property_id);
                return (
                  <option key={r.id} value={r.id}>
                    {prop?.name_ar || 'مبنى'} — غرفة {r.room_number} ({r.room_type}) — شاغر {r.bed_capacity - r.occupied_beds} من {r.bed_capacity}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>سياسة بدل السكن والراتب</label>
            <select className={INPUT_CLS} value={allowanceMode} onChange={(e) => setAllowanceMode(e.target.value as HousingAllowanceMode)}>
              <option value="REPLACE_ALLOWANCE">سكن عيني بديلاً عن بدل السكن (إيقاف البدل)</option>
              <option value="MONTHLY_DEDUCTION">استقطاع شهري من الراتب (سقف 50% م92)</option>
              <option value="COMPANY_BENEFIT">ميزة عينية مجانية مع بقاء البدل</option>
            </select>
          </div>
          {allowanceMode === 'MONTHLY_DEDUCTION' ? (
            <div>
              <label className={LABEL_CLS}>قيمة الاستقطاع الشهري (⃁)</label>
              <input type="number" min="0" step="50" className={INPUT_CLS} value={deduction} onChange={(e) => setDeduction(e.target.value)} />
            </div>
          ) : (
            <div>
              <label className={LABEL_CLS}>تاريخ استلام السكن</label>
              <input type="date" className={INPUT_CLS} value={checkInDate} onChange={(e) => setCheckInDate(e.target.value)} />
            </div>
          )}
          <div>
            <label className={LABEL_CLS}>رقم المفتاح / بطاقة الدخول</label>
            <input className={INPUT_CLS} value={keyCardNo} onChange={(e) => setKeyCardNo(e.target.value)} placeholder="اختياري — يتولد آلياً" />
          </div>
          <div>
            <label className={LABEL_CLS}>ملاحظات التسليم</label>
            <input className={INPUT_CLS} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 mt-6 pt-4 border-t border-[#f0f0f0]">
          <button type="button" onClick={onClose} className={OUTLINE_PILL_CLS}>إلغاء</button>
          <button type="submit" disabled={saving || !selectedEmp || !selectedRoom} className={PRIMARY_PILL_CLS}>
            {saving ? 'جاري التسكين...' : 'اعتماد التسكين وإصدار العهدة'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const TransferRoomModal: React.FC<{
  assignment: HousingAssignment;
  properties: HousingProperty[];
  rooms: HousingRoom[];
  onClose: () => void;
  onTransfer: (targetProperty: HousingProperty, targetRoom: HousingRoom) => Promise<{ ok: boolean; errorAr?: string }>;
}> = ({ assignment, properties, rooms, onClose, onTransfer }) => {
  const candidates = rooms.filter(
    (r) =>
      r.id !== assignment.room_id &&
      r.status !== 'تحت الصيانة' &&
      r.status !== 'مغلقة' &&
      r.occupied_beds < r.bed_capacity
  );
  const [targetRoomId, setTargetRoomId] = useState(candidates[0]?.id || '');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const room = candidates.find((r) => r.id === targetRoomId);
    const prop = properties.find((p) => p.id === room?.property_id);
    if (!room || !prop) return;
    setSaving(true);
    setErr(null);
    try {
      const res = await onTransfer(prop, room);
      if (!res.ok) {
        setErr(res.errorAr || 'تعذر النقل');
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" dir="rtl">
      <form onSubmit={handleSubmit} className={MODAL_CARD_CLS}>
        <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[30%] bg-[#141414] text-[#ffffff] flex items-center justify-center">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#141414] m-0">نقل موظف إلى غرفة أخرى</h3>
              <p className="text-xs text-[#707070] m-0">{assignment.employee_name}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-full bg-[#f3f3f3] flex items-center justify-center cursor-pointer">
            <X className="w-4 h-4 text-[#141414]" />
          </button>
        </div>

        {err && <div className="mb-3 p-3 rounded-[16px] bg-[#f3f3f3] border border-[#141414] text-xs font-bold">{err}</div>}

        <label className={LABEL_CLS}>اختر الغرفة الجديدة المتاحة</label>
        <select required className={INPUT_CLS} value={targetRoomId} onChange={(e) => setTargetRoomId(e.target.value)}>
          {candidates.map((r) => {
            const prop = properties.find((p) => p.id === r.property_id);
            return (
              <option key={r.id} value={r.id}>
                {prop?.name_ar || 'مبنى'} — غرفة {r.room_number} (متاح {r.bed_capacity - r.occupied_beds} سرير)
              </option>
            );
          })}
        </select>

        <div className="flex items-center justify-end gap-2 mt-6 pt-4 border-t border-[#f0f0f0]">
          <button type="button" onClick={onClose} className={OUTLINE_PILL_CLS}>إلغاء</button>
          <button type="submit" disabled={saving || candidates.length === 0} className={PRIMARY_PILL_CLS}>
            {saving ? 'جاري النقل...' : 'تأكيد النقل'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const MaintenanceTicketModal: React.FC<{
  companyId: string;
  properties: HousingProperty[];
  rooms: HousingRoom[];
  reporterName: string;
  onClose: () => void;
  onSave: (payload: Record<string, any>) => Promise<void>;
}> = ({ companyId, properties, rooms, reporterName, onClose, onSave }) => {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    property_id: properties[0]?.id || '',
    room_id: '',
    category: 'تكييف وتبريد',
    priority: 'متوسطة' as HousingMaintenancePriority,
    title_ar: '',
    description_ar: '',
    assigned_vendor: '',
    estimated_cost_sar: '0',
  });

  const scopedRooms = rooms.filter((r) => r.property_id === form.property_id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.property_id || !form.title_ar.trim()) return;
    setSaving(true);
    try {
      await onSave({
        id: `HSE-MNT-${Date.now()}`,
        company_id: companyId,
        property_id: form.property_id,
        room_id: form.room_id || undefined,
        ticket_no: `MNT-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`,
        reported_by_name: reporterName,
        category: form.category,
        priority: form.priority,
        title_ar: form.title_ar.trim(),
        description_ar: form.description_ar.trim(),
        assigned_vendor: form.assigned_vendor.trim(),
        estimated_cost_sar: Number(form.estimated_cost_sar || 0),
        actual_cost_sar: 0,
        status: 'جديد',
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" dir="rtl">
      <form onSubmit={handleSubmit} className={MODAL_CARD_CLS}>
        <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[30%] bg-[#141414] text-[#ffffff] flex items-center justify-center">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#141414] m-0">فتح بلاغ صيانة أو نظافة سكنية</h3>
              <p className="text-xs text-[#707070] m-0">متابعة فورية للأعطال وتكاليف الصيانة</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-full bg-[#f3f3f3] flex items-center justify-center cursor-pointer">
            <X className="w-4 h-4 text-[#141414]" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>المبنى *</label>
            <select required className={INPUT_CLS} value={form.property_id} onChange={(e) => setForm({ ...form, property_id: e.target.value, room_id: '' })}>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>{p.name_ar}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>الغرفة (اختياري)</label>
            <select className={INPUT_CLS} value={form.room_id} onChange={(e) => setForm({ ...form, room_id: e.target.value })}>
              <option value="">مرفق عام في المبنى</option>
              {scopedRooms.map((r) => (
                <option key={r.id} value={r.id}>غرفة {r.room_number}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>التصنيف</label>
            <select className={INPUT_CLS} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              <option value="تكييف وتبريد">تكييف وتبريد</option>
              <option value="سباكة ومياه">سباكة ومياه</option>
              <option value="كهرباء وإضاءة">كهرباء وإضاءة</option>
              <option value="نظافة ومكافحة">نظافة ومكافحة</option>
              <option value="أثاث وأجهزة">أثاث وأجهزة</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>الأولوية</label>
            <select className={INPUT_CLS} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as HousingMaintenancePriority })}>
              <option value="عاجلة">عاجلة</option>
              <option value="مرتفعة">مرتفعة</option>
              <option value="متوسطة">متوسطة</option>
              <option value="منخفضة">منخفضة</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL_CLS}>عنوان البلاغ *</label>
            <input required className={INPUT_CLS} value={form.title_ar} onChange={(e) => setForm({ ...form, title_ar: e.target.value })} placeholder="مثال: تعطل مكيف سبليت غرفة 201" />
          </div>
          <div>
            <label className={LABEL_CLS}>المقاول / الفني المكلف</label>
            <input className={INPUT_CLS} value={form.assigned_vendor} onChange={(e) => setForm({ ...form, assigned_vendor: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>التكلفة التقديرية (⃁)</label>
            <input type="number" min="0" step="10" className={INPUT_CLS} value={form.estimated_cost_sar} onChange={(e) => setForm({ ...form, estimated_cost_sar: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL_CLS}>تفاصيل العطل</label>
            <input className={INPUT_CLS} value={form.description_ar} onChange={(e) => setForm({ ...form, description_ar: e.target.value })} />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 mt-6 pt-4 border-t border-[#f0f0f0]">
          <button type="button" onClick={onClose} className={OUTLINE_PILL_CLS}>إلغاء</button>
          <button type="submit" disabled={saving || properties.length === 0} className={PRIMARY_PILL_CLS}>
            {saving ? 'جاري التسجيل...' : 'إنشاء تذكرة الصيانة'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const HousingLogModal: React.FC<{
  companyId: string;
  properties: HousingProperty[];
  defaultInspector: string;
  onClose: () => void;
  onSave: (payload: Record<string, any>) => Promise<void>;
}> = ({ companyId, properties, defaultInspector, onClose, onSave }) => {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    property_id: properties[0]?.id || '',
    record_type: 'UTILITY_BILL' as HousingLogRecordType,
    reference_no: `LOG-${Date.now().toString().slice(-4)}`,
    billing_month: new Date().toISOString().slice(0, 7),
    amount_sar: '0',
    inspector_or_host: defaultInspector,
    result_status: 'مسددة',
    due_date: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.property_id) return;
    setSaving(true);
    try {
      await onSave({
        id: `HSE-LOG-${Date.now()}`,
        company_id: companyId,
        property_id: form.property_id,
        record_type: form.record_type,
        reference_no: form.reference_no.trim(),
        billing_month: form.billing_month,
        amount_sar: Number(form.amount_sar || 0),
        inspector_or_host: form.inspector_or_host.trim(),
        result_status: form.result_status,
        due_date: form.due_date || undefined,
        notes: form.notes.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" dir="rtl">
      <form onSubmit={handleSubmit} className={MODAL_CARD_CLS}>
        <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[30%] bg-[#141414] text-[#ffffff] flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#141414] m-0">تسجيل فاتورة خدمات / فحص سلامة / تصريح زائر</h3>
              <p className="text-xs text-[#707070] m-0">توثيق الفواتير الشهرية وجولات السلامة والانضباط السكني</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-full bg-[#f3f3f3] flex items-center justify-center cursor-pointer">
            <X className="w-4 h-4 text-[#141414]" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>المبنى *</label>
            <select required className={INPUT_CLS} value={form.property_id} onChange={(e) => setForm({ ...form, property_id: e.target.value })}>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>{p.name_ar}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>نوع السجل</label>
            <select
              className={INPUT_CLS}
              value={form.record_type}
              onChange={(e) => {
                const rt = e.target.value as HousingLogRecordType;
                setForm({
                  ...form,
                  record_type: rt,
                  result_status: rt === 'UTILITY_BILL' ? 'مسددة' : rt === 'SAFETY_INSPECTION' ? 'مطابق' : 'معتمد',
                });
              }}
            >
              <option value="UTILITY_BILL">فاتورة كهرباء / مياه / إنترنت</option>
              <option value="SAFETY_INSPECTION">جولة فحص سلامة ونظافة</option>
              <option value="VISITOR_PERMIT">تصريح زيارة / مبيت مؤقت</option>
              <option value="VIOLATION">مخالفة / تعهد سكني</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>الرقم المرجعي</label>
            <input className={INPUT_CLS} value={form.reference_no} onChange={(e) => setForm({ ...form, reference_no: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>الشهر / الفترة</label>
            <input type="month" className={INPUT_CLS} value={form.billing_month} onChange={(e) => setForm({ ...form, billing_month: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>المبلغ / الغرامة (⃁)</label>
            <input type="number" min="0" step="0.01" className={INPUT_CLS} value={form.amount_sar} onChange={(e) => setForm({ ...form, amount_sar: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>المفتش / المضيف / المزود</label>
            <input className={INPUT_CLS} value={form.inspector_or_host} onChange={(e) => setForm({ ...form, inspector_or_host: e.target.value })} />
          </div>
          <div>
            <label className={LABEL_CLS}>الحالة / النتيجة</label>
            <select className={INPUT_CLS} value={form.result_status} onChange={(e) => setForm({ ...form, result_status: e.target.value })}>
              <option value="مسددة">مسددة</option>
              <option value="بانتظار السداد">بانتظار السداد</option>
              <option value="مطابق">مطابق لاشتراطات السلامة</option>
              <option value="يتطلب معالجة">يتطلب معالجة</option>
              <option value="معتمد">معتمد</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>التاريخ</label>
            <input type="date" className={INPUT_CLS} value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL_CLS}>ملاحظات وتفاصيل</label>
            <input className={INPUT_CLS} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 mt-6 pt-4 border-t border-[#f0f0f0]">
          <button type="button" onClick={onClose} className={OUTLINE_PILL_CLS}>إلغاء</button>
          <button type="submit" disabled={saving || properties.length === 0} className={PRIMARY_PILL_CLS}>
            {saving ? 'جاري الحفظ...' : 'حفظ السجل'}
          </button>
        </div>
      </form>
    </div>
  );
};

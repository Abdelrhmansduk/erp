import React, { useState, useEffect, useMemo } from 'react';
import { Badge } from '../components/ui/Badge';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { useCompany } from '../contexts/CompanyContext';
import { useAppStore } from '../stores/appStore';
import { realErpDataStore } from '../services/realErpDataStore';
import { authService } from '../services/authService';
import { cryptoRandomInt } from '../utils/securitySanitizers';
import { useShelterRecords, useTableMutation } from '../hooks/queries/useErpQueries';
import {
  ShelterNavigationSidebar,
  ShelterDepartmentId,
  ShelterSidebarStats,
  SHELTER_BRANCHES
} from '../components/shelter/ShelterNavigationSidebar';
import { EwaaOperationsCenterPanel } from '../components/shelter/EwaaOperationsCenterPanel';
import {
  Hotel,
  Plus,
  Search,
  Bed,
  Utensils,
  Stethoscope,
  HeartHandshake,
  PlaneTakeoff,
  MapPin,
  FileCheck2,
  Building2,
  PhoneCall,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Clock,
  User,
  Users,
  Calendar,
  X,
  Printer,
  ChevronLeft,
  Flame,
  Thermometer,
  Activity,
  HeartPulse,
  LogOut,
  Sparkles,
  RefreshCw,
  FolderTree,
  FileSpreadsheet
} from 'lucide-react';
import { ShelterRecordItem, ShelterRoom, ShelterCateringMeal, ShelterPlace } from './ShelterPage';

export interface ShelterMedicalCheck {
  id: string;
  inmate_name: string;
  passport: string;
  date: string;
  check_type: 'فحص وصول أولي' | 'متابعة دورية' | 'عزل صحي' | 'كشف طارئ';
  temperature: string;
  blood_pressure: string;
  result: 'سليم ولائق صحياً' | 'يحتاج راحة وأدوية' | 'عزل صحي مؤقت' | 'محال لمستشفى';
  isolation_wing?: string;
  notes: string;
  nurse_doctor: string;
}

const DEFAULT_MEDICAL_CHECKS: ShelterMedicalCheck[] = [];

const DEFAULT_ROOMS: ShelterRoom[] = [];

const DEFAULT_CATERING_MEALS: ShelterCateringMeal[] = [];

const DEFAULT_PLACES: ShelterPlace[] = [];

export const ShelterSuitePortalPage: React.FC = () => {
  const { activeCompanyId, activeCompany } = useCompany();
  const { activeTab: storeActiveTab, setActiveTab: setGlobalActiveTab, addNotification } = useAppStore();
  const { data: rawShelter = [], isLoading } = useShelterRecords();
  const { createItem, updateItem, deleteItem } = useTableMutation('shelter_records');

  const mapStoreTabToDepartment = (tabKey: string): ShelterDepartmentId => {
    switch (tabKey) {
      case 'create-shelter':
      case 'shelter':
      case 'inside-shelter':
        return 'checkin';
      case 'room-management':
        return 'rooms';
      case 'food-catering':
        return 'catering';
      case 'available-transfer':
      case 'outside-shelter':
        return 'welfare';
      case 'deportation-stage':
        return 'deportation';
      case 'shelter-places':
        return 'branches';
      default:
        return 'dashboard';
    }
  };

  const [activeDepartment, setActiveDepartment] = useState<ShelterDepartmentId>(() =>
    mapStoreTabToDepartment(storeActiveTab)
  );
  const [selectedBranch, setSelectedBranch] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const currentUserName = authService.getCurrentUser()?.full_name || '';

  // Persistent Rooms, Catering, Medical checks & Places
  const [rooms, setRooms] = useState<ShelterRoom[]>([]);
  const [cateringMeals, setCateringMeals] = useState<ShelterCateringMeal[]>([]);
  const [medicalChecks, setMedicalChecks] = useState<ShelterMedicalCheck[]>([]);
  const [places, setPlaces] = useState<ShelterPlace[]>([]);

  // Modals
  const [showCheckinModal, setShowCheckinModal] = useState(() => storeActiveTab === 'create-shelter');
  const [showRoomModal, setShowRoomModal] = useState(false);
  const [showMealModal, setShowMealModal] = useState(false);
  const [showClinicModal, setShowClinicModal] = useState(false);
  const [showPlaceModal, setShowPlaceModal] = useState(false);
  const [selectedInmateForPrint, setSelectedInmateForPrint] = useState<ShelterRecordItem | null>(null);

  useEffect(() => {
    setActiveDepartment(mapStoreTabToDepartment(storeActiveTab));
    if (storeActiveTab === 'create-shelter') {
      setShowCheckinModal(true);
    }
  }, [storeActiveTab]);

  // Forms
  const [checkinForm, setCheckinForm] = useState({
    maid_name: '',
    nationality: 'الفلبين',
    passport: '',
    client_name: '',
    shelter_location: '',
    work_willingness: 'ترغب بالعمل' as 'ترغب بالعمل' | 'لا ترغب بالعمل' | 'غير محدد',
  });

  const [roomForm, setRoomForm] = useState({
    room: '',
    totalBeds: '',
    type: '',
    clean: 'تم التعقيم'
  });

  const [mealForm, setMealForm] = useState({
    place: '',
    meal: 'وجبة غداء',
    count: '',
    vendor: '',
    cost: '',
    sup: currentUserName
  });

  const [clinicForm, setClinicForm] = useState({
    inmate_name: '',
    passport: '',
    check_type: 'فحص وصول أولي' as ShelterMedicalCheck['check_type'],
    temperature: '',
    blood_pressure: '',
    result: 'سليم ولائق صحياً' as ShelterMedicalCheck['result'],
    isolation_wing: '',
    notes: '',
    nurse_doctor: currentUserName
  });

  const [placeForm, setPlaceForm] = useState({
    name: '',
    city: '',
    capacity: '',
    sup: currentUserName,
    phone: '',
    license: '',
    status: 'مرخص ونشط'
  });

  // Load persistent records
  useEffect(() => {
    realErpDataStore.getRecords<ShelterRoom>('shelter_rooms', DEFAULT_ROOMS).then(setRooms);
    realErpDataStore.getRecords<ShelterCateringMeal>('shelter_catering_logs', DEFAULT_CATERING_MEALS).then(setCateringMeals);
    realErpDataStore.getRecords<ShelterMedicalCheck>('shelter_medical_checks', DEFAULT_MEDICAL_CHECKS).then(setMedicalChecks);
    realErpDataStore.getRecords<ShelterPlace>('shelter_places', DEFAULT_PLACES).then(setPlaces);
  }, []);

  const inmates: ShelterRecordItem[] = rawShelter.length > 0 ? (rawShelter as ShelterRecordItem[]) : [];

  // Filter inmates by selectedBranch & Search
  const filteredInmates = useMemo(() => {
    return inmates.filter((item) => {
      const loc = item.shelter_location || '';
      if (selectedBranch !== 'ALL') {
        if (selectedBranch === 'RUH-MAIN' && !loc.includes('الرياض')) return false;
        if (selectedBranch === 'JED-AIRPORT' && !loc.includes('جدة')) return false;
        if (selectedBranch === 'DMM-EAST' && !loc.includes('الخبر') && !loc.includes('الدمام')) return false;
        if (selectedBranch === 'MAJ-SUD' && !loc.includes('المجمعه') && !loc.includes('المجمعة')) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          (item.maid_name || '').toLowerCase().includes(q) ||
          (item.passport || '').toLowerCase().includes(q) ||
          (item.client_name && item.client_name.toLowerCase().includes(q)) ||
          loc.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [inmates, selectedBranch, searchQuery]);

  // Derived Stats
  const roomsTotalBeds = useMemo(() => rooms.reduce((acc, r) => acc + r.totalBeds, 0), [rooms]);

  const nationalityDistribution = useMemo(() => {
    const total = filteredInmates.length;
    if (total === 0) return [];
    const counts = new Map<string, number>();
    filteredInmates.forEach((item) => {
      const nat = (item.nationality || 'غير محدد').trim();
      counts.set(nat, (counts.get(nat) || 0) + 1);
    });
    const shades = ['bg-[#141414]', 'bg-[#262626]', 'bg-[#707070]', 'bg-[#adadad]'];
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([nat, count], idx) => ({
        nat,
        count,
        color: shades[idx % shades.length],
        pct: `${Math.round((count / total) * 100)}%`,
      }));
  }, [filteredInmates]);

  const sidebarStats: ShelterSidebarStats = useMemo(() => {
    const inside = filteredInmates.filter((i) => i.status === 'داخل الإيواء').length;
    const availableTransfer = filteredInmates.filter((i) => i.status === 'متاح للنقل' || i.work_willingness === 'ترغب بالعمل').length;
    const deportation = filteredInmates.filter((i) => i.status === 'مرحلة الترحيل' || i.work_willingness === 'لا ترغب بالعمل').length;
    const bedsOcc = rooms.reduce((acc, r) => acc + r.occupied, 0);
    const availableBeds = Math.max(0, roomsTotalBeds - bedsOcc);
    const todayStr = new Date().toISOString().slice(0, 10);
    const cateringToday = cateringMeals
      .filter((m) => m.date === todayStr)
      .reduce((acc, m) => acc + m.count, 0);
    const medicalQuarantine = medicalChecks.filter((m) => m.result === 'عزل صحي مؤقت').length;

    return {
      totalInmates: filteredInmates.length,
      insideCount: inside,
      availableBeds,
      cateringToday,
      medicalQuarantine,
      deportationCount: deportation,
      availableTransfer,
    };
  }, [filteredInmates, rooms, roomsTotalBeds, cateringMeals, medicalChecks]);

  // Handlers
  const handleCreateCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkinForm.maid_name.trim() || !checkinForm.passport.trim() || !checkinForm.shelter_location.trim()) return;

    const newRecord: Partial<ShelterRecordItem> = {
      id: `SH-${new Date().getFullYear()}-${cryptoRandomInt(1000, 9999)}`,
      company_id: activeCompanyId !== 'all' ? activeCompanyId : 'SAF',
      maid_name: checkinForm.maid_name.trim(),
      nationality: checkinForm.nationality,
      passport: checkinForm.passport.trim(),
      client_name: checkinForm.client_name.trim() || undefined,
      shelter_location: checkinForm.shelter_location.trim(),
      days_in_shelter: 0,
      catering_meals_count: 0,
      work_willingness: checkinForm.work_willingness,
      status: 'داخل الإيواء',
      created_at: new Date().toISOString(),
    };

    await createItem.mutateAsync(newRecord);
    setShowCheckinModal(false);
    setCheckinForm({
      maid_name: '',
      nationality: 'الفلبين',
      passport: '',
      client_name: '',
      shelter_location: '',
      work_willingness: 'ترغب بالعمل',
    });
    addNotification({
      title: 'تسكين نزيلة جديدة',
      message: `تم تسكين النزيلة (${newRecord.maid_name}) بمركز الإيواء بنجاح.`,
      type: 'success',
    });
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalBeds = Number(roomForm.totalBeds);
    if (!roomForm.room.trim() || !Number.isFinite(totalBeds) || totalBeds <= 0) return;

    const newR: ShelterRoom = {
      id: `RM-${Date.now().toString().slice(-4)}`,
      room: roomForm.room.trim(),
      beds: `${totalBeds} أسرة`,
      totalBeds,
      occupied: 0,
      status: `شاغر بالكامل (متاح ${totalBeds} أسرة)`,
      type: roomForm.type.trim() || 'إقامة عامة',
      clean: roomForm.clean,
    };

    const updated = await realErpDataStore.addRecord<ShelterRoom>('shelter_rooms', newR, rooms);
    setRooms(updated);
    setShowRoomModal(false);
    setRoomForm({ room: '', totalBeds: '', type: '', clean: 'تم التعقيم' });
    addNotification({
      title: 'إضافة مهجع / غرفة',
      message: `تم تسجيل الغرفة (${newR.room}) بسعة (${totalBeds} أسرة) بنجاح.`,
      type: 'success',
    });
  };

  const handleCreateMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const count = Number(mealForm.count);
    const cost = Number(mealForm.cost) || 0;
    if (!mealForm.place.trim() || !Number.isFinite(count) || count <= 0) return;

    const newM: ShelterCateringMeal = {
      id: `CAT-${Date.now().toString().slice(-4)}`,
      date: new Date().toISOString().slice(0, 10),
      place: mealForm.place.trim(),
      meal: mealForm.meal,
      count,
      vendor: mealForm.vendor.trim(),
      cost,
      sup: mealForm.sup.trim() || currentUserName,
      status: 'تم الاستلام والتوزيع',
    };

    const updated = await realErpDataStore.addRecord<ShelterCateringMeal>('shelter_catering_logs', newM, cateringMeals);
    setCateringMeals(updated);
    setShowMealModal(false);
    setMealForm({
      place: '',
      meal: 'وجبة غداء',
      count: '',
      vendor: '',
      cost: '',
      sup: currentUserName,
    });
    addNotification({
      title: 'توثيق وجبة إعاشة',
      message: `تم توثيق وجبة (${newM.meal}) لعدد (${count} نزيلة) بنجاح.`,
      type: 'success',
    });
  };

  const handleCreateClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicForm.inmate_name.trim()) return;

    const newC: ShelterMedicalCheck = {
      id: `MED-${Date.now().toString().slice(-4)}`,
      inmate_name: clinicForm.inmate_name.trim(),
      passport: clinicForm.passport.trim(),
      date: new Date().toISOString().slice(0, 10),
      check_type: clinicForm.check_type,
      temperature: clinicForm.temperature.trim() || '—',
      blood_pressure: clinicForm.blood_pressure.trim() || '—',
      result: clinicForm.result,
      isolation_wing: clinicForm.isolation_wing.trim(),
      notes: clinicForm.notes.trim(),
      nurse_doctor: clinicForm.nurse_doctor.trim() || currentUserName,
    };

    const updated = await realErpDataStore.addRecord<ShelterMedicalCheck>('shelter_medical_checks', newC, medicalChecks);
    setMedicalChecks(updated);
    setShowClinicModal(false);
    setClinicForm({
      inmate_name: '',
      passport: '',
      check_type: 'فحص وصول أولي',
      temperature: '',
      blood_pressure: '',
      result: 'سليم ولائق صحياً',
      isolation_wing: '',
      notes: '',
      nurse_doctor: currentUserName,
    });
    addNotification({
      title: 'توثيق فحص طبي',
      message: `تم تسجيل الكشف الطبي للنزيلة (${newC.inmate_name}) بنجاح.`,
      type: 'success',
    });
  };

  const handleCreatePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    const capacity = Number(placeForm.capacity);
    if (!placeForm.name.trim() || !placeForm.city.trim() || !Number.isFinite(capacity) || capacity <= 0) return;

    const newPlace: ShelterPlace = {
      id: `PLC-${Date.now().toString().slice(-4)}`,
      name: placeForm.name.trim(),
      city: placeForm.city.trim(),
      capacity,
      sup: placeForm.sup.trim() || currentUserName,
      phone: placeForm.phone.trim(),
      license: placeForm.license.trim(),
      status: placeForm.status,
    };

    const updated = await realErpDataStore.addRecord<ShelterPlace>('shelter_places', newPlace, places);
    setPlaces(updated);
    setShowPlaceModal(false);
    setPlaceForm({
      name: '',
      city: '',
      capacity: '',
      sup: currentUserName,
      phone: '',
      license: '',
      status: 'مرخص ونشط',
    });
    addNotification({
      title: 'إضافة مقر إيواء',
      message: `تم حفظ مقر (${newPlace.name}) بسعة (${newPlace.capacity} سرير) بنجاح.`,
      type: 'success',
    });
  };

  const handleUpdateStatus = async (item: ShelterRecordItem, newStatus: ShelterRecordItem['status']) => {
    await updateItem.mutateAsync({ id: item.id, data: { status: newStatus } });
    addNotification({
      title: 'تحديث حالة النزيلة',
      message: `تم تغيير حالة (${item.maid_name}) إلى (${newStatus}).`,
      type: 'info',
    });
  };

  const shelterSubTabs: Array<{ id: ShelterDepartmentId; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'dashboard', label: 'لوحة السكن وتقدم المعاملات', icon: <Hotel className="w-3.5 h-3.5" /> },
    { id: 'checkin', label: 'الاستلام والتحقق (Intake)', icon: <Users className="w-3.5 h-3.5" />, count: sidebarStats.insideCount },
    { id: 'welfare', label: 'نقل الخدمات والتجربة (10 أيام)', icon: <HeartHandshake className="w-3.5 h-3.5" />, count: sidebarStats.availableTransfer },
    { id: 'deportation', label: 'الخروج النهائي والتذاكر والمطار', icon: <PlaneTakeoff className="w-3.5 h-3.5" />, count: sidebarStats.deportationCount },
    { id: 'clinic', label: 'المتابعة الصحية (Health Hold)', icon: <Stethoscope className="w-3.5 h-3.5" />, count: sidebarStats.medicalQuarantine },
    { id: 'rooms', label: 'الغرف والأجنحة', icon: <Bed className="w-3.5 h-3.5" />, count: sidebarStats.availableBeds },
    { id: 'catering', label: 'التغذية والإعاشة', icon: <Utensils className="w-3.5 h-3.5" />, count: sidebarStats.cateringToday },
    { id: 'branches', label: 'مقرات وفروع الإيواء', icon: <MapPin className="w-3.5 h-3.5" /> },
    { id: 'compliance', label: 'الإجراءات الرسمية والامتثال HRSD', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-6" dir="rtl">
      {/* 1. Mobbin Grand Hero Banner */}
      <div className="card-feature-cinematic p-6">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <BusinessIllustration
              type="shelter-care"
              size="sm"
              showBackground={false}
              className="!w-16 !h-14 shrink-0"
            />
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="pill-tag-mint text-[11px] font-bold">
                  SHELTER & CARE ENTERPRISE SUITE
                </span>
                <span className="pill-tag-shade text-[11px] font-bold">
                  {SHELTER_BRANCHES.find((b) => b.id === selectedBranch)?.name || 'كافة الفروع'}
                </span>
                <span className="text-xs text-[#707070] font-mono">
                  HRSD-MOL Compliant • اعتماد 100%
                </span>
              </div>
              <h2 className="text-xl font-bold text-[#141414] m-0 tracking-tight">
                منظومة مراكز الإيواء والتسكين والرعاية المستقلة
              </h2>
              <p className="text-xs text-[#707070] max-w-3xl leading-relaxed m-0">
                إدارة الطاقة الاستيعابية للأجنحة، الرعاية الصحية اليومية، جداول الإعاشة، وفرز النزيلات للتنازل أو الترحيل بموجب اشتراطات وزارة الموارد البشرية.
              </p>
            </div>
          </div>

          {/* Quick Actions & Branch Selector */}
          <div className="pt-3 border-t border-[#e0e0e0] flex items-center gap-2 flex-wrap">
            <select
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="px-3 py-1.5 text-xs font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] rounded-full focus:outline-none"
              aria-label="تصفية حسب فرع الإيواء"
            >
              {SHELTER_BRANCHES.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowCheckinModal(true)}
              className="btn-pill-dark px-3.5 py-1.5 text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>تسكين نزيلة</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setGlobalActiveTab(
                  'ewaa-portal',
                  'منظومة عمليات الإيواء الكاملة (Ewaa — 15 وحدة)'
                )
              }
              className="btn-pill-dark px-3.5 py-1.5 text-xs font-bold flex items-center gap-1.5"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>فتح منظومة إيواء الكاملة (15 وحدة)</span>
            </button>

            <button
              type="button"
              onClick={() => setShowRoomModal(true)}
              className="btn-pill-secondary px-3 py-1.5 text-xs font-bold flex items-center gap-1.5"
            >
              <Bed className="w-3.5 h-3.5" />
              <span>+ غرفة</span>
            </button>

            <button
              type="button"
              onClick={() => setShowMealModal(true)}
              className="btn-pill-secondary px-3 py-1.5 text-xs font-bold flex items-center gap-1.5"
            >
              <Utensils className="w-3.5 h-3.5" />
              <span>+ وجبة</span>
            </button>

            <button
              type="button"
              onClick={() => setShowClinicModal(true)}
              className="btn-pill-secondary px-3 py-1.5 text-xs font-bold flex items-center gap-1.5"
            >
              <Stethoscope className="w-3.5 h-3.5" />
              <span>+ فحص طبي</span>
            </button>

            <ExportDropdown
              sectionKey="shelter"
              data={filteredInmates}
              customTitle={`كشف نزيلات مراكز الإيواء - ${activeCompany.name}`}
              buttonLabel="تصدير الكشوفات"
            />
          </div>
        </div>
      </div>

      {/* 2. Mobbin 4 KPI Cards (.stat-card-grid) */}
      <div className="stat-card-grid">
        <div className="card-pricing">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-[#707070]">إجمالي النزيلات المقيدات</span>
            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-[#f3f3f3] border border-[#e0e0e0]">
              <Hotel className="w-4 h-4 text-[#141414]" />
            </div>
          </div>
          <div className="display-sm">{sidebarStats.totalInmates}</div>
          <div className="pill-tag-mint mt-2">{sidebarStats.insideCount} داخل مباني الإيواء حالياً</div>
        </div>

        <div className="card-pricing">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-[#707070]">الأسرة والطاقة الاستيعابية</span>
            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-[#f3f3f3] border border-[#e0e0e0]">
              <Bed className="w-4 h-4 text-[#141414]" />
            </div>
          </div>
          <div className="display-sm">{sidebarStats.availableBeds}</div>
          <div className="pill-tag-shade mt-2">
            {roomsTotalBeds > 0 ? `سرير متاح من إجمالي ${roomsTotalBeds}` : 'لا توجد غرف مسجلة بعد'}
          </div>
        </div>

        <div className="card-pistachio-band">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-[#262626]">وجبات الإعاشة والتغذية اليوم</span>
            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-white border border-[#e0e0e0]">
              <Utensils className="w-4 h-4 text-[#141414]" />
            </div>
          </div>
          <div className="display-sm">{sidebarStats.cateringToday}</div>
          <div className="pill-tag-mint mt-2">
            {cateringMeals.length > 0 ? `من إجمالي ${cateringMeals.length} دفعة إعاشة مسجلة` : 'لا توجد وجبات مسجلة اليوم'}
          </div>
        </div>

        <div className="card-pricing">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-[#707070]">حالات العزل والفرز الطبي</span>
            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-[#f3f3f3] border border-[#e0e0e0]">
              <Stethoscope className="w-4 h-4 text-[#141414]" />
            </div>
          </div>
          <div className="display-sm">{sidebarStats.medicalQuarantine}</div>
          <div className="pill-tag-shade mt-2">تحت الرعاية الطبية الوقائية</div>
        </div>
      </div>

      {/* 3. Horizontal Mobbin Stadium Pill Tab Bar */}
      <div className="bg-white border border-[#e0e0e0] rounded-2xl p-2 flex items-center gap-1.5 flex-wrap">
        {shelterSubTabs.map((tab) => {
          const isActive = activeDepartment === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveDepartment(tab.id)}
              className={`px-3.5 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? 'bg-[#141414] text-white'
                  : 'bg-transparent text-[#707070] hover:bg-[#f3f3f3] hover:text-[#141414]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                    isActive ? 'bg-[#f3f3f3] text-[#141414]' : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 4. Dynamic Department Content Body */}
      <div className="space-y-6">
        {/* =========================================================================
            DEPARTMENT 1: DASHBOARD & LIVE COMMAND CENTER
           ========================================================================= */}
        {activeDepartment === 'dashboard' && (
          <div className="space-y-6">
            {/* 3.5 Ewaa Fact & Evidence-Gated Housing Operations Engine */}
            <EwaaOperationsCenterPanel />

              {/* Quick Status Bar & Distribution */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Visual Nationality & Willingness Matrix */}
                <div className="p-5 bg-white rounded-2xl border border-[#e0e0e0] space-y-4">
                  <h3 className="text-sm font-bold text-[#141414] m-0">توزيع النزيلات حسب الجنسية</h3>
                  {nationalityDistribution.length === 0 ? (
                    <div className="p-6 text-center bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] text-xs text-[#707070]">
                      لا توجد نزيلات مسجلات لعرض التوزيع الفعلي حسب الجنسية.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {nationalityDistribution.map((item) => (
                        <div key={item.nat}>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="font-semibold text-[#141414]">{item.nat}</span>
                            <span className="font-mono text-[#707070]">
                              {item.count} نزيلة ({item.pct})
                            </span>
                          </div>
                          <div className="w-full h-2 bg-[#f3f3f3] rounded-full overflow-hidden border border-[#e0e0e0]">
                            <div className={`h-full ${item.color}`} style={{ width: item.pct }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Operations & Capacity Summary */}
                <div className="p-5 bg-white rounded-2xl border border-[#e0e0e0] space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#141414] m-0">جاهزية مراكز الإيواء الميدانية</h3>
                    <button
                      type="button"
                      onClick={() => setShowPlaceModal(true)}
                      className="text-[11px] font-bold text-[#141414] hover:underline cursor-pointer"
                    >
                      + إضافة مقر
                    </button>
                  </div>
                  {places.length === 0 ? (
                    <div className="p-6 text-center bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] text-xs text-[#707070]">
                      لا توجد مقرات إيواء مسجلة حالياً — أضف المراكز المعتمدة لعرض الطاقة والإشغال الفعلي.
                    </div>
                  ) : (
                    <div className="space-y-2.5 text-xs text-[#141414]">
                      {places.map((p) => {
                        const occCount = inmates.filter(
                          (it) => it.status === 'داخل الإيواء' && (it.shelter_location || '').trim() === p.name.trim()
                        ).length;
                        const occPct = p.capacity > 0 ? Math.min(100, Math.round((occCount / p.capacity) * 100)) : 0;
                        return (
                          <div key={p.id} className="p-3 bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Building2 className="w-4 h-4 text-[#141414] shrink-0" />
                              <span className="font-bold text-[#141414] truncate">{p.name}</span>
                            </div>
                            <Badge
                              text={`طاقة: ${p.capacity} سرير (إشغال ${occPct}%)`}
                              type={occPct >= 90 ? 'warning' : 'success'}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Compliance & Emergency */}
                <div className="p-5 bg-[#f3f3f3] text-[#141414] rounded-2xl border border-[#e0e0e0] space-y-4 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#141414] flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4" />
                        <span>ملف الامتثال والتوثيق HRSD</span>
                      </span>
                      <span className="text-[10px] bg-white text-[#141414] border border-[#e0e0e0] px-2.5 py-0.5 rounded-full font-mono font-bold">
                        {inmates.length} سجل | {medicalChecks.length} فحص طبي
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-[#141414] mt-2">ملخص السجلات الفعلية الموثقة</h4>
                    <p className="text-xs text-[#707070] mt-1 leading-relaxed">
                      يحتوي النظام حالياً على ({rooms.length} غرفة مسجلة)، ({cateringMeals.length} دفعة إعاشة)، و({medicalChecks.length} تقرير فحص طبي) مرتبطة بقاعدة البيانات.
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#e0e0e0] flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setActiveDepartment('compliance')}
                      className="text-xs text-[#141414] hover:underline font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <span>عرض سجلات التفتيش والتقارير</span>
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[11px] font-mono text-[#707070]">
                      {medicalChecks[0]?.date ? `آخر فحص طبي: ${medicalChecks[0].date}` : 'لا توجد فحوصات مسجلة'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Quick Table of Inmates */}
              <div className="bg-white rounded-2xl border border-[#e0e0e0] p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#141414] m-0">النزيلات المتواجدات حالياً بمقر الإيواء</h3>
                    <p className="text-xs text-[#707070] m-0 mt-0.5">سجل لحظي بالأسماء، الجنسيات، ومقر الغرفة</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveDepartment('checkin')}
                    className="text-xs font-bold text-[#141414] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>فتح مكتب الاستقبال والتسكين الكامل</span>
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#e0e0e0]" tabIndex={0} role="region" aria-label="النزيلات المتواجدات حالياً">
                  <table className="w-full text-right text-xs text-[#141414]">
                    <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                      <tr>
                        <th className="p-3">رقم السجل</th>
                        <th className="p-3">اسم النزيلة</th>
                        <th className="p-3">الجنسية</th>
                        <th className="p-3">رقم الجواز</th>
                        <th className="p-3">المركز / الفرع</th>
                        <th className="p-3">أيام الإيواء</th>
                        <th className="p-3">وجبات الإعاشة</th>
                        <th className="p-3">الرغبة بالعمل</th>
                        <th className="p-3">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f0f0]">
                      {filteredInmates.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-[#707070]">
                            لا توجد نزيلات مسجلات حالياً في هذا النطاق.
                          </td>
                        </tr>
                      ) : (
                        filteredInmates.slice(0, 5).map((item) => (
                          <tr key={item.id} className="hover:bg-[#ffffff]">
                            <td className="p-3 font-mono font-bold text-[#141414]">{item.id}</td>
                            <td className="p-3 font-bold text-[#141414]">
                              <div className="flex items-center gap-2">
                                <CorporateAvatar name={item.maid_name} role="عاملة منزلية" isCandidate size="xs" />
                                <span>{item.maid_name}</span>
                              </div>
                            </td>
                            <td className="p-3 text-[#141414]">{item.nationality}</td>
                            <td className="p-3 font-mono text-[#707070]">{item.passport}</td>
                            <td className="p-3 text-[#141414]">{item.shelter_location}</td>
                            <td className="p-3 font-mono font-bold text-[#141414]">{item.days_in_shelter} يوم</td>
                            <td className="p-3 font-mono text-[#707070]">{item.catering_meals_count} وجبة</td>
                            <td className="p-3">
                              <Badge
                                text={item.work_willingness}
                                type={
                                  item.work_willingness === 'ترغب بالعمل'
                                    ? 'success'
                                    : item.work_willingness === 'لا ترغب بالعمل'
                                    ? 'danger'
                                    : 'warning'
                                }
                              />
                            </td>
                            <td className="p-3">
                              <Badge text={item.status} type={item.status === 'داخل الإيواء' ? 'success' : 'info'} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              DEPARTMENT 2: CHECKIN & ONBOARDING DESK
             ========================================================================= */}
          {activeDepartment === 'checkin' && (
            <div className="space-y-6">
              <div className="bg-white p-5 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">مكتب الاستقبال والتسكين المباشر</h2>
                  <p className="text-xs text-[#707070] m-0 mt-1">
                    تسجيل وصول النزيلات الجدد، استلام الأمتعة والعهد، وتحديث بيانات التسكين المباشر
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCheckinModal(true)}
                    className="btn-pill-dark px-4 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 ml-1" />
                    <span>+ تسكين نزيلة جديدة</span>
                  </button>
                  <ExportDropdown
                    sectionKey="shelter"
                    data={filteredInmates}
                    customTitle="كشف نزيلات الإيواء والتسكين المباشر"
                  />
                </div>
              </div>

              {/* Search Bar */}
              <div className="relative max-w-md">
                <Search className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-[#707070]" />
                <input
                  type="text"
                  aria-label="بحث برقم الجواز، اسم النزيلة، أو العميل"
                  placeholder="بحث برقم الجواز، اسم النزيلة، أو العميل..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-white border border-[#e0e0e0] rounded-full py-2 pr-9 pl-3 text-xs text-[#141414] placeholder-[#707070] focus:outline-none focus:border-[#141414]"
                />
              </div>

              {/* Inmates Table */}
              <div className="bg-white rounded-2xl border border-[#e0e0e0] overflow-hidden">
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="كشف النزيلات المباشر">
                  <table className="w-full text-right text-xs text-[#141414]">
                    <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                      <tr>
                        <th className="p-3">رقم النزيلة</th>
                        <th className="p-3">اسم النزيلة</th>
                        <th className="p-3">الجنسية</th>
                        <th className="p-3">رقم الجواز</th>
                        <th className="p-3">العميل / العقد</th>
                        <th className="p-3">مقر الإيواء</th>
                        <th className="p-3 font-mono">أيام المكوث</th>
                        <th className="p-3">الرغبة بالعمل</th>
                        <th className="p-3">الحالة الحالية</th>
                        <th className="p-3 text-center">إجراءات النزيلة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f0f0]">
                      {filteredInmates.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-10 text-center text-[#707070]">
                            {isLoading ? 'جاري استرجاع سجلات الإيواء...' : 'لا توجد نزيلات مسجلات حالياً في هذا النطاق.'}
                          </td>
                        </tr>
                      ) : (
                        filteredInmates.map((item) => (
                          <tr key={item.id} className="hover:bg-[#ffffff]">
                            <td className="p-3 font-mono font-bold text-[#141414]">{item.id}</td>
                            <td className="p-3 font-bold text-[#141414]">{item.maid_name}</td>
                            <td className="p-3 text-[#141414]">{item.nationality}</td>
                            <td className="p-3 font-mono text-[#707070]">{item.passport}</td>
                            <td className="p-3 text-[#707070]">{item.client_name || '—'}</td>
                            <td className="p-3 text-[#141414]">{item.shelter_location}</td>
                            <td className="p-3 font-mono font-bold text-[#141414]">{item.days_in_shelter} يوم</td>
                            <td className="p-3">
                              <Badge
                                text={item.work_willingness}
                                type={
                                  item.work_willingness === 'ترغب بالعمل'
                                    ? 'success'
                                    : item.work_willingness === 'لا ترغب بالعمل'
                                    ? 'danger'
                                    : 'warning'
                                }
                              />
                            </td>
                            <td className="p-3">
                              <Badge text={item.status} type={item.status === 'داخل الإيواء' ? 'success' : 'info'} />
                            </td>
                            <td className="p-3 text-center">
                              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateStatus(item, 'متاح للنقل')}
                                  className="px-2.5 py-1 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] text-[#141414] hover:bg-[#262626] hover:text-[#141414] text-[10.5px] font-bold transition-all cursor-pointer"
                                  title="تحويل لمتاح للنقل والتنازل"
                                >
                                  <span>نقل خدمات</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateStatus(item, 'مرحلة الترحيل')}
                                  className="px-2.5 py-1 rounded-full border border-[#e0e0e0] bg-white text-[#141414] hover:bg-[#262626] hover:text-[#141414] text-[10.5px] font-bold transition-all cursor-pointer"
                                  title="تحويل لمرحلة الترحيل والسفر"
                                >
                                  <span>خروج نهائي</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedInmateForPrint(item)}
                                  className="p-1.5 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] text-[#141414] hover:bg-[#262626] hover:text-[#141414] transition-all cursor-pointer"
                                  title="طباعة بطاقة نزيلة الإيواء المعتمدة"
                                >
                                  <Printer className="w-3 h-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              DEPARTMENT 3: ROOMS & BED ALLOCATION MATRIX
             ========================================================================= */}
          {activeDepartment === 'rooms' && (
            <div className="space-y-6">
              <div className="bg-white p-5 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">إدارة الغرف وتوزيع الأسرة والمهاجع</h2>
                  <p className="text-xs text-[#707070] m-0 mt-1">
                    متابعة الطاقة الاستيعابية، الأسرة الشاغرة، وتوزيع الغرف حسب الجنسيات والتعقيم الدوري
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowRoomModal(true)}
                    className="btn-pill-dark px-4 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 ml-1" />
                    <span>+ إضافة غرفة / مهجع جديد</span>
                  </button>
                  <ExportDropdown
                    sectionKey="shelter"
                    data={rooms}
                    customTitle="كشف توزيع غرف وأسرة الإيواء"
                  />
                </div>
              </div>

              {/* Room Cards Grid */}
              {rooms.length === 0 ? (
                <div className="p-10 text-center bg-white rounded-2xl border border-[#e0e0e0] space-y-2">
                  <Bed className="w-7 h-7 text-[#707070] mx-auto" />
                  <p className="text-sm font-bold text-[#141414] m-0">لا توجد غرف أو أجنحة مسجلة حالياً</p>
                  <p className="text-xs text-[#707070] m-0">استخدم زر «+ إضافة غرفة / مهجع جديد» لإضافة الغرف الفعلية وسعتها السريرية.</p>
                </div>
              ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {rooms.map((r) => (
                  <div
                    key={r.id}
                    className="p-5 rounded-2xl border border-[#e0e0e0] bg-white flex flex-col justify-between transition-all"
                  >
                    <div>
                      <div className="flex justify-between items-start mb-2">
                        <span className="font-bold text-[#141414] text-sm">{r.room}</span>
                        <Badge
                          text={r.status}
                          type={r.occupied < r.totalBeds ? 'success' : 'danger'}
                        />
                      </div>
                      <p className="text-xs text-[#707070] mb-2">{r.type}</p>
                      <div className="p-2.5 bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] mb-3">
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-[#707070] font-semibold">معدل الإشغال:</span>
                          <span className="font-mono font-bold text-[#141414]">
                            {r.occupied} / {r.totalBeds} أسرة
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-white rounded-full overflow-hidden border border-[#e0e0e0]">
                          <div
                            className="h-full bg-[#141414]"
                            style={{ width: `${Math.min(100, r.totalBeds > 0 ? (r.occupied / r.totalBeds) * 100 : 0)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[#f0f0f0] flex items-center justify-between text-xs">
                      <span className="text-[#141414] font-bold flex items-center gap-1 text-[11px]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{r.clean}</span>
                      </span>
                      <button
                        type="button"
                        disabled={r.occupied >= r.totalBeds}
                        onClick={() => {
                          const updated = rooms.map((rm) => {
                            if (rm.id !== r.id) return rm;
                            const nextOcc = Math.min(rm.totalBeds, rm.occupied + 1);
                            const remaining = rm.totalBeds - nextOcc;
                            return {
                              ...rm,
                              occupied: nextOcc,
                              status: remaining <= 0 ? 'مكتمل الإشغال' : `متاح ${remaining} أسرة`,
                            };
                          });
                          setRooms(updated);
                          void realErpDataStore.saveRecords('shelter_rooms', updated);
                          addNotification({
                            title: 'تسكين سرير',
                            message: `تم حجز وتسكين سرير إضافي في (${r.room}).`,
                            type: 'success',
                          });
                        }}
                        className="px-2.5 py-1 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] text-[#141414] hover:bg-[#141414] hover:text-white text-[11px] font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        + تسكين سريع
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              )}
            </div>
          )}

          {/* =========================================================================
              DEPARTMENT 4: CATERING & DAILY MEALS
             ========================================================================= */}
          {activeDepartment === 'catering' && (
            <div className="space-y-6">
              <div className="bg-white p-5 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">سجل الإعاشة والتغذية والتموين اليومي</h2>
                  <p className="text-xs text-[#707070] m-0 mt-1">
                    توثيق استلام وتوزيع الوجبات الغذائية الثلاث (فطور، غداء، عشاء) ومراقبة معايير الجودة
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMealModal(true)}
                    className="btn-pill-dark px-4 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 ml-1" />
                    <span>+ تسجيل وجبة جماعية</span>
                  </button>
                  <ExportDropdown
                    sectionKey="shelter"
                    data={cateringMeals}
                    customTitle="كشف وجبات الإعاشة والتغذية اليومية"
                  />
                </div>
              </div>

              {/* Meals Schedule Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(['وجبة إفطار', 'وجبة غداء', 'وجبة عشاء'] as const).map((mealType) => {
                  const todayStr = new Date().toISOString().slice(0, 10);
                  const logsToday = cateringMeals.filter((m) => m.date === todayStr && m.meal.includes(mealType));
                  const totalMealsCount = logsToday.reduce((acc, m) => acc + m.count, 0);
                  const latestLog = logsToday[0];
                  return (
                    <div key={mealType} className="p-5 bg-white rounded-2xl border border-[#e0e0e0] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#707070]">{mealType} (سجل اليوم)</span>
                        <Badge
                          text={logsToday.length > 0 ? `تم تسجيل ${totalMealsCount} وجبة` : 'لم يُسجَّل بعد'}
                          type={logsToday.length > 0 ? 'success' : 'warning'}
                        />
                      </div>
                      <div className="text-sm font-bold text-[#141414]">
                        {latestLog?.place ? `المقر: ${latestLog.place}` : 'لا توجد دفعة مسجلة بتاريخ اليوم'}
                      </div>
                      <div className="text-[11px] text-[#707070]">
                        {latestLog?.vendor ? `متعهد الإعاشة: ${latestLog.vendor}` : 'سيظهر المتعهد والمشرف فور تسجيل الدفعة'}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Catering Table */}
              <div className="bg-white rounded-2xl border border-[#e0e0e0] overflow-hidden">
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="سجل وجبات الإعاشة والتغذية">
                  <table className="w-full text-right text-xs text-[#141414]">
                    <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                      <tr>
                        <th className="p-3">التاريخ</th>
                        <th className="p-3">مقر الإيواء</th>
                        <th className="p-3">الوجبة</th>
                        <th className="p-3">عدد الوجبات</th>
                        <th className="p-3">المطعم / المورد المعتمد</th>
                        <th className="p-3 font-mono">التكلفة الإجمالية</th>
                        <th className="p-3">المشرف المسؤول</th>
                        <th className="p-3">حالة الاستلام</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f0f0]">
                      {cateringMeals.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-[#707070]">
                            لا توجد وجبات إعاشة مسجلة حالياً — أضف الدفعات الفعلية عبر زر «+ تسجيل وجبة جماعية».
                          </td>
                        </tr>
                      ) : (
                        cateringMeals.map((row) => (
                          <tr key={row.id} className="hover:bg-[#ffffff]">
                            <td className="p-3 font-mono text-[#707070]">{row.date}</td>
                            <td className="p-3 font-bold text-[#141414]">{row.place}</td>
                            <td className="p-3 font-semibold text-[#141414]">{row.meal}</td>
                            <td className="p-3 font-mono font-bold text-[#141414]">{row.count} وجبة</td>
                            <td className="p-3 text-[#707070]">{row.vendor || '—'}</td>
                            <td className="p-3 font-mono font-bold text-[#141414]">{row.cost.toLocaleString()} ⃁</td>
                            <td className="p-3 text-[#141414]">{row.sup || '—'}</td>
                            <td className="p-3">
                              <Badge text={row.status} type="success" />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              DEPARTMENT 5: HEALTH CLINIC & QUARANTINE WING
             ========================================================================= */}
          {activeDepartment === 'clinic' && (
            <div className="space-y-6">
              <div className="bg-white p-5 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">العيادة الطبية والفحص المخبري وجناح العزل</h2>
                  <p className="text-xs text-[#707070] m-0 mt-1">
                    الفحص الطبي الشامل عند الوصول، متابعة الأمراض السارية، وإدارة جناح العزل الطبي المؤقت
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowClinicModal(true)}
                    className="btn-pill-dark px-4 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 ml-1" />
                    <span>+ توثيق كشف طبي جديد</span>
                  </button>
                  <ExportDropdown
                    sectionKey="shelter"
                    data={medicalChecks}
                    customTitle="سجل الكشوفات الطبية والفحص المخبري للإيواء"
                  />
                </div>
              </div>

              {/* Medical Cards */}
              {medicalChecks.length === 0 ? (
                <div className="p-10 text-center bg-white rounded-2xl border border-[#e0e0e0] space-y-2">
                  <Stethoscope className="w-7 h-7 text-[#707070] mx-auto" />
                  <p className="text-sm font-bold text-[#141414] m-0">لا توجد كشوفات طبية مسجلة حالياً</p>
                  <p className="text-xs text-[#707070] m-0">سجّل الكشف الطبي الفعلي للنزيلات عبر زر «+ توثيق كشف طبي جديد».</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {medicalChecks.map((med) => (
                    <div key={med.id} className="p-5 bg-white rounded-2xl border border-[#e0e0e0] space-y-3">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="font-bold text-[#141414] text-sm">{med.inmate_name}</div>
                          <div className="text-xs font-mono text-[#707070]">{med.passport || '—'}</div>
                        </div>
                        <Badge
                          text={med.result}
                          type={med.result.includes('سليم') ? 'success' : med.result.includes('عزل') ? 'danger' : 'warning'}
                        />
                      </div>

                      <div className="p-3 bg-[#f3f3f3] rounded-xl border border-[#e0e0e0] space-y-1.5 text-xs text-[#141414]">
                        <div className="flex justify-between">
                          <span className="text-[#707070]">نوع الفحص:</span>
                          <span className="font-semibold text-[#141414]">{med.check_type}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#707070]">درجة الحرارة:</span>
                          <span className="font-mono font-bold text-[#141414]">{med.temperature || '—'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#707070]">ضغط الدم:</span>
                          <span className="font-mono font-bold text-[#141414]">{med.blood_pressure || '—'}</span>
                        </div>
                        {med.isolation_wing && (
                          <div className="flex justify-between text-[#141414] font-bold">
                            <span>جناح العزل:</span>
                            <span>{med.isolation_wing}</span>
                          </div>
                        )}
                      </div>

                      <p className="text-xs text-[#707070] leading-relaxed m-0">{med.notes || '—'}</p>
                      <div className="pt-2 border-t border-[#f0f0f0] flex justify-between text-[11px] text-[#707070]">
                        <span>الفاحص: {med.nurse_doctor || '—'}</span>
                        <span className="font-mono">{med.date}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* =========================================================================
              DEPARTMENT 6: WELFARE & DISPOSITION
             ========================================================================= */}
          {activeDepartment === 'welfare' && (
            <div className="space-y-6">
              <div className="bg-white p-5 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">نقل الخدمات وتجربة العميل (10 أيام)</h2>
                  <p className="text-xs text-[#707070] m-0 mt-1">
                    دراسة الحالات وتوجيه الراغبات بالعمل لنقل الخدمات والتجربة النظامية (10 أيام وبحد أقصى 3 تجارب)
                  </p>
                </div>
                <ExportDropdown
                  sectionKey="shelter"
                  data={filteredInmates}
                  customTitle="كشف دراسة حالات النزيلات والرغبة في العمل"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Willing to Work */}
                <div className="p-5 bg-white rounded-2xl border border-[#e0e0e0] space-y-4">
                  <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-3">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-[#141414]" />
                      <h3 className="text-sm font-bold text-[#141414] m-0">
                        النزيلات الراغبات في العمل (مرشحات نقل الخدمات)
                      </h3>
                    </div>
                    <span className="text-xs font-mono font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] px-2.5 py-0.5 rounded-full">
                      {filteredInmates.filter((i) => i.work_willingness === 'ترغب بالعمل').length} نزيلة
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {filteredInmates
                      .filter((i) => i.work_willingness === 'ترغب بالعمل')
                      .map((item) => (
                        <div
                          key={item.id}
                          className="p-3.5 rounded-xl border border-[#e0e0e0] bg-[#f3f3f3] flex items-center justify-between"
                        >
                          <div>
                            <div className="font-bold text-[#141414] text-xs">{item.maid_name}</div>
                            <div className="text-[11px] text-[#707070]">
                              {item.nationality} • جواز: {item.passport}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(item, 'متاح للنقل')}
                            className="px-3 py-1 rounded-full bg-[#141414] text-white font-bold text-[11px] transition-all cursor-pointer"
                          >
                            إدراج بقائمة نقل الخدمات
                          </button>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Not Willing to Work */}
                <div className="p-5 bg-white rounded-2xl border border-[#e0e0e0] space-y-4">
                  <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-3">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-5 h-5 text-[#141414]" />
                      <h3 className="text-sm font-bold text-[#141414] m-0">
                        النزيلات الراغبات بالخروج النهائي أو التسوية
                      </h3>
                    </div>
                    <span className="text-xs font-mono font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] px-2.5 py-0.5 rounded-full">
                      {filteredInmates.filter((i) => i.work_willingness === 'لا ترغب بالعمل').length} نزيلة
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {filteredInmates
                      .filter((i) => i.work_willingness === 'لا ترغب بالعمل')
                      .map((item) => (
                        <div
                          key={item.id}
                          className="p-3.5 rounded-xl border border-[#e0e0e0] bg-[#f3f3f3] flex items-center justify-between"
                        >
                          <div>
                            <div className="font-bold text-[#141414] text-xs">{item.maid_name}</div>
                            <div className="text-[11px] text-[#707070]">
                              {item.nationality} • جواز: {item.passport}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(item, 'مرحلة الترحيل')}
                            className="px-3 py-1 rounded-full bg-[#141414] text-white font-bold text-[11px] transition-all cursor-pointer"
                          >
                            تحويل لمسار الخروج النهائي
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              DEPARTMENT 7: DEPORTATION & REPATRIATION
             ========================================================================= */}
          {activeDepartment === 'deportation' && (
            <div className="space-y-6">
              <div className="bg-white p-5 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">الخروج النهائي والتذاكر وتنسيق المطار</h2>
                  <p className="text-xs text-[#707070] m-0 mt-1">
                    إصدار تأشيرات الخروج النهائي، حجوزات التذاكر، تسليم الأمتعة، وبوابة إثبات المغادرة الفعلية
                  </p>
                </div>
                <ExportDropdown
                  sectionKey="shelter"
                  data={filteredInmates.filter((i) => i.status === 'مرحلة الترحيل')}
                  customTitle="كشف حالات الترحيل والمغادرة النهائية"
                />
              </div>

              <div className="bg-white rounded-2xl border border-[#e0e0e0] overflow-hidden">
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="سجل حالات الترحيل والخروج النهائي">
                  <table className="w-full text-right text-xs text-[#141414]">
                    <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                      <tr>
                        <th className="p-3">رقم السجل</th>
                        <th className="p-3">اسم النزيلة</th>
                        <th className="p-3">الجنسية</th>
                        <th className="p-3">رقم الجواز</th>
                        <th className="p-3">تأشيرة الخروج النهائي</th>
                        <th className="p-3">حجز الطيران</th>
                        <th className="p-3">مطار المغادرة</th>
                        <th className="p-3">الحالة</th>
                        <th className="p-3 text-center">الإجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f0f0]">
                      {filteredInmates.filter((i) => i.status === 'مرحلة الترحيل' || i.work_willingness === 'لا ترغب بالعمل')
                        .length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-4 text-center text-[#707070]">
                            لا توجد حالات في مرحلة الترحيل حالياً ضمن التصفية المحددة.
                          </td>
                        </tr>
                      ) : (
                        filteredInmates
                          .filter((i) => i.status === 'مرحلة الترحيل' || i.work_willingness === 'لا ترغب بالعمل')
                          .map((item) => (
                            <tr key={item.id} className="hover:bg-[#ffffff]">
                              <td className="p-3 font-mono font-bold text-[#141414]">{item.id}</td>
                              <td className="p-3 font-bold text-[#141414]">{item.maid_name}</td>
                              <td className="p-3 text-[#141414]">{item.nationality}</td>
                              <td className="p-3 font-mono text-[#707070]">{item.passport}</td>
                              <td className="p-3 text-[#707070] font-semibold">
                                {(item as Record<string, any>).exit_visa_status || 'غير مسجل'}
                              </td>
                              <td className="p-3 font-mono text-[#707070]">
                                {(item as Record<string, any>).flight_number || 'غير مسجل'}
                              </td>
                              <td className="p-3 text-[#707070]">
                                {(item as Record<string, any>).departure_airport || 'غير مسجل'}
                              </td>
                              <td className="p-3">
                                <Badge text="مرحلة الترحيل" type="danger" />
                              </td>
                              <td className="p-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateStatus(item, 'تم الترحيل')}
                                  className="px-2.5 py-1 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] text-[#141414] hover:bg-[#262626] hover:text-[#141414] text-[11px] font-bold transition-all cursor-pointer"
                                >
                                  تأكيد المغادرة والترحيل
                                </button>
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              DEPARTMENT 8: BRANCHES NETWORK
             ========================================================================= */}
          {activeDepartment === 'branches' && (
            <div className="space-y-6">
              <div className="bg-white p-5 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">شبكة فروع ومقرات مراكز الإيواء بالمملكة</h2>
                  <p className="text-xs text-[#707070] m-0 mt-1">
                    المراكز المعتمدة والمرخصة من وزارة الموارد البشرية للتسكين المؤقت والإعاشة لشركات المجموعة
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPlaceModal(true)}
                  className="btn-pill-dark px-4 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 ml-1" />
                  <span>+ إضافة مقر إيواء</span>
                </button>
              </div>

              {places.length === 0 ? (
                <div className="p-10 text-center bg-white rounded-2xl border border-[#e0e0e0] space-y-2">
                  <MapPin className="w-7 h-7 text-[#707070] mx-auto" />
                  <p className="text-sm font-bold text-[#141414] m-0">لا توجد مقرات أو فروع إيواء مسجلة حالياً</p>
                  <p className="text-xs text-[#707070] m-0">أضف المقر الفعلي وتراخيصه وسعته الاستيعابية من زر «+ إضافة مقر إيواء».</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {places.map((branch) => {
                    const currentOcc = inmates.filter(
                      (it) => it.status === 'داخل الإيواء' && (it.shelter_location || '').trim() === branch.name.trim()
                    ).length;
                    return (
                      <div key={branch.id} className="p-5 bg-white rounded-2xl border border-[#e0e0e0] space-y-3">
                        <div className="flex items-start justify-between">
                          <div>
                            <h3 className="text-sm font-bold text-[#141414] m-0">{branch.name}</h3>
                            <p className="text-xs text-[#707070] m-0 mt-0.5">{branch.city}</p>
                          </div>
                          <Badge text={branch.status} type="success" />
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs text-[#141414] p-3 bg-[#f3f3f3] rounded-xl border border-[#e0e0e0]">
                          <div>
                            <span className="text-[#707070] block text-[10.5px]">السعة القصوى:</span>
                            <span className="font-bold text-[#141414]">{branch.capacity} سرير</span>
                          </div>
                          <div>
                            <span className="text-[#707070] block text-[10.5px]">الإشغال الفعلي:</span>
                            <span className="font-bold text-[#141414]">{currentOcc} نزيلة</span>
                          </div>
                          <div>
                            <span className="text-[#707070] block text-[10.5px]">المشرف المسؤول:</span>
                            <span className="font-bold text-[#141414]">{branch.sup || '—'}</span>
                          </div>
                          <div>
                            <span className="text-[#707070] block text-[10.5px]">هاتف المركز:</span>
                            <span className="font-mono text-[#141414]">{branch.phone || '—'}</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-[#707070] pt-2 border-t border-[#f0f0f0]">
                          <span>رقم الترخيص: <span className="font-mono font-bold text-[#141414]">{branch.license || '—'}</span></span>
                          <span className="text-[#141414] font-bold">{branch.status}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* =========================================================================
              DEPARTMENT 9: HRSD COMPLIANCE & 10-FORMAT INSPECTION SUITE
             ========================================================================= */}
          {activeDepartment === 'compliance' && (
            <div className="space-y-6">
              <div className="bg-white p-5 rounded-2xl border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#141414] m-0">مركز الامتثال، التفتيش والتقارير الرسمية</h2>
                  <p className="text-xs text-[#707070] m-0 mt-1">
                    إصدار وتصدير السجلات المعتمدة لجولات التفتيش والرقابة بوزارة الموارد البشرية بـ 10 صيغ رسمية
                  </p>
                </div>
                <ExportDropdown
                  sectionKey="shelter"
                  data={filteredInmates}
                  customTitle={`ملف تفتيش الإيواء الشامل لوزارة الموارد البشرية - ${activeCompany.name}`}
                  buttonLabel="تصدير ملف التفتيش (10 صيغ)"
                />
              </div>

              {/* Compliance Checklist Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[
                  {
                    title: '1. كشف النزيلات اليومي المعتمد',
                    desc: 'يتضمن أرقام الجوازات، الجنسيات، تاريخ الدخول، ورقم العقد بمساند.',
                    hasData: filteredInmates.length > 0,
                    status: filteredInmates.length > 0 ? `${filteredInmates.length} سجل موثق` : 'لا توجد سجلات بعد',
                  },
                  {
                    title: '2. سجل الوجبات والتغذية الثلاث',
                    desc: 'يتضمن كشف توقيعات المشرفة ومطاعم الإعاشة المعتمدة وسجل الوجبات.',
                    hasData: cateringMeals.length > 0,
                    status: cateringMeals.length > 0 ? `${cateringMeals.length} دفعة مسجلة` : 'لا توجد وجبات بعد',
                  },
                  {
                    title: '3. سجل العيادة والفحص الطبي المخبري',
                    desc: 'يشمل كشف الحرارة، الضغط، فحص الأمراض السارية، وإجراءات العزل.',
                    hasData: medicalChecks.length > 0,
                    status: medicalChecks.length > 0 ? `${medicalChecks.length} فحص موثق` : 'لا توجد فحوصات بعد',
                  },
                  {
                    title: '4. سجل مقرات الإيواء والتراخيص',
                    desc: 'توثيق المقرات المعتمدة والسعة الاستيعابية وتراخيص الجهات المختصة.',
                    hasData: places.length > 0,
                    status: places.length > 0 ? `${places.length} مقر مسجل` : 'لا توجد مقرات بعد',
                  },
                  {
                    title: '5. وثائق الترحيل والخروج النهائي',
                    desc: 'تأشيرات الخروج النهائي الصادرة من الجوازات وحجوزات التذاكر.',
                    hasData: sidebarStats.deportationCount > 0,
                    status: sidebarStats.deportationCount > 0 ? `${sidebarStats.deportationCount} حالة ترحيل` : 'لا توجد حالات ترحيل',
                  },
                  {
                    title: '6. محاضر الغرف والتعقيم الدوري',
                    desc: 'حالة الغرف والأسرة الشاغرة وسجل جاهزيتها للاستقبال.',
                    hasData: rooms.length > 0,
                    status: rooms.length > 0 ? `${rooms.length} غرفة مسجلة` : 'لا توجد غرف بعد',
                  },
                ].map((card) => (
                  <div key={card.title} className="p-5 bg-white rounded-2xl border border-[#e0e0e0] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#141414] text-xs">{card.title}</span>
                      <Badge text={card.status} type={card.hasData ? 'success' : 'warning'} />
                    </div>
                    <p className="text-xs text-[#707070] leading-relaxed m-0">{card.desc}</p>
                    <div className="pt-2 border-t border-[#f0f0f0] flex items-center justify-between">
                      <ExportDropdown
                        sectionKey="shelter"
                        data={filteredInmates}
                        customTitle={card.title}
                        buttonLabel="طباعة / تصدير"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
      </div>

      {/* =========================================================================
          MODALS: CHECKIN, ROOM, MEAL, CLINIC
         ========================================================================= */}

      {/* 1. Inmate Checkin Modal */}
      {showCheckinModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowCheckinModal(false)} className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg bg-white rounded-[24px] border border-[#e0e0e0] text-[#141414] max-h-[90vh] overflow-y-auto">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Hotel className="w-4 h-4 text-[#141414]" />
                <h3 className="font-bold text-sm text-[#141414] m-0">تسكين نزيلة جديدة بمركز الإيواء</h3>
              </div>
              <button
                type="button"
                aria-label="إغلاق نافذة تسكين نزيلة جديدة"
                onClick={() => setShowCheckinModal(false)}
                className="text-[#707070] hover:text-[#141414] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCheckin} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">اسم العاملة / النزيلة *</label>
                <input
                  type="text"
                  required
                  aria-label="اسم العاملة أو النزيلة"
                  placeholder="الاسم الرباعي للعاملة..."
                  value={checkinForm.maid_name}
                  onChange={(e) => setCheckinForm({ ...checkinForm, maid_name: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">الجنسية *</label>
                  <select
                    aria-label="الجنسية"
                    value={checkinForm.nationality}
                    onChange={(e) => setCheckinForm({ ...checkinForm, nationality: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  >
                    <option value="الفلبين">الفلبين</option>
                    <option value="إندونيسيا">إندونيسيا</option>
                    <option value="إثيوبيا">إثيوبيا</option>
                    <option value="أوغندا">أوغندا</option>
                    <option value="كينيا">كينيا</option>
                    <option value="سريلانكا">سريلانكا</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">رقم الجواز *</label>
                  <input
                    type="text"
                    required
                    aria-label="رقم الجواز"
                    placeholder="مثال: PH982341..."
                    value={checkinForm.passport}
                    onChange={(e) => setCheckinForm({ ...checkinForm, passport: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">مركز / فرع الإيواء المحدد *</label>
                <input
                  type="text"
                  required
                  list="portal-checkin-places-list"
                  aria-label="مركز أو فرع الإيواء المحدد"
                  placeholder="أدخل اسم مقر الإيواء الفعلي..."
                  value={checkinForm.shelter_location}
                  onChange={(e) => setCheckinForm({ ...checkinForm, shelter_location: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                />
                <datalist id="portal-checkin-places-list">
                  {places.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">الرغبة في العمل</label>
                  <select
                    aria-label="الرغبة في العمل"
                    value={checkinForm.work_willingness}
                    onChange={(e) => setCheckinForm({ ...checkinForm, work_willingness: e.target.value as any })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  >
                    <option value="ترغب بالعمل">ترغب بالعمل (متاح للتنازل)</option>
                    <option value="لا ترغب بالعمل">لا ترغب بالعمل (ترحيل)</option>
                    <option value="غير محدد">قيد التقييم والدراسة</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">اسم العميل / المستفيد</label>
                  <input
                    type="text"
                    aria-label="اسم العميل أو المستفيد"
                    placeholder="اختياري..."
                    value={checkinForm.client_name}
                    onChange={(e) => setCheckinForm({ ...checkinForm, client_name: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#f0f0f0] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCheckinModal(false)}
                  className="px-4 py-2 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#141414] text-white font-bold text-xs cursor-pointer"
                >
                  تأكيد التسكين
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Room Modal */}
      {showRoomModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowRoomModal(false)} className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] text-[#141414] max-h-[90vh] overflow-y-auto">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#141414] m-0">إضافة غرفة / مهجع إيواء جديد</h3>
              <button
                type="button"
                aria-label="إغلاق نافذة إضافة غرفة"
                onClick={() => setShowRoomModal(false)}
                className="text-[#707070] hover:text-[#141414] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateRoom} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">اسم الغرفة أو المهجع *</label>
                <input
                  type="text"
                  required
                  aria-label="اسم الغرفة أو المهجع"
                  placeholder="مثال: جناح د - غرفة 401"
                  value={roomForm.room}
                  onChange={(e) => setRoomForm({ ...roomForm, room: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">عدد الأسرة *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    aria-label="عدد الأسرة"
                    placeholder="مثال: 4"
                    value={roomForm.totalBeds}
                    onChange={(e) => setRoomForm({ ...roomForm, totalBeds: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">تخصيص النزيلات</label>
                  <input
                    type="text"
                    aria-label="تخصيص النزيلات"
                    placeholder="مثال: إقامة عامة / عزل صحي"
                    value={roomForm.type}
                    onChange={(e) => setRoomForm({ ...roomForm, type: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#f0f0f0] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRoomModal(false)}
                  className="px-4 py-2 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#141414] text-white font-bold text-xs cursor-pointer"
                >
                  حفظ الغرفة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Meal Modal */}
      {showMealModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowMealModal(false)} className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] text-[#141414] max-h-[90vh] overflow-y-auto">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#141414] m-0">تسجيل وجبة جماعية وإعاشة</h3>
              <button
                type="button"
                aria-label="إغلاق نافذة تسجيل وجبة"
                onClick={() => setShowMealModal(false)}
                className="text-[#707070] hover:text-[#141414] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateMeal} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">مقر الإيواء *</label>
                <input
                  type="text"
                  required
                  list="portal-meal-places-list"
                  aria-label="مقر الإيواء"
                  placeholder="اسم مقر الإيواء الفعلي..."
                  value={mealForm.place}
                  onChange={(e) => setMealForm({ ...mealForm, place: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                />
                <datalist id="portal-meal-places-list">
                  {places.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">نوع الوجبة</label>
                  <select
                    aria-label="نوع الوجبة"
                    value={mealForm.meal}
                    onChange={(e) => setMealForm({ ...mealForm, meal: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  >
                    <option value="وجبة إفطار">وجبة إفطار</option>
                    <option value="وجبة غداء">وجبة غداء</option>
                    <option value="وجبة عشاء">وجبة عشاء</option>
                    <option value="وجبة إضافية / فواكه">وجبة إضافية / فواكه</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">عدد الوجبات *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    aria-label="عدد الوجبات"
                    placeholder="0"
                    value={mealForm.count}
                    onChange={(e) => setMealForm({ ...mealForm, count: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">المطعم / متعهد الإعاشة</label>
                <input
                  type="text"
                  aria-label="المطعم أو متعهد الإعاشة"
                  placeholder="اسم متعهد الإعاشة الفعلي..."
                  value={mealForm.vendor}
                  onChange={(e) => setMealForm({ ...mealForm, vendor: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">التكلفة (⃁)</label>
                  <input
                    type="number"
                    min="0"
                    aria-label="التكلفة بالريال"
                    placeholder="0"
                    value={mealForm.cost}
                    onChange={(e) => setMealForm({ ...mealForm, cost: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">المشرف المستلم</label>
                  <input
                    type="text"
                    aria-label="المشرف المستلم"
                    placeholder="اسم المشرف..."
                    value={mealForm.sup}
                    onChange={(e) => setMealForm({ ...mealForm, sup: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#f0f0f0] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowMealModal(false)}
                  className="px-4 py-2 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#141414] text-white font-bold text-xs cursor-pointer"
                >
                  توثيق الوجبة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. Clinic Modal */}
      {showClinicModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowClinicModal(false)} className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] text-[#141414] max-h-[90vh] overflow-y-auto">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#141414] m-0">تسجيل فحص طبي وكشف صحي</h3>
              <button
                type="button"
                aria-label="إغلاق نافذة تسجيل الفحص الطبي"
                onClick={() => setShowClinicModal(false)}
                className="text-[#707070] hover:text-[#141414] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateClinic} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">اسم النزيلة *</label>
                <input
                  type="text"
                  required
                  aria-label="اسم النزيلة"
                  placeholder="اسم العاملة..."
                  value={clinicForm.inmate_name}
                  onChange={(e) => setClinicForm({ ...clinicForm, inmate_name: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">نوع الكشف</label>
                  <select
                    aria-label="نوع الكشف الطبي"
                    value={clinicForm.check_type}
                    onChange={(e) => setClinicForm({ ...clinicForm, check_type: e.target.value as any })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  >
                    <option value="فحص وصول أولي">فحص وصول أولي</option>
                    <option value="متابعة دورية">متابعة دورية</option>
                    <option value="عزل صحي">عزل صحي</option>
                    <option value="كشف طارئ">كشف طارئ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">النتيجة الطبية</label>
                  <select
                    aria-label="النتيجة الطبية"
                    value={clinicForm.result}
                    onChange={(e) => setClinicForm({ ...clinicForm, result: e.target.value as any })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  >
                    <option value="سليم ولائق صحياً">سليم ولائق صحياً</option>
                    <option value="يحتاج راحة وأدوية">يحتاج راحة وأدوية</option>
                    <option value="عزل صحي مؤقت">عزل صحي مؤقت</option>
                    <option value="محال لمستشفى">محال لمستشفى</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">الحرارة</label>
                  <input
                    type="text"
                    aria-label="درجة الحرارة"
                    placeholder="مثال: 36.8°C"
                    value={clinicForm.temperature}
                    onChange={(e) => setClinicForm({ ...clinicForm, temperature: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">ضغط الدم</label>
                  <input
                    type="text"
                    aria-label="ضغط الدم"
                    placeholder="مثال: 120/80"
                    value={clinicForm.blood_pressure}
                    onChange={(e) => setClinicForm({ ...clinicForm, blood_pressure: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">اسم الطبيب / الممرض</label>
                <input
                  type="text"
                  aria-label="اسم الطبيب أو الممرض"
                  placeholder="اسم الفاحص الطبي..."
                  value={clinicForm.nurse_doctor}
                  onChange={(e) => setClinicForm({ ...clinicForm, nurse_doctor: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">ملاحظات الطبيب / الممرضة</label>
                <textarea
                  rows={2}
                  aria-label="ملاحظات الطبيب أو الممرضة"
                  placeholder="تفاصيل الفحص والتوصيات الطبية..."
                  value={clinicForm.notes}
                  onChange={(e) => setClinicForm({ ...clinicForm, notes: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414]"
                />
              </div>

              <div className="pt-3 border-t border-[#f0f0f0] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowClinicModal(false)}
                  className="px-4 py-2 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#141414] text-white font-bold text-xs cursor-pointer"
                >
                  حفظ التقرير الطبي
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. Add Shelter Place Modal */}
      {showPlaceModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowPlaceModal(false)} className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] text-[#141414] max-h-[90vh] overflow-y-auto">
            <div className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#141414] m-0">إضافة مقر أو فرع إيواء جديد</h3>
              <button
                type="button"
                aria-label="إغلاق نافذة إضافة مقر إيواء"
                onClick={() => setShowPlaceModal(false)}
                className="text-[#707070] hover:text-[#141414] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePlace} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">اسم المقر أو الفرع *</label>
                <input
                  type="text"
                  required
                  aria-label="اسم المقر أو الفرع"
                  placeholder="اسم مقر الإيواء الفعلي..."
                  value={placeForm.name}
                  onChange={(e) => setPlaceForm({ ...placeForm, name: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">المدينة / العنوان *</label>
                  <input
                    type="text"
                    required
                    aria-label="المدينة والعنوان"
                    placeholder="المدينة والحي..."
                    value={placeForm.city}
                    onChange={(e) => setPlaceForm({ ...placeForm, city: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">السعة القصوى (سرير) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    aria-label="السعة القصوى"
                    placeholder="0"
                    value={placeForm.capacity}
                    onChange={(e) => setPlaceForm({ ...placeForm, capacity: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">المشرف المسؤول</label>
                  <input
                    type="text"
                    aria-label="المشرف المسؤول"
                    placeholder="اسم المشرف..."
                    value={placeForm.sup}
                    onChange={(e) => setPlaceForm({ ...placeForm, sup: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#707070] mb-1">هاتف المركز</label>
                  <input
                    type="text"
                    aria-label="هاتف المركز"
                    placeholder="011..."
                    value={placeForm.phone}
                    onChange={(e) => setPlaceForm({ ...placeForm, phone: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#707070] mb-1">رقم الترخيص الوزاري</label>
                <input
                  type="text"
                  aria-label="رقم الترخيص"
                  placeholder="رقم ترخيص HRSD..."
                  value={placeForm.license}
                  onChange={(e) => setPlaceForm({ ...placeForm, license: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono"
                />
              </div>
              <div className="pt-3 border-t border-[#f0f0f0] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPlaceModal(false)}
                  className="px-4 py-2 rounded-full border border-[#e0e0e0] bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#141414] text-white font-bold text-xs cursor-pointer"
                >
                  حفظ المقر
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

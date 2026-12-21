import React, { useState, useEffect, useMemo } from 'react';
import { Badge } from '../components/ui/Badge';
import { exportData } from '../services/exportService';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { useShelterRecords, useTableMutation } from '../hooks/queries/useErpQueries';
import { useCompany } from '../contexts/CompanyContext';
import { useAppStore } from '../stores/appStore';
import { realErpDataStore } from '../services/realErpDataStore';
import { authService } from '../services/authService';
import { cryptoRandomInt } from '../utils/securitySanitizers';
import { Hotel, Plus, FileSpreadsheet, FileText, Search, Utensils, X, Trash2, Bed, CheckCircle2, Building2, MapPin, Bell, Volume2 } from 'lucide-react';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { AlertsSoundControlModal } from '../components/common/AlertsSoundControlModal';
import { runLiveOperationsSmartRadar } from '../services/operationsSmartAlertsRadar';

export interface ShelterRecordItem {
  id: string;
  company_id: string;
  maid_name: string;
  nationality: string;
  passport: string;
  client_name?: string;
  contract_ref?: string;
  shelter_location: string;
  days_in_shelter: number;
  catering_meals_count: number;
  work_willingness: 'ترغب بالعمل' | 'لا ترغب بالعمل' | 'غير محدد';
  status: 'داخل الإيواء' | 'متاح للنقل' | 'مرحلة الترحيل' | 'خارج الإيواء' | 'تم الترحيل';
  created_at: string;
}

export interface ShelterRoom {
  id: string;
  room: string;
  beds: string;
  totalBeds: number;
  occupied: number;
  status: string;
  type: string;
  clean: string;
}

export interface ShelterCateringMeal {
  id: string;
  date: string;
  place: string;
  meal: string;
  count: number;
  vendor: string;
  cost: number;
  sup: string;
  status: string;
}

export interface ShelterPlace {
  id: string;
  name: string;
  city: string;
  capacity: number;
  sup: string;
  phone: string;
  license: string;
  status: string;
}

const DEFAULT_MOCK_SHELTER: ShelterRecordItem[] = [];

const INITIAL_ROOMS: ShelterRoom[] = [];

const INITIAL_CATERING: ShelterCateringMeal[] = [];

const INITIAL_PLACES: ShelterPlace[] = [];

export const ShelterPage: React.FC = () => {
  const { activeCompanyId, activeCompany } = useCompany();
  const { data: rawShelter = [], isLoading } = useShelterRecords();
  const { createItem, updateItem, deleteItem } = useTableMutation('shelter_records');
  const { addNotification } = useAppStore();

  const shelterItems: ShelterRecordItem[] = rawShelter.length > 0 ? (rawShelter as ShelterRecordItem[]) : DEFAULT_MOCK_SHELTER;

  const storeActiveTab = useAppStore(state => state.activeTab);

  const getMappedTab = (tabKey: string): string => {
    switch (tabKey) {
      case 'inside-shelter': return 'inside';
      case 'outside-shelter': return 'outside';
      case 'available-transfer': return 'transfer';
      case 'deportation-stage': return 'deportation';
      case 'room-management': return 'rooms';
      case 'food-catering': return 'catering';
      case 'shelter-places': return 'places';
      default: return 'all';
    }
  };

  const [activeSubTab, setActiveSubTab] = useState<string>(() => getMappedTab(storeActiveTab));

  useEffect(() => {
    setActiveSubTab(getMappedTab(storeActiveTab));
    if (storeActiveTab === 'create-shelter') {
      setShowAddModal(true);
    }
  }, [storeActiveTab]);

  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(() => storeActiveTab === 'create-shelter');

  const currentUserName = authService.getCurrentUser()?.full_name || '';

  // Rooms, Catering and Places Real Database State
  const [rooms, setRooms] = useState<ShelterRoom[]>([]);
  const [cateringMeals, setCateringMeals] = useState<ShelterCateringMeal[]>([]);
  const [places, setPlaces] = useState<ShelterPlace[]>([]);

  // Modals
  const [showAddRoomModal, setShowAddRoomModal] = useState(false);
  const [showCheckinModal, setShowCheckinModal] = useState(false);
  const [selectedRoomForCheckin, setSelectedRoomForCheckin] = useState<ShelterRoom | null>(null);
  const [showAddMealModal, setShowAddMealModal] = useState(false);
  const [showAddPlaceModal, setShowAddPlaceModal] = useState(false);
  const [showSoundAlertsModal, setShowSoundAlertsModal] = useState(false);

  // Forms
  const [newRoomForm, setNewRoomForm] = useState({
    room: '',
    totalBeds: '',
    type: '',
    clean: 'تم التعقيم'
  });

  const [checkinForm, setCheckinForm] = useState({
    inmateName: '',
    inmatePassport: ''
  });

  const [newMealForm, setNewMealForm] = useState({
    place: '',
    meal: 'وجبة غداء',
    count: '',
    vendor: '',
    cost: '',
    sup: currentUserName
  });

  const [newPlaceForm, setNewPlaceForm] = useState({
    name: '',
    city: '',
    capacity: '',
    sup: currentUserName,
    phone: '',
    license: '',
    status: 'مرخص ونشط'
  });

  // Add Inmate Form State
  const [maidName, setMaidName] = useState('');
  const [nationality, setNationality] = useState('إثيوبيا');
  const [passport, setPassport] = useState('');
  const [clientName, setClientName] = useState('');
  const [shelterLocation, setShelterLocation] = useState('');
  const [workWillingness, setWorkWillingness] = useState<'ترغب بالعمل' | 'لا ترغب بالعمل' | 'غير محدد'>('ترغب بالعمل');

  // Load Rooms, Catering & Places from realErpDataStore
  useEffect(() => {
    realErpDataStore.getRecords<ShelterRoom>('shelter_rooms', INITIAL_ROOMS).then(setRooms);
    realErpDataStore.getRecords<ShelterCateringMeal>('shelter_catering_logs', INITIAL_CATERING).then(setCateringMeals);
    realErpDataStore.getRecords<ShelterPlace>('shelter_places', INITIAL_PLACES).then(setPlaces);
  }, []);

  const handleAddShelter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!maidName.trim() || !passport.trim() || !shelterLocation.trim()) return;

    const companyCode = activeCompanyId !== 'all' ? activeCompanyId : 'SAF';
    const newRecord: Partial<ShelterRecordItem> = {
      id: `SH-${new Date().getFullYear()}-${cryptoRandomInt(1000, 9999)}`,
      company_id: companyCode,
      maid_name: maidName.trim(),
      nationality,
      passport: passport.trim(),
      client_name: clientName.trim() || undefined,
      shelter_location: shelterLocation.trim(),
      days_in_shelter: 0,
      catering_meals_count: 0,
      work_willingness: workWillingness,
      status: 'داخل الإيواء',
      created_at: new Date().toISOString(),
    };

    await createItem.mutateAsync(newRecord);
    addNotification({
      title: 'تسجيل نزيلة جديدة',
      message: `تم تسكين العاملة (${maidName}) بمركز الإيواء بنجاح.`,
      type: 'success',
    });

    setShowAddModal(false);
    setMaidName('');
    setPassport('');
    setClientName('');
    setShelterLocation('');
  };

  // Add Room Handler
  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalBeds = Number(newRoomForm.totalBeds);
    if (!newRoomForm.room.trim() || !Number.isFinite(totalBeds) || totalBeds <= 0) return;

    const roomRecord: ShelterRoom = {
      id: `RM-${Date.now().toString().slice(-4)}`,
      room: newRoomForm.room.trim(),
      beds: `${totalBeds} أسرة`,
      totalBeds,
      occupied: 0,
      status: `شاغر بالكامل (متاح ${totalBeds} أسرة)`,
      type: newRoomForm.type.trim() || 'إقامة عامة',
      clean: newRoomForm.clean
    };

    const updated = await realErpDataStore.addRecord<ShelterRoom>('shelter_rooms', roomRecord, INITIAL_ROOMS);
    setRooms(updated);
    setShowAddRoomModal(false);
    setNewRoomForm({ room: '', totalBeds: '', type: '', clean: 'تم التعقيم' });

    addNotification({
      title: 'إضافة غرفة إيواء',
      message: `تم تسجيل (${roomRecord.room}) بسعة (${totalBeds} أسرة) بنجاح.`,
      type: 'success',
    });
  };

  // Checkin Inmate to Room
  const handleConfirmCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoomForCheckin || !checkinForm.inmateName.trim()) return;
    if (selectedRoomForCheckin.occupied >= selectedRoomForCheckin.totalBeds) return;

    const newOcc = selectedRoomForCheckin.occupied + 1;
    const remaining = selectedRoomForCheckin.totalBeds - newOcc;
    const newStatus = remaining <= 0 ? 'مكتمل الإشغال' : `متاح ${remaining} ${remaining === 1 ? 'سرير' : 'أسرة'}`;

    const updatedRooms = rooms.map(r => r.id === selectedRoomForCheckin.id ? { ...r, occupied: newOcc, status: newStatus } : r);
    setRooms(updatedRooms);
    await realErpDataStore.saveRecords('shelter_rooms', updatedRooms);

    const inmateDisplayName = checkinForm.inmateName.trim();
    setShowCheckinModal(false);
    setSelectedRoomForCheckin(null);
    setCheckinForm({ inmateName: '', inmatePassport: '' });

    addNotification({
      title: 'تسكين نزيلة في الغرفة',
      message: `تم تسكين النزيلة (${inmateDisplayName}) في (${selectedRoomForCheckin.room}) بنجاح. الإشغال الحالي: ${newOcc}/${selectedRoomForCheckin.totalBeds}.`,
      type: 'success',
    });
  };

  // Add Catering Meal Handler
  const handleSaveMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const count = Number(newMealForm.count);
    const cost = Number(newMealForm.cost) || 0;
    if (!newMealForm.place.trim() || !Number.isFinite(count) || count <= 0) return;

    const mealRecord: ShelterCateringMeal = {
      id: `CAT-${Date.now().toString().slice(-4)}`,
      date: new Date().toISOString().slice(0, 10),
      place: newMealForm.place.trim(),
      meal: newMealForm.meal,
      count,
      vendor: newMealForm.vendor.trim(),
      cost,
      sup: newMealForm.sup.trim() || currentUserName,
      status: 'تم الاستلام والتوزيع'
    };

    const updated = await realErpDataStore.addRecord<ShelterCateringMeal>('shelter_catering_logs', mealRecord, INITIAL_CATERING);
    setCateringMeals(updated);
    setShowAddMealModal(false);
    setNewMealForm({
      place: '',
      meal: 'وجبة غداء',
      count: '',
      vendor: '',
      cost: '',
      sup: currentUserName
    });

    addNotification({
      title: 'تسجيل وجبة جماعية',
      message: `تم توثيق ${mealRecord.meal} لعدد (${count} نزيلة) بـ ${mealRecord.place} بنجاح.`,
      type: 'success',
    });
  };

  // Add Shelter Branch Handler
  const handleSavePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    const capacity = Number(newPlaceForm.capacity);
    if (!newPlaceForm.name.trim() || !newPlaceForm.city.trim() || !Number.isFinite(capacity) || capacity <= 0) return;

    const placeRecord: ShelterPlace = {
      id: `PLC-${Date.now().toString().slice(-4)}`,
      name: newPlaceForm.name.trim(),
      city: newPlaceForm.city.trim(),
      capacity,
      sup: newPlaceForm.sup.trim() || currentUserName,
      phone: newPlaceForm.phone.trim(),
      license: newPlaceForm.license.trim(),
      status: newPlaceForm.status,
    };

    const updated = await realErpDataStore.addRecord<ShelterPlace>('shelter_places', placeRecord, INITIAL_PLACES);
    setPlaces(updated);
    setShowAddPlaceModal(false);
    setNewPlaceForm({
      name: '',
      city: '',
      capacity: '',
      sup: currentUserName,
      phone: '',
      license: '',
      status: 'مرخص ونشط'
    });

    addNotification({
      title: 'إضافة مقر إيواء',
      message: `تم تسجيل مقر (${placeRecord.name}) بسعة (${placeRecord.capacity} سرير) بنجاح.`,
      type: 'success',
    });
  };

  const handleUpdateStatus = async (item: ShelterRecordItem, newStatus: ShelterRecordItem['status']) => {
    await updateItem.mutateAsync({ id: item.id, data: { status: newStatus } });
    addNotification({
      title: 'تحديث حالة النزيلة',
      message: `تم تحديث حالة (${item.maid_name}) إلى (${newStatus}).`,
      type: 'info',
    });
  };

  const handleDeleteShelter = async (item: ShelterRecordItem) => {
    if (confirm(`هل أنت متأكد من حذف سجل النزيلة (${item.maid_name})؟`)) {
      await deleteItem.mutateAsync(item.id);
      addNotification({
        title: 'حذف سجل الإيواء',
        message: `تم حذف ملف (${item.maid_name}) من سجلات الإيواء.`,
        type: 'warning',
      });
    }
  };

  const handleAddMeal = async (item: ShelterRecordItem) => {
    const updatedCount = (item.catering_meals_count || 0) + 1;
    await updateItem.mutateAsync({ id: item.id, data: { catering_meals_count: updatedCount } });
    addNotification({
      title: 'توثيق وجبة غذائية',
      message: `تم تسجيل وجبة إضافية للنزيلة (${item.maid_name}) - الإجمالي: ${updatedCount} وجبة.`,
      type: 'success',
    });
  };

  // Filtered Inmates
  const filteredItems = useMemo(() => {
    return shelterItems.filter((item) => {
      if (activeCompanyId !== 'all' && item.company_id && item.company_id !== activeCompanyId) {
        return false;
      }
      if (activeSubTab === 'inside' && item.status !== 'داخل الإيواء') return false;
      if (activeSubTab === 'outside' && item.status !== 'خارج الإيواء' && item.status !== 'تم الترحيل') return false;
      if (activeSubTab === 'transfer' && item.status !== 'متاح للنقل') return false;
      if (activeSubTab === 'deportation' && item.status !== 'مرحلة الترحيل') return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        item.maid_name.toLowerCase().includes(q) ||
        item.passport.toLowerCase().includes(q) ||
        (item.client_name && item.client_name.toLowerCase().includes(q)) ||
        (item.contract_ref && item.contract_ref.toLowerCase().includes(q))
      );
    });
  }, [shelterItems, activeCompanyId, activeSubTab, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div
        className="card-feature-cinematic"
        style={{
          background: '#141414',
          borderRadius: '16px',
          padding: '28px',
          color: '#ffffff',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12)',
        }}
      >
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3">
            <BusinessIllustration type="shelter-care" size="sm" />
            <div style={{ width: '44px', height: '44px', borderRadius: '9999px', background: 'rgba(255,255,255,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ffffff' }}>
              <Hotel className="w-5 h-5 text-[#141414]" />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
                  {activeCompany ? activeCompany.name : 'مجموعة السليم الموحدة'}
                </span>
                <span className="pill-tag-shade" style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', color: '#ffffff' }}>مجمع الإيواء والرعاية</span>
              </div>
              <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 330, letterSpacing: '-0.02em', color: '#ffffff', margin: 0, fontFamily: 'var(--font-family-display)' }}>
                إدارة مراكز الإيواء، التسكين والإعاشة
              </h1>
              <p className="text-xs text-[#707070] mt-1 font-sans">
                متابعة حركة النزيلات، توزيع الغرف والأسرة، توثيق الإعاشة، وحالات النقل والترحيل مربوطة بقاعدة البيانات
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() =>
                void runLiveOperationsSmartRadar({
                  companyId: activeCompanyId,
                  speakBriefing: true,
                  playChime: true,
                })
              }
              className="button-white-pill"
              style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px' }}
              title="فحص رادار الإيواء وتشغيل الموجز الصوتي الآن"
            >
              <Volume2 className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>موجز رادار الإيواء</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSoundAlertsModal(true)}
              className="button-white-pill"
              style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px' }}
              title="ضبط عتبات أيام الإيواء وإشغال الغرف والنغمات الصوتية"
            >
              <Bell className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>إعدادات التنبيهات والأصوات</span>
            </button>
            <button
              type="button"
              onClick={() => useAppStore.getState().setActiveTab('shelter-suite', 'منظومة مراكز الإيواء المستقلة')}
              className="button-white-pill "
              style={{
                fontSize: '12px',
                padding: '6px 16px',
                minHeight: '38px',
                background: '#141414',
                borderColor: '#141414',
                color: '#ffffff',
              }}
              title="الانتقال إلى واجهة منظومة الإيواء والسكن المستقلة بكامل شاشتها"
            >
              <Hotel className="w-3.5 h-3.5 ml-1 text-white" />
              <span>البوابة المستقلة للإيواء والسكن </span>
            </button>
            <button
              onClick={() => setShowAddModal(true)}
              className="button-white-pill"
              style={{ fontSize: '12px', padding: '6px 16px', minHeight: '38px' }}
            >
              <Plus className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>تسكين نزيلة جديدة</span>
            </button>
            <button
              onClick={() => setShowAddRoomModal(true)}
              className="button-white-pill"
              style={{ fontSize: '12px', padding: '6px 16px', minHeight: '38px' }}
            >
              <Bed className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>+ إضافة غرفة</span>
            </button>
            <ExportDropdown
              sectionKey="shelter"
              data={activeSubTab === 'rooms' ? rooms : activeSubTab === 'catering' ? cateringMeals : filteredItems}
              customTitle="سجل مراكز الإيواء والتسكين والإعاشة"
              variant="outline-dark"
              buttonLabel="تصدير كشوفات الإيواء (10 صيغ)"
            />
          </div>
        </div>
      </div>

      {/* Navigation SubTabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#e0e0e0] pb-3">
        {[
          { id: 'all', label: 'كافة النزيلات', count: shelterItems.length },
          { id: 'inside', label: 'داخل الإيواء', count: shelterItems.filter(i => i.status === 'داخل الإيواء').length },
          { id: 'transfer', label: 'متاح للنقل والتأجير', count: shelterItems.filter(i => i.status === 'متاح للنقل').length },
          { id: 'deportation', label: 'مرحلة الترحيل', count: shelterItems.filter(i => i.status === 'مرحلة الترحيل').length },
          { id: 'rooms', label: `إدارة الغرف والأسرة (${rooms.length})`, count: rooms.length },
          { id: 'catering', label: `التغذية والإعاشة (${cateringMeals.length})`, count: cateringMeals.length },
          { id: 'places', label: 'مقرات الإيواء والفروع', count: places.length },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveSubTab(tab.id)}
            style={{
              padding: '6px 16px',
              borderRadius: '9999px',
              border: '1px solid',
              borderColor: activeSubTab === tab.id ? '#141414' : '#e0e0e0',
              backgroundColor: activeSubTab === tab.id ? '#141414' : '#ffffff',
              color: activeSubTab === tab.id ? '#ffffff' : '#141414',
              fontWeight: activeSubTab === tab.id ? 550 : 420,
              fontSize: '12.5px',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
              whiteSpace: 'nowrap',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <span>{tab.label}</span>
            <span className={activeSubTab === tab.id ? "pill-tag-mint" : "pill-tag-shade"} style={{ fontSize: '10px' }}>
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* 1. Room Management View */}
      {activeSubTab === 'rooms' && (
        <div className="space-y-6">
          <div className="card-pricing" style={{ padding: '24px', borderRadius: '24px', background: '#ffffff' }}>
            <div className="flex items-center justify-between border-b border-[#e0e0e0] pb-4 mb-4 flex-wrap gap-2">
              <div>
                <h2 className="display-sm" style={{ fontSize: '18px', fontWeight: 330, color: '#141414', margin: 0 }}>
                  إدارة غرف الإيواء وتوزيع الأسرة والمهاجع
                </h2>
                <p className="text-xs text-[#707070] mt-1">تتبع الطاقة الاستيعابية، الأسرة المشغولة والشاغرة، ونظافة وتعقيم الغرف</p>
              </div>
              <button
                onClick={() => setShowAddRoomModal(true)}
                className="button-primary-pill"
                style={{ fontSize: '11.5px', padding: '6px 16px', minHeight: '34px' }}
              >
                + إضافة غرفة / جناح
              </button>
            </div>

            {rooms.length === 0 ? (
              <div className="p-10 text-center bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] space-y-2">
                <Bed className="w-7 h-7 text-[#707070] mx-auto" />
                <p className="text-sm font-bold text-[#141414] m-0">لا توجد غرف أو أجنحة مسجلة حالياً</p>
                <p className="text-xs text-[#707070] m-0">أضف الغرف الفعلية وسعتها السريرية من زر «+ إضافة غرفة / جناح» لعرض الإشغال الحقيقي.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {rooms.map((r) => (
                  <div key={r.id} className="p-4 rounded-2xl border border-[#e0e0e0] bg-[#f3f3f3] flex flex-col justify-between hover:border-[#141414] transition-colors">
                    <div>
                      <div className="flex justify-between items-start mb-2">
                        <span className="font-bold text-[#141414] text-sm">{r.room}</span>
                        <Badge text={r.status} type={r.occupied < r.totalBeds ? 'success' : 'danger'} />
                      </div>
                      <p className="text-xs text-[#707070] mb-1">{r.type}</p>
                      <div className="text-xs font-mono font-bold text-[#141414] mb-2">السعة: {r.beds} (مشغول {r.occupied})</div>
                    </div>
                    <div className="pt-2 border-t border-[#e0e0e0] flex justify-between items-center text-[11px]">
                      <span className="text-[#141414] font-semibold">{r.clean}</span>
                      <button
                        onClick={() => {
                          setSelectedRoomForCheckin(r);
                          setShowCheckinModal(true);
                        }}
                        disabled={r.occupied >= r.totalBeds}
                        className="button-outline-on-light disabled:opacity-40 disabled:cursor-not-allowed"
                        style={{ fontSize: '10.5px', padding: '2px 10px', minHeight: '26px' }}
                      >
                        تسكين
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. Food Catering Full View */}
      {activeSubTab === 'catering' && (
        <div className="space-y-6">
          <div className="card-pricing" style={{ padding: '24px', borderRadius: '24px', background: '#ffffff' }}>
            <div className="flex items-center justify-between border-b border-[#e0e0e0] pb-4 mb-4 flex-wrap gap-2">
              <div>
                <h2 className="display-sm" style={{ fontSize: '18px', fontWeight: 330, color: '#141414', margin: 0 }}>
                  سجل التغذية والإعاشة والوجبات اليومية للنزيلات
                </h2>
                <p className="text-xs text-[#707070] mt-1">سجل الوجبات الغذائية الثلاث (فطور، غداء، عشاء) ومراقبة المعايير الصحية</p>
              </div>
              <button
                onClick={() => setShowAddMealModal(true)}
                className="button-primary-pill"
                style={{ fontSize: '11.5px', padding: '6px 16px', minHeight: '34px' }}
              >
                + تسجيل وجبة جماعية
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              {(['وجبة إفطار', 'وجبة غداء', 'وجبة عشاء'] as const).map((mealType) => {
                const todayIso = new Date().toISOString().slice(0, 10);
                const todayLogs = cateringMeals.filter((m) => m.date === todayIso && m.meal.includes(mealType));
                const totalCount = todayLogs.reduce((acc, m) => acc + m.count, 0);
                const latestLog = todayLogs[0];
                return (
                  <div key={mealType} className="p-4 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0]">
                    <span className="text-xs text-[#707070] font-semibold block">{mealType} (اليوم)</span>
                    <span className="text-sm font-bold text-[#141414] block mt-1">
                      {todayLogs.length > 0 ? `تم تسجيل ${totalCount} وجبة` : 'لم يُسجَّل توزيع اليوم'}
                    </span>
                    <span className="text-[11px] text-[#707070]">
                      {latestLog?.vendor ? `المورد: ${latestLog.vendor}` : 'لا توجد دفعة مسجلة بتاريخ اليوم'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3">التاريخ</th>
                    <th className="p-3">مقر الإيواء</th>
                    <th className="p-3">الوجبة</th>
                    <th className="p-3">عدد الوجبات</th>
                    <th className="p-3">المطعم / المورد المعتمد</th>
                    <th className="p-3">التكلفة الإجمالية</th>
                    <th className="p-3">المشرف المسؤول</th>
                    <th className="p-3">حالة الاستلام</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {cateringMeals.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-[#707070]">
                        لا توجد سجلات وجبات مسجلة حالياً — استخدم زر «+ تسجيل وجبة غذائية» لتوثيق التوزيع الفعلي.
                      </td>
                    </tr>
                  ) : (
                    cateringMeals.map((row) => (
                      <tr key={row.id} className="hover:bg-[#f3f3f3]">
                        <td className="p-3 font-mono text-[#141414]">{row.date}</td>
                        <td className="p-3 font-bold text-[#141414]">{row.place}</td>
                        <td className="p-3 font-semibold text-[#141414]">{row.meal}</td>
                        <td className="p-3 font-mono font-bold text-[#141414]">{row.count} وجبة</td>
                        <td className="p-3 text-[#707070]">{row.vendor || '—'}</td>
                        <td className="p-3 font-mono font-bold text-[#141414]">{row.cost.toLocaleString()} ⃁</td>
                        <td className="p-3 text-[#141414]">{row.sup || '—'}</td>
                        <td className="p-3"><Badge text={row.status} type="success" /></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. Shelter Places Full View */}
      {activeSubTab === 'places' && (
        <div className="space-y-6">
          <div className="card-pricing" style={{ padding: '24px', borderRadius: '24px', background: '#ffffff' }}>
            <div className="flex items-center justify-between border-b border-[#e0e0e0] pb-4 mb-4 flex-wrap gap-2">
              <div>
                <h2 className="display-sm" style={{ fontSize: '18px', fontWeight: 330, color: '#141414', margin: 0 }}>
                  مقرات وفروع مراكز الإيواء المعتمدة للمجموعة
                </h2>
                <p className="text-xs text-[#707070] mt-1">المراكز المعتمدة والمرخصة من وزارة الموارد البشرية للتسكين والإعاشة</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddPlaceModal(true)}
                className="button-primary-pill"
                style={{ fontSize: '11.5px', padding: '6px 16px', minHeight: '34px' }}
              >
                + إضافة مقر إيواء
              </button>
            </div>

            {places.length === 0 ? (
              <div className="p-10 text-center bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] space-y-2">
                <Building2 className="w-7 h-7 text-[#707070] mx-auto" />
                <p className="text-sm font-bold text-[#141414] m-0">لا توجد مقرات إيواء مسجلة حالياً</p>
                <p className="text-xs text-[#707070] m-0">سجّل مقرات وفروع الإيواء الفعلية والمرخصة من زر «+ إضافة مقر إيواء» لعرض السعة والإشغال الفعلي.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {places.map((p) => {
                  const occCount = shelterItems.filter(
                    (it) => it.status === 'داخل الإيواء' && it.shelter_location.trim() === p.name.trim()
                  ).length;
                  return (
                    <div key={p.id} className="p-5 rounded-2xl border border-[#e0e0e0] bg-[#f3f3f3] flex flex-col justify-between">
                      <div>
                        <h3 className="font-bold text-[#141414] text-sm mb-1">{p.name}</h3>
                        <p className="text-xs text-[#707070] mb-3">{p.city}</p>
                        <div className="space-y-1.5 text-xs">
                          <div className="flex justify-between"><span className="text-[#707070]">الطاقة الاستيعابية:</span><span className="font-bold text-[#141414]">{p.capacity} سرير</span></div>
                          <div className="flex justify-between"><span className="text-[#707070]">الإشغال الفعلي:</span><span className="font-bold text-[#141414]">{occCount} نزيلة</span></div>
                          <div className="flex justify-between"><span className="text-[#707070]">المشرف:</span><span className="text-[#141414] font-semibold">{p.sup || '—'}</span></div>
                          <div className="flex justify-between"><span className="text-[#707070]">الترخيص:</span><span className="font-mono text-[#707070]">{p.license || '—'}</span></div>
                        </div>
                      </div>
                      <div className="pt-3 border-t border-[#e0e0e0] mt-4 flex justify-between items-center text-xs">
                        <span className="font-mono text-[#707070]">{p.phone || '—'}</span>
                        <Badge text={p.status} type="success" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Table Card */}
      {['all', 'inside', 'transfer', 'deportation'].includes(activeSubTab) && (
        <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
          <div className="p-4 border-b border-[#e0e0e0] bg-white flex items-center justify-between flex-wrap gap-3">
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 absolute right-3 top-3 text-[#707070]" />
              <input
                type="text"
                placeholder="ابحث باسم العاملة، رقم الجواز، أو اسم العميل..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="text-input"
                style={{ width: '100%', height: '36px', minHeight: '36px', borderRadius: '9999px', paddingRight: '36px', fontSize: '12px' }}
              />
            </div>
            <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
              العدد المعروض: {filteredItems.length} نزيلة
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3.5">كود النزيلة / الجواز</th>
                  <th className="p-3.5">اسم العاملة والجنسية</th>
                  <th className="p-3.5">العميل / مرجع العقد</th>
                  <th className="p-3.5">مقر الإيواء</th>
                  <th className="p-3.5">أيام الإقامة والوجبات</th>
                  <th className="p-3.5">الرغبة في العمل</th>
                  <th className="p-3.5">الحالة الحالية</th>
                  <th className="p-3.5 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {isLoading ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[#707070]">
                      جاري استرجاع سجلات الإيواء...
                    </td>
                  </tr>
                ) : filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[#707070]">
                      لا توجد سجلات مطابقة للبحث
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => (
                    <tr key={item.id} className="hover:bg-[#f3f3f3]">
                      <td className="p-3.5">
                        <div className="font-mono font-bold text-[#141414]">{item.id}</div>
                        <div className="text-[11px] font-mono text-[#707070]">{item.passport}</div>
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2.5">
                          <CorporateAvatar name={item.maid_name} profession="عاملة منزلية" isCandidate size="sm" />
                          <div>
                            <div className="font-bold text-[#141414]">{item.maid_name}</div>
                            <div className="text-[#707070]">{item.nationality}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5 text-xs">
                        <div className="font-bold text-[#141414]">{item.client_name || 'تسكين عام'}</div>
                        <div className="text-[#707070]">{item.contract_ref || 'بدون عقد'}</div>
                      </td>
                      <td className="p-3.5 font-bold text-[#141414]">
                        {item.shelter_location}
                      </td>
                      <td className="p-3.5 text-xs">
                        <div className="font-bold text-[#141414]">{item.days_in_shelter} يوم</div>
                        <div className="text-[#141414] font-bold flex items-center gap-1.5 mt-0.5">
                          <span>{item.catering_meals_count} وجبة</span>
                          <button
                            onClick={() => handleAddMeal(item)}
                            className="button-outline-on-light"
                            style={{ padding: '1px 8px', fontSize: '10px', minHeight: '22px' }}
                            title="تسجيل وجبة إضافية"
                          >
                            <Utensils className="w-2.5 h-2.5 ml-1" />
                            <span>+ وجبة</span>
                          </button>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          item.work_willingness === 'ترغب بالعمل' ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]' : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                        }`}>
                          {item.work_willingness}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <Badge
                          text={item.status}
                          type={
                            item.status === 'داخل الإيواء'
                              ? 'info'
                              : item.status === 'متاح للنقل' || item.status === 'خارج الإيواء'
                              ? 'success'
                              : item.status === 'مرحلة الترحيل'
                              ? 'warning'
                              : 'shade'
                          }
                        />
                      </td>
                      <td className="p-3.5 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <select
                            value={item.status}
                            onChange={(e) => handleUpdateStatus(item, e.target.value as any)}
                            className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-1 px-2.5 text-xs font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                          >
                            <option value="داخل الإيواء">داخل الإيواء</option>
                            <option value="متاح للنقل">متاح للنقل</option>
                            <option value="مرحلة الترحيل">مرحلة الترحيل</option>
                            <option value="خارج الإيواء">خارج الإيواء (تسليم)</option>
                            <option value="تم الترحيل">تم الترحيل</option>
                          </select>
                          <button
                            onClick={() => handleDeleteShelter(item)}
                            className="p-1 rounded-full hover:bg-[#f3f3f3] text-[#707070] hover:text-[#141414] transition-colors"
                            title="حذف السجل"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
      )}

      {/* MODAL: Add Room */}
      {showAddRoomModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowAddRoomModal(false)} className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] font-sans max-h-[90vh] overflow-y-auto">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-base text-[#141414] flex items-center gap-2">
                <Bed className="w-4 h-4 text-[#141414]" />
                <span>إضافة غرفة / جناح إيواء جديد</span>
              </h3>
              <button onClick={() => setShowAddRoomModal(false)} className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#262626] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRoom} className="p-6 space-y-4 bg-white text-[#141414]">
              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">اسم الجناح / الغرفة *</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: جناح د - غرفة 401"
                  value={newRoomForm.room}
                  onChange={(e) => setNewRoomForm({ ...newRoomForm, room: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">عدد الأسرة *</label>
                  <input
                  type="number"
                  required
                  min="1"
                  placeholder="مثال: 4"
                  value={newRoomForm.totalBeds}
                  onChange={(e) => setNewRoomForm({ ...newRoomForm, totalBeds: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
                />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">حالة التعقيم</label>
                  <select
                    value={newRoomForm.clean}
                    onChange={(e) => setNewRoomForm({ ...newRoomForm, clean: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  >
                    <option value="تم التعقيم">تم التعقيم</option>
                    <option value="جاهز للاستقبال">جاهز للاستقبال</option>
                    <option value="قيد الصيانة والتعقيم">قيد الصيانة والتعقيم</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">التصنيف أو الفئة</label>
                <input
                  type="text"
                  placeholder="مثال: نزيلات الفلبين / غرف عزل"
                  value={newRoomForm.type}
                  onChange={(e) => setNewRoomForm({ ...newRoomForm, type: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddRoomModal(false)}
                  className="button-outline-on-light"
                  style={{ minHeight: '36px', padding: '6px 16px', fontSize: '13px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ minHeight: '36px', padding: '6px 20px', fontSize: '13px' }}
                >
                  حفظ الغرفة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Checkin to Room */}
      {showCheckinModal && selectedRoomForCheckin && (
        <div role="dialog" aria-modal="true" onClick={() => setShowCheckinModal(false)} className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] font-sans max-h-[90vh] overflow-y-auto">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-base text-[#141414] flex items-center gap-2">
                <Hotel className="w-4 h-4 text-[#141414]" />
                <span>تسكين في ({selectedRoomForCheckin.room})</span>
              </h3>
              <button onClick={() => setShowCheckinModal(false)} className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#262626] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmCheckin} className="p-6 space-y-4 bg-white text-[#141414]">
              <div className="p-3 bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] text-xs">
                <span className="text-[#707070] block">الغرفة المختارة:</span>
                <span className="font-bold text-[#141414] block mt-0.5">{selectedRoomForCheckin.room} - {selectedRoomForCheckin.type}</span>
                <span className="text-[#141414] font-mono font-bold mt-1 block">
                  السعة: {selectedRoomForCheckin.beds} (المشغول حالياً: {selectedRoomForCheckin.occupied})
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">اسم النزيلة المراد تسكينها *</label>
                {shelterItems.length > 0 ? (
                  <select
                    value={checkinForm.inmateName}
                    onChange={(e) => setCheckinForm({ ...checkinForm, inmateName: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                    required
                  >
                    <option value="">-- اختر نزيلة من السجل --</option>
                    {shelterItems.map(it => (
                      <option key={it.id} value={it.maid_name}>{it.maid_name} ({it.nationality}) - {it.passport}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    placeholder="اسم النزيلة..."
                    value={checkinForm.inmateName}
                    onChange={(e) => setCheckinForm({ ...checkinForm, inmateName: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowCheckinModal(false)}
                  className="button-outline-on-light"
                  style={{ minHeight: '36px', padding: '6px 16px', fontSize: '13px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ minHeight: '36px', padding: '6px 20px', fontSize: '13px' }}
                >
                  تأكيد التسكين في الغرفة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Add Catering Meal */}
      {showAddMealModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowAddMealModal(false)} className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] font-sans max-h-[90vh] overflow-y-auto">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-base text-[#141414] flex items-center gap-2">
                <Utensils className="w-4 h-4 text-[#141414]" />
                <span>تسجيل وجبة غذائية جماعية</span>
              </h3>
              <button onClick={() => setShowAddMealModal(false)} className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#262626] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMeal} className="p-6 space-y-4 bg-white text-[#141414]">
              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">نوع الوجبة *</label>
                <select
                  value={newMealForm.meal}
                  onChange={(e) => setNewMealForm({ ...newMealForm, meal: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option value="وجبة إفطار">وجبة إفطار (07:30 AM)</option>
                  <option value="وجبة غداء">وجبة غداء (01:30 PM)</option>
                  <option value="وجبة عشاء">وجبة عشاء (08:00 PM)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">مقر الإيواء *</label>
                  <input
                    type="text"
                    required
                    list="shelter-meal-places-list"
                    placeholder="اسم مقر الإيواء الفعلي..."
                    value={newMealForm.place}
                    onChange={(e) => setNewMealForm({ ...newMealForm, place: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                  <datalist id="shelter-meal-places-list">
                    {places.map((p) => (
                      <option key={p.id} value={p.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">عدد الوجبات *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="0"
                    value={newMealForm.count}
                    onChange={(e) => setNewMealForm({ ...newMealForm, count: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">المورد / المطعم</label>
                  <input
                    type="text"
                    placeholder="اسم المورد أو المطعم..."
                    value={newMealForm.vendor}
                    onChange={(e) => setNewMealForm({ ...newMealForm, vendor: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">التكلفة (⃁)</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={newMealForm.cost}
                    onChange={(e) => setNewMealForm({ ...newMealForm, cost: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">المشرف المسؤول المستلم</label>
                <input
                  type="text"
                  placeholder="اسم المشرف المسؤول..."
                  value={newMealForm.sup}
                  onChange={(e) => setNewMealForm({ ...newMealForm, sup: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddMealModal(false)}
                  className="button-outline-on-light"
                  style={{ minHeight: '36px', padding: '6px 16px', fontSize: '13px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ minHeight: '36px', padding: '6px 20px', fontSize: '13px' }}
                >
                  توثيق الوجبة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Inmate Modal */}
      {showAddModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowAddModal(false)} className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] font-sans max-h-[90vh] overflow-y-auto">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-base text-[#141414] flex items-center gap-2">
                <Hotel className="w-4 h-4 text-[#141414]" />
                <span>تسكين عاملة جديدة بمركز الإيواء</span>
              </h3>
              <button onClick={() => setShowAddModal(false)} className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#262626] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddShelter} className="p-6 space-y-4 bg-white text-[#141414]">
              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">اسم العاملة بالكامل *</label>
                <input
                  type="text"
                  value={maidName}
                  onChange={(e) => setMaidName(e.target.value)}
                  placeholder="اسم العاملة حسب الجواز..."
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">الجنسية *</label>
                  <select
                    value={nationality}
                    onChange={(e) => setNationality(e.target.value)}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  >
                    <option>إثيوبيا</option>
                    <option>الفلبين</option>
                    <option>إندونيسيا</option>
                    <option>أوغندا</option>
                    <option>كينيا</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">رقم جواز السفر *</label>
                  <input
                    type="text"
                    value={passport}
                    onChange={(e) => setPassport(e.target.value)}
                    placeholder="Passport..."
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono font-bold focus:border-[#141414] focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">مقر مركز الإيواء *</label>
                <input
                  type="text"
                  required
                  list="shelter-inmate-places-list"
                  placeholder="أدخل اسم مقر الإيواء الفعلي..."
                  value={shelterLocation}
                  onChange={(e) => setShelterLocation(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
                <datalist id="shelter-inmate-places-list">
                  {places.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">الرغبة في العمل</label>
                <select
                  value={workWillingness}
                  onChange={(e) => setWorkWillingness(e.target.value as any)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option value="ترغب بالعمل">ترغب بالعمل (متاحة لنقل الكفالة والتأجير)</option>
                  <option value="لا ترغب بالعمل">لا ترغب بالعمل (مرحلة الترحيل)</option>
                  <option value="غير محدد">غير محدد (تحت الفحص)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="button-outline-on-light"
                  style={{ minHeight: '36px', padding: '6px 16px', fontSize: '13px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ minHeight: '36px', padding: '6px 20px', fontSize: '13px' }}
                >
                  تأكيد التسكين
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Shelter Place Modal */}
      {showAddPlaceModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowAddPlaceModal(false)} className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] font-sans max-h-[90vh] overflow-y-auto">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-base text-[#141414] flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#141414]" />
                <span>إضافة مقر أو فرع إيواء معتمد</span>
              </h3>
              <button onClick={() => setShowAddPlaceModal(false)} className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#e0e0e0] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePlace} className="p-6 space-y-4 bg-white text-[#141414]">
              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">اسم المقر أو الفرع *</label>
                <input
                  type="text"
                  required
                  placeholder="اسم مقر الإيواء الفعلي..."
                  value={newPlaceForm.name}
                  onChange={(e) => setNewPlaceForm({ ...newPlaceForm, name: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">المدينة / الموقع *</label>
                  <input
                    type="text"
                    required
                    placeholder="المدينة والحي..."
                    value={newPlaceForm.city}
                    onChange={(e) => setNewPlaceForm({ ...newPlaceForm, city: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">الطاقة الاستيعابية (سرير) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="0"
                    value={newPlaceForm.capacity}
                    onChange={(e) => setNewPlaceForm({ ...newPlaceForm, capacity: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">المشرف المسؤول</label>
                  <input
                    type="text"
                    placeholder="اسم المشرف..."
                    value={newPlaceForm.sup}
                    onChange={(e) => setNewPlaceForm({ ...newPlaceForm, sup: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">هاتف التواصل</label>
                  <input
                    type="text"
                    placeholder="011..."
                    value={newPlaceForm.phone}
                    onChange={(e) => setNewPlaceForm({ ...newPlaceForm, phone: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">رقم الترخيص الوزاري</label>
                <input
                  type="text"
                  placeholder="رقم ترخيص HRSD..."
                  value={newPlaceForm.license}
                  onChange={(e) => setNewPlaceForm({ ...newPlaceForm, license: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddPlaceModal(false)}
                  className="button-outline-on-light"
                  style={{ minHeight: '36px', padding: '6px 16px', fontSize: '13px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ minHeight: '36px', padding: '6px 20px', fontSize: '13px' }}
                >
                  حفظ المقر
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AlertsSoundControlModal
        isOpen={showSoundAlertsModal}
        onClose={() => setShowSoundAlertsModal(false)}
      />
    </div>
  );
};

export default ShelterPage;

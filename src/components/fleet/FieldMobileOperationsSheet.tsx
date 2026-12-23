import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  PlaneLanding,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import {
  fleetAndMovementService,
  INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED,
  type ArrivalFlightMatrixRow,
  type WorkerMovementScheduleRecord,
} from '../../services/fleetAndMovementService';
import { realErpDataStore } from '../../services/realErpDataStore';
import { authService } from '../../services/authService';
import { notificationPopupEngine } from '../../services/notificationPopupEngine';

export const OPEN_FIELD_MOBILE_SHEET_EVENT = 'alsulaim-open-field-mobile-sheet';

function toWhatsAppInternational(phone: string): string {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (digits.startsWith('966')) return digits;
  if (digits.startsWith('05') && digits.length === 10) return `966${digits.slice(1)}`;
  if (digits.startsWith('5') && digits.length === 9) return `966${digits}`;
  return digits || '966547284374';
}

export const FieldMobileOperationsSheet: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [activeView, setActiveView] = useState<'flights' | 'movements'>('flights');
  const [onlyMyAssignments, setOnlyMyAssignments] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flights, setFlights] = useState<ArrivalFlightMatrixRow[]>([]);
  const [schedules, setSchedules] = useState<WorkerMovementScheduleRecord[]>([]);

  const currentUser = authService.getCurrentUser();
  const userEmailLower = (currentUser?.email || '').trim().toLowerCase();
  const isDriverAccount = userEmailLower.includes('.driver@');

  const loadFieldData = useCallback(async () => {
    setLoading(true);
    try {
      const [arrRows, movRows] = await Promise.all([
        fleetAndMovementService.listArrivalMatrix(),
        fleetAndMovementService.listSchedules('all'),
      ]);
      setFlights(arrRows);
      setSchedules(movRows);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const handleOpen = () => {
      setOnlyMyAssignments(isDriverAccount);
      setOpen(true);
    };
    window.addEventListener(OPEN_FIELD_MOBILE_SHEET_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_FIELD_MOBILE_SHEET_EVENT, handleOpen);
  }, [isDriverAccount]);

  useEffect(() => {
    if (open) {
      void loadFieldData();
    }
  }, [open, loadFieldData]);

  if (!open) return null;

  const visibleFlights = flights.filter((f) => {
    if (!onlyMyAssignments || !userEmailLower) return true;
    return (
      String(f.delegate_email || '').toLowerCase() === userEmailLower ||
      (currentUser?.full_name && String(f.delegate_name || '').includes(currentUser.full_name))
    );
  });

  const visibleSchedules = schedules.filter((s) => {
    if (!onlyMyAssignments || !userEmailLower) return true;
    return (
      String(s.driver_email || '').toLowerCase() === userEmailLower ||
      (currentUser?.full_name && String(s.driver_name || '').includes(currentUser.full_name))
    );
  });

  const confirmFlightReception = async (flight: ArrivalFlightMatrixRow) => {
    setBusyId(flight.id);
    try {
      await realErpDataStore.updateRecord<ArrivalFlightMatrixRow>(
        'movement_arrival_flights_matrix',
        flight.id,
        {
          reception_status: 'تم الاستلام من المطار',
          updated_at: new Date().toISOString(),
        },
        INITIAL_ARRIVAL_FLIGHTS_MATRIX_SEED
      );
      window.dispatchEvent(new CustomEvent('erp-data-updated'));
      await loadFieldData();
      notificationPopupEngine.success(
        'تم تأكيد استلام الرحلة بالمطار',
        `تم تحديث حالة الرحلة (${flight.flight_number} - مطار ${flight.airport}) بنجاح.`
      );
    } finally {
      setBusyId(null);
    }
  };

  const confirmMovementDelivery = async (sched: WorkerMovementScheduleRecord) => {
    setBusyId(sched.id);
    try {
      await realErpDataStore.updateRecord<WorkerMovementScheduleRecord>(
        'movement_worker_schedules',
        sched.id,
        {
          status: 'تم التسليم وإغلاق المهمة',
          shelter_prep_status: 'تم التسليم للسائق',
          updated_at: new Date().toISOString(),
        },
        []
      );
      window.dispatchEvent(new CustomEvent('erp-data-updated'));
      await loadFieldData();
      notificationPopupEngine.success(
        'تم تأكيد التسليم وإغلاق أمر الحركة',
        `تم توثيق تسليم العاملة (${sched.worker_name}) بنجاح.`
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="الوضع الميداني السريع للمناديب والسائقين والإيواء"
      className="fixed inset-0 z-[2400] bg-[#141414]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => setOpen(false)}
      dir="rtl"
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] bg-[#ffffff] rounded-t-[24px] sm:rounded-[24px] border border-[#e0e0e0] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-[#e0e0e0] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-[14px] bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0">
                الوضع الميداني السريع (استقبال المطارات والحركة)
              </h3>
              <p className="text-[11px] text-[#707070] m-0">
                واجهة لمس سريعة للمناديب والسائقين ومشرفي الإيواء
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadFieldData()}
              className="w-10 h-10 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] flex items-center justify-center cursor-pointer"
              title="تحديث البيانات"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="w-10 h-10 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] flex items-center justify-center cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Segmented Switcher + My Tasks Filter */}
        <div className="px-4 py-2.5 bg-[#f3f3f3] border-b border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex items-center bg-[#ffffff] border border-[#e0e0e0] rounded-full p-1">
            <button
              type="button"
              onClick={() => setActiveView('flights')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeView === 'flights' ? 'bg-[#141414] text-[#ffffff]' : 'text-[#141414]'
              }`}
            >
              <PlaneLanding className="w-3.5 h-3.5" />
              <span>رحلات الوصول ({visibleFlights.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView('movements')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeView === 'movements' ? 'bg-[#141414] text-[#ffffff]' : 'text-[#141414]'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              <span>أوامر الحركة ({visibleSchedules.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setOnlyMyAssignments((prev) => !prev)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
              onlyMyAssignments
                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
            }`}
          >
            {onlyMyAssignments ? 'مهامي فقط' : 'عرض كافة المهام'}
          </button>
        </div>

        {/* Large-Button Field Cards */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#ffffff]">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#707070] flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[#141414]" />
              <span>جاري تحميل جدول الرحلات وأوامر الحركة...</span>
            </div>
          ) : activeView === 'flights' ? (
            visibleFlights.length === 0 ? (
              <div className="p-8 rounded-[24px] bg-[#f3f3f3] text-center text-xs font-semibold text-[#707070]">
                لا توجد رحلات وصول مسندة حالياً ضمن هذا الفلتر.
              </div>
            ) : (
              visibleFlights.map((fl) => {
                const isDone = String(fl.reception_status || '').includes('تم الاستلام');
                const phone = fl.delegate_phone || '0547284374';
                return (
                  <div
                    key={fl.id}
                    className="p-4 rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold font-mono">
                            {fl.flight_number}
                          </span>
                          <span className="text-xs font-bold text-[#141414]">
                            مطار {fl.airport} — {fl.arrival_date} ({fl.arrival_time})
                          </span>
                        </div>
                        <div className="text-xs text-[#707070] mt-1">
                          إجمالي العاملات: <strong className="text-[#141414]">{fl.total_count}</strong> ({fl.nationality}) • المندوب:{' '}
                          <strong className="text-[#141414]">{fl.delegate_name || 'غير معين'}</strong>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                          isDone
                            ? 'bg-[#141414] text-[#ffffff]'
                            : 'bg-[#ffffff] text-[#141414] border border-[#e0e0e0]'
                        }`}
                      >
                        {fl.reception_status || 'مجدولة'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <a
                        href={`tel:${phone}`}
                        className="min-h-[48px] rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center justify-center gap-1.5 no-underline"
                      >
                        <Phone className="w-4 h-4" />
                        <span>اتصال</span>
                      </a>
                      <a
                        href={`https://wa.me/${toWhatsAppInternational(phone)}?text=${encodeURIComponent(
                          `متابعة استقبال رحلة ${fl.flight_number} مطار ${fl.airport} الساعة ${fl.arrival_time} (العدد ${fl.total_count})`
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[48px] rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center justify-center gap-1.5 no-underline"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>واتساب</span>
                      </a>
                      <button
                        type="button"
                        disabled={isDone || busyId === fl.id}
                        onClick={() => void confirmFlightReception(fl)}
                        className={`min-h-[48px] rounded-full text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                          isDone
                            ? 'bg-[#e0e0e0] text-[#707070] cursor-default'
                            : 'bg-[#141414] hover:bg-[#262626] text-[#ffffff]'
                        }`}
                      >
                        {busyId === fl.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                        <span>{isDone ? 'تم الاستلام' : 'تأكيد الاستلام'}</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : visibleSchedules.length === 0 ? (
            <div className="p-8 rounded-[24px] bg-[#f3f3f3] text-center text-xs font-semibold text-[#707070]">
              لا توجد أوامر حركة عاملات قيد التنفيذ حالياً.
            </div>
          ) : (
            visibleSchedules.map((sc) => {
              const isDone = String(sc.status || '').includes('تم التسليم');
              const phone = sc.client_or_recipient_phone || sc.driver_phone || '0547284374';
              return (
                <div
                  key={sc.id}
                  className="p-4 rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#141414]">
                        {sc.worker_name} ({sc.nationality}) — {sc.scheduled_date} {sc.scheduled_time}
                      </div>
                      <div className="text-[11px] text-[#707070] mt-1 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {sc.origin_location} إلى {sc.destination_location}
                        </span>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] font-bold text-[#141414] shrink-0">
                      {sc.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <a
                      href={`tel:${phone}`}
                      className="min-h-[48px] rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center justify-center gap-1.5 no-underline"
                    >
                      <Phone className="w-4 h-4" />
                      <span>اتصال</span>
                    </a>
                    <a
                      href={`https://wa.me/${toWhatsAppInternational(phone)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[48px] rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center justify-center gap-1.5 no-underline"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>واتساب</span>
                    </a>
                    <button
                      type="button"
                      disabled={isDone || busyId === sc.id}
                      onClick={() => void confirmMovementDelivery(sc)}
                      className={`min-h-[48px] rounded-full text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        isDone
                          ? 'bg-[#e0e0e0] text-[#707070] cursor-default'
                          : 'bg-[#141414] hover:bg-[#262626] text-[#ffffff]'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isDone ? 'تم التسليم' : 'تم التسليم'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

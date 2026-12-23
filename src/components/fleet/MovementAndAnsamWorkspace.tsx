import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Building2,
  Bus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit,
  ExternalLink,
  Plane,
  Plus,
  Search,
  Send,
  Ticket,
  Trash2,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { ExportDropdown } from '../common/ExportDropdown';
import { useAppStore } from '../../stores/appStore';
import { useAuthContext } from '../../contexts/AuthContext';
import { realErpDataStore } from '../../services/realErpDataStore';
import { formatSaudiRiyal } from '../../utils/saudiRiyal';
import {
  type AmyalTicketScope,
  type AmyalTicketStatus,
  type AmyalTravelTicketRecord,
  type AnsamIntercityTransportRecord,
  type AnsamTransportStatus,
  type DualAlertPayload,
  type FleetVehicleRecord,
  type MovementScheduleStatus,
  type RecruitmentOfficeCode,
  type WorkerMovementScheduleRecord,
  type WorkerMovementType,
  RECRUITMENT_OFFICE_OPTIONS,
  buildDualExitAlertMessages,
  computeAnsamOfficeAnalytics,
  fleetAndMovementService,
  getOfficialDriversDirectory,
  resolveRecruitmentOfficeLabel,
} from '../../services/fleetAndMovementService';

import { ArrivalScheduleMatrixPanel } from './ArrivalScheduleMatrixPanel';

export type MovementSubTabKey = 'arrivals' | 'schedules' | 'ansam' | 'amyal';

interface ExternalFlightLite {
  id: string;
  travel_type?: string;
  client_name?: string;
  maid_name?: string;
  nationality?: string;
  passport_number?: string;
  airline?: string;
  flight_number?: string;
  arrival_airport?: string;
  flight_date?: string;
  flight_time?: string;
  driver_assigned?: string;
  status?: string;
}

interface MovementAndAnsamWorkspaceProps {
  activeSubTab: MovementSubTabKey;
  onChangeSubTab: (sub: MovementSubTabKey) => void;
  companyScope?: string;
  vehicles: FleetVehicleRecord[];
}

export const MovementAndAnsamWorkspace: React.FC<MovementAndAnsamWorkspaceProps> = ({
  activeSubTab,
  onChangeSubTab,
  companyScope,
  vehicles,
}) => {
  const { addNotification } = useAppStore();
  const { user } = useAuthContext();

  const driversDirectory = useMemo(() => getOfficialDriversDirectory(), []);
  const isDriverUser = Boolean(user?.email && user.email.toLowerCase().includes('.driver@'));

  const [schedules, setSchedules] = useState<WorkerMovementScheduleRecord[]>([]);
  const [ansamRecords, setAnsamRecords] = useState<AnsamIntercityTransportRecord[]>([]);
  const [amyalTickets, setAmyalTickets] = useState<AmyalTravelTicketRecord[]>([]);
  const [arrivalFlights, setArrivalFlights] = useState<ExternalFlightLite[]>([]);
  const [loading, setLoading] = useState(false);

  // Filters
  const [scheduleSearch, setScheduleSearch] = useState('');
  const [scheduleTypeFilter, setScheduleTypeFilter] = useState<string>('ALL');
  const [onlyMyDriverTrips, setOnlyMyDriverTrips] = useState<boolean>(isDriverUser);

  const [ansamSearch, setAnsamSearch] = useState('');
  const [ansamOfficeFilter, setAnsamOfficeFilter] = useState<string>('ALL');
  const [ansamStatusFilter, setAnsamStatusFilter] = useState<string>('ALL');

  const [amyalSearch, setAmyalSearch] = useState('');
  const [amyalOfficeFilter, setAmyalOfficeFilter] = useState<string>('ALL');

  // Modals
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [sendAlertsOnSave, setSendAlertsOnSave] = useState(true);
  const [activeAlertModal, setActiveAlertModal] = useState<{
    schedule: WorkerMovementScheduleRecord;
    payload: DualAlertPayload;
  } | null>(null);

  const [showAnsamModal, setShowAnsamModal] = useState(false);
  const [editingAnsamId, setEditingAnsamId] = useState<string | null>(null);

  const [showAmyalModal, setShowAmyalModal] = useState(false);
  const [editingAmyalId, setEditingAmyalId] = useState<string | null>(null);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const defaultDriver = driversDirectory[0] || {
    email: 'a.hindi.driver@kas.sa',
    nameAr: 'عبدالرحمن السائق',
    branch: 'حركة النقل - الرياض',
    defaultPhone: '0540010065',
  };

  const [scheduleForm, setScheduleForm] = useState({
    movement_type: 'خروج من السكن -> تسليم عميل' as WorkerMovementType,
    recruitment_office_code: 'SAF' as RecruitmentOfficeCode,
    custom_office_name: '',
    worker_name: '',
    nationality: 'الفلبين',
    passport_number: '',
    room_or_file_no: '',
    flight_or_ticket_no: '',
    scheduled_date: todayIso,
    scheduled_time: '10:00',
    origin_location: 'سكن الإيواء الرئيسي - الرياض',
    destination_location: '',
    client_or_recipient_name: '',
    client_or_recipient_phone: '',
    driver_email: defaultDriver.email,
    driver_name: defaultDriver.nameAr,
    driver_phone: defaultDriver.defaultPhone,
    vehicle_plate: '',
    shelter_supervisor_name: 'رجاء الجبر - مشرفة السكن',
    shelter_supervisor_phone: '0547284374',
    notes: '',
  });

  const [ansamForm, setAnsamForm] = useState({
    receipt_no: '',
    worker_name: '',
    nationality: 'الفلبين',
    passport_number: '',
    recruitment_office_code: 'SAF' as RecruitmentOfficeCode,
    custom_office_name: '',
    handed_to_ansam_date: todayIso,
    handed_to_ansam_time: '14:00',
    delivering_driver_name: defaultDriver.nameAr,
    departure_city: 'الرياض',
    destination_city: 'جدة',
    client_name: '',
    client_phone: '',
    ticket_cost_sar: 185,
    ansam_status: 'استلمها مكتب أنسام الرحيل (بالطريق)' as AnsamTransportStatus,
    notes: '',
  });

  const [amyalForm, setAmyalForm] = useState({
    pnr_code: '',
    ticket_number: '',
    ticket_scope: 'قدوم دولي' as AmyalTicketScope,
    worker_name: '',
    nationality: 'الفلبين',
    passport_number: '',
    recruitment_office_code: 'SAF' as RecruitmentOfficeCode,
    custom_office_name: '',
    airline: 'الخطوط السعودية',
    from_city: 'مانيلا',
    to_city: 'الرياض',
    flight_date: todayIso,
    flight_time: '19:30',
    ticket_cost_sar: 1850,
    status: 'صادرة ومؤكدة' as AmyalTicketStatus,
    notes: '',
  });

  const reloadAllMovementData = useCallback(async () => {
    setLoading(true);
    try {
      const [sch, ans, amy, flights] = await Promise.all([
        fleetAndMovementService.listSchedules(companyScope),
        fleetAndMovementService.listAnsamRecords(companyScope),
        fleetAndMovementService.listAmyalTickets(companyScope),
        realErpDataStore.getRecords<ExternalFlightLite>('travel_flights', [], companyScope),
      ]);
      setSchedules(Array.isArray(sch) ? sch : []);
      setAnsamRecords(Array.isArray(ans) ? ans : []);
      setAmyalTickets(Array.isArray(amy) ? amy : []);
      setArrivalFlights(Array.isArray(flights) ? flights : []);
    } finally {
      setLoading(false);
    }
  }, [companyScope]);

  useEffect(() => {
    void reloadAllMovementData();
  }, [reloadAllMovementData]);

  // ==========================================================================
  // SCHEDULES & DUAL ALERTS HANDLERS
  // ==========================================================================

  const handleOpenNewSchedule = (prefill?: Partial<typeof scheduleForm>) => {
    setEditingScheduleId(null);
    setScheduleForm({
      movement_type: 'خروج من السكن -> تسليم عميل',
      recruitment_office_code: 'SAF',
      custom_office_name: '',
      worker_name: '',
      nationality: 'الفلبين',
      passport_number: '',
      room_or_file_no: '',
      flight_or_ticket_no: '',
      scheduled_date: todayIso,
      scheduled_time: '10:00',
      origin_location: 'سكن الإيواء الرئيسي - الرياض',
      destination_location: '',
      client_or_recipient_name: '',
      client_or_recipient_phone: '',
      driver_email: defaultDriver.email,
      driver_name: defaultDriver.nameAr,
      driver_phone: defaultDriver.defaultPhone,
      vehicle_plate: vehicles[0]?.plate_number || '',
      shelter_supervisor_name: 'رجاء الجبر - مشرفة السكن',
      shelter_supervisor_phone: '0547284374',
      notes: '',
      ...prefill,
    });
    setSendAlertsOnSave(true);
    setShowScheduleModal(true);
  };

  const handleEditSchedule = (rec: WorkerMovementScheduleRecord) => {
    setEditingScheduleId(rec.id);
    setScheduleForm({
      movement_type: rec.movement_type,
      recruitment_office_code: rec.recruitment_office_code,
      custom_office_name: rec.recruitment_office_code === 'OTHER' ? rec.recruitment_office_name : '',
      worker_name: rec.worker_name,
      nationality: rec.nationality,
      passport_number: rec.passport_number,
      room_or_file_no: rec.room_or_file_no,
      flight_or_ticket_no: rec.flight_or_ticket_no,
      scheduled_date: rec.scheduled_date,
      scheduled_time: rec.scheduled_time,
      origin_location: rec.origin_location,
      destination_location: rec.destination_location,
      client_or_recipient_name: rec.client_or_recipient_name,
      client_or_recipient_phone: rec.client_or_recipient_phone,
      driver_email: rec.driver_email,
      driver_name: rec.driver_name,
      driver_phone: rec.driver_phone,
      vehicle_plate: rec.vehicle_plate,
      shelter_supervisor_name: rec.shelter_supervisor_name,
      shelter_supervisor_phone: rec.shelter_supervisor_phone,
      notes: rec.notes,
    });
    setSendAlertsOnSave(false);
    setShowScheduleModal(true);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleForm.worker_name.trim() || !scheduleForm.scheduled_date || !scheduleForm.scheduled_time) {
      addNotification({
        title: 'بيانات غير مكتملة',
        message: 'يرجى إدخال اسم العاملة وتاريخ وساعة الحركة.',
        type: 'warning',
      });
      return;
    }

    const officeLabel = resolveRecruitmentOfficeLabel(
      scheduleForm.recruitment_office_code,
      scheduleForm.custom_office_name
    );

    const existing = editingScheduleId ? schedules.find((s) => s.id === editingScheduleId) : undefined;
    const scheduleCode =
      existing?.schedule_code ||
      `MOV-${new Date().getFullYear()}-${String(schedules.length + 1).padStart(4, '0')}`;

    const savedList = await fleetAndMovementService.saveSchedule(
      {
        id: editingScheduleId || undefined,
        company_id:
          scheduleForm.recruitment_office_code !== 'OTHER'
            ? scheduleForm.recruitment_office_code
            : companyScope && companyScope !== 'all'
            ? companyScope
            : 'DAR',
        schedule_code: scheduleCode,
        movement_type: scheduleForm.movement_type,
        recruitment_office_code: scheduleForm.recruitment_office_code,
        recruitment_office_name: officeLabel,
        worker_name: scheduleForm.worker_name.trim(),
        nationality: scheduleForm.nationality.trim(),
        passport_number: scheduleForm.passport_number.trim(),
        room_or_file_no: scheduleForm.room_or_file_no.trim(),
        flight_or_ticket_no: scheduleForm.flight_or_ticket_no.trim(),
        scheduled_date: scheduleForm.scheduled_date,
        scheduled_time: scheduleForm.scheduled_time,
        origin_location: scheduleForm.origin_location.trim(),
        destination_location:
          scheduleForm.destination_location.trim() ||
          (scheduleForm.movement_type === 'خروج من السكن -> النقل الجماعي (مكتب أنسام الرحيل)'
            ? 'محطة النقل الجماعي - مكتب أنسام الرحيل'
            : 'مقر العميل'),
        client_or_recipient_name: scheduleForm.client_or_recipient_name.trim(),
        client_or_recipient_phone: scheduleForm.client_or_recipient_phone.trim(),
        driver_email: scheduleForm.driver_email,
        driver_name: scheduleForm.driver_name,
        driver_phone: scheduleForm.driver_phone.trim(),
        vehicle_plate: scheduleForm.vehicle_plate.trim(),
        shelter_supervisor_name: scheduleForm.shelter_supervisor_name.trim(),
        shelter_supervisor_phone: scheduleForm.shelter_supervisor_phone.trim(),
        shelter_prep_status: existing?.shelter_prep_status || 'بانتظار الإشعار',
        shelter_alert_sent: existing?.shelter_alert_sent || false,
        shelter_alert_sent_at: existing?.shelter_alert_sent_at || '',
        driver_alert_sent: existing?.driver_alert_sent || false,
        driver_alert_sent_at: existing?.driver_alert_sent_at || '',
        shelter_whatsapp_text: existing?.shelter_whatsapp_text || '',
        driver_whatsapp_text: existing?.driver_whatsapp_text || '',
        status: existing?.status || 'مجدول',
        notes: scheduleForm.notes.trim(),
      },
      companyScope
    );

    setSchedules(savedList);
    setShowScheduleModal(false);

    const targetRecord =
      savedList.find((r) => r.schedule_code === scheduleCode) || savedList[0];

    if (sendAlertsOnSave && targetRecord) {
      const { updatedSchedules, dualPayload } =
        await fleetAndMovementService.dispatchDualAlertsForSchedule(targetRecord, companyScope);
      setSchedules(updatedSchedules);
      const refreshed = updatedSchedules.find((r) => r.id === targetRecord.id) || targetRecord;
      setActiveAlertModal({ schedule: refreshed, payload: dualPayload });
      addNotification({
        title: 'تم حفظ الموعد وإرسال الإشعار المزدوج',
        message: `أُرسل تنبيه تجهيز العاملة (${targetRecord.worker_name}) إلى سكن الإيواء وإشعار موعد الخروج إلى السائق (${targetRecord.driver_name}).`,
        type: 'success',
      });
    } else {
      addNotification({
        title: 'تم حفظ موعد الحركة',
        message: `تم توثيق موعد الحركة (${scheduleCode}) بنجاح.`,
        type: 'success',
      });
    }
  };

  const handleTriggerDualAlerts = async (rec: WorkerMovementScheduleRecord) => {
    const { updatedSchedules, dualPayload } =
      await fleetAndMovementService.dispatchDualAlertsForSchedule(rec, companyScope);
    setSchedules(updatedSchedules);
    const refreshed = updatedSchedules.find((r) => r.id === rec.id) || rec;
    setActiveAlertModal({ schedule: refreshed, payload: dualPayload });
    addNotification({
      title: 'تم إرسال الرسالة للسائق وسكن الإيواء',
      message: `تم إشعار سكن الإيواء لتجهيز العاملة (${rec.worker_name}) وإبلاغ السائق (${rec.driver_name}) بموعد الخروج (${rec.scheduled_time}).`,
      type: 'success',
    });
  };

  const handleAdvanceScheduleStep = async (
    rec: WorkerMovementScheduleRecord,
    step: 'SHELTER_READY' | 'DRIVER_PICKED_UP' | 'DELIVERED'
  ) => {
    let nextShelterPrep = rec.shelter_prep_status;
    let nextStatus: MovementScheduleStatus = rec.status;

    if (step === 'SHELTER_READY') {
      nextShelterPrep = 'العاملة جاهزة للخروج';
    } else if (step === 'DRIVER_PICKED_UP') {
      nextShelterPrep = 'تم التسليم للسائق';
      nextStatus = 'السائق استلم العاملة';
    } else if (step === 'DELIVERED') {
      nextShelterPrep = 'تم التسليم للسائق';
      nextStatus = 'تم التسليم وإغلاق المهمة';
    }

    const updated = await fleetAndMovementService.saveSchedule(
      {
        ...rec,
        shelter_prep_status: nextShelterPrep,
        status: nextStatus,
      },
      companyScope
    );
    setSchedules(updated);

    // Auto-bridge to Ansam Al-Raheel ledger when delivered to Ansam Al-Raheel office!
    if (
      step === 'DELIVERED' &&
      rec.movement_type === 'خروج من السكن -> النقل الجماعي (مكتب أنسام الرحيل)'
    ) {
      const alreadyLinked = ansamRecords.some((a) => a.linked_schedule_id === rec.id);
      if (!alreadyLinked) {
        const nextAnsam = await fleetAndMovementService.saveAnsamRecord(
          {
            company_id: rec.company_id || 'DAR',
            receipt_no:
              rec.flight_or_ticket_no ||
              `ANS-${new Date().getFullYear()}-${String(ansamRecords.length + 1).padStart(4, '0')}`,
            worker_name: rec.worker_name,
            nationality: rec.nationality,
            passport_number: rec.passport_number,
            recruitment_office_code: rec.recruitment_office_code,
            recruitment_office_name: rec.recruitment_office_name,
            handed_to_ansam_date: rec.scheduled_date,
            handed_to_ansam_time: rec.scheduled_time,
            delivering_driver_name: rec.driver_name,
            departure_city: 'الرياض',
            destination_city: rec.destination_location || 'منطقة العميل',
            client_name: rec.client_or_recipient_name,
            client_phone: rec.client_or_recipient_phone,
            ticket_cost_sar: 185,
            ansam_status: 'استلمها مكتب أنسام الرحيل (بالطريق)',
            delivered_to_client_at: '',
            linked_schedule_id: rec.id,
            notes: `مُرحَّل آلياً من جدول الحركة رقم ${rec.schedule_code}`,
          },
          companyScope
        );
        setAnsamRecords(nextAnsam);
        addNotification({
          title: 'تم التسجيل في بوابة مكتب أنسام الرحيل',
          message: `تم قيد استلام مكتب أنسام الرحيل للعاملة (${rec.worker_name}) التابعة لمكتب (${rec.recruitment_office_name}) تلقائياً.`,
          type: 'success',
        });
        return;
      }
    }

    addNotification({
      title: 'تم تحديث حالة الحركة',
      message: `تم تحديث حالة العاملة (${rec.worker_name}) بنجاح.`,
      type: 'success',
    });
  };

  const handleDeleteSchedule = async (id: string) => {
    const updated = await fleetAndMovementService.deleteSchedule(id, companyScope);
    setSchedules(updated);
    addNotification({
      title: 'حذف موعد حركة',
      message: 'تم حذف السجل من جدول الحركة.',
      type: 'info',
    });
  };

  // ==========================================================================
  // ANSAM AL-RAHEEL HANDLERS
  // ==========================================================================

  const handleOpenNewAnsam = () => {
    setEditingAnsamId(null);
    setAnsamForm({
      receipt_no: `ANS-${new Date().getFullYear()}-${String(ansamRecords.length + 1).padStart(4, '0')}`,
      worker_name: '',
      nationality: 'الفلبين',
      passport_number: '',
      recruitment_office_code: 'SAF',
      custom_office_name: '',
      handed_to_ansam_date: todayIso,
      handed_to_ansam_time: '14:00',
      delivering_driver_name: defaultDriver.nameAr,
      departure_city: 'الرياض',
      destination_city: 'جدة',
      client_name: '',
      client_phone: '',
      ticket_cost_sar: 185,
      ansam_status: 'استلمها مكتب أنسام الرحيل (بالطريق)',
      notes: '',
    });
    setShowAnsamModal(true);
  };

  const handleEditAnsam = (rec: AnsamIntercityTransportRecord) => {
    setEditingAnsamId(rec.id);
    setAnsamForm({
      receipt_no: rec.receipt_no,
      worker_name: rec.worker_name,
      nationality: rec.nationality,
      passport_number: rec.passport_number,
      recruitment_office_code: rec.recruitment_office_code,
      custom_office_name: rec.recruitment_office_code === 'OTHER' ? rec.recruitment_office_name : '',
      handed_to_ansam_date: rec.handed_to_ansam_date,
      handed_to_ansam_time: rec.handed_to_ansam_time,
      delivering_driver_name: rec.delivering_driver_name,
      departure_city: rec.departure_city,
      destination_city: rec.destination_city,
      client_name: rec.client_name,
      client_phone: rec.client_phone,
      ticket_cost_sar: rec.ticket_cost_sar,
      ansam_status: rec.ansam_status,
      notes: rec.notes,
    });
    setShowAnsamModal(true);
  };

  const handleSaveAnsam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ansamForm.worker_name.trim() || !ansamForm.destination_city.trim()) {
      addNotification({
        title: 'بيانات مطلوبة',
        message: 'يرجى إدخال اسم العاملة ومدينة الوصول ومكتب الاستقدام.',
        type: 'warning',
      });
      return;
    }

    const officeName = resolveRecruitmentOfficeLabel(
      ansamForm.recruitment_office_code,
      ansamForm.custom_office_name
    );
    const existing = editingAnsamId ? ansamRecords.find((a) => a.id === editingAnsamId) : undefined;
    const nowDisplay = new Date().toISOString().replace('T', ' ').slice(0, 16);

    const updated = await fleetAndMovementService.saveAnsamRecord(
      {
        id: editingAnsamId || undefined,
        company_id:
          ansamForm.recruitment_office_code !== 'OTHER'
            ? ansamForm.recruitment_office_code
            : companyScope && companyScope !== 'all'
            ? companyScope
            : 'DAR',
        receipt_no:
          ansamForm.receipt_no.trim() ||
          `ANS-${new Date().getFullYear()}-${String(ansamRecords.length + 1).padStart(4, '0')}`,
        worker_name: ansamForm.worker_name.trim(),
        nationality: ansamForm.nationality.trim(),
        passport_number: ansamForm.passport_number.trim(),
        recruitment_office_code: ansamForm.recruitment_office_code,
        recruitment_office_name: officeName,
        handed_to_ansam_date: ansamForm.handed_to_ansam_date,
        handed_to_ansam_time: ansamForm.handed_to_ansam_time,
        delivering_driver_name: ansamForm.delivering_driver_name.trim(),
        departure_city: ansamForm.departure_city.trim(),
        destination_city: ansamForm.destination_city.trim(),
        client_name: ansamForm.client_name.trim(),
        client_phone: ansamForm.client_phone.trim(),
        ticket_cost_sar: Number(ansamForm.ticket_cost_sar) || 0,
        ansam_status: ansamForm.ansam_status,
        delivered_to_client_at:
          ansamForm.ansam_status === 'سلمها مكتب أنسام الرحيل للعميل'
            ? existing?.delivered_to_client_at || nowDisplay
            : '',
        linked_schedule_id: existing?.linked_schedule_id || '',
        notes: ansamForm.notes.trim(),
      },
      companyScope
    );

    setAnsamRecords(updated);
    setShowAnsamModal(false);
    addNotification({
      title: 'تم حفظ سجل مكتب أنسام الرحيل',
      message: `تم توثيق العاملة (${ansamForm.worker_name}) التابعة لمكتب (${officeName}) في سجل النقل الجماعي.`,
      type: 'success',
    });
  };

  const handleConfirmAnsamDelivery = async (rec: AnsamIntercityTransportRecord) => {
    const nowDisplay = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const updated = await fleetAndMovementService.saveAnsamRecord(
      {
        ...rec,
        ansam_status: 'سلمها مكتب أنسام الرحيل للعميل',
        delivered_to_client_at: nowDisplay,
      },
      companyScope
    );
    setAnsamRecords(updated);
    addNotification({
      title: 'تم تأكيد التسليم عبر أنسام الرحيل',
      message: `تم تسجيل تسليم مكتب أنسام الرحيل للعاملة (${rec.worker_name}) إلى العميل في (${rec.destination_city}).`,
      type: 'success',
    });
  };

  const handleDeleteAnsam = async (id: string) => {
    const updated = await fleetAndMovementService.deleteAnsamRecord(id, companyScope);
    setAnsamRecords(updated);
    addNotification({
      title: 'حذف سجل تسفير داخلي',
      message: 'تم حذف السجل من بوابة مكتب أنسام الرحيل.',
      type: 'info',
    });
  };

  // ==========================================================================
  // AMYAL TRAVEL TICKETS HANDLERS
  // ==========================================================================

  const handleOpenNewAmyal = () => {
    setEditingAmyalId(null);
    setAmyalForm({
      pnr_code: '',
      ticket_number: '',
      ticket_scope: 'قدوم دولي',
      worker_name: '',
      nationality: 'الفلبين',
      passport_number: '',
      recruitment_office_code: 'SAF',
      custom_office_name: '',
      airline: 'الخطوط السعودية',
      from_city: 'مانيلا',
      to_city: 'الرياض',
      flight_date: todayIso,
      flight_time: '19:30',
      ticket_cost_sar: 1850,
      status: 'صادرة ومؤكدة',
      notes: '',
    });
    setShowAmyalModal(true);
  };

  const handleEditAmyal = (rec: AmyalTravelTicketRecord) => {
    setEditingAmyalId(rec.id);
    setAmyalForm({
      pnr_code: rec.pnr_code,
      ticket_number: rec.ticket_number,
      ticket_scope: rec.ticket_scope,
      worker_name: rec.worker_name,
      nationality: rec.nationality,
      passport_number: rec.passport_number,
      recruitment_office_code: rec.recruitment_office_code,
      custom_office_name: rec.recruitment_office_code === 'OTHER' ? rec.recruitment_office_name : '',
      airline: rec.airline,
      from_city: rec.from_city,
      to_city: rec.to_city,
      flight_date: rec.flight_date,
      flight_time: rec.flight_time,
      ticket_cost_sar: rec.ticket_cost_sar,
      status: rec.status,
      notes: rec.notes,
    });
    setShowAmyalModal(true);
  };

  const handleSaveAmyal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amyalForm.worker_name.trim() || !amyalForm.pnr_code.trim()) {
      addNotification({
        title: 'بيانات التذكرة مطلوبة',
        message: 'يرجى إدخال اسم العاملة ورقم الحجز (PNR).',
        type: 'warning',
      });
      return;
    }

    const officeName = resolveRecruitmentOfficeLabel(
      amyalForm.recruitment_office_code,
      amyalForm.custom_office_name
    );
    const existing = editingAmyalId ? amyalTickets.find((t) => t.id === editingAmyalId) : undefined;

    const updated = await fleetAndMovementService.saveAmyalTicket(
      {
        id: editingAmyalId || undefined,
        company_id:
          amyalForm.recruitment_office_code !== 'OTHER'
            ? amyalForm.recruitment_office_code
            : companyScope && companyScope !== 'all'
            ? companyScope
            : 'DAR',
        ticket_ref:
          existing?.ticket_ref ||
          `AMY-${new Date().getFullYear()}-${String(amyalTickets.length + 1).padStart(4, '0')}`,
        pnr_code: amyalForm.pnr_code.trim().toUpperCase(),
        ticket_number: amyalForm.ticket_number.trim(),
        ticket_scope: amyalForm.ticket_scope,
        worker_name: amyalForm.worker_name.trim(),
        nationality: amyalForm.nationality.trim(),
        passport_number: amyalForm.passport_number.trim(),
        recruitment_office_code: amyalForm.recruitment_office_code,
        recruitment_office_name: officeName,
        airline: amyalForm.airline.trim(),
        from_city: amyalForm.from_city.trim(),
        to_city: amyalForm.to_city.trim(),
        flight_date: amyalForm.flight_date,
        flight_time: amyalForm.flight_time,
        ticket_cost_sar: Number(amyalForm.ticket_cost_sar) || 0,
        status: amyalForm.status,
        linked_schedule_id: existing?.linked_schedule_id || '',
        notes: amyalForm.notes.trim(),
      },
      companyScope
    );

    setAmyalTickets(updated);
    setShowAmyalModal(false);
    addNotification({
      title: 'تم حفظ تذكرة أميال',
      message: `تم تسجيل تذكرة السفر (${amyalForm.pnr_code}) للعاملة (${amyalForm.worker_name}) بنجاح.`,
      type: 'success',
    });
  };

  const handleCreateScheduleFromAmyalTicket = (ticket: AmyalTravelTicketRecord) => {
    const movType: WorkerMovementType =
      ticket.ticket_scope === 'قدوم دولي'
        ? 'وصول مطار -> سكن الإيواء'
        : 'خروج من السكن -> المطار (تذاكر أميال / ترحيل)';

    onChangeSubTab('schedules');
    handleOpenNewSchedule({
      movement_type: movType,
      recruitment_office_code: ticket.recruitment_office_code,
      custom_office_name:
        ticket.recruitment_office_code === 'OTHER' ? ticket.recruitment_office_name : '',
      worker_name: ticket.worker_name,
      nationality: ticket.nationality,
      passport_number: ticket.passport_number,
      flight_or_ticket_no: `${ticket.airline} - PNR ${ticket.pnr_code}`,
      scheduled_date: ticket.flight_date,
      scheduled_time: ticket.flight_time,
      origin_location:
        ticket.ticket_scope === 'قدوم دولي'
          ? `مطار ${ticket.to_city}`
          : 'سكن الإيواء الرئيسي - الرياض',
      destination_location:
        ticket.ticket_scope === 'قدوم دولي'
          ? 'سكن الإيواء الرئيسي - الرياض'
          : `مطار ${ticket.from_city} -> ${ticket.to_city}`,
      notes: `مرتبط بتذكرة أميال رقم ${ticket.ticket_ref} (${ticket.ticket_number || ticket.pnr_code})`,
    });
  };

  const handleDeleteAmyal = async (id: string) => {
    const updated = await fleetAndMovementService.deleteAmyalTicket(id, companyScope);
    setAmyalTickets(updated);
    addNotification({
      title: 'حذف تذكرة سفر',
      message: 'تم حذف التذكرة من سجل أميال.',
      type: 'info',
    });
  };

  // ==========================================================================
  // COMPUTED METRICS & FILTERED LISTS
  // ==========================================================================

  const filteredSchedules = useMemo(() => {
    const q = scheduleSearch.trim().toLowerCase();
    return schedules.filter((s) => {
      if (onlyMyDriverTrips && user?.email) {
        if (s.driver_email.toLowerCase() !== user.email.toLowerCase()) return false;
      }
      if (scheduleTypeFilter !== 'ALL' && s.movement_type !== scheduleTypeFilter) return false;
      if (!q) return true;
      return (
        s.worker_name.toLowerCase().includes(q) ||
        s.passport_number.toLowerCase().includes(q) ||
        s.recruitment_office_name.toLowerCase().includes(q) ||
        s.driver_name.toLowerCase().includes(q) ||
        s.destination_location.toLowerCase().includes(q) ||
        s.schedule_code.toLowerCase().includes(q)
      );
    });
  }, [schedules, scheduleSearch, scheduleTypeFilter, onlyMyDriverTrips, user?.email]);

  const ansamAnalytics = useMemo(
    () => computeAnsamOfficeAnalytics(ansamRecords),
    [ansamRecords]
  );

  const filteredAnsam = useMemo(() => {
    const q = ansamSearch.trim().toLowerCase();
    return ansamRecords.filter((r) => {
      if (ansamOfficeFilter !== 'ALL') {
        const label = resolveRecruitmentOfficeLabel(
          r.recruitment_office_code,
          r.recruitment_office_name
        );
        const key =
          r.recruitment_office_code === 'OTHER' ? `OTHER:${label}` : r.recruitment_office_code;
        if (key !== ansamOfficeFilter && r.recruitment_office_code !== ansamOfficeFilter) {
          return false;
        }
      }
      if (ansamStatusFilter !== 'ALL' && r.ansam_status !== ansamStatusFilter) return false;
      if (!q) return true;
      return (
        r.worker_name.toLowerCase().includes(q) ||
        r.passport_number.toLowerCase().includes(q) ||
        r.receipt_no.toLowerCase().includes(q) ||
        r.destination_city.toLowerCase().includes(q) ||
        r.client_name.toLowerCase().includes(q) ||
        r.recruitment_office_name.toLowerCase().includes(q)
      );
    });
  }, [ansamRecords, ansamSearch, ansamOfficeFilter, ansamStatusFilter]);

  const amyalSummary = useMemo(() => {
    let totalCost = 0;
    let arrivalCount = 0;
    let domesticCount = 0;
    let exitCount = 0;
    for (const t of amyalTickets) {
      if (t.status !== 'ملغاة / مستردة') {
        totalCost += Number(t.ticket_cost_sar) || 0;
      }
      if (t.ticket_scope === 'قدوم دولي') arrivalCount += 1;
      else if (t.ticket_scope === 'طيران داخلي') domesticCount += 1;
      else exitCount += 1;
    }
    return {
      totalTickets: amyalTickets.length,
      arrivalCount,
      domesticCount,
      exitCount,
      totalCost,
    };
  }, [amyalTickets]);

  const filteredAmyal = useMemo(() => {
    const q = amyalSearch.trim().toLowerCase();
    return amyalTickets.filter((t) => {
      if (amyalOfficeFilter !== 'ALL' && t.recruitment_office_code !== amyalOfficeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.worker_name.toLowerCase().includes(q) ||
        t.pnr_code.toLowerCase().includes(q) ||
        t.ticket_number.toLowerCase().includes(q) ||
        t.passport_number.toLowerCase().includes(q) ||
        t.recruitment_office_name.toLowerCase().includes(q) ||
        t.to_city.toLowerCase().includes(q)
      );
    });
  }, [amyalTickets, amyalSearch, amyalOfficeFilter]);

  return (
    <div className="space-y-6">
      {/* Sub-Navigation Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#f3f3f3] p-2 rounded-[24px] border border-[#e0e0e0]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeSubTab('arrivals')}
            className={`px-5 py-2.5 rounded-full text-xs font-semibold transition-colors flex items-center gap-2 ${
              activeSubTab === 'arrivals'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-transparent text-[#262626] hover:bg-[#e0e0e0]'
            }`}
          >
            <Plane className="w-4 h-4" />
            <span>جدول مواعيد الوصول (السفير • توباز • ياقوت • الرواد)</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubTab('schedules')}
            className={`px-5 py-2.5 rounded-full text-xs font-semibold transition-colors flex items-center gap-2 ${
              activeSubTab === 'schedules'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-transparent text-[#262626] hover:bg-[#e0e0e0]'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>مواعيد استلام وتسليم العاملات (إشعار السائق والسكن)</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#ffffff]/20">
              {schedules.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubTab('ansam')}
            className={`px-5 py-2.5 rounded-full text-xs font-semibold transition-colors flex items-center gap-2 ${
              activeSubTab === 'ansam'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-transparent text-[#262626] hover:bg-[#e0e0e0]'
            }`}
          >
            <Bus className="w-4 h-4" />
            <span>التسفير الداخلي — النقل الجماعي (مكتب أنسام الرحيل)</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#ffffff]/20">
              {ansamAnalytics.totalReceivedByAnsam}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubTab('amyal')}
            className={`px-5 py-2.5 rounded-full text-xs font-semibold transition-colors flex items-center gap-2 ${
              activeSubTab === 'amyal'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-transparent text-[#262626] hover:bg-[#e0e0e0]'
            }`}
          >
            <Ticket className="w-4 h-4" />
            <span>تذاكر السفر تبع أميال</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#ffffff]/20">
              {amyalTickets.length}
            </span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          TAB 0: EXACT GROUP ARRIVAL SCHEDULE MATRIX (جدول مواعيد الوصول)
         ===================================================================== */}
      {activeSubTab === 'arrivals' && <ArrivalScheduleMatrixPanel />}

      {/* =====================================================================
          TAB 1: SCHEDULES & DUAL SHELTER + DRIVER ALERTS
         ===================================================================== */}
      {activeSubTab === 'schedules' && (
        <div className="space-y-6">
          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">إجمالي مواعيد الحركة المجدولة</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">{schedules.length}</div>
              <div className="text-[11px] text-[#707070] mt-1">
                رحلات وصول المطار المسجلة: {arrivalFlights.length}
              </div>
            </div>

            <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">تم إرسال رسالة السائق وسكن الإيواء</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">
                {schedules.filter((s) => s.shelter_alert_sent && s.driver_alert_sent).length}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">
                بانتظار الإشعار: {schedules.filter((s) => !s.shelter_alert_sent).length}
              </div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">عاملات جاهزات للخروج بالسكن</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">
                {schedules.filter((s) => s.shelter_prep_status === 'العاملة جاهزة للخروج').length}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">
                في الطريق مع السائق: {schedules.filter((s) => s.status === 'السائق استلم العاملة').length}
              </div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">مهام مكتملة ومغلقة</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">
                {schedules.filter((s) => s.status === 'تم التسليم وإغلاق المهمة').length}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">تشمل تسليم العملاء والمطار وأنسام الرحيل</div>
            </div>
          </div>

          {/* Live Arrival Flights Quick Sync Bar (if any flights exist in TravelPage) */}
          {arrivalFlights.length > 0 && (
            <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
                <div className="flex items-center gap-2">
                  <Plane className="w-4 h-4 text-[#141414]" />
                  <h3 className="text-sm font-bold text-[#141414]">
                    جدول رحلات الوصول القادمة المرتبطة بالمطار ({arrivalFlights.length})
                  </h3>
                </div>
                <span className="text-xs text-[#707070]">
                  اضغط «تجهيز أمر حركة» لتعيين السائق وإشعار سكن الإيواء بالاستقبال
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {arrivalFlights.slice(0, 6).map((fl) => (
                  <div
                    key={fl.id}
                    className="bg-[#ffffff] border border-[#e0e0e0] rounded-[16px] p-3.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#141414]">
                        {fl.maid_name || 'عاملة قادمة'} ({fl.nationality || '—'})
                      </div>
                      <div className="text-[11px] text-[#707070] mt-0.5">
                        رحلة {fl.flight_number || '—'} • {fl.flight_date || todayIso} {fl.flight_time || ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenNewSchedule({
                          movement_type: 'وصول مطار -> سكن الإيواء',
                          worker_name: fl.maid_name || '',
                          nationality: fl.nationality || 'الفلبين',
                          passport_number: fl.passport_number || '',
                          flight_or_ticket_no: fl.flight_number || '',
                          scheduled_date: fl.flight_date || todayIso,
                          scheduled_time: fl.flight_time || '12:00',
                          origin_location: fl.arrival_airport || 'مطار الملك خالد الدولي - الرياض',
                          destination_location: 'سكن الإيواء الرئيسي - الرياض',
                          client_or_recipient_name: fl.client_name || 'سكن الإيواء',
                        })
                      }
                      className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-semibold hover:bg-[#262626]"
                    >
                      تجهيز أمر حركة
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Action & Filter Toolbar */}
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={scheduleSearch}
                    onChange={(e) => setScheduleSearch(e.target.value)}
                    placeholder="بحث باسم العاملة، الجواز، مكتب الاستقدام، السائق..."
                    className="w-full bg-[#f0f0f0] text-[#141414] rounded-[16px] pr-10 pl-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>

                <select
                  value={scheduleTypeFilter}
                  onChange={(e) => setScheduleTypeFilter(e.target.value)}
                  className="bg-[#f0f0f0] text-[#141414] rounded-[16px] px-3.5 py-2.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  <option value="ALL">جميع أنواع الحركة</option>
                  <option value="وصول مطار -> سكن الإيواء">وصول مطار -&gt; سكن الإيواء</option>
                  <option value="خروج من السكن -> تسليم عميل">خروج من السكن -&gt; تسليم عميل</option>
                  <option value="خروج من السكن -> النقل الجماعي (مكتب أنسام الرحيل)">
                    خروج من السكن -&gt; النقل الجماعي (مكتب أنسام الرحيل)
                  </option>
                  <option value="خروج من السكن -> المطار (تذاكر أميال / ترحيل)">
                    خروج من السكن -&gt; المطار (تذاكر أميال / ترحيل)
                  </option>
                  <option value="استلام عاملة من عميل -> سكن الإيواء">
                    استلام عاملة من عميل -&gt; سكن الإيواء
                  </option>
                </select>

                <button
                  type="button"
                  onClick={() => setOnlyMyDriverTrips((prev) => !prev)}
                  className={`px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
                    onlyMyDriverTrips
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#ffffff] text-[#262626] border-[#e0e0e0] hover:bg-[#f3f3f3]'
                  }`}
                >
                  مهام السائق الحالي فقط
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleOpenNewSchedule()}
                  className="px-5 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>جدولة موعد خروج / استلام وإشعار السائق والسكن</span>
                </button>
                <ExportDropdown
                  sectionKey="movement_schedules"
                  data={filteredSchedules}
                  customTitle="جدول مواعيد الوصول واستلام وتسليم العاملات"
                />
              </div>
            </div>

            {/* Schedules Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-[#e0e0e0] text-[11px] font-bold text-[#707070] bg-[#f3f3f3]">
                    <th className="py-3 px-3 rounded-r-[12px]">رقم المهمة والموعد</th>
                    <th className="py-3 px-3">العاملة ومكتب الاستقدام</th>
                    <th className="py-3 px-3">نوع الحركة والوجهة</th>
                    <th className="py-3 px-3">السائق والسيارة</th>
                    <th className="py-3 px-3">حالة تجهيز سكن الإيواء</th>
                    <th className="py-3 px-3">رسائل السائق والسكن</th>
                    <th className="py-3 px-3 rounded-l-[12px]">إجراءات التنفيذ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0] text-xs">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-[#707070]">
                        جاري تحميل جدول الحركة...
                      </td>
                    </tr>
                  ) : filteredSchedules.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-[#707070]">
                        لا توجد مواعيد حركة مطابقة حالياً. اضغط «جدولة موعد خروج / استلام» لإضافة موعد وإبلاغ السائق وسكن الإيواء.
                      </td>
                    </tr>
                  ) : (
                    filteredSchedules.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[#f3f3f3]/60 transition-colors">
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-[#141414]">{rec.schedule_code}</div>
                          <div className="text-[11px] text-[#262626] font-semibold mt-0.5">
                            {rec.scheduled_date} • الساعة {rec.scheduled_time}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-[#141414]">{rec.worker_name}</div>
                          <div className="text-[11px] text-[#707070]">
                            {rec.nationality} • جواز: {rec.passport_number || '—'}
                          </div>
                          <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                            مكتب: {rec.recruitment_office_name}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-semibold text-[#141414]">{rec.movement_type}</div>
                          <div className="text-[11px] text-[#707070] mt-0.5">
                            من: {rec.origin_location} -&gt; إلى: {rec.destination_location}
                          </div>
                          {rec.client_or_recipient_name && (
                            <div className="text-[11px] text-[#262626] mt-0.5">
                              المستلم: {rec.client_or_recipient_name} ({rec.client_or_recipient_phone || '—'})
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-semibold text-[#141414]">{rec.driver_name}</div>
                          <div className="text-[11px] text-[#707070]">
                            {rec.vehicle_plate || 'بدون لوحة'} • {rec.driver_phone || '—'}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-semibold border ${
                              rec.shelter_prep_status === 'العاملة جاهزة للخروج' ||
                              rec.shelter_prep_status === 'تم التسليم للسائق'
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] text-[#262626] border-[#e0e0e0]'
                            }`}
                          >
                            {rec.shelter_prep_status}
                          </span>
                          <div className="text-[10px] text-[#707070] mt-1">الحالة: {rec.status}</div>
                        </td>
                        <td className="py-3.5 px-3">
                          <button
                            type="button"
                            onClick={() => handleTriggerDualAlerts(rec)}
                            className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-semibold hover:bg-[#262626] inline-flex items-center gap-1.5"
                          >
                            <Bell className="w-3.5 h-3.5" />
                            <span>
                              {rec.shelter_alert_sent && rec.driver_alert_sent
                                ? 'عرض / إعادة إرسال الرسالتين'
                                : 'إرسال للسائق وسكن الإيواء'}
                            </span>
                          </button>
                          {rec.shelter_alert_sent_at && (
                            <div className="text-[10px] text-[#707070] mt-1">
                              أُرسلت: {rec.shelter_alert_sent_at}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {rec.shelter_prep_status !== 'العاملة جاهزة للخروج' &&
                              rec.shelter_prep_status !== 'تم التسليم للسائق' && (
                                <button
                                  type="button"
                                  onClick={() => handleAdvanceScheduleStep(rec, 'SHELTER_READY')}
                                  className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[11px] font-semibold hover:bg-[#e0e0e0]"
                                >
                                  جاهزة بالسكن
                                </button>
                              )}
                            {rec.status !== 'السائق استلم العاملة' &&
                              rec.status !== 'تم التسليم وإغلاق المهمة' && (
                                <button
                                  type="button"
                                  onClick={() => handleAdvanceScheduleStep(rec, 'DRIVER_PICKED_UP')}
                                  className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[11px] font-semibold hover:bg-[#e0e0e0]"
                                >
                                  استلمها السائق
                                </button>
                              )}
                            {rec.status !== 'تم التسليم وإغلاق المهمة' && (
                              <button
                                type="button"
                                onClick={() => handleAdvanceScheduleStep(rec, 'DELIVERED')}
                                className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-semibold hover:bg-[#262626]"
                              >
                                تأكيد التسليم
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleEditSchedule(rec)}
                              className="p-1.5 rounded-full border border-[#e0e0e0] text-[#262626] hover:bg-[#f3f3f3]"
                              title="تعديل"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSchedule(rec.id)}
                              className="p-1.5 rounded-full border border-[#e0e0e0] text-[#707070] hover:bg-[#f3f3f3]"
                              title="حذف"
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
        </div>
      )}

      {/* =====================================================================
          TAB 2: ANSAM AL-RAHEEL INTERCITY TRANSPORT (النقل الجماعي - أنسام الرحيل)
         ===================================================================== */}
      {activeSubTab === 'ansam' && (
        <div className="space-y-6">
          {/* Top Main Counters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#141414] text-[#ffffff] rounded-[24px] p-5">
              <div className="text-xs text-[#adadad] font-semibold">
                إجمالي ما استلمه مكتب أنسام الرحيل
              </div>
              <div className="text-3xl font-bold mt-2">
                {ansamAnalytics.totalReceivedByAnsam} <span className="text-sm font-normal">عاملة</span>
              </div>
              <div className="text-[11px] text-[#adadad] mt-1">
                جميع العاملات المسلمات لمكتب النقل الجماعي
              </div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">
                إجمالي ما سلمه مكتب أنسام الرحيل للعملاء
              </div>
              <div className="text-3xl font-bold text-[#141414] mt-2">
                {ansamAnalytics.totalDeliveredByAnsam} <span className="text-sm font-normal">عاملة</span>
              </div>
              <div className="text-[11px] text-[#707070] mt-1">وصلن وتم تسليمهن بمحطات الوصول</div>
            </div>

            <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">
                قيد الطريق لدى مكتب أنسام الرحيل
              </div>
              <div className="text-3xl font-bold text-[#141414] mt-2">
                {ansamAnalytics.inTransitWithAnsam} <span className="text-sm font-normal">عاملة</span>
              </div>
              <div className="text-[11px] text-[#707070] mt-1">
                مرتجع أو ملغي: {ansamAnalytics.returnedOrCancelled}
              </div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">
                إجمالي تكلفة تذاكر النقل الجماعي
              </div>
              <div className="text-2xl font-bold text-[#141414] mt-2">
                {formatSaudiRiyal(ansamAnalytics.totalTicketCostSar)}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">قابلة للمطابقة المالية حسب كل مكتب</div>
            </div>
          </div>

          {/* Exact Breakdown by Recruitment Office */}
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#141414]" />
                <h3 className="text-sm font-bold text-[#141414]">
                  تفصيل استلام وتسليم مكتب أنسام الرحيل حسب مكتب الاستقدام التابع له كل عاملة
                </h3>
              </div>
              {ansamOfficeFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setAnsamOfficeFilter('ALL')}
                  className="px-3.5 py-1 rounded-full bg-[#f3f3f3] text-xs font-semibold text-[#141414] border border-[#e0e0e0]"
                >
                  إظهار كافة المكاتب
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] text-[11px] font-bold text-[#707070] border-b border-[#e0e0e0]">
                    <th className="py-2.5 px-3 rounded-r-[12px]">مكتب الاستقدام</th>
                    <th className="py-2.5 px-3">استلم مكتب أنسام الرحيل</th>
                    <th className="py-2.5 px-3">سلم مكتب أنسام الرحيل</th>
                    <th className="py-2.5 px-3">قيد الطريق حالياً</th>
                    <th className="py-2.5 px-3">مرتجع / ملغي</th>
                    <th className="py-2.5 px-3">إجمالي التذاكر</th>
                    <th className="py-2.5 px-3 rounded-l-[12px]">فلترة الكشف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0] text-xs">
                  {ansamAnalytics.byRecruitmentOffice.map((row) => {
                    const isSelected = ansamOfficeFilter === row.officeKey;
                    return (
                      <tr
                        key={row.officeKey}
                        className={isSelected ? 'bg-[#f3f3f3]' : 'hover:bg-[#f3f3f3]/50'}
                      >
                        <td className="py-3 px-3 font-bold text-[#141414]">{row.officeNameAr}</td>
                        <td className="py-3 px-3 font-bold text-[#141414]">
                          {row.totalReceivedByAnsam} عاملة
                        </td>
                        <td className="py-3 px-3 font-semibold text-[#262626]">
                          {row.totalDeliveredByAnsam} عاملة
                        </td>
                        <td className="py-3 px-3 font-semibold text-[#262626]">
                          {row.inTransitCount} عاملة
                        </td>
                        <td className="py-3 px-3 text-[#707070]">{row.returnedOrCancelledCount}</td>
                        <td className="py-3 px-3 font-semibold text-[#141414]">
                          {formatSaudiRiyal(row.totalTicketCostSar)}
                        </td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() =>
                              setAnsamOfficeFilter(isSelected ? 'ALL' : row.officeKey)
                            }
                            className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${
                              isSelected
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
                            }`}
                          >
                            {isSelected ? 'معروض حالياً' : 'عرض عاملات المكتب'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ansam Register Table */}
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={ansamSearch}
                    onChange={(e) => setAnsamSearch(e.target.value)}
                    placeholder="بحث برقم البوليصة، اسم العاملة، مكتب الاستقدام، المدينة، العميل..."
                    className="w-full bg-[#f0f0f0] text-[#141414] rounded-[16px] pr-10 pl-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>

                <select
                  value={ansamStatusFilter}
                  onChange={(e) => setAnsamStatusFilter(e.target.value)}
                  className="bg-[#f0f0f0] text-[#141414] rounded-[16px] px-3.5 py-2.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  <option value="ALL">جميع حالات التسفير</option>
                  <option value="استلمها مكتب أنسام الرحيل (بالطريق)">
                    استلمها مكتب أنسام الرحيل (بالطريق)
                  </option>
                  <option value="سلمها مكتب أنسام الرحيل للعميل">
                    سلمها مكتب أنسام الرحيل للعميل
                  </option>
                  <option value="مرتجع للسكن">مرتجع للسكن</option>
                  <option value="ملغي">ملغي</option>
                </select>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleOpenNewAnsam}
                  className="px-5 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>تسجيل تسليم عاملة لمكتب أنسام الرحيل</span>
                </button>
                <ExportDropdown
                  sectionKey="ansam_intercity"
                  data={filteredAnsam}
                  customTitle="كشف التسفير الداخلي للنقل الجماعي - مكتب أنسام الرحيل"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[11px] font-bold text-[#707070]">
                    <th className="py-3 px-3 rounded-r-[12px]">رقم الإيصال / التذكرة</th>
                    <th className="py-3 px-3">اسم العاملة والجواز</th>
                    <th className="py-3 px-3">مكتب الاستقدام التابعة له</th>
                    <th className="py-3 px-3">موعد استلام أنسام الرحيل</th>
                    <th className="py-3 px-3">خط السير والعميل المستلم</th>
                    <th className="py-3 px-3">التكلفة</th>
                    <th className="py-3 px-3">حالة التسليم</th>
                    <th className="py-3 px-3 rounded-l-[12px]">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0] text-xs">
                  {filteredAnsam.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-[#707070]">
                        لا توجد سجلات تسفير داخلي لدى مكتب أنسام الرحيل حالياً.
                      </td>
                    </tr>
                  ) : (
                    filteredAnsam.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[#f3f3f3]/60">
                        <td className="py-3.5 px-3 font-bold text-[#141414]">{rec.receipt_no}</td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-[#141414]">{rec.worker_name}</div>
                          <div className="text-[11px] text-[#707070]">
                            {rec.nationality} • جواز: {rec.passport_number || '—'}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold text-[#141414] text-[11px]">
                            {rec.recruitment_office_name}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-semibold text-[#141414]">
                            {rec.handed_to_ansam_date} • {rec.handed_to_ansam_time}
                          </div>
                          <div className="text-[11px] text-[#707070]">
                            سلمها السائق: {rec.delivering_driver_name || '—'}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-semibold text-[#141414]">
                            {rec.departure_city} -&gt; {rec.destination_city}
                          </div>
                          <div className="text-[11px] text-[#707070]">
                            العميل: {rec.client_name || '—'} ({rec.client_phone || '—'})
                          </div>
                        </td>
                        <td className="py-3.5 px-3 font-semibold text-[#141414]">
                          {formatSaudiRiyal(rec.ticket_cost_sar)}
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`inline-block px-3 py-1 rounded-full text-[11px] font-semibold border ${
                              rec.ansam_status === 'سلمها مكتب أنسام الرحيل للعميل'
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] text-[#262626] border-[#e0e0e0]'
                            }`}
                          >
                            {rec.ansam_status}
                          </span>
                          {rec.delivered_to_client_at && (
                            <div className="text-[10px] text-[#707070] mt-1">
                              تاريخ التسليم: {rec.delivered_to_client_at}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="flex items-center gap-1.5">
                            {rec.ansam_status === 'استلمها مكتب أنسام الرحيل (بالطريق)' && (
                              <button
                                type="button"
                                onClick={() => handleConfirmAnsamDelivery(rec)}
                                className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-semibold hover:bg-[#262626]"
                              >
                                تأكيد التسليم للعميل
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleEditAnsam(rec)}
                              className="p-1.5 rounded-full border border-[#e0e0e0] text-[#262626] hover:bg-[#f3f3f3]"
                              title="تعديل"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteAnsam(rec.id)}
                              className="p-1.5 rounded-full border border-[#e0e0e0] text-[#707070] hover:bg-[#f3f3f3]"
                              title="حذف"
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
        </div>
      )}

      {/* =====================================================================
          TAB 3: AMYAL TRAVEL TICKETS (تذاكر السفر تبع أميال)
         ===================================================================== */}
      {activeSubTab === 'amyal' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">إجمالي تذاكر أميال المسجلة</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">{amyalSummary.totalTickets}</div>
              <div className="text-[11px] text-[#707070] mt-1">
                قدوم دولي: {amyalSummary.arrivalCount} • داخلي: {amyalSummary.domesticCount}
              </div>
            </div>

            <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">تذاكر الطيران الداخلي</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">{amyalSummary.domesticCount}</div>
              <div className="text-[11px] text-[#707070] mt-1">توصيل عملاء المناطق عبر المطارات</div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">تذاكر الخروج النهائي والترحيل</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">{amyalSummary.exitCount}</div>
              <div className="text-[11px] text-[#707070] mt-1">مرتبطة بطابور المغادرة النهائية بالسكن</div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">إجمالي تكلفة تذاكر أميال الفعالة</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">
                {formatSaudiRiyal(amyalSummary.totalCost)}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">صافي التذاكر الصادرة والمستخدمة</div>
            </div>
          </div>

          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={amyalSearch}
                    onChange={(e) => setAmyalSearch(e.target.value)}
                    placeholder="بحث برقم الحجز PNR، رقم التذكرة، اسم العاملة، الوجهة..."
                    className="w-full bg-[#f0f0f0] text-[#141414] rounded-[16px] pr-10 pl-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>

                <select
                  value={amyalOfficeFilter}
                  onChange={(e) => setAmyalOfficeFilter(e.target.value)}
                  className="bg-[#f0f0f0] text-[#141414] rounded-[16px] px-3.5 py-2.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  <option value="ALL">جميع مكاتب الاستقدام</option>
                  {RECRUITMENT_OFFICE_OPTIONS.map((o) => (
                    <option key={o.code} value={o.code}>
                      {o.shortAr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleOpenNewAmyal}
                  className="px-5 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>تسجيل تذكرة سفر جديدة (أميال)</span>
                </button>
                <ExportDropdown
                  sectionKey="amyal_tickets"
                  data={filteredAmyal}
                  customTitle="كشف تذاكر السفر الصادرة تبع أميال"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[11px] font-bold text-[#707070]">
                    <th className="py-3 px-3 rounded-r-[12px]">مرجع التذكرة / PNR</th>
                    <th className="py-3 px-3">اسم العاملة ومكتب الاستقدام</th>
                    <th className="py-3 px-3">نوع الرحلة وخط السير</th>
                    <th className="py-3 px-3">تاريخ ووقت الإقلاع</th>
                    <th className="py-3 px-3">التكلفة</th>
                    <th className="py-3 px-3">الحالة</th>
                    <th className="py-3 px-3 rounded-l-[12px]">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0] text-xs">
                  {filteredAmyal.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-[#707070]">
                        لا توجد تذاكر مسجلة في كشف أميال حالياً.
                      </td>
                    </tr>
                  ) : (
                    filteredAmyal.map((t) => (
                      <tr key={t.id} className="hover:bg-[#f3f3f3]/60">
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-[#141414]">PNR: {t.pnr_code}</div>
                          <div className="text-[11px] text-[#707070]">
                            تذكرة: {t.ticket_number || t.ticket_ref}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-[#141414]">{t.worker_name}</div>
                          <div className="text-[11px] text-[#707070]">
                            {t.nationality} • جواز: {t.passport_number || '—'}
                          </div>
                          <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-bold text-[#141414]">
                            {t.recruitment_office_name}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-semibold text-[#141414]">
                            {t.ticket_scope} • {t.airline}
                          </div>
                          <div className="text-[11px] text-[#707070]">
                            {t.from_city} -&gt; {t.to_city}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 font-semibold text-[#141414]">
                          {t.flight_date} • {t.flight_time}
                        </td>
                        <td className="py-3.5 px-3 font-bold text-[#141414]">
                          {formatSaudiRiyal(t.ticket_cost_sar)}
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-semibold text-[#141414]">
                            {t.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCreateScheduleFromAmyalTicket(t)}
                              className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-semibold hover:bg-[#262626]"
                            >
                              إدراج بجدول الحركة
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditAmyal(t)}
                              className="p-1.5 rounded-full border border-[#e0e0e0] text-[#262626] hover:bg-[#f3f3f3]"
                              title="تعديل"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteAmyal(t.id)}
                              className="p-1.5 rounded-full border border-[#e0e0e0] text-[#707070] hover:bg-[#f3f3f3]"
                              title="حذف"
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
        </div>
      )}

      {/* =====================================================================
          MODAL 1: SCHEDULE MOVEMENT & AUTO DUAL ALERT
         ===================================================================== */}
      {showScheduleModal && (
        <div className="fixed inset-0 z-50 bg-[#141414]/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] max-w-2xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4">
              <div>
                <h3 className="text-base font-bold text-[#141414]">
                  {editingScheduleId
                    ? 'تعديل موعد حركة عاملة'
                    : 'جدولة موعد وصول / استلام وتسليم عاملة'}
                </h3>
                <p className="text-xs text-[#707070] mt-0.5">
                  يرسل النظام إشعاراً متزامناً لسكن الإيواء لتجهيز العاملة وللسائق بموعد الخروج
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScheduleModal(false)}
                className="p-2 rounded-full bg-[#f3f3f3] text-[#141414] hover:bg-[#e0e0e0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    نوع الحركة
                  </label>
                  <select
                    value={scheduleForm.movement_type}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        movement_type: e.target.value as WorkerMovementType,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    <option value="خروج من السكن -> تسليم عميل">خروج من السكن -&gt; تسليم عميل</option>
                    <option value="خروج من السكن -> النقل الجماعي (مكتب أنسام الرحيل)">
                      خروج من السكن -&gt; النقل الجماعي (مكتب أنسام الرحيل)
                    </option>
                    <option value="وصول مطار -> سكن الإيواء">وصول مطار -&gt; سكن الإيواء</option>
                    <option value="خروج من السكن -> المطار (تذاكر أميال / ترحيل)">
                      خروج من السكن -&gt; المطار (تذاكر أميال / ترحيل)
                    </option>
                    <option value="استلام عاملة من عميل -> سكن الإيواء">
                      استلام عاملة من عميل -&gt; سكن الإيواء
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    مكتب الاستقدام التابع له العاملة
                  </label>
                  <select
                    value={scheduleForm.recruitment_office_code}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        recruitment_office_code: e.target.value as RecruitmentOfficeCode,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  >
                    {RECRUITMENT_OFFICE_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.nameAr}
                      </option>
                    ))}
                  </select>
                </div>

                {scheduleForm.recruitment_office_code === 'OTHER' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      اسم مكتب الاستقدام بالتحديد
                    </label>
                    <input
                      type="text"
                      value={scheduleForm.custom_office_name}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({ ...prev, custom_office_name: e.target.value }))
                      }
                      placeholder="اكتب اسم مكتب الاستقدام..."
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    اسم العاملة *
                  </label>
                  <input
                    type="text"
                    required
                    value={scheduleForm.worker_name}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({ ...prev, worker_name: e.target.value }))
                    }
                    placeholder="الاسم الكامل للعاملة"
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      الجنسية
                    </label>
                    <input
                      type="text"
                      value={scheduleForm.nationality}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({ ...prev, nationality: e.target.value }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      رقم الجواز
                    </label>
                    <input
                      type="text"
                      value={scheduleForm.passport_number}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({ ...prev, passport_number: e.target.value }))
                      }
                      placeholder="P1234567"
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      تاريخ الخروج / الوصول *
                    </label>
                    <input
                      type="date"
                      required
                      value={scheduleForm.scheduled_date}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({ ...prev, scheduled_date: e.target.value }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      ساعة الخروج المحددة *
                    </label>
                    <input
                      type="time"
                      required
                      value={scheduleForm.scheduled_time}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({ ...prev, scheduled_time: e.target.value }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      رقم الغرفة / الملف بالسكن
                    </label>
                    <input
                      type="text"
                      value={scheduleForm.room_or_file_no}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({ ...prev, room_or_file_no: e.target.value }))
                      }
                      placeholder="جناح أ - غرفة 4"
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      رقم الرحلة / التذكرة
                    </label>
                    <input
                      type="text"
                      value={scheduleForm.flight_or_ticket_no}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({ ...prev, flight_or_ticket_no: e.target.value }))
                      }
                      placeholder="SV871 / ANS-01"
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    السائق المكلف
                  </label>
                  <select
                    value={scheduleForm.driver_email}
                    onChange={(e) => {
                      const found = driversDirectory.find((d) => d.email === e.target.value);
                      setScheduleForm((prev) => ({
                        ...prev,
                        driver_email: e.target.value,
                        driver_name: found?.nameAr || prev.driver_name,
                        driver_phone: found?.defaultPhone || prev.driver_phone,
                      }));
                    }}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    {driversDirectory.map((d) => (
                      <option key={d.email} value={d.email}>
                        {d.nameAr} ({d.branch})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      جوال السائق (للواتساب)
                    </label>
                    <input
                      type="text"
                      value={scheduleForm.driver_phone}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({ ...prev, driver_phone: e.target.value }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      لوحة السيارة
                    </label>
                    <input
                      type="text"
                      list="fleet-plates-datalist"
                      value={scheduleForm.vehicle_plate}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({ ...prev, vehicle_plate: e.target.value }))
                      }
                      placeholder="أ ب ج 1234"
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                    <datalist id="fleet-plates-datalist">
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.plate_number}>
                          {v.make_model}
                        </option>
                      ))}
                    </datalist>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    الوجهة (المدينة / الحي / مكتب أنسام الرحيل)
                  </label>
                  <input
                    type="text"
                    value={scheduleForm.destination_location}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({ ...prev, destination_location: e.target.value }))
                    }
                    placeholder="مثال: حي النرجس أو مكتب أنسام الرحيل - جدة"
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      اسم العميل / المستلم
                    </label>
                    <input
                      type="text"
                      value={scheduleForm.client_or_recipient_name}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({
                          ...prev,
                          client_or_recipient_name: e.target.value,
                        }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      جوال العميل / المستلم
                    </label>
                    <input
                      type="text"
                      value={scheduleForm.client_or_recipient_phone}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({
                          ...prev,
                          client_or_recipient_phone: e.target.value,
                        }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    مشرفة سكن الإيواء المستلمة للتنبيه
                  </label>
                  <input
                    type="text"
                    value={scheduleForm.shelter_supervisor_name}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        shelter_supervisor_name: e.target.value,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    جوال واتساب سكن الإيواء
                  </label>
                  <input
                    type="text"
                    value={scheduleForm.shelter_supervisor_phone}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        shelter_supervisor_phone: e.target.value,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 bg-[#f3f3f3] p-3.5 rounded-[16px] border border-[#e0e0e0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendAlertsOnSave}
                  onChange={(e) => setSendAlertsOnSave(e.target.checked)}
                  className="w-4 h-4 accent-[#141414]"
                />
                <span className="text-xs font-semibold text-[#141414]">
                  إرسال الرسالة فوراً للسائق وسكن الإيواء عند الحفظ (لتجهيز العاملة للخروج وإبلاغ السائق بالموعد)
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowScheduleModal(false)}
                  className="px-5 py-2.5 rounded-full border border-[#e0e0e0] text-xs font-semibold text-[#262626] hover:bg-[#f3f3f3]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>حفظ الموعد واعتماد الإشعار</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: DUAL WHATSAPP & SYSTEM ALERT DISPATCH PREVIEW
         ===================================================================== */}
      {activeAlertModal && (
        <div className="fixed inset-0 z-50 bg-[#141414]/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] max-w-3xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#141414] text-[#ffffff] flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#141414]">
                    تم اعتماد وإرسال إشعار الخروج المزدوج (سكن الإيواء + السائق)
                  </h3>
                  <p className="text-xs text-[#707070]">
                    تم قيد الإشعارين في النظام وسجل الرسائل، ويمكنك إرسالهما عبر واتساب بنقرة واحدة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveAlertModal(null)}
                className="p-2 rounded-full bg-[#f3f3f3] text-[#141414] hover:bg-[#e0e0e0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Shelter Message Box */}
              <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[20px] p-4 flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#141414]">
                      1. رسالة سكن الإيواء (تجهيز العاملة)
                    </span>
                    <span className="text-[11px] text-[#707070]">
                      {activeAlertModal.schedule.shelter_supervisor_phone}
                    </span>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed bg-[#ffffff] p-3 rounded-[14px] border border-[#e0e0e0] text-[#141414]">
                    {activeAlertModal.payload.shelterMessageAr}
                  </pre>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={activeAlertModal.payload.shelterWhatsAppUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold text-center hover:bg-[#262626] inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>إرسال واتساب لسكن الإيواء</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(activeAlertModal.payload.shelterMessageAr);
                      addNotification({
                        title: 'تم النسخ',
                        message: 'تم نسخ رسالة سكن الإيواء.',
                        type: 'info',
                      });
                    }}
                    className="p-2 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414]"
                    title="نسخ النص"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Driver Message Box */}
              <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[20px] p-4 flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#141414]">
                      2. رسالة السائق ({activeAlertModal.schedule.driver_name})
                    </span>
                    <span className="text-[11px] text-[#707070]">
                      {activeAlertModal.schedule.driver_phone}
                    </span>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed bg-[#ffffff] p-3 rounded-[14px] border border-[#e0e0e0] text-[#141414]">
                    {activeAlertModal.payload.driverMessageAr}
                  </pre>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={activeAlertModal.payload.driverWhatsAppUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold text-center hover:bg-[#262626] inline-flex items-center justify-center gap-1.5"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    <span>إرسال واتساب للسائق</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(activeAlertModal.payload.driverMessageAr);
                      addNotification({
                        title: 'تم النسخ',
                        message: 'تم نسخ رسالة السائق.',
                        type: 'info',
                      });
                    }}
                    className="p-2 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414]"
                    title="نسخ النص"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setActiveAlertModal(null)}
                className="px-6 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold"
              >
                تم
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: ANSAM AL-RAHEEL INTERCITY FORM
         ===================================================================== */}
      {showAnsamModal && (
        <div className="fixed inset-0 z-50 bg-[#141414]/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] max-w-xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4">
              <div>
                <h3 className="text-base font-bold text-[#141414]">
                  {editingAnsamId
                    ? 'تعديل سجل تسفير مكتب أنسام الرحيل'
                    : 'تسجيل تسليم عاملة للنقل الجماعي (مكتب أنسام الرحيل)'}
                </h3>
                <p className="text-xs text-[#707070] mt-0.5">
                  توثيق استلام وتسليم مكتب أنسام الرحيل وتحديد مكتب الاستقدام التابع له العاملة بالضبط
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAnsamModal(false)}
                className="p-2 rounded-full bg-[#f3f3f3] text-[#141414]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAnsam} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    رقم إيصال / تذكرة أنسام الرحيل
                  </label>
                  <input
                    type="text"
                    value={ansamForm.receipt_no}
                    onChange={(e) => setAnsamForm((p) => ({ ...p, receipt_no: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    مكتب الاستقدام التابعة له العاملة *
                  </label>
                  <select
                    value={ansamForm.recruitment_office_code}
                    onChange={(e) =>
                      setAnsamForm((p) => ({
                        ...p,
                        recruitment_office_code: e.target.value as RecruitmentOfficeCode,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    {RECRUITMENT_OFFICE_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.nameAr}
                      </option>
                    ))}
                  </select>
                </div>

                {ansamForm.recruitment_office_code === 'OTHER' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      اسم مكتب الاستقدام بالتحديد *
                    </label>
                    <input
                      type="text"
                      required
                      value={ansamForm.custom_office_name}
                      onChange={(e) =>
                        setAnsamForm((p) => ({ ...p, custom_office_name: e.target.value }))
                      }
                      placeholder="اكتب اسم مكتب الاستقدام..."
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    اسم العاملة *
                  </label>
                  <input
                    type="text"
                    required
                    value={ansamForm.worker_name}
                    onChange={(e) => setAnsamForm((p) => ({ ...p, worker_name: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      الجنسية
                    </label>
                    <input
                      type="text"
                      value={ansamForm.nationality}
                      onChange={(e) => setAnsamForm((p) => ({ ...p, nationality: e.target.value }))}
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      رقم الجواز
                    </label>
                    <input
                      type="text"
                      value={ansamForm.passport_number}
                      onChange={(e) =>
                        setAnsamForm((p) => ({ ...p, passport_number: e.target.value }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      تاريخ تسليمها لأنسام الرحيل
                    </label>
                    <input
                      type="date"
                      value={ansamForm.handed_to_ansam_date}
                      onChange={(e) =>
                        setAnsamForm((p) => ({ ...p, handed_to_ansam_date: e.target.value }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      الساعة
                    </label>
                    <input
                      type="time"
                      value={ansamForm.handed_to_ansam_time}
                      onChange={(e) =>
                        setAnsamForm((p) => ({ ...p, handed_to_ansam_time: e.target.value }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    السائق المسلم لمكتب أنسام الرحيل
                  </label>
                  <select
                    value={ansamForm.delivering_driver_name}
                    onChange={(e) =>
                      setAnsamForm((p) => ({ ...p, delivering_driver_name: e.target.value }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    {driversDirectory.map((d) => (
                      <option key={d.email} value={d.nameAr}>
                        {d.nameAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      مدينة الانطلاق
                    </label>
                    <input
                      type="text"
                      value={ansamForm.departure_city}
                      onChange={(e) =>
                        setAnsamForm((p) => ({ ...p, departure_city: e.target.value }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      مدينة الوصول *
                    </label>
                    <input
                      type="text"
                      required
                      value={ansamForm.destination_city}
                      onChange={(e) =>
                        setAnsamForm((p) => ({ ...p, destination_city: e.target.value }))
                      }
                      placeholder="جدة / الدمام / أبها..."
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    اسم العميل المستلم
                  </label>
                  <input
                    type="text"
                    value={ansamForm.client_name}
                    onChange={(e) => setAnsamForm((p) => ({ ...p, client_name: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    جوال العميل
                  </label>
                  <input
                    type="text"
                    value={ansamForm.client_phone}
                    onChange={(e) => setAnsamForm((p) => ({ ...p, client_phone: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    قيمة التذكرة (⃁)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={ansamForm.ticket_cost_sar}
                    onChange={(e) =>
                      setAnsamForm((p) => ({ ...p, ticket_cost_sar: Number(e.target.value) }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    حالة التسليم لدى مكتب أنسام الرحيل
                  </label>
                  <select
                    value={ansamForm.ansam_status}
                    onChange={(e) =>
                      setAnsamForm((p) => ({
                        ...p,
                        ansam_status: e.target.value as AnsamTransportStatus,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    <option value="استلمها مكتب أنسام الرحيل (بالطريق)">
                      استلمها مكتب أنسام الرحيل (بالطريق)
                    </option>
                    <option value="سلمها مكتب أنسام الرحيل للعميل">
                      سلمها مكتب أنسام الرحيل للعميل
                    </option>
                    <option value="مرتجع للسكن">مرتجع للسكن</option>
                    <option value="ملغي">ملغي</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAnsamModal(false)}
                  className="px-5 py-2.5 rounded-full border border-[#e0e0e0] text-xs font-semibold text-[#262626]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>حفظ في سجل أنسام الرحيل</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 4: AMYAL TRAVEL TICKET FORM
         ===================================================================== */}
      {showAmyalModal && (
        <div className="fixed inset-0 z-50 bg-[#141414]/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] max-w-xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4">
              <div>
                <h3 className="text-base font-bold text-[#141414]">
                  {editingAmyalId ? 'تعديل تذكرة سفر (أميال)' : 'تسجيل تذكرة سفر جديدة تبع أميال'}
                </h3>
                <p className="text-xs text-[#707070] mt-0.5">
                  ربط تذاكر أميال بمكتب الاستقدام وجدول حركة الوصول والتسفير
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAmyalModal(false)}
                className="p-2 rounded-full bg-[#f3f3f3] text-[#141414]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAmyal} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    رقم الحجز (PNR) *
                  </label>
                  <input
                    type="text"
                    required
                    value={amyalForm.pnr_code}
                    onChange={(e) => setAmyalForm((p) => ({ ...p, pnr_code: e.target.value }))}
                    placeholder="ABC123"
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    رقم التذكرة الإلكترونية
                  </label>
                  <input
                    type="text"
                    value={amyalForm.ticket_number}
                    onChange={(e) => setAmyalForm((p) => ({ ...p, ticket_number: e.target.value }))}
                    placeholder="065-2400112233"
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    تصنيف التذكرة
                  </label>
                  <select
                    value={amyalForm.ticket_scope}
                    onChange={(e) =>
                      setAmyalForm((p) => ({
                        ...p,
                        ticket_scope: e.target.value as AmyalTicketScope,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    <option value="قدوم دولي">قدوم دولي</option>
                    <option value="طيران داخلي">طيران داخلي</option>
                    <option value="خروج نهائي / ترحيل">خروج نهائي / ترحيل</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    مكتب الاستقدام التابعة له العاملة
                  </label>
                  <select
                    value={amyalForm.recruitment_office_code}
                    onChange={(e) =>
                      setAmyalForm((p) => ({
                        ...p,
                        recruitment_office_code: e.target.value as RecruitmentOfficeCode,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    {RECRUITMENT_OFFICE_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.nameAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    اسم العاملة *
                  </label>
                  <input
                    type="text"
                    required
                    value={amyalForm.worker_name}
                    onChange={(e) => setAmyalForm((p) => ({ ...p, worker_name: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      الجنسية
                    </label>
                    <input
                      type="text"
                      value={amyalForm.nationality}
                      onChange={(e) => setAmyalForm((p) => ({ ...p, nationality: e.target.value }))}
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      رقم الجواز
                    </label>
                    <input
                      type="text"
                      value={amyalForm.passport_number}
                      onChange={(e) =>
                        setAmyalForm((p) => ({ ...p, passport_number: e.target.value }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    شركة الطيران
                  </label>
                  <input
                    type="text"
                    value={amyalForm.airline}
                    onChange={(e) => setAmyalForm((p) => ({ ...p, airline: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">من</label>
                    <input
                      type="text"
                      value={amyalForm.from_city}
                      onChange={(e) => setAmyalForm((p) => ({ ...p, from_city: e.target.value }))}
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">إلى</label>
                    <input
                      type="text"
                      value={amyalForm.to_city}
                      onChange={(e) => setAmyalForm((p) => ({ ...p, to_city: e.target.value }))}
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      تاريخ الرحلة
                    </label>
                    <input
                      type="date"
                      value={amyalForm.flight_date}
                      onChange={(e) => setAmyalForm((p) => ({ ...p, flight_date: e.target.value }))}
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">الوقت</label>
                    <input
                      type="time"
                      value={amyalForm.flight_time}
                      onChange={(e) => setAmyalForm((p) => ({ ...p, flight_time: e.target.value }))}
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    تكلفة التذكرة (⃁)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={amyalForm.ticket_cost_sar}
                    onChange={(e) =>
                      setAmyalForm((p) => ({ ...p, ticket_cost_sar: Number(e.target.value) }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">الحالة</label>
                  <select
                    value={amyalForm.status}
                    onChange={(e) =>
                      setAmyalForm((p) => ({ ...p, status: e.target.value as AmyalTicketStatus }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    <option value="صادرة ومؤكدة">صادرة ومؤكدة</option>
                    <option value="مستخدمة (تم السفر)">مستخدمة (تم السفر)</option>
                    <option value="مؤجلة">مؤجلة</option>
                    <option value="ملغاة / مستردة">ملغاة / مستردة</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAmyalModal(false)}
                  className="px-5 py-2.5 rounded-full border border-[#e0e0e0] text-xs font-semibold text-[#262626]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>حفظ تذكرة أميال</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

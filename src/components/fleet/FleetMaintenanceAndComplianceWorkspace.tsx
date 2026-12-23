import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Car,
  Check,
  CreditCard,
  Edit,
  FileCheck,
  Fuel,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Wrench,
  X,
} from 'lucide-react';
import { ExportDropdown } from '../common/ExportDropdown';
import { useAppStore } from '../../stores/appStore';
import { formatSaudiRiyal } from '../../utils/saudiRiyal';
import {
  type FleetFourClassificationFilter,
  type FleetMaintenanceChannel,
  type FleetMaintenanceRecord,
  type FleetVehicleRecord,
  type VehicleMaintenanceScope,
  type VehicleOwnershipCategory,
  type WaaieChipStatus,
  computeFleetFourTierSummary,
  evaluateDocumentExpiry,
  filterVehiclesByFourClassification,
  fleetAndMovementService,
  formatVehicleMaintenanceScopeLabelAr,
  formatVehicleOwnershipLabelAr,
  getOfficialDriversDirectory,
} from '../../services/fleetAndMovementService';

export type FleetSubTabKey = 'vehicles' | 'compliance' | 'maintenance';

interface FleetMaintenanceAndComplianceWorkspaceProps {
  activeSubTab: FleetSubTabKey;
  onChangeSubTab: (sub: FleetSubTabKey) => void;
  companyScope?: string;
  vehicles: FleetVehicleRecord[];
  maintenanceLogs: FleetMaintenanceRecord[];
  onVehiclesUpdated: (next: FleetVehicleRecord[]) => void;
  onMaintenanceUpdated: (next: FleetMaintenanceRecord[]) => void;
}

export const FleetMaintenanceAndComplianceWorkspace: React.FC<
  FleetMaintenanceAndComplianceWorkspaceProps
> = ({
  activeSubTab,
  onChangeSubTab,
  companyScope,
  vehicles,
  maintenanceLogs,
  onVehiclesUpdated,
  onMaintenanceUpdated,
}) => {
  const { addNotification } = useAppStore();
  const driversDirectory = useMemo(() => getOfficialDriversDirectory(), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const oneYearLaterIso = useMemo(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  }, []);

  // Filters
  const [fourTierFilter, setFourTierFilter] = useState<FleetFourClassificationFilter>('ALL');
  const [vehicleSearch, setVehicleSearch] = useState('');

  const [complianceFocus, setComplianceFocus] = useState<
    'ALL_RENEWALS' | 'INSURANCE' | 'MVPI' | 'LICENSE' | 'WAAIE' | 'ALL_FLEET'
  >('ALL_RENEWALS');
  const [complianceSearch, setComplianceSearch] = useState('');

  const [maintChannelFilter, setMaintChannelFilter] = useState<'ALL' | FleetMaintenanceChannel>('ALL');
  const [maintSearch, setMaintSearch] = useState('');

  // Modals
  const [showVehicleModal, setShowVehicleModal] = useState(false);
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);

  const [showMaintModal, setShowMaintModal] = useState(false);

  const defaultDriver = driversDirectory[0] || {
    email: 'a.hindi.driver@kas.sa',
    nameAr: 'عبدالرحمن السائق',
    branch: 'حركة النقل - الرياض',
    defaultPhone: '0540010065',
  };

  const [vehicleForm, setVehicleForm] = useState({
    plate_number: '',
    vin_number: '',
    make_model: '',
    model_year: 2026,
    vehicle_type: 'فان عائلي / نقل عاملات' as FleetVehicleRecord['vehicle_type'],
    ownership_category: 'COMPANY' as VehicleOwnershipCategory,
    maintenance_scope: 'PETROMIN' as VehicleMaintenanceScope,
    bank_name: '',
    bank_contract_no: '',
    petromin_contract_no: '',
    insurance_company: 'التعاونية للتأمين',
    insurance_policy_no: '',
    insurance_type: 'شامل' as FleetVehicleRecord['insurance_type'],
    insurance_expiry: oneYearLaterIso,
    mvpi_certificate_no: '',
    mvpi_last_date: todayIso,
    mvpi_expiry: oneYearLaterIso,
    license_serial_no: '',
    registration_type: 'نقل خاص' as FleetVehicleRecord['registration_type'],
    license_expiry: oneYearLaterIso,
    waaie_chip_number: '',
    waaie_chip_status: 'نشطة' as WaaieChipStatus,
    waaie_fuel_type: 'بنزين 91' as FleetVehicleRecord['waaie_fuel_type'],
    waaie_monthly_limit_sar: 1500,
    waaie_consumed_month_sar: 0,
    current_odometer_km: 15000,
    next_service_km: 25000,
    assigned_driver_email: defaultDriver.email,
    assigned_driver_name: defaultDriver.nameAr,
    assigned_driver_phone: defaultDriver.defaultPhone,
    status: 'نشطة بالخدمة' as FleetVehicleRecord['status'],
    notes: '',
  });

  const [maintForm, setMaintForm] = useState({
    vehicle_id: '',
    plate_number: '',
    make_model: '',
    maintenance_channel: 'مركز بترومين المعتمد' as FleetMaintenanceChannel,
    service_type: 'غيار زيت وفلاتر دورية' as FleetMaintenanceRecord['service_type'],
    workshop_or_branch_name: 'مركز بترومين - الرياض',
    work_order_or_invoice_no: '',
    odometer_km: 0,
    next_due_km: 0,
    cost_before_vat: 0,
    driver_name: defaultDriver.nameAr,
    service_date: todayIso,
    status: 'مكتمل' as FleetMaintenanceRecord['status'],
    notes: '',
  });

  // ==========================================================================
  // SUMMARY & FILTERED COMPUTATIONS
  // ==========================================================================

  const fleetSummary = useMemo(() => computeFleetFourTierSummary(vehicles), [vehicles]);

  const filteredVehicles = useMemo(() => {
    const byBucket = filterVehiclesByFourClassification(vehicles, fourTierFilter);
    const q = vehicleSearch.trim().toLowerCase();
    if (!q) return byBucket;
    return byBucket.filter(
      (v) =>
        v.plate_number.toLowerCase().includes(q) ||
        v.make_model.toLowerCase().includes(q) ||
        v.vin_number.toLowerCase().includes(q) ||
        v.assigned_driver_name.toLowerCase().includes(q) ||
        v.waaie_chip_number.toLowerCase().includes(q) ||
        v.bank_name.toLowerCase().includes(q)
    );
  }, [vehicles, fourTierFilter, vehicleSearch]);

  const complianceRows = useMemo(() => {
    const q = complianceSearch.trim().toLowerCase();
    return vehicles
      .map((v) => {
        const insEval = evaluateDocumentExpiry(v.insurance_expiry);
        const mvpiEval = evaluateDocumentExpiry(v.mvpi_expiry);
        const licEval = evaluateDocumentExpiry(v.license_expiry);
        const waaieNeedsAction = !v.waaie_chip_number || v.waaie_chip_status !== 'نشطة';
        const anyActionNeeded =
          insEval.needsRenewal || mvpiEval.needsRenewal || licEval.needsRenewal || waaieNeedsAction;
        return {
          vehicle: v,
          insEval,
          mvpiEval,
          licEval,
          waaieNeedsAction,
          anyActionNeeded,
        };
      })
      .filter((item) => {
        if (complianceFocus === 'ALL_RENEWALS' && !item.anyActionNeeded) return false;
        if (complianceFocus === 'INSURANCE' && !item.insEval.needsRenewal) return false;
        if (complianceFocus === 'MVPI' && !item.mvpiEval.needsRenewal) return false;
        if (complianceFocus === 'LICENSE' && !item.licEval.needsRenewal) return false;
        if (complianceFocus === 'WAAIE' && !item.waaieNeedsAction) return false;
        if (!q) return true;
        return (
          item.vehicle.plate_number.toLowerCase().includes(q) ||
          item.vehicle.make_model.toLowerCase().includes(q) ||
          item.vehicle.insurance_company.toLowerCase().includes(q) ||
          item.vehicle.waaie_chip_number.toLowerCase().includes(q) ||
          item.vehicle.assigned_driver_name.toLowerCase().includes(q)
        );
      });
  }, [vehicles, complianceFocus, complianceSearch]);

  const filteredMaintenance = useMemo(() => {
    const q = maintSearch.trim().toLowerCase();
    return maintenanceLogs.filter((m) => {
      if (maintChannelFilter !== 'ALL' && m.maintenance_channel !== maintChannelFilter) {
        return false;
      }
      if (!q) return true;
      return (
        m.plate_number.toLowerCase().includes(q) ||
        m.make_model.toLowerCase().includes(q) ||
        m.workshop_or_branch_name.toLowerCase().includes(q) ||
        m.work_order_or_invoice_no.toLowerCase().includes(q) ||
        m.driver_name.toLowerCase().includes(q)
      );
    });
  }, [maintenanceLogs, maintChannelFilter, maintSearch]);

  const maintenanceFinancialSummary = useMemo(() => {
    let petrominOrders = 0;
    let outsideOrders = 0;
    let totalSpentSar = 0;
    for (const m of maintenanceLogs) {
      if (m.maintenance_channel === 'مركز بترومين المعتمد') petrominOrders += 1;
      else outsideOrders += 1;
      totalSpentSar += Number(m.total_cost_sar) || 0;
    }
    return { petrominOrders, outsideOrders, totalSpentSar };
  }, [maintenanceLogs]);

  // ==========================================================================
  // VEHICLE CRUD & EXCEL IMPORT HANDLERS
  // ==========================================================================

  const handleOpenNewVehicle = () => {
    setEditingVehicleId(null);
    setVehicleForm({
      plate_number: '',
      vin_number: '',
      make_model: '',
      model_year: 2026,
      vehicle_type: 'فان عائلي / نقل عاملات',
      ownership_category:
        fourTierFilter === 'BANK_FINANCED' ? 'BANK' : 'COMPANY',
      maintenance_scope:
        fourTierFilter === 'OUTSIDE_PETROMIN' ? 'OUTSIDE_PETROMIN' : 'PETROMIN',
      bank_name: '',
      bank_contract_no: '',
      petromin_contract_no: '',
      insurance_company: 'التعاونية للتأمين',
      insurance_policy_no: '',
      insurance_type: 'شامل',
      insurance_expiry: oneYearLaterIso,
      mvpi_certificate_no: '',
      mvpi_last_date: todayIso,
      mvpi_expiry: oneYearLaterIso,
      license_serial_no: '',
      registration_type: 'نقل خاص',
      license_expiry: oneYearLaterIso,
      waaie_chip_number: '',
      waaie_chip_status: 'نشطة',
      waaie_fuel_type: 'بنزين 91',
      waaie_monthly_limit_sar: 1500,
      waaie_consumed_month_sar: 0,
      current_odometer_km: 15000,
      next_service_km: 25000,
      assigned_driver_email: defaultDriver.email,
      assigned_driver_name: defaultDriver.nameAr,
      assigned_driver_phone: defaultDriver.defaultPhone,
      status: 'نشطة بالخدمة',
      notes: '',
    });
    setShowVehicleModal(true);
  };

  const handleEditVehicle = (v: FleetVehicleRecord) => {
    setEditingVehicleId(v.id);
    setVehicleForm({
      plate_number: v.plate_number,
      vin_number: v.vin_number,
      make_model: v.make_model,
      model_year: v.model_year,
      vehicle_type: v.vehicle_type,
      ownership_category: v.ownership_category,
      maintenance_scope: v.maintenance_scope,
      bank_name: v.bank_name,
      bank_contract_no: v.bank_contract_no,
      petromin_contract_no: v.petromin_contract_no,
      insurance_company: v.insurance_company,
      insurance_policy_no: v.insurance_policy_no,
      insurance_type: v.insurance_type,
      insurance_expiry: v.insurance_expiry,
      mvpi_certificate_no: v.mvpi_certificate_no,
      mvpi_last_date: v.mvpi_last_date,
      mvpi_expiry: v.mvpi_expiry,
      license_serial_no: v.license_serial_no,
      registration_type: v.registration_type,
      license_expiry: v.license_expiry,
      waaie_chip_number: v.waaie_chip_number,
      waaie_chip_status: v.waaie_chip_status,
      waaie_fuel_type: v.waaie_fuel_type,
      waaie_monthly_limit_sar: v.waaie_monthly_limit_sar,
      waaie_consumed_month_sar: v.waaie_consumed_month_sar,
      current_odometer_km: v.current_odometer_km,
      next_service_km: v.next_service_km,
      assigned_driver_email: v.assigned_driver_email,
      assigned_driver_name: v.assigned_driver_name,
      assigned_driver_phone: v.assigned_driver_phone,
      status: v.status,
      notes: v.notes,
    });
    setShowVehicleModal(true);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vehicleForm.plate_number.trim() || !vehicleForm.make_model.trim()) {
      addNotification({
        title: 'بيانات السيارة مطلوبة',
        message: 'يرجى إدخال رقم اللوحة ونوع وموديل السيارة.',
        type: 'warning',
      });
      return;
    }

    const existing = editingVehicleId ? vehicles.find((x) => x.id === editingVehicleId) : undefined;
    const vehicleCode =
      existing?.vehicle_code ||
      `FLT-${String(vehicles.length + 1).padStart(3, '0')}`;

    const updated = await fleetAndMovementService.saveVehicle(
      {
        id: editingVehicleId || undefined,
        company_id: companyScope && companyScope !== 'all' ? companyScope : 'DAR',
        vehicle_code: vehicleCode,
        ...vehicleForm,
        plate_number: vehicleForm.plate_number.trim(),
        make_model: vehicleForm.make_model.trim(),
      },
      companyScope
    );

    onVehiclesUpdated(updated);
    setShowVehicleModal(false);
    addNotification({
      title: 'تم حفظ بيانات السيارة',
      message: `تم توثيق السيارة (${vehicleForm.plate_number}) ضمن تصنيف (${formatVehicleOwnershipLabelAr(
        vehicleForm.ownership_category
      )} • ${formatVehicleMaintenanceScopeLabelAr(vehicleForm.maintenance_scope)}).`,
      type: 'success',
    });
  };

  const handleDeleteVehicle = async (id: string) => {
    const updated = await fleetAndMovementService.deleteVehicle(id, companyScope);
    onVehiclesUpdated(updated);
    addNotification({
      title: 'حذف سيارة من السجل',
      message: 'تم حذف السيارة من حصر الأسطول.',
      type: 'info',
    });
  };

  const handleImportVehiclesExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(firstSheet, { defval: '' });

      if (!rows.length) {
        addNotification({
          title: 'ملف فارغ',
          message: 'لم يتم العثور على صفوف سيارات في ملف Excel.',
          type: 'warning',
        });
        return;
      }

      let currentList = vehicles;
      let importedCount = 0;

      for (const row of rows) {
        const plate = String(
          row['رقم اللوحة'] || row['اللوحة'] || row['plate_number'] || ''
        ).trim();
        const model = String(
          row['النوع والموديل'] || row['السيارة'] || row['النوع'] || row['make_model'] || ''
        ).trim();
        if (!plate && !model) continue;

        const rawOwnership = String(row['الملكية'] || row['التصنيف'] || '').trim();
        const rawMaint = String(row['نطاق الصيانة'] || row['بترومين'] || row['التصنيف'] || '').trim();

        const ownership_category: VehicleOwnershipCategory = rawOwnership.includes('بنك')
          ? 'BANK'
          : 'COMPANY';
        const maintenance_scope: VehicleMaintenanceScope = rawMaint.includes('خارج')
          ? 'OUTSIDE_PETROMIN'
          : 'PETROMIN';

        currentList = await fleetAndMovementService.saveVehicle(
          {
            company_id: companyScope && companyScope !== 'all' ? companyScope : 'DAR',
            vehicle_code: `FLT-${String(currentList.length + 1).padStart(3, '0')}`,
            plate_number: plate || `بدون لوحة ${importedCount + 1}`,
            vin_number: String(row['رقم الهيكل'] || row['VIN'] || '').trim(),
            make_model: model || 'مركبة أسطول',
            model_year: Number(row['سنة الصنع'] || row['الموديل'] || 2025) || 2025,
            vehicle_type: 'فان عائلي / نقل عاملات',
            ownership_category,
            maintenance_scope,
            bank_name: String(row['البنك'] || '').trim(),
            bank_contract_no: String(row['رقم عقد البنك'] || '').trim(),
            petromin_contract_no: String(row['عقد بترومين'] || '').trim(),
            insurance_company: String(row['شركة التأمين'] || 'التعاونية').trim(),
            insurance_policy_no: String(row['وثيقة التأمين'] || '').trim(),
            insurance_type: 'شامل',
            insurance_expiry: String(row['انتهاء التأمين'] || oneYearLaterIso).slice(0, 10),
            mvpi_certificate_no: '',
            mvpi_last_date: todayIso,
            mvpi_expiry: String(row['انتهاء الفحص الدوري'] || oneYearLaterIso).slice(0, 10),
            license_serial_no: String(row['الرقم التسلسلي'] || '').trim(),
            registration_type: 'نقل خاص',
            license_expiry: String(row['انتهاء رخصة السير'] || row['رخصة السيارة'] || oneYearLaterIso).slice(0, 10),
            waaie_chip_number: String(row['شريحة واعي'] || row['رقم شريحة واعي'] || '').trim(),
            waaie_chip_status: String(row['شريحة واعي'] || '').trim() ? 'نشطة' : 'تحتاج إصدار',
            waaie_fuel_type: 'بنزين 91',
            waaie_monthly_limit_sar: Number(row['سقف واعي'] || 1500) || 1500,
            waaie_consumed_month_sar: 0,
            current_odometer_km: Number(row['العداد'] || 0) || 0,
            next_service_km: (Number(row['العداد'] || 0) || 0) + 10000,
            assigned_driver_email: defaultDriver.email,
            assigned_driver_name: String(row['السائق'] || defaultDriver.nameAr).trim(),
            assigned_driver_phone: defaultDriver.defaultPhone,
            status: 'نشطة بالخدمة',
            notes: 'مستوردة من ملف Excel',
          },
          companyScope
        );
        importedCount += 1;
      }

      onVehiclesUpdated(currentList);
      addNotification({
        title: 'تم استيراد حصر السيارات بنجاح',
        message: `تم استيراد وتصنيف (${importedCount}) سيارة من ملف Excel.`,
        type: 'success',
      });
    } catch {
      addNotification({
        title: 'تعذر قراءة الملف',
        message: 'يرجى التأكد من رفع ملف Excel صالح (.xlsx أو .csv).',
        type: 'error',
      });
    }
  };

  // ==========================================================================
  // MAINTENANCE HANDLERS
  // ==========================================================================

  const handleOpenNewMaintenance = (preselectedVehicle?: FleetVehicleRecord) => {
    const targetVeh = preselectedVehicle || vehicles[0];
    const autoChannel: FleetMaintenanceChannel =
      targetVeh?.maintenance_scope === 'OUTSIDE_PETROMIN'
        ? 'ورشة خارج نطاق بترومين'
        : 'مركز بترومين المعتمد';

    setMaintForm({
      vehicle_id: targetVeh?.id || '',
      plate_number: targetVeh?.plate_number || '',
      make_model: targetVeh?.make_model || '',
      maintenance_channel: autoChannel,
      service_type: 'غيار زيت وفلاتر دورية',
      workshop_or_branch_name:
        autoChannel === 'مركز بترومين المعتمد'
          ? 'مركز بترومين المعتمد - الرياض'
          : 'ورشة صيانة معتمدة خارج بترومين',
      work_order_or_invoice_no: '',
      odometer_km: targetVeh?.current_odometer_km || 0,
      next_due_km: (targetVeh?.current_odometer_km || 0) + 10000,
      cost_before_vat: autoChannel === 'مركز بترومين المعتمد' ? 0 : 350,
      driver_name: targetVeh?.assigned_driver_name || defaultDriver.nameAr,
      service_date: todayIso,
      status: 'مكتمل',
      notes: '',
    });
    setShowMaintModal(true);
  };

  const handleSaveMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!maintForm.plate_number.trim()) {
      addNotification({
        title: 'بيانات السيارة مطلوبة',
        message: 'يرجى اختيار السيارة أو كتابة رقم اللوحة.',
        type: 'warning',
      });
      return;
    }

    const baseCost = Number(maintForm.cost_before_vat) || 0;
    const vat = Number((baseCost * 0.15).toFixed(2));
    const total = Number((baseCost + vat).toFixed(2));

    const updatedLogs = await fleetAndMovementService.addMaintenanceLog(
      {
        company_id: companyScope && companyScope !== 'all' ? companyScope : 'DAR',
        order_no: `MNT-${new Date().getFullYear()}-${String(maintenanceLogs.length + 1).padStart(4, '0')}`,
        vehicle_id: maintForm.vehicle_id,
        plate_number: maintForm.plate_number.trim(),
        make_model: maintForm.make_model.trim(),
        maintenance_channel: maintForm.maintenance_channel,
        service_type: maintForm.service_type,
        workshop_or_branch_name: maintForm.workshop_or_branch_name.trim(),
        work_order_or_invoice_no: maintForm.work_order_or_invoice_no.trim(),
        odometer_km: Number(maintForm.odometer_km) || 0,
        next_due_km: Number(maintForm.next_due_km) || 0,
        cost_before_vat: baseCost,
        vat_amount: vat,
        total_cost_sar: total,
        driver_name: maintForm.driver_name.trim(),
        service_date: maintForm.service_date,
        status: maintForm.status,
        notes: maintForm.notes.trim(),
      },
      companyScope
    );

    onMaintenanceUpdated(updatedLogs);
    const refreshedVehicles = await fleetAndMovementService.listVehicles(companyScope);
    onVehiclesUpdated(refreshedVehicles);
    setShowMaintModal(false);

    addNotification({
      title: 'تم تسجيل أمر صيانة السيارة',
      message: `تم توثيق صيانة السيارة (${maintForm.plate_number}) وتحديث عداد الصيانة القادمة.`,
      type: 'success',
    });
  };

  const handleDeleteMaintenance = async (id: string) => {
    const updated = await fleetAndMovementService.deleteMaintenanceLog(id, companyScope);
    onMaintenanceUpdated(updated);
    addNotification({
      title: 'حذف سجل صيانة',
      message: 'تم حذف أمر الصيانة من السجل.',
      type: 'info',
    });
  };

  return (
    <div className="space-y-6">
      {/* Sub-Navigation Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#f3f3f3] p-2 rounded-full border border-[#e0e0e0]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeSubTab('vehicles')}
            className={`px-5 py-2.5 rounded-full text-xs font-semibold transition-colors flex items-center gap-2 ${
              activeSubTab === 'vehicles'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-transparent text-[#262626] hover:bg-[#e0e0e0]'
            }`}
          >
            <Car className="w-4 h-4" />
            <span>حصر السيارات وتصنيفها (الفئات الـ 4)</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#ffffff]/20">
              {fleetSummary.totalVehicles}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubTab('compliance')}
            className={`px-5 py-2.5 rounded-full text-xs font-semibold transition-colors flex items-center gap-2 ${
              activeSubTab === 'compliance'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-transparent text-[#262626] hover:bg-[#e0e0e0]'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>التأمين • الفحص الدوري • رخص السيارات • شريحة واعي</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#ffffff]/20">
              {fleetSummary.insuranceNeedsRenewalCount +
                fleetSummary.mvpiNeedsRenewalCount +
                fleetSummary.licenseNeedsRenewalCount +
                fleetSummary.waaieIssueCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubTab('maintenance')}
            className={`px-5 py-2.5 rounded-full text-xs font-semibold transition-colors flex items-center gap-2 ${
              activeSubTab === 'maintenance'
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-transparent text-[#262626] hover:bg-[#e0e0e0]'
            }`}
          >
            <Wrench className="w-4 h-4" />
            <span>صيانة السيارات (بترومين / خارج نطاق بترومين)</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#ffffff]/20">
              {maintenanceLogs.length}
            </span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          SUB-TAB 1: VEHICLE INVENTORY & 4-TIER CLASSIFICATION
         ===================================================================== */}
      {activeSubTab === 'vehicles' && (
        <div className="space-y-6">
          {/* The 4 Official Classification Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <button
              type="button"
              onClick={() => setFourTierFilter('ALL')}
              className={`text-right rounded-[24px] p-4 border transition-colors ${
                fourTierFilter === 'ALL'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
              }`}
            >
              <div className="text-[11px] opacity-75 font-semibold">إجمالي حصر الأسطول</div>
              <div className="text-2xl font-bold mt-1.5">{fleetSummary.totalVehicles}</div>
              <div className="text-[10px] opacity-75 mt-1">كافة السيارات المسجلة</div>
            </button>

            <button
              type="button"
              onClick={() => setFourTierFilter('COMPANY_OWNED')}
              className={`text-right rounded-[24px] p-4 border transition-colors ${
                fourTierFilter === 'COMPANY_OWNED'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
              }`}
            >
              <div className="text-[11px] opacity-75 font-semibold">1. السيارات التابعة للشركة</div>
              <div className="text-2xl font-bold mt-1.5">{fleetSummary.companyOwnedCount}</div>
              <div className="text-[10px] opacity-75 mt-1">ملكية مباشرة للشركة</div>
            </button>

            <button
              type="button"
              onClick={() => setFourTierFilter('BANK_FINANCED')}
              className={`text-right rounded-[24px] p-4 border transition-colors ${
                fourTierFilter === 'BANK_FINANCED'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
              }`}
            >
              <div className="text-[11px] opacity-75 font-semibold">2. السيارات التابعة للبنك</div>
              <div className="text-2xl font-bold mt-1.5">{fleetSummary.bankFinancedCount}</div>
              <div className="text-[10px] opacity-75 mt-1">تمويل بنكي / تأجير تمويلي</div>
            </button>

            <button
              type="button"
              onClick={() => setFourTierFilter('PETROMIN_SCOPE')}
              className={`text-right rounded-[24px] p-4 border transition-colors ${
                fourTierFilter === 'PETROMIN_SCOPE'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
              }`}
            >
              <div className="text-[11px] opacity-75 font-semibold">
                3. السيارات التابعة لشركة بترومين
              </div>
              <div className="text-2xl font-bold mt-1.5">{fleetSummary.petrominScopeCount}</div>
              <div className="text-[10px] opacity-75 mt-1">ضمن عقد صيانة بترومين</div>
            </button>

            <button
              type="button"
              onClick={() => setFourTierFilter('OUTSIDE_PETROMIN')}
              className={`text-right rounded-[24px] p-4 border transition-colors ${
                fourTierFilter === 'OUTSIDE_PETROMIN'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
              }`}
            >
              <div className="text-[11px] opacity-75 font-semibold">
                4. السيارات خارج نطاق بترومين
              </div>
              <div className="text-2xl font-bold mt-1.5">{fleetSummary.outsidePetrominCount}</div>
              <div className="text-[10px] opacity-75 mt-1">صيانة ورش خارجية معتمدة</div>
            </button>
          </div>

          {/* Vehicles Toolbar & Table */}
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={vehicleSearch}
                  onChange={(e) => setVehicleSearch(e.target.value)}
                  placeholder="بحث برقم اللوحة، الموديل، شريحة واعي، البنك، السائق..."
                  className="w-full bg-[#f0f0f0] text-[#141414] rounded-[16px] pr-10 pl-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportVehiclesExcel}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-xs font-semibold hover:bg-[#e0e0e0] flex items-center gap-1.5"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>استيراد كشف السيارات (Excel)</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenNewVehicle}
                  className="px-5 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة سيارة جديدة للحصر</span>
                </button>

                <ExportDropdown
                  sectionKey="fleet_vehicles"
                  data={filteredVehicles}
                  customTitle="كشف حصر وتصنيف السيارات والوثائق وشريحة واعي"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[11px] font-bold text-[#707070]">
                    <th className="py-3 px-3 rounded-r-[12px]">السيارة ورقم اللوحة</th>
                    <th className="py-3 px-3">تصنيف الملكية (شركة / بنك)</th>
                    <th className="py-3 px-3">نطاق الصيانة (بترومين / خارج)</th>
                    <th className="py-3 px-3">شريحة واعي والوقود</th>
                    <th className="py-3 px-3">السائق والعداد</th>
                    <th className="py-3 px-3">صلاحية الوثائق</th>
                    <th className="py-3 px-3 rounded-l-[12px]">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0] text-xs">
                  {filteredVehicles.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-[#707070]">
                        لا توجد سيارات مسجلة ضمن هذا التصنيف حالياً. يمكنك إضافة سيارة يدوياً أو استيراد كشف Excel.
                      </td>
                    </tr>
                  ) : (
                    filteredVehicles.map((v) => {
                      const insEval = evaluateDocumentExpiry(v.insurance_expiry);
                      const mvpiEval = evaluateDocumentExpiry(v.mvpi_expiry);
                      const licEval = evaluateDocumentExpiry(v.license_expiry);

                      return (
                        <tr key={v.id} className="hover:bg-[#f3f3f3]/60">
                          <td className="py-3.5 px-3">
                            <div className="font-bold text-[#141414]">
                              {v.plate_number} • {v.make_model} ({v.model_year})
                            </div>
                            <div className="text-[11px] text-[#707070]">
                              {v.vehicle_type} • هيكل: {v.vin_number || '—'}
                            </div>
                          </td>

                          <td className="py-3.5 px-3">
                            <span className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold text-[#141414]">
                              {formatVehicleOwnershipLabelAr(v.ownership_category)}
                            </span>
                            {v.ownership_category === 'BANK' && v.bank_name && (
                              <div className="text-[11px] text-[#707070] mt-1">
                                البنك: {v.bank_name}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-3">
                            <span
                              className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${
                                v.maintenance_scope === 'PETROMIN'
                                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                  : 'bg-[#ffffff] text-[#262626] border-[#e0e0e0]'
                              }`}
                            >
                              {formatVehicleMaintenanceScopeLabelAr(v.maintenance_scope)}
                            </span>
                          </td>

                          <td className="py-3.5 px-3">
                            <div className="font-semibold text-[#141414]">
                              شريحة واعي: {v.waaie_chip_number || 'غير مسجلة'}
                            </div>
                            <div className="text-[11px] text-[#707070]">
                              {v.waaie_chip_status} • {v.waaie_fuel_type} • سقف{' '}
                              {formatSaudiRiyal(v.waaie_monthly_limit_sar)}
                            </div>
                          </td>

                          <td className="py-3.5 px-3">
                            <div className="font-semibold text-[#141414]">
                              {v.assigned_driver_name || '—'}
                            </div>
                            <div className="text-[11px] text-[#707070]">
                              العداد: {v.current_odometer_km.toLocaleString('en-US')} كم (القادمة:{' '}
                              {v.next_service_km.toLocaleString('en-US')} كم)
                            </div>
                          </td>

                          <td className="py-3.5 px-3 space-y-1 text-[11px]">
                            <div className={insEval.needsRenewal ? 'font-bold text-[#141414]' : 'text-[#707070]'}>
                              التأمين: {v.insurance_expiry || '—'} ({insEval.needsRenewal ? 'يحتاج تجديد' : 'ساري'})
                            </div>
                            <div className={mvpiEval.needsRenewal ? 'font-bold text-[#141414]' : 'text-[#707070]'}>
                              الفحص: {v.mvpi_expiry || '—'} | الرخصة: {v.license_expiry || '—'}
                            </div>
                          </td>

                          <td className="py-3.5 px-3">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onChangeSubTab('maintenance');
                                  handleOpenNewMaintenance(v);
                                }}
                                className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-semibold text-[#141414] hover:bg-[#e0e0e0]"
                              >
                                تسجيل صيانة
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEditVehicle(v)}
                                className="p-1.5 rounded-full border border-[#e0e0e0] text-[#262626] hover:bg-[#f3f3f3]"
                                title="تعديل"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteVehicle(v.id)}
                                className="p-1.5 rounded-full border border-[#e0e0e0] text-[#707070] hover:bg-[#f3f3f3]"
                                title="حذف"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: INSURANCE, MVPI, VEHICLE LICENSES & WAAIE SMART CHIP RADAR
         ===================================================================== */}
      {activeSubTab === 'compliance' && (
        <div className="space-y-6">
          {/* 4 Compliance Pillars */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => setComplianceFocus('INSURANCE')}
              className={`text-right rounded-[24px] p-5 border transition-colors ${
                complianceFocus === 'INSURANCE'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold opacity-80">وثائق التأمين المطلوب تجديدها</span>
                <ShieldCheck className="w-4 h-4 opacity-75" />
              </div>
              <div className="text-3xl font-bold mt-2">{fleetSummary.insuranceNeedsRenewalCount}</div>
              <div className="text-[11px] opacity-75 mt-1">منتهية أو تنتهي خلال 30 يوماً</div>
            </button>

            <button
              type="button"
              onClick={() => setComplianceFocus('MVPI')}
              className={`text-right rounded-[24px] p-5 border transition-colors ${
                complianceFocus === 'MVPI'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold opacity-80">الفحص الدوري المستحق</span>
                <FileCheck className="w-4 h-4 opacity-75" />
              </div>
              <div className="text-3xl font-bold mt-2">{fleetSummary.mvpiNeedsRenewalCount}</div>
              <div className="text-[11px] opacity-75 mt-1">سيارات تحتاج إدخال للفحص الدوري</div>
            </button>

            <button
              type="button"
              onClick={() => setComplianceFocus('LICENSE')}
              className={`text-right rounded-[24px] p-5 border transition-colors ${
                complianceFocus === 'LICENSE'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold opacity-80">رخص السيارات (استمارة السير)</span>
                <CreditCard className="w-4 h-4 opacity-75" />
              </div>
              <div className="text-3xl font-bold mt-2">{fleetSummary.licenseNeedsRenewalCount}</div>
              <div className="text-[11px] opacity-75 mt-1">تحتاج تجديد رخصة السير</div>
            </button>

            <button
              type="button"
              onClick={() => setComplianceFocus('WAAIE')}
              className={`text-right rounded-[24px] p-5 border transition-colors ${
                complianceFocus === 'WAAIE'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold opacity-80">متابعة شريحة «واعي»</span>
                <Fuel className="w-4 h-4 opacity-75" />
              </div>
              <div className="text-3xl font-bold mt-2">{fleetSummary.waaieIssueCount}</div>
              <div className="text-[11px] opacity-75 mt-1">تحتاج إصدار أو تفعيل شريحة واعي</div>
            </button>
          </div>

          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { key: 'ALL_RENEWALS', label: 'السيارات التي تحتاج تجديد أو إجراء' },
                    { key: 'INSURANCE', label: 'تجديد التأمين فقط' },
                    { key: 'MVPI', label: 'الفحص الدوري فقط' },
                    { key: 'LICENSE', label: 'رخص السيارات فقط' },
                    { key: 'WAAIE', label: 'ملاحظات شريحة واعي' },
                    { key: 'ALL_FLEET', label: 'عرض كافة السيارات' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setComplianceFocus(tab.key)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border ${
                      complianceFocus === tab.key
                        ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                        : 'bg-[#ffffff] text-[#262626] border-[#e0e0e0] hover:bg-[#f3f3f3]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={complianceSearch}
                  onChange={(e) => setComplianceSearch(e.target.value)}
                  placeholder="بحث باللوحة أو شركة التأمين أو رقم شريحة واعي..."
                  className="bg-[#f0f0f0] rounded-[16px] px-3.5 py-2 text-xs text-[#141414]"
                />
                <ExportDropdown
                  sectionKey="fleet_vehicles"
                  data={complianceRows.map((r) => r.vehicle)}
                  customTitle="كشف متابعة صلاحية التأمين والفحص الدوري ورخص السيارات وشريحة واعي"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[11px] font-bold text-[#707070]">
                    <th className="py-3 px-3 rounded-r-[12px]">السيارة والتصنيف</th>
                    <th className="py-3 px-3">التأمين (الشركة والصلاحية)</th>
                    <th className="py-3 px-3">الفحص الدوري</th>
                    <th className="py-3 px-3">رخصة السيارة (الاستمارة)</th>
                    <th className="py-3 px-3">شريحة «واعي» وسقف الوقود</th>
                    <th className="py-3 px-3 rounded-l-[12px]">تحديث الوثائق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0] text-xs">
                  {complianceRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-[#707070]">
                        لا توجد سيارات تحتاج إلى تجديد ضمن هذا الفلتر حالياً.
                      </td>
                    </tr>
                  ) : (
                    complianceRows.map(({ vehicle: v, insEval, mvpiEval, licEval, waaieNeedsAction }) => (
                      <tr key={v.id} className="hover:bg-[#f3f3f3]/60">
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-[#141414]">
                            {v.plate_number} • {v.make_model}
                          </div>
                          <div className="text-[11px] text-[#707070]">
                            {formatVehicleOwnershipLabelAr(v.ownership_category)} •{' '}
                            {formatVehicleMaintenanceScopeLabelAr(v.maintenance_scope)}
                          </div>
                        </td>

                        <td className="py-3.5 px-3">
                          <div className="font-semibold text-[#141414]">
                            {v.insurance_company || '—'} ({v.insurance_type})
                          </div>
                          <div className="text-[11px] text-[#707070]">
                            ينتهي: {v.insurance_expiry || '—'}
                          </div>
                          <span
                            className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              insEval.needsRenewal
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] text-[#262626] border-[#e0e0e0]'
                            }`}
                          >
                            {insEval.labelAr}
                          </span>
                        </td>

                        <td className="py-3.5 px-3">
                          <div className="text-[11px] text-[#141414] font-semibold">
                            ينتهي: {v.mvpi_expiry || '—'}
                          </div>
                          <span
                            className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              mvpiEval.needsRenewal
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] text-[#262626] border-[#e0e0e0]'
                            }`}
                          >
                            {mvpiEval.labelAr}
                          </span>
                        </td>

                        <td className="py-3.5 px-3">
                          <div className="text-[11px] text-[#141414] font-semibold">
                            {v.registration_type} • ينتهي: {v.license_expiry || '—'}
                          </div>
                          <span
                            className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              licEval.needsRenewal
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] text-[#262626] border-[#e0e0e0]'
                            }`}
                          >
                            {licEval.labelAr}
                          </span>
                        </td>

                        <td className="py-3.5 px-3">
                          <div className="font-semibold text-[#141414]">
                            رقم الشريحة: {v.waaie_chip_number || 'غير مركبة'}
                          </div>
                          <div className="text-[11px] text-[#707070]">
                            السقف: {formatSaudiRiyal(v.waaie_monthly_limit_sar)} •{v.waaie_fuel_type}
                          </div>
                          <span
                            className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              waaieNeedsAction
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] text-[#262626] border-[#e0e0e0]'
                            }`}
                          >
                            شريحة واعي: {v.waaie_chip_status}
                          </span>
                        </td>

                        <td className="py-3.5 px-3">
                          <button
                            type="button"
                            onClick={() => handleEditVehicle(v)}
                            className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-semibold hover:bg-[#262626]"
                          >
                            تجديد / تعديل البيانات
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

      {/* =====================================================================
          SUB-TAB 3: VEHICLE MAINTENANCE (PETROMIN VS OUTSIDE PETROMIN)
         ===================================================================== */}
      {activeSubTab === 'maintenance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">أوامر صيانة مراكز بترومين</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">
                {maintenanceFinancialSummary.petrominOrders}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">
                السيارات التابعة لبترومين: {fleetSummary.petrominScopeCount}
              </div>
            </div>

            <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">أوامر صيانة خارج نطاق بترومين</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">
                {maintenanceFinancialSummary.outsideOrders}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">
                السيارات خارج بترومين: {fleetSummary.outsidePetrominCount}
              </div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">
                سيارات اقترب موعد صيانتها بالعداد
              </div>
              <div className="text-2xl font-bold text-[#141414] mt-2">
                {fleetSummary.serviceDueByOdometerCount}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">أقل من 1,000 كم على الصيانة الدورية</div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <div className="text-xs text-[#707070] font-semibold">إجمالي تكاليف الصيانة المسجلة</div>
              <div className="text-2xl font-bold text-[#141414] mt-2">
                {formatSaudiRiyal(maintenanceFinancialSummary.totalSpentSar)}
              </div>
              <div className="text-[11px] text-[#707070] mt-1">شاملة ضريبة القيمة المضافة 15%</div>
            </div>
          </div>

          {fleetSummary.serviceDueByOdometerCount > 0 && (
            <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-4 flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#141414]" />
                <span className="text-xs font-bold text-[#141414]">
                  يوجد ({fleetSummary.serviceDueByOdometerCount}) سيارة وصلت أو اقتربت من عداد الصيانة الدورية وتحتاج توجيهها إلى بترومين أو الورشة المعتمدة.
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleOpenNewMaintenance()}
                className="px-4 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold"
              >
                تسجيل صيانة الآن
              </button>
            </div>
          )}

          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={maintSearch}
                    onChange={(e) => setMaintSearch(e.target.value)}
                    placeholder="بحث برقم اللوحة، فرع بترومين، الورشة، رقم الفاتورة..."
                    className="w-full bg-[#f0f0f0] rounded-[16px] pr-10 pl-4 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <select
                  value={maintChannelFilter}
                  onChange={(e) => setMaintChannelFilter(e.target.value as any)}
                  className="bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs font-medium text-[#141414]"
                >
                  <option value="ALL">جميع قنوات الصيانة</option>
                  <option value="مركز بترومين المعتمد">مركز بترومين المعتمد</option>
                  <option value="ورشة خارج نطاق بترومين">ورشة خارج نطاق بترومين</option>
                </select>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleOpenNewMaintenance()}
                  className="px-5 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>تسجيل صيانة سيارة جديدة</span>
                </button>
                <ExportDropdown
                  sectionKey="fleet_maintenance"
                  data={filteredMaintenance}
                  customTitle="سجل صيانة السيارات - بترومين وخارج نطاق بترومين"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[11px] font-bold text-[#707070]">
                    <th className="py-3 px-3 rounded-r-[12px]">رقم الأمر والتاريخ</th>
                    <th className="py-3 px-3">السيارة</th>
                    <th className="py-3 px-3">نطاق الصيانة والمركز</th>
                    <th className="py-3 px-3">نوع الخدمة والعداد</th>
                    <th className="py-3 px-3">التكلفة شاملة الضريبة</th>
                    <th className="py-3 px-3">الحالة</th>
                    <th className="py-3 px-3 rounded-l-[12px]">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0] text-xs">
                  {filteredMaintenance.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-[#707070]">
                        لا توجد سجلات صيانة مسجلة حالياً.
                      </td>
                    </tr>
                  ) : (
                    filteredMaintenance.map((m) => (
                      <tr key={m.id} className="hover:bg-[#f3f3f3]/60">
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-[#141414]">{m.order_no}</div>
                          <div className="text-[11px] text-[#707070]">{m.service_date}</div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-[#141414]">{m.plate_number}</div>
                          <div className="text-[11px] text-[#707070]">
                            {m.make_model} • السائق: {m.driver_name || '—'}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                              m.maintenance_channel === 'مركز بترومين المعتمد'
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] text-[#262626] border-[#e0e0e0]'
                            }`}
                          >
                            {m.maintenance_channel}
                          </span>
                          <div className="text-[11px] text-[#707070] mt-1">
                            {m.workshop_or_branch_name} ({m.work_order_or_invoice_no || 'بدون مرجع'})
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-semibold text-[#141414]">{m.service_type}</div>
                          <div className="text-[11px] text-[#707070]">
                            عداد الدخول: {m.odometer_km.toLocaleString('en-US')} كم -&gt; القادمة:{' '}
                            {m.next_due_km.toLocaleString('en-US')} كم
                          </div>
                        </td>
                        <td className="py-3.5 px-3 font-bold text-[#141414]">
                          {formatSaudiRiyal(m.total_cost_sar)}
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-semibold text-[#141414]">
                            {m.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <button
                            type="button"
                            onClick={() => handleDeleteMaintenance(m.id)}
                            className="p-1.5 rounded-full border border-[#e0e0e0] text-[#707070] hover:bg-[#f3f3f3]"
                            title="حذف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* =====================================================================
          MODAL 1: ADD / EDIT VEHICLE (4-TIER + INSURANCE + MVPI + LICENSE + WAAIE)
         ===================================================================== */}
      {showVehicleModal && (
        <div className="fixed inset-0 z-50 bg-[#141414]/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] max-w-3xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4">
              <div>
                <h3 className="text-base font-bold text-[#141414]">
                  {editingVehicleId ? 'تعديل بيانات ووثائق السيارة' : 'تسجيل سيارة جديدة في حصر الأسطول'}
                </h3>
                <p className="text-xs text-[#707070] mt-0.5">
                  تحديد التصنيف (الشركة / البنك / بترومين / خارج بترومين) وصلاحية التأمين والفحص ورخصة السير وشريحة واعي
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowVehicleModal(false)}
                className="p-2 rounded-full bg-[#f3f3f3] text-[#141414]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveVehicle} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    رقم اللوحة *
                  </label>
                  <input
                    type="text"
                    required
                    value={vehicleForm.plate_number}
                    onChange={(e) =>
                      setVehicleForm((p) => ({ ...p, plate_number: e.target.value }))
                    }
                    placeholder="أ ب ج 1234"
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    نوع وموديل السيارة *
                  </label>
                  <input
                    type="text"
                    required
                    value={vehicleForm.make_model}
                    onChange={(e) => setVehicleForm((p) => ({ ...p, make_model: e.target.value }))}
                    placeholder="تويوتا هايس / هيونداي ستاريا..."
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">
                      سنة الصنع
                    </label>
                    <input
                      type="number"
                      value={vehicleForm.model_year}
                      onChange={(e) =>
                        setVehicleForm((p) => ({ ...p, model_year: Number(e.target.value) }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141414] mb-1">الفئة</label>
                    <select
                      value={vehicleForm.vehicle_type}
                      onChange={(e) =>
                        setVehicleForm((p) => ({ ...p, vehicle_type: e.target.value as any }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-2.5 py-2.5 text-xs text-[#141414]"
                    >
                      <option value="فان عائلي / نقل عاملات">فان نقل</option>
                      <option value="سيدان">سيدان</option>
                      <option value="حافلة / باص نقل">حافلة / باص</option>
                      <option value="بيك أب / شحن">بيك أب / شحن</option>
                      <option value="دفع رباعي">دفع رباعي</option>
                    </select>
                  </div>
                </div>

                {/* 4-Tier Classification Selectors */}
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    تصنيف الملكية (1 و 2)
                  </label>
                  <select
                    value={vehicleForm.ownership_category}
                    onChange={(e) =>
                      setVehicleForm((p) => ({
                        ...p,
                        ownership_category: e.target.value as VehicleOwnershipCategory,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs font-semibold text-[#141414]"
                  >
                    <option value="COMPANY">1. تابعة للشركة (ملكية مباشرة)</option>
                    <option value="BANK">2. تابعة للبنك (تمويل / تأجير تمويلي)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    تصنيف الصيانة (3 و 4)
                  </label>
                  <select
                    value={vehicleForm.maintenance_scope}
                    onChange={(e) =>
                      setVehicleForm((p) => ({
                        ...p,
                        maintenance_scope: e.target.value as VehicleMaintenanceScope,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs font-semibold text-[#141414]"
                  >
                    <option value="PETROMIN">3. تابعة لشركة بترومين</option>
                    <option value="OUTSIDE_PETROMIN">4. خارج نطاق بترومين</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    {vehicleForm.ownership_category === 'BANK'
                      ? 'اسم البنك الممول'
                      : 'رقم الهيكل (VIN)'}
                  </label>
                  {vehicleForm.ownership_category === 'BANK' ? (
                    <input
                      type="text"
                      value={vehicleForm.bank_name}
                      onChange={(e) => setVehicleForm((p) => ({ ...p, bank_name: e.target.value }))}
                      placeholder="مصرف الراجحي / الأهلي / البلاد..."
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                    />
                  ) : (
                    <input
                      type="text"
                      value={vehicleForm.vin_number}
                      onChange={(e) =>
                        setVehicleForm((p) => ({ ...p, vin_number: e.target.value }))
                      }
                      placeholder="رقم الشاصيه / الهيكل"
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                    />
                  )}
                </div>

                {/* Insurance, MVPI, License */}
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    شركة ونوع التأمين
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={vehicleForm.insurance_company}
                      onChange={(e) =>
                        setVehicleForm((p) => ({ ...p, insurance_company: e.target.value }))
                      }
                      placeholder="شركة التأمين"
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-3 py-2.5 text-xs text-[#141414]"
                    />
                    <select
                      value={vehicleForm.insurance_type}
                      onChange={(e) =>
                        setVehicleForm((p) => ({ ...p, insurance_type: e.target.value as any }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-2.5 py-2.5 text-xs text-[#141414]"
                    >
                      <option value="شامل">شامل</option>
                      <option value="ضد الغير">ضد الغير</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    تاريخ انتهاء التأمين
                  </label>
                  <input
                    type="date"
                    value={vehicleForm.insurance_expiry}
                    onChange={(e) =>
                      setVehicleForm((p) => ({ ...p, insurance_expiry: e.target.value }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    تاريخ انتهاء الفحص الدوري
                  </label>
                  <input
                    type="date"
                    value={vehicleForm.mvpi_expiry}
                    onChange={(e) => setVehicleForm((p) => ({ ...p, mvpi_expiry: e.target.value }))}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    انتهاء رخصة السيارة (الاستمارة)
                  </label>
                  <input
                    type="date"
                    value={vehicleForm.license_expiry}
                    onChange={(e) =>
                      setVehicleForm((p) => ({ ...p, license_expiry: e.target.value }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                {/* Waaie Smart Chip */}
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    رقم شريحة «واعي»
                  </label>
                  <input
                    type="text"
                    value={vehicleForm.waaie_chip_number}
                    onChange={(e) =>
                      setVehicleForm((p) => ({ ...p, waaie_chip_number: e.target.value }))
                    }
                    placeholder="WAAIE-99012"
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    حالة شريحة «واعي» وسقفها (⃁)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={vehicleForm.waaie_chip_status}
                      onChange={(e) =>
                        setVehicleForm((p) => ({
                          ...p,
                          waaie_chip_status: e.target.value as WaaieChipStatus,
                        }))
                      }
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-2.5 py-2.5 text-xs text-[#141414]"
                    >
                      <option value="نشطة">نشطة</option>
                      <option value="موقوفة">موقوفة</option>
                      <option value="تحتاج إصدار">تحتاج إصدار</option>
                      <option value="تالفة تحتاج استبدال">تالفة</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      value={vehicleForm.waaie_monthly_limit_sar}
                      onChange={(e) =>
                        setVehicleForm((p) => ({
                          ...p,
                          waaie_monthly_limit_sar: Number(e.target.value),
                        }))
                      }
                      placeholder="السقف الشهري"
                      className="w-full bg-[#f0f0f0] rounded-[16px] px-2.5 py-2.5 text-xs text-[#141414]"
                    />
                  </div>
                </div>

                {/* Driver & Odometer */}
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    السائق المستلم للسيارة
                  </label>
                  <select
                    value={vehicleForm.assigned_driver_email}
                    onChange={(e) => {
                      const d = driversDirectory.find((x) => x.email === e.target.value);
                      setVehicleForm((p) => ({
                        ...p,
                        assigned_driver_email: e.target.value,
                        assigned_driver_name: d?.nameAr || p.assigned_driver_name,
                        assigned_driver_phone: d?.defaultPhone || p.assigned_driver_phone,
                      }));
                    }}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    {driversDirectory.map((d) => (
                      <option key={d.email} value={d.email}>
                        {d.nameAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    قراءة العداد الحالية (كم)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={vehicleForm.current_odometer_km}
                    onChange={(e) =>
                      setVehicleForm((p) => ({
                        ...p,
                        current_odometer_km: Number(e.target.value),
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    عداد الصيانة القادمة (كم)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={vehicleForm.next_service_km}
                    onChange={(e) =>
                      setVehicleForm((p) => ({ ...p, next_service_km: Number(e.target.value) }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowVehicleModal(false)}
                  className="px-5 py-2.5 rounded-full border border-[#e0e0e0] text-xs font-semibold text-[#262626]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>حفظ بيانات السيارة</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: ADD VEHICLE MAINTENANCE LOG
         ===================================================================== */}
      {showMaintModal && (
        <div className="fixed inset-0 z-50 bg-[#141414]/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] max-w-xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4">
              <div>
                <h3 className="text-base font-bold text-[#141414]">تسجيل أمر صيانة سيارة</h3>
                <p className="text-xs text-[#707070] mt-0.5">
                  يحدد النظام تلقائياً مسار الصيانة (بترومين أو خارج نطاق بترومين) ويحدث العداد
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMaintModal(false)}
                className="p-2 rounded-full bg-[#f3f3f3] text-[#141414]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMaintenance} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    اختر السيارة من حصر الأسطول
                  </label>
                  <select
                    value={maintForm.vehicle_id}
                    onChange={(e) => {
                      const v = vehicles.find((x) => x.id === e.target.value);
                      if (v) {
                        const ch: FleetMaintenanceChannel =
                          v.maintenance_scope === 'OUTSIDE_PETROMIN'
                            ? 'ورشة خارج نطاق بترومين'
                            : 'مركز بترومين المعتمد';
                        setMaintForm((p) => ({
                          ...p,
                          vehicle_id: v.id,
                          plate_number: v.plate_number,
                          make_model: v.make_model,
                          maintenance_channel: ch,
                          workshop_or_branch_name:
                            ch === 'مركز بترومين المعتمد'
                              ? 'مركز بترومين المعتمد'
                              : 'ورشة خارجية معتمدة',
                          odometer_km: v.current_odometer_km,
                          next_due_km: v.current_odometer_km + 10000,
                          driver_name: v.assigned_driver_name || p.driver_name,
                        }));
                      } else {
                        setMaintForm((p) => ({ ...p, vehicle_id: '' }));
                      }
                    }}
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    <option value="">-- إدخال يدوي لرقم اللوحة --</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate_number} - {v.make_model} (
                        {formatVehicleMaintenanceScopeLabelAr(v.maintenance_scope)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    رقم اللوحة *
                  </label>
                  <input
                    type="text"
                    required
                    value={maintForm.plate_number}
                    onChange={(e) =>
                      setMaintForm((p) => ({ ...p, plate_number: e.target.value }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    قناة الصيانة
                  </label>
                  <select
                    value={maintForm.maintenance_channel}
                    onChange={(e) =>
                      setMaintForm((p) => ({
                        ...p,
                        maintenance_channel: e.target.value as FleetMaintenanceChannel,
                      }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    <option value="مركز بترومين المعتمد">مركز بترومين المعتمد</option>
                    <option value="ورشة خارج نطاق بترومين">ورشة خارج نطاق بترومين</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    نوع الصيانة
                  </label>
                  <select
                    value={maintForm.service_type}
                    onChange={(e) =>
                      setMaintForm((p) => ({ ...p, service_type: e.target.value as any }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  >
                    <option value="غيار زيت وفلاتر دورية">غيار زيت وفلاتر دورية</option>
                    <option value="فرامل وإطارات">فرامل وإطارات</option>
                    <option value="إصلاح ميكانيكي / كهربائي">إصلاح ميكانيكي / كهربائي</option>
                    <option value="تجهيز فحص دوري">تجهيز فحص دوري</option>
                    <option value="سمكرة ودهان">سمكرة ودهان</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    اسم فرع بترومين / الورشة
                  </label>
                  <input
                    type="text"
                    value={maintForm.workshop_or_branch_name}
                    onChange={(e) =>
                      setMaintForm((p) => ({ ...p, workshop_or_branch_name: e.target.value }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    رقم أمر عمل بترومين / الفاتورة
                  </label>
                  <input
                    type="text"
                    value={maintForm.work_order_or_invoice_no}
                    onChange={(e) =>
                      setMaintForm((p) => ({ ...p, work_order_or_invoice_no: e.target.value }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    التكلفة قبل الضريبة (⃁)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={maintForm.cost_before_vat}
                    onChange={(e) =>
                      setMaintForm((p) => ({ ...p, cost_before_vat: Number(e.target.value) }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    قراءة العداد عند الصيانة (كم)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={maintForm.odometer_km}
                    onChange={(e) =>
                      setMaintForm((p) => ({ ...p, odometer_km: Number(e.target.value) }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    عداد الصيانة القادمة (كم)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={maintForm.next_due_km}
                    onChange={(e) =>
                      setMaintForm((p) => ({ ...p, next_due_km: Number(e.target.value) }))
                    }
                    className="w-full bg-[#f0f0f0] rounded-[16px] px-3.5 py-2.5 text-xs text-[#141414]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowMaintModal(false)}
                  className="px-5 py-2.5 rounded-full border border-[#e0e0e0] text-xs font-semibold text-[#262626]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold hover:bg-[#262626] flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>حفظ أمر الصيانة</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

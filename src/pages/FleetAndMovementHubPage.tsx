import React, { useCallback, useEffect, useState } from 'react';
import { Bus, Car, RefreshCw, ShieldCheck, Truck, Wrench } from 'lucide-react';
import { useCompany } from '../contexts/CompanyContext';
import {
  type FleetMaintenanceRecord,
  type FleetVehicleRecord,
  fleetAndMovementService,
} from '../services/fleetAndMovementService';
import {
  MovementAndAnsamWorkspace,
  type MovementSubTabKey,
} from '../components/fleet/MovementAndAnsamWorkspace';
import {
  FleetMaintenanceAndComplianceWorkspace,
  type FleetSubTabKey,
} from '../components/fleet/FleetMaintenanceAndComplianceWorkspace';

interface FleetAndMovementHubPageProps {
  initialRouteTab?: string;
}

export const FleetAndMovementHubPage: React.FC<FleetAndMovementHubPageProps> = ({
  initialRouteTab = 'fleet-movement',
}) => {
  const { activeCompanyId } = useCompany();
  const effectiveCompanyScope =
    !activeCompanyId || activeCompanyId === 'all' ? undefined : activeCompanyId;

  const resolveDomainFromTab = (
    tab: string
  ): { domain: 'MOVEMENT' | 'FLEET'; movSub: MovementSubTabKey; fleetSub: FleetSubTabKey } => {
    switch (tab) {
      case 'arrival-matrix':
        return { domain: 'MOVEMENT', movSub: 'arrivals', fleetSub: 'vehicles' };
      case 'worker-handover-schedules':
      case 'driver-trips':
        return { domain: 'MOVEMENT', movSub: 'schedules', fleetSub: 'vehicles' };
      case 'ansam-intercity':
        return { domain: 'MOVEMENT', movSub: 'ansam', fleetSub: 'vehicles' };
      case 'amyal-tickets':
        return { domain: 'MOVEMENT', movSub: 'amyal', fleetSub: 'vehicles' };
      case 'fleet-vehicles':
        return { domain: 'FLEET', movSub: 'arrivals', fleetSub: 'vehicles' };
      case 'fleet-compliance':
        return { domain: 'FLEET', movSub: 'arrivals', fleetSub: 'compliance' };
      case 'fleet-maintenance':
        return { domain: 'FLEET', movSub: 'arrivals', fleetSub: 'maintenance' };
      default:
        return { domain: 'MOVEMENT', movSub: 'arrivals', fleetSub: 'vehicles' };
    }
  };

  const initialResolved = resolveDomainFromTab(initialRouteTab);
  const [activeDomain, setActiveDomain] = useState<'MOVEMENT' | 'FLEET'>(initialResolved.domain);
  const [movementSubTab, setMovementSubTab] = useState<MovementSubTabKey>(initialResolved.movSub);
  const [fleetSubTab, setFleetSubTab] = useState<FleetSubTabKey>(initialResolved.fleetSub);

  const [vehicles, setVehicles] = useState<FleetVehicleRecord[]>([]);
  const [maintenanceLogs, setMaintenanceLogs] = useState<FleetMaintenanceRecord[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const next = resolveDomainFromTab(initialRouteTab);
    setActiveDomain(next.domain);
    setMovementSubTab(next.movSub);
    setFleetSubTab(next.fleetSub);
  }, [initialRouteTab]);

  const loadFleetData = useCallback(async () => {
    setRefreshing(true);
    try {
      const [vehs, mnts] = await Promise.all([
        fleetAndMovementService.listVehicles(effectiveCompanyScope),
        fleetAndMovementService.listMaintenanceLogs(effectiveCompanyScope),
      ]);
      setVehicles(Array.isArray(vehs) ? vehs : []);
      setMaintenanceLogs(Array.isArray(mnts) ? mnts : []);
    } finally {
      setRefreshing(false);
    }
  }, [effectiveCompanyScope]);

  useEffect(() => {
    void loadFleetData();
  }, [loadFleetData]);

  return (
    <div className="space-y-6 bg-[#ffffff] text-[#141414]">
      {/* Hero Header Card (Mobbin Gallery-White & Ink Monochrome) */}
      <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                قسم الحركة والتشغيل وصيانة الأسطول
              </span>
              <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0] text-[11px] font-semibold">
                إشعار السائق وسكن الإيواء • مكتب أنسام الرحيل • تذاكر أميال • بترومين وشريحة واعي
              </span>
            </div>
            <h1
              className="text-2xl sm:text-3xl font-bold text-[#141414]"
              style={{ letterSpacing: 0 }}
            >
              منظومة إدارة الحركة والتفويج وصيانة السيارات الموحدة.
            </h1>
            <p className="text-sm text-[#707070] font-light leading-relaxed">
              إدارة مواعيد الوصول واستلام وتسليم العاملات مع إرسال الرسائل الفورية للسائق وسكن الإيواء، ومتابعة التسفير الداخلي للنقل الجماعي عبر مكتب أنسام الرحيل حسب كل مكتب استقدام، وحصر السيارات بالتصنيفات الأربعة ومتابعة التأمين والفحص الدوري ورخص السير وشريحة واعي.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadFleetData()}
            className="px-4 py-2.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-semibold text-[#141414] hover:bg-[#e0e0e0] flex items-center gap-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>تحديث البيانات</span>
          </button>
        </div>

        {/* Two Main Operational Pillars Switcher */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setActiveDomain('MOVEMENT')}
            className={`p-4 rounded-[20px] border text-right transition-colors flex items-center justify-between gap-3 ${
              activeDomain === 'MOVEMENT'
                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-[30%] flex items-center justify-center ${
                  activeDomain === 'MOVEMENT'
                    ? 'bg-[#ffffff]/15 text-[#ffffff]'
                    : 'bg-[#ffffff] text-[#141414] border border-[#e0e0e0]'
                }`}
              >
                <Bus className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold">
                  أولاً: إدارة الحركة والنقل الجماعي (أنسام الرحيل) وتذاكر أميال
                </div>
                <div className="text-[11px] opacity-75 mt-0.5">
                  جدول الوصول • مواعيد الاستلام والتسليم • رسائل السائق وسكن الإيواء • التسفير الداخلي
                </div>
              </div>
            </div>
            <Truck className="w-4 h-4 opacity-70 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setActiveDomain('FLEET')}
            className={`p-4 rounded-[20px] border text-right transition-colors flex items-center justify-between gap-3 ${
              activeDomain === 'FLEET'
                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-[30%] flex items-center justify-center ${
                  activeDomain === 'FLEET'
                    ? 'bg-[#ffffff]/15 text-[#ffffff]'
                    : 'bg-[#ffffff] text-[#141414] border border-[#e0e0e0]'
                }`}
              >
                <Car className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold">
                  ثانياً: حصر وصيانة السيارات والتأمين والفحص وشريحة واعي
                </div>
                <div className="text-[11px] opacity-75 mt-0.5">
                  سيارات الشركة والبنك وبترومين وخارج بترومين • التأمين والفحص والرخص • شريحة واعي
                </div>
              </div>
            </div>
            <Wrench className="w-4 h-4 opacity-70 shrink-0" />
          </button>
        </div>
      </div>

      {/* Active Operational Workspace */}
      {activeDomain === 'MOVEMENT' ? (
        <MovementAndAnsamWorkspace
          activeSubTab={movementSubTab}
          onChangeSubTab={setMovementSubTab}
          companyScope={effectiveCompanyScope}
          vehicles={vehicles}
        />
      ) : (
        <FleetMaintenanceAndComplianceWorkspace
          activeSubTab={fleetSubTab}
          onChangeSubTab={setFleetSubTab}
          companyScope={effectiveCompanyScope}
          vehicles={vehicles}
          maintenanceLogs={maintenanceLogs}
          onVehiclesUpdated={setVehicles}
          onMaintenanceUpdated={setMaintenanceLogs}
        />
      )}

      {/* Polarity-Inverted Mobbin Footer Band */}
      <footer className="bg-[#141414] text-[#ffffff] rounded-t-[24px] rounded-b-[16px] px-6 py-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#ffffff]" />
          <span className="text-xs font-semibold">
            قسم الحركة والتشغيل وصيانة السيارات — مجموعة خالد السليم القابضة
          </span>
        </div>
        <div className="text-[11px] text-[#adadad]">
          متزامن مع سكن الإيواء • بوابة السائقين • مكتب أنسام الرحيل • تذاكر أميال • عقود بترومين وشريحة واعي
        </div>
      </footer>
    </div>
  );
};

export default FleetAndMovementHubPage;

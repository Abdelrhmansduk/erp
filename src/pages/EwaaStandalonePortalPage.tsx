import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  BellRing,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  DoorOpen,
  ExternalLink,
  Globe,
  HeartHandshake,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  PlaneTakeoff,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Upload,
  UserCog,
  Users,
  UsersRound,
} from 'lucide-react';
import {
  EwaaOperationsCenterPanel,
  type EwaaCenterTabMode,
} from '../components/shelter/EwaaOperationsCenterPanel';
import { EwaaExtendedModulesHub } from '../components/shelter/EwaaExtendedModulesHub';
import {
  EwaaCompleteModulesSuite,
  type EwaaSuiteHandledModuleKey,
} from '../components/shelter/EwaaCompleteModulesSuite';
import { WorkerProfileDetailModal } from '../components/shelter/WorkerProfileDetailModal';
import { TransferBookingModal } from '../components/shelter/TransferBookingModal';
import { ShelterIntakeModal } from '../components/shelter/ShelterIntakeModal';
import { ShelterNotificationDrawer } from '../components/shelter/ShelterNotificationDrawer';
import { shelterTransferStore } from '../services/shelterTransferStore';
import {
  EWAA_STAY_ALERT_THRESHOLD_DAYS,
  calculateHousingStayDays,
  classifyWorkerHousingScope,
  loadAllEwaaUnifiedRecords,
  subscribeToEwaaBiDirectionalRealtime,
} from '../services/ewaaUnifiedSyncService';
import {
  EWAA_MODULE_GROUPS,
  EWAA_SIDEBAR_MODULES,
  type EwaaModuleGroupKey,
  type EwaaModuleKey,
  buildEwaaFinalExitQueues,
  buildEwaaUnifiedWorkQueue,
  buildTransferSummarySnapshot,
  loadPhysicalHousingExitRegister,
} from '../services/ewaaCompleteSystemService';
import { authService } from '../services/authService';
import type { GroupOfficeId, WorkerProfile } from '../types/shelterTransferSuite';

export interface EwaaStandalonePortalPageProps {
  onLogout?: () => void;
  initialModule?: EwaaModuleKey;
}

const MODULE_ICON_MAP: Record<string, React.ReactNode> = {
  'layout-dashboard': <LayoutDashboard className="w-4 h-4 shrink-0" />,
  LayoutDashboard: <LayoutDashboard className="w-4 h-4 shrink-0" />,
  users: <Users className="w-4 h-4 shrink-0" />,
  Users: <Users className="w-4 h-4 shrink-0" />,
  'bell-ring': <BellRing className="w-4 h-4 shrink-0" />,
  BellRing: <BellRing className="w-4 h-4 shrink-0" />,
  'messages-square': <ClipboardList className="w-4 h-4 shrink-0" />,
  compass: <ClipboardList className="w-4 h-4 shrink-0" />,
  ClipboardList: <ClipboardList className="w-4 h-4 shrink-0" />,
  'building-2': <Home className="w-4 h-4 shrink-0" />,
  Home: <Home className="w-4 h-4 shrink-0" />,
  'rotate-ccw': <RotateCcw className="w-4 h-4 shrink-0" />,
  RotateCcw: <RotateCcw className="w-4 h-4 shrink-0" />,
  'arrow-right-left': <ArrowLeftRight className="w-4 h-4 shrink-0" />,
  ArrowLeftRight: <ArrowLeftRight className="w-4 h-4 shrink-0" />,
  'file-text': <PlaneTakeoff className="w-4 h-4 shrink-0" />,
  PlaneTakeoff: <PlaneTakeoff className="w-4 h-4 shrink-0" />,
  'door-open': <DoorOpen className="w-4 h-4 shrink-0" />,
  DoorOpen: <DoorOpen className="w-4 h-4 shrink-0" />,
  'heart-pulse': <HeartHandshake className="w-4 h-4 shrink-0" />,
  HeartHandshake: <HeartHandshake className="w-4 h-4 shrink-0" />,
  'briefcase-business': <UsersRound className="w-4 h-4 shrink-0" />,
  UsersRound: <UsersRound className="w-4 h-4 shrink-0" />,
  'bar-chart-3': <BarChart3 className="w-4 h-4 shrink-0" />,
  BarChart3: <BarChart3 className="w-4 h-4 shrink-0" />,
  upload: <Upload className="w-4 h-4 shrink-0" />,
  Upload: <Upload className="w-4 h-4 shrink-0" />,
  settings: <Settings className="w-4 h-4 shrink-0" />,
  Settings: <Settings className="w-4 h-4 shrink-0" />,
  'user-cog': <UserCog className="w-4 h-4 shrink-0" />,
  UserCog: <UserCog className="w-4 h-4 shrink-0" />,
};

export const EwaaStandalonePortalPage: React.FC<EwaaStandalonePortalPageProps> = ({
  onLogout,
  initialModule = 'dashboard',
}) => {
  const currentUser = authService.getCurrentUser();
  const [lang, setLang] = useState<'ar' | 'en'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('ewaa_portal_lang');
      if (saved === 'en' || saved === 'ar') return saved;
    }
    return 'ar';
  });

  const handleToggleLang = useCallback((nextLang: 'ar' | 'en') => {
    setLang(nextLang);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ewaa_portal_lang', nextLang);
    }
  }, []);

  const [activeModule, setActiveModule] = useState<EwaaModuleKey>(initialModule);
  const [housingSubMode, setHousingSubMode] = useState<EwaaCenterTabMode>('fact_intake');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);

  const [selectedOffice, setSelectedOffice] = useState<GroupOfficeId | 'ALL'>('ALL');
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [syncPulse, setSyncPulse] = useState<number>(0);
  const [lastSyncMeta, setLastSyncMeta] = useState<{
    sourceTable: string;
    timestamp: string;
  } | null>(null);
  const [isSyncingNow, setIsSyncingNow] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Badge counters across sidebar modules
  const [azhelhaCount, setAzhelhaCount] = useState<number>(0);
  const [pendingEvidencesCount, setPendingEvidencesCount] = useState<number>(0);
  const [overStayCount, setOverStayCount] = useState<number>(0);
  const [urgentAlertsCount, setUrgentAlertsCount] = useState<number>(0);
  const [workQueueCount, setWorkQueueCount] = useState<number>(0);
  const [exitRegisterCount, setExitRegisterCount] = useState<number>(0);

  // Global Modals & Drawers
  const [profileModalWorker, setProfileModalWorker] = useState<WorkerProfile | null>(null);
  const [transferBookingWorker, setTransferBookingWorker] = useState<WorkerProfile | null>(null);
  const [isIntakeModalOpen, setIsIntakeModalOpen] = useState<boolean>(false);
  const [isNotifDrawerOpen, setIsNotifDrawerOpen] = useState<boolean>(false);

  const refreshMetrics = useCallback(async () => {
    try {
      const [unified, wq, exits] = await Promise.all([
        loadAllEwaaUnifiedRecords(),
        buildEwaaUnifiedWorkQueue(selectedOffice),
        loadPhysicalHousingExitRegister(),
      ]);
      setAzhelhaCount(unified.azhelhaCases.length);
      setPendingEvidencesCount(
        unified.evidences.filter((e) => e.verification_status === 'uploaded_pending_review').length
      );
      setWorkQueueCount(wq.summary.totalActive);
      setUrgentAlertsCount(
        wq.summary.criticalCount + wq.summary.overdueCount + wq.summary.dueTodayCount
      );
      setExitRegisterCount(
        selectedOffice === 'ALL'
          ? exits.length
          : exits.filter((r) => r.office_code === selectedOffice).length
      );

      const ledgerByWorker = new Map(unified.ledgers.map((l) => [l.worker_id, l]));
      const workers = shelterTransferStore.getWorkers(
        selectedOffice === 'ALL' ? undefined : selectedOffice
      );
      const over = workers.filter((w) => {
        if (classifyWorkerHousingScope(w, true) !== 'inside') return false;
        const l = ledgerByWorker.get(w.id);
        return (
          calculateHousingStayDays(l?.housing_entered_at || w.initialShelterEntryDate) >=
          EWAA_STAY_ALERT_THRESHOLD_DAYS
        );
      }).length;
      setOverStayCount(over);
      setLoadError(null);
    } catch {
      setLoadError('تعذر تحديث بيانات السكن الموحدة من الخادم. يتم عرض البيانات المحلية المتوفرة.');
    }
  }, [selectedOffice]);

  const refreshMetricsRef = useRef(refreshMetrics);
  refreshMetricsRef.current = refreshMetrics;

  useEffect(() => {
    let cancelled = false;
    void shelterTransferStore
      .syncFromSupabaseCloud()
      .then(() => {
        if (!cancelled) {
          setSyncPulse((n) => n + 1);
          return refreshMetricsRef.current();
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError('تعذر مزامنة سجلات الإيواء من السحابة. يتم عرض البيانات المحلية المتوفرة.');
          void refreshMetricsRef.current();
        }
      });
    const unsubscribe = subscribeToEwaaBiDirectionalRealtime((meta) => {
      setLastSyncMeta(meta);
      setSyncPulse((n) => n + 1);
      void refreshMetricsRef.current();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    void refreshMetrics();
  }, [refreshMetrics]);

  const handleOperationsRefresh = useCallback(() => {
    setSyncPulse((n) => n + 1);
    void refreshMetricsRef.current();
  }, []);

  const handleOpenWorkerProfile = useCallback((workerId: string) => {
    const found = shelterTransferStore.getWorkerById(workerId);
    if (found) {
      setProfileModalWorker(found);
    }
  }, []);

  const kpis = useMemo(() => {
    void syncPulse;
    const all = shelterTransferStore.getWorkers(
      selectedOffice === 'ALL' ? undefined : selectedOffice
    );
    const accSet = new Set(shelterTransferStore.getAccommodationCases().map((c) => c.workerId));
    let inside = 0;
    let exited = 0;
    for (const w of all) {
      const sc = classifyWorkerHousingScope(w, accSet.has(w.id));
      if (sc === 'inside') inside += 1;
      else if (sc === 'exited') exited += 1;
    }
    const transfersSnap = buildTransferSummarySnapshot(selectedOffice);
    const finalExitSnap = buildEwaaFinalExitQueues(selectedOffice);
    const proactiveAlertsCount = shelterTransferStore.getProactiveAlerts(
      selectedOffice === 'ALL' ? undefined : selectedOffice
    ).length;

    return {
      total: all.length,
      inside,
      exited,
      activeTransfers: transfersSnap.stages.totalActive,
      awaitingTicket: finalExitSnap.counts.awaitingTicket,
      proactiveAlertsCount,
    };
  }, [selectedOffice, syncPulse]);

  // Global quick search matches
  const globalSearchMatches = useMemo(() => {
    const q = globalSearchQuery.trim().toLowerCase();
    if (!q) return [];
    const list = shelterTransferStore.getWorkers(
      selectedOffice === 'ALL' ? undefined : selectedOffice
    );
    return list
      .filter(
        (w) =>
          w.fullNameAr.toLowerCase().includes(q) ||
          String(w.passportNumber || '').toLowerCase().includes(q) ||
          String(w.workerCode || '').toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [globalSearchQuery, selectedOffice, syncPulse]);

  const moduleBadgeCounts: Partial<Record<EwaaModuleKey, number>> = {
    workers: kpis.total,
    alerts: urgentAlertsCount,
    followups: workQueueCount,
    housing: kpis.inside,
    transfers: kpis.activeTransfers,
    'final-exit': kpis.awaitingTicket,
    exits: exitRegisterCount,
    azhelha: azhelhaCount,
  };

  const groupedSidebarModules = useMemo(() => {
    const groups: EwaaModuleGroupKey[] = [
      'operations',
      'records',
      'management',
      'system',
      'account',
    ];
    return groups.map((gKey) => ({
      groupKey: gKey,
      groupMeta: EWAA_MODULE_GROUPS[gKey],
      items: EWAA_SIDEBAR_MODULES.filter((m) => m.group === gKey),
    }));
  }, []);

  const currentModuleDef =
    EWAA_SIDEBAR_MODULES.find((m) => m.key === activeModule) || EWAA_SIDEBAR_MODULES[0];

  const activeHost =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'ewaa.kas-erp.com';

  return (
    <div
      className="min-h-screen min-h-[100dvh] bg-[#f3f3f3] text-[#141414] flex flex-col"
      dir={lang === 'en' ? 'ltr' : 'rtl'}
    >
      {/* Top Unified Header */}
      <header className="bg-[#141414] text-[#ffffff] border-b border-[#262626] sticky top-0 z-40">
        <div className="max-w-[1640px] mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen((v) => !v)}
              className="lg:hidden w-9 h-9 rounded-full bg-[#262626] text-[#ffffff] flex items-center justify-center cursor-pointer"
              aria-label="القائمة الجانبية"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="w-10 h-10 rounded-[14px] bg-[#ffffff] text-[#141414] flex items-center justify-center font-bold text-sm shrink-0">
              EW
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-[#262626] border border-[#707070] font-mono text-[11px] font-bold">
                  {activeHost}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#ffffff] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1">
                  <Radio className="w-3 h-3" />
                  <span>
                    {lang === 'en'
                      ? 'Live Sync with kas-erp.com (15 Modules)'
                      : 'منظومة إيواء الكاملة (15 وحدة • مزامنة لحظية)'}
                  </span>
                </span>
              </div>
              <h1 className="text-sm sm:text-base font-bold text-[#ffffff] m-0 mt-0.5">
                {lang === 'en'
                  ? 'Ewaa Housing, Service Transfer & Final Exit Operations'
                  : 'منظومة عمليات الإيواء والتسكين ونقل الخدمات والخروج النهائي — مجموعة خالد السليم'}
              </h1>
            </div>
          </div>

          {/* Global Worker Search */}
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#adadad] absolute right-3.5 top-2.5" />
            <input
              type="text"
              value={globalSearchQuery}
              onChange={(e) => setGlobalSearchQuery(e.target.value)}
              placeholder={
                lang === 'en'
                  ? 'Search worker by name, passport, or code...'
                  : 'بحث سريع عن عاملة بالاسم أو الجواز أو الكود...'
              }
              className="w-full h-9 rounded-full bg-[#262626] border border-[#3a3a3a] pr-9 pl-3 text-xs text-[#ffffff] placeholder-[#adadad] focus:outline-none focus:border-[#ffffff]"
            />
            {globalSearchMatches.length > 0 && (
              <div className="absolute top-11 inset-x-0 bg-[#ffffff] text-[#141414] border border-[#e0e0e0] rounded-[16px] p-2 z-50 space-y-1">
                {globalSearchMatches.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      setGlobalSearchQuery('');
                      setProfileModalWorker(w);
                    }}
                    className="w-full text-start px-3 py-2 rounded-[12px] hover:bg-[#f3f3f3] flex items-center justify-between text-xs cursor-pointer"
                  >
                    <span className="font-bold">{w.fullNameAr}</span>
                    <span className="font-mono text-[11px] text-[#707070]">
                      {w.passportNumber} • {w.originalOfficeId}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Controls: Office Filter, Quick Intake, Notifications, Lang, Sync */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 bg-[#262626] p-1 rounded-full border border-[#3a3a3a]">
              {(
                [
                  { id: 'ALL', label: lang === 'en' ? 'All' : 'الكل' },
                  { id: 'SAF', label: 'السفير' },
                  { id: 'YAQ', label: 'ياقوت' },
                  { id: 'TOP', label: 'توباز' },
                  { id: 'DAR', label: 'دار الرواد' },
                ] as const
              ).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setSelectedOffice(o.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                    selectedOffice === o.id
                      ? 'bg-[#ffffff] text-[#141414]'
                      : 'text-[#adadad] hover:text-[#ffffff]'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setIsIntakeModalOpen(true)}
              className="h-8 px-3.5 rounded-full bg-[#ffffff] text-[#141414] text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-[#e0e0e0]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'New Intake' : 'استلام جديد'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsNotifDrawerOpen(true)}
              className="h-8 px-3 rounded-full bg-[#262626] hover:bg-[#3a3a3a] border border-[#707070] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              title="التنبيهات الاستباقية"
            >
              <Bell className="w-3.5 h-3.5" />
              <span className="font-mono">{kpis.proactiveAlertsCount + urgentAlertsCount}</span>
            </button>

            <button
              type="button"
              onClick={() => handleToggleLang(lang === 'ar' ? 'en' : 'ar')}
              className="h-8 px-3 rounded-full bg-[#262626] hover:bg-[#3a3a3a] border border-[#707070] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            <button
              type="button"
              disabled={isSyncingNow}
              onClick={async () => {
                setIsSyncingNow(true);
                setLoadError(null);
                try {
                  await shelterTransferStore.syncFromSupabaseCloud();
                  await refreshMetrics();
                  setSyncPulse((n) => n + 1);
                } catch {
                  setLoadError('تعذر تنفيذ المزامنة الفورية مع السحابة. يرجى المحاولة مرة أخرى.');
                } finally {
                  setIsSyncingNow(false);
                }
              }}
              className="h-8 px-3 rounded-full bg-[#262626] hover:bg-[#3a3a3a] border border-[#707070] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingNow ? 'animate-spin' : ''}`} />
              <span>{lang === 'en' ? 'Sync' : 'مزامنة'}</span>
            </button>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="h-8 px-3 rounded-full bg-[#262626] hover:bg-[#3a3a3a] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Logout' : 'خروج'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Body Shell: 5-Group Collapsible Sidebar + Active Module Workspace */}
      <div className="max-w-[1640px] w-full mx-auto flex-1 flex items-start gap-5 px-4 py-5">
        {/* Canonical 5-Group Ewaa Collapsible Sidebar */}
        <aside
          className={`${
            mobileSidebarOpen ? 'block' : 'hidden'
          } lg:block shrink-0 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-3 transition-all sticky top-[76px] ${
            sidebarCollapsed ? 'w-[74px]' : 'w-[268px]'
          }`}
        >
          <div className="flex items-center justify-between px-2 pb-2.5 mb-2 border-b border-[#f0f0f0]">
            {!sidebarCollapsed && (
              <span className="text-xs font-extrabold text-[#141414]">
                {lang === 'en' ? 'Ewaa Navigation (15)' : 'أقسام منظومة إيواء (15)'}
              </span>
            )}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="w-7 h-7 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] flex items-center justify-center cursor-pointer mx-auto lg:mx-0"
              title={sidebarCollapsed ? 'توسيع القائمة' : 'طي القائمة'}
            >
              {sidebarCollapsed ? (
                <ChevronLeft className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <nav className="space-y-4 max-h-[calc(100dvh-150px)] overflow-y-auto pe-1">
            {groupedSidebarModules.map(({ groupKey, groupMeta, items }) => (
              <div key={groupKey} className="space-y-1">
                {!sidebarCollapsed && (
                  <div className="px-2.5 text-[11px] font-bold text-[#707070]">
                    {lang === 'en' ? groupMeta.labelEn : groupMeta.labelAr}
                  </div>
                )}
                {items.map((mod) => {
                  const isActive = activeModule === mod.key;
                  const badgeVal = moduleBadgeCounts[mod.key];
                  return (
                    <button
                      key={mod.key}
                      type="button"
                      onClick={() => {
                        setActiveModule(mod.key);
                        setMobileSidebarOpen(false);
                      }}
                      title={lang === 'en' ? mod.labelEn : mod.labelAr}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#141414] text-[#ffffff]'
                          : 'text-[#141414] hover:bg-[#f3f3f3]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {MODULE_ICON_MAP[mod.iconKey] || <Building2 className="w-4 h-4 shrink-0" />}
                        {!sidebarCollapsed && (
                          <span className="truncate">
                            {lang === 'en' ? mod.labelEn : mod.labelAr}
                          </span>
                        )}
                      </div>
                      {!sidebarCollapsed && typeof badgeVal === 'number' && (
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono text-[10px] tabular-nums ${
                            isActive
                              ? 'bg-[#ffffff] text-[#141414]'
                              : 'bg-[#f3f3f3] text-[#707070]'
                          }`}
                        >
                          {badgeVal}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        {/* Main Workspace Area */}
        <main className="flex-1 min-w-0 space-y-4">
          {loadError && (
            <div
              role="alert"
              className="rounded-[20px] bg-[#ffffff] border border-[#141414] px-5 py-3 flex items-center justify-between gap-3 text-xs font-bold text-[#141414]"
            >
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => setLoadError(null)}
                className="underline text-xs cursor-pointer shrink-0"
              >
                إغلاق
              </button>
            </div>
          )}

          {/* Active Section Breadcrumb & Top KPI Strip */}
          <div className="rounded-[22px] bg-[#ffffff] border border-[#e0e0e0] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold text-[#707070] font-mono">
                {currentModuleDef.path} •{' '}
                {lang === 'en'
                  ? EWAA_MODULE_GROUPS[currentModuleDef.group].labelEn
                  : EWAA_MODULE_GROUPS[currentModuleDef.group].labelAr}
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#141414] m-0 mt-0.5">
                {lang === 'en' ? currentModuleDef.labelEn : currentModuleDef.labelAr}
              </h2>
              <p className="text-xs text-[#707070] m-0 mt-0.5">{currentModuleDef.subtitleAr}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold">
                داخل السكن: <strong className="font-mono">{kpis.inside}</strong>
              </span>
              <span className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold">
                تجاوز 20 يوماً: <strong className="font-mono">{overStayCount}</strong>
              </span>
              <span className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold">
                إثباتات معلقة: <strong className="font-mono">{pendingEvidencesCount}</strong>
              </span>
              {lastSyncMeta && (
                <span className="text-[11px] font-mono text-[#707070]">
                  آخر تزامن: {new Date(lastSyncMeta.timestamp).toLocaleTimeString('ar-SA')}
                </span>
              )}
            </div>
          </div>

          {/* ─── ROUTED MODULE CONTENT (ALL 15 MODULES) ─────────────────────── */}

          {activeModule === 'dashboard' && (
            <div className="space-y-4">
              {/* Executive KPI Cards */}
              <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                {[
                  { label: 'إجمالي ملفات السجل', value: kpis.total, target: 'workers' as const },
                  { label: 'داخل السكن حالياً', value: kpis.inside, target: 'housing' as const },
                  { label: 'مهام وتنبيهات عاجلة', value: urgentAlertsCount, target: 'alerts' as const },
                  { label: 'نقل خدمات نشط', value: kpis.activeTransfers, target: 'transfers' as const },
                  {
                    label: 'صادر خروج بانتظار التذكرة',
                    value: kpis.awaitingTicket,
                    target: 'final-exit' as const,
                  },
                  { label: 'سجل الخروج الفعلي', value: exitRegisterCount, target: 'exits' as const },
                ].map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => setActiveModule(c.target)}
                    className="text-start rounded-[20px] bg-[#ffffff] hover:bg-[#f3f3f3] border border-[#e0e0e0] border-s-[3px] border-s-[#141414] p-4 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-bold text-[#707070]">{c.label}</div>
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-[#141414] mt-1.5">
                      {c.value}
                    </div>
                  </button>
                ))}
              </div>

              <EwaaOperationsCenterPanel
                officeFilter={selectedOffice}
                onRefresh={handleOperationsRefresh}
                externalSubMode="command"
                onOpenWorkerProfile={handleOpenWorkerProfile}
              />
            </div>
          )}

          {activeModule === 'workers' && (
            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <EwaaExtendedModulesHub
                activeTab="workers_contextual"
                officeFilter={selectedOffice}
                onDataMutated={handleOperationsRefresh}
                onOpenWorkerProfile={handleOpenWorkerProfile}
                externalSearchQuery={globalSearchQuery}
              />
            </div>
          )}

          {activeModule === 'housing' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5 bg-[#ffffff] border border-[#e0e0e0] rounded-full p-1.5 w-fit">
                {(
                  [
                    { id: 'fact_intake', label: '1. الاستلام والتسكين المبني على الوقائع' },
                    { id: 'stages_matrix', label: '2. مصفوفة المراحل النظامية الـ 28' },
                    { id: 'evidence_and_sla', label: '3. الأدلة والأمانات وإيقاف SLA' },
                    { id: 'claims_and_departure', label: '4. مستحقات الأجور وبوابة المغادرة' },
                    { id: 'airport_and_return', label: '5. تسليم المطار والعودة برحلة جديدة' },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setHousingSubMode(sub.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      housingSubMode === sub.id
                        ? 'bg-[#141414] text-[#ffffff]'
                        : 'text-[#707070] hover:text-[#141414]'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>
              <EwaaOperationsCenterPanel
                officeFilter={selectedOffice}
                onRefresh={handleOperationsRefresh}
                externalSubMode={housingSubMode}
                onOpenWorkerProfile={handleOpenWorkerProfile}
              />
            </div>
          )}

          {activeModule === 'azhelha' && (
            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <EwaaExtendedModulesHub
                activeTab="azhelha"
                officeFilter={selectedOffice}
                onDataMutated={handleOperationsRefresh}
                onOpenWorkerProfile={handleOpenWorkerProfile}
              />
            </div>
          )}

          {activeModule === 'imports' && (
            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5">
              <EwaaExtendedModulesHub
                activeTab="imports_reports_audit"
                officeFilter={selectedOffice}
                onDataMutated={handleOperationsRefresh}
                onOpenWorkerProfile={handleOpenWorkerProfile}
              />
            </div>
          )}

          {(activeModule === 'alerts' ||
            activeModule === 'followups' ||
            activeModule === 'pilot' ||
            activeModule === 'readmission' ||
            activeModule === 'transfers' ||
            activeModule === 'final-exit' ||
            activeModule === 'exits' ||
            activeModule === 'workload' ||
            activeModule === 'reports' ||
            activeModule === 'settings' ||
            activeModule === 'my-settings') && (
            <EwaaCompleteModulesSuite
              activeModule={activeModule as EwaaSuiteHandledModuleKey}
              officeFilter={selectedOffice}
              lang={lang}
              onToggleLang={handleToggleLang}
              onNavigateModule={(nextMod) => setActiveModule(nextMod)}
              onOpenWorkerProfile={handleOpenWorkerProfile}
              onDataMutated={handleOperationsRefresh}
            />
          )}
        </main>
      </div>

      {/* Global Worker Profile / CV Modal */}
      <WorkerProfileDetailModal
        isOpen={Boolean(profileModalWorker)}
        onClose={() => setProfileModalWorker(null)}
        worker={profileModalWorker}
        onBookTransfer={(worker) => {
          setProfileModalWorker(null);
          setTransferBookingWorker(worker);
        }}
      />

      {/* Global Transfer Booking Modal */}
      <TransferBookingModal
        isOpen={Boolean(transferBookingWorker)}
        onClose={() => setTransferBookingWorker(null)}
        worker={transferBookingWorker}
        onSuccess={() => {
          setTransferBookingWorker(null);
          handleOperationsRefresh();
        }}
      />

      {/* Global Quick Shelter Intake Modal */}
      <ShelterIntakeModal
        isOpen={isIntakeModalOpen}
        onClose={() => setIsIntakeModalOpen(false)}
        onSuccess={() => {
          setIsIntakeModalOpen(false);
          handleOperationsRefresh();
        }}
      />

      {/* Global Proactive Alerts & Notifications Drawer */}
      <ShelterNotificationDrawer
        isOpen={isNotifDrawerOpen}
        onClose={() => setIsNotifDrawerOpen(false)}
        onOpenWorkerProfile={(wId) => {
          setIsNotifDrawerOpen(false);
          handleOpenWorkerProfile(wId);
        }}
        onRefresh={handleOperationsRefresh}
      />
    </div>
  );
};

export default EwaaStandalonePortalPage;

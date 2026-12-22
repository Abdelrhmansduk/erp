import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BellRing,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  DoorOpen,
  FileCheck2,
  Globe,
  Mail,
  PlaneTakeoff,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { EWAA_WORKFLOW_STATES } from '../../services/ewaaHousingEngine';
import { shelterTransferStore } from '../../services/shelterTransferStore';
import {
  dispatchDailyEwaaStagesEmailReport,
  subscribeToEwaaBiDirectionalRealtime,
} from '../../services/ewaaUnifiedSyncService';
import {
  EWAA_READMISSION_ENTRY_REASONS,
  type EwaaActionQueueItem,
  type EwaaEscalationRecord,
  type EwaaFinalExitQueueTab,
  type EwaaHealthQaRunResult,
  type EwaaModuleKey,
  type EwaaPhysicalExitCategory,
  type EwaaPhysicalHousingExitRecord,
  type EwaaSystemSettingsConfig,
  type EwaaUrgencyBucket,
  acknowledgeOrResolveEwaaEscalation,
  buildEwaaFinalExitQueues,
  buildEwaaUnifiedWorkQueue,
  buildTransferSummarySnapshot,
  getEwaaStaffDirectory,
  listReadmissionEligibleWorkers,
  loadEwaaEscalations,
  loadEwaaHealthQaRuns,
  loadEwaaSystemSettings,
  loadPhysicalHousingExitRegister,
  raiseEwaaEscalation,
  readmitExistingWorkerToHousing,
  reassignEwaaWorkerOwner,
  recordFinalExitVisaOrTicket,
  recordPhysicalHousingExit,
  runEwaaSystemHealthCheck,
  saveEwaaSystemSettings,
} from '../../services/ewaaCompleteSystemService';
import { authService } from '../../services/authService';
import {
  GROUP_OFFICES,
  type GroupOfficeId,
  type WorkerProfile,
} from '../../types/shelterTransferSuite';
import { ExportDropdown } from '../common/ExportDropdown';
import { AvailableWorkersCatalog } from './AvailableWorkersCatalog';
import { DailyFollowUpHub } from './DailyFollowUpHub';
import { TransferBookingModal } from './TransferBookingModal';

export type EwaaSuiteHandledModuleKey =
  | 'alerts'
  | 'followups'
  | 'pilot'
  | 'readmission'
  | 'transfers'
  | 'final-exit'
  | 'exits'
  | 'workload'
  | 'reports'
  | 'settings'
  | 'my-settings';

export interface EwaaCompleteModulesSuiteProps {
  activeModule: EwaaSuiteHandledModuleKey;
  officeFilter: GroupOfficeId | 'ALL';
  lang: 'ar' | 'en';
  onToggleLang: (nextLang: 'ar' | 'en') => void;
  onNavigateModule: (moduleKey: EwaaModuleKey) => void;
  onOpenWorkerProfile: (workerId: string) => void;
  onDataMutated?: () => void;
}

/**
 * Canonical Ewaa RTL Metric Card (`ewaa-rtl-ui-standard`):
 * - Arabic/English label on top (12px, #707070, bold)
 * - Numeric value below (`tabular-nums`, 26px, extrabold #141414)
 * - 3px `border-inline-start` accent, zero heavy drop shadows
 */
const EwaaMetricCard: React.FC<{
  label: string;
  value: number | string;
  hint?: string;
  active?: boolean;
  onClick?: () => void;
}> = ({ label, value, hint, active = false, onClick }) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-start rounded-[20px] p-4 border transition-colors border-s-[3px] border-s-[#141414] ${
        active
          ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
          : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
      } ${onClick ? 'cursor-pointer' : ''}`}
    >
      <div
        className={`text-[12px] font-bold leading-snug ${
          active ? 'text-[#e0e0e0]' : 'text-[#707070]'
        }`}
      >
        {label}
      </div>
      <div
        className={`mt-1.5 text-2xl sm:text-[28px] font-extrabold font-mono tabular-nums ${
          active ? 'text-[#ffffff]' : 'text-[#141414]'
        }`}
      >
        {value}
      </div>
      {hint && (
        <div
          className={`mt-1 text-[11px] font-semibold ${
            active ? 'text-[#e0e0e0]' : 'text-[#707070]'
          }`}
        >
          {hint}
        </div>
      )}
    </Tag>
  );
};

export const EwaaCompleteModulesSuite: React.FC<EwaaCompleteModulesSuiteProps> = ({
  activeModule,
  officeFilter,
  lang,
  onToggleLang,
  onNavigateModule,
  onOpenWorkerProfile,
  onDataMutated,
}) => {
  const currentUser = authService.getCurrentUser();
  const actorName = currentUser?.full_name || currentUser?.username || 'مشرف عمليات الإيواء';
  const actorEmail = currentUser?.email || 'shelter@kas.sa';

  const [refreshTick, setRefreshTick] = useState(0);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Async unified data states
  const [queueItems, setQueueItems] = useState<EwaaActionQueueItem[]>([]);
  const [queueSummary, setQueueSummary] = useState({
    totalActive: 0,
    criticalCount: 0,
    overdueCount: 0,
    dueTodayCount: 0,
    dueSoon48hCount: 0,
    externalWaitCount: 0,
    unassignedCount: 0,
    escalatedCount: 0,
    overStayLimitCount: 0,
  });
  const [workloadByStaff, setWorkloadByStaff] = useState<
    Array<{
      staffName: string;
      staffEmail: string;
      titleAr: string;
      officeCode: GroupOfficeId | 'ALL';
      activeCount: number;
      overdueCount: number;
      criticalCount: number;
      highLoadAlert: boolean;
    }>
  >([]);
  const [escalations, setEscalations] = useState<EwaaEscalationRecord[]>([]);
  const [exitRegister, setExitRegister] = useState<EwaaPhysicalHousingExitRecord[]>([]);
  const [settingsConfig, setSettingsConfig] = useState<EwaaSystemSettingsConfig | null>(null);
  const [qaRuns, setQaRuns] = useState<EwaaHealthQaRunResult[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(false);

  const reloadSuiteData = useCallback(async () => {
    setIsLoadingData(true);
    try {
      const [sysSettings, workQueue, escList, exitsList, healthRuns] = await Promise.all([
        loadEwaaSystemSettings(),
        buildEwaaUnifiedWorkQueue(officeFilter),
        loadEwaaEscalations(),
        loadPhysicalHousingExitRegister(),
        loadEwaaHealthQaRuns(),
      ]);
      setSettingsConfig(sysSettings);
      setQueueItems(workQueue.items);
      setQueueSummary(workQueue.summary);
      setWorkloadByStaff(workQueue.workloadByStaff);
      setEscalations(escList);
      setExitRegister(exitsList);
      setQaRuns(healthRuns);
    } catch (err: any) {
      setBanner({
        ok: false,
        text: err?.message || 'تعذر تحميل بعض بيانات وحدات الإيواء؛ يتم عرض السجلات المتاحة محلياً.',
      });
    } finally {
      setIsLoadingData(false);
    }
  }, [officeFilter]);

  useEffect(() => {
    void reloadSuiteData();
  }, [reloadSuiteData, refreshTick]);

  useEffect(() => {
    return subscribeToEwaaBiDirectionalRealtime(() => {
      setRefreshTick((n) => n + 1);
    });
  }, []);

  const notifyMutated = useCallback(
    (msg: string) => {
      setBanner({ ok: true, text: msg });
      setRefreshTick((n) => n + 1);
      onDataMutated?.();
    },
    [onDataMutated]
  );

  // ─── Module 1 (`/alerts`) State ─────────────────────────────────────────────
  const [alertBucketFilter, setAlertBucketFilter] = useState<EwaaUrgencyBucket | 'ALL'>('ALL');
  const [myTasksOnly, setMyTasksOnly] = useState(false);
  const [alertSearch, setAlertSearch] = useState('');

  const filteredAlerts = useMemo(() => {
    return queueItems.filter((item) => {
      if (alertBucketFilter !== 'ALL' && item.urgencyBucket !== alertBucketFilter) return false;
      if (myTasksOnly) {
        const matchesMe =
          (actorEmail && item.responsibleEmail.toLowerCase() === actorEmail.toLowerCase()) ||
          (actorName && item.responsibleName.includes(actorName));
        if (!matchesMe && !item.unassigned) return false;
      }
      if (alertSearch.trim()) {
        const q = alertSearch.trim().toLowerCase();
        return (
          item.workerName.toLowerCase().includes(q) ||
          item.passportNumber.toLowerCase().includes(q) ||
          item.workerCode.toLowerCase().includes(q) ||
          item.requiredActionAr.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [queueItems, alertBucketFilter, myTasksOnly, alertSearch, actorEmail, actorName]);

  // ─── Module 2 (`/followups`) State ──────────────────────────────────────────
  const [workRouteFilter, setWorkRouteFilter] = useState<string>('ALL');
  const [workAttentionFilter, setWorkAttentionFilter] = useState<
    'ALL' | 'overdue' | 'missing' | 'external' | 'unassigned' | 'intent_mismatch'
  >('ALL');
  const [workSearch, setWorkSearch] = useState('');
  const [escWorkerId, setEscWorkerId] = useState('');
  const [escLevel, setEscLevel] = useState<1 | 2 | 3>(2);
  const [escReason, setEscReason] = useState('');
  const [escNoteInput, setEscNoteInput] = useState<Record<string, string>>({});

  const filteredWorkCenterItems = useMemo(() => {
    return queueItems.filter((item) => {
      if (workRouteFilter !== 'ALL' && item.routeKey !== workRouteFilter) return false;
      if (workAttentionFilter === 'overdue' && !item.overdue) return false;
      if (workAttentionFilter === 'missing' && item.missingCount === 0) return false;
      if (workAttentionFilter === 'external' && item.waitingType !== 'external') return false;
      if (workAttentionFilter === 'unassigned' && !item.unassigned) return false;
      if (workAttentionFilter === 'intent_mismatch' && item.stateKey !== 'intent_alignment')
        return false;
      if (workSearch.trim()) {
        const q = workSearch.trim().toLowerCase();
        return (
          item.workerName.toLowerCase().includes(q) ||
          item.passportNumber.toLowerCase().includes(q) ||
          item.workerCode.toLowerCase().includes(q) ||
          item.responsibleName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [queueItems, workRouteFilter, workAttentionFilter, workSearch]);

  // ─── Module 3 (`/workers/readmit`) State ────────────────────────────────────
  const eligibleReadmitWorkers = useMemo(() => {
    void refreshTick;
    return listReadmissionEligibleWorkers(officeFilter);
  }, [officeFilter, refreshTick]);

  const [readmitWorkerId, setReadmitWorkerId] = useState('');
  const [readmitReason, setReadmitReason] = useState<string>(
    EWAA_READMISSION_ENTRY_REASONS[0].labelAr
  );
  const [readmitReportRef, setReadmitReportRef] = useState('');
  const [readmitWorkerIntent, setReadmitWorkerIntent] = useState<
    'transfer' | 'final_exit' | 'return_employer' | 'undecided'
  >('transfer');
  const [readmitEmployerIntent, setReadmitEmployerIntent] = useState<
    'transfer' | 'final_exit' | 'return_worker' | 'undecided'
  >('transfer');
  const [readmitRoom, setReadmitRoom] = useState('');
  const [readmitBed, setReadmitBed] = useState('');
  const [readmitNotes, setReadmitNotes] = useState('');

  const selectedReadmitWorker = useMemo(
    () =>
      eligibleReadmitWorkers.find((w) => w.id === readmitWorkerId) ||
      eligibleReadmitWorkers[0] ||
      null,
    [eligibleReadmitWorkers, readmitWorkerId]
  );

  // ─── Module 4 (`/transfers`) State ──────────────────────────────────────────
  const [transferSubTab, setTransferSubTab] = useState<'active_table' | 'catalog' | 'daily_followup'>(
    'active_table'
  );
  const [bookingWorker, setBookingWorker] = useState<WorkerProfile | null>(null);
  const [transferGovRefInput, setTransferGovRefInput] = useState<Record<string, string>>({});

  const transferSnapshot = useMemo(() => {
    void refreshTick;
    return buildTransferSummarySnapshot(officeFilter);
  }, [officeFilter, refreshTick]);

  const allOfficeWorkers = useMemo(() => {
    void refreshTick;
    return shelterTransferStore.getWorkers(officeFilter === 'ALL' ? undefined : officeFilter);
  }, [officeFilter, refreshTick]);

  // ─── Module 5 (`/final-exit`) State ─────────────────────────────────────────
  const [finalExitQueueTab, setFinalExitQueueTab] =
    useState<EwaaFinalExitQueueTab>('awaiting_ticket');
  const [finalExitOwnerFilter, setFinalExitOwnerFilter] = useState<'ALL' | 'office' | 'worker'>(
    'ALL'
  );
  const [feModalState, setFeModalState] = useState<{
    workerId: string;
    workerName: string;
    mode: 'issue_visa' | 'book_ticket' | 'verify_departure';
  } | null>(null);
  const [feRefNo, setFeRefNo] = useState('');
  const [feTicketResp, setFeTicketResp] = useState<'office' | 'worker' | 'employer'>('office');
  const [feFlightAt, setFeFlightAt] = useState(() =>
    new Date(Date.now() + 72 * 3_600_000).toISOString().slice(0, 16)
  );

  const finalExitData = useMemo(() => {
    void refreshTick;
    return buildEwaaFinalExitQueues(officeFilter);
  }, [officeFilter, refreshTick]);

  const displayedFinalExitRows = useMemo(() => {
    const list =
      finalExitQueueTab === 'awaiting_ticket'
        ? finalExitData.awaiting_ticket
        : finalExitQueueTab === 'other'
        ? finalExitData.other
        : finalExitQueueTab === 'history'
        ? finalExitData.history
        : finalExitData.all;
    if (finalExitQueueTab === 'awaiting_ticket' && finalExitOwnerFilter !== 'ALL') {
      return list.filter((r) => r.ticketOwner === finalExitOwnerFilter);
    }
    return list;
  }, [finalExitData, finalExitQueueTab, finalExitOwnerFilter]);

  // ─── Module 6 (`/exits`) Physical Housing Exit Register State ───────────────
  const [exitFilterCat, setExitFilterCat] = useState<EwaaPhysicalExitCategory | 'ALL'>('ALL');
  const [exitWorkerId, setExitWorkerId] = useState('');
  const [exitCategory, setExitCategory] = useState<EwaaPhysicalExitCategory>('airport');
  const [exitDestination, setExitDestination] = useState('');
  const [exitRecipientName, setExitRecipientName] = useState('');
  const [exitRecipientId, setExitRecipientId] = useState('');
  const [exitRecipientPhone, setExitRecipientPhone] = useState('');
  const [exitOpRef, setExitOpRef] = useState('');
  const [exitBelongingsCleared, setExitBelongingsCleared] = useState(false);
  const [exitNotes, setExitNotes] = useState('');

  const filteredExitRegister = useMemo(() => {
    return exitRegister.filter((r) => {
      if (officeFilter !== 'ALL' && r.office_code !== officeFilter) return false;
      if (exitFilterCat !== 'ALL' && r.exit_category !== exitFilterCat) return false;
      return true;
    });
  }, [exitRegister, officeFilter, exitFilterCat]);

  const exitSummaryCounts = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const monthPrefix = todayPrefix.slice(0, 7);
    const scoped =
      officeFilter === 'ALL'
        ? exitRegister
        : exitRegister.filter((r) => r.office_code === officeFilter);
    return {
      total: scoped.length,
      airport: scoped.filter((r) => r.exit_category === 'airport').length,
      employer: scoped.filter((r) => r.exit_category === 'return_employer').length,
      transfer: scoped.filter((r) => r.exit_category === 'transfer').length,
      today: scoped.filter((r) => r.exited_at.startsWith(todayPrefix)).length,
      thisMonth: scoped.filter((r) => r.exited_at.startsWith(monthPrefix)).length,
    };
  }, [exitRegister, officeFilter]);

  // ─── Module 7 (`/workload`) Reassignment State ──────────────────────────────
  const staffDirectory = useMemo(() => getEwaaStaffDirectory(), []);
  const [assignDraftStaff, setAssignDraftStaff] = useState<Record<string, string>>({});
  const [assignDraftWaitingOn, setAssignDraftWaitingOn] = useState<Record<string, string>>({});

  // ─── Module 2B (`/pilot`) Quick View State ──────────────────────────────────
  const [pilotView, setPilotView] = useState<
    'active' | 'mine' | 'overdue' | 'housing' | 'review' | 'all'
  >('active');
  const [pilotSearch, setPilotSearch] = useState('');

  const filteredPilotItems = useMemo(() => {
    return queueItems.filter((item) => {
      if (pilotView === 'mine') {
        const isMine =
          (actorEmail && item.responsibleEmail.toLowerCase() === actorEmail.toLowerCase()) ||
          (actorName && item.responsibleName.includes(actorName));
        if (!isMine) return false;
      } else if (pilotView === 'overdue') {
        if (!item.overdue) return false;
      } else if (pilotView === 'housing') {
        if (!item.inHousing) return false;
      } else if (pilotView === 'review') {
        if (item.missingCount === 0 && item.stateKey !== 'intent_alignment' && !item.unassigned) {
          return false;
        }
      }
      if (pilotSearch.trim()) {
        const q = pilotSearch.trim().toLowerCase();
        return (
          item.workerName.toLowerCase().includes(q) ||
          item.passportNumber.toLowerCase().includes(q) ||
          item.workerCode.toLowerCase().includes(q) ||
          item.officeName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [queueItems, pilotView, pilotSearch, actorEmail, actorName]);

  // ─── Module 8 (`/reports`) State ────────────────────────────────────────────
  const [reportTab, setReportTab] = useState<
    | 'stages'
    | 'intake_sources'
    | 'transfers_matrix'
    | 'bottlenecks'
    | 'exits_summary'
    | 'workload_summary'
  >('stages');

  const intakeSourceReportRows = useMemo(() => {
    const sourceMeta: Record<string, { labelAr: string; noteAr: string }> = {
      airport: { labelAr: 'استلام من المطار', noteAr: 'وصول جديد أو تسليم مطار موثق' },
      employer: { labelAr: 'استلام من صاحب العمل', noteAr: 'تسليم من الكفيل أو المندوب بمحضر' },
      embassy: { labelAr: 'إحالة من السفارة', noteAr: 'إحالة قنصلية أو وثيقة سفر' },
      labor_office: { labelAr: 'مكتب العمل / الحماية والدعم', noteAr: 'إحالة رسمية من الوزارة' },
      police: { labelAr: 'الشرطة / جهة رسمية', noteAr: 'محضر استلام من جهة أمنية أو رسمية' },
      unverified_legacy: {
        labelAr: 'مصدر غير موثق (لا يُخمّن)',
        noteAr: 'سجل سابق بدون مصدر استلام صريح وفق قاعدة عدم تخمين المصادر',
      },
    };
    const buckets: Record<string, { count: number; insideCount: number; workers: string[] }> = {
      airport: { count: 0, insideCount: 0, workers: [] },
      employer: { count: 0, insideCount: 0, workers: [] },
      embassy: { count: 0, insideCount: 0, workers: [] },
      labor_office: { count: 0, insideCount: 0, workers: [] },
      police: { count: 0, insideCount: 0, workers: [] },
      unverified_legacy: { count: 0, insideCount: 0, workers: [] },
    };

    for (const w of allOfficeWorkers) {
      const rawSrc = String(w.receivingSource || '').trim().toLowerCase();
      const key =
        rawSrc && buckets[rawSrc]
          ? rawSrc
          : 'unverified_legacy';
      buckets[key].count += 1;
      if (
        ['داخل السكن', 'تحت التقييم', 'متاحة لنقل الخدمات', 'مرحلة الترحيل', 'عادت من العميل'].includes(
          w.operationalStatus
        )
      ) {
        buckets[key].insideCount += 1;
      }
      if (buckets[key].workers.length < 3) {
        buckets[key].workers.push(w.fullNameAr);
      }
    }

    return Object.entries(sourceMeta).map(([key, meta]) => ({
      key,
      labelAr: meta.labelAr,
      noteAr: meta.noteAr,
      totalCount: buckets[key].count,
      insideCount: buckets[key].insideCount,
      sampleWorkers: buckets[key].workers.join('، ') || '—',
    }));
  }, [allOfficeWorkers]);
  const [reportEmailTo, setReportEmailTo] = useState('HR@kas.sa');
  const [sendingReportEmail, setSendingReportEmail] = useState(false);

  // ─── Module 9 (`/settings`) State ───────────────────────────────────────────
  const [runningHealthCheck, setRunningHealthCheck] = useState(false);

  const urgencyBadgeLabel = (bucket: EwaaUrgencyBucket) => {
    switch (bucket) {
      case 'critical':
        return 'حرج / مصعّد';
      case 'overdue':
        return 'متأخر عن SLA';
      case 'today':
        return 'مستحق اليوم';
      case 'soon':
        return 'خلال 48 ساعة';
      case 'external':
        return 'انتظار جهة خارجية';
      default:
        return 'مفتوح ضمن المهلة';
    }
  };

  return (
    <div className="space-y-5 text-[#141414]" dir={lang === 'en' ? 'ltr' : 'rtl'}>
      {banner && (
        <div
          className={`rounded-[16px] border p-3.5 text-xs font-bold flex items-center justify-between gap-3 ${
            banner.ok
              ? 'bg-[#ffffff] border-[#141414] text-[#141414]'
              : 'bg-[#f3f3f3] border-[#707070] text-[#141414]'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold cursor-pointer"
          >
            {lang === 'en' ? 'Dismiss' : 'إغلاق'}
          </button>
        </div>
      )}

      {/* =====================================================================
          1. MY TASKS & ALERTS (`/alerts` — «وش المطلوب مني اليوم؟»)
          ===================================================================== */}
      {activeModule === 'alerts' && (
        <div className="space-y-5">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  <BellRing className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'en'
                      ? 'Daily Priority Radar — What requires action today?'
                      : 'مهامي وتنبيهاتي — وش المطلوب مني اليوم؟'}
                  </span>
                </div>
                <h2 className="text-lg font-bold mt-1.5 m-0">
                  {lang === 'en'
                    ? 'Prioritized Action Queue & SLA Alerts'
                    : 'طابور الإجراءات العاجلة ومؤشرات الاستحقاق اليومي'}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMyTasksOnly((v) => !v)}
                  className={`h-9 px-4 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                    myTasksOnly
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                  }`}
                >
                  {myTasksOnly ? 'عرض: مهامي فقط' : 'عرض: كافة مهام السكن'}
                </button>
                <ExportDropdown
                  sectionKey="shelter"
                  data={filteredAlerts.map((a, idx) => ({
                    seq: idx + 1,
                    worker_code: a.workerCode,
                    maid_name: a.workerName,
                    passport: a.passportNumber,
                    office: a.officeName,
                    stage: a.stageLabelAr,
                    required_now: a.requiredActionAr,
                    urgency: urgencyBadgeLabel(a.urgencyBucket),
                    responsible: a.responsibleName,
                    days_in_housing: a.residenceDays,
                  }))}
                  customTitle="قائمة المهام والتنبيهات اليومية - إيواء"
                  buttonLabel="تصدير المهام"
                  variant="compact"
                />
              </div>
            </div>

            {/* 6 Urgency Filter Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <EwaaMetricCard
                label="إجمالي الإجراءات النشطة"
                value={queueSummary.totalActive}
                active={alertBucketFilter === 'ALL'}
                onClick={() => setAlertBucketFilter('ALL')}
              />
              <EwaaMetricCard
                label="حرج / مصعّد إشرافياً"
                value={queueSummary.criticalCount}
                active={alertBucketFilter === 'critical'}
                onClick={() => setAlertBucketFilter('critical')}
              />
              <EwaaMetricCard
                label="متأخر عن مهلة SLA"
                value={queueSummary.overdueCount}
                active={alertBucketFilter === 'overdue'}
                onClick={() => setAlertBucketFilter('overdue')}
              />
              <EwaaMetricCard
                label="مستحق التنفيذ اليوم"
                value={queueSummary.dueTodayCount}
                active={alertBucketFilter === 'today'}
                onClick={() => setAlertBucketFilter('today')}
              />
              <EwaaMetricCard
                label="يستحق خلال 48 ساعة"
                value={queueSummary.dueSoon48hCount}
                active={alertBucketFilter === 'soon'}
                onClick={() => setAlertBucketFilter('soon')}
              />
              <EwaaMetricCard
                label="بانتظار جهة خارجية"
                value={queueSummary.externalWaitCount}
                active={alertBucketFilter === 'external'}
                onClick={() => setAlertBucketFilter('external')}
              />
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#707070] absolute right-3.5 top-3" />
              <input
                type="text"
                value={alertSearch}
                onChange={(e) => setAlertSearch(e.target.value)}
                placeholder="ابحث باسم العاملة، الجواز، الكود، أو الإجراء المطلوب..."
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] pr-10 pl-4 text-xs font-semibold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>

            {/* Prioritized Alerts List */}
            <div className="space-y-2.5">
              {filteredAlerts.length === 0 ? (
                <div className="rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] p-8 text-center text-xs font-bold text-[#707070]">
                  {isLoadingData
                    ? 'جاري فحص المهام والتنبيهات...'
                    : 'لا توجد مهام أو تنبيهات مطابقة للفلتر المحدد حالياً.'}
                </div>
              ) : (
                filteredAlerts.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-[18px] bg-[#ffffff] border border-[#e0e0e0] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#f3f3f3]/60 transition-colors"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            item.urgencyBucket === 'critical' || item.urgencyBucket === 'overdue'
                              ? 'bg-[#141414] text-[#ffffff]'
                              : 'bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414]'
                          }`}
                        >
                          {urgencyBadgeLabel(item.urgencyBucket)}
                        </span>
                        <span className="font-bold text-sm text-[#141414]">{item.workerName}</span>
                        <span className="font-mono text-xs text-[#707070]">
                          ({item.workerCode} • {item.passportNumber})
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold">
                          {item.officeName}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[11px] font-semibold">
                          {item.stageLabelAr}
                        </span>
                        {item.residenceOverLimit && (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                            [تنبيه مكوث: {item.residenceDays} يوماً]
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold text-[#141414]">
                        المطلوب الآن: {item.requiredActionAr}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#707070]">
                        <span>التقدم: {item.progressText}</span>
                        <span>• المسؤول: {item.responsibleName}</span>
                        {item.waitingOn && <span>• بانتظار: {item.waitingOn}</span>}
                        <span>
                          • المهلة:{' '}
                          <span className="font-mono">
                            {new Date(item.dueAt).toLocaleDateString('ar-SA')}
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenWorkerProfile(item.workerId)}
                        className="h-9 px-3.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-xs font-bold text-[#141414] cursor-pointer"
                      >
                        ملف العاملة / CV
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigateModule(item.targetModule)}
                        className="h-9 px-4 rounded-full bg-[#141414] hover:bg-[#262626] text-xs font-bold text-[#ffffff] cursor-pointer"
                      >
                        تنفيذ الإجراء الآن
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          2B. PILOT QUICK OPERATIONAL VIEW (`/pilot`)
          ===================================================================== */}
      {activeModule === 'pilot' && (
        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                <ClipboardList className="w-3.5 h-3.5" />
                <span>عرض المتابعة السريع (Pilot Operational Radar)</span>
              </div>
              <h2 className="text-lg font-bold mt-1.5 m-0">
                فرز فوري للهدف التشغيلي والموقع الفعلي للعاملة بدون ازدحام حقول
              </h2>
            </div>

            <ExportDropdown
              sectionKey="shelter"
              data={filteredPilotItems.map((p, idx) => ({
                seq: idx + 1,
                worker_code: p.workerCode,
                maid_name: p.workerName,
                passport: p.passportNumber,
                office: p.officeName,
                goal: p.routeKey,
                location: p.inHousing ? 'داخل السكن' : 'خارج السكن / عند العميل',
                stage: p.stageLabelAr,
                required_now: p.requiredActionAr,
                owner: p.responsibleName,
              }))}
              customTitle={`عرض المتابعة السريع Pilot (${pilotView})`}
              buttonLabel="تصدير عرض Pilot"
              variant="compact"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 bg-[#f3f3f3] p-1.5 rounded-full border border-[#e0e0e0]">
              {(
                [
                  { id: 'active', label: `النشط (${queueItems.length})` },
                  { id: 'mine', label: 'مهامي' },
                  { id: 'overdue', label: `المتأخر (${queueSummary.overdueCount})` },
                  {
                    id: 'housing',
                    label: `داخل السكن (${queueItems.filter((i) => i.inHousing).length})`,
                  },
                  {
                    id: 'review',
                    label: `يحتاج مراجعة (${
                      queueItems.filter(
                        (i) =>
                          i.missingCount > 0 ||
                          i.stateKey === 'intent_alignment' ||
                          i.unassigned
                      ).length
                    })`,
                  },
                  { id: 'all', label: 'الكل' },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setPilotView(v.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                    pilotView === v.id
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <div className="relative min-w-[240px] flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#707070] absolute right-3 top-2.5" />
              <input
                type="text"
                value={pilotSearch}
                onChange={(e) => setPilotSearch(e.target.value)}
                placeholder="بحث سريع بالاسم أو الجواز أو المكتب..."
                className="w-full h-9 rounded-full bg-[#f0f0f0] pr-8 pl-3 text-xs font-semibold"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                  <th className="p-3 font-bold">العاملة</th>
                  <th className="p-3 font-bold">المكتب</th>
                  <th className="p-3 font-bold">الهدف التشغيلي</th>
                  <th className="p-3 font-bold">الموقع الفعلي</th>
                  <th className="p-3 font-bold">الإجراء المطلوب</th>
                  <th className="p-3 font-bold">المسؤول والمهلة</th>
                  <th className="p-3 font-bold">فتح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f0f0]">
                {filteredPilotItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[#707070] font-bold">
                      لا توجد ملفات مطابقة لهذا الفرز في عرض Pilot.
                    </td>
                  </tr>
                ) : (
                  filteredPilotItems.map((row) => {
                    const goalLabel =
                      row.routeKey === 'arrival_delivery'
                        ? 'وصول وتسليم'
                        : row.routeKey === 'transfer'
                        ? 'نقل الخدمات'
                        : row.routeKey === 'final_exit'
                        ? 'الخروج النهائي'
                        : row.routeKey === 'return'
                        ? 'عودة لصاحب العمل'
                        : row.routeKey === 'legal' || row.routeKey === 'labor_dispute'
                        ? 'قرار رسمي'
                        : 'تقييم حالة';
                    const locationLabel = row.inHousing
                      ? 'داخل السكن'
                      : row.stateKey === 'transfer_trial'
                      ? 'عند العميل للتجربة'
                      : row.stateKey === 'airport_transit'
                      ? 'متجهة للمطار'
                      : row.stateKey === 'at_airport'
                      ? 'في المطار'
                      : 'خارج السكن';
                    return (
                      <tr key={row.id} className="hover:bg-[#f3f3f3]/60">
                        <td className="p-3">
                          <div className="font-bold">{row.workerName}</div>
                          <div className="font-mono text-[11px] text-[#707070]">
                            {row.workerCode} • {row.passportNumber}
                          </div>
                        </td>
                        <td className="p-3 font-bold">{row.officeName}</td>
                        <td className="p-3">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                            {goalLabel}
                          </span>
                        </td>
                        <td className="p-3 font-semibold">{locationLabel}</td>
                        <td className="p-3 max-w-[260px]">{row.requiredActionAr}</td>
                        <td className="p-3">
                          <div className="font-bold">{row.responsibleName}</div>
                          <div className="font-mono text-[11px] text-[#707070]">
                            {row.dueAt.slice(0, 10)}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenWorkerProfile(row.workerId)}
                              className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold text-[11px] cursor-pointer"
                            >
                              الملف
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigateModule(row.targetModule)}
                              className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] font-bold text-[11px] cursor-pointer"
                            >
                              تنفيذ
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
      )}

      {/* =====================================================================
          2. WORK CENTER & SUPERVISORY ACCOUNTABILITY (`/followups`)
          ===================================================================== */}
      {activeModule === 'followups' && (
        <div className="space-y-5">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>مركز العمل والمهام ولوحة المساءلة والتصعيدات</span>
                </div>
                <h2 className="text-lg font-bold mt-1.5 m-0">
                  صف تشغيلي واحد لكل عاملة مع متابعة الإنجاز والتصعيد الإشرافي
                </h2>
              </div>

              <ExportDropdown
                sectionKey="shelter"
                data={filteredWorkCenterItems.map((row, idx) => ({
                  seq: idx + 1,
                  worker_code: row.workerCode,
                  maid_name: row.workerName,
                  passport: row.passportNumber,
                  office: row.officeName,
                  stage: row.stageLabelAr,
                  required_now: row.requiredActionAr,
                  progress: row.progressText,
                  residence_days: row.residenceDays,
                  responsible: row.responsibleName,
                  due_date: row.dueAt.slice(0, 10),
                }))}
                customTitle="تقرير مركز العمل والمهام - إيواء"
                buttonLabel="تصدير جدول العمل"
                variant="compact"
              />
            </div>

            {/* Attention Indicators */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <EwaaMetricCard
                label="كافة الملفات التشغيلية"
                value={queueItems.length}
                active={workAttentionFilter === 'ALL'}
                onClick={() => setWorkAttentionFilter('ALL')}
              />
              <EwaaMetricCard
                label="تعارض رغبات يحتاج حسماً"
                value={queueItems.filter((i) => i.stateKey === 'intent_alignment').length}
                active={workAttentionFilter === 'intent_mismatch'}
                onClick={() => setWorkAttentionFilter('intent_mismatch')}
              />
              <EwaaMetricCard
                label="متطلبات معلقة الآن"
                value={queueItems.filter((i) => i.missingCount > 0).length}
                active={workAttentionFilter === 'missing'}
                onClick={() => setWorkAttentionFilter('missing')}
              />
              <EwaaMetricCard
                label="متأخر عن SLA"
                value={queueSummary.overdueCount}
                active={workAttentionFilter === 'overdue'}
                onClick={() => setWorkAttentionFilter('overdue')}
              />
              <EwaaMetricCard
                label="بانتظار طرف خارجي"
                value={queueSummary.externalWaitCount}
                active={workAttentionFilter === 'external'}
                onClick={() => setWorkAttentionFilter('external')}
              />
              <EwaaMetricCard
                label="غير مسند لموظف"
                value={queueSummary.unassignedCount}
                active={workAttentionFilter === 'unassigned'}
                onClick={() => setWorkAttentionFilter('unassigned')}
              />
            </div>

            {/* Route Chips + Search */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'ALL', label: 'كل المسارات' },
                  { id: 'intake', label: 'الاستلام والتقييم' },
                  { id: 'transfer', label: 'نقل الخدمات' },
                  { id: 'final_exit', label: 'الخروج النهائي' },
                  { id: 'legal', label: 'قانوني / رسمي' },
                  { id: 'health', label: 'متابعة صحية' },
                  { id: 'verification', label: 'تحقق وبصمة' },
                ].map((rt) => (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => setWorkRouteFilter(rt.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      workRouteFilter === rt.id
                        ? 'bg-[#141414] text-[#ffffff]'
                        : 'bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414]'
                    }`}
                  >
                    {rt.label}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[240px] flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-[#707070] absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={workSearch}
                  onChange={(e) => setWorkSearch(e.target.value)}
                  placeholder="بحث باسم العاملة أو الجواز أو المسؤول..."
                  className="w-full h-9 rounded-full bg-[#f0f0f0] pr-8 pl-3 text-xs font-semibold text-[#141414] focus:outline-none"
                />
              </div>
            </div>

            {/* Single-row-per-worker Work Center Table */}
            <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                    <th className="p-3 font-bold">العاملة</th>
                    <th className="p-3 font-bold">المكتب</th>
                    <th className="p-3 font-bold">المرحلة النظامية</th>
                    <th className="p-3 font-bold">المطلوب الآن</th>
                    <th className="p-3 font-bold">التقدم</th>
                    <th className="p-3 font-bold">أيام السكن</th>
                    <th className="p-3 font-bold">المسؤول</th>
                    <th className="p-3 font-bold">المهلة</th>
                    <th className="p-3 font-bold">إجراء سريع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0]">
                  {filteredWorkCenterItems.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-[#707070] font-bold">
                        لا توجد ملفات مطابقة في مركز العمل حالياً.
                      </td>
                    </tr>
                  ) : (
                    filteredWorkCenterItems.map((row) => (
                      <tr key={row.id} className="hover:bg-[#f3f3f3]/60">
                        <td className="p-3">
                          <div className="font-bold text-[#141414]">{row.workerName}</div>
                          <div className="font-mono text-[11px] text-[#707070]">
                            {row.workerCode} • {row.passportNumber}
                          </div>
                        </td>
                        <td className="p-3 font-bold">{row.officeName}</td>
                        <td className="p-3">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold text-[11px]">
                            {row.stageLabelAr}
                          </span>
                        </td>
                        <td className="p-3 max-w-[260px]">
                          <div className="font-semibold text-[#141414]">{row.requiredActionAr}</div>
                          <div className="text-[11px] text-[#707070]">{row.blockerSummaryAr}</div>
                        </td>
                        <td className="p-3 font-mono font-bold tabular-nums">{row.progressText}</td>
                        <td className="p-3 font-mono font-bold tabular-nums">
                          {row.residenceDays} يوم
                        </td>
                        <td className="p-3">
                          <div className="font-bold">{row.responsibleName}</div>
                          {row.waitingOn && (
                            <div className="text-[11px] text-[#707070]">
                              بانتظار: {row.waitingOn}
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-mono text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold ${
                              row.overdue
                                ? 'bg-[#141414] text-[#ffffff]'
                                : 'bg-[#f3f3f3] text-[#141414]'
                            }`}
                          >
                            {row.dueAt.slice(0, 10)}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenWorkerProfile(row.workerId)}
                              className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold text-[11px] cursor-pointer"
                            >
                              الملف
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigateModule(row.targetModule)}
                              className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] font-bold text-[11px] cursor-pointer"
                            >
                              معالجة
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

          {/* Supervisory Escalations Control (`EscalationControl` + `OperationalAccountabilityBoard`) */}
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <h3 className="text-base font-bold m-0 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              <span>لوحة التصعيدات الإشرافية والمساءلة التشغيلية</span>
            </h3>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const targetId = escWorkerId || queueItems[0]?.workerId || '';
                  await raiseEwaaEscalation({
                    workerId: targetId,
                    level: escLevel,
                    reasonAr: escReason,
                    actorName,
                  });
                  setEscReason('');
                  notifyMutated('تم رفع التصعيد الإشرافي وتحديث أولوية الملف بنجاح.');
                } catch (err: any) {
                  setBanner({ ok: false, text: err?.message || 'تعذر رفع التصعيد.' });
                }
              }}
              className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[16px] p-4"
            >
              <select
                value={escWorkerId || queueItems[0]?.workerId || ''}
                onChange={(e) => setEscWorkerId(e.target.value)}
                className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-bold"
              >
                {queueItems.length === 0 && <option value="">لا توجد ملفات نشطة</option>}
                {queueItems.map((q) => (
                  <option key={q.workerId} value={q.workerId}>
                    {q.workerName} ({q.workerCode})
                  </option>
                ))}
              </select>

              <select
                value={escLevel}
                onChange={(e) => setEscLevel(Number(e.target.value) as 1 | 2 | 3)}
                className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-bold"
              >
                <option value={1}>مستوى 1 — تنبيه مشرف السكن</option>
                <option value={2}>مستوى 2 — تصعيد مدير العمليات</option>
                <option value={3}>مستوى 3 — تصعيد الإدارة التنفيذية العاجل</option>
              </select>

              <input
                type="text"
                value={escReason}
                onChange={(e) => setEscReason(e.target.value)}
                placeholder="سبب التصعيد والمطلوب لحل الاختناق..."
                className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-semibold"
              />

              <button
                type="submit"
                className="h-10 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                رفع تصعيد إشرافي
              </button>
            </form>

            <div className="space-y-2">
              {escalations.length === 0 ? (
                <div className="text-xs text-[#707070] p-4 rounded-[14px] bg-[#f3f3f3] text-center font-semibold">
                  لا توجد تصعيدات إشرافية مفتوحة حالياً.
                </div>
              ) : (
                escalations.slice(0, 12).map((esc) => (
                  <div
                    key={esc.id}
                    className="rounded-[16px] border border-[#e0e0e0] p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                          تصعيد L{esc.level}
                        </span>
                        <span className="font-bold text-xs">{esc.worker_name}</span>
                        <span className="font-mono text-[11px] text-[#707070]">
                          {esc.office_code}
                        </span>
                        <span className="text-[11px] text-[#707070]">
                          {esc.resolved_at
                            ? `[تم الحسم بواسطة ${esc.resolved_by}]`
                            : esc.acknowledged_at
                            ? `[قيد المعالجة — استلمه ${esc.acknowledged_by}]`
                            : '[مفتوح بانتظار الاستلام]'}
                        </span>
                      </div>
                      <div className="text-xs text-[#141414]">{esc.reason_ar}</div>
                      {esc.resolution_note && (
                        <div className="text-[11px] text-[#707070]">
                          قرار الحسم: {esc.resolution_note}
                        </div>
                      )}
                    </div>

                    {!esc.resolved_at && (
                      <div className="flex items-center gap-2 flex-wrap">
                        {!esc.acknowledged_at && (
                          <button
                            type="button"
                            onClick={async () => {
                              await acknowledgeOrResolveEwaaEscalation({
                                escalationId: esc.id,
                                action: 'acknowledge',
                                actorName,
                              });
                              notifyMutated('تم توثيق استلام التصعيد الإشرافي.');
                            }}
                            className="h-8 px-3 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold cursor-pointer"
                          >
                            استلام التصعيد
                          </button>
                        )}
                        <input
                          type="text"
                          value={escNoteInput[esc.id] || ''}
                          onChange={(e) =>
                            setEscNoteInput((prev) => ({ ...prev, [esc.id]: e.target.value }))
                          }
                          placeholder="ملاحظة الحسم..."
                          className="h-8 rounded-full bg-[#f0f0f0] px-3 text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await acknowledgeOrResolveEwaaEscalation({
                              escalationId: esc.id,
                              action: 'resolve',
                              resolutionNote: escNoteInput[esc.id] || 'تمت معالجة السبب وإغلاق التصعيد',
                              actorName,
                            });
                            notifyMutated('تم حسم وإغلاق التصعيد الإشرافي بنجاح.');
                          }}
                          className="h-8 px-3.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                        >
                          حسم وإغلاق
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          3. WORKER READMISSION TO HOUSING (`/workers/readmit`)
          ===================================================================== */}
      {activeModule === 'readmission' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                <RotateCcw className="w-3.5 h-3.5" />
                <span>عودة عاملة للسكن — فتح إقامة ورحلة جديدة</span>
              </div>
              <h2 className="text-lg font-bold mt-1.5 m-0">
                إعادة إدخال عاملة مسجلة سابقاً بعد إغلاق إقامتها السابقة
              </h2>
            </div>

            <div className="rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] p-3.5 text-xs text-[#141414] leading-relaxed">
              <strong>ضابط تشغيلي إلزامي:</strong> العاملات الموجودات حالياً داخل السكن لا يظهرن في
              شاشة إعادة الإدخال لأن إقامتهن مفتوحة وتُعالج من رحلتهن الحالية. هذه الشاشة مخصصة فقط
              لمن غادرت السكن سابقاً وعادت بمحضر رسمي لفتح إقامة جديدة مع الاحتفاظ بكامل سجلها التاريخي.
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!selectedReadmitWorker) {
                  setBanner({ ok: false, text: 'لا توجد عاملة خارج السكن متاحة لإعادة الإدخال حالياً.' });
                  return;
                }
                try {
                  const res = await readmitExistingWorkerToHousing({
                    workerId: selectedReadmitWorker.id,
                    entryReasonLabelAr: readmitReason,
                    workerIntent: readmitWorkerIntent,
                    employerIntent: readmitEmployerIntent,
                    roomNumber: readmitRoom || undefined,
                    bedNumber: readmitBed || undefined,
                    returnReportRef: readmitReportRef,
                    actorName,
                    notes: readmitNotes || undefined,
                  });
                  setReadmitReportRef('');
                  setReadmitNotes('');
                  notifyMutated(
                    `تم فتح إقامة جديدة (${res.caseCode}) للعاملة (${selectedReadmitWorker.fullNameAr}) وتوجيهها تلقائياً للمرحلة (${res.nextStateKey}).`
                  );
                } catch (err: any) {
                  setBanner({ ok: false, text: err?.message || 'تعذر تسجيل عودة العاملة للسكن.' });
                }
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold mb-1">اختر العاملة (خارج السكن حالياً)</label>
                  <select
                    value={selectedReadmitWorker?.id || ''}
                    onChange={(e) => setReadmitWorkerId(e.target.value)}
                    className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 text-xs font-bold"
                  >
                    {eligibleReadmitWorkers.length === 0 && (
                      <option value="">لا توجد عاملات خارج السكن حالياً</option>
                    )}
                    {eligibleReadmitWorkers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.fullNameAr} — {w.passportNumber} ({w.originalOfficeId})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">رقم محضر العودة الرسمي *</label>
                  <input
                    type="text"
                    required
                    value={readmitReportRef}
                    onChange={(e) => setReadmitReportRef(e.target.value)}
                    placeholder="مثال: RET-2026-104"
                    className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3.5 text-xs font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">سبب العودة للسكن</label>
                  <select
                    value={readmitReason}
                    onChange={(e) => setReadmitReason(e.target.value)}
                    className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 text-xs font-bold"
                  >
                    {EWAA_READMISSION_ENTRY_REASONS.map((r) => (
                      <option key={r.value} value={r.labelAr}>
                        {r.labelAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">رغبة العاملة المصرّح بها</label>
                  <select
                    value={readmitWorkerIntent}
                    onChange={(e) => setReadmitWorkerIntent(e.target.value as any)}
                    className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 text-xs font-bold"
                  >
                    <option value="transfer">ترغب العمل — نقل خدمات</option>
                    <option value="final_exit">ترغب السفر — خروج نهائي</option>
                    <option value="return_employer">ترغب العودة لصاحب العمل</option>
                    <option value="undecided">لم تُحسم بعد</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">قرار صاحب العمل الحالي</label>
                  <select
                    value={readmitEmployerIntent}
                    onChange={(e) => setReadmitEmployerIntent(e.target.value as any)}
                    className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 text-xs font-bold"
                  >
                    <option value="transfer">موافق على نقل الخدمات</option>
                    <option value="final_exit">خروج نهائي</option>
                    <option value="return_worker">يرغب باستلام العاملة</option>
                    <option value="undecided">قيد التواصل</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold mb-1">رقم الغرفة</label>
                    <input
                      type="text"
                      value={readmitRoom}
                      onChange={(e) => setReadmitRoom(e.target.value)}
                      placeholder="غرفة A-2"
                      className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">رقم السرير</label>
                    <input
                      type="text"
                      value={readmitBed}
                      onChange={(e) => setReadmitBed(e.target.value)}
                      placeholder="سرير 04"
                      className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 text-xs"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">ملاحظات الاستلام والفحص الأولي</label>
                <textarea
                  rows={2}
                  value={readmitNotes}
                  onChange={(e) => setReadmitNotes(e.target.value)}
                  placeholder="أي ملاحظات حول الأمانات أو الحالة الصحية عند العودة..."
                  className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={!selectedReadmitWorker}
                className="h-10 px-6 rounded-full bg-[#141414] hover:bg-[#262626] disabled:opacity-40 text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                اعتماد عودة العاملة وفتح رحلة سكن جديدة
              </button>
            </form>
          </div>

          {/* Historical Summary Card */}
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-3">
            <h3 className="text-sm font-bold m-0">ملخص السجل التاريخي للعاملة المختارة</h3>
            {selectedReadmitWorker ? (
              <div className="space-y-2.5 text-xs">
                <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] space-y-1">
                  <div className="font-bold text-sm">{selectedReadmitWorker.fullNameAr}</div>
                  <div className="font-mono text-[#707070]">
                    {selectedReadmitWorker.workerCode} • {selectedReadmitWorker.passportNumber}
                  </div>
                  <div>الجنسية: {selectedReadmitWorker.nationality}</div>
                  <div>المكتب الأصلي: {selectedReadmitWorker.originalOfficeId}</div>
                  <div>الحالة قبل العودة: {selectedReadmitWorker.operationalStatus}</div>
                  <div>
                    عدد تجارب العملاء السابقة:{' '}
                    <strong className="font-mono">
                      {selectedReadmitWorker.clientTrialsCount || 0} / 3
                    </strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenWorkerProfile(selectedReadmitWorker.id)}
                  className="w-full h-9 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold text-xs cursor-pointer"
                >
                  استعراض التاريخ الكامل والسيرة الذاتية
                </button>
              </div>
            ) : (
              <p className="text-xs text-[#707070]">
                جميع العاملات المسجلات حالياً متواجدات داخل السكن؛ لا توجد ملفات مغلقة بانتظار إعادة إدخال.
              </p>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          4. SERVICE TRANSFERS & TRIAL OPERATIONS (`/transfers`)
          ===================================================================== */}
      {activeModule === 'transfers' && (
        <div className="space-y-5">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>عمليات نقل الخدمات وفترة التجربة (10 أيام / بحد أقصى 3 تجارب)</span>
                </div>
                <h2 className="text-lg font-bold mt-1.5 m-0">
                  كتالوج المرشحات، الحجز والتسليم للتجربة، المتابعة اليومية، واعتماد مساند
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 bg-[#f3f3f3] p-1 rounded-full border border-[#e0e0e0]">
                {[
                  { id: 'active_table' as const, label: `عمليات النقل (${transferSnapshot.all.length})` },
                  {
                    id: 'catalog' as const,
                    label: `كتالوج المتاحات للنقل (${transferSnapshot.blockers.candidates})`,
                  },
                  { id: 'daily_followup' as const, label: 'مركز المتابعة اليومية للتجربة' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTransferSubTab(tab.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      transferSubTab === tab.id
                        ? 'bg-[#141414] text-[#ffffff]'
                        : 'text-[#707070] hover:text-[#141414]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Stage, Blocker & Outcome Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
              <EwaaMetricCard label="النقل النشط" value={transferSnapshot.stages.totalActive} />
              <EwaaMetricCard label="تجهيز وحجز" value={transferSnapshot.stages.preparation} />
              <EwaaMetricCard label="تحت التجربة" value={transferSnapshot.stages.inTrial} />
              <EwaaMetricCard label="جاهزة للاعتماد" value={transferSnapshot.stages.awaitingGovCompletion} />
              <EwaaMetricCard label="متاحات للعرض" value={transferSnapshot.blockers.candidates} />
              <EwaaMetricCard label="تجربة متجاوزة" value={transferSnapshot.blockers.trialOverdue} />
              <EwaaMetricCard label="نقل مكتمل" value={transferSnapshot.outcomes.completed} />
              <EwaaMetricCard label="عادت للسكن" value={transferSnapshot.outcomes.returnedToShelter} />
            </div>

            {transferSubTab === 'active_table' && (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <ExportDropdown
                    sectionKey="sponsorship_transfer"
                    data={transferSnapshot.all.map((tc, idx) => {
                      const w = shelterTransferStore.getWorkerById(tc.workerId);
                      return {
                        seq: idx + 1,
                        transfer_code: tc.transferCode,
                        maid_name: w?.fullNameAr || '—',
                        original_office: tc.originalOfficeId,
                        executing_office: tc.executingOfficeId,
                        new_client: tc.newClientName,
                        client_phone: tc.newClientPhone,
                        transfer_fee: tc.transferFee,
                        remaining_amount: tc.remainingAmount,
                        status: tc.transferStatus,
                      };
                    })}
                    customTitle="سجل عمليات نقل الخدمات والتجربة - إيواء"
                    buttonLabel="تصدير عمليات النقل"
                    variant="compact"
                  />
                </div>

                <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                        <th className="p-3 font-bold">رقم العملية</th>
                        <th className="p-3 font-bold">العاملة</th>
                        <th className="p-3 font-bold">المكتب الأصلي / المنفذ</th>
                        <th className="p-3 font-bold">العميل الجديد</th>
                        <th className="p-3 font-bold">رسوم النقل / المتبقي</th>
                        <th className="p-3 font-bold">نهاية التجربة</th>
                        <th className="p-3 font-bold">الحالة</th>
                        <th className="p-3 font-bold">إجراءات التشغيل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f0f0]">
                      {transferSnapshot.all.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-8 text-center text-[#707070] font-bold">
                            لا توجد عمليات نقل خدمات مسجلة حالياً؛ يمكنك حجز عاملة جديدة من تبويب «كتالوج المتاحات للنقل».
                          </td>
                        </tr>
                      ) : (
                        transferSnapshot.all.map((tc) => {
                          const w = shelterTransferStore.getWorkerById(tc.workerId);
                          return (
                            <tr key={tc.id} className="hover:bg-[#f3f3f3]/60">
                              <td className="p-3 font-mono font-bold">{tc.transferCode}</td>
                              <td className="p-3">
                                <button
                                  type="button"
                                  onClick={() => onOpenWorkerProfile(tc.workerId)}
                                  className="font-bold text-[#141414] underline cursor-pointer bg-transparent border-0 p-0"
                                >
                                  {w?.fullNameAr || tc.workerId}
                                </button>
                              </td>
                              <td className="p-3 font-mono">
                                {tc.originalOfficeId} → {tc.executingOfficeId}
                              </td>
                              <td className="p-3">
                                <div className="font-bold">{tc.newClientName}</div>
                                <div className="font-mono text-[11px] text-[#707070]">
                                  {tc.newClientPhone}
                                </div>
                              </td>
                              <td className="p-3 font-mono tabular-nums">
                                ⃁ {Number(tc.transferFee || 0).toLocaleString()} / متبقي: ⃁{' '}
                                {Number(tc.remainingAmount || 0).toLocaleString()}
                              </td>
                              <td className="p-3 font-mono">{tc.followupEndDate || '—'}</td>
                              <td className="p-3">
                                <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                                  {tc.transferStatus}
                                </span>
                              </td>
                              <td className="p-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {tc.transferStatus === 'محجوزة' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        try {
                                          shelterTransferStore.confirmWorkerDelivery({
                                            transferCaseId: tc.id,
                                            followupDaysDuration: settingsConfig?.defaultTrialDays || 10,
                                            actorEmployee: actorName,
                                          });
                                          notifyMutated(
                                            'تم توثيق تسليم العاملة للعميل وبدء عداد فترة التجربة (10 أيام).'
                                          );
                                        } catch (err: any) {
                                          setBanner({ ok: false, text: err?.message });
                                        }
                                      }}
                                      className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                                    >
                                      تسليم وبدء التجربة
                                    </button>
                                  )}
                                  {(tc.transferStatus === 'خرجت للعميل' ||
                                    tc.transferStatus === 'بانتظار نقل الخدمات') && (
                                    <>
                                      <input
                                        type="text"
                                        value={transferGovRefInput[tc.id] || ''}
                                        onChange={(e) =>
                                          setTransferGovRefInput((p) => ({
                                            ...p,
                                            [tc.id]: e.target.value,
                                          }))
                                        }
                                        placeholder="رقم طلب مساند..."
                                        className="h-7 w-28 rounded-full bg-[#f0f0f0] px-2.5 text-[11px]"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          try {
                                            shelterTransferStore.approveAndCompleteTransfer({
                                              transferCaseId: tc.id,
                                              govRefNo:
                                                transferGovRefInput[tc.id] ||
                                                `MUS-${Date.now().toString().slice(-5)}`,
                                              actorEmployee: actorName,
                                              markAsFullyCompleted: true,
                                            });
                                            notifyMutated(
                                              'تم اعتماد إتمام نقل الخدمات رسمياً وإقفال العملية.'
                                            );
                                          } catch (err: any) {
                                            setBanner({ ok: false, text: err?.message });
                                          }
                                        }}
                                        className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                                      >
                                        إتمام النقل
                                      </button>
                                    </>
                                  )}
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
            )}

            {transferSubTab === 'catalog' && (
              <AvailableWorkersCatalog
                workers={allOfficeWorkers}
                onBookTransfer={(w) => setBookingWorker(w)}
                onViewProfile={(w) => onOpenWorkerProfile(w.id)}
                onRefresh={() => setRefreshTick((n) => n + 1)}
              />
            )}

            {transferSubTab === 'daily_followup' && (
              <DailyFollowUpHub
                onRefresh={() => {
                  setRefreshTick((n) => n + 1);
                  onDataMutated?.();
                }}
                onOpenWorkerProfile={onOpenWorkerProfile}
              />
            )}
          </div>

          <TransferBookingModal
            isOpen={Boolean(bookingWorker)}
            onClose={() => setBookingWorker(null)}
            worker={bookingWorker}
            onSuccess={() => {
              setBookingWorker(null);
              notifyMutated('تم إنشاء حجز نقل الخدمات بنجاح.');
            }}
          />
        </div>
      )}

      {/* =====================================================================
          5. FINAL EXIT OPERATIONS & 4-QUEUE SPLIT (`/final-exit`)
          ===================================================================== */}
      {activeModule === 'final-exit' && (
        <div className="space-y-5">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  <PlaneTakeoff className="w-3.5 h-3.5" />
                  <span>تشغيل الخروج النهائي وفصل طابور انتظار التذاكر</span>
                </div>
                <h2 className="text-lg font-bold mt-1.5 m-0">
                  فصل فوري بين «صادر خروج نهائي — بانتظار التذكرة» وبقية مراحل السفر والمغادرة
                </h2>
              </div>

              <ExportDropdown
                sectionKey="shelter"
                data={displayedFinalExitRows.map((r, idx) => ({
                  seq: idx + 1,
                  worker_code: r.workerCode,
                  maid_name: r.workerName,
                  passport: r.passportNumber,
                  office: r.officeName,
                  stage: r.stageLabelAr,
                  ticket_owner: r.ticketOwnerLabelAr,
                  flight_at: r.flightAt || 'غير محجوز',
                  wage_remaining: r.wageRemainingSar,
                }))}
                customTitle="كشف عمليات الخروج النهائي والتذاكر - إيواء"
                buttonLabel="تصدير الكشف"
                variant="compact"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <EwaaMetricCard
                label="إجمالي الخروج النشط"
                value={finalExitData.counts.activeTotal}
              />
              <EwaaMetricCard
                label="بانتظار إصدار التأشيرة"
                value={finalExitData.counts.visaIssuance + finalExitData.counts.documents}
              />
              <EwaaMetricCard
                label="صادر — بانتظار التذكرة"
                value={finalExitData.counts.awaitingTicket}
                hint={`المكتب: ${finalExitData.counts.waitingOffice} • العاملة: ${finalExitData.counts.waitingWorker}`}
              />
              <EwaaMetricCard
                label="تذكرة سفر محجوزة"
                value={finalExitData.counts.ticketBooked}
              />
              <EwaaMetricCard label="في المطار" value={finalExitData.counts.airport} />
              <EwaaMetricCard
                label="مغادرات موثقة مكتملة"
                value={finalExitData.counts.departedHistory}
              />
            </div>

            {/* 4 Canonical Final-Exit Queue Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 bg-[#f3f3f3] p-1.5 rounded-full border border-[#e0e0e0]">
                {[
                  {
                    id: 'awaiting_ticket' as const,
                    label: `صادر خروج نهائي — بانتظار التذكرة (${finalExitData.counts.awaitingTicket})`,
                  },
                  {
                    id: 'other' as const,
                    label: `بقية المراحل النشطة (${finalExitData.other.length})`,
                  },
                  {
                    id: 'history' as const,
                    label: `سجل المغادرات المكتمل (${finalExitData.counts.departedHistory})`,
                  },
                  {
                    id: 'all' as const,
                    label: `جميع الملفات (${finalExitData.all.length})`,
                  },
                ].map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setFinalExitQueueTab(q.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      finalExitQueueTab === q.id
                        ? 'bg-[#141414] text-[#ffffff]'
                        : 'text-[#707070] hover:text-[#141414]'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              {finalExitQueueTab === 'awaiting_ticket' && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-bold text-[#707070]">التذكرة على:</span>
                  {[
                    { id: 'ALL' as const, label: 'الكل' },
                    { id: 'office' as const, label: `المكتب (${finalExitData.counts.waitingOffice})` },
                    { id: 'worker' as const, label: `العاملة (${finalExitData.counts.waitingWorker})` },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFinalExitOwnerFilter(f.id)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                        finalExitOwnerFilter === f.id
                          ? 'bg-[#141414] text-[#ffffff]'
                          : 'bg-[#f3f3f3] border border-[#e0e0e0]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Inline Final Exit Action Form when triggered */}
            {feModalState && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    if (feModalState.mode === 'verify_departure') {
                      shelterTransferStore.verifyFinalDeparture({
                        workerId: feModalState.workerId,
                        departureEvidenceRef: feRefNo,
                        verifiedByEmployee: actorName,
                      });
                      setFeModalState(null);
                      setFeRefNo('');
                      notifyMutated(
                        `تم توثيق المغادرة النهائية للعاملة (${feModalState.workerName}) وإغلاق الملف.`
                      );
                    } else {
                      await recordFinalExitVisaOrTicket({
                        workerId: feModalState.workerId,
                        action: feModalState.mode,
                        ticketResponsibility: feTicketResp,
                        flightAt: feModalState.mode === 'book_ticket' ? feFlightAt : undefined,
                        referenceNo: feRefNo,
                        actorName,
                      });
                      setFeModalState(null);
                      setFeRefNo('');
                      notifyMutated(
                        feModalState.mode === 'issue_visa'
                          ? 'تم توثيق تأشيرة الخروج النهائي وإدراج العاملة في طابور انتظار التذكرة.'
                          : 'تم تأكيد حجز التذكرة وإخراج العاملة تلقائياً من طابور انتظار التذكرة.'
                      );
                    }
                  } catch (err: any) {
                    setBanner({ ok: false, text: err?.message || 'تعذر تنفيذ الإجراء.' });
                  }
                }}
                className="rounded-[18px] bg-[#f3f3f3] border border-[#141414] p-4 flex flex-wrap items-end gap-3"
              >
                <div className="text-xs font-bold w-full">
                  {feModalState.mode === 'issue_visa'
                    ? `توثيق صدور تأشيرة خروج نهائي — ${feModalState.workerName}`
                    : feModalState.mode === 'book_ticket'
                    ? `تأكيد حجز تذكرة سفر (PNR) — ${feModalState.workerName}`
                    : `بوابة تأكيد الإقلاع والمغادرة النهائية — ${feModalState.workerName}`}
                </div>

                <div className="flex-1 min-w-[180px]">
                  <label className="block text-[11px] font-bold mb-1">
                    {feModalState.mode === 'issue_visa'
                      ? 'رقم تأشيرة الخروج النهائي *'
                      : feModalState.mode === 'book_ticket'
                      ? 'رقم الحجز / التذكرة (PNR) *'
                      : 'رقم ختم/بيان المغادرة الفعلي *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={feRefNo}
                    onChange={(e) => setFeRefNo(e.target.value)}
                    placeholder="أدخل الرقم المرجعي..."
                    className="w-full h-9 rounded-full bg-[#ffffff] border border-[#e0e0e0] px-3.5 text-xs font-semibold"
                  />
                </div>

                {feModalState.mode === 'issue_visa' && (
                  <div>
                    <label className="block text-[11px] font-bold mb-1">مسؤولية التذكرة</label>
                    <select
                      value={feTicketResp}
                      onChange={(e) => setFeTicketResp(e.target.value as any)}
                      className="h-9 rounded-full bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-bold"
                    >
                      <option value="office">المكتب</option>
                      <option value="worker">العاملة</option>
                      <option value="employer">صاحب العمل</option>
                    </select>
                  </div>
                )}

                {feModalState.mode === 'book_ticket' && (
                  <div>
                    <label className="block text-[11px] font-bold mb-1">موعد الرحلة *</label>
                    <input
                      type="datetime-local"
                      required
                      value={feFlightAt}
                      onChange={(e) => setFeFlightAt(e.target.value)}
                      className="h-9 rounded-full bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-mono"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
                >
                  حفظ واعتماد
                </button>
                <button
                  type="button"
                  onClick={() => setFeModalState(null)}
                  className="h-9 px-3.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
              </form>
            )}

            <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                    <th className="p-3 font-bold">العاملة</th>
                    <th className="p-3 font-bold">المكتب</th>
                    <th className="p-3 font-bold">المرحلة</th>
                    <th className="p-3 font-bold">مسؤولية التذكرة</th>
                    <th className="p-3 font-bold">موعد الرحلة</th>
                    <th className="p-3 font-bold">مستحقات أجور غير موثقة</th>
                    <th className="p-3 font-bold">إجراءات السفر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0]">
                  {displayedFinalExitRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-[#707070] font-bold">
                        لا توجد ملفات في هذا الطابور حالياً.
                      </td>
                    </tr>
                  ) : (
                    displayedFinalExitRows.map((row) => (
                      <tr key={row.workerId} className="hover:bg-[#f3f3f3]/60">
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => onOpenWorkerProfile(row.workerId)}
                            className="font-bold text-[#141414] underline bg-transparent border-0 p-0 cursor-pointer"
                          >
                            {row.workerName}
                          </button>
                          <div className="font-mono text-[11px] text-[#707070]">
                            {row.workerCode} • {row.passportNumber}
                          </div>
                        </td>
                        <td className="p-3 font-bold">{row.officeName}</td>
                        <td className="p-3">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold text-[11px]">
                            {row.stageLabelAr}
                          </span>
                        </td>
                        <td className="p-3 font-bold">{row.ticketOwnerLabelAr}</td>
                        <td className="p-3 font-mono">
                          {row.flightAt ? row.flightAt.replace('T', ' ').slice(0, 16) : 'بانتظار الحجز'}
                        </td>
                        <td className="p-3 font-mono tabular-nums font-bold">
                          {row.wageRemainingSar > 0 ? `⃁ ${row.wageRemainingSar.toLocaleString()}` : 'مسوّاة'}
                        </td>
                        <td className="p-3">
                          {!row.departed && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {!row.visaIssued && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFeModalState({
                                      workerId: row.workerId,
                                      workerName: row.workerName,
                                      mode: 'issue_visa',
                                    })
                                  }
                                  className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold cursor-pointer"
                                >
                                  إصدار التأشيرة
                                </button>
                              )}
                              {!row.ticketBooked && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFeModalState({
                                      workerId: row.workerId,
                                      workerName: row.workerName,
                                      mode: 'book_ticket',
                                    })
                                  }
                                  className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                                >
                                  حجز التذكرة
                                </button>
                              )}
                              {row.ticketBooked && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFeModalState({
                                      workerId: row.workerId,
                                      workerName: row.workerName,
                                      mode: 'verify_departure',
                                    })
                                  }
                                  className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                                >
                                  تأكيد المغادرة
                                </button>
                              )}
                            </div>
                          )}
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
          6. PHYSICAL HOUSING EXIT REGISTER (`/exits` + `HandoverPartyCheck`)
          ===================================================================== */}
      {activeModule === 'exits' && (
        <div className="space-y-5">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  <DoorOpen className="w-3.5 h-3.5" />
                  <span>سجل الخروج الفعلي من السكن وتوثيق طرف الاستلام (Handover Party Check)</span>
                </div>
                <h2 className="text-lg font-bold mt-1.5 m-0">
                  توثيق مغادرة مبنى السكن الفعلي (مستقل عن إصدار التأشيرة وعن إقلاع الرحلة)
                </h2>
              </div>

              <ExportDropdown
                sectionKey="shelter"
                data={filteredExitRegister.map((r, idx) => ({
                  seq: idx + 1,
                  worker_code: r.worker_code,
                  maid_name: r.worker_name,
                  passport: r.passport_number,
                  office: r.office_code,
                  exit_type: r.exit_type_label_ar,
                  destination: r.destination,
                  recipient: r.recipient_party_name,
                  recipient_id: r.recipient_party_id,
                  operation_ref: r.operation_ref,
                  exited_at: r.exited_at.slice(0, 16).replace('T', ' '),
                }))}
                customTitle="سجل الخروج الفعلي من السكن - إيواء"
                buttonLabel="تصدير سجل الخروج"
                variant="compact"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <EwaaMetricCard label="إجمالي الخروج الفعلي" value={exitSummaryCounts.total} />
              <EwaaMetricCard label="إلى المطار" value={exitSummaryCounts.airport} />
              <EwaaMetricCard label="عودة لصاحب العمل" value={exitSummaryCounts.employer} />
              <EwaaMetricCard label="لتجربة نقل خدمات" value={exitSummaryCounts.transfer} />
              <EwaaMetricCard label="خروج اليوم" value={exitSummaryCounts.today} />
              <EwaaMetricCard label="خروج هذا الشهر" value={exitSummaryCounts.thisMonth} />
            </div>

            {/* Physical Exit Recording Form with HandoverPartyCheck */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const targetWorkerId = exitWorkerId || allOfficeWorkers[0]?.id || '';
                  await recordPhysicalHousingExit({
                    workerId: targetWorkerId,
                    exitCategory,
                    destination: exitDestination,
                    recipientPartyName: exitRecipientName,
                    recipientPartyId: exitRecipientId,
                    recipientPartyPhone: exitRecipientPhone,
                    operationRef: exitOpRef,
                    belongingsCleared: exitBelongingsCleared,
                    authorizedBy: actorName,
                    notes: exitNotes,
                  });
                  setExitDestination('');
                  setExitRecipientName('');
                  setExitRecipientId('');
                  setExitRecipientPhone('');
                  setExitOpRef('');
                  setExitBelongingsCleared(false);
                  setExitNotes('');
                  notifyMutated('تم توثيق الخروج الفعلي من السكن ومطابقة بيانات المستلم والأمانات.');
                } catch (err: any) {
                  setBanner({ ok: false, text: err?.message || 'تعذر تسجيل الخروج الفعلي.' });
                }
              }}
              className="rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] p-4 space-y-3"
            >
              <div className="text-xs font-bold">تسجيل حركة خروج فعلي جديدة من بوابة السكن</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <select
                  value={exitWorkerId || allOfficeWorkers[0]?.id || ''}
                  onChange={(e) => setExitWorkerId(e.target.value)}
                  className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-bold"
                >
                  {allOfficeWorkers.length === 0 && <option value="">لا توجد عاملات مسجلات</option>}
                  {allOfficeWorkers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.fullNameAr} ({w.passportNumber})
                    </option>
                  ))}
                </select>

                <select
                  value={exitCategory}
                  onChange={(e) => setExitCategory(e.target.value as EwaaPhysicalExitCategory)}
                  className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-bold"
                >
                  <option value="airport">خروج إلى المطار</option>
                  <option value="return_employer">عودة لصاحب العمل</option>
                  <option value="transfer">خروج لتجربة نقل خدمات</option>
                  <option value="hospital">خروج لجهة طبية / مستشفى</option>
                  <option value="official_authority">خروج لجهة رسمية / سفارة</option>
                </select>

                <input
                  type="text"
                  value={exitDestination}
                  onChange={(e) => setExitDestination(e.target.value)}
                  placeholder="الوجهة التفصيلية (مثال: مطار الملك خالد صالة 2)"
                  className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-semibold"
                />

                <input
                  type="text"
                  required
                  value={exitOpRef}
                  onChange={(e) => setExitOpRef(e.target.value)}
                  placeholder="رقم المحضر / العملية المرجعية *"
                  className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-semibold"
                />

                <input
                  type="text"
                  required
                  value={exitRecipientName}
                  onChange={(e) => setExitRecipientName(e.target.value)}
                  placeholder="اسم الطرف المستلم / المرافق الرباعي *"
                  className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-semibold"
                />

                <input
                  type="text"
                  required
                  value={exitRecipientId}
                  onChange={(e) => setExitRecipientId(e.target.value)}
                  placeholder="رقم هوية / إقامة المستلم *"
                  className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-mono"
                />

                <input
                  type="text"
                  value={exitRecipientPhone}
                  onChange={(e) => setExitRecipientPhone(e.target.value)}
                  placeholder="جوال المستلم"
                  className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-mono"
                />

                <input
                  type="text"
                  value={exitNotes}
                  onChange={(e) => setExitNotes(e.target.value)}
                  placeholder="ملاحظات البوابة..."
                  className="h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exitBelongingsCleared}
                    onChange={(e) => setExitBelongingsCleared(e.target.checked)}
                    className="w-4 h-4 accent-[#141414]"
                  />
                  <span>
                    أقر بمطابقة وتسليم كافة الأمانات والوثائق الشخصية للعاملة وتوقيع المستلم الفعلي
                  </span>
                </label>

                <button
                  type="submit"
                  className="h-10 px-5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
                >
                  اعتماد الخروج من بوابة السكن
                </button>
              </div>
            </form>

            {/* Filter Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'ALL' as const, label: 'كل حركات الخروج' },
                { id: 'airport' as const, label: 'المطار' },
                { id: 'return_employer' as const, label: 'عودة لصاحب العمل' },
                { id: 'transfer' as const, label: 'نقل خدمات' },
                { id: 'hospital' as const, label: 'جهة طبية' },
                { id: 'official_authority' as const, label: 'جهة رسمية' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setExitFilterCat(c.id)}
                  className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer ${
                    exitFilterCat === c.id
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'bg-[#f3f3f3] border border-[#e0e0e0]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                    <th className="p-3 font-bold">التاريخ والوقت</th>
                    <th className="p-3 font-bold">العاملة</th>
                    <th className="p-3 font-bold">نوع الخروج</th>
                    <th className="p-3 font-bold">الوجهة</th>
                    <th className="p-3 font-bold">المستلم وهويته</th>
                    <th className="p-3 font-bold">رقم المحضر</th>
                    <th className="p-3 font-bold">المصرّح</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0]">
                  {filteredExitRegister.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-[#707070] font-bold">
                        لا توجد حركات خروج فعلي مسجلة ضمن هذا النطاق.
                      </td>
                    </tr>
                  ) : (
                    filteredExitRegister.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[#f3f3f3]/60">
                        <td className="p-3 font-mono">{rec.exited_at.slice(0, 16).replace('T', ' ')}</td>
                        <td className="p-3 font-bold">
                          {rec.worker_name}{' '}
                          <span className="font-mono text-[#707070]">({rec.passport_number})</span>
                        </td>
                        <td className="p-3">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                            {rec.exit_type_label_ar}
                          </span>
                        </td>
                        <td className="p-3">{rec.destination}</td>
                        <td className="p-3">
                          <div className="font-bold">{rec.recipient_party_name}</div>
                          <div className="font-mono text-[11px] text-[#707070]">
                            هوية: {rec.recipient_party_id}
                          </div>
                        </td>
                        <td className="p-3 font-mono font-bold">{rec.operation_ref}</td>
                        <td className="p-3">{rec.authorized_by}</td>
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
          7. TEAM WORKLOAD & OWNER REASSIGNMENT (`/workload`)
          ===================================================================== */}
      {activeModule === 'workload' && (
        <div className="space-y-5">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                <Users className="w-3.5 h-3.5" />
                <span>فريق العمل وتوزيع الأحمال التشغيلية وإعادة الإسناد الفوري</span>
              </div>
              <h2 className="text-lg font-bold mt-1.5 m-0">
                مراقبة الطاقة الاستيعابية للموظفين وتوزيع الملفات غير المسندة والمتأخرة
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <EwaaMetricCard label="ملفات غير مسندة" value={queueSummary.unassignedCount} />
              <EwaaMetricCard label="ملفات متأخرة عن SLA" value={queueSummary.overdueCount} />
              <EwaaMetricCard label="بانتظار طرف خارجي" value={queueSummary.externalWaitCount} />
              <EwaaMetricCard label="ملفات مصعّدة" value={queueSummary.escalatedCount} />
              <EwaaMetricCard
                label="موظفون بحمل مرتفع (8+)"
                value={workloadByStaff.filter((s) => s.highLoadAlert).length}
              />
            </div>

            {/* Staff Capacity Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {workloadByStaff.map((st) => (
                <div
                  key={st.staffEmail}
                  className="rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-xs text-[#141414]">{st.staffName}</div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        st.highLoadAlert
                          ? 'bg-[#141414] text-[#ffffff]'
                          : 'bg-[#ffffff] border border-[#e0e0e0] text-[#141414]'
                      }`}
                    >
                      {st.highLoadAlert ? 'حمل مرتفع (8+)' : 'حمل متوازن'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#707070]">{st.titleAr}</div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-[#e0e0e0]">
                    <span>
                      نشط: <strong className="font-mono tabular-nums">{st.activeCount}</strong>
                    </span>
                    <span>
                      متأخر: <strong className="font-mono tabular-nums">{st.overdueCount}</strong>
                    </span>
                    <span>
                      حرج: <strong className="font-mono tabular-nums">{st.criticalCount}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Reassignment Table */}
            <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                    <th className="p-3 font-bold">العاملة</th>
                    <th className="p-3 font-bold">المرحلة</th>
                    <th className="p-3 font-bold">المسؤول الحالي</th>
                    <th className="p-3 font-bold">إسناد إلى موظف</th>
                    <th className="p-3 font-bold">جهة الانتظار (اختياري)</th>
                    <th className="p-3 font-bold">تحديث</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0]">
                  {queueItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-[#707070] font-bold">
                        لا توجد ملفات نشطة تحتاج توزيع أحمال حالياً.
                      </td>
                    </tr>
                  ) : (
                    queueItems.map((item) => {
                      const selectedStaffEmail =
                        assignDraftStaff[item.workerId] ||
                        item.responsibleEmail ||
                        staffDirectory[0]?.email ||
                        '';
                      return (
                        <tr key={item.id} className="hover:bg-[#f3f3f3]/60">
                          <td className="p-3 font-bold">
                            {item.workerName}{' '}
                            <span className="font-mono text-[#707070]">({item.workerCode})</span>
                          </td>
                          <td className="p-3">{item.stageLabelAr}</td>
                          <td className="p-3 font-bold">{item.responsibleName}</td>
                          <td className="p-3">
                            <select
                              value={selectedStaffEmail}
                              onChange={(e) =>
                                setAssignDraftStaff((prev) => ({
                                  ...prev,
                                  [item.workerId]: e.target.value,
                                }))
                              }
                              className="h-8 rounded-full bg-[#f0f0f0] px-3 text-xs font-bold"
                            >
                              {staffDirectory.map((s) => (
                                <option key={s.email} value={s.email}>
                                  {s.nameAr}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-3">
                            <input
                              type="text"
                              value={assignDraftWaitingOn[item.workerId] ?? item.waitingOn}
                              onChange={(e) =>
                                setAssignDraftWaitingOn((prev) => ({
                                  ...prev,
                                  [item.workerId]: e.target.value,
                                }))
                              }
                              placeholder="داخلي / مكتب العمل / السفارة..."
                              className="h-8 rounded-full bg-[#f0f0f0] px-3 text-xs"
                            />
                          </td>
                          <td className="p-3">
                            <button
                              type="button"
                              onClick={async () => {
                                const target =
                                  staffDirectory.find((s) => s.email === selectedStaffEmail) ||
                                  staffDirectory[0];
                                if (!target) return;
                                await reassignEwaaWorkerOwner({
                                  workerId: item.workerId,
                                  staffName: target.nameAr,
                                  staffEmail: target.email,
                                  waitingOn: assignDraftWaitingOn[item.workerId] ?? item.waitingOn,
                                  actorName,
                                });
                                notifyMutated(
                                  `تم إسناد ملف العاملة (${item.workerName}) إلى (${target.nameAr}).`
                                );
                              }}
                              className="h-8 px-3.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                            >
                              اعتماد الإسناد
                            </button>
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
          8. COMPREHENSIVE OPERATIONAL REPORTS (`/reports`)
          ===================================================================== */}
      {activeModule === 'reports' && (
        <div className="space-y-5">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>التقارير التشغيلية الشاملة وتصدير المؤشرات والجدولة البريدية</span>
                </div>
                <h2 className="text-lg font-bold mt-1.5 m-0">
                  تقارير المراحل ونقل الخدمات بين المكاتب والاختناقات وسجل الخروج والأحمال
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  value={reportEmailTo}
                  onChange={(e) => setReportEmailTo(e.target.value)}
                  className="h-9 rounded-full bg-[#f0f0f0] px-3.5 text-xs font-mono"
                  placeholder="HR@kas.sa"
                />
                <button
                  type="button"
                  disabled={sendingReportEmail}
                  onClick={async () => {
                    setSendingReportEmail(true);
                    try {
                      const res = await dispatchDailyEwaaStagesEmailReport({
                        recipientEmail: reportEmailTo,
                        senderName: actorName,
                      });
                      setBanner({
                        ok: res.ok,
                        text: res.ok
                          ? `تم إرسال التقرير اليومي إلى (${reportEmailTo}) بنجاح.`
                          : res.errorAr || 'تعذر إرسال التقرير البريدي.',
                      });
                    } finally {
                      setSendingReportEmail(false);
                    }
                  }}
                  className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{sendingReportEmail ? 'جاري الإرسال...' : 'إرسال التقرير اليومي بالبريد'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 bg-[#f3f3f3] p-1.5 rounded-full border border-[#e0e0e0] w-fit">
              {[
                { id: 'stages' as const, label: '1. تقرير مراحل السكن' },
                { id: 'intake_sources' as const, label: '2. تقرير مصادر الاستلام (/reports/intake)' },
                { id: 'transfers_matrix' as const, label: '3. مصفوفة نقل الخدمات بين المكاتب' },
                { id: 'bottlenecks' as const, label: '4. الاختناقات وتجاوز المكوث' },
                { id: 'exits_summary' as const, label: '5. حركات الخروج الفعلي' },
                { id: 'workload_summary' as const, label: '6. أداء وأحمال الفريق' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setReportTab(t.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                    reportTab === t.id ? 'bg-[#141414] text-[#ffffff]' : 'text-[#707070]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {reportTab === 'stages' && (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <ExportDropdown
                    sectionKey="shelter"
                    data={EWAA_WORKFLOW_STATES.map((st, idx) => ({
                      seq: idx + 1,
                      state_key: st.state_key,
                      stage_ar: st.label_ar,
                      route: st.route_key,
                      sla_hours: st.sla_hours ?? 'مفتوح حسب الجهة',
                      workers_count: queueItems.filter((q) => q.stateKey === st.state_key).length,
                    }))}
                    customTitle="تقرير توزيع المراحل النظامية الـ 28 - إيواء"
                    buttonLabel="تصدير تقرير المراحل"
                    variant="compact"
                  />
                </div>
                <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                        <th className="p-3 font-bold">المرحلة النظامية</th>
                        <th className="p-3 font-bold">المسار</th>
                        <th className="p-3 font-bold">مهلة SLA</th>
                        <th className="p-3 font-bold">عدد العاملات حالياً</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f0f0]">
                      {EWAA_WORKFLOW_STATES.map((st) => {
                        const cnt = queueItems.filter((q) => q.stateKey === st.state_key).length;
                        return (
                          <tr key={st.state_key}>
                            <td className="p-3 font-bold">{st.label_ar}</td>
                            <td className="p-3 font-mono">{st.route_key}</td>
                            <td className="p-3 font-mono">
                              {st.sla_hours ? `${st.sla_hours} ساعة` : 'مرتبط بجهة خارجية'}
                            </td>
                            <td className="p-3 font-mono font-bold tabular-nums">{cnt}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {reportTab === 'intake_sources' && (
              <div className="space-y-3">
                <div className="rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] p-3.5 text-xs text-[#141414] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>تقرير مصادر استلام العاملات:</strong> كل استلام فعلي يحتفظ بمصدره الموثق، والمصادر غير الموثقة في السجلات القديمة لا تُخمّن أبداً.
                  </span>
                  <ExportDropdown
                    sectionKey="shelter"
                    data={intakeSourceReportRows.map((r, idx) => ({
                      seq: idx + 1,
                      source_ar: r.labelAr,
                      total_workers: r.totalCount,
                      currently_inside: r.insideCount,
                      notes: r.noteAr,
                    }))}
                    customTitle="تقرير مصادر استلام العاملات - إيواء"
                    buttonLabel="تصدير تقرير مصادر الاستلام"
                    variant="compact"
                  />
                </div>

                <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                        <th className="p-3 font-bold">مصدر الاستلام</th>
                        <th className="p-3 font-bold">إجمالي المستلمات</th>
                        <th className="p-3 font-bold">داخل السكن حالياً</th>
                        <th className="p-3 font-bold">الضابط التوثيقي</th>
                        <th className="p-3 font-bold">أمثلة من السجل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f0f0]">
                      {intakeSourceReportRows.map((row) => (
                        <tr key={row.key}>
                          <td className="p-3 font-bold">{row.labelAr}</td>
                          <td className="p-3 font-mono font-bold tabular-nums">{row.totalCount}</td>
                          <td className="p-3 font-mono font-bold tabular-nums">{row.insideCount}</td>
                          <td className="p-3 text-[#707070]">{row.noteAr}</td>
                          <td className="p-3">{row.sampleWorkers}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {reportTab === 'transfers_matrix' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  {(Object.keys(GROUP_OFFICES) as GroupOfficeId[]).map((oid) => {
                    const asOrigin = transferSnapshot.all.filter(
                      (t) => t.originalOfficeId === oid
                    ).length;
                    const asExec = transferSnapshot.all.filter(
                      (t) => t.executingOfficeId === oid
                    ).length;
                    return (
                      <EwaaMetricCard
                        key={oid}
                        label={GROUP_OFFICES[oid].name}
                        value={`${asOrigin} أصلي / ${asExec} منفذ`}
                        hint={`كود المكتب: ${oid}`}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {reportTab === 'bottlenecks' && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <EwaaMetricCard
                  label="متجاوزات حد المكوث بالسكن"
                  value={queueSummary.overStayLimitCount}
                  hint={`الحد المعتمد: ${settingsConfig?.stayAlertThresholdDays || 20} يوماً`}
                />
                <EwaaMetricCard label="متأخرات عن SLA" value={queueSummary.overdueCount} />
                <EwaaMetricCard label="ملفات مصعّدة" value={queueSummary.escalatedCount} />
                <EwaaMetricCard label="انتظار جهات خارجية" value={queueSummary.externalWaitCount} />
              </div>
            )}

            {reportTab === 'exits_summary' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <EwaaMetricCard label="إجمالي الخروج الفعلي" value={exitSummaryCounts.total} />
                <EwaaMetricCard label="إلى المطار" value={exitSummaryCounts.airport} />
                <EwaaMetricCard label="عودة لصاحب العمل" value={exitSummaryCounts.employer} />
                <EwaaMetricCard label="لتجربة نقل خدمات" value={exitSummaryCounts.transfer} />
              </div>
            )}

            {reportTab === 'workload_summary' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {workloadByStaff.map((s) => (
                  <EwaaMetricCard
                    key={s.staffEmail}
                    label={s.staffName}
                    value={s.activeCount}
                    hint={`متأخر: ${s.overdueCount} • حرج: ${s.criticalCount}`}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          9. SYSTEM ADMINISTRATION & 5-SUITE HEALTH QA (`/settings`)
          ===================================================================== */}
      {activeModule === 'settings' && (
        <div className="space-y-5">
          <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  <Settings className="w-3.5 h-3.5" />
                  <span>إدارة وإعدادات النظام والفحص التشخيصي الذاتي</span>
                </div>
                <h2 className="text-lg font-bold mt-1.5 m-0">
                  ضبط حدود المكوث والتجربة وقواعد الأدلة وتشغيل حزم التحقق الذاتي الخمس
                </h2>
              </div>

              <button
                type="button"
                disabled={runningHealthCheck}
                onClick={async () => {
                  setRunningHealthCheck(true);
                  try {
                    const res = await runEwaaSystemHealthCheck(actorName);
                    notifyMutated(
                      `اكتمل الفحص الذاتي الشامل: نجحت ${res.passedSuites} من ${res.totalSuites} حزم تشخيصية دون المساس ببيانات التشغيل.`
                    );
                  } finally {
                    setRunningHealthCheck(false);
                  }
                }}
                className="h-10 px-5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {runningHealthCheck
                    ? 'جاري تشغيل الفحص الذاتي...'
                    : 'تشغيل الفحص الذاتي للنظام (5 حزم QA)'}
                </span>
              </button>
            </div>

            {settingsConfig && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await saveEwaaSystemSettings(settingsConfig, actorName);
                  notifyMutated('تم حفظ إعدادات وضوابط نظام الإيواء بنجاح.');
                }}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[18px] p-4"
              >
                <div>
                  <label className="block text-xs font-bold mb-1">حد تنبيه المكوث بالسكن (أيام)</label>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={settingsConfig.stayAlertThresholdDays}
                    onChange={(e) =>
                      setSettingsConfig({
                        ...settingsConfig,
                        stayAlertThresholdDays: Number(e.target.value),
                      })
                    }
                    className="w-full h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">مدة تجربة نقل الخدمات (أيام)</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={settingsConfig.defaultTrialDays}
                    onChange={(e) =>
                      setSettingsConfig({
                        ...settingsConfig,
                        defaultTrialDays: Number(e.target.value),
                      })
                    }
                    className="w-full h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">الحد الأقصى لتجارب العملاء</label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={settingsConfig.maxClientTrials}
                    onChange={(e) =>
                      setSettingsConfig({
                        ...settingsConfig,
                        maxClientTrials: Number(e.target.value),
                      })
                    }
                    className="w-full h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">بريد التقرير اليومي التلقائي</label>
                  <input
                    type="email"
                    value={settingsConfig.dailyReportEmail}
                    onChange={(e) =>
                      setSettingsConfig({
                        ...settingsConfig,
                        dailyReportEmail: e.target.value,
                      })
                    }
                    className="w-full h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 text-xs font-mono"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e0e0e0]">
                  <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsConfig.requireOfficialRefOnEvidence}
                        onChange={(e) =>
                          setSettingsConfig({
                            ...settingsConfig,
                            requireOfficialRefOnEvidence: e.target.checked,
                          })
                        }
                        className="accent-[#141414]"
                      />
                      <span>إلزام الرقم المرجعي الرسمي عند توثيق الأدلة</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsConfig.requireSupervisorReasonOnSlaPause}
                        onChange={(e) =>
                          setSettingsConfig({
                            ...settingsConfig,
                            requireSupervisorReasonOnSlaPause: e.target.checked,
                          })
                        }
                        className="accent-[#141414]"
                      />
                      <span>إلزام سبب إشرافي موثق عند إيقاف مؤقت الـ SLA</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    className="h-9 px-5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
                  >
                    حفظ إعدادات النظام
                  </button>
                </div>
              </form>
            )}

            {/* Latest 5-Suite QA Diagnostic Results */}
            {qaRuns[0] && (
              <div className="rounded-[18px] border border-[#e0e0e0] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      نتيجة آخر فحص ذاتي للنظام ({qaRuns[0].passedSuites}/{qaRuns[0].totalSuites}{' '}
                      ناجحة)
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#707070]">
                    {qaRuns[0].ranAt.slice(0, 19).replace('T', ' ')} • بواسطة: {qaRuns[0].ranBy}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {qaRuns[0].suites.map((s) => (
                    <div
                      key={s.key}
                      className="rounded-[14px] bg-[#f3f3f3] p-3 text-xs space-y-1 border border-[#e0e0e0]"
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>{s.titleAr}</span>
                        <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px]">
                          {s.passed ? '[PASS]' : '[FAIL]'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#707070]">{s.detailAr}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          10. MY SETTINGS & BILINGUAL LANGUAGE SWITCHER (`/my-settings`)
          ===================================================================== */}
      {activeModule === 'my-settings' && (
        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
            <UserCheck className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'My Account & Preferences' : 'إعداداتي وحساب العمل'}</span>
          </div>
          <h2 className="text-lg font-bold m-0">
            {lang === 'en'
              ? 'Employee Profile & Portal Language'
              : 'بيانات حساب الموظف ولغة واجهة الإيواء'}
          </h2>

          <div className="rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] p-4 space-y-2 text-xs">
            <div>
              <span className="text-[#707070]">الاسم الوظيفي: </span>
              <strong>{actorName}</strong>
            </div>
            <div>
              <span className="text-[#707070]">البريد المؤسسي: </span>
              <strong className="font-mono">{actorEmail}</strong>
            </div>
            <div>
              <span className="text-[#707070]">نطاق المكتب النشط حالياً: </span>
              <strong>
                {officeFilter === 'ALL'
                  ? 'كافة مكاتب المجموعة الأربعة (SAF • YAQ • TOP • DAR)'
                  : GROUP_OFFICES[officeFilter]?.name || officeFilter}
              </strong>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#e0e0e0] p-4">
            <div className="flex items-center gap-2 text-xs font-bold">
              <Globe className="w-4 h-4" />
              <span>لغة واتجاه واجهة منظومة الإيواء (RTL / LTR)</span>
            </div>
            <div className="inline-flex items-center gap-1 bg-[#f3f3f3] p-1 rounded-full border border-[#e0e0e0]">
              <button
                type="button"
                onClick={() => onToggleLang('ar')}
                className={`px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  lang === 'ar' ? 'bg-[#141414] text-[#ffffff]' : 'text-[#707070]'
                }`}
              >
                العربية (RTL)
              </button>
              <button
                type="button"
                onClick={() => onToggleLang('en')}
                className={`px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  lang === 'en' ? 'bg-[#141414] text-[#ffffff]' : 'text-[#707070]'
                }`}
              >
                English (LTR)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

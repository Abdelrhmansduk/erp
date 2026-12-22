import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileCheck2,
  Upload,
  ShieldCheck,
  PauseCircle,
  PlayCircle,
  PlaneTakeoff,
  RotateCcw,
  HeartHandshake,
  Mail,
  History,
  Search,
  Columns,
  Bookmark,
  HeartPulse,
} from 'lucide-react';
import { shelterTransferStore } from '../../services/shelterTransferStore';
import {
  belongingKinds,
  belongingCustody,
  type BelongingInput,
} from '../../services/ewaaHousingEngine';
import {
  type EwaaAuditLogRecord,
  type EwaaAzhelhaCaseRecord,
  type EwaaBelongingsAndSlaRecord,
  type EwaaJourneyEvidenceRecord,
  type EwaaWorkerScopeTab,
  EWAA_STAY_ALERT_THRESHOLD_DAYS,
  calculateHousingStayDays,
  classifyWorkerHousingScope,
  confirmClosedHousingAndDeparture,
  createAzhelhaPostHandoverCase,
  dispatchDailyEwaaStagesEmailReport,
  importEwaaWorkersFromFileDeduplicated,
  loadAllEwaaUnifiedRecords,
  recordOfficialReturnAndStartNewJourney,
  registerJourneyEvidence,
  subscribeToEwaaBiDirectionalRealtime,
  toggleSupervisorSlaPause,
  upsertWorkerBelongingsAndHealthLedger,
  verifyJourneyEvidence,
} from '../../services/ewaaUnifiedSyncService';
import { ExportDropdown } from '../common/ExportDropdown';
import { authService } from '../../services/authService';
import type { GroupOfficeId } from '../../types/shelterTransferSuite';

export type EwaaExtendedTabId =
  | 'workers_contextual'
  | 'evidence_and_sla'
  | 'airport_and_return'
  | 'azhelha'
  | 'imports_reports_audit';

export interface EwaaExtendedModulesHubProps {
  activeTab: EwaaExtendedTabId;
  officeFilter?: GroupOfficeId | 'ALL';
  onDataMutated?: () => void;
  onOpenWorkerProfile?: (workerId: string) => void;
  externalSearchQuery?: string;
}

export const EwaaExtendedModulesHub: React.FC<EwaaExtendedModulesHubProps> = ({
  activeTab,
  officeFilter = 'ALL',
  onDataMutated,
  onOpenWorkerProfile,
  externalSearchQuery,
}) => {
  const currentUser = authService.getCurrentUser();
  const actorName = currentUser?.full_name || currentUser?.username || 'مشرف عمليات الإيواء';
  const actorEmail = currentUser?.email || 'shelter@kas.sa';

  const [syncPulseCount, setSyncPulseCount] = useState<number>(0);
  const [evidences, setEvidences] = useState<EwaaJourneyEvidenceRecord[]>([]);
  const [ledgers, setLedgers] = useState<EwaaBelongingsAndSlaRecord[]>([]);
  const [azhelhaCases, setAzhelhaCases] = useState<EwaaAzhelhaCaseRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<EwaaAuditLogRecord[]>([]);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const reloadUnified = useCallback(async () => {
    const data = await loadAllEwaaUnifiedRecords();
    setEvidences(data.evidences);
    setLedgers(data.ledgers);
    setAzhelhaCases(data.azhelhaCases);
    setAuditLogs(data.auditLogs);
  }, []);

  useEffect(() => {
    void reloadUnified();
    const unsub = subscribeToEwaaBiDirectionalRealtime(() => {
      setSyncPulseCount((n) => n + 1);
      void reloadUnified();
      onDataMutated?.();
    });
    return unsub;
  }, [reloadUnified, onDataMutated]);

  const workers = useMemo(() => {
    void syncPulseCount;
    const all = shelterTransferStore.getWorkers();
    if (officeFilter && officeFilter !== 'ALL') {
      return all.filter((w) => w.originalOfficeId === officeFilter);
    }
    return all;
  }, [officeFilter, syncPulseCount]);

  const accommodationWorkerIds = useMemo(() => {
    void syncPulseCount;
    return new Set(shelterTransferStore.getAccommodationCases().map((c) => c.workerId));
  }, [syncPulseCount]);

  const ledgerByWorkerId = useMemo(
    () => new Map(ledgers.map((l) => [l.worker_id, l])),
    [ledgers]
  );

  // ─── 1. Contextual `/workers` Registry State (`ewaa-rtl-ui-standard`) ──────
  const [scopeTab, setScopeTab] = useState<EwaaWorkerScopeTab>('inside');
  const [workerQuery, setWorkerQuery] = useState<string>(externalSearchQuery || '');

  useEffect(() => {
    if (typeof externalSearchQuery === 'string') {
      setWorkerQuery(externalSearchQuery);
    }
  }, [externalSearchQuery]);
  const [pathFilter, setPathFilter] = useState<string>('ALL');
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [showAllColumns, setShowAllColumns] = useState<boolean>(false);
  const [savedViewName, setSavedViewName] = useState<string>('العرض الافتراضي');

  const scopeCounts = useMemo(() => {
    let inside = 0;
    let exited = 0;
    let never_entered = 0;
    for (const w of workers) {
      const sc = classifyWorkerHousingScope(w, accommodationWorkerIds.has(w.id));
      if (sc === 'inside') inside += 1;
      else if (sc === 'exited') exited += 1;
      else never_entered += 1;
    }
    return { inside, exited, never_entered, all: workers.length };
  }, [workers, accommodationWorkerIds]);

  const filteredRegistryWorkers = useMemo(() => {
    return workers.filter((w) => {
      const sc = classifyWorkerHousingScope(w, accommodationWorkerIds.has(w.id));
      if (scopeTab !== 'all' && sc !== scopeTab) return false;
      if (pathFilter !== 'ALL' && w.operationalStatus !== pathFilter) return false;
      if (locationFilter !== 'ALL') {
        if (locationFilter === 'client_trial' && w.operationalStatus !== 'خرجت للعميل')
          return false;
        if (locationFilter === 'transferred' && w.operationalStatus !== 'تم نقل الخدمات')
          return false;
        if (locationFilter === 'departed' && w.operationalStatus !== 'مغلق')
          return false;
      }
      if (workerQuery.trim()) {
        const q = workerQuery.trim().toLowerCase();
        return (
          w.fullNameAr.toLowerCase().includes(q) ||
          String(w.passportNumber || '').toLowerCase().includes(q) ||
          String(w.workerCode || '').toLowerCase().includes(q) ||
          String(w.nationality || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [workers, accommodationWorkerIds, scopeTab, pathFilter, locationFilter, workerQuery]);

  // ─── 2. Evidence, Belongings & Supervisor SLA State ─────────────────────────
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>('');
  const activeWorker = useMemo(
    () => workers.find((w) => w.id === selectedWorkerId) || workers[0] || null,
    [workers, selectedWorkerId]
  );
  const activeLedger = activeWorker ? ledgerByWorkerId.get(activeWorker.id) : undefined;

  const [evReqLabel, setEvReqLabel] = useState<string>('محضر استلام العاملة وتوقيع الإفادة');
  const [evOfficialRef, setEvOfficialRef] = useState<string>('');
  const [evFileName, setEvFileName] = useState<string>('');
  const [evNotes, setEvNotes] = useState<string>('');
  const [slaPauseReason, setSlaPauseReason] = useState<string>('');

  const [belongingsDraft, setBelongingsDraft] = useState<BelongingInput[]>(() =>
    belongingKinds.map((k) => ({
      item_key: k.key,
      custody: 'unknown',
      description: '',
      amount: null,
    }))
  );
  const [healthFlag, setHealthFlag] = useState<boolean>(false);
  const [healthNote, setHealthNote] = useState<string>('');

  useEffect(() => {
    if (activeLedger) {
      if (Array.isArray(activeLedger.belongings_json) && activeLedger.belongings_json.length === 6) {
        setBelongingsDraft(activeLedger.belongings_json);
      }
      setHealthFlag(Boolean(activeLedger.health_priority_flag));
      setHealthNote(activeLedger.health_priority_note || '');
    } else {
      setBelongingsDraft(
        belongingKinds.map((k) => ({
          item_key: k.key,
          custody: 'unknown',
          description: '',
          amount: null,
        }))
      );
      setHealthFlag(false);
      setHealthNote('');
    }
  }, [activeLedger]);

  // ─── 3. Airport Gate & Return New-Journey State ─────────────────────────────
  const [handedOverKeys, setHandedOverKeys] = useState<string[]>([]);
  const [closeHousingChecked, setCloseHousingChecked] = useState<boolean>(false);
  const [flightNo, setFlightNo] = useState<string>('');
  const [departureDate, setDepartureDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [returnSource, setReturnSource] = useState<'airport' | 'transfer_trial'>('transfer_trial');
  const [returnReportNo, setReturnReportNo] = useState<string>('');
  const [returnReasonAr, setReturnReasonAr] = useState<string>('');

  // ─── 4. Azhelha State ──────────────────────────────────────────────────────
  const [azhCustomerName, setAzhCustomerName] = useState<string>('');
  const [azhCustomerPhone, setAzhCustomerPhone] = useState<string>('');
  const [azhContractRef, setAzhContractRef] = useState<string>('');
  const [azhHandoverDate, setAzhHandoverDate] = useState<string>('');
  const [azhCategory, setAzhCategory] = useState<string>('متابعة تجربة وتوجيه عملي');
  const [azhInsurer, setAzhInsurer] = useState<string>('');
  const [azhNotes, setAzhNotes] = useState<string>('');

  // ─── 5. Daily Email Report Recipient ────────────────────────────────────────
  const [dailyReportEmail, setDailyReportEmail] = useState<string>('HR@kas.sa');
  const [isSendingReport, setIsSendingReport] = useState<boolean>(false);

  const workerEvidences = useMemo(
    () =>
      activeWorker
        ? evidences.filter((e) => e.worker_id === activeWorker.id)
        : evidences,
    [evidences, activeWorker]
  );

  const ensureLedger = async (): Promise<EwaaBelongingsAndSlaRecord> => {
    if (!activeWorker) throw new Error('اختر ملف عاملة أولاً.');
    if (activeLedger) return activeLedger;
    return upsertWorkerBelongingsAndHealthLedger({
      workerId: activeWorker.id,
      workerName: activeWorker.fullNameAr,
      passportNumber: activeWorker.passportNumber,
      belongingsInput: belongingsDraft,
      healthPriorityFlag: healthFlag,
      healthPriorityNote: healthNote,
      actorName,
    });
  };

  return (
    <div className="space-y-5" dir="rtl">
      {notice && (
        <div
          className={`p-3.5 rounded-[16px] border text-xs font-bold flex items-center justify-between ${
            notice.ok
              ? 'bg-[#f3f3f3] border-[#141414] text-[#141414]'
              : 'bg-[#f3f3f3] border-[#e0e0e0] text-[#141414]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* =====================================================================
          MODULE 1: CONTEXTUAL WORKER REGISTRY (`/workers` — ewaa-rtl-ui-standard)
          ===================================================================== */}
      {activeTab === 'workers_contextual' && (
        <div className="space-y-4">
          {/* Primary 4 Scope Tabs */}
          <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] w-fit">
            {[
              { id: 'inside' as const, label: `داخل السكن (${scopeCounts.inside})` },
              { id: 'exited' as const, label: `خارج السكن (${scopeCounts.exited})` },
              { id: 'never_entered' as const, label: `لم يدخلن السكن (${scopeCounts.never_entered})` },
              { id: 'all' as const, label: `جميع الملفات (${scopeCounts.all})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setScopeTab(t.id);
                  setPathFilter('ALL');
                  setLocationFilter('ALL');
                }}
                className={`px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                  scopeTab === t.id
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'text-[#707070] hover:text-[#141414]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Contextual Sub-Filters controlled strictly by Scope Tab (`ewaa-rtl-ui-standard`) */}
          {(scopeTab === 'inside' || scopeTab === 'exited' || scopeTab === 'all') && (
            <div className="rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-[#141414] ml-2">فلترة المسارات التشغيلية:</span>
                {[
                  { id: 'ALL', label: 'كل المسارات' },
                  { id: 'داخل السكن', label: 'داخل السكن' },
                  { id: 'تحت التقييم', label: 'تحت التقييم' },
                  { id: 'متاحة لنقل الخدمات', label: 'متاحة لنقل الخدمات' },
                  { id: 'مرحلة الترحيل', label: 'مرحلة الترحيل / الخروج النهائي' },
                ].map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setPathFilter(chip.id)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                      pathFilter === chip.id
                        ? 'bg-[#141414] text-[#ffffff]'
                        : 'bg-[#ffffff] border border-[#e0e0e0] text-[#141414]'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {(scopeTab === 'exited' || scopeTab === 'all') && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs pt-2 border-t border-[#e0e0e0]">
                  <span className="font-bold text-[#141414] ml-2">فلترة الموقع الفعلي:</span>
                  {[
                    { id: 'ALL', label: 'كل المواقع الخارجية' },
                    { id: 'client_trial', label: 'تحت التجربة لدى عميل' },
                    { id: 'transferred', label: 'تم نقل الخدمات رسمياً' },
                    { id: 'departed', label: 'غادرت خروج نهائي' },
                  ].map((loc) => (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => setLocationFilter(loc.id)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                        locationFilter === loc.id
                          ? 'bg-[#141414] text-[#ffffff]'
                          : 'bg-[#ffffff] border border-[#e0e0e0] text-[#141414]'
                      }`}
                    >
                      {loc.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Canonical RTL Action Toolbar: Search -> Column Toggle -> Saved Views -> Export */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[#ffffff] border border-[#e0e0e0] rounded-[16px] p-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-[#707070] absolute right-3 top-2.5" />
              <input
                type="text"
                value={workerQuery}
                onChange={(e) => setWorkerQuery(e.target.value)}
                placeholder="ابحث باسم العاملة، رقم الجواز، الكود، أو الجنسية..."
                className="w-full h-9 rounded-full bg-[#f3f3f3] pr-8 pl-3 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAllColumns((v) => !v)}
                className="h-9 px-3.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Columns className="w-3.5 h-3.5" />
                <span>{showAllColumns ? 'الأعمدة الأساسية' : 'كل الأعمدة'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const label = `${scopeTab} • ${filteredRegistryWorkers.length} ملف`;
                  setSavedViewName(label);
                  setNotice({ ok: true, text: `تم حفظ العرض السريع: (${label}).` });
                }}
                className="h-9 px-3.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold text-[#141414] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>حفظ العرض ({savedViewName})</span>
              </button>

              <ExportDropdown
                sectionKey="shelter"
                data={filteredRegistryWorkers.map((w, idx) => {
                  const l = ledgerByWorkerId.get(w.id);
                  return {
                    seq: idx + 1,
                    worker_code: w.workerCode,
                    maid_name: w.fullNameAr,
                    nationality: w.nationality,
                    passport: w.passportNumber,
                    status: w.operationalStatus,
                    days_in_shelter: calculateHousingStayDays(
                      l?.housing_entered_at || w.initialShelterEntryDate
                    ),
                    shelter_location: w.originalOfficeId,
                    notes: w.requiredAction,
                  };
                })}
                customTitle={`سجل عاملات الإيواء (${scopeTab})`}
                buttonLabel="تصدير السجل بكل الصيغ"
                variant="compact"
              />
            </div>
          </div>

          {/* Registry Table */}
          <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414]">
                  <th className="p-3 font-bold">الكود</th>
                  <th className="p-3 font-bold">اسم العاملة</th>
                  <th className="p-3 font-bold">الجنسية</th>
                  <th className="p-3 font-bold">رقم الجواز</th>
                  <th className="p-3 font-bold">المكتب</th>
                  <th className="p-3 font-bold">الحالة الفعلية</th>
                  <th className="p-3 font-bold">عداد المكوث بالسكن</th>
                  <th className="p-3 font-bold">الإجراء المطلوب الآن</th>
                  <th className="p-3 font-bold">ملف العاملة</th>
                  {showAllColumns && (
                    <>
                      <th className="p-3 font-bold">عهدة الجواز</th>
                      <th className="p-3 font-bold">الأولوية الصحية</th>
                      <th className="p-3 font-bold">رقم الرحلة الحالية</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f0f0]">
                {filteredRegistryWorkers.length === 0 ? (
                  <tr>
                    <td colSpan={showAllColumns ? 12 : 9} className="p-8 text-center text-[#707070]">
                      لا توجد ملفات عاملات مطابقة لهذا النطاق حالياً.
                    </td>
                  </tr>
                ) : (
                  filteredRegistryWorkers.map((w) => {
                    const l = ledgerByWorkerId.get(w.id);
                    const stayDays = calculateHousingStayDays(
                      l?.housing_entered_at || w.initialShelterEntryDate
                    );
                    const overLimit = stayDays >= EWAA_STAY_ALERT_THRESHOLD_DAYS;
                    return (
                      <tr key={w.id} className="hover:bg-[#f3f3f3]/60">
                        <td className="p-3 font-mono font-bold">{w.workerCode}</td>
                        <td className="p-3 font-bold">{w.fullNameAr}</td>
                        <td className="p-3">{w.nationality}</td>
                        <td className="p-3 font-mono">{w.passportNumber}</td>
                        <td className="p-3 font-mono font-bold">{w.originalOfficeId}</td>
                        <td className="p-3">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-bold">
                            {w.operationalStatus}
                          </span>
                        </td>
                        <td className="p-3 font-mono font-bold">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] ${
                              overLimit
                                ? 'bg-[#141414] text-[#ffffff]'
                                : 'bg-[#f3f3f3] text-[#141414]'
                            }`}
                          >
                            {stayDays} يوم {overLimit ? '[تجاوز 20 يوماً]' : ''}
                          </span>
                        </td>
                        <td className="p-3 text-[#707070]">{w.requiredAction || '—'}</td>
                        <td className="p-3">
                          {onOpenWorkerProfile ? (
                            <button
                              type="button"
                              onClick={() => onOpenWorkerProfile(w.id)}
                              className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                            >
                              الملف / CV
                            </button>
                          ) : (
                            <span className="font-mono text-[11px] text-[#707070]">{w.workerCode}</span>
                          )}
                        </td>
                        {showAllColumns && (
                          <>
                            <td className="p-3">
                              {belongingCustody.find((c) => c.key === l?.passport_custody_holder)
                                ?.ar || 'لم يُتحقق بعد'}
                            </td>
                            <td className="p-3">
                              {l?.health_priority_flag ? 'أولوية صحية نشطة' : 'طبيعي'}
                            </td>
                            <td className="p-3 font-mono">#{l?.journey_number || 1}</td>
                          </>
                        )}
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
          MODULE 2: 3-TIER EVIDENCE + BELONGINGS CUSTODY + SUPERVISOR SLA PAUSE
          ===================================================================== */}
      {activeTab === 'evidence_and_sla' && (
        <div className="space-y-5">
          {/* Worker Picker */}
          <div className="rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs font-bold text-[#141414]">اختر ملف العاملة:</span>
              <select
                value={activeWorker?.id || ''}
                onChange={(e) => setSelectedWorkerId(e.target.value)}
                className="h-9 rounded-full bg-[#ffffff] border border-[#e0e0e0] px-3.5 text-xs font-bold text-[#141414]"
              >
                {workers.length === 0 && <option value="">لا توجد عاملات مسجلات</option>}
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullNameAr} — {w.passportNumber} ({w.originalOfficeId})
                  </option>
                ))}
              </select>
            </div>
            {activeLedger && (
              <div className="flex items-center gap-2 text-xs">
                <span className="px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] font-mono font-bold">
                  رحلة #{activeLedger.journey_number} • مكوث:{' '}
                  {calculateHousingStayDays(activeLedger.housing_entered_at)} يوم
                </span>
                <span className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] font-bold">
                  {activeLedger.sla_paused
                    ? `SLA متوقف إشرافياً (${activeLedger.sla_pause_reason})`
                    : 'عداد المرحلة نشط (لا يُصفر عند التعديل)'}
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            {/* 3-Tier Evidence Registration (`register_journey_evidence`) */}
            <div className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-[#141414]" />
                <h4 className="text-sm font-bold text-[#141414] m-0">
                  توثيق مستندات المرحلة ثلاثي المستويات (غير مرفق ← بانتظار المراجعة ← مؤكد)
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#707070] mb-1">
                    متطلب المرحلة
                  </label>
                  <select
                    value={evReqLabel}
                    onChange={(e) => setEvReqLabel(e.target.value)}
                    className="w-full h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-bold"
                  >
                    <option value="محضر استلام العاملة وتوقيع الإفادة">
                      محضر استلام العاملة وتوقيع الإفادة
                    </option>
                    <option value="سند تسوية واستلام الرواتب المتأخرة">
                      سند تسوية واستلام الرواتب المتأخرة
                    </option>
                    <option value="تقرير الفحص الطبي المعتمد">تقرير الفحص الطبي المعتمد</option>
                    <option value="تأشيرة الخروج النهائي وتذكرة الطيران">
                      تأشيرة الخروج النهائي وتذكرة الطيران
                    </option>
                    <option value="اتفاقية نقل الخدمات وسند السداد">
                      اتفاقية نقل الخدمات وسند السداد
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#707070] mb-1">
                    الرقم المرجعي الرسمي للمستند *
                  </label>
                  <input
                    type="text"
                    value={evOfficialRef}
                    onChange={(e) => setEvOfficialRef(e.target.value)}
                    placeholder="مثال: REF-2026-8841"
                    className="w-full h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3.5 py-2 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{evFileName || 'اختيار ملف المستند (PDF / صورة)'}</span>
                  <input
                    type="file"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setEvFileName(f.name);
                    }}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={evNotes}
                  onChange={(e) => setEvNotes(e.target.value)}
                  placeholder="ملاحظة إضافية..."
                  className="flex-1 h-9 rounded-full bg-[#f3f3f3] px-3.5 text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      if (!activeWorker) throw new Error('يرجى اختيار عاملة أولاً.');
                      await registerJourneyEvidence({
                        workerId: activeWorker.id,
                        workerName: activeWorker.fullNameAr,
                        passportNumber: activeWorker.passportNumber,
                        journeyNumber: activeLedger?.journey_number || 1,
                        stageKey: activeWorker.operationalStatus,
                        requirementKey: evReqLabel.slice(0, 24),
                        requirementLabelAr: evReqLabel,
                        officialReferenceNo: evOfficialRef,
                        fileName: evFileName,
                        uploadedBy: actorName,
                        notes: evNotes,
                      });
                      setEvOfficialRef('');
                      setEvFileName('');
                      setEvNotes('');
                      await reloadUnified();
                      setNotice({
                        ok: true,
                        text: 'تم رفع المستند بحالة (مرفوع — بانتظار المراجعة)؛ يتطلب تأكيد المشرف لاعتماده.',
                      });
                    } catch (err) {
                      setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) });
                    }
                  }}
                  className="px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
                >
                  تسجيل الإثبات
                </button>
              </div>

              {/* Evidence List */}
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {workerEvidences.length === 0 ? (
                  <div className="p-4 rounded-[12px] bg-[#f3f3f3] text-xs text-[#707070] text-center">
                    الحالة الحالية للمستندات: <strong>غير مرفق</strong> — لم يُسجل إثبات لهذه العاملة بعد.
                  </div>
                ) : (
                  workerEvidences.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-[#141414]">{ev.requirement_label_ar}</div>
                        <div className="text-[11px] text-[#707070] font-mono">
                          مرجع: {ev.official_reference_no} • ملف: {ev.file_name} • البوابة:{' '}
                          {ev.source_portal}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            ev.verification_status === 'verified'
                              ? 'bg-[#141414] text-[#ffffff]'
                              : 'bg-[#ffffff] border border-[#141414] text-[#141414]'
                          }`}
                        >
                          {ev.verification_status === 'verified'
                            ? 'مؤكد ✓'
                            : 'مرفوع — بانتظار المراجعة'}
                        </span>
                        {ev.verification_status !== 'verified' && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await verifyJourneyEvidence({
                                  evidence: ev,
                                  verifiedBy: actorName,
                                });
                                await reloadUnified();
                                setNotice({ ok: true, text: 'تم التحقق وتأكيد المستند رسمياً.' });
                              } catch (err) {
                                setNotice({
                                  ok: false,
                                  text: err instanceof Error ? err.message : String(err),
                                });
                              }
                            }}
                            className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                          >
                            اعتماد وتأكيد
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Belongings Custody + Non-Blocking Health Priority + Supervisor SLA Pause */}
            <div className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#141414]" />
                <h4 className="text-sm font-bold text-[#141414] m-0">
                  جرد عهد الجواز والمقتنيات والمبالغ + الأولوية الصحية والـ SLA الإشرافي
                </h4>
              </div>

              <div className="space-y-2">
                {belongingsDraft.map((item, idx) => {
                  const meta = belongingKinds.find((k) => k.key === item.item_key);
                  return (
                    <div
                      key={item.item_key}
                      className="grid grid-cols-12 gap-2 items-center text-xs bg-[#f3f3f3] p-2 rounded-[12px]"
                    >
                      <span className="col-span-3 font-bold">{meta?.ar || item.item_key}</span>
                      <select
                        value={item.custody}
                        onChange={(e) => {
                          const next = [...belongingsDraft];
                          next[idx] = {
                            ...next[idx],
                            custody: e.target.value,
                            amount:
                              item.item_key === 'cash' && e.target.value === 'with_worker'
                                ? next[idx].amount || 100
                                : null,
                          };
                          setBelongingsDraft(next);
                        }}
                        className="col-span-5 h-8 rounded-[10px] bg-[#ffffff] px-2 text-[11px] font-semibold"
                      >
                        {belongingCustody.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.ar}
                          </option>
                        ))}
                      </select>
                      {item.item_key === 'cash' && item.custody === 'with_worker' ? (
                        <input
                          type="number"
                          min={1}
                          value={item.amount ?? ''}
                          onChange={(e) => {
                            const next = [...belongingsDraft];
                            next[idx] = { ...next[idx], amount: Number(e.target.value) };
                            setBelongingsDraft(next);
                          }}
                          placeholder="المبلغ بالريال"
                          className="col-span-4 h-8 rounded-[10px] bg-[#ffffff] px-2 text-[11px] font-mono"
                        />
                      ) : (
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) => {
                            const next = [...belongingsDraft];
                            next[idx] = { ...next[idx], description: e.target.value };
                            setBelongingsDraft(next);
                          }}
                          placeholder="وصف / رقم..."
                          className="col-span-4 h-8 rounded-[10px] bg-[#ffffff] px-2 text-[11px]"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 p-3 rounded-[12px] bg-[#f3f3f3]">
                <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={healthFlag}
                    onChange={(e) => setHealthFlag(e.target.checked)}
                    className="accent-[#141414]"
                  />
                  <HeartPulse className="w-3.5 h-3.5" />
                  <span>أولوية صحية غير معطلة للمسار (تسمح بالمتابعة أو خروج المطار)</span>
                </label>
                {healthFlag && (
                  <input
                    type="text"
                    value={healthNote}
                    onChange={(e) => setHealthNote(e.target.value)}
                    placeholder="تفاصيل المتابعة الصحية..."
                    className="flex-1 h-8 rounded-full bg-[#ffffff] px-3 text-xs"
                  />
                )}
              </div>

              <button
                type="button"
                onClick={async () => {
                  try {
                    if (!activeWorker) throw new Error('اختر ملف عاملة أولاً.');
                    await upsertWorkerBelongingsAndHealthLedger({
                      existing: activeLedger,
                      workerId: activeWorker.id,
                      workerName: activeWorker.fullNameAr,
                      passportNumber: activeWorker.passportNumber,
                      belongingsInput: belongingsDraft,
                      healthPriorityFlag: healthFlag,
                      healthPriorityNote: healthNote,
                      actorName,
                    });
                    await reloadUnified();
                    setNotice({
                      ok: true,
                      text: 'تم حفظ جرد العهد والأولوية الصحية دون تصفير عداد المرحلة أو المكوث.',
                    });
                  } catch (err) {
                    setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) });
                  }
                }}
                className="w-full py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                حفظ وتحديث سجل العهد والأولوية الصحية
              </button>

              {/* Supervisor SLA Pause / Resume */}
              <div className="pt-3 border-t border-[#e0e0e0] flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={slaPauseReason}
                  onChange={(e) => setSlaPauseReason(e.target.value)}
                  placeholder="سبب الاستثناء الإشرافي لإيقاف SLA المرحلة..."
                  className="flex-1 h-9 rounded-full bg-[#f3f3f3] px-3.5 text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const l = await ensureLedger();
                      const nextPause = !l.sla_paused;
                      await toggleSupervisorSlaPause({
                        ledger: l,
                        pause: nextPause,
                        reason: slaPauseReason,
                        supervisorName: actorName,
                      });
                      setSlaPauseReason('');
                      await reloadUnified();
                      setNotice({
                        ok: true,
                        text: nextPause
                          ? 'تم إيقاف SLA المرحلة مؤقتاً باستثناء إشرافي (عداد مكوث السكن الـ 20 يوماً مستمر).'
                          : 'تم استئناف عداد المرحلة بنجاح.',
                      });
                    } catch (err) {
                      setNotice({
                        ok: false,
                        text: err instanceof Error ? err.message : String(err),
                      });
                    }
                  }}
                  className="px-4 py-2 rounded-full bg-[#f3f3f3] border border-[#141414] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {activeLedger?.sla_paused ? (
                    <>
                      <PlayCircle className="w-3.5 h-3.5" />
                      <span>استئناف SLA المرحلة</span>
                    </>
                  ) : (
                    <>
                      <PauseCircle className="w-3.5 h-3.5" />
                      <span>إيقاف إشرافي مؤقت</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 3: AIRPORT DEPARTURE GATE & OFFICIAL RETURN NEW JOURNEY
          ===================================================================== */}
      {activeTab === 'airport_and_return' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* Closed Housing + Departure Proof Gate */}
          <div className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <PlaneTakeoff className="w-4 h-4 text-[#141414]" />
              <h4 className="text-sm font-bold text-[#141414] m-0">
                بوابة إغلاق السكن وتأكيد المغادرة الفعلية بالمطار
              </h4>
            </div>
            <p className="text-xs text-[#707070] m-0">
              تمنع القواعد تأكيد المغادرة النهائية ما لم يتم تسليم كافة الأمانات المودعة بالمكتب وإغلاق ملف السكن أولاً.
            </p>

            <div>
              <label className="block text-xs font-bold mb-1">اختر العاملة</label>
              <select
                value={activeWorker?.id || ''}
                onChange={(e) => setSelectedWorkerId(e.target.value)}
                className="w-full h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-bold"
              >
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullNameAr} — {w.passportNumber}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-bold">تأكيد تسليم الأمانات المودعة بالمكتب للعاملة:</div>
              <div className="flex flex-wrap gap-2">
                {belongingKinds.map((k) => {
                  const checked = handedOverKeys.includes(k.key);
                  return (
                    <label
                      key={k.key}
                      className="px-3 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setHandedOverKeys((prev) =>
                            checked ? prev.filter((x) => x !== k.key) : [...prev, k.key]
                          )
                        }
                        className="accent-[#141414]"
                      />
                      <span>{k.ar}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-2 p-3 rounded-[12px] bg-[#f3f3f3] text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={closeHousingChecked}
                onChange={(e) => setCloseHousingChecked(e.target.checked)}
                className="accent-[#141414]"
              />
              <span>إخلاء وإغلاق ملف الإقامة الداخلية بالسكن رسمياً</span>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={flightNo}
                onChange={(e) => setFlightNo(e.target.value)}
                placeholder="رقم رحلة الطيران (مثال: SV872)"
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-mono"
              />
              <input
                type="date"
                value={departureDate}
                onChange={(e) => setDepartureDate(e.target.value)}
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-mono"
              />
            </div>

            <button
              type="button"
              onClick={async () => {
                try {
                  const l = await ensureLedger();
                  await confirmClosedHousingAndDeparture({
                    ledger: l,
                    handedOverKeys,
                    closeHousingVerified: closeHousingChecked,
                    confirmActualDeparture: true,
                    flightNo,
                    departureDate,
                    actorName,
                  });
                  await reloadUnified();
                  setNotice({
                    ok: true,
                    text: 'تم إغلاق ملف السكن وتوثيق المغادرة الفعلية عبر المطار بنجاح.',
                  });
                } catch (err) {
                  setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) });
                }
              }}
              className="w-full py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              تأكيد إغلاق السكن والمغادرة الفعلية من المطار
            </button>
          </div>

          {/* Official Return Report -> Starts New Journey */}
          <div className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[#141414]" />
              <h4 className="text-sm font-bold text-[#141414] m-0">
                محضر العودة الرسمي (من المطار أو تجربة نقل الخدمات ← بدء رحلة جديدة)
              </h4>
            </div>
            <p className="text-xs text-[#707070] m-0">
              عند رجوع العاملة من المطار أو من فترة التجربة لدى عميل، يلزم تسجيل رقم محضر العودة الرسمي ليفتح النظام رحلة إيواء جديدة (#2، #3...) مع حفظ أرشيف الرحلات السابقة.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={returnSource}
                onChange={(e) => setReturnSource(e.target.value as 'airport' | 'transfer_trial')}
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-bold"
              >
                <option value="transfer_trial">عودة من فترة تجربة نقل خدمات</option>
                <option value="airport">عودة من المطار قبل الإقلاع</option>
              </select>
              <input
                type="text"
                value={returnReportNo}
                onChange={(e) => setReturnReportNo(e.target.value)}
                placeholder="رقم محضر العودة الرسمي * (مثال: RET-2026-19)"
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-mono"
              />
            </div>

            <input
              type="text"
              value={returnReasonAr}
              onChange={(e) => setReturnReasonAr(e.target.value)}
              placeholder="سبب العودة وإعادة التقييم..."
              className="w-full h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs"
            />

            <button
              type="button"
              onClick={async () => {
                try {
                  const l = await ensureLedger();
                  const next = await recordOfficialReturnAndStartNewJourney({
                    ledger: l,
                    returnSource,
                    officialReturnReportNo: returnReportNo,
                    returnReasonAr,
                    actorName,
                  });
                  setReturnReportNo('');
                  setReturnReasonAr('');
                  await reloadUnified();
                  setNotice({
                    ok: true,
                    text: `تم توثيق محضر العودة وبدء الرحلة الجديدة رقم (#${next.journey_number}) مع حفظ الرحلات السابقة.`,
                  });
                } catch (err) {
                  setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) });
                }
              }}
              className="w-full py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              اعتماد محضر العودة وفتح رحلة إيواء جديدة
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 4: AZHELHA POST-RECRUITMENT SERVICES (90-DAY & 24-MONTH)
          ===================================================================== */}
      {activeTab === 'azhelha' && (
        <div className="space-y-4">
          <div className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <HeartHandshake className="w-4 h-4 text-[#141414]" />
              <h4 className="text-sm font-bold text-[#141414] m-0">
                خدمات ما بعد الاستقدام «أزهلها» (تبدأ حصراً من تاريخ التسليم الفعلي المؤكد للعميل)
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={activeWorker?.id || ''}
                onChange={(e) => setSelectedWorkerId(e.target.value)}
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-bold"
              >
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullNameAr} ({w.passportNumber})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={azhCustomerName}
                onChange={(e) => setAzhCustomerName(e.target.value)}
                placeholder="اسم العميل المستلم *"
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs"
              />
              <input
                type="text"
                value={azhCustomerPhone}
                onChange={(e) => setAzhCustomerPhone(e.target.value)}
                placeholder="جوال العميل"
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-mono"
              />
              <input
                type="text"
                value={azhContractRef}
                onChange={(e) => setAzhContractRef(e.target.value)}
                placeholder="رقم عقد مساند / المرجع"
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-mono"
              />
              <div>
                <input
                  type="date"
                  value={azhHandoverDate}
                  onChange={(e) => setAzhHandoverDate(e.target.value)}
                  title="تاريخ التسليم الفعلي المؤكد للعميل"
                  className="w-full h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-mono"
                />
              </div>
              <select
                value={azhCategory}
                onChange={(e) => setAzhCategory(e.target.value)}
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs font-bold"
              >
                <option value="متابعة تجربة وتوجيه عملي">متابعة تجربة وتوجيه عملي</option>
                <option value="إرشاد رواتب وإقامة وتأمين طبي">إرشاد رواتب وإقامة وتأمين طبي</option>
                <option value="معالجة رفض عمل / وساطة">معالجة رفض عمل / وساطة</option>
                <option value="دعم بلاغ تغيب أو مطالبة تأمينية">دعم بلاغ تغيب أو مطالبة تأمينية</option>
              </select>
              <input
                type="text"
                value={azhInsurer}
                onChange={(e) => setAzhInsurer(e.target.value)}
                placeholder="شركة التأمين (اختياري عند وجود مطالبة)"
                className="h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs"
              />
              <input
                type="text"
                value={azhNotes}
                onChange={(e) => setAzhNotes(e.target.value)}
                placeholder="ملاحظات أخصائي أزهلها..."
                className="sm:col-span-2 h-9 rounded-[12px] bg-[#f3f3f3] px-3 text-xs"
              />
            </div>

            <button
              type="button"
              onClick={async () => {
                try {
                  if (!activeWorker) throw new Error('اختر ملف العاملة أولاً.');
                  if (!azhCustomerName.trim()) throw new Error('اسم العميل مطلوب.');
                  await createAzhelhaPostHandoverCase({
                    officeCode: activeWorker.originalOfficeId,
                    workerId: activeWorker.id,
                    workerName: activeWorker.fullNameAr,
                    passportNumber: activeWorker.passportNumber,
                    customerName: azhCustomerName.trim(),
                    customerPhone: azhCustomerPhone.trim(),
                    contractRefNo: azhContractRef.trim(),
                    confirmedHandoverDate: azhHandoverDate,
                    serviceCategory: azhCategory,
                    insurerName: azhInsurer,
                    specialistName: actorName,
                    notes: azhNotes,
                  });
                  setAzhCustomerName('');
                  setAzhNotes('');
                  await reloadUnified();
                  setNotice({
                    ok: true,
                    text: 'تم فتح ملف متابعة «أزهلها» واحتساب ضمان الـ 90 يوماً وعلاقة الـ 24 شهراً.',
                  });
                } catch (err) {
                  setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) });
                }
              }}
              className="px-5 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              اعتماد التسليم الفعلي وفتح ملف «أزهلها»
            </button>
          </div>

          <div className="overflow-x-auto rounded-[16px] border border-[#e0e0e0]">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                  <th className="p-3 font-bold">رقم الحالة</th>
                  <th className="p-3 font-bold">العاملة</th>
                  <th className="p-3 font-bold">العميل</th>
                  <th className="p-3 font-bold">التسليم المؤكد</th>
                  <th className="p-3 font-bold">نهاية ضمان 90 يوم</th>
                  <th className="p-3 font-bold">نهاية متابعة 24 شهر</th>
                  <th className="p-3 font-bold">نوع الخدمة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f0f0]">
                {azhelhaCases.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-[#707070]">
                      لا توجد حالات «أزهلها» مفتوحة حالياً.
                    </td>
                  </tr>
                ) : (
                  azhelhaCases.map((c) => (
                    <tr key={c.id}>
                      <td className="p-3 font-mono font-bold">{c.case_code}</td>
                      <td className="p-3 font-bold">{c.worker_name}</td>
                      <td className="p-3">{c.customer_name}</td>
                      <td className="p-3 font-mono">{c.confirmed_handover_date}</td>
                      <td className="p-3 font-mono font-bold">{c.guarantee_90_ends_at}</td>
                      <td className="p-3 font-mono">{c.relationship_24m_ends_at}</td>
                      <td className="p-3">{c.service_category}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 5: DEDUPLICATED IMPORT + DAILY EMAIL REPORT + IMMUTABLE AUDIT
          ===================================================================== */}
      {activeTab === 'imports_reports_audit' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Auto-Passport Deduplicated Import */}
            <div className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-[#141414]" />
                <h4 className="text-sm font-bold text-[#141414] m-0">
                  استيراد كشوف العاملات بالدفعة (مع منع تكرار الجواز التلقائي)
                </h4>
              </div>
              <p className="text-xs text-[#707070] m-0">
                ارفع ملف Excel أو CSV؛ يطابق النظام أرقام الجوازات تلقائياً ويمنع ازدواجية السجلات عبر البوابتين.
              </p>
              <label className="px-4 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>اختيار شيت Excel / CSV للاستيراد الفوري</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const res = await importEwaaWorkersFromFileDeduplicated(
                        f,
                        officeFilter !== 'ALL' ? officeFilter : 'SAF',
                        actorName
                      );
                      await reloadUnified();
                      onDataMutated?.();
                      setNotice({
                        ok: true,
                        text: `تم استيراد (${res.imported}) عاملة بنجاح واستبعاد (${res.skippedDuplicates}) جواز مكرر تلقائياً.`,
                      });
                    } catch (err) {
                      setNotice({
                        ok: false,
                        text: err instanceof Error ? err.message : String(err),
                      });
                    }
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>

            {/* Live Daily Housing Stages Email Report */}
            <div className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#141414]" />
                <h4 className="text-sm font-bold text-[#141414] m-0">
                  إرسال التقرير البريدي اليومي للمراحل الفعلية بالسكن
                </h4>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="email"
                  dir="ltr"
                  value={dailyReportEmail}
                  onChange={(e) => setDailyReportEmail(e.target.value)}
                  placeholder="recipient@kas.sa"
                  className="flex-1 h-9 rounded-full bg-[#f3f3f3] px-3.5 text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={isSendingReport}
                  onClick={async () => {
                    setIsSendingReport(true);
                    try {
                      const res = await dispatchDailyEwaaStagesEmailReport({
                        recipientEmail: dailyReportEmail,
                        senderEmail: actorEmail,
                        senderName: actorName,
                      });
                      setNotice({
                        ok: res.ok,
                        text: res.ok
                          ? `أُرسل التقرير اليومي لمراحل السكن فعلياً عبر Resend (${res.messageId}).`
                          : res.errorAr || 'تعذر إرسال التقرير البريدي.',
                      });
                    } finally {
                      setIsSendingReport(false);
                    }
                  }}
                  className="px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSendingReport ? 'جارٍ الإرسال...' : 'إرسال التقرير الآن'}
                </button>
              </div>
            </div>
          </div>

          {/* Immutable Audit Trail (`ewaa_audit_logs`) showing Cross-Portal Source */}
          <div className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#141414]" />
                <h4 className="text-sm font-bold text-[#141414] m-0">
                  سجل التدقيق الموحد عبر البوابتين (يوضح البوابة المُنفِّذة: kas-erp.com أو ewaa.kas-erp.com)
                </h4>
              </div>
              <span className="text-xs text-[#707070]">{auditLogs.length} حركة موثقة</span>
            </div>

            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0]">
                    <th className="p-2.5 font-bold">التاريخ</th>
                    <th className="p-2.5 font-bold">البوابة المُصدِرة</th>
                    <th className="p-2.5 font-bold">العاملة</th>
                    <th className="p-2.5 font-bold">الإجراء</th>
                    <th className="p-2.5 font-bold">المنفذ</th>
                    <th className="p-2.5 font-bold">التفاصيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0]">
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[#707070]">
                        سيتم تسجيل كافة حركات السكن والإثباتات والانتقالات هنا تلقائياً.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.slice(0, 30).map((log) => (
                      <tr key={log.id}>
                        <td className="p-2.5 font-mono text-[11px] text-[#707070]">
                          {new Date(log.created_at).toLocaleString('ar-SA')}
                        </td>
                        <td className="p-2.5 font-mono font-bold">{log.source_portal}</td>
                        <td className="p-2.5 font-bold">{log.worker_name || '—'}</td>
                        <td className="p-2.5 font-mono text-[11px]">{log.action_type}</td>
                        <td className="p-2.5">{log.actor_name}</td>
                        <td className="p-2.5">{log.summary_ar}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EwaaExtendedModulesHub;

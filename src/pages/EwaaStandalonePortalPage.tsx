import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  LogOut,
  Radio,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { EwaaOperationsCenterPanel } from '../components/shelter/EwaaOperationsCenterPanel';
import { shelterTransferStore } from '../services/shelterTransferStore';
import {
  EWAA_STAY_ALERT_THRESHOLD_DAYS,
  calculateHousingStayDays,
  classifyWorkerHousingScope,
  loadAllEwaaUnifiedRecords,
  subscribeToEwaaBiDirectionalRealtime,
} from '../services/ewaaUnifiedSyncService';
import { authService } from '../services/authService';
import type { GroupOfficeId } from '../types/shelterTransferSuite';

export interface EwaaStandalonePortalPageProps {
  onLogout?: () => void;
}

export const EwaaStandalonePortalPage: React.FC<EwaaStandalonePortalPageProps> = ({
  onLogout,
}) => {
  const currentUser = authService.getCurrentUser();
  const [selectedOffice, setSelectedOffice] = useState<GroupOfficeId | 'ALL'>('ALL');
  const [syncPulse, setSyncPulse] = useState<number>(0);
  const [lastSyncMeta, setLastSyncMeta] = useState<{
    sourceTable: string;
    timestamp: string;
  } | null>(null);
  const [isSyncingNow, setIsSyncingNow] = useState<boolean>(false);
  const [azhelhaCount, setAzhelhaCount] = useState<number>(0);
  const [pendingEvidencesCount, setPendingEvidencesCount] = useState<number>(0);
  const [overStayCount, setOverStayCount] = useState<number>(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshMetrics = useCallback(async () => {
    try {
      const unified = await loadAllEwaaUnifiedRecords();
      setAzhelhaCount(unified.azhelhaCases.length);
      setPendingEvidencesCount(
        unified.evidences.filter((e) => e.verification_status === 'uploaded_pending_review').length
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
    return {
      total: all.length,
      inside,
      exited,
    };
  }, [selectedOffice, syncPulse]);

  const activeHost =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'ewaa.kas-erp.com';

  return (
    <div className="min-h-screen min-h-[100dvh] bg-[#f3f3f3] text-[#141414]" dir="rtl">
      {/* Dedicated Standalone Ewaa Top Navigation Bar */}
      <header className="bg-[#141414] text-[#ffffff] border-b border-[#262626] sticky top-0 z-40">
        <div className="max-w-[1480px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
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
                  <span>مزامنة لحظية ثنائية مع kas-erp.com</span>
                </span>
              </div>
              <h1 className="text-base sm:text-lg font-bold text-[#ffffff] m-0 mt-0.5">
                منظومة عمليات الإيواء والتسكين ونقل الخدمات المستقلة — مجموعة خالد السليم
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Office Scope Switcher */}
            <div className="inline-flex items-center gap-1 bg-[#262626] p-1 rounded-full border border-[#3a3a3a]">
              {(
                [
                  { id: 'ALL', label: 'كل المكاتب' },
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
                  className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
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
              className="px-3.5 py-1.5 rounded-full bg-[#262626] hover:bg-[#3a3a3a] border border-[#707070] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingNow ? 'animate-spin' : ''}`} />
              <span>مزامنة فورية</span>
            </button>

            <a
              href="https://kas-erp.com/workspace/shelter-suite"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 rounded-full bg-[#ffffff] text-[#141414] text-xs font-bold inline-flex items-center gap-1.5 no-underline hover:bg-[#f3f3f3]"
            >
              <span>النظام الرئيسي (kas-erp.com)</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="px-3 py-1.5 rounded-full bg-[#262626] hover:bg-[#3a3a3a] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>خروج</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-[1480px] mx-auto px-4 sm:px-6 py-6 space-y-5">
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
        {/* Bi-Directional Realtime Sync Banner */}
        <div className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <CheckCircle2 className="w-4 h-4 text-[#141414]" />
            <strong>الارتباط الموحد الفوري مفعّل:</strong>
            <span className="text-[#707070]">
              أي إضافة أو تعديل أو توثيق مستند تجريه هنا في <span className="font-mono font-bold text-[#141414]">{activeHost}</span> ينعكس تلقائياً وفوراً داخل قسم الإيواء في <span className="font-mono font-bold text-[#141414]">kas-erp.com</span> والعكس.
            </span>
          </div>
          <div className="text-[11px] font-mono text-[#707070]">
            {currentUser?.full_name || currentUser?.email || 'موظف الإيواء'}
            {lastSyncMeta
              ? ` • آخر بث لحظي (${lastSyncMeta.sourceTable}) الساعة ${new Date(
                  lastSyncMeta.timestamp
                ).toLocaleTimeString('ar-SA')}`
              : ''}
          </div>
        </div>

        {/* Canonical RTL Metric Cards (`ewaa-rtl-ui-standard`: label on top, tabular value below) */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
          {[
            { label: 'إجمالي ملفات السجل الموحد', value: kpis.total },
            { label: 'داخل السكن حالياً', value: kpis.inside },
            { label: 'خارج السكن / تحت التجربة', value: kpis.exited },
            { label: 'تجاوزن 20 يوماً بالسكن', value: overStayCount },
            {
              label: 'إثباتات بانتظار المراجعة • أزهلها',
              value: `${pendingEvidencesCount} / ${azhelhaCount}`,
            },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-[20px] bg-[#ffffff] border border-[#e0e0e0] p-4 flex flex-col justify-between"
              style={{ borderInlineStartWidth: '3px', borderInlineStartColor: '#141414' }}
            >
              <div className="text-xs font-bold text-[#707070]">{card.label}</div>
              <div
                className="text-2xl font-extrabold text-[#141414] mt-2"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {card.value}
              </div>
            </div>
          ))}
        </div>

        {/* Full Unified Ewaa Operations Workspace */}
        <EwaaOperationsCenterPanel
          officeFilter={selectedOffice}
          onRefresh={handleOperationsRefresh}
        />
      </main>
    </div>
  );
};

export default EwaaStandalonePortalPage;

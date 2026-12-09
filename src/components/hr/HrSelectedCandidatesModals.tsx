import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Edit3,
  GitBranch,
  Layers,
  RotateCcw,
  Sliders,
  X,
  CheckCircle2,
  ArrowRightLeft,
} from 'lucide-react';
import {
  type CoordinateSelectedTimeOptions,
  type HrInterviewCandidateRow,
  type HrInterviewScheduleConfig,
  type HrInterviewStage,
  type InterviewQualificationStatus,
  type SelectedTimeScheduleMode,
  type SeparatedListOptions,
  type StoredHrInterviewBatch,
  formatDateWithArabicDay,
  formatMinutesToTime24,
  formatTime24ToArabic12,
  parseTime24ToMinutes,
  previewSelectedCandidatesSchedule,
} from '../../services/hrInterviewSchedulerEngine';

// ============================================================================
// 1. Split / Separate Selected Candidates Modal (`فصل ونقل المحددين`)
// ============================================================================

export type SplitDestinationMode = 'new_batch' | 'new_stage' | 'existing_target';

export interface SplitSelectedCandidatesSubmitPayload {
  destinationMode: SplitDestinationMode;
  targetSelectionKey: string; // 'stage:<id>' or 'batch:<id>' when existing_target
  deduplicateOnTargetMerge: boolean;
  switchImmediately: boolean;
  separatedOptions: SeparatedListOptions;
}

export interface HrSplitSelectedCandidatesModalProps {
  isOpen: boolean;
  selectedCandidates: HrInterviewCandidateRow[];
  activeStage: HrInterviewStage;
  allStages: HrInterviewStage[];
  savedBatches: StoredHrInterviewBatch[];
  activeBatchId: string;
  companyName: string;
  initialScheduleOverride?: CoordinateSelectedTimeOptions | null;
  onClose: () => void;
  onConfirmSplit: (payload: SplitSelectedCandidatesSubmitPayload) => Promise<void> | void;
}

const SPLIT_DURATION_PRESETS = [
  { label: '30 د', minutes: 30 },
  { label: '60 د (ساعة)', minutes: 60 },
  { label: '90 د (ساعة ونصف)', minutes: 90 },
  { label: '120 د (ساعتان)', minutes: 120 },
  { label: '180 د (3 ساعات)', minutes: 180 },
];

export const HrSplitSelectedCandidatesModal: React.FC<HrSplitSelectedCandidatesModalProps> = ({
  isOpen,
  selectedCandidates,
  activeStage,
  allStages,
  savedBatches,
  activeBatchId,
  companyName,
  initialScheduleOverride = null,
  onClose,
  onConfirmSplit,
}) => {
  const count = selectedCandidates.length;
  const defaultTotalMins = Math.max(30, count * 20);

  const [destinationMode, setDestinationMode] = useState<SplitDestinationMode>('new_batch');
  const [sourceHandling, setSourceHandling] = useState<'move' | 'copy'>('move');
  const [listTitle, setListTitle] = useState<string>('');
  const [interviewDate, setInterviewDate] = useState<string>(activeStage.config.interviewDate);
  const [sessionStartTime, setSessionStartTime] = useState<string>(
    activeStage.config.sessionStartTime || '09:00'
  );
  const [totalDurationMinutes, setTotalDurationMinutes] = useState<number>(defaultTotalMins);
  const [bufferMinutesBetween, setBufferMinutesBetween] = useState<number>(
    activeStage.config.bufferMinutesBetween
  );
  const [arrivalLeadMinutes, setArrivalLeadMinutes] = useState<number>(
    activeStage.config.arrivalLeadMinutes
  );
  const [defaultLocation, setDefaultLocation] = useState<string>(
    activeStage.config.defaultLocation
  );
  const [defaultInterviewer, setDefaultInterviewer] = useState<string>(
    activeStage.config.defaultInterviewer
  );
  const [preserveStatusAndEvaluations, setPreserveStatusAndEvaluations] = useState<boolean>(true);
  const [renumberSequentially, setRenumberSequentially] = useState<boolean>(true);
  const [applyVenueToRows, setApplyVenueToRows] = useState<boolean>(false);
  const [switchImmediately, setSwitchImmediately] = useState<boolean>(true);
  const [targetSelectionKey, setTargetSelectionKey] = useState<string>('');
  const [deduplicateOnTargetMerge, setDeduplicateOnTargetMerge] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const otherStages = useMemo(
    () => allStages.filter((s) => s.id !== activeStage.id),
    [allStages, activeStage.id]
  );
  const otherBatches = useMemo(
    () => savedBatches.filter((b) => b.id !== activeBatchId),
    [savedBatches, activeBatchId]
  );

  useEffect(() => {
    if (!isOpen) return;
    const n = selectedCandidates.length;
    setListTitle(`قائمة منفصلة — ${activeStage.stageNameAr} (${n} مرشح)`);
    setInterviewDate(initialScheduleOverride?.interviewDate || activeStage.config.interviewDate);
    setSessionStartTime(
      initialScheduleOverride?.sessionStartTime || activeStage.config.sessionStartTime || '09:00'
    );
    const computedOverrideMins =
      initialScheduleOverride?.mode === 'total_duration' && initialScheduleOverride.totalDurationMinutes
        ? initialScheduleOverride.totalDurationMinutes
        : initialScheduleOverride?.mode === 'per_candidate_duration' &&
            initialScheduleOverride.perCandidateMinutes
          ? Math.max(1, n) * initialScheduleOverride.perCandidateMinutes +
            Math.max(0, n - 1) * (initialScheduleOverride.bufferMinutesBetween ?? 0)
          : Math.max(30, n * 20);
    setTotalDurationMinutes(computedOverrideMins);
    setBufferMinutesBetween(
      initialScheduleOverride?.bufferMinutesBetween !== undefined
        ? initialScheduleOverride.bufferMinutesBetween
        : activeStage.config.bufferMinutesBetween
    );
    setArrivalLeadMinutes(
      initialScheduleOverride?.arrivalLeadMinutes !== undefined
        ? initialScheduleOverride.arrivalLeadMinutes
        : activeStage.config.arrivalLeadMinutes
    );
    setDefaultLocation(
      initialScheduleOverride?.applyLocation && initialScheduleOverride.location
        ? initialScheduleOverride.location
        : activeStage.config.defaultLocation
    );
    setDefaultInterviewer(
      initialScheduleOverride?.applyInterviewer && initialScheduleOverride.interviewer
        ? initialScheduleOverride.interviewer
        : activeStage.config.defaultInterviewer
    );
    setPreserveStatusAndEvaluations(true);
    setRenumberSequentially(true);
    setApplyVenueToRows(
      Boolean(initialScheduleOverride?.applyLocation || initialScheduleOverride?.applyInterviewer)
    );
    setSwitchImmediately(true);
    setSourceHandling('move');
    if (otherStages.length > 0) {
      setTargetSelectionKey(`stage:${otherStages[0].id}`);
    } else if (otherBatches.length > 0) {
      setTargetSelectionKey(`batch:${otherBatches[0].id}`);
    } else {
      setTargetSelectionKey('');
    }
  }, [isOpen, activeStage, selectedCandidates.length, otherStages, otherBatches, initialScheduleOverride]);

  const scheduleEstimate = useMemo(() => {
    const n = Math.max(1, count);
    const totalBreaks = n > 1 ? (n - 1) * Math.max(0, bufferMinutesBetween) : 0;
    const net = Math.max(n, totalDurationMinutes - totalBreaks);
    const avg = Number((net / n).toFixed(1));
    const startMins = parseTime24ToMinutes(sessionStartTime);
    const end24 = formatMinutesToTime24(startMins + net + totalBreaks);
    return {
      avg,
      startAr: formatTime24ToArabic12(sessionStartTime),
      endAr: formatTime24ToArabic12(end24),
    };
  }, [count, totalDurationMinutes, bufferMinutesBetween, sessionStartTime]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (count === 0) return;
    if (destinationMode === 'existing_target' && !targetSelectionKey) return;

    setIsSubmitting(true);
    try {
      await onConfirmSplit({
        destinationMode,
        targetSelectionKey,
        deduplicateOnTargetMerge,
        switchImmediately,
        separatedOptions: {
          listTitle: listTitle.trim() || `قائمة منفصلة (${count} مرشح)`,
          stageNameAr:
            destinationMode === 'new_stage'
              ? listTitle.trim() || `قسم مفصول (${count} مرشح)`
              : undefined,
          interviewDate,
          sessionStartTime,
          totalDurationMinutes,
          bufferMinutesBetween,
          arrivalLeadMinutes,
          defaultLocation,
          defaultInterviewer,
          senderCompanyNameAr: activeStage.config.senderCompanyNameAr || companyName,
          senderCompanyNameEn: activeStage.config.senderCompanyNameEn,
          messageLanguageMode: activeStage.config.messageLanguageMode || 'bilingual',
          sourceHandling,
          preserveStatusAndEvaluations,
          renumberSequentially,
          applyVenueToRows,
        },
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasExistingTargets = otherStages.length > 0 || otherBatches.length > 0;

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2400] flex items-center justify-center p-4 overflow-y-auto"
      data-erp-modal-overlay="true"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden my-auto">
        <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 shrink-0" />
            <div>
              <h3 className="text-sm font-bold m-0">
                فصل المرشحين المحددين في قائمة منفصلة ({count} مرشح)
              </h3>
              <p className="text-[11px] text-[#adadad] m-0 mt-0.5">
                افصل المحددين في قائمة محفوظة مستقلة، أو قسم/مرحلة مستقلة هنا، أو انقلهم لقائمة أخرى مع تنسيق وقتهم.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة فصل المحددين"
            className="w-8 h-8 rounded-full bg-[#262626] hover:bg-[#3a3a3a] flex items-center justify-center text-[#ffffff] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
          {/* Selected Candidates Preview Strip */}
          <div className="p-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#141414]">
                المرشحون المحددون للفصل ({count}):
              </span>
              <span className="text-[11px] text-[#707070]">
                من: {activeStage.stageNameAr}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
              {selectedCandidates.map((c) => (
                <span
                  key={c.id}
                  className="px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] font-semibold text-[#141414]"
                >
                  {c.orderIndex}. {c.candidateName}
                </span>
              ))}
            </div>
          </div>

          {/* 1. Destination Type */}
          <div className="space-y-1.5">
            <label className="block font-bold text-[#141414]">١. وجهة القائمة المنفصلة</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setDestinationMode('new_batch')}
                className={`p-3 rounded-[16px] border text-right transition-colors cursor-pointer ${
                  destinationMode === 'new_batch'
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>قائمة محفوظة مستقلة</span>
                </div>
                <div
                  className={`text-[10px] mt-1 ${
                    destinationMode === 'new_batch' ? 'text-[#adadad]' : 'text-[#707070]'
                  }`}
                >
                  تُحفظ كقائمة منفصلة تماماً في القوائم المحفوظة
                </div>
              </button>

              <button
                type="button"
                onClick={() => setDestinationMode('new_stage')}
                className={`p-3 rounded-[16px] border text-right transition-colors cursor-pointer ${
                  destinationMode === 'new_stage'
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" />
                  <span>قسم مستقل بنفس القائمة</span>
                </div>
                <div
                  className={`text-[10px] mt-1 ${
                    destinationMode === 'new_stage' ? 'text-[#adadad]' : 'text-[#707070]'
                  }`}
                >
                  تُنشأ كمرحلة/تبويب مستقل داخل القائمة الحالية
                </div>
              </button>

              <button
                type="button"
                disabled={!hasExistingTargets}
                onClick={() => setDestinationMode('existing_target')}
                className={`p-3 rounded-[16px] border text-right transition-colors cursor-pointer disabled:opacity-40 ${
                  destinationMode === 'existing_target'
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>نقل/نسخ لقائمة موجودة</span>
                </div>
                <div
                  className={`text-[10px] mt-1 ${
                    destinationMode === 'existing_target' ? 'text-[#adadad]' : 'text-[#707070]'
                  }`}
                >
                  {hasExistingTargets
                    ? 'إضافة إلى مرحلة أو قائمة محفوظة أخرى'
                    : 'لا توجد قوائم أو مراحل أخرى حالياً'}
                </div>
              </button>
            </div>
          </div>

          {/* 2. Move vs Copy */}
          <div className="space-y-1.5">
            <label className="block font-bold text-[#141414]">٢. التعامل مع القائمة الحالية</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSourceHandling('move')}
                className={`px-3.5 py-2.5 rounded-full border font-bold text-center cursor-pointer transition-colors ${
                  sourceHandling === 'move'
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                }`}
              >
                فصل ونقل (إزالة المحددين من القائمة الحالية)
              </button>
              <button
                type="button"
                onClick={() => setSourceHandling('copy')}
                className={`px-3.5 py-2.5 rounded-full border font-bold text-center cursor-pointer transition-colors ${
                  sourceHandling === 'copy'
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                }`}
              >
                نسخ فقط (إبقاء المحددين في القائمة الحالية أيضاً)
              </button>
            </div>
          </div>

          {destinationMode === 'existing_target' ? (
            <div className="space-y-3 p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0]">
              <div>
                <label className="block font-bold text-[#141414] mb-1">
                  اختر القائمة أو المرحلة المستهدفة *
                </label>
                <select
                  value={targetSelectionKey}
                  onChange={(e) => setTargetSelectionKey(e.target.value)}
                  required
                  className="w-full h-10 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] px-3 font-bold text-[#141414]"
                >
                  {otherStages.length > 0 && (
                    <optgroup label="مراحل القائمة الحالية">
                      {otherStages.map((s) => (
                        <option key={s.id} value={`stage:${s.id}`}>
                          مرحلة هنا: {s.stageNameAr} ({s.candidates.length} مرشح)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {otherBatches.length > 0 && (
                    <optgroup label="القوائم المحفوظة الأخرى">
                      {otherBatches.map((b) => (
                        <option key={b.id} value={`batch:${b.id}`}>
                          قائمة محفوظة: {b.title || b.fileName || b.id}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#141414]">
                <input
                  type="checkbox"
                  checked={deduplicateOnTargetMerge}
                  onChange={(e) => setDeduplicateOnTargetMerge(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>منع التكرار عند تطابق رقم الجوال أو البريد الإلكتروني</span>
              </label>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-[#141414] mb-1">
                  {destinationMode === 'new_batch'
                    ? 'اسم القائمة المنفصلة الجديدة *'
                    : 'اسم القسم / المرحلة الجديدة *'}
                </label>
                <input
                  type="text"
                  required
                  value={listTitle}
                  onChange={(e) => setListTitle(e.target.value)}
                  placeholder="مثال: قائمة مقابلات المهندسين — المجموعة أ"
                  className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3.5 font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>

              {/* Time Coordination for the new separated list */}
              <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#141414] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>تنسيق مواعيد القائمة المنفصلة:</span>
                  </span>
                  <div className="flex items-center gap-1 flex-wrap">
                    {SPLIT_DURATION_PRESETS.map((p) => (
                      <button
                        key={p.minutes}
                        type="button"
                        onClick={() => setTotalDurationMinutes(p.minutes)}
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                          totalDurationMinutes === p.minutes
                            ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                            : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block font-bold mb-1">التاريخ *</label>
                    <input
                      type="date"
                      required
                      value={interviewDate}
                      onChange={(e) => setInterviewDate(e.target.value)}
                      className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">وقت البدء *</label>
                    <input
                      type="time"
                      required
                      value={sessionStartTime}
                      onChange={(e) => setSessionStartTime(e.target.value || '09:00')}
                      className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">إجمالي الزمن (د) *</label>
                    <input
                      type="number"
                      min={5}
                      max={1440}
                      required
                      value={totalDurationMinutes}
                      onChange={(e) =>
                        setTotalDurationMinutes(Math.max(5, Number(e.target.value) || 60))
                      }
                      className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">فاصل (د)</label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={bufferMinutesBetween}
                      onChange={(e) =>
                        setBufferMinutesBetween(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">قدوم مبكر (د)</label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={arrivalLeadMinutes}
                      onChange={(e) =>
                        setArrivalLeadMinutes(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold mb-1">مقر المعاينة</label>
                    <input
                      type="text"
                      value={defaultLocation}
                      onChange={(e) => setDefaultLocation(e.target.value)}
                      className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">لجنة المعاينة</label>
                    <input
                      type="text"
                      value={defaultInterviewer}
                      onChange={(e) => setDefaultInterviewer(e.target.value)}
                      className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414]"
                    />
                  </div>
                </div>

                <div className="px-3 py-2 rounded-[12px] bg-[#ffffff] border border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-[#141414]">
                    {formatDateWithArabicDay(interviewDate)} • {scheduleEstimate.startAr} ←{' '}
                    {scheduleEstimate.endAr}
                  </span>
                  <span className="text-[#707070] font-semibold">
                    نصيب المرشح الواحد: ~{scheduleEstimate.avg} دقيقة
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Options */}
          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#141414]">
              <input
                type="checkbox"
                checked={preserveStatusAndEvaluations}
                onChange={(e) => setPreserveStatusAndEvaluations(e.target.checked)}
                className="accent-[#141414] w-4 h-4"
              />
              <span>
                الاحتفاظ بحالة التأهل وبطاقات التقييم وسجل الإرسال الحالية (إلغاء التحديد يبدأهم من جديد)
              </span>
            </label>

            {destinationMode !== 'existing_target' && (
              <>
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#141414]">
                  <input
                    type="checkbox"
                    checked={renumberSequentially}
                    onChange={(e) => setRenumberSequentially(e.target.checked)}
                    className="accent-[#141414] w-4 h-4"
                  />
                  <span>ترقيم القائمة الجديدة تسلسلياً (1..{count}) بنفس ترتيبهم</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#141414]">
                  <input
                    type="checkbox"
                    checked={applyVenueToRows}
                    onChange={(e) => setApplyVenueToRows(e.target.checked)}
                    className="accent-[#141414] w-4 h-4"
                  />
                  <span>تعميم المقر واللجنة المحددين أعلاه على جميع المرشحين المفصولين</span>
                </label>
              </>
            )}

            <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
              <input
                type="checkbox"
                checked={switchImmediately}
                onChange={(e) => setSwitchImmediately(e.target.checked)}
                className="accent-[#141414] w-4 h-4"
              />
              <span>فتح القائمة / الوجهة المستهدفة مباشرة بعد إتمام الفصل</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#e0e0e0]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (destinationMode === 'existing_target' && !targetSelectionKey)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {isSubmitting
                  ? 'جاري التنفيذ...'
                  : sourceHandling === 'move'
                    ? `فصل ونقل (${count} مرشح) الآن`
                    : `نسخ (${count} مرشح) للقائمة المنفصلة`}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Coordinate Time for Selected Candidates Modal (`تنسيق الوقت للمحددين`)
// ============================================================================

export interface HrCoordinateSelectedTimeModalProps {
  isOpen: boolean;
  selectedCandidates: HrInterviewCandidateRow[];
  activeConfig: HrInterviewScheduleConfig;
  onClose: () => void;
  onApplySchedule: (options: CoordinateSelectedTimeOptions) => void;
  onUnlockSchedule: () => void;
  onApplyAndOpenSplit?: (options: CoordinateSelectedTimeOptions) => void;
}

const SUBSET_TOTAL_PRESETS = [30, 60, 90, 120, 180];
const SUBSET_PER_CAND_PRESETS = [10, 15, 20, 30, 45];

export const HrCoordinateSelectedTimeModal: React.FC<HrCoordinateSelectedTimeModalProps> = ({
  isOpen,
  selectedCandidates,
  activeConfig,
  onClose,
  onApplySchedule,
  onUnlockSchedule,
  onApplyAndOpenSplit,
}) => {
  const count = selectedCandidates.length;
  const hasLockedInSelection = useMemo(
    () =>
      selectedCandidates.some(
        (c) => Boolean(c.customScheduleLocked) || (c.customDurationMinutes || 0) > 0
      ),
    [selectedCandidates]
  );

  const [mode, setMode] = useState<SelectedTimeScheduleMode>('total_duration');
  const [interviewDate, setInterviewDate] = useState<string>(activeConfig.interviewDate);
  const [sessionStartTime, setSessionStartTime] = useState<string>(
    activeConfig.sessionStartTime || '09:00'
  );
  const [totalDurationMinutes, setTotalDurationMinutes] = useState<number>(
    Math.max(30, count * 20)
  );
  const [perCandidateMinutes, setPerCandidateMinutes] = useState<number>(20);
  const [bufferMinutesBetween, setBufferMinutesBetween] = useState<number>(
    activeConfig.bufferMinutesBetween
  );
  const [arrivalLeadMinutes, setArrivalLeadMinutes] = useState<number>(
    activeConfig.arrivalLeadMinutes
  );
  const [applyLocation, setApplyLocation] = useState<boolean>(false);
  const [location, setLocation] = useState<string>(activeConfig.defaultLocation);
  const [applyInterviewer, setApplyInterviewer] = useState<boolean>(false);
  const [interviewer, setInterviewer] = useState<string>(activeConfig.defaultInterviewer);

  useEffect(() => {
    if (!isOpen) return;
    setMode('total_duration');
    setInterviewDate(
      selectedCandidates[0]?.scheduledDate || activeConfig.interviewDate
    );
    setSessionStartTime(
      selectedCandidates[0]?.customStartTime24 || activeConfig.sessionStartTime || '09:00'
    );
    setTotalDurationMinutes(Math.max(30, selectedCandidates.length * 20));
    setPerCandidateMinutes(20);
    setBufferMinutesBetween(activeConfig.bufferMinutesBetween);
    setArrivalLeadMinutes(activeConfig.arrivalLeadMinutes);
    setApplyLocation(false);
    setLocation(activeConfig.defaultLocation);
    setApplyInterviewer(false);
    setInterviewer(activeConfig.defaultInterviewer);
  }, [isOpen, activeConfig, selectedCandidates]);

  const currentOptions: CoordinateSelectedTimeOptions = useMemo(
    () => ({
      mode,
      interviewDate,
      sessionStartTime,
      totalDurationMinutes,
      perCandidateMinutes,
      bufferMinutesBetween,
      arrivalLeadMinutes,
      location,
      interviewer,
      applyLocation,
      applyInterviewer,
    }),
    [
      mode,
      interviewDate,
      sessionStartTime,
      totalDurationMinutes,
      perCandidateMinutes,
      bufferMinutesBetween,
      arrivalLeadMinutes,
      location,
      interviewer,
      applyLocation,
      applyInterviewer,
    ]
  );

  const preview = useMemo(
    () => previewSelectedCandidatesSchedule(selectedCandidates, activeConfig, currentOptions),
    [selectedCandidates, activeConfig, currentOptions]
  );

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApplySchedule(currentOptions);
  };

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2400] flex items-center justify-center p-4 overflow-y-auto"
      data-erp-modal-overlay="true"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden my-auto">
        <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 shrink-0" />
            <div>
              <h3 className="text-sm font-bold m-0">
                تنسيق الوقت للمرشحين المحددين ({count} مرشح)
              </h3>
              <p className="text-[11px] text-[#adadad] m-0 mt-0.5">
                حدد مواعيد خاصة ومستقلة لهؤلاء المرشحين دون التأثير على باقي المرشحين غير المحددين.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة تنسيق الوقت"
            className="w-8 h-8 rounded-full bg-[#262626] hover:bg-[#3a3a3a] flex items-center justify-center text-[#ffffff] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
          {/* 1. Mode Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setMode('total_duration')}
              className={`p-3 rounded-[16px] border text-right cursor-pointer transition-colors ${
                mode === 'total_duration'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
              }`}
            >
              <div className="font-bold">توزيع إجمالي مدة مخصصة</div>
              <div
                className={`text-[10px] mt-1 ${
                  mode === 'total_duration' ? 'text-[#adadad]' : 'text-[#707070]'
                }`}
              >
                جلسة مخصصة للمحددين بتاريخ ووقت بدء وإجمالي دقائق
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('per_candidate_duration')}
              className={`p-3 rounded-[16px] border text-right cursor-pointer transition-colors ${
                mode === 'per_candidate_duration'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
              }`}
            >
              <div className="font-bold">مدة موحدة لكل مرشح</div>
              <div
                className={`text-[10px] mt-1 ${
                  mode === 'per_candidate_duration' ? 'text-[#adadad]' : 'text-[#707070]'
                }`}
              >
                تخصيص دقائق ثابتة لكل مرشح من المحددين بوقت بدء مستقل
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('stage_duration_only')}
              className={`p-3 rounded-[16px] border text-right cursor-pointer transition-colors ${
                mode === 'stage_duration_only'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
              }`}
            >
              <div className="font-bold">المدة فقط ضمن التسلسل الحالي</div>
              <div
                className={`text-[10px] mt-1 ${
                  mode === 'stage_duration_only' ? 'text-[#adadad]' : 'text-[#707070]'
                }`}
              >
                تثبيت مدة المعاينة للمحددين مع بقائهم في تسلسل المرحلة
              </div>
            </button>
          </div>

          {/* 2. Timing Controls */}
          {mode === 'stage_duration_only' ? (
            <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-bold text-[#141414]">
                  مدة المعاينة لكل مرشح محدد (دقيقة) *
                </label>
                <div className="flex items-center gap-1 flex-wrap">
                  {SUBSET_PER_CAND_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPerCandidateMinutes(m)}
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                        perCandidateMinutes === m
                          ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                          : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
                      }`}
                    >
                      {m} د
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="number"
                min={1}
                max={480}
                required
                value={perCandidateMinutes}
                onChange={(e) => setPerCandidateMinutes(Math.max(1, Number(e.target.value) || 15))}
                className="w-40 h-10 rounded-[14px] bg-[#ffffff] px-3 font-mono font-bold text-[#141414]"
              />
            </div>
          ) : (
            <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#141414]">
                  {mode === 'total_duration'
                    ? 'إعدادات الوقت وتوزيع إجمالي الجلسة:'
                    : 'إعدادات الوقت والمدة الموحدة لكل مرشح:'}
                </span>
                <div className="flex items-center gap-1 flex-wrap">
                  {(mode === 'total_duration' ? SUBSET_TOTAL_PRESETS : SUBSET_PER_CAND_PRESETS).map(
                    (val) => {
                      const active =
                        mode === 'total_duration'
                          ? totalDurationMinutes === val
                          : perCandidateMinutes === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            mode === 'total_duration'
                              ? setTotalDurationMinutes(val)
                              : setPerCandidateMinutes(val)
                          }
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                            active
                              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                              : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
                          }`}
                        >
                          {val} د
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block font-bold mb-1">التاريخ للمحددين *</label>
                  <input
                    type="date"
                    required
                    value={interviewDate}
                    onChange={(e) => setInterviewDate(e.target.value)}
                    className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">وقت البدء *</label>
                  <input
                    type="time"
                    required
                    value={sessionStartTime}
                    onChange={(e) => setSessionStartTime(e.target.value || '09:00')}
                    className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    {mode === 'total_duration' ? 'إجمالي المدة (د) *' : 'مدة المرشح (د) *'}
                  </label>
                  {mode === 'total_duration' ? (
                    <input
                      type="number"
                      min={5}
                      max={1440}
                      required
                      value={totalDurationMinutes}
                      onChange={(e) =>
                        setTotalDurationMinutes(Math.max(5, Number(e.target.value) || 60))
                      }
                      className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                    />
                  ) : (
                    <input
                      type="number"
                      min={1}
                      max={480}
                      required
                      value={perCandidateMinutes}
                      onChange={(e) =>
                        setPerCandidateMinutes(Math.max(1, Number(e.target.value) || 15))
                      }
                      className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                    />
                  )}
                </div>
                <div>
                  <label className="block font-bold mb-1">فاصل (د)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={bufferMinutesBetween}
                    onChange={(e) =>
                      setBufferMinutesBetween(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">قدوم مبكر (د)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={arrivalLeadMinutes}
                    onChange={(e) =>
                      setArrivalLeadMinutes(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full h-9 rounded-[12px] bg-[#ffffff] px-2.5 font-mono font-bold text-[#141414]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 3. Optional Location / Interviewer Override */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={applyLocation}
                  onChange={(e) => setApplyLocation(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>تحديد مقر مخصص للمحددين</span>
              </label>
              <input
                type="text"
                disabled={!applyLocation}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414] disabled:opacity-50"
              />
            </div>

            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={applyInterviewer}
                  onChange={(e) => setApplyInterviewer(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>تحديد لجنة مخصصة للمحددين</span>
              </label>
              <input
                type="text"
                disabled={!applyInterviewer}
                value={interviewer}
                onChange={(e) => setInterviewer(e.target.value)}
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414] disabled:opacity-50"
              />
            </div>
          </div>

          {/* 4. Live Preview Table */}
          {mode !== 'stage_duration_only' && (
            <div className="border border-[#e0e0e0] rounded-[16px] overflow-hidden">
              <div className="px-3.5 py-2 bg-[#f3f3f3] border-b border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-[#141414]">
                  معاينة مواعيد المحددين ({count} مرشح) —{' '}
                  {formatDateWithArabicDay(interviewDate)}
                </span>
                <span className="font-mono font-bold text-[#141414]">
                  {formatTime24ToArabic12(sessionStartTime)} ← {preview.endTimeAr} (إجمالي{' '}
                  {preview.totalSpanMinutes} د • متوسط {preview.averageSlotMinutes} د)
                </span>
              </div>
              <div className="max-h-44 overflow-y-auto">
                <table className="w-full text-right text-[11px] border-collapse">
                  <thead className="bg-[#ffffff] border-b border-[#e0e0e0] text-[#707070]">
                    <tr>
                      <th className="p-2 font-bold">م</th>
                      <th className="p-2 font-bold">اسم المرشح</th>
                      <th className="p-2 font-bold">زمن القدوم بالضبط</th>
                      <th className="p-2 font-bold">فترة المعاينة</th>
                      <th className="p-2 font-bold">المدة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f0f0f0]">
                    {preview.rows.map((r, i) => (
                      <tr key={r.id}>
                        <td className="p-2 font-mono font-bold">{i + 1}</td>
                        <td className="p-2 font-bold text-[#141414]">{r.candidateName}</td>
                        <td className="p-2 font-bold text-[#141414]">{r.exactArrivalTimeAr}</td>
                        <td className="p-2 text-[#707070]">
                          {r.startTimeAr} ← {r.endTimeAr}
                        </td>
                        <td className="p-2 font-mono font-bold">{r.slotDurationMinutes} د</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#e0e0e0]">
            <div>
              {hasLockedInSelection && (
                <button
                  type="button"
                  onClick={onUnlockSchedule}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>فك تثبيت الأوقات والعودة للجدول التلقائي</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
              >
                إلغاء
              </button>
              {onApplyAndOpenSplit && (
                <button
                  type="button"
                  onClick={() => onApplyAndOpenSplit(currentOptions)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] font-bold cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>تنسيق + فصلهم لقائمة منفصلة</span>
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>اعتماد وتنسيق أوقات المحددين ({count})</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 3. Bulk Edit Selected Candidates Modal (`تعديل بيانات المحددين دفعة واحدة`)
// ============================================================================

export interface BulkEditSelectedPayload {
  updateLocation?: string;
  updateInterviewer?: string;
  updateJobTitle?: string;
  updateDepartment?: string;
  updateNationality?: string;
  updateCompanyNameOverride?: string;
  updateQualificationStatus?: InterviewQualificationStatus;
  updateIncluded?: boolean;
  notesAction?: { mode: 'append' | 'replace'; text: string };
}

export interface HrBulkEditSelectedModalProps {
  isOpen: boolean;
  selectedCount: number;
  activeConfig: HrInterviewScheduleConfig;
  companyName: string;
  onClose: () => void;
  onApplyBulkEdit: (payload: BulkEditSelectedPayload) => void;
}

export const HrBulkEditSelectedModal: React.FC<HrBulkEditSelectedModalProps> = ({
  isOpen,
  selectedCount,
  activeConfig,
  companyName,
  onClose,
  onApplyBulkEdit,
}) => {
  const [enableLocation, setEnableLocation] = useState(false);
  const [location, setLocation] = useState(activeConfig.defaultLocation);

  const [enableInterviewer, setEnableInterviewer] = useState(false);
  const [interviewer, setInterviewer] = useState(activeConfig.defaultInterviewer);

  const [enableJobTitle, setEnableJobTitle] = useState(false);
  const [jobTitle, setJobTitle] = useState('');

  const [enableDepartment, setEnableDepartment] = useState(false);
  const [department, setDepartment] = useState('');

  const [enableNationality, setEnableNationality] = useState(false);
  const [nationality, setNationality] = useState('');

  const [enableCompanyOverride, setEnableCompanyOverride] = useState(false);
  const [companyOverride, setCompanyOverride] = useState(
    activeConfig.senderCompanyNameAr || companyName
  );

  const [enableQualStatus, setEnableQualStatus] = useState(false);
  const [qualStatus, setQualStatus] = useState<InterviewQualificationStatus>('qualified');

  const [enableIncluded, setEnableIncluded] = useState(false);
  const [included, setIncluded] = useState(true);

  const [enableNotes, setEnableNotes] = useState(false);
  const [notesMode, setNotesMode] = useState<'append' | 'replace'>('append');
  const [notesText, setNotesText] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setEnableLocation(false);
    setLocation(activeConfig.defaultLocation);
    setEnableInterviewer(false);
    setInterviewer(activeConfig.defaultInterviewer);
    setEnableJobTitle(false);
    setJobTitle('');
    setEnableDepartment(false);
    setDepartment('');
    setEnableNationality(false);
    setNationality('');
    setEnableCompanyOverride(false);
    setCompanyOverride(activeConfig.senderCompanyNameAr || companyName);
    setEnableQualStatus(false);
    setQualStatus('qualified');
    setEnableIncluded(false);
    setIncluded(true);
    setEnableNotes(false);
    setNotesMode('append');
    setNotesText('');
  }, [isOpen, activeConfig, companyName]);

  if (!isOpen) return null;

  const hasAnyChange =
    enableLocation ||
    enableInterviewer ||
    enableJobTitle ||
    enableDepartment ||
    enableNationality ||
    enableCompanyOverride ||
    enableQualStatus ||
    enableIncluded ||
    enableNotes;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAnyChange) return;
    onApplyBulkEdit({
      updateLocation: enableLocation ? location : undefined,
      updateInterviewer: enableInterviewer ? interviewer : undefined,
      updateJobTitle: enableJobTitle ? jobTitle : undefined,
      updateDepartment: enableDepartment ? department : undefined,
      updateNationality: enableNationality ? nationality : undefined,
      updateCompanyNameOverride: enableCompanyOverride ? companyOverride : undefined,
      updateQualificationStatus: enableQualStatus ? qualStatus : undefined,
      updateIncluded: enableIncluded ? included : undefined,
      notesAction: enableNotes ? { mode: notesMode, text: notesText } : undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2400] flex items-center justify-center p-4 overflow-y-auto"
      data-erp-modal-overlay="true"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden my-auto">
        <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Edit3 className="w-4 h-4 shrink-0" />
            <div>
              <h3 className="text-sm font-bold m-0">
                تعديل بيانات المحددين دفعة واحدة ({selectedCount} مرشح)
              </h3>
              <p className="text-[11px] text-[#adadad] m-0 mt-0.5">
                فعّل علامة الاختيار أمام الحقول التي تريد تعديلها فقط لتطبيقها على جميع المرشحين المحددين.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة التعديل الجماعي"
            className="w-8 h-8 rounded-full bg-[#262626] hover:bg-[#3a3a3a] flex items-center justify-center text-[#ffffff] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3 text-xs max-h-[80vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={enableLocation}
                  onChange={(e) => setEnableLocation(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>مقر المعاينة</span>
              </label>
              <input
                type="text"
                disabled={!enableLocation}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414] disabled:opacity-50"
              />
            </div>

            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={enableInterviewer}
                  onChange={(e) => setEnableInterviewer(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>لجنة المعاينة</span>
              </label>
              <input
                type="text"
                disabled={!enableInterviewer}
                value={interviewer}
                onChange={(e) => setInterviewer(e.target.value)}
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414] disabled:opacity-50"
              />
            </div>

            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={enableJobTitle}
                  onChange={(e) => setEnableJobTitle(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>المسمى الوظيفي</span>
              </label>
              <input
                type="text"
                disabled={!enableJobTitle}
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="مثال: مهندس مدني"
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414] disabled:opacity-50"
              />
            </div>

            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={enableDepartment}
                  onChange={(e) => setEnableDepartment(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>القسم / الإدارة</span>
              </label>
              <input
                type="text"
                disabled={!enableDepartment}
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="مثال: العمليات والتشغيل"
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414] disabled:opacity-50"
              />
            </div>

            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={enableNationality}
                  onChange={(e) => setEnableNationality(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>الجنسية</span>
              </label>
              <input
                type="text"
                disabled={!enableNationality}
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                placeholder="مثال: سعودي / الفلبين"
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414] disabled:opacity-50"
              />
            </div>

            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={enableCompanyOverride}
                  onChange={(e) => setEnableCompanyOverride(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>اسم الشركة المرسلة بالرسالة</span>
              </label>
              <input
                type="text"
                disabled={!enableCompanyOverride}
                value={companyOverride}
                onChange={(e) => setCompanyOverride(e.target.value)}
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414] disabled:opacity-50"
              />
            </div>

            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={enableQualStatus}
                  onChange={(e) => setEnableQualStatus(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>حالة التأهل والتقييم</span>
              </label>
              <select
                disabled={!enableQualStatus}
                value={qualStatus}
                onChange={(e) => setQualStatus(e.target.value as InterviewQualificationStatus)}
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 font-bold text-[#141414] disabled:opacity-50"
              >
                <option value="qualified">متأهل للمرحلة التالية</option>
                <option value="waitlist">قائمة انتظار (احتياط)</option>
                <option value="pending">قيد التقييم</option>
                <option value="rejected">مستبعد (غير متأهل)</option>
              </select>
            </div>

            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={enableIncluded}
                  onChange={(e) => setEnableIncluded(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>الشمول في توزيع الأوقات</span>
              </label>
              <select
                disabled={!enableIncluded}
                value={included ? 'include' : 'exclude'}
                onChange={(e) => setIncluded(e.target.value === 'include')}
                className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 font-bold text-[#141414] disabled:opacity-50"
              >
                <option value="include">مشمول في حساب الأوقات</option>
                <option value="exclude">استبعاد مؤقت من جدول الأوقات</option>
              </select>
            </div>
          </div>

          <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                <input
                  type="checkbox"
                  checked={enableNotes}
                  onChange={(e) => setEnableNotes(e.target.checked)}
                  className="accent-[#141414] w-4 h-4"
                />
                <span>ملاحظات للمحددين</span>
              </label>
              <select
                disabled={!enableNotes}
                value={notesMode}
                onChange={(e) => setNotesMode(e.target.value as 'append' | 'replace')}
                className="h-8 rounded-full bg-[#ffffff] border border-[#e0e0e0] px-3 font-bold text-[11px] disabled:opacity-50"
              >
                <option value="append">إلحاق بالملاحظات الحالية</option>
                <option value="replace">استبدال الملاحظات الحالية</option>
              </select>
            </div>
            <input
              type="text"
              disabled={!enableNotes}
              value={notesText}
              onChange={(e) => setNotesText(e.target.value)}
              placeholder="اكتب الملاحظة المراد تطبيقها على جميع المحددين..."
              className="w-full h-9 rounded-[12px] bg-[#ffffff] px-3 text-[#141414] disabled:opacity-50"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#e0e0e0]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={!hasAnyChange}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer disabled:opacity-40"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>تطبيق التعديلات على ({selectedCount}) مرشح</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

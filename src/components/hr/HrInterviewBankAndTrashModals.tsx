import React, { useState, useMemo } from 'react';
import {
  Archive,
  Trash2,
  RotateCcw,
  Download,
  Search,
  Users,
  UserCheck,
  Award,
  CheckCircle2,
  X,
  Plus,
  Send,
  FileText,
  Image as ImageIcon,
  FolderOpen,
  Sparkles,
} from 'lucide-react';
import type {
  HrInterviewStage,
  HrInterviewScheduleConfig,
  InterviewQualificationStatus,
} from '../../services/hrInterviewSchedulerEngine';
import {
  type ArchivedInterviewBankEntry,
  type BankedInterviewCandidateRecord,
  type InterviewTrashBinEntry,
  exportInterviewBankWorkbookXlsx,
  extractCandidatesFromUnstructuredText,
} from '../../services/hrInterviewArchiveTrashAndExtractorEngine';
import type { DetectedWorkbookSheetPreview } from '../../services/hrInterviewSchedulerEngine';
import { ExportDropdown } from '../common/ExportDropdown';

// ============================================================================
// 1. Confirm Finalization & Save to Bank Modal (`إنهاء المعاينات والحفظ في بنك الحفظ`)
// ============================================================================

export interface HrSaveToBankModalProps {
  defaultTitle: string;
  stages: HrInterviewStage[];
  onClose: () => void;
  onConfirmSave: (params: {
    title: string;
    closingNotes: string;
    startFreshBatchAfterSave: boolean;
  }) => Promise<void>;
}

export const HrSaveToBankModal: React.FC<HrSaveToBankModalProps> = ({
  defaultTitle,
  stages,
  onClose,
  onConfirmSave,
}) => {
  const [title, setTitle] = useState(defaultTitle);
  const [closingNotes, setClosingNotes] = useState('');
  const [startFreshBatchAfterSave, setStartFreshBatchAfterSave] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const stats = useMemo(() => {
    const seen = new Map<string, InterviewQualificationStatus>();
    let cvCount = 0;
    let evalCount = 0;
    stages.forEach((st) => {
      st.candidates.forEach((c) => {
        if (c.included === false && !c.qualificationStatus) return;
        const key = (c.phone || c.email || `${c.candidateName}-${c.id}`).trim().toLowerCase();
        const nextStat =
          c.qualificationStatus && c.qualificationStatus !== 'pending'
            ? c.qualificationStatus
            : seen.get(key) || 'pending';
        seen.set(key, nextStat);
        if (c.cvStorageId || c.cvFileName) cvCount += 1;
        if (c.evaluationCard || c.evaluationScore !== undefined) evalCount += 1;
      });
    });
    const values = Array.from(seen.values());
    return {
      total: values.length,
      qualified: values.filter((v) => v === 'qualified').length,
      waitlist: values.filter((v) => v === 'waitlist').length,
      rejected: values.filter((v) => v === 'rejected').length,
      pending: values.filter((v) => v === 'pending').length,
      cvCount,
      evalCount,
    };
  }, [stages]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setIsSaving(true);
    try {
      await onConfirmSave({
        title: title.trim(),
        closingNotes: closingNotes.trim(),
        startFreshBatchAfterSave,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2400] flex items-center justify-center p-4"
      data-erp-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden">
        <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Archive className="w-4 h-4" />
            <h3 className="text-sm font-bold m-0">
              إنهاء المعاينات وحفظ جميع النتائج في بنك الحفظ المعتمد
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="p-3.5 rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2.5">
            <div className="font-bold text-[#141414]">
              ملخص ما سيتم أرشفته وحفظه دائماً في بنك الحفظ ({stages.length} مراحل):
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[14px] p-2.5">
                <div className="text-[10px] text-[#707070] font-semibold">إجمالي المرشحين</div>
                <div className="text-base font-bold font-mono text-[#141414] mt-0.5">
                  {stats.total}
                </div>
              </div>
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[14px] p-2.5">
                <div className="text-[10px] text-[#707070] font-semibold">المتأهلون</div>
                <div className="text-base font-bold font-mono text-[#141414] mt-0.5">
                  {stats.qualified}
                </div>
              </div>
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[14px] p-2.5">
                <div className="text-[10px] text-[#707070] font-semibold">الاحتياط</div>
                <div className="text-base font-bold font-mono text-[#141414] mt-0.5">
                  {stats.waitlist}
                </div>
              </div>
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[14px] p-2.5">
                <div className="text-[10px] text-[#707070] font-semibold">المستبعدون</div>
                <div className="text-base font-bold font-mono text-[#141414] mt-0.5">
                  {stats.rejected}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-[#707070]">
              يشمل الحفظ: بطاقات تقييم الأسئلة ({stats.evalCount})، السير الذاتية المرفقة (
              {stats.cvCount})، أوقات المراحل، وسجل الرسائل المرسلة للرجوع إليها في أي وقت.
            </div>
          </div>

          <div>
            <label className="block font-bold text-[#141414] mb-1">
              عنوان السجل في بنك الحفظ *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: معاينات التوظيف — دفعة ديسمبر 2026"
              className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3.5 font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
            />
          </div>

          <div>
            <label className="block font-bold text-[#141414] mb-1">
              ملاحظات ختامية وتوصيات اللجنة (اختياري)
            </label>
            <textarea
              rows={3}
              value={closingNotes}
              onChange={(e) => setClosingNotes(e.target.value)}
              placeholder="اكتب أي توصيات نهائية بخصوص المتأهلين أو مرشحي الاحتياط والفرص المستقبلية..."
              className="w-full rounded-[14px] bg-[#f0f0f0] p-3 text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
            <input
              type="checkbox"
              checked={startFreshBatchAfterSave}
              onChange={(e) => setStartFreshBatchAfterSave(e.target.checked)}
              className="accent-[#141414] w-4 h-4"
            />
            <span>فتح قائمة معاينات جديدة نظيفة تلقائياً بعد إتمام الحفظ في البنك</span>
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#e0e0e0]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-[#f3f3f3] text-[#141414] font-bold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isSaving ? 'جاري الحفظ في البنك...' : 'اعتماد وإنهاء وحفظ في بنك الحفظ'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Interview & Talent Archive Bank Modal (`بنك حفظ المعاينات والمرشحين`)
// ============================================================================

export interface HrInterviewArchiveBankModalProps {
  entries: ArchivedInterviewBankEntry[];
  companyId: string;
  companyName: string;
  activeConfig: HrInterviewScheduleConfig;
  onClose: () => void;
  onReopenArchivedBatch: (entry: ArchivedInterviewBankEntry) => void;
  onDeleteBankEntryToTrash: (entry: ArchivedInterviewBankEntry) => void;
  onAddBankedCandidateToActiveStage: (cand: BankedInterviewCandidateRecord) => void;
  onDispatchBankedCandidateOutcome: (cand: BankedInterviewCandidateRecord) => void;
}

export const HrInterviewArchiveBankModal: React.FC<HrInterviewArchiveBankModalProps> = ({
  entries,
  companyId,
  companyName,
  onClose,
  onReopenArchivedBatch,
  onDeleteBankEntryToTrash,
  onAddBankedCandidateToActiveStage,
  onDispatchBankedCandidateOutcome,
}) => {
  const [activeTab, setActiveTab] = useState<'candidates' | 'batches'>('candidates');
  const [statusFilter, setStatusFilter] = useState<'ALL' | InterviewQualificationStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const allCandidates = useMemo(
    () => entries.flatMap((e) => e.bankedCandidates || []),
    [entries]
  );

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allCandidates.filter((c) => {
      if (statusFilter !== 'ALL' && c.finalStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        c.candidateName.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.jobTitle.toLowerCase().includes(q) ||
        c.batchTitle.toLowerCase().includes(q) ||
        (c.nationality || '').toLowerCase().includes(q)
      );
    });
  }, [allCandidates, statusFilter, searchQuery]);

  const counts = useMemo(
    () => ({
      qualified: allCandidates.filter((c) => c.finalStatus === 'qualified').length,
      waitlist: allCandidates.filter((c) => c.finalStatus === 'waitlist').length,
      rejected: allCandidates.filter((c) => c.finalStatus === 'rejected').length,
    }),
    [allCandidates]
  );

  const statusBadgeAr = (s: InterviewQualificationStatus) => {
    if (s === 'qualified') return 'متأهل ✓';
    if (s === 'waitlist') return 'احتياط (أولوية استدعاء)';
    if (s === 'rejected') return 'مستبعد (بنك الكفاءات)';
    return 'قيد المراجعة';
  };

  const bankStatusFilterTitleAr = useMemo(() => {
    if (statusFilter === 'qualified') return `المتأهلون (${filteredCandidates.length})`;
    if (statusFilter === 'waitlist') return `قائمة الاحتياط (${filteredCandidates.length})`;
    if (statusFilter === 'rejected') return `المستبعدون - بنك الكفاءات (${filteredCandidates.length})`;
    if (statusFilter === 'pending') return `قيد التقييم (${filteredCandidates.length})`;
    return `كامل بنك الحفظ (${filteredCandidates.length})`;
  }, [statusFilter, filteredCandidates.length]);

  const bankUniversalExportRows = useMemo(
    () =>
      filteredCandidates.map((c, idx) => ({
        exportSeq: idx + 1,
        orderIndex: idx + 1,
        stageNameAr: c.highestStageNameAr || 'بنك الحفظ',
        candidateName: c.candidateName,
        jobTitle: c.jobTitle,
        department: c.department,
        sourceSheetName: c.batchTitle,
        phone: c.phone,
        email: c.email,
        qualificationLabelAr: statusBadgeAr(c.finalStatus),
        evaluationScoreLabel: c.evaluationScore !== undefined ? `${c.evaluationScore}%` : '—',
        cvStatusLabelAr: c.cvFileName ? `مرفق (${c.cvFileName})` : 'بدون CV',
        interviewDateLabel: c.interviewDate || '',
        exactArrivalTimeAr: '—',
        slotRangeLabelAr: c.archivedAt ? c.archivedAt.slice(0, 10) : '—',
        slotDurationMinutes: 0,
        location: c.location || '',
        interviewer: c.interviewer || '',
        whatsappStatusLabelAr: 'مؤرشف بالبنك',
        emailStatusLabelAr: 'مؤرشف بالبنك',
        combinedNotes: c.evaluationNotes || '',
      })),
    [filteredCandidates]
  );

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2400] flex items-center justify-center p-3 sm:p-5"
      data-erp-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-4 bg-[#141414] text-[#ffffff] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <Archive className="w-4 h-4" />
            <div>
              <h3 className="text-sm font-bold m-0">
                بنك حفظ المعاينات والمرشحين المعتمد ({entries.length} دفعة • {allCandidates.length}{' '}
                مرشح)
              </h3>
              <div className="text-[11px] text-[#adadad]">
                أرشيف دائم لجميع المعاينات المنتهية، التقييمات، السير الذاتية، وقوائم المتأهلين والاحتياط والكفاءات
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {entries.length > 0 && (
              <>
                <ExportDropdown
                  sectionKey="hr_interview_schedule"
                  data={bankUniversalExportRows}
                  customTitle={`بنك حفظ المعاينات والمرشحين — ${bankStatusFilterTitleAr}`}
                  buttonLabel={`تصدير بكل الصيغ: ${bankStatusFilterTitleAr}`}
                  variant="compact"
                  showCountBadge={false}
                />
                <button
                  type="button"
                  onClick={() => exportInterviewBankWorkbookXlsx(entries, companyName, companyId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#ffffff] text-[#141414] text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>مصنف البنك المتعدد (.xlsx)</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-navigation & Filters */}
        <div className="px-5 py-3 bg-[#f3f3f3] border-b border-[#e0e0e0] flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('candidates')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full font-bold cursor-pointer border ${
                activeTab === 'candidates'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>سجل المرشحين في البنك ({allCandidates.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('batches')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full font-bold cursor-pointer border ${
                activeTab === 'batches'
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>دفعات المعاينات المؤرشفة ({entries.length})</span>
            </button>
          </div>

          {activeTab === 'candidates' && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'ALL', label: `الكل (${allCandidates.length})` },
                  { id: 'qualified', label: `المتأهلون (${counts.qualified})` },
                  { id: 'waitlist', label: `الاحتياط (${counts.waitlist})` },
                  { id: 'rejected', label: `المستبعدون (${counts.rejected})` },
                ] as Array<{ id: 'ALL' | InterviewQualificationStatus; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                    statusFilter === pill.id
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#707070] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم، الجوال، الوظيفة..."
                  className="h-8 w-52 rounded-full bg-[#ffffff] border border-[#e0e0e0] pr-8 pl-3 text-xs text-[#141414] focus:outline-none focus:border-[#141414]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 text-xs">
          {entries.length === 0 ? (
            <div className="p-12 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center mx-auto">
                <Archive className="w-5 h-5 text-[#141414]" />
              </div>
              <div className="text-sm font-bold text-[#141414]">
                بنك حفظ المعاينات فارغ حالياً
              </div>
              <p className="text-xs text-[#707070] max-w-md mx-auto">
                عند الانتهاء من كل المعاينات وتقييم المرشحين، اضغط على زر (إنهاء وحفظ في بنك الحفظ) لحفظ كامل الدفعة والمرشحين والسير الذاتية هنا بشكل دائم.
              </p>
            </div>
          ) : activeTab === 'candidates' ? (
            <div className="border border-[#e0e0e0] rounded-[20px] overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#f3f3f3] text-[#707070] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3">اسم المرشح والوظيفة</th>
                    <th className="p-3">التواصل</th>
                    <th className="p-3">الدفعة والمرحلة</th>
                    <th className="p-3 text-center">التقييم والـ CV</th>
                    <th className="p-3 text-center">التصنيف في البنك</th>
                    <th className="p-3 text-center">إجراءات سريعة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {filteredCandidates.map((cand) => (
                    <tr key={cand.id} className="hover:bg-[#f3f3f3]/50">
                      <td className="p-3">
                        <div className="font-bold text-[#141414]">{cand.candidateName}</div>
                        <div className="text-[11px] text-[#707070]">
                          {cand.jobTitle} {cand.nationality ? `• ${cand.nationality}` : ''}
                        </div>
                      </td>
                      <td className="p-3 font-mono text-[11px]">
                        <div>{cand.phone || '—'}</div>
                        <div className="text-[#707070]">{cand.email || '—'}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-[#141414]">{cand.batchTitle}</div>
                        <div className="text-[10px] text-[#707070]">
                          {cand.highestStageNameAr} • {cand.interviewDate}
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <div className="inline-flex items-center gap-1.5 flex-wrap justify-center">
                          {cand.evaluationScore !== undefined ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] font-mono text-[10px] font-bold">
                              {cand.evaluationScore}%
                            </span>
                          ) : (
                            <span className="text-[#707070]">—</span>
                          )}
                          {cand.cvFileName && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-bold text-[#141414]">
                              <FileText className="w-2.5 h-2.5" />
                              <span>CV</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                            cand.finalStatus === 'qualified'
                              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                              : cand.finalStatus === 'waitlist'
                                ? 'bg-[#262626] text-[#ffffff] border-[#262626]'
                                : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                          }`}
                        >
                          {statusBadgeAr(cand.finalStatus)}
                        </span>
                      </td>
                      <td className="p-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {(cand.finalStatus === 'qualified' ||
                            cand.finalStatus === 'waitlist' ||
                            cand.finalStatus === 'rejected') && (
                            <button
                              type="button"
                              onClick={() => onDispatchBankedCandidateOutcome(cand)}
                              title={
                                cand.finalStatus === 'rejected'
                                  ? 'إرسال رسالة الشكر والاعتذار الراقية (واتساب + بريد)'
                                  : 'إرسال رسالة التهنئة بالتأهل (دون ذكر الاحتياط)'
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[10px] font-bold cursor-pointer"
                            >
                              <Send className="w-2.5 h-2.5" />
                              <span>
                                {cand.finalStatus === 'rejected' ? 'رسالة اعتذار' : 'رسالة تأهل'}
                              </span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onAddBankedCandidateToActiveStage(cand)}
                            title="سحب هذا المرشح من البنك وإدراجه في قائمة المعاينات النشطة الحالية"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[10px] font-bold cursor-pointer"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            <span>إدراج بالقائمة النشطة</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-3">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="border border-[#e0e0e0] rounded-[20px] p-4 bg-[#ffffff] flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#141414]">{entry.title}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-bold font-mono">
                        {entry.stagesCount} مراحل • {entry.totalCandidatesCount} مرشح
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[10px] font-bold">
                        متأهل: {entry.qualifiedCount} • احتياط: {entry.waitlistCount} • مستبعد:{' '}
                        {entry.rejectedCount}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#707070]">
                      تاريخ المعاينة: {entry.interviewDate} • حُفظ في البنك:{' '}
                      {entry.archivedAt.slice(0, 16).replace('T', ' ')}
                      {entry.closingNotes ? ` • ملاحظة: ${entry.closingNotes}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        exportInterviewBankWorkbookXlsx([entry], companyName, companyId)
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تصدير (.xlsx)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onReopenArchivedBatch(entry)}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>استعادة / فتح في مساحة العمل</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteBankEntryToTrash(entry)}
                      title="نقل إلى سلة المحذوفات (مع إمكانية التراجع)"
                      className="p-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. Persistent Trash / Recycle Bin Modal (`سلة المحذوفات مع التراجع والاستعادة`)
// ============================================================================

export interface HrInterviewTrashBinModalProps {
  items: InterviewTrashBinEntry[];
  onClose: () => void;
  onRestoreEntry: (entry: InterviewTrashBinEntry) => Promise<void>;
  onRestoreAll: () => Promise<void>;
  onDeletePermanently: (trashId: string) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
}

export const HrInterviewTrashBinModal: React.FC<HrInterviewTrashBinModalProps> = ({
  items,
  onClose,
  onRestoreEntry,
  onRestoreAll,
  onDeletePermanently,
  onEmptyTrash,
}) => {
  const kindLabelAr: Record<InterviewTrashBinEntry['kind'], string> = {
    single_candidate: 'مرشح محذوف',
    multiple_candidates: 'مجموعة مرشحين',
    stage_cleared: 'تفريغ مرحلة',
    stage_deleted: 'مرحلة محذوفة',
    saved_batch: 'قائمة محفوظة',
    bank_entry: 'سجل من بنك الحفظ',
  };

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2400] flex items-center justify-center p-4"
      data-erp-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[88vh] bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden flex flex-col">
        <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Trash2 className="w-4 h-4" />
            <div>
              <h3 className="text-sm font-bold m-0">
                سلة المحذوفات واستعادة البيانات ({items.length})
              </h3>
              <div className="text-[11px] text-[#adadad]">
                أي مرشح أو مرحلة أو قائمة يتم حذفها تُحفظ هنا تلقائياً لتتمكن من التراجع واستعادتها في أي وقت
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-2.5 text-xs">
          {items.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="w-11 h-11 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center mx-auto">
                <Trash2 className="w-4 h-4 text-[#707070]" />
              </div>
              <div className="font-bold text-[#141414]">سلة المحذوفات فارغة</div>
              <div className="text-[#707070]">لا توجد عناصر محذوفة حالياً.</div>
            </div>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className="border border-[#e0e0e0] rounded-[18px] p-3.5 bg-[#f3f3f3]/50 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-bold">
                      {kindLabelAr[item.kind]}
                    </span>
                    <span className="font-bold text-[#141414]">{item.titleAr}</span>
                  </div>
                  <div className="text-[11px] text-[#707070]">
                    {item.subtitleAr} • وقت الحذف:{' '}
                    <span className="font-mono">
                      {item.deletedAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onRestoreEntry(item)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>تراجع واستعادة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void onDeletePermanently(item.id)}
                    title="حذف نهائي من السلة"
                    className="px-3 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] font-bold cursor-pointer"
                  >
                    حذف نهائي
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {items.length > 0 && (
          <div className="px-5 py-3.5 bg-[#f3f3f3] border-t border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <button
              type="button"
              onClick={() => void onEmptyTrash()}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>إفراغ السلة نهائياً</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void onRestoreAll()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة جميع العناصر ({items.length})</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 4. Visual Image Candidate Extraction Studio (Offline Fallback Side-by-Side)
// ============================================================================

export interface HrVisualImageAssistModalProps {
  images: Array<{ fileName: string; mimeType: string; dataUrl: string; fileSize: number }>;
  onClose: () => void;
  onConfirmExtractedSheet: (sheet: DetectedWorkbookSheetPreview) => void;
}

export const HrVisualImageAssistModal: React.FC<HrVisualImageAssistModalProps> = ({
  images,
  onClose,
  onConfirmExtractedSheet,
}) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [rawTextLines, setRawTextLines] = useState('');

  const currentImg = images[activeIdx] || images[0];

  const liveParsed = useMemo(
    () =>
      extractCandidatesFromUnstructuredText(
        rawTextLines,
        currentImg?.fileName || 'صورة_مرشحين.png'
      ),
    [rawTextLines, currentImg?.fileName]
  );

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (liveParsed.rowCount === 0) return;
    onConfirmExtractedSheet({
      ...liveParsed,
      sheetName: `صورة: ${currentImg?.fileName || 'مرشحين'}`,
    });
  };

  return (
    <div
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2400] flex items-center justify-center p-4"
      data-erp-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden flex flex-col">
        <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4" />
            <h3 className="text-sm font-bold m-0">
              معاينة الصورة المرفوعة واستخراج المرشحين ({images.length} صورة)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {images.length > 1 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {images.map((im, idx) => (
                <button
                  key={`${im.fileName}-${idx}`}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                    idx === activeIdx
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                  }`}
                >
                  {im.fileName}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-6 rounded-[18px] border border-[#e0e0e0] bg-[#f3f3f3] p-3 max-h-[380px] overflow-auto flex justify-center">
              {currentImg && (
                <img
                  src={currentImg.dataUrl}
                  alt={currentImg.fileName}
                  className="max-w-full h-auto rounded-[12px]"
                />
              )}
            </div>

            <div className="lg:col-span-6 space-y-2.5">
              <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] text-[#707070]">
                <strong className="text-[#141414] block mb-0.5 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>استخراج حر فوري من الصورة:</span>
                </strong>
                اكتب أو الصق كل مرشح في سطر (الاسم - الجوال - البريد - الوظيفة) وسيقوم المحرك بتقسيم الحقول وتنسيق وقت قدومه تلقائياً:
              </div>

              <textarea
                rows={8}
                value={rawTextLines}
                onChange={(e) => setRawTextLines(e.target.value)}
                placeholder={
                  'أحمد محمد السليم - 0551234567 - ahmed@kas.sa - محاسب\nسارة القحطاني - 0509876543 - أخصائية موارد بشرية'
                }
                className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs leading-relaxed text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />

              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#141414]">
                  المرشحون المكتشفون جاهزون للجدولة: {liveParsed.rowCount}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-1.5 rounded-full bg-[#f3f3f3] text-[#141414] font-bold cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={liveParsed.rowCount === 0}
                    className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-[#141414] text-[#ffffff] font-bold cursor-pointer disabled:opacity-40"
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>إدراج وتنسيق الأوقات ({liveParsed.rowCount})</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

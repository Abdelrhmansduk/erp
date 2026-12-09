import React, { useMemo, useState } from 'react';
import { Send, X, CheckCircle2, Mail, Layers, ListOrdered } from 'lucide-react';
import {
  type HrInterviewCandidateRow,
  type HrInterviewStage,
  formatInterviewQualificationLabelAr,
} from '../../services/hrInterviewSchedulerEngine';
import {
  type ExecutiveHandoffOrderMode,
  type ExecutiveHandoffScope,
  type ExecuteExecutiveToHrHandoffResult,
  executeExecutiveToHrOrderedHandoff,
  getExecutiveHandoffScopeLabelAr,
  prepareOrderedExecutiveCandidatesForHr,
} from '../../services/executiveToHrInterviewHandoffService';

export interface ExecutiveToHrHandoffModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  executiveBatchId: string;
  executiveBatchTitle: string;
  activeStage: HrInterviewStage;
  filteredViewCandidates: HrInterviewCandidateRow[];
  selectedRowIds: ReadonlySet<string>;
  senderName: string;
  senderEmail: string;
  onHandoffSuccess?: (result: ExecuteExecutiveToHrHandoffResult) => void;
}

export const ExecutiveToHrHandoffModal: React.FC<ExecutiveToHrHandoffModalProps> = ({
  isOpen,
  onClose,
  companyId,
  executiveBatchId,
  executiveBatchTitle,
  activeStage,
  filteredViewCandidates,
  selectedRowIds,
  senderName,
  senderEmail,
  onHandoffSuccess,
}) => {
  const [scope, setScope] = useState<ExecutiveHandoffScope>(() =>
    selectedRowIds.size > 0 ? 'SELECTED_ROWS' : 'MATCH_ACTIVE_VIEW'
  );
  const [orderMode, setOrderMode] = useState<ExecutiveHandoffOrderMode>('keep_original');
  const [deliverToHrPortal, setDeliverToHrPortal] = useState<boolean>(true);
  const [deliverViaEmail, setDeliverViaEmail] = useState<boolean>(true);
  const [ccExecutiveOptional, setCcExecutiveOptional] = useState<boolean>(false);
  const [executiveNotes, setExecutiveNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewOrdered = useMemo(
    () =>
      prepareOrderedExecutiveCandidatesForHr({
        stageCandidates: activeStage.candidates,
        filteredViewCandidates,
        selectedRowIds,
        scope,
        orderMode,
      }),
    [activeStage.candidates, filteredViewCandidates, selectedRowIds, scope, orderMode]
  );

  if (!isOpen) return null;

  const handleConfirmSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!deliverToHrPortal && !deliverViaEmail) {
      setErrorMsg('يرجى تفعيل قناة إرسال واحدة على الأقل (التحويل داخل النظام أو الإرسال بالبريد).');
      return;
    }
    if (previewOrdered.length === 0) {
      setErrorMsg('لا يوجد مرشحون ضمن الفلتر/النطاق المحدد حالياً للإرسال.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await executeExecutiveToHrOrderedHandoff({
        companyId,
        executiveBatchId,
        executiveBatchTitle,
        executiveStage: activeStage,
        filteredViewCandidates,
        selectedRowIds,
        scope,
        orderMode,
        deliverToHrPortal,
        deliverViaEmail,
        ccExecutiveOptional,
        executiveNotes,
        senderName,
        senderEmail,
      });
      onHandoffSuccess?.(res);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال النتائج إلى قسم الموارد البشرية.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      dir="rtl"
    >
      <div className="w-full max-w-2xl rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="bg-[#141414] text-[#ffffff] p-5 flex items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#262626] border border-[#707070] text-[11px] font-bold">
              <ListOrdered className="w-3.5 h-3.5" />
              <span>إحالة اختيارية بنفس الترتيب المعتمد 100%</span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-[#ffffff] m-0">
              إرسال نتائج المقابلات إلى قسم الموارد البشرية (اختياري)
            </h3>
            <p className="text-xs text-[#adadad] m-0">
              تبقى بيانات وتقييمات قسم القيادة التنفيذية مستقلة ومعزولة، ويُرسل فقط ما تختاره هنا بنفس الترتيب الدقيق.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#262626] text-[#ffffff] inline-flex items-center justify-center hover:bg-[#3a3a3a] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirmSend} className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-[16px] bg-[#f3f3f3] border border-[#141414] text-xs font-bold text-[#141414]">
              {errorMsg}
            </div>
          )}

          {/* 1. Scope Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#141414] mb-1.5">
                ١. نطاق المرشحين المراد إرسالهم للـ HR
              </label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as ExecutiveHandoffScope)}
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 text-xs font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              >
                <option value="MATCH_ACTIVE_VIEW">
                  مطابق للفلتر النشط حالياً ({filteredViewCandidates.length} مرشح)
                </option>
                {selectedRowIds.size > 0 && (
                  <option value="SELECTED_ROWS">
                    المرشحون المحددون يدوياً فقط ({selectedRowIds.size} مرشح)
                  </option>
                )}
                <option value="QUALIFIED">المتأهلون فقط</option>
                <option value="QUALIFIED_AND_WAITLIST">المتأهلون + قائمة الاحتياط</option>
                <option value="WAITLIST">قائمة الاحتياط فقط</option>
                <option value="PENDING">قيد التقييم فقط</option>
                <option value="REJECTED">المستبعدون فقط</option>
                <option value="ALL_STAGE">كامل المرحلة بجميع الحالات ({activeStage.candidates.length})</option>
              </select>
            </div>

            {/* 2. Order Numbering Mode */}
            <div>
              <label className="block text-xs font-bold text-[#141414] mb-1.5">
                ٢. نمط أرقام الترتيب (مع حفظ نفس التسلسل 100%)
              </label>
              <select
                value={orderMode}
                onChange={(e) => setOrderMode(e.target.value as ExecutiveHandoffOrderMode)}
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 text-xs font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              >
                <option value="keep_original">
                  إبقاء نفس أرقام الترتيب الأصلية (مثال: 1، 16، 20...)
                </option>
                <option value="renumber_1_to_n">
                  ترقيم متسلسل نظيف (1، 2، 3...) بنفس الترتيب تماماً
                </option>
              </select>
            </div>
          </div>

          {/* 3. Delivery Channels */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#141414]">
              ٣. قنوات الإرسال الاختيارية لقسم الموارد البشرية
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-start gap-2.5 p-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={deliverToHrPortal}
                  onChange={(e) => setDeliverToHrPortal(e.target.checked)}
                  className="mt-0.5 accent-[#141414]"
                />
                <div>
                  <div className="font-bold text-[#141414] inline-flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5" />
                    <span>إدراج مباشر في شاشة معاينات الموارد البشرية</span>
                  </div>
                  <div className="text-[11px] text-[#707070] mt-0.5">
                    تصل كدفعة مستقلة جاهزة بنفس الترتيب والدرجات والسير الذاتية.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={deliverViaEmail}
                  onChange={(e) => setDeliverViaEmail(e.target.checked)}
                  className="mt-0.5 accent-[#141414]"
                />
                <div>
                  <div className="font-bold text-[#141414] inline-flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5" />
                    <span>إرسال بريد رسمي مرفق بـ Excel إلى HR@kas.sa</span>
                  </div>
                  <div className="text-[11px] text-[#707070] mt-0.5">
                    يُرسل من حسابك الموثق (@kas-erp.com) مرفقاً بشيت مرتب.
                  </div>
                </div>
              </label>
            </div>

            {deliverViaEmail && (
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold text-[#141414] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ccExecutiveOptional}
                  onChange={(e) => setCcExecutiveOptional(e.target.checked)}
                  className="accent-[#141414]"
                />
                <span>نسخة اختيارية للإدارة العليا (Khalid@kas.sa)</span>
              </label>
            )}
          </div>

          {/* 4. Live Exact-Order Preview */}
          <div className="rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#141414]">
              <span>
                معاينة الترتيب الفعلي الذي سيصل لقسم الموارد البشرية ({previewOrdered.length} مرشح)
              </span>
              <span className="text-[11px] text-[#707070]">
                {getExecutiveHandoffScopeLabelAr(scope)}
              </span>
            </div>
            {previewOrdered.length === 0 ? (
              <div className="text-xs text-[#707070] py-3 text-center">
                لا يوجد مرشحون في هذا النطاق.
              </div>
            ) : (
              <div className="max-h-36 overflow-y-auto rounded-[12px] bg-[#ffffff] border border-[#e0e0e0] divide-y divide-[#f0f0f0]">
                {previewOrdered.map((cand, idx) => (
                  <div
                    key={cand.id}
                    className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] font-mono text-[11px] font-bold shrink-0">
                        #{cand.orderIndex}
                      </span>
                      <span className="font-bold text-[#141414] truncate">
                        {cand.candidateName}
                      </span>
                      <span className="text-[11px] text-[#707070] truncate">
                        ({cand.jobTitle || 'مرشح'})
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {cand.evaluationScore !== undefined && (
                        <span className="font-mono text-[11px] font-bold text-[#141414]">
                          {cand.evaluationScore}%
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-bold text-[#141414]">
                        {formatInterviewQualificationLabelAr(cand.qualificationStatus)}
                      </span>
                      <span className="text-[10px] font-mono text-[#707070]">
                        تسلسل {idx + 1}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 5. Optional Executive Notes */}
          <div>
            <label className="block text-xs font-bold text-[#141414] mb-1">
              ملاحظات وتوجيهات للوارد البشرية (اختياري)
            </label>
            <input
              type="text"
              value={executiveNotes}
              onChange={(e) => setExecutiveNotes(e.target.value)}
              placeholder="مثال: يرجى استكمال إجراءات التعاقد حسب الأولوية والترتيب المرفق..."
              className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
            />
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-full bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer hover:bg-[#e0e0e0]"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSubmitting || previewOrdered.length === 0}
              className="px-5 py-2.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#262626] disabled:opacity-50"
            >
              {isSubmitting ? (
                <span>جارٍ إرسال النتائج بنفس الترتيب...</span>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>تأكيد إرسال ({previewOrdered.length}) مرشح لقسم الموارد البشرية</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

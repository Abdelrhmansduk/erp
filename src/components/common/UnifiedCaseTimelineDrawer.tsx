import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Clock,
  Send,
  CheckCircle2,
  ArrowLeftRight,
  Search,
  Layers,
  UserCheck,
  Building2,
} from 'lucide-react';
import {
  interDepartmentHandoffService,
  HANDOFF_DEPARTMENTS,
  ORDERED_HANDOFF_DEPARTMENTS,
  OPEN_CASE_TIMELINE_EVENT,
  HANDOFF_UPDATED_EVENT,
  mapAuthDepartmentToHandoffKey,
  type HandoffDepartmentKey,
  type HandoffPriority,
  type OpenCaseTimelineDetail,
  type UnifiedCaseSnapshot,
} from '../../services/interDepartmentHandoffService';
import { authService, resolveDepartmentAndCompany } from '../../services/authService';
import { useAppStore } from '../../stores/appStore';

export const UnifiedCaseTimelineDrawer: React.FC = () => {
  const { activeCompanyId, addNotification } = useAppStore();
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [lookupInput, setLookupInput] = useState<string>('');
  const [activeDetail, setActiveDetail] = useState<OpenCaseTimelineDetail | null>(null);
  const [snapshot, setSnapshot] = useState<UnifiedCaseSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const currentUser = authService.getCurrentUser();
  const resolvedScope = resolveDepartmentAndCompany(
    currentUser?.email || 'a.alkinani.acc@kas.sa',
    currentUser?.role,
    currentUser?.company_id,
    currentUser?.department_id
  );
  const defaultAuthorDept = mapAuthDepartmentToHandoffKey(resolvedScope.departmentId);

  const [authorDepartment, setAuthorDepartment] = useState<HandoffDepartmentKey>(
    defaultAuthorDept === 'all' ? 'contracting_musaned' : defaultAuthorDept
  );
  const [targetDepartment, setTargetDepartment] = useState<HandoffDepartmentKey>('external_dispatch');
  const [noteText, setNoteText] = useState<string>('');
  const [sendAsHandoff, setSendAsHandoff] = useState<boolean>(true);
  const [priority, setPriority] = useState<HandoffPriority>('normal');

  const loadSnapshot = useCallback(
    async (detail: OpenCaseTimelineDetail) => {
      if (!detail.caseReference.trim()) return;
      setIsLoading(true);
      try {
        const result = await interDepartmentHandoffService.buildUnifiedCaseTimeline({
          caseReference: detail.caseReference,
          companyId: detail.companyId || activeCompanyId,
          fallbackClientName: detail.clientName,
          fallbackWorkerName: detail.workerName,
          fallbackStage: detail.currentStage,
        });
        setSnapshot(result);
      } finally {
        setIsLoading(false);
      }
    },
    [activeCompanyId]
  );

  useEffect(() => {
    const handleOpen = (e: Event) => {
      const detail = (e as CustomEvent<OpenCaseTimelineDetail>).detail;
      if (!detail || !detail.caseReference) return;
      setActiveDetail(detail);
      setLookupInput(detail.caseReference);
      setIsOpen(true);
      void loadSnapshot(detail);
    };

    const handleRefresh = () => {
      if (isOpen && activeDetail) {
        void loadSnapshot(activeDetail);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };

    window.addEventListener(OPEN_CASE_TIMELINE_EVENT, handleOpen);
    window.addEventListener(HANDOFF_UPDATED_EVENT, handleRefresh);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener(OPEN_CASE_TIMELINE_EVENT, handleOpen);
      window.removeEventListener(HANDOFF_UPDATED_EVENT, handleRefresh);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, activeDetail, loadSnapshot]);

  const handleSearchCase = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = lookupInput.trim();
    if (!clean) return;
    const nextDetail: OpenCaseTimelineDetail = {
      caseReference: clean,
      companyId: activeDetail?.companyId || activeCompanyId,
    };
    setActiveDetail(nextDetail);
    void loadSnapshot(nextDetail);
  };

  const handleClaimHandoff = async (handoffId: string) => {
    const actor = currentUser?.full_name || 'موظف القسم المستلم';
    await interDepartmentHandoffService.claimAndStartHandoff({
      handoffId,
      actorName: actor,
    });
    addNotification({
      title: 'استلام المعاملة وبدء التنفيذ',
      message: `تم توثيق استلام المعاملة (${snapshot?.caseReference || ''}) في التايم لاين المشترك.`,
      type: 'success',
    });
    if (activeDetail) await loadSnapshot(activeDetail);
  };

  const handleCompleteHandoff = async (handoffId: string) => {
    const actor = currentUser?.full_name || 'موظف القسم';
    await interDepartmentHandoffService.completeHandoff({
      handoffId,
      actorName: actor,
    });
    addNotification({
      title: 'إتمام مهمة القسم',
      message: `تم إقفال مهمة التسليم للمعاملة (${snapshot?.caseReference || ''}) بنجاح.`,
      type: 'success',
    });
    if (activeDetail) await loadSnapshot(activeDetail);
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot || !noteText.trim()) return;

    const actor = currentUser?.full_name || HANDOFF_DEPARTMENTS[authorDepartment].shortLabelAr;
    await interDepartmentHandoffService.addCaseInternalNote({
      companyId: snapshot.companyId,
      caseReference: snapshot.caseReference,
      clientName: snapshot.clientName,
      workerName: snapshot.workerName,
      stageLabel: snapshot.currentStage,
      authorName: actor,
      authorDepartment,
      targetDepartment,
      messageAr: noteText.trim(),
      createHandoffPing: sendAsHandoff,
      priority,
    });

    setNoteText('');
    addNotification({
      title: sendAsHandoff ? 'تحويل مهمة وملاحظة للقسم المستهدف' : 'إضافة ملاحظة في التايم لاين المشترك',
      message: `تم توثيق الملاحظة للمعاملة (${snapshot.caseReference}) وإشعار (${HANDOFF_DEPARTMENTS[targetDepartment].shortLabelAr}).`,
      type: 'info',
    });
    if (activeDetail) await loadSnapshot(activeDetail);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[2250] bg-[#141414]/60 flex justify-end animate-fade-in"
      dir="rtl"
      onClick={() => setIsOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="التايم لاين المشترك للمعاملة بين الأقسام"
    >
      <div
        className="w-full max-w-2xl h-full bg-[#ffffff] border-r border-[#e0e0e0] rounded-r-[24px] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        data-no-dyn-enhancer="true"
      >
        {/* Top Drawer Header */}
        <div className="p-4 sm:p-5 bg-[#ffffff] border-b border-[#e0e0e0] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center text-[#141414] shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-[#141414] m-0 truncate">
                  التايم لاين المشترك للمعاملة بين الأقسام
                </h2>
                {snapshot && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-mono font-bold">
                    {snapshot.caseReference}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#707070] m-0 mt-0.5 truncate">
                سجل موحد يربط المبيعات، مساند، التفويج، الإيواء، الضمان، والمالية في نافذة واحدة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="w-9 h-9 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] flex items-center justify-center cursor-pointer shrink-0"
            aria-label="إغلاق التايم لاين"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Case Switcher & Metadata Summary */}
        <div className="px-4 sm:px-5 py-3 bg-[#f3f3f3] border-b border-[#e0e0e0] space-y-2.5 shrink-0">
          <form onSubmit={handleSearchCase} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#707070] absolute right-3.5 top-2.5" />
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="أدخل رقم العقد أو رقم مساند للعرض الفوري..."
                className="w-full bg-[#ffffff] rounded-[16px] pr-9 pl-3 py-1.5 text-xs font-mono text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer shrink-0"
            >
              عرض الملف
            </button>
          </form>

          {snapshot && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] font-semibold">
                    العميل: {snapshot.clientName}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] font-semibold">
                    العاملة: {snapshot.workerName}
                  </span>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] font-bold">
                  المرحلة: {snapshot.currentStage}
                </span>
              </div>

              {/* 6-Department Footprint Strip */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 pt-0.5">
                {ORDERED_HANDOFF_DEPARTMENTS.map((dept) => {
                  const touched = snapshot.touchedDepartments.includes(dept.key);
                  return (
                    <div
                      key={dept.key}
                      className={`px-2 py-1.5 rounded-[12px] border text-center text-[11px] font-bold truncate ${
                        touched
                          ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                          : 'bg-[#ffffff] text-[#707070] border-[#e0e0e0]'
                      }`}
                      title={dept.labelAr}
                    >
                      {dept.code} {dept.shortLabelAr}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Scrollable Timeline & Active Handoffs Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#ffffff]">
          {isLoading ? (
            <div className="p-8 text-center text-xs text-[#707070]">
              جاري تجميع سجل المعاملة الموحد من جميع الأقسام...
            </div>
          ) : !snapshot ? (
            <div className="p-8 text-center text-xs text-[#707070]">
              اختر عقداً أو أدخل رقمه أعلاه لعرض التايم لاين المشترك بين الأقسام.
            </div>
          ) : (
            <>
              {/* Active Pending Handoffs for this Case */}
              {snapshot.activeHandoffs.length > 0 && (
                <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-[#141414]">
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      <span>مهام تسليم نشطة بين الأقسام ({snapshot.activeHandoffs.length})</span>
                    </span>
                    <span className="text-[11px] font-mono text-[#707070]">بانتظار إجراء القسم المستلم</span>
                  </div>

                  {snapshot.activeHandoffs.map((h) => (
                    <div
                      key={h.id}
                      className="p-3 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                          <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-bold text-[#141414]">
                            {HANDOFF_DEPARTMENTS[h.from_department].shortLabelAr} {'->'}{' '}
                            {HANDOFF_DEPARTMENTS[h.to_department].shortLabelAr}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] font-mono text-[10px]">
                            {h.status === 'PENDING_RECEIPT' ? 'بانتظار الاستلام' : `قيد التنفيذ (${h.claimed_by || ''})`}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-[#141414] m-0">{h.action_required_ar}</p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {h.status === 'PENDING_RECEIPT' ? (
                          <button
                            type="button"
                            onClick={() => void handleClaimHandoff(h.id)}
                            className="px-3 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>استلام وبدء التنفيذ</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleCompleteHandoff(h.id)}
                            className="px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>توثيق الإنجاز</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Chronological Entries */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-[#707070]">
                  <span className="font-bold text-[#141414]">
                    السجل الزمني الموحد للأقسام ({snapshot.entries.length} حدث موثق)
                  </span>
                  <span>الأحدث أولاً</span>
                </div>

                {snapshot.entries.length === 0 ? (
                  <div className="p-6 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-center text-xs text-[#707070]">
                    لا توجد أحداث مسجلة بعد لهذا الرقم. يمكنك إرسال أول ملاحظة أو توجيه لقسم آخر أدناه.
                  </div>
                ) : (
                  <div className="relative pr-4 border-r-2 border-[#e0e0e0] space-y-3">
                    {snapshot.entries.map((entry) => {
                      const deptInfo = HANDOFF_DEPARTMENTS[entry.department];
                      const targetInfo = entry.target_department
                        ? HANDOFF_DEPARTMENTS[entry.target_department]
                        : null;
                      const formattedDate = new Date(entry.created_at).toLocaleString('ar-SA', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      });

                      return (
                        <div
                          key={entry.id}
                          className="relative p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1.5"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full bg-[#141414] border-2 border-[#ffffff] absolute -right-[22px] top-4"
                            aria-hidden="true"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10.5px] font-bold">
                                {deptInfo.shortLabelAr}
                                {targetInfo ? ` -> ${targetInfo.shortLabelAr}` : ''}
                              </span>
                              {entry.reference_badge && (
                                <span className="px-2 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] text-[10.5px] font-mono font-semibold">
                                  {entry.reference_badge}
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-[#707070] inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formattedDate}
                            </span>
                          </div>

                          <h4 className="text-xs font-bold text-[#141414] m-0">{entry.title_ar}</h4>
                          <p className="text-xs text-[#262626] m-0 leading-relaxed">{entry.description_ar}</p>
                          <div className="text-[11px] text-[#707070] pt-0.5 flex items-center gap-1.5">
                            <Building2 className="w-3 h-3" />
                            <span>بواسطة: {entry.actor_name}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Bottom Note & Cross-Department Handoff Composer */}
        {snapshot && (
          <form
            onSubmit={handleSubmitNote}
            className="p-4 bg-[#f3f3f3] border-t border-[#e0e0e0] space-y-2.5 shrink-0"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-[#141414] mb-1">من قسم:</label>
                <select
                  value={authorDepartment}
                  onChange={(e) => setAuthorDepartment(e.target.value as HandoffDepartmentKey)}
                  className="w-full bg-[#ffffff] rounded-[16px] px-3 py-1.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  {ORDERED_HANDOFF_DEPARTMENTS.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.shortLabelAr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#141414] mb-1">توجيه إلى قسم:</label>
                <select
                  value={targetDepartment}
                  onChange={(e) => setTargetDepartment(e.target.value as HandoffDepartmentKey)}
                  className="w-full bg-[#ffffff] rounded-[16px] px-3 py-1.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  {ORDERED_HANDOFF_DEPARTMENTS.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.shortLabelAr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#141414] mb-1">الأولوية:</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as HandoffPriority)}
                  className="w-full bg-[#ffffff] rounded-[16px] px-3 py-1.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  <option value="normal">اعتيادي</option>
                  <option value="urgent">عاجل اليوم</option>
                  <option value="critical">حرج وفوري</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                required
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="اكتب ملاحظة مشتركة أو إجراءً مطلوباً من القسم المستهدف..."
                className="flex-1 bg-[#ffffff] rounded-[16px] px-3.5 py-2 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sendAsHandoff ? 'إرسال وتسليم' : 'حفظ الملاحظة'}</span>
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-[#141414] cursor-pointer">
              <input
                type="checkbox"
                checked={sendAsHandoff}
                onChange={(e) => setSendAsHandoff(e.target.checked)}
                className="accent-[#141414]"
              />
              <span>إدراج فوري في صندوق التسليم الموحد للقسم المستهدف للمتابعة والاستلام</span>
            </label>
          </form>
        )}
      </div>
    </div>
  );
};

import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeftRight,
  UserCheck,
  CheckCircle2,
  Layers,
  Plus,
  X,
  ExternalLink,
} from 'lucide-react';
import {
  interDepartmentHandoffService,
  HANDOFF_DEPARTMENTS,
  ORDERED_HANDOFF_DEPARTMENTS,
  HANDOFF_UPDATED_EVENT,
  openUnifiedCaseTimelineDrawer,
  mapAuthDepartmentToHandoffKey,
  type HandoffDepartmentKey,
  type HandoffPriority,
  type HandoffQueueItem,
} from '../../services/interDepartmentHandoffService';
import type { RecruitmentUiStage } from '../../services/musanedLifecycleEngine';
import { authService, resolveDepartmentAndCompany } from '../../services/authService';
import { useAppStore } from '../../stores/appStore';

interface FallbackContractSummary {
  id: string;
  company_id?: string;
  contract_number: string;
  client_name: string;
  maid_name?: string;
  stage: RecruitmentUiStage;
  created_at?: string;
}

interface InterDepartmentHandoffInboxProps {
  variant: 'header-pill' | 'inline-strip';
  contracts?: FallbackContractSummary[];
  onNavigate?: (tab: string, title: string) => void;
}

export const InterDepartmentHandoffInbox: React.FC<InterDepartmentHandoffInboxProps> = ({
  variant,
  contracts,
  onNavigate,
}) => {
  const { activeCompanyId, addNotification } = useAppStore();
  const currentUser = authService.getCurrentUser();
  const resolvedScope = resolveDepartmentAndCompany(
    currentUser?.email || 'a.alkinani.acc@kas.sa',
    currentUser?.role,
    currentUser?.company_id,
    currentUser?.department_id
  );
  const myDefaultDept = mapAuthDepartmentToHandoffKey(resolvedScope.departmentId);

  const [selectedDept, setSelectedDept] = useState<HandoffDepartmentKey | 'all'>('all');
  const [items, setItems] = useState<HandoffQueueItem[]>([]);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [showNewHandoffForm, setShowNewHandoffForm] = useState<boolean>(false);

  // Quick Handoff Form State
  const [caseRefInput, setCaseRefInput] = useState<string>('');
  const [clientNameInput, setClientNameInput] = useState<string>('');
  const [fromDeptInput, setFromDeptInput] = useState<HandoffDepartmentKey>(
    myDefaultDept === 'all' ? 'contracting_musaned' : myDefaultDept
  );
  const [toDeptInput, setToDeptInput] = useState<HandoffDepartmentKey>('external_dispatch');
  const [actionInput, setActionInput] = useState<string>('');
  const [priorityInput, setPriorityInput] = useState<HandoffPriority>('normal');

  const refreshItems = useCallback(async () => {
    const list = await interDepartmentHandoffService.listHandoffs({
      companyId: activeCompanyId,
      toDepartment: selectedDept,
      includeCompleted: false,
      fallbackContracts: contracts,
    });
    setItems(list);
  }, [activeCompanyId, selectedDept, contracts]);

  useEffect(() => {
    void refreshItems();
  }, [refreshItems]);

  useEffect(() => {
    const handleSync = () => {
      void refreshItems();
    };
    window.addEventListener(HANDOFF_UPDATED_EVENT, handleSync);
    return () => window.removeEventListener(HANDOFF_UPDATED_EVENT, handleSync);
  }, [refreshItems]);

  const pendingCount = items.filter((i) => i.status === 'PENDING_RECEIPT').length;

  const navigateToTarget = (tab: string, title: string) => {
    if (onNavigate) {
      onNavigate(tab, title);
      return;
    }
    window.dispatchEvent(
      new CustomEvent('alsulaim_navigate', {
        detail: { tab, title },
      })
    );
  };

  const handleClaim = async (item: HandoffQueueItem, jumpToDepartmentScreen: boolean) => {
    const actor = currentUser?.full_name || HANDOFF_DEPARTMENTS[item.to_department].shortLabelAr;
    await interDepartmentHandoffService.claimAndStartHandoff({
      handoffId: item.id,
      actorName: actor,
    });
    addNotification({
      title: 'استلام المعاملة وبدء التنفيذ',
      message: `تم استلام العقد (${item.case_reference}) في (${HANDOFF_DEPARTMENTS[item.to_department].shortLabelAr}).`,
      type: 'success',
    });
    await refreshItems();

    if (jumpToDepartmentScreen) {
      setIsModalOpen(false);
      navigateToTarget(item.target_tab, item.target_tab_title_ar);
    }
  };

  const handleComplete = async (item: HandoffQueueItem) => {
    const actor = currentUser?.full_name || HANDOFF_DEPARTMENTS[item.to_department].shortLabelAr;
    await interDepartmentHandoffService.completeHandoff({
      handoffId: item.id,
      actorName: actor,
    });
    addNotification({
      title: 'إقفال مهمة التسليم بين الأقسام',
      message: `تم توثيق إنجاز المهمة للعقد (${item.case_reference}) في التايم لاين المشترك.`,
      type: 'info',
    });
    await refreshItems();
  };

  const handleCreateQuickHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseRefInput.trim() || !actionInput.trim()) return;

    const actor = currentUser?.full_name || HANDOFF_DEPARTMENTS[fromDeptInput].shortLabelAr;
    await interDepartmentHandoffService.createHandoff({
      companyId: activeCompanyId,
      caseReference: caseRefInput.trim(),
      clientName: clientNameInput.trim() || 'عميل الاستقدام',
      fromDepartment: fromDeptInput,
      toDepartment: toDeptInput,
      actionRequiredAr: actionInput.trim(),
      priority: priorityInput,
      createdBy: actor,
    });

    setCaseRefInput('');
    setClientNameInput('');
    setActionInput('');
    setShowNewHandoffForm(false);
    addNotification({
      title: 'إرسال تسليم جديد بين الأقسام',
      message: `تم تحويل المعاملة إلى (${HANDOFF_DEPARTMENTS[toDeptInput].shortLabelAr}) وتحديث التايم لاين المشترك.`,
      type: 'success',
    });
    await refreshItems();
  };

  const renderDepartmentPills = () => (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
      <button
        type="button"
        onClick={() => setSelectedDept('all')}
        className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors shrink-0 cursor-pointer ${
          selectedDept === 'all'
            ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
            : 'bg-[#f3f3f3] text-[#707070] border-[#e0e0e0] hover:text-[#141414]'
        }`}
      >
        كل الأقسام ({items.length})
      </button>
      {ORDERED_HANDOFF_DEPARTMENTS.map((dept) => {
        const active = selectedDept === dept.key;
        return (
          <button
            key={dept.key}
            type="button"
            onClick={() => setSelectedDept(dept.key)}
            className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors shrink-0 cursor-pointer ${
              active
                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                : 'bg-[#f3f3f3] text-[#707070] border-[#e0e0e0] hover:text-[#141414]'
            }`}
          >
            {dept.shortLabelAr}
          </button>
        );
      })}
    </div>
  );

  const renderQuickForm = () =>
    showNewHandoffForm && (
      <form
        onSubmit={handleCreateQuickHandoff}
        className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2.5 text-xs"
      >
        <div className="flex items-center justify-between">
          <span className="font-bold text-[#141414]">تحويل معاملة فوري لقسم آخر</span>
          <button
            type="button"
            onClick={() => setShowNewHandoffForm(false)}
            className="text-[#707070] hover:text-[#141414] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            type="text"
            required
            value={caseRefInput}
            onChange={(e) => setCaseRefInput(e.target.value)}
            placeholder="رقم العقد / المعاملة *"
            className="bg-[#ffffff] rounded-[16px] px-3 py-1.5 font-mono text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
          />
          <input
            type="text"
            value={clientNameInput}
            onChange={(e) => setClientNameInput(e.target.value)}
            placeholder="اسم العميل (اختياري)"
            className="bg-[#ffffff] rounded-[16px] px-3 py-1.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
          />
          <select
            value={fromDeptInput}
            onChange={(e) => setFromDeptInput(e.target.value as HandoffDepartmentKey)}
            className="bg-[#ffffff] rounded-[16px] px-3 py-1.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
          >
            {ORDERED_HANDOFF_DEPARTMENTS.map((d) => (
              <option key={d.key} value={d.key}>
                من: {d.shortLabelAr}
              </option>
            ))}
          </select>
          <select
            value={toDeptInput}
            onChange={(e) => setToDeptInput(e.target.value as HandoffDepartmentKey)}
            className="bg-[#ffffff] rounded-[16px] px-3 py-1.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
          >
            {ORDERED_HANDOFF_DEPARTMENTS.map((d) => (
              <option key={d.key} value={d.key}>
                إلى: {d.shortLabelAr}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            required
            value={actionInput}
            onChange={(e) => setActionInput(e.target.value)}
            placeholder="الإجراء المطلوب من القسم المستلم *"
            className="flex-1 min-w-[200px] bg-[#ffffff] rounded-[16px] px-3 py-1.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
          />
          <select
            value={priorityInput}
            onChange={(e) => setPriorityInput(e.target.value as HandoffPriority)}
            className="bg-[#ffffff] rounded-[16px] px-3 py-1.5 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
          >
            <option value="normal">أولوية اعتيادية</option>
            <option value="urgent">عاجل اليوم</option>
            <option value="critical">حرج وفوري</option>
          </select>
          <button
            type="submit"
            className="px-4 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer"
          >
            إرسال التسليم
          </button>
        </div>
      </form>
    );

  const renderHandoffRow = (item: HandoffQueueItem, allowJump: boolean) => {
    const fromDept = HANDOFF_DEPARTMENTS[item.from_department];
    const toDept = HANDOFF_DEPARTMENTS[item.to_department];
    const priorityLabel =
      item.priority === 'critical' ? 'حرج' : item.priority === 'urgent' ? 'عاجل' : 'اعتيادي';

    return (
      <div
        key={item.id}
        className="p-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2.5"
      >
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
            <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] font-mono font-bold">
              {item.case_reference}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] font-bold text-[#141414]">
              {fromDept.shortLabelAr} {'->'} {toDept.shortLabelAr}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#707070] font-semibold">
              {priorityLabel}
            </span>
            {item.status === 'IN_PROGRESS' && (
              <span className="px-2 py-0.5 rounded-full bg-[#ffffff] border border-[#141414] text-[#141414] font-bold">
                استلمها: {item.claimed_by}
              </span>
            )}
          </div>
          <div className="text-xs font-bold text-[#141414]">
            {item.client_name}
            {item.worker_name ? ` — ${item.worker_name}` : ''}
          </div>
          <p className="text-xs text-[#707070] m-0">{item.action_required_ar}</p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          {item.status === 'PENDING_RECEIPT' ? (
            <button
              type="button"
              onClick={() => void handleClaim(item, allowJump)}
              className="px-3 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>استلام وبدء التنفيذ</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleComplete(item)}
              className="px-3 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>إتمام التسليم</span>
            </button>
          )}

          {allowJump && (
            <button
              type="button"
              onClick={() => {
                setIsModalOpen(false);
                navigateToTarget(item.target_tab, item.target_tab_title_ar);
              }}
              className="px-2.5 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              title={`الانتقال إلى ${item.target_tab_title_ar}`}
            >
              <ExternalLink className="w-3 h-3" />
              <span>فتح القسم</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setIsModalOpen(false);
              openUnifiedCaseTimelineDrawer({
                caseReference: item.case_reference,
                companyId: item.company_id,
                clientName: item.client_name,
                workerName: item.worker_name,
                currentStage: item.stage_label,
              });
            }}
            className="px-2.5 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            title="فتح التايم لاين المشترك للمعاملة"
          >
            <Layers className="w-3 h-3" />
            <span>التايم لاين</span>
          </button>
        </div>
      </div>
    );
  };

  if (variant === 'header-pill') {
    return (
      <>
        <button
          type="button"
          data-slot="header-handoff-inbox-btn"
          data-no-dyn-enhancer="true"
          onClick={() => {
            void refreshItems();
            setIsModalOpen(true);
          }}
          className="hidden sm:inline-flex h-9 px-3 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] items-center gap-1.5 text-[#141414] text-xs font-bold transition-colors shrink-0 cursor-pointer relative"
          title="صندوق التسليم الموحد للمعاملات بين الأقسام"
          aria-label="صندوق التسليم الموحد بين الأقسام"
        >
          <ArrowLeftRight className="w-3.5 h-3.5 text-[#141414] shrink-0" />
          <span className="hidden xl:inline">تسليم الأقسام</span>
          {pendingCount > 0 && (
            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-bold font-mono flex items-center justify-center leading-none">
              {pendingCount > 99 ? '99+' : pendingCount}
            </span>
          )}
        </button>

        {isModalOpen && (
          <div
            className="fixed inset-0 z-[2240] bg-[#141414]/60 flex items-center justify-center p-3 sm:p-6"
            dir="rtl"
            onClick={() => setIsModalOpen(false)}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="w-full max-w-4xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] max-h-[88vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
              data-no-dyn-enhancer="true"
            >
              <div className="p-4 sm:p-5 border-b border-[#e0e0e0] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-[12px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center text-[#141414]">
                    <ArrowLeftRight className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-[#141414] m-0">
                      صندوق التسليم الموحد للمعاملات بين الأقسام
                    </h3>
                    <p className="text-xs text-[#707070] m-0">
                      استلم المعاملات المحولة لقسمك بنقرة واحدة أو افتح التايم لاين المشترك لأي عقد
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewHandoffForm((prev) => !prev)}
                    className="px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>تحويل معاملة لقسم</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="w-8 h-8 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="px-4 sm:px-5 py-3 bg-[#ffffff] border-b border-[#e0e0e0] space-y-3 shrink-0">
                {renderDepartmentPills()}
                {renderQuickForm()}
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-2.5 bg-[#ffffff]">
                {items.length === 0 ? (
                  <div className="p-8 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-center text-xs text-[#707070]">
                    لا توجد معاملات معلقة للاستلام في هذا القسم حالياً. يمكنك إرسال تحويل جديد من الزر العلوي.
                  </div>
                ) : (
                  items.map((item) => renderHandoffRow(item, true))
                )}
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  // Inline-strip variant inside operational pages (e.g. RecruitmentContractsPage)
  const previewItems = items.slice(0, 3);

  return (
    <div
      className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-4 sm:p-5 space-y-3"
      data-no-dyn-enhancer="true"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-[12px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center text-[#141414]">
            <ArrowLeftRight className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-[#141414] m-0">
                صندوق التسليم الموحد بين الأقسام
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-mono font-bold">
                بانتظار الاستلام: {pendingCount}
              </span>
            </div>
            <p className="text-xs text-[#707070] m-0">
              المعاملات المحولة بين المبيعات، مساند، التفويج، الإيواء، الضمان، والمالية بدون ازدواجية إدخال
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowNewHandoffForm((prev) => !prev)}
            className="px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>تحويل معاملة لقسم آخر</span>
          </button>
        </div>
      </div>

      {renderDepartmentPills()}
      {renderQuickForm()}

      {previewItems.length === 0 ? (
        <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] text-xs text-[#707070] text-center">
          جميع المعاملات المحولة لهذا القسم مستلمة ومحدثة حالياً.
        </div>
      ) : (
        <div className="space-y-2">{previewItems.map((item) => renderHandoffRow(item, false))}</div>
      )}
    </div>
  );
};

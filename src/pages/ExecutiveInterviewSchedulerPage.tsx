import React, { useEffect, useState } from 'react';
import { ShieldCheck, Send, CheckCircle2, History } from 'lucide-react';
import { HrInterviewScheduleHub } from '../components/hr/HrInterviewScheduleHub';
import { authService } from '../services/authService';
import { canAccessExecutiveInterviews } from '../config/executiveAnalyticsAccess';
import { useAppStore } from '../stores/appStore';
import {
  type ExecutiveToHrHandoffRecord,
  getExecutiveHandoffScopeLabelAr,
  loadExecutiveToHrHandoffs,
} from '../services/executiveToHrInterviewHandoffService';

export const ExecutiveInterviewSchedulerPage: React.FC = () => {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const currentUser = authService.getCurrentUser();
  const isAuthorized = canAccessExecutiveInterviews(currentUser?.email);
  const [handoffHistory, setHandoffHistory] = useState<ExecutiveToHrHandoffRecord[]>([]);
  const [showHistory, setShowHistory] = useState<boolean>(false);

  const reloadHistory = async () => {
    const rows = await loadExecutiveToHrHandoffs();
    setHandoffHistory(rows);
  };

  useEffect(() => {
    if (isAuthorized) {
      void reloadHistory();
    }
  }, [isAuthorized]);

  if (!isAuthorized) {
    return (
      <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-10 text-center space-y-2" dir="rtl">
        <div className="text-base font-bold text-[#141414]">
          قسم خاص بالقيادة التنفيذية والتطوير (الشيخ خالد السليم • أ. ناصر الشتوي • المستشار هاني السليم)
        </div>
        <p className="text-xs text-[#707070] m-0">
          هذا القسم معزول ومستقل عن الموارد البشرية ولا يُتاح إلا لحسابات القيادة التنفيذية المصرح لها.
        </p>
      </div>
    );
  }

  const resolvedCompanyId =
    activeCompanyId && activeCompanyId !== 'all' ? activeCompanyId : 'SAF';

  return (
    <div className="space-y-5" dir="rtl">
      {/* Executive Isolation & Handoff Log Strip */}
      <div className="rounded-[24px] bg-[#141414] text-[#ffffff] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-3 py-0.5 rounded-full bg-[#ffffff] text-[#141414] text-[11px] font-bold inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>نظام مستقل ومعزول عن الموارد البشرية</span>
            </span>
            <span className="px-3 py-0.5 rounded-full bg-[#262626] border border-[#707070] text-[11px] font-bold">
              الشيخ خالد السليم • أ. ناصر الشتوي • المستشار هاني السليم
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-[#ffffff] m-0">
            منظومة رفع وتقييم المقابلات التنفيذية وإحالة النتائج الاختيارية.
          </h1>
          <p className="text-xs text-[#adadad] m-0">
            ارفع شيتات المرشحين والسير الذاتية وقيّمهم بمعزل تام عن الـ HR، وعند الرغبة يمكنك إرسال النتائج المعتمدة إلى قسم الموارد البشرية بنفس الترتيب بضغطة زر.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void reloadHistory();
            setShowHistory((v) => !v);
          }}
          className="px-4 py-2 rounded-full bg-[#262626] hover:bg-[#3a3a3a] border border-[#707070] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <History className="w-3.5 h-3.5" />
          <span>سجل الإحالات المرسلة للـ HR ({handoffHistory.length})</span>
        </button>
      </div>

      {showHistory && (
        <div className="rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#141414] m-0">
              سجل نتائج المقابلات التي أُحيلت اختيارياً إلى قسم الموارد البشرية
            </h3>
            <span className="text-xs text-[#707070]">{handoffHistory.length} إحالة موثقة</span>
          </div>

          {handoffHistory.length === 0 ? (
            <div className="rounded-[16px] bg-[#f3f3f3] p-6 text-center text-xs text-[#707070]">
              لم يتم إرسال أي نتائج إلى قسم الموارد البشرية بعد؛ جميع القوائم أدناه محفوظة حصرياً داخل قسم القيادة التنفيذية.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414]">
                    <th className="p-2.5 font-bold">المرجع</th>
                    <th className="p-2.5 font-bold">الدفعة والمرحلة</th>
                    <th className="p-2.5 font-bold">النطاق المُرسل</th>
                    <th className="p-2.5 font-bold">العدد والترتيب</th>
                    <th className="p-2.5 font-bold">المُحيل</th>
                    <th className="p-2.5 font-bold">القنوات</th>
                    <th className="p-2.5 font-bold">التاريخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0]">
                  {handoffHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="p-2.5 font-mono font-bold">{h.reference_no}</td>
                      <td className="p-2.5 font-bold">
                        {h.executive_batch_title}
                        <span className="block text-[11px] text-[#707070] font-normal">
                          {h.executive_stage_name}
                        </span>
                      </td>
                      <td className="p-2.5">
                        {getExecutiveHandoffScopeLabelAr(h.status_scope)}
                      </td>
                      <td className="p-2.5">
                        <span className="font-bold">{h.candidates_count} مرشح</span>
                        <span className="block text-[10px] text-[#707070]">
                          {h.order_mode === 'keep_original'
                            ? 'بنفس أرقام الترتيب الأصلية'
                            : 'ترقيم متسلسل 1..N بنفس الترتيب'}
                        </span>
                      </td>
                      <td className="p-2.5">{h.sent_by_name}</td>
                      <td className="p-2.5">
                        <div className="inline-flex items-center gap-1.5 flex-wrap">
                          {h.delivered_to_hr_portal && (
                            <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>شاشة الـ HR</span>
                            </span>
                          )}
                          {h.delivered_via_email && (
                            <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[10px] font-bold inline-flex items-center gap-1">
                              <Send className="w-3 h-3" />
                              <span>بريد + Excel</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-2.5 font-mono text-[11px] text-[#707070]">
                        {new Date(h.created_at).toLocaleString('ar-SA')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <HrInterviewScheduleHub
        companyId={resolvedCompanyId}
        companyName="مجموعة خالد السليم القابضة — القيادة التنفيذية والتطوير"
        isGroupScope={activeCompanyId === 'all' || !activeCompanyId}
        workspaceScope="executive"
      />
    </div>
  );
};

export default ExecutiveInterviewSchedulerPage;

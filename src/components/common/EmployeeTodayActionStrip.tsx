import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  ArrowUpLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coffee,
  Fingerprint,
  Link2,
  Truck,
  Zap,
} from 'lucide-react';
import { authService } from '../../services/authService';
import { isKhalidAnalyticsOnlyUser } from '../../config/executiveAnalyticsAccess';
import { hasCompletedSessionCheckIn } from '../../services/biometricAttendanceGateService';
import { employeeMonitoringService } from '../../services/employeeMonitoringService';
import {
  computeEmployeeActionsNow,
  EMPLOYEE_UX_UPDATED_EVENT,
  getTodayQuickPulse,
  isGoogleBindingPromptSnoozed,
  setTodayQuickPulse,
  snoozeGoogleBindingPrompt,
  type EmployeeActionNowItem,
  type QuickPulseLevel,
} from '../../services/employeeExperienceEngine';
import { OPEN_QUICK_HOSPITALITY_EVENT } from '../hospitality/HeaderQuickHospitalityMenu';
import { OPEN_FIELD_MOBILE_SHEET_EVENT } from '../fleet/FieldMobileOperationsSheet';
import { notificationPopupEngine } from '../../services/notificationPopupEngine';

interface EmployeeTodayActionStripProps {
  activeTab: string;
  onNavigate: (href: string, title: string) => void;
}

const STRIP_COLLAPSED_KEY = 'alsulaim_today_strip_collapsed_v1';

const PULSE_OPTIONS: Array<{
  id: QuickPulseLevel;
  label: string;
  moodMap: 'happy' | 'neutral' | 'stressed';
  score: number;
}> = [
  { id: 'high_focus', label: 'طاقة عالية', moodMap: 'happy', score: 5 },
  { id: 'steady', label: 'وتيرة متوازنة', moodMap: 'neutral', score: 4 },
  { id: 'high_workload', label: 'ضغط عمل عالٍ', moodMap: 'stressed', score: 2 },
];

export const EmployeeTodayActionStrip: React.FC<EmployeeTodayActionStripProps> = ({
  activeTab,
  onNavigate,
}) => {
  const currentUser = authService.getCurrentUser();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STRIP_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [actions, setActions] = useState<EmployeeActionNowItem[]>([]);
  const [todayPulse, setTodayPulseState] = useState<QuickPulseLevel | null>(() =>
    getTodayQuickPulse(currentUser)
  );
  const [checkedIn, setCheckedIn] = useState<boolean>(() =>
    currentUser ? hasCompletedSessionCheckIn(currentUser) : false
  );
  const [googleSnoozed, setGoogleSnoozed] = useState<boolean>(() =>
    isGoogleBindingPromptSnoozed(currentUser?.email)
  );

  const refreshActions = useCallback(() => {
    const u = authService.getCurrentUser();
    if (!u) return;
    setActions(computeEmployeeActionsNow(u));
    setTodayPulseState(getTodayQuickPulse(u));
    setCheckedIn(hasCompletedSessionCheckIn(u));
    setGoogleSnoozed(isGoogleBindingPromptSnoozed(u.email));
  }, []);

  useEffect(() => {
    refreshActions();
  }, [activeTab, refreshActions]);

  useEffect(() => {
    const handleToggle = () => {
      setCollapsed((prev) => {
        const next = !prev;
        try {
          localStorage.setItem(STRIP_COLLAPSED_KEY, String(next));
        } catch {
          // ignore
        }
        return next;
      });
    };

    window.addEventListener('erp-data-updated', refreshActions);
    window.addEventListener(EMPLOYEE_UX_UPDATED_EVENT, refreshActions);
    window.addEventListener('alsulaim-auth-updated', refreshActions);
    window.addEventListener('alsulaim-toggle-today-tasks-strip', handleToggle);
    return () => {
      window.removeEventListener('erp-data-updated', refreshActions);
      window.removeEventListener(EMPLOYEE_UX_UPDATED_EVENT, refreshActions);
      window.removeEventListener('alsulaim-auth-updated', refreshActions);
      window.removeEventListener('alsulaim-toggle-today-tasks-strip', handleToggle);
    };
  }, [refreshActions]);

  if (
    !currentUser ||
    isKhalidAnalyticsOnlyUser(currentUser.email) ||
    authService.isExternalAgency(currentUser)
  ) {
    return null;
  }

  const hasGoogleBound = Boolean(
    currentUser.email && authService.getLinkedGoogleAccountForKasEmail(currentUser.email)
  );
  const isFieldEligible =
    currentUser.email?.toLowerCase().includes('.driver@') ||
    currentUser.department_id === 'logistics' ||
    authService.isTabAuthorizedForUser(currentUser, 'fleet-movement') ||
    authService.isTabAuthorizedForUser(currentUser, 'shelter-suite');

  const handleSelectPulse = async (opt: (typeof PULSE_OPTIONS)[number]) => {
    setTodayQuickPulse(opt.id, currentUser);
    setTodayPulseState(opt.id);
    try {
      await employeeMonitoringService.recordDailyMood({
        user_id: currentUser.id || currentUser.email || 'USR-CURRENT',
        user_name: currentUser.full_name || 'موظف القسم',
        role: currentUser.role || 'موظف',
        branch: currentUser.branch || 'الفرع الرئيسي - الرياض',
        mood: opt.moodMap,
        energy_score: opt.score,
        reason_category: 'workload',
        date: new Date().toISOString().slice(0, 10),
      });
    } catch {
      // Non-blocking pulse save
    }
    notificationPopupEngine.success(
      'تم تسجيل وتيرة العمل اليومية',
      `تم حفظ حالتك اليوم (${opt.label}) في سجل المتابعة بهدوء دون مقاطعة عملك.`
    );
  };

  const toggleCollapsePersist = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STRIP_COLLAPSED_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const totalActionCount = actions.reduce((acc, item) => acc + item.count, 0);

  return (
    <section
      data-slot="employee-today-action-strip"
      className="mb-4 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0] px-4 py-3 space-y-3"
      dir="rtl"
    >
      {/* Top Compact Header Row: Morning Status Pills + Collapse Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold">
            <Zap className="w-3.5 h-3.5" />
            <span>مهامي الآن</span>
            {totalActionCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#ffffff] text-[#141414] text-[10.5px] font-mono">
                {totalActionCount}
              </span>
            )}
          </span>

          {/* 1-Click Unified Attendance Check-In Status Pill */}
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('alsulaim-open-attendance-gate', {
                  detail: { mode: checkedIn ? 'BADGE_VIEW' : 'CHECK_IN' },
                })
              )
            }
            className={`px-3 py-1 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
              checkedIn
                ? 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                : 'bg-[#141414] text-[#ffffff] border-[#141414]'
            }`}
          >
            <Fingerprint className="w-3.5 h-3.5" />
            <span>{checkedIn ? 'تم توثيق الحضور' : 'توثيق الحضور الصباحي'}</span>
          </button>

          {/* 1-Click Non-Intrusive Daily Work Pace Selector (Replaces Blocking Mood Modal) */}
          {!todayPulse ? (
            <div className="inline-flex items-center gap-1 bg-[#f3f3f3] border border-[#e0e0e0] rounded-full px-2 py-0.5">
              <Activity className="w-3 h-3 text-[#707070] mr-1" />
              <span className="text-[11px] font-semibold text-[#707070] ml-1">وتيرة اليوم:</span>
              {PULSE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void handleSelectPulse(opt)}
                  className="px-2.5 py-0.5 rounded-full bg-[#ffffff] hover:bg-[#141414] hover:text-[#ffffff] text-[#141414] text-[11px] font-semibold border border-[#e0e0e0] cursor-pointer transition-colors"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : (
            <span className="px-2.5 py-1 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-semibold text-[#707070] inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#141414]" />
              <span>
                وتيرة اليوم: {PULSE_OPTIONS.find((o) => o.id === todayPulse)?.label || 'مسجلة'}
              </span>
            </span>
          )}

          {/* Non-Blocking Google Quick Link Pill (Replaces Automatic Startup Popup) */}
          {!hasGoogleBound && !googleSnoozed && (
            <div className="inline-flex items-center gap-1 bg-[#f3f3f3] border border-[#e0e0e0] rounded-full px-2.5 py-0.5 text-[11px]">
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent('alsulaim-open-google-binding-modal'))
                }
                className="font-bold text-[#141414] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Link2 className="w-3 h-3" />
                <span>ربط دخول Google السريع</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  snoozeGoogleBindingPrompt(currentUser.email, 14);
                  setGoogleSnoozed(true);
                }}
                className="text-[#707070] hover:text-[#141414] px-1.5 cursor-pointer"
                title="تأجيل لمدة 14 يوماً"
              >
                لاحقاً
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isFieldEligible && (
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent(OPEN_FIELD_MOBILE_SHEET_EVENT))
              }
              className="px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#141414] hover:text-[#ffffff] border border-[#e0e0e0] text-[#141414] text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>الوضع الميداني السريع</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_QUICK_HOSPITALITY_EVENT))}
            className="px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Coffee className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ضيافة المكتب</span>
          </button>

          <button
            type="button"
            onClick={toggleCollapsePersist}
            className="px-2.5 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
            title="طي أو توسيع شريط مهامي الآن (Alt + T)"
          >
            <span>{collapsed ? 'عرض المهام' : 'طي'}</span>
            {collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Actionable Role-Specific Queue Cards */}
      {!collapsed && (
        <div>
          {actions.length === 0 ? (
            <div className="px-3.5 py-2 rounded-[16px] bg-[#f3f3f3] text-xs text-[#707070] flex items-center justify-between">
              <span className="font-semibold text-[#141414]">
                لا توجد مهام متأخرة أو تنبيهات SLA حرجة في قسمك حالياً.
              </span>
              <span className="text-[11px]">اضغط Ctrl + K للبحث أو التنفيذ الفوري</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {actions.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          item.priority === 'critical'
                            ? 'bg-[#141414] text-[#ffffff]'
                            : 'bg-[#ffffff] text-[#141414] border border-[#e0e0e0]'
                        }`}
                      >
                        {item.badgeLabel}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-[#141414] truncate">{item.title}</div>
                    <div className="text-[11px] text-[#707070] truncate">{item.subtitle}</div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(item.targetHref, item.targetTitle)}
                    className="px-3 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                  >
                    <span>{item.ctaLabel}</span>
                    <ArrowUpLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

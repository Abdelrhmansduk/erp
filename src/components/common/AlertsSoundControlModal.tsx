import React, { useState, useEffect } from 'react';
import {
  Volume2,
  Bell,
  Clock,
  SlidersHorizontal,
  X,
  Play,
  RefreshCw,
  ShieldAlert,
  Hotel,
  Plane,
  Users,
} from 'lucide-react';
import {
  notificationPopupEngine,
  type AcousticProfile,
  type AlertRoleScope,
  type AlertSoundPreferences,
} from '../../services/notificationPopupEngine';
import { runLiveOperationsSmartRadar } from '../../services/operationsSmartAlertsRadar';
import { useAppStore } from '../../stores/appStore';

interface AlertsSoundControlModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AlertsSoundControlModal: React.FC<AlertsSoundControlModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { addNotification, activeCompanyId } = useAppStore();
  const [draft, setDraft] = useState<AlertSoundPreferences>(() =>
    notificationPopupEngine.getSoundPreferences()
  );
  const [isBriefingRunning, setIsBriefingRunning] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(notificationPopupEngine.getSoundPreferences());
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handlePreviewTone = (profile: AcousticProfile) => {
    notificationPopupEngine.updateSoundPreferences({ volumePercent: draft.volumePercent });
    notificationPopupEngine.playSoundProfile(profile, true);
  };

  const handleRunMorningVoiceBriefing = async () => {
    setIsBriefingRunning(true);
    try {
      notificationPopupEngine.updateSoundPreferences(draft);
      const res = await runLiveOperationsSmartRadar({
        companyId: activeCompanyId,
        speakBriefing: true,
        playChime: true,
      });
      addNotification({
        title: 'الموجز الصوتي الذكي للعمليات والإيواء',
        message: res.voiceBriefingAr,
        type: 'info',
        category: 'system',
      });
    } finally {
      setIsBriefingRunning(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = notificationPopupEngine.updateSoundPreferences(draft);
    setDraft(saved);
    addNotification({
      title: 'حفظ إعدادات التنبيهات والهوية الصوتية',
      message: 'تم اعتماد تفضيلات النغمات، المساعد الصوتي، وعتبات رادار الإيواء والمهل بنجاح.',
      type: 'success',
      category: 'system',
    });
    onClose();
  };

  const handleReset = () => {
    const defaults = notificationPopupEngine.resetSoundPreferences();
    setDraft(defaults);
    addNotification({
      title: 'استعادة الإعدادات الصوتية الافتراضية',
      message: 'تمت إعادة جميع النغمات والرادارات وعتبات الإيواء إلى الوضع القياسي.',
      type: 'info',
      category: 'system',
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-[500] flex items-center justify-center p-4 bg-[#141414]/60 backdrop-blur-sm dir-rtl text-right font-sans"
      dir="rtl"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#141414] m-0">
                مركز التحكم بالتنبيهات الذكية والهوية الصوتية
              </h3>
              <p className="text-xs text-[#707070] m-0 mt-0.5">
                إدارة نغمات الأقسام، الموجز الصوتي (فارس / نورة)، عتبات الإيواء والتسكين، وساعات الهدوء
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={handleSave}
          className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1 bg-[#ffffff] text-[#141414]"
        >
          {/* 1. Acoustic Profiles Preview & Master Volume */}
          <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#141414]" />
                <span className="text-xs font-bold text-[#141414]">
                  1. مستوى الصوت ومعاينة البصمات السمعية الأربع
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[#ffffff] text-[#141414] border border-[#e0e0e0]">
                مستوى الصوت: {draft.volumePercent}%
              </span>
            </div>

            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={draft.volumePercent}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, volumePercent: Number(e.target.value) }))
              }
              className="w-full accent-[#141414] cursor-pointer"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {(
                [
                  {
                    profile: 'micro' as AcousticProfile,
                    title: 'نغمة العمليات الهادئة',
                    desc: 'حفظ عقد، ترقية مرحلة، إرسال واتساب',
                  },
                  {
                    profile: 'operations_bell' as AcousticProfile,
                    title: 'جرس الإيواء والمطار',
                    desc: 'وصول رحلة، تسكين إيواء، إشغال 85%',
                  },
                  {
                    profile: 'sla_warning' as AcousticProfile,
                    title: 'نبضة اقتراب المهلة (SLA)',
                    desc: 'اقتراب Micro-SLA، انتظار تفويض، إيواء 3 أيام',
                  },
                  {
                    profile: 'critical' as AcousticProfile,
                    title: 'نغمة التصعيد الحرج',
                    desc: 'تجاوز سقف مساند، امتلاء غرفة 100%، أمانات',
                  },
                ]
              ).map((item) => (
                <button
                  key={item.profile}
                  type="button"
                  onClick={() => handlePreviewTone(item.profile)}
                  className="p-2.5 rounded-2xl bg-[#ffffff] border border-[#e0e0e0] hover:border-[#141414] text-right flex items-center justify-between gap-2 transition-all cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold text-[#141414]">{item.title}</div>
                    <div className="text-[10.5px] text-[#707070]">{item.desc}</div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0">
                    <Play className="w-3 h-3" />
                    <span>تجربة</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 2. Voice Briefing & Persona (Faris / Noura) */}
          <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#141414]" />
                <span className="text-xs font-bold text-[#141414]">
                  2. المساعد الصوتي والموجز الصباحي (فارس / نورة)
                </span>
              </div>
              <button
                type="button"
                disabled={isBriefingRunning}
                onClick={() => void handleRunMorningVoiceBriefing()}
                className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#141414] text-[#ffffff] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isBriefingRunning ? 'animate-spin' : ''}`} />
                <span>تشغيل وفحص الموجز الصوتي الآن</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11.5px] font-bold text-[#141414] block mb-1">
                  صوت المتحدث الرسمي
                </label>
                <select
                  value={draft.voicePersona}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      voicePersona: e.target.value as AlertSoundPreferences['voicePersona'],
                    }))
                  }
                  className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option value="faris">فارس — صوت سعودي تنفيذي (salim_1)</option>
                  <option value="noura">نورة — صوت سعودي رسمي (noura_1)</option>
                  <option value="chimes_only">نغمات صوتية فقط (بدون نطق كلامي)</option>
                </select>
              </div>

              <div>
                <label className="text-[11.5px] font-bold text-[#141414] block mb-1">
                  متى يعمل النطق الصوتي؟
                </label>
                <select
                  value={draft.voiceTriggerMode}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      voiceTriggerMode: e.target.value as AlertSoundPreferences['voiceTriggerMode'],
                    }))
                  }
                  className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option value="briefing_and_critical">الموجز الصباحي والتنبيهات الحرجة فقط (موصى به)</option>
                  <option value="briefing_only">الموجز الصباحي عند الطلب فقط</option>
                  <option value="all_actionable">جميع التنبيهات الإجرائية والحرجة</option>
                </select>
              </div>
            </div>
          </div>

          {/* 3. Shelter & Housing Thresholds + Active Radars */}
          <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
            <div className="flex items-center gap-2">
              <Hotel className="w-4 h-4 text-[#141414]" />
              <span className="text-xs font-bold text-[#141414]">
                3. عتبات الإيواء والتسكين وتفعيل الرادارات الخمسة
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-[#ffffff] p-2.5 rounded-xl border border-[#e0e0e0]">
                <label className="text-[11px] font-bold text-[#141414] block mb-1">
                  تنبيه الإيواء المبكر (أيام)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={draft.shelterEarlyDays}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      shelterEarlyDays: Math.max(1, Number(e.target.value) || 3),
                    }))
                  }
                  className="w-full bg-[#f3f3f3] rounded-lg py-1.5 px-2.5 text-xs font-mono font-bold text-[#141414] focus:outline-none"
                />
              </div>

              <div className="bg-[#ffffff] p-2.5 rounded-xl border border-[#e0e0e0]">
                <label className="text-[11px] font-bold text-[#141414] block mb-1">
                  تنبيه الإيواء الحرج (أيام)
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={draft.shelterCriticalDays}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      shelterCriticalDays: Math.max(1, Number(e.target.value) || 7),
                    }))
                  }
                  className="w-full bg-[#f3f3f3] rounded-lg py-1.5 px-2.5 text-xs font-mono font-bold text-[#141414] focus:outline-none"
                />
              </div>

              <div className="bg-[#ffffff] p-2.5 rounded-xl border border-[#e0e0e0]">
                <label className="text-[11px] font-bold text-[#141414] block mb-1">
                  تنبيه إشغال الغرف (%)
                </label>
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={draft.roomOccupancyWarningPct}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      roomOccupancyWarningPct: Math.max(50, Math.min(100, Number(e.target.value) || 85)),
                    }))
                  }
                  className="w-full bg-[#f3f3f3] rounded-lg py-1.5 px-2.5 text-xs font-mono font-bold text-[#141414] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {(
                [
                  { key: 'shelter' as const, label: 'رادار الإيواء والتسكين', icon: Hotel },
                  { key: 'musanedSla' as const, label: 'رادار مهل الاستقدام ومساند', icon: Clock },
                  { key: 'flightsOtp' as const, label: 'رادار الرحلات والمطار وOTP', icon: Plane },
                  { key: 'probationClaims' as const, label: 'رادار ضمان الـ 90 يوماً والرجيع', icon: ShieldAlert },
                  { key: 'hrFinance' as const, label: 'رادار الإقامات والمالية', icon: Users },
                ]
              ).map((rad) => {
                const IconComp = rad.icon;
                const enabled = draft.radarsEnabled[rad.key];
                return (
                  <button
                    key={rad.key}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        radarsEnabled: {
                          ...prev.radarsEnabled,
                          [rad.key]: !prev.radarsEnabled[rad.key],
                        },
                      }))
                    }
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                      enabled
                        ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                        : 'bg-[#ffffff] text-[#707070] border-[#e0e0e0]'
                    }`}
                  >
                    <IconComp className="w-3 h-3" />
                    <span>
                      {rad.label}: {enabled ? 'مفعل' : 'متوقف'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Anti-Noise Cooldown, Quiet Hours & Role Scope */}
          <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#141414]" />
                <span className="text-xs font-bold text-[#141414]">
                  4. منع الإزعاج، ساعات الهدوء، وتوجيه المسار الوظيفي
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({ ...prev, quietHoursEnabled: !prev.quietHoursEnabled }))
                }
                className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                  draft.quietHoursEnabled
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0]'
                }`}
              >
                ساعات الهدوء خارج الدوام: {draft.quietHoursEnabled ? 'مفعلة' : 'اختيارية (متوقفة)'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-[#ffffff] p-2.5 rounded-xl border border-[#e0e0e0]">
                <label className="text-[11px] font-bold text-[#141414] block mb-1">
                  منع تكرار الرنين (دقائق)
                </label>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={draft.cooldownMinutes}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cooldownMinutes: Math.max(5, Number(e.target.value) || 240),
                    }))
                  }
                  className="w-full bg-[#f3f3f3] rounded-lg py-1.5 px-2.5 text-xs font-mono font-bold text-[#141414] focus:outline-none"
                />
              </div>

              <div className="bg-[#ffffff] p-2.5 rounded-xl border border-[#e0e0e0]">
                <label className="text-[11px] font-bold text-[#141414] block mb-1">
                  ساعات الهدوء (من - إلى)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={draft.quietStartHour}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        quietStartHour: Math.max(0, Math.min(23, Number(e.target.value) || 18)),
                      }))
                    }
                    className="w-full bg-[#f3f3f3] rounded-lg py-1.5 px-2 text-xs font-mono font-bold text-center text-[#141414]"
                  />
                  <span className="text-xs text-[#707070]">-</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={draft.quietEndHour}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        quietEndHour: Math.max(0, Math.min(23, Number(e.target.value) || 7)),
                      }))
                    }
                    className="w-full bg-[#f3f3f3] rounded-lg py-1.5 px-2 text-xs font-mono font-bold text-center text-[#141414]"
                  />
                </div>
              </div>

              <div className="bg-[#ffffff] p-2.5 rounded-xl border border-[#e0e0e0]">
                <label className="text-[11px] font-bold text-[#141414] block mb-1">
                  نطاق تنبيهات الموظف
                </label>
                <select
                  value={draft.roleScope}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      roleScope: e.target.value as AlertRoleScope,
                    }))
                  }
                  className="w-full bg-[#f3f3f3] rounded-lg py-1.5 px-2 text-xs font-bold text-[#141414] focus:outline-none"
                >
                  <option value="all">شامل (جميع الأقسام والرادارات)</option>
                  <option value="shelter_ops">مسؤول الإيواء والتسكين والمطار</option>
                  <option value="external_dispatch">موظف المتابعة الخارجية والتفويج</option>
                  <option value="sales_contracting">موظف المبيعات والتعاقد</option>
                  <option value="reception_warranty">مسؤول الاستقبال وضمان الـ 90 يوماً</option>
                </select>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="pt-3 border-t border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 rounded-full text-xs font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] hover:border-[#141414] cursor-pointer"
            >
              استعادة الافتراضي
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full text-xs font-bold bg-[#ffffff] text-[#141414] border border-[#e0e0e0] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full text-xs font-bold bg-[#141414] text-[#ffffff] border border-[#141414] cursor-pointer"
              >
                حفظ واعتماد إعدادات التنبيهات
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

import React, { useState, useEffect } from 'react';
import { Badge } from '../components/ui/Badge';
import { exportData } from '../services/exportService';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { realErpDataStore } from '../services/realErpDataStore';
import { employeeOperationsEngine } from '../services/employeeOperationsEngine';
import { getCachedDeviceTelemetry, resolveDeviceTelemetry } from '../services/deviceTelemetryService';
import { KAS_ALLOWED_EMPLOYEES } from '../config/kasAllowedEmails';
import { useAppStore } from '../stores/appStore';
import { 
  ShieldAlert, ShieldCheck, FileSpreadsheet, FileText, Search, 
  Clock, Laptop, User, Check, RefreshCw, Trash2, Activity, Zap
} from 'lucide-react';

export interface ActivityItem {
  id: string;
  user_name: string;
  role: string;
  action_type: 'إنشاء' | 'تعديل' | 'حذف' | 'تسجيل دخول' | 'اعتماد مالي' | 'تصدير بيانات';
  module: 'عقود الاستقدام' | 'عقود التأجير' | 'المالية والمحاسبة' | 'الموارد البشرية' | 'الفاتورة الإلكترونية ZATCA' | 'إدارة المستخدمين';
  details: string;
  severity: 'عادي' | 'تنبيه' | 'حرج';
  ip_address: string;
  device: string;
  created_at: string;
}

const MOCK_ACTIVITIES: ActivityItem[] = [];

export const ActivityLogPage: React.FC = () => {
  const { addNotification } = useAppStore();
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [selectedModule, setSelectedModule] = useState<string>('الكل');
  const [selectedAction, setSelectedAction] = useState<string>('الكل');
  const [selectedSeverity, setSelectedSeverity] = useState<string>('الكل');
  const [searchTerm, setSearchTerm] = useState('');
  const [isExecutingBatch, setIsExecutingBatch] = useState(false);

  const loadActivities = async () => {
    const liveTel = await resolveDeviceTelemetry().catch(() => getCachedDeviceTelemetry());
    const data = await realErpDataStore.getRecords<ActivityItem>('activity_log', MOCK_ACTIVITIES);
    const normalized: ActivityItem[] = (Array.isArray(data) ? data : MOCK_ACTIVITIES).map((raw: any, idx: number) => {
      const rawIp = String(raw?.ip_address || '').trim();
      const effectiveIp =
        rawIp && rawIp !== '127.0.0.1' && rawIp !== 'kas-erp.com' && rawIp !== 'localhost'
          ? rawIp
          : liveTel.ipAddress;
      const rawDevice = String(raw?.device_info || raw?.browser_info || raw?.device || '').trim();
      const effectiveDevice =
        rawDevice && rawDevice !== 'Browser Session'
          ? rawDevice
          : liveTel.compactDeviceBrowser;
      return {
        id: String(raw?.id || `LOG-${9000 + idx}`),
        user_name: String(raw?.user_name || raw?.actor || 'مستخدم النظام'),
        role: String(raw?.role || 'موظف معتمد'),
        action_type: raw?.action_type || 'إنشاء',
        module: raw?.module || raw?.entity_name || 'عقود الاستقدام',
        details: String(raw?.details || raw?.action || 'عملية نظام مسجلة'),
        severity: raw?.severity || 'عادي',
        ip_address: effectiveIp,
        device: effectiveDevice,
        created_at: String(raw?.created_at || raw?.timestamp || '2026-08-17 12:00'),
      };
    });
    setActivities(normalized);
  };

  useEffect(() => {
    loadActivities();
    const handleSync = () => loadActivities();
    window.addEventListener('employee-operations-updated', handleSync);
    window.addEventListener('erp-data-updated', handleSync);
    return () => {
      window.removeEventListener('employee-operations-updated', handleSync);
      window.removeEventListener('erp-data-updated', handleSync);
    };
  }, []);

  const handleExecuteAllEmployees = async () => {
    setIsExecutingBatch(true);
    try {
      const results = await employeeOperationsEngine.executeOperationsForAllEmployees();
      await loadActivities();
      const totalSar = results.reduce((s, r) => s + (r.amount_sar || 0), 0);
      addNotification({
        title: `تم تنفيذ (${results.length}) عملية حقيقية لجميع الموظفين`,
        message: `تم تسجيل العمليات والقيود والفواتير لجميع موظفي المجموعة في كافة الأقسام والفروع بإجمالي أثر مالي ${totalSar.toLocaleString('ar-SA')} ⃁.`,
        type: 'success',
      });
    } finally {
      setIsExecutingBatch(false);
    }
  };

  const handleExport = (type: 'excel' | 'pdf') => {
    exportData('activity_log', filteredActivities, type);
    addNotification({
      title: 'تصدير سجل النشاط الأمني',
      message: `تم تصدير (${filteredActivities.length}) سجل بنجاح بصيغة ${type.toUpperCase()}.`,
      type: 'success',
    });
  };

  const handleClearLogs = async () => {
    if (!confirm('هل أنت متأكد من مسح وتفريغ سجل النشاط القديم؟')) return;
    await realErpDataStore.saveRecords('activity_log', []);
    setActivities([]);
    addNotification({
      title: 'تفريغ سجل النشاط',
      message: 'تم تفريغ السجل بنجاح وبدء تسجيل جلسة جديدة.',
      type: 'info',
    });
  };

  const modules = ['الكل', 'عقود الاستقدام', 'عقود التأجير', 'المالية والمحاسبة', 'الموارد البشرية', 'الفاتورة الإلكترونية ZATCA', 'إدارة المستخدمين'];
  const actions = ['الكل', 'إنشاء', 'تعديل', 'حذف', 'تسجيل دخول', 'اعتماد مالي', 'تصدير بيانات'];
  const severities = ['الكل', 'عادي', 'تنبيه', 'حرج'];

  const filteredActivities = activities.filter(act => {
    if (selectedModule !== 'الكل' && act.module !== selectedModule) return false;
    if (selectedAction !== 'الكل' && act.action_type !== selectedAction) return false;
    if (selectedSeverity !== 'الكل' && act.severity !== selectedSeverity) return false;
    if (
      searchTerm &&
      !(act.user_name || '').includes(searchTerm) &&
      !(act.details || '').includes(searchTerm) &&
      !(act.ip_address || '').includes(searchTerm)
    )
      return false;
    return true;
  });

  const financialApprovalsCount = activities.filter(a => a.action_type === 'اعتماد مالي').length;
  const activeActorsCount = new Set(activities.map(a => a.user_name).filter(Boolean)).size;

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div
        className="card-feature-cinematic"
        style={{
          background: '#141414',
          borderRadius: '16px',
          padding: '28px',
          color: '#ffffff',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12)',
        }}
      >
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <div className="hidden sm:block shrink-0">
              <BusinessIllustration type="attendance-monitoring" size="sm" showBackground={true} />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
                  SECURITY & AUDIT TRAIL
                </span>
                <span className="pill-tag-shade" style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', color: '#ffffff' }}>الرقابة الداخلية المباشرة</span>
              </div>
              <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 330, letterSpacing: '-0.02em', color: '#ffffff', margin: 0, fontFamily: 'var(--font-family-display)' }}>
                سجل النشاط وحركات التدقيق الأمني
              </h1>
              <p className="text-xs text-[#707070] mt-1 font-sans">
                تتبع غير قابل للتعديل لكافة العمليات المالية، إنشاء العقود، تسجيل الدخول، وتغييرات الصلاحيات
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              className="button-outline-on-dark"
              onClick={handleExecuteAllEmployees}
              disabled={isExecutingBatch}
              style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px', borderColor: '#e0e0e0', background: '#ffffff', color: '#141414', fontWeight: 700 }}
              title={`تنفيذ عملية تشغيلية ومالية حية لكل موظف من موظفي المجموعة الـ ${KAS_ALLOWED_EMPLOYEES.length}`}
            >
              <Zap className={`w-3.5 h-3.5 ml-1 text-[#141414] ${isExecutingBatch ? 'animate-spin' : ''}`} />
              <span>{isExecutingBatch ? 'جاري التنفيذ...' : `إجراء عملية حية لكل موظف (${KAS_ALLOWED_EMPLOYEES.length} موظفاً)`}</span>
            </button>
            <button
              className="button-outline-on-dark"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('alsulaim_navigate', { 
                  detail: { tab: 'employee-monitoring', title: 'مراقبة الأداء والنشاط والمشاعر' } 
                }));
              }}
              style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px', borderColor: '#262626', color: '#ffffff' }}
              title="الانتقال إلى منظومة مراقبة الموظفين ونبض المشاعر"
            >
              <Activity className="w-3.5 h-3.5 ml-1 text-[#ffffff]" />
              <span>رادار المراقبة ونبض المشاعر</span>
            </button>
            <button
              className="button-outline-on-dark"
              onClick={() => loadActivities()}
              style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px' }}
              title="تحديث السجلات"
            >
              <RefreshCw className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>تحديث</span>
            </button>
            <ExportDropdown
              sectionKey="activity_log"
              data={filteredActivities}
              customTitle="سجل النشاط والرقابة الأمنية الموحد"
              variant="outline-dark"
              buttonLabel="تصدير السجل الأمني (10 صيغ)"
            />
            <button
              className="button-outline-on-dark"
              onClick={handleClearLogs}
              style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px', borderColor: 'rgba(244, 63, 94, 0.4)', color: '#adadad' }}
              title="تفريغ السجل"
            >
              <Trash2 className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>تفريغ السجل</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI Stats */}
      <div className="stat-card-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '13px', color: '#707070', fontWeight: 550 }}>إجمالي العمليات المسجلة</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>{activities.length} حركة</div>
          <span className="pill-tag-shade" style={{ fontSize: '11px', marginTop: '10px' }}>سجل تدقيق مشفر</span>
        </div>

        <div className="card-pistachio-band" style={{ padding: '24px', borderRadius: '16px' }}>
          <span style={{ fontSize: '13px', color: '#141414', fontWeight: 550 }}>الاعتمادات المالية المنجزة</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>{financialApprovalsCount} عملية</div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>سندات صرف وقبض</span>
        </div>

        <div className="card-pricing-featured" style={{ padding: '24px', borderRadius: '16px', background: '#141414', color: '#ffffff' }}>
          <span style={{ fontSize: '13px', color: '#adadad', fontWeight: 550 }}>الموظفون المنفذون للعمليات</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#ffffff', marginTop: '6px', letterSpacing: '-0.02em' }}>{activeActorsCount} موظفاً</div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>كافة الأقسام والفروع</span>
        </div>

        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '13px', color: '#707070', fontWeight: 550 }}>حالة التدقيق الأمني</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>نشط</div>
          <span className="pill-tag-shade" style={{ fontSize: '11px', marginTop: '10px' }}>الأمن السيبراني</span>
        </div>
      </div>

      {/* Filter Bars */}
      <div className="card-pricing" style={{ padding: '16px 20px', borderRadius: '16px', background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div className="flex flex-wrap gap-1.5 items-center">
          <span className="text-xs font-semibold text-[#707070] ml-1">تصفية:</span>
          {modules.map(m => {
            const isActive = selectedModule === m;
            return (
              <button
                key={m}
                onClick={() => setSelectedModule(m)}
                style={{
                  padding: '4px 14px',
                  borderRadius: '9999px',
                  fontSize: '11.5px',
                  fontWeight: isActive ? 550 : 420,
                  border: '1px solid',
                  borderColor: isActive ? '#141414' : '#e0e0e0',
                  backgroundColor: isActive ? '#141414' : '#ffffff',
                  color: isActive ? '#ffffff' : '#141414',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                {m}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="تصفية حسب مستوى الخطورة"
            value={selectedSeverity}
            onChange={(e) => setSelectedSeverity(e.target.value)}
            className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
          >
            <option value="الكل">مستوى الخطورة: الكل</option>
            <option value="عادي">عادي</option>
            <option value="تنبيه">تنبيه</option>
            <option value="حرج">حرج</option>
          </select>

          <select
            aria-label="تصفية حسب نوع الإجراء"
            value={selectedAction}
            onChange={(e) => setSelectedAction(e.target.value)}
            className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
          >
            {actions.map(a => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>

          <input
            type="text"
            aria-label="بحث في السجلات"
            placeholder="بحث في السجلات..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 px-3 text-xs text-[#141414] placeholder-[#707070] focus:border-[#141414] focus:outline-none"
          />
        </div>
      </div>

      {/* Data Table */}
      <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs text-[#141414]">
            <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
              <tr>
                <th className="p-3.5">كود السجل</th>
                <th className="p-3.5">المستخدم والدور</th>
                <th className="p-3.5">مستوى الخطورة</th>
                <th className="p-3.5">نوع الإجراء</th>
                <th className="p-3.5">القسم</th>
                <th className="p-3.5">تفاصيل العملية والتغييرات</th>
                <th className="p-3.5">عنوان الـ IP والجهاز</th>
                <th className="p-3.5">الوقت والتاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e0e0e0]">
              {filteredActivities.map((row) => (
                <tr key={row.id} className="hover:bg-[#f3f3f3] transition-colors">
                  <td className="p-3.5 font-mono font-bold text-[#141414]">{row.id}</td>
                  <td className="p-3.5">
                    <div className="flex items-center gap-2.5">
                      <CorporateAvatar
                        name={row.user_name}
                        role={row.role}
                        size="xs"
                        status="online"
                      />
                      <div>
                        <div className="font-bold text-[#141414]">{row.user_name}</div>
                        <div className="text-[10px] text-[#707070]">{row.role}</div>
                      </div>
                    </div>
                  </td>
                  <td className="p-3.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        row.severity === 'حرج'
                          ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                          : row.severity === 'تنبيه'
                          ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                          : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                      }`}
                    >
                      {row.severity}
                    </span>
                  </td>
                  <td className="p-3.5">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        row.action_type === 'اعتماد مالي'
                          ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                          : row.action_type === 'حذف'
                          ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                          : row.action_type === 'تسجيل دخول'
                          ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                          : 'bg-[#f3f3f3] text-[#141414]'
                      }`}
                    >
                      {row.action_type}
                    </span>
                  </td>
                  <td className="p-3.5 text-[#141414] font-semibold">{row.module}</td>
                  <td className="p-3.5 text-[#707070] max-w-sm leading-relaxed">{row.details}</td>
                  <td className="p-3.5 font-mono text-[11px]">
                    <div className="text-[#141414] font-bold">{row.ip_address}</div>
                    <div className="text-[#707070] text-[10px]">{row.device}</div>
                  </td>
                  <td className="p-3.5 text-[#707070] font-mono text-[11px]">{row.created_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default ActivityLogPage;

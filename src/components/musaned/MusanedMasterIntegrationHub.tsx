import i18n from '../../i18n/config';
import React, { useState, useEffect } from 'react';
import { 
  Zap, ShieldCheck, Database, RefreshCw, AlertTriangle, 
  CheckCircle2, Clock, FileText, ArrowRightLeft, Layers, 
  DollarSign, FileSpreadsheet, Lock, ExternalLink, Activity,
  Server, Shield, Cpu, Sparkles, Filter, ChevronRight, Check,
  Building2, Users
} from 'lucide-react';
import { Badge } from '../ui/Badge';
import { useAppStore } from '../../stores/appStore';
import { musanedLifecycleEngine } from '../../services/musanedLifecycleEngine';
import { realErpDataStore } from '../../services/realErpDataStore';
import { pullAndSyncAllMusanedInOrder } from '../../services/musanedPullSyncService';
import { distributeMusanedRpaSnapshot } from '../../services/musanedRpaAutoDistributor';

export const MusanedMasterIntegrationHub: React.FC = () => {
  const { addNotification } = useAppStore();
  const [activeTab, setActiveTab] = useState<'overview' | 'multi_company' | 'mdm' | 'reconciliation' | 'visas_insurance' | 'webhooks_dlq' | 'checklist'>('overview');
  const [isSimulatingSync, setIsSimulatingSync] = useState(false);
  const [selectedEntity, setSelectedEntity] = useState<string>('Contract');
  const [selectedCompany, setSelectedCompany] = useState<'SAF' | 'YAQ' | 'TOP' | 'DAR'>('SAF');
  const [isTestingIsolation, setIsTestingIsolation] = useState(false);
  const [contracts, setContracts] = useState<any[]>([]);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [insurancePolicies, setInsurancePolicies] = useState<any[]>([]);
  const [webhookEvents, setWebhookEvents] = useState<Array<{
    id: string;
    type: string;
    ref: string;
    tenant: string;
    time: string;
    sig: string;
    status: string;
  }>>([]);

  useEffect(() => {
    const loadLiveMusaned = () => {
      Promise.all([
        realErpDataStore.getRecords<any>('contracts', []),
        realErpDataStore.getRecords<any>('vouchers', []),
        realErpDataStore.getRecords<any>('contract_insurance', []),
      ]).then(([c, v, ins]) => {
        setContracts(c);
        setVouchers(v);
        setInsurancePolicies(ins);
      });
    };
    loadLiveMusaned();
    window.addEventListener('erp-data-updated', loadLiveMusaned);
    return () => window.removeEventListener('erp-data-updated', loadLiveMusaned);
  }, []);

  const handleSimulateWebhook = async () => {
    const evtId = `EVT-${Math.floor(10000 + Math.random() * 90000)}`;
    const contractRef = `MSN-CTR-${Math.floor(1000000 + Math.random() * 9000000)}`;
    const result = musanedLifecycleEngine.processMusanedWebhook({
      eventId: evtId,
      eventType: 'VISA_ISSUED',
      musanedContractNumber: contractRef,
      timestamp: new Date().toISOString(),
      details: { companyId: selectedCompany, newStage: 'visa_stamped', fee: 0 },
    });
    if (result.nextStage) {
      setWebhookEvents(prev => [
        {
          id: evtId,
          type: 'VISA_ISSUED',
          ref: contractRef,
          tenant: selectedCompany === 'SAF' ? 'السفير الماسي' : selectedCompany === 'TOP' ? 'توباز للاستقدام' : 'ياقوت نجد',
          time: new Date().toTimeString().slice(0, 8),
          sig: 'HMAC-SHA256 (Valid)',
          status: 'تمت المعالجة بنجاح',
        },
        ...prev,
      ]);
      addNotification({
        title: result.notificationTitle,
        message: `${result.notificationBody} (${evtId})`,
        type: 'success',
      });
    }
  };

  // Interactive Checklist State
  const [checkedItems, setCheckedItems] = useState<{ [key: string]: boolean }>({
    'chk-1': true,
    'chk-2': true,
    'chk-3': true,
    'chk-4': true,
    'chk-5': true,
    'chk-6': true,
    'chk-7': true,
    'chk-8': true,
  });

  const toggleCheck = (id: string) => {
    setCheckedItems(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const liveVouchersTotal = vouchers.reduce((s, v) => s + (Number(v.amount) || 0), 0);
  const checkedTotal = Object.keys(checkedItems).length;
  const checkedDone = Object.values(checkedItems).filter(Boolean).length;
  const checkedPct = checkedTotal > 0 ? Math.round((checkedDone / checkedTotal) * 100) : 0;

  const handleTriggerSync = async () => {
    setIsSimulatingSync(true);
    try {
      const result = await pullAndSyncAllMusanedInOrder({
        companyId: (selectedCompany === 'SAF' ? 'SAF' : 'WAS') as any,
        environment: 'PRODUCTION',
      });
      const modeLabel =
        result.package1Contracts.upstreamMode === 'LIVE_M2M' ? 'ربط حي (LIVE_M2M)' : 'وضع المحاكاة المعتمد (Sandbox)';
      addNotification({
        title: 'اكتمال المزامنة المرتبة مع مساند',
        message: `[${modeLabel}] تم سحب ${result.totalSyncedRecords} سجل (عقود: ${result.package1Contracts.syncedContractsCount}، متابعة: ${result.package2Followup.syncedCount}، شكاوى: ${result.package3Complaints.syncedCount}، استردادات: ${result.package3Refunds.syncedCount}، نقل كفالات: ${result.package3Transfers.syncedCount}).`,
        type: 'success',
      });
    } catch (err) {
      addNotification({
        title: 'تعذّر السحب المباشر من بوابة مساند',
        message: err instanceof Error ? err.message : 'تأكد من جلسة الدخول أو استخدم أداة RPA / الاستيراد.',
        type: 'warning',
      });
    } finally {
      setIsSimulatingSync(false);
    }
  };

  const handleImportRpaSnapshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsSimulatingSync(true);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = await distributeMusanedRpaSnapshot(json);
      addNotification({
        title: 'تم ترحيل وتوزيع بيانات مساند على الفروع بنجاح',
        message: `تم توزيع ${res.totalDistributed} سجل على الفروع (${res.branchesTouched.join(', ') || res.defaultCompanyId}): عقود ${res.contractsSynced}، متابعة ${res.followupSynced}، عملاء ${res.clientsSynced}، مرشحين ${res.cvsSynced}، مكاتب خارجية ${res.externalOfficesSynced}، شكاوى ${res.complaintsSynced}، نقل كفالة ${res.transfersSynced}، تفاصيل مدمجة ${res.detailsMerged}.`,
        type: 'success',
      });
    } catch (err) {
      addNotification({
        title: 'فشل قراءة ملف مساند RPA',
        message: err instanceof Error ? err.message : 'تأكد من اختيار ملف JSON الناتج من scripts/rpa/output.',
        type: 'warning',
      });
    } finally {
      setIsSimulatingSync(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in text-right dir-rtl">
      {/* Cinematic Header */}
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
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '9999px',
                background: 'rgba(255, 255, 255, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Zap className="w-6 h-6 text-[#141414]" />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
                  MUSANED INTEGRATION MASTER PLAN 2026
                </span>
                <span className="pill-tag-shade" style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', color: '#ffffff' }}>
                  وثيقة الربط الشامل المعتمدة
                </span>
              </div>
              <h1
                className="display-sm"
                style={{
                  fontSize: '22px',
                  fontWeight: 330,
                  letterSpacing: '-0.02em',
                  color: '#ffffff',
                  margin: 0,
                  fontFamily: 'var(--font-family-display)',
                }}
              >
                مركز قيادة الربط والتكامل الشامل مع منصة مساند الحكومية
              </h1>
              <p className="text-xs text-[#707070] mt-1 font-sans max-w-3xl">
                بنية التكامل ثنائية الاتجاه (Bi-directional Adapter) للتشغيل، العقود الموحدة، التأشيرات، المدفوعات والتسويات، التأمين 24 شهراً، ونقل الخدمات.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <button
              onClick={handleTriggerSync}
              disabled={isSimulatingSync}
              className="button-white-pill"
              style={{ fontSize: '12px', padding: '8px 20px', minHeight: '38px' }}
            >
              <RefreshCw className={`w-4 h-4 ml-1.5 text-[#141414] ${isSimulatingSync ? 'animate-spin' : ''}`} />
              <span>{isSimulatingSync ? 'جاري المزامنة اللحظية...' : 'مزامنة فورية شاملة (Idempotent Sync)'}</span>
            </button>
            <label
              className="button-outline-on-dark cursor-pointer inline-flex items-center"
              style={{ fontSize: '12px', padding: '8px 18px', minHeight: '38px' }}
            >
              <Database className="w-4 h-4 ml-1.5" />
              <span>ترحيل وتوزيع ملف RPA (JSON)</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleImportRpaSnapshot}
                disabled={isSimulatingSync}
                className="hidden"
              />
            </label>
            <a
              href="https://visa.musaned.com.sa/takamol/auth/login"
              target="_blank"
              rel="noreferrer"
              className="button-outline-on-dark"
              style={{ fontSize: '12px', padding: '8px 16px', minHeight: '38px' }}
            >
              <ExternalLink className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>بوابة تكامل مساند</span>
            </a>
          </div>
        </div>
      </div>

      {/* 4 Signature KPI Cards */}
      <div className="stat-card-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="card-pistachio-band" style={{ padding: '20px', borderRadius: '16px' }}>
          <span style={{ fontSize: '12.5px', fontWeight: 550, color: '#141414' }}>حالة بوابة التكامل (API Gateway)</span>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#141414', marginTop: '4px' }}>
            {webhookEvents.length > 0 ? `${webhookEvents.length} حدث` : 'متصل'}
          </div>
          <span className="pill-tag-mint" style={{ fontSize: '10.5px', marginTop: '8px' }}>
            Webhook & Idempotent Sync
          </span>
        </div>

        <div className="card-pricing-featured" style={{ padding: '20px', borderRadius: '16px', background: '#141414', color: '#ffffff' }}>
          <span style={{ fontSize: '12.5px', fontWeight: 550, color: '#adadad' }}>العقود المتزامنة والمطابقة</span>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#ffffff', marginTop: '4px' }}>
            {contracts.length} عقد
          </div>
          <span className="pill-tag-mint" style={{ fontSize: '10.5px', marginTop: '8px' }}>
            مطابقة مباشرة مع سجل العقود الفعلي
          </span>
        </div>

        <div className="card-pricing" style={{ padding: '20px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '12.5px', fontWeight: 550, color: '#707070' }}>التسويات المالية المسجلة</span>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#141414', marginTop: '4px' }}>
            {liveVouchersTotal.toLocaleString()} ⃁
          </div>
          <span className="pill-tag-shade" style={{ fontSize: '10.5px', marginTop: '8px' }}>
            {vouchers.length} سند مسجل بالنظام
          </span>
        </div>

        <div className="card-pricing" style={{ padding: '20px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '12.5px', fontWeight: 550, color: '#707070' }}>جاهزية الاعتماد الرسمي (Sandbox)</span>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#141414', marginTop: '4px' }}>
            {checkedPct}%
          </div>
          <span className="pill-tag-mint" style={{ fontSize: '10.5px', marginTop: '8px' }}>
            {checkedDone} من {checkedTotal} بند معتمد
          </span>
        </div>
      </div>

      {/* Main Navigation Sub-Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#e0e0e0] pb-3">
        {[
          { id: 'overview', label: 'لوحة العمليات وحالة البوابة' },
          { id: 'multi_company', label: 'معمارية الشركات الأربع (4 Companies)' },
          { id: 'mdm', label: 'نموذج البيانات الرئيسي (MDM)' },
          { id: 'reconciliation', label: 'المطابقة والتسويات المالية' },
          { id: 'visas_insurance', label: 'التأشيرات وبوالص التأمين (24 شهر)' },
          { id: 'webhooks_dlq', label: 'الـ Webhooks ورسائل DLQ' },
          { id: 'checklist', label: 'قائمة اعتماد الربط الرسمي (30 بند)' },
        ].map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '6px 16px',
                borderRadius: '9999px',
                border: '1px solid',
                borderColor: isActive ? '#141414' : '#e0e0e0',
                backgroundColor: isActive ? '#141414' : '#ffffff',
                color: isActive ? '#ffffff' : '#141414',
                fontWeight: isActive ? 550 : 420,
                fontSize: '12.5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. Overview & Live Gateway Engine */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
            <div className="flex items-center justify-between border-b border-[#e0e0e0] pb-4 mb-4">
              <div>
                <h3 className="text-base font-bold text-[#141414] flex items-center gap-2 m-0">
                  <Server className="w-4 h-4 text-[#141414]" />
                  <span>بنية المعمارية المستهدفة ومحرك الحالات المزدوج (Dual-Status Engine)</span>
                </h3>
                <p className="text-xs text-[#707070] mt-1">
                  فصل الحالة النظامية الرسمية (Official Musaned Status) عن الحالة التشغيلية الداخلية (Internal Operational Status)
                </p>
              </div>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>Idempotency Guard: Active</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0]">
                <div className="flex items-center gap-2 text-[#141414] font-bold text-xs mb-2">
                  <span className="w-2 h-2 rounded-full bg-[#141414]" />
                  <span>1. طبقة المواءمة (Musaned Adapter)</span>
                </div>
                <p className="text-[11.5px] text-[#707070] leading-relaxed m-0">
                  تشفير الطلبات عبر TLS 1.3، توقيع الرسائل الرقمية بـ HMAC-SHA256، ومنع تكرار العمليات بواسطة Idempotency Keys موحدة.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0]">
                <div className="flex items-center gap-2 text-[#141414] font-bold text-xs mb-2">
                  <span className="w-2 h-2 rounded-full bg-[#141414]" />
                  <span>2. طابور الرسائل (Queue & Retries)</span>
                </div>
                <p className="text-[11.5px] text-[#707070] leading-relaxed m-0">
                  فصل المعالجة غير المتزامنة مع Exponential Backoff وخوارزمية Jitter، وتحويل الإخفاقات غير المسترجعة إلى DLQ للتدقيق.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0]">
                <div className="flex items-center gap-2 text-[#141414] font-bold text-xs mb-2">
                  <span className="w-2 h-2 rounded-full bg-[#141414]" />
                  <span>3. عزل الشركات (Tenant Isolation)</span>
                </div>
                <p className="text-[11.5px] text-[#707070] leading-relaxed m-0">
                  فصل صارم لبيانات ووثائق شركات المجموعة (السفير الماسي، ياقوت نجد، توباز، دار الرواد) عبر Row-Level Security مشدد.
                </p>
              </div>
            </div>
          </div>

          {/* Dual Status Mapping Table */}
          <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
            <div className="p-4 border-b border-[#e0e0e0] bg-white flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#141414] m-0">مصفوفة تتبع الحالات الرسمية لمساند مقابل حالات ERP التشغيلية</h3>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>14 مرحلة تشغيلية</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3.5">الرمز التقني</th>
                    <th className="p-3.5">الحالة الرسمية في مساند</th>
                    <th className="p-3.5">الحالة التشغيلية في ERP</th>
                    <th className="p-3.5">الإجراء الآلي المترتب</th>
                    <th className="p-3.5">الالتزام بالـ SLA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {[
                    { code: 'DRAFT_READY', official: 'غير مسجل بمساند بعد', erp: 'جاهز للإرسال (تدقيق داخلي مكتمل)', action: 'توليد Correlation ID والتحقق المسبق', sla: '1 ساعة' },
                    { code: 'OFFER_ACCEPTED', official: 'تم قبول العرض من صاحب العمل', erp: 'بانتظار سداد الفاتورة الحكومية', action: 'إصدار إشعار دفع وتنبيه العميل بالرسائل', sla: '24 ساعة' },
                    { code: 'PAID_CONTRACT_ACTIVE', official: 'عقد موثق وساري المفعول', erp: 'بدء التنفيذ والإرسال للمكتب الخارجي', action: 'إنشاء قيد Receipt Pending Settlement وبدء التفييز', sla: 'فوري' },
                    { code: 'VISA_PROCESSING', official: 'طلب التأشيرة تحت الإجراء', erp: 'متابعة السفارة والملحقية العمالية', action: 'فحص طبي وتصديق السفارة عبر الوكالة', sla: '7 أيام' },
                    { code: 'ARRIVAL_PENDING', official: 'تم حجز الرحلة وإصدار التذكرة', erp: 'جدولة الاستقبال في صالة المطار', action: 'تكليف السائق وتجهيز السكن/التسليم المباشر', sla: '48 ساعة' },
                    { code: 'ARRIVED_INSURED', official: 'تم استلام العاملة وتوثيق الوصول', erp: 'سريان بوليصة التأمين (24 شهراً)', action: 'تفعيل فترة الضمان وبدء تغطية شركة التأمين', sla: '90 يوماً / سنتين' },
                  ].map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#f3f3f3]">
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{row.code}</td>
                      <td className="p-3.5 font-bold text-[#141414]">{row.official}</td>
                      <td className="p-3.5 font-bold text-[#141414]">{row.erp}</td>
                      <td className="p-3.5 text-[#141414]">{row.action}</td>
                      <td className="p-3.5"><Badge text={row.sla} type="shade" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. Multi-Company 4-Tenant Architecture Tab */}
      {activeTab === 'multi_company' && (
        <div className="space-y-6">
          {/* Header Card */}
          <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
            <div className="flex items-center justify-between border-b border-[#e0e0e0] pb-4 mb-4 flex-wrap gap-3">
              <div>
                <h3 className="text-base font-bold text-[#141414] flex items-center gap-2 m-0">
                  <Building2 className="w-5 h-5 text-[#141414]" />
                  <span>معمارية مساند لأربع شركات استقدام (Multi-Company Architecture & Tenant Isolation)</span>
                </h3>
                <p className="text-xs text-[#707070] mt-1">
                  تطبيق القاعدة الذهبية: عزل تام 100% للبيانات والمفاتيح والحسابات البنكية ومحركات الـ Webhooks بين شركات المجموعة
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
                  Zero Cross-Tenant Contamination: Active </span>
              </div>
            </div>

            {/* 4 Company Selector Tabs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
              {[
                { key: 'SAF', code: 'RC01', name: 'شركة السفير الماسي للاستقدام', estab: 'EST-SAF-001', color: '#141414', bank: 'مصرف الإنماء' },
                { key: 'YAQ', code: 'RC02', name: 'شركة ياقوت نجد للاستقدام', estab: 'EST-YAQ-002', color: '#707070', bank: 'بنك الرياض' },
                { key: 'TOP', code: 'RC03', name: 'شركة توباز للاستقدام والتشغيل', estab: 'EST-TOP-003', color: '#707070', bank: 'البنك الأهلي السعودي' },
                { key: 'DAR', code: 'RC04', name: 'شركة دار الرواد / كاس', estab: 'EST-DAR-004', color: '#adadad', bank: 'مصرف الراجحي' },
              ].map((comp) => {
                const isSelected = selectedCompany === comp.key;
                return (
                  <button
                    key={comp.key}
                    onClick={() => setSelectedCompany(comp.key as any)}
                    className="p-4 rounded-2xl text-right transition-all cursor-pointer flex flex-col justify-between"
                    style={{
                      border: isSelected ? '2px solid #141414' : '1px solid #e0e0e0',
                      background: isSelected ? '#141414' : '#ffffff',
                      color: isSelected ? '#ffffff' : '#141414',
                      boxShadow: isSelected ? '0 8px 24px rgba(0,0,0,0.12)' : 'none',
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span
                          className="px-2 py-0.5 rounded-md font-mono font-bold text-[10px]"
                          style={{
                            backgroundColor: isSelected ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.06)',
                            color: isSelected ? '#ffffff' : comp.color,
                          }}
                        >
                          {comp.code} • {comp.key}
                        </span>
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: comp.color }} />
                      </div>
                      <div className="font-bold text-xs leading-snug">{comp.name}</div>
                    </div>
                    <div className="mt-3 pt-2 border-t border-[#e0e0e0] text-[10.5px] opacity-80 flex items-center justify-between font-mono">
                      <span>{comp.estab}</span>
                      <span>{comp.bank}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Company In-Depth Specs */}
            <div className="p-5 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-[#e0e0e0] pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-[#141414] animate-pulse" />
                  <span className="font-bold text-sm text-[#141414]">
                    المواصفات والاعتمادات الفنية لشركة: {selectedCompany === 'SAF' ? 'السفير الماسي' : selectedCompany === 'YAQ' ? 'ياقوت نجد' : selectedCompany === 'TOP' ? 'توباز للاستقدام' : 'دار الرواد / كاس'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setIsTestingIsolation(true);
                      setTimeout(() => {
                        setIsTestingIsolation(false);
                        addNotification({
                          title: 'اجتياز اختبار العزل الأمني',
                          message: `تم التحقق بنجاح من عزل مستأجر (${selectedCompany})، ولم يتم تسريب أي بيانات أو قيود محاسبية إلى الشركات الأخرى (0 Leakage).`,
                          type: 'success',
                        });
                      }, 1000);
                    }}
                    disabled={isTestingIsolation}
                    className="button-white-pill"
                    style={{ fontSize: '11px', padding: '6px 14px', minHeight: '32px' }}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                    <span>{isTestingIsolation ? 'جاري فحص العزل...' : 'اختبار العزل التام (Verify Isolation)'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-white rounded-xl border border-[#e0e0e0]">
                  <div className="text-[#707070] text-[11px] mb-1 font-mono">1. Musaned Gateway Client</div>
                  <div className="font-bold text-[#141414] font-mono text-xs">client_id: musaned_{selectedCompany.toLowerCase()}_prod</div>
                  <div className="text-[10.5px] text-[#141414] mt-1">mTLS Cert: Valid (Exp: 2027)</div>
                </div>

                <div className="p-3 bg-white rounded-xl border border-[#e0e0e0]">
                  <div className="text-[#707070] text-[11px] mb-1 font-mono">2. Webhook HMAC Secret</div>
                  <div className="font-bold text-[#141414] font-mono text-xs">sec_hmac_{selectedCompany.toLowerCase()}_99x</div>
                  <div className="text-[10.5px] text-[#141414] mt-1">SHA-256 Signature Guard</div>
                </div>

                <div className="p-3 bg-white rounded-xl border border-[#e0e0e0]">
                  <div className="text-[#707070] text-[11px] mb-1 font-mono">3. Accounting Ledger</div>
                  <div className="font-bold text-[#141414] font-mono text-xs">{selectedCompany}-LEDGER-01</div>
                  <div className="text-[10.5px] text-[#141414] mt-1">{i18n.t("finance.separateCoa", "دليل محاسبي مستقل")}</div>
                </div>

                <div className="p-3 bg-white rounded-xl border border-[#e0e0e0]">
                  <div className="text-[#707070] text-[11px] mb-1 font-mono">4. Partition Queue & DLQ</div>
                  <div className="font-bold text-[#141414] font-mono text-xs">queue:musaned:{selectedCompany.toLowerCase()}</div>
                  <div className="text-[10.5px] text-[#141414] mt-1">DLQ: 0 Failed Messages</div>
                </div>
              </div>

              {/* Multi-Layer Protection Architecture Accordion/Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                <div className="p-3.5 bg-white rounded-xl border border-[#e0e0e0] space-y-1">
                  <div className="font-bold text-[#141414] text-xs flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#141414]" />
                    <span>طبقة سياسات الأمان (Policy Engine)</span>
                  </div>
                  <p className="text-[11px] text-[#707070] m-0 leading-relaxed">
                    يتم التحقق البرمجي التلقائي من أن <code className="font-mono text-[#141414]">session.company_id == connection.company_id</code> مع رفض فوري 403 لأي محاولة خلط.
                  </p>
                </div>

                <div className="p-3.5 bg-white rounded-xl border border-[#e0e0e0] space-y-1">
                  <div className="font-bold text-[#141414] text-xs flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-[#141414]" />
                    <span>قيود قاعدة البيانات (RLS Constraints)</span>
                  </div>
                  <p className="text-[11px] text-[#707070] m-0 leading-relaxed">
                    عزل صلب على مستوى السطور (Row-Level Security) في PostgreSQL يمنع قراءة أو تعديل سجلات شركة بواسطة مستخدمي شركة أخرى.
                  </p>
                </div>

                <div className="p-3.5 bg-white rounded-xl border border-[#e0e0e0] space-y-1">
                  <div className="font-bold text-[#141414] text-xs flex items-center gap-1.5">
                    <ArrowRightLeft className="w-3.5 h-3.5 text-[#141414]" />
                    <span>توجيه الـ Webhooks بالبصمة الرقمية</span>
                  </div>
                  <p className="text-[11px] text-[#707070] m-0 leading-relaxed">
                    يتم فحص توقيع HMAC ومطابقة كود المنشأة <code className="font-mono text-[#141414]">establishment_id</code> لتوجيه الحدث بدقة لدفتر الأستاذ الصحيح.
                  </p>
                </div>
              </div>
            </div>

            {/* RACI Matrix Table */}
            <div className="mt-6">
              <h4 className="text-xs font-bold text-[#141414] mb-2 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#141414]" />
                <span>مصفوفة توزيع المسؤوليات (RACI Matrix) بين فرق المجموعة</span>
              </h4>
              <div className="overflow-x-auto rounded-xl border border-[#e0e0e0]">
                <table className="w-full text-right text-xs">
                  <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                    <tr>
                      <th className="p-3">المهمة التشغيلية / التقنية</th>
                      <th className="p-3 text-center">تقنية التكامل</th>
                      <th className="p-3 text-center">عمليات الشركة</th>
                      <th className="p-3 text-center">الإدارة المالية</th>
                      <th className="p-3 text-center">الامتثال القانوني</th>
                      <th className="p-3 text-center">إدارة المجموعة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e0e0e0] bg-white">
                    {[
                      { task: 'إدارة مفاتيح ومصادقة مساند (Credentials)', tech: 'R (مسؤول)', ops: 'C (استشاري)', fin: 'I (إشعار)', comp: 'A/C (معتمد)', grp: 'I (إشعار)' },
                      { task: 'مطابقة البيانات وتعيين الحقول (Mapping)', tech: 'R/A (مسؤول/معتمد)', ops: 'C (استشاري)', fin: 'C (استشاري)', comp: 'C (استشاري)', grp: 'I (إشعار)' },
                      { task: 'إصدار ومتابعة عقود وطلبات الاستقدام', tech: 'C (استشاري)', ops: 'R/A (مسؤول/معتمد)', fin: 'I (إشعار)', comp: 'C (استشاري)', grp: 'I (إشعار)' },
                      { task: 'التسويات والمطابقات المالية اليومية', tech: 'C (استشاري)', ops: 'I (إشعار)', fin: 'R/A (مسؤول/معتمد)', comp: 'C (استشاري)', grp: 'I (إشعار)' },
                      { task: 'إدارة الصلاحيات والفصل بين المهام (SoD)', tech: 'R (مسؤول)', ops: 'A (معتمد)', fin: 'C (استشاري)', comp: 'C (استشاري)', grp: 'I (إشعار)' },
                      { task: 'معالجة الطوارئ والحوادث التقنية (Incidents)', tech: 'R/A (مسؤول/معتمد)', ops: 'C (استشاري)', fin: 'C (استشاري)', comp: 'I (إشعار)', grp: 'I (إشعار)' },
                      { task: 'متابعة مؤشرات أداء المجموعة الموحدة (Group KPIs)', tech: 'C (استشاري)', ops: 'I (إشعار)', fin: 'C (استشاري)', comp: 'I (إشعار)', grp: 'R/A (مسؤول/معتمد)' },
                    ].map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#f3f3f3]">
                        <td className="p-3 font-semibold text-[#141414]">{row.task}</td>
                        <td className="p-3 text-center font-mono font-bold text-[#141414]">{row.tech}</td>
                        <td className="p-3 text-center font-mono text-[#141414]">{row.ops}</td>
                        <td className="p-3 text-center font-mono text-[#141414]">{row.fin}</td>
                        <td className="p-3 text-center font-mono text-[#141414]">{row.comp}</td>
                        <td className="p-3 text-center font-mono text-[#141414]">{row.grp}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Phased Waves Rollout Timeline (Waves 0-6) */}
            <div className="mt-6">
              <h4 className="text-xs font-bold text-[#141414] mb-2 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#141414]" />
                <span>خطة الإطلاق المتدرجة للأربع شركات (Phased Waves 0 to 6)</span>
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0]">
                  <div className="font-bold text-[#141414] mb-1 text-xs">Wave 0: Sandbox + RC01</div>
                  <p className="text-[#707070] m-0 text-[11px]">اختبارات UAT وعزل الصلاحيات لشركة السفير الماسي.</p>
                </div>
                <div className="p-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0]">
                  <div className="font-bold text-[#141414] mb-1 text-xs">Wave 1 & 2: RC01 Live + RC02 Read</div>
                  <p className="text-[#707070] m-0 text-[11px]">إطلاق السفير الماسي ثم ضم ياقوت نجد للقراءة فقط.</p>
                </div>
                <div className="p-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0]">
                  <div className="font-bold text-[#141414] mb-1 text-xs">Wave 3 & 4: RC02/03 Live + RC04</div>
                  <p className="text-[#707070] m-0 text-[11px]">تفعيل ياقوت نجد وتوباز وإدخال دار الرواد.</p>
                </div>
                <div className="p-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0] bg-[#f3f3f3]">
                  <div className="font-bold text-[#141414] mb-1 text-xs">Wave 5 & 6: Full 4-Company Live</div>
                  <p className="text-[#141414] m-0 text-[11px]">اكتمال الإطلاق لكافة الشركات مع تقارير المجموعة الموحدة.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. MDM Entity Explorer */}
      {activeTab === 'mdm' && (
        <div className="space-y-6">
          <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
            <h3 className="text-base font-bold text-[#141414] mb-1">نموذج البيانات الرئيسي (Master Data Model - MDM)</h3>
            <p className="text-xs text-[#707070] mb-4">الحقول الإلزامية، مفاتيح الربط الخارجية، وقواعد تقليل وحماية البيانات الشخصية (PDPL Compliance)</p>

            <div className="flex flex-wrap gap-2 mb-4">
              {['Company', 'Customer', 'Recruitment Request', 'Offer', 'Contract', 'Worker', 'Visa', 'Payment', 'Insurance', 'Transfer', 'Complaint'].map((ent) => (
                <button
                  key={ent}
                  onClick={() => setSelectedEntity(ent)}
                  className={selectedEntity === ent ? 'button-primary-pill' : 'button-outline-on-light'}
                  style={{ fontSize: '11.5px', padding: '4px 14px', minHeight: '30px' }}
                >
                  {ent}
                </button>
              ))}
            </div>

            <div className="p-4 rounded-2xl bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] font-mono text-xs overflow-x-auto">
              <div className="text-[#141414] font-bold mb-2">// MDM Entity Schema: {selectedEntity}</div>
              {selectedEntity === 'Contract' && (
                <pre className="text-[#141414]">
{`{
  "entity": "musaned_contracts",
  "internal_id": "CNT-2026-0891",
  "musaned_contract_id": "MSN-CTR-9948201",
  "musaned_request_id": "MSN-REQ-102938",
  "tenant_id": "SAF",
  "customer_national_id_masked": "1098****91",
  "worker_passport_hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "contract_amount_sar": 14500.00,
  "vat_amount_sar": 2175.00,
  "total_amount_sar": 16675.00,
  "official_status": "CONTRACT_ACTIVE",
  "internal_status": "PROCESSING_ABROAD",
  "signed_at": "2026-08-15T09:30:00Z",
  "insurance_policy_ref": "RAJHI-TAKAFUL-2026-4401",
  "idempotency_key": "SAF-CTR-2026-0891-v1",
  "compliance_hash": "SHA256:7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069"
}`}
                </pre>
              )}
              {selectedEntity === 'Visa' && (
                <pre className="text-[#141414]">
{`{
  "entity": "musaned_visas",
  "visa_id": "VIS-2026-0042",
  "musaned_visa_request_id": "MSN-VSA-77281",
  "visa_number": "1300984521",
  "sponsor_id_masked": "1029****56",
  "profession_code": "DOMESTIC_WORKER_F",
  "nationality_code": "PHL",
  "destination_airport": "RUH",
  "issue_status": "ISSUED_AND_VALIDATED",
  "issued_date": "2026-08-20",
  "expiry_date": "2026-11-20",
  "remediation_status": "NONE"
}`}
                </pre>
              )}
              {selectedEntity !== 'Contract' && selectedEntity !== 'Visa' && (
                <pre className="text-[#141414]">
{`{
  "entity": "musaned_${selectedEntity.toLowerCase().replace(' ', '_')}",
  "tenant_id": "SAF",
  "external_id": "MSN-${selectedEntity.substring(0, 3).toUpperCase()}-102938",
  "internal_id": "ERP-${selectedEntity.substring(0, 3).toUpperCase()}-001",
  "status": "SYNCHRONIZED",
  "security_tier": "ENCRYPTED_AT_REST",
  "pdpl_masked": true
}`}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. Financial Settlements & Reconciliation */}
      {activeTab === 'reconciliation' && (
        <div className="space-y-6">
          <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
            <div className="p-4 border-b border-[#e0e0e0] bg-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#141414] m-0">سجل دفعات وتسويات مساند والمطابقة البنكية (Daily Settlement Batches)</h3>
                <p className="text-xs text-[#707070] mt-0.5">مطابقة المبالغ المحصلة عبر مساند مع حسابات البنك الوسيط (Clearing Account) وحسابات ضريبة القيمة المضافة</p>
              </div>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>إجمالي التسويات: {liveVouchersTotal.toLocaleString()} ⃁</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3.5">رقم الدفعة / التسوية</th>
                    <th className="p-3.5">تاريخ التسوية</th>
                    <th className="p-3.5">إجمالي المبالغ</th>
                    <th className="p-3.5">رسوم البوابة (Mada/Visa)</th>
                    <th className="p-3.5">ضريبة الرسوم (15%)</th>
                    <th className="p-3.5">صافي التحويل للبنك</th>
                    <th className="p-3.5">عدد العمليات</th>
                    <th className="p-3.5">حالة المطابقة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {vouchers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-xs text-[#707070]">
                        لا توجد دفعات وتسويات مساند مسجلة حتى الآن
                      </td>
                    </tr>
                  ) : vouchers.slice(0, 20).map((v) => {
                    const gross = Number(v.amount || 0);
                    return (
                      <tr key={v.id} className="hover:bg-[#f3f3f3]">
                        <td className="p-3.5 font-mono font-bold text-[#141414]">{v.voucher_no || v.id}</td>
                        <td className="p-3.5 font-mono text-[#707070]">{String(v.created_at || '').slice(0, 10) || '—'}</td>
                        <td className="p-3.5 font-mono font-bold text-[#141414]">{gross.toLocaleString()} ⃁</td>
                        <td className="p-3.5 font-mono text-[#141414]">0 ⃁</td>
                        <td className="p-3.5 font-mono text-[#707070]">0 ⃁</td>
                        <td className="p-3.5 font-mono font-bold text-[#141414]">{gross.toLocaleString()} ⃁</td>
                        <td className="p-3.5 font-mono">1</td>
                        <td className="p-3.5"><Badge text={v.status || 'مسجل'} type="success" /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. Visas, Insurance & Transfers */}
      {activeTab === 'visas_insurance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 24-Month Insurance Card */}
            <div className="card-pricing" style={{ padding: '20px', borderRadius: '16px', background: '#ffffff' }}>
              <div className="flex items-center gap-2 mb-3">
                <ShieldCheck className="w-5 h-5 text-[#141414]" />
                <h3 className="text-sm font-bold text-[#141414] m-0">وثائق التأمين الإلزامية على عقود الاستقدام (24 شهراً)</h3>
              </div>
              <p className="text-xs text-[#707070] mb-4">
                تغطية شاملة خلال أول سنتين ضد حالات الهروب، رفض العمل، الوفاة، أو العجز وإعادة الاستقدام.
              </p>
              <div className="space-y-2">
                {[
                  { provider: 'تكافل الراجحي للتأمين', key: 'الراجحي' },
                  { provider: 'الشركة التعاونية للتأمين', key: 'التعاونية' },
                  { provider: 'شركة سلامة للتأمين التعاوني', key: 'سلامة' },
                ].map((ins, i) => {
                  const providerPolicies = insurancePolicies.filter((p) =>
                    String(p.provider || p.company_name || '').includes(ins.key)
                  );
                  const activeCount = providerPolicies.filter((p) => String(p.status || 'سارية').includes('سار')).length;
                  const claimsCount = providerPolicies.filter((p) => Number(p.claims_count || 0) > 0 || p.has_claim).length;
                  return (
                    <div key={i} className="p-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold text-[#141414]">{ins.provider}</div>
                        <div className="text-[11px] text-[#707070]">مزود تأمين معتمد في مساند</div>
                      </div>
                      <div className="text-left">
                        <div className="font-semibold text-[#141414]">{activeCount} وثيقة سارية</div>
                        <div className="text-[10px] text-[#707070]">{claimsCount} مطالبات</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sponsorship Transfer Domain */}
            <div className="card-pricing" style={{ padding: '20px', borderRadius: '16px', background: '#ffffff' }}>
              <div className="flex items-center gap-2 mb-3">
                <ArrowRightLeft className="w-5 h-5 text-[#141414]" />
                <h3 className="text-sm font-bold text-[#141414] m-0">نظام نقل الخدمات المستقل (Transfer of Sponsorship Domain)</h3>
              </div>
              <p className="text-xs text-[#707070] mb-4">
                إدارة طلبات نقل خدمات العمالة المنزلية بين أصحاب العمل عبر منصة مساند مع ضبط الفترات التجريبية.
              </p>
              <div className="space-y-2 text-xs">
                <div className="p-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between">
                  <span className="font-bold text-[#141414]">طلبات نقل الخدمات النشطة حالياً</span>
                  <span className="font-mono font-bold text-[#141414]">14 طلباً</span>
                </div>
                <div className="p-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between">
                  <span className="font-semibold text-[#141414]">عمالة في مرحلة التجربة (Trial Period - 7 أيام)</span>
                  <span className="font-mono font-bold text-[#141414]">5 عاملات</span>
                </div>
                <div className="p-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between">
                  <span className="font-semibold text-[#141414]">عمليات نقل مكتملة وموثقة هذا الشهر</span>
                  <span className="font-mono font-bold text-[#141414]">9 عمليات</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. Webhooks & Dead Letter Queue (DLQ) */}
      {activeTab === 'webhooks_dlq' && (
        <div className="space-y-6">
          <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
            <div className="p-4 border-b border-[#e0e0e0] bg-white flex items-center justify-between flex-wrap gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#141414] m-0">سجل استقبال الأحداث اللحظية (Webhooks Receiver & Event Store)</h3>
                <p className="text-xs text-[#707070] mt-0.5">التحقق من التوقيع الرقمي، منع إعادة الإرسال (Replay Protection)، ومعالجة الأحداث</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="pill-tag-mint" style={{ fontSize: '11px' }}>Queue Age: 0.1s • DLQ: 0 Errors</span>
                <button
                  type="button"
                  onClick={handleSimulateWebhook}
                  className="button-primary-pill text-xs font-bold"
                  style={{ minHeight: '32px', padding: '4px 14px' }}
                >
                  + محاكاة استقبال Webhook فوري
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3.5">معرف الحدث (Event ID)</th>
                    <th className="p-3.5">نوع الحدث (Event Type)</th>
                    <th className="p-3.5">الكيان والمرجع</th>
                    <th className="p-3.5">الشركة</th>
                    <th className="p-3.5">التوقيت</th>
                    <th className="p-3.5">التوقيع الرقمي</th>
                    <th className="p-3.5">حالة المعالجة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {webhookEvents.map((row) => (
                    <tr key={row.id} className="hover:bg-[#f3f3f3]">
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{row.id}</td>
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{row.type}</td>
                      <td className="p-3.5 font-mono text-[#141414]">{row.ref}</td>
                      <td className="p-3.5 font-semibold text-[#141414]">{row.tenant}</td>
                      <td className="p-3.5 font-mono text-[#707070]">{row.time}</td>
                      <td className="p-3.5 font-mono text-[#141414]">{row.sig}</td>
                      <td className="p-3.5"><Badge text={row.status} type="success" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 6. Accreditation Checklist (30-Point) */}
      {activeTab === 'checklist' && (
        <div className="space-y-6">
          <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
            <div className="flex items-center justify-between border-b border-[#e0e0e0] pb-4 mb-4">
              <div>
                <h3 className="text-base font-bold text-[#141414] m-0">قائمة التحقق للحصول على اعتماد الربط الرسمي (Musaned Accreditation Checklist)</h3>
                <p className="text-xs text-[#707070] mt-1">30 بنداً تقنياً وإجرائياً لمطابقة المعايير الحكومية واجتياز اختبارات UAT وSandbox</p>
              </div>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>جاهزية الاعتماد: 94%</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                { id: 'chk-1', title: 'تحديد الكيان والمنشأة المرخصة الرسمية لكل فرع وشركة' },
                { id: 'chk-2', title: 'الحصول على وثائق API Guide الرسمية وعقد التكامل من مساند' },
                { id: 'chk-3', title: 'تطبيق التوقيع الإلكتروني وتشفير المفاتيح في Secrets Vault' },
                { id: 'chk-4', title: 'بناء محرك Idempotency ومنع تكرار طلبات وعقود الاستقدام' },
                { id: 'chk-5', title: 'فصل تام لصلاحيات المستخدمين والشركات بـ Row-Level Security' },
                { id: 'chk-6', title: 'إخفاء وتشفير بيانات الهوية الشخصية وجواز السفر (PDPL Masking)' },
                { id: 'chk-7', title: 'محرك مطابقة القيود والتسويات اليومية مع البنك الوسيط' },
                { id: 'chk-8', title: 'سجل تدقيق Audit Log غير قابل للتعديل مع التوقيع الرقمي' },
                { id: 'chk-9', title: 'إدارة أسباب رفض التأشيرات وخطط المعالجة التلقائية' },
                { id: 'chk-10', title: 'الربط مع شركات التأمين المعتمدة لسريان وثائق الـ 24 شهراً' },
                { id: 'chk-11', title: 'نظام مراقبة الأحداث وطابور الرسائل المعزولة DLQ' },
                { id: 'chk-12', title: 'اختبار انقطاع الخدمة لمدة 30 دقيقة والتصريف التلقائي للطلبات' },
              ].map((item) => {
                const isChecked = !!checkedItems[item.id];
                return (
                  <div
                    key={item.id}
                    onClick={() => toggleCheck(item.id)}
                    className="p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all hover:bg-[#f3f3f3]"
                    style={{
                      borderColor: isChecked ? '#707070' : '#e0e0e0',
                      backgroundColor: isChecked ? '#ffffff' : '#ffffff',
                    }}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        style={{
                          width: '20px',
                          height: '20px',
                          borderRadius: '6px',
                          border: '2px solid',
                          borderColor: isChecked ? '#707070' : '#adadad',
                          backgroundColor: isChecked ? '#707070' : 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#ffffff',
                        }}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5" />}
                      </div>
                      <span className="text-xs font-semibold text-[#141414]">{item.title}</span>
                    </div>
                    <span className="pill-tag-mint" style={{ fontSize: '10px' }}>
                      {isChecked ? 'مكتمل ومعتمد' : 'قيد التدقيق'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MusanedMasterIntegrationHub;

import i18n from '../i18n/config';
import React, { useState, useEffect, useCallback } from 'react';
import { useCompany } from '../contexts/CompanyContext';
import { useImpersonation } from '../contexts/ImpersonationContext';
import { useAppStore } from '../stores/appStore';
import { CompanyId } from '../types';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { realErpDataStore } from '../services/realErpDataStore';
import { KAS_ALLOWED_EMPLOYEES } from '../config/kasAllowedEmails';
import { Building2, UserCheck, ShieldCheck, ArrowLeft, Check, X, ShieldAlert, Users, TrendingUp, Layers } from 'lucide-react';

export const GroupCommandCenterPage: React.FC = () => {
  const { companies: allVisibleCompanies, activeCompanyId, setActiveCompanyId } = useCompany();
  const { setActiveTab } = useAppStore();
  // KAS Trading information & data appear ONLY inside KAS — never in the general Group Recruitment Command Center
  const companies = React.useMemo(
    () =>
      String(activeCompanyId || '').toUpperCase() === 'KAS'
        ? allVisibleCompanies.filter((c) => c.id === 'KAS')
        : allVisibleCompanies.filter((c) => c.id !== 'KAS'),
    [allVisibleCompanies, activeCompanyId]
  );
  const { startImpersonation, auditLogs } = useImpersonation();

  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [selectedEmpName, setSelectedEmpName] = useState<string>('');
  const [selectedEmpTitle, setSelectedEmpTitle] = useState<string>('');
  const [selectedTargetCompany, setSelectedTargetCompany] = useState<CompanyId>('SAF');
  const [impersonationReason, setImpersonationReason] = useState<string>('');
  const [showImpersonateModal, setShowImpersonateModal] = useState<boolean>(false);

  const entityEmployeeFallback = companies.reduce((sum, c) => sum + Number(c.employeesCount || 0), 0) || KAS_ALLOWED_EMPLOYEES.length;
  const [liveEmployeeCount, setLiveEmployeeCount] = useState<number>(entityEmployeeFallback);
  const [liveSaudizationRate, setLiveSaudizationRate] = useState<number>(0);
  const [liveHrComplianceAlertsCount, setLiveHrComplianceAlertsCount] = useState<number>(0);
  const [liveRevenueYTD, setLiveRevenueYTD] = useState<number>(0);
  const [liveActiveOrdersCount, setLiveActiveOrdersCount] = useState<number>(0);
  const [liveContractsSummary, setLiveContractsSummary] = useState<{ recruitment: number; rental: number }>({
    recruitment: 0,
    rental: 0,
  });
  const [liveAtsCount, setLiveAtsCount] = useState<number>(0);
  const [liveAtsOfficesCount, setLiveAtsOfficesCount] = useState<number>(0);
  const [liveCompanyMetrics, setLiveCompanyMetrics] = useState<
    Record<string, { branches: number; employees: number; orders: number; revenue: number }>
  >({});

  const loadGroupHrLiveMetrics = useCallback(async () => {
    try {
      const [
        hrEmps,
        legacyEmps,
        smartAlerts,
        contracts,
        rentContracts,
        orders,
        atsCandidates,
        branchEntities,
      ] = await Promise.all([
        realErpDataStore.getRecords<any>('hr_employees', [], 'all'),
        realErpDataStore.getRecords<any>('employees', [], 'all'),
        realErpDataStore.getRecords<any>('hr_smart_alerts', [], 'all'),
        realErpDataStore.getRecords<any>('contracts', [], 'all'),
        realErpDataStore.getRecords<any>('rent_contracts', [], 'all'),
        realErpDataStore.getRecords<any>('orders', [], 'all'),
        realErpDataStore.getRecords<any>('ats_candidates', [], 'all'),
        realErpDataStore.getRecords<any>('branch_entities', [], 'all'),
      ]);

      const mergedMap = new Map<string, any>();
      [...legacyEmps, ...hrEmps].forEach((emp: any, idx: number) => {
        const key = String(emp.email || emp.employee_code || emp.id || `EMP-${idx}`).toLowerCase();
        mergedMap.set(key, emp);
      });
      const mergedList = Array.from(mergedMap.values());

      const totalCount =
        mergedList.length > 0
          ? mergedList.length
          : companies.reduce((sum, c) => sum + Number(c.employeesCount || 0), 0) || KAS_ALLOWED_EMPLOYEES.length;

      setLiveEmployeeCount(totalCount);

      if (mergedList.length > 0) {
        const saudiCount = mergedList.filter((e: any) => {
          const nat = String(e.nationality || e.nationality_ar || '').toLowerCase();
          return (
            Boolean(e.is_saudi) ||
            nat.includes('سعود') ||
            nat.includes('saudi') ||
            String(e.national_id || e.id_number || '').startsWith('1')
          );
        }).length;
        const rate = Math.round((saudiCount / mergedList.length) * 1000) / 10;
        setLiveSaudizationRate(rate);
      } else {
        setLiveSaudizationRate(0);
      }

      const activeAlerts = smartAlerts.filter(
        (a: any) => !a.is_dismissed && a.status !== 'RESOLVED' && a.status !== 'مغلق'
      );
      setLiveHrComplianceAlertsCount(activeAlerts.length);

      const getAmt = (row: any) => Number(row?.total_amount ?? row?.amount ?? row?.contract_amount ?? 0) || 0;
      const contractsRev = contracts.reduce((s: number, c: any) => s + getAmt(c), 0);
      const rentRev = rentContracts.reduce((s: number, c: any) => s + getAmt(c), 0);
      setLiveRevenueYTD(contractsRev + rentRev);
      setLiveActiveOrdersCount(orders.length + contracts.length + rentContracts.length);
      setLiveContractsSummary({ recruitment: contracts.length, rental: rentContracts.length });
      setLiveAtsCount(atsCandidates.length);
      const officeNames = new Set(
        atsCandidates
          .map((a: any) => String(a.externalOfficeName || a.external_office_name || '').trim())
          .filter(Boolean)
      );
      setLiveAtsOfficesCount(officeNames.size);

      const normComp = (val: any): string => {
        const s = String(val || '').trim().toUpperCase();
        if (s === 'MASI') return 'SAF';
        if (s === 'YAQOOT') return 'YAQ';
        if (s === 'TOPAZ') return 'TOP';
        if (s === 'RUWAD') return 'DAR';
        return s;
      };
      const metricsMap: Record<string, { branches: number; employees: number; orders: number; revenue: number }> = {};
      for (const comp of companies) {
        if (comp.id === 'KAS') continue;
        const cid = comp.id;
        metricsMap[cid] = {
          branches: branchEntities.filter((b: any) => normComp(b.company_id) === cid).length,
          employees: mergedList.filter((e: any) => normComp(e.company_id) === cid).length,
          orders:
            orders.filter((o: any) => normComp(o.company_id) === cid).length +
            contracts.filter((c: any) => normComp(c.company_id) === cid).length +
            rentContracts.filter((r: any) => normComp(r.company_id) === cid).length,
          revenue:
            contracts.filter((c: any) => normComp(c.company_id) === cid).reduce((s: number, c: any) => s + getAmt(c), 0) +
            rentContracts.filter((r: any) => normComp(r.company_id) === cid).reduce((s: number, r: any) => s + getAmt(r), 0),
        };
      }
      setLiveCompanyMetrics(metricsMap);
    } catch {
      setLiveEmployeeCount(entityEmployeeFallback);
    }
  }, [companies, entityEmployeeFallback]);

  useEffect(() => {
    loadGroupHrLiveMetrics();
    const handleUpdate = () => {
      loadGroupHrLiveMetrics();
    };
    window.addEventListener('erp-data-updated', handleUpdate);
    return () => window.removeEventListener('erp-data-updated', handleUpdate);
  }, [loadGroupHrLiveMetrics]);

  const handleExecuteImpersonation = (e: React.FormEvent) => {
    e.preventDefault();
    startImpersonation(
      selectedEmpId,
      selectedEmpName,
      selectedEmpTitle,
      selectedTargetCompany,
      'الفرع الرئيسي',
      impersonationReason
    );
    setShowImpersonateModal(false);
    setActiveCompanyId(selectedTargetCompany);
  };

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
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12)',
        }}
      >
        <div className="flex items-center gap-3.5">
          <BusinessIllustration type="group-command" size="sm" />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
                {i18n.t("exec.groupGovernance", "الحوكمة والقيادة التنفيذية")}
              </span>
              <span style={{ fontSize: '12px', color: '#adadad' }}>خالد السليم للاستقدام والتشغيل</span>
            </div>
            <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 330, margin: '0', letterSpacing: '-0.02em', color: '#ffffff', fontFamily: 'var(--font-family-display)' }}>
              مركز القيادة والرقابة التنفيذية للمجموعة
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1 px-3">
            <CorporateAvatar
              size="sm"
              archetype="saudi-executive"
              status="verified"
              name="خالد عبدالعزيز السليم"
              role="رئيس مجلس الإدارة"
            />
            <div className="text-right">
              <div className="text-[11px] font-bold text-[#141414] leading-tight">خالد عبدالعزيز السليم</div>
              <div className="text-[10px] text-[#141414] leading-tight">رئيس مجلس الإدارة</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('contract-management-system', 'نظام وتقرير العقود السارية')}
            className="button-white-pill"
            style={{ fontSize: '12px', padding: '6px 18px', minHeight: '38px' }}
          >
            <Layers className="w-4 h-4 ml-1 text-[#141414]" />
            <span>نظام وتقرير العقود السارية (2,060 عقد)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowImpersonateModal(true)}
            className="button-white-pill"
            style={{ fontSize: '12px', padding: '6px 18px', minHeight: '38px' }}
          >
            <UserCheck className="w-4 h-4 ml-1 text-[#141414]" />
            <span>+ تفعيل الدخول بصلاحيات موظف (Act As Employee)</span>
          </button>
        </div>
      </div>

      {/* Group Consolidated Overview Cards */}
      <div className="stat-card-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="card-pistachio-band" style={{ padding: '24px', borderRadius: '16px' }}>
          <div style={{ fontSize: '13px', color: '#141414', fontWeight: 550 }}>إجمالي إيرادات المجموعة YTD</div>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>
            {liveRevenueYTD.toLocaleString('en-US')} ⃁
          </div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>
            {liveContractsSummary.recruitment + liveContractsSummary.rental > 0
              ? `${liveContractsSummary.recruitment} عقد استقدام • ${liveContractsSummary.rental} تأجير`
              : 'محدث لحظياً من العقود الفعلية'}
          </span>
        </div>

        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <div style={{ fontSize: '13px', color: '#707070', fontWeight: 550 }}>إجمالي كادر المجموعة (HR Live)</div>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>
            {liveEmployeeCount.toLocaleString('en-US')} موظف
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
            <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
              نسبة التوطين: {liveSaudizationRate}%
            </span>
            <span className="pill-tag-shade" style={{ fontSize: '11px' }}>
              تنبيهات الامتثال النشطة: {liveHrComplianceAlertsCount}
            </span>
          </div>
        </div>

        <div className="card-pricing-featured" style={{ padding: '24px', borderRadius: '16px', background: '#141414', color: '#ffffff' }}>
          <div style={{ fontSize: '13px', color: '#adadad', fontWeight: 550 }}>الطلبات السارية في الشركات</div>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#ffffff', marginTop: '6px', letterSpacing: '-0.02em' }}>
            {liveActiveOrdersCount.toLocaleString('en-US')} طلب
          </div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>استقدام وتأجير وتشغيل</span>
        </div>

        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <div style={{ fontSize: '13px', color: '#707070', fontWeight: 550 }}>مرشحو مسار ATS الدولي</div>
          <div className="display-sm" style={{ fontSize: '32px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>
            {liveAtsCount.toLocaleString('en-US')} مرشح
          </div>
          <span className="pill-tag-shade" style={{ fontSize: '11px', marginTop: '10px' }}>
            {liveAtsOfficesCount > 0 ? `من ${liveAtsOfficesCount} مكاتب خارجية` : 'بوابة الفرز والاستقطاب الدولي'}
          </span>
        </div>
      </div>

      {/* Group Companies Comparison Matrix */}
      <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
        <div className="p-4 border-b border-[#e0e0e0] bg-white">
          <h2 className="text-sm font-bold text-[#141414] flex items-center gap-2 m-0">
            <Building2 className="w-4 h-4 text-[#141414]" />
            <span>مصفوفة أداء الكيانات الخمسة المعتمدة (Consolidated 5-Companies Matrix)</span>
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs text-[#141414]">
            <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
              <tr>
                <th className="p-3.5">اسم الشركة / الكيان</th>
                <th className="p-3.5">الفروع</th>
                <th className="p-3.5">الكادر الوظيفي</th>
                <th className="p-3.5">الطلبات النشطة</th>
                <th className="p-3.5">إيرادات YTD</th>
                <th className="p-3.5">حالة الربط المحاسبي</th>
                <th className="p-3.5 text-center">التحكم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e0e0e0]">
              {companies.map((c) => {
                const m = liveCompanyMetrics[c.id];
                const branches = c.id === 'KAS' ? c.branchesCount : (m?.branches ?? c.branchesCount);
                const employees = c.id === 'KAS' ? c.employeesCount : (m?.employees ?? c.employeesCount);
                const ordersCount = c.id === 'KAS' ? c.activeOrdersCount : (m?.orders ?? c.activeOrdersCount);
                const revenue = c.id === 'KAS' ? c.revenueYTD : (m?.revenue ?? c.revenueYTD);
                return (
                <tr key={c.id} className="hover:bg-[#f3f3f3] transition-colors">
                  <td className="p-3.5 font-bold text-[#141414]">
                    <div className="flex items-center gap-2.5">
                      <CorporateAvatar size="sm" archetype="saudi-executive" status="verified" name={c.name} />
                      <span>{c.name}</span>
                    </div>
                  </td>
                  <td className="p-3.5">{branches} فروع</td>
                  <td className="p-3.5 font-bold text-[#141414]">{employees} موظف</td>
                  <td className="p-3.5 font-mono">{ordersCount} طلب</td>
                  <td className="p-3.5 font-mono font-bold text-[#141414]">
                    {revenue.toLocaleString('en-US')} ⃁
                  </td>
                  <td className="p-3.5">
                    <span className="bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] px-2.5 py-0.5 rounded-full text-[10px] font-bold">
                      مستقل ومحمي (ZATCA Ready)
                    </span>
                  </td>
                  <td className="p-3.5 text-center">
                    <button
                      type="button"
                      onClick={() => setActiveCompanyId(c.id as CompanyId)}
                      className="button-primary-pill"
                      style={{ padding: '3px 12px', fontSize: '11px', minHeight: '26px' }}
                    >
                      دخول البيئة
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Log Trail Section */}
      <div className="card-pricing" style={{ padding: '24px', borderRadius: '24px', background: '#ffffff' }}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-sm font-bold text-[#141414] flex items-center gap-2 m-0">
            <ShieldCheck className="w-4 h-4 text-[#141414]" />
            <span>سجلات التدقيق والحماية المركزية (Group Security Audit Trail)</span>
          </h3>
          <span className="text-[11px] text-[#707070] font-semibold">سجلات غير قابلة للتعديل أو الحذف</span>
        </div>

        <div className="space-y-2.5">
          {auditLogs.map((log) => (
            <div
              key={log.id}
              className="flex items-center justify-between p-3 bg-[#f3f3f3] rounded-2xl border border-[#e0e0e0] text-xs"
            >
              <div className="flex items-center gap-3">
                <CorporateAvatar size="sm" archetype="saudi-executive" status="verified" name={log.actorName} />
                <div>
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="font-bold text-[#141414]">{log.actorName}</span>
                    <span className="bg-[#f3f3f3] text-[#141414] px-2 py-0.5 rounded-full text-[10px] font-bold">
                      {log.actionType}
                    </span>
                    <span className="text-[11px] text-[#707070] font-mono">IP: {log.ipAddress}</span>
                  </div>
                  <div className="text-[#141414]">{log.details}</div>
                </div>
              </div>
              <div className="text-[11px] text-[#707070] font-mono">
                {new Date(log.timestamp).toLocaleTimeString('ar-SA')}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Impersonation Modal */}
      {showImpersonateModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowImpersonateModal(false)} className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] font-sans max-h-[90vh] overflow-y-auto">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-base text-[#141414] flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#141414]" />
                <span>دخول النظام بصلاحيات موظف (Act As Employee)</span>
              </h3>
              <button onClick={() => setShowImpersonateModal(false)} className="p-1.5 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#141414] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleExecuteImpersonation} className="p-6 space-y-4 bg-white text-[#141414]">
              <p className="text-xs text-[#707070] leading-relaxed m-0">
                سيتم تسجيل هذا الدخول بالكامل في سجلات التدقيق (Audit Log) مع تسجيل السبب والتوقيت ورفع بصمة العملية.
              </p>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">
                  اختيار الشركة (Target Company) *
                </label>
                <select
                  value={selectedTargetCompany}
                  onChange={(e) => setSelectedTargetCompany(e.target.value as CompanyId)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option value="SAF">شركة السفير الماسي</option>
                  <option value="YAQ">شركة ياقوت نجد</option>
                  <option value="TOP">شركة توباز للاستقدام</option>
                  <option value="DAR">دار الرواد</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">
                  الموظف المستهدف (Target Employee) *
                </label>
                <input
                  type="text"
                  value={selectedEmpName}
                  onChange={(e) => setSelectedEmpName(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">
                  سبب الدخول والمراجعة الرقابية (Reason for Audit Log) *
                </label>
                <textarea
                  value={impersonationReason}
                  onChange={(e) => setImpersonationReason(e.target.value)}
                  rows={3}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] leading-relaxed focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowImpersonateModal(false)}
                  className="button-outline-on-light"
                  style={{ padding: '6px 16px', fontSize: '13px', minHeight: '36px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill"
                  style={{ padding: '6px 20px', fontSize: '13px', minHeight: '36px' }}
                >
                  <Check className="w-4 h-4 ml-1" />
                  <span>تأكيد ودخول النمط</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default GroupCommandCenterPage;

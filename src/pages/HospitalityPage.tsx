import { useCallback, useEffect, useState } from 'react';
import type { HospCompanySettings } from '../types/hospitality';
import {
  Activity,
  Clock,
  Coffee,
  FileSpreadsheet,
  FileText,
  MapPin,
  Maximize2,
  Megaphone,
  Minimize2,
  ReceiptText,
  SlidersHorizontal,
  Tablet,
} from '../hospitality/shared/HospIcons';
import { useFullscreenState } from '../hospitality/shared/fullscreen';
import { hospErrorMessage } from '../hospitality/shared/hospitalityLogic';
import { HospitalityLottie } from '../hospitality/shared/HospitalityLottie';
import { getManageableCompanies, listCompanySettings, updateCompanySettings } from '../services/hospitalityService';
import { DevicesPanel } from '../components/hospitality/DevicesPanel';
import { LocationsPanel } from '../components/hospitality/LocationsPanel';
import { StationsPanel } from '../components/hospitality/StationsPanel';
import { MenuPanel } from '../components/hospitality/MenuPanel';
import { PromotionsPanel } from '../components/hospitality/PromotionsPanel';
import { LiveOperationsPanel } from '../components/hospitality/LiveOperationsPanel';
import { HospitalityReportsPanel } from '../components/hospitality/HospitalityReportsPanel';
import { MonthlyPostingsPanel } from '../components/hospitality/MonthlyPostingsPanel';
import { HospitalityAuditLogPanel } from '../components/hospitality/HospitalityAuditLogPanel';
import { SettingsPanel } from '../components/hospitality/SettingsPanel';
import { Button, Notice, Pill } from '../components/hospitality/HospUi';

type Tab = 'live' | 'devices' | 'locations' | 'stations' | 'menu' | 'promos' | 'reports' | 'accounting' | 'audit' | 'settings';

const TABS: Array<{ id: Tab; label: string; Icon: typeof Coffee }> = [
  { id: 'live', label: 'المتابعة الحية', Icon: Activity },
  { id: 'devices', label: 'الأجهزة وQR', Icon: Tablet },
  { id: 'locations', label: 'الأماكن والمفضلات', Icon: MapPin },
  { id: 'stations', label: 'الأقسام وأوقات العمل', Icon: Clock },
  { id: 'menu', label: 'المنيو والصور', Icon: Coffee },
  { id: 'promos', label: 'العروض الترويجية', Icon: Megaphone },
  { id: 'reports', label: 'التقارير والتصدير', Icon: FileSpreadsheet },
  { id: 'accounting', label: 'القيود الشهرية', Icon: ReceiptText },
  { id: 'audit', label: 'سجل الرقابة', Icon: FileText },
  { id: 'settings', label: 'الإعدادات', Icon: SlidersHorizontal },
];

const COMPANY_LABELS: Record<string, string> = {
  SAF: 'السفير الماسي',
  YAQ: 'ياقوت نجد',
  TOP: 'توباز',
  KAS: 'كاس التجارية',
  DAR: 'دار الرواد',
  HOLDING: 'القابضة',
};

export function HospitalityPage() {
  const [settings, setSettings] = useState<HospCompanySettings[]>([]);
  const [manageable, setManageable] = useState<string[]>([]);
  const [companyId, setCompanyId] = useState<string>('');
  const [tab, setTab] = useState<Tab>('menu');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { isFullscreen, toggleFullscreen } = useFullscreenState();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rows, canManage] = await Promise.all([listCompanySettings(), getManageableCompanies()]);
      setSettings(rows);
      setManageable(canManage);
      setCompanyId(prev => (prev && rows.some(r => r.company_id === prev) ? prev : rows[0]?.company_id ?? ''));
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const current = settings.find(s => s.company_id === companyId);
  const isGroupAdmin = manageable.includes('*');
  const canManage = isGroupAdmin || manageable.includes(companyId);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5 p-4 md:p-6" dir="rtl">
      <header className="flex items-center justify-between gap-4 rounded-[24px] border border-[#f0f0f0] bg-white p-5">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-semibold text-[#141414]">إدارة الضيافة وطلبات المكاتب.</h1>
          <p className="text-sm font-light text-[#707070]">
            منظومة طلبات الكوفي والمطبخ لزوار المكاتب وقاعات الاجتماعات. تعمل تابلتات الزوار والبار والمطبخ والتوصيل على{' '}
            <a href="https://cafe.kas-erp.com" target="_blank" rel="noreferrer" className="font-semibold text-[#141414] underline">
              cafe.kas-erp.com
            </a>{' '}
            وتُربط عبر رمز QR من تبويب الأجهزة.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'إنهاء ملء الشاشة' : 'تكبير ملء الشاشة'}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-3.5 py-2 text-xs font-semibold text-[#141414] hover:bg-[#e5e5e5]"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            <span>{isFullscreen ? 'تصغير الشاشة' : 'تكبير الشاشة'}</span>
          </button>
          <HospitalityLottie scene="espresso" className="hidden h-24 w-36 shrink-0 sm:inline-flex" />
        </div>
      </header>

      {error && <Notice tone="error">{error}</Notice>}
      {loading && !settings.length && <Notice>جار التحميل</Notice>}
      {!loading && !error && settings.length === 0 && (
        <Notice>لا تملك صلاحية عرض الضيافة لأي شركة. تواصل مع مدير المجموعة.</Notice>
      )}

      {settings.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="الشركة">
          {settings.map(s => (
            <button
              key={s.company_id}
              type="button"
              role="tab"
              aria-selected={companyId === s.company_id}
              onClick={() => setCompanyId(s.company_id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${
                companyId === s.company_id ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e0e0e0]'
              }`}
            >
              {COMPANY_LABELS[s.company_id] ?? s.company_id}
              {!s.enabled && <span className="ms-1 text-xs opacity-70">(متوقفة)</span>}
            </button>
          ))}
        </div>
      )}

      {current && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Pill>{COMPANY_LABELS[current.company_id] ?? current.company_id}</Pill>
            {!current.enabled && (
              <>
                <Pill tone="bad">الخدمة متوقفة لهذه الشركة</Pill>
                {isGroupAdmin && (
                  <Button
                    onClick={() =>
                      void updateCompanySettings(current.company_id, { enabled: true })
                        .then(saved => setSettings(rows => rows.map(r => (r.company_id === saved.company_id ? saved : r))))
                        .catch(e => setError(hospErrorMessage(e)))
                    }
                  >
                    تفعيل خدمة الضيافة الآن
                  </Button>
                )}
              </>
            )}
            {!canManage && <Pill tone="warn">عرض فقط - لست مسؤول ضيافة لهذه الشركة</Pill>}
          </div>

          <nav className="flex gap-1 overflow-x-auto rounded-full bg-[#f3f3f3] p-1" role="tablist" aria-label="أقسام الضيافة">
            {TABS.map(t => {
              const Icon = t.Icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${
                    tab === t.id ? 'bg-white text-[#141414]' : 'text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>

          <section key={`${current.company_id}-${tab}`}>
            {tab === 'live' && <LiveOperationsPanel companyId={current.company_id} settings={current} canManage={canManage} />}
            {tab === 'devices' && <DevicesPanel companyId={current.company_id} settings={current} canManage={canManage} />}
            {tab === 'locations' && <LocationsPanel companyId={current.company_id} canManage={canManage} />}
            {tab === 'stations' && <StationsPanel companyId={current.company_id} timezone={current.timezone} canManage={canManage} />}
            {tab === 'menu' && <MenuPanel companyId={current.company_id} canManage={canManage} />}
            {tab === 'promos' && (
              <PromotionsPanel
                settings={current}
                companyId={current.company_id}
                canManage={canManage}
                onSaved={saved => setSettings(rows => rows.map(r => (r.company_id === saved.company_id ? saved : r)))}
              />
            )}
            {tab === 'reports' && (
              <HospitalityReportsPanel
                companyId={current.company_id}
                companyLabel={COMPANY_LABELS[current.company_id] ?? current.company_id}
                canManage={canManage}
              />
            )}
            {tab === 'accounting' && <MonthlyPostingsPanel companyId={current.company_id} canManage={canManage} />}
            {tab === 'audit' && <HospitalityAuditLogPanel companyId={current.company_id} timeZone={current.timezone} />}
            {tab === 'settings' && (
              <SettingsPanel
                settings={current}
                canManage={canManage}
                canManageGroup={isGroupAdmin}
                onSaved={saved => setSettings(rows => rows.map(r => (r.company_id === saved.company_id ? saved : r)))}
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default HospitalityPage;

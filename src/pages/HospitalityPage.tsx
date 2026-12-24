import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { HospCompanySettings } from '../types/hospitality';
import {
  Activity,
  Building2,
  Clock,
  Coffee,
  FileSpreadsheet,
  FileText,
  MapPin,
  Maximize2,
  Megaphone,
  Minimize2,
  Plus,
  SlidersHorizontal,
  Tablet,
  X,
  registerDynamicHospCompanies,
} from '../hospitality/shared/HospIcons';
import { useFullscreenState } from '../hospitality/shared/fullscreen';
import {
  hospErrorMessage,
  parseEmailList,
  suggestHospitalityCompanyCode,
} from '../hospitality/shared/hospitalityLogic';
import { HospitalityLottie } from '../hospitality/shared/HospitalityLottie';
import {
  createHospitalityCompany,
  getManageableCompanies,
  listCompanySettings,
  updateCompanySettings,
} from '../services/hospitalityService';
import { authService } from '../services/authService';
import {
  useModuleVisibilityStore,
  normalizeEmployeeVisibilityKey,
} from '../services/moduleVisibility';
import { useModuleVisibility } from '../hooks/useModuleVisibility';
import { DevicesPanel } from '../components/hospitality/DevicesPanel';
import { ErpHospSamePairingBanner } from '../components/hospitality/ErpHospSamePairingBanner';
import { LocationsPanel } from '../components/hospitality/LocationsPanel';
import { StationsPanel } from '../components/hospitality/StationsPanel';
import { MenuPanel } from '../components/hospitality/MenuPanel';
import { PromotionsPanel } from '../components/hospitality/PromotionsPanel';
import { LiveOperationsPanel } from '../components/hospitality/LiveOperationsPanel';
import { HospitalityReportsPanel } from '../components/hospitality/HospitalityReportsPanel';
import { HospitalityAuditLogPanel } from '../components/hospitality/HospitalityAuditLogPanel';
import { SettingsPanel } from '../components/hospitality/SettingsPanel';
import { ImagePickerField } from '../components/hospitality/ImagePickerField';
import { Button, Field, Notice, Pill, SelectInput, TextInput } from '../components/hospitality/HospUi';

type Tab = 'live' | 'devices' | 'locations' | 'stations' | 'menu' | 'promos' | 'reports' | 'audit' | 'settings';

const TABS: Array<{ id: Tab; label: string; Icon: typeof Coffee }> = [
  { id: 'live', label: 'المتابعة الحية', Icon: Activity },
  { id: 'devices', label: 'الأجهزة وQR', Icon: Tablet },
  { id: 'locations', label: 'الأماكن والمفضلات', Icon: MapPin },
  { id: 'stations', label: 'الأقسام وأوقات العمل', Icon: Clock },
  { id: 'menu', label: 'المنيو والصور', Icon: Coffee },
  { id: 'promos', label: 'العروض الترويجية', Icon: Megaphone },
  { id: 'reports', label: 'التقارير والتصدير', Icon: FileSpreadsheet },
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

function getCompanyTabLabel(s: HospCompanySettings): string {
  const customAr = s.company_name_ar?.trim();
  if (customAr && !COMPANY_LABELS[s.company_id]) {
    return customAr.replace(/^(شركة|مؤسسة|مجموعة)\s+/u, '').trim() || customAr;
  }
  if (customAr && COMPANY_LABELS[s.company_id]) {
    // If a core company was explicitly renamed in settings, show the updated name
    const defaultFullNames: Record<string, string> = {
      SAF: 'شركة السفير الماسي للاستقدام',
      YAQ: 'شركة ياقوت نجد للاستقدام',
      TOP: 'شركة توباز للاستقدام',
      KAS: 'شركة خالد السليم التجارية (كاس)',
      DAR: 'دار الرواد للاستقدام والإيواء',
      HOLDING: 'مجموعة خالد السليم القابضة',
    };
    if (customAr !== defaultFullNames[s.company_id]) {
      return customAr;
    }
  }
  return COMPANY_LABELS[s.company_id] ?? customAr ?? s.company_id;
}

type MenuInitMode = 'clone' | 'seed_default' | 'empty';

export function HospitalityPage() {
  const [settings, setSettings] = useState<HospCompanySettings[]>([]);
  const [manageable, setManageable] = useState<string[]>([]);
  const [companyId, setCompanyId] = useState<string>('');
  const [tab, setTab] = useState<Tab>('menu');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { isFullscreen, toggleFullscreen } = useFullscreenState();

  // Add New Hospitality Company Modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newCompNameAr, setNewCompNameAr] = useState('');
  const [newCompNameEn, setNewCompNameEn] = useState('');
  const [newCompCode, setNewCompCode] = useState('');
  const [newCompCodeTouched, setNewCompCodeTouched] = useState(false);
  const [newCompLogoUrl, setNewCompLogoUrl] = useState<string | null>(null);
  const [newCompMaxDevices, setNewCompMaxDevices] = useState(20);
  const [newCompManagers, setNewCompManagers] = useState('');
  const [newCompMenuMode, setNewCompMenuMode] = useState<MenuInitMode>('clone');
  const [newCompCloneFrom, setNewCompCloneFrom] = useState('SAF');
  const [newCompSeedLocations, setNewCompSeedLocations] = useState(true);
  const [addBusy, setAddBusy] = useState(false);
  const [addModalError, setAddModalError] = useState<string | null>(null);

  const load = useCallback(async (preferCompanyId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [rows, canManage] = await Promise.all([listCompanySettings(), getManageableCompanies()]);
      registerDynamicHospCompanies(rows);
      setSettings(rows);
      setManageable(canManage);
      setCompanyId(prev => {
        if (preferCompanyId && rows.some(r => r.company_id === preferCompanyId)) {
          return preferCompanyId;
        }
        return prev && rows.some(r => r.company_id === prev) ? prev : rows[0]?.company_id ?? '';
      });
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { grantedIds, grantedHrefs } = useModuleVisibility();
  const hasVisibilityHospGrant =
    grantedHrefs.has('hospitality') ||
    grantedHrefs.has('hospitality-admin') ||
    grantedIds.has('hospitality') ||
    grantedIds.has('hospitality-admin');

  const current = settings.find(s => s.company_id === companyId);
  const isGroupAdmin = manageable.includes('*') || hasVisibilityHospGrant;
  const canManage = isGroupAdmin || manageable.includes(companyId);

  const openAddCompanyModal = () => {
    setNewCompNameAr('');
    setNewCompNameEn('');
    setNewCompCode('');
    setNewCompCodeTouched(false);
    setNewCompLogoUrl(null);
    setNewCompMaxDevices(20);
    setNewCompManagers('');
    setNewCompMenuMode(settings.length > 0 ? 'clone' : 'seed_default');
    setNewCompCloneFrom(companyId || settings[0]?.company_id || 'SAF');
    setNewCompSeedLocations(true);
    setAddModalError(null);
    setAddModalOpen(true);
  };

  const handleNameArChange = (val: string) => {
    setNewCompNameAr(val);
    if (!newCompCodeTouched) {
      setNewCompCode(suggestHospitalityCompanyCode(newCompNameEn, val));
    }
  };

  const handleNameEnChange = (val: string) => {
    setNewCompNameEn(val);
    if (!newCompCodeTouched) {
      setNewCompCode(suggestHospitalityCompanyCode(val, newCompNameAr));
    }
  };

  const handleCreateCompanySubmit = async (e: FormEvent) => {
    e.preventDefault();
    const code = newCompCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const nameAr = newCompNameAr.trim();
    if (!nameAr) {
      setAddModalError('يرجى إدخال اسم الشركة بالعربية.');
      return;
    }
    if (code.length < 2 || code.length > 24) {
      setAddModalError('يرجى إدخال رمز شركة إنجليزي مختصر من حرفين إلى 24 حرفا (مثال: SRE أو JED).');
      return;
    }
    setAddBusy(true);
    setAddModalError(null);
    setSuccessMsg(null);
    try {
      const managerList = parseEmailList(newCompManagers);
      const res = await createHospitalityCompany({
        companyId: code,
        companyNameAr: nameAr,
        companyNameEn: newCompNameEn.trim() || code,
        logoUrl: newCompLogoUrl,
        maxDevices: newCompMaxDevices,
        managerEmails: managerList,
        defaultCostCenterCode: null,
        cloneFromCompanyId: newCompMenuMode === 'clone' ? newCompCloneFrom : null,
        seedDefaultMenu: newCompMenuMode === 'seed_default',
        seedDefaultLocations: newCompSeedLocations,
      });
      if (managerList.length > 0) {
        const visStore = useModuleVisibilityStore.getState();
        const actor = authService.getCurrentUser()?.email || 'a.salif.dev@kas.sa';
        await Promise.all(
          managerList.map(async (mgrEmail) => {
            const norm = normalizeEmployeeVisibilityKey(mgrEmail);
            if (!norm) return;
            const prev = visStore.employeeRules[norm];
            const nextGranted = Array.from(new Set([...(prev?.grantedIds || []), 'hospitality']));
            const nextHidden = (prev?.hiddenIds || []).filter(
              (h) => h !== 'hospitality' && h !== 'hospitality-admin'
            );
            await visStore.setEmployeeRule(
              norm,
              { hiddenIds: nextHidden, grantedIds: nextGranted },
              actor
            );
          })
        );
      }
      await load(res.company_id);
      setAddModalOpen(false);
      setSuccessMsg(
        `تمت إضافة الشركة (${res.company_name_ar} — ${res.company_id}) في قسم الضيافة وتجهيز البار والمطبخ الموحد لها بنجاح.`
      );
    } catch (err) {
      setAddModalError(hospErrorMessage(err));
    } finally {
      setAddBusy(false);
    }
  };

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
      {successMsg && <Notice tone="success">{successMsg}</Notice>}
      {loading && !settings.length && <Notice>جار التحميل</Notice>}
      {!loading && !error && settings.length === 0 && !isGroupAdmin && (
        <Notice>لا تملك صلاحية عرض الضيافة لأي شركة. تواصل مع مدير المجموعة.</Notice>
      )}

      {(settings.length > 0 || isGroupAdmin) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="الشركة">
            {settings.map(s => (
              <button
                key={s.company_id}
                type="button"
                role="tab"
                aria-selected={companyId === s.company_id}
                onClick={() => {
                  setCompanyId(s.company_id);
                  setSuccessMsg(null);
                }}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                  companyId === s.company_id ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e0e0e0]'
                }`}
              >
                {getCompanyTabLabel(s)}
                {!s.enabled && <span className="ms-1 text-xs opacity-70">(متوقفة)</span>}
              </button>
            ))}
          </div>

          {isGroupAdmin && (
            <button
              type="button"
              onClick={openAddCompanyModal}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#141414] bg-white px-4 py-2 text-sm font-semibold text-[#141414] transition-colors hover:bg-[#141414] hover:text-white"
            >
              <Plus className="h-4 w-4" />
              <Building2 className="h-4 w-4" />
              <span>إضافة شركة جديدة</span>
            </button>
          )}
        </div>
      )}

      {current && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Pill>{current.company_name_ar?.trim() || getCompanyTabLabel(current)}</Pill>
            <Pill tone="neutral">{current.company_id}</Pill>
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

          <ErpHospSamePairingBanner companyId={current.company_id} canManage={canManage} />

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
            {tab === 'locations' && (
              <LocationsPanel
                companyId={current.company_id}
                canManage={canManage}
                settings={current}
                onSettingsSaved={saved => {
                  setSettings(rows => rows.map(r => (r.company_id === saved.company_id ? saved : r)));
                }}
              />
            )}
            {tab === 'stations' && <StationsPanel companyId={current.company_id} timezone={current.timezone} canManage={canManage} />}
            {tab === 'menu' && (
              <MenuPanel
                companyId={current.company_id}
                canManage={canManage}
                allCompanies={settings}
                settings={current}
                onSettingsSaved={saved => {
                  setSettings(rows => rows.map(r => (r.company_id === saved.company_id ? saved : r)));
                  void listCompanySettings()
                    .then(latest => setSettings(latest))
                    .catch(() => {});
                }}
              />
            )}
            {tab === 'promos' && (
              <PromotionsPanel
                settings={current}
                companyId={current.company_id}
                canManage={canManage}
                onSaved={saved => {
                  registerDynamicHospCompanies([saved]);
                  setSettings(rows => rows.map(r => (r.company_id === saved.company_id ? saved : r)));
                }}
              />
            )}
            {tab === 'reports' && (
              <HospitalityReportsPanel
                companyId={current.company_id}
                companyLabel={current.company_name_ar?.trim() || getCompanyTabLabel(current)}
                canManage={canManage}
              />
            )}
            {tab === 'audit' && <HospitalityAuditLogPanel companyId={current.company_id} timeZone={current.timezone} />}
            {tab === 'settings' && (
              <SettingsPanel
                settings={current}
                canManage={canManage}
                canManageGroup={isGroupAdmin}
                onSaved={saved => {
                  registerDynamicHospCompanies([saved]);
                  setSettings(rows => rows.map(r => (r.company_id === saved.company_id ? saved : r)));
                }}
                onDeleted={deletedId => {
                  setSuccessMsg(`تم حذف الشركة (${deletedId}) من قسم الضيافة بنجاح.`);
                  void load();
                }}
              />
            )}
          </section>
        </>
      )}

      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hosp-add-company-title"
        >
          <form
            onSubmit={e => void handleCreateCompanySubmit(e)}
            className="my-auto flex max-h-[92vh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-[24px] border border-[#e0e0e0] bg-white p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#f3f3f3] text-[#141414]">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="hosp-add-company-title" className="text-lg font-semibold text-[#141414]">
                    إضافة شركة جديدة في قسم الضيافة
                  </h2>
                  <p className="text-xs text-[#707070]">
                    تُربط الشركة الجديدة تلقائيا بالمطبخ الرئيسي الموحد للمجموعة مع منيو موحد وأماكن وتقارير تشغيلية خاصة بها.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-full bg-[#f3f3f3] p-2 text-[#141414] hover:bg-[#e0e0e0]"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {addModalError && <Notice tone="error">{addModalError}</Notice>}

            <div className="grid gap-3 md:grid-cols-3">
              <Field label="اسم الشركة بالعربية *">
                <TextInput
                  required
                  autoFocus
                  value={newCompNameAr}
                  onChange={e => handleNameArChange(e.target.value)}
                  placeholder="مثال: شركة السليم العقارية"
                />
              </Field>
              <Field label="اسم الشركة بالإنجليزية">
                <TextInput
                  dir="ltr"
                  value={newCompNameEn}
                  onChange={e => handleNameEnChange(e.target.value)}
                  placeholder="e.g. Al-Sulaim Real Estate"
                />
              </Field>
              <Field label="رمز الشركة المختصر (Code) *" hint="حروف أو أرقام إنجليزية (مثال: SRE)">
                <TextInput
                  required
                  dir="ltr"
                  maxLength={24}
                  value={newCompCode}
                  onChange={e => {
                    setNewCompCodeTouched(true);
                    setNewCompCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''));
                  }}
                  placeholder="SRE"
                />
              </Field>
            </div>

            <div className="flex flex-col gap-2.5 rounded-2xl bg-[#f3f3f3] p-4">
              <div className="text-xs font-semibold text-[#141414]">تجهيز المنيو والأصناف للشركة الجديدة</div>
              <div className="flex flex-wrap gap-2">
                {settings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setNewCompMenuMode('clone')}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                      newCompMenuMode === 'clone' ? 'bg-[#141414] text-white' : 'bg-white text-[#141414]'
                    }`}
                  >
                    نسخ المنيو والمقادير من شركة شقيقة
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNewCompMenuMode('seed_default')}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    newCompMenuMode === 'seed_default' ? 'bg-[#141414] text-white' : 'bg-white text-[#141414]'
                  }`}
                >
                  القائمة السعودية الافتراضية (24 صنفا)
                </button>
                <button
                  type="button"
                  onClick={() => setNewCompMenuMode('empty')}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    newCompMenuMode === 'empty' ? 'bg-[#141414] text-white' : 'bg-white text-[#141414]'
                  }`}
                >
                  بدء بمنيو فارغ (الأقسام فقط)
                </button>
              </div>

              {newCompMenuMode === 'clone' && settings.length > 0 && (
                <div className="mt-1">
                  <Field label="اختر الشركة المصدر لنسخ المنيو والمقادير والعروض منها">
                    <SelectInput
                      value={newCompCloneFrom}
                      onChange={e => setNewCompCloneFrom(e.target.value)}
                      className="bg-white"
                    >
                      {settings.map(s => (
                        <option key={s.company_id} value={s.company_id}>
                          {s.company_name_ar?.trim() || getCompanyTabLabel(s)} ({s.company_id})
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                </div>
              )}

              <label className="mt-1 flex items-center gap-2 text-xs font-semibold text-[#141414]">
                <input
                  type="checkbox"
                  checked={newCompSeedLocations}
                  onChange={e => setNewCompSeedLocations(e.target.checked)}
                />
                <span>إضافة أماكن افتراضية جاهزة لربط الآيباد فورا (مكتب الاستقبال الرئيسي + قاعة الاجتماعات الرئيسية)</span>
              </label>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <Field label="الحد الأقصى للتابلتات">
                <TextInput
                  type="number"
                  min={1}
                  max={500}
                  dir="ltr"
                  value={newCompMaxDevices}
                  onChange={e => setNewCompMaxDevices(Number(e.target.value))}
                />
              </Field>
              <Field label="مسؤولو ضيافة الشركة (اختياري)" hint="بريد في كل سطر أو بفاصلة">
                <TextInput
                  dir="ltr"
                  value={newCompManagers}
                  onChange={e => setNewCompManagers(e.target.value)}
                  placeholder="host@kas.sa"
                />
              </Field>
            </div>

            <Field label="شعار الشركة على شاشة ترحيب الآيباد (اختياري - يمكن تغييره لاحقا من الإعدادات)">
              <ImagePickerField
                companyId={newCompCode || 'HOLDING'}
                value={newCompLogoUrl}
                iconKey="saudi_coffee"
                onChange={url => setNewCompLogoUrl(url || null)}
              />
            </Field>

            <div className="mt-1 flex flex-wrap justify-end gap-2 border-t border-[#f0f0f0] pt-4">
              <Button type="button" variant="soft" disabled={addBusy} onClick={() => setAddModalOpen(false)}>
                إلغاء
              </Button>
              <Button type="submit" disabled={addBusy}>
                <Plus className="h-4 w-4" />
                <span>{addBusy ? 'جار إنشاء الشركة وتجهيز المنيو...' : 'إنشاء الشركة وتفعيل الضيافة'}</span>
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default HospitalityPage;

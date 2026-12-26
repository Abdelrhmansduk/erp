import React, { useState } from 'react';
import { 
  X, ShieldCheck, Building2, MapPin, Layers, KeyRound, 
  CheckCircle2, AlertTriangle, Save, User, Mail, Phone, 
  Briefcase, Lock, Shield, Sparkles
} from 'lucide-react';
import { 
  IamUser, 
  DataScopeLevel, 
  DataScopeName, 
  AccountType 
} from '../../types/iam';
import { useAppStore } from '../../stores/appStore';
import {
  useModuleVisibilityStore,
  normalizeEmployeeVisibilityKey,
  type VisibilityDepartmentId,
} from '../../services/moduleVisibility';
import { authService } from '../../services/authService';
import { Employee360CredentialsPanel } from '../hr/Employee360CredentialsPanel';

interface UserScopeEditModalProps {
  user: IamUser;
  onClose: () => void;
  onSave: (updatedUser: IamUser) => void;
}

const ALL_COMPANIES = [
  { code: 'SAF', name: 'شركة السفير الماسي للاستقدام (SAF RC01)' },
  { code: 'YAQ', name: 'شركة ياقوت نجد للتشغيل والتأجير (YAQ RC02)' },
  { code: 'TOP', name: 'شركة توباز للاستقدام (TOP RC03)' },
  { code: 'KAS', name: 'شركة كاس للتجارة والمنافسات (KAS RC04)' },
  { code: 'DAR', name: 'دار الرواد لمراكز الإيواء والخدمات اللوجستية (DAR RC05)' },
];

const ALL_BRANCHES = [
  { id: 'BR-RUH', name: 'فرع الرياض الرئيسي (HQ-RUH)' },
  { id: 'BR-JED', name: 'فرع جدة الغربية (BR-JED)' },
  { id: 'BR-DMM', name: 'فرع المنطقة الشرقية - الدمام والخبر (BR-DMM)' },
  { id: 'SHL-RUH', name: 'مجمع الإيواء والرعاية المتكاملة بالرياض (SHL-RUH)' },
];

const ALL_DEPARTMENTS = [
  { id: 'DEPT-HOSP', name: 'إدارة الضيافة وطلبات المكاتب والكوفي (Hospitality)', grantModuleId: 'hospitality' },
  { id: 'DEPT-HR', name: 'إدارة الموارد البشرية وشؤون الموظفين (HR)', grantModuleId: 'dept-6-hr' },
  { id: 'DEPT-FIN', name: 'الإدارة المالية والمحاسبة والفوترة (Finance)', grantModuleId: 'dept-2-finance' },
  { id: 'DEPT-REC', name: 'إدارة الاستقدام والتشغيل والتأشيرات (Recruitment)', grantModuleId: 'dept-3-recruitment' },
  { id: 'DEPT-RENT', name: 'إدارة التأجير والتشغيل السكني والمهني (Rental)', grantModuleId: 'dept-4-rental' },
  { id: 'DEPT-ATS', name: 'المتابعة الخارجية والفرز والوكلاء (ATS)', grantModuleId: 'dept-5-ats' },
  { id: 'DEPT-CRM', name: 'إدارة علاقات العملاء والتسويق (CRM)', grantModuleId: 'dept-7-crm' },
  { id: 'DEPT-SHL', name: 'إدارة الإيواء والرعاية الإنسانية (Shelter)', grantModuleId: 'dept-8-shelter' },
  { id: 'DEPT-TEND', name: 'إدارة المناقصات وعقود سحابة اعتماد (Tenders/BOQ)', grantModuleId: 'dept-9-tenders' },
  { id: 'DEPT-LEGAL', name: 'الشؤون القانونية والامتثال العمالي (Legal)', grantModuleId: 'legal-compliance' },
  { id: 'DEPT-IT', name: 'تقنية المعلومات وأمن البيانات (IT & Security)', grantModuleId: 'settings' },
];

const DIRECT_MODULE_GRANTS: { id: string; labelAr: string; descAr: string }[] = [
  {
    id: 'hospitality',
    labelAr: 'إدارة الضيافة وطلبات الكوفي والمطبخ',
    descAr: 'صلاحية إدارة كاملة لمنيو الضيافة، الأجهزة وQR، الأماكن، المحطات، والتقارير عبر شركات المجموعة.',
  },
  {
    id: 'dept-6-hr',
    labelAr: 'منظومة الموارد البشرية والرواتب (HR)',
    descAr: 'سجل الموظفين، الحضور، الإجازات، ومسيرات حماية الأجور WPS.',
  },
  {
    id: 'dept-3-recruitment',
    labelAr: 'منظومة الاستقدام وعقود مساند',
    descAr: 'العقود، الطلبات، تفاويض إنجاز، نقل الخدمات، ورحلات الوصول.',
  },
  {
    id: 'dept-4-rental',
    labelAr: 'منظومة التأجير والتشغيل المرن',
    descAr: 'عقود التأجير الشهرية وبالساعة والباقات وكشوف التشغيل.',
  },
  {
    id: 'dept-5-ats',
    labelAr: 'المتابعة الخارجية وبنك السير والوكلاء (ATS)',
    descAr: 'فرز السير الذاتية ومتابعة معاملات مساند والمكاتب الخارجية.',
  },
  {
    id: 'dept-7-crm',
    labelAr: 'العملاء والتسويق والشكاوى (CRM)',
    descAr: 'سجل العملاء، مركز التسويق، الشكاوى، والتواصل الموحد.',
  },
  {
    id: 'dept-8-shelter',
    labelAr: 'مراكز الإيواء والتسكين والرعاية',
    descAr: 'تسكين المقيمات، إدارة الغرف، الإعاشة، ومحاضر الخروج والترحيل.',
  },
  {
    id: 'dept-2-finance',
    labelAr: 'المركز المالي والمحاسبي وZATCA',
    descAr: 'الأستاذ العام، السندات، الفوترة الضريبية ZATCA، ومراكز التكلفة.',
  },
];

const DATA_SCOPES: { level: DataScopeLevel; name: DataScopeName; ar: string; desc: string }[] = [
  { level: 0, name: 'No Access', ar: '0 — لا وصول (No Access)', desc: 'حجب كامل لأي سجلات أو شاشات.' },
  { level: 1, name: 'Own', ar: '1 — شخصي (Own)', desc: 'سجلات ومعاملات المستخدم المسندة له شخصياً فقط.' },
  { level: 2, name: 'Team', ar: '2 — فريق العمل (Team)', desc: 'سجلات فريق العمل المباشر فقط.' },
  { level: 3, name: 'Department', ar: '3 — القسم (Department)', desc: 'كافة سجلات القسم المصرح به في الفرع.' },
  { level: 4, name: 'Branch', ar: '4 — الفرع (Branch)', desc: 'كافة سجلات ومعاملات الفرع المحدد.' },
  { level: 5, name: 'Company', ar: '5 — كامل الشركة (Company)', desc: 'كافة سجلات وفروع الشركة النشطة بالكامل.' },
  { level: 6, name: 'Group', ar: '6 — المجموعة القابضة (Group)', desc: 'رؤية موحدة وشاملة لكافة شركات وفروع المجموعة (للإدارة العليا فقط).' },
];

export const UserScopeEditModal: React.FC<UserScopeEditModalProps> = ({
  user,
  onClose,
  onSave,
}) => {
  const { addNotification } = useAppStore();

  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState(user.phone);
  const [jobTitle, setJobTitle] = useState(user.jobTitle);
  const [accountType, setAccountType] = useState<AccountType>(user.accountType);
  const [status, setStatus] = useState(user.status);
  const [dataScope, setDataScope] = useState<DataScopeLevel>(user.dataScope ?? 5);

  const [selectedCompanies, setSelectedCompanies] = useState<string[]>(
    user.selectedCompanies && user.selectedCompanies.length > 0
      ? user.selectedCompanies
      : ['SAF', 'YAQ', 'TOP', 'KAS']
  );
  const [selectedBranches, setSelectedBranches] = useState<string[]>(
    user.selectedBranches && user.selectedBranches.length > 0
      ? user.selectedBranches
      : ['BR-RUH', 'BR-JED', 'BR-DMM', 'SHL-RUH']
  );
  const empVisibilityKey = normalizeEmployeeVisibilityKey(user.email || user.employeeNumber);
  const existingEmpRule = empVisibilityKey
    ? useModuleVisibilityStore.getState().employeeRules[empVisibilityKey]
    : undefined;

  const [selectedDepartments, setSelectedDepartments] = useState<string[]>(() => {
    const initial =
      user.selectedDepartments && user.selectedDepartments.length > 0
        ? [...user.selectedDepartments]
        : [];
    if (existingEmpRule?.grantedIds?.includes('hospitality') && !initial.includes('DEPT-HOSP')) {
      initial.push('DEPT-HOSP');
    }
    return initial;
  });

  const [grantedModules, setGrantedModules] = useState<string[]>(
    () => existingEmpRule?.grantedIds || []
  );

  const [overrideReason, setOverrideReason] = useState(user.overrideReason || '');
  const [overrideExpiry, setOverrideExpiry] = useState(user.overrideExpiry || '');
  const [saving, setSaving] = useState(false);

  const handleToggleGrantedModule = (moduleId: string) => {
    setGrantedModules((prev) =>
      prev.includes(moduleId) ? prev.filter((m) => m !== moduleId) : [...prev, moduleId]
    );
  };

  const handleToggleCompany = (code: string) => {
    setSelectedCompanies(prev => 
      prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]
    );
  };

  const handleToggleBranch = (id: string) => {
    setSelectedBranches(prev => 
      prev.includes(id) ? prev.filter(b => b !== id) : [...prev, id]
    );
  };

  const handleToggleDepartment = (id: string) => {
    const deptMeta = ALL_DEPARTMENTS.find((d) => d.id === id);
    const willSelect = !selectedDepartments.includes(id);
    setSelectedDepartments((prev) =>
      willSelect ? [...prev, id] : prev.filter((d) => d !== id)
    );
    if (deptMeta?.grantModuleId === 'hospitality') {
      setGrantedModules((prev) =>
        willSelect
          ? Array.from(new Set([...prev, 'hospitality']))
          : prev.filter((m) => m !== 'hospitality')
      );
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    if (selectedCompanies.length === 0) {
      addNotification({
        title: 'تنبيه النطاق',
        message: 'يجب تحديد شركة واحدة على الأقل للمستخدم.',
        type: 'warning',
      });
      return;
    }

    setSaving(true);
    const updatedUser: IamUser = {
      ...user,
      fullName,
      email,
      phone,
      jobTitle,
      accountType,
      status,
      dataScope,
      selectedCompanies,
      selectedBranches,
      selectedDepartments,
      overrideReason,
      overrideExpiry,
    };

    const actor = authService.getCurrentUser()?.email || 'a.salif.dev@kas.sa';
    let syncWarning: string | null = null;

    if (email) {
      const store = useModuleVisibilityStore.getState();
      const normKey = normalizeEmployeeVisibilityKey(email);
      const prevHidden = store.employeeRules[normKey]?.hiddenIds || [];
      const mergedGranted = Array.from(
        new Set([
          ...grantedModules,
          ...(selectedDepartments.includes('DEPT-HOSP') ? ['hospitality'] : []),
        ])
      );
      const cleanedHidden = prevHidden.filter((h) => !mergedGranted.includes(h));

      const profilePatch: {
        titleAr?: string;
        departmentId?: VisibilityDepartmentId;
        companyId?: string;
      } = { titleAr: jobTitle };
      if (accountType === 'Group Super Admin' || accountType === 'Board / Group Executive' || dataScope === 6) {
        profilePatch.companyId = 'ALL';
      } else if (selectedCompanies.length >= 5) {
        profilePatch.companyId = 'ALL';
      }

      const [profRes, ruleRes] = await Promise.all([
        store.setEmployeeProfileOverride(email, profilePatch, actor),
        cleanedHidden.length === 0 && mergedGranted.length === 0
          ? store.clearEmployeeRule(email)
          : store.setEmployeeRule(
              email,
              { hiddenIds: cleanedHidden, grantedIds: mergedGranted },
              actor
            ),
      ]);
      if (!ruleRes.synced) syncWarning = ruleRes.error;
      else if (!profRes.synced) syncWarning = profRes.error;
    }

    onSave(updatedUser);
    setSaving(false);
    addNotification({
      title: syncWarning ? 'تم الحفظ محلياً مع تنبيه سحابي' : 'حفظ نطاق الصلاحيات والمزامنة السحابية',
      message: syncWarning
        ? `تم تحديث صلاحيات (${fullName}) محلياً — ${syncWarning}`
        : `تم تحديث ومزامنة نطاقات الوصول والوحدات الممنوحة للمستخدم (${fullName}) سحابياً بنجاح.`,
      type: syncWarning ? 'warning' : 'success',
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#141414]/60 backdrop-blur-sm animate-fade-in font-sans">
      <div 
        className="bg-[#ffffff] rounded-[24px] border border-[#e0e0e0]  w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
        dir="rtl"
      >
        {/* Header — Mobbin Pure Light Mode */}
        <div className="p-5 sm:p-6 bg-[#ffffff] text-[#141414] border-b border-[#e0e0e0] flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[14px] bg-[#f3f3f3] flex items-center justify-center text-[#141414] border border-[#e0e0e0]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#141414] m-0">
                إدارة نطاقات الوصول والصلاحيات (Access Scope & Data Level)
              </h3>
              <p className="text-xs text-[#707070] m-0 mt-0.5">
                المستخدم: {user.fullName} • {user.employeeNumber}
              </p>
            </div>
          </div>

          <button 
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Form Body */}
        <form onSubmit={handleSave} className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* Section 1: User Profile & Account Type */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
            <div>
              <label className="block text-xs font-bold text-[#141414] mb-1">الاسم الرباعي الكامل:</label>
              <input
                type="text"
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                required
                className="w-full bg-white border border-[#e0e0e0] rounded-xl p-2 text-xs font-bold text-[#141414]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#141414] mb-1">المسمى الوظيفي الرسمي:</label>
              <input
                type="text"
                value={jobTitle}
                onChange={e => setJobTitle(e.target.value)}
                required
                className="w-full bg-white border border-[#e0e0e0] rounded-xl p-2 text-xs font-bold text-[#141414]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#141414] mb-1">نوع الحساب الإداري (Account Role):</label>
              <select
                value={accountType}
                onChange={e => setAccountType(e.target.value as AccountType)}
                className="w-full bg-white border border-[#e0e0e0] rounded-xl p-2 text-xs font-bold text-[#141414]"
              >
                <option value="Group Super Admin">Group Super Admin (مدير عام المجموعة)</option>
                <option value="Board / Group Executive">Board / Group Executive (إدارة عليا)</option>
                <option value="Company Admin">Company Admin (مدير تنفيذي لشركة)</option>
                <option value="Branch Manager">Branch Manager (مدير فرع)</option>
                <option value="Department Manager">Department Manager (مدير قسم)</option>
                <option value="Employee">Employee (موظف تشغيلي / أخصائي)</option>
                <option value="Auditor">Auditor (مراجع داخلي / خارجي)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#141414] mb-1">حالة الحساب:</label>
              <select
                value={status}
                onChange={e => setStatus(e.target.value as any)}
                className="w-full bg-white border border-[#e0e0e0] rounded-xl p-2 text-xs font-bold text-[#141414]"
              >
                <option value="نشط">نشط (Active)</option>
                <option value="معلق">معلق (Suspended)</option>
                <option value="موقوف">موقوف (Deactivated)</option>
              </select>
            </div>
          </div>

          {/* Section 2: Data Scope Level (0 to 6) */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#141414]">
              مستوى نطاق البيانات (Data Scope Level 0–6) — حسب المعيار المؤسسي:
            </label>
            <div className="space-y-2">
              {DATA_SCOPES.map(scope => (
                <label
                  key={scope.level}
                  className={`flex items-start gap-3 p-3 rounded-[16px] border cursor-pointer transition-all ${
                    dataScope === scope.level 
                      ? 'border-[#141414] bg-[#f3f3f3] ' 
                      : 'border-[#e0e0e0] bg-[#ffffff] hover:border-[#141414]'
                  }`}
                >
                  <input
                    type="radio"
                    name="data_scope"
                    checked={dataScope === scope.level}
                    onChange={() => setDataScope(scope.level)}
                    className="mt-0.5 text-[#141414] accent-[#141414]"
                  />
                  <div>
                    <div className="text-xs font-bold text-[#141414]">{scope.ar}</div>
                    <div className="text-[11px] text-[#707070]">{scope.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Section 3: Company Access */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#141414]">
              الشركات المصرح بها للمستخدم (Company Access Scope):
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ALL_COMPANIES.map(c => {
                const checked = selectedCompanies.includes(c.code);
                return (
                  <div
                    key={c.code}
                    onClick={() => handleToggleCompany(c.code)}
                    className={`p-3 rounded-2xl border cursor-pointer flex items-center justify-between transition-all ${
                      checked 
                        ? 'border-[#141414] bg-[#f3f3f3] font-bold text-[#141414]' 
                        : 'border-[#e0e0e0] bg-white text-[#707070] hover:border-[#e0e0e0]'
                    }`}
                  >
                    <span className="text-xs">{c.name}</span>
                    <span className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] ${
                      checked ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-transparent'
                    }`}>
                      ✓
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 4: Branch Access */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#141414]">
              الفروع المصرح بها (Branch Access Scope):
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ALL_BRANCHES.map(b => {
                const checked = selectedBranches.includes(b.id);
                return (
                  <div
                    key={b.id}
                    onClick={() => handleToggleBranch(b.id)}
                    className={`p-3 rounded-2xl border cursor-pointer flex items-center justify-between transition-all ${
                      checked 
                        ? 'border-[#141414] bg-[#f3f3f3] font-bold text-[#141414]' 
                        : 'border-[#e0e0e0] bg-white text-[#707070] hover:border-[#e0e0e0]'
                    }`}
                  >
                    <span className="text-xs">{b.name}</span>
                    <span className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] ${
                      checked ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-transparent'
                    }`}>
                      ✓
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 5: Department Access */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#141414]">
              الأقسام المصرح بها (Department Access Scope):
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {ALL_DEPARTMENTS.map(d => {
                const checked = selectedDepartments.includes(d.id);
                return (
                  <div
                    key={d.id}
                    onClick={() => handleToggleDepartment(d.id)}
                    className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between transition-all ${
                      checked 
                        ? 'border-[#141414] bg-[#f3f3f3] font-bold text-[#141414]' 
                        : 'border-[#e0e0e0] bg-white text-[#707070] hover:border-[#e0e0e0]'
                    }`}
                  >
                    <span className="text-[11px] truncate">{d.name}</span>
                    <span className={`w-3.5 h-3.5 rounded flex items-center justify-center text-[9px] ${
                      checked ? 'bg-[#141414] text-white' : 'bg-[#f3f3f3] text-transparent'
                    }`}>
                      ✓
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 5B: Direct Granular Module Grants (Synced to Cloud Visibility & Hospitality RLS) */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#141414]">
              منح صلاحيات الوحدات الإضافية للموظف (تُفعّل فوراً في القائمة الجانبية وبوابة التطبيقات وقاعدة البيانات):
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DIRECT_MODULE_GRANTS.map((mod) => {
                const checked = grantedModules.includes(mod.id);
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => handleToggleGrantedModule(mod.id)}
                    className={`p-3 rounded-[16px] border text-right cursor-pointer flex items-start justify-between gap-2 transition-all ${
                      checked
                        ? 'border-[#141414] bg-[#141414] text-[#ffffff]'
                        : 'border-[#e0e0e0] bg-[#ffffff] text-[#141414] hover:bg-[#f3f3f3]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold">{mod.labelAr}</div>
                      <div
                        className={`text-[10.5px] mt-0.5 leading-snug ${
                          checked ? 'text-[#e0e0e0]' : 'text-[#707070]'
                        }`}
                      >
                        {mod.descAr}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        checked
                          ? 'bg-[#ffffff] text-[#141414]'
                          : 'bg-[#f3f3f3] text-[#707070] border border-[#e0e0e0]'
                      }`}
                    >
                      {checked ? 'ممنوح' : 'منح +'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 5C: Direct Employee Credentials & Password Vault (View / Generate / Copy / Activate) */}
          <Employee360CredentialsPanel
            employee={{
              id: user.id,
              employee_code: user.id,
              name: fullName,
              email,
              phone,
              job_title: jobTitle,
            }}
            companyCode={selectedCompanies[0] || 'SAF'}
            companyNameAr={
              ALL_COMPANIES.find((c) => c.code === selectedCompanies[0])?.name ||
              'مجموعة خالد السليم القابضة'
            }
            compact
          />

          {/* Section 6: Exceptions & Expiration Override */}
          <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#141414]" />
              <h4 className="text-xs font-bold text-[#141414] m-0">
                استثناء الصلاحيات المؤقت وتاريخ الانتهاء (Permission Overrides):
              </h4>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[#141414] mb-1">سبب الاستثناء الإداري:</label>
                <input
                  type="text"
                  placeholder="مثال: تغطية مهام قسم المالية أثناء الإجازة الرسمية"
                  value={overrideReason}
                  onChange={e => setOverrideReason(e.target.value)}
                  className="w-full bg-white border border-[#e0e0e0] rounded-xl p-2 text-xs text-[#141414]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#141414] mb-1">تاريخ انتهاء الاستثناء:</label>
                <input
                  type="date"
                  value={overrideExpiry}
                  onChange={e => setOverrideExpiry(e.target.value)}
                  className="w-full bg-white border border-[#e0e0e0] rounded-xl p-2 text-xs text-[#141414]"
                />
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#e0e0e0]">
            <button
              type="button"
              onClick={onClose}
              className="button-outline-on-light"
              style={{ padding: '8px 16px', fontSize: '12px' }}
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="button-black-pill disabled:opacity-50"
              style={{ padding: '8px 24px', fontSize: '12px' }}
            >
              <Save className="w-4 h-4 ml-1" />
              <span>{saving ? 'جارٍ الحفظ والمزامنة...' : 'حفظ واعتماد النطاقات'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

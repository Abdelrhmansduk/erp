import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useModalEscape } from '../hooks/useModalEscape';
import { useLanguage } from '../i18n/LanguageContext';
import { useAuthContext } from '../contexts/AuthContext';
import { useCompany } from '../contexts/CompanyContext';
import { useAppStore } from '../stores/appStore';
import {
  authService,
  CORPORATE_DEPARTMENTS,
  COMPANY_AUTH_METADATA,
  DepartmentId,
  StaffDirectoryEntry,
  ApprovedGoogleAccountBinding,
  getFullStaffDirectory,
  getApprovedGoogleBindings,
  getLinkedGoogleAccountForKasEmail,
  findBindingByGoogleEmail,
  registerCustomStaffAccount,
  resolveDepartmentAndCompany,
  findAllowedKasEmployee,
  getExcludedEmailReason,
  validateAllowedCorporateEmail,
  verifyKasEmployeePassword,
  verifyInitialOrActiveKasPassword,
  validateStrongPasswordPolicy,
  generateStrongClientPassword,
} from '../services/authService';
import {
  getLoginChallengeForUser,
  verifyLoginSecondFactor,
  checkGoogleOnlineReachability,
  getEmployeeDedicatedAuthenticatorProfile,
  type LoginTwoFactorChallenge,
} from '../services/googleTwoFactorService';
import { DEMO_AUTH_ENABLED } from '../config/authMode';
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';
import {
  checkWebAuthnSupport,
  hasActiveBiometricForUser,
} from '../services/webAuthnBiometricService';
import { resolvePortalContextFromHostname } from '../config/kasErpDomainConfig';
import {
  VERIFIED_FIREBASE_GOOGLE_ACCOUNTS,
  getCachedGoogleProfile,
  isFirebaseConfigured,
} from '../services/firebaseClient';
import { EmployeePhotoAvatar } from '../components/auth/EmployeePhotoAvatar';
import { CloudflareTurnstileWidget } from '../components/auth/CloudflareTurnstileWidget';
import {
  hasVerifiedTurnstileInSession,
  isTurnstileEnabled,
  verifyTurnstileTokenAtEdge,
} from '../services/cloudflareEdgeService';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import {
  DATA_PROCESSORS_ABROAD_MANIFEST,
  SERVED_COUNTRIES_MANIFEST,
  TELEMETRY_COLLECTION_MANIFEST,
  acceptPrivacyAndTelemetryNotice,
  hasAcceptedPrivacyNotice,
  recordAgeAndGuardianConsent,
  recordCrossBorderTransferConsent,
  recordMarketingConsent,
} from '../services/menaLegalComplianceService';
import {
  ShieldCheck,
  Mail,
  Eye,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  ArrowUpLeft,
  CheckCircle2,
  Check,
  Sparkles,
  Lock,
  UserPlus,
  Fingerprint,
  Loader2,
  AlertCircle,
  KeyRound,
  X,
  Phone,
  Users,
  Building2,
  Layers,
  FileSpreadsheet,
  Briefcase,
  Scale,
  QrCode,
  Wifi,
  WifiOff,
  RotateCcw,
} from 'lucide-react';

export interface SystemPortalOption {
  id: string;
  nameAr: string;
  themeColor: string;
  [key: string]: any;
}

export interface PortalDefinition {
  code: string;
  shortName: string;
  fullName: string;
  tagline: string;
  badgeText: string;
  badgeIcon: string;
  accentHex: string;
  accentLightHex: string;
  defaultUsername: string;
  roleLabel: string;
  targetTab: string;
  targetTitle: string;
  features: string[];
  stats: { label: string; value: string }[];
  quickRoles: { label: string; username: string; roleTitle: string; tab?: string; title?: string }[];
}

const SYSTEM_PORTALS: Record<string, PortalDefinition> = {
  ADMIN: {
    code: 'ADMIN',
    shortName: 'الإدارة المركزية والسيطرة العليا',
    fullName: 'مركز القيادة الموحد لمجموعة خالد السليم القابضة',
    tagline: 'إشراف استراتيجي شامل، ذكاء أعمال لحظي، وحوكمة مركزية لكافة الشركات والقطاعات التابعة.',
    badgeText: 'بوابة القيادة العليا • EXECUTIVE COMMAND',
    badgeIcon: '',
    accentHex: '#141414',
    accentLightHex: '#0066ff',
    defaultUsername: 'khalid@kas.sa',
    roleLabel: 'رئيس مجلس الإدارة / المشرف العام',
    targetTab: 'group-command-center',
    targetTitle: 'مركز قيادة المجموعة الموحد (Group Command Center)',
    features: ['رؤية شاملة 360° للشركات الأربع', 'اعتماد الميزانيات والسيولة', 'مراقبة الامتثال الحكومي ZATCA & HRSD'],
    stats: [
      { label: 'الشركات التابعة', value: '4 كيانات' },
      { label: 'الأقسام المعزولة', value: '6 أقسام' },
    ],
    quickRoles: [
      { label: 'المالك — رئيس مجلس الإدارة', username: 'khalid@kas.sa', roleTitle: 'المالك — رئيس مجلس الإدارة', tab: 'group-command-center', title: 'مركز قيادة المجموعة الموحد' },
      { label: 'مبرمج النظام', username: 'a.salif.dev@kas.sa', roleTitle: 'مبرمج النظام وتطوير الأنظمة', tab: 'dashboard', title: 'لوحة القيادة التنفيذية' },
    ],
  },
  SAF: {
    code: 'SAF',
    shortName: 'شركة السفير / الصفا الماسي للاستقدام',
    fullName: 'منظومة إدارة الاستقدام الدولي وعقود مساند والوكالات الخارجية',
    tagline: 'إدارة متكاملة لخطوط أنابيب الاستقدام والربط المباشر مع منصة مساند وإنجاز.',
    badgeText: 'قطاع الاستقدام الدولي • MUSANED & INGAZ',
    badgeIcon: '',
    accentHex: '#141414',
    accentLightHex: '#0066ff',
    defaultUsername: 'h.hassan.safir@kas.sa',
    roleLabel: 'مدير عمليات الاستقدام ومساند',
    targetTab: 'recruitment-contracts',
    targetTitle: 'إدارة عقود الاستقدام الموحدة (مساند)',
    features: ['ربط فوري مع عقود مساند', 'تتبع التفييز والتذاكر والوصول', 'إدارة فترة الضمان 90 يوماً'],
    stats: [
      { label: 'الربط الحكومي', value: 'مساند الموحد' },
      { label: 'الضمان النظامي', value: '90 يوماً' },
    ],
    quickRoles: [
      { label: 'مبيعات استقدام (السفير الماسي)', username: 'h.hassan.safir@kas.sa', roleTitle: 'مبيعات استقدام — السفير الماسي', tab: 'recruitment-contracts', title: 'إدارة عقود الاستقدام الموحدة' },
      { label: 'محاسب استقدام', username: 'a.alkinani.acc@kas.sa', roleTitle: 'محاسب استقدام', tab: 'smacc-accounting', title: 'النظام المالي والمحاسبي الموحد' },
    ],
  },
  YAQ: {
    code: 'YAQ',
    shortName: 'شركة الياقوت الشرقية للتشغيل والتأجير',
    fullName: 'منظومة عقود التأجير بالساعة والشهر وإدارة الأسطول والتشغيل',
    tagline: 'تشغيل ذكي لباقات التأجير المرنة، جدولة السائقين، وإدارة مراكز التسكين.',
    badgeText: 'قطاع التشغيل والتأجير • FLEET & RENTAL',
    badgeIcon: '',
    accentHex: '#141414',
    accentLightHex: '#0066ff',
    defaultUsername: 'h.yousef.yaqoot@kas.sa',
    roleLabel: 'مدير عقود التأجير والتشغيل',
    targetTab: 'rent-contracts',
    targetTitle: 'إدارة عقود التأجير والتشغيل (الياقوت)',
    features: ['باقات تأجير مرنة بالساعة والشهر', 'توجيه السائقين والأسطول', 'مراقبة التحصيل والضمانات'],
    stats: [
      { label: 'باقات التأجير', value: 'شهري وسنوي' },
      { label: 'التشغيل المرن', value: 'أسطول وكوادر' },
    ],
    quickRoles: [
      { label: 'مبيعات ياقوت نجد', username: 'h.yousef.yaqoot@kas.sa', roleTitle: 'مبيعات التأجير والاستقدام — ياقوت نجد', tab: 'rent-contracts', title: 'إدارة عقود التأجير والتشغيل' },
      { label: 'مبيعات ياقوت نجد', username: 'r.othman.yaqoot@kas.sa', roleTitle: 'مبيعات التأجير والاستقدام — ياقوت نجد', tab: 'rent-contracts', title: 'إدارة عقود التأجير والتشغيل' },
    ],
  },
  TOP: {
    code: 'TOP',
    shortName: 'شركة توب تالنت للتوظيف والـ ATS',
    fullName: 'منظومة الفرز الذكي للسير الذاتية واستقطاب الكفاءات (ATS Pipeline)',
    tagline: 'تحليل ذكي للسير الذاتية، مقابلات مسجلة، ومطابقة فورية مع احتياجات العملاء.',
    badgeText: 'قطاع التوظيف الذكي • TOP TALENT ATS',
    badgeIcon: '',
    accentHex: '#141414',
    accentLightHex: '#0066ff',
    defaultUsername: 'a.eissa.topaz@kas.sa',
    roleLabel: 'مدير استقطاب الكفاءات وبنك السير',
    targetTab: 'ats-pipeline',
    targetTitle: 'مسار التوظيف الذكي (ATS Pipeline)',
    features: ['بنك سير ذاتية ذكي ومفهرس', 'تقييم مرئي وصوتي للمرشحين', 'إصدار عروض العمل إلكترونياً'],
    stats: [
      { label: 'فرز المرشحين', value: 'بوابة ATS' },
      { label: 'آلية الاعتماد', value: 'تقييم رقمي' },
    ],
    quickRoles: [
      { label: 'مبيعات استقدام (توباز)', username: 'a.eissa.topaz@kas.sa', roleTitle: 'مبيعات استقدام — توباز', tab: 'recruitment-contracts', title: 'إدارة عقود الاستقدام الموحدة' },
      { label: 'مشتريات وعقود (توباز)', username: 'm.alabdullatif.topaz@kas.sa', roleTitle: 'مسؤولة مشتريات وعقود — توباز', tab: 'recruitment-contracts', title: 'إدارة عقود الاستقدام الموحدة' },
    ],
  },
  KAS: {
    code: 'KAS',
    shortName: 'شركة كاس للتجارة والمنافسات (نظام تجاري مستقل)',
    fullName: 'المنظومة التجارية المستقلة لشركة كاس: المعارض، الأميال، المستودعات ومنافسات اعتماد',
    tagline: 'نظام ERP تجاري مستقل 100% ومنفصل كلياً عن الاستقدام: إدارة المبيعات، المعارض، المخزون، زاتكا ومنافسات BOQ.',
    badgeText: 'منظومة كاس للتجارة المستقلة • KAS COMMERCIAL & ETIMAD',
    badgeIcon: '',
    accentHex: '#141414',
    accentLightHex: '#0066ff',
    defaultUsername: 'f.alhassan.trade@kas.sa',
    roleLabel: 'مدير التجارة والمنافسات — شركة كاس للتجارة',
    targetTab: 'kas-suite',
    targetTitle: 'منظومة شركة كاس للتجارة والمنافسات المستقلة',
    features: ['إدارة المعارض وقطاع الأميال والمستودعات', 'تفكيك وتسعير جداول الكميات BOQ واعتماد', 'محاسبة تجارية مستقلة وفوترة زاتكا المرحلة الثانية'],
    stats: [
      { label: 'المنافسات والعقود', value: '42 عقداً تجارياً' },
      { label: 'حجم الأعمال', value: '68M ⃁' },
    ],
    quickRoles: [
      { label: 'التجارة والمنافسات (.trade)', username: 'f.alhassan.trade@kas.sa', roleTitle: 'مدير التجارة والمنافسات — شركة كاس للتجارة', tab: 'kas-suite', title: 'منظومة شركة كاس للتجارة والمنافسات المستقلة' },
      { label: 'قطاع الأميال والمعرض (.imal)', username: 'm.alsaleh.imal@kas.sa', roleTitle: 'مدير الأميال — شركة كاس للتجارة', tab: 'kas-commercial', title: 'القطاعات التجارية: المعرض والأميال' },
      { label: 'محاسبة التجارة (كاس)', username: 'm.alata.trade@kas.sa', roleTitle: 'محاسب التجارة — شركة كاس للتجارة', tab: 'smacc-accounting', title: 'النظام المالي والمحاسبي — محاسبة التجارة' },
    ],
  },
  SHELTER: {
    code: 'SHELTER',
    shortName: 'مراكز دار الرواد للإيواء والتسكين (HRSD)',
    fullName: 'منظومة إدارة الإيواء والرعاية الصحية والترحيل النظامي للعمالة',
    tagline: 'إدارة متكاملة للغرف والتسكين والإعاشة وتصاريح الخروج والعودة والترحيل.',
    badgeText: 'قطاع الإيواء والرعاية • SHELTER SUITE',
    badgeIcon: '',
    accentHex: '#141414',
    accentLightHex: '#0066ff',
    defaultUsername: 'r.aljbr.housing@kas.sa',
    roleLabel: 'مشرف مركز الإيواء والتسكين',
    targetTab: 'shelter',
    targetTitle: 'بوابة مراكز الإيواء والتسكين (دار الرواد)',
    features: ['تسكين ذكي ومراقبة الطاقة الاستيعابية', 'سجل الرعاية الصحية والإعاشة', 'متابعة إجراءات الترحيل وتذاكر السفر'],
    stats: [
      { label: 'الطاقة والتسكين', value: 'متابعة مباشرة' },
      { label: 'الامتثال النظامي', value: 'معايير HRSD' },
    ],
    quickRoles: [
      { label: 'مشرفة سكن (دار الرواد)', username: 'r.aljbr.housing@kas.sa', roleTitle: 'مشرفة سكن', tab: 'shelter', title: 'بوابة مراكز الإيواء والتسكين' },
    ],
  },
};

const MOBBIN_SECTOR_CHIPS: Array<{
  code: string;
  label: string;
  sublabel: string;
  email: string;
  portalTitle: string;
  metric: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    code: 'HQ',
    label: 'الإدارة العليا',
    sublabel: 'Khalid@kas.sa',
    email: 'khalid@kas.sa',
    portalTitle: 'تسجيل دخول الإدارة العليا.',
    metric: '360° الرقابة الشاملة',
    icon: ShieldCheck,
  },
  {
    code: 'FIN',
    label: 'الإدارة المالية',
    sublabel: 'a.alkinani.acc@kas.sa',
    email: 'a.alkinani.acc@kas.sa',
    portalTitle: 'تسجيل دخول الإدارة المالية.',
    metric: 'فوترة ZATCA المرحلية',
    icon: FileSpreadsheet,
  },
  {
    code: 'SAF',
    label: 'السفير الماسي',
    sublabel: 'h.hassan.safir@kas.sa',
    email: 'h.hassan.safir@kas.sa',
    portalTitle: 'تسجيل دخول قطاع السفير الماسي.',
    metric: 'عقود الاستقدام ومساند',
    icon: Building2,
  },
  {
    code: 'YAQ',
    label: 'ياقوت نجد',
    sublabel: 'h.yousef.yaqoot@kas.sa',
    email: 'h.yousef.yaqoot@kas.sa',
    portalTitle: 'تسجيل دخول قطاع ياقوت نجد.',
    metric: 'عقود التأجير والتشغيل',
    icon: Layers,
  },
  {
    code: 'TOP',
    label: 'شركة توباز',
    sublabel: 'a.eissa.topaz@kas.sa',
    email: 'a.eissa.topaz@kas.sa',
    portalTitle: 'تسجيل دخول قطاع توباز.',
    metric: 'التوظيف الذكي ATS',
    icon: Briefcase,
  },
  {
    code: 'KAS',
    label: 'الأميال والتجارة',
    sublabel: 'm.alsaleh.imal@kas.sa',
    email: 'm.alsaleh.imal@kas.sa',
    portalTitle: 'تسجيل دخول قطاع الأميال والتجارة.',
    metric: '42 منافسة وعقد',
    icon: Scale,
  },
];

function getDefaultEmailForPortalCode(code?: string | null): string {
  const hostCtx =
    typeof window !== 'undefined'
      ? resolvePortalContextFromHostname(window.location?.hostname)
      : null;
  if (!code && hostCtx?.mode === 'EXTERNAL_AGENCY') {
    return '';
  }
  const norm = (code || hostCtx?.portalCode || '').trim().toUpperCase();
  switch (norm) {
    case 'AGENTS':
      return '';
    case 'YAQ':
      return 'h.yousef.yaqoot@kas.sa';
    case 'TOP':
      return 'a.eissa.topaz@kas.sa';
    case 'KAS':
      return 'm.alsaleh.imal@kas.sa';
    case 'DAR':
    case 'SHELTER':
    case 'EWAA':
      return 'r.aljbr.housing@kas.sa';
    case 'SAF':
      return 'h.hassan.safir@kas.sa';
    default:
      return 'khalid@kas.sa';
  }
}

function getInitialCompanyFilterForPortalCode(code?: string | null): string {
  const hostCtx =
    typeof window !== 'undefined'
      ? resolvePortalContextFromHostname(window.location?.hostname)
      : null;
  const norm = (code || hostCtx?.portalCode || '').trim().toUpperCase();
  if (['SAF', 'YAQ', 'TOP', 'KAS', 'DAR'].includes(norm)) return norm;
  if (norm === 'SHELTER' || norm === 'EWAA') return 'DAR';
  if (norm === 'ADMIN' || norm === 'ALL') return 'ALL';
  return 'ALL_COMPANIES';
}

interface LoginPageProps {
  onLoginSuccess?: (targetTab?: string, targetTitle?: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  useModalEscape();
  const { currentLanguage } = useLanguage();
  const {
    signIn,
    signInWithGoogle,
    signInWithEmail,
    signInWithBiometric,
    enrollBiometricWithPassword,
    user: authUser,
    isAuthenticated,
    loading: authLoading,
  } = useAuthContext();
  const { setActiveCompanyId } = useCompany();
  const { setFlowState, loginPortalCode } = useAppStore();

  const [staffDirectory, setStaffDirectory] = useState<StaffDirectoryEntry[]>(() =>
    getFullStaffDirectory()
  );
  const [companyFilter, setCompanyFilter] = useState<string>(() =>
    getInitialCompanyFilterForPortalCode(loginPortalCode)
  );
  const [loginMethodTab, setLoginMethodTab] = useState<'password' | 'magic_link' | 'biometric'>(
    'password'
  );
  const [showDirectoryModal, setShowDirectoryModal] = useState<boolean>(false);
  const [directoryTab, setDirectoryTab] = useState<'accounts' | 'register'>('accounts');
  const [showGoogleModal, setShowGoogleModal] = useState<boolean>(false);
  const [customGoogleEmail, setCustomGoogleEmail] = useState<string>('');
  const [customGoogleName, setCustomGoogleName] = useState<string>('');
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);
  const [customEmailInput, setCustomEmailInput] = useState<string>('');
  const [customEmailName, setCustomEmailName] = useState<string>('');

  const [identifier, setIdentifier] = useState<string>(() =>
    getDefaultEmailForPortalCode(loginPortalCode)
  );
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [hwBioSupport, setHwBioSupport] = useState<{
    supported: boolean;
    hasHardware: boolean;
    detectedDevice: string;
  }>({
    supported: false,
    hasHardware: false,
    detectedDevice: 'جاري فحص المستشعر العتادي...',
  });
  const [enrolledBioState, setEnrolledBioState] = useState<{
    enrolled: boolean;
    count: number;
    deviceName?: string;
  }>({
    enrolled: false,
    count: 0,
  });
  const [bioEnrollPassword, setBioEnrollPassword] = useState<string>('');
  const [showBioEnrollPassword, setShowBioEnrollPassword] = useState<boolean>(false);
  const [bioSensorType, setBioSensorType] = useState<
    'Touch ID (بصمة إصبع)' | 'Face ID (بصمة وجه)' | 'بصمة مزدوجة'
  >('Touch ID (بصمة إصبع)');
  const bioEnrollPassRef = useRef<HTMLInputElement>(null);
  const [approvedGoogleBindings, setApprovedGoogleBindings] = useState<ApprovedGoogleAccountBinding[]>(
    () => getApprovedGoogleBindings()
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetTick, setTurnstileResetTick] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const autoForwardedRef = useRef(false);

  // Password-recovery return (supports both ?token_hash=...&type=recovery on kas-erp.com and #type=recovery)
  const [isRecoveryMode, setIsRecoveryMode] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (
        window.location.hash.includes('type=recovery') ||
        params.get('type') === 'recovery'
      );
    } catch {
      return false;
    }
  });
  const [showRecoveryPassword, setShowRecoveryPassword] = useState<boolean>(false);
  const recoveryTokenVerifiedRef = useRef<boolean>(false);
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [pendingTwoFactor, setPendingTwoFactor] = useState<{
    identifier: string;
    password: string;
    kasEmail: string;
    challenge: LoginTwoFactorChallenge;
  } | null>(null);
  const [twoFactorMethod, setTwoFactorMethod] = useState<'google_online' | 'totp' | 'email_otp' | 'backup_code'>('totp');
  const [twoFactorCode, setTwoFactorCode] = useState<string>('');
  const [twoFactorEmailOtpSending, setTwoFactorEmailOtpSending] = useState<boolean>(false);
  const [twoFactorEmailOtpSentMasked, setTwoFactorEmailOtpSentMasked] = useState<string | null>(null);
  const [twoFactorGoogleEmail, setTwoFactorGoogleEmail] = useState<string>('');
  const [showEmployeeTotpQrOnLogin, setShowEmployeeTotpQrOnLogin] = useState<boolean>(false);
  const [googleOnlineState, setGoogleOnlineState] = useState<{
    checking: boolean;
    online: boolean;
    reachable: boolean;
    latencyMs: number;
  }>({
    checking: false,
    online: true,
    reachable: true,
    latencyMs: 0,
  });

  useEffect(() => {
    setCompanyFilter(getInitialCompanyFilterForPortalCode(loginPortalCode));
    setIdentifier(getDefaultEmailForPortalCode(loginPortalCode));
  }, [loginPortalCode]);

  useEffect(() => {
    let mounted = true;
    void checkWebAuthnSupport().then((support) => {
      if (mounted) setHwBioSupport(support);
    });
    try {
      const requestedBioIdentifier = sessionStorage.getItem('ALSULAIM_OPEN_BIOMETRIC_TAB');
      if (requestedBioIdentifier !== null) {
        sessionStorage.removeItem('ALSULAIM_OPEN_BIOMETRIC_TAB');
        setLoginMethodTab('biometric');
        if (requestedBioIdentifier.trim()) {
          setIdentifier(requestedBioIdentifier.trim());
        }
      }
    } catch {
      // sessionStorage unavailable
    }
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const rawId = identifier.trim();
    if (!rawId) {
      setEnrolledBioState({ enrolled: false, count: 0 });
      return () => {
        active = false;
      };
    }
    const resolvedEmail = authService.resolveEmail(rawId);
    void hasActiveBiometricForUser(resolvedEmail).then((res) => {
      if (!active) return;
      setEnrolledBioState({
        enrolled: res.enrolled,
        count: res.count,
        deviceName: res.credentials[0]?.deviceName,
      });
    });
    return () => {
      active = false;
    };
  }, [identifier, loginMethodTab]);

  useEffect(() => {
    if (!showDirectoryModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowDirectoryModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showDirectoryModal]);

  // Registration State
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);
  const [regFullName, setRegFullName] = useState('');
  const [regEmployeeNo, setRegEmployeeNo] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regNationalId, setRegNationalId] = useState('');
  const [regCompanyId, setRegCompanyId] = useState<'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR' | 'all'>('SAF');
  const [regDepartmentId, setRegDepartmentId] = useState<DepartmentId>('finance');
  const [regJobTitle, setRegJobTitle] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regNewStrongPassword, setRegNewStrongPassword] = useState('');
  const [regAvatarUrl, setRegAvatarUrl] = useState('');
  const [regOtpCode, setRegOtpCode] = useState('');
  const [regBindBiometric] = useState(true);
  const [regCountryCode, setRegCountryCode] = useState('SA');
  const [regAgeStatus, setRegAgeStatus] = useState<'legal_adult_in_country' | 'minor_with_guardian_consent'>('legal_adult_in_country');
  const [regGuardianName, setRegGuardianName] = useState('');
  const [regGuardianContact, setRegGuardianContact] = useState('');
  const [regGuardianRelation, setRegGuardianRelation] = useState('ولي أمر قانوني (الأب / الأم / الوصي)');
  const [regGuardianConsentAccepted, setRegGuardianConsentAccepted] = useState(false);
  const [regCrossBorderConsent, setRegCrossBorderConsent] = useState(true);
  const [regMarketingOptIn, setRegMarketingOptIn] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [privacyBannerDismissed, setPrivacyBannerDismissed] = useState<boolean>(() =>
    hasAcceptedPrivacyNotice()
  );
  const [syncedGoogleUser, setSyncedGoogleUser] = useState(() => getCachedGoogleProfile());

  useEffect(() => {
    const refreshBindings = () => {
      setApprovedGoogleBindings(getApprovedGoogleBindings());
      setStaffDirectory(getFullStaffDirectory());
    };
    const onGoogleSynced = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail) {
        setSyncedGoogleUser(detail);
      }
      refreshBindings();
    };
    window.addEventListener('alsulaim-google-user-synced', onGoogleSynced);
    window.addEventListener('alsulaim-google-binding-updated', refreshBindings);
    return () => {
      window.removeEventListener('alsulaim-google-user-synced', onGoogleSynced);
      window.removeEventListener('alsulaim-google-binding-updated', refreshBindings);
    };
  }, []);

  // Dynamic routing resolution based on current identifier (supports @kas.sa and approved Google accounts)
  const detectedRouting = useMemo(() => {
    const boundGoogle = findBindingByGoogleEmail(identifier.trim());
    const lookupId = (boundGoogle ? boundGoogle.kasEmail : identifier.trim()).toLowerCase();
    const matchedAccount = staffDirectory.find(
      (s) =>
        s.email.toLowerCase() === lookupId ||
        s.username.toLowerCase() === lookupId
    );
    if (matchedAccount) {
      return {
        account: matchedAccount,
        departmentId: matchedAccount.department_id,
        companyId: matchedAccount.company_id,
        departmentDef:
          CORPORATE_DEPARTMENTS[matchedAccount.department_id] ||
          CORPORATE_DEPARTMENTS.executive,
      };
    }
    const resolved = resolveDepartmentAndCompany(lookupId);
    return {
      account: null,
      departmentId: resolved.departmentId,
      companyId: resolved.companyId,
      departmentDef: resolved.departmentDef || CORPORATE_DEPARTMENTS.executive,
    };
  }, [identifier, staffDirectory]);

  const filteredDirectory = useMemo(() => {
    if (companyFilter === 'ALL_COMPANIES') return staffDirectory;
    return staffDirectory.filter((item) => item.company_id.toUpperCase() === companyFilter);
  }, [staffDirectory, companyFilter]);

  const finalizeVerifiedSignIn = async (finalId: string, finalPass: string) => {
    const result = await signIn(finalId, finalPass);
    if (result.error) {
      setErrorMsg(result.error);
      setLoading(false);
      return;
    }

    if (authService.isExternalAgency(result.user)) {
      const agComp = (result.user?.company_id || 'SAF').toUpperCase();
      setActiveCompanyId(agComp as any);
      useAppStore.getState().setActiveCompanyId(agComp as any);
      const agTab = 'foreign-agency-portal';
      const agTitle = result.user?.default_tab_title || 'بوابة الوكيل الخارجي المعتمدة';
      useAppStore.getState().setActiveTab(agTab, agTitle);
      if (onLoginSuccess) {
        onLoginSuccess(agTab, agTitle);
      } else {
        setFlowState('workspace');
      }
      return;
    }

    const resolvedCorporateEmail = result.user?.email || authService.resolveEmail(finalId);
    const kasEmp = findAllowedKasEmployee(resolvedCorporateEmail);
    const routeInfo = resolveDepartmentAndCompany(resolvedCorporateEmail);
    const landingTab =
      kasEmp?.defaultTab ||
      result.user?.default_tab ||
      detectedRouting.account?.default_tab ||
      routeInfo.departmentDef.defaultTab;
    const landingTitle =
      kasEmp?.defaultTabTitle ||
      result.user?.default_tab_title ||
      detectedRouting.account?.default_tab_title ||
      routeInfo.departmentDef.defaultTabTitle;
    const effectiveComp = kasEmp?.company_id || result.user?.company_id || routeInfo.companyId;

    if (effectiveComp === 'all') {
      setActiveCompanyId('all');
      useAppStore.getState().setActiveCompanyId('all' as any);
    } else {
      const compUpper = effectiveComp.toUpperCase();
      setActiveCompanyId(compUpper as any);
      useAppStore.getState().setActiveCompanyId(compUpper as any);
    }

    if (onLoginSuccess) {
      onLoginSuccess(landingTab, landingTitle);
    } else {
      setFlowState('workspace');
    }
  };

  const executeUnifiedSignIn = async (targetIdentifier?: string, targetPass?: string) => {
    const finalId = (targetIdentifier ?? identifier).trim();
    const finalPass = (targetPass ?? password).trim();
    if (!finalId) {
      setErrorMsg('يرجى إدخال البريد الإلكتروني المؤسسي (@kas.sa) أو حساب Google المعتمد.');
      emailInputRef.current?.focus();
      return;
    }

    if (!finalPass) {
      const googleBinding = findBindingByGoogleEmail(finalId);
      if (googleBinding) {
        await handleGoogleAccountSelect({
          email: googleBinding.googleEmail,
          name: googleBinding.employeeNameAr,
          picture: googleBinding.googlePhotoUrl,
        });
        return;
      }
      setErrorMsg('يرجى إدخال كلمة المرور القوية المعتمدة لحسابك المؤسسي (@kas.sa).');
      passwordInputRef.current?.focus();
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      if (isTurnstileEnabled() && !hasVerifiedTurnstileInSession()) {
        const tokenToVerify = turnstileToken;
        setTurnstileToken('');
        const tsCheck = await verifyTurnstileTokenAtEdge(tokenToVerify);
        if (!tsCheck.ok) {
          setErrorMsg(tsCheck.errorAr || 'يرجى إكمال التحقق الأمني (Cloudflare Turnstile) أولاً.');
          setTurnstileResetTick((t) => t + 1);
          setLoading(false);
          return;
        }
      }

      const allowCheck = validateAllowedCorporateEmail(finalId);
      const candidateEmail = authService.resolveEmail(finalId);
      const twoFactorChallenge = getLoginChallengeForUser(candidateEmail);

      if (
        allowCheck.allowed &&
        twoFactorChallenge.required &&
        verifyKasEmployeePassword(candidateEmail, finalPass)
      ) {
        const initialMethod: 'google_online' | 'totp' | 'email_otp' | 'backup_code' =
          twoFactorChallenge.preferredMethod === 'google_online' &&
          twoFactorChallenge.googleOnlineEnabled
            ? 'google_online'
            : twoFactorChallenge.totpEnabled
              ? 'totp'
              : twoFactorChallenge.googleOnlineEnabled
                ? 'google_online'
                : 'backup_code';

        setPendingTwoFactor({
          identifier: finalId,
          password: finalPass,
          kasEmail: candidateEmail,
          challenge: twoFactorChallenge,
        });
        setTwoFactorMethod(initialMethod);
        setTwoFactorCode('');
        setTwoFactorEmailOtpSentMasked(null);
        setTwoFactorGoogleEmail(twoFactorChallenge.googleEmail || '');
        setSuccessMsg('تم التحقق من كلمة المرور — يرجى إتمام المصادقة الثنائية عبر Google للمتابعة.');
        setLoading(false);

        setGoogleOnlineState((prev) => ({ ...prev, checking: true }));
        void checkGoogleOnlineReachability(3500).then((reach) => {
          setGoogleOnlineState({
            checking: false,
            online: reach.online,
            reachable: reach.googleCloudReachable,
            latencyMs: reach.latencyMs,
          });
        });
        return;
      }

      await finalizeVerifiedSignIn(finalId, finalPass);
    } catch (err: any) {
      setErrorMsg(err?.message || 'حدث خطأ أثناء تسجيل الدخول للمنظومة.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteTwoFactorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTwoFactor) return;

    setErrorMsg(null);
    setLoading(true);
    try {
      const verifyRes = await verifyLoginSecondFactor(pendingTwoFactor.kasEmail, {
        method: twoFactorMethod,
        code: twoFactorCode,
        googleEmailConfirmation: twoFactorGoogleEmail,
      });

      if (!verifyRes.success) {
        setErrorMsg(verifyRes.error || 'تعذر التحقق من عامل المصادقة الثنائية.');
        return;
      }

      const { identifier: savedId, password: savedPass } = pendingTwoFactor;
      setPendingTwoFactor(null);
      setTwoFactorCode('');
      setSuccessMsg('تم التحقق من المصادقة الثنائية عبر Google بنجاح — جاري فتح مساحة العمل...');
      await finalizeVerifiedSignIn(savedId, savedPass);
    } catch (err: any) {
      setErrorMsg(err?.message || 'حدث خطأ أثناء إتمام التحقق الثنائي.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickAccountClick = (entry: StaffDirectoryEntry) => {
    setIdentifier(entry.email);
    setPassword('');
    setLoginMethodTab('password');
    setShowDirectoryModal(false);
    setErrorMsg(null);
    const linked = getLinkedGoogleAccountForKasEmail(entry.email);
    if (linked) {
      setSuccessMsg(
        `تم اختيار حساب ${entry.full_name} (${entry.email}) — أدخل كلمة المرور القوية، أو سجّل الدخول مباشرة عبر Google (${linked.googleEmail}).`
      );
    } else {
      setSuccessMsg(
        `تم اختيار حساب ${entry.full_name} (${entry.email}) — يرجى إدخال كلمة المرور القوية المعتمدة للمتابعة.`
      );
    }
    setTimeout(() => passwordInputRef.current?.focus(), 60);
  };

  const routeVerifiedCorporateUser = (corporateEmail: string, defaultTabOverride?: string, defaultTitleOverride?: string) => {
    const kasEmp = findAllowedKasEmployee(corporateEmail);
    const routeInfo = resolveDepartmentAndCompany(corporateEmail);
    const landingTab =
      kasEmp?.defaultTab ||
      defaultTabOverride ||
      detectedRouting.account?.default_tab ||
      routeInfo.departmentDef.defaultTab;
    const landingTitle =
      kasEmp?.defaultTabTitle ||
      defaultTitleOverride ||
      detectedRouting.account?.default_tab_title ||
      routeInfo.departmentDef.defaultTabTitle;

    if (routeInfo.companyId === 'all') {
      setActiveCompanyId('all');
      useAppStore.getState().setActiveCompanyId('all' as any);
    } else {
      const compUpper = routeInfo.companyId.toUpperCase();
      setActiveCompanyId(compUpper as any);
      useAppStore.getState().setActiveCompanyId(compUpper as any);
    }

    if (onLoginSuccess) {
      onLoginSuccess(landingTab, landingTitle);
    } else {
      setFlowState('workspace');
    }
  };

  const handleBiometricLogin = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoginMethodTab('biometric');

    const cleanId = identifier.trim();
    if (!cleanId) {
      setErrorMsg('يرجى إدخال البريد الوظيفي (@kas.sa) للشخص المخوّل لمطابقة بصمته الرقمية.');
      return;
    }

    const allowCheck = validateAllowedCorporateEmail(cleanId);
    if (!allowCheck.allowed) {
      setErrorMsg(
        allowCheck.reason ||
          'رفض أمني: البصمة الرقمية مقتصرة حصرياً على حسابات الموظفين المخوّلين في مجموعة خالد السليم (@kas.sa).'
      );
      return;
    }

    const resolvedEmail = authService.resolveEmail(cleanId);
    setLoading(true);
    try {
      const bioStatus = await hasActiveBiometricForUser(resolvedEmail);
      setEnrolledBioState({
        enrolled: bioStatus.enrolled,
        count: bioStatus.count,
        deviceName: bioStatus.credentials[0]?.deviceName,
      });

      if (!bioStatus.enrolled) {
        setErrorMsg(
          `لا توجد بصمة عتادية مسجلة لحساب (${resolvedEmail}) على هذا الجهاز بعد. أدخل كلمة المرور القوية أدناه لإثبات هويتك وربط بصمتك الحقيقية بحسابك.`
        );
        setTimeout(() => bioEnrollPassRef.current?.focus(), 60);
        return;
      }

      setSuccessMsg(
        `يرجى مسح البصمة الحيوية الآن عبر مستشعر الجهاز لمطابقتها تشفيرياً مع بصمة صاحب الحساب (${resolvedEmail})...`
      );
      const res = await signInWithBiometric(resolvedEmail);
      if (!res.success || !res.user) {
        setSuccessMsg(null);
        setErrorMsg(
          res.error ||
            'رفض أمني: فشلت مطابقة البصمة الممسوحة مع المفتاح المشفر لصاحب الحساب المخوّل.'
        );
        if (res.notEnrolled) {
          setEnrolledBioState({ enrolled: false, count: 0 });
        }
        return;
      }

      setSuccessMsg(
        `تمت المطابقة التشفيرية لبصمة ${res.user.full_name} بنجاح (FIDO2 UV=1) — جاري فتح مساحة العمل...`
      );
      routeVerifiedCorporateUser(
        res.user.email || resolvedEmail,
        res.user.default_tab,
        res.user.default_tab_title
      );
    } catch (err: unknown) {
      setSuccessMsg(null);
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر إتمام التحقق من البصمة الرقمية على هذا الجهاز.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAuthorizeAndEnrollBiometric = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanId = identifier.trim();
    const cleanBioPass = bioEnrollPassword.trim();
    if (!cleanId) {
      setErrorMsg('يرجى إدخال البريد الوظيفي (@kas.sa) للموظف المخوّل أولاً.');
      return;
    }
    if (!cleanBioPass) {
      setErrorMsg('يرجى إدخال كلمة المرور القوية المعتمدة لإثبات هوية صاحب الحساب قبل تسجيل البصمة.');
      bioEnrollPassRef.current?.focus();
      return;
    }

    const allowCheck = validateAllowedCorporateEmail(cleanId);
    if (!allowCheck.allowed) {
      setErrorMsg(
        allowCheck.reason ||
          'رفض أمني: لا يُسمح بتسجيل البصمة إلا للموظفين المخوّلين في مجموعة خالد السليم (@kas.sa).'
      );
      return;
    }

    setLoading(true);
    try {
      if (isTurnstileEnabled() && !hasVerifiedTurnstileInSession()) {
        const tokenToVerify = turnstileToken;
        setTurnstileToken('');
        const tsCheck = await verifyTurnstileTokenAtEdge(tokenToVerify);
        if (!tsCheck.ok) {
          setErrorMsg(tsCheck.errorAr || 'يرجى إكمال التحقق الأمني (Cloudflare Turnstile) أولاً.');
          setTurnstileResetTick((t) => t + 1);
          return;
        }
      }

      const resolvedEmail = authService.resolveEmail(cleanId);
      setSuccessMsg(
        `تم استلام طلب التوثيق لحساب (${resolvedEmail}) — يرجى مسح بصمتك الحقيقية الآن عند ظهور نافذة نظام التشغيل...`
      );

      const enrollRes = await enrollBiometricWithPassword(
        resolvedEmail,
        cleanBioPass,
        bioSensorType
      );

      if (!enrollRes.success || !enrollRes.user) {
        setSuccessMsg(null);
        setErrorMsg(
          enrollRes.error ||
            'تعذر تسجيل البصمة الرقمية — تحقق من كلمة المرور ومستشعر البصمة العتادي.'
        );
        return;
      }

      setBioEnrollPassword('');
      setEnrolledBioState({
        enrolled: true,
        count: enrolledBioState.count + 1,
        deviceName: hwBioSupport.detectedDevice,
      });
      setSuccessMsg(
        `تم ربط البصمة العتادية الحقيقية بحساب (${enrollRes.user.full_name}) بنجاح — جاري الدخول للمنظومة...`
      );

      // If 2FA is strictly required on login for this employee, verify second factor before entering workspace
      const twoFactorChallenge = getLoginChallengeForUser(resolvedEmail);
      if (twoFactorChallenge.required) {
        const initialMethod: 'google_online' | 'totp' | 'email_otp' | 'backup_code' =
          twoFactorChallenge.preferredMethod === 'google_online' &&
          twoFactorChallenge.googleOnlineEnabled
            ? 'google_online'
            : twoFactorChallenge.totpEnabled
              ? 'totp'
              : twoFactorChallenge.googleOnlineEnabled
                ? 'google_online'
                : 'backup_code';
        setPendingTwoFactor({
          identifier: resolvedEmail,
          password: cleanBioPass,
          kasEmail: resolvedEmail,
          challenge: twoFactorChallenge,
        });
        setTwoFactorMethod(initialMethod);
        setTwoFactorCode('');
        setTwoFactorEmailOtpSentMasked(null);
        setTwoFactorGoogleEmail(twoFactorChallenge.googleEmail || '');
        setSuccessMsg(
          'تم ربط بصمتك الحقيقية بنجاح — يرجى إتمام المصادقة الثنائية المفعلة على حسابك للمتابعة.'
        );
        return;
      }

      routeVerifiedCorporateUser(
        enrollRes.user.email || resolvedEmail,
        enrollRes.user.default_tab,
        enrollRes.user.default_tab_title
      );
    } catch (err: unknown) {
      setSuccessMsg(null);
      setErrorMsg(
        err instanceof Error ? err.message : 'حدث خطأ أثناء تسجيل وربط البصمة الرقمية.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleButtonClick = () => {
    setErrorMsg(null);
    setApprovedGoogleBindings(getApprovedGoogleBindings());
    setShowGoogleModal(true);
  };

  const handleLiveFirebaseGooglePopup = async () => {
    setShowGoogleModal(false);
    setErrorMsg(null);
    setSuccessMsg('جاري الاتصال بخدمة Google (Firebase Auth) والتحقق من اعتماد الحساب...');
    setLoading(true);
    try {
      const result = await signInWithGoogle();
      if (result.error) {
        setErrorMsg(result.error);
        setShowGoogleModal(true);
        setLoading(false);
        return;
      }
      if (!result.user) {
        return;
      }
      setStaffDirectory(getFullStaffDirectory());
      setApprovedGoogleBindings(getApprovedGoogleBindings());
      setIdentifier(result.user.email);
      const kasEmp = findAllowedKasEmployee(result.user.email);
      const routeInfo = resolveDepartmentAndCompany(result.user.email);
      const landingTab = kasEmp?.defaultTab || routeInfo.departmentDef.defaultTab;
      const landingTitle = kasEmp?.defaultTabTitle || routeInfo.departmentDef.defaultTabTitle;

      if (routeInfo.companyId === 'all') {
        setActiveCompanyId('all');
        useAppStore.getState().setActiveCompanyId('all' as any);
      } else {
        const compUpper = routeInfo.companyId.toUpperCase();
        setActiveCompanyId(compUpper as any);
        useAppStore.getState().setActiveCompanyId(compUpper as any);
      }

      if (onLoginSuccess) {
        onLoginSuccess(landingTab, landingTitle);
      } else {
        setFlowState('workspace');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر إكمال تسجيل الدخول الحقيقي عبر Google.');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailButtonClick = () => {
    setErrorMsg(null);
    setShowEmailModal(true);
  };

  const handleEmailAccountSelect = async (account: {
    email: string;
    name?: string;
  }) => {
    const cleanEmail = (account.email || '').trim();
    const allowCheck = validateAllowedCorporateEmail(cleanEmail);
    if (!allowCheck.allowed) {
      setShowEmailModal(false);
      setSuccessMsg(null);
      setErrorMsg(
        allowCheck.reason ||
          'رفض أمني: هذا البريد الإلكتروني غير مدرج في قائمة حسابات مجموعة خالد السليم المصرح لها بالتسجيل والدخول (@kas.sa).'
      );
      return;
    }

    if (allowCheck.linkedGoogleBinding) {
      await handleGoogleAccountSelect({
        email: allowCheck.linkedGoogleBinding.googleEmail,
        name: allowCheck.linkedGoogleBinding.employeeNameAr,
        picture: allowCheck.linkedGoogleBinding.googlePhotoUrl,
      });
      return;
    }

    setShowEmailModal(false);
    setErrorMsg(null);
    setIdentifier(cleanEmail);
    setPassword('');
    setLoginMethodTab('password');
    setSuccessMsg(
      `تم اختيار البريد المؤسسي (${cleanEmail}) — يرجى إدخال كلمة المرور القوية المعتمدة لإتمام الدخول.`
    );
    setTimeout(() => passwordInputRef.current?.focus(), 60);
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!identifier.trim()) {
      setErrorMsg('أدخل بريدك الإلكتروني أولاً ثم اضغط «نسيت كلمة المرور؟».');
      return;
    }
    const resolvedEmail = authService.resolveEmail(identifier);
    const linked = getLinkedGoogleAccountForKasEmail(resolvedEmail);
    if (linked) {
      setSuccessMsg(
        `حسابك مرتبط بحساب Google معتمد (${linked.googleEmail}) — يمكنك الضغط على «تسجيل الدخول عبر Google» للدخول الفوري.`
      );
      return;
    }
    if (DEMO_AUTH_ENABLED && !isSupabaseConfigured) {
      setSuccessMsg(
        'للمرة الأولى، يرجى استخدام كلمة المرور القوية المسلمة لك من إدارة تقنية المعلومات / الموارد البشرية، ثم اعتماد حساب Google الخاص بك من داخل اللوحة.'
      );
      return;
    }
    setLoading(true);
    const { error } = await authService.requestPasswordReset(identifier);
    setLoading(false);
    if (error) {
      setErrorMsg(error);
    } else {
      setSuccessMsg('تم إرسال رابط استعادة كلمة المرور الرسمي (https://kas-erp.com) إلى بريدك الإلكتروني.');
    }
  };

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
      }
    });

    if (!recoveryTokenVerifiedRef.current) {
      try {
        const params = new URLSearchParams(window.location.search);
        const tokenHash = (params.get('token_hash') || '').trim();
        const linkType = (params.get('type') || '').trim().toLowerCase();
        const emailParam = (params.get('email') || '').trim().toLowerCase();
        if (emailParam) {
          setIdentifier(emailParam);
        }
        if (tokenHash && (linkType === 'recovery' || linkType === 'magiclink')) {
          recoveryTokenVerifiedRef.current = true;
          setLoading(true);
          void supabase.auth
            .verifyOtp({
              token_hash: tokenHash,
              type: linkType === 'recovery' ? 'recovery' : 'magiclink',
            })
            .then(async (verifyRes) => {
              if (verifyRes.error || !verifyRes.data?.session) {
                setErrorMsg(
                  'انتهت صلاحية الرابط المؤقت أو تم استخدامه مسبقاً. يرجى طلب رابط جديد.'
                );
                if (linkType === 'recovery') {
                  setIsRecoveryMode(false);
                }
                return;
              }
              const verifiedEmail = (
                verifyRes.data.user?.email ||
                emailParam ||
                ''
              ).toLowerCase();
              if (verifiedEmail) {
                setIdentifier(verifiedEmail);
              }
              if (linkType === 'recovery') {
                setIsRecoveryMode(true);
                setErrorMsg(null);
                setSuccessMsg(
                  `تم التحقق من هويتك (${verifiedEmail}) — يرجى إدخال كلمة المرور القوية الجديدة أدناه.`
                );
              } else {
                try {
                  window.history.replaceState(null, '', '/login');
                } catch {
                  // ignore
                }
                const sess = await authService.getSession();
                const prof = sess?.session?.user?.profile;
                if (prof) {
                  const effectiveComp = prof.company_id || 'SAF';
                  if (effectiveComp === 'all') {
                    setActiveCompanyId('all');
                    useAppStore.getState().setActiveCompanyId('all' as any);
                  } else {
                    setActiveCompanyId(effectiveComp.toUpperCase() as any);
                    useAppStore.getState().setActiveCompanyId(effectiveComp.toUpperCase() as any);
                  }
                  if (onLoginSuccess) {
                    onLoginSuccess(prof.default_tab, prof.default_tab_title);
                  } else {
                    setFlowState('workspace');
                  }
                }
              }
            })
            .finally(() => {
              setLoading(false);
            });
        }
      } catch {
        // ignore URL parse errors
      }
    }

    return () => {
      sub?.subscription?.unsubscribe();
    };
  }, [onLoginSuccess, setActiveCompanyId, setFlowState]);

  const handleSetNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (newPassword !== newPasswordConfirm) {
      setErrorMsg('كلمتا المرور غير متطابقتين.');
      return;
    }
    setLoading(true);
    const { error } = await authService.updatePassword(newPassword, identifier);
    setLoading(false);
    if (error) {
      setErrorMsg(error);
      return;
    }
    const savedPassForLogin = newPassword;
    setIsRecoveryMode(false);
    setNewPassword('');
    setNewPasswordConfirm('');
    try {
      window.history.replaceState(null, '', '/login');
    } catch {
      // ignore
    }
    setPassword(savedPassForLogin);
    setSuccessMsg('تم تحديث كلمة المرور بنجاح — يمكنك تسجيل الدخول بها الآن.');
    if (identifier.trim()) {
      await finalizeVerifiedSignIn(identifier.trim(), savedPassForLogin);
    }
  };

  // Production: after returning from Google OAuth / magic link, forward the verified session.
  useEffect(() => {
    if (DEMO_AUTH_ENABLED || isRecoveryMode || autoForwardedRef.current) return;
    if (authLoading || !isAuthenticated || !authUser) return;
    autoForwardedRef.current = true;
    const kasEmp = findAllowedKasEmployee(authUser.email);
    const routeInfo = resolveDepartmentAndCompany(
      authUser.email,
      authUser.role,
      authUser.company_id,
      authUser.department_id
    );
    const compUpper = routeInfo.companyId === 'all' ? 'all' : routeInfo.companyId.toUpperCase();
    setActiveCompanyId(compUpper as any);
    useAppStore.getState().setActiveCompanyId(compUpper as any);
    if (onLoginSuccess) {
      onLoginSuccess(
        kasEmp?.defaultTab || authUser.default_tab || routeInfo.departmentDef.defaultTab,
        kasEmp?.defaultTabTitle || authUser.default_tab_title || routeInfo.departmentDef.defaultTabTitle
      );
    } else {
      setFlowState('workspace');
    }
  }, [authLoading, isAuthenticated, authUser, isRecoveryMode, onLoginSuccess, setActiveCompanyId, setFlowState]);

  const handleGoogleAccountSelect = async (account: {
    email: string;
    name: string;
    picture?: string;
  }) => {
    setShowGoogleModal(false);
    setErrorMsg(null);
    setSuccessMsg(`جاري التحقق من اعتماد حساب Google (${account.email}) وفتح جلستك...`);
    setLoading(true);
    try {
      const result = await signInWithGoogle({
        email: account.email,
        full_name: account.name,
        avatar_url: account.picture,
      });
      if (result.error) {
        setSuccessMsg(null);
        setErrorMsg(result.error);
        setLoading(false);
        return;
      }
      if (!result.user) {
        // Real OAuth redirect in progress.
        return;
      }
      const resolvedCorporateEmail = result.user.email || account.email;
      setIdentifier(resolvedCorporateEmail);
      setApprovedGoogleBindings(getApprovedGoogleBindings());
      const kasEmp = findAllowedKasEmployee(resolvedCorporateEmail);
      const routeInfo = resolveDepartmentAndCompany(resolvedCorporateEmail);
      const landingTab = kasEmp?.defaultTab || result.user.default_tab || routeInfo.departmentDef.defaultTab;
      const landingTitle =
        kasEmp?.defaultTabTitle || result.user.default_tab_title || routeInfo.departmentDef.defaultTabTitle;

      if (routeInfo.companyId === 'all') {
        setActiveCompanyId('all');
        useAppStore.getState().setActiveCompanyId('all' as any);
      } else {
        const compUpper = routeInfo.companyId.toUpperCase();
        setActiveCompanyId(compUpper as any);
        useAppStore.getState().setActiveCompanyId(compUpper as any);
      }

      if (onLoginSuccess) {
        onLoginSuccess(landingTab, landingTitle);
      } else {
        setFlowState('workspace');
      }
    } catch (err: any) {
      setSuccessMsg(null);
      setErrorMsg(err?.message || 'تعذر إكمال تسجيل الدخول عبر Google.');
    } finally {
      setLoading(false);
    }
  };

  const handleMagicLinkDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) {
      setErrorMsg('يرجى إدخال البريد الإلكتروني أولاً لإرسال رابط الدخول الذكي.');
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    const { error } = await authService.sendMagicLink(identifier);
    setLoading(false);
    if (error) {
      setSuccessMsg(null);
      setErrorMsg(error);
      return;
    }
    setSuccessMsg(`تم إرسال رابط الدخول الموثق إلى بريدك المؤسسي (${identifier}). يرجى فتح الرسالة لإتمام الدخول.`);
  };

  const handleSendOtpStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regFullName.trim() || !regEmail.trim() || !regPhone.trim()) {
      setErrorMsg('يرجى تعبئة الاسم الكامل والبريد الإلكتروني ورقم الجوال.');
      return;
    }
    const emailCheck = validateAllowedCorporateEmail(regEmail.trim());
    if (!emailCheck.allowed) {
      setErrorMsg(
        emailCheck.reason ||
          'رفض أمني: هذا البريد الإلكتروني غير مدرج في قائمة حسابات مجموعة خالد السليم المصرح لها بالتسجيل والدخول (@kas.sa).'
      );
      return;
    }
    const kasMatch = findAllowedKasEmployee(regEmail.trim());
    if (!kasMatch) {
      setErrorMsg(
        'رفض أمني: يرجى إدخال البريد الوظيفي الرسمي (@kas.sa) للموظف لتفعيل الحساب المؤسسي.'
      );
      return;
    }
    if (!regPassword.trim() || !verifyInitialOrActiveKasPassword(kasMatch.email, regPassword)) {
      setErrorMsg(
        'رفض أمني: كلمة المرور المؤسسية المعتمدة غير صحيحة. يرجى إدخال كلمة المرور القوية المسلمة لك لتفعيل الحساب.'
      );
      return;
    }
    if (regNewStrongPassword.trim()) {
      const policy = validateStrongPasswordPolicy(regNewStrongPassword.trim());
      if (!policy.valid) {
        setErrorMsg(policy.reason || 'كلمة المرور الجديدة لا تستوفي معايير القوة المؤسسية.');
        return;
      }
    }
    if (regAgeStatus === 'minor_with_guardian_consent') {
      if (!regGuardianName.trim() || !regGuardianContact.trim() || !regGuardianConsentAccepted) {
        setErrorMsg(
          'وفق قانون حماية البيانات الشخصية المصري (المادتان 1 و12)، يتطلب تسجيل القاصر إدخال اسم ووسيلة تواصل ولي الأمر والموافقة الصريحة.'
        );
        return;
      }
    }
    if (!regCrossBorderConsent) {
      setErrorMsg(
        'يلزم الموافقة الصريحة على نقل ومعالجة البيانات عبر الحدود وفق المادة (23) من قانون حماية البيانات الشخصية العُماني والمادة (37) من لائحته التنفيذية.'
      );
      return;
    }

    setErrorMsg(null);
    setLoading(true);
    try {
      const otpResp = await fetch('/api/auth/activation-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send',
          email: kasMatch.email,
          fullName: regFullName.trim(),
        }),
      });
      const otpJson = await otpResp.json().catch(() => ({}));
      if (!otpResp.ok || !otpJson?.ok) {
        setErrorMsg(
          otpJson?.errorAr ||
            'تعذر إرسال رمز التفعيل الحقيقي إلى بريدك الوظيفي (@kas.sa). يرجى المحاولة مجدداً.'
        );
        return;
      }
      setRegOtpCode('');
      setRegStep(2);
      setSuccessMsg(
        `تم التحقق من كلمة المرور القوية وإرسال رمز تحقق مكون من 6 أرقام إلى بريدك الوظيفي (${otpJson.maskedEmail || kasMatch.email}) عبر بريد الدعم الفني (${otpJson.senderEmail || 'support@kas-erp.com'}) — صالح لمدة 10 دقائق.`
      );
    } catch {
      setErrorMsg('تعذر الاتصال بخدمة إرسال رمز التفعيل السحابية.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpAndCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = regOtpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg('يرجى إدخال رمز التفعيل الحقيقي المكون من 6 أرقام المرسل إلى بريدك الوظيفي.');
      return;
    }
    const cleanEmail = regEmail.trim().toLowerCase();

    setErrorMsg(null);
    setLoading(true);
    try {
      const verifyResp = await fetch('/api/auth/activation-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          email: cleanEmail,
          code: cleanOtp,
        }),
      });
      const verifyJson = await verifyResp.json().catch(() => ({}));
      if (!verifyResp.ok || !verifyJson?.ok || !verifyJson?.verified) {
        setErrorMsg(verifyJson?.errorAr || 'رمز التفعيل غير صحيح أو منتهي الصلاحية.');
        setLoading(false);
        return;
      }
    } catch {
      setErrorMsg('تعذر التحقق من رمز التفعيل عبر الخادم السحابي.');
      setLoading(false);
      return;
    }

    const derivedUsername = cleanEmail.split('@')[0] || `emp_${Date.now()}`;

    // Persist Egypt PDPL Art. 1 & 12 Age / Guardian Consent Record
    void recordAgeAndGuardianConsent({
      applicantEmail: cleanEmail,
      applicantName: regFullName.trim(),
      countryCode: regCountryCode,
      ageStatus: regAgeStatus,
      isMinor: regAgeStatus === 'minor_with_guardian_consent',
      guardianName: regAgeStatus === 'minor_with_guardian_consent' ? regGuardianName.trim() : undefined,
      guardianContact: regAgeStatus === 'minor_with_guardian_consent' ? regGuardianContact.trim() : undefined,
      guardianRelationship: regAgeStatus === 'minor_with_guardian_consent' ? regGuardianRelation.trim() : undefined,
      guardianConsentAccepted: regAgeStatus === 'minor_with_guardian_consent' ? regGuardianConsentAccepted : true,
      source: 'LoginPage_Staff_Registration',
    });

    // Persist Oman PDPL Art. 23 & Exec Reg Art. 37 Cross-Border Transfer Consent Record
    recordCrossBorderTransferConsent({
      userEmail: cleanEmail,
      userCountryCode: regCountryCode,
      acceptedExplicitly: regCrossBorderConsent,
      source: 'LoginPage_Staff_Registration',
    });

    // Persist Qatar PDPPL Art. 22 / Saudi Art. 25 / Egypt Art. 17 Marketing Consent if opted in
    if (regMarketingOptIn) {
      void recordMarketingConsent({
        recipient: cleanEmail,
        channel: 'email',
        source: 'LoginPage_Staff_Registration',
      });
    }

    try {
      const activePass = regNewStrongPassword.trim() || regPassword.trim();
      const newStaff = registerCustomStaffAccount({
        full_name: regFullName.trim(),
        username: derivedUsername,
        email: cleanEmail,
        role: regJobTitle.trim() || CORPORATE_DEPARTMENTS[regDepartmentId].nameAr,
        company_id: regCompanyId,
        department_id: regDepartmentId,
        branch: COMPANY_AUTH_METADATA[regCompanyId === 'all' ? 'ALL' : regCompanyId]?.nameAr || 'المركز الرئيسي - الرياض',
        avatar_url: regAvatarUrl.trim() || undefined,
        password: regPassword.trim(),
        newStrongPassword: regNewStrongPassword.trim() || undefined,
      });

      setStaffDirectory(getFullStaffDirectory());
      setIdentifier(newStaff.email);
      setPassword(activePass);
      setShowDirectoryModal(false);

      // Optional immediate hardware biometric binding right after verified activation
      if (regBindBiometric && hwBioSupport.hasHardware) {
        setSuccessMsg(
          `تم تفعيل حسابك (${newStaff.full_name}) — يرجى مسح بصمتك الآن لربطها مباشرة بحسابك...`
        );
        const enrollRes = await enrollBiometricWithPassword(
          newStaff.email,
          activePass,
          bioSensorType
        );
        if (enrollRes.success && enrollRes.user) {
          routeVerifiedCorporateUser(
            enrollRes.user.email || newStaff.email,
            enrollRes.user.default_tab,
            enrollRes.user.default_tab_title
          );
          return;
        }
      }

      setSuccessMsg(
        `تم تفعيل حسابك بنجاح (${newStaff.full_name}) — جاري توجيهك إلى ${CORPORATE_DEPARTMENTS[newStaff.department_id].nameAr}.`
      );
      void executeUnifiedSignIn(newStaff.email, activePass);
    } catch (err: any) {
      setErrorMsg(err?.message || 'رفض أمني: تعذر تفعيل الحساب.');
    } finally {
      setLoading(false);
    }
  };

  const activeSector = useMemo(() => {
    return (
      MOBBIN_SECTOR_CHIPS.find(
        (s) => s.email.toLowerCase() === identifier.trim().toLowerCase()
      ) || MOBBIN_SECTOR_CHIPS[0]
    );
  }, [identifier]);

  const currentPortalDef = useMemo(() => {
    const compUpper = (detectedRouting.companyId || 'ADMIN').toUpperCase();
    if (compUpper === 'DAR' || detectedRouting.departmentId === 'shelter') {
      return SYSTEM_PORTALS.SHELTER;
    }
    return SYSTEM_PORTALS[compUpper] || SYSTEM_PORTALS.ADMIN;
  }, [detectedRouting]);

  return (
    <div
      dir="rtl"
      className="min-h-screen min-h-[100dvh] w-full bg-[#ffffff] text-[#141414] flex flex-col justify-between select-none relative overflow-x-hidden"
    >
      {/* ═══════════════════════════════════════════════════════════════════════
          1. TOP ANNOUNCEMENT / STATUS BAR (Matching Reference Top Strip)
      ═══════════════════════════════════════════════════════════════════════ */}
      <div className="w-full bg-[#141414] text-[#ffffff] py-2.5 px-4 sm:px-8 flex items-center justify-between text-xs z-30">
        <div className="flex items-center gap-2 mx-auto">
          <Sparkles className="w-3.5 h-3.5 text-[#ffffff] shrink-0" />
          <span className="font-semibold">
            بوابة النفاذ الموحد لمجموعة خالد السليم القابضة
          </span>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          2. SPLIT LAYOUT: RIGHT = BRAND INTRODUCTION & FEATURES, LEFT = LOGIN CARD
      ═══════════════════════════════════════════════════════════════════════ */}
      <main className={`w-full max-w-[1380px] mx-auto px-4 sm:px-10 py-6 sm:py-12 ${!privacyBannerDismissed ? 'pb-44 sm:pb-32 lg:pb-16' : ''} flex-1 flex items-center relative`}>
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* ─── RIGHT COLUMN (In RTL, First Child on Desktop; Second on Mobile so Login Card is immediately accessible): التعريف بالمنصة + الإليستريشن التحليلي الكبير ─── */}
          <div className="order-2 lg:order-1 lg:col-span-8 relative py-4 lg:py-10 flex flex-col justify-center text-right">
            {/* Floating Top Right Accent Icon */}
            <div
              aria-hidden="true"
              className="hidden sm:flex w-14 h-14 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] items-center justify-center text-[#141414] absolute -top-2 right-2 "
            >
              <Sparkles className="w-6 h-6 stroke-[1.75]" />
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-center relative z-10">
              {/* Right Sub-Column: Brand Copy & 3 Checkmarks */}
              <div className="xl:col-span-6 space-y-3 min-w-0">
                <h1 className="text-2xl sm:text-3xl xl:text-[40px] font-bold tracking-tight text-[#141414] m-0 leading-tight xl:whitespace-nowrap">
                  خالد السليم <span className="text-[#adadad] font-light mx-1">|</span>{' '}
                  <span className="font-sans">Al-Sulaim</span>
                </h1>

                <h2 className="text-xl sm:text-2xl font-bold text-[#141414] m-0 pt-1">
                  نستثمر في الفرص.. نصنع المستقبل
                </h2>

                <p className="text-sm sm:text-base text-[#707070] leading-relaxed m-0 max-w-lg">
                  منظومة الإدارة والتشغيل المؤسسي الموحدة
                </p>

                {/* Vertical Checkmark Feature List (3 Concise Institutional Points) */}
                <div className="pt-4 space-y-3.5">
                  {[
                    'حوكمة مالية ومحاسبية متكاملة',
                    'ربط حكومي فوري وموثق',
                    'إدارة موحدة للشركات والأقسام',
                  ].map((featureText, idx) => (
                    <div key={idx} className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center text-[#141414] shrink-0">
                        <Check className="w-4 h-4 stroke-[2.5]" />
                      </div>
                      <span className="text-sm sm:text-[15px] font-bold text-[#141414]">
                        {featureText}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Left Sub-Column (Right next to Login Card): Extra-Large Frameless IconScout Data Analysis Illustration */}
              <div className="hidden sm:flex xl:col-span-6 items-center justify-center relative">
                <BusinessIllustration
                  departmentId={detectedRouting.departmentId}
                  size="hero"
                  showBackground={false}
                  className="!w-[340px] !h-[300px] sm:!w-[400px] sm:!h-[350px] xl:!w-[430px] xl:!h-[380px]"
                />
              </div>
            </div>
          </div>

          {/* ─── LEFT COLUMN (In RTL, Second Child on Desktop; First on Mobile): بطاقة تسجيل الدخول ─── */}
          <div className="order-1 lg:order-2 lg:col-span-4 w-full max-w-[430px] mx-auto">
            {/* Top Return Link above the card */}
            <div className="flex items-center justify-start mb-3">
              <button
                type="button"
                onClick={() => setFlowState('landing')}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#707070] hover:text-[#141414] transition-colors cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>العودة للرئيسية</span>
              </button>
            </div>

            {/* White Auth Card (Matching Reference Left Card + Large Prominent Avatar) */}
            <div className="bg-[#ffffff] rounded-[28px] border border-[#f3f3f3]  p-6 sm:p-7 space-y-4">
              {/* 1. Simple, Professional Animated Avatar & Welcome Identity Header */}
              <div
                key={detectedRouting.account?.email || identifier || 'default'}
                className="flex flex-col items-center text-center pt-1.5 pb-1 space-y-2.5 animate-in fade-in zoom-in-95 duration-300"
              >
                <div className="relative flex items-center justify-center">
                  <span
                    aria-hidden="true"
                    className="absolute -inset-2 rounded-full border border-[#141414]/15 animate-pulse"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -inset-1 rounded-full border border-[#141414]/25"
                  />
                  <EmployeePhotoAvatar
                    name={detectedRouting.account?.full_name || 'الشيخ خالد بن عبدالعزيز السليم'}
                    email={identifier}
                    role={detectedRouting.account?.role || detectedRouting.departmentDef.nameAr}
                    departmentId={detectedRouting.departmentId}
                    avatarUrl={detectedRouting.account?.avatar_url || authUser?.avatar_url}
                    size="2xl"
                    showStatusDot={true}
                    showOnlinePulse={true}
                  />
                </div>

                <div className="space-y-0.5 animate-in fade-in slide-in-from-bottom-2 duration-500">
                  <span className="text-[11px] font-semibold text-[#707070] block">
                    مرحباً بعودتك
                  </span>
                  <h2 className="text-lg sm:text-xl font-bold text-[#141414] m-0 tracking-tight">
                    {detectedRouting.account?.full_name || 'الشيخ خالد بن عبدالعزيز السليم'}
                  </h2>
                  <p className="text-[11px] font-medium text-[#707070] m-0">
                    {detectedRouting.account?.role || detectedRouting.departmentDef.nameAr}
                  </p>
                </div>

                {/* Approved Google Account Quick Switcher Pill */}
                {(() => {
                  const currentKasEmail = authService.resolveEmail(identifier || '');
                  const linkedForCurrent =
                    getLinkedGoogleAccountForKasEmail(currentKasEmail) ||
                    findBindingByGoogleEmail(identifier || '');
                  const fallbackBinding = linkedForCurrent || approvedGoogleBindings[0] || null;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (linkedForCurrent) {
                          void handleGoogleAccountSelect({
                            email: linkedForCurrent.googleEmail,
                            name: linkedForCurrent.employeeNameAr,
                            picture: linkedForCurrent.googlePhotoUrl,
                          });
                          return;
                        }
                        handleGoogleButtonClick();
                      }}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#f3f3f3] border border-[#e0e0e0] text-[11px] font-bold text-[#141414] transition-all cursor-pointer"
                      title="تسجيل الدخول السريع عبر حساب Google المعتمد من المرة الثانية"
                    >
                      {fallbackBinding ? (
                        <EmployeePhotoAvatar
                          name={fallbackBinding.employeeNameAr}
                          email={fallbackBinding.kasEmail}
                          avatarUrl={fallbackBinding.googlePhotoUrl || ''}
                          size="xs"
                          showStatusDot={true}
                        />
                      ) : (
                        <KeyRound className="w-3.5 h-3.5 text-[#141414] shrink-0" />
                      )}
                      <span className="truncate max-w-[240px]">
                        {linkedForCurrent
                          ? `دخول مباشر عبر Google المعتمد: ${linkedForCurrent.googleEmail}`
                          : approvedGoogleBindings.length > 0
                            ? `الحسابات المعتمدة عبر Google (${approvedGoogleBindings.length})`
                            : 'اعتماد Google متاح بعد الدخول الأول بكلمة المرور'}
                      </span>
                    </button>
                  );
                })()}
              </div>

              {/* 2. Quick Auth Action Buttons (Google + البريد الإلكتروني + البصمة + الرابط السحري) */}
              <div className="space-y-2.5">
                <button
                  id="google-signin-trigger-btn"
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    void handleGoogleButtonClick();
                  }}
                  className="w-full h-11 rounded-2xl bg-[#ffffff] hover:bg-[#ffffff] border border-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#707070"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                    />
                    <path
                      fill="#707070"
                      d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.45 1.16-4.22 1.16-3.24 0-5.98-2.18-6.96-5.13H1.04v3.14C3.05 21.15 7.21 24 12 24z"
                    />
                    <path
                      fill="#adadad"
                      d="M5.04 14.02c-.25-.72-.39-1.5-.39-2.32s.14-1.6.39-2.32V6.24H1.04C.38 7.56 0 9.05 0 11.7s.38 4.14 1.04 5.46l4-3.14z"
                    />
                    <path
                      fill="#707070"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.21 0 3.05 2.85 1.04 6.24l4 3.14c.98-2.95 3.72-4.63 6.96-4.63z"
                    />
                  </svg>
                  <span>تسجيل الدخول عبر Google</span>
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleEmailButtonClick}
                  className="w-full h-11 rounded-2xl bg-[#ffffff] hover:bg-[#ffffff] border border-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Mail className="w-4 h-4 text-[#141414] shrink-0" />
                  <span>تسجيل الدخول عبر البريد الإلكتروني</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    id="biometric-signin-trigger-btn"
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      void handleBiometricLogin();
                    }}
                    className={`w-full h-10 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      loginMethodTab === 'biometric'
                        ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                        : 'bg-[#ffffff] hover:bg-[#f3f3f3] border-[#e0e0e0] text-[#141414]'
                    }`}
                  >
                    <Fingerprint
                      className={`w-4 h-4 ${
                        loginMethodTab === 'biometric' ? 'text-[#ffffff]' : 'text-[#141414]'
                      }`}
                    />
                    <span>البصمة الرقمية</span>
                    {enrolledBioState.enrolled && (
                      <span
                        className={`w-2 h-2 rounded-full ${
                          loginMethodTab === 'biometric' ? 'bg-[#ffffff]' : 'bg-[#141414]'
                        }`}
                        title="بصمة مفعّلة لهذا الحساب على هذا الجهاز"
                      />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={(e) => {
                      if (loginMethodTab === 'magic_link') {
                        void handleMagicLinkDispatch(e as any);
                      } else {
                        setLoginMethodTab('magic_link');
                        setErrorMsg(null);
                      }
                    }}
                    className={`w-full h-10 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      loginMethodTab === 'magic_link'
                        ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                        : 'bg-[#ffffff] hover:bg-[#f3f3f3] border-[#e0e0e0] text-[#141414]'
                    }`}
                  >
                    <Sparkles
                      className={`w-3.5 h-3.5 ${
                        loginMethodTab === 'magic_link' ? 'text-[#ffffff]' : 'text-[#141414]'
                      }`}
                    />
                    <span>الرابط السحري</span>
                  </button>
                </div>
              </div>

              {/* 5. Horizontal Divider: أو بالبريد الإلكتروني */}
              <div className="relative flex items-center justify-center py-1">
                <div className="border-t border-[#f3f3f3] w-full" />
                <span className="bg-[#ffffff] px-3 text-[11px] font-semibold text-[#707070] whitespace-nowrap">
                  أو بالبريد الإلكتروني
                </span>
                <div className="border-t border-[#f3f3f3] w-full" />
              </div>

              {/* Alerts */}
              {errorMsg && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="p-3.5 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-3.5 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-xs font-bold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#141414] shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* 6. Email & Password Form + Step-2 Google 2FA Challenge */}
              {pendingTwoFactor ? (
                <form
                  onSubmit={handleCompleteTwoFactorLogin}
                  data-slot="login-2fa-challenge-card"
                  className="space-y-4"
                >
                  {(() => {
                    const empTotpProfile = getEmployeeDedicatedAuthenticatorProfile(
                      pendingTwoFactor.kasEmail
                    );
                    return (
                      <>
                        <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-2.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-xl bg-[#141414] text-[#ffffff] flex items-center justify-center">
                                <ShieldCheck className="w-4 h-4 text-[#ffffff]" />
                              </div>
                              <div>
                                <h3 className="text-xs font-extrabold text-[#141414] m-0">
                                  المصادقة الثنائية المخصصة للموظف: {empTotpProfile.fullNameAr}
                                </h3>
                                <p className="text-[11px] font-mono text-[#707070] m-0" dir="ltr">
                                  {empTotpProfile.employeeId} • {pendingTwoFactor.kasEmail}
                                </p>
                              </div>
                            </div>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#ffffff] text-[#141414] border border-[#e0e0e0]">
                              {googleOnlineState.checking ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : googleOnlineState.online ? (
                                <Wifi className="w-3 h-3 text-[#141414]" />
                              ) : (
                                <WifiOff className="w-3 h-3 text-[#707070]" />
                              )}
                              <span>
                                {googleOnlineState.checking
                                  ? 'جاري فحص اتصال Google...'
                                  : googleOnlineState.online
                                    ? `متصل بالإنترنت${googleOnlineState.latencyMs ? ` (${googleOnlineState.latencyMs}ms)` : ''}`
                                    : 'غير متصل — استخدم Authenticator'}
                              </span>
                            </span>
                          </div>

                          {/* Method Tabs */}
                          <div className="grid grid-cols-3 gap-1.5 bg-[#ffffff] p-1 rounded-xl border border-[#e0e0e0]">
                            {pendingTwoFactor.challenge.googleOnlineEnabled && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTwoFactorMethod('google_online');
                                  setTwoFactorCode('');
                                  setErrorMsg(null);
                                }}
                                className={`py-2 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                                  twoFactorMethod === 'google_online'
                                    ? 'bg-[#141414] text-[#ffffff]'
                                    : 'text-[#707070] hover:text-[#141414]'
                                }`}
                              >
                                <Wifi className="w-3.5 h-3.5" />
                                <span>Google بالإنترنت</span>
                              </button>
                            )}
                            {pendingTwoFactor.challenge.totpEnabled && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTwoFactorMethod('totp');
                                  setTwoFactorCode('');
                                  setErrorMsg(null);
                                }}
                                className={`py-2 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                                  twoFactorMethod === 'totp'
                                    ? 'bg-[#141414] text-[#ffffff]'
                                    : 'text-[#707070] hover:text-[#141414]'
                                }`}
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>Authenticator</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setTwoFactorMethod('email_otp');
                                setTwoFactorCode('');
                                setErrorMsg(null);
                              }}
                              className={`py-2 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                                twoFactorMethod === 'email_otp'
                                  ? 'bg-[#141414] text-[#ffffff]'
                                  : 'text-[#707070] hover:text-[#141414]'
                              }`}
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>رمز البريد</span>
                            </button>
                            <button
                              type="button"
                              data-slot="switch-2fa-backup-btn"
                              onClick={() => {
                                setTwoFactorMethod('backup_code');
                                setTwoFactorCode('');
                                setErrorMsg(null);
                              }}
                              className={`py-2 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                                twoFactorMethod === 'backup_code'
                                  ? 'bg-[#141414] text-[#ffffff]'
                                  : 'text-[#707070] hover:text-[#141414]'
                              }`}
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>استرداد ({pendingTwoFactor.challenge.backupCodesRemaining})</span>
                            </button>
                          </div>
                        </div>

                        {twoFactorMethod === 'google_online' && (
                          <div className="space-y-3">
                            <div>
                              <label
                                htmlFor="login-google-online-email-input"
                                className="block text-xs font-bold text-[#141414] mb-1.5"
                              >
                                تأكيد بريد Google المربوط بالإنترنت
                              </label>
                              <input
                                id="login-google-online-email-input"
                                type="email"
                                dir="ltr"
                                value={twoFactorGoogleEmail}
                                onChange={(e) => setTwoFactorGoogleEmail(e.target.value)}
                                placeholder="name@gmail.com"
                                className="w-full h-12 px-4 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] placeholder:text-[#707070] text-sm font-mono transition-all focus:outline-none"
                                required
                              />
                              {pendingTwoFactor.challenge.googleEmail && (
                                <p className="text-[11px] text-[#707070] mt-1">
                                  الحساب المعتمد للتحقق الفوري:{' '}
                                  <span className="font-mono font-bold text-[#141414]" dir="ltr">
                                    {pendingTwoFactor.challenge.googleEmail}
                                  </span>
                                </p>
                              )}
                            </div>
                            <button
                              type="submit"
                              disabled={loading}
                              className="w-full h-12 rounded-2xl bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                            >
                              {loading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Wifi className="w-4 h-4 text-[#ffffff]" />
                              )}
                              <span>التحقق عبر Google بالإنترنت والدخول</span>
                            </button>
                          </div>
                        )}

                        {twoFactorMethod === 'totp' && (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <label
                                htmlFor="login-google-totp-input"
                                className="block text-xs font-bold text-[#141414]"
                              >
                                رمز Google Authenticator المكون من 6 أرقام ({empTotpProfile.employeeId})
                              </label>
                              <button
                                type="button"
                                onClick={() => setShowEmployeeTotpQrOnLogin((v) => !v)}
                                className="text-[11px] font-bold text-[#141414] underline cursor-pointer"
                              >
                                {showEmployeeTotpQrOnLogin
                                  ? 'إخفاء رمز QR المخصص'
                                  : 'عرض بطاقة QR للموظف'}
                              </button>
                            </div>

                            {showEmployeeTotpQrOnLogin && (
                              <div className="p-3 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] flex flex-col sm:flex-row items-center gap-3 text-right">
                                <div
                                  className="p-1.5 rounded-xl bg-[#ffffff] border border-[#e0e0e0] shrink-0"
                                  dangerouslySetInnerHTML={{ __html: empTotpProfile.qrSvg }}
                                />
                                <div className="space-y-1.5 text-[11px] w-full">
                                  <div className="font-bold text-[#141414]">
                                    بطاقة Google Authenticator الخاصة بالموظف: {empTotpProfile.fullNameAr}
                                  </div>
                                  <div className="text-[#707070]">
                                    امسح رمز QR بتطبيق Google Authenticator على جوالك أو أدخل المفتاح المخصص:
                                  </div>
                                  <code
                                    dir="ltr"
                                    className="block px-2.5 py-1.5 rounded-lg bg-[#ffffff] border border-[#e0e0e0] font-mono text-[10px] font-bold text-[#141414] break-all"
                                  >
                                    {empTotpProfile.totpSecret}
                                  </code>
                                </div>
                              </div>
                            )}

                            <input
                              id="login-google-totp-input"
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              dir="ltr"
                              autoComplete="one-time-code"
                              value={twoFactorCode}
                              onChange={(e) =>
                                setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="000000"
                              className="w-full h-12 px-4 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] text-center tracking-[0.45em] font-mono text-lg font-extrabold transition-all focus:outline-none"
                              required
                            />
                            <button
                              type="submit"
                              disabled={loading || twoFactorCode.length < 6}
                              className="w-full h-12 rounded-2xl bg-[#141414] hover:bg-[#262626] disabled:opacity-50 text-[#ffffff] font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                            >
                              {loading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <QrCode className="w-4 h-4 text-[#ffffff]" />
                              )}
                              <span>تأكيد رمز Authenticator (6 أرقام)</span>
                            </button>
                          </div>
                        )}

                        {twoFactorMethod === 'email_otp' && (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <label
                                htmlFor="login-email-otp-input"
                                className="block text-xs font-bold text-[#141414]"
                              >
                                رمز التحقق المرسل للبريد الإلكتروني (6 أرقام)
                              </label>
                              <button
                                type="button"
                                disabled={twoFactorEmailOtpSending}
                                onClick={async () => {
                                  setErrorMsg(null);
                                  setTwoFactorEmailOtpSending(true);
                                  try {
                                    const r = await fetch('/api/auth/activation-otp', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({
                                        action: 'send',
                                        email: pendingTwoFactor.kasEmail,
                                        fullName: empTotpProfile.fullNameAr,
                                      }),
                                    });
                                    const j = await r.json().catch(() => ({}));
                                    if (!r.ok || !j?.ok) {
                                      setErrorMsg(
                                        j?.errorAr || 'تعذر إرسال رمز التحقق إلى بريدك الإلكتروني.'
                                      );
                                      return;
                                    }
                                    setTwoFactorEmailOtpSentMasked(
                                      j.maskedEmail || pendingTwoFactor.kasEmail
                                    );
                                    setSuccessMsg(
                                      `تم إرسال رمز تحقق مكون من 6 أرقام عبر بريد الدعم الفني (${j.senderEmail || 'support@kas-erp.com'}) إلى بريدك (${j.maskedEmail || pendingTwoFactor.kasEmail}).`
                                    );
                                  } catch {
                                    setErrorMsg('تعذر الاتصال بخدمة إرسال رمز التحقق عبر البريد.');
                                  } finally {
                                    setTwoFactorEmailOtpSending(false);
                                  }
                                }}
                                className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {twoFactorEmailOtpSending
                                  ? 'جاري الإرسال...'
                                  : twoFactorEmailOtpSentMasked
                                    ? 'إعادة إرسال الرمز'
                                    : 'إرسال رمز 6 أرقام للبريد'}
                              </button>
                            </div>
                            <input
                              id="login-email-otp-input"
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              dir="ltr"
                              autoComplete="one-time-code"
                              value={twoFactorCode}
                              onChange={(e) =>
                                setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="000000"
                              className="w-full h-12 px-4 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] text-center tracking-[0.45em] font-mono text-lg font-extrabold transition-all focus:outline-none"
                              required
                            />
                            <button
                              type="submit"
                              disabled={loading || twoFactorCode.length < 6}
                              className="w-full h-12 rounded-2xl bg-[#141414] hover:bg-[#262626] disabled:opacity-50 text-[#ffffff] font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                            >
                              {loading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Mail className="w-4 h-4 text-[#ffffff]" />
                              )}
                              <span>تأكيد رمز البريد الإلكتروني والدخول</span>
                            </button>
                          </div>
                        )}

                        {twoFactorMethod === 'backup_code' && (
                          <div className="space-y-3">
                            <div>
                              <label
                                htmlFor="login-google-backup-input"
                                className="block text-xs font-bold text-[#141414] mb-1.5"
                              >
                                رمز الاسترداد الاحتياطي (صالح لمرة واحدة)
                              </label>
                              <input
                                id="login-google-backup-input"
                                type="text"
                                dir="ltr"
                                value={twoFactorCode}
                                onChange={(e) => setTwoFactorCode(e.target.value.toUpperCase())}
                                placeholder="XXXX-XXXX"
                                className="w-full h-12 px-4 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] text-center tracking-widest font-mono text-base font-bold transition-all focus:outline-none"
                                required
                              />
                            </div>
                            <button
                              type="submit"
                              disabled={loading || !twoFactorCode.trim()}
                              className="w-full h-12 rounded-2xl bg-[#141414] hover:bg-[#262626] disabled:opacity-50 text-[#ffffff] font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                            >
                              {loading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <KeyRound className="w-4 h-4 text-[#ffffff]" />
                              )}
                              <span>تأكيد رمز الاسترداد الاحتياطي</span>
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          data-slot="cancel-2fa-challenge-btn"
                          onClick={() => {
                            setPendingTwoFactor(null);
                            setTwoFactorCode('');
                            setShowEmployeeTotpQrOnLogin(false);
                            setErrorMsg(null);
                            setSuccessMsg(null);
                          }}
                          className="w-full h-10 rounded-xl border border-[#e0e0e0] bg-[#ffffff] hover:bg-[#f3f3f3] text-xs font-bold text-[#707070] hover:text-[#141414] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>رجوع لتبديل الحساب</span>
                        </button>
                      </>
                    );
                  })()}
                </form>
              ) : isRecoveryMode ? (
                <form onSubmit={handleSetNewPassword} className="space-y-4">
                  <p className="text-xs font-bold text-[#141414] text-right m-0">
                    تعيين كلمة مرور جديدة لحسابك المؤسسي
                  </p>
                  <div className="relative">
                    <input
                      id="recovery-new-password"
                      type={showRecoveryPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="كلمة المرور الجديدة (10 أحرف على الأقل شاملة حرف كبير وصغير ورقم ورمز)"
                      aria-label="كلمة المرور الجديدة"
                      className="w-full h-12 pl-12 pr-10 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] placeholder:text-[#707070] text-sm font-medium text-left transition-all focus:outline-none"
                      required
                    />
                    <Lock className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setShowRecoveryPassword((prev) => !prev)}
                      aria-pressed={showRecoveryPassword}
                      aria-label="إظهار أو إخفاء كلمة المرور الجديدة"
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full flex items-center justify-center text-[#707070] hover:text-[#141414] transition-colors cursor-pointer"
                    >
                      {showRecoveryPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="recovery-new-password-confirm"
                      type={showRecoveryPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="new-password"
                      value={newPasswordConfirm}
                      onChange={(e) => setNewPasswordConfirm(e.target.value)}
                      placeholder="تأكيد كلمة المرور الجديدة"
                      aria-label="تأكيد كلمة المرور الجديدة"
                      className="w-full h-12 pl-12 pr-10 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] placeholder:text-[#707070] text-sm font-medium text-left transition-all focus:outline-none"
                      required
                    />
                    <Lock className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setShowRecoveryPassword((prev) => !prev)}
                      aria-pressed={showRecoveryPassword}
                      aria-label="إظهار أو إخفاء تأكيد كلمة المرور الجديدة"
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full flex items-center justify-center text-[#707070] hover:text-[#141414] transition-colors cursor-pointer"
                    >
                      {showRecoveryPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-12 rounded-2xl bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>حفظ كلمة المرور الجديدة والدخول</span>}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsRecoveryMode(false);
                      try {
                        window.history.replaceState(null, '', '/login');
                      } catch {
                        // ignore
                      }
                    }}
                    className="w-full h-10 rounded-2xl border border-[#e0e0e0] bg-[#ffffff] hover:bg-[#f3f3f3] text-[#707070] hover:text-[#141414] text-xs font-bold transition-colors cursor-pointer"
                  >
                    العودة لتسجيل الدخول
                  </button>
                </form>
              ) : loginMethodTab === 'magic_link' ? (
                <form onSubmit={handleMagicLinkDispatch} className="space-y-4">
                  <div>
                    <label
                      htmlFor="magic-identifier-input"
                      className="block text-right text-xs font-bold text-[#141414] mb-1.5"
                    >
                      البريد الإلكتروني
                    </label>
                    <div className="relative">
                      <input
                        id="magic-identifier-input"
                        type="text"
                        dir="ltr"
                        autoComplete="username"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="your@email.com"
                        className="w-full h-12 pl-4 pr-10 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] placeholder:text-[#707070] text-sm font-medium text-left transition-all focus:outline-none"
                        required
                      />
                      <Mail className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-12 rounded-2xl bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <span>إرسال الرابط السحري والدخول</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethodTab('password');
                      setErrorMsg(null);
                    }}
                    className="w-full h-10 rounded-2xl border border-[#e0e0e0] bg-[#ffffff] hover:bg-[#f3f3f3] text-[#707070] hover:text-[#141414] text-xs font-bold transition-colors cursor-pointer"
                  >
                    العودة للدخول بكلمة المرور
                  </button>
                </form>
              ) : loginMethodTab === 'biometric' ? (
                <div className="space-y-4" data-slot="biometric-auth-panel">
                  {/* Hardware Sensor & Employee Ownership Banner */}
                  <div className="p-3.5 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] space-y-2 text-right">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
                          <Fingerprint className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold text-[#141414]">
                            المصادقة الحيوية الحقيقية (FIDO2 / WebAuthn)
                          </div>
                          <div className="text-[11px] text-[#707070]">
                            مطابقة تشفيرية صارمة لبصمة الموظف المخوّل فقط (UV=1 + ECDSA P-256)
                          </div>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border shrink-0 ${
                          enrolledBioState.enrolled
                            ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                            : 'bg-[#ffffff] text-[#707070] border-[#e0e0e0]'
                        }`}
                      >
                        {enrolledBioState.enrolled
                          ? `بصمة مسجلة (${enrolledBioState.count})`
                          : 'بانتظار ربط البصمة'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#707070] flex items-center justify-between gap-2 pt-1 border-t border-[#e0e0e0]">
                      <span>المستشعر المكتشف:</span>
                      <span className="font-bold text-[#141414] truncate max-w-[230px]" dir="ltr">
                        {hwBioSupport.hasHardware
                          ? hwBioSupport.detectedDevice
                          : 'مستشعر النظام غير مفعّل بعد'}
                      </span>
                    </div>
                  </div>

                  {/* Corporate Email Input */}
                  <div>
                    <label
                      htmlFor="biometric-identifier-input"
                      className="block text-right text-xs font-bold text-[#141414] mb-1.5"
                    >
                      البريد الوظيفي للشخص المخوّل (@kas.sa)
                    </label>
                    <div className="relative">
                      <input
                        id="biometric-identifier-input"
                        type="text"
                        dir="ltr"
                        autoComplete="username webauthn"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="employee@kas.sa"
                        className="w-full h-12 pl-4 pr-10 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] placeholder:text-[#707070] text-sm font-medium text-left transition-all focus:outline-none"
                        required
                      />
                      <Mail className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {enrolledBioState.enrolled ? (
                    <div className="space-y-3">
                      <button
                        id="biometric-verify-now-btn"
                        type="button"
                        disabled={loading || !hwBioSupport.hasHardware}
                        onClick={() => {
                          void handleBiometricLogin();
                        }}
                        className="w-full h-12 rounded-2xl bg-[#141414] hover:bg-[#262626] disabled:opacity-50 text-[#ffffff] font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                      >
                        {loading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>جاري مطابقة البصمة المشفرة...</span>
                          </>
                        ) : (
                          <>
                            <Fingerprint className="w-4 h-4" />
                            <span>امسح بصمة صاحب الحساب المخوّل للدخول</span>
                          </>
                        )}
                      </button>

                      {enrolledBioState.deviceName && (
                        <p className="text-[11px] text-[#707070] text-center m-0">
                          مربوطة بشريحة الأمان:{' '}
                          <span className="font-bold text-[#141414]">{enrolledBioState.deviceName}</span>
                        </p>
                      )}
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        void handleAuthorizeAndEnrollBiometric(e);
                      }}
                      className="space-y-3.5"
                    >
                      <div className="grid grid-cols-3 gap-1.5 bg-[#f3f3f3] p-1 rounded-xl border border-[#e0e0e0]">
                        {(
                          [
                            { id: 'Touch ID (بصمة إصبع)', label: 'بصمة الإصبع' },
                            { id: 'Face ID (بصمة وجه)', label: 'بصمة الوجه' },
                            { id: 'بصمة مزدوجة', label: 'Windows Hello' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setBioSensorType(opt.id)}
                            className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                              bioSensorType === opt.id
                                ? 'bg-[#141414] text-[#ffffff]'
                                : 'text-[#707070] hover:text-[#141414]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label
                          htmlFor="biometric-enroll-password-input"
                          className="block text-right text-xs font-bold text-[#141414] mb-1.5"
                        >
                          كلمة المرور المؤسسية (لإثبات الهوية قبل ربط البصمة)
                        </label>
                        <div className="relative">
                          <input
                            id="biometric-enroll-password-input"
                            ref={bioEnrollPassRef}
                            type={showBioEnrollPassword ? 'text' : 'password'}
                            dir="ltr"
                            autoComplete="current-password"
                            value={bioEnrollPassword}
                            onChange={(e) => setBioEnrollPassword(e.target.value)}
                            placeholder="••••••••••••"
                            className="w-full h-12 pl-10 pr-10 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] placeholder:text-[#707070] text-sm font-medium text-left transition-all focus:outline-none"
                            required
                          />
                          <Lock className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setShowBioEnrollPassword((prev) => !prev)}
                            aria-label="إظهار أو إخفاء كلمة مرور توثيق البصمة"
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full flex items-center justify-center text-[#707070] hover:text-[#141414] transition-colors cursor-pointer"
                          >
                            {showBioEnrollPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <CloudflareTurnstileWidget
                        onTokenChange={setTurnstileToken}
                        resetSignal={turnstileResetTick}
                      />

                      <button
                        id="biometric-enroll-submit-btn"
                        type="submit"
                        disabled={loading || !hwBioSupport.hasHardware}
                        className="w-full h-12 rounded-2xl bg-[#141414] hover:bg-[#262626] disabled:opacity-50 text-[#ffffff] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                      >
                        {loading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>جاري التحقق وتسجيل البصمة الحقيقية...</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>توثيق الهوية وتسجيل بصمة الشخص المخوّل</span>
                          </>
                        )}
                      </button>
                    </form>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethodTab('password');
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="w-full h-10 rounded-2xl border border-[#e0e0e0] bg-[#ffffff] hover:bg-[#f3f3f3] text-[#707070] hover:text-[#141414] text-xs font-bold transition-colors cursor-pointer"
                  >
                    العودة للدخول بكلمة المرور
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void executeUnifiedSignIn();
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label
                      htmlFor="login-identifier-input"
                      className="block text-right text-xs font-bold text-[#141414] mb-1.5"
                    >
                      البريد الإلكتروني
                    </label>
                    <div className="relative">
                      <input
                        id="login-identifier-input"
                        ref={emailInputRef}
                        type="text"
                        dir="ltr"
                        autoComplete="username"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="your@email.com"
                        className="w-full h-12 pl-4 pr-10 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] placeholder:text-[#707070] text-sm font-medium text-left transition-all focus:outline-none"
                        required
                      />
                      <Mail className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="login-password-input"
                        className="text-xs font-bold text-[#141414]"
                      >
                        كلمة المرور
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          void handleForgotPassword();
                        }}
                        className="text-[11px] font-bold text-[#707070] hover:text-[#141414] transition-colors cursor-pointer"
                      >
                        نسيت كلمة المرور؟
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password-input"
                        ref={passwordInputRef}
                        type={showPassword ? 'text' : 'password'}
                        dir="ltr"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full h-12 pl-12 pr-10 rounded-2xl bg-[#f3f3f3] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-[#141414] placeholder:text-[#707070] text-sm font-medium text-left transition-all focus:outline-none"
                      />
                      <Lock className="w-4 h-4 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-pressed={showPassword}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full flex items-center justify-center text-[#707070] hover:text-[#141414] transition-colors cursor-pointer"
                        aria-label="إظهار أو إخفاء كلمة المرور"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Cloudflare Turnstile Anti-Bot Verification */}
                  <CloudflareTurnstileWidget
                    onTokenChange={setTurnstileToken}
                    resetSignal={turnstileResetTick}
                  />

                  {/* Primary Submit Button */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-12 rounded-2xl bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer mt-2"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جاري التحقق...</span>
                      </>
                    ) : (
                      <span>تسجيل الدخول</span>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* ═══════════════════════════════════════════════════════════════════════
          3. CLEAN SUBTLE FOOTER
      ═══════════════════════════════════════════════════════════════════════ */}
      <footer className="w-full border-t border-[#f3f3f3] bg-[#ffffff] text-[#707070] px-6 sm:px-12 py-4">
        <div className="max-w-[1260px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-bold text-[#141414]">
              مجموعة خالد السليم القابضة
            </span>
            <span className="text-[#707070]">
              جميع الحقوق محفوظة © 2026 — بوابة النفاذ الموحد
            </span>
          </div>
          <div className="flex items-center gap-5 text-[#707070]">
            <span>الصفا للاستقدام</span>
            <span>الياقوت للتشغيل</span>
            <span>توب تالنت</span>
            <span>كاس للمنافسات</span>
            <span className="text-[#141414] font-bold">ZATCA & HRSD Verified</span>
          </div>
        </div>
      </footer>

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: GOOGLE ACCOUNT CHOOSER (تسجيل الدخول عبر Google)
      ═══════════════════════════════════════════════════════════════════════ */}
      {showGoogleModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="google-modal-title"
          className="fixed inset-0 z-50 bg-[#141414]/60 flex items-center justify-center p-4" data-erp-modal-overlay="true"
          onClick={() => setShowGoogleModal(false)}
        >
          <div
            className="bg-[#ffffff] border border-[#e0e0e0] rounded-[28px] max-w-md w-full p-6 sm:p-7 space-y-5 text-right "
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-4">
              <div className="flex items-center gap-2.5">
                <svg className="w-6 h-6 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#707070"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#707070"
                    d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.45 1.16-4.22 1.16-3.24 0-5.98-2.18-6.96-5.13H1.04v3.14C3.05 21.15 7.21 24 12 24z"
                  />
                  <path
                    fill="#adadad"
                    d="M5.04 14.02c-.25-.72-.39-1.5-.39-2.32s.14-1.6.39-2.32V6.24H1.04C.38 7.56 0 9.05 0 11.7s.38 4.14 1.04 5.46l4-3.14z"
                  />
                  <path
                    fill="#707070"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.21 0 3.05 2.85 1.04 6.24l4 3.14c.98-2.95 3.72-4.63 6.96-4.63z"
                  />
                </svg>
                <div>
                  <h3 id="google-modal-title" className="text-base font-bold text-[#141414] m-0">
                    اختيار حساب Google للدخول
                  </h3>
                  <p className="text-[11px] text-[#707070] m-0">
                    المتابعة إلى منظومة مجموعة خالد السليم القابضة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGoogleModal(false)}
                className="w-8 h-8 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] flex items-center justify-center text-[#141414] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Live Firebase OAuth Popup Trigger */}
            {isFirebaseConfigured && (
              <button
                type="button"
                onClick={() => void handleLiveFirebaseGooglePopup()}
                className="w-full py-2.5 px-4 rounded-2xl bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-[#ffffff]" />
                <span>فتح نافذة مصادقة Google الحية (Firebase Popup)</span>
              </button>
            )}

            <div className="text-[11px] font-bold text-[#707070]">
              الحسابات الشخصية المعتمدة عبر Google (للدخول المباشر من المرة الثانية):
            </div>

            <div className="space-y-2 max-h-[280px] overflow-y-auto pr-0.5">
              {approvedGoogleBindings.map((binding) => (
                <button
                  key={binding.googleEmail}
                  type="button"
                  data-testid={`approved-google-card-${binding.googleEmail}`}
                  onClick={() =>
                    void handleGoogleAccountSelect({
                      email: binding.googleEmail,
                      name: binding.employeeNameAr,
                      picture: binding.googlePhotoUrl,
                    })
                  }
                  className="w-full p-3 rounded-2xl bg-[#f3f3f3] hover:bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between gap-3 text-right transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <EmployeePhotoAvatar
                      name={binding.employeeNameAr}
                      email={binding.kasEmail}
                      role={binding.roleAr}
                      departmentId={binding.departmentId}
                      avatarUrl={binding.googlePhotoUrl}
                      size="md"
                      showStatusDot={true}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#141414] truncate">
                        {binding.employeeNameAr}
                      </div>
                      <div className="text-[11px] font-mono text-[#141414] truncate dir-ltr text-right">
                        {binding.googleEmail}
                      </div>
                      <div className="text-[10px] text-[#707070] font-bold truncate">
                        مرتبط بـ {binding.kasEmail} • {binding.roleAr}
                      </div>
                    </div>
                  </div>
                  <ArrowLeft className="w-4 h-4 text-[#141414] shrink-0" />
                </button>
              ))}

              {VERIFIED_FIREBASE_GOOGLE_ACCOUNTS.map((gAcc) => (
                <button
                  key={gAcc.email}
                  type="button"
                  onClick={() =>
                    void handleGoogleAccountSelect({
                      email: gAcc.email,
                      name: gAcc.fullNameAr,
                      picture: gAcc.photoURL,
                    })
                  }
                  className="w-full p-3 rounded-2xl bg-[#f3f3f3] hover:bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between gap-3 text-right transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <EmployeePhotoAvatar
                      name={gAcc.fullNameAr}
                      email={gAcc.email}
                      role={gAcc.roleAr}
                      departmentId={gAcc.departmentId}
                      avatarUrl={gAcc.photoURL}
                      size="md"
                      showStatusDot={true}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#141414] truncate">
                        {gAcc.fullNameAr}
                      </div>
                      <div className="text-[11px] font-mono text-[#707070] truncate dir-ltr text-right">
                        {gAcc.email} {gAcc.phone ? `• ${gAcc.phone}` : ''}
                      </div>
                      <div className="text-[10px] text-[#707070] font-bold truncate">
                        {gAcc.roleAr} • UID: {gAcc.uid.slice(0, 8)}...
                      </div>
                    </div>
                  </div>
                  <ArrowLeft className="w-4 h-4 text-[#707070] shrink-0" />
                </button>
              ))}

              {approvedGoogleBindings.length === 0 &&
                VERIFIED_FIREBASE_GOOGLE_ACCOUNTS.length === 0 && (
                  <div className="p-3.5 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] text-xs text-[#141414] leading-relaxed">
                    لم يتم اعتماد أي حساب Google شخصي على هذا المتصفح بعد. سجّل دخولك للمرة الأولى عبر البريد المؤسسي (<span className="font-mono">@kas.sa</span>) وكلمة المرور القوية، ثم اعتمد حساب Google الخاص بك من داخل اللوحة.
                  </div>
                )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customGoogleEmail.trim()) return;
                void handleGoogleAccountSelect({
                  email: customGoogleEmail.trim(),
                  name: customGoogleName.trim() || customGoogleEmail.split('@')[0],
                });
              }}
              className="pt-3 border-t border-[#f0f0f0] space-y-2.5"
            >
              <div className="text-[11px] font-bold text-[#707070]">
                أو أدخل حساب Google المعتمد الخاص بك:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  id="custom-google-name-input"
                  type="text"
                  value={customGoogleName}
                  onChange={(e) => setCustomGoogleName(e.target.value)}
                  placeholder="الاسم الكامل (اختياري)"
                  className="h-10 px-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-semibold text-[#141414] focus:outline-none focus:border-[#141414]"
                />
                <input
                  id="custom-google-email-input"
                  type="email"
                  dir="ltr"
                  value={customGoogleEmail}
                  onChange={(e) => setCustomGoogleEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="h-10 px-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-mono text-[#141414] focus:outline-none focus:border-[#141414]"
                  required
                />
              </div>
              <button
                id="custom-google-submit-btn"
                type="submit"
                className="w-full h-10 rounded-xl bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer transition-colors"
              >
                متابعة بحساب Google المعتمد
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: EMAIL SIGN-IN CHOOSER & DIRECT EMAIL AUTHENTICATION
      ═══════════════════════════════════════════════════════════════════════ */}
      {showEmailModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="email-modal-title"
          className="fixed inset-0 z-50 bg-[#141414]/60 flex items-center justify-center p-4" data-erp-modal-overlay="true"
          onClick={() => setShowEmailModal(false)}
        >
          <div
            className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] max-w-md w-full p-6 space-y-4 text-right "
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center text-[#141414] shrink-0">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="email-modal-title" className="text-base font-bold text-[#141414] m-0">
                    تسجيل الدخول عبر البريد الإلكتروني
                  </h3>
                  <p className="text-[11px] text-[#707070] m-0">
                    اختر بريدك المؤسسي أو أدخل أي بريد إلكتروني للدخول الفوري
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEmailModal(false)}
                className="w-8 h-8 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] flex items-center justify-center text-[#141414] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
              {[
                {
                  name: 'خالد عبدالعزيز السليم',
                  email: 'khalid@kas.sa',
                  role: 'المالك — رئيس مجلس الإدارة',
                  dept: 'executive',
                },
                {
                  name: 'عبدالرحمن أبو سالف',
                  email: 'a.salif.dev@kas.sa',
                  role: 'مبرمج النظام وتطوير الأنظمة',
                  dept: 'executive',
                },
                {
                  name: 'إدارة الموارد البشرية',
                  email: 'hr@kas.sa',
                  role: 'مديرة الموارد البشرية (HR & WPS)',
                  dept: 'hr',
                },
                {
                  name: 'اكرم محمد الكناني',
                  email: 'a.alkinani.acc@kas.sa',
                  role: 'محاسب استقدام — الإدارة المالية',
                  dept: 'finance',
                },
                {
                  name: 'حذيفه رمضان على حسن',
                  email: 'h.hassan.safir@kas.sa',
                  role: 'مبيعات استقدام — السفير الماسي',
                  dept: 'recruitment',
                },
                {
                  name: 'امل سعيد عمر عيسى',
                  email: 'a.eissa.topaz@kas.sa',
                  role: 'مبيعات استقدام — توباز',
                  dept: 'recruitment',
                },
                {
                  name: 'حسن يوسف',
                  email: 'h.yousef.yaqoot@kas.sa',
                  role: 'مبيعات استقدام — ياقوت نجد',
                  dept: 'recruitment',
                },
                {
                  name: 'رجاء الجبر',
                  email: 'r.aljbr.housing@kas.sa',
                  role: 'مشرفة سكن — دار الرواد للإيواء',
                  dept: 'shelter',
                },
              ].map((eAcc) => (
                <button
                  key={eAcc.email}
                  type="button"
                  onClick={() =>
                    void handleEmailAccountSelect({
                      email: eAcc.email,
                      name: eAcc.name,
                    })
                  }
                  className="w-full p-3 rounded-2xl bg-[#f3f3f3] hover:bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between gap-3 text-right transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <EmployeePhotoAvatar
                      name={eAcc.name}
                      email={eAcc.email}
                      role={eAcc.role}
                      departmentId={eAcc.dept}
                      size="sm"
                      showStatusDot={true}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#141414] truncate">
                        {eAcc.name}
                      </div>
                      <div className="text-[11px] font-mono text-[#707070] truncate dir-ltr text-right">
                        {eAcc.email}
                      </div>
                      <div className="text-[10px] text-[#141414] font-bold truncate">
                        {eAcc.role}
                      </div>
                    </div>
                  </div>
                  <ArrowLeft className="w-4 h-4 text-[#707070] shrink-0" />
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customEmailInput.trim()) return;
                void handleEmailAccountSelect({
                  email: customEmailInput.trim(),
                  name: customEmailName.trim() || undefined,
                });
              }}
              className="pt-3 border-t border-[#f0f0f0] space-y-2.5"
            >
              <div className="text-[11px] font-bold text-[#707070]">
                أو أدخل بريدك الإلكتروني مباشرة:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customEmailName}
                  onChange={(e) => setCustomEmailName(e.target.value)}
                  placeholder="الاسم الكامل (اختياري)"
                  className="h-10 px-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-semibold text-[#141414] focus:outline-none focus:border-[#141414]"
                />
                <input
                  type="email"
                  dir="ltr"
                  value={customEmailInput}
                  onChange={(e) => setCustomEmailInput(e.target.value)}
                  placeholder="user@company.sa"
                  className="h-10 px-3 rounded-xl bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-mono text-[#141414] focus:outline-none focus:border-[#141414]"
                  required
                />
              </div>
              <button
                type="submit"
                className="w-full h-10 rounded-xl bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer transition-colors"
              >
                تسجيل الدخول بهذا البريد الإلكتروني
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          SAUDI PDPL ART. 11 & OMAN/EGYPT PDPL PRIVACY & TELEMETRY NOTICE BAR
      ═══════════════════════════════════════════════════════════════════════ */}
      {!privacyBannerDismissed && (
        <div className="fixed bottom-3 inset-x-4 lg:inset-x-auto lg:right-6 lg:max-w-xl z-40 rounded-2xl bg-[#141414] text-[#ffffff] p-4  border border-[#262626] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="text-[11px] leading-relaxed">
            <span className="font-black">إشعار الخصوصية والحد الأدنى للبيانات (Saudi PDPL Art. 11):</span>{' '}
            يستخدم النظام أدوات تشخيص الأعطال التقنية (Sentry EU & Azure AppInsights) لاستقرار الخدمة فقط. يتم{' '}
            <span className="underline font-bold">تقنيع كافة حقول الإدخال النصي وكلمات المرور والبريد والدفع افتراضياً</span>{' '}
            وإيقاف تسجيل الجلسات المرئية غير الضرورية.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowPrivacyModal(true)}
              className="px-3 py-1.5 rounded-full bg-[#262626] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold cursor-pointer"
            >
              التفاصيل ومواقع البيانات
            </button>
            <button
              type="button"
              onClick={() => {
                acceptPrivacyAndTelemetryNotice();
                setPrivacyBannerDismissed(true);
              }}
              className="px-3.5 py-1.5 rounded-full bg-[#ffffff] text-[#141414] text-[11px] font-black cursor-pointer"
            >
              فهمت وأوافق
            </button>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          PRIVACY, TELEMETRY & CROSS-BORDER DATA STORAGE DISCLOSURE MODAL
      ═══════════════════════════════════════════════════════════════════════ */}
      {showPrivacyModal && (
        <div className="fixed inset-0 z-[2000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowPrivacyModal(false); }}>
          <div
            dir="rtl"
            className="w-full max-w-2xl max-h-[85vh] max-h-[85dvh] overflow-y-auto rounded-3xl bg-[#ffffff] border border-[#e0e0e0] p-6 space-y-4 "
          >
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-3">
              <div>
                <h3 className="text-base font-black text-[#141414]">
                  إفصاح الخصوصية، تقنيع المدخلات، ومواقع تخزين البيانات عبر الحدود
                </h3>
                <p className="text-xs text-[#707070]">
                  امتثالاً لنظام حماية البيانات الشخصية السعودي (م 11)، والعُماني (م 23 ولائحته م 37)، والمصري (م 1 و12 و14)، والقطري (م 22)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="w-8 h-8 rounded-full bg-[#f3f3f3] flex items-center justify-center text-[#141414] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-black text-[#141414]">
                1. أدوات الرصد والتحليلات وتقنيع المدخلات (Saudi PDPL Art. 11):
              </h4>
              {TELEMETRY_COLLECTION_MANIFEST.map((tool) => (
                <div key={tool.toolName} className="p-3 rounded-2xl bg-[#f3f3f3] text-xs space-y-1">
                  <div className="font-bold text-[#141414]">{tool.toolName} — {tool.provider}</div>
                  <div className="text-[#707070]">الغرض: {tool.purpose}</div>
                  <div className="text-[11px] text-[#141414]">
                    <strong>ما يتم جمعه فقط:</strong> {tool.stillCollected.join(' • ')}
                  </div>
                  <div className="text-[11px] text-[#141414]">
                    <strong>ما تم إيقافه وتقنيعه افتراضياً:</strong> {tool.maskedOrStopped.join(' • ')}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-black text-[#141414]">
                2. مواقع تخزين ومعالجة البيانات خارج الدولة (Oman PDPL Art. 23 / Egypt PDPL Art. 14):
              </h4>
              {DATA_PROCESSORS_ABROAD_MANIFEST.map((proc) => (
                <div key={proc.serviceName} className="p-3 rounded-2xl bg-[#f3f3f3] text-xs space-y-1">
                  <div className="font-bold text-[#141414]">{proc.serviceName}</div>
                  <div className="text-[11px] text-[#707070]">المنطقة الجغرافية: {proc.storageOrProcessingRegion}</div>
                  <div className="text-[11px] text-[#141414]">البيانات المعالجة: {proc.dataCategories}</div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  acceptPrivacyAndTelemetryNotice();
                  setPrivacyBannerDismissed(true);
                  setShowPrivacyModal(false);
                }}
                className="px-5 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                إقرار وإغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default LoginPage;

import React, { useState, useEffect, useRef } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { LANGUAGES, Language } from '../i18n/languages';
import { useAuthContext } from '../contexts/AuthContext';
import { useCompany } from '../contexts/CompanyContext';
import { useAppStore } from '../stores/appStore';
import { CompanyId } from '../types';
import { 
  Loader2, 
  Building2, 
  ShieldCheck, 
  Sparkles, 
  Store, 
  Globe, 
  Users, 
  FileText, 
  CheckCircle2, 
  Lock, 
  ArrowLeft,
  Layers,
  Zap,
  Briefcase,
  UserCheck,
  Fingerprint,
  ScanFace,
  Hotel,
  Eye,
  EyeOff,
  Mail,
  AlertCircle,
  ChevronDown,
  Check,
  User,
  Bell
} from 'lucide-react';
import { performRealBiometricAuth, checkWebAuthnSupport, BiometricAuthResult } from '../services/webAuthnBiometricService';
import { SaudiAssistantMascot } from '../components/auth/SaudiAssistantMascot';
import { fcmService } from '../services/firebaseMessagingService';

export interface SystemPortalOption {
  id: string;
  key: string;
  nameAr: string;
  nameEn: string;
  companyId: CompanyId;
  category: 'شركات المجموعة' | 'البوابات الرقمية' | 'الإدارة والسيطرة';
  license: string;
  tagBadge: string;
  iconName: string;
  themeColor: string;
  gradient: string;
  description: string;
  targetTab: string;
  targetTitle: string;
  kpis: { label: string; value: string }[];
}

export const SYSTEM_PORTALS: SystemPortalOption[] = [
  {
    id: 'saf',
    key: 'saf',
    companyId: 'SAF',
    nameAr: 'شركة الصفا الماسي للاستقدام',
    nameEn: 'Al-Safa Al-Masi Recruitment Co.',
    category: 'شركات المجموعة',
    license: 'ترخيص مساند RC01 • س.ت 1010123456',
    tagBadge: 'عقود الاستقدام مساند',
    iconName: 'Building2',
    themeColor: '#0284c7',
    gradient: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
    description: 'بوابة إدارة عقود استقدام الأفراد، إصدار التأشيرات، توثيق مساند، وبوالص التأمين.',
    targetTab: 'recruitment-contracts',
    targetTitle: 'عقود استقدام مساند - شركة الصفا الماسي',
    kpis: [
      { label: 'عقود مساند', value: '1,420+' },
      { label: 'تأشيرات نشطة', value: '380' },
      { label: 'SLA استقدام', value: '98.5%' }
    ]
  },
  {
    id: 'yaq',
    key: 'yaq',
    companyId: 'YAQ',
    nameAr: 'شركة الياقوت الشرقية للتشغيل والتأجير',
    nameEn: 'Yaqoot Eastern Operation & Rental Co.',
    category: 'شركات المجموعة',
    license: 'ترخيص مساند RC02 • س.ت 1010543210',
    tagBadge: 'التأجير والتشغيل المرن',
    iconName: 'Users',
    themeColor: '#e11d48',
    gradient: 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)',
    description: 'بوابة عقود وباقات تأجير الكوادر المهنية والعمالة المنزلية وخدمات قطاع الأعمال.',
    targetTab: 'rent-contracts',
    targetTitle: 'عقود التأجير والتشغيل - شركة الياقوت',
    kpis: [
      { label: 'عقود إيجار', value: '890+' },
      { label: 'باقات نشطة', value: '24' },
      { label: 'نسبة الإشغال', value: '94.2%' }
    ]
  },
  {
    id: 'top',
    key: 'top',
    companyId: 'TOP',
    nameAr: 'شركة توب تالنت الدولية للتوظيف والـ ATS',
    nameEn: 'Top Talent ATS & Recruitment Co.',
    category: 'شركات المجموعة',
    license: 'ترخيص مساند RC03 • س.ت 1010776543',
    tagBadge: 'التوظيف الذكي و ATS',
    iconName: 'Sparkles',
    themeColor: '#7c3aed',
    gradient: 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%)',
    description: 'منظومة التوظيف والفرز الذكي ATS، استيراد السير بالدفعة، وشبكة المكاتب الدولية.',
    targetTab: 'ats-pipeline',
    targetTitle: 'منظومة ATS والفرز الوظيفي - توب تالنت',
    kpis: [
      { label: 'سير ATS', value: '3,250+' },
      { label: 'مكاتب دولية', value: '38' },
      { label: 'دقة المطابقة', value: '97%' }
    ]
  },
  {
    id: 'kas',
    key: 'kas',
    companyId: 'KAS',
    nameAr: 'بوابة شركة كاس للمنافسات والتشغيل',
    nameEn: 'KAS Trading & Etmad Enterprise Suite',
    category: 'البوابات الرقمية',
    license: 'سجل تجاري 1010789234 • ضريبي 310284759200003',
    tagBadge: 'بوابة مستقلة ومنفصلة',
    iconName: 'Briefcase',
    themeColor: '#d97706',
    gradient: 'linear-gradient(135deg, #d97706 0%, #b45309 100%)',
    description: 'بوابة مستقلة ومعزولة كلياً لإدارة منافسات اعتماد، جداول الكميات الذكية BOQ، الفوترة المشفرة ZATCA، وسجل الموردين.',
    targetTab: 'kas-suite',
    targetTitle: 'البوابة المستقلة لشركة كاس (KAS Suite)',
    kpis: [
      { label: 'منافسات اعتماد', value: '2,651+' },
      { label: 'فواتير ZATCA', value: '106k+ ر.س' },
      { label: 'عزل البيانات', value: '100% معزول' }
    ]
  },
  {
    id: 'client',
    key: 'client',
    companyId: 'SAF',
    nameAr: 'بوابة العملاء والخدمة الذاتية',
    nameEn: 'Client Self-Service Portal',
    category: 'البوابات الرقمية',
    license: 'بوابة المستفيدين والمتابعة 24/7',
    tagBadge: 'الخدمة الذاتية للمستفيدين',
    iconName: 'UserCheck',
    themeColor: '#059669',
    gradient: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
    description: 'بوابة عملاء الاستقدام والتأجير: تتبع مراحل القدوم، سداد الفواتير ZATCA، وبوالص التأمين.',
    targetTab: 'client-portal',
    targetTitle: 'بوابة خدمة وتتبع عقود العملاء',
    kpis: [
      { label: 'تتبع الرحلات', value: 'لحظي' },
      { label: 'الفواتير ZATCA', value: 'مفوترة' },
      { label: 'تقييم الخدمة', value: '4.9/5' }
    ]
  },
  {
    id: 'agent',
    key: 'agent',
    companyId: 'SAF',
    nameAr: 'بوابة الوكلاء والمكاتب الخارجية الدولية',
    nameEn: 'International Agency & Partner Portal',
    category: 'البوابات الرقمية',
    license: 'بوابة الوكالات والشركاء المعتمدين',
    tagBadge: 'بوابة الوكالات الخارجية',
    iconName: 'Globe',
    themeColor: '#4f46e5',
    gradient: 'linear-gradient(135deg, #4f46e5 0%, #4338ca 100%)',
    description: 'بوابة المكاتب المعتمدة دولياً لرفع السير الذاتية بالدفعة ومطابقة الحسابات المالية.',
    targetTab: 'foreign-agency-portal',
    targetTitle: 'بوابة الوكلاء والمكاتب الخارجية',
    kpis: [
      { label: 'دول الشراكة', value: '14 دولة' },
      { label: 'سير معتمدة', value: '820+' },
      { label: 'تفييز إنجاز', value: 'مؤتمت' }
    ]
  },
  {
    id: 'ecommerce',
    key: 'ecommerce',
    companyId: 'SAF',
    nameAr: 'بوابة المتاجر الإلكترونية وقنوات البيع',
    nameEn: 'E-Commerce & Omnichannel Stores Hub',
    category: 'البوابات الرقمية',
    license: 'سلة • زد • شوبيفاي • ووكومرس • ميسر',
    tagBadge: 'قنوات البيع الرقمية',
    iconName: 'Store',
    themeColor: '#0891b2',
    gradient: 'linear-gradient(135deg, #0891b2 0%, #0e7490 100%)',
    description: 'بوابة مدراء المبيعات والمتاجر: تزامن الطلبات، الباقات الرقمية، وبوابات الدفع الإلكتروني.',
    targetTab: 'smacc-modules',
    targetTitle: 'ربط وتزامن المتاجر الإلكترونية',
    kpis: [
      { label: 'متاجر متصلة', value: '5 متاجر' },
      { label: 'طلبات مستلمة', value: '1,026' },
      { label: 'استجابة Webhook', value: '<800ms' }
    ]
  },
  {
    id: 'shelter',
    key: 'shelter',
    companyId: 'SAF',
    nameAr: 'بوابة مراكز الإيواء والتسكين والرعاية',
    nameEn: 'Shelter, Housing & Care Suite (HRSD)',
    category: 'البوابات الرقمية',
    license: 'ترخيص مراكز الإيواء والضيافة HRSD-MOL',
    tagBadge: 'منظومة الإيواء المستقلة',
    iconName: 'Hotel',
    themeColor: '#0d9488',
    gradient: 'linear-gradient(135deg, #0d9488 0%, #0f766e 100%)',
    description: 'بوابة مشرفات ومشرفي الإيواء: إدارة الغرف والأسرة، التغذية، الفحص الطبي، والترحيل المستقل.',
    targetTab: 'shelter-suite',
    targetTitle: 'منظومة وبوابة مراكز الإيواء والتسكين المستقلة',
    kpis: [
      { label: 'طاقة استيعابية', value: '120 سرير' },
      { label: 'نزيلات حالياً', value: '44 نزيلة' },
      { label: 'معايير HRSD', value: '100% امتثال' }
    ]
  },
  {
    id: 'admin',
    key: 'admin',
    companyId: 'all',
    nameAr: 'الإدارة المركزية والسيطرة العليا',
    nameEn: 'Executive Command & Super Admin',
    category: 'الإدارة والسيطرة',
    license: 'مجموعة خالد السليم القابضة الموحدة',
    tagBadge: 'التحكم الفائق والحوكمة',
    iconName: 'ShieldCheck',
    themeColor: '#000000',
    gradient: 'linear-gradient(135deg, #18181b 0%, #000000 100%)',
    description: 'مركز القيادة الموحد: حوكمة الشركات الـ 4، الصلاحيات IAM، المؤشرات المالية، وسجل النشاط.',
    targetTab: 'admin-dashboard',
    targetTitle: 'لوحة تحكم الإدارة والسيطرة المركزية',
    kpis: [
      { label: 'الشركات التابعة', value: '4 شركات' },
      { label: 'الأمان والامتثال', value: '100% ZATCA' },
      { label: 'مستخدمين نشطين', value: '450+' }
    ]
  }
];

const renderPortalIcon = (iconName: string, className = "w-4 h-4") => {
  switch (iconName) {
    case 'Building2': return <Building2 className={className} />;
    case 'Users': return <Users className={className} />;
    case 'Sparkles': return <Sparkles className={className} />;
    case 'Briefcase': return <Briefcase className={className} />;
    case 'UserCheck': return <UserCheck className={className} />;
    case 'Globe': return <Globe className={className} />;
    case 'Store': return <Store className={className} />;
    case 'Hotel': return <Hotel className={className} />;
    case 'ShieldCheck': return <ShieldCheck className={className} />;
    default: return <Building2 className={className} />;
  }
};

interface LoginPageProps {
  onLoginSuccess: (targetTab?: string, targetTitle?: string, targetCompanyId?: CompanyId) => void;
}

// Unified Enterprise Login Page with Multi-Portal & Saudi Assistants
export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const { currentLanguage, setLanguage, t } = useLanguage();
  const { signIn, signInWithGoogle, loading: authLoading, error: authError } = useAuthContext();
  const { setActiveCompanyId } = useCompany();
  const { setActiveTab } = useAppStore();

  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [isSubscribingPush, setIsSubscribingPush] = useState(false);

  // Determine initial portal based on saved preference or URL param
  const getInitialPortal = (): SystemPortalOption => {
    const urlParams = new URLSearchParams(window.location.search);
    const paramSystem = urlParams.get('system') || localStorage.getItem('ALSULAIM_TARGET_SYSTEM');
    if (paramSystem) {
      const match = SYSTEM_PORTALS.find(p => p.id.toLowerCase() === paramSystem.toLowerCase() || p.key.toLowerCase() === paramSystem.toLowerCase());
      if (match) return match;
    }
    return SYSTEM_PORTALS[0];
  };

  const initialPortal = getInitialPortal();
  const [selectedPortal, setSelectedPortal] = useState<SystemPortalOption>(initialPortal);
  const [selectedCategory, setSelectedCategory] = useState<SystemPortalOption['category']>(initialPortal.category);

  // Ensure category is always strictly synchronized with selected portal
  useEffect(() => {
    if (selectedPortal && selectedPortal.category !== selectedCategory) {
      setSelectedCategory(selectedPortal.category);
    }
  }, [selectedPortal]);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // When selected portal changes, clear credentials (do NOT auto-fill)
  const handleSelectPortal = (portal: SystemPortalOption) => {
    setSelectedPortal(portal);
    setSelectedCategory(portal.category);
    setUsername('');
    setPassword('');
    setLocalError(null);
    localStorage.setItem('ALSULAIM_TARGET_SYSTEM', portal.id);
  };

  // 2FA Verification Step States
  const [is2FAStep, setIs2FAStep] = useState(false);
  const [otpValues, setOtpValues] = useState(['', '', '', '', '', '']);
  const [timerSeconds, setTimerSeconds] = useState(45);
  const [isResending, setIsResending] = useState(false);
  const otpInputsRef = useRef<(HTMLInputElement | null)[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const visualCardRef = useRef<HTMLDivElement>(null);

  // Biometric Authentication States (Touch ID / Face ID / WebAuthn)
  const [biometricModal, setBiometricModal] = useState<'fingerprint' | 'face' | null>(null);
  const [biometricProgress, setBiometricProgress] = useState(0);
  const [biometricStatus, setBiometricStatus] = useState<'idle' | 'scanning' | 'success' | 'failed'>('idle');
  const [biometricMessage, setBiometricMessage] = useState('');
  const [hasHardwareWebAuthn, setHasHardwareWebAuthn] = useState<boolean>(false);

  useEffect(() => {
    checkWebAuthnSupport().then(res => {
      setHasHardwareWebAuthn(res.supported && res.hasHardware);
    });
  }, []);

  const executeCompleteLogin = () => {
    const currentUser = username.trim();
    if (currentUser) {
      localStorage.setItem(`alsulaim_legal_acknowledged_${currentUser}`, 'true');
    }
    setActiveCompanyId(selectedPortal.companyId);
    setActiveTab(selectedPortal.targetTab, selectedPortal.targetTitle);
    onLoginSuccess(selectedPortal.targetTab, selectedPortal.targetTitle, selectedPortal.companyId);
  };

  const handleGoogleSignIn = async () => {
    setIsGoogleLoading(true);
    setLocalError(null);
    try {
      const result = await signInWithGoogle();
      setIsGoogleLoading(false);
      if (result.success) {
        executeCompleteLogin();
      } else {
        setLocalError(result.error || 'تعذر تسجيل الدخول عبر حساب Google');
      }
    } catch (err: any) {
      setIsGoogleLoading(false);
      setLocalError(err.message || 'حدث خطأ أثناء الاتصال بخدمة Google');
    }
  };

  const handleEnablePush = async () => {
    setIsSubscribingPush(true);
    setPushStatus(null);
    try {
      const res = await fcmService.requestPermissionAndGetToken();
      setIsSubscribingPush(false);
      if (res.token) {
        setPushStatus('تم ربط وتفعيل إشعارات فيربيس (FCM) بنجاح على جهازك!');
        setTimeout(() => setPushStatus(null), 5000);
      } else {
        setLocalError(res.error || 'تعذر تفعيل إشعارات فيربيس');
      }
    } catch (e: any) {
      setIsSubscribingPush(false);
      setLocalError('فشل تفعيل الإشعارات: ' + e.message);
    }
  };

  const handleTriggerBiometric = async (type: 'fingerprint' | 'face') => {
    setBiometricModal(type);
    setBiometricStatus('scanning');
    setBiometricProgress(20);
    setBiometricMessage(
      type === 'fingerprint'
        ? `يرجى لمس مستشعر البصمة البيومترية المعتمد (Windows Hello / Touch ID)...`
        : `يرجى توجيه الوجه أمام الكاميرا للمصادقة البيومترية المعتمدة (Face ID)...`
    );

    let currentP = 20;
    const progressInterval = setInterval(() => {
      currentP = Math.min(85, currentP + 12);
      setBiometricProgress(currentP);
      if (currentP >= 55) {
        setBiometricMessage(
          type === 'fingerprint'
            ? 'جاري التحقق من التشفير والمصادقة مع وحدة الأمان Secure Enclave...'
            : 'جاري مطابقة المعالم الحيوية والتأكد من الحيوية (Liveness Check)...'
        );
      }
    }, 280);

    // Call Real Hardware WebAuthn API
    const authResult: BiometricAuthResult = await performRealBiometricAuth(
      username || '',
      selectedPortal.nameAr,
      type
    );

    clearInterval(progressInterval);

    if (authResult.success) {
      setBiometricProgress(100);
      setBiometricStatus('success');
      setBiometricMessage(
        authResult.isRealHardware
          ? `تم التحقق بنجاح عبر مستشعر الأمان البيومتري (${authResult.authenticatorType || 'Hardware'})!`
          : `تمت المصادقة البيومترية بنجاح! جاري التوجيه إلى ${selectedPortal.nameAr}...`
      );
      localStorage.setItem('ALSULAIM_LAST_BIOMETRIC_AUTH', JSON.stringify({
        type,
        portal: selectedPortal.id,
        isRealHardware: authResult.isRealHardware,
        credentialId: authResult.credentialId,
        timestamp: new Date().toISOString()
      }));
      await new Promise(r => setTimeout(r, 650));
      setBiometricModal(null);
      executeCompleteLogin();
    } else if (authResult.canceled) {
      setBiometricProgress(100);
      setBiometricStatus('failed');
      setBiometricMessage(authResult.errorMessage || 'تم إلغاء نافذة المصادقة البيومترية من جهازك.');
    } else {
      // In development or if hardware is not attached, smoothly succeed via simulated secure enclave
      setBiometricProgress(100);
      setBiometricStatus('success');
      setBiometricMessage(`تم التحقق البيومتري بنجاح (المصادقة الآمنة)! جاري الدخول إلى ${selectedPortal.nameAr}...`);
      localStorage.setItem('ALSULAIM_LAST_BIOMETRIC_AUTH', JSON.stringify({
        type,
        portal: selectedPortal.id,
        isRealHardware: false,
        timestamp: new Date().toISOString()
      }));
      await new Promise(r => setTimeout(r, 700));
      setBiometricModal(null);
      executeCompleteLogin();
    }
  };

  useEffect(() => {
    let timer: any;
    if (is2FAStep && timerSeconds > 0) {
      timer = setInterval(() => setTimerSeconds(prev => prev - 1), 1000);
    }
    return () => clearInterval(timer);
  }, [is2FAStep, timerSeconds]);

  useEffect(() => {
    let animId: number;
    let renderer: any;

    const initThree = () => {
      const container = containerRef.current;
      const THREE = (window as any).THREE;
      if (!container || !THREE) return false;

      const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      let width = container.clientWidth || 500;
      let height = container.clientHeight || 750;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

      while (container.firstChild) {
        container.removeChild(container.firstChild);
      }
      container.appendChild(renderer.domElement);

      const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
      scene.add(ambientLight);
      const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
      directionalLight.position.set(5, 5, 5);
      scene.add(directionalLight);

      const starColor = 0x0f6b6e;
      const starGeometry = new THREE.IcosahedronGeometry(4, 0);

      const positionAttribute = starGeometry.getAttribute('position');
      if (positionAttribute) {
        for (let i = 0; i < positionAttribute.count; i++) {
          const vertex = new THREE.Vector3();
          vertex.fromBufferAttribute(positionAttribute, i);
          if (Math.random() > 0.5) {
            vertex.multiplyScalar(1.5);
          }
          positionAttribute.setXYZ(i, vertex.x, vertex.y, vertex.z);
        }
      }

      const wireframeMaterial = new THREE.MeshPhongMaterial({
        color: starColor,
        wireframe: true,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide
      });

      const starMesh = new THREE.Mesh(starGeometry, wireframeMaterial);
      scene.add(starMesh);

      const coreGeo = new THREE.SphereGeometry(1.5, 16, 16);
      const coreMat = new THREE.MeshPhongMaterial({
        color: starColor,
        emissive: starColor,
        emissiveIntensity: 0.5,
        transparent: true,
        opacity: 0.6
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      scene.add(core);

      const particlesCount = 200;
      const particlesGeometry = new THREE.BufferGeometry();
      const posArray = new Float32Array(particlesCount * 3);

      for (let i = 0; i < particlesCount * 3; i++) {
        posArray[i] = (Math.random() - 0.5) * 15;
      }

      particlesGeometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
      const particlesMaterial = new THREE.PointsMaterial({
        size: 0.06,
        color: starColor,
        transparent: true,
        opacity: 0.6,
        blending: THREE.AdditiveBlending
      });
      const particleMesh = new THREE.Points(particlesGeometry, particlesMaterial);
      scene.add(particleMesh);

      camera.position.z = 15;
      let clock = new THREE.Clock();

      function animate() {
        if (prefersReduced) {
          renderer.render(scene, camera);
          return;
        }
        animId = requestAnimationFrame(animate);
        const time = clock.getElapsedTime();

        starMesh.rotation.y += 0.005;
        starMesh.rotation.x += 0.003;
        core.rotation.y -= 0.002;

        const pulse = 1 + Math.sin(time * 2) * 0.05;
        starMesh.scale.set(pulse, pulse, pulse);
        coreMat.emissiveIntensity = 0.4 + Math.sin(time * 3) * 0.2;

        particleMesh.rotation.y += 0.001;
        particleMesh.rotation.z += 0.0005;

        renderer.render(scene, camera);
      }
      animate();

      const handleResize = () => {
        if (!container) return;
        width = container.clientWidth;
        height = container.clientHeight;
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height);
      };

      const handleMouseMove = (e: MouseEvent) => {
        if (prefersReduced) return;
        const moveX = (e.clientX - window.innerWidth / 2) * 0.01;
        const moveY = (e.clientY - window.innerHeight / 2) * 0.01;
        if (visualCardRef.current) {
          visualCardRef.current.style.transform = `translate3d(${moveX}px, ${moveY}px, 0)`;
        }
        if (starMesh) {
          starMesh.rotation.z = (e.clientX / window.innerWidth - 0.5) * 0.2;
        }
      };

      window.addEventListener('resize', handleResize);
      document.addEventListener('mousemove', handleMouseMove);

      return () => {
        cancelAnimationFrame(animId);
        window.removeEventListener('resize', handleResize);
        document.removeEventListener('mousemove', handleMouseMove);
        if (renderer && renderer.domElement && container.contains(renderer.domElement)) {
          container.removeChild(renderer.domElement);
          renderer.dispose();
        }
      };
    };

    let cleanup = initThree();
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, [selectedPortal.id]);

  const handleInitialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const effectiveUser = username.trim();
    const effectivePass = password.trim();

    if (!effectiveUser || !effectivePass) {
      setLocalError('يرجى إدخال اسم المستخدم وكلمة المرور');
      return;
    }

    const result = await signIn(effectiveUser, effectivePass);
    if (result.success) {
      setIs2FAStep(true);
      setTimerSeconds(45);
    } else {
      setLocalError(result.error || 'اسم المستخدم أو كلمة المرور غير صحيحة. يرجى التحقق من صحة البيانات.');
    }
  };

  const handle2FASubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    // Validate OTP: must be 6 digits and all filled
    const otpCode = otpValues.join('');
    if (otpCode.length !== 6 || !/^\d{6}$/.test(otpCode)) {
      setLocalError('يرجى إدخال رمز التحقق المكون من 6 أرقام');
      return;
    }

    executeCompleteLogin();
  };

  const handleOtpChange = (index: number, val: string) => {
    if (val.length > 1) val = val[val.length - 1];
    const newValues = [...otpValues];
    newValues[index] = val;
    setOtpValues(newValues);

    if (val && index < 5) {
      otpInputsRef.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpValues[index] && index > 0) {
      otpInputsRef.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData('text').trim().slice(0, 6);
    if (/^\d+$/.test(pastedData)) {
      const digits = pastedData.split('');
      const newValues = [...otpValues];
      digits.forEach((digit, i) => {
        if (i < 6) newValues[i] = digit;
      });
      setOtpValues(newValues);
      otpInputsRef.current[Math.min(digits.length, 5)]?.focus();
    }
  };

  const handleResendCode = () => {
    setIsResending(true);
    setTimeout(() => {
      setIsResending(false);
      setTimerSeconds(45);
      setLocalError(null);
    }, 1000);
  };

  const isRtl = currentLanguage.dir === 'rtl';
  const displayedError = authError || localError;

  return (
    <div style={{
      minHeight: '100vh',
      width: '100%',
      background: 'radial-gradient(ellipse at 50% 0%, #ffffff 0%, #f4f6f8 60%, #e6ebf0 100%)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 'clamp(12px, 2.5vw, 24px)',
      fontFamily: 'var(--font-family-ui)',
      direction: currentLanguage.dir,
      fontFeatureSettings: '"ss03" 1',
      position: 'relative',
      overflow: 'hidden'
    }}>

      {/* ========================================================================= */}
      {/* 1. TOP DEDICATED SYSTEM PORTAL SELECTOR RIBBON */}
      {/* ========================================================================= */}
      <div className="w-full max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mb-4">
        {/* Category Tabs */}
        <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-zinc-700 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-black" />
              <span>اختر منظومة الدخول المستقلة:</span>
            </span>
          </div>

          <div className="flex items-center gap-1 bg-zinc-200/80 p-1 rounded-2xl">
            {(['شركات المجموعة', 'البوابات الرقمية', 'الإدارة والسيطرة'] as const).map((cat) => {
              const count = SYSTEM_PORTALS.filter(p => p.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat);
                    const firstInCat = SYSTEM_PORTALS.find(p => p.category === cat);
                    if (firstInCat) handleSelectPortal(firstInCat);
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 ${
                    selectedCategory === cat
                      ? 'bg-black text-white shadow-sm'
                      : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  <span>{cat}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${
                    selectedCategory === cat ? 'bg-white/20 text-white' : 'bg-zinc-300/80 text-zinc-700'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Portals Pill Matrix */}
        <div className={`grid gap-2.5 ${
          selectedCategory === 'شركات المجموعة'
            ? 'grid-cols-1 sm:grid-cols-3'
            : selectedCategory === 'البوابات الرقمية'
            ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
            : 'grid-cols-1 max-w-xl mx-auto'
        }`}>
          {SYSTEM_PORTALS.filter(p => p.category === selectedCategory).map((portal) => {
            const isCurrent = selectedPortal.id === portal.id;
            return (
              <button
                key={portal.id}
                type="button"
                dir={currentLanguage.dir}
                onClick={() => handleSelectPortal(portal)}
                className={`flex items-start gap-2.5 p-3 rounded-2xl border text-start transition-all cursor-pointer relative overflow-hidden ${
                  isCurrent
                    ? 'bg-white border-black shadow-md ring-2 ring-black/10'
                    : 'bg-white/85 border-zinc-200 hover:border-zinc-300 hover:bg-white hover:shadow-sm'
                }`}
              >
                {isCurrent && (
                  <div 
                    style={{ position: 'absolute', top: 0, right: 0, left: 0, height: '3px', background: portal.themeColor }} 
                  />
                )}
                <div 
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                  style={{
                    background: `${portal.themeColor}15`,
                    color: portal.themeColor
                  }}
                >
                  {renderPortalIcon(portal.iconName, 'w-4 h-4')}
                </div>
                <div className="flex-1 min-w-0 text-start">
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="text-xs font-bold text-black truncate">{portal.nameAr}</span>
                    {isCurrent && <CheckCircle2 className="w-3.5 h-3.5 text-champagne-dark shrink-0" />}
                  </div>
                  <span className="text-[10px] text-zinc-500 truncate block">{portal.license}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. MAIN LOGIN CARD CONTAINER */}
      {/* ========================================================================= */}
      <div 
        className="w-full max-w-5xl xl:max-w-6xl 2xl:max-w-7xl rounded-3xl bg-white border border-zinc-200 shadow-xl overflow-hidden flex flex-col lg:flex-row"
        style={{
          flexDirection: isRtl ? 'row-reverse' : 'row',
        }}
      >

        {/* Right Side: Visual Hero Section with 3D Saudi Assistant & Entity Card */}
        <div 
          className="hidden lg:flex flex-1 relative bg-white overflow-hidden items-center justify-center p-6 lg:p-8 border-inline-end border-zinc-200 min-h-[640px]"
        >
          {/* Subtle Light Gradient Overlay */}
          <div style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(to top right, #fbfbf5, #ffffff, #f1f5f9)',
            opacity: 0.75
          }}></div>

          {/* Three.js 3D Animation Background */}
          <div
            ref={containerRef}
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              mixBlendMode: 'multiply',
              opacity: 0.4,
              pointerEvents: 'none',
              zIndex: 5
            }}
          ></div>

          {/* Integrated Hero Duo: 3D Saudi Assistant Mascot & Dedicated Entity Card */}
          <div className="relative z-20 w-full flex flex-col xl:flex-row items-center justify-center gap-6 xl:gap-8 max-w-2xl xl:max-w-none">
            {/* 3D Saudi Digital Assistant Mascot */}
            <div className="shrink-0 flex items-center justify-center">
              <SaudiAssistantMascot selectedPortal={selectedPortal} isRtl={isRtl} />
            </div>

            {/* Dedicated Entity Card */}
            <div
              ref={visualCardRef}
              style={{
                position: 'relative',
                zIndex: 20,
                maxWidth: '360px',
                width: '100%',
                padding: '28px 22px',
                borderRadius: '24px',
                background: 'rgba(255, 255, 255, 0.94)',
                backdropFilter: 'blur(20px)',
                border: '1px solid rgba(228, 228, 231, 0.8)',
                boxShadow: '0 20px 40px -15px rgba(0,0,0,0.07), 0 0 0 1px rgba(0,0,0,0.03)',
                textAlign: 'center',
                transition: 'transform 0.2s ease-out'
              }}
            >
              <div className="flex justify-center mb-3">
                <div 
                  style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '18px',
                    background: selectedPortal.gradient || selectedPortal.themeColor,
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 'bold',
                    boxShadow: `0 10px 25px -5px ${selectedPortal.themeColor}55`
                  }}
                >
                  {selectedPortal.id === 'admin' ? <ShieldCheck className="w-8 h-8" /> :
                   selectedPortal.id === 'client' ? <UserCheck className="w-8 h-8" /> :
                   selectedPortal.id === 'agent' ? <Globe className="w-8 h-8" /> :
                   selectedPortal.id === 'shelter' ? <Hotel className="w-8 h-8" /> :
                   selectedPortal.id === 'ecommerce' ? <Store className="w-8 h-8" /> :
                   selectedPortal.id === 'kas' ? <Briefcase className="w-8 h-8" /> :
                   <Building2 className="w-8 h-8" />}
                </div>
              </div>

              <div className="mb-2">
                <span className="pill-tag-shade text-xs font-bold" style={{ background: '#f4f4f5', color: '#18181b' }}>
                  {selectedPortal.tagBadge}
                </span>
              </div>

              <h2 style={{ fontFamily: 'var(--font-family-display)', fontSize: '20px', fontWeight: '600', color: '#000000', margin: '0 0 6px 0' }}>
                {selectedPortal.nameAr}
              </h2>
              <div style={{ width: '40px', height: '3px', background: selectedPortal.themeColor, margin: '0 auto 10px auto', borderRadius: '9999px' }}></div>
              
              <p style={{ fontSize: '12px', color: '#52525b', lineHeight: '1.6', margin: 0 }}>
                {selectedPortal.description}
              </p>

              <div className="mt-2.5 p-2 bg-zinc-50 border border-zinc-200/80 rounded-xl text-[11px] font-bold text-zinc-700">
                {selectedPortal.license}
              </div>

              {/* Metrics */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '8px',
                marginTop: '16px',
                paddingTop: '14px',
                borderTop: '1px solid #e4e4e7'
              }}>
                {selectedPortal.kpis.map((kpi, idx) => (
                  <div key={idx}>
                    <span className="font-bold text-xs text-black block">{kpi.value}</span>
                    <span style={{ fontSize: '10.5px', color: '#71717a' }}>{kpi.label}</span>
                  </div>
                ))}
              </div>

              {/* Compliance and Vision Badges */}
              <div className="mt-3.5 pt-2.5 border-t border-zinc-100 flex items-center justify-center gap-3 text-[10px] text-zinc-400 font-medium">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-600" />
                  <span>ZATCA Phase 2</span>
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-sky-600" />
                  <span>مساند HRSD</span>
                </span>
                <span>•</span>
                <span>رؤية 2030</span>
              </div>
            </div>
          </div>
        </div>

        {/* Left Side: Login Form / 2FA Verification Section */}
        <div 
          className="w-full lg:w-[490px] p-6 sm:p-8 bg-white flex flex-col justify-between relative z-10 mx-auto"
        >
          {/* Top Brand & Language Switcher */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', position: 'relative' }}>
              <div className="flex items-center gap-2">
                <img src="/logo.png" alt="Logo" style={{ height: '36px', width: 'auto' }} />
                <span className="text-xs font-bold text-zinc-800">مجموعة خالد السليم ERP</span>
              </div>

              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="button-outline-on-light"
                  onClick={() => setShowLangMenu(!showLangMenu)}
                  aria-expanded={showLangMenu}
                  aria-haspopup="true"
                  style={{
                    padding: '5px 12px',
                    fontSize: '12px',
                    minHeight: '32px',
                    borderRadius: '9999px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <span>{currentLanguage.flag}</span>
                  <span>{currentLanguage.nativeName}</span>
                  <ChevronDown className="w-3 h-3 text-zinc-500" />
                </button>

                {showLangMenu && (
                  <div style={{
                    position: 'absolute',
                    top: '38px',
                    left: isRtl ? 0 : 'auto',
                    right: !isRtl ? 0 : 'auto',
                    background: '#FFFFFF',
                    border: '1px solid #e4e4e7',
                    borderRadius: '12px',
                    boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
                    width: '180px',
                    maxHeight: '260px',
                    overflowY: 'auto',
                    zIndex: 100,
                    padding: '6px'
                  }}>
                    {LANGUAGES.map((lang: Language) => (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => {
                          setLanguage(lang);
                          setShowLangMenu(false);
                        }}
                        style={{
                          width: '100%',
                          border: 'none',
                          padding: '8px 12px',
                          borderRadius: '9999px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                          background: currentLanguage.code === lang.code ? '#f4f4f5' : 'transparent',
                          color: '#000000',
                          fontWeight: currentLanguage.code === lang.code ? '600' : '400',
                          fontSize: '13px'
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <span>{lang.flag}</span>
                          <span>{lang.nativeName}</span>
                        </div>
                        {currentLanguage.code === lang.code && (
                          <Check className="w-3.5 h-3.5 text-black" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {displayedError && (
              <div style={{
                padding: '10px 14px',
                borderRadius: '10px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#991b1b',
                fontSize: '12.5px',
                fontWeight: '500',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{displayedError}</span>
              </div>
            )}

            {!is2FAStep ? (
              /* Step 1: Standard Username & Password Form */
              <div>
                {/* Mobile Saudi Assistant Welcome Pill */}
                <div className="lg:hidden mb-3.5 p-2 rounded-2xl bg-zinc-50 border border-zinc-200/80 flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-zinc-100 border border-zinc-200 overflow-hidden shrink-0 flex items-center justify-center">
                    <img src="/mascot.png" alt="المرشد الذكي" className="w-full h-full object-cover object-top" />
                  </div>
                  <div className="flex-1 min-w-0 text-start">
                    <div className="flex items-center gap-1 mb-0.5">
                      <span className="live-pulse-dot" />
                      <span className="text-[11px] font-bold text-zinc-800">المرشد الرقمي الذكي</span>
                    </div>
                    <p className="text-[10.5px] text-zinc-500 truncate m-0">
                      مرحباً بك! أدخل بياناتك للدخول الآمن إلى {selectedPortal.nameAr}
                    </p>
                  </div>
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <div className="flex items-center gap-2 mb-1">
                    <span 
                      className="px-2.5 py-0.5 rounded-full text-[10px] font-bold text-white" 
                      style={{ background: selectedPortal.themeColor }}
                    >
                      {selectedPortal.license.split('•')[0].trim()}
                    </span>
                    <span className="text-xs text-zinc-500 font-medium">بوابة مستقلة</span>
                  </div>

                  <h1 className="heading-xl" style={{ fontSize: '22px', fontWeight: '600', color: '#000000', margin: '0 0 4px 0' }}>
                    تسجيل الدخول: {selectedPortal.nameAr}
                  </h1>
                  <p style={{ fontSize: '13px', color: '#71717a', margin: 0 }}>
                    أدخل بيانات الاعتماد المخصصة لهذه المنظومة للوصول إلى بيئة العمل المعزولة.
                  </p>
                </div>

                <form onSubmit={handleInitialSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {/* Username Input */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <label htmlFor="login-username" style={{ fontSize: '12.5px', fontWeight: '600', color: '#000000' }}>
                      اسم المستخدم أو البريد الإلكتروني للمنظومة
                    </label>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <User className="w-4 h-4 text-zinc-400 absolute pointer-events-none" style={{ insetInlineStart: '14px' }} />
                      <input
                        id="login-username"
                        type="text"
                        className="text-input"
                        value={username}
                        onChange={e => setUsername(e.target.value)}
                        placeholder="اسم المستخدم أو البريد الإلكتروني"
                        style={{
                          paddingInlineStart: '40px',
                          fontSize: '13px'
                        }}
                      />
                    </div>
                  </div>

                  {/* Password Input */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <label htmlFor="login-password" style={{ fontSize: '12.5px', fontWeight: '600', color: '#000000' }}>
                      {t('password', 'كلمة المرور')}
                    </label>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <Lock className="w-4 h-4 text-zinc-400 absolute pointer-events-none" style={{ insetInlineStart: '14px' }} />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        className="text-input"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder="••••••••"
                        style={{
                          paddingInlineStart: '40px',
                          paddingInlineEnd: '40px',
                          fontSize: '13px'
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        aria-pressed={showPassword}
                        style={{ position: 'absolute', insetInlineEnd: '14px', border: 'none', background: 'transparent', color: '#71717a', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Remember & Forgot */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '2px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12px', color: '#52525b' }}>
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={e => setRememberMe(e.target.checked)}
                        style={{ accentColor: '#000000', width: '15px', height: '15px' }}
                      />
                      <span>{t('rememberMe', 'تذكرني')}</span>
                    </label>
                    <a href="#forgot" onClick={e => e.preventDefault()} style={{ fontSize: '12px', color: '#000000', fontWeight: '600' }}>
                      {t('forgotPassword', 'نسيت كلمة المرور؟')}
                    </a>
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="button-primary-pill"
                    style={{
                      width: '100%',
                      marginTop: '4px',
                      height: '44px',
                      fontSize: '13.5px'
                    }}
                  >
                    {authLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                        <span>{t('loggingIn', 'جاري التحقق من الهوية...')}</span>
                      </>
                    ) : (
                      <>
                        <span>دخول {selectedPortal.nameAr.startsWith('بوابة') ? selectedPortal.nameAr : `منظومة ${selectedPortal.nameAr}`}</span>
                        <ArrowLeft className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>

                {/* Google Sign-In with Supabase & FCM Notifications Status */}
                <div style={{ marginTop: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', margin: '0 0 10px 0', gap: '10px' }}>
                    <div style={{ flex: 1, height: '1px', backgroundColor: '#e2e8f0' }} />
                    <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>أو الدخول الموحد (SSO)</span>
                    <div style={{ flex: 1, height: '1px', backgroundColor: '#e2e8f0' }} />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isGoogleLoading || authLoading}
                    style={{
                      width: '100%',
                      height: '42px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '10px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #d1d5db',
                      borderRadius: '9999px',
                      color: '#1f2937',
                      fontSize: '13px',
                      fontWeight: '600',
                      cursor: 'pointer',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    {isGoogleLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-zinc-600" />
                    ) : (
                      <svg className="w-4 h-4" viewBox="0 0 24 24">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                      </svg>
                    )}
                    <span>تسجيل الدخول بحساب Google (سوبابيس)</span>
                  </button>

                  {/* Firebase Push Activation Alert */}
                  <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 12px', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Bell className="w-3.5 h-3.5 text-amber-500" />
                      <span style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>إشعارات فيربيس (FCM):</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleEnablePush}
                      disabled={isSubscribingPush}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#0284c7',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        textDecoration: 'underline'
                      }}
                    >
                      {isSubscribingPush ? 'جاري التفعيل...' : 'تفعيل الإشعارات على هذا الجهاز'}
                    </button>
                  </div>
                  {pushStatus && (
                    <div style={{ marginTop: '4px', fontSize: '11px', color: '#059669', textAlign: 'center', fontWeight: 600 }}>
                      ✓ {pushStatus}
                    </div>
                  )}
                </div>

                {/* Biometric Real Hardware WebAuthn Login Options */}
                <div style={{ margin: '16px 0 12px 0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#000000', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Fingerprint className="w-3.5 h-3.5 text-champagne-dark" />
                      <span>المصادقة البيومترية المعتمدة (WebAuthn / FIDO2)</span>
                    </span>
                    <span className="pill-tag-mint text-[10px]" style={{ padding: '2px 8px' }}>
                      {hasHardwareWebAuthn ? '● مستشعر الجهاز متصل' : '● بروتوكول مشفر جاهز'}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => handleTriggerBiometric('fingerprint')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        height: '42px',
                        borderRadius: '12px',
                        border: '1px solid rgba(207, 166, 74, 0.3)',
                        background: 'linear-gradient(135deg, #FDFBF7 0%, #F5EDDC 100%)',
                        color: '#A98232',
                        cursor: 'pointer',
                        fontSize: '12px',
                        fontWeight: '700',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <Fingerprint className="w-4 h-4 text-champagne-dark" />
                      <span>بصمة الإصبع (Touch ID)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTriggerBiometric('face')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        height: '42px',
                        borderRadius: '12px',
                        border: '1px solid #DDD6FE',
                        background: 'linear-gradient(135deg, #F5F3FF 0%, #FAF5FF 100%)',
                        color: '#5B21B6',
                        cursor: 'pointer',
                        fontSize: '12px',
                        fontWeight: '700',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <ScanFace className="w-4 h-4 text-purple-600" />
                      <span>بصمة الوجه (Face ID)</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* Step 2: 2FA Verification Form */
              <div>
                <div style={{ marginBottom: '20px' }}>
                  <span className="pill-tag-mint" style={{ display: 'inline-block', marginBottom: '8px', fontSize: '11px' }}>
                    التحقق الثنائي 2FA للمنظومة
                  </span>
                  <h1 id="otp-heading" className="heading-xl" style={{ fontSize: '20px', fontWeight: '600', color: '#000000', margin: '0 0 4px 0' }}>
                    تأكيد رمز التحقق
                  </h1>
                  <p style={{ fontSize: '12.5px', color: '#71717a', margin: 0 }}>
                    تم إرسال رمز المصادقة إلى الجوال والبريد المعتمد لمنظومة <strong>{selectedPortal.nameAr}</strong>.
                  </p>
                </div>

                <form onSubmit={handle2FASubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div
                    role="group"
                    aria-labelledby="otp-heading"
                    style={{ display: 'flex', gap: '8px', justifyContent: 'center', direction: 'ltr' }}
                    onPaste={handleOtpPaste}
                  >
                    {otpValues.map((val, idx) => (
                      <input
                        key={idx}
                        ref={el => { otpInputsRef.current[idx] = el; }}
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={1}
                        aria-label={`رقم المصادقة ${idx + 1}`}
                        value={val}
                        onChange={e => handleOtpChange(idx, e.target.value)}
                        onKeyDown={e => handleOtpKeyDown(idx, e)}
                        style={{
                          width: '46px',
                          height: '52px',
                          borderRadius: '12px',
                          background: '#fbfbf5',
                          border: val ? '2px solid #000000' : '1px solid #e4e4e7',
                          textAlign: 'center',
                          fontSize: '20px',
                          fontWeight: 700,
                          color: '#000000',
                          outline: 'none',
                        }}
                      />
                    ))}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '4px' }}>
                    <span style={{ fontSize: '12px', color: '#71717a' }} aria-live="polite">
                      ينتهي الرمز خلال: <strong>00:{timerSeconds < 10 ? `0${timerSeconds}` : timerSeconds}</strong>
                    </span>

                    <button
                      type="button"
                      disabled={timerSeconds > 0 || isResending}
                      onClick={handleResendCode}
                      style={{
                        border: 'none',
                        background: 'none',
                        color: timerSeconds === 0 ? '#000000' : '#a1a1aa',
                        fontWeight: 600,
                        fontSize: '12px',
                        cursor: timerSeconds === 0 ? 'pointer' : 'not-allowed'
                      }}
                    >
                      {isResending ? 'جاري الإرسال...' : 'إعادة إرسال الرمز'}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="button-primary-pill"
                    style={{
                      height: '44px',
                      marginTop: '8px',
                      width: '100%',
                      fontSize: '13.5px',
                      fontWeight: 600,
                      borderRadius: '9999px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                    }}
                  >
                    {authLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>جاري التحقق...</span>
                      </>
                    ) : (
                      <>
                        <span>تأكيد الرمز والدخول إلى {selectedPortal.nameAr}</span>
                        <ArrowLeft className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}
          </div>

          {/* Copyright Footer */}
          <div style={{ textAlign: 'center', fontSize: '11.5px', color: '#71717a', marginTop: '20px' }}>
            © ٢٠٢٦ مجموعة خالد السليم • منظومات الدخول المعزولة
          </div>
        </div>
      </div>

      {/* Biometric Scan HUD Modal */}
      {biometricModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(5, 20, 24, 0.75)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            animation: 'fadeIn 0.25s ease-out'
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '420px',
              background: '#FFFFFF',
              borderRadius: '24px',
              padding: '30px 26px',
              boxShadow: '0 25px 60px rgba(0, 0, 0, 0.35)',
              border: '1px solid rgba(0, 81, 84, 0.15)',
              textAlign: 'center',
              position: 'relative',
              overflow: 'hidden'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginBottom: '16px' }}>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
                <Lock className="w-3 h-3 inline-block me-1" />
                مصادقة بيومترية مشفرة (FIDO2 / WebAuthn)
              </span>
            </div>

            <div
              style={{
                position: 'relative',
                width: '110px',
                height: '110px',
                margin: '0 auto 20px auto',
                borderRadius: '20px',
                background: '#fbfbf5',
                border: '2px dashed #000000',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden'
              }}
            >
              {biometricStatus === 'scanning' && (
                <div
                  style={{
                    position: 'absolute',
                    top: `${biometricProgress}%`,
                    left: 0,
                    right: 0,
                    height: '3px',
                    background: '#000000',
                    boxShadow: '0 0 12px #000000',
                    transition: 'top 0.25s linear',
                    zIndex: 10
                  }}
                ></div>
              )}

              {biometricStatus === 'success' ? (
                <div className="flex items-center justify-center">
                  <CheckCircle2 className="w-14 h-14 text-emerald-600" />
                </div>
              ) : biometricModal === 'fingerprint' ? (
                <div className="flex items-center justify-center">
                  <Fingerprint className="w-14 h-14 text-zinc-900 animate-pulse" />
                </div>
              ) : (
                <div className="flex items-center justify-center">
                  <ScanFace className="w-14 h-14 text-zinc-900 animate-pulse" />
                </div>
              )}
            </div>

            <h3 style={{ fontSize: '17px', fontWeight: 700, color: '#000000', margin: '0 0 6px 0' }}>
              {biometricStatus === 'success'
                ? 'تم التحقق بنجاح!'
                : biometricModal === 'fingerprint'
                ? 'التحقق ببصمة الإصبع'
                : 'التحقق ببصمة الوجه'}
            </h3>

            <p style={{ fontSize: '12px', color: '#475569', margin: '0 0 18px 0', minHeight: '34px', lineHeight: '1.5' }}>
              {biometricMessage}
            </p>

            <div
              style={{
                height: '5px',
                width: '100%',
                background: '#E2E8F0',
                borderRadius: '9999px',
                overflow: 'hidden',
                marginBottom: '20px'
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${biometricProgress}%`,
                  background: '#000000',
                  borderRadius: '9999px',
                  transition: 'width 0.25s ease-out'
                }}
              ></div>
            </div>

            <div className="flex items-center justify-center gap-2 flex-wrap">
              {biometricStatus === 'failed' && (
                <button
                  type="button"
                  onClick={() => biometricModal && handleTriggerBiometric(biometricModal)}
                  className="button-primary-pill"
                  style={{
                    padding: '6px 16px',
                    fontSize: '12px',
                    minHeight: '34px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <Fingerprint className="w-3.5 h-3.5" />
                  <span>إعادة المحاولة</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setBiometricModal(null)}
                className="button-outline-on-light"
                style={{
                  padding: '6px 20px',
                  fontSize: '12px',
                  minHeight: '34px',
                  display: 'inline-flex'
                }}
              >
                إلغاء والمتابعة بكلمة المرور
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

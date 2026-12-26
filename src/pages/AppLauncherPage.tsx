import React, { useState, useMemo, useEffect } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  Users, FileText, Handshake, Hotel, IdCard,
  TrendingUp, Sliders, Wallet, Search, ArrowLeft,
  Layers, Building2, ShieldCheck,
  LayoutDashboard, ShoppingBag, Stamp, RefreshCw, Plane,
  Headphones, Building, QrCode, BookOpen, Network,
  CreditCard, PiggyBank, UserCheck, MapPin,
  SlidersHorizontal, GitPullRequest, Radio, FolderSync,
  Cloud, UploadCloud, Clock, UserCog, Settings,
  MessageSquare, Send, Globe, PackageCheck, LucideIcon, Scale, Briefcase,
  LogOut, Lock, Fingerprint, FileSpreadsheet, Coffee, Truck
} from 'lucide-react';
import { SIDEBAR_MENU } from '../data/sidebarMenu';
import {
  authService,
  resolveDepartmentAndCompany,
  CORPORATE_DEPARTMENTS,
  DepartmentId,
} from '../services/authService';
import {
  getSessionCheckInStamp,
  type SessionAttendanceStamp,
} from '../services/biometricAttendanceGateService';
import { useCompany } from '../contexts/CompanyContext';
import { useModuleVisibility } from '../hooks/useModuleVisibility';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { EmployeePhotoAvatar } from '../components/auth/EmployeePhotoAvatar';

interface AppTile {
  id: string;
  titleKey: string;
  defaultTitle: string;
  subKey: string;
  defaultSubtitle: string;
  icon: LucideIcon;
  emoji: string;
  href: string;
  category: 'finance' | 'operations' | 'logistics' | 'crm' | 'hr' | 'governance' | 'tech';
  categoryLabel: string;
  smaccCode: string;
  metricBadge?: string;
}

interface AppLauncherPageProps {
  onSelectApp: (href: string, title: string) => void;
}

const ALL_SYSTEM_APPS: AppTile[] = [
  // ============================================================================
  // 1. Financial & Accounting Modules (النظام المحاسبي والمالي المعتمد - 6 تقسيمات)
  // ============================================================================
  {
    id: 'smacc-gl',
    titleKey: 'finance',
    defaultTitle: '١. الأستاذ العام وشجرة الحسابات',
    subKey: 'financeSub',
    defaultSubtitle: 'دليل الحسابات الشجري، قيود اليومية المزدوجة، الأرصدة الافتتاحية، وإقفال الفترات المحاسبية.',
    icon: Wallet,
    emoji: '',
    href: 'finance-home',
    category: 'finance',
    categoryLabel: 'المالية ١ • الأستاذ العام',
    smaccCode: 'FIN-01',
    metricBadge: 'شجرة الحسابات المعتمدة'
  },
  {
    id: 'smacc-journals',
    titleKey: 'journals',
    defaultTitle: '١.٢ قيود اليومية المزدوجة والترحيل',
    subKey: 'journalsSub',
    defaultSubtitle: 'إنشاء ومراجعة قيود اليومية المحاسبية المتوازنة وترحيلها الفوري للأستاذ العام.',
    icon: BookOpen,
    emoji: '',
    href: 'journals',
    category: 'finance',
    categoryLabel: 'المالية ١ • قيود اليومية',
    smaccCode: 'FIN-01B',
    metricBadge: 'قيود وترحيل مباشر'
  },
  {
    id: 'smacc-cash',
    titleKey: 'vouchers',
    defaultTitle: '٢. النقدية والبنوك وسندات القبض والصرف',
    subKey: 'vouchersSub',
    defaultSubtitle: 'الصناديق النقدية، الحسابات البنكية، سندات القبض والصرف، التسويات البنكية، والعهد النقدية.',
    icon: PiggyBank,
    emoji: '',
    href: 'vouchers',
    category: 'finance',
    categoryLabel: 'المالية ٢ • النقدية والبنوك',
    smaccCode: 'FIN-02',
    metricBadge: 'سندات وتسويات'
  },
  {
    id: 'smacc-custodies',
    titleKey: 'cash-custody',
    defaultTitle: '٢.٥ العهد النقدية والسلف التشغيلية',
    subKey: 'custodiesSub',
    defaultSubtitle: 'متابعة العهد النقدية المسلمة للموظفين والمشرفين وتسويتها محاسبياً مع الصندوق.',
    icon: CreditCard,
    emoji: '',
    href: 'cash-custody',
    category: 'finance',
    categoryLabel: 'المالية ٢ • العهد والسلف',
    smaccCode: 'FIN-02B',
    metricBadge: 'العهد والسلف التشغيلية'
  },
  {
    id: 'smacc-ar',
    titleKey: 'zatca',
    defaultTitle: '٣. حسابات العملاء والمبيعات والفوترة (ZATCA)',
    subKey: 'zatcaSub',
    defaultSubtitle: 'إصدار الفواتير الضريبية والمبسطة (المرحلة الثانية ZATCA)، إشعارات الدائن والمدين، وأعمار الديون.',
    icon: QrCode,
    emoji: '',
    href: 'zatca',
    category: 'finance',
    categoryLabel: 'المالية ٣ • العملاء وZATCA',
    smaccCode: 'FIN-03',
    metricBadge: 'فوترة ZATCA المرحلية'
  },
  {
    id: 'smacc-ap',
    titleKey: 'financial-requests',
    defaultTitle: '٤. حسابات الموردين والوكلاء والمشتريات',
    subKey: 'financialRequestsSub',
    defaultSubtitle: 'ذمم الوكلاء الخارجيين، أوامر الصرف والاعتمادات المالية، رسوم مساند، والإقرارات الضريبية VAT.',
    icon: CreditCard,
    emoji: '',
    href: 'financial-requests',
    category: 'finance',
    categoryLabel: 'المالية ٤ • الموردين والوكلاء',
    smaccCode: 'FIN-04',
    metricBadge: 'أوامر الصرف والموردين'
  },
  {
    id: 'smacc-cc',
    titleKey: 'cost-centers',
    defaultTitle: '٥. مراكز التكلفة والأصول الثابتة والمستودعات',
    subKey: 'costCentersSub',
    defaultSubtitle: 'توزيع الإيرادات والمصروفات على الشركات والفروع والمشاريع، وإدارة الأصول والإهلاك.',
    icon: Network,
    emoji: '',
    href: 'cost-centers',
    category: 'finance',
    categoryLabel: 'المالية ٥ • مراكز التكلفة',
    smaccCode: 'FIN-05',
    metricBadge: 'مراكز التكلفة والأصول'
  },
  {
    id: 'smacc-reports',
    titleKey: 'trial-balance',
    defaultTitle: '٦. التقارير والكشوفات المالية الموحدة',
    subKey: 'trialBalanceSub',
    defaultSubtitle: 'ميزان المراجعة بالمجاميع والأرصدة، قائمة الدخل والأرباح والخسائر، والميزانية العمومية.',
    icon: TrendingUp,
    emoji: '',
    href: 'trial-balance',
    category: 'finance',
    categoryLabel: 'المالية ٦ • القوائم الختامية',
    smaccCode: 'FIN-06',
    metricBadge: 'قوائم مالية فورية'
  },

  // ============================================================================
  // 2. Operations & Recruitment (النظام المالي والمحاسبي الموحد - العمليات والاستقدام والتأجير)
  // ============================================================================
  {
    id: 'contract-management-system',
    titleKey: 'contract-management-system',
    defaultTitle: 'نظام إدارة العقود السارية والتقرير الإحصائي التنفيذي',
    subKey: 'contractManagementSystemSub',
    defaultSubtitle: 'إحصاءات وإدارة العقود السارية للشركات الأربع حسب الجنس والمدد (<60، >60، >90، ومطلوب تأكيد الوصول) مع طباعة PDF وExcel.',
    icon: FileSpreadsheet,
    emoji: '',
    href: 'contract-management-system',
    category: 'operations',
    categoryLabel: 'الاستقدام • نظام إدارة العقود',
    smaccCode: 'OPS-00',
    metricBadge: '2,060 عقد ساري'
  },
  {
    id: 'recruitment-contracts',
    titleKey: 'recruitment-contracts',
    defaultTitle: '١. عقود الاستقدام الموثقة (مساند)',
    subKey: 'recruitmentContractsSub',
    defaultSubtitle: 'إدارة عقود الاستقدام، الربط مع منصة مساند، وتتبع مراحل التفييز والتذاكر.',
    icon: Handshake,
    emoji: '',
    href: 'recruitment-contracts',
    category: 'operations',
    categoryLabel: 'الاستقدام • العقود والتوثيق',
    smaccCode: 'OPS-01',
    metricBadge: 'عقود الاستقدام'
  },
  {
    id: 'orders',
    titleKey: 'orders',
    defaultTitle: '٢. طلبات الاستقدام والعمليات (SLA)',
    subKey: 'ordersSub',
    defaultSubtitle: 'استقبال طلبات الاستقدام الجديدة، متابعة مؤقتات الإنجاز، والتحويل الفوري لعقود.',
    icon: ShoppingBag,
    emoji: '',
    href: 'orders',
    category: 'operations',
    categoryLabel: 'الاستقدام • الحركة اليومية',
    smaccCode: 'OPS-02',
    metricBadge: 'طلبات الاستقدام'
  },
  {
    id: 'cvs',
    titleKey: 'cvs',
    defaultTitle: '٣. بنك السير الذاتية والمرشحين (CVs)',
    subKey: 'cvsSub',
    defaultSubtitle: 'فلترة وتصنيف الكوادر البشرية، السير المحجوزة، والمتاحة للتعاقد الفوري.',
    icon: FileText,
    emoji: '',
    href: 'cvs-recruitment',
    category: 'operations',
    categoryLabel: 'الفرز والترشيح • المدخلات',
    smaccCode: 'ATS-01',
    metricBadge: 'بنك السير الذاتية'
  },
  {
    id: 'ats-pipeline',
    titleKey: 'ats-pipeline',
    defaultTitle: '٤. مسار الفرز والتدقيق (12 مرحلة ATS)',
    subKey: 'atsPipelineSub',
    defaultSubtitle: 'تتبع المرشحين عبر 12 مرحلة نظامية من الاستقبال والفحص الطبي حتى إصدار التأشيرة.',
    icon: GitPullRequest,
    emoji: '',
    href: 'ats-pipeline',
    category: 'operations',
    categoryLabel: 'الفرز والترشيح • الحركة',
    smaccCode: 'ATS-02',
    metricBadge: '12 مرحلة نظامية'
  },
  {
    id: 'transactions-followup',
    titleKey: 'transactions-followup',
    defaultTitle: '٤أ. مركز متابعة المعاملات والوكلاء الخارجيين',
    subKey: 'transactionsFollowupSub',
    defaultSubtitle: 'إدارة عقود مساند الموحدة، رادار الـ SLA، تفويض وتنبيهات المنسقين، وحوكمة 20 وكالة خارجية.',
    icon: Radio,
    emoji: '',
    href: 'transactions-followup',
    category: 'operations',
    categoryLabel: 'المتابعة الخارجية • SLA ومساند',
    smaccCode: 'ATS-03',
    metricBadge: 'مركز المتابعة الموحد'
  },
  {
    id: 'foreign-agency-portal',
    titleKey: 'foreign-agency-portal',
    defaultTitle: '٤ب. بوابة الوكيل الخارجي المعزولة (Partner Portal)',
    subKey: 'foreignAgencyPortalSub',
    defaultSubtitle: 'رفع السير الذاتية بصيغة ثنائية اللغة، استكمال مراحل مساند، ومتابعة الحوالات والخصومات.',
    icon: Globe,
    emoji: '',
    href: 'foreign-agency-portal',
    category: 'operations',
    categoryLabel: 'الوكلاء الخارجيون • بوابة الشركاء',
    smaccCode: 'ATS-04',
    metricBadge: 'بوابة معزولة ثنائية اللغة'
  },
  {
    id: 'rent-contracts',
    titleKey: 'rent-contracts',
    defaultTitle: '٥. عقود التأجير والتشغيل المرن',
    subKey: 'rentContractsSub',
    defaultSubtitle: 'إدارة عقود الإيجار الشهرية والسنوية ومتابعة التسليم والتحصيل والدفعات.',
    icon: Layers,
    emoji: '',
    href: 'rent-contracts',
    category: 'operations',
    categoryLabel: 'التأجير • العقود والحركة',
    smaccCode: 'RNT-01',
    metricBadge: 'عقود التأجير'
  },
  {
    id: 'rent-packages',
    titleKey: 'rent-packages',
    defaultTitle: '٦. باقات وأسعار التأجير المعتمدة',
    subKey: 'rentPackagesSub',
    defaultSubtitle: 'تسعير مدد التأجير (شهر، 3 أشهر، 6 أشهر، سنة) واحتساب ضريبة القيمة المضافة.',
    icon: PackageCheck,
    emoji: '',
    href: 'rent-packages',
    category: 'operations',
    categoryLabel: 'التأجير • المدخلات والتسعير',
    smaccCode: 'RNT-02',
    metricBadge: 'باقات التأجير'
  },
  {
    id: 'ingaz',
    titleKey: 'ingaz',
    defaultTitle: '٧. تفاويض إنجاز والتأشيرات والغرف التجارية',
    subKey: 'ingazSub',
    defaultSubtitle: 'إصدار وتوثيق تفاويض إنجاز الإلكترونية وتصديق الغرف التجارية والربط مع السفارات.',
    icon: Stamp,
    emoji: '',
    href: 'ingaz',
    category: 'operations',
    categoryLabel: 'التأشيرات • الربط الحكومي',
    smaccCode: 'OPS-03',
    metricBadge: 'تفاويض إنجاز'
  },
  {
    id: 'sponsorship-transfer',
    titleKey: 'sponsorship-transfer',
    defaultTitle: '٨. نقل الخدمات والتنازل وفترة التجربة',
    subKey: 'sponsorshipTransferSub',
    defaultSubtitle: 'إدارة عقود التنازل ونقل الخدمات المعتمدة، فترات التجربة النظامية، والتسويات المالية.',
    icon: RefreshCw,
    emoji: '',
    href: 'sponsorship-transfer',
    category: 'operations',
    categoryLabel: 'نقل الخدمات • قوى وأبشر',
    smaccCode: 'OPS-04',
    metricBadge: 'نقل الخدمات والتنازل'
  },
  {
    id: 'fleet-movement',
    titleKey: 'fleet-movement',
    defaultTitle: '١. منظومة الحركة واللوجستيات وإدارة الأسطول',
    subKey: 'fleetMovementSub',
    defaultSubtitle: 'إدارة أوامر الحركة، إشعار السائق والسكن، حصر السيارات والتصنيفات الأربعة، وصيانة بترومين.',
    icon: Truck,
    emoji: '',
    href: 'fleet-movement',
    category: 'logistics',
    categoryLabel: 'قسم الحركة واللوجستيات • الأسطول',
    smaccCode: 'LOG-01',
    metricBadge: 'الحركة والأسطول'
  },
  {
    id: 'arrival-matrix',
    titleKey: 'arrival-matrix',
    defaultTitle: '٢. جدول مواعيد الوصول الموحد (الشركات الأربع)',
    subKey: 'arrivalMatrixSub',
    defaultSubtitle: 'مصفوفة رحلات الوصول بالمطارات وتوزيع المناديب وإشعار سكن الإيواء آلياً.',
    icon: Plane,
    emoji: '',
    href: 'arrival-matrix',
    category: 'logistics',
    categoryLabel: 'قسم الحركة واللوجستيات • المطارات',
    smaccCode: 'LOG-02',
    metricBadge: 'جدول الوصول الموحد'
  },
  {
    id: 'ansam-intercity',
    titleKey: 'ansam-intercity',
    defaultTitle: '٣. النقل الجماعي — مكتب أنسام الرحيل وتذاكر أميال',
    subKey: 'ansamIntercitySub',
    defaultSubtitle: 'متابعة تسفير العاملات بين المدن عبر مكتب أنسام الرحيل وحجوزات تذاكر أميال.',
    icon: Send,
    emoji: '',
    href: 'ansam-intercity',
    category: 'logistics',
    categoryLabel: 'قسم الحركة واللوجستيات • التسفير الداخلي',
    smaccCode: 'LOG-03',
    metricBadge: 'أنسام الرحيل وأميال'
  },
  {
    id: 'travel',
    titleKey: 'travel',
    defaultTitle: '٤. الرحلات الجوية والاستقبال بالمطار',
    subKey: 'travelSub',
    defaultSubtitle: 'جدولة رحلات الوصول والاستقبال بالمطار، حجوزات التذاكر، وتتبع الترحيل.',
    icon: Plane,
    emoji: '',
    href: 'travel',
    category: 'logistics',
    categoryLabel: 'قسم الحركة واللوجستيات • الرحلات',
    smaccCode: 'LOG-04',
    metricBadge: 'الرحلات والاستقبال'
  },
  {
    id: 'shelter',
    titleKey: 'shelter',
    defaultTitle: '١٠. منظومة مراكز الإيواء والتسكين (DAR)',
    subKey: 'shelterSub',
    defaultSubtitle: 'إدارة الغرف، الأسرة، الإعاشة والتموين، الرعاية الصحية، والترحيل النظامي (HRSD).',
    icon: Hotel,
    emoji: '',
    href: 'shelter-suite',
    category: 'operations',
    categoryLabel: 'مراكز الإيواء والتسكين • DAR',
    smaccCode: 'SHL-01',
    metricBadge: 'منظومة الإيواء'
  },
  {
    id: 'ewaa-portal',
    titleKey: 'ewaa-portal',
    defaultTitle: '١٠أ. منظومة عمليات الإيواء الكاملة (Ewaa — 16 وحدة)',
    subKey: 'ewaaPortalSub',
    defaultSubtitle: 'مركز العمل والوقائع، المراحل الـ 28، نقل الخدمات والتجربة، طوابير الخروج النهائي، وسجل الخروج الفعلي.',
    icon: Building2,
    emoji: '',
    href: 'ewaa-portal',
    category: 'operations',
    categoryLabel: 'منظومة إيواء المتكاملة • Ewaa',
    smaccCode: 'SHL-02',
    metricBadge: '16 وحدة متزامنة'
  },
  {
    id: 'agent-imports',
    titleKey: 'agent-imports',
    defaultTitle: '١١. استيراد دفعات السير الذاتية من الوكلاء',
    subKey: 'agentImportsSub',
    defaultSubtitle: 'استعراض الدفعات المرفوعة من المكاتب الدولية واعتمادها في بنك السير.',
    icon: FolderSync,
    emoji: '',
    href: 'agent-imports',
    category: 'operations',
    categoryLabel: 'الوكلاء • توريد السير',
    smaccCode: 'ATS-03',
    metricBadge: '5 دفعات معلقة'
  },

  // ============================================================================
  // 3. CRM & Client Service (النظام المالي والمحاسبي الموحد - خدمة العملاء والمبيعات)
  // ============================================================================
  {
    id: 'kas-car-showroom',
    titleKey: 'kas-car-showroom',
    defaultTitle: 'منظومة معرض السيارات — شركة كاس للتجارة',
    subKey: 'kasCarShowroomSub',
    defaultSubtitle: 'نظام مستقل لإدارة مبيعات السيارات، أرقام الهياكل (VIN)، البطاقات الجمركية، التمويل، وفواتير الضريبة 15%.',
    icon: Briefcase,
    emoji: '',
    href: 'kas-car-showroom',
    category: 'crm',
    categoryLabel: 'شركة كاس للتجارة • معرض السيارات',
    smaccCode: 'KAS-CAR',
    metricBadge: 'معرض السيارات'
  },
  {
    id: 'kas-imal',
    titleKey: 'kas-imal',
    defaultTitle: 'منظومة قطاع الأميال — شركة كاس للتجارة',
    subKey: 'kasImalSub',
    defaultSubtitle: 'نظام مستقل لإدارة عقود تشغيل الأميال، الشحن والتوزيع التجاري، وصرف المستودعات لشركة كاس.',
    icon: Briefcase,
    emoji: '',
    href: 'kas-imal',
    category: 'crm',
    categoryLabel: 'شركة كاس للتجارة • قطاع الأميال',
    smaccCode: 'KAS-IML',
    metricBadge: 'قطاع الأميال'
  },
  {
    id: 'smacc-inventory',
    titleKey: 'smacc-inventory',
    defaultTitle: 'إدارة المستودعات التجارية والمخزون والأصول',
    subKey: 'smaccInventorySub',
    defaultSubtitle: 'متابعة أرصدة الأصناف، أوامر التوريد والصرف المخزني، وجرد الأصول والمستودعات.',
    icon: PackageCheck,
    emoji: '',
    href: 'smacc-inventory',
    category: 'finance',
    categoryLabel: 'المستودعات والمخزون • الأصناف والأصول',
    smaccCode: 'INV-01',
    metricBadge: 'مخزون ومستودعات'
  },
  {
    id: 'crm-marketing-hub',
    titleKey: 'crm-marketing-hub',
    defaultTitle: '٠. مركز قيادة التسويق والإعلانات واستوديو المحتوى',
    subKey: 'crmMarketingHubSub',
    defaultSubtitle: 'إدارة حملات سناب شات وتيك توك وجوجل، احتساب ROAS، خط أنابيب المبيعات Kanban، واستوديو الـ 8 زوايا.',
    icon: TrendingUp,
    emoji: '',
    href: 'crm-marketing-hub',
    category: 'crm',
    categoryLabel: 'التسويق والإعلانات • بوابة معاذ',
    smaccCode: 'MKT-01',
    metricBadge: 'AARRR & ROAS'
  },
  {
    id: 'crm',
    titleKey: 'crm',
    defaultTitle: '١. سجل العملاء وملف 360° والتصنيفات (CRM)',
    subKey: 'crmSub',
    defaultSubtitle: 'بطاقات العملاء، التصنيفات الائتمانية، القوائم السوداء، وتاريخ العقود الموحد.',
    icon: Users,
    emoji: '',
    href: 'clients',
    category: 'crm',
    categoryLabel: 'العملاء • المدخلات والسجلات',
    smaccCode: 'CRM-01',
    metricBadge: 'سجل العملاء 360°'
  },
  {
    id: 'complaints',
    titleKey: 'complaints',
    defaultTitle: '٢. الشكاوى والدعم الفني ومؤشرات SLA',
    subKey: 'complaintsSub',
    defaultSubtitle: 'إدارة بلاغات رفض العمل، تأخير الوصول، تذاكر SLA، والمطالبات والتعويضات.',
    icon: Headphones,
    emoji: '',
    href: 'complaints',
    category: 'crm',
    categoryLabel: 'العملاء • البلاغات والتذاكر',
    smaccCode: 'CRM-02',
    metricBadge: 'التذاكر والشكاوى'
  },
  {
    id: 'whatsapp-inbox',
    titleKey: 'whatsapp-inbox',
    defaultTitle: '٣. صندوق الواتساب المؤسسي الموحد',
    subKey: 'whatsappInboxSub',
    defaultSubtitle: 'مراسلة العملاء عبر قنوات واتساب الرسمية وإرسال العقود وسندات القبض.',
    icon: MessageSquare,
    emoji: '',
    href: 'whatsapp-inbox',
    category: 'crm',
    categoryLabel: 'العملاء • قنوات التواصل',
    smaccCode: 'CRM-03',
    metricBadge: 'متصل ومفعل'
  },
  {
    id: 'sent-messages',
    titleKey: 'sent-messages',
    defaultTitle: '٤. سجل الإشعارات والرسائل النصية (SMS)',
    subKey: 'sentMessagesSub',
    defaultSubtitle: 'سجل إرسال الإشعارات التلقائية عبر SMS والواتساب وتنبيهات العقود.',
    icon: Send,
    emoji: '',
    href: 'sent-messages',
    category: 'crm',
    categoryLabel: 'العملاء • التقارير والرسائل',
    smaccCode: 'CRM-04',
    metricBadge: 'الإشعارات والرسائل'
  },
  {
    id: 'website-visitors',
    titleKey: 'website-visitors',
    defaultTitle: '٥. طلبات البوابة الإلكترونية وزوار الموقع',
    subKey: 'websiteVisitorsSub',
    defaultSubtitle: 'تتبع طلبات الاستقدام والتأجير الواردة من البوابة الإلكترونية وتحويلها لعملاء.',
    icon: Globe,
    emoji: '',
    href: 'website-visitors',
    category: 'crm',
    categoryLabel: 'العملاء • الاستقطاب الرقمي',
    smaccCode: 'CRM-05',
    metricBadge: 'طلبات البوابة'
  },

  // ============================================================================
  // 4. HR & External Agencies (النظام المالي والمحاسبي الموحد - الموارد البشرية والوكلاء)
  // ============================================================================
  {
    id: 'hr',
    titleKey: 'hr',
    defaultTitle: '١. شؤون الموظفين ومسيرات الرواتب (WPS)',
    subKey: 'hrSub',
    defaultSubtitle: 'ملفات الموظفين، العقود، الإجازات، ومسيرات الرواتب المتوافقة مع حماية الأجور والتأمينات.',
    icon: IdCard,
    emoji: '',
    href: 'employees',
    category: 'hr',
    categoryLabel: 'الموارد البشرية • الرواتب',
    smaccCode: 'HRM-01',
    metricBadge: 'سجل فعلي'
  },
  {
    id: 'attendances',
    titleKey: 'attendances',
    defaultTitle: '٢. الحضور والانصراف وأجهزة البصمة',
    subKey: 'attendancesSub',
    defaultSubtitle: 'مزامنة سجلات البصمة الحيوية، التأخيرات، العمل الإضافي، وتقارير الدوام اليومية.',
    icon: UserCheck,
    emoji: '',
    href: 'attendances',
    category: 'hr',
    categoryLabel: 'الموارد البشرية • الدوام',
    smaccCode: 'HRM-02',
    metricBadge: 'مزامنة مباشرة'
  },
  {
    id: 'welcome-screens',
    titleKey: 'welcome-screens',
    defaultTitle: '٣. شاشات العرض الموصولة بالشبكة وبث الترحيب (TV)',
    subKey: 'welcomeScreensSub',
    defaultSubtitle: 'رادار اكتشاف شاشات التلفاز الذكية على الشبكة المحلية، فحص الاستجابة الحية (ms)، وبث بطاقات الترحيب.',
    icon: Radio,
    emoji: '',
    href: 'welcome-screens',
    category: 'hr',
    categoryLabel: 'الموارد البشرية • شاشات البث',
    smaccCode: 'HRM-03',
    metricBadge: 'LAN Live'
  },
  {
    id: 'offices',
    titleKey: 'offices',
    defaultTitle: '٣. المكاتب والوكلاء الدوليين بالخارج',
    subKey: 'officesSub',
    defaultSubtitle: 'إدارة المكاتب المصدرة في الفلبين وإثيوبيا وأوغندا وسريلانكا وكشوف حساباتها.',
    icon: Building,
    emoji: '',
    href: 'offices',
    category: 'operations',
    categoryLabel: 'الوكلاء • العقود والحسابات',
    smaccCode: 'AGN-01',
    metricBadge: '14 مكتب دولي'
  },
  {
    id: 'external-offices',
    titleKey: 'external-offices',
    defaultTitle: '٤. تراخيص وحصص الوكلاء الدوليين',
    subKey: 'externalOfficesSub',
    defaultSubtitle: 'تتبع تراخيص المكاتب الخارجية، أسعار التوريد، ونسب الإنجاز والامتثال.',
    icon: MapPin,
    emoji: '',
    href: 'external-offices',
    category: 'operations',
    categoryLabel: 'الوكلاء • التراخيص والحصص',
    smaccCode: 'AGN-02',
    metricBadge: '5 دول معتمدة'
  },
  {
    id: 'hr-employee-custodies',
    titleKey: 'custodies',
    defaultTitle: 'العهد العينية والأجهزة المسلمة للموظفين',
    subKey: 'hrCustodiesSub',
    defaultSubtitle: 'توثيق تسليم واستلام أجهزة الحاسب والهواتف والسيارات والبطاقات الوظيفية وإخلاء الطرف.',
    icon: CreditCard,
    emoji: '',
    href: 'custodies',
    category: 'hr',
    categoryLabel: 'شؤون الموظفين • العهد العينية',
    smaccCode: 'HR-12',
    metricBadge: 'عهد الموظفين'
  },
  {
    id: 'self-service-profile',
    titleKey: 'profile',
    defaultTitle: 'بوابة الخدمة الذاتية للموظف',
    subKey: 'profileSub',
    defaultSubtitle: 'استعراض الملف الوظيفي المعتمد، تقديم طلبات الإجازات، وإصدار خطاب التعريف بالراتب.',
    icon: UserCheck,
    emoji: '',
    href: 'profile',
    category: 'hr',
    categoryLabel: 'شؤون الموظفين • الخدمة الذاتية',
    smaccCode: 'ESS-01',
    metricBadge: 'الخدمة الذاتية'
  },
  {
    id: 'hr-accruals-ias19',
    titleKey: 'hr-accruals',
    defaultTitle: 'المخصصات الشهرية ومراكز التكلفة (IAS 19)',
    subKey: 'hrAccrualsSub',
    defaultSubtitle: 'احتساب وترحيل مخصصات نهاية الخدمة والإجازات السنوية وتذاكر السفر وتوزيع مراكز التكلفة.',
    icon: Scale,
    emoji: '',
    href: 'hr-accruals',
    category: 'finance',
    categoryLabel: 'المالية والمحاسبة • IAS 19',
    smaccCode: 'FIN-HR1',
    metricBadge: 'مخصصات IAS 19'
  },
  {
    id: 'hr-expenses-zatca',
    titleKey: 'hr-expenses',
    defaultTitle: 'النفقات وفواتير ZATCA والانتدابات',
    subKey: 'hrExpensesSub',
    defaultSubtitle: 'مطالبات مصروفات الموظفين، قارئ فواتير ZATCA QR المانع للتكرار، وبدلات السفر والانتداب.',
    icon: QrCode,
    emoji: '',
    href: 'hr-expenses',
    category: 'finance',
    categoryLabel: 'المالية والمحاسبة • عهد ونفقات',
    smaccCode: 'FIN-HR2',
    metricBadge: 'فواتير ZATCA QR'
  },
  {
    id: 'hr-alerts-compliance',
    titleKey: 'hr-alerts-compliance',
    defaultTitle: 'رادار التنبيهات والجزاءات والراتب المرن ونطاقات',
    subKey: 'hrAlertsComplianceSub',
    defaultSubtitle: 'تنبيهات الإقامة والتجربة (م53)، لائحة الجزاءات (م66-72)، الراتب المرن المستحق، ورقابة نطاقات.',
    icon: ShieldCheck,
    emoji: '',
    href: 'hr-alerts-compliance',
    category: 'hr',
    categoryLabel: 'شؤون الموظفين • الامتثال ونطاقات',
    smaccCode: 'HR-13',
    metricBadge: 'الامتثال النظامي'
  },
  {
    id: 'hr-org-muqeem',
    titleKey: 'hr-org-muqeem',
    defaultTitle: 'الهيكل التنظيمي ومكتب مقيم والخطابات',
    subKey: 'hrOrgMuqeemSub',
    defaultSubtitle: 'الهيكل التنظيمي التفاعلي، عمليات تجديد الإقامة والتأشيرات في مقيم، واستوديو الخطابات الرسمية.',
    icon: Building2,
    emoji: '',
    href: 'hr-org-muqeem',
    category: 'hr',
    categoryLabel: 'شؤون الموظفين • مقيم والخطابات',
    smaccCode: 'HR-14',
    metricBadge: 'مقيم والخطابات'
  },
  {
    id: 'hr-talent-360',
    titleKey: 'hr-talent-360',
    defaultTitle: 'التوظيف الداخلي وتقييم 360° وإخلاء الطرف',
    subKey: 'hrTalent360Sub',
    defaultSubtitle: 'إدارة شواغر التوظيف، تقييم الأداء 360 درجة، وإجراءات إخلاء الطرف والمخالصة النهائية.',
    icon: TrendingUp,
    emoji: '',
    href: 'hr-talent-360',
    category: 'hr',
    categoryLabel: 'شؤون الموظفين • الأداء والمخالصات',
    smaccCode: 'HR-15',
    metricBadge: 'تقييم 360°'
  },
  {
    id: 'hr-shifts-overtime',
    titleKey: 'hr-shifts-overtime',
    defaultTitle: 'المناوبات والعمل الإضافي (م107) والتعاميم',
    subKey: 'hrShiftsOvertimeSub',
    defaultSubtitle: 'جدولة الورديات، احتساب ساعات العمل الإضافي وفق المادة 107، وإصدار التعاميم الإدارية.',
    icon: Clock,
    emoji: '',
    href: 'hr-shifts-overtime',
    category: 'hr',
    categoryLabel: 'شؤون الموظفين • المناوبات و م107',
    smaccCode: 'HR-16',
    metricBadge: 'المناوبات والإضافي'
  },
  {
    id: 'hr-welcome-signage',
    titleKey: 'hr-welcome-signage',
    defaultTitle: 'الترحيب بالموظف الجديد وشاشات العرض الذكية',
    subKey: 'hrWelcomeSignageSub',
    defaultSubtitle: 'لوحة الترحيب بالمنضمين الجدد والمناسبات وإدارة شاشات العرض التلفزيونية في الفروع.',
    icon: Radio,
    emoji: '',
    href: 'hr-welcome-signage',
    category: 'hr',
    categoryLabel: 'شؤون الموظفين • الشاشات التفاعلية',
    smaccCode: 'HR-17',
    metricBadge: 'TV Live'
  },
  {
    id: 'hr-arrears-b2b',
    titleKey: 'hr-arrears-b2b',
    defaultTitle: 'الأثر الرجعي والمسيرات الإضافية ودفعات البنوك B2B',
    subKey: 'hrArrearsB2bSub',
    defaultSubtitle: 'تقويم قطع الرواتب، احتساب الفروقات بأثر رجعي، المسيرات المستقلة، وملفات الصرف البنكي المباشر.',
    icon: Wallet,
    emoji: '',
    href: 'hr-arrears-b2b',
    category: 'hr',
    categoryLabel: 'الرواتب والمالية • B2B WPS',
    smaccCode: 'HR-18',
    metricBadge: 'الأثر الرجعي و B2B'
  },
  {
    id: 'hr-cards-rollover',
    titleKey: 'hr-cards-rollover',
    defaultTitle: 'البطاقات المؤسسية وترحيل وتسييل الإجازات',
    subKey: 'hrCardsRolloverSub',
    defaultSubtitle: 'إدارة بطاقات النفقات المؤسسية وأسقف الفئات، ومحرك الترحيل السنوي وتسييل الإجازات (م111).',
    icon: CreditCard,
    emoji: '',
    href: 'hr-cards-rollover',
    category: 'hr',
    categoryLabel: 'الرواتب والمالية • البطاقات والإجازات',
    smaccCode: 'HR-19',
    metricBadge: 'بطاقات وتسييل م111'
  },
  {
    id: 'hr-workflows-pulse',
    titleKey: 'hr-workflows-pulse',
    defaultTitle: 'منشئ الطلبات والتوقيع OTP وبوابة التوظيف وeNPS',
    subKey: 'hrWorkflowsPulseSub',
    defaultSubtitle: 'تصميم مسارات الاعتماد المخصصة، التوقيع الإلكتروني الموثق OTP، بوابة التوظيف، واستبيان eNPS.',
    icon: GitPullRequest,
    emoji: '',
    href: 'hr-workflows-pulse',
    category: 'hr',
    categoryLabel: 'شؤون الموظفين • الأتمتة و OTP',
    smaccCode: 'HR-20',
    metricBadge: 'الأتمتة و eNPS'
  },
  {
    id: 'hr-reem-emails',
    titleKey: 'reem-hr-emails',
    defaultTitle: 'مراسلات وقوالب بريد الموارد البشرية (HR@kas.sa)',
    subKey: 'reemHrEmailsSub',
    defaultSubtitle: 'استوديو المراسلات الرسمية الثنائية (عربي/إنجليزي) وإرسال الخطابات المعتمدة من HR@kas.sa.',
    icon: Send,
    emoji: '',
    href: 'reem-hr-emails',
    category: 'hr',
    categoryLabel: 'شؤون الموظفين • المراسلات الرسمية',
    smaccCode: 'HR-21',
    metricBadge: 'HR@kas.sa'
  },

  // ============================================================================
  // 5. Governance, Tenders & Executive (الحوكمة والمنافسات والإدارة العليا)
  // ============================================================================
  {
    id: 'dashboard',
    titleKey: 'dashboard',
    defaultTitle: '١. لوحة المؤشرات التشغيلية للقسم',
    subKey: 'dashboardSub',
    defaultSubtitle: 'مؤشرات الأداء التشغيلية والمالية وملخص العقود والحركات اليومية للقسم المعتمد.',
    icon: LayoutDashboard,
    emoji: '',
    href: 'dashboard',
    category: 'governance',
    categoryLabel: 'القيادة • المؤشرات اليومية',
    smaccCode: 'GOV-01',
    metricBadge: 'الرئيسية'
  },
  {
    id: 'kas-suite',
    titleKey: 'kas-suite',
    defaultTitle: '٢. منظومة شركة كاس للتجارة والمنافسات المستقلة (اعتماد)',
    subKey: 'kasSuiteSub',
    defaultSubtitle: 'نظام تجاري مستقل لشركة كاس: المنافسات الحكومية، المشتريات والموردين، أوامر الصرف، وفوترة ZATCA.',
    icon: Briefcase,
    emoji: '',
    href: 'kas-suite',
    category: 'governance',
    categoryLabel: 'شركة كاس للتجارة • نظام مستقل',
    smaccCode: 'KAS-01',
    metricBadge: 'شركة كاس للتجارة'
  },
  {
    id: 'tenders-boq',
    titleKey: 'tenders-boq',
    defaultTitle: '٣. تسعير المنافسات وجداول الكميات (BOQ) — شركة كاس للتجارة',
    subKey: 'tendersBoqSub',
    defaultSubtitle: 'تحليل بنود المناقصات الحكومية والتوريدات التجارية، احتساب التكاليف المباشرة، وهوامش الربح.',
    icon: FileText,
    emoji: '',
    href: 'tenders-boq',
    category: 'governance',
    categoryLabel: 'شركة كاس للتجارة • جداول الكميات',
    smaccCode: 'KAS-02',
    metricBadge: 'تسعير BOQ'
  },
  {
    id: 'kas-exact-sheets',
    titleKey: 'kas-exact-sheets',
    defaultTitle: '٣-ب. قسم جداول ومصنفات كاس المطابقة للأصل بالملي (شهر 11 — النسخ 1..4 والمؤسسات)',
    subKey: 'kasExactSheetsSub',
    defaultSubtitle: 'قسم مستقل مطابق 100% لملفات إكسيل كاس (شهر11 نسخة 1..4.xlsm وورقة المؤسسات) مع التصدير والنسخ بنفس الشكل والمزامنة اللحظية.',
    icon: FileText,
    emoji: '',
    href: 'kas-exact-sheets',
    category: 'governance',
    categoryLabel: 'شركة كاس للتجارة • قسم مستقل مطابق للأصل',
    smaccCode: 'KAS-XLSM',
    metricBadge: 'طبق الأصل بالملي'
  },
  {
    id: 'boq-analytics',
    titleKey: 'boq-analytics',
    defaultTitle: '٣-ج. تحليلات ومؤشرات وتقارير شركة كاس للتجارة (KAS)',
    subKey: 'kasAnalyticsSub',
    defaultSubtitle: 'مؤشرات الربحية، تحليل منافسات اعتماد، وتقارير أداء وعطاءات شركة كاس للتجارة والمنافسات.',
    icon: TrendingUp,
    emoji: '',
    href: 'boq-analytics',
    category: 'governance',
    categoryLabel: 'شركة كاس للتجارة • التقارير والمؤشرات',
    smaccCode: 'KAS-KPI',
    metricBadge: 'تقارير كاس'
  },
  {
    id: 'group-command-center',
    titleKey: 'group-command-center',
    defaultTitle: '٤. مركز قيادة المجموعة والحوكمة المركزية',
    subKey: 'groupCommandCenterSub',
    defaultSubtitle: 'الرقابة الموحدة على شركات المجموعة، مقارنة الإيرادات، ومؤشرات الالتزام.',
    icon: Building2,
    emoji: '',
    href: 'group-command-center',
    category: 'governance',
    categoryLabel: 'الإدارة العليا • الحوكمة',
    smaccCode: 'GOV-02',
    metricBadge: 'إشراف مركزي'
  },
  {
    id: 'company-selector',
    titleKey: 'company-selector',
    defaultTitle: '٥. بوابة الكيانات والشركات التابعة',
    subKey: 'companySelectorSub',
    defaultSubtitle: 'استعراض الكيانات القانونية الخمسة للمجموعة وإعدادات العزل المؤسسي.',
    icon: SlidersHorizontal,
    emoji: '',
    href: 'company-selector',
    category: 'governance',
    categoryLabel: 'الإدارة العليا • الكيانات',
    smaccCode: 'GOV-03',
    metricBadge: '5 كيانات'
  },
  {
    id: 'hospitality',
    titleKey: 'hospitality',
    defaultTitle: 'إدارة الضيافة وطلبات المكاتب والكوفي',
    subKey: 'hospitalitySub',
    defaultSubtitle: 'إدارة منيو الضيافة، تابلتات الزوار والبار والمطبخ والتوصيل، رموز QR، الأماكن، والتقارير الشهرية.',
    icon: Coffee,
    emoji: '',
    href: 'hospitality',
    category: 'governance',
    categoryLabel: 'الخدمات المؤسسية • إدارة الضيافة',
    smaccCode: 'HOSP-01',
    metricBadge: 'منظومة الضيافة'
  },
  {
    id: 'reports',
    titleKey: 'reports',
    defaultTitle: '٦. مركز التقارير الإدارية والمالية الشامل',
    subKey: 'reportsSub',
    defaultSubtitle: 'استخراج تقارير الأداء المالي، معدلات وصول العمالة، ونسب الربحية.',
    icon: TrendingUp,
    emoji: '',
    href: 'reports',
    category: 'governance',
    categoryLabel: 'التقارير • التحليل المالي',
    smaccCode: 'GOV-04',
    metricBadge: 'تقارير رسمية'
  },

  // ============================================================================
  // 6. Security, Compliance & System Settings (الأمان والامتثال والإعدادات)
  // ============================================================================
  {
    id: 'users',
    titleKey: 'users',
    defaultTitle: '١. إدارة الهوية وصلاحيات الأقسام (IAM)',
    subKey: 'usersSub',
    defaultSubtitle: 'إدارة حسابات الموظفين، عزل الصلاحيات حسب الشركة والقسم، والمصادقة الثنائية.',
    icon: UserCog,
    emoji: '',
    href: 'users',
    category: 'tech',
    categoryLabel: 'الأمان • صلاحيات الأقسام',
    smaccCode: 'SEC-01',
    metricBadge: 'RBAC & IAM'
  },
  {
    id: 'activity-log',
    titleKey: 'activity-log',
    defaultTitle: '٢. سجل التدقيق والعمليات الأمنية (Audit Log)',
    subKey: 'activityLogSub',
    defaultSubtitle: 'تتبع كافة الحركات التشغيلية والمالية مع توثيق المستخدم والوقت والفرع.',
    icon: Clock,
    emoji: '',
    href: 'activity-log',
    category: 'tech',
    categoryLabel: 'الأمان • سجل الرقابة',
    smaccCode: 'SEC-02',
    metricBadge: 'Audit Trail'
  },
  {
    id: 'legal-compliance',
    titleKey: 'legal-compliance',
    defaultTitle: '٣. الامتثال القانوني والتواقيع الرقمية',
    subKey: 'legalComplianceSub',
    defaultSubtitle: 'سياسات استخدام النظام المخصصة لكل قسم، التواقيع الإلكترونية، وإقرارات عدم الإفصاح.',
    icon: Scale,
    emoji: '',
    href: 'legal-compliance',
    category: 'tech',
    categoryLabel: 'الحوكمة • الامتثال القانوني',
    smaccCode: 'SEC-03',
    metricBadge: 'أنظمة KSA'
  },
  {
    id: 'branch-communication',
    titleKey: 'branch-communication',
    defaultTitle: '٤. مركز التعاميم ومراسلات الفروع',
    subKey: 'branchCommunicationSub',
    defaultSubtitle: 'التواصل الإداري الرسمي والتعاميم المعتمدة بين الإدارة العامة والفروع.',
    icon: Radio,
    emoji: '',
    href: 'branch-communication',
    category: 'tech',
    categoryLabel: 'الاتصال الداخلي • الفروع',
    smaccCode: 'SYS-01',
    metricBadge: 'تعاميم داخلية'
  },
  {
    id: 'group-dispatch',
    titleKey: 'group-dispatch',
    defaultTitle: '٥. المناقلة والترحيل بين شركات المجموعة',
    subKey: 'groupDispatchSub',
    defaultSubtitle: 'نقل وتوزيع السير الذاتية والطلبات بين كيانات المجموعة المعتمدة.',
    icon: FolderSync,
    emoji: '',
    href: 'group-dispatch',
    category: 'tech',
    categoryLabel: 'العمليات البينية • المجموعة',
    smaccCode: 'SYS-02',
    metricBadge: 'مزامنة داخلية'
  },
  {
    id: 'microsoft-center',
    titleKey: 'microsoft-center',
    defaultTitle: '٦. التكامل السحابي مع Microsoft 365',
    subKey: 'microsoftCenterSub',
    defaultSubtitle: 'الربط مع البريد الرسمي Outlook وتقويم الاجتماعات وأرشفة العقود.',
    icon: Cloud,
    emoji: '',
    href: 'microsoft-center',
    category: 'tech',
    categoryLabel: 'التكامل السحابي • M365',
    smaccCode: 'SYS-03',
    metricBadge: 'Azure & M365'
  },
  {
    id: 'gov-integrations',
    titleKey: 'gov-integrations',
    defaultTitle: '٧. مركز التكامل والربط الحكومي الموحد',
    subKey: 'govIntegrationsSub',
    defaultSubtitle: 'جاهزية الربط مع مساند وZATCA وقوى ومدد والتأمينات وأبشر وإنجاز، فاحص التوافق وسجل المزامنة.',
    icon: ShieldCheck,
    emoji: '',
    href: 'gov-integrations',
    category: 'governance',
    categoryLabel: 'الحوكمة • الربط الحكومي',
    smaccCode: 'GOV-05',
    metricBadge: 'تكامل حكومي موحد'
  },
  {
    id: 'data-import',
    titleKey: 'data-import',
    defaultTitle: '٧. معالج استيراد البيانات (Excel / CSV)',
    subKey: 'dataImportSub',
    defaultSubtitle: 'استيراد وترحيل البيانات المحاسبية والسير الذاتية والعقود من ملفات Excel.',
    icon: UploadCloud,
    emoji: '',
    href: 'data-import',
    category: 'tech',
    categoryLabel: 'أدوات النظام • الاستيراد',
    smaccCode: 'SYS-04',
    metricBadge: 'Excel / CSV'
  },
  {
    id: 'master-constants',
    titleKey: 'master-constants',
    defaultTitle: '٨. الثوابت والترميزات القياسية للنظام',
    subKey: 'masterConstantsSub',
    defaultSubtitle: 'إدارة الجنسيات، المهن، المطارات، والبنوك المعتمدة في النظام.',
    icon: Settings,
    emoji: '',
    href: 'master-constants',
    category: 'tech',
    categoryLabel: 'إعدادات النظام • الثوابت',
    smaccCode: 'SYS-05',
    metricBadge: '7 قوائم ترميز'
  },
  {
    id: 'settings',
    titleKey: 'settings',
    defaultTitle: '٩. إعدادات المنشأة والأمان والنسخ الاحتياطي',
    subKey: 'settingsSub',
    defaultSubtitle: 'ضبط بيانات السجل التجاري، الرقم الضريبي، سياسات الأمان، والنسخ الاحتياطي.',
    icon: Sliders,
    emoji: '',
    href: 'settings',
    category: 'tech',
    categoryLabel: 'إعدادات المنظومة',
    smaccCode: 'SYS-06',
    metricBadge: 'إعدادات عامة'
  },
  {
    id: 'module-visibility',
    titleKey: 'module-visibility',
    defaultTitle: '١٠. تخصيص وإظهار وإخفاء الأقسام لكل موظف',
    subKey: 'moduleVisibilitySub',
    defaultSubtitle: 'لوحة تحكم م. عبدالرحمن لتخصيص ظهور وإخفاء الأقسام والصفحات لكل موظف أو قسم أو شركة.',
    icon: Sliders,
    emoji: '',
    href: 'module-visibility',
    category: 'tech',
    categoryLabel: 'الحوكمة • تخصيص الأقسام للموظفين',
    smaccCode: 'SEC-04',
    metricBadge: 'تخصيص الصلاحيات'
  }
];

interface CategoryMeta {
  id: string;
  label: string;
  emoji: string;
  cellBg: string;
  cellHover: string;
  titleColor: string;
  subColor: string;
  iconBg: string;
  iconColor: string;
  categoryTagBg: string;
  categoryTagColor: string;
  metricTagBg: string;
  metricTagColor: string;
  footerBorder: string;
  actionColor: string;
  activePillBg: string;
  activePillText: string;
  isDark?: boolean;
}

/**
 * Strict Adherence to Original Institutional Theme:
 * Primary Ink (#141414), Warm Cream Canvas (#f3f3f3), Pure White Cards (#ffffff),
 * Champagne Gold Accents (#141414 / #f3f3f3), Hairline Borders (#e0e0e0).
 */
interface AppIconPalette {
  squircle: string;
  action: string;
  tag: string;
}

function getAppIconPalette(categoryLabel: string): AppIconPalette {
  const label = categoryLabel || '';
  if (label.includes('العهد') || label.includes('سلف') || label.includes('أصول')) {
    return {
      squircle:
        'bg-[#f3f3f3] group-hover:bg-[#707070] text-[#707070] group-hover:text-[#ffffff] border-[#e0e0e0] group-hover:border-[#707070]',
      action: 'text-[#707070]',
      tag: 'bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0]',
    };
  }
  if (label.includes('الدوام') || label.includes('حضور') || label.includes('مشتريات')) {
    return {
      squircle:
        'bg-[#ffffff] group-hover:bg-[#707070] text-[#707070] group-hover:text-[#ffffff] border-[#e0e0e0] group-hover:border-[#707070]',
      action: 'text-[#707070]',
      tag: 'bg-[#ffffff] text-[#262626] border border-[#e0e0e0]',
    };
  }
  if (label.includes('الذاتية') || label.includes('خدمة') || label.includes('التقارير')) {
    return {
      squircle:
        'bg-[#f3f3f3] group-hover:bg-[#707070] text-[#707070] group-hover:text-[#ffffff] border-[#e0e0e0] group-hover:border-[#707070]',
      action: 'text-[#707070]',
      tag: 'bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0]',
    };
  }
  if (label.includes('الربط') || label.includes('التكامل') || label.includes('تقن')) {
    return {
      squircle:
        'bg-[#f3f3f3] group-hover:bg-[#262626] text-[#262626] group-hover:text-[#ffffff] border-[#e0e0e0] group-hover:border-[#262626]',
      action: 'text-[#262626]',
      tag: 'bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0]',
    };
  }
  if (label.includes('الحوكمة') || label.includes('الامتثال') || label.includes('الأمان')) {
    return {
      squircle:
        'bg-[#f3f3f3] group-hover:bg-[#707070] text-[#707070] group-hover:text-[#ffffff] border-[#e0e0e0] group-hover:border-[#707070]',
      action: 'text-[#707070]',
      tag: 'bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0]',
    };
  }
  if (label.includes('المال') || label.includes('المحاسب') || label.includes('خزينة')) {
    return {
      squircle:
        'bg-[#f3f3f3] group-hover:bg-[#707070] text-[#707070] group-hover:text-[#ffffff] border-[#e0e0e0] group-hover:border-[#707070]',
      action: 'text-[#707070]',
      tag: 'bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0]',
    };
  }
  if (label.includes('مبيعات') || label.includes('عملاء') || label.includes('إيواء')) {
    return {
      squircle:
        'bg-[#ffffff] group-hover:bg-[#707070] text-[#707070] group-hover:text-[#ffffff] border-[#e0e0e0] group-hover:border-[#707070]',
      action: 'text-[#707070]',
      tag: 'bg-[#ffffff] text-[#707070] border border-[#e0e0e0]',
    };
  }
  if (label.includes('الموارد') || label.includes('الرواتب') || label.includes('موظف')) {
    return {
      squircle:
        'bg-[#f3f3f3] group-hover:bg-[#707070] text-[#707070] group-hover:text-[#ffffff] border-[#e0e0e0] group-hover:border-[#707070]',
      action: 'text-[#707070]',
      tag: 'bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0]',
    };
  }
  return {
    squircle:
      'bg-[#f3f3f3] group-hover:bg-[#262626] text-[#262626] group-hover:text-[#ffffff] border-[#e0e0e0] group-hover:border-[#262626]',
    action: 'text-[#262626]',
    tag: 'bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0]',
  };
}

const CATEGORY_STYLES: Record<string, CategoryMeta> = {
  finance: {
    id: 'finance',
    label: 'الإدارة المالية والمحاسبة',
    emoji: '',
    cellBg: 'bg-[#ffffff]',
    cellHover: 'hover:bg-[#ffffff]',
    titleColor: 'text-[#141414]',
    subColor: 'text-[#707070]',
    iconBg: 'bg-[#f3f3f3]',
    iconColor: 'text-[#141414]',
    categoryTagBg: 'bg-[#f3f3f3]',
    categoryTagColor: 'text-[#141414]',
    metricTagBg: 'bg-[#f3f3f3]',
    metricTagColor: 'text-[#141414]',
    footerBorder: 'border-[#f0f0f0]',
    actionColor: 'text-[#141414]',
    activePillBg: 'bg-[#141414] border-[#141414]',
    activePillText: 'text-[#ffffff]'
  },
  operations: {
    id: 'operations',
    label: 'العمليات والاستقدام والإيواء',
    emoji: '',
    cellBg: 'bg-[#ffffff]',
    cellHover: 'hover:bg-[#ffffff]',
    titleColor: 'text-[#141414]',
    subColor: 'text-[#707070]',
    iconBg: 'bg-[#f3f3f3]',
    iconColor: 'text-[#141414]',
    categoryTagBg: 'bg-[#f3f3f3]',
    categoryTagColor: 'text-[#141414]',
    metricTagBg: 'bg-[#f3f3f3]',
    metricTagColor: 'text-[#141414]',
    footerBorder: 'border-[#f0f0f0]',
    actionColor: 'text-[#141414]',
    activePillBg: 'bg-[#141414] border-[#141414]',
    activePillText: 'text-[#ffffff]'
  },
  logistics: {
    id: 'logistics',
    label: 'قسم الحركة واللوجستيات والأسطول',
    emoji: '',
    cellBg: 'bg-[#ffffff]',
    cellHover: 'hover:bg-[#ffffff]',
    titleColor: 'text-[#141414]',
    subColor: 'text-[#707070]',
    iconBg: 'bg-[#f3f3f3]',
    iconColor: 'text-[#141414]',
    categoryTagBg: 'bg-[#f3f3f3]',
    categoryTagColor: 'text-[#141414]',
    metricTagBg: 'bg-[#f3f3f3]',
    metricTagColor: 'text-[#141414]',
    footerBorder: 'border-[#f0f0f0]',
    actionColor: 'text-[#141414]',
    activePillBg: 'bg-[#141414] border-[#141414]',
    activePillText: 'text-[#ffffff]'
  },
  crm: {
    id: 'crm',
    label: 'خدمة العملاء والمبيعات',
    emoji: '',
    cellBg: 'bg-[#ffffff]',
    cellHover: 'hover:bg-[#ffffff]',
    titleColor: 'text-[#141414]',
    subColor: 'text-[#707070]',
    iconBg: 'bg-[#f3f3f3]',
    iconColor: 'text-[#141414]',
    categoryTagBg: 'bg-[#f3f3f3]',
    categoryTagColor: 'text-[#141414]',
    metricTagBg: 'bg-[#f3f3f3]',
    metricTagColor: 'text-[#141414]',
    footerBorder: 'border-[#f0f0f0]',
    actionColor: 'text-[#141414]',
    activePillBg: 'bg-[#141414] border-[#141414]',
    activePillText: 'text-[#ffffff]'
  },
  hr: {
    id: 'hr',
    label: 'الموارد البشرية والوكلاء',
    emoji: '',
    cellBg: 'bg-[#ffffff]',
    cellHover: 'hover:bg-[#ffffff]',
    titleColor: 'text-[#141414]',
    subColor: 'text-[#707070]',
    iconBg: 'bg-[#f3f3f3]',
    iconColor: 'text-[#141414]',
    categoryTagBg: 'bg-[#f3f3f3]',
    categoryTagColor: 'text-[#141414]',
    metricTagBg: 'bg-[#f3f3f3]',
    metricTagColor: 'text-[#141414]',
    footerBorder: 'border-[#f0f0f0]',
    actionColor: 'text-[#141414]',
    activePillBg: 'bg-[#141414] border-[#141414]',
    activePillText: 'text-[#ffffff]'
  },
  governance: {
    id: 'governance',
    label: 'القيادة والمنافسات والحوكمة',
    emoji: '',
    cellBg: 'bg-[#ffffff]',
    cellHover: 'hover:bg-[#ffffff]',
    titleColor: 'text-[#141414]',
    subColor: 'text-[#707070]',
    iconBg: 'bg-[#f3f3f3]',
    iconColor: 'text-[#141414]',
    categoryTagBg: 'bg-[#f3f3f3]',
    categoryTagColor: 'text-[#141414]',
    metricTagBg: 'bg-[#f3f3f3]',
    metricTagColor: 'text-[#141414]',
    footerBorder: 'border-[#f0f0f0]',
    actionColor: 'text-[#141414]',
    activePillBg: 'bg-[#141414] border-[#141414]',
    activePillText: 'text-[#ffffff]'
  },
  tech: {
    id: 'tech',
    label: 'الأمان والامتثال والإعدادات',
    emoji: '',
    cellBg: 'bg-[#ffffff]',
    cellHover: 'hover:bg-[#ffffff]',
    titleColor: 'text-[#141414]',
    subColor: 'text-[#707070]',
    iconBg: 'bg-[#f3f3f3]',
    iconColor: 'text-[#141414]',
    categoryTagBg: 'bg-[#f3f3f3]',
    categoryTagColor: 'text-[#141414]',
    metricTagBg: 'bg-[#f3f3f3]',
    metricTagColor: 'text-[#141414]',
    footerBorder: 'border-[#f0f0f0]',
    actionColor: 'text-[#141414]',
    activePillBg: 'bg-[#141414] border-[#141414]',
    activePillText: 'text-[#ffffff]'
  }
};

const CATEGORIES = [
  { id: 'all', label: 'كافة الوحدات المصرحة للقسم', emoji: '' },
  { id: 'finance', label: 'الإدارة المالية والمحاسبة', emoji: '' },
  { id: 'operations', label: 'العمليات والاستقدام والإيواء', emoji: '' },
  { id: 'logistics', label: 'الحركة واللوجستيات والأسطول', emoji: '' },
  { id: 'crm', label: 'العملاء والشكاوى (CRM)', emoji: '' },
  { id: 'hr', label: 'الموارد البشرية والوكلاء', emoji: '' },
  { id: 'governance', label: 'الحوكمة والمنافسات', emoji: '' },
  { id: 'tech', label: 'الأمان والإعدادات', emoji: '' },
];

export const AppLauncherPage: React.FC<AppLauncherPageProps> = ({ onSelectApp }) => {
  const { t } = useLanguage();
  const { activeCompany } = useCompany();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');

  const currentUser = authService.getCurrentUser();
  const isGroupAdmin = authService.isAdmin(currentUser);
  const [sessionStamp, setSessionStamp] = useState<SessionAttendanceStamp | null>(() =>
    getSessionCheckInStamp(currentUser)
  );

  useEffect(() => {
    const refreshStamp = () => {
      setSessionStamp(getSessionCheckInStamp(authService.getCurrentUser()));
    };
    refreshStamp();
    window.addEventListener('erp-attendance-session-updated', refreshStamp);
    window.addEventListener('erp-data-updated', refreshStamp);
    return () => {
      window.removeEventListener('erp-attendance-session-updated', refreshStamp);
      window.removeEventListener('erp-data-updated', refreshStamp);
    };
  }, []);
  const resolvedScope = useMemo(
    () =>
      resolveDepartmentAndCompany(
        currentUser?.email || currentUser?.username || '',
        currentUser?.role,
        currentUser?.company_id,
        currentUser?.department_id
      ),
    [currentUser]
  );

  const currentDeptMeta =
    CORPORATE_DEPARTMENTS[resolvedScope.departmentId as DepartmentId] ||
    CORPORATE_DEPARTMENTS.executive;

  // Enforce strict department + company isolation (and two-way KAS Trading boundary) on the App Launcher tiles
  const { isHrefBlocked, grantedHrefs } = useModuleVisibility();
  const activeCompanyUpper = String(activeCompany?.id || resolvedScope.companyId || '').toUpperCase();
  const authorizedApps = useMemo(() => {
    const kasOnlyHrefs = new Set([
      'kas-suite',
      'kas-portal',
      'kas-standalone',
      'kas-company',
      'kas-car-showroom',
      'kas-imal',
      'kas-commercial',
      'kas-exact-sheets',
      'kas-replica-tables',
      'kas-warehouse',
      'kas-wms',
      'warehouse-wms',
      'tenders-boq',
      'tenders',
      'boq',
      'kas-tenders',
      'boq-analytics',
      'kas-etmad',
      'kas-etmad-cloud',
      'etmad-cloud',
      'etmad',
    ]);
    const recOnlyHrefs = new Set([
      'contract-management-system',
      'active-contracts-report',
      'recruitment-contracts',
      'create-contract',
      'current-contracts',
      'orders',
      'new-orders',
      'ingaz',
      'musaned-sync',
      'musaned-master-plan',
      'musaned-escrow',
      'suppliers-agents',
      'sponsorship-transfer',
      'trial-period-90',
      'travel',
      'fleet-movement',
      'arrival-matrix',
      'ansam-intercity',
      'amyal-tickets',
      'fleet-vehicles',
      'rent-contracts',
      'create-rent',
      'rent-packages',
      'ats-pipeline',
      'transactions-followup',
      'cvs-recruitment',
      'cvs-rental',
      'create-cv',
      'offices',
      'external-offices',
      'foreign-agency-portal',
      'agent-accounts',
      'shelter-suite',
      'shelter',
      'create-shelter',
    ]);
    const baseAllowed = ALL_SYSTEM_APPS.filter((app) => {
      if (activeCompanyUpper !== 'KAS' && kasOnlyHrefs.has(app.href)) return false;
      if (activeCompanyUpper === 'KAS' && recOnlyHrefs.has(app.href)) return false;
      return authService.isTabAuthorizedForUser(currentUser, app.href) && !isHrefBlocked(app.href);
    });

    const coveredHrefs = new Set(baseAllowed.map((a) => a.href));
    const dynamicGrantedTiles: AppTile[] = [];
    const mapSectionCategory = (sectionId: string): AppTile['category'] => {
      if (sectionId.includes('finance')) return 'finance';
      if (sectionId.includes('hr')) return 'hr';
      if (sectionId.includes('crm')) return 'crm';
      if (sectionId.includes('logistics')) return 'logistics';
      if (sectionId.includes('executive') || sectionId.includes('tenders')) return 'governance';
      return 'operations';
    };

    for (const section of SIDEBAR_MENU) {
      for (const leaf of section.children || []) {
        if (!leaf.href || coveredHrefs.has(leaf.href)) continue;
        if (!grantedHrefs.has(leaf.href)) continue;
        if (activeCompanyUpper !== 'KAS' && kasOnlyHrefs.has(leaf.href)) continue;
        if (activeCompanyUpper === 'KAS' && recOnlyHrefs.has(leaf.href)) continue;
        if (!authService.isTabAuthorizedForUser(currentUser, leaf.href) || isHrefBlocked(leaf.href)) {
          continue;
        }
        coveredHrefs.add(leaf.href);
        dynamicGrantedTiles.push({
          id: `granted-${leaf.id}`,
          titleKey: leaf.href,
          defaultTitle: leaf.title,
          subKey: `${leaf.href}Sub`,
          defaultSubtitle: `وحدة مصرح بها لحسابك ضمن (${section.title}).`,
          icon: leaf.href === 'hospitality' ? Coffee : Layers,
          emoji: '',
          href: leaf.href,
          category: mapSectionCategory(section.id),
          categoryLabel: `${section.title} • صلاحية ممنوحة`,
          smaccCode: `GRT-${dynamicGrantedTiles.length + 1}`,
          metricBadge: leaf.badge !== undefined ? String(leaf.badge) : 'صلاحية مخصصة',
        });
      }
    }

    return [...baseAllowed, ...dynamicGrantedTiles];
  }, [currentUser, isHrefBlocked, grantedHrefs, activeCompanyUpper]);

  const filteredApps = useMemo(() => {
    return authorizedApps.filter((app) => {
      const title = t(app.titleKey, app.defaultTitle);
      const subtitle = t(app.subKey, app.defaultSubtitle);
      const categoryMatch = selectedCategory === 'all' || app.category === selectedCategory;
      const searchMatch =
        !search ||
        title.toLowerCase().includes(search.toLowerCase()) ||
        subtitle.toLowerCase().includes(search.toLowerCase()) ||
        app.categoryLabel.toLowerCase().includes(search.toLowerCase()) ||
        app.smaccCode.toLowerCase().includes(search.toLowerCase());

      return categoryMatch && searchMatch;
    });
  }, [authorizedApps, search, selectedCategory, t]);

  const countsByCategory = useMemo(() => {
    const counts: Record<string, number> = { all: authorizedApps.length };
    authorizedApps.forEach((app) => {
      counts[app.category] = (counts[app.category] || 0) + 1;
    });
    return counts;
  }, [authorizedApps]);

  const isKasTradeStandalone = resolvedScope.companyId.toUpperCase() === 'KAS';

  const visibleCategories = useMemo(() => {
    return CATEGORIES.filter((cat) => cat.id === 'all' || (countsByCategory[cat.id] || 0) > 0).map(
      (cat) => {
        if (!isKasTradeStandalone) return cat;
        if (cat.id === 'crm') return { ...cat, label: 'المبيعات والمعارض التجارية' };
        if (cat.id === 'governance') return { ...cat, label: 'المنافسات والمشتريات (اعتماد)' };
        if (cat.id === 'hr') return { ...cat, label: 'الخدمة الذاتية للموظف' };
        return cat;
      }
    );
  }, [countsByCategory, isKasTradeStandalone]);

  return (
    <main
      dir="rtl"
      className="min-h-screen min-h-[100dvh] w-full bg-[#ffffff] text-[#141414] flex flex-col font-sans"
    >
      {/* Top Institutional Header */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-[#f0f0f0] px-4 sm:px-8 lg:px-12 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <EmployeePhotoAvatar
            name={currentUser?.full_name || 'موظف معتمد'}
            role={currentUser?.role || currentDeptMeta.nameAr}
            email={currentUser?.email}
            departmentId={currentDeptMeta.id}
            avatarUrl={currentUser?.avatar_url}
            size="md"
            status="verified"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm sm:text-base text-[#141414] font-display leading-tight">
                {currentUser?.full_name || 'موظف معتمد'}
              </span>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                {isKasTradeStandalone ? currentUser?.role || 'منظومة كاس التجارية المستقلة' : currentDeptMeta.nameAr}
              </span>
            </div>
            <div className="text-[11px] text-[#707070] font-medium truncate mt-0.5">
              {isKasTradeStandalone
                ? 'شركة كاس للتجارة والمنافسات (KAS — نظام تجاري مستقل)'
                : `${activeCompany.name} (${resolvedScope.companyId})`}{' '}
              • {authorizedApps.length} بطاقة ووحدة مصرحة لصلاحياتك
            </div>
          </div>
        </div>

        {/* Search Bar & Primary Actions */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap max-w-full">
          <div className="relative flex items-center max-w-full">
            <Search className="w-4 h-4 text-[#707070] absolute right-3 pointer-events-none" data-colored-icon="true" />
            <input
              type="text"
              aria-label="ابحث في بطاقات صلاحياتك"
              placeholder={t('searchAppPlaceholder', 'ابحث في بطاقات صلاحياتك...')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-full pr-9 pl-4 py-1.5 text-xs text-[#141414] placeholder-[#707070] outline-none w-32 sm:w-64 max-w-full focus:border-[#141414] focus:bg-[#ffffff] transition-all"
            />
          </div>

          <button
            type="button"
            data-slot="launcher-biometric-badge-btn"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('alsulaim-open-attendance-gate', {
                  detail: { mode: sessionStamp ? 'BADGE_VIEW' : 'CHECK_IN' },
                })
              )
            }
            className="bg-[#f3f3f3] hover:bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0] flex items-center gap-1.5 text-xs px-3 py-2 rounded-full font-bold min-h-[36px] transition-all cursor-pointer"
            title="عرض بطاقة الباركود الوظيفي وحالة البصمة للجلسة"
          >
            <Fingerprint className="w-3.5 h-3.5 shrink-0 text-[#707070]" data-colored-icon="true" />
            <span className="hidden lg:inline">
              {sessionStamp
                ? `بصمة الدخول: ${sessionStamp.checkInTime} • الباركود`
                : 'بصمة الحضور والباركود'}
            </span>
          </button>

          <button
            type="button"
            className="bg-[#141414] hover:bg-[#262626] text-[#ffffff] border border-[#141414] flex items-center gap-1.5 text-xs px-4 py-2 rounded-full font-bold min-h-[36px] transition-all cursor-pointer"
            onClick={() =>
              onSelectApp(
                currentUser?.default_tab || currentDeptMeta.defaultTab,
                currentUser?.default_tab_title || currentDeptMeta.defaultTabTitle
              )
            }
          >
            <LayoutDashboard className="w-3.5 h-3.5 text-[#ffffff]" data-colored-icon="true" />
            <span className="hidden md:inline">فتح شاشة القسم الرئيسية</span>
            <span className="md:hidden">شاشة القسم</span>
          </button>

          <button
            type="button"
            data-slot="launcher-logout-btn"
            onClick={() => onSelectApp('logout', 'تسجيل الخروج')}
            className="bg-[#f3f3f3] hover:bg-[#f3f3f3] text-[#262626] border border-[#e0e0e0] flex items-center gap-1.5 text-xs px-3.5 py-2 rounded-full font-bold min-h-[36px] transition-all cursor-pointer"
            title="تسجيل الخروج وتوثيق بصمة الانصراف بالكاميرا أو الباركود"
          >
            <LogOut className="w-3.5 h-3.5 text-[#262626]" data-colored-icon="true" />
            <span className="hidden sm:inline">تسجيل الخروج</span>
          </button>
        </div>
      </header>

      {/* Simple Professional Animated Welcome Header */}
      <div className="bg-[#ffffff] text-[#141414] border-b border-[#f0f0f0] px-4 sm:px-8 lg:px-12 py-4">
        <div className="flex items-center justify-between gap-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
          <div className="flex items-center gap-3.5">
            <div className="relative flex items-center justify-center">
              <span
                aria-hidden="true"
                className="absolute -inset-1 rounded-full border border-[#141414]/15 animate-pulse"
              />
              <EmployeePhotoAvatar
                name={currentUser?.full_name || 'الشيخ خالد بن عبدالعزيز السليم'}
                role={currentUser?.role || currentDeptMeta.nameAr}
                email={currentUser?.email}
                departmentId={currentDeptMeta.id}
                avatarUrl={currentUser?.avatar_url}
                size="lg"
                status="verified"
              />
            </div>
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-[#707070]">مرحباً بعودتك</div>
              <h1 className="font-bold text-base sm:text-lg text-[#141414] leading-tight m-0">
                {currentUser?.full_name || 'الشيخ خالد بن عبدالعزيز السليم'}
              </h1>
              <div className="text-xs font-medium text-[#707070]">
                {currentUser?.role || currentDeptMeta.nameAr}
              </div>
            </div>
          </div>

          <span className="hidden sm:inline-flex text-xs font-bold px-3.5 py-1.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414]">
            {isGroupAdmin ? 'الإدارة العليا الشاملة' : currentDeptMeta.nameAr}
          </span>
        </div>
      </div>

      {/* Explorer Content Container */}
      <div className="w-full px-4 sm:px-8 lg:px-12 py-6 sm:py-8 flex-1 space-y-6">
        {/* Category Filter Pills */}
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin" tabIndex={0} role="region" aria-label="تصنيفات الوحدات">
          {visibleCategories.map((cat) => {
            const isActive = selectedCategory === cat.id;
            const count = countsByCategory[cat.id] || 0;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all border cursor-pointer ${
                  isActive
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#ffffff] text-[#141414] border-[#e0e0e0] hover:bg-[#f3f3f3]'
                }`}
              >
                <span>{cat.label}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${
                    isActive ? 'bg-[#ffffff]/20 text-[#ffffff]' : 'bg-[#f3f3f3] text-[#141414]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Seamless Institutional Bento Grid */}
        <div
          key={selectedCategory}
          className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 gap-4 erp-stagger-grid"
        >
          {filteredApps.map((app) => {
            const title = t(app.titleKey, app.defaultTitle);
            const subtitle = t(app.subKey, app.defaultSubtitle);
            const Icon = app.icon;
            const style = CATEGORY_STYLES[app.category] || CATEGORY_STYLES.operations;

            return (
              <div
                key={app.id}
                onClick={() => onSelectApp(app.href, title)}
                className={`erp-launcher-tile p-5 sm:p-6 rounded-[24px] border border-[#e0e0e0] hover:border-[#141414] flex flex-col justify-between cursor-pointer group relative min-h-[210px] ${style.cellBg} ${style.cellHover}`}
              >
                <div className="space-y-3.5">
                  {/* Top Badges & Crisp Module Squircle Icon Row */}
                  <div className="flex items-center justify-between gap-2">
                    <div
                      data-colored-icon="true"
                      className={`erp-launcher-icon w-11 h-11 rounded-[14px] border flex items-center justify-center shrink-0 ${getAppIconPalette(app.categoryLabel).squircle}`}
                    >
                      <Icon className="w-5 h-5" strokeWidth={1.85} data-colored-icon="true" />
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      <span className="text-[10px] px-2 py-0.5 rounded-md font-mono font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                        {app.smaccCode}
                      </span>
                      {app.metricBadge && (
                        <span
                          className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold font-mono ${style.metricTagBg} ${style.metricTagColor}`}
                        >
                          {app.metricBadge}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Title & Description */}
                  <div>
                    <div className="flex items-center gap-2 mb-1.5">
                      <span
                        className={`text-[9.5px] px-2 py-0.5 rounded-md font-bold tracking-wider ${getAppIconPalette(app.categoryLabel).tag}`}
                      >
                        {app.categoryLabel}
                      </span>
                    </div>
                    <h2
                      className={`text-sm sm:text-base font-bold font-display mb-1.5 leading-snug line-clamp-1 ${style.titleColor}`}
                    >
                      {title}
                    </h2>
                    <p className={`text-xs leading-relaxed line-clamp-2 ${style.subColor}`}>
                      {subtitle}
                    </p>
                  </div>
                </div>

                {/* Card Action Footer */}
                <div
                  className={`pt-3 mt-3 border-t flex items-center justify-between text-xs font-bold ${style.footerBorder}`}
                >
                  <span className={`inline-flex items-center gap-1.5 transition-colors ${getAppIconPalette(app.categoryLabel).action}`}>
                    <Icon className="w-3.5 h-3.5" data-colored-icon="true" />
                    <span>فتح الوحدة النظامية</span>
                    <ArrowLeft className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-1" data-colored-icon="true" />
                  </span>
                  <span className={`text-[10px] font-mono font-medium opacity-70 ${style.titleColor}`}>
                    معتمد
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {filteredApps.length === 0 && (
          <div className="bg-white border border-[#e0e0e0] rounded-3xl p-12 text-center text-[#707070] flex flex-col items-center">
            <BusinessIllustration type="empty-search" size="md" className="mb-3" />
            <p className="font-bold text-[#141414] text-sm">لم يتم العثور على أي وحدة تطابق بحثك في قسمك</p>
            <p className="text-xs text-[#707070] mt-1">
              جرب البحث بكلمات أخرى أو اختر "كافة الوحدات المصرحة للقسم"
            </p>
          </div>
        )}
      </div>

      {/* Institutional Footer */}
      <footer className="bg-white border-t border-[#f0f0f0] py-4 px-4 sm:px-8 lg:px-12 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#707070] mt-auto">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#707070]" data-colored-icon="true" />
          <span className="font-semibold text-[#141414]">
            {isKasTradeStandalone
              ? 'شركة كاس للتجارة والمنافسات (KAS) • المنظومة التجارية السحابية المستقلة (منفصلة كلياً عن الاستقدام)'
              : 'مجموعة خالد السليم القابضة • المنظومة السحابية الموحدة لإدارة الشركات والقطاعات'}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] font-bold text-[10px]">
            {isKasTradeStandalone ? 'نظام تجاري مستقل 100%' : 'عزل صارم للأقسام والشركات'}
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] font-bold text-[10px]">
            ZATCA المرحلة الثانية
          </span>
        </div>
      </footer>
    </main>
  );
};

export default AppLauncherPage;

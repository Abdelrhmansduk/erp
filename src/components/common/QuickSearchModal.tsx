import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  Sparkles,
  Star,
  Clock,
  Zap,
  ArrowUpLeft,
  UploadCloud,
  Keyboard,
  FileText,
  Users,
  Briefcase,
  Receipt,
  X,
} from 'lucide-react';
import { useAppStore } from '../../stores/appStore';
import { useModuleVisibility } from '../../hooks/useModuleVisibility';
import { useCompany } from '../../contexts/CompanyContext';
import { authService } from '../../services/authService';
import { isSidebarDepartmentAllowedForEmployee } from '../../services/employeeDataScopeEngine';
import { BusinessIllustration } from './BusinessIllustration';
import { CorporateAvatar } from './CorporateAvatar';
import { resolveIllustrationForTab } from '../../services/visualAssetsRegistry';
import { decryptStoragePayload } from '../../utils/securitySanitizers';

import {
  getPinnedTabs,
  togglePinnedTab,
  getRecentTabs,
  recordRecentTab,
  type PinnedTabItem,
} from '../../utils/pinnedTabs';
import {
  normalizeSaudiPhoneDigits,
  recordRecentWorkedEntity,
} from '../../services/employeeExperienceEngine';
import { OPEN_QUICK_HOSPITALITY_EVENT } from '../hospitality/HeaderQuickHospitalityMenu';

interface QuickSearchModalProps {
  onNavigate: (href: string, title: string) => void;
}

type CommandCategoryFilter = 'all' | 'screens' | 'records' | 'actions';

interface UnifiedCommandItem {
  id: string;
  title: string;
  subtitle: string;
  href?: string;
  kind: 'screen' | 'record' | 'action';
  badge?: string;
  personName?: string;
  personRole?: string;
  onExecute?: () => void;
}

function maskSensitiveValue(value: string): string {
  const clean = (value || '').trim();
  if (!clean) return '—';
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 3)}${'•'.repeat(Math.min(5, Math.max(3, clean.length - 5)))}${clean.slice(-2)}`;
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({ onNavigate }) => {
  const { isQuickSearchOpen, setQuickSearchOpen } = useAppStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CommandCategoryFilter>('all');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [pinnedTabs, setPinnedTabs] = useState<PinnedTabItem[]>(() => getPinnedTabs());
  const [recentTabs, setRecentTabs] = useState<PinnedTabItem[]>(() => getRecentTabs());
  const inputRef = useRef<HTMLInputElement>(null);
  const { visibleMenu, grantedHrefs } = useModuleVisibility();
  const { activeCompanyId } = useCompany();
  const activeCompanyUpper = String(activeCompanyId || '').toUpperCase();
  const currentUser = authService.getCurrentUser();
  const isAdminUser = authService.isAdmin(currentUser);
  const userCompanyUpper = (currentUser?.company_id || '').toUpperCase();

  // Flatten sidebar menu into searchable screens strictly authorized for the current user & company
  const allScreenItems = useMemo<UnifiedCommandItem[]>(() => {
    const list: UnifiedCommandItem[] = [];
    const seenHrefs = new Set<string>();

    const canAccessItem = (href?: string, exclusiveToCompany?: string) => {
      if (!href) return false;
      if (exclusiveToCompany) {
        const exclUpper = exclusiveToCompany.toUpperCase();
        if (exclUpper === 'SAF') {
          const canAccessSaf = isAdminUser || userCompanyUpper === 'SAF' || userCompanyUpper === 'ALL';
          if (activeCompanyUpper !== 'SAF' || !canAccessSaf) return false;
        } else if (
          !isAdminUser &&
          !grantedHrefs.has(href) &&
          userCompanyUpper !== exclUpper
        ) {
          return false;
        }
      }
      return authService.isTabAuthorizedForUser(currentUser, href);
    };

    visibleMenu.forEach((section) => {
      if (
        !isAdminUser &&
        !isSidebarDepartmentAllowedForEmployee(section.id, currentUser, activeCompanyUpper)
      ) {
        return;
      }
      if (section.href && canAccessItem(section.href, section.exclusiveToCompany) && !seenHrefs.has(section.href)) {
        seenHrefs.add(section.href);
        list.push({
          id: `screen-${section.id}`,
          title: section.title,
          subtitle: 'القسم الرئيسي',
          href: section.href,
          kind: 'screen',
          badge: `#${section.href}`,
        });
      }
      if (section.children) {
        section.children.forEach((item) => {
          if (item.href && canAccessItem(item.href, item.exclusiveToCompany) && !seenHrefs.has(item.href)) {
            seenHrefs.add(item.href);
            list.push({
              id: `screen-${item.id}`,
              title: item.title,
              subtitle: section.title,
              href: item.href,
              kind: 'screen',
              badge: `#${item.href}`,
            });
          }
          if (item.children) {
            item.children.forEach((subItem) => {
              if (
                subItem.href &&
                canAccessItem(subItem.href, subItem.exclusiveToCompany) &&
                !seenHrefs.has(subItem.href)
              ) {
                seenHrefs.add(subItem.href);
                list.push({
                  id: `screen-${subItem.id}`,
                  title: `${item.title} › ${subItem.title}`,
                  subtitle: section.title,
                  href: subItem.href,
                  kind: 'screen',
                  badge: `#${subItem.href}`,
                });
              }
            });
          }
        });
      }
    });

    const hrCanonicalScreens: Array<{
      id: string;
      href: string;
      title: string;
      subtitle: string;
    }> = [
      {
        id: 'screen-self-service',
        href: 'profile',
        title: 'بوابة الخدمة الذاتية للموظف والمدير (ESS)',
        subtitle: 'الحضور الجغرافي GPS، الراتب المرن المستحق EWA، تبديل الورديات، وطلبات الإجازات',
      },
      {
        id: 'screen-hr-alerts-compliance',
        href: 'hr-alerts-compliance',
        title: 'رادار التنبيهات والجزاءات والراتب المرن ونطاقات',
        subtitle: 'تنبيهات الإقامة والتجربة (م53)، لائحة الجزاءات (م66-72)، الراتب المرن، ورقابة نطاقات قوى',
      },
      {
        id: 'screen-hr-accruals',
        href: 'hr-accruals',
        title: 'المخصصات الشهرية ومراكز التكلفة (IAS 19)',
        subtitle: 'احتساب وترحيل مخصصات نهاية الخدمة والإجازات وتذاكر السفر وتوزيع مراكز التكلفة',
      },
      {
        id: 'screen-hr-expenses',
        href: 'hr-expenses',
        title: 'النفقات وفواتير ZATCA والانتدابات',
        subtitle: 'مطالبات مصروفات الموظفين، قارئ فواتير ZATCA QR المانع للتكرار، وبدلات الانتداب',
      },
      {
        id: 'screen-hr-org-muqeem',
        href: 'hr-org-muqeem',
        title: 'الهيكل التنظيمي ومكتب مقيم والخطابات',
        subtitle: 'الهيكل التنظيمي التفاعلي، طلبات تجديد الإقامة والتأشيرات في مقيم، والخطابات الرسمية',
      },
      {
        id: 'screen-hr-talent-360',
        href: 'hr-talent-360',
        title: 'التوظيف الداخلي وتقييم 360° وإخلاء الطرف',
        subtitle: 'شواغر التوظيف الداخلي، تقييم الأداء 360 درجة، وإجراءات إخلاء الطرف والمخالصة النهائية',
      },
      {
        id: 'screen-hr-shifts-overtime',
        href: 'hr-shifts-overtime',
        title: 'المناوبات والعمل الإضافي (م107) والتعاميم',
        subtitle: 'جدولة الورديات، احتساب ساعات العمل الإضافي وفق المادة 107، وإصدار التعاميم الإدارية',
      },
      {
        id: 'screen-hr-welcome-signage',
        href: 'hr-welcome-signage',
        title: 'الترحيب بالموظف الجديد وشاشات العرض الذكية',
        subtitle: 'لوحة الترحيب بالمنضمين الجدد وأعياد الميلاد وإدارة شاشات العرض التلفزيونية للفروع',
      },
      {
        id: 'screen-hr-arrears-b2b',
        href: 'hr-arrears-b2b',
        title: 'الأثر الرجعي والمسيرات الإضافية ودفعات البنوك B2B',
        subtitle: 'تقويم قطع الرواتب، احتساب الفروقات بأثر رجعي، المسيرات المستقلة، وملفات الصرف البنكي المباشر',
      },
      {
        id: 'screen-hr-cards-rollover',
        href: 'hr-cards-rollover',
        title: 'البطاقات المؤسسية وترحيل وتسييل الإجازات',
        subtitle: 'إدارة بطاقات النفقات المؤسسية وأسقف الفئات، ومحرك الترحيل السنوي وتسييل الإجازات (م111)',
      },
      {
        id: 'screen-hr-workflows-pulse',
        href: 'hr-workflows-pulse',
        title: 'منشئ الطلبات والتوقيع OTP وبوابة التوظيف وeNPS',
        subtitle: 'بناء مسارات الاعتماد المخصصة، التوقيع الإلكتروني الموثق OTP، بوابة الوظائف الخارجية، واستبيان eNPS',
      },
      {
        id: 'screen-reem-hr-emails',
        href: 'reem-hr-emails',
        title: 'مراسلات وقوالب بريد الموارد البشرية (HR@kas.sa)',
        subtitle: 'استوديو مراسلات إدارة الموارد البشرية الثنائية (عربي/إنجليزي)، إرسال مباشر من HR@kas.sa، ودليل إيميلات @kas.sa بنسخة Khalid@kas.sa',
      },
    ];

    if (currentUser) {
      hrCanonicalScreens.forEach((screen) => {
        if (!canAccessItem(screen.href)) return;
        const existingIdx = list.findIndex((entry) => entry.href === screen.href);
        if (existingIdx >= 0) {
          list[existingIdx] = {
            ...list[existingIdx],
            title: screen.title,
            subtitle: `${list[existingIdx].subtitle} • ${screen.subtitle}`,
          };
        } else {
          seenHrefs.add(screen.href);
          list.push({
            id: screen.id,
            title: screen.title,
            subtitle: screen.subtitle,
            href: screen.href,
            kind: 'screen',
            badge: `#${screen.href}`,
          });
        }
      });
    }

    return list;
  }, [visibleMenu, currentUser, isAdminUser, userCompanyUpper]);

  // Quick Executive Actions (strictly filtered by user RBAC)
  const quickActionItems = useMemo<UnifiedCommandItem[]>(() => {
    const rawActions: Array<UnifiedCommandItem & { requiredHref?: string }> = [
      {
        id: 'act-quick-hospitality',
        title: 'طلب ضيافة سريعة للمكتب (قهوة سعودية / شاي / ماء للضيوف)',
        subtitle: 'إرسال طلب فوري للمطبخ الموحد دون مغادرة شاشة عملك الحالية',
        kind: 'action',
        badge: 'ضيافة فورية',
        onExecute: () => {
          window.dispatchEvent(new CustomEvent(OPEN_QUICK_HOSPITALITY_EVENT));
        },
      },
      {
        id: 'act-toggle-today-tasks',
        title: 'إظهار / طي شريط (مهامي الآن) والأولويات العاجلة',
        subtitle: 'عرض الطلبات العاجلة SLA، العقود المتأخرة، ورحلات الوصول المجدولة اليوم',
        kind: 'action',
        badge: 'Alt + T',
        onExecute: () => {
          window.dispatchEvent(new CustomEvent('alsulaim-toggle-today-tasks-strip'));
        },
      },
      {
        id: 'act-quick-new-order',
        title: 'إنشاء طلب حجز عميل جديد ومتابعة مهلة SLA',
        subtitle: 'فتح شاشة الطلبات المباشرة لإضافة طلب عميل جديد وتعيين الموظف المسؤول',
        href: 'orders',
        requiredHref: 'orders',
        kind: 'action',
        badge: 'طلبات العملاء',
      },
      {
        id: 'act-contract-mgmt-system',
        title: 'فتح نظام إدارة العقود السارية والتقرير الإحصائي التنفيذي',
        subtitle: 'متابعة العقود أقل من 60 يوم، أكثر من 90 يوم، ومطلوب تأكيد الوصول للشركات الأربع',
        href: 'contract-management-system',
        requiredHref: 'contract-management-system',
        kind: 'action',
        badge: 'العقود السارية',
      },
      {
        id: 'act-ocr-extractor',
        title: 'فتح الماسح الذكي لاستخلاص 100+ فاتورة وأي مستند (OCR)',
        subtitle: 'قراءة ملفات PDF وExcel وWord وصور الفواتير وترحيلها لدفتر الأستاذ العام',
        kind: 'action',
        badge: 'Alt + I',
        requiredHref: 'universal-extractor',
        onExecute: () => {
          window.dispatchEvent(new CustomEvent('open-universal-extractor'));
        },
      },
      {
        id: 'act-faris-briefing',
        title: 'طلب إيجاز المهام اليومي من المساعد الذكي (فارس ونُورة)',
        subtitle: 'تحليل فوري للمؤشرات المالية والتشغيلية والمهام العاجلة لقسمك',
        kind: 'action',
        badge: 'Alt + A',
        onExecute: () => {
          window.dispatchEvent(
            new CustomEvent('open-faris-assistant', {
              detail: {
                persona: 'faris',
                prompt: 'أعطني إيجاز مهامي اليومي وأهم الأولويات التنفيذية في قسمي الآن.',
              },
            })
          );
        },
      },
      {
        id: 'act-hr-smart-alerts',
        title: 'فتح رادار التنبيهات الذكية والراتب المرن ورقابة نطاقات',
        subtitle: 'مراجعة تنبيهات الإقامة والتجربة (م53) وصرف الراتب المرن وأهلية تأشيرات قوى ومقيم',
        href: 'hr-alerts-compliance',
        requiredHref: 'hr-alerts-compliance',
        kind: 'action',
        badge: 'HR Radar',
      },
      {
        id: 'act-hr-arrears-b2b',
        title: 'فتح الأثر الرجعي والمسيرات الإضافية ودفعات البنوك B2B',
        subtitle: 'احتساب فروقات الرواتب والمكافآت وتوليد ملفات الصرف البنكي المباشر WPS / ISO 20022',
        href: 'hr-arrears-b2b',
        requiredHref: 'hr-arrears-b2b',
        kind: 'action',
        badge: 'B2B Payroll',
      },
      {
        id: 'act-hr-cards-rollover',
        title: 'فتح البطاقات المؤسسية وترحيل وتسييل الإجازات',
        subtitle: 'إدارة بطاقات مصروفات الموظفين وترحيل أو تسييل أرصدة الإجازات السنوية (م111)',
        href: 'hr-cards-rollover',
        requiredHref: 'hr-cards-rollover',
        kind: 'action',
        badge: 'Cards & Leave',
      },
      {
        id: 'act-hr-workflows-pulse',
        title: 'فتح منشئ الطلبات والتوقيع OTP وبوابة التوظيف وeNPS',
        subtitle: 'تصميم مسارات الاعتماد المخصصة، التوقيع الإلكتروني OTP، واستبيان الرضا الوظيفي',
        href: 'hr-workflows-pulse',
        requiredHref: 'hr-workflows-pulse',
        kind: 'action',
        badge: 'OTP & eNPS',
      },
      {
        id: 'act-reem-hr-emails',
        title: 'إصدار تعميم أو بريد رسمي للموارد البشرية (HR@kas.sa — نسخة Khalid@kas.sa)',
        subtitle: 'قوالب إدارة الموارد البشرية الثنائية (عربي/إنجليزي)، إرسال مباشر من HR@kas.sa، ودليل إيميلات المجموعة',
        href: 'reem-hr-emails',
        requiredHref: 'reem-hr-emails',
        kind: 'action',
        badge: 'HR@kas.sa',
      },
      {
        id: 'act-ess-portal',
        title: 'فتح بوابة الخدمة الذاتية والراتب المرن وتبديل الورديات (ESS)',
        subtitle: 'تسجيل الحضور الجغرافي الفعلي، سحب الراتب المرن المستحق، وطلبات الموظفين',
        href: 'profile',
        requiredHref: 'profile',
        kind: 'action',
        badge: 'ESS',
      },
      {
        id: 'act-new-zatca',
        title: 'إصدار فاتورة ضريبية إلكترونية (ZATCA المرحلة الثانية)',
        subtitle: 'الانتقال المباشر لمنظومة الفوترة الإلكترونية والربط مع فاتورة',
        href: 'zatca',
        requiredHref: 'zatca',
        kind: 'action',
        badge: 'ZATCA XML',
      },
      {
        id: 'act-new-musaned',
        title: 'إنشاء عقد استقدام جديد موثق (مساند)',
        subtitle: 'فتح شاشة عقود الاستقدام وتوليد عقد مساند وربطه بالعميل',
        href: 'recruitment-contracts',
        requiredHref: 'recruitment-contracts',
        kind: 'action',
        badge: 'مساند',
      },
      {
        id: 'act-new-cv',
        title: 'إضافة سيرة ذاتية جديدة / استخلاص جواز سفر مرشح',
        subtitle: 'فتح معالج إنشاء السيرة الذاتية مع المعاينة الحية للأفاتار',
        href: 'create-cv',
        requiredHref: 'create-cv',
        kind: 'action',
        badge: 'ATS',
      },
      {
        id: 'act-shortcuts',
        title: 'عرض دليل اختصارات لوحة المفاتيح السريعة',
        subtitle: 'قائمة كافة اختصارات المحترفين للتنقل والتنفيذ السريع',
        kind: 'action',
        badge: 'Shift + ?',
        onExecute: () => {
          window.dispatchEvent(new CustomEvent('alsulaim-open-shortcuts-modal'));
        },
      },
    ];

    return rawActions.filter(
      (act) => !act.requiredHref || authService.isTabAuthorizedForUser(currentUser, act.requiredHref)
    );
  }, [currentUser]);

  // Search Live ERP Records from localStorage — strictly isolated by Company + Department + PDPL PII Masking
  const liveRecordItems = useMemo<UnifiedCommandItem[]>(() => {
    const q = searchTerm.trim().toLowerCase();
    if (q.length < 2 || !currentUser) return [];
    const results: UnifiedCommandItem[] = [];

    const readTable = (tableKey: string): any[] => {
      try {
        const raw = decryptStoragePayload(localStorage.getItem(`ALSULAIM_ERP_DB_V1_${tableKey}`));
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };

    const matchesCompanyScope = (row: Record<string, any>): boolean => {
      if (isAdminUser || userCompanyUpper === 'ALL') {
        // Non-KAS group staff still must NEVER see KAS Trade records and vice versa
        const rowComp = String(row.company_id || row.companyId || '').toUpperCase();
        if (!isAdminUser && rowComp === 'KAS' && userCompanyUpper !== 'KAS') return false;
        return true;
      }
      const rowComp = String(row.company_id || row.companyId || '').toUpperCase();
      if (!rowComp) return userCompanyUpper !== 'KAS';
      return rowComp === userCompanyUpper;
    };

    // 0. KAS Commercial Trade Deals (strictly for KAS Trade Company / Admin)
    if (authService.isTabAuthorizedForUser(currentUser, 'kas-commercial')) {
      readTable('kas_commercial_deals').forEach((deal) => {
        const ref = String(deal.reference_no || deal.id || '');
        const client = String(deal.client_name || '');
        const item = String(deal.item_description || '');
        if (
          ref.toLowerCase().includes(q) ||
          client.toLowerCase().includes(q) ||
          item.toLowerCase().includes(q)
        ) {
          results.push({
            id: `rec-kas-deal-${deal.id}`,
            title: `عقد تجاري (${deal.division || 'كاس'}): ${client}`,
            subtitle: `المرجع: ${ref} • الإجمالي: ${Number(deal.total_with_vat || 0).toLocaleString()} ⃁`,
            href: 'kas-commercial',
            kind: 'record',
            badge: 'كاس للتجارة',
            personName: client,
            personRole: deal.division || 'عميل تجاري',
          });
        }
      });
    }

    // 1. Clients (only if user is authorized for `clients` — NEVER KAS Trade)
    if (authService.isTabAuthorizedForUser(currentUser, 'clients')) {
      readTable('clients').forEach((c) => {
        if (!matchesCompanyScope(c)) return;
        const name = String(c.name || c.full_name || '');
        const phone = String(c.phone || c.mobile || '');
        const natId = String(c.national_id || c.id_number || '');
        if (
          name.toLowerCase().includes(q) ||
          phone.toLowerCase().includes(q) ||
          natId.toLowerCase().includes(q)
        ) {
          results.push({
            id: `rec-client-${c.id}`,
            title: `عميل: ${name}`,
            subtitle: `هوية: ${maskSensitiveValue(natId)} • جوال: ${maskSensitiveValue(phone)} • ${c.city || 'الرياض'}`,
            href: 'clients',
            kind: 'record',
            badge: 'سجل العملاء CRM',
            personName: name,
            personRole: 'عميل معتمد',
          });
        }
      });
    }

    // 2. Active & Recruitment Contracts (`contracts` + `recruitment_contracts` — phone, Musaned no, passport)
    if (
      authService.isTabAuthorizedForUser(currentUser, 'recruitment-contracts') ||
      authService.isTabAuthorizedForUser(currentUser, 'contract-management-system')
    ) {
      const targetContractHref = authService.isTabAuthorizedForUser(currentUser, 'recruitment-contracts')
        ? 'recruitment-contracts'
        : 'contract-management-system';
      const seenContracts = new Set<string>();
      const qDigits = normalizeSaudiPhoneDigits(q);
      [...readTable('contracts'), ...readTable('recruitment_contracts')].forEach((rc) => {
        if (!matchesCompanyScope(rc)) return;
        const dedupKey = String(rc.id || rc.contract_number || rc.musaned_number || '');
        if (!dedupKey || seenContracts.has(dedupKey)) return;
        const num = String(rc.contract_number || rc.id || '');
        const musanedNo = String(rc.musaned_number || '');
        const client = String(rc.client_name || '');
        const phone = String(rc.client_phone || '');
        const normPhone = normalizeSaudiPhoneDigits(phone);
        const passport = String(rc.maid_passport || rc.passport_number || rc.passport_no || '');
        const worker = String(rc.worker_name || rc.maid_name || '');
        if (
          num.toLowerCase().includes(q) ||
          musanedNo.toLowerCase().includes(q) ||
          client.toLowerCase().includes(q) ||
          worker.toLowerCase().includes(q) ||
          passport.toLowerCase().includes(q) ||
          phone.toLowerCase().includes(q) ||
          (qDigits.length >= 4 && normPhone.includes(qDigits))
        ) {
          seenContracts.add(dedupKey);
          results.push({
            id: `rec-contract-${dedupKey}`,
            title: `عقد استقدام #${num || musanedNo} — ${client}`,
            subtitle: `مساند: ${musanedNo || '—'} • العاملة: ${worker || '—'} • جوال: ${maskSensitiveValue(phone)} • الحالة: ${rc.status || rc.stage || 'ساري'}`,
            href: targetContractHref,
            kind: 'record',
            badge: 'عقود مساند',
            personName: client || worker,
            personRole: rc.profession || 'عقد استقدام',
          });
        }
      });
    }

    // 2B. Customer Orders & Bookings (`orders` — by order no, phone, client, passport, Musaned no)
    if (authService.isTabAuthorizedForUser(currentUser, 'orders')) {
      const qDigits = normalizeSaudiPhoneDigits(q);
      readTable('orders').forEach((ord) => {
        if (!matchesCompanyScope(ord)) return;
        const ordNo = String(ord.order_number || ord.id || '');
        const client = String(ord.client_name || '');
        const phone = String(ord.client_phone || '');
        const normPhone = normalizeSaudiPhoneDigits(phone);
        const worker = String(ord.maid_name || '');
        const passport = String(ord.passport_number || '');
        const musaned = String(ord.musaned_contract_no || '');
        if (
          ordNo.toLowerCase().includes(q) ||
          client.toLowerCase().includes(q) ||
          worker.toLowerCase().includes(q) ||
          passport.toLowerCase().includes(q) ||
          musaned.toLowerCase().includes(q) ||
          phone.toLowerCase().includes(q) ||
          (qDigits.length >= 4 && normPhone.includes(qDigits))
        ) {
          results.push({
            id: `rec-order-${ord.id}`,
            title: `طلب حجز #${ordNo} — ${client || 'عميل'}`,
            subtitle: `العاملة: ${worker || '—'} • جوال: ${maskSensitiveValue(phone)} • الحالة: ${ord.status || 'جديد'}`,
            href: 'orders',
            kind: 'record',
            badge: 'الطلبات SLA',
            personName: client || worker,
            personRole: ord.request_type || 'طلب حجز',
          });
        }
      });
    }

    // 2C. Arrival Flights Schedule (`movement_arrival_flights_matrix` — by flight no, airport, delegate)
    if (authService.isTabAuthorizedForUser(currentUser, 'fleet-movement')) {
      readTable('movement_arrival_flights_matrix').forEach((fl) => {
        const flightNo = String(fl.flight_number || '');
        const airport = String(fl.airport || '');
        const delegate = String(fl.delegate_name || '');
        const nat = String(fl.nationality || '');
        if (
          flightNo.toLowerCase().includes(q) ||
          airport.toLowerCase().includes(q) ||
          delegate.toLowerCase().includes(q) ||
          nat.toLowerCase().includes(q)
        ) {
          results.push({
            id: `rec-flight-${fl.id}`,
            title: `رحلة وصول ${flightNo} — مطار ${airport} (${fl.arrival_date || ''})`,
            subtitle: `العدد: ${fl.total_count || 0} • المندوب: ${delegate || 'غير معين'} • الحالة: ${fl.reception_status || 'مجدولة'}`,
            href: 'fleet-movement',
            kind: 'record',
            badge: 'قسم الحركة واللوجستيات',
            personName: delegate || flightNo,
            personRole: `مطار ${airport}`,
          });
        }
      });
    }

    // 3. Candidate CVs (only if user is authorized for `cvs-recruitment` — NEVER KAS Trade)
    if (authService.isTabAuthorizedForUser(currentUser, 'cvs-recruitment')) {
      readTable('cvs').forEach((cv) => {
        if (!matchesCompanyScope(cv)) return;
        const name = String(cv.full_name || cv.name || '');
        const pass = String(cv.passport_number || '');
        const job = String(cv.job_title || cv.profession || '');
        if (
          name.toLowerCase().includes(q) ||
          pass.toLowerCase().includes(q) ||
          job.toLowerCase().includes(q)
        ) {
          results.push({
            id: `rec-cv-${cv.id}`,
            title: `سيرة ذاتية: ${name}`,
            subtitle: `المهنة: ${job || 'عاملة منزلية'} • الجواز: ${maskSensitiveValue(pass)} • الجنسية: ${cv.nationality || '—'}`,
            href: 'cvs-recruitment',
            kind: 'record',
            badge: 'بنك السير ATS',
            personName: name,
            personRole: job || 'عاملة منزلية',
          });
        }
      });
    }

    // 4. Employees (only if user is authorized for `employees`)
    if (authService.isTabAuthorizedForUser(currentUser, 'employees')) {
      const mergedEmployees = [...readTable('hr_employees'), ...readTable('employees')];
      const seenEmpIds = new Set<string>();
      mergedEmployees.forEach((emp) => {
        const empKey = String(emp.id || emp.national_id || emp.name || '');
        if (!empKey || seenEmpIds.has(empKey)) return;
        seenEmpIds.add(empKey);
        if (!matchesCompanyScope(emp)) return;
        const name = String(emp.name || emp.full_name || '');
        const role = String(emp.job_title || emp.position || emp.department || '');
        if (name.toLowerCase().includes(q) || role.toLowerCase().includes(q)) {
          results.push({
            id: `rec-emp-${empKey}`,
            title: `موظف: ${name}`,
            subtitle: `المسمى: ${role || '—'} • القسم: ${emp.department || '—'}`,
            href: 'employees',
            kind: 'record',
            badge: 'الموارد البشرية HR',
            personName: name,
            personRole: role || 'موظف',
          });
        }
      });
    }

    // 5. ZATCA Invoices (only if user is authorized for `zatca` AND company matches)
    if (authService.isTabAuthorizedForUser(currentUser, 'zatca')) {
      readTable('zatca_invoices').forEach((inv) => {
        if (!matchesCompanyScope(inv)) return;
        const num = String(inv.invoice_number || inv.id || '');
        const client = String(inv.client_name || inv.customer || '');
        if (num.toLowerCase().includes(q) || client.toLowerCase().includes(q)) {
          results.push({
            id: `rec-inv-${inv.id}`,
            title: `فاتورة ضريبية #${num} — ${client}`,
            subtitle: `الإجمالي: ${inv.total_amount || inv.total || ''} ⃁ • الحالة: ${inv.status || 'معتمدة ZATCA'}`,
            href: 'zatca',
            kind: 'record',
            badge: 'فاتورة ZATCA',
            personName: client,
            personRole: 'عميل فاتورة ضريبية',
          });
        }
      });
    }

    return results.slice(0, 10);
  }, [searchTerm, currentUser, isAdminUser, userCompanyUpper]);

  const filteredItems = useMemo<UnifiedCommandItem[]>(() => {
    const q = searchTerm.trim().toLowerCase();

    const matchedScreens =
      q === ''
        ? allScreenItems.slice(0, 8)
        : allScreenItems.filter(
            (a) =>
              a.title.toLowerCase().includes(q) ||
              a.subtitle.toLowerCase().includes(q) ||
              (a.href && a.href.toLowerCase().includes(q))
          );

    const matchedActions =
      q === ''
        ? quickActionItems
        : quickActionItems.filter(
            (a) =>
              a.title.toLowerCase().includes(q) ||
              a.subtitle.toLowerCase().includes(q)
          );

    if (categoryFilter === 'screens') return matchedScreens.slice(0, 18);
    if (categoryFilter === 'records') return liveRecordItems;
    if (categoryFilter === 'actions') return matchedActions;

    if (q === '') {
      return [...matchedActions.slice(0, 4), ...matchedScreens.slice(0, 8)];
    }

    return [
      ...matchedActions.slice(0, 4),
      ...liveRecordItems.slice(0, 6),
      ...matchedScreens.slice(0, 10),
    ];
  }, [searchTerm, categoryFilter, allScreenItems, quickActionItems, liveRecordItems]);

  // Keyboard shortcut listener (Ctrl+K or Cmd+K) + global Escape-to-close for every shared/page modal
  useEffect(() => {
    const closeTopmostModal = (): boolean => {
      const backdrops = Array.from(
        document.querySelectorAll<HTMLElement>('div.fixed.inset-0')
      ).filter((el) => {
        if (el.hasAttribute('data-no-esc-close')) return false;
        if (el.getAttribute('aria-hidden') === 'true') return false;
        const style = window.getComputedStyle(el);
        // Only real dimmed modal overlays (not transparent click-catchers) that are visible
        return style.display !== 'none' && style.visibility !== 'hidden' && el.children.length > 0;
      });
      if (backdrops.length === 0) return false;
      let top = backdrops[0];
      let topZ = Number.parseInt(window.getComputedStyle(top).zIndex, 10) || 0;
      for (const el of backdrops) {
        const z = Number.parseInt(window.getComputedStyle(el).zIndex, 10) || 0;
        if (z >= topZ) {
          top = el;
          topZ = z;
        }
      }
      top.click();
      return true;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen(!isQuickSearchOpen);
        return;
      }
      if (e.key === 'Escape') {
        if (isQuickSearchOpen) {
          setQuickSearchOpen(false);
        } else {
          closeTopmostModal();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isQuickSearchOpen, setQuickSearchOpen]);

  useEffect(() => {
    if (isQuickSearchOpen) {
      setPinnedTabs(getPinnedTabs());
      setRecentTabs(getRecentTabs());
      setTimeout(() => inputRef.current?.focus(), 40);
      setSelectedIndex(0);
    }
  }, [isQuickSearchOpen]);

  if (!isQuickSearchOpen) return null;

  const handleExecuteItem = (item: UnifiedCommandItem) => {
    if (item.onExecute) {
      item.onExecute();
      setQuickSearchOpen(false);
      setSearchTerm('');
      return;
    }
    if (item.href) {
      if (item.kind === 'record') {
        recordRecentWorkedEntity({
          id: item.id,
          entityType: item.id.includes('order')
            ? 'order'
            : item.id.includes('contract')
            ? 'contract'
            : item.id.includes('client')
            ? 'client'
            : item.id.includes('cv')
            ? 'cv'
            : item.id.includes('flight')
            ? 'flight'
            : 'other',
          title: item.title,
          subtitle: item.subtitle,
          href: item.href,
          companyId: userCompanyUpper || 'SAF',
        });
      }
      recordRecentTab({ href: item.href, title: item.title, category: item.subtitle });
      onNavigate(item.href, item.title);
      setQuickSearchOpen(false);
      setSearchTerm('');
    }
  };

  const handleKeyDownInInput = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1 < filteredItems.length ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 >= 0 ? prev - 1 : Math.max(0, filteredItems.length - 1)));
    } else if (e.key === 'Enter' && filteredItems[selectedIndex]) {
      e.preventDefault();
      handleExecuteItem(filteredItems[selectedIndex]);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="محرك الأوامر والبحث الموحد"
      className="fixed inset-0 bg-[#141414]/60 backdrop-blur-xs z-[2200] flex items-start justify-center pt-8 sm:pt-14 p-3 sm:p-4"
      onClick={() => setQuickSearchOpen(false)}
      dir="rtl"
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Command Input Bar — Mobbin Light Mode */}
        <div className="p-3.5 sm:p-4 bg-[#ffffff] text-[#141414] border-b border-[#e0e0e0] flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-[12px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center shrink-0">
            <Search className="w-4 h-4 text-[#141414]" />
          </div>
          <input
            ref={inputRef}
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDownInInput}
            placeholder={
              userCompanyUpper === 'KAS'
                ? 'ابحث في منظومة شركة كاس للتجارة: المعارض، الأميال، المنافسات، الموردين، أو فواتير ZATCA... (Ctrl + K)'
                : 'ابحث عن أي شاشة، عميل، عقد مساند، سيرة ذاتية، فاتورة ZATCA، أو أمر سريع... (Ctrl + K)'
            }
            className="flex-1 text-[#141414] text-sm sm:text-base placeholder-[#707070] outline-none bg-transparent font-semibold"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="px-2.5 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-xs text-[#141414] font-semibold cursor-pointer"
            >
              مسح
            </button>
          )}
          <kbd className="hidden sm:inline-block px-2.5 py-1 text-[11px] font-bold text-[#707070] bg-[#f3f3f3] border border-[#e0e0e0] rounded-full">
            ESC للإغلاق
          </kbd>
          <button
            type="button"
            onClick={() => setQuickSearchOpen(false)}
            aria-label="إغلاق البحث السريع"
            title="إغلاق (Esc)"
            className="w-9 h-9 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Filter Tabs + Pinned / Recent Chips */}
        <div className="px-4 py-2.5 bg-[#ffffff] border-b border-[#f0f0f0] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'all', label: 'الكل', icon: Sparkles },
                { id: 'screens', label: `الشاشات (${allScreenItems.length})`, icon: Briefcase },
                { id: 'records', label: `السجلات الحية (${liveRecordItems.length})`, icon: Users },
                { id: 'actions', label: 'أوامر تنفيذية ', icon: Zap },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = categoryFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setCategoryFilter(tab.id);
                    setSelectedIndex(0);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <span className="text-[11px] font-semibold text-[#707070] hidden md:inline">
            اكتب اسم العميل أو رقم العقد للبحث الفوري في قاعدة البيانات
          </span>
        </div>

        {/* Pinned Favorites & Recent Visited Strip (shown when searchTerm is empty & authorized) */}
        {(() => {
          const authPinned = pinnedTabs.filter((p) => authService.isTabAuthorizedForUser(currentUser, p.href));
          const authRecent = recentTabs.filter((r) => authService.isTabAuthorizedForUser(currentUser, r.href));
          if (searchTerm.trim() !== '' || (authPinned.length === 0 && authRecent.length === 0)) {
            return null;
          }
          return (
            <div className="px-4 py-2.5 bg-[#f3f3f3] border-b border-[#e0e0e0] space-y-2">
              {authPinned.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#141414] shrink-0 pl-2">
                    <Star className="w-3.5 h-3.5 fill-[#141414] text-[#141414]" />
                    <span>المفضلة المثبتة:</span>
                  </span>
                  {authPinned.map((pin) => (
                    <button
                      key={pin.href}
                      type="button"
                      onClick={() => {
                        onNavigate(pin.href, pin.title);
                        setQuickSearchOpen(false);
                      }}
                      className="px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#262626] hover:text-[#ffffff] border border-[#e0e0e0] text-[11px] font-semibold transition-all shrink-0 cursor-pointer"
                    >
                      {pin.title}
                    </button>
                  ))}
                </div>
              )}

              {authRecent.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#707070] shrink-0 pl-2">
                    <Clock className="w-3.5 h-3.5 text-[#707070]" />
                    <span>زرتها مؤخراً:</span>
                  </span>
                  {authRecent.map((rec) => (
                    <button
                      key={rec.href}
                      type="button"
                      onClick={() => {
                        onNavigate(rec.href, rec.title);
                        setQuickSearchOpen(false);
                      }}
                      className="px-2.5 py-0.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] text-[11px] font-semibold transition-all shrink-0 cursor-pointer"
                    >
                      {rec.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* Unified Results List */}
        <div className="max-h-[55vh] overflow-y-auto p-2.5 space-y-1.5 bg-[#ffffff]">
          {filteredItems.length === 0 ? (
            <div className="p-8 text-center">
              <BusinessIllustration type="empty-search" size="sm" className="mx-auto mb-3" />
              <p className="text-sm font-bold text-[#141414]">
                لا توجد شاشات أو سجلات مطابقة لـ "{searchTerm}"
              </p>
              <p className="text-xs text-[#707070] mt-1">
                جرّب البحث باسم العميل، رقم الهوية، اسم العاملة، أو اسأل المساعد الذكي فارس مباشرةً
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuickSearchOpen(false);
                  window.dispatchEvent(
                    new CustomEvent('open-faris-assistant', {
                      detail: { persona: 'faris', prompt: searchTerm },
                    })
                  );
                }}
                className="mt-3 px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>اسأل فارس ونُورة عن "{searchTerm}"</span>
              </button>
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              const illKey = resolveIllustrationForTab(item.href || item.id);

              return (
                <div
                  key={item.id}
                  onClick={() => handleExecuteItem(item)}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`p-2.5 sm:p-3 rounded-[16px] flex items-center justify-between gap-3 cursor-pointer transition-all border ${
                    isSelected
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.kind === 'record' ? (
                      <CorporateAvatar
                        name={item.personName || item.title}
                        role={item.personRole}
                        size="sm"
                        status="verified"
                      />
                    ) : (
                      <BusinessIllustration
                        type={illKey}
                        size="sm"
                        showBackground={false}
                        className="!w-10 !h-10 rounded-[12px] bg-[#ffffff] border border-[#e0e0e0] p-1 shrink-0"
                      />
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4
                          className={`font-bold text-xs sm:text-sm truncate ${
                            isSelected ? 'text-[#ffffff]' : 'text-[#141414]'
                          }`}
                        >
                          {item.title}
                        </h4>
                        {item.kind === 'action' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#ffffff] text-[#141414] border border-[#e0e0e0]">
                            أمر سريع
                          </span>
                        )}
                        {item.kind === 'record' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#0066ff] text-[#ffffff]">
                            سجل حي
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[11px] block truncate ${
                          isSelected ? 'text-[#adadad]' : 'text-[#707070]'
                        }`}
                      >
                        {item.subtitle}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.kind === 'screen' && item.href && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const updated = togglePinnedTab({
                            href: item.href!,
                            title: item.title,
                            category: item.subtitle,
                          });
                          setPinnedTabs(updated);
                        }}
                        title="تثبيت / إلغاء تثبيت في المفضلة"
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          isSelected
                            ? 'hover:bg-[#ffffff]/20 text-[#ffffff]'
                            : 'hover:bg-[#ffffff] text-[#707070]'
                        }`}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            pinnedTabs.some((p) => p.href === item.href)
                              ? isSelected
                                ? 'fill-[#ffffff] text-[#ffffff]'
                                : 'fill-[#141414] text-[#141414]'
                              : ''
                          }`}
                        />
                      </button>
                    )}
                    {item.badge && (
                      <span
                        className={`text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full font-mono ${
                          isSelected
                            ? 'bg-[#ffffff]/15 text-[#ffffff]'
                            : 'bg-[#ffffff] text-[#707070] border border-[#e0e0e0]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    <ArrowUpLeft
                      className={`w-4 h-4 ${isSelected ? 'text-[#ffffff]' : 'text-[#707070]'}`}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Command Palette Footer */}
        <div className="px-4 py-2.5 bg-[#f3f3f3] text-[#707070] border-t border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-3 font-semibold">
            <span>↑↓ للتنقل</span>
            <span>↵ للتنفيذ والانتقال</span>
            <span className="hidden sm:inline text-[#141414]">• Alt+I مستخرج الفواتير</span>
            <span className="hidden sm:inline text-[#141414]">• Alt+A المساعد الذكي</span>
          </div>
          <span className="text-[10.5px] text-[#707070] font-semibold">
            محرك الأوامر والبحث الموحد • مجموعة خالد السليم القابضة
          </span>
        </div>
      </div>
    </div>
  );
};

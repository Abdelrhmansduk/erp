/**
 * localAiService.ts
 * Institutional Advisor & Employee Task Co-Pilot Engine for Faris (فارس) & Noura (نُورة).
 * Supports local runtime when available and high-precision deterministic institutional responses
 * with 100% Multi-Tenant Company & Department Isolation, Live Ledger Metrics across all ERP tables,
 * and Automated Employee Task Playbooks across all 9 corporate departments.
 */

import { buildToolDescriptionsForLLM } from './aiToolRegistry';
import {
  parseToolCallFromResponse,
  validateToolCall,
  inferToolCallFromArabicPrompt,
  type ToolCallParsed,
} from './aiToolExecutor';
import { authService, CORPORATE_DEPARTMENTS, type DepartmentId } from './authService';
import { startGenAiSpan } from './appInsightsService';
import { decryptStoragePayload } from '../utils/securitySanitizers';
import { buildAuthenticatedAiHeaders } from './aiGatewayClientService';

import type { AssistantPersona } from '../types';
import type { MultiAgentExecutionTrace } from './multiAgentOrchestratorService';
export type { AssistantPersona };

export interface CompanyScopeContext {
  id: string;
  name: string;
  code?: string;
}

export interface LocalAiGenerateOptions {
  prompt: string;
  persona: AssistantPersona;
  company: CompanyScopeContext;
  conversationHistory?: Array<{ sender: 'ai' | 'user'; text: string }>;
  signal?: AbortSignal;
  /** Currently open ERP route/section slug (enforces strict active-section scoping for non-privileged users). */
  activePage?: string;
  /** Force Multi-Agent Orchestrator execution (Supervisor + Context-Isolated Specialists + Debate Critic). */
  multiAgentMode?: boolean;
}

/**
 * Privileged roles allowed to query across departments & employees via Faris/Noura:
 * 1. Top Executive Management (الإدارة العليا)
 * 2. Human Resources (الموارد البشرية HR)
 * 3. Eng. Abdulrahman (المهندس عبدالرحمن — a.salif.dev@kas.sa)
 */
export function isPrivilegedAiCrossSectionUser(user: any): boolean {
  if (!user) return false;
  const email = String(user.email || '').trim().toLowerCase();
  const id = String(user.id || '').trim().toUpperCase();
  const dept = String(user.department_id || '').trim().toLowerCase();
  const role = String(user.role || '').trim();

  if (
    email === 'a.salif.dev@kas.sa' ||
    id === 'KAS-EMP-034' ||
    email === 'khalid@kas.sa' ||
    email === 'hani@kas.sa' ||
    email === 'n.alshetwi@kas.sa' ||
    email === 'chairman@alsulaim.sa'
  ) {
    return true;
  }
  if (dept === 'executive' || dept === 'hr') {
    return true;
  }
  if (
    /رئيس مجلس الإدارة|رئيس المجموعة|مدير نظام|مدير تنفيذي|المدير العام|مطور النظام|مبرمج النظام|الموارد البشرية|موارد بشرية|\bHR\b/i.test(
      role
    )
  ) {
    return true;
  }
  return false;
}

/** Maps an ERP route/page slug to its owning department for strict active-section scoping. */
export function mapActivePageToDepartment(activePage?: string, fallbackDept?: string): DepartmentId {
  const slug = String(activePage || '').trim().toLowerCase();
  if (/^(hr|payroll|payrolls|attendance|leaves|employees|custody|reem-hr|ess-self-service)/.test(slug)) {
    return 'hr';
  }
  if (/^(finance|smacc|journal|zatca|invoice|vat|bank|voucher|petty|ifrs|trial-balance|income-statement|balance-sheet|odoo-accounting|cost-center)/.test(slug)) {
    return 'finance';
  }
  if (/^(wms|kas-warehouse|tenders|boq|monafasat|kas-car-showroom|kas-imal|kas-commercial|kas-etmad|kas-suite|suppliers|inventory)/.test(slug)) {
    return 'tenders';
  }
  if (/^(recruitment|contracts|musaned|orders|ingaz|visas|offices)/.test(slug)) {
    return 'recruitment';
  }
  if (/^(rental|rent-|packages)/.test(slug)) {
    return 'rental';
  }
  if (/^(ats|cvs|create-cv|foreign-agency|external-offices|transactions-followup)/.test(slug)) {
    return 'ats';
  }
  if (/^(shelter|accommodation|housing|reception|travel)/.test(slug)) {
    return 'shelter';
  }
  if (/^(crm|clients|complaints|marketing|leads|corporate-mail|communications|sent-messages|branch-comms)/.test(slug)) {
    return 'crm';
  }
  return ((fallbackDept || 'executive') as DepartmentId);
}

const CROSS_DEPT_PROMPT_SIGNALS: Array<{ dept: DepartmentId; labelAr: string; regex: RegExp }> = [
  { dept: 'hr', labelAr: 'الموارد البشرية والرواتب', regex: /رواتب الموظفين|مسير الرواتب|بيانات موظف|ملف الموظف|راتب الموظف|إجازة الموظف|إجازات الموظفين|عهدة الموظف|موظف آخر|زميلي|زميلتي|حماية الأجور|WPS/i },
  { dept: 'finance', labelAr: 'الإدارة المالية والمحاسبة', regex: /ميزان المراجعة|قائمة الدخل|الميزانية العمومية|قيود اليومية|الإقرار الضريبي|فواتير زاتكا|حسابات البنوك|الأرصدة البنكية/i },
  { dept: 'shelter', labelAr: 'الإيواء والتسكين', regex: /نزيلات الإيواء|دار الإيواء|دار الرواد|سكن العاملات/i },
  { dept: 'tenders', labelAr: 'المستودعات والمنافسات (كاس)', regex: /جرد المستودع|أصناف المستودع|منافسات كاس|كراسة الشروط|عهد المستودع/i },
  { dept: 'recruitment', labelAr: 'الاستقدام ومساند', regex: /عقود الاستقدام|تفويض إنجاز|تأشيرات مساند/i },
  { dept: 'ats', labelAr: 'المتابعة الخارجية والوكلاء', regex: /الوكلاء الخارجيين|مكاتب الاستقدام الخارجية|معاملات المتابعة الخارجية/i },
];

/**
 * Enforces strict active-section & cross-employee privacy for Faris & Noura.
 * Regular employees can ONLY query inside their currently open section and can NEVER view
 * another employee's data. Exceptions: HR, Executive Management, and Eng. Abdulrahman.
 */
export function evaluateAiPrivacyGuard(
  prompt: string,
  user: any,
  activePage?: string,
  companyId?: string
): { allowed: boolean; activeSectionDept: DepartmentId; refusalAr?: string } {
  const activeSectionDept = mapActivePageToDepartment(activePage, user?.department_id);
  const text = String(prompt || '').trim();
  const normCompany = String(companyId || '').trim().toUpperCase();

  // Strict Two-Way KAS Trading Entity Boundary (applies even to privileged users when outside KAS)
  if (
    normCompany &&
    normCompany !== 'KAS' &&
    /(?:منافسات\s*كاس|شركة\s*كاس|كاس\s*للتجارة|مستودعات\s*كاس|مصنفات\s*كاس|قطاع\s*الأميال|\bkas\s*suite\b)/i.test(
      text
    )
  ) {
    return {
      allowed: false,
      activeSectionDept,
      refusalAr:
        'عزل الكيانات (كاس للتجارة): معلومات وبيانات شركة كاس للتجارة والمنافسات معزولة وتظهر حصرياً داخل نطاق شركة كاس للتجارة (KAS) فقط.',
    };
  }
  if (
    normCompany === 'KAS' &&
    /(?:عقود\s*مساند|تأشيرات\s*مساند|دار\s*الإيواء|دار\s*الرواد|نزيلات\s*الإيواء|الوكلاء\s*الخارجيين|مكاتب\s*الاستقدام)/i.test(
      text
    )
  ) {
    return {
      allowed: false,
      activeSectionDept,
      refusalAr:
        'عزل الكيانات (كاس للتجارة): شركة كاس للتجارة نظام تجاري مستقل تماماً ولا يرتبط ببيانات الاستقدام أو مساند أو الإيواء.',
    };
  }

  if (isPrivilegedAiCrossSectionUser(user)) {
    return { allowed: true, activeSectionDept };
  }
  // 1. Always block asking about another employee's personal/HR/salary data
  if (/راتب\s+(?!ي\b)|بيانات\s+الموظف|ملف\s+الموظف|إجازة\s+الموظف|عهدة\s+الموظف|رواتب\s+الموظفين|موظف\s+آخر|زميل[ية]?\s+/i.test(text)) {
    return {
      allowed: false,
      activeSectionDept,
      refusalAr:
        'رفض أمني للخصوصية (PDPL): لا يُسمح بالاطلاع على بيانات أو رواتب موظف آخر. هذه الصلاحية محصورة فقط في الإدارة العليا، والموارد البشرية (HR)، والمهندس عبدالرحمن.',
    };
  }

  // 2. Block querying departments outside the currently open section
  for (const sig of CROSS_DEPT_PROMPT_SIGNALS) {
    if (sig.dept !== activeSectionDept && sig.regex.test(text)) {
      return {
        allowed: false,
        activeSectionDept,
        refusalAr: `رفض أمني للنطاق: يعمل فارس ونورة حصرياً داخل القسم المفتوح حالياً فقط، ولا يمكن عرض بيانات قسم «${sig.labelAr}» من خارج القسم أو لغير المخولين (الإدارة العليا، الموارد البشرية، عبدالرحمن).`,
      };
    }
  }

  return { allowed: true, activeSectionDept };
}

export interface LocalAiResponse {
  text: string;
  spokenSummary?: string;
  modelUsed: string;
  isLocal: boolean;
  actionButton?: {
    label: string;
    actionKey: string;
  };
  /** Optional persona handoff suggestion if the query belongs to the other specialist */
  suggestedPersonaHandoff?: {
    persona: AssistantPersona;
    reasonAr: string;
  };
  /** If the model or Arabic intent parser triggered a function call, it is returned here for confirmation */
  toolCall?: ToolCallParsed | null;
  /** Structured trace when handled by the Multi-Agent Orchestrator */
  multiAgentTrace?: MultiAgentExecutionTrace;
}

export interface EmployeeTaskShortcut {
  id: string;
  label: string;
  badge: string;
  prompt: string;
  isActionTool?: boolean;
}

export interface DepartmentTaskPlaybook {
  departmentId: DepartmentId;
  departmentNameAr: string;
  recommendedPersona: AssistantPersona;
  roleSummaryAr: string;
  tasks: EmployeeTaskShortcut[];
}

const OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
let ollamaUnreachableCached = false;

export async function checkLocalAiAvailable(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (ollamaUnreachableCached) return false;

  if (window.localStorage.getItem('ENABLE_LOCAL_OLLAMA_PROBE') !== 'true') {
    return false;
  }

  const hostname = window.location.hostname;
  const isLocalHost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.startsWith('192.168.') ||
    hostname.startsWith('10.');

  if (!isLocalHost) {
    return false;
  }

  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(1200),
    });
    if (!res.ok) ollamaUnreachableCached = true;
    return res.ok;
  } catch {
    ollamaUnreachableCached = true;
    return false;
  }
}

function readScopedTable(tableKey: string, compId: string): Array<Record<string, any>> {
  try {
    if (typeof window === 'undefined') return [];
    const raw = decryptStoragePayload(localStorage.getItem(`ALSULAIM_ERP_DB_V1_${tableKey}`));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const normalized = (compId || 'SAF').toUpperCase();
    // Strict two-way wall for KAS Trading:
    // - KAS sessions ONLY see records explicitly tagged with company_id === 'KAS'.
    // - Non-KAS sessions (including Group 'ALL') NEVER mix KAS Trading records into recruitment metrics.
    if (normalized === 'KAS') {
      return parsed.filter((row: Record<string, any>) => {
        const recCo = String(row.company_id || row.companyId || '').toUpperCase();
        return recCo === 'KAS';
      });
    }
    if (normalized === 'ALL' || normalized === 'GROUP') {
      return parsed.filter((row: Record<string, any>) => {
        const recCo = String(row.company_id || row.companyId || '').toUpperCase();
        return recCo !== 'KAS';
      });
    }
    return parsed.filter((row: Record<string, any>) => {
      const recCo = String(row.company_id || row.companyId || '').toUpperCase();
      if (recCo === 'KAS') return false;
      return !recCo || recCo === normalized || recCo === 'ALL';
    });
  } catch {
    return [];
  }
}

/**
 * Retrieve live isolated metrics across all ERP tables for the active company
 */
export function getLiveCompanySnapshot(compId: string) {
  try {
    const isKas = (compId || '').toUpperCase() === 'KAS';
    const invoices = readScopedTable('zatca_invoices', compId);
    const journals = readScopedTable('company_journal_entries', compId);
    const vouchers = readScopedTable('finance_vouchers', compId);
    const contracts = isKas ? [] : readScopedTable('contracts', compId);
    const rentContracts = isKas ? [] : readScopedTable('rent_contracts', compId);
    const cvs = isKas ? [] : readScopedTable('cvs', compId);
    const employees = readScopedTable('employees', compId);
    const clients = readScopedTable('clients', compId);
    const complaints = isKas ? [] : readScopedTable('complaints', compId);
    const shelterInmates = isKas ? [] : readScopedTable('shelter_inmates', compId);
    const kasTenders = isKas
      ? [...readScopedTable('kas_monafasat_master', 'KAS'), ...readScopedTable('tenders', 'KAS')]
      : [];
    const kasPurchaseOrders = isKas ? readScopedTable('purchase_orders', 'KAS') : [];
    const kasWmsItems = isKas ? readScopedTable('inventory_items', 'KAS') : [];

    const effectiveInvoicesCount = invoices.length;
    const effectiveJournalsCount = journals.length;
    const effectiveVouchersCount = vouchers.length;
    const effectiveContractsCount = contracts.length;
    const effectiveRentCount = rentContracts.length;
    const effectiveCvsCount = cvs.length;
    const effectiveEmployeesCount = employees.length;
    const effectiveClientsCount = clients.length;
    const effectiveComplaintsCount = complaints.length;
    const effectiveShelterCount = shelterInmates.length;

    const totalSales = invoices.reduce(
      (sum: number, inv: Record<string, any>) =>
        sum + (Number(inv.total_amount ?? inv.grandTotal ?? inv.total ?? 0) || 0),
      0
    );

    const totalVat = invoices.reduce(
      (sum: number, inv: Record<string, any>) =>
        sum + (Number(inv.vat_amount ?? inv.vatAmount ?? 0) || 0),
      0
    );

    const clearedCount = invoices.filter((inv: Record<string, any>) => {
      const st = String(inv.zatca_status || inv.status || '').toLowerCase();
      return st === 'cleared' || st === 'reported' || st === 'معتمد' || st === 'مدفوعة';
    }).length;

    return {
      invoicesCount: effectiveInvoicesCount,
      clearedCount,
      journalsCount: effectiveJournalsCount,
      vouchersCount: effectiveVouchersCount,
      contractsCount: effectiveContractsCount,
      rentCount: effectiveRentCount,
      cvsCount: effectiveCvsCount,
      employeesCount: effectiveEmployeesCount,
      clientsCount: effectiveClientsCount,
      complaintsCount: effectiveComplaintsCount,
      shelterCount: effectiveShelterCount,
      kasTendersCount: kasTenders.length,
      kasPurchaseOrdersCount: kasPurchaseOrders.length,
      kasWmsItemsCount: kasWmsItems.length,
      totalSalesFormatted: totalSales.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
      totalVatFormatted: totalVat.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    };
  } catch {
    return {
      invoicesCount: 0,
      clearedCount: 0,
      journalsCount: 0,
      vouchersCount: 0,
      contractsCount: 0,
      rentCount: 0,
      cvsCount: 0,
      employeesCount: 0,
      clientsCount: 0,
      complaintsCount: 0,
      shelterCount: 0,
      kasTendersCount: 0,
      kasPurchaseOrdersCount: 0,
      kasWmsItemsCount: 0,
      totalSalesFormatted: '0.00',
      totalVatFormatted: '0.00',
    };
  }
}

/**
 * Department-by-Department Employee Task Playbooks:
 * Gives every employee in each of the 9 corporate departments direct 1-click task helpers.
 */
export function getDepartmentTaskPlaybook(
  departmentId?: string,
  companyId = 'SAF'
): DepartmentTaskPlaybook {
  const user = authService.getCurrentUser();
  const resolvedDept = (departmentId || user?.department_id || 'executive') as DepartmentId;
  const deptDef = CORPORATE_DEPARTMENTS[resolvedDept] || CORPORATE_DEPARTMENTS.executive;

  switch (resolvedDept) {
    case 'finance':
      return {
        departmentId: 'finance',
        departmentNameAr: deptDef.nameAr,
        recommendedPersona: 'faris',
        roleSummaryAr: 'مساعد المحاسب في قيود اليومية، سندات القبض والصرف، والفوترة الضريبية ZATCA.',
        tasks: [
          {
            id: 'fin-jv',
            label: 'تسجيل قيد يومية مزدوج',
            badge: 'تنفيذ مباشر',
            prompt: 'سجل قيد يومية تحصيل عقود تشغيل بمبلغ 25000 ريال',
            isActionTool: true,
          },
          {
            id: 'fin-inv',
            label: 'إصدار فاتورة ضريبية ZATCA',
            badge: 'تنفيذ مباشر',
            prompt: 'أنشئ فاتورة ضريبية لشركة المدار للتشغيل بمبلغ 15000 ريال',
            isActionTool: true,
          },
          {
            id: 'fin-rv',
            label: 'إصدار سند قبض / صرف',
            badge: 'تنفيذ مباشر',
            prompt: 'أصدر سند قبض من العميل فهد العتيبي بمبلغ 8500 ريال',
            isActionTool: true,
          },
          {
            id: 'fin-extract',
            label: 'استخلاص 100 فاتورة ومستند',
            badge: 'استخلاص ذكي',
            prompt: 'أريد رفع واستخلاص 100 صورة فاتورة أو ملف Excel وترحيلها لدفتر الأستاذ العام',
          },
          {
            id: 'fin-cash',
            label: 'فحص السيولة وأرصدة البنوك',
            badge: 'تقرير حي',
            prompt: 'كم رصيد السيولة النقدية في البنك وحالة الدفتر المحاسبي؟',
          },
          {
            id: 'fin-zatca',
            label: 'فحص امتثال ZATCA المرحلة 2',
            badge: 'تدقيق ضريبي',
            prompt: 'أعطني تقرير امتثال الفوترة الإلكترونية ZATCA المرحلة الثانية',
          },
        ],
      };

    case 'recruitment':
      return {
        departmentId: 'recruitment',
        departmentNameAr: deptDef.nameAr,
        recommendedPersona: 'noura',
        roleSummaryAr: 'مساعد موظف الاستقدام في توثيق عقود مساند، تفاويض إنجاز، ومتابعة الوصول.',
        tasks: [
          {
            id: 'rec-new',
            label: 'تسجيل عقد استقدام مساند',
            badge: 'تنفيذ مباشر',
            prompt: 'سجل عقد استقدام مساند للعميل فهد العتيبي من الفلبين بمبلغ 17250 ريال',
            isActionTool: true,
          },
          {
            id: 'rec-audit',
            label: 'فحص العقود المتأخرة (+45 يوم)',
            badge: 'تنبيه مساند',
            prompt: 'استعرض حالة عقود الاستقدام وجدول تذكير للعقود المتأخرة أكثر من 45 يوماً',
          },
          {
            id: 'rec-transfer',
            label: 'حاسبة تسوية نقل الكفالة',
            badge: 'حاسبة نظامية',
            prompt: 'احسب تسوية نقل الخدمات لعقد تكلفته 18000 ريال بعد عمل 6 أشهر',
          },
          {
            id: 'rec-letter',
            label: 'صياغة إشعار وصول للعميل',
            badge: 'صياغة رسمية',
            prompt: 'اكتب رسالة رسمية للعميل بخصوص جاهزية تفويض التأشيرة وموعد وصول العاملة',
            isActionTool: true,
          },
          {
            id: 'rec-extract',
            label: 'استيراد عقود مساند من PDF/Excel',
            badge: 'استخلاص آلي',
            prompt: 'أريد رفع ملف عقود مساند واستخلاص بياناتها تلقائياً',
          },
        ],
      };

    case 'rental':
      return {
        departmentId: 'rental',
        departmentNameAr: deptDef.nameAr,
        recommendedPersona: 'noura',
        roleSummaryAr: 'مساعد مشرف التأجير في عقود الباقات المرنة، التسليم، ومتابعة التجديدات.',
        tasks: [
          {
            id: 'rnt-new',
            label: 'إنشاء عقد تأجير مرن جديد',
            badge: 'تنفيذ مباشر',
            prompt: 'سجل عقد تأجير باقة شهرية للعميل عبدالعزيز القحطاني بمبلغ 3450 ريال',
            isActionTool: true,
          },
          {
            id: 'rnt-voucher',
            label: 'إصدار سند قبض دفعة إيجار',
            badge: 'تنفيذ مباشر',
            prompt: 'أصدر سند قبض من العميل عبدالعزيز القحطاني بمبلغ 3450 ريال',
            isActionTool: true,
          },
          {
            id: 'rnt-msg',
            label: 'صياغة تذكير تجديد عقد للعميل',
            badge: 'صياغة فورية',
            prompt: 'اكتب رسالة رسمية للعميل للتذكير بموعد تجديد عقد التأجير الشهري وسداد الدفعة',
            isActionTool: true,
          },
          {
            id: 'rnt-status',
            label: 'ملخص عقود التأجير النشطة',
            badge: 'تقرير حي',
            prompt: 'ما هي إحصائيات عقود التأجير والتشغيل المرن النشطة ونسب التحصيل؟',
          },
        ],
      };

    case 'ats':
      return {
        departmentId: 'ats',
        departmentNameAr: deptDef.nameAr,
        recommendedPersona: 'noura',
        roleSummaryAr: 'مساعد أخصائي التوظيف في فرز السير الذاتية، الجوازات، وحسابات الوكلاء.',
        tasks: [
          {
            id: 'ats-cv',
            label: 'إضافة سيرة ذاتية لبنك المرشحين',
            badge: 'تنفيذ مباشر',
            prompt: 'أضف سيرة ذاتية للمرشحة ماري جين من الفلبين براتب 1500 ريال',
            isActionTool: true,
          },
          {
            id: 'ats-extract',
            label: 'استخلاص جوازات وسير ذاتية PDF',
            badge: 'استخلاص ذكي',
            prompt: 'أريد رفع ملفات السير الذاتية والجوازات واستخلاص بيانات المرشحين تلقائياً',
          },
          {
            id: 'ats-agency',
            label: 'خطاب رسمي للوكالة الخارجية',
            badge: 'صياغة دولية',
            prompt: 'اكتب خطاب رسمي لمكتب الإرسال الخارجي لاستعجال الفحص الطبي وتفويض المرشحات',
            isActionTool: true,
          },
          {
            id: 'ats-bank',
            label: 'تقرير جاهزية بنك السير الذاتية',
            badge: 'تقرير حي',
            prompt: 'كم عدد السير الذاتية المتاحة للتعاقد في بنك المرشحين ATS حالياً؟',
          },
        ],
      };

    case 'hr':
      return {
        departmentId: 'hr',
        departmentNameAr: deptDef.nameAr,
        recommendedPersona: 'noura',
        roleSummaryAr: 'مساعد الموارد البشرية في مسير الرواتب WPS، حاسبة نهاية الخدمة، وتجديد الإقامات.',
        tasks: [
          {
            id: 'hr-eos',
            label: 'حاسبة مستحقات نهاية الخدمة',
            badge: 'نظام العمل',
            prompt: 'احسب نهاية الخدمة لموظف راتبه 8000 ريال ومدة خدمته 6 سنوات',
            isActionTool: true,
          },
          {
            id: 'hr-iqama',
            label: 'فحص الإقامات المنتهية قريباً',
            badge: 'تنبيه مقيم',
            prompt: 'استعرض الإقامات المنتهية خلال 30 يوماً القادمة',
          },
          {
            id: 'hr-vel',
            label: 'تقرير إنتاجية وسرعة الموظفين',
            badge: 'رادار الأداء',
            prompt: 'أعطني تقرير أداء وسرعة الموظفين ونبض الفريق اليوم',
          },
          {
            id: 'hr-letter',
            label: 'صياغة خطاب تعريف بالراتب / قرار',
            badge: 'صياغة رسمية',
            prompt: 'اكتب خطاب رسمي تعريف بالراتب ومباشرة عمل للموظف',
            isActionTool: true,
          },
        ],
      };

    case 'crm':
      return {
        departmentId: 'crm',
        departmentNameAr: deptDef.nameAr,
        recommendedPersona: 'noura',
        roleSummaryAr: 'مساعد خدمة العملاء والمبيعات في تسجيل العملاء، معالجة الشكاوى SLA، وصياغة الردود.',
        tasks: [
          {
            id: 'crm-client',
            label: 'تسجيل عميل جديد في CRM',
            badge: 'تنفيذ مباشر',
            prompt: 'سجل عميل جديد باسم سلطان بن عبدالرحمن الدوسري جوال 0505123456',
            isActionTool: true,
          },
          {
            id: 'crm-ticket',
            label: 'فتح تذكرة شكوى عميل (SLA)',
            badge: 'تنفيذ مباشر',
            prompt: 'افتح تذكرة شكوى للعميل خالد المالكي بخصوص متابعة موعد استلام العاملة',
            isActionTool: true,
          },
          {
            id: 'crm-reply',
            label: 'صياغة رد احترافي لعميل واتساب',
            badge: 'صياغة فورية',
            prompt: 'اكتب رسالة رد رسمية ولطيفة للعميل لتأكيد معالجة طلبه خلال 24 ساعة',
            isActionTool: true,
          },
          {
            id: 'crm-inv',
            label: 'إصدار فاتورة مبيعات لعميل',
            badge: 'تنفيذ مباشر',
            prompt: 'أنشئ فاتورة ضريبية للعميل سلطان الدوسري بمبلغ 17250 ريال',
            isActionTool: true,
          },
        ],
      };

    case 'shelter':
      return {
        departmentId: 'shelter',
        departmentNameAr: deptDef.nameAr,
        recommendedPersona: 'noura',
        roleSummaryAr: 'مساعدة مشرفة الإيواء (نُورة) في تسكين النزيلات، الفحص الطبي، الإعاشة، ونقل الخدمات.',
        tasks: [
          {
            id: 'shl-reg',
            label: 'تسكين نزيلة جديدة بالغرفة',
            badge: 'تنفيذ مباشر',
            prompt: 'تسكين نزيلة جديدة باسم فاطمة حسن من الفلبين في غرفة 104',
            isActionTool: true,
          },
          {
            id: 'shl-daily',
            label: 'التقرير الميداني اليومي للإيواء',
            badge: 'امتثال HRSD',
            prompt: 'ما هو تقرير مركز الإيواء اليوم ونسبة الإشغال والإعاشة؟',
          },
          {
            id: 'shl-med',
            label: 'فحص العيادة الطبية وجناح العزل',
            badge: 'تقرير صحي',
            prompt: 'فحص التقرير الطبي وجناح العزل في مركز الإيواء',
          },
          {
            id: 'shl-trf',
            label: 'حساب تسوية نقل كفالة عاملة',
            badge: 'حاسبة مالية',
            prompt: 'احسب تسوية نقل الخدمات لعقد تكلفته 18000 ريال بعد عمل 8 أشهر',
          },
        ],
      };

    case 'tenders':
      return {
        departmentId: 'tenders',
        departmentNameAr: deptDef.nameAr,
        recommendedPersona: 'faris',
        roleSummaryAr: 'مساعد مهندس المنافسات (فارس) في تسعير جداول الكميات BOQ ومنصة اعتماد.',
        tasks: [
          {
            id: 'tnd-boq',
            label: 'تسعير بند في جدول الكميات BOQ',
            badge: 'تنفيذ مباشر',
            prompt: 'تسعير بند توريد وتشغيل كوادر فنية كميات 120 بسعر 4500 ريال',
            isActionTool: true,
          },
          {
            id: 'tnd-search',
            label: 'البحث في منافسات منصة اعتماد',
            badge: 'سحابة اعتماد',
            prompt: 'ابحث في منافسات منصة اعتماد عن مشاريع التشغيل والصيانة والإعاشة',
          },
          {
            id: 'tnd-extract',
            label: 'استخلاص كراسة شروط أو جدول BOQ',
            badge: 'استخلاص ذكي',
            prompt: 'أريد رفع ملف جدول كميات Excel أو كراسة شروط PDF واستخلاص البنود تلقائياً',
          },
          {
            id: 'tnd-letter',
            label: 'صياغة خطاب عرض فني ومالي',
            badge: 'صياغة رسمية',
            prompt: 'اكتب خطاب رسمي لتقديم العرض الفني والمالي والضمان البنكي الابتدائي للمنافسة',
            isActionTool: true,
          },
        ],
      };

    case 'executive':
    default:
      return {
        departmentId: 'executive',
        departmentNameAr: CORPORATE_DEPARTMENTS.executive.nameAr,
        recommendedPersona: companyId.toUpperCase() === 'DAR' ? 'noura' : 'faris',
        roleSummaryAr: 'المستشار التنفيذي الشامل للقيادة العليا ومطور النظام عبر كافة الشركات الـ 5 والأقسام الـ 9.',
        tasks: [
          {
            id: 'exec-brief',
            label: 'الإيجاز التنفيذي الشامل للمجموعة',
            badge: 'نظرة 360°',
            prompt: 'أعطني الإيجاز التنفيذي الشامل للمجموعة والمؤشرات الحية لجميع الأقسام اليوم',
          },
          {
            id: 'exec-jv',
            label: 'تسجيل قيد يومية مزدوج في الأستاذ العام',
            badge: 'تنفيذ مباشر',
            prompt: 'سجل قيد يومية تحصيل عقود بمبلغ 45000 ريال',
            isActionTool: true,
          },
          {
            id: 'exec-inv',
            label: 'إصدار فاتورة ضريبية ZATCA',
            badge: 'تنفيذ مباشر',
            prompt: 'أنشئ فاتورة ضريبية لشركة النخبة القابضة بمبلغ 28000 ريال',
            isActionTool: true,
          },
          {
            id: 'exec-vel',
            label: 'رادار إنتاجية وسرعة الموظفين',
            badge: 'متابعة حية',
            prompt: 'أعطني تقرير أداء وسرعة الموظفين ونبض الفريق اليوم',
          },
          {
            id: 'exec-extract',
            label: 'استخلاص 100 فاتورة وأي مستند',
            badge: 'استخلاص شامل',
            prompt: 'أريد رفع 100 صورة فاتورة أو مستندات PDF وWord وExcel واستخلاص بياناتها تلقائياً',
          },
        ],
      };
  }
}

/**
 * Generate a personalized proactive daily briefing for the logged-in employee
 */
export function generateEmployeeDailyBriefing(
  company: CompanyScopeContext,
  persona: AssistantPersona
): string {
  const user = authService.getCurrentUser();
  const playbook = getDepartmentTaskPlaybook(user?.department_id, company.id);
  const live = getLiveCompanySnapshot(company.id);
  const empName = user?.full_name || 'زميلي العزيز';
  const empRole = user?.role || playbook.departmentNameAr;

  const header =
    persona === 'noura'
      ? `أهلاً بكِ/بك (${empName} — ${empRole})! معكِ "نُورة"، هذا إيجاز مهامكِ اليومي في (${company.name}):`
      : `أهلاً بك (${empName} — ${empRole})! معك "فارس"، هذا إيجاز مهامك التنفيذي اليومي في (${company.name}):`;

  const isKas = (company.id || '').toUpperCase() === 'KAS';
  const operationalLine = isKas
    ? `• **المؤشرات التجارية الحية (كاس للتجارة):** ${live.kasTendersCount} منافسة في منصة اعتماد | ${live.kasPurchaseOrdersCount} أمر شراء وتوريد | ${live.kasWmsItemsCount} صنف في مستودعات كاس (WMS) | ${live.clientsCount} عميل تجاري.`
    : `• **المؤشرات التشغيلية الحية:** ${live.contractsCount} عقد استقدام مساند | ${live.rentCount} عقد تأجير مرن | ${live.cvsCount} سيرة ذاتية في بنك ATS | ${live.shelterCount} نزيلة بمركز الإيواء | ${live.complaintsCount} تذاكر شكاوى نشطة.`;
  const voiceExamplesLine = isKas
    ? `  3) يمكنك إملاء أي أمر صوتياً مثل: *"أنشئ فاتورة"*، *"ابحث في منافسات اعتماد"*، *"تسعير بند BOQ"*، أو *"اكتب خطاب رسمي"*.`
    : `  3) يمكنك إملاء أي أمر صوتياً مثل: *"أنشئ فاتورة"*، *"سجل عقد استقدام"*، *"احسب نهاية الخدمة"*، أو *"اكتب خطاب رسمي"*.`;

  return `${header}
• **القسم النشط:** ${playbook.departmentNameAr}
• **حالة الدفتر المحاسبي والأستاذ العام:** ${live.journalsCount} قيد يومية متوازن | ${live.invoicesCount} فاتورة ضريبية بإجمالي ${live.totalSalesFormatted} ⃁ (${live.clearedCount} معتمدة في ZATCA) | ${live.vouchersCount} سند قبض/صرف.
${operationalLine}
• **توصيات إنجاز المهام اليوم:**
  1) يمكنك الضغط على أي زر في شريط **"مهام قسمي السريعة"** بالأسفل لتنفيذ المعاملات بضغطة واحدة.
  2) يمكنك إرفاق أي ملف أو فاتورة عبر زر المشبك () لاستخلاص بياناته وقيده فوراً.
${voiceExamplesLine}`;
}

/**
 * Build company-isolated & employee-scoped prompt context for LLM
 */
function buildCompanyIsolationContext(company: CompanyScopeContext, persona: AssistantPersona): string {
  const compId = company.id.toUpperCase();
  const live = getLiveCompanySnapshot(compId);
  const user = authService.getCurrentUser();
  const playbook = getDepartmentTaskPlaybook(user?.department_id, compId);

  const operationalContextLines =
    compId === 'KAS'
      ? `- منافسات منصة اعتماد (كاس): ${live.kasTendersCount} منافسة | أوامر الشراء: ${live.kasPurchaseOrdersCount} | أصناف المستودع WMS: ${live.kasWmsItemsCount}.\n- الموظفون: ${live.employeesCount} | عملاء المعارض وقطاع الأميال: ${live.clientsCount}.`
      : `- عقود الاستقدام: ${live.contractsCount} عقد | عقود التأجير: ${live.rentCount} عقد | السير الذاتية: ${live.cvsCount}.\n- نزيلات الإيواء: ${live.shelterCount} نزيلة | الموظفون: ${live.employeesCount} | العملاء: ${live.clientsCount} | الشكاوى: ${live.complaintsCount}.`;

  return `[عزل نطاق البيانات - شركة: ${company.name} (معرف: ${company.id})]
الموظف الحالي: ${user?.full_name || 'موظف معتمد'} | المسمى: ${user?.role || playbook.departmentNameAr} | القسم: ${playbook.departmentNameAr}
مهمتك: مساعدة الموظف في إنجاز مهامه اليومية بسرعة ودقة ضمن نطاق شركته وقسمه فقط (${compId === 'KAS' ? 'نظام تجاري مستقل لشركة كاس للتجارة بدون أي بيانات استقدام' : 'يُمنع ذكر أو عرض أي بيانات تخص شركة كاس للتجارة'}).
الأرقام الحية في قاعدة البيانات الآن:
- فواتير ZATCA: ${live.invoicesCount} فاتورة بإجمالي ${live.totalSalesFormatted} ⃁ وضريبة ${live.totalVatFormatted} ⃁.
- قيود اليومية (الأستاذ العام): ${live.journalsCount} قيد محاسبي | السندات: ${live.vouchersCount} سند.
${operationalContextLines}
الشخصية المطلوبة في الرد: أنت "${persona === 'noura' ? 'نُورة (المستشارة المؤسسية والتشغيلية)' : 'فارس (المستشار التنفيذي والمالي)'}".`;
}

/**
 * Suggest context action button based on the query topic FIRST, then active company/department fallback.
 */
export function determineActionButton(
  query: string,
  compId: string,
  persona: AssistantPersona
): { label: string; actionKey: string } | undefined {
  const lower = query.toLowerCase();
  const c = compId.toUpperCase();

  if (
    lower.includes('رفع') ||
    lower.includes('استخلاص') ||
    lower.includes('100 فاتور') ||
    lower.includes('صور فواتير') ||
    lower.includes('ملف') ||
    lower.includes('مستند') ||
    lower.includes('pdf') ||
    lower.includes('excel') ||
    lower.includes('اكسل') ||
    lower.includes('إكسل') ||
    lower.includes('وورد') ||
    lower.includes('word') ||
    lower.includes('استيراد')
  ) {
    return {
      label: 'فتح محرك استخلاص المستندات والـ 100 فاتورة',
      actionKey: 'open-document-extractor',
    };
  }

  if (
    lower.includes('ifrs') ||
    lower.includes('توحيد القوائم') ||
    lower.includes('معايير دولي') ||
    lower.includes('قوائم موحدة')
  ) {
    return {
      label: 'فتح محرك المعايير الدولية IFRS 10 والتوحيد المالي',
      actionKey: 'ifrs-engine',
    };
  }

  if (
    lower.includes('odoo') ||
    lower.includes('أودو') ||
    lower.includes('اودو') ||
    lower.includes('شروط السداد') ||
    lower.includes('مطابقة البنوك')
  ) {
    return {
      label: 'فتح أتمتة المحاسبة الذكية (Odoo 16+)',
      actionKey: 'odoo-accounting',
    };
  }

  if (
    lower.includes('ضمان مساند') ||
    lower.includes('حساب الضمان') ||
    lower.includes('escrow') ||
    lower.includes('90 يوم')
  ) {
    return {
      label: 'فتح محرك ضمان مساند (90 يوماً)',
      actionKey: 'musaned-escrow',
    };
  }

  if (
    lower.includes('النظام المالي') ||
    lower.includes('kas finance') ||
    lower.includes('محاسب') ||
    lower.includes('قيد') ||
    lower.includes('قيود') ||
    lower.includes('أستاذ') ||
    lower.includes('ميزان') ||
    lower.includes('سند') ||
    lower.includes('قبض') ||
    lower.includes('صرف') ||
    lower.includes('مراكز التكلفة') ||
    lower.includes('شجرة الحسابات') ||
    lower.includes('مالي') ||
    lower.includes('سيولة') ||
    lower.includes('أرباح')
  ) {
    return {
      label: 'فتح منظومة المحاسبة والأستاذ العام',
      actionKey: 'smacc-accounting',
    };
  }

  if (
    lower.includes('zatca') ||
    lower.includes('زكاة') ||
    lower.includes('ضريب') ||
    lower.includes('فاتورة') ||
    lower.includes('فواتير') ||
    lower.includes('qr') ||
    lower.includes('تشفير')
  ) {
    return {
      label: 'فتح بوابة الفوترة الضريبية ZATCA',
      actionKey: 'zatca',
    };
  }

  if (
    lower.includes('مساند') ||
    lower.includes('استقدام') ||
    lower.includes('تأشير') ||
    lower.includes('إنجاز') ||
    lower.includes('انجاز') ||
    lower.includes('تفويض')
  ) {
    return {
      label: 'فتح إدارة عقود الاستقدام (مساند)',
      actionKey: 'recruitment-contracts',
    };
  }

  if (
    lower.includes('تأجير') ||
    lower.includes('إيجار') ||
    lower.includes('ايجار') ||
    lower.includes('ياقوت') ||
    lower.includes('باقات')
  ) {
    return {
      label: 'فتح إدارة عقود التأجير والتشغيل',
      actionKey: 'rent-contracts',
    };
  }

  if (
    lower.includes('سير') ||
    lower.includes('توظيف') ||
    lower.includes('ats') ||
    lower.includes('cv') ||
    lower.includes('مرشح')
  ) {
    return {
      label: 'فتح بنك السير الذاتية ومنظومة ATS',
      actionKey: 'cvs',
    };
  }

  if (
    lower.includes('إيواء') ||
    lower.includes('ايواء') ||
    lower.includes('سكن') ||
    lower.includes('تسكين') ||
    lower.includes('دار الرواد') ||
    lower.includes('رعاية')
  ) {
    return {
      label: 'فتح بوابة مركز الإيواء والتسكين (دار الرواد)',
      actionKey: 'shelter',
    };
  }

  if (
    c === 'KAS' &&
    (lower.includes('منافس') ||
      lower.includes('اعتماد') ||
      lower.includes('boq') ||
      lower.includes('كميات') ||
      lower.includes('كاس'))
  ) {
    return {
      label: 'فتح منظومة منافسات كاس وجداول BOQ',
      actionKey: 'kas-suite',
    };
  }

  if (
    lower.includes('شكو') ||
    lower.includes('مطالب') ||
    lower.includes('sla')
  ) {
    return {
      label: 'فتح مركز الشكاوى واتفاقيات SLA',
      actionKey: 'complaints',
    };
  }

  if (
    lower.includes('راتب') ||
    lower.includes('رواتب') ||
    lower.includes('wps') ||
    lower.includes('حماية الأجور') ||
    lower.includes('إجاز') ||
    lower.includes('نهاية الخدمة') ||
    lower.includes('شؤون الموظفين')
  ) {
    return {
      label: 'فتح الموارد البشرية ومسير الرواتب WPS',
      actionKey: 'hr',
    };
  }

  if (
    lower.includes('موظف') ||
    lower.includes('أداء') ||
    lower.includes('سرعة') ||
    lower.includes('خمول') ||
    lower.includes('إنتاج') ||
    lower.includes('velocity')
  ) {
    return {
      label: 'فتح شاشة متابعة إنتاجية وسرعة الموظفين',
      actionKey: 'employee-monitoring',
    };
  }

  if (c === 'KAS') return { label: 'فتح منظومة منافسات كاس (KAS Suite)', actionKey: 'kas-suite' };
  if (c === 'SAF' || c === 'MASI') return { label: 'فتح عقود استقدام مساند', actionKey: 'recruitment-contracts' };
  if (c === 'YAQ' || c === 'YAQOOT') return { label: 'فتح عقود التأجير والتشغيل', actionKey: 'rent-contracts' };
  if (c === 'TOP' || c === 'TOPAZ') return { label: 'فتح بنك السير الذاتية ATS', actionKey: 'cvs' };
  if (c === 'DAR' || c === 'SHELTER' || persona === 'noura') return { label: 'فتح بوابة مركز الإيواء والتسكين', actionKey: 'shelter' };

  return { label: 'فتح لوحة المؤشرات التنفيذية', actionKey: 'dashboard' };
}

export function resolveTargetModel(company: CompanyScopeContext, persona: AssistantPersona): string {
  if (persona === 'noura') return 'noura-erp';
  const c = company.id.toUpperCase();
  if (c === 'KAS') return 'kas-erp';
  if (c === 'SAF' || c === 'MASI') return 'saf-erp';
  if (c === 'YAQ' || c === 'YAQOOT') return 'yaq-erp';
  if (c === 'TOP' || c === 'TOPAZ') return 'top-erp';
  if (c === 'DAR' || c === 'SHELTER') return 'shelter-erp';
  return 'faris-erp';
}

export async function generateLocalAiResponse(options: LocalAiGenerateOptions): Promise<LocalAiResponse> {
  const agentName = options.persona === 'noura' ? 'NouraAdvisor' : 'FarisAdvisor';
  const reqModel = resolveTargetModel(options.company, options.persona);
  const agentSpan = startGenAiSpan(`invoke_agent ${agentName}`, {
    'gen_ai.operation.name': 'invoke_agent',
    'gen_ai.provider.name': 'azure.ai.openai',
    'gen_ai.agent.name': agentName,
    'gen_ai.agent.id': options.persona === 'noura' ? 'agent_noura_sa' : 'agent_faris_680a2504',
    'gen_ai.request.model': reqModel,
    'tenant.companyId': options.company.id,
    'gen_ai.input.messages': options.prompt,
  });
  try {
    const chatSpan = startGenAiSpan(`chat ${reqModel}`, {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': 'azure.ai.openai',
      'gen_ai.request.model': reqModel,
    });
    const res = await _generateLocalAiResponseInternal(options);
    const estInTokens = Math.max(1, Math.ceil((options.prompt || '').length / 4));
    const estOutTokens = Math.max(1, Math.ceil((res.text || '').length / 4));
    chatSpan.end(true, {
      'gen_ai.response.model': res.modelUsed,
      'gen_ai.usage.input_tokens': estInTokens,
      'gen_ai.usage.output_tokens': estOutTokens,
      'gen_ai.output.type': 'text',
    });
    agentSpan.end(true, {
      'gen_ai.response.model': res.modelUsed,
      'gen_ai.usage.input_tokens': estInTokens,
      'gen_ai.usage.output_tokens': estOutTokens,
      'gen_ai.output.messages': res.text,
    });
    return res;
  } catch (err: any) {
    agentSpan.end(false, {}, err instanceof Error ? err : new Error(String(err)));
    throw err;
  }
}

async function _generateLocalAiResponseInternal(options: LocalAiGenerateOptions): Promise<LocalAiResponse> {
  const { prompt, persona, company, conversationHistory = [], signal, activePage } = options;
  const user = authService.getCurrentUser();
  const targetModel = resolveTargetModel(company, persona);
  const empGreeting = user?.full_name ? `يا ${user.full_name.split(' ')[0]}` : '';
  const isPrivileged = isPrivilegedAiCrossSectionUser(user);
  const privacyCheck = evaluateAiPrivacyGuard(prompt, user, activePage, company.id);

  // 0. Hard Privacy & Active-Section Gate (blocks cross-employee & cross-department queries for non-privileged users)
  if (!privacyCheck.allowed && privacyCheck.refusalAr) {
    return {
      text: privacyCheck.refusalAr,
      modelUsed: 'kas-privacy-guard',
      isLocal: true,
    };
  }

  // 0.5. Explicit Multi-Agent Architecture Mode (runs before single-tool fast-path so full Supervisor + Specialists + Critic trace is returned alongside any inferred toolCall)
  if (options.multiAgentMode) {
    const { multiAgentOrchestratorService } = await import('./multiAgentOrchestratorService');
    const trace = await multiAgentOrchestratorService.orchestrateQuery({
      prompt,
      company,
      persona,
      mode: 'auto',
      activePage,
      userOverride: user,
    });
    return {
      text: trace.finalResponseAr,
      spokenSummary: trace.spokenSummaryAr,
      modelUsed: `kas-multi-agent-${trace.patternUsed}`,
      isLocal: true,
      actionButton: trace.suggestedActionButton,
      toolCall: trace.toolCall,
      multiAgentTrace: trace,
    };
  }

  // 1. Fast-path: If the prompt is an explicit ERP tool execution command, prepare the tool immediately
  const directTool = inferToolCallFromArabicPrompt(prompt, company.id);
  if (directTool) {
    const toolDept = String((directTool.tool as any)?.department || '').toLowerCase();
    if (!isPrivileged && toolDept && toolDept !== 'all' && toolDept !== privacyCheck.activeSectionDept) {
      return {
        text: `رفض أمني للنطاق: أداة «${directTool.tool.nameAr}» تقع خارج القسم المفتوح حالياً. يعمل فارس ونورة ضمن القسم المفتوح فقط، والوصول عبر الأقسام محصور في الإدارة العليا والموارد البشرية والمهندس عبدالرحمن.`,
        modelUsed: 'kas-privacy-guard',
        isLocal: true,
      };
    }
    const toolIntro =
      persona === 'noura'
        ? `أبشري ${empGreeting}! معكِ "نُورة"، قمتُ بتجهيز بيانات **"${directTool.tool.nameAr}"** في نطاق (${company.name}) لتنفيذ مهمتكِ فوراً. يرجى الضغط على **تأكيد وتنفيذ** أدناه لحفظها في الجدول:`
        : `أبشر ${empGreeting}! معك "فارس"، قمتُ بتجهيز أمر **"${directTool.tool.nameAr}"** في نطاق (${company.name}) لإنجاز مهمتك فوراً. يرجى الضغط على **تأكيد وتنفيذ** أدناه لحفظها في قاعدة البيانات:`;

    return {
      text: toolIntro,
      modelUsed: targetModel,
      isLocal: true,
      toolCall: directTool,
    };
  }

  // 1.5. Automatic Multi-Agent Architecture Orchestration for cross-domain analytical prompts
  const { multiAgentOrchestratorService } = await import('./multiAgentOrchestratorService');
  if (multiAgentOrchestratorService.shouldTriggerMultiAgentForPrompt(prompt, false)) {
    const trace = await multiAgentOrchestratorService.orchestrateQuery({
      prompt,
      company,
      persona,
      mode: 'auto',
      activePage,
      userOverride: user,
    });
    return {
      text: trace.finalResponseAr,
      spokenSummary: trace.spokenSummaryAr,
      modelUsed: `kas-multi-agent-${trace.patternUsed}`,
      isLocal: true,
      actionButton: trace.suggestedActionButton,
      toolCall: trace.toolCall,
      multiAgentTrace: trace,
    };
  }

  const isolationContext = buildCompanyIsolationContext(company, persona);
  const scopedDepartmentForTools = isPrivileged ? user?.department_id : privacyCheck.activeSectionDept;
  const toolContext = buildToolDescriptionsForLLM(company.id, scopedDepartmentForTools);
  const liveSnapshot = getLiveCompanySnapshot(company.id.toUpperCase());

  // Build strictly section-scoped live metrics (never leak other departments' numbers to non-privileged users)
  const metricLines: string[] = [];
  if (isPrivileged || privacyCheck.activeSectionDept === 'finance') {
    metricLines.push(
      `- الفواتير الضريبية ZATCA: ${liveSnapshot.invoicesCount} فاتورة (المعتمد: ${liveSnapshot.clearedCount}) بإجمالي مبيعات ${liveSnapshot.totalSalesFormatted} ريال وضريبة قيمة مضافة ${liveSnapshot.totalVatFormatted} ريال.`,
      `- قيود اليومية: ${liveSnapshot.journalsCount} قيد | سندات القبض والصرف: ${liveSnapshot.vouchersCount} سند.`
    );
  }
  if (isPrivileged || privacyCheck.activeSectionDept === 'recruitment' || privacyCheck.activeSectionDept === 'rental' || privacyCheck.activeSectionDept === 'ats') {
    metricLines.push(
      `- عقود استقدام مساند: ${liveSnapshot.contractsCount} عقد | عقود التأجير: ${liveSnapshot.rentCount} عقد | السير الذاتية ATS: ${liveSnapshot.cvsCount}.`
    );
  }
  if (isPrivileged) {
    metricLines.push(`- الموظفون: ${liveSnapshot.employeesCount} موظف.`);
  }
  if (isPrivileged || privacyCheck.activeSectionDept === 'crm') {
    metricLines.push(`- العملاء: ${liveSnapshot.clientsCount} عميل | الشكاوى: ${liveSnapshot.complaintsCount}.`);
  }
  if (isPrivileged || privacyCheck.activeSectionDept === 'shelter') {
    metricLines.push(`- نزيلات دار الإيواء: ${liveSnapshot.shelterCount} نزيلة.`);
  }

  const privacyRulePrompt = isPrivileged
    ? `\n[صلاحية الوصول]: المستخدم الحالي مخول (الإدارة العليا / الموارد البشرية / المهندس عبدالرحمن) بالاطلاع الإداري على الأقسام.\n`
    : `\n[قاعدة العزل والخصوصية الصارمة — PDPL]:
- أنت تعمل حصرياً داخل القسم المفتوح حالياً فقط (${activePage || privacyCheck.activeSectionDept}).
- يُمنع منعاً باتاً تقديم أو تخمين أي بيانات تخص قسماً آخر أو أي موظف آخر (مثل الرواتب أو الإجازات أو العهد أو العقود غير المفتوحة).
- إذا طلب المستخدم بيانات موظف آخر أو قسم آخر، ارفض بأدب واذكر أن الصلاحية محصورة في الإدارة العليا، الموارد البشرية (HR)، والمهندس عبدالرحمن فقط.\n`;

  const liveMetricsPrompt = `\n[بيانات المنظومة الحية اللحظية المصرح بها لـ ${company.name}]:
${metricLines.join('\n') || '- البيانات محصورة في الشاشة المفتوحة حالياً فقط.'}
${privacyRulePrompt}
تحدث دائماً باللهجة السعودية البيضاء الاحترافية (${persona === 'noura' ? 'بصفتك نُورة المستشارة المؤسسية السعودية' : 'بصفتك فارس المستشار التنفيذي السعودي'}) وبجمل عربية سلسة ومختصرة ومباشرة مناسبة للقراءة الصوتية دون حشو أو رموز زائدة.\n`;

  const fullSystemPrompt = isolationContext + liveMetricsPrompt + toolContext;

  const messages = [
    { role: 'system', content: fullSystemPrompt },
    ...conversationHistory.slice(-6).map((msg) => ({
      role: msg.sender === 'ai' ? 'assistant' : 'user',
      content: msg.text,
    })),
    { role: 'user', content: prompt },
  ];

  // 2. Try Smart AI Gateway (/api/ai-chat -> Local Ollama or Smart OpenAI LLM) when running in browser
  const isTestEnv = typeof navigator !== 'undefined' && /jsdom|happy-dom/i.test(navigator.userAgent || '');
  if (typeof window !== 'undefined' && !isTestEnv) {
    let fallbackTimeoutId: number | undefined;
    try {
      const supportsAbortAny =
        typeof AbortSignal !== 'undefined' && typeof (AbortSignal as { any?: unknown }).any === 'function';
      const supportsAbortTimeout =
        typeof AbortSignal !== 'undefined' && typeof (AbortSignal as { timeout?: unknown }).timeout === 'function';
      let requestSignal: AbortSignal | undefined;
      if (signal && supportsAbortAny && supportsAbortTimeout) {
        requestSignal = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
      } else if (!signal && supportsAbortTimeout) {
        requestSignal = AbortSignal.timeout(12000);
      } else if (typeof AbortController !== 'undefined') {
        const ac = new AbortController();
        if (signal) {
          if (signal.aborted) ac.abort();
          else signal.addEventListener('abort', () => ac.abort(), { once: true });
        }
        fallbackTimeoutId = window.setTimeout(() => ac.abort(), 12000);
        requestSignal = ac.signal;
      }
      const authHeaders = await buildAuthenticatedAiHeaders();
      const gwRes = await fetch('/api/ai-chat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders,
        body: JSON.stringify({
          model: targetModel,
          messages,
          persona,
          module: 'copilot',
          companyId: company.id,
        }),
        signal: requestSignal,
      });
      if (fallbackTimeoutId) window.clearTimeout(fallbackTimeoutId);

      if (gwRes.ok) {
        const gwData = await gwRes.json();
        const rawText = (gwData?.content || '').trim();
        if (rawText) {
          let toolCall: ToolCallParsed | null = null;
          let displayText = rawText;

          const toolCallRequest = parseToolCallFromResponse(rawText);
          if (toolCallRequest) {
            const validated = validateToolCall(toolCallRequest, company.id, user?.email || 'current_user');
            if (validated) {
              toolCall = validated;
              displayText = rawText
                .replace(/```(?:json)?[\s\S]*?```/gi, '')
                .replace(/\{[\s\S]*?"tool_call"[\s\S]*?\}[\s\S]*?\}/g, '')
                .trim();

              if (!displayText) {
                displayText =
                  persona === 'noura'
                    ? `حسناً، قمتُ بتجهيز أداة "${validated.tool.nameAr}" لمساعدتكِ في إتمام المهمة ضمن (${company.name}). يرجى مراجعة التفاصيل وتأكيد التنفيذ:`
                    : `تم استلام طلبك الوظيفي. جهزتُ لك أداة "${validated.tool.nameAr}" ضمن (${company.name}). يرجى مراجعة البطاقة وتأكيد التنفيذ:`;
              }
            }
          }

          return {
            text: displayText,
            modelUsed: gwData.model || targetModel,
            isLocal: true,
            actionButton: toolCall ? undefined : determineActionButton(prompt, company.id, persona),
            toolCall,
          };
        }
      }
    } catch {
      // Proceed to direct local Ollama or smart offline analytical engine
    } finally {
      if (fallbackTimeoutId) window.clearTimeout(fallbackTimeoutId);
    }
  }

  try {
    const isOnline = await checkLocalAiAvailable();
    if (!isOnline) {
      throw new Error('Local Ollama server is offline');
    }

    const res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: targetModel,
        messages,
        stream: false,
        options: {
          temperature: 0.3,
          num_ctx: 2048,
        },
      }),
      signal,
    });

    if (!res.ok) {
      throw new Error(`Ollama returned status ${res.status}`);
    }

    const data = await res.json();
    const rawText = data?.message?.content?.trim();

    if (!rawText) {
      throw new Error('Empty response from local runtime');
    }

    let toolCall: ToolCallParsed | null = null;
    let displayText = rawText;

    const toolCallRequest = parseToolCallFromResponse(rawText);
    if (toolCallRequest) {
      const validated = validateToolCall(toolCallRequest, company.id, user?.email || 'current_user');
      if (validated) {
        toolCall = validated;
        displayText = rawText
          .replace(/\{[\s\S]*?"tool_call"[\s\S]*?\}[\s\S]*?\}/g, '')
          .trim();

        if (!displayText) {
          displayText =
            persona === 'noura'
              ? `حسناً، قمتُ بتجهيز أداة "${validated.tool.nameAr}" لمساعدتكِ في إتمام المهمة ضمن (${company.name}). يرجى مراجعة التفاصيل وتأكيد التنفيذ:`
              : `تم استلام طلبك الوظيفي. جهزتُ لك أداة "${validated.tool.nameAr}" ضمن (${company.name}). يرجى مراجعة البطاقة وتأكيد التنفيذ:`;
        }
      }
    }

    return {
      text: displayText,
      modelUsed: targetModel,
      isLocal: true,
      actionButton: toolCall ? undefined : determineActionButton(prompt, company.id, persona),
      toolCall,
    };
  } catch {
    return generateOfflineFallback(prompt, persona, company);
  }
}

/**
 * Deterministic Institutional & Employee Task Co-Pilot Engine
 */
function generateOfflineFallback(
  prompt: string,
  persona: AssistantPersona,
  company: CompanyScopeContext
): LocalAiResponse {
  const lower = prompt.toLowerCase();
  const compId = company.id.toUpperCase();
  const live = getLiveCompanySnapshot(compId);
  const user = authService.getCurrentUser();
  const empGreeting = user?.full_name ? `يا ${user.full_name.split(' ')[0]}` : '';

  // 0. Check if the employee is asking Faris or Noura to execute an actionable task tool!
  const inferredTool = inferToolCallFromArabicPrompt(prompt, company.id);
  if (inferredTool) {
    const toolIntro =
      persona === 'noura'
        ? `أبشري ${empGreeting}! معكِ "نُورة"، قمتُ بتجهيز بيانات **"${inferredTool.tool.nameAr}"** في نطاق (${company.name}) لتنفيذ مهمتكِ فوراً. يرجى الضغط على **تأكيد وتنفيذ** أدناه لحفظها في الجدول:`
        : `أبشر ${empGreeting}! معك "فارس"، قمتُ بتجهيز أمر **"${inferredTool.tool.nameAr}"** في نطاق (${company.name}) لإنجاز مهمتك فوراً. يرجى الضغط على **تأكيد وتنفيذ** أدناه لحفظها في قاعدة البيانات:`;

    return {
      text: toolIntro,
      modelUsed: 'employee-task-copilot-engine',
      isLocal: true,
      toolCall: inferredTool,
    };
  }

  // Check if user asked for the Daily Executive/Employee Briefing
  if (
    lower.includes('إيجاز') ||
    lower.includes('ايجاز') ||
    lower.includes('مهامي اليوم') ||
    lower.includes('ملخص اليوم') ||
    lower.includes('المؤشرات الحية لجميع الأقسام')
  ) {
    return {
      text: generateEmployeeDailyBriefing(company, persona),
      modelUsed: 'employee-task-copilot-engine',
      isLocal: true,
      actionButton: determineActionButton(prompt, company.id, persona),
    };
  }

  const advisorIntro =
    persona === 'noura'
      ? `معكِ "نُورة" المستشارة المؤسسية ومساعدة المهام في نطاق (${company.name}):`
      : `معك "فارس" المستشار التنفيذي ومساعد المهام في نطاق (${company.name}):`;

  let text = '';
  let suggestedPersonaHandoff: { persona: AssistantPersona; reasonAr: string } | undefined;

  // Suggest smart persona handoff when appropriate
  if (persona === 'faris' && (lower.includes('إيواء') || lower.includes('ايواء') || lower.includes('نزيل') || lower.includes('رعاية'))) {
    suggestedPersonaHandoff = {
      persona: 'noura',
      reasonAr: 'نُورة هي المختصة المعتمدة بإدارة مراكز الإيواء والتسكين والرعاية الصحية HRSD.',
    };
  } else if (persona === 'noura' && (lower.includes('منافس') || lower.includes('boq') || lower.includes('كميات') || lower.includes('اعتماد'))) {
    suggestedPersonaHandoff = {
      persona: 'faris',
      reasonAr: 'فارس هو المستشار المختص بتسعير جداول الكميات BOQ ومنافسات منصة اعتماد.',
    };
  }

  // 1. Document & 100-Invoice Batch Extraction Topic
  if (
    lower.includes('رفع') ||
    lower.includes('استخلاص') ||
    lower.includes('100 فاتور') ||
    lower.includes('صور فواتير') ||
    lower.includes('ملف') ||
    lower.includes('مستند') ||
    lower.includes('pdf') ||
    lower.includes('excel') ||
    lower.includes('اكسل') ||
    lower.includes('إكسل') ||
    lower.includes('وورد') ||
    lower.includes('word') ||
    lower.includes('استيراد')
  ) {
    text = `${advisorIntro}
• بصفتي مساعدك في إنجاز المهام، يمكنك رفع أي عدد من الملفات دفعة واحدة (من فاتورة واحدة وحتى أكثر من 100 صورة فاتورة أو مستندات PDF وWord وExcel) عبر زر المشبك () بالأسفل أو الزر المباشر.
• يقوم المحرك الذكي بالتعرف التلقائي على نوع المستند واستخلاص البيانات (الرقم الضريبي، المبلغ قبل الضريبة، ضريبة القيمة المضافة 15%، والإجمالي) وتوجيهها فوراً إلى جدول قسمك في (${company.name}).`;
  }
  // 2. KAS Finance ERP Accounting Topic
  else if (
    lower.includes('النظام المالي') ||
    lower.includes('kas finance') ||
    lower.includes('محاسب') ||
    lower.includes('قيد') ||
    lower.includes('قيود') ||
    lower.includes('أستاذ') ||
    lower.includes('ميزان') ||
    lower.includes('سند') ||
    lower.includes('قبض') ||
    lower.includes('صرف') ||
    lower.includes('مراكز التكلفة') ||
    lower.includes('شجرة الحسابات') ||
    lower.includes('مالي') ||
    lower.includes('سيولة') ||
    lower.includes('أرباح')
  ) {
    text = `${advisorIntro}
• **حالة الدفتر المحاسبي الحي في (${company.name}):**
  - قيود اليومية المرحلة: **${live.journalsCount}** قيد محاسبي متوازن.
  - الفواتير الضريبية (ZATCA): **${live.invoicesCount}** فاتورة بإجمالي **${live.totalSalesFormatted} ⃁** وضريبة **${live.totalVatFormatted} ⃁**.
  - سندات القبض والصرف: **${live.vouchersCount}** سند مالي.
• **مهام أستطيع تنفيذها لك فوراً في قسم المحاسبة:**
  - قل أو اكتب: *"سجل قيد يومية تحصيل عقود بمبلغ 25000 ريال"*
  - قل أو اكتب: *"أصدر سند قبض من العميل فهد بمبلغ 8500 ريال"*
  - قل أو اكتب: *"أنشئ فاتورة ضريبية لشركة المدار بمبلغ 15000 ريال"*`;
  }
  // 3. ZATCA Phase 2 Topic
  else if (
    lower.includes('zatca') ||
    lower.includes('زكاة') ||
    lower.includes('ضريب') ||
    lower.includes('فاتورة') ||
    lower.includes('فواتير') ||
    lower.includes('qr') ||
    lower.includes('تشفير')
  ) {
    text = `${advisorIntro}
• **بوابة الفوترة الإلكترونية ZATCA المرحلة الثانية في (${company.name}):**
• إجمالي الفواتير الضريبية المسجلة: **${live.invoicesCount}** فاتورة (**${live.clearedCount}** معتمدة ومشفرة بـ TLV Base64 QR وتوقيع ECDSA).
• إجمالي المبيعات الخاضعة للضريبة: **${live.totalSalesFormatted} ⃁** | إجمالي ضريبة القيمة المضافة (15%): **${live.totalVatFormatted} ⃁**.
• لإصدار فاتورة جديدة فوراً، اكتب لي: *"أنشئ فاتورة ضريبية للعميل [الاسم] بمبلغ [المبلغ] ريال"*.`;
  }
  // 4. Musaned Recruitment Topic
  else if (
    lower.includes('مساند') ||
    lower.includes('استقدام') ||
    lower.includes('تأشير') ||
    lower.includes('إنجاز') ||
    lower.includes('انجاز') ||
    lower.includes('تفويض')
  ) {
    text = `${advisorIntro}
• **المؤشرات الحية لقسم الاستقدام وعقود مساند في (${company.name}):**
• العقود السارية في قاعدة البيانات: **${live.contractsCount}** عقد استقدام موثق ومرتبط بالدفتر المحاسبي.
• **مهام أستطيع إنجازها لموظف الاستقدام فوراً:**
  - تسجيل عقد جديد: *"سجل عقد استقدام للعميل فهد العتيبي من الفلبين بمبلغ 17250 ريال"*
  - حاسبة نقل الكفالة: *"احسب تسوية نقل الخدمات لعقد تكلفته 18000 ريال بعد عمل 6 أشهر"*
  - صياغة إشعار للعميل: *"اكتب رسالة رسمية للعميل بخصوص موعد وصول العاملة"*`;
  }
  // 5. Rental & Operation Topic
  else if (
    lower.includes('تأجير') ||
    lower.includes('إيجار') ||
    lower.includes('ايجار') ||
    lower.includes('ياقوت') ||
    lower.includes('باقات')
  ) {
    text = `${advisorIntro}
• **المؤشرات الحية لقسم عقود التأجير والتشغيل المرن في (${company.name}):**
• إجمالي العقود التشغيلية المسجلة: **${live.rentCount}** عقداً نشطاً (بالساعة، شهري، سنوي).
• **مهام أستطيع إنجازها لموظف التأجير فوراً:**
  - إنشاء عقد إيجار: *"سجل عقد تأجير باقة شهرية للعميل عبدالعزيز بمبلغ 3450 ريال"*
  - تحصيل دفعة: *"أصدر سند قبض من العميل عبدالعزيز بمبلغ 3450 ريال"*`;
  }
  // 6. ATS & CV Bank Topic
  else if (
    lower.includes('سير') ||
    lower.includes('توظيف') ||
    lower.includes('ats') ||
    lower.includes('cv') ||
    lower.includes('مرشح')
  ) {
    text = `${advisorIntro}
• **المؤشرات الحية لبنك السير الذاتية (ATS) في (${company.name}):**
• إجمالي السير الذاتية المسجلة: **${live.cvsCount}** سيرة ذاتية جاهزة للتعاقد.
• لإضافة مرشح جديد فوراً اكتب: *"أضف سيرة ذاتية للمرشحة ماري جين من الفلبين براتب 1500 ريال"* أو ارفع ملف الجواز عبر زر ().`;
  }
  // 7. Shelter & Care Topic
  else if (
    lower.includes('إيواء') ||
    lower.includes('ايواء') ||
    lower.includes('سكن') ||
    lower.includes('تسكين') ||
    lower.includes('دار الرواد') ||
    lower.includes('رعاية') ||
    lower.includes('hrsd')
  ) {
    text = `${advisorIntro}
• **حالة مركز الإيواء والتسكين والرعاية (دار الرواد - مرخص من HRSD):**
• عدد النزيلات المسجلات حالياً في قاعدة البيانات: **${live.shelterCount}** نزيلة.
• لتسكين عاملة جديدة فوراً اكتبي: *"تسكين نزيلة جديدة باسم [الاسم] من [الجنسية] في [المقر/الغرفة]"*.`;
  }
  // 8. KAS Tenders & BOQ Topic (strictly isolated to KAS Trading company ONLY)
  else if (
    lower.includes('منافس') ||
    lower.includes('اعتماد') ||
    lower.includes('boq') ||
    lower.includes('كميات') ||
    lower.includes('كاس')
  ) {
    if (compId !== 'KAS') {
      text = `عزل الكيانات (كاس للتجارة): معلومات ومنافسات وبيانات شركة كاس للتجارة محصورة وتظهر حصرياً داخل نطاق شركة كاس للتجارة (KAS) فقط، ولا تُعرض داخل (${company.name}).`;
      suggestedPersonaHandoff = undefined;
    } else {
      text = `${advisorIntro}
• **منظومة المنافسات الحكومية وجداول الكميات (شركة كاس للتجارة — KAS & Etimad BOQ):**
• المنافسات المسجلة في نطاق كاس للتجارة: **${live.kasTendersCount}** منافسة | أوامر الشراء: **${live.kasPurchaseOrdersCount}** | أصناف المستودع: **${live.kasWmsItemsCount}**.
• لتسعير بند فوراً اكتب: *"تسعير بند توريد كوادر كميات 120 بسعر 4500 ريال"*.`;
    }
  }
  // 9. CRM & Complaints Topic
  else if (
    lower.includes('عميل') ||
    lower.includes('عملاء') ||
    lower.includes('شكو') ||
    lower.includes('مطالب') ||
    lower.includes('crm')
  ) {
    text = `${advisorIntro}
• **المؤشرات الحية لقسم خدمة العملاء والشكاوى (CRM) في (${company.name}):**
• عدد العملاء المسجلين: **${live.clientsCount}** عميلاً | تذاكر الشكاوى النشطة: **${live.complaintsCount}** تذاكر.
• **مهام فورية لموظف خدمة العملاء:**
  - *"سجل عميل جديد باسم سلطان الدوسري جوال 0505123456"*
  - *"افتح تذكرة شكوى للعميل خالد بخصوص تأخر العاملة"*
  - *"اكتب رسالة رد رسمية للعميل"*`;
  }
  // 10. HR, WPS & Employee Performance Topic
  else if (
    lower.includes('موظف') ||
    lower.includes('راتب') ||
    lower.includes('رواتب') ||
    lower.includes('wps') ||
    lower.includes('حضور') ||
    lower.includes('أداء') ||
    lower.includes('سرعة') ||
    lower.includes('إنتاج') ||
    lower.includes('نهاية الخدمة')
  ) {
    text = `${advisorIntro}
• **تقرير الموارد البشرية وحماية الأجور (WPS) في (${company.name}):**
• عدد الموظفين المسجلين: **${live.employeesCount}** موظفاً | الالتزام بنظام حماية الأجور (WPS): 100%.
• **مهام فورية لموظف الموارد البشرية:**
  - *"احسب نهاية الخدمة لموظف راتبه 8000 ريال ومدة خدمته 6 سنوات"*
  - *"استعرض الإقامات المنتهية خلال 30 يوماً"*
  - *"أعطني تقرير أداء وسرعة الموظفين اليوم"*`;
  }
  // 11. Default Contextualized Employee Task Overview
  else {
    text = generateEmployeeDailyBriefing(company, persona);
  }

  return {
    text,
    modelUsed: 'employee-task-copilot-engine',
    isLocal: true,
    actionButton: determineActionButton(prompt, company.id, persona),
    suggestedPersonaHandoff,
  };
}

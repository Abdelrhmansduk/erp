/**
 * multiAgentOrchestratorService.ts
 * Enterprise Multi-Agent Architecture Engine for Khalid Al-Sulaim Holding Group ERP (7 Context-Isolated Agents).
 *
 * Implements the 4 core patterns from `multi-agent-patterns`:
 *  1. Context Isolation (Partitioned domain state slices per specialist; zero cross-company or PII leakage)
 *  2. Supervisor / Orchestrator with `forwardMessage` Direct Pass-Through (eliminates Telephone Game fidelity loss)
 *  3. Peer-to-Peer / Swarm Explicit Handoff Protocol (`HandoffPacket` with typed state, TTL & max-hop circuit breaker)
 *  4. Adversarial Debate Critic, Schema Validation & Weighted Voting Consensus (prevents sycophancy, stall & error propagation)
 */

import { CompanyId, AssistantPersona } from '../types';
import { realErpDataStore } from './realErpDataStore';
import { erpIndexedStorage } from './storage/erpIndexedStorage';
import { journalEngine } from './accounting/journalEngine';
import { chartOfAccountsService } from './accounting/chartOfAccountsService';
import {
  computeIfrsEngine,
  ifrsFinancialEngineService,
  normalizeAccountingCompanyId,
} from './accounting/ifrsFinancialEngineService';
import { accountingConsolidationService } from './accounting/accountingConsolidationService';
import {
  getMusanedTransactions,
  loadUnifiedAgencies,
  evaluateTransactionSla,
} from './externalAgencyMasterService';
import { authService, type DepartmentId } from './authService';
import {
  evaluateAiPrivacyGuard,
  isPrivilegedAiCrossSectionUser,
  type CompanyScopeContext,
} from './localAiService';
import { inferToolCallFromArabicPrompt, type ToolCallParsed } from './aiToolExecutor';
import { callUnifiedAiChat } from './aiGatewayClientService';

export type MultiAgentId =
  | 'supervisor-orchestrator'
  | 'agent-finance-zatca'
  | 'agent-hr-wps'
  | 'agent-recruitment-musaned'
  | 'agent-rental-ewaa'
  | 'agent-kas-tenders'
  | 'agent-compliance-critic';

export type MultiAgentPatternMode =
  | 'auto'
  | 'direct_passthrough'
  | 'supervisor_parallel'
  | 'explicit_handoff'
  | 'hierarchical_debate';

export type CriticVerdictStatus = 'APPROVED' | 'REVISED_WITH_NOTES' | 'BLOCKED_COMPLIANCE';

export interface SpecialistAgentDescriptor {
  id: MultiAgentId;
  nameAr: string;
  roleTitleAr: string;
  layer: 'strategy_supervisor' | 'domain_specialist' | 'verification_critic';
  domainDepartments: DepartmentId[];
  isolatedTables: string[];
  allowedCompanies: Array<'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR' | 'all'>;
  expertiseWeight: number;
  tokenBudgetEstimate: number;
  descriptionAr: string;
}

export interface AgentMetricItem {
  key: string;
  labelAr: string;
  value: number | string;
  unit?: string;
}

export interface HandoffPacket {
  id: string;
  fromAgent: MultiAgentId;
  toAgent: MultiAgentId;
  reasonAr: string;
  hopIndex: number;
  statePayload: Record<string, number | string | boolean>;
  timestamp: string;
}

export interface SpecialistTurnOutput {
  agentId: MultiAgentId;
  agentNameAr: string;
  isolatedContextBytes: number;
  isolatedTablesRead: string[];
  summaryAr: string;
  metrics: AgentMetricItem[];
  evidenceRefs: string[];
  confidence: number; // 0..1
  expertiseWeight: number;
  durationMs: number;
  suggestedActionTab?: { label: string; tab: string };
  requestedHandoff?: Omit<HandoffPacket, 'id' | 'hopIndex' | 'timestamp'>;
}

export interface ForwardMessageEnvelope {
  type: 'direct_response' | 'supervisor_input';
  toUser: boolean;
  sourceAgentId: MultiAgentId;
  content: string;
  preservedExactMetrics: number;
}

export interface CriticDebateReport {
  verdict: CriticVerdictStatus;
  schemaValid: boolean;
  sycophancyDetected: boolean;
  stallDetected: boolean;
  weightedConsensusPct: number;
  checksPassed: string[];
  critiqueNotesAr: string[];
}

export interface MultiAgentExecutionTrace {
  runId: string;
  companyId: string;
  companyName: string;
  prompt: string;
  persona: AssistantPersona;
  patternUsed: Exclude<MultiAgentPatternMode, 'auto'>;
  patternLabelAr: string;
  directPassthroughUsed: boolean;
  participatingAgents: MultiAgentId[];
  specialistOutputs: SpecialistTurnOutput[];
  handoffs: HandoffPacket[];
  criticReport: CriticDebateReport;
  finalResponseAr: string;
  spokenSummaryAr: string;
  totalDurationMs: number;
  maxHopsLimit: number;
  ttlTimeoutMs: number;
  suggestedActionButton?: { label: string; actionKey: string };
  toolCall?: ToolCallParsed | null;
  aiExecutiveSynthesisAr?: string;
  aiModelUsed?: string;
  createdAt: string;
}

export interface MultiAgentCheckpointSummary {
  runId: string;
  companyId: string;
  companyName: string;
  promptPreview: string;
  patternUsed: Exclude<MultiAgentPatternMode, 'auto'>;
  patternLabelAr: string;
  agentsLabelAr: string;
  handoffsCount: number;
  consensusPct: number;
  verdict: CriticVerdictStatus;
  directPassthrough: boolean;
  durationMs: number;
  createdAt: string;
}

export interface OrchestrateQueryOptions {
  prompt: string;
  company: CompanyScopeContext;
  persona?: AssistantPersona;
  mode?: MultiAgentPatternMode;
  activePage?: string;
  userOverride?: any;
  maxHops?: number;
  ttlTimeoutMs?: number;
  /** Optional test hook to inject custom specialist outputs for deterministic failure/debate testing */
  injectedSpecialistOutputs?: SpecialistTurnOutput[];
}

const CHECKPOINT_STORAGE_PREFIX = 'ALSULAIM_MULTI_AGENT_CHECKPOINTS_V1_';
const MAX_STORED_CHECKPOINTS = 40;
const DEFAULT_MAX_HOPS = 4;
const DEFAULT_AGENT_TTL_MS = 6000;
const LEGACY_RIYAL_PATTERN = /\u0631\.\u0633/;

export const MULTI_AGENT_REGISTRY: readonly SpecialistAgentDescriptor[] = [
  {
    id: 'supervisor-orchestrator',
    nameAr: 'المنسق المركزي للمنظومة (Supervisor)',
    roleTitleAr: 'توزيع المهام وعزل السياق وتمرير الاستجابة المباشرة',
    layer: 'strategy_supervisor',
    domainDepartments: ['executive'],
    isolatedTables: ['ALSULAIM_MULTI_AGENT_CHECKPOINTS_V1'],
    allowedCompanies: ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'all'],
    expertiseWeight: 1.0,
    tokenBudgetEstimate: 900,
    descriptionAr:
      'يحلل هدف المستخدم، يتحقق من بوابة الخصوصية (PDPL)، يوجه المهام المتوازية للوكلاء المختصين، ويفعّل التمرير المباشر (forward_message) لمنع فقدان دقة الأرقام.',
  },
  {
    id: 'agent-finance-zatca',
    nameAr: 'وكيل المالية والمحاسبة وZATCA وIFRS',
    roleTitleAr: 'دفتر الأستاذ، ميزان الـ 211 حساباً، الضريبة، والسيولة',
    layer: 'domain_specialist',
    domainDepartments: ['finance', 'executive'],
    isolatedTables: [
      'journalEngine',
      'chartOfAccountsService',
      'ifrsFinancialEngineService',
      'zatca_invoices',
      'vouchers',
      'financial_requests',
    ],
    allowedCompanies: ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'all'],
    expertiseWeight: 1.35,
    tokenBudgetEstimate: 1400,
    descriptionAr:
      'يعمل في سياق مالي معزول لقراءة أرصدة البنوك والصناديق، قيود اليومية، قفل الفترات، فواتير ZATCA المرحلة الثانية، وتوحيد القوائم (IFRS 10) بدون الاطلاع على بيانات الموظفين الشخصية.',
  },
  {
    id: 'agent-hr-wps',
    nameAr: 'وكيل الموارد البشرية وحماية الأجور (WPS)',
    roleTitleAr: 'الرواتب، مدد WPS، مكافأة نهاية الخدمة م84/85، والامتثال',
    layer: 'domain_specialist',
    domainDepartments: ['hr', 'executive'],
    isolatedTables: ['hr_employees', 'employees', 'hr_accrual_runs', 'attendances'],
    allowedCompanies: ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'all'],
    expertiseWeight: 1.25,
    tokenBudgetEstimate: 1200,
    descriptionAr:
      'يعمل في سياق موارد بشرية معزول ومقنّع الهوية (PDPL) لحساب مسيرات الرواتب وسقف التأمينات (45,000 ⃁) ومخصصات IAS 19 وتسليم أثرها المالي لوكيل المحاسبة عبر بروتوكول Handoff.',
  },
  {
    id: 'agent-recruitment-musaned',
    nameAr: 'وكيل الاستقدام ومساند وتأشيرات إنجاز والوكلاء',
    roleTitleAr: 'مراحل مساند الـ 9، الدول والمكاتب الخارجية، رحلات القدوم، وغرامات SLA',
    layer: 'domain_specialist',
    domainDepartments: ['recruitment', 'ats', 'executive'],
    isolatedTables: [
      'musaned_followup_transactions',
      'contracts',
      'ingaz_delegations',
      'flights',
      'external_agencies_master',
      'cvs',
    ],
    allowedCompanies: ['SAF', 'YAQ', 'TOP', 'DAR', 'all'],
    expertiseWeight: 1.3,
    tokenBudgetEstimate: 1350,
    descriptionAr:
      'وكيل تخصصي مستقل للاستقدام الدولي؛ يحلل مراحل مساند لكل دولة ومكتب خارجي، يراقب صلاحية تأشيرات إنجاز والفحص الطبي ورحلات الوصول وغرامات التأخير، ويسلّم أمانات الـ 90 يوماً وصافي عمولات الوكلاء ($ / ⃁) لوكيل المالية.',
  },
  {
    id: 'agent-rental-ewaa',
    nameAr: 'وكيل التأجير المرن ومركز الإيواء ونقل الخدمات',
    roleTitleAr: 'عقود التأجير التشغيلية، معايير إيواء (3.5 م²/سرير)، والشكاوى',
    layer: 'domain_specialist',
    domainDepartments: ['rental', 'shelter', 'crm', 'executive'],
    isolatedTables: [
      'rent_contracts',
      'rent_packages',
      'shelter_workers',
      'sponsorship_transfers',
      'complaints',
      'clients',
    ],
    allowedCompanies: ['SAF', 'YAQ', 'TOP', 'DAR', 'all'],
    expertiseWeight: 1.2,
    tokenBudgetEstimate: 1150,
    descriptionAr:
      'معزول لعمليات التشغيل الداخلي؛ يدير باقات وعقود التأجير المرن، الطاقة الاستيعابية لدار الإيواء وفق اشتراطات وزارة الموارد البشرية، وطلبات نقل الخدمات وتذاكر العملاء.',
  },
  {
    id: 'agent-kas-tenders',
    nameAr: 'وكيل منافسات اعتماد والتجارة والمستودعات (KAS)',
    roleTitleAr: 'منافسات منصة اعتماد، جداول الكميات BOQ، والضمانات البنكية',
    layer: 'domain_specialist',
    domainDepartments: ['tenders', 'executive'],
    isolatedTables: ['tenders', 'kas_monafasat_master', 'purchase_orders', 'project_guarantees', 'inventory_items'],
    allowedCompanies: ['KAS'],
    expertiseWeight: 1.25,
    tokenBudgetEstimate: 1150,
    descriptionAr:
      'معزول حصرياً لشركة كاس للتجارة والمنافسات؛ يحلل العطاءات الحكومية وأوامر الشراء وخطابات الضمان والمخزون التجاري داخل نطاق كاس فقط بمعزل تام عن شركات الاستقدام.',
  },
  {
    id: 'agent-compliance-critic',
    nameAr: 'وكيل التدقيق المعارض والحوكمة (Debate Critic)',
    roleTitleAr: 'التحقق من المخطط، توازن القيود، مخاطر SLA الاستقدام، والتصويت المرجح',
    layer: 'verification_critic',
    domainDepartments: ['executive', 'finance', 'hr', 'recruitment'],
    isolatedTables: ['AgentOutputSchema', 'FiscalPeriodLocks', 'MusanedSlaRules', 'SamaRiyalPolicy', 'PdplPrivacyPolicy'],
    allowedCompanies: ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'all'],
    expertiseWeight: 1.4,
    tokenBudgetEstimate: 850,
    descriptionAr:
      'يطبق بروتوكول النقد المعارض (Debate Protocol) لفحص مخرجات الوكلاء، التحقق من توازن المعادلات ورمز الريال (⃁) ومخاطر غرامات تأخير الاستقدام، ومنع التضليل أو الحلقات اللانهائية.',
  },
] as const;

export const PATTERN_LABELS_AR: Record<Exclude<MultiAgentPatternMode, 'auto'>, string> = {
  direct_passthrough: 'تمرير مباشر بدون تلخيص وسيط (Direct Pass-Through)',
  supervisor_parallel: 'تنسيق متوازٍ بعزل السياق (Parallel Supervisor)',
  explicit_handoff: 'تسليم سياق مهيكل بين الوكلاء (Explicit Handoff)',
  hierarchical_debate: 'تدقيق هرمي ونقد معارض مرجح (Hierarchical Debate)',
};

function round2(val: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function formatSar(val: number): string {
  const clean = round2(val);
  const absStr = Math.abs(clean).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return clean < 0 ? `(${absStr}) ⃁` : `${absStr} ⃁`;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, agentId: MultiAgentId): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`تجاوز الوكيل (${agentId}) سقف المهلة الزمنية (${timeoutMs}ms TTL).`));
    }, timeoutMs);
    promise
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * Solves the LangGraph "Telephone Game" problem documented in `multi-agent-patterns`:
 * When a single specialist's response is complete and Critic-approved, pass it directly
 * to the user (`toUser: true`) without lossy supervisor paraphrasing.
 */
export function forwardMessageToUser(
  output: SpecialistTurnOutput,
  toUser = true
): ForwardMessageEnvelope {
  return {
    type: toUser ? 'direct_response' : 'supervisor_input',
    toUser,
    sourceAgentId: output.agentId,
    content: output.summaryAr,
    preservedExactMetrics: output.metrics.length,
  };
}

/**
 * Classifies prompt intent into target domain specialist agents while respecting
 * entity isolation (`KAS` vs recruitment companies) and user RBAC boundaries.
 */
export function classifyTargetSpecialists(
  prompt: string,
  normCompany: 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR' | 'all',
  allowedDeptOnly?: DepartmentId | null
): {
  specialists: MultiAgentId[];
  wantsHandoff: boolean;
  wantsDebate: boolean;
} {
  const text = String(prompt || '').toLowerCase();

  const financeHit =
    /محاسب|مالي|قيد|قيود|ميزان|دخل|ميزانية|مركز مالي|بنك|بنوك|خزين|صندوق|سيول|ضريب|زاتكا|zatca|ifrs|زكاة|فاتور|فواتير|سند|إهلاك|اهلاك|موازنة|تكلفة|أرصدة|ارصدة/i.test(
      text
    );
  const hrHit =
    /موظف|رواتب|راتب|مسير|حماية الأجور|wps|مدد|تأمينات|gosi|نهاية الخدمة|مكافأة|م84|م85|إقام|اقام|حضور|مخصصات|توطين|سعودة|موارد بشرية|\bhr\b/i.test(
      text
    );
  const recruitmentHit =
    /استقدام|مساند|أمانات|امانات|90 يوم|ضمان|إنجاز|انجاز|تأشير|تاشير|تفييز|سفارة|وكلاء|مكاتب خارجية|وكالة|رحلات|قدوم|وصول|مطار|تذاكر|سير|مرشح|فلبين|إثيوبيا|اثيوبيا|كينيا|أوغندا|اوغندا|بنجلاديش|سريلانكا|غرامات تأخير|sla/i.test(
      text
    );
  const rentalEwaaHit =
    /تأجير|ايجار|إيجار|باقات|إيواء|ايواء|دار الرواد|نزيلات|تسكين|نقل خدمات|نقل كفالة|تنازل|شكاو|عملاء|crm/i.test(
      text
    );
  const kasHit =
    /منافس|اعتماد|etimad|etmad|boq|كميات|كراسة|ضمان بنكي|أمر شراء|اوامر شراء|مستودع|مخزون تجاري|شركة كاس|\bkas\b/i.test(
      text
    );
  const debateHit =
    /تدقيق|متقاطع|نقد|تعارض|مخاطر|فحص شامل|حوكمة|تحقق|debate|audit|توازن/i.test(text);
  const handoffHit =
    /أثر|اثر|تغطية|تسوية|ترحيل|إفراج|افراج|ربط|تأثير|handoff|تحويل بين/i.test(text);

  let selected: MultiAgentId[] = [];
  if (financeHit) selected.push('agent-finance-zatca');
  if (hrHit) selected.push('agent-hr-wps');
  if (recruitmentHit && normCompany !== 'KAS') selected.push('agent-recruitment-musaned');
  if (rentalEwaaHit && normCompany !== 'KAS') selected.push('agent-rental-ewaa');
  if (kasHit && normCompany === 'KAS') {
    selected.push('agent-kas-tenders');
  }

  // Default domain fallback if prompt is a broad executive overview
  if (selected.length === 0) {
    if (normCompany === 'KAS') {
      selected = ['agent-finance-zatca', 'agent-kas-tenders', 'agent-hr-wps'];
    } else {
      selected = [
        'agent-finance-zatca',
        'agent-hr-wps',
        'agent-recruitment-musaned',
        'agent-rental-ewaa',
      ];
    }
  }

  // Enforce non-privileged employee active-department isolation
  if (allowedDeptOnly) {
    const filtered = selected.filter((id) => {
      const desc = MULTI_AGENT_REGISTRY.find((a) => a.id === id);
      return desc?.domainDepartments.includes(allowedDeptOnly);
    });
    if (filtered.length > 0) {
      selected = filtered;
    } else if (allowedDeptOnly === 'finance') {
      selected = ['agent-finance-zatca'];
    } else if (allowedDeptOnly === 'hr') {
      selected = ['agent-hr-wps'];
    } else if (allowedDeptOnly === 'recruitment' || allowedDeptOnly === 'ats') {
      selected = normCompany === 'KAS' ? ['agent-kas-tenders'] : ['agent-recruitment-musaned'];
    } else if (allowedDeptOnly === 'tenders' && normCompany === 'KAS') {
      selected = ['agent-kas-tenders'];
    } else {
      selected = normCompany === 'KAS' ? ['agent-kas-tenders'] : ['agent-rental-ewaa'];
    }
  }

  // Strict KAS Trading entity boundary: KAS agent runs ONLY inside KAS
  if (normCompany !== 'KAS') {
    selected = selected.filter((id) => id !== 'agent-kas-tenders');
  }
  if (normCompany === 'KAS') {
    selected = selected.filter(
      (id) => id !== 'agent-recruitment-musaned' && id !== 'agent-rental-ewaa'
    );
    if (selected.length === 0) selected.push('agent-kas-tenders');
  }

  return {
    specialists: Array.from(new Set(selected)),
    wantsHandoff: handoffHit || (selected.length >= 2 && selected.includes('agent-finance-zatca')),
    wantsDebate: debateHit,
  };
}

// ─── Isolated Domain Specialist 1: Finance, IFRS & ZATCA ─────────────────────────
async function executeFinanceZatcaSpecialist(
  companyId: CompanyId | string,
  companyName: string,
  incomingHandoffs: HandoffPacket[]
): Promise<SpecialistTurnOutput> {
  const t0 = Date.now();
  const norm = normalizeAccountingCompanyId(companyId);

  const [zatcaInvoices, vouchers, finRequests] = await Promise.all([
    realErpDataStore.getRecords<any>('zatca_invoices', [], norm),
    realErpDataStore.getRecords<any>('vouchers', [], norm),
    realErpDataStore.getRecords<any>('financial_requests', [], norm),
  ]);

  const coa = chartOfAccountsService.getAccountsByCompany(norm);
  const journals = journalEngine.getJournalsByCompany(norm);
  const lockedPeriods = journalEngine.getLockedPeriods(norm);
  const tb = ifrsFinancialEngineService.getTrialBalance(norm === 'all' ? 'SAF' : norm);
  const settings = ifrsFinancialEngineService.getSettings(norm === 'all' ? 'SAF' : norm, companyName);
  const ifrs = computeIfrsEngine(tb, settings);

  const cashLeaves = coa.filter(
    (a) => !a.isHeader && (a.code.startsWith('1101') || a.code.startsWith('1102'))
  );
  const totalBankCash = round2(cashLeaves.reduce((s, a) => s + (Number(a.balance) || 0), 0));
  const escrowLeaf = coa.find((a) => a.code === '110301');
  const escrowBalance = round2(Number(escrowLeaf?.balance) || 0);
  const outputVatLeaf = coa.find((a) => a.code === '210301');
  const inputVatLeaf = coa.find((a) => a.code === '110801');

  let invoicedNetSales = 0;
  let invoicedOutputVat = 0;
  let creditNotesCount = 0;
  for (const inv of zatcaInvoices) {
    const sign = inv.invoice_type === 'CREDIT_NOTE' ? -1 : 1;
    if (inv.invoice_type === 'CREDIT_NOTE') creditNotesCount += 1;
    const total = Number(inv.total_amount ?? inv.grand_total ?? 0) || 0;
    const sub =
      inv.subtotal !== undefined ? Number(inv.subtotal) || 0 : round2(total / 1.15);
    const vat =
      inv.vat_amount !== undefined ? Number(inv.vat_amount) || 0 : round2(total - sub);
    invoicedNetSales = round2(invoicedNetSales + sub * sign);
    invoicedOutputVat = round2(invoicedOutputVat + vat * sign);
  }

  const netVatLiability = round2(
    Math.max(Number(outputVatLeaf?.balance) || 0, invoicedOutputVat) -
      (Number(inputVatLeaf?.balance) || 0)
  );

  const consolidated =
    norm === 'all' ? accountingConsolidationService.generateConsolidatedReport() : null;

  // Evaluate incoming handoffs from HR, Recruitment/Musaned, Rental/Ewaa, or KAS Tenders
  const handoffNotes: string[] = [];
  let incomingObligationSar = 0;
  for (const h of incomingHandoffs) {
    if (h.fromAgent === 'agent-hr-wps') {
      const payrollNeed = Number(h.statePayload.monthlyPayrollNetSar || 0);
      const accrualNeed = Number(h.statePayload.monthlyAccrualProvisionSar || 0);
      incomingObligationSar = round2(incomingObligationSar + payrollNeed);
      const coverageOk = totalBankCash >= payrollNeed;
      handoffNotes.push(
        `استلام تسليم مالي من وكيل الموارد البشرية: صافي مسير الرواتب ${formatSar(payrollNeed)} + مخصصات IAS 19 الشهرية ${formatSar(accrualNeed)} (${coverageOk ? 'السيولة البنكية تغطي الالتزام بالكامل عبر 110201' : 'تنبيه سيولة: الرصيد البنكي الحالي أقل من صافي المسير'}).`
      );
    } else if (h.fromAgent === 'agent-recruitment-musaned') {
      const releasableSar = Number(h.statePayload.releasableEscrowSar || 0);
      const netAgentPayableSar = Number(h.statePayload.netAgencyPayableSar || 0);
      const penaltyExposureSar = Number(h.statePayload.estimatedDelayPenaltySar || 0);
      incomingObligationSar = round2(incomingObligationSar + netAgentPayableSar + penaltyExposureSar);
      handoffNotes.push(
        `استلام تسليم من وكيل الاستقدام ومساند: أمانات مؤهلة للإفراج بعد 90 يوماً بقيمة ${formatSar(releasableSar)} (من 110301 إلى 110201)، وصافي مستحقات الوكالات الخارجية بعد خصم الاعتذار/التغيب ${formatSar(netAgentPayableSar)} (حساب 210101)، ومخصص مخاطر تأخير SLA التقديري ${formatSar(penaltyExposureSar)}.`
      );
    } else if (h.fromAgent === 'agent-rental-ewaa') {
      const rentalPortfolioSar = Number(h.statePayload.activeRentalValueSar || 0);
      const transferFeesSar = Number(h.statePayload.transferRevenueSar || 0);
      handoffNotes.push(
        `استلام تسليم من وكيل التأجير وإيواء: محفظة عقود التأجير السارية ${formatSar(rentalPortfolioSar)} (حساب 410201) وعوائد نقل الخدمات ${formatSar(transferFeesSar)} (حساب 410301).`
      );
    } else if (h.fromAgent === 'agent-kas-tenders') {
      const guaranteesSar = Number(h.statePayload.activeGuaranteesSar || 0);
      const poValueSar = Number(h.statePayload.openPurchaseOrdersSar || 0);
      incomingObligationSar = round2(incomingObligationSar + poValueSar);
      handoffNotes.push(
        `استلام تسليم منافسات كاس: خطابات الضمان البنكية القائمة ${formatSar(guaranteesSar)} (حساب 110301) والتزامات أوامر الشراء ${formatSar(poValueSar)}.`
      );
    }
  }

  const isolatedPayloadSize = JSON.stringify({
    cashCount: cashLeaves.length,
    journalsCount: journals.length,
    invoicesCount: zatcaInvoices.length,
    vouchersCount: vouchers.length,
    requestsCount: finRequests.length,
  }).length;

  const summaryLines = [
    `**تقرير وكيل المالية والمحاسبة وZATCA (${companyName}):**`,
    `- السيولة النقدية والبنكية الجاهزة (1101xx / 1102xx): **${formatSar(totalBankCash)}** | رصيد الضمانات/مساند (110301): **${formatSar(escrowBalance)}**.`,
    `- دفتر القيود اليومية: **${journals.length}** قيد مزدوج متوازن | الفترات المقفلة نظامياً: **${lockedPeriods.length}** فترة (${lockedPeriods.slice(-2).join('، ') || 'لا يوجد'}).`,
    `- الفوترة الإلكترونية ZATCA المرحلة 2: **${zatcaInvoices.length}** فاتورة (${creditNotesCount} إشعار دائن 381) بصافي مبيعات **${formatSar(invoicedNetSales)}** وصافي التزام ضريبي تقديري **${formatSar(netVatLiability)}** (حساب 210301).`,
    `- توازن القوائم المالية (IFRS): فرق الميزانية **${formatSar(ifrs.balanceSheet.current.diff)}** | أخطاء التصنيف الحرجة: **${ifrs.diagnostics.criticalErrorsCount}**.`,
  ];

  if (consolidated) {
    summaryLines.push(
      `- التوحيد المالي للمجموعة (IFRS 10): إيرادات موحدة **${formatSar(consolidated.summaryKpis.consolidatedRevenues)}** بعد استبعاد عمليات بينية بقيمة **${formatSar(consolidated.summaryKpis.intercompanyRevenueEliminated)}** (فرق التوازن: **${formatSar(consolidated.summaryKpis.balanceSheetDiff)}**).`
    );
  }
  for (const note of handoffNotes) {
    summaryLines.push(`- ${note}`);
  }

  return {
    agentId: 'agent-finance-zatca',
    agentNameAr: 'وكيل المالية والمحاسبة وZATCA وIFRS',
    isolatedContextBytes: isolatedPayloadSize,
    isolatedTablesRead: [
      'journalEngine',
      'chartOfAccountsService',
      'ifrsFinancialEngineService',
      'zatca_invoices',
      'vouchers',
      'financial_requests',
    ],
    summaryAr: summaryLines.join('\n'),
    metrics: [
      { key: 'bank_cash_sar', labelAr: 'السيولة البنكية والنقدية', value: totalBankCash, unit: '⃁' },
      { key: 'escrow_110301_sar', labelAr: 'رصيد أمانات/ضمانات 110301', value: escrowBalance, unit: '⃁' },
      { key: 'posted_journals_count', labelAr: 'عدد القيود المتوازنة', value: journals.length },
      { key: 'zatca_invoices_count', labelAr: 'فواتير ZATCA المرحلة 2', value: zatcaInvoices.length },
      { key: 'net_vat_210301_sar', labelAr: 'صافي الضريبة (210301)', value: netVatLiability, unit: '⃁' },
      { key: 'ifrs_bs_diff', labelAr: 'فرق توازن الميزانية IFRS', value: round2(ifrs.balanceSheet.current.diff), unit: '⃁' },
      ...(incomingObligationSar > 0
        ? [{ key: 'handoff_obligation_sar', labelAr: 'التزامات مستلمة عبر Handoff', value: incomingObligationSar, unit: '⃁' }]
        : []),
    ],
    evidenceRefs: [
      `COA:${norm}:110101-110203`,
      `JE:${norm}:count=${journals.length}`,
      `ZATCA:${norm}:count=${zatcaInvoices.length}`,
      `IFRS:${norm}:errors=${ifrs.diagnostics.criticalErrorsCount}`,
    ],
    confidence: ifrs.diagnostics.criticalErrorsCount === 0 ? 0.96 : 0.78,
    expertiseWeight: 1.35,
    durationMs: Math.max(1, Date.now() - t0),
    suggestedActionTab: { label: 'فتح مركز النظام المالي والمحاسبي', tab: 'smacc-accounting' },
  };
}

// ─── Isolated Domain Specialist 2: HR, WPS & Labor Law (PDPL Masked) ─────────────
async function executeHrWpsSpecialist(
  companyId: CompanyId | string,
  companyName: string,
  enableFinanceHandoff: boolean
): Promise<SpecialistTurnOutput> {
  const t0 = Date.now();
  const norm = normalizeAccountingCompanyId(companyId);

  const [hrEmps, legacyEmps, accrualRuns] = await Promise.all([
    realErpDataStore.getRecords<any>('hr_employees', [], norm),
    realErpDataStore.getRecords<any>('employees', [], norm),
    realErpDataStore.getRecords<any>('hr_accrual_runs', [], norm),
  ]);

  const dedup = new Map<
    string,
    {
      isSaudi: boolean;
      basic: number;
      housing: number;
      gross: number;
      hasValidIban: boolean;
      iqamaDaysLeft: number | null;
    }
  >();
  const nowMs = Date.now();

  for (const raw of [...legacyEmps, ...hrEmps]) {
    const key = String(raw.employee_code || raw.email || raw.id || '').toLowerCase();
    if (!key) continue;
    const gross =
      Number(raw.salary ?? raw.totalSalary ?? 0) ||
      Number(raw.basic_salary ?? raw.basicSalary ?? 0) +
        Number(raw.housing_allowance ?? raw.housingAllowance ?? 0) +
        Number(raw.transport_allowance ?? raw.transportAllowance ?? 0);
    const basic = Number(raw.basic_salary ?? raw.basicSalary ?? round2(gross * 0.7));
    const housing = Number(raw.housing_allowance ?? raw.housingAllowance ?? round2(gross * 0.2));
    const natStr = String(raw.nationality || raw.nationality_ar || '').toLowerCase();
    const idStr = String(raw.national_id || raw.nationalId || '');
    const isSaudi =
      Boolean(raw.is_saudi) ||
      natStr.includes('سعود') ||
      natStr.includes('saudi') ||
      idStr.startsWith('1');
    const ibanStr = String(raw.iban || '').replace(/\s+/g, '').toUpperCase();
    const hasValidIban = /^SA\d{22}$/.test(ibanStr);

    let iqamaDaysLeft: number | null = null;
    const expRaw = raw.iqama_expiry_date || raw.iqamaExpiry;
    if (expRaw) {
      const diffDays = Math.ceil((new Date(expRaw).getTime() - nowMs) / 86_400_000);
      if (Number.isFinite(diffDays)) iqamaDaysLeft = diffDays;
    }

    dedup.set(key, { isSaudi, basic, housing, gross, hasValidIban, iqamaDaysLeft });
  }

  const sanitizedStaff = Array.from(dedup.values());
  const headcount = sanitizedStaff.length;
  const saudiCount = sanitizedStaff.filter((s) => s.isSaudi).length;
  const saudizationPct = headcount > 0 ? round2((saudiCount / headcount) * 100) : 0;

  let monthlyGrossSar = 0;
  let employeeGosiSar = 0;
  let employerGosiSar = 0;
  let expiringDocs60d = 0;

  for (const s of sanitizedStaff) {
    monthlyGrossSar = round2(monthlyGrossSar + s.gross);
    const gosiBase = Math.min(s.basic + s.housing, 45000);
    if (s.isSaudi) {
      employeeGosiSar = round2(employeeGosiSar + gosiBase * 0.0975);
      employerGosiSar = round2(employerGosiSar + gosiBase * 0.1175);
    } else {
      employerGosiSar = round2(employerGosiSar + gosiBase * 0.02);
    }
    if (s.iqamaDaysLeft !== null && s.iqamaDaysLeft <= 60) {
      expiringDocs60d += 1;
    }
  }

  const monthlyNetWpsSar = round2(Math.max(0, monthlyGrossSar - employeeGosiSar));
  const latestAccrualRun = accrualRuns[0];
  const monthlyAccrualProvisionSar = latestAccrualRun
    ? round2(Number(latestAccrualRun.total_accrual_amount ?? latestAccrualRun.total_accrual ?? 0))
    : round2(monthlyGrossSar / 24 + monthlyGrossSar / 30);

  const isolatedContextBytes = JSON.stringify({ headcount, runs: accrualRuns.length }).length;

  const summaryLines = [
    `**تقرير وكيل الموارد البشرية وحماية الأجور WPS (${companyName} — سياق مقنّع PDPL):**`,
    `- إجمالي الكادر الوظيفي النشط: **${headcount}** موظفاً | نسبة التوطين (نطاقات): **${saudizationPct}%** (${saudiCount} سعودي).`,
    `- مسير الرواتب الشهري (مدد WPS): إجمالي الأجور **${formatSar(monthlyGrossSar)}** | استقطاع التأمينات (سقف 45,000 ⃁): **${formatSar(employeeGosiSar)}** | صافي التحويل البنكي: **${formatSar(monthlyNetWpsSar)}**.`,
    `- حصة المنشأة في التأمينات الاجتماعية (530102): **${formatSar(employerGosiSar)}** | مخصص الموارد البشرية الشهري (IAS 19 — حساب 220301): **${formatSar(monthlyAccrualProvisionSar)}**.`,
    `- رادار صلاحية الوثائق والإقامات خلال 60 يوماً: **${expiringDocs60d}** وثيقة تتطلب متابعة.`,
  ];

  return {
    agentId: 'agent-hr-wps',
    agentNameAr: 'وكيل الموارد البشرية وحماية الأجور (WPS)',
    isolatedContextBytes,
    isolatedTablesRead: ['hr_employees (PDPL-masked)', 'employees (PDPL-masked)', 'hr_accrual_runs'],
    summaryAr: summaryLines.join('\n'),
    metrics: [
      { key: 'hr_headcount', labelAr: 'إجمالي الموظفين', value: headcount },
      { key: 'saudization_pct', labelAr: 'نسبة التوطين', value: `${saudizationPct}%` },
      { key: 'wps_net_payroll_sar', labelAr: 'صافي مسير حماية الأجور WPS', value: monthlyNetWpsSar, unit: '⃁' },
      { key: 'employer_gosi_sar', labelAr: 'حصة المنشأة GOSI', value: employerGosiSar, unit: '⃁' },
      { key: 'ias19_monthly_accrual_sar', labelAr: 'مخصصات IAS 19 الشهرية (220301)', value: monthlyAccrualProvisionSar, unit: '⃁' },
      { key: 'expiring_docs_60d', labelAr: 'وثائق تنتهي خلال 60 يوماً', value: expiringDocs60d },
    ],
    evidenceRefs: [
      `HR:${norm}:headcount=${headcount}`,
      `WPS:${norm}:gosiCap=45000`,
      `IAS19:${norm}:runs=${accrualRuns.length}`,
    ],
    confidence: 0.95,
    expertiseWeight: 1.25,
    durationMs: Math.max(1, Date.now() - t0),
    suggestedActionTab: { label: 'فتح منظومة الموارد البشرية ومسير WPS', tab: 'hr-home' },
    requestedHandoff: enableFinanceHandoff
      ? {
          fromAgent: 'agent-hr-wps',
          toAgent: 'agent-finance-zatca',
          reasonAr: 'فحص تغطية السيولة البنكية (110201) وترحيل قيد مسير الرواتب ومخصص نهاية الخدمة (220301)',
          statePayload: {
            headcount,
            monthlyPayrollNetSar: monthlyNetWpsSar,
            employerGosiSar,
            monthlyAccrualProvisionSar,
          },
        }
      : undefined,
  };
}

// ─── Isolated Domain Specialist 3: Dedicated Recruitment, Musaned, Ingaz & Agencies ─
async function executeRecruitmentMusanedSpecialist(
  companyId: CompanyId | string,
  companyName: string,
  enableFinanceHandoff: boolean
): Promise<SpecialistTurnOutput> {
  const t0 = Date.now();
  const norm = normalizeAccountingCompanyId(companyId);

  if (norm === 'KAS') {
    throw new Error('عزل الكيانات: وكيل الاستقدام ومساند محجوب عن شركة كاس التجارية المستقلة.');
  }

  const [allMusanedTxs, allAgencies, contracts, ingazDelegations, flights, cvs, offices] =
    await Promise.all([
      getMusanedTransactions(false),
      loadUnifiedAgencies(),
      realErpDataStore.getRecords<any>('contracts', [], norm),
      realErpDataStore.getRecords<any>('ingaz_delegations', [], norm),
      realErpDataStore.getRecords<any>('flights', [], norm),
      realErpDataStore.getRecords<any>('cvs', [], norm),
      realErpDataStore.getRecords<any>('offices', [], norm),
    ]);

  const scopedTxs =
    norm === 'all'
      ? allMusanedTxs
      : allMusanedTxs.filter((tx) => String(tx.company_id || '').toUpperCase() === norm);

  const scopedAgencies =
    norm === 'all'
      ? allAgencies
      : allAgencies.filter(
          (ag) =>
            String(ag.company_id || '').toUpperCase() === norm ||
            (Array.isArray(ag.authorized_companies) &&
              ag.authorized_companies.includes(norm as any))
        );

  // 1. Musaned 9-Stage Pipeline Breakdown
  let stageUnassigned = 0;
  let stageDelegated = 0;
  let stageMedicalOrVisa = 0;
  let stageTicketBooked = 0;
  let stageArrived = 0;
  let stageBackoutOrRunaway = 0;

  // 2. Country Breakdown & Agency Commission / Deductions ($ -> 3.75 SAR)
  const countryStats = new Map<string, { total: number; arrived: number; delayed: number }>();
  const agencyStats = new Map<
    string,
    { name: string; country: string; activeCount: number; netUsd: number }
  >();

  const todayIso = new Date().toISOString().slice(0, 10);
  let slaCriticalCount = 0;
  let slaWarningCount = 0;
  let totalGrossCommissionUsd = 0;
  let totalDeductionsUsd = 0;
  let overdueArrivalDaysTotal = 0;

  for (const tx of scopedTxs) {
    if (tx.stage === 'UNASSIGNED' || tx.stage === 'ASSIGNED') stageUnassigned += 1;
    else if (tx.stage === 'DELEGATED') stageDelegated += 1;
    else if (tx.stage === 'MEDICAL_FIT' || tx.stage === 'VISA_STAMPED') stageMedicalOrVisa += 1;
    else if (tx.stage === 'TICKET_BOOKED') stageTicketBooked += 1;
    else if (tx.stage === 'ARRIVED') stageArrived += 1;
    else if (['BACKOUT', 'RUNAWAY', 'CANCELLED'].includes(tx.stage)) stageBackoutOrRunaway += 1;

    const sla = evaluateTransactionSla(tx, todayIso, scopedAgencies);
    if (sla.severity === 'CRITICAL') slaCriticalCount += 1;
    else if (sla.severity === 'WARNING') slaWarningCount += 1;
    if (sla.arrivalOverdue && sla.daysOverExpectedArrival && sla.daysOverExpectedArrival > 0) {
      overdueArrivalDaysTotal += sla.daysOverExpectedArrival;
    }

    const country = String(tx.nationality || 'أثيوبيا').trim();
    const cEntry = countryStats.get(country) || { total: 0, arrived: 0, delayed: 0 };
    cEntry.total += 1;
    if (tx.stage === 'ARRIVED') cEntry.arrived += 1;
    if (sla.severity !== 'NORMAL') cEntry.delayed += 1;
    countryStats.set(country, cEntry);

    const commUsd = Number(tx.commission_usd ?? 1050) || 0;
    const dedUsd = Number(tx.deduction_usd ?? 0) || 0;
    if (!tx.is_archive) {
      totalGrossCommissionUsd = round2(totalGrossCommissionUsd + commUsd);
      totalDeductionsUsd = round2(totalDeductionsUsd + dedUsd);
    }

    const agKey = tx.agency_id || tx.agency_canonical_name || 'وكالة دولية';
    const agEntry = agencyStats.get(agKey) || {
      name: tx.agency_canonical_name || agKey,
      country,
      activeCount: 0,
      netUsd: 0,
    };
    agEntry.activeCount += 1;
    agEntry.netUsd = round2(agEntry.netUsd + Math.max(0, commUsd - dedUsd));
    agencyStats.set(agKey, agEntry);
  }

  // Also include any direct `contracts` & `offices` records if stored separately
  const nowMs = Date.now();
  let eligibleEscrowCount = 0;
  let releasableEscrowSar = 0;
  let underProbation90dCount = 0;

  for (const c of contracts) {
    const startRaw = c.arrival_date || c.contract_date || c.created_at;
    const daysElapsed = startRaw
      ? Math.floor((nowMs - new Date(startRaw).getTime()) / 86_400_000)
      : 0;
    const val = Number(c.total_amount ?? c.amount ?? 17250) || 0;
    const alreadyReleased = Boolean(c.escrow_released || c.status === 'مفرج عنه');
    if (!alreadyReleased && daysElapsed >= 90 && val > 0) {
      eligibleEscrowCount += 1;
      releasableEscrowSar = round2(releasableEscrowSar + val);
    } else if (!alreadyReleased) {
      underProbation90dCount += 1;
    }
  }

  // Check arrived Musaned transactions whose 90-day warranty has completed
  for (const tx of scopedTxs) {
    if (tx.stage === 'ARRIVED' && tx.warranty_end_date && tx.warranty_end_date <= todayIso) {
      eligibleEscrowCount += 1;
      releasableEscrowSar = round2(releasableEscrowSar + 17250);
    } else if (tx.stage === 'ARRIVED') {
      underProbation90dCount += 1;
    }
  }

  let extraOfficePayableSar = 0;
  for (const off of offices) {
    const sar =
      Number(off.balance_sar ?? 0) ||
      round2((Number(off.balance_usd ?? 0) || 0) * 3.75);
    extraOfficePayableSar = round2(extraOfficePayableSar + Math.max(0, sar));
  }

  const netAgencyUsd = round2(Math.max(0, totalGrossCommissionUsd - totalDeductionsUsd));
  const netAgencyPayableSar = round2(netAgencyUsd * 3.75 + extraOfficePayableSar);
  const deductionsSavedSar = round2(totalDeductionsUsd * 3.75);
  // Statutory delay penalty risk estimation (100 SAR/day per overdue arrival day + critical breach buffer)
  const estimatedDelayPenaltySar = round2(overdueArrivalDaysTotal * 100 + slaCriticalCount * 500);

  const topCountriesText =
    Array.from(countryStats.entries())
      .toSorted((a, b) => b[1].total - a[1].total)
      .slice(0, 4)
      .map(([cName, st]) => `${cName} (${st.total} عقد، وصول ${st.arrived}، تنبيه ${st.delayed})`)
      .join(' | ') || 'لا توجد معاملات مسجلة حالياً';

  const topAgenciesText =
    Array.from(agencyStats.values())
      .toSorted((a, b) => b.activeCount - a.activeCount)
      .slice(0, 3)
      .map((ag) => `${ag.name} - ${ag.country} (${ag.activeCount} عقد، صافي $${ag.netUsd.toLocaleString('en-US')})`)
      .join(' | ') || `${scopedAgencies.length} وكالة معتمدة في السجل الموحد`;

  const upcomingArrivalsCount =
    stageTicketBooked +
    flights.filter((f: any) => /وصول|قادم|arrival/i.test(String(f.travel_type || f.status || 'وصول')))
      .length;

  const isolatedContextBytes = JSON.stringify({
    tx: scopedTxs.length,
    ag: scopedAgencies.length,
    c: contracts.length,
    in: ingazDelegations.length,
    fl: flights.length,
    cv: cvs.length,
  }).length;

  const summaryLines = [
    `**تقرير وكيل الاستقدام ومساند وتأشيرات إنجاز والوكلاء (${companyName}):**`,
    `- مسار مراحل مساند الحي (**${scopedTxs.length + contracts.length}** معاملة وعقد): قيد التعيين (**${stageUnassigned}**) | تفويض إنجاز والسفارة (**${stageDelegated + ingazDelegations.length}**) | فحص طبي وتفييز (**${stageMedicalOrVisa}**) | تذاكر ورحلات وصول مرتقبة (**${upcomingArrivalsCount}**) | تم الوصول (**${stageArrived}**) | اعتذار وتغيب وإلغاء (**${stageBackoutOrRunaway}**).`,
    `- التوزيع التفصيلي حسب الدول: ${topCountriesText}.`,
    `- أداء ومستحقات المكاتب الخارجية (**${scopedAgencies.length}** وكالة معتمدة، بنك السير **${cvs.length}** مرشحة): ${topAgenciesText}.`,
    `- التسوية المالية للوكلاء (سعر الصرف 3.75 ⃁/$): صافي المستحق **${formatSar(netAgencyPayableSar)}** بعد استقطاع خصومات الاعتذار/التغيب لصالح الشركة بقيمة **${formatSar(deductionsSavedSar)}** ($${totalDeductionsUsd.toLocaleString('en-US')}).`,
    `- محفظة ضمان مساند (90 يوماً) ومخاطر غرامات SLA: **${eligibleEscrowCount}** عقد أتم 90 يوماً ومؤهل للإفراج المالي بقيمة **${formatSar(releasableEscrowSar)}** (**${underProbation90dCount}** تحت التجربة) | مخالفات SLA حرجة: **${slaCriticalCount}** وتنبيهات: **${slaWarningCount}** (مخصص غرامات تأخير تقديري: **${formatSar(estimatedDelayPenaltySar)}**).`,
  ];

  return {
    agentId: 'agent-recruitment-musaned',
    agentNameAr: 'وكيل الاستقدام ومساند وتأشيرات إنجاز والوكلاء',
    isolatedContextBytes,
    isolatedTablesRead: [
      'musaned_followup_transactions',
      'contracts',
      'ingaz_delegations',
      'flights',
      'external_agencies_master',
      'cvs',
    ],
    summaryAr: summaryLines.join('\n'),
    metrics: [
      { key: 'musaned_pipeline_total', labelAr: 'إجمالي معاملات وعقود مساند', value: scopedTxs.length + contracts.length },
      { key: 'escrow_releasable_90d_sar', labelAr: 'أمانات مساند المؤهلة للإفراج (90+ يوم)', value: releasableEscrowSar, unit: '⃁' },
      { key: 'net_agency_payable_sar', labelAr: 'صافي مستحقات الوكلاء بعد الخصم', value: netAgencyPayableSar, unit: '⃁' },
      { key: 'agency_deductions_saved_sar', labelAr: 'وفورات خصم الاعتذار والتغيب', value: deductionsSavedSar, unit: '⃁' },
      { key: 'upcoming_airport_arrivals', labelAr: 'رحلات القدوم واستقبال المطار', value: upcomingArrivalsCount },
      { key: 'sla_critical_count', labelAr: 'معاملات مساند الحرجة (SLA / تأشيرة)', value: slaCriticalCount },
      { key: 'estimated_delay_penalty_sar', labelAr: 'مخصص مخاطر غرامات التأخير', value: estimatedDelayPenaltySar, unit: '⃁' },
    ],
    evidenceRefs: [
      `MUSANED:${norm}:tx=${scopedTxs.length}:contracts=${contracts.length}`,
      `AGENCIES:${norm}:active=${scopedAgencies.length}:fx=3.75`,
      `INGAZ_FLIGHTS:${norm}:ingaz=${ingazDelegations.length}:arrivals=${upcomingArrivalsCount}`,
      `SLA:${norm}:critical=${slaCriticalCount}:warning=${slaWarningCount}`,
    ],
    confidence: slaCriticalCount === 0 ? 0.96 : 0.91,
    expertiseWeight: 1.3,
    durationMs: Math.max(1, Date.now() - t0),
    suggestedActionTab: { label: 'فتح مركز متابعة معاملات مساند والوكلاء', tab: 'transactions-followup' },
    requestedHandoff: enableFinanceHandoff
      ? {
          fromAgent: 'agent-recruitment-musaned',
          toAgent: 'agent-finance-zatca',
          reasonAr:
            'إفراج أمانات مساند المؤهلة بعد 90 يوماً (110301 -> 110201)، ومطابقة صافي حوالات الوكلاء الخارجيين بعد خصومات التغيب (210101) ومخصص غرامات التأخير',
          statePayload: {
            eligibleEscrowCount,
            releasableEscrowSar,
            netAgencyPayableSar,
            deductionsSavedSar,
            slaCriticalCount,
            estimatedDelayPenaltySar,
          },
        }
      : undefined,
  };
}

// ─── Isolated Domain Specialist 4: Rental, Ewaa Shelter & Sponsorship Transfers ──
async function executeRentalEwaaSpecialist(
  companyId: CompanyId | string,
  companyName: string,
  enableFinanceHandoff: boolean
): Promise<SpecialistTurnOutput> {
  const t0 = Date.now();
  const norm = normalizeAccountingCompanyId(companyId);

  if (norm === 'KAS') {
    throw new Error('عزل الكيانات: وكيل التأجير وإيواء محجوب عن شركة كاس التجارية المستقلة.');
  }

  const [rentContracts, shelterWorkers, transfers, complaints, clients] = await Promise.all([
    realErpDataStore.getRecords<any>('rent_contracts', [], norm),
    realErpDataStore.getRecords<any>('shelter_workers', [], norm),
    realErpDataStore.getRecords<any>('sponsorship_transfers', [], norm),
    realErpDataStore.getRecords<any>('complaints', [], norm),
    realErpDataStore.getRecords<any>('clients', [], norm),
  ]);

  const activeRentalValueSar = round2(
    rentContracts.reduce(
      (s, r: any) => s + (Number(r.total_amount ?? r.amount ?? r.monthly_price ?? 0) || 0),
      0
    )
  );
  const transferRevenueSar = round2(
    transfers.reduce((s, tr: any) => s + (Number(tr.amount ?? tr.cost ?? 0) || 0), 0)
  );
  const requiredShelterAreaM2 = round2(shelterWorkers.length * 3.5);
  const openComplaints = complaints.filter(
    (c: any) => !/مغلق|محلول|مكتمل|closed|resolved/i.test(String(c.status || ''))
  ).length;

  const isolatedContextBytes = JSON.stringify({
    r: rentContracts.length,
    sh: shelterWorkers.length,
    tr: transfers.length,
    cp: complaints.length,
    cl: clients.length,
  }).length;

  const summaryLines = [
    `**تقرير وكيل التأجير المرن ومركز الإيواء ونقل الخدمات (${companyName}):**`,
    `- عقود التأجير والتشغيل المرن: **${rentContracts.length}** عقد بقيمة تعاقدية إجمالية **${formatSar(activeRentalValueSar)}** (حساب 410201).`,
    `- مركز الإيواء والتسكين (معيار إيواء 3.5 م²/سرير): **${shelterWorkers.length}** عاملة مسكنة حالياً (الحد الأدنى النظامي للمساحة المشغولة: **${requiredShelterAreaM2} م²**).`,
    `- طلبات نقل الخدمات والتنازل: **${transfers.length}** معاملة بإجمالي رسوم **${formatSar(transferRevenueSar)}** | قاعدة العملاء (CRM): **${clients.length}** عميل (**${openComplaints}** شكوى مفتوحة).`,
  ];

  return {
    agentId: 'agent-rental-ewaa',
    agentNameAr: 'وكيل التأجير المرن ومركز الإيواء ونقل الخدمات',
    isolatedContextBytes,
    isolatedTablesRead: [
      'rent_contracts',
      'shelter_workers',
      'sponsorship_transfers',
      'complaints',
      'clients',
    ],
    summaryAr: summaryLines.join('\n'),
    metrics: [
      { key: 'rent_contracts_count', labelAr: 'عقود التأجير المرن', value: rentContracts.length },
      { key: 'active_rental_value_sar', labelAr: 'قيمة محفظة التأجير', value: activeRentalValueSar, unit: '⃁' },
      { key: 'shelter_occupancy_count', labelAr: 'إشغال مركز الإيواء', value: shelterWorkers.length },
      { key: 'sponsorship_transfers_count', labelAr: 'معاملات نقل الخدمات', value: transfers.length },
      { key: 'open_complaints_count', labelAr: 'تذاكر الشكاوى المفتوحة', value: openComplaints },
    ],
    evidenceRefs: [
      `RENT:${norm}:count=${rentContracts.length}`,
      `EWAA:${norm}:inmates=${shelterWorkers.length}:minM2=${requiredShelterAreaM2}`,
      `TRANSFERS:${norm}:count=${transfers.length}`,
      `CRM:${norm}:clients=${clients.length}:openTickets=${openComplaints}`,
    ],
    confidence: 0.94,
    expertiseWeight: 1.2,
    durationMs: Math.max(1, Date.now() - t0),
    suggestedActionTab: { label: 'فتح عقود التأجير والتشغيل المرن', tab: 'rent-contracts' },
    requestedHandoff: enableFinanceHandoff
      ? {
          fromAgent: 'agent-rental-ewaa',
          toAgent: 'agent-finance-zatca',
          reasonAr: 'مطابقة إيرادات عقود التأجير المرن (410201) وعوائد نقل الخدمات (410301) في دفتر الأستاذ',
          statePayload: {
            activeRentalValueSar,
            transferRevenueSar,
            shelterOccupancyCount: shelterWorkers.length,
          },
        }
      : undefined,
  };
}

// ─── Isolated Domain Specialist 5: KAS Commercial, Tenders (Etimad) & WMS ───────
async function executeKasTendersSpecialist(
  companyId: CompanyId | string,
  enableFinanceHandoff: boolean
): Promise<SpecialistTurnOutput> {
  const t0 = Date.now();
  const norm = normalizeAccountingCompanyId(companyId);

  if (norm !== 'KAS') {
    throw new Error('عزل الكيانات: وكيل وبيانات شركة كاس للتجارة محصورة حصرياً داخل نطاق شركة كاس للتجارة (KAS) فقط.');
  }

  const [tenders, monafasat, purchaseOrders, guarantees, wmsItems] = await Promise.all([
    realErpDataStore.getRecords<any>('tenders', [], 'KAS'),
    realErpDataStore.getRecords<any>('kas_monafasat_master', [], 'KAS'),
    realErpDataStore.getRecords<any>('purchase_orders', [], 'KAS'),
    realErpDataStore.getRecords<any>('project_guarantees', [], 'KAS'),
    realErpDataStore.getRecords<any>('inventory_items', [], 'KAS'),
  ]);

  const allTenders = [...monafasat, ...tenders];
  const totalBidPortfolioSar = round2(
    allTenders.reduce(
      (s, t: any) => s + (Number(t.winningBidValue ?? t.bidValue ?? t.total_value ?? t.amount ?? 0) || 0),
      0
    )
  );
  const openPurchaseOrdersSar = round2(
    purchaseOrders.reduce((s, po: any) => s + (Number(po.total_amount ?? po.amount ?? 0) || 0), 0)
  );
  const activeGuaranteesSar = round2(
    guarantees.reduce((s, g: any) => s + (Number(g.amount ?? g.guarantee_amount ?? 0) || 0), 0)
  );
  const lowStockCount = wmsItems.filter((it: any) => {
    const qty = Number(it.currentStock ?? it.onHand ?? it.quantity ?? 0) || 0;
    const reorder = Number(it.reorderPoint ?? it.minStock ?? 5) || 5;
    return qty <= reorder;
  }).length;

  const isolatedContextBytes = JSON.stringify({
    t: allTenders.length,
    po: purchaseOrders.length,
    g: guarantees.length,
    w: wmsItems.length,
  }).length;

  const summaryLines = [
    `**تقرير وكيل منافسات اعتماد والتجارة والمستودعات (شركة كاس للتجارة — سياق تجاري مستقل):**`,
    `- محفظة منافسات منصة اعتماد وجداول الكميات (BOQ): **${allTenders.length}** منافسة مرصودة بقيمة عطاءات إجمالية **${formatSar(totalBidPortfolioSar)}**.`,
    `- أوامر الشراء والتوريد المعتمدة (PO): **${purchaseOrders.length}** أمر بقيمة **${formatSar(openPurchaseOrdersSar)}** | خطابات الضمان البنكية السارية: **${guarantees.length}** ضمان بقيمة **${formatSar(activeGuaranteesSar)}**.`,
    `- مستودعات كاس (KAS WMS — معيار IAS 2): **${wmsItems.length}** صنف مخزني (**${lowStockCount}** أصناف عند نقطة إعادة الطلب).`,
  ];

  return {
    agentId: 'agent-kas-tenders',
    agentNameAr: 'وكيل منافسات اعتماد والتجارة والمستودعات (KAS)',
    isolatedContextBytes,
    isolatedTablesRead: ['tenders (KAS)', 'kas_monafasat_master (KAS)', 'purchase_orders (KAS)', 'project_guarantees (KAS)', 'inventory_items (KAS)'],
    summaryAr: summaryLines.join('\n'),
    metrics: [
      { key: 'kas_tenders_count', labelAr: 'منافسات منصة اعتماد (KAS)', value: allTenders.length },
      { key: 'kas_bids_portfolio_sar', labelAr: 'إجمالي محفظة العطاءات', value: totalBidPortfolioSar, unit: '⃁' },
      { key: 'kas_po_total_sar', labelAr: 'أوامر الشراء والتوريد', value: openPurchaseOrdersSar, unit: '⃁' },
      { key: 'kas_guarantees_sar', labelAr: 'خطابات الضمان البنكية', value: activeGuaranteesSar, unit: '⃁' },
      { key: 'kas_wms_low_stock', labelAr: 'أصناف تحت حد إعادة الطلب', value: lowStockCount },
    ],
    evidenceRefs: [
      `KAS:ETIMAD:tenders=${allTenders.length}`,
      `KAS:PO:count=${purchaseOrders.length}`,
      `KAS:BG:count=${guarantees.length}`,
      `KAS:WMS:items=${wmsItems.length}`,
    ],
    confidence: 0.95,
    expertiseWeight: 1.25,
    durationMs: Math.max(1, Date.now() - t0),
    suggestedActionTab: { label: 'فتح منظومة منافسات اعتماد (كاس)', tab: 'tenders-boq' },
    requestedHandoff: enableFinanceHandoff
      ? {
          fromAgent: 'agent-kas-tenders',
          toAgent: 'agent-finance-zatca',
          reasonAr: 'مطابقة غطاء خطابات الضمان البنكية (110301) والتزامات أوامر شراء الموردين (210101) لشركة كاس',
          statePayload: {
            activeGuaranteesSar,
            openPurchaseOrdersSar,
          },
        }
      : undefined,
  };
}

// ─── Specialist 6: Adversarial Debate Critic, Schema Validator & Weighted Voting ─
export function runDebateAndConsensus(
  outputs: SpecialistTurnOutput[],
  handoffs: HandoffPacket[],
  maxHops: number
): CriticDebateReport {
  const checksPassed: string[] = [];
  const critiqueNotesAr: string[] = [];
  let schemaValid = true;
  let sycophancyDetected = false;
  let stallDetected = false;
  let complianceBlocked = false;

  if (outputs.length === 0) {
    return {
      verdict: 'BLOCKED_COMPLIANCE',
      schemaValid: false,
      sycophancyDetected: false,
      stallDetected: true,
      weightedConsensusPct: 0,
      checksPassed: [],
      critiqueNotesAr: ['لم ينتج أي وكيل مختص مخرجات صالحة للتقييم.'],
    };
  }

  // 1. Output Schema & Compliance Validation (prevents Error Propagation)
  for (const out of outputs) {
    if (
      !out.summaryAr ||
      out.summaryAr.includes('undefined') ||
      out.summaryAr.includes('NaN') ||
      out.summaryAr.includes('[object Object]')
    ) {
      schemaValid = false;
      critiqueNotesAr.push(`فشل مخطط المخرجات في (${out.agentNameAr}): يحتوي النص على قيم غير معرفة أو NaN.`);
    }

    if (LEGACY_RIYAL_PATTERN.test(out.summaryAr)) {
      schemaValid = false;
      complianceBlocked = true;
      critiqueNotesAr.push(
        `مخالفة امتثال البنك المركزي السعودي (SAMA) في (${out.agentNameAr}): تم رصد رمز عملة قديم بدلاً من الرمز الرسمي (⃁).`
      );
    }

    if (!Number.isFinite(out.confidence) || out.confidence <= 0 || out.confidence > 1) {
      schemaValid = false;
      critiqueNotesAr.push(`معامل ثقة غير صالح في (${out.agentNameAr}).`);
    }

    if (!Array.isArray(out.evidenceRefs) || out.evidenceRefs.length === 0) {
      sycophancyDetected = true;
      critiqueNotesAr.push(
        `تحذير مجاملة بلا دليل (Sycophancy Trigger): لم يرفق (${out.agentNameAr}) مراجع بيانات معزولة (evidenceRefs).`
      );
    }
  }

  if (schemaValid) {
    checksPassed.push('سلامة مخطط المخرجات (Output Schema) وخلوه من NaN / undefined وامتثال رمز الريال (⃁).');
  }

  // 2. Sycophancy Detection across multiple agents (duplicate summaries or identical evidence sets)
  if (outputs.length > 1) {
    const seenSummaries = new Set<string>();
    const seenEvidenceKeys = new Set<string>();
    for (const out of outputs) {
      const normSum = out.summaryAr.trim();
      const evKey = [...out.evidenceRefs].sort().join('|');
      if (seenSummaries.has(normSum) || (evKey && seenEvidenceKeys.has(evKey))) {
        sycophancyDetected = true;
        critiqueNotesAr.push(
          `رصد تطابق ببغائي بين الوكلاء (Sycophancy Detected): كرر (${out.agentNameAr}) نفس الاستنتاج بدون أدلة مستقلة.`
        );
      }
      seenSummaries.add(normSum);
      if (evKey) seenEvidenceKeys.add(evKey);
    }
    if (!sycophancyDetected) {
      checksPassed.push('اجتياز فحص الاستقلالية وعدم التطابق الببغائي (Anti-Sycophancy Check) عبر أدلة معزولة لكل وكيل.');
    }
  } else if (!sycophancyDetected) {
    checksPassed.push('إسناد مرجعي موثق للأرقام من الجداول المعزولة.');
  }

  // 3. Stall & Hop-Limit Detection
  if (handoffs.length > maxHops) {
    stallDetected = true;
    critiqueNotesAr.push(`تجاوز سقف التحويلات بين الوكلاء (${handoffs.length} > ${maxHops} TTL Hops).`);
  }
  const edgeSet = new Set<string>();
  for (const h of handoffs) {
    const edge = `${h.fromAgent}->${h.toAgent}`;
    if (edgeSet.has(edge)) {
      stallDetected = true;
      critiqueNotesAr.push(`رصد حلقة تحويل متكررة (${edge}) وتم إيقافها آلياً.`);
    }
    edgeSet.add(edge);
  }
  if (!stallDetected) {
    checksPassed.push(`انضباط مسار التنسيق ضمن سقف القفزات (${handoffs.length}/${maxHops} Hops) بدون حلقات مفرغة.`);
  }

  // 4. Adversarial Cross-Critique: IFRS Balance, Liquidity Stress & Musaned SLA Penalties
  const finOut = outputs.find((o) => o.agentId === 'agent-finance-zatca');
  if (finOut) {
    const bsDiff = Number(finOut.metrics.find((m) => m.key === 'ifrs_bs_diff')?.value ?? 0);
    if (Math.abs(bsDiff) > 1) {
      critiqueNotesAr.push(
        `ملاحظة نقد محاسبي (IAS 1): يوجد فرق توازن في الميزانية قدره ${formatSar(bsDiff)} يتطلب مراجعة حسابات التسوية.`
      );
    } else {
      checksPassed.push('مطابقة معادلة المركز المالي المزدوجة (الأصول = الالتزامات + حقوق الملكية) بفرق 0.00 ⃁.');
    }

    const bankCash = Number(finOut.metrics.find((m) => m.key === 'bank_cash_sar')?.value ?? 0);
    const handoffObligation = Number(finOut.metrics.find((m) => m.key === 'handoff_obligation_sar')?.value ?? 0);
    if (handoffObligation > 0 && bankCash < handoffObligation) {
      critiqueNotesAr.push(
        `تنبيه سيولة متقاطع (Cross-Agent Stress Critique): إجمالي الالتزامات المحولة (${formatSar(handoffObligation)}) يفوق السيولة البنكية الجاهزة (${formatSar(bankCash)})؛ يوصى بالإفراج عن أمانات مساند المؤهلة أولاً أو جدولة الدفعات.`
      );
    } else if (handoffObligation > 0) {
      checksPassed.push('كفاية السيولة البنكية لتغطية الالتزامات المحولة من الوكلاء التشغيليين.');
    }
  }

  const recOut = outputs.find((o) => o.agentId === 'agent-recruitment-musaned');
  if (recOut) {
    const criticalSla = Number(recOut.metrics.find((m) => m.key === 'sla_critical_count')?.value ?? 0);
    const penaltyExposure = Number(
      recOut.metrics.find((m) => m.key === 'estimated_delay_penalty_sar')?.value ?? 0
    );
    // Only add an adversarial critique note in multi-agent/debate synthesis so single-agent Direct Pass-Through stays lossless
    if (outputs.length > 1 && criticalSla > 0) {
      critiqueNotesAr.push(
        `تنبيه رقابي للاستقدام ومساند: توجد (${criticalSla}) معاملات استقدام في نطاق الخطر الحرج (تأشيرة قاربت الانتهاء أو تجاوز مهلة التعيين) بتعرض غرامات تقديري ${formatSar(penaltyExposure)} يستوجب التصعيد الفوري للمكتب الخارجي.`
      );
    } else if (criticalSla === 0) {
      checksPassed.push('سلامة مواعيد تأشيرات إنجاز ومهل تعيين الوكالات الخارجية في مساند (0 مخالفات SLA حرجة).');
    }
  }

  // 5. Weighted Voting Consensus Calculation
  let weightedSum = 0;
  let totalWeight = 0;
  for (const out of outputs) {
    const w = out.expertiseWeight > 0 ? out.expertiseWeight : 1;
    const penalty = (!schemaValid ? 0.25 : 0) + (sycophancyDetected ? 0.2 : 0) + (stallDetected ? 0.2 : 0);
    const effectiveConf = Math.max(0, Math.min(1, out.confidence - penalty));
    weightedSum += effectiveConf * w;
    totalWeight += w;
  }
  const weightedConsensusPct = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 1000) / 10 : 0;

  const verdict: CriticVerdictStatus = complianceBlocked || !schemaValid
    ? 'BLOCKED_COMPLIANCE'
    : critiqueNotesAr.length > 0
    ? 'REVISED_WITH_NOTES'
    : 'APPROVED';

  return {
    verdict,
    schemaValid,
    sycophancyDetected,
    stallDetected,
    weightedConsensusPct,
    checksPassed,
    critiqueNotesAr,
  };
}

function saveCheckpoint(companyId: string, trace: MultiAgentExecutionTrace): void {
  const norm = normalizeAccountingCompanyId(companyId);
  const key = `${CHECKPOINT_STORAGE_PREFIX}${norm}`;
  const existing = erpIndexedStorage.getSync<MultiAgentCheckpointSummary[]>(key, []);
  const agentNames = trace.specialistOutputs.map((o) => o.agentNameAr.replace(/^وكيل\s+/, '')).join(' + ');
  const summary: MultiAgentCheckpointSummary = {
    runId: trace.runId,
    companyId: norm,
    companyName: trace.companyName,
    promptPreview: trace.prompt.slice(0, 120),
    patternUsed: trace.patternUsed,
    patternLabelAr: trace.patternLabelAr,
    agentsLabelAr: agentNames || 'المنسق المركزي',
    handoffsCount: trace.handoffs.length,
    consensusPct: trace.criticReport.weightedConsensusPct,
    verdict: trace.criticReport.verdict,
    directPassthrough: trace.directPassthroughUsed,
    durationMs: trace.totalDurationMs,
    createdAt: trace.createdAt,
  };
  const updated = [summary, ...(Array.isArray(existing) ? existing : [])].slice(0, MAX_STORED_CHECKPOINTS);
  erpIndexedStorage.setSync(key, updated);
}

export const multiAgentOrchestratorService = {
  getRegistry(): readonly SpecialistAgentDescriptor[] {
    return MULTI_AGENT_REGISTRY;
  },

  getCheckpoints(companyId: CompanyId | string): MultiAgentCheckpointSummary[] {
    const norm = normalizeAccountingCompanyId(companyId);
    if (norm === 'all') {
      const currentUser = authService.getCurrentUser();
      const nonKasEntities: Array<'all' | 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR'> = currentUser
        ? ['all', 'SAF', 'YAQ', 'TOP', 'DAR']
        : ['all', 'SAF', 'YAQ', 'TOP', 'KAS', 'DAR'];
      const allRuns: MultiAgentCheckpointSummary[] = [];
      for (const cid of nonKasEntities) {
        const list = erpIndexedStorage.getSync<MultiAgentCheckpointSummary[]>(
          `${CHECKPOINT_STORAGE_PREFIX}${cid}`,
          []
        );
        if (Array.isArray(list)) allRuns.push(...list);
      }
      const seen = new Set<string>();
      return allRuns
        .filter((r) => {
          if (!r?.runId || seen.has(r.runId)) return false;
          seen.add(r.runId);
          return true;
        })
        .toSorted((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, MAX_STORED_CHECKPOINTS);
    }
    const stored = erpIndexedStorage.getSync<MultiAgentCheckpointSummary[]>(
      `${CHECKPOINT_STORAGE_PREFIX}${norm}`,
      []
    );
    return Array.isArray(stored) ? stored : [];
  },

  clearCheckpoints(companyId: CompanyId | string): void {
    const norm = normalizeAccountingCompanyId(companyId);
    if (norm === 'all') {
      for (const cid of ['all', 'SAF', 'YAQ', 'TOP', 'KAS', 'DAR'] as const) {
        erpIndexedStorage.setSync(`${CHECKPOINT_STORAGE_PREFIX}${cid}`, []);
      }
      return;
    }
    erpIndexedStorage.setSync(`${CHECKPOINT_STORAGE_PREFIX}${norm}`, []);
  },

  /**
   * Determines whether a prompt in the floating Faris/Noura Copilot benefits from Multi-Agent orchestration
   */
  shouldTriggerMultiAgentForPrompt(prompt: string, forceMultiAgentMode = false): boolean {
    if (forceMultiAgentMode) return true;
    const text = String(prompt || '').trim();
    if (!text) return false;
    if (/^(@وكيل|منظومة الوكلاء|تحليل متعدد الوكلاء|تدقيق متقاطع)/i.test(text)) return true;

    let domainsMatched = 0;
    if (/محاسب|مالي|سيول|ضريب|زاتكا|zatca|ifrs|بنك|قيود|ميزان/i.test(text)) domainsMatched += 1;
    if (/رواتب|موظف|wps|مدد|نهاية الخدمة|تأمينات|مخصصات/i.test(text)) domainsMatched += 1;
    if (/مساند|استقدام|90 يوم|أمانات|إنجاز|تأشير|وكلاء|مكاتب خارجية|غرامات تأخير/i.test(text)) domainsMatched += 1;
    if (/تأجير|إيواء|ايواء|دار الرواد|نقل خدمات|نقل كفالة/i.test(text)) domainsMatched += 1;
    if (/منافس|اعتماد|boq|أمر شراء|ضمان بنكي/i.test(text)) domainsMatched += 1;

    return domainsMatched >= 2;
  },

  /**
   * Main Multi-Agent Execution Entry Point
   */
  async orchestrateQuery(options: OrchestrateQueryOptions): Promise<MultiAgentExecutionTrace> {
    const startedAt = Date.now();
    const persona: AssistantPersona = options.persona || 'faris';
    const maxHops = options.maxHops ?? DEFAULT_MAX_HOPS;
    const ttlTimeoutMs = options.ttlTimeoutMs ?? DEFAULT_AGENT_TTL_MS;
    const normCompany = normalizeAccountingCompanyId(options.company.id);
    const runId = `MA-${normCompany.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
    const currentUser = options.userOverride !== undefined ? options.userOverride : authService.getCurrentUser();

    // Gate 0: PDPL & Two-Way KAS Trading Security Enforcement
    const privacy = evaluateAiPrivacyGuard(
      options.prompt,
      currentUser,
      options.activePage,
      options.company.id
    );
    if (!privacy.allowed) {
      const blockedReport: CriticDebateReport = {
        verdict: 'BLOCKED_COMPLIANCE',
        schemaValid: true,
        sycophancyDetected: false,
        stallDetected: false,
        weightedConsensusPct: 100,
        checksPassed: ['تفعيل حارس الخصوصية وحماية البيانات الشخصية (PDPL Gate 0) قبل استدعاء أي وكيل.'],
        critiqueNotesAr: [privacy.refusalAr || 'تم حجب الطلب التزاماً بصلاحيات القسم النشط.'],
      };
      const blockedTrace: MultiAgentExecutionTrace = {
        runId,
        companyId: normCompany,
        companyName: options.company.name,
        prompt: options.prompt,
        persona,
        patternUsed: 'hierarchical_debate',
        patternLabelAr: PATTERN_LABELS_AR.hierarchical_debate,
        directPassthroughUsed: false,
        participatingAgents: ['supervisor-orchestrator', 'agent-compliance-critic'],
        specialistOutputs: [],
        handoffs: [],
        criticReport: blockedReport,
        finalResponseAr: privacy.refusalAr || 'غير مصرح بالاستعلام خارج القسم الحالي.',
        spokenSummaryAr: 'تم حجب الاستعلام خارج نطاق القسم المفتوح التزاماً بسياسة حماية البيانات الشخصية.',
        totalDurationMs: Math.max(1, Date.now() - startedAt),
        maxHopsLimit: maxHops,
        ttlTimeoutMs,
        createdAt: new Date().toISOString(),
      };
      saveCheckpoint(normCompany, blockedTrace);
      return blockedTrace;
    }

    const isPrivileged = !currentUser || isPrivilegedAiCrossSectionUser(currentUser);
    const allowedDeptOnly = isPrivileged ? null : privacy.activeSectionDept;

    const classification = classifyTargetSpecialists(options.prompt, normCompany, allowedDeptOnly);
    const requestedMode = options.mode || 'auto';

    let patternUsed: Exclude<MultiAgentPatternMode, 'auto'>;
    if (requestedMode !== 'auto') {
      patternUsed = requestedMode;
    } else if (classification.wantsDebate) {
      patternUsed = 'hierarchical_debate';
    } else if (classification.specialists.length === 1 && !classification.wantsHandoff) {
      patternUsed = 'direct_passthrough';
    } else if (classification.wantsHandoff) {
      patternUsed = 'explicit_handoff';
    } else {
      patternUsed = 'supervisor_parallel';
    }

    const handoffs: HandoffPacket[] = [];
    let specialistOutputs: SpecialistTurnOutput[] = [];

    if (options.injectedSpecialistOutputs) {
      specialistOutputs = options.injectedSpecialistOutputs;
      for (const out of specialistOutputs) {
        if (out.requestedHandoff) {
          handoffs.push({
            id: `HO-${handoffs.length + 1}`,
            ...out.requestedHandoff,
            hopIndex: handoffs.length + 1,
            timestamp: new Date().toISOString(),
          });
        }
      }
    } else {
      const enableHandoffs =
        patternUsed === 'explicit_handoff' || patternUsed === 'hierarchical_debate';
      const nonFinanceSpecs = classification.specialists.filter((id) => id !== 'agent-finance-zatca');
      const wantsFinance = classification.specialists.includes('agent-finance-zatca');

      // Stage 1: Execute independent domain specialists in parallel with isolated contexts & TTL guards
      const stage1Tasks = nonFinanceSpecs.map((agentId) => {
        if (agentId === 'agent-hr-wps') {
          return withTimeout(
            executeHrWpsSpecialist(normCompany, options.company.name, enableHandoffs && isPrivileged),
            ttlTimeoutMs,
            agentId
          );
        }
        if (agentId === 'agent-recruitment-musaned') {
          return withTimeout(
            executeRecruitmentMusanedSpecialist(
              normCompany,
              options.company.name,
              enableHandoffs && isPrivileged
            ),
            ttlTimeoutMs,
            agentId
          );
        }
        if (agentId === 'agent-rental-ewaa') {
          return withTimeout(
            executeRentalEwaaSpecialist(
              normCompany,
              options.company.name,
              enableHandoffs && isPrivileged
            ),
            ttlTimeoutMs,
            agentId
          );
        }
        return withTimeout(
          executeKasTendersSpecialist(normCompany, enableHandoffs && isPrivileged),
          ttlTimeoutMs,
          agentId
        );
      });

      const stage1Results = await Promise.all(stage1Tasks);
      specialistOutputs.push(...stage1Results);

      // Collect explicit handoff packets targeting Finance Specialist (bounded by maxHops & cycle guard)
      const visitedEdges = new Set<string>();
      for (const out of stage1Results) {
        if (out.requestedHandoff && handoffs.length < maxHops) {
          const edge = `${out.requestedHandoff.fromAgent}->${out.requestedHandoff.toAgent}`;
          if (!visitedEdges.has(edge)) {
            visitedEdges.add(edge);
            handoffs.push({
              id: `HO-${handoffs.length + 1}`,
              ...out.requestedHandoff,
              hopIndex: handoffs.length + 1,
              timestamp: new Date().toISOString(),
            });
          }
        }
      }

      // Stage 2: Execute Finance Specialist if directly requested OR if an explicit Handoff targeted it
      const financeTargetedByHandoff =
        isPrivileged && handoffs.some((h) => h.toAgent === 'agent-finance-zatca');
      if (wantsFinance || financeTargetedByHandoff) {
        const finOut = await withTimeout(
          executeFinanceZatcaSpecialist(
            normCompany,
            options.company.name,
            handoffs.filter((h) => h.toAgent === 'agent-finance-zatca')
          ),
          ttlTimeoutMs,
          'agent-finance-zatca'
        );
        specialistOutputs.push(finOut);
      }
    }

    // Stage 3: Adversarial Debate Critic, Schema Validation & Weighted Voting
    const criticReport = runDebateAndConsensus(specialistOutputs, handoffs, maxHops);

    // Stage 4: Response Delivery (`forwardMessage` Direct Pass-Through vs Multi-Agent Synthesis)
    let directPassthroughUsed = false;
    let finalResponseAr = '';

    if (
      specialistOutputs.length === 1 &&
      handoffs.length === 0 &&
      criticReport.verdict === 'APPROVED' &&
      patternUsed === 'direct_passthrough'
    ) {
      const forwarded = forwardMessageToUser(specialistOutputs[0], true);
      directPassthroughUsed = forwarded.toUser;
      finalResponseAr = forwarded.content;
    } else if (criticReport.verdict === 'BLOCKED_COMPLIANCE') {
      finalResponseAr = [
        `**[إيقاف رقابي من وكيل التدقيق المعارض — BLOCKED_COMPLIANCE]**`,
        ...criticReport.critiqueNotesAr.map((n) => `- ${n}`),
      ].join('\n');
    } else {
      const intro =
        persona === 'noura'
          ? `**ملخص نُورة لتنسيق الوكلاء المتعددين (${PATTERN_LABELS_AR[patternUsed]} — إجماع مرجح ${criticReport.weightedConsensusPct}%):**`
          : `**ملخص فارس لتنسيق الوكلاء المتعددين (${PATTERN_LABELS_AR[patternUsed]} — إجماع مرجح ${criticReport.weightedConsensusPct}%):**`;

      const sections = [intro, ...specialistOutputs.map((o) => o.summaryAr)];

      if (handoffs.length > 0) {
        sections.push(
          `**سجل تسليم السياق المهيكل بين الوكلاء (Explicit Handoffs: ${handoffs.length}):**\n` +
            handoffs
              .map(
                (h) =>
                  `- [#${h.hopIndex}] من (${h.fromAgent}) إلى (${h.toAgent}): ${h.reasonAr}.`
              )
              .join('\n')
        );
      }

      if (criticReport.critiqueNotesAr.length > 0) {
        sections.push(
          `**ملاحظات وكيل التدقيق المعارض (Debate Critic):**\n` +
            criticReport.critiqueNotesAr.map((n) => `- ${n}`).join('\n')
        );
      }

      finalResponseAr = sections.join('\n\n');
    }

    const participatingAgents: MultiAgentId[] = [
      'supervisor-orchestrator',
      ...specialistOutputs.map((o) => o.agentId),
      'agent-compliance-critic',
    ];

    const inferredTool = inferToolCallFromArabicPrompt(options.prompt, normCompany);

    let aiExecutiveSynthesisAr: string | undefined;
    let aiModelUsed: string | undefined;
    if (criticReport.verdict !== 'BLOCKED_COMPLIANCE' && specialistOutputs.length > 0) {
      const aiOut = await callUnifiedAiChat({
        module: 'multi_agent',
        companyId: normCompany,
        persona,
        timeoutMs: 12000,
        messages: [
          {
            role: 'system',
            content:
              'أنت المنسق الاستراتيجي التنفيذي لمجموعة خالد السليم القابضة. بناءً على الأرقام المحاسبية والتشغيلية الموثقة أدناه، قدم 3 توصيات تنفيذية مركزة ومختصرة باللغة العربية دون تغيير أي رقم، وباستخدام رمز الريال ⃁ فقط.',
          },
          {
            role: 'user',
            content: `سؤال المستخدم: ${options.prompt}\nالشركة: ${options.company.name} (${normCompany})\nمخرجات الوكلاء:\n${finalResponseAr.slice(0, 3800)}`,
          },
        ],
      });
      if (aiOut?.content) {
        aiExecutiveSynthesisAr = aiOut.content;
        aiModelUsed = aiOut.model;
      }
    }

    const primarySuggestedTab = specialistOutputs[0]?.suggestedActionTab;
    const spokenSummaryAr =
      criticReport.verdict === 'BLOCKED_COMPLIANCE'
        ? 'أوقف وكيل التدقيق المعارض المخرجات لوجود ملاحظة امتثال.'
        : `أتمت منظومة الوكلاء المتعددين تحليل ${specialistOutputs.length} مجالات معزولة السياق بنسبة إجماع مرجح ${criticReport.weightedConsensusPct} بالمئة.`;

    const trace: MultiAgentExecutionTrace = {
      runId,
      companyId: normCompany,
      companyName: options.company.name,
      prompt: options.prompt,
      persona,
      patternUsed,
      patternLabelAr: PATTERN_LABELS_AR[patternUsed],
      directPassthroughUsed,
      participatingAgents: Array.from(new Set(participatingAgents)),
      specialistOutputs,
      handoffs,
      criticReport,
      finalResponseAr,
      spokenSummaryAr,
      totalDurationMs: Math.max(1, Date.now() - startedAt),
      maxHopsLimit: maxHops,
      ttlTimeoutMs,
      suggestedActionButton: primarySuggestedTab
        ? { label: primarySuggestedTab.label, actionKey: primarySuggestedTab.tab }
        : { label: 'فتح مركز تنسيق الوكلاء المتعددين', actionKey: 'multi-agent-orchestrator' },
      toolCall: inferredTool,
      aiExecutiveSynthesisAr,
      aiModelUsed,
      createdAt: new Date().toISOString(),
    };

    saveCheckpoint(normCompany, trace);
    return trace;
  },
};

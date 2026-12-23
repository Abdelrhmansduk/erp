/**
 * Inter-Department Handoff Inbox & Unified Case Timeline Service
 * ==============================================================
 * Connects all 6 operational departments in Khalid Al-Sulaim Holding Group ERP:
 *   1. Sales & CRM (`sales_crm`)
 *   2. Contracting & Musaned (`contracting_musaned`)
 *   3. External Follow-up & Dispatch (`external_dispatch`)
 *   4. Airport Reception & Ewaa Shelter (`airport_ewaa`)
 *   5. 90-Day Warranty & Returns (`warranty_aftersales`)
 *   6. Finance, Escrow & ZATCA (`finance_zatca`)
 *
 * Enforces multi-company isolation (`company_id`), zero duplicate data entry,
 * one-click handoff claiming, and unified chronological case timelines.
 */

import { domainEventBus } from './domainEventBus';
import { realErpDataStore } from './realErpDataStore';
import type { RecruitmentUiStage } from './musanedLifecycleEngine';

export type HandoffDepartmentKey =
  | 'sales_crm'
  | 'contracting_musaned'
  | 'external_dispatch'
  | 'airport_ewaa'
  | 'warranty_aftersales'
  | 'finance_zatca';

export type HandoffStatus = 'PENDING_RECEIPT' | 'IN_PROGRESS' | 'COMPLETED';
export type HandoffPriority = 'normal' | 'urgent' | 'critical';

export interface DepartmentDescriptor {
  key: HandoffDepartmentKey;
  code: string;
  labelAr: string;
  shortLabelAr: string;
  defaultTargetTab: string;
  defaultTargetTitleAr: string;
}

export interface HandoffQueueItem {
  id: string;
  company_id: string;
  case_reference: string;
  client_name: string;
  worker_name?: string;
  stage_label?: string;
  from_department: HandoffDepartmentKey;
  to_department: HandoffDepartmentKey;
  action_required_ar: string;
  notes_ar?: string;
  priority: HandoffPriority;
  status: HandoffStatus;
  target_tab: string;
  target_tab_title_ar: string;
  created_by: string;
  created_at: string;
  claimed_by?: string;
  claimed_at?: string;
  completed_by?: string;
  completed_at?: string;
}

export type CaseTimelineEntryKind =
  | 'CONTRACT_EVENT'
  | 'DEPARTMENT_HANDOFF'
  | 'HANDOFF_CLAIMED'
  | 'HANDOFF_COMPLETED'
  | 'INTERNAL_NOTE'
  | 'FINANCE_POSTING'
  | 'LOGISTICS_SYNC'
  | 'SHELTER_SYNC'
  | 'WARRANTY_CHECKIN';

export interface CaseTimelineEntry {
  id: string;
  company_id: string;
  case_reference: string;
  kind: CaseTimelineEntryKind;
  department: HandoffDepartmentKey;
  target_department?: HandoffDepartmentKey;
  title_ar: string;
  description_ar: string;
  actor_name: string;
  reference_badge?: string;
  created_at: string;
}

export interface UnifiedCaseSnapshot {
  caseReference: string;
  companyId: string;
  clientName: string;
  workerName: string;
  currentStage: string;
  touchedDepartments: HandoffDepartmentKey[];
  activeHandoffs: HandoffQueueItem[];
  entries: CaseTimelineEntry[];
}

export const HANDOFF_UPDATED_EVENT = 'alsulaim-handoff-updated';
export const OPEN_CASE_TIMELINE_EVENT = 'alsulaim-open-case-timeline';

export interface OpenCaseTimelineDetail {
  caseReference: string;
  companyId?: string;
  clientName?: string;
  workerName?: string;
  currentStage?: string;
}

export const HANDOFF_DEPARTMENTS: Record<HandoffDepartmentKey, DepartmentDescriptor> = {
  sales_crm: {
    key: 'sales_crm',
    code: '01',
    labelAr: 'المبيعات وخدمة العملاء (CRM)',
    shortLabelAr: 'المبيعات CRM',
    defaultTargetTab: 'clients',
    defaultTargetTitleAr: 'قاعدة بيانات العملاء',
  },
  contracting_musaned: {
    key: 'contracting_musaned',
    code: '02',
    labelAr: 'التعاقد ومنصة مساند',
    shortLabelAr: 'التعاقد ومساند',
    defaultTargetTab: 'recruitment-contracts',
    defaultTargetTitleAr: 'عقود الاستقدام المباشرة',
  },
  external_dispatch: {
    key: 'external_dispatch',
    code: '03',
    labelAr: 'المتابعة الخارجية والتفويج',
    shortLabelAr: 'المتابعة والتفويج',
    defaultTargetTab: 'recruitment-contracts',
    defaultTargetTitleAr: 'عقود الاستقدام المباشرة',
  },
  airport_ewaa: {
    key: 'airport_ewaa',
    code: '04',
    labelAr: 'استقبال المطار ودار الإيواء',
    shortLabelAr: 'المطار والإيواء',
    defaultTargetTab: 'shelter',
    defaultTargetTitleAr: 'إدارة الإيواء والتسكين',
  },
  warranty_aftersales: {
    key: 'warranty_aftersales',
    code: '05',
    labelAr: 'متابعة الضمان والرجيع (90 يوماً)',
    shortLabelAr: 'الضمان والرجيع',
    defaultTargetTab: 'trial-period-90',
    defaultTargetTitleAr: 'فترة التجربة والضمان (90 يوماً)',
  },
  finance_zatca: {
    key: 'finance_zatca',
    code: '06',
    labelAr: 'المالية والقيود الضريبية (ZATCA)',
    shortLabelAr: 'المالية والمحاسبة',
    defaultTargetTab: 'finance',
    defaultTargetTitleAr: 'الإدارة المالية والمحاسبة',
  },
};

export const ORDERED_HANDOFF_DEPARTMENTS: DepartmentDescriptor[] = [
  HANDOFF_DEPARTMENTS.sales_crm,
  HANDOFF_DEPARTMENTS.contracting_musaned,
  HANDOFF_DEPARTMENTS.external_dispatch,
  HANDOFF_DEPARTMENTS.airport_ewaa,
  HANDOFF_DEPARTMENTS.warranty_aftersales,
  HANDOFF_DEPARTMENTS.finance_zatca,
];

const STAGE_HANDOFF_ROUTING: Record<
  RecruitmentUiStage,
  {
    from: HandoffDepartmentKey;
    to: HandoffDepartmentKey;
    actionAr: string;
    priority: HandoffPriority;
    targetTab: string;
    targetTitleAr: string;
  }
> = {
  'عقود جديدة': {
    from: 'sales_crm',
    to: 'contracting_musaned',
    actionAr: 'مراجعة مسودة العقد ورفع الطلب على بوابة مساند وتأكيد السداد',
    priority: 'normal',
    targetTab: 'recruitment-contracts',
    targetTitleAr: 'عقود الاستقدام المباشرة',
  },
  'مساند': {
    from: 'contracting_musaned',
    to: 'external_dispatch',
    actionAr: 'إصدار التفويض الإلكتروني للمكتب الخارجي عبر إنجاز خلال 24 ساعة',
    priority: 'urgent',
    targetTab: 'recruitment-contracts',
    targetTitleAr: 'عقود الاستقدام المباشرة',
  },
  'تفويض': {
    from: 'contracting_musaned',
    to: 'external_dispatch',
    actionAr: 'متابعة اجتياز الفحص الطبي للعاملة ورفع الجواز للسفارة للتفييز',
    priority: 'normal',
    targetTab: 'recruitment-contracts',
    targetTitleAr: 'عقود الاستقدام المباشرة',
  },
  'تفييز': {
    from: 'external_dispatch',
    to: 'external_dispatch',
    actionAr: 'إصدار تذكرة الطيران وتأكيد محطة وموعد الوصول للمملكة',
    priority: 'normal',
    targetTab: 'dispatches',
    targetTitleAr: 'الإرساليات والتفويج الخارجي',
  },
  'تذكرة': {
    from: 'external_dispatch',
    to: 'airport_ewaa',
    actionAr: 'جدولة استقبال العاملة في المطار وتجهيز التسكين أو التسليم المباشر للعميل',
    priority: 'urgent',
    targetTab: 'shelter',
    targetTitleAr: 'إدارة الإيواء والتسكين',
  },
  'وصول': {
    from: 'airport_ewaa',
    to: 'warranty_aftersales',
    actionAr: 'توثيق تسليم العاملة برمز التحقق (OTP) وبدء متابعة تجربة الـ 90 يوماً',
    priority: 'urgent',
    targetTab: 'trial-period-90',
    targetTitleAr: 'فترة التجربة والضمان (90 يوماً)',
  },
  'مكتمل': {
    from: 'warranty_aftersales',
    to: 'finance_zatca',
    actionAr: 'مراجعة إقفال العقد وتحرير مبلغ ضمان مساند (110301) إلى حساب البنك (110201)',
    priority: 'normal',
    targetTab: 'finance',
    targetTitleAr: 'الإدارة المالية والمحاسبة',
  },
  'مرتجع': {
    from: 'warranty_aftersales',
    to: 'finance_zatca',
    actionAr: 'اعتماد التسوية المالية الثلاثية للرجيع وإصدار إشعار دائن وسند استرداد',
    priority: 'critical',
    targetTab: 'contract-return-requests',
    targetTitleAr: 'طلبات الإرجاع والتسويات',
  },
};

function normalizeCompanyCode(companyId?: string): string {
  if (!companyId || companyId.trim() === '' || companyId.toLowerCase() === 'all') {
    return 'SAF';
  }
  return companyId.trim().toUpperCase();
}

function matchesCompanyScope(recordCompanyId: string | undefined, filterCompanyId?: string): boolean {
  if (!filterCompanyId || filterCompanyId.toLowerCase() === 'all') {
    return true;
  }
  return normalizeCompanyCode(recordCompanyId) === normalizeCompanyCode(filterCompanyId);
}

function emitHandoffUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(HANDOFF_UPDATED_EVENT));
  }
}

export function openUnifiedCaseTimelineDrawer(detail: OpenCaseTimelineDetail): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(OPEN_CASE_TIMELINE_EVENT, { detail }));
  }
}

export function mapAuthDepartmentToHandoffKey(authDeptId?: string | null): HandoffDepartmentKey | 'all' {
  if (!authDeptId) return 'all';
  const clean = authDeptId.trim().toLowerCase();
  if (clean.includes('sale') || clean.includes('crm') || clean.includes('mark')) return 'sales_crm';
  if (clean.includes('fin') || clean.includes('acc')) return 'finance_zatca';
  if (clean.includes('ewaa') || clean.includes('shelter') || clean.includes('hous') || clean.includes('log') || clean.includes('fleet')) return 'airport_ewaa';
  if (clean.includes('ext') || clean.includes('disp') || clean.includes('vis')) return 'external_dispatch';
  if (clean.includes('war') || clean.includes('ret') || clean.includes('comp')) return 'warranty_aftersales';
  if (clean.includes('ops') || clean.includes('rec') || clean.includes('musaned')) return 'contracting_musaned';
  return 'all';
}

class InterDepartmentHandoffService {
  private handoffMemory: HandoffQueueItem[] = [];
  private timelineMemory: CaseTimelineEntry[] = [];
  private busSubscribed = false;

  constructor() {
    this.ensureEventBusSubscription();
  }

  private ensureEventBusSubscription(): void {
    if (this.busSubscribed) return;
    this.busSubscribed = true;

    domainEventBus.subscribe('ESCROW_RELEASED', async (evt) => {
      const payload = (evt.payload || {}) as Record<string, unknown>;
      const contractNumber = String(payload.contractNumber || evt.aggregate_id || '').trim();
      if (!contractNumber) return;
      const netBank = Number(payload.netBankReleasedSar || 0);
      await this.appendTimelineEntry({
        companyId: evt.company_id,
        caseReference: contractNumber,
        kind: 'FINANCE_POSTING',
        department: 'finance_zatca',
        titleAr: 'تحرير محفظة ضمان مساند إلى البنك آلياً',
        descriptionAr: `تم ترحيل قيد إقفال الضمان رقم (${String(payload.journalEntryNumber || 'JV-AUTO')}) بصافي إيداع بنكي ${netBank.toLocaleString()} ⃁.`,
        actorName: 'محرك القيود المحاسبية الآلي',
        referenceBadge: String(payload.journalEntryNumber || 'ESCROW'),
      });
    });
  }

  public resetForTests(): void {
    this.handoffMemory = [];
    this.timelineMemory = [];
  }

  private async loadStoredHandoffs(): Promise<HandoffQueueItem[]> {
    try {
      const stored = await realErpDataStore.getRecords<HandoffQueueItem>('inter_department_handoffs', []);
      if (Array.isArray(stored) && stored.length > 0) {
        const mergedMap = new Map<string, HandoffQueueItem>();
        for (const item of this.handoffMemory) mergedMap.set(item.id, item);
        for (const item of stored) mergedMap.set(item.id, item);
        this.handoffMemory = Array.from(mergedMap.values());
      }
    } catch {
      // Fallback to in-memory store in isolated unit tests
    }
    return [...this.handoffMemory].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }

  private async loadStoredTimelineEntries(): Promise<CaseTimelineEntry[]> {
    try {
      const stored = await realErpDataStore.getRecords<CaseTimelineEntry>('case_timeline_entries', []);
      if (Array.isArray(stored) && stored.length > 0) {
        const mergedMap = new Map<string, CaseTimelineEntry>();
        for (const item of this.timelineMemory) mergedMap.set(item.id, item);
        for (const item of stored) mergedMap.set(item.id, item);
        this.timelineMemory = Array.from(mergedMap.values());
      }
    } catch {
      // Fallback to in-memory store
    }
    return [...this.timelineMemory];
  }

  public async appendTimelineEntry(params: {
    companyId?: string;
    caseReference: string;
    kind: CaseTimelineEntryKind;
    department: HandoffDepartmentKey;
    targetDepartment?: HandoffDepartmentKey;
    titleAr: string;
    descriptionAr: string;
    actorName: string;
    referenceBadge?: string;
    createdAt?: string;
  }): Promise<CaseTimelineEntry> {
    const entry: CaseTimelineEntry = {
      id: `TL-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      company_id: normalizeCompanyCode(params.companyId),
      case_reference: params.caseReference.trim(),
      kind: params.kind,
      department: params.department,
      target_department: params.targetDepartment,
      title_ar: params.titleAr,
      description_ar: params.descriptionAr,
      actor_name: params.actorName || 'موظف النظام',
      reference_badge: params.referenceBadge,
      created_at: params.createdAt || new Date().toISOString(),
    };

    this.timelineMemory = [entry, ...this.timelineMemory];
    try {
      await realErpDataStore.addRecord('case_timeline_entries', entry, []);
    } catch {
      // Keep in-memory entry when offline/test
    }
    emitHandoffUpdated();
    return entry;
  }

  public async createHandoff(params: {
    companyId?: string;
    caseReference: string;
    clientName: string;
    workerName?: string;
    stageLabel?: string;
    fromDepartment: HandoffDepartmentKey;
    toDepartment: HandoffDepartmentKey;
    actionRequiredAr: string;
    notesAr?: string;
    priority?: HandoffPriority;
    targetTab?: string;
    targetTabTitleAr?: string;
    createdBy: string;
  }): Promise<HandoffQueueItem> {
    const companyCode = normalizeCompanyCode(params.companyId);
    const toDesc = HANDOFF_DEPARTMENTS[params.toDepartment];
    const fromDesc = HANDOFF_DEPARTMENTS[params.fromDepartment];
    const nowIso = new Date().toISOString();

    const item: HandoffQueueItem = {
      id: `HND-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      company_id: companyCode,
      case_reference: params.caseReference.trim(),
      client_name: params.clientName.trim() || 'عميل الاستقدام',
      worker_name: params.workerName?.trim(),
      stage_label: params.stageLabel,
      from_department: params.fromDepartment,
      to_department: params.toDepartment,
      action_required_ar: params.actionRequiredAr.trim(),
      notes_ar: params.notesAr?.trim(),
      priority: params.priority || 'normal',
      status: 'PENDING_RECEIPT',
      target_tab: params.targetTab || toDesc.defaultTargetTab,
      target_tab_title_ar: params.targetTabTitleAr || toDesc.defaultTargetTitleAr,
      created_by: params.createdBy || fromDesc.shortLabelAr,
      created_at: nowIso,
    };

    this.handoffMemory = [item, ...this.handoffMemory];
    try {
      await realErpDataStore.addRecord('inter_department_handoffs', item, []);
    } catch {
      // Keep in-memory copy
    }

    await this.appendTimelineEntry({
      companyId: companyCode,
      caseReference: item.case_reference,
      kind: 'DEPARTMENT_HANDOFF',
      department: params.fromDepartment,
      targetDepartment: params.toDepartment,
      titleAr: `تسليم معاملة: ${fromDesc.shortLabelAr} -> ${toDesc.shortLabelAr}`,
      descriptionAr: `${item.action_required_ar}${item.notes_ar ? ` | ملاحظة: ${item.notes_ar}` : ''}`,
      actorName: item.created_by,
      referenceBadge: params.stageLabel || toDesc.shortLabelAr,
      createdAt: nowIso,
    });

    return item;
  }

  public async recordContractStageHandoff(params: {
    companyId?: string;
    contractNumber: string;
    clientName: string;
    workerName?: string;
    newStage: RecruitmentUiStage;
    actorName?: string;
    extraNotesAr?: string;
  }): Promise<HandoffQueueItem> {
    const route = STAGE_HANDOFF_ROUTING[params.newStage] || STAGE_HANDOFF_ROUTING['عقود جديدة'];
    return this.createHandoff({
      companyId: params.companyId,
      caseReference: params.contractNumber,
      clientName: params.clientName,
      workerName: params.workerName,
      stageLabel: params.newStage,
      fromDepartment: route.from,
      toDepartment: route.to,
      actionRequiredAr: route.actionAr,
      notesAr: params.extraNotesAr,
      priority: route.priority,
      targetTab: route.targetTab,
      targetTabTitleAr: route.targetTitleAr,
      createdBy: params.actorName || HANDOFF_DEPARTMENTS[route.from].shortLabelAr,
    });
  }

  public async claimAndStartHandoff(params: {
    handoffId: string;
    actorName: string;
  }): Promise<HandoffQueueItem | null> {
    const all = await this.loadStoredHandoffs();
    const target = all.find((h) => h.id === params.handoffId);
    if (!target) return null;

    const nowIso = new Date().toISOString();
    const updated: HandoffQueueItem = {
      ...target,
      status: 'IN_PROGRESS',
      claimed_by: params.actorName || 'موظف القسم المستلم',
      claimed_at: nowIso,
    };

    this.handoffMemory = all.map((h) => (h.id === updated.id ? updated : h));
    try {
      await realErpDataStore.updateRecord<HandoffQueueItem>('inter_department_handoffs', updated.id, updated, []);
    } catch {
      // Keep updated in memory
    }

    const toDesc = HANDOFF_DEPARTMENTS[updated.to_department];
    await this.appendTimelineEntry({
      companyId: updated.company_id,
      caseReference: updated.case_reference,
      kind: 'HANDOFF_CLAIMED',
      department: updated.to_department,
      titleAr: `استلام وبدء التنفيذ في (${toDesc.shortLabelAr})`,
      descriptionAr: `استلم (${updated.claimed_by}) المعاملة وبدأ تنفيذ: ${updated.action_required_ar}`,
      actorName: updated.claimed_by || toDesc.shortLabelAr,
      referenceBadge: 'قيد التنفيذ',
      createdAt: nowIso,
    });

    return updated;
  }

  public async completeHandoff(params: {
    handoffId: string;
    actorName: string;
    resolutionNoteAr?: string;
  }): Promise<HandoffQueueItem | null> {
    const all = await this.loadStoredHandoffs();
    const target = all.find((h) => h.id === params.handoffId);
    if (!target) return null;

    const nowIso = new Date().toISOString();
    const updated: HandoffQueueItem = {
      ...target,
      status: 'COMPLETED',
      completed_by: params.actorName || target.claimed_by || 'موظف القسم',
      completed_at: nowIso,
      notes_ar: params.resolutionNoteAr
        ? `${target.notes_ar ? `${target.notes_ar} | ` : ''}${params.resolutionNoteAr}`
        : target.notes_ar,
    };

    this.handoffMemory = all.map((h) => (h.id === updated.id ? updated : h));
    try {
      await realErpDataStore.updateRecord<HandoffQueueItem>('inter_department_handoffs', updated.id, updated, []);
    } catch {
      // Keep updated in memory
    }

    const toDesc = HANDOFF_DEPARTMENTS[updated.to_department];
    await this.appendTimelineEntry({
      companyId: updated.company_id,
      caseReference: updated.case_reference,
      kind: 'HANDOFF_COMPLETED',
      department: updated.to_department,
      titleAr: `إنجاز مهمة (${toDesc.shortLabelAr})`,
      descriptionAr: params.resolutionNoteAr || `أتمّ (${updated.completed_by}) المهمة المحولة للقسم بنجاح.`,
      actorName: updated.completed_by || toDesc.shortLabelAr,
      referenceBadge: 'مكتمل',
      createdAt: nowIso,
    });

    return updated;
  }

  public async addCaseInternalNote(params: {
    companyId?: string;
    caseReference: string;
    clientName?: string;
    workerName?: string;
    stageLabel?: string;
    authorName: string;
    authorDepartment: HandoffDepartmentKey;
    targetDepartment?: HandoffDepartmentKey;
    messageAr: string;
    createHandoffPing?: boolean;
    priority?: HandoffPriority;
  }): Promise<{ entry: CaseTimelineEntry; handoff?: HandoffQueueItem }> {
    const cleanMessage = params.messageAr.trim();
    if (!cleanMessage) {
      throw new Error('لا يمكن حفظ ملاحظة داخلية فارغة.');
    }

    if (params.createHandoffPing && params.targetDepartment) {
      const handoff = await this.createHandoff({
        companyId: params.companyId,
        caseReference: params.caseReference,
        clientName: params.clientName || 'عميل مرتبط بالمعاملة',
        workerName: params.workerName,
        stageLabel: params.stageLabel,
        fromDepartment: params.authorDepartment,
        toDepartment: params.targetDepartment,
        actionRequiredAr: cleanMessage,
        priority: params.priority || 'normal',
        createdBy: params.authorName,
      });

      const entries = await this.loadStoredTimelineEntries();
      const latest = entries[0];
      return { entry: latest, handoff };
    }

    const fromDesc = HANDOFF_DEPARTMENTS[params.authorDepartment];
    const toDesc = params.targetDepartment ? HANDOFF_DEPARTMENTS[params.targetDepartment] : undefined;

    const entry = await this.appendTimelineEntry({
      companyId: params.companyId,
      caseReference: params.caseReference,
      kind: 'INTERNAL_NOTE',
      department: params.authorDepartment,
      targetDepartment: params.targetDepartment,
      titleAr: toDesc
        ? `ملاحظة داخلية من (${fromDesc.shortLabelAr}) إلى (${toDesc.shortLabelAr})`
        : `ملاحظة داخلية — ${fromDesc.shortLabelAr}`,
      descriptionAr: cleanMessage,
      actorName: params.authorName,
      referenceBadge: 'ملاحظة مشتركة',
    });

    return { entry };
  }

  public async listHandoffs(params?: {
    companyId?: string;
    toDepartment?: HandoffDepartmentKey | 'all';
    includeCompleted?: boolean;
     fallbackContracts?: Array<{
      id: string;
      company_id?: string;
      contract_number: string;
      client_name: string;
      maid_name?: string;
      stage: RecruitmentUiStage;
      created_at?: string;
    }>;
  }): Promise<HandoffQueueItem[]> {
    let all = await this.loadStoredHandoffs();

    // Synthesize live actionable handoffs from active contracts if queue has no record for them yet
    if (params?.fallbackContracts && params.fallbackContracts.length > 0) {
      const existingRefs = new Set(all.map((h) => `${h.company_id}:${h.case_reference}:${h.stage_label || ''}`));
      const synthesized: HandoffQueueItem[] = [];

      for (const c of params.fallbackContracts.slice(0, 12)) {
        if (c.stage === 'مكتمل') continue;
        const comp = normalizeCompanyCode(c.company_id || params.companyId);
        const key = `${comp}:${c.contract_number}:${c.stage}`;
        if (existingRefs.has(key)) continue;

        const route = STAGE_HANDOFF_ROUTING[c.stage] || STAGE_HANDOFF_ROUTING['عقود جديدة'];
        synthesized.push({
          id: `SYN-HND-${comp}-${c.contract_number}-${c.stage}`,
          company_id: comp,
          case_reference: c.contract_number,
          client_name: c.client_name,
          worker_name: c.maid_name,
          stage_label: c.stage,
          from_department: route.from,
          to_department: route.to,
          action_required_ar: route.actionAr,
          priority: route.priority,
          status: 'PENDING_RECEIPT',
          target_tab: route.targetTab,
          target_tab_title_ar: route.targetTitleAr,
          created_by: HANDOFF_DEPARTMENTS[route.from].shortLabelAr,
          created_at: c.created_at || new Date().toISOString(),
        });
      }

      if (synthesized.length > 0) {
        this.handoffMemory = [...this.handoffMemory, ...synthesized];
        all = [...all, ...synthesized];
      }
    }

    return all
      .filter((item) => {
        if (!matchesCompanyScope(item.company_id, params?.companyId)) return false;
        if (params?.toDepartment && params.toDepartment !== 'all' && item.to_department !== params.toDepartment) {
          return false;
        }
        if (!params?.includeCompleted && item.status === 'COMPLETED') {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const statusRank: Record<HandoffStatus, number> = {
          PENDING_RECEIPT: 0,
          IN_PROGRESS: 1,
          COMPLETED: 2,
        };
        if (statusRank[a.status] !== statusRank[b.status]) {
          return statusRank[a.status] - statusRank[b.status];
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }

  public async buildUnifiedCaseTimeline(params: {
    caseReference: string;
    companyId?: string;
    fallbackClientName?: string;
    fallbackWorkerName?: string;
    fallbackStage?: string;
  }): Promise<UnifiedCaseSnapshot> {
    const cleanRef = params.caseReference.trim();
    const companyFilter = params.companyId;
    const storedEntries = (await this.loadStoredTimelineEntries()).filter(
      (e) => e.case_reference === cleanRef && matchesCompanyScope(e.company_id, companyFilter)
    );
    const handoffs = (await this.loadStoredHandoffs()).filter(
      (h) => h.case_reference === cleanRef && matchesCompanyScope(h.company_id, companyFilter)
    );

    const derivedEntries: CaseTimelineEntry[] = [];
    let resolvedClient = params.fallbackClientName || '';
    let resolvedWorker = params.fallbackWorkerName || '';
    let resolvedStage = params.fallbackStage || 'عقود جديدة';
    let resolvedCompany = normalizeCompanyCode(companyFilter);

    try {
      type AnyStoreRow = { id: string | number } & Record<string, unknown>;
      const contracts = await realErpDataStore.getRecords<AnyStoreRow>('contracts', []);
      const matchedContract = contracts.find(
        (c) =>
          (String(c.contract_number || '') === cleanRef || String(c.musaned_number || '') === cleanRef) &&
          matchesCompanyScope(String(c.company_id || ''), companyFilter)
      );

      if (matchedContract) {
        resolvedCompany = normalizeCompanyCode(String(matchedContract.company_id || resolvedCompany));
        resolvedClient = String(matchedContract.client_name || resolvedClient);
        resolvedWorker = String(matchedContract.maid_name || resolvedWorker);
        resolvedStage = String(matchedContract.stage || resolvedStage);

        derivedEntries.push({
          id: `DRV-CNT-${cleanRef}`,
          company_id: resolvedCompany,
          case_reference: cleanRef,
          kind: 'CONTRACT_EVENT',
          department: 'contracting_musaned',
          title_ar: `توثيق عقد الاستقدام (${cleanRef})`,
          description_ar: `العميل: ${resolvedClient || 'غير محدد'} | العاملة: ${resolvedWorker || 'غير محدد'} | المرحلة الحالية: ${resolvedStage}`,
          actor_name: String(matchedContract.branch || 'قسم التعاقد ومساند'),
          reference_badge: String(matchedContract.musaned_number || cleanRef),
          created_at: String(matchedContract.created_at || new Date().toISOString()),
        });
      }

      const delegations = await realErpDataStore.getRecords<AnyStoreRow>('ingaz_delegations', []);
      for (const del of delegations) {
        if (String(del.musaned_contract_no || '') === cleanRef) {
          derivedEntries.push({
            id: `DRV-ING-${String(del.id || del.delegation_number)}`,
            company_id: resolvedCompany,
            case_reference: cleanRef,
            kind: 'LOGISTICS_SYNC',
            department: 'external_dispatch',
            title_ar: `إصدار تفويض إنجاز رقم (${String(del.delegation_number || '')})`,
            description_ar: `تم تفويض الوكالة الخارجية (${String(del.foreign_office || '')}) وتوثيق التأشيرة رقم (${String(del.visa_number || '')}).`,
            actor_name: 'قسم المتابعة الخارجية والتفويج',
            reference_badge: 'إنجاز MOFA',
            created_at: String(del.created_at || new Date().toISOString()),
          });
        }
      }

      const flights = await realErpDataStore.getRecords<AnyStoreRow>('flights', []);
      for (const flt of flights) {
        if (String(flt.contract_number || '') === cleanRef) {
          derivedEntries.push({
            id: `DRV-FLT-${String(flt.id || flt.flight_number)}`,
            company_id: resolvedCompany,
            case_reference: cleanRef,
            kind: 'LOGISTICS_SYNC',
            department: 'external_dispatch',
            target_department: 'airport_ewaa',
            title_ar: `تأكيد رحلة الوصول (${String(flt.flight_number || '')})`,
            description_ar: `الخطوط: ${String(flt.airline || '')} | الوصول إلى: ${String(flt.arrival_airport || '')} بتاريخ ${String(flt.flight_date || '')}.`,
            actor_name: 'وحدة التذاكر والتفويج',
            reference_badge: String(flt.status || 'تذكرة طيران'),
            created_at: String(flt.flight_date || new Date().toISOString()),
          });
        }
      }

      const shelterList = await realErpDataStore.getRecords<AnyStoreRow>('shelter_records', []);
      for (const shl of shelterList) {
        if (
          String(shl.contract_ref || '') === cleanRef &&
          matchesCompanyScope(String(shl.company_id || resolvedCompany), companyFilter)
        ) {
          derivedEntries.push({
            id: `DRV-SHL-${String(shl.id)}`,
            company_id: resolvedCompany,
            case_reference: cleanRef,
            kind: 'SHELTER_SYNC',
            department: 'airport_ewaa',
            title_ar: `استقبال وتسكين دار الإيواء (${String(shl.shelter_location || 'إيواء')})`,
            description_ar: `الحالة الميدانية: ${String(shl.status || 'تحت التسليم')} | الجاهزية: ${String(shl.work_willingness || 'جاهزة')}.`,
            actor_name: 'مشرف دار الإيواء والاستقبال',
            reference_badge: 'مزامنة إيواء',
            created_at: String(shl.created_at || new Date().toISOString()),
          });
        }
      }

      const journals = await realErpDataStore.getRecords<AnyStoreRow>('company_journal_entries', []);
      for (const jv of journals) {
        if (
          String(jv.source_reference || '') === cleanRef &&
          matchesCompanyScope(String(jv.company_id || resolvedCompany), companyFilter)
        ) {
          derivedEntries.push({
            id: `DRV-JV-${String(jv.id || jv.entry_number)}`,
            company_id: resolvedCompany,
            case_reference: cleanRef,
            kind: 'FINANCE_POSTING',
            department: 'finance_zatca',
            title_ar: `ترحيل قيد محاسبي آلي (${String(jv.entry_number || '')})`,
            description_ar: `${String(jv.description || '')} | إجمالي القيد: ${Number(jv.total_debit || 0).toLocaleString()} ⃁.`,
            actor_name: String(jv.created_by || 'الإدارة المالية'),
            reference_badge: 'دفتر الأستاذ',
            created_at: String(jv.created_at || jv.entry_date || new Date().toISOString()),
          });
        }
      }

      const warrantyCalls = await realErpDataStore.getRecords<AnyStoreRow>('proactive_warranty_calls', []);
      for (const wc of warrantyCalls) {
        if (
          String(wc.contract_number || '') === cleanRef &&
          matchesCompanyScope(String(wc.company_id || resolvedCompany), companyFilter)
        ) {
          derivedEntries.push({
            id: `DRV-PRV-${String(wc.id)}`,
            company_id: resolvedCompany,
            case_reference: cleanRef,
            kind: 'WARRANTY_CHECKIN',
            department: 'warranty_aftersales',
            title_ar: `اتصال متابعة الضمان الاستباقي (${String(wc.milestone_title || 'فترة التجربة')})`,
            description_ar: String(wc.notes || 'تم التواصل مع العميل والعاملة للتحقق من الاستقرار خلال فترة التجربة.'),
            actor_name: 'قسم الضمان وجودة ما بعد البيع',
            reference_badge: 'ضمان 90 يوماً',
            created_at: String(wc.created_at || new Date().toISOString()),
          });
        }
      }
    } catch {
      // Safe fallback when data store tables are empty
    }

    const combinedMap = new Map<string, CaseTimelineEntry>();
    for (const d of derivedEntries) combinedMap.set(d.id, d);
    for (const s of storedEntries) combinedMap.set(s.id, s);

    const allEntries = Array.from(combinedMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    const touchedSet = new Set<HandoffDepartmentKey>();
    touchedSet.add('sales_crm');
    for (const e of allEntries) {
      touchedSet.add(e.department);
      if (e.target_department) touchedSet.add(e.target_department);
    }
    for (const h of handoffs) {
      touchedSet.add(h.from_department);
      touchedSet.add(h.to_department);
    }

    return {
      caseReference: cleanRef,
      companyId: resolvedCompany,
      clientName: resolvedClient || 'عميل مسجل بالنظام',
      workerName: resolvedWorker || 'عاملة مرتبطة بالعقد',
      currentStage: resolvedStage,
      touchedDepartments: ORDERED_HANDOFF_DEPARTMENTS.map((d) => d.key).filter((k) => touchedSet.has(k)),
      activeHandoffs: handoffs.filter((h) => h.status !== 'COMPLETED'),
      entries: allEntries,
    };
  }
}

export const interDepartmentHandoffService = new InterDepartmentHandoffService();

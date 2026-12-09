import { CompanyId } from '../../types';
import { domainEventBus } from '../domainEventBus';
import { erpIndexedStorage } from '../storage/erpIndexedStorage';
import { chartOfAccountsService } from './chartOfAccountsService';
import {
  ifrsFinancialEngineService,
  normalizeAccountingCompanyId,
} from './ifrsFinancialEngineService';

type EntityCompanyCode = 'SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR';
const ENTITY_COMPANY_CODES: readonly EntityCompanyCode[] = ['SAF', 'YAQ', 'TOP', 'KAS', 'DAR'];

export type OperationalTransactionType =
  | 'RECRUITMENT_CONTRACT'
  | 'RENT_CONTRACT'
  | 'SPONSORSHIP_TRANSFER'
  | 'WPS_PAYROLL'
  | 'RECEIPT_VOUCHER'
  | 'PAYMENT_VOUCHER'
  | 'ZATCA_INVOICE'
  | 'SALES_INVOICE_ISSUED'
  | 'MUSANED_ESCROW_RELEASE'
  | 'FOREIGN_AGENT_SETTLEMENT'
  | 'COST_CENTER_EXPENSE'
  | 'FINANCIAL_REQUEST_APPROVAL'
  | 'EOSB_SETTLEMENT'
  | 'WMS_GOODS_RECEIPT'
  | 'WMS_GOODS_ISSUE'
  | 'WMS_STOCK_ADJUSTMENT'
  | 'WMS_STOCK_RETURN'
  | 'WMS_STOCK_SURPLUS'
  | 'WMS_STOCK_REVERSAL'
  | 'WMS_LANDED_COST'
  | 'WMS_SUPPLIER_INVOICE_3WAY'
  | 'WMS_RTV_DEBIT_NOTE'
  | 'WMS_SCRAP_WRITEOFF';

export interface OperationalTransactionPayload {
  companyId: CompanyId | string;
  transactionType: OperationalTransactionType;
  referenceNumber?: string;
  referenceId?: string;
  partyName?: string;
  description?: string;
  amount: number; // Base amount (or gross if amountIncludesVat = true)
  taxAmount?: number;
  amountIncludesVat?: boolean;
  vatRate?: number; // Default 0.15 for revenue/invoice transactions, 0 for payroll/vouchers unless specified
  paymentChannel?: 'BANK' | 'CASH' | 'ESCROW' | 'RECEIVABLE';
  paymentMethod?: 'CASH' | 'BANK';
  branchName?: string;
  costCenterCode?: string;
  costCenterName?: string;
  createdBy?: string;
  entryDate?: string;
  /** Optional per-category GL accounts and reversal target for WMS IAS 2 entries */
  glInventoryAccount?: string;
  glExpenseAccount?: string;
  reversalTargetType?: OperationalTransactionType;
  /** Optional foreign currency amount in USD (converted at SAMA peg 3.75 SAR/USD) */
  usdAmount?: number;
}

export type JournalEntryType =
  | 'MANUAL'
  | 'AUTOMATIC'
  | 'RECURRING'
  | 'ACCRUAL'
  | 'ADJUSTMENT'
  | 'CLOSING'
  | 'REVERSAL';

export type JournalStatus = 'DRAFT' | 'POSTED' | 'REVERSED' | 'CANCELLED';

export interface JournalLine {
  id: string;
  accountCode: string;
  accountName: string;
  description?: string;
  debit: number;
  credit: number;
  costCenterCode?: string;
  costCenterName?: string;
  projectId?: string;
}

export interface JournalEntry {
  id: string;
  companyId: CompanyId;
  entryNumber: string; // e.g. SAF-JV-2026-0001
  entryDate: string;
  date?: string;
  entryType: JournalEntryType;
  sourceModule: string;
  sourceReference?: string;
  description: string;
  totalDebit: number;
  totalCredit: number;
  status: JournalStatus;
  branchName: string;
  costCenterCode?: string;
  projectId?: string;
  createdBy: string;
  approvedBy?: string;
  postedAt?: string;
  lines: JournalLine[];
  createdAt: string;
}

const INITIAL_JOURNALS_MAP: Record<string, JournalEntry[]> = {
  SAF: [],
  YAQ: [],
  TOP: [],
  KAS: [],
  DAR: [],
};

const LEGACY_STORAGE_KEY = 'ALSULAIM_ERP_DB_V1_company_journal_entries';
const JOURNAL_STORAGE_KEY_PREFIX = 'ALSULAIM_JOURNAL_ENGINE_V2_';
const LEGACY_MIGRATION_FLAG_KEY = 'ALSULAIM_JOURNAL_ENGINE_V2_MIGRATED';
let uniqueIdSeq = 0;

function nextUniqueId(prefix: string): string {
  uniqueIdSeq = (uniqueIdSeq + 1) % 1_000_000;
  return `${prefix}-${Date.now()}-${uniqueIdSeq}`;
}

const VALID_COMPANY_IDS = new Set<string>(['SAF', 'YAQ', 'TOP', 'KAS', 'DAR']);

export function resolveTransactionDedupFamily(sourceModuleOrType?: string): string {
  const s = String(sourceModuleOrType || '').trim().toUpperCase();
  if (s === 'RECRUITMENT_CONTRACT' || s === 'CONTRACT' || s === 'CONTRACTS') return 'FAM_RECRUITMENT_CONTRACT';
  if (s === 'RENT_CONTRACT' || s === 'RENTAL_CONTRACT' || s === 'RENT_CONTRACTS') return 'FAM_RENT_CONTRACT';
  if (s === 'SPONSORSHIP_TRANSFER' || s === 'SPONSORSHIP_TRANSFERS') return 'FAM_SPONSORSHIP_TRANSFER';
  if (s === 'RECEIPT_VOUCHER' || s === 'RECEIPT') return 'FAM_RECEIPT_VOUCHER';
  if (s === 'PAYMENT_VOUCHER' || s === 'PAYMENT') return 'FAM_PAYMENT_VOUCHER';
  if (s === 'ZATCA_INVOICE' || s === 'SALES_INVOICE_ISSUED' || s === 'INVOICE' || s === 'INVOICES') {
    return 'FAM_SALES_INVOICE';
  }
  if (s === 'ZATCA_CREDIT_NOTE' || s === 'CREDIT_NOTE') return 'FAM_CREDIT_NOTE';
  if (s === 'MUSANED_ESCROW_RELEASE' || s === 'MUSANED_ESCROW') return 'FAM_MUSANED_ESCROW_RELEASE';
  if (s === 'WPS_PAYROLL' || s === 'PAYROLL') return 'FAM_WPS_PAYROLL';
  return s || 'FAM_GENERIC';
}

function resolveCompanyFromCostCenterOrContext(raw?: string): CompanyId {
  const upper = String(raw || '').trim().toUpperCase();
  if (VALID_COMPANY_IDS.has(upper)) return upper as CompanyId;
  const match = upper.match(/(?:^|[-_\s])(SAF|YAQ|TOP|KAS|DAR)(?:$|[-_\s])/);
  if (match?.[1]) return match[1] as CompanyId;
  if (upper.includes('SHL')) return 'DAR';
  if (upper.includes('SAW')) return 'YAQ';
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const active = window.localStorage.getItem('alsulaim_active_company');
      if (active) {
        const normActive = normalizeAccountingCompanyId(active);
        if (normActive !== 'all') return normActive;
      }
    } catch {
      // ignore
    }
  }
  return 'SAF';
}

function roundCurrencySar(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function toHalalas(value: number): number {
  return Math.round((Number(value) || 0) * 100);
}

function isValidCamelCaseJournalEntry(candidate: any): candidate is JournalEntry {
  return Boolean(
    candidate &&
      typeof candidate === 'object' &&
      Array.isArray(candidate.lines) &&
      typeof candidate.entryNumber === 'string' &&
      typeof candidate.entryDate === 'string' &&
      typeof candidate.totalDebit === 'number' &&
      typeof candidate.totalCredit === 'number'
  );
}

function resolveStrictMigrationCompany(rawRecord: any): CompanyId | null {
  const explicitRaw = String(rawRecord?.companyId || rawRecord?.company_id || '').trim();
  if (explicitRaw) {
    const upper = explicitRaw.toUpperCase();
    if (upper === 'ALL' || upper === 'GRP' || upper === 'HQ' || upper === 'HOLDING') {
      return null;
    }
    if (upper === 'SAF' || upper === 'MASI') return 'SAF';
    if (upper === 'YAQ' || upper === 'YAQOOT' || upper === 'SAW') return 'YAQ';
    if (upper === 'TOP' || upper === 'TOPAZ') return 'TOP';
    if (upper === 'DAR' || upper === 'RUWAD' || upper === 'SHELTER' || upper === 'SHL') return 'DAR';
    if (upper === 'KAS') return 'KAS';
    return null;
  }
  const entryNo = String(rawRecord?.entryNumber || '').trim().toUpperCase();
  const prefixMatch = entryNo.match(/^(SAF|YAQ|TOP|KAS|DAR)-JV-/);
  if (prefixMatch?.[1]) {
    return prefixMatch[1] as CompanyId;
  }
  return null;
}

function dispatchJournalUpdateEvents(detail?: unknown): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('alsulaim_erp_journals_updated', { detail }));
  window.dispatchEvent(new CustomEvent('erp_journals_updated', { detail }));
}

function loadPersistedJournals(): Record<string, JournalEntry[]> {
  const map: Record<string, JournalEntry[]> = structuredClone(INITIAL_JOURNALS_MAP);
  for (const cid of ENTITY_COMPANY_CODES) {
    const perComp = erpIndexedStorage.getSync<JournalEntry[] | null>(
      `${JOURNAL_STORAGE_KEY_PREFIX}${cid}`,
      null
    );
    if (Array.isArray(perComp)) {
      map[cid] = perComp.filter((j) => isValidCamelCaseJournalEntry(j));
    }
  }

  const alreadyMigrated = erpIndexedStorage.getSync<boolean>(LEGACY_MIGRATION_FLAG_KEY, false);
  if (!alreadyMigrated) {
    const legacyParsed = erpIndexedStorage.getSync<any[] | null>(LEGACY_STORAGE_KEY, null);
    if (Array.isArray(legacyParsed)) {
      const dirtyCompanies = new Set<CompanyId>();
      for (const item of legacyParsed) {
        if (!isValidCamelCaseJournalEntry(item)) continue;
        const targetComp = resolveStrictMigrationCompany(item);
        if (!targetComp) continue;
        const existingIds = new Set((map[targetComp] || []).map((e) => e.id));
        if (!existingIds.has(item.id)) {
          map[targetComp].push({
            ...item,
            companyId: targetComp,
          });
          dirtyCompanies.add(targetComp);
        }
      }
      for (const cid of dirtyCompanies) {
        erpIndexedStorage.setSync(`${JOURNAL_STORAGE_KEY_PREFIX}${cid}`, map[cid]);
      }
      erpIndexedStorage.setSync(LEGACY_MIGRATION_FLAG_KEY, true);
    }
  }

  return map;
}

function savePersistedJournals(map: Record<string, JournalEntry[]>, changedCompany?: CompanyId) {
  try {
    if (changedCompany && VALID_COMPANY_IDS.has(changedCompany)) {
      erpIndexedStorage.setSync(
        `${JOURNAL_STORAGE_KEY_PREFIX}${changedCompany}`,
        map[changedCompany] || []
      );
    } else {
      for (const cid of ENTITY_COMPANY_CODES) {
        erpIndexedStorage.setSync(`${JOURNAL_STORAGE_KEY_PREFIX}${cid}`, map[cid] || []);
      }
    }
    const flat = ENTITY_COMPANY_CODES.flatMap((cid) => map[cid] || []);
    dispatchJournalUpdateEvents(flat);
  } catch (e) {
    console.error('Failed to persist journals', e);
  }
}

function syncPostedJournalToLedgers(
  companyId: CompanyId,
  lines: JournalLine[],
  factor: 1 | -1 = 1
) {
  try {
    chartOfAccountsService.applyJournalLinesToAccounts(companyId, lines, factor);
    ifrsFinancialEngineService.applyJournalLinesToTrialBalance(companyId, lines, factor);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('alsulaim_erp_accounting_synced', {
          detail: { companyId, updatedAt: new Date().toISOString() },
        })
      );
    }
  } catch (err) {
    console.error('Failed to sync posted journal to COA/IFRS ledgers', err);
  }
}

const FISCAL_PERIOD_LOCKS_KEY = 'erp_fiscal_locked_periods_v1';
const DEFAULT_LOCKED_PERIODS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];

function loadLockedPeriodsMap(): Record<string, string[]> {
  const defaultMap: Record<string, string[]> = {
    SAF: [...DEFAULT_LOCKED_PERIODS],
    YAQ: [...DEFAULT_LOCKED_PERIODS],
    TOP: [...DEFAULT_LOCKED_PERIODS],
    KAS: [...DEFAULT_LOCKED_PERIODS],
    DAR: [...DEFAULT_LOCKED_PERIODS],
  };
  try {
    const parsed = erpIndexedStorage.getSync<Record<string, string[]> | null>(FISCAL_PERIOD_LOCKS_KEY, null);
    if (parsed && typeof parsed === 'object') {
      const globalLegacy = Array.isArray(parsed.ALL) ? parsed.ALL : [];
      const cleanMap: Record<string, string[]> = {};
      for (const cid of ENTITY_COMPANY_CODES) {
        const compList = Array.isArray(parsed[cid]) ? parsed[cid] : defaultMap[cid];
        cleanMap[cid] = Array.from(new Set([...compList, ...globalLegacy])).sort();
      }
      return cleanMap;
    }
  } catch (err) {
    console.warn('[journalEngine] Failed to read fiscal period lock storage:', err);
  }
  return defaultMap;
}

function saveLockedPeriodsMap(map: Record<string, string[]>): void {
  try {
    const clean: Record<string, string[]> = {};
    for (const cid of ENTITY_COMPANY_CODES) {
      clean[cid] = Array.from(new Set(map[cid] || [])).sort();
    }
    erpIndexedStorage.setSync(FISCAL_PERIOD_LOCKS_KEY, clean);
    dispatchJournalUpdateEvents({ lockedPeriods: clean });
  } catch (err) {
    console.warn('[journalEngine] Failed to persist fiscal period lock storage:', err);
  }
}

let CURRENT_MAP: Record<string, JournalEntry[]> = structuredClone(INITIAL_JOURNALS_MAP);

export const journalEngine = {
  /**
   * Fiscal Period Lock Controls (قفل الفترات المحاسبية الشهرية والسنوية)
   */
  getLockedPeriods(companyId: CompanyId | string): string[] {
    const norm = normalizeAccountingCompanyId(companyId);
    const map = loadLockedPeriodsMap();
    if (norm === 'all') {
      const unionSet = new Set<string>();
      for (const cid of ENTITY_COMPANY_CODES) {
        for (const p of map[cid] || []) {
          unionSet.add(p);
        }
      }
      return Array.from(unionSet).sort();
    }
    return Array.from(new Set(map[norm] || [])).sort();
  },

  isPeriodLocked(companyId: CompanyId | string, dateOrPeriod: string): boolean {
    if (!dateOrPeriod) return false;
    const periodYm = dateOrPeriod.slice(0, 7); // YYYY-MM
    const norm = normalizeAccountingCompanyId(companyId);
    const map = loadLockedPeriodsMap();
    if (norm === 'all') {
      return ENTITY_COMPANY_CODES.some((cid) => (map[cid] || []).includes(periodYm));
    }
    return (map[norm] || []).includes(periodYm);
  },

  lockFiscalPeriod(companyId: CompanyId | string, periodYm: string): string[] {
    const norm = normalizeAccountingCompanyId(companyId);
    const ym = periodYm.slice(0, 7);
    const map = loadLockedPeriodsMap();
    const targets: readonly EntityCompanyCode[] = norm === 'all' ? ENTITY_COMPANY_CODES : [norm];
    for (const cid of targets) {
      const current = new Set<string>(map[cid] || []);
      current.add(ym);
      map[cid] = Array.from(current).sort();
    }
    saveLockedPeriodsMap(map);
    return this.getLockedPeriods(companyId);
  },

  unlockFiscalPeriod(companyId: CompanyId | string, periodYm: string): string[] {
    const norm = normalizeAccountingCompanyId(companyId);
    const ym = periodYm.slice(0, 7);
    const map = loadLockedPeriodsMap();
    const targets: readonly EntityCompanyCode[] = norm === 'all' ? ENTITY_COMPANY_CODES : [norm];
    for (const cid of targets) {
      map[cid] = (map[cid] || []).filter((p) => p !== ym);
    }
    saveLockedPeriodsMap(map);
    return this.getLockedPeriods(companyId);
  },

  togglePeriodLock(companyId: CompanyId | string, periodYm: string): { locked: boolean; periods: string[] } {
    const ym = periodYm.slice(0, 7);
    if (this.isPeriodLocked(companyId, ym)) {
      const periods = this.unlockFiscalPeriod(companyId, ym);
      return { locked: false, periods };
    }
    const periods = this.lockFiscalPeriod(companyId, ym);
    return { locked: true, periods };
  },

  /**
   * Get all journal entries for a company (or aggregate all 5 companies sorted descending when 'all' / 'HQ' / 'HOLDING')
   */
  getJournalsByCompany(companyId: CompanyId | string): JournalEntry[] {
    CURRENT_MAP = loadPersistedJournals();
    const norm = normalizeAccountingCompanyId(companyId);
    if (norm === 'all') {
      return ENTITY_COMPANY_CODES.flatMap((cid) => CURRENT_MAP[cid] || [])
        .map((j) => ({ ...j, date: j.date || j.entryDate }))
        .toSorted((a, b) => {
          const dA = String(a.entryDate || a.date || '');
          const dB = String(b.entryDate || b.date || '');
          if (dA !== dB) return dB.localeCompare(dA);
          return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
        });
    }
    return (CURRENT_MAP[norm] || []).map((j) => ({ ...j, date: j.date || j.entryDate }));
  },

  /**
   * Generate next sequential entry number for company (e.g. SAF-JV-2026-0002)
   */
  generateEntryNumber(companyId: CompanyId | string): string {
    const norm = normalizeAccountingCompanyId(companyId);
    const prefix = norm === 'all' ? 'SAF' : norm;
    const currentYear = new Date().getFullYear();
    const existing = this.getJournalsByCompany(prefix);
    const usedNumbers = new Set(existing.map((j) => j.entryNumber));
    const rx = new RegExp(`^${prefix}-JV-${currentYear}-(\\d+)$`);
    let maxSeq = 0;
    for (const j of existing) {
      const m = rx.exec(String(j.entryNumber || ''));
      if (m?.[1]) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    let nextSeq = Math.max(existing.length, maxSeq) + 1;
    let candidate = `${prefix}-JV-${currentYear}-${String(nextSeq).padStart(4, '0')}`;
    while (usedNumbers.has(candidate)) {
      nextSeq += 1;
      candidate = `${prefix}-JV-${currentYear}-${String(nextSeq).padStart(4, '0')}`;
    }
    return candidate;
  },

  /**
   * Create a double-entry journal entry with strict Debit == Credit validation
   */
  createJournalEntry(
    companyId: CompanyId | string,
    params: {
      entryDate?: string;
      date?: string;
      entryType?: JournalEntryType;
      sourceModule?: string;
      sourceReference?: string;
      description: string;
      branchName?: string;
      costCenterCode?: string;
      projectId?: string;
      createdBy: string;
      lines: Array<Omit<JournalLine, 'id' | 'accountName'> & { accountName?: string }>;
      autoPost?: boolean;
      _skipLedgerSync?: boolean;
    }
  ): { entry: JournalEntry | null; error: string | null } {
    CURRENT_MAP = loadPersistedJournals();
    const norm = normalizeAccountingCompanyId(companyId);
    const targetCompany = norm === 'all' ? 'SAF' : norm;
    const effectiveEntryDate = params.entryDate || params.date || new Date().toISOString().split('T')[0];

    // Fiscal Period Lock Guard
    if (this.isPeriodLocked(targetCompany, effectiveEntryDate)) {
      return {
        entry: null,
        error: `[Fiscal Period Locked] الفترة المحاسبية (${effectiveEntryDate.slice(0, 7)}) مقفلة مالياً — لا يمكن تسجيل أو ترحيل قيود محاسبية ضمن فترة مغلقة.`,
      };
    }

    // Calculate totals in exact integer halalas to prevent IEEE-754 floating-point drift
    const totalDebitHalalas = params.lines.reduce((sum, l) => sum + toHalalas(l.debit || 0), 0);
    const totalCreditHalalas = params.lines.reduce((sum, l) => sum + toHalalas(l.credit || 0), 0);
    const totalDebit = totalDebitHalalas / 100;
    const totalCredit = totalCreditHalalas / 100;

    // Double Entry Golden Rule Validation
    if (totalDebitHalalas !== totalCreditHalalas) {
      return {
        entry: null,
        error: `[Double Entry Error] القيد المحاسبي غير متوازن! إجمالي المدين (${totalDebit.toFixed(2)}) لا يساوي إجمالي الدائن (${totalCredit.toFixed(2)}).`,
      };
    }

    if (params.lines.length < 2) {
      return {
        entry: null,
        error: '[Double Entry Error] يجب أن يحتوي القيد على طرفين على الأقل (طرف مدين وطرف دائن).',
      };
    }

    const entryNumber = this.generateEntryNumber(targetCompany);
    const isPosted = params.autoPost ?? false;

    const normalizedLines: JournalLine[] = params.lines.map((l, index) => {
      const canonicalCode = chartOfAccountsService.resolveAccountCode(
        targetCompany,
        l.accountCode,
        l.accountName
      );
      return {
        ...l,
        accountCode: canonicalCode,
        accountName:
          l.accountName ||
          chartOfAccountsService.getAccountByCode(targetCompany, canonicalCode)?.nameAr ||
          canonicalCode,
        debit: roundCurrencySar(l.debit),
        credit: roundCurrencySar(l.credit),
        id: nextUniqueId(`jl-${index}`),
      };
    });

    const newEntry: JournalEntry = {
      id: nextUniqueId(`jv-${targetCompany.toLowerCase()}`),
      companyId: targetCompany,
      entryNumber,
      entryDate: effectiveEntryDate,
      date: effectiveEntryDate,
      entryType: params.entryType || 'MANUAL',
      sourceModule: params.sourceModule || 'GENERAL_LEDGER',
      sourceReference: params.sourceReference,
      description: params.description,
      totalDebit,
      totalCredit,
      status: isPosted ? 'POSTED' : 'DRAFT',
      branchName: params.branchName || 'الفرع الرئيسي',
      costCenterCode: params.costCenterCode,
      projectId: params.projectId,
      createdBy: params.createdBy,
      postedAt: isPosted ? new Date().toISOString() : undefined,
      createdAt: new Date().toISOString(),
      lines: normalizedLines,
    };

    if (!CURRENT_MAP[targetCompany]) {
      CURRENT_MAP[targetCompany] = [];
    }

    CURRENT_MAP[targetCompany].unshift(newEntry);
    savePersistedJournals(CURRENT_MAP, targetCompany);

    if (isPosted && !params._skipLedgerSync) {
      syncPostedJournalToLedgers(targetCompany, newEntry.lines, 1);
      void domainEventBus.publishDomainEvent({
        companyId: targetCompany,
        aggregateType: 'JOURNAL_ENTRY',
        aggregateId: newEntry.id,
        eventType: 'JOURNAL_ENTRY_POSTED',
        payload: {
          entryNumber: newEntry.entryNumber,
          totalDebit: newEntry.totalDebit,
          totalCredit: newEntry.totalCredit,
          sourceModule: newEntry.sourceModule,
        },
      });
    }

    return { entry: newEntry, error: null };
  },

  /**
   * Post a draft journal entry (Irreversible without Reversal entry)
   */
  postJournalEntry(
    companyId: CompanyId | string,
    entryId: string,
    approvedBy: string
  ): { success: boolean; error: string | null } {
    CURRENT_MAP = loadPersistedJournals();
    const norm = normalizeAccountingCompanyId(companyId);
    let targetCompany: EntityCompanyCode = norm === 'all' ? 'SAF' : norm;
    let entry = (CURRENT_MAP[targetCompany] || []).find((j) => j.id === entryId);
    if (!entry && norm === 'all') {
      for (const cid of ENTITY_COMPANY_CODES) {
        const found = (CURRENT_MAP[cid] || []).find((j) => j.id === entryId);
        if (found) {
          targetCompany = cid;
          entry = found;
          break;
        }
      }
    }

    if (!entry) {
      return { success: false, error: 'القيد المحاسبي غير موجود.' };
    }

    if (entry.status === 'POSTED') {
      return { success: false, error: 'القيد مرحّل بالفعل ولا يمكن إعادة ترحيله.' };
    }

    if (this.isPeriodLocked(targetCompany, entry.entryDate)) {
      return {
        success: false,
        error: `[Fiscal Period Locked] الفترة المحاسبية (${entry.entryDate.slice(0, 7)}) مقفلة مالياً — لا يمكن ترحيل القيد.`,
      };
    }

    entry.status = 'POSTED';
    entry.approvedBy = approvedBy;
    entry.postedAt = new Date().toISOString();

    savePersistedJournals(CURRENT_MAP, targetCompany);
    syncPostedJournalToLedgers(targetCompany, entry.lines, 1);

    void domainEventBus.publishDomainEvent({
      companyId: targetCompany,
      aggregateType: 'JOURNAL_ENTRY',
      aggregateId: entry.id,
      eventType: 'JOURNAL_ENTRY_POSTED',
      payload: {
        entryNumber: entry.entryNumber,
        totalDebit: entry.totalDebit,
        totalCredit: entry.totalCredit,
        approvedBy,
      },
    });

    return { success: true, error: null };
  },

  /**
   * Append-Only Ledger Guard: Direct modification of POSTED entries is strictly forbidden (rules.md §4.1).
   */
  updateJournalEntry(
    companyId: CompanyId | string,
    entryId: string,
    updates: Partial<Pick<JournalEntry, 'description' | 'lines'>>
  ): { entry: JournalEntry | null; error: string | null } {
    CURRENT_MAP = loadPersistedJournals();
    const norm = normalizeAccountingCompanyId(companyId);
    let targetCompany: EntityCompanyCode = norm === 'all' ? 'SAF' : norm;
    let entry = (CURRENT_MAP[targetCompany] || []).find((j) => j.id === entryId);
    if (!entry && norm === 'all') {
      for (const cid of ENTITY_COMPANY_CODES) {
        const found = (CURRENT_MAP[cid] || []).find((j) => j.id === entryId);
        if (found) {
          targetCompany = cid;
          entry = found;
          break;
        }
      }
    }

    if (!entry) {
      return { entry: null, error: 'القيد المحاسبي غير موجود.' };
    }

    if (entry.status === 'POSTED' || entry.status === 'REVERSED') {
      return {
        entry: null,
        error: '[Append-Only Ledger Violation] يمنع تعديل القيود المرحلة نهائياً. يجب إنشاء قيد عكسي (Reversal Entry) لتصحيح الأخطاء المحاسبية.',
      };
    }

    if (updates.description) entry.description = updates.description;
    if (updates.lines) {
      if (updates.lines.length < 2) {
        return {
          entry: null,
          error: '[Double Entry Error] يجب أن يحتوي القيد على طرفين على الأقل (طرف مدين وطرف دائن).',
        };
      }
      const debitHalalas = updates.lines.reduce((s, l) => s + toHalalas(l.debit || 0), 0);
      const creditHalalas = updates.lines.reduce((s, l) => s + toHalalas(l.credit || 0), 0);
      if (debitHalalas !== creditHalalas) {
        return {
          entry: null,
          error: `[Double Entry Error] تعديل القيد غير متوازن! إجمالي المدين (${(debitHalalas / 100).toFixed(2)}) لا يساوي إجمالي الدائن (${(creditHalalas / 100).toFixed(2)}).`,
        };
      }
      entry.lines = updates.lines.map((l, idx) => {
        const canonicalCode = chartOfAccountsService.resolveAccountCode(
          targetCompany,
          l.accountCode,
          l.accountName
        );
        return {
          ...l,
          accountCode: canonicalCode,
          accountName:
            l.accountName ||
            chartOfAccountsService.getAccountByCode(targetCompany, canonicalCode)?.nameAr ||
            canonicalCode,
          id: l.id || nextUniqueId(`jl-${idx}`),
          debit: roundCurrencySar(l.debit),
          credit: roundCurrencySar(l.credit),
        };
      });
      entry.totalDebit = debitHalalas / 100;
      entry.totalCredit = creditHalalas / 100;
    }
    savePersistedJournals(CURRENT_MAP, targetCompany);
    return { entry, error: null };
  },

  /**
   * Append-Only Ledger Guard: Deleting POSTED entries is strictly forbidden (rules.md §4.1).
   */
  deleteJournalEntry(
    companyId: CompanyId | string,
    entryId: string
  ): { success: boolean; error: string | null } {
    CURRENT_MAP = loadPersistedJournals();
    const norm = normalizeAccountingCompanyId(companyId);
    let targetCompany: EntityCompanyCode = norm === 'all' ? 'SAF' : norm;
    let journals = CURRENT_MAP[targetCompany] || [];
    let idx = journals.findIndex((j) => j.id === entryId);
    if (idx === -1 && norm === 'all') {
      for (const cid of ENTITY_COMPANY_CODES) {
        const cList = CURRENT_MAP[cid] || [];
        const cIdx = cList.findIndex((j) => j.id === entryId);
        if (cIdx !== -1) {
          targetCompany = cid;
          journals = cList;
          idx = cIdx;
          break;
        }
      }
    }

    if (idx === -1) {
      return { success: false, error: 'القيد المحاسبي غير موجود.' };
    }

    const entry = journals[idx];
    if (entry.status === 'POSTED' || entry.status === 'REVERSED') {
      return {
        success: false,
        error: '[Append-Only Ledger Violation] يمنع حذف القيود المحاسبية المرحلة نهائياً وفق معايير المراجعة والزكاة (ZATCA). استخدم القيد العكسي فقط.',
      };
    }

    journals.splice(idx, 1);
    savePersistedJournals(CURRENT_MAP, targetCompany);
    return { success: true, error: null };
  },

  /**
   * Creates an immutable Reversal Entry (قيد عكسي) that swaps Debit and Credit lines of a POSTED entry,
   * cleanly negates period turnover & net balance, and marks the original entry as REVERSED.
   */
  reverseJournalEntry(
    companyId: CompanyId | string,
    originalEntryId: string,
    reason: string,
    reversedBy: string,
    reversalDate?: string
  ): { reversalEntry: JournalEntry | null; originalEntry: JournalEntry | null; error: string | null } {
    CURRENT_MAP = loadPersistedJournals();
    const norm = normalizeAccountingCompanyId(companyId);
    let targetCompany: EntityCompanyCode = norm === 'all' ? 'SAF' : norm;
    let original = (CURRENT_MAP[targetCompany] || []).find((j) => j.id === originalEntryId);
    if (!original && norm === 'all') {
      for (const cid of ENTITY_COMPANY_CODES) {
        const found = (CURRENT_MAP[cid] || []).find((j) => j.id === originalEntryId);
        if (found) {
          targetCompany = cid;
          original = found;
          break;
        }
      }
    }

    if (!original) {
      return { reversalEntry: null, originalEntry: null, error: 'القيد الأصلي المراد عكسه غير موجود.' };
    }

    if (original.status === 'REVERSED') {
      return {
        reversalEntry: null,
        originalEntry: original,
        error: 'تم عكس هذا القيد مسبقاً (REVERSED) ولا يُسمح بازدواجية العكس المحاسبي.',
      };
    }

    if (original.entryType === 'REVERSAL') {
      return {
        reversalEntry: null,
        originalEntry: original,
        error: 'لا يمكن إجراء قيد عكسي لقيد عكسي (REVERSAL).',
      };
    }

    if (original.status !== 'POSTED') {
      return {
        reversalEntry: null,
        originalEntry: original,
        error: 'لا يمكن إجراء قيد عكسي إلا للقيود المرحلة (POSTED) فقط.',
      };
    }

    if (!reason || reason.trim().length < 3) {
      return {
        reversalEntry: null,
        originalEntry: original,
        error: 'يجب توثيق السبب المحاسبي لإصدار القيد العكسي.',
      };
    }

    const todayIso = new Date().toISOString().split('T')[0];
    let effectiveReversalDate: string;
    if (reversalDate) {
      effectiveReversalDate = reversalDate;
    } else if (!this.isPeriodLocked(targetCompany, original.entryDate)) {
      effectiveReversalDate = original.entryDate;
    } else {
      effectiveReversalDate = todayIso;
    }

    if (this.isPeriodLocked(targetCompany, effectiveReversalDate)) {
      return {
        reversalEntry: null,
        originalEntry: original,
        error: `[Fiscal Period Locked] الفترة المحاسبية (${effectiveReversalDate.slice(0, 7)}) مقفلة مالياً — لا يمكن إصدار قيد عكسي ضمن فترة مغلقة.`,
      };
    }

    const reversedLines: Omit<JournalLine, 'id'>[] = original.lines.map((line) => ({
      accountCode: line.accountCode,
      accountName: line.accountName,
      description: `عكس بند: ${line.description || original.description}`,
      debit: line.credit,
      credit: line.debit,
      costCenterCode: line.costCenterCode,
      costCenterName: line.costCenterName,
      projectId: line.projectId,
    }));

    const created = this.createJournalEntry(targetCompany, {
      entryDate: effectiveReversalDate,
      entryType: 'REVERSAL',
      sourceModule: original.sourceModule,
      sourceReference: original.entryNumber,
      description: `قيد عكسي للقيد (${original.entryNumber}) - السبب: ${reason}`,
      branchName: original.branchName,
      costCenterCode: original.costCenterCode,
      projectId: original.projectId,
      createdBy: reversedBy,
      lines: reversedLines,
      autoPost: true,
      _skipLedgerSync: true,
    });

    if (created.error || !created.entry) {
      return { reversalEntry: null, originalEntry: original, error: created.error };
    }

    // Negate original turnover (currentDebit/currentCredit & periodDebit/periodCredit) and restore exact net balance
    syncPostedJournalToLedgers(targetCompany, original.lines, -1);

    // Reload and mark original as REVERSED
    CURRENT_MAP = loadPersistedJournals();
    const updatedOriginal = (CURRENT_MAP[targetCompany] || []).find((j) => j.id === originalEntryId) || original;
    updatedOriginal.status = 'REVERSED';
    savePersistedJournals(CURRENT_MAP, targetCompany);

    void domainEventBus.publishDomainEvent({
      companyId: targetCompany,
      aggregateType: 'JOURNAL_ENTRY',
      aggregateId: originalEntryId,
      eventType: 'JOURNAL_ENTRY_REVERSED',
      payload: {
        originalEntryNumber: original.entryNumber,
        reversalEntryId: created.entry.id,
        reversalEntryNumber: created.entry.entryNumber,
        reason,
        reversedBy,
      },
    });

    return {
      reversalEntry: created.entry,
      originalEntry: updatedOriginal,
      error: null,
      ...created.entry,
    };
  },

  /**
   * Real-Time Operational-to-Accounting Auto-Posting Bridge:
   * Automatically translates operational events (Recruitment Contracts, Rent Contracts,
   * Sponsorship Transfers, WPS Payroll, Vouchers, ZATCA Invoices) into balanced double-entry
   * journal vouchers with 15% VAT and synchronizes both COA and IFRS Trial Balance.
   */
  autoPostOperationalTransaction(
    payload: OperationalTransactionPayload
  ): {
    entry: JournalEntry | null;
    error: string | null;
  } & Partial<JournalEntry> {
    const rawAmount = Math.max(
      0,
      Number(payload.amount) || (payload.usdAmount ? Number(payload.usdAmount) * 3.75 : 0)
    );
    if (rawAmount <= 0) {
      return { entry: null, error: 'قيمة العملية التشغيلية يجب أن تكون أكبر من صفر.' };
    }

    const normComp = normalizeAccountingCompanyId(payload.companyId);
    const targetCompany = normComp === 'all' ? 'SAF' : normComp;
    const explicitRef = String(payload.referenceNumber || payload.referenceId || '').trim();
    if (explicitRef && payload.transactionType !== 'WMS_STOCK_REVERSAL') {
      const targetFamily = resolveTransactionDedupFamily(payload.transactionType);
      const existing = this.getJournalsByCompany(targetCompany).find(
        (j) =>
          j.status === 'POSTED' &&
          String(j.sourceReference || '').trim() === explicitRef &&
          resolveTransactionDedupFamily(j.sourceModule) === targetFamily
      );
      if (existing) {
        return {
          entry: existing,
          error: null,
          ...existing,
        };
      }
    }

    const effectiveRefNumber = explicitRef || `REF-${Date.now()}`;
    const effectiveDescription =
      payload.description || `${payload.transactionType} — ${payload.partyName || effectiveRefNumber}`;
    const effectivePaymentChannel = payload.paymentChannel || payload.paymentMethod;
    const effectiveBranchName = payload.branchName || payload.costCenterName || 'الفرع الرئيسي - الرياض';

    const defaultVatTypes: OperationalTransactionType[] = [
      'RECRUITMENT_CONTRACT',
      'RENT_CONTRACT',
      'SPONSORSHIP_TRANSFER',
      'ZATCA_INVOICE',
      'SALES_INVOICE_ISSUED',
    ];
    const effectiveVatRate =
      payload.vatRate !== undefined
        ? payload.vatRate
        : defaultVatTypes.includes(payload.transactionType)
        ? 0.15
        : 0;

    let netHalalas = 0;
    let vatHalalas = 0;
    let grossHalalas = 0;

    if (payload.taxAmount !== undefined && payload.taxAmount > 0) {
      if (payload.amountIncludesVat) {
        grossHalalas = toHalalas(rawAmount);
        vatHalalas = Math.min(grossHalalas, toHalalas(payload.taxAmount));
        netHalalas = grossHalalas - vatHalalas;
      } else {
        netHalalas = toHalalas(rawAmount);
        vatHalalas = toHalalas(payload.taxAmount);
        grossHalalas = netHalalas + vatHalalas;
      }
    } else if (effectiveVatRate > 0) {
      if (payload.amountIncludesVat) {
        grossHalalas = toHalalas(rawAmount);
        netHalalas = Math.round(grossHalalas / (1 + effectiveVatRate));
        vatHalalas = grossHalalas - netHalalas;
      } else {
        netHalalas = toHalalas(rawAmount);
        vatHalalas = Math.round(netHalalas * effectiveVatRate);
        grossHalalas = netHalalas + vatHalalas;
      }
    } else {
      netHalalas = toHalalas(rawAmount);
      vatHalalas = 0;
      grossHalalas = netHalalas;
    }

    const netAmount = netHalalas / 100;
    const vatAmount = vatHalalas / 100;
    const grossAmount = grossHalalas / 100;

    const channelAccountMap: Record<
      NonNullable<OperationalTransactionPayload['paymentChannel']>,
      { code: string; name: string }
    > = {
      BANK: { code: '110201', name: 'مصرف الراجحي - الحساب التشغيلي الرئيسي' },
      CASH: { code: '110101', name: 'الصندوق الرئيسي - الخزينة المركزية بالرياض' },
      ESCROW: { code: '110301', name: 'مستحقات عقود مساند المعلقة تحت التحصيل (فترة الضمان 90 يوماً)' },
      RECEIVABLE: { code: '110401', name: 'ذمم عملاء عقود الاستقدام الأفراد (B2C)' },
    };

    const lines: Omit<JournalLine, 'id'>[] = [];

    switch (payload.transactionType) {
      case 'RECRUITMENT_CONTRACT': {
        const debitAcc = channelAccountMap[effectivePaymentChannel || 'ESCROW'];
        lines.push({
          accountCode: debitAcc.code,
          accountName: debitAcc.name,
          description: payload.description,
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: '410101',
          accountName: 'إيرادات عقود الاستقدام الأفراد — منصة مساند (B2C)',
          description: payload.description,
          debit: 0,
          credit: netAmount,
          costCenterCode: payload.costCenterCode,
        });
        if (vatAmount > 0) {
          lines.push({
            accountCode: '210301',
            accountName: 'ضريبة القيمة المضافة للمخرجات وصافي الإقرار الضريبي (VAT 15%)',
            description: `ضريبة القيمة المضافة 15% - ${effectiveRefNumber}`,
            debit: 0,
            credit: vatAmount,
            costCenterCode: payload.costCenterCode,
          });
        }
        break;
      }

      case 'RENT_CONTRACT': {
        const debitAcc =
          effectivePaymentChannel === 'RECEIVABLE'
            ? { code: '110402', name: 'ذمم عملاء قطاع الأعمال وعقود التأجير والتشغيل (B2B)' }
            : channelAccountMap[effectivePaymentChannel || 'BANK'];
        lines.push({
          accountCode: debitAcc.code,
          accountName: debitAcc.name,
          description: payload.description,
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: '410201',
          accountName: 'إيرادات عقود تأجير وتشغيل القوى العاملة (قصيرة وطويلة الأجل)',
          description: payload.description,
          debit: 0,
          credit: netAmount,
          costCenterCode: payload.costCenterCode,
        });
        if (vatAmount > 0) {
          lines.push({
            accountCode: '210301',
            accountName: 'ضريبة القيمة المضافة للمخرجات وصافي الإقرار الضريبي (VAT 15%)',
            description: `ضريبة القيمة المضافة 15% - ${effectiveRefNumber}`,
            debit: 0,
            credit: vatAmount,
            costCenterCode: payload.costCenterCode,
          });
        }
        break;
      }

      case 'SPONSORSHIP_TRANSFER': {
        const debitAcc = channelAccountMap[effectivePaymentChannel || 'BANK'];
        lines.push({
          accountCode: debitAcc.code,
          accountName: debitAcc.name,
          description: payload.description,
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: '410301',
          accountName: 'إيرادات رسوم نقل الخدمات والتنازل والوساطة',
          description: payload.description,
          debit: 0,
          credit: netAmount,
          costCenterCode: payload.costCenterCode,
        });
        if (vatAmount > 0) {
          lines.push({
            accountCode: '210301',
            accountName: 'ضريبة القيمة المضافة للمخرجات وصافي الإقرار الضريبي (VAT 15%)',
            description: `ضريبة القيمة المضافة 15% - ${effectiveRefNumber}`,
            debit: 0,
            credit: vatAmount,
            costCenterCode: payload.costCenterCode,
          });
        }
        break;
      }

      case 'WPS_PAYROLL': {
        const creditAcc = channelAccountMap[effectivePaymentChannel || 'BANK'];
        lines.push({
          accountCode: '530101',
          accountName: 'رواتب وأجور وبدلات الكوادر الإدارية والمحاسبية',
          description: payload.description,
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: creditAcc.code,
          accountName: creditAcc.name,
          description: payload.description,
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode,
        });
        break;
      }

      case 'RECEIPT_VOUCHER': {
        const debitAcc = channelAccountMap[effectivePaymentChannel || 'CASH'];
        lines.push({
          accountCode: debitAcc.code,
          accountName: debitAcc.name,
          description: payload.description,
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: '110401',
          accountName: 'ذمم عملاء عقود الاستقدام الأفراد (B2C)',
          description: payload.description,
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode,
        });
        break;
      }

      case 'PAYMENT_VOUCHER': {
        const creditAcc = channelAccountMap[effectivePaymentChannel || 'BANK'];
        lines.push({
          accountCode: '210101',
          accountName: 'ذمم الوكلاء الخارجيين ومكاتب إرسال العمالة الدوليين',
          description: payload.description,
          debit: netAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        if (vatAmount > 0) {
          lines.push({
            accountCode: '110801',
            accountName: 'ضريبة القيمة المضافة للمدخلات القابلة للاسترداد (Input VAT 15%)',
            description: `ضريبة مدخلات 15% - ${payload.referenceNumber}`,
            debit: vatAmount,
            credit: 0,
            costCenterCode: payload.costCenterCode,
          });
        }
        lines.push({
          accountCode: creditAcc.code,
          accountName: creditAcc.name,
          description: payload.description,
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode,
        });
        break;
      }

      case 'MUSANED_ESCROW_RELEASE': {
        // Releases 90-day Musaned Escrow (110301) to Bank (110201) after deducting 2.5% Musaned platform fee + 15% Input VAT on fee
        const escrowHalalas = toHalalas(rawAmount);
        const feeHalalas = Math.round(escrowHalalas * 0.025);
        const feeVatHalalas = Math.round(feeHalalas * 0.15);
        const netBankHalalas = escrowHalalas - feeHalalas - feeVatHalalas;
        const debitBankAcc = channelAccountMap[payload.paymentChannel || 'BANK'];

        lines.push({
          accountCode: debitBankAcc.code,
          accountName: debitBankAcc.name,
          description: `صافي تحرير محفظة مساند بعد انتهاء ضمان 90 يوماً - ${payload.referenceNumber}`,
          debit: netBankHalalas / 100,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: '510401',
          accountName: 'عمولات بوابات الدفع الإلكتروني ورسوم منصة مساند ومدى',
          description: `عمولة بوابة مساند (2.5%) - ${payload.referenceNumber}`,
          debit: feeHalalas / 100,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: '110801',
          accountName: 'ضريبة القيمة المضافة للمدخلات القابلة للاسترداد (Input VAT 15%)',
          description: `ضريبة مدخلات 15% على عمولة مساند - ${payload.referenceNumber}`,
          debit: feeVatHalalas / 100,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: '110301',
          accountName: 'مستحقات عقود مساند المعلقة تحت التحصيل (فترة الضمان 90 يوماً)',
          description: payload.description,
          debit: 0,
          credit: escrowHalalas / 100,
          costCenterCode: payload.costCenterCode,
        });
        break;
      }

      case 'FOREIGN_AGENT_SETTLEMENT': {
        // Settles foreign agency payable (210101) in SAR (or USD * 3.75 peg) from Bank (110201)
        const settledSarHalalas =
          payload.usdAmount && payload.usdAmount > 0
            ? toHalalas(payload.usdAmount * 3.75)
            : grossHalalas;
        const settledSar = settledSarHalalas / 100;
        const creditAcc = channelAccountMap[payload.paymentChannel || 'BANK'];
        const usdNote =
          payload.usdAmount && payload.usdAmount > 0
            ? ` (تسوية ${payload.usdAmount.toLocaleString('en-US')} USD × 3.75 ⃁)`
            : '';

        lines.push({
          accountCode: '210101',
          accountName: 'ذمم الوكلاء الخارجيين ومكاتب إرسال العمالة الدوليين',
          description: `${payload.description}${usdNote}`,
          debit: settledSar,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: creditAcc.code,
          accountName: creditAcc.name,
          description: `${payload.description}${usdNote}`,
          debit: 0,
          credit: settledSar,
          costCenterCode: payload.costCenterCode,
        });
        break;
      }

      case 'COST_CENTER_EXPENSE': {
        const creditAcc = channelAccountMap[payload.paymentChannel || 'BANK'];
        lines.push({
          accountCode: '530201',
          accountName: 'إيجارات المقرات الإدارية والفروع ومجمعات إيواء العمالة ومصروفات مراكز التكلفة',
          description: payload.description,
          debit: netAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        if (vatAmount > 0) {
          lines.push({
            accountCode: '110801',
            accountName: 'ضريبة القيمة المضافة للمدخلات القابلة للاسترداد (Input VAT 15%)',
            description: `ضريبة مدخلات 15% - ${payload.referenceNumber}`,
            debit: vatAmount,
            credit: 0,
            costCenterCode: payload.costCenterCode,
          });
        }
        lines.push({
          accountCode: creditAcc.code,
          accountName: creditAcc.name,
          description: payload.description,
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode,
        });
        break;
      }

      case 'FINANCIAL_REQUEST_APPROVAL': {
        const creditAcc = channelAccountMap[payload.paymentChannel || 'BANK'];
        lines.push({
          accountCode: '530201',
          accountName: 'مصروفات تشغيلية وإدارية وعمومية متنوعة (طلبات صرف معتمدة)',
          description: payload.description,
          debit: netAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        if (vatAmount > 0) {
          lines.push({
            accountCode: '110801',
            accountName: 'ضريبة القيمة المضافة للمدخلات القابلة للاسترداد (Input VAT 15%)',
            description: `ضريبة مدخلات 15% - ${payload.referenceNumber}`,
            debit: vatAmount,
            credit: 0,
            costCenterCode: payload.costCenterCode,
          });
        }
        lines.push({
          accountCode: creditAcc.code,
          accountName: creditAcc.name,
          description: payload.description,
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode,
        });
        break;
      }

      case 'EOSB_SETTLEMENT': {
        const creditAcc = channelAccountMap[payload.paymentChannel || 'BANK'];
        lines.push({
          accountCode: '220301',
          accountName: 'مخصص مكافأة نهاية الخدمة للموظفين والعمالة (IAS 19)',
          description: payload.description,
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: creditAcc.code,
          accountName: creditAcc.name,
          description: payload.description,
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode,
        });
        break;
      }

      case 'WMS_GOODS_RECEIPT': {
        const invAcc = payload.glInventoryAccount || '110601';
        lines.push({
          accountCode: invAcc,
          accountName: 'المخزون التجاري ومواد المستودعات (IAS 2)',
          description: payload.description || 'استلام بضاعة ومواد بالمستودع (GRN)',
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        lines.push({
          accountCode: '210101',
          accountName: 'ذمم الموردين ومشتريات قيد الفوترة (GRNI)',
          description: payload.description || 'التزام توريد مستودع (GRN)',
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        break;
      }

      case 'WMS_GOODS_ISSUE': {
        const invAcc = payload.glInventoryAccount || '110601';
        const expAcc = payload.glExpenseAccount || '510101';
        lines.push({
          accountCode: expAcc,
          accountName: 'تكلفة المواد والمستهلكات المصروفة (COGS / تشغيل)',
          description: payload.description || 'صرف مخزني إلى مركز تكلفة (GIN)',
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        lines.push({
          accountCode: invAcc,
          accountName: 'المخزون التجاري ومواد المستودعات (IAS 2)',
          description: payload.description || 'تخفيض رصيد المخزون بالصرف (GIN)',
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        break;
      }

      case 'WMS_STOCK_RETURN': {
        const invAcc = payload.glInventoryAccount || '110601';
        const expAcc = payload.glExpenseAccount || '510101';
        lines.push({
          accountCode: invAcc,
          accountName: 'المخزون التجاري ومواد المستودعات (IAS 2)',
          description: payload.description || 'إرجاع أصناف صالحة للمستودع (SRN)',
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        lines.push({
          accountCode: expAcc,
          accountName: 'عكس تكلفة المواد المصروفة عند الإرجاع (SRN)',
          description: payload.description || 'تخفيض مصروف مركز التكلفة بالمرتجع',
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        break;
      }

      case 'WMS_STOCK_SURPLUS': {
        const invAcc = payload.glInventoryAccount || '110601';
        lines.push({
          accountCode: invAcc,
          accountName: 'المخزون التجاري ومواد المستودعات (IAS 2)',
          description: payload.description || 'زيادة رصيد المخزون بفائض الجرد (ADJ)',
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        lines.push({
          accountCode: '420901',
          accountName: 'فائض ومكاسب تسوية الجرد المخزني (IAS 2)',
          description: payload.description || 'إثبات فائض الجرد الفعلي عن الدفتري',
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        break;
      }

      case 'WMS_STOCK_ADJUSTMENT': {
        const invAcc = payload.glInventoryAccount || '110601';
        lines.push({
          accountCode: '520901',
          accountName: 'فروقات وعجز تسويات الجرد المخزني (IAS 2)',
          description: payload.description || 'تسوية عجز جرد دوري للمستودع',
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        lines.push({
          accountCode: invAcc,
          accountName: 'المخزون التجاري ومواد المستودعات (IAS 2)',
          description: payload.description || 'تخفيض رصيد المخزون بعجز الجرد',
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        break;
      }

      case 'WMS_SCRAP_WRITEOFF': {
        const invAcc = payload.glInventoryAccount || '110601';
        lines.push({
          accountCode: '520902',
          accountName: 'مصروف تالف وإتلاف مخزون معتمد (IAS 2)',
          description: payload.description || 'إعدام / إتلاف مخزون غير صالح (SCRAP)',
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        lines.push({
          accountCode: invAcc,
          accountName: 'المخزون التجاري ومواد المستودعات (IAS 2)',
          description: payload.description || 'إقفال قيمة المخزون التالف',
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        break;
      }

      case 'WMS_LANDED_COST': {
        const invAcc = payload.glInventoryAccount || '110601';
        lines.push({
          accountCode: invAcc,
          accountName: 'المخزون التجاري — رسملة التكاليف المضافة (IAS 2)',
          description: payload.description || 'تحميل شحن وجمارك وتخليص على تكلفة المخزون',
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        lines.push({
          accountCode: '210102',
          accountName: 'ذمم موردي الشحن اللوجستي والتغليف والخدمات اللوجستية (Landed Cost)',
          description: payload.description || 'التزام تكاليف التوريد والاستيراد',
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        break;
      }

      case 'WMS_SUPPLIER_INVOICE_3WAY': {
        lines.push({
          accountCode: '210101',
          accountName: 'إقفال حساب مشتريات قيد الفوترة (GRNI)',
          description: payload.description || 'مطابقة ثلاثية لأمر الشراء والوارد والفاتورة',
          debit: netAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        if (vatAmount > 0) {
          lines.push({
            accountCode: '110801',
            accountName: 'ضريبة القيمة المضافة للمدخلات القابلة للاسترداد (Input VAT 15%)',
            description: `ضريبة مدخلات 15% — ${effectiveRefNumber}`,
            debit: vatAmount,
            credit: 0,
            costCenterCode: payload.costCenterCode || 'CC-KAS-01',
          });
        }
        lines.push({
          accountCode: '210102',
          accountName: 'ذمم الموردين المعتمدة (Accounts Payable)',
          description: payload.description || `استحقاق فاتورة مورد — ${payload.partyName || ''}`,
          debit: 0,
          credit: grossAmount,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        break;
      }

      case 'WMS_RTV_DEBIT_NOTE': {
        const invAcc = payload.glInventoryAccount || '110601';
        lines.push({
          accountCode: '210102',
          accountName: 'ذمم الموردين — إشعار مدين بمرتجع مشتريات (RTV)',
          description: payload.description || `خصم إشعار مدين على المورد — ${effectiveRefNumber}`,
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        lines.push({
          accountCode: invAcc,
          accountName: 'المخزون التجاري ومواد المستودعات (IAS 2)',
          description: payload.description || 'تخفيض المخزون بمرتجع للمورد (RTV)',
          debit: 0,
          credit: netAmount,
          costCenterCode: payload.costCenterCode || 'CC-KAS-01',
        });
        if (vatAmount > 0) {
          lines.push({
            accountCode: '110801',
            accountName: 'عكس ضريبة القيمة المضافة للمدخلات (RTV VAT 15%)',
            description: `عكس ضريبة مرتجع مورد 15% — ${effectiveRefNumber}`,
            debit: 0,
            credit: vatAmount,
            costCenterCode: payload.costCenterCode || 'CC-KAS-01',
          });
        }
        break;
      }

      case 'WMS_STOCK_REVERSAL': {
        const invAcc = payload.glInventoryAccount || '110601';
        const expAcc = payload.glExpenseAccount || '510101';
        const target = payload.reversalTargetType || 'WMS_GOODS_ISSUE';
        if (target === 'WMS_GOODS_RECEIPT') {
          lines.push({
            accountCode: '210101',
            accountName: 'عكس ذمم مشتريات قيد الفوترة (GRN Reversal)',
            description: payload.description || 'قيد عكسي لإلغاء أثر إذن وارد',
            debit: grossAmount,
            credit: 0,
            costCenterCode: payload.costCenterCode || 'CC-KAS-01',
          });
          lines.push({
            accountCode: invAcc,
            accountName: 'عكس المخزون التجاري ومواد المستودعات (IAS 2)',
            description: payload.description || 'تخفيض المخزون بالعكس المحاسبي',
            debit: 0,
            credit: grossAmount,
            costCenterCode: payload.costCenterCode || 'CC-KAS-01',
          });
        } else if (target === 'WMS_STOCK_RETURN') {
          lines.push({
            accountCode: expAcc,
            accountName: 'عكس مرتجع مصروفات المواد (SRN Reversal)',
            description: payload.description || 'قيد عكسي لمرتجع مستودعي',
            debit: grossAmount,
            credit: 0,
            costCenterCode: payload.costCenterCode || 'CC-KAS-01',
          });
          lines.push({
            accountCode: invAcc,
            accountName: 'عكس المخزون التجاري ومواد المستودعات (IAS 2)',
            description: payload.description || 'قيد عكسي لمرتجع مستودعي',
            debit: 0,
            credit: grossAmount,
            costCenterCode: payload.costCenterCode || 'CC-KAS-01',
          });
        } else {
          lines.push({
            accountCode: invAcc,
            accountName: 'إعادة إثبات المخزون التجاري بالعكس (GIN Reversal)',
            description: payload.description || 'قيد عكسي لإذن صرف مخزني',
            debit: grossAmount,
            credit: 0,
            costCenterCode: payload.costCenterCode || 'CC-KAS-01',
          });
          lines.push({
            accountCode: expAcc,
            accountName: 'عكس تكلفة المواد المصروفة (GIN Reversal)',
            description: payload.description || 'عكس مصروف إذن الصرف',
            debit: 0,
            credit: grossAmount,
            costCenterCode: payload.costCenterCode || 'CC-KAS-01',
          });
        }
        break;
      }

      case 'SALES_INVOICE_ISSUED':
      case 'ZATCA_INVOICE':
      default: {
        const debitAcc = channelAccountMap[effectivePaymentChannel || 'RECEIVABLE'];
        lines.push({
          accountCode: debitAcc.code,
          accountName: debitAcc.name,
          description: payload.description,
          debit: grossAmount,
          credit: 0,
          costCenterCode: payload.costCenterCode,
        });
        lines.push({
          accountCode: '410101',
          accountName: 'إيرادات عقود الاستقدام الأفراد — منصة مساند (B2C)',
          description: payload.description,
          debit: 0,
          credit: netAmount,
          costCenterCode: payload.costCenterCode,
        });
        if (vatAmount > 0) {
          lines.push({
            accountCode: '210301',
            accountName: 'ضريبة القيمة المضافة للمخرجات وصافي الإقرار الضريبي (VAT 15%)',
            description: `ضريبة القيمة المضافة 15% - ${effectiveRefNumber}`,
            debit: 0,
            credit: vatAmount,
            costCenterCode: payload.costCenterCode,
          });
        }
        break;
      }
    }

    const res = this.createJournalEntry(targetCompany, {
      entryDate: payload.entryDate || new Date().toISOString().split('T')[0],
      entryType: 'AUTOMATIC',
      sourceModule: payload.transactionType,
      sourceReference: effectiveRefNumber,
      description: effectiveDescription,
      branchName: effectiveBranchName,
      costCenterCode: payload.costCenterCode,
      createdBy: payload.createdBy || 'محرك الترحيل المحاسبي الفوري',
      lines: lines.map((l) => ({
        ...l,
        description: l.description || effectiveDescription,
        costCenterName: effectiveBranchName,
      })),
      autoPost: true,
    });
    return {
      ...res,
      ...(res.entry || {}),
    };
  },
};

/**
 * Convenience functional wrappers used by paymentOrchestratorService and automated settlement hooks.
 */
export function createJournalEntry(
  entryDate: string,
  description: string,
  sourceReference: string,
  lines: Array<{
    accountCode: string;
    accountName: string;
    debit: number;
    credit: number;
    costCenterId?: string;
  }>,
  createdBy = 'SYSTEM'
): JournalEntry {
  const companyId = resolveCompanyFromCostCenterOrContext(lines[0]?.costCenterId);
  const { entry, error } = journalEngine.createJournalEntry(companyId, {
    entryDate,
    entryType: 'AUTOMATIC',
    sourceModule: 'PAYMENT_ORCHESTRATOR',
    sourceReference,
    description,
    createdBy,
    lines: lines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      debit: l.debit,
      credit: l.credit,
      costCenterCode: l.costCenterId,
    })),
    autoPost: false,
  });

  if (error || !entry) {
    throw new Error(error || 'فشل إنشاء القيد المحاسبي');
  }
  return entry;
}

export function postJournalEntry(entry: JournalEntry, approvedBy = 'SYSTEM_AUTO_POST'): JournalEntry {
  const res = journalEngine.postJournalEntry(entry.companyId, entry.id, approvedBy);
  if (!res.success) {
    throw new Error(res.error || 'فشل ترحيل القيد المحاسبي');
  }
  return {
    ...entry,
    status: 'POSTED',
    approvedBy,
    postedAt: new Date().toISOString(),
  };
}

export function autoPostOperationalTransaction(payload: OperationalTransactionPayload) {
  return journalEngine.autoPostOperationalTransaction(payload);
}



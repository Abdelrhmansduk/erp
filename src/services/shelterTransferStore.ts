// ============================================================================
// KHALID AL-SULAIM ERP - SHELTER & SPONSORSHIP TRANSFER STORE
// Business Logic Engine for BRD_نظام_إدارة_السكن_ونقل_الخدمات.xlsx
// ============================================================================

import {
  WorkerProfile,
  WorkerFirstSponsor,
  AccommodationCase,
  TransferCase,
  ClientFollowUp,
  WorkerMovementTimeline,
  ShelterDashboardMetrics,
  GroupOfficeId,
  FollowUpAlertLevel,
  ShelterProactiveAlert,
  AlertUrgencyLevel,
} from '../types/shelterTransferSuite';
import { notificationPopupEngine, triggerNotification } from './notificationPopupEngine';
import { journalEngine } from './accounting/journalEngine';
import { erpIndexedStorage } from './storage/erpIndexedStorage';
import { realErpDataStore } from './realErpDataStore';
import { authService } from './authService';
import { decryptStoragePayload, encryptStoragePayload } from '../utils/securitySanitizers';
import { initBrowserCryptoVault } from './cryptoVaultService';
import {
  intakeObservation,
  validateTransferEligibilityAndReplacement,
  reconcileWageClaimPayments,
  verifyDepartureGate,
  getHousingOutlook,
  workerOperationSummary,
  shouldShowHousingWork,
  isIssuedVisaAwaitingTicket,
  EWAA_TRIAL_DAYS_DEFAULT,
  EWAA_MAX_CLIENT_TRIALS,
  IntakeObservationInput,
  EWAA_WORKFLOW_ROUTES,
  EWAA_WORKFLOW_STATES,
  getEwaaWorkflowStateDef,
  getEwaaWorkflowStateRequirements,
  determineWorkerJourneyState,
  computeHousingOperationalDistribution,
  remainingJourneyStages,
  EwaaWorkflowStateKey,
  EwaaWorkflowRouteKey,
} from './ewaaHousingEngine';

const STORAGE_KEYS = {
  WORKERS: 'erp_shelter_workers_v1',
  FIRST_SPONSORS: 'erp_shelter_first_sponsors_v1',
  ACCOMMODATION_CASES: 'erp_shelter_accommodation_cases_v1',
  TRANSFER_CASES: 'erp_shelter_transfer_cases_v1',
  FOLLOW_UPS: 'erp_shelter_client_followups_v1',
  TIMELINE: 'erp_shelter_worker_timeline_v1',
  DISMISSED_ALERTS: 'erp_shelter_dismissed_alerts_v1',
};

// ============================================================================
// INITIAL SEED DATA (Realistic Scenarios across the 4 Offices)
// ============================================================================

const SEED_WORKERS: WorkerProfile[] = [];
const SEED_FIRST_SPONSORS: WorkerFirstSponsor[] = [];
const SEED_ACCOMMODATIONS: AccommodationCase[] = [];
const SEED_TRANSFERS: TransferCase[] = [];
const SEED_FOLLOWUPS: ClientFollowUp[] = [];
const SEED_TIMELINE: WorkerMovementTimeline[] = [];

// ============================================================================
// STORE IMPLEMENTATION CLASS
// ============================================================================

class ShelterTransferStore {
  private workers: WorkerProfile[] = [];
  private firstSponsors: WorkerFirstSponsor[] = [];
  private accommodationCases: AccommodationCase[] = [];
  private transferCases: TransferCase[] = [];
  private followUps: ClientFollowUp[] = [];
  private timeline: WorkerMovementTimeline[] = [];
  private dismissedAlertIds: Set<string> = new Set();
  private isInitialized = false;

  constructor() {
    this.init();
    if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
      const onCloudHydrate = (ev?: Event) => {
        const key = (ev as CustomEvent)?.detail?.key as string | undefined;
        if (key && !Object.values(STORAGE_KEYS).includes(key)) return;
        this.hydrateFromCloudKv();
      };
      window.addEventListener('alsulaim_erp_storage_hydrated', onCloudHydrate);
      window.addEventListener('kas-supabase-session-ready', () => {
        for (const k of Object.values(STORAGE_KEYS)) {
          void erpIndexedStorage.getAsync(k).then(() => this.hydrateFromCloudKv());
        }
        void this.syncFromSupabaseCloud();
      });
      void initBrowserCryptoVault()
        .then(() => {
          this.rehydrateFromEncryptedLocal();
          return Promise.all(Object.values(STORAGE_KEYS).map((k) => erpIndexedStorage.getAsync(k)));
        })
        .then(() => {
          this.hydrateFromCloudKv();
        })
        .catch(() => {});
      void this.syncFromSupabaseCloud();
    }
  }

  private readEncryptedLocal<T>(key: string, fallback: T): { value: T; awaitingVault: boolean } {
    try {
      if (typeof localStorage === 'undefined') {
        return { value: fallback, awaitingVault: false };
      }
      const raw = localStorage.getItem(key);
      if (!raw) {
        return { value: fallback, awaitingVault: false };
      }
      const plain = decryptStoragePayload(raw);
      if (plain === null) {
        return { value: fallback, awaitingVault: raw.startsWith('ENC2S:') };
      }
      const parsed = JSON.parse(plain) as T;
      return { value: parsed ?? fallback, awaitingVault: false };
    } catch {
      return { value: fallback, awaitingVault: false };
    }
  }

  private writeEncryptedLocal(key: string, value: unknown): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, encryptStoragePayload(JSON.stringify(value)));
  }

  private rehydrateFromEncryptedLocal(): void {
    const w = this.readEncryptedLocal<WorkerProfile[]>(STORAGE_KEYS.WORKERS, []);
    if (Array.isArray(w.value) && w.value.length > this.workers.length) this.workers = w.value;

    const fs = this.readEncryptedLocal<WorkerFirstSponsor[]>(STORAGE_KEYS.FIRST_SPONSORS, []);
    if (Array.isArray(fs.value) && fs.value.length > this.firstSponsors.length) this.firstSponsors = fs.value;

    const acc = this.readEncryptedLocal<AccommodationCase[]>(STORAGE_KEYS.ACCOMMODATION_CASES, []);
    if (Array.isArray(acc.value) && acc.value.length > this.accommodationCases.length) this.accommodationCases = acc.value;

    const tr = this.readEncryptedLocal<TransferCase[]>(STORAGE_KEYS.TRANSFER_CASES, []);
    if (Array.isArray(tr.value) && tr.value.length > this.transferCases.length) this.transferCases = tr.value;

    const fu = this.readEncryptedLocal<ClientFollowUp[]>(STORAGE_KEYS.FOLLOW_UPS, []);
    if (Array.isArray(fu.value) && fu.value.length > this.followUps.length) this.followUps = fu.value;

    const tl = this.readEncryptedLocal<WorkerMovementTimeline[]>(STORAGE_KEYS.TIMELINE, []);
    if (Array.isArray(tl.value) && tl.value.length > this.timeline.length) this.timeline = tl.value;

    const da = this.readEncryptedLocal<string[]>(STORAGE_KEYS.DISMISSED_ALERTS, []);
    if (Array.isArray(da.value) && da.value.length > 0) {
      for (const id of da.value) this.dismissedAlertIds.add(id);
    }
  }

  public async syncFromSupabaseCloud(): Promise<void> {
    if (import.meta.env?.MODE === 'test') return;
    try {
      const [rw, rfs, racc, rtr, rfu, rtl] = await Promise.all([
        realErpDataStore.getRecords<WorkerProfile>('shelter_workers', [], 'all'),
        realErpDataStore.getRecords<WorkerFirstSponsor>('shelter_worker_first_sponsors', [], 'all'),
        realErpDataStore.getRecords<AccommodationCase>('shelter_accommodation_cases', [], 'all'),
        realErpDataStore.getRecords<TransferCase>('shelter_transfer_cases', [], 'all'),
        realErpDataStore.getRecords<ClientFollowUp>('shelter_client_followups', [], 'all'),
        realErpDataStore.getRecords<WorkerMovementTimeline>('shelter_worker_movement_timeline', [], 'all'),
      ]);
      let changed = false;
      if (Array.isArray(rw) && rw.length > 0) {
        this.workers = rw;
        this.writeEncryptedLocal(STORAGE_KEYS.WORKERS, rw);
        changed = true;
      }
      if (Array.isArray(rfs) && rfs.length > 0) {
        this.firstSponsors = rfs;
        this.writeEncryptedLocal(STORAGE_KEYS.FIRST_SPONSORS, rfs);
        changed = true;
      }
      if (Array.isArray(racc) && racc.length > 0) {
        this.accommodationCases = racc;
        this.writeEncryptedLocal(STORAGE_KEYS.ACCOMMODATION_CASES, racc);
        changed = true;
      }
      if (Array.isArray(rtr) && rtr.length > 0) {
        this.transferCases = rtr;
        this.writeEncryptedLocal(STORAGE_KEYS.TRANSFER_CASES, rtr);
        changed = true;
      }
      if (Array.isArray(rfu) && rfu.length > 0) {
        this.followUps = rfu;
        this.writeEncryptedLocal(STORAGE_KEYS.FOLLOW_UPS, rfu);
        changed = true;
      }
      if (Array.isArray(rtl) && rtl.length > 0) {
        this.timeline = rtl;
        this.writeEncryptedLocal(STORAGE_KEYS.TIMELINE, rtl);
        changed = true;
      }
      if (changed && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ewaa-store-cloud-refreshed'));
      }
    } catch {
      // Offline fallback remains active
    }
  }

  private hydrateFromCloudKv() {
    const w = erpIndexedStorage.getSync<WorkerProfile[] | null>(STORAGE_KEYS.WORKERS, null);
    if (Array.isArray(w) && w.length >= this.workers.length) this.workers = w;
    const fs = erpIndexedStorage.getSync<WorkerFirstSponsor[] | null>(STORAGE_KEYS.FIRST_SPONSORS, null);
    if (Array.isArray(fs) && fs.length >= this.firstSponsors.length) this.firstSponsors = fs;
    const acc = erpIndexedStorage.getSync<AccommodationCase[] | null>(STORAGE_KEYS.ACCOMMODATION_CASES, null);
    if (Array.isArray(acc) && acc.length >= this.accommodationCases.length) this.accommodationCases = acc;
    const tr = erpIndexedStorage.getSync<TransferCase[] | null>(STORAGE_KEYS.TRANSFER_CASES, null);
    if (Array.isArray(tr) && tr.length >= this.transferCases.length) this.transferCases = tr;
    const fu = erpIndexedStorage.getSync<ClientFollowUp[] | null>(STORAGE_KEYS.FOLLOW_UPS, null);
    if (Array.isArray(fu) && fu.length >= this.followUps.length) this.followUps = fu;
    const tl = erpIndexedStorage.getSync<WorkerMovementTimeline[] | null>(STORAGE_KEYS.TIMELINE, null);
    if (Array.isArray(tl) && tl.length >= this.timeline.length) this.timeline = tl;
  }

  private init() {
    if (this.isInitialized) return;

    // Load from encrypted or legacy plain LocalStorage or initialize with Seeds
    try {
      const w = this.readEncryptedLocal<WorkerProfile[]>(STORAGE_KEYS.WORKERS, SEED_WORKERS);
      const fs = this.readEncryptedLocal<WorkerFirstSponsor[]>(STORAGE_KEYS.FIRST_SPONSORS, SEED_FIRST_SPONSORS);
      const acc = this.readEncryptedLocal<AccommodationCase[]>(STORAGE_KEYS.ACCOMMODATION_CASES, SEED_ACCOMMODATIONS);
      const tr = this.readEncryptedLocal<TransferCase[]>(STORAGE_KEYS.TRANSFER_CASES, SEED_TRANSFERS);
      const fu = this.readEncryptedLocal<ClientFollowUp[]>(STORAGE_KEYS.FOLLOW_UPS, SEED_FOLLOWUPS);
      const tl = this.readEncryptedLocal<WorkerMovementTimeline[]>(STORAGE_KEYS.TIMELINE, SEED_TIMELINE);
      const da = this.readEncryptedLocal<string[]>(STORAGE_KEYS.DISMISSED_ALERTS, []);

      this.workers = Array.isArray(w.value) ? w.value : SEED_WORKERS;
      this.firstSponsors = Array.isArray(fs.value) ? fs.value : SEED_FIRST_SPONSORS;
      this.accommodationCases = Array.isArray(acc.value) ? acc.value : SEED_ACCOMMODATIONS;
      this.transferCases = Array.isArray(tr.value) ? tr.value : SEED_TRANSFERS;
      this.followUps = Array.isArray(fu.value) ? fu.value : SEED_FOLLOWUPS;
      this.timeline = Array.isArray(tl.value) ? tl.value : SEED_TIMELINE;
      if (Array.isArray(da.value)) {
        this.dismissedAlertIds = new Set(da.value);
      }

      const awaitingVault =
        w.awaitingVault ||
        fs.awaitingVault ||
        acc.awaitingVault ||
        tr.awaitingVault ||
        fu.awaitingVault ||
        tl.awaitingVault ||
        da.awaitingVault;

      // Never overwrite ENC2S payloads while Web Crypto IndexedDB subkey is still unlocking asynchronously
      if (!awaitingVault && import.meta.env?.MODE === 'test') {
        this.saveAll();
      }
      this.isInitialized = true;
    } catch (e) {
      console.warn('[ShelterTransferStore] LocalStorage error, falling back to in-memory seeds', e);
      this.workers = SEED_WORKERS;
      this.firstSponsors = SEED_FIRST_SPONSORS;
      this.accommodationCases = SEED_ACCOMMODATIONS;
      this.transferCases = SEED_TRANSFERS;
      this.followUps = SEED_FOLLOWUPS;
      this.timeline = SEED_TIMELINE;
    }
  }

  private saveAll() {
    try {
      this.writeEncryptedLocal(STORAGE_KEYS.WORKERS, this.workers);
      this.writeEncryptedLocal(STORAGE_KEYS.FIRST_SPONSORS, this.firstSponsors);
      this.writeEncryptedLocal(STORAGE_KEYS.ACCOMMODATION_CASES, this.accommodationCases);
      this.writeEncryptedLocal(STORAGE_KEYS.TRANSFER_CASES, this.transferCases);
      this.writeEncryptedLocal(STORAGE_KEYS.FOLLOW_UPS, this.followUps);
      this.writeEncryptedLocal(STORAGE_KEYS.TIMELINE, this.timeline);

      if (import.meta.env?.MODE !== 'test') {
        void erpIndexedStorage.setAsync(STORAGE_KEYS.WORKERS, this.workers);
        void erpIndexedStorage.setAsync(STORAGE_KEYS.FIRST_SPONSORS, this.firstSponsors);
        void erpIndexedStorage.setAsync(STORAGE_KEYS.ACCOMMODATION_CASES, this.accommodationCases);
        void erpIndexedStorage.setAsync(STORAGE_KEYS.TRANSFER_CASES, this.transferCases);
        void erpIndexedStorage.setAsync(STORAGE_KEYS.FOLLOW_UPS, this.followUps);
        void erpIndexedStorage.setAsync(STORAGE_KEYS.TIMELINE, this.timeline);
        if (this.workers.length > 0) {
          void realErpDataStore.saveRecords(
            'shelter_workers',
            this.workers.map((w) => ({ company_id: 'DAR', ...w })) as any
          );
        }
        if (this.accommodationCases.length > 0) {
          void realErpDataStore.saveRecords(
            'shelter_accommodation_cases',
            this.accommodationCases.map((c) => ({ company_id: 'DAR', ...c })) as any
          );
        }
        if (this.transferCases.length > 0) {
          void realErpDataStore.saveRecords(
            'shelter_transfer_cases',
            this.transferCases.map((t) => ({ company_id: 'DAR', ...t })) as any
          );
        }
        if (this.firstSponsors.length > 0) {
          void realErpDataStore.saveRecords(
            'shelter_worker_first_sponsors',
            this.firstSponsors.map((f) => ({ company_id: 'DAR', ...f })) as any
          );
        }
        if (this.followUps.length > 0) {
          void realErpDataStore.saveRecords(
            'shelter_client_followups',
            this.followUps.map((f) => ({ company_id: 'DAR', ...f })) as any
          );
        }
        if (this.timeline.length > 0) {
          void realErpDataStore.saveRecords(
            'shelter_worker_movement_timeline',
            this.timeline.map((tl) => ({ company_id: 'DAR', ...tl })) as any
          );
        }
      }
    } catch (e) {
      console.error('[ShelterTransferStore] Error writing to localStorage:', e);
    }
  }

  // ============================================================================
  // READ OPERATIONS
  // ============================================================================

  public getWorkers(officeFilter?: GroupOfficeId): WorkerProfile[] {
    if (!officeFilter) return [...this.workers];
    return this.workers.filter(w => w.originalOfficeId === officeFilter);
  }

  public getWorkerById(workerId: string): WorkerProfile | undefined {
    return this.workers.find(w => w.id === workerId || w.workerCode === workerId);
  }

  public getFirstSponsor(workerId: string): WorkerFirstSponsor | undefined {
    return this.firstSponsors.find(fs => fs.workerId === workerId);
  }

  public getAccommodationCases(workerId?: string): AccommodationCase[] {
    if (workerId) {
      return this.accommodationCases.filter(c => c.workerId === workerId);
    }
    return [...this.accommodationCases];
  }

  public getTransferCases(filter?: { workerId?: string; executingOfficeId?: GroupOfficeId }): TransferCase[] {
    let list = [...this.transferCases];
    if (filter?.workerId) {
      list = list.filter(t => t.workerId === filter.workerId);
    }
    if (filter?.executingOfficeId) {
      list = list.filter(t => t.executingOfficeId === filter.executingOfficeId);
    }
    return list;
  }

  public getClientFollowUps(transferCaseId?: string): ClientFollowUp[] {
    if (transferCaseId) {
      return this.followUps.filter(f => f.transferCaseId === transferCaseId);
    }
    return [...this.followUps];
  }

  public getWorkerTimeline(workerId: string): WorkerMovementTimeline[] {
    return this.timeline
      .filter(t => t.workerId === workerId)
      .sort((a, b) => new Date(b.eventDateTime).getTime() - new Date(a.eventDateTime).getTime());
  }

  // ============================================================================
  // CORE BUSINESS CALCULATORS: DATES, REMAINING DAYS & COLOR STATUS
  // ============================================================================

  public calculateFollowupStatus(transferCase: TransferCase): {
    remainingDays: number;
    alertLevel: FollowUpAlertLevel;
    statusLabel: string;
    isOverdue: boolean;
  } {
    if (!transferCase.deliveryDateTime || !transferCase.followupEndDate) {
      return { remainingDays: 0, alertLevel: 'green', statusLabel: 'غير محدد', isOverdue: false };
    }

    const now = new Date();
    const endDate = new Date(transferCase.followupEndDate);
    endDate.setHours(23, 59, 59, 999);

    const diffMs = endDate.getTime() - now.getTime();
    const remainingDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (remainingDays <= 0) {
      return {
        remainingDays,
        alertLevel: 'red',
        statusLabel: remainingDays === 0 ? 'تنتهي اليوم!' : `متأخرة بـ ${Math.abs(remainingDays)} يوم`,
        isOverdue: true,
      };
    }

    if (remainingDays <= 2) {
      return {
        remainingDays,
        alertLevel: 'yellow',
        statusLabel: remainingDays === 1 ? 'تنتهي غداً!' : 'متبقي يومان',
        isOverdue: false,
      };
    }

    return {
      remainingDays,
      alertLevel: 'green',
      statusLabel: `متبقي ${remainingDays} أيام`,
      isOverdue: false,
    };
  }

  // ============================================================================
  // DASHBOARD METRICS
  // ============================================================================

  public getDashboardMetrics(officeFilter?: GroupOfficeId): ShelterDashboardMetrics {
    const activeWorkers = officeFilter 
      ? this.workers.filter(w => w.originalOfficeId === officeFilter)
      : this.workers;

    const outTransfers = this.transferCases.filter(t => t.transferStatus === 'خرجت للعميل');

    let endingSoonCount = 0;
    let overdueCount = 0;

    outTransfers.forEach(t => {
      const { alertLevel } = this.calculateFollowupStatus(t);
      if (alertLevel === 'red') overdueCount++;
      if (alertLevel === 'yellow') endingSoonCount++;
    });

    return {
      totalInShelter: activeWorkers.filter(w => w.operationalStatus === 'داخل السكن' || w.operationalStatus === 'تحت التقييم' || w.operationalStatus === 'متاحة لنقل الخدمات').length,
      availableForTransfer: activeWorkers.filter(w => w.operationalStatus === 'متاحة لنقل الخدمات').length,
      outWithClientsTrial: outTransfers.length,
      endingSoonCount,
      overdueCount,
      waitingGovTransfer: this.transferCases.filter(t => t.transferStatus === 'بانتظار نقل الخدمات').length,
      returnedThisMonth: this.transferCases.filter(t => t.transferStatus === 'عادت من العميل').length,
      completedTransfersThisMonth: this.transferCases.filter(t => t.transferStatus === 'تم نقل الخدمات').length,
    };
  }

  public getMetrics(officeFilter?: GroupOfficeId) {
    const dm = this.getDashboardMetrics(officeFilter);
    const trans = officeFilter ? this.transferCases.filter(t => t.executingOfficeId === officeFilter) : this.transferCases;
    const totalTransferRevenue = trans.reduce((sum, t) => sum + (t.transferFee || 0), 0);
    return {
      ...dm,
      totalWorkersInShelter: dm.totalInShelter,
      workersInClientTrial: dm.outWithClientsTrial,
      transfersCompletedThisMonth: dm.completedTransfersThisMonth,
      totalTransferRevenue,
    };
  }

  public getState() {
    return {
      workers: this.workers,
      accommodationCases: this.accommodationCases,
      transferCases: this.transferCases,
      firstSponsors: this.firstSponsors,
      timeline: this.timeline,
      followUps: this.followUps,
    };
  }

  public canReserveWorker(workerId: string): { canReserve: boolean; reason?: string; warningsAr?: string[] } {
    const worker = this.getWorkerById(workerId);
    if (!worker) return { canReserve: false, reason: 'العاملة غير موجودة بالسجلات' };
    if (worker.operationalStatus !== 'متاحة لنقل الخدمات') {
      return { 
        canReserve: false, 
        reason: `العاملة في حالة (${worker.operationalStatus}) وليست متاحة للحجز حالياً.` 
      };
    }

    // Ewaa Guard: Validate Transfer Eligibility (Max 3 trials, Active Absconding, Open Protection Case, Unconfirmed Intent after Return)
    const ewaaCheck = validateTransferEligibilityAndReplacement({
      workerId: worker.id,
      nationality: worker.nationality,
      workerDeclaredIntent: worker.workerDeclaredIntent,
      abscondingStatus: worker.abscondingStatus,
      hasOpenProtectionCase: worker.hasOpenProtectionCase,
      completedTrialsCount: worker.clientTrialsCount || 0,
      returnedFromPreviousTrialWithoutIntentConfirmation:
        worker.clientTrialsCount > 0 && worker.intentConfirmedAfterReturn === false,
    });

    if (!ewaaCheck.allowed) {
      return {
        canReserve: false,
        reason: ewaaCheck.blockersAr.join(' | '),
      };
    }

    const activeBooking = this.transferCases.find(
      t => t.workerId === workerId && (t.transferStatus === 'محجوزة' || t.transferStatus === 'خرجت للعميل' || t.transferStatus === 'بانتظار الاتفاقية')
    );
    if (activeBooking) {
      return { 
        canReserve: false, 
        reason: `العاملة محجوزة بالفعل للعميل (${activeBooking.newClientName}) برقم عقد (${activeBooking.transferCode})` 
      };
    }
    return { canReserve: true, warningsAr: ewaaCheck.warningsAr };
  }

  // ============================================================================
  // PROACTIVE ALERTS & NOTIFICATION ENGINE
  // ============================================================================
  public getDismissedAlertIds(): string[] {
    return Array.from(this.dismissedAlertIds);
  }

  public dismissAlert(alertId: string) {
    this.dismissedAlertIds.add(alertId);
    try {
      this.writeEncryptedLocal(STORAGE_KEYS.DISMISSED_ALERTS, Array.from(this.dismissedAlertIds));
    } catch (e) {
      console.error(e);
    }
  }

  public clearDismissedAlerts() {
    this.dismissedAlertIds.clear();
    try {
      localStorage.removeItem(STORAGE_KEYS.DISMISSED_ALERTS);
    } catch (e) {
      console.error(e);
    }
  }

  public getProactiveAlerts(officeFilter?: GroupOfficeId): ShelterProactiveAlert[] {
    const alerts: ShelterProactiveAlert[] = [];
    const now = new Date();

    // 1. Check Transfer Cases out with clients ('خرجت للعميل')
    const activeTransfers = this.transferCases.filter(t => t.transferStatus === 'خرجت للعميل');
    
    for (const t of activeTransfers) {
      if (officeFilter && t.executingOfficeId !== officeFilter && t.originalOfficeId !== officeFilter) {
        continue;
      }

      const worker = this.getWorkerById(t.workerId);
      const workerName = worker?.fullNameAr || 'العاملة';
      const status = this.calculateFollowupStatus(t);

      // Overdue or Ending Today (T = 0 or negative) -> Red/Danger
      if (status.remainingDays <= 0) {
        const isToday = status.remainingDays === 0;
        const daysOver = Math.abs(status.remainingDays);
        const alertId = `alert-overdue-${t.id}-${t.followupEndDate}`;
        
        alerts.push({
          id: alertId,
          type: 'trial_overdue',
          urgency: 'danger',
          title: isToday ? 'اليوم موعد الحسم النهائي لفترة التجربة' : `متأخرة بـ ${daysOver} يوم عن فترة التجربة`,
          description: `انتهت فترة التجربة المقررة (${t.followupDaysDuration} أيام) للعاملة ${workerName} لدى العميل ${t.newClientName}.`,
          workerId: t.workerId,
          workerName,
          workerCode: worker?.workerCode,
          nationality: worker?.nationality,
          photoUrl: worker?.photoUrl,
          originalOfficeId: t.originalOfficeId,
          executingOfficeId: t.executingOfficeId,
          transferCaseId: t.id,
          clientName: t.newClientName,
          clientPhone: t.newClientPhone,
          deadlineDate: t.followupEndDate,
          daysRemaining: status.remainingDays,
          suggestedAction: 'اتصال فوري بالعميل لحسم القرار: اعتماد نقل الكفالة في مساند وسداد المتبقي، أو تحديد موعد استلام العاملة للسكن.',
          whatsappMessageTemplate: `عزيزنا العميل ${t.newClientName} المحترم، نحيطكم علماً بأن اليوم هو الموعد النهائي المحدد لفترة تجربة العاملة المنزلية (${workerName}). نرجو التكرم بالتواصل لتأكيد الرغبة في نقل الخدمات أو التنسيق لإعادتها للسكن. شاكرين حسن تعاونكم - مجموعة السليم الموحدة.`,
          createdAt: t.createdAt,
        });
      }
      // Ending in 1 Day (T - 24h) -> Urgent/Orange
      else if (status.remainingDays === 1) {
        const alertId = `alert-24h-${t.id}-${t.followupEndDate}`;
        alerts.push({
          id: alertId,
          type: 'trial_ending_24h',
          urgency: 'urgent',
          title: 'متبقي 24 ساعة على انتهاء التجربة (T - 24h)',
          description: `غداً هو الموعد النهائي لانتهاء تجربة العاملة ${workerName} لدى العميل ${t.newClientName}.`,
          workerId: t.workerId,
          workerName,
          workerCode: worker?.workerCode,
          nationality: worker?.nationality,
          photoUrl: worker?.photoUrl,
          originalOfficeId: t.originalOfficeId,
          executingOfficeId: t.executingOfficeId,
          transferCaseId: t.id,
          clientName: t.newClientName,
          clientPhone: t.newClientPhone,
          deadlineDate: t.followupEndDate,
          daysRemaining: 1,
          suggestedAction: 'إجراء مكالمة حاسمة مع العميل لاستطلاع رأيه النهائي وتجهيز مسار مساند أو جدول الإعادة.',
          whatsappMessageTemplate: `عزيزنا العميل ${t.newClientName}، نود تذكيركم بأنه متبقي 24 ساعة على انتهاء فترة تجربة العاملة (${workerName}). نرجو إبلاغنا بقراركم النهائي لاعتماد نقل الخدمات أو التنسيق معنا. نسعد بخدمتكم دائماً.`,
          createdAt: t.createdAt,
        });
      }
      // Ending in 2 Days (T - 48h) -> Warning/Yellow
      else if (status.remainingDays === 2) {
        const alertId = `alert-48h-${t.id}-${t.followupEndDate}`;
        alerts.push({
          id: alertId,
          type: 'trial_ending_48h',
          urgency: 'warning',
          title: 'متبقي 48 ساعة على انتهاء التجربة (T - 48h)',
          description: `متبقي يومان على انقضاء تجربة العاملة ${workerName} لدى العميل ${t.newClientName}.`,
          workerId: t.workerId,
          workerName,
          workerCode: worker?.workerCode,
          nationality: worker?.nationality,
          photoUrl: worker?.photoUrl,
          originalOfficeId: t.originalOfficeId,
          executingOfficeId: t.executingOfficeId,
          transferCaseId: t.id,
          clientName: t.newClientName,
          clientPhone: t.newClientPhone,
          deadlineDate: t.followupEndDate,
          daysRemaining: 2,
          suggestedAction: 'تواصل استطلاعي بالواتساب لمعرفة مدى ملاءمة العاملة وتذليل أي ملاحظات قبل موعد الحسم.',
          whatsappMessageTemplate: `عزيزنا العميل ${t.newClientName}، نود تذكيركم بأنه متبقي يومان على انتهاء فترة تجربة العاملة (${workerName}). نتمنى أن تكون التجربة موفقة، ويسعدنا تلقي أي ملاحظات لديكم.`,
          createdAt: t.createdAt,
        });
      }
    }

    // 2. Check pending bookings with missing down payment > 24 hours
    const pendingBookings = this.transferCases.filter(
      t => (t.transferStatus === 'محجوزة' || t.transferStatus === 'بانتظار الاتفاقية') && (t.downPayment === 0 || t.paymentStatus === 'معلق')
    );
    for (const pb of pendingBookings) {
      if (officeFilter && pb.executingOfficeId !== officeFilter && pb.originalOfficeId !== officeFilter) continue;
      const worker = this.getWorkerById(pb.workerId);
      const workerName = worker?.fullNameAr || 'العاملة';
      const alertId = `alert-downpayment-${pb.id}`;

      alerts.push({
        id: alertId,
        type: 'downpayment_pending',
        urgency: 'warning',
        title: `حجز معلق بدون عربون: ${pb.transferCode}`,
        description: `تم حجز العاملة ${workerName} للعميل ${pb.newClientName} ولم يتم إثبات سداد العربون أو توقيع الاتفاقية.`,
        workerId: pb.workerId,
        workerName,
        workerCode: worker?.workerCode,
        nationality: worker?.nationality,
        photoUrl: worker?.photoUrl,
        originalOfficeId: pb.originalOfficeId,
        executingOfficeId: pb.executingOfficeId,
        transferCaseId: pb.id,
        clientName: pb.newClientName,
        clientPhone: pb.newClientPhone,
        deadlineDate: pb.reservationDate,
        suggestedAction: 'متابعة العميل لتأكيد السداد وتوقيع الاتفاقية أو إلغاء الحجز لإتاحة العاملة لعملاء المكاتب الأخرى.',
        whatsappMessageTemplate: `عزيزنا العميل ${pb.newClientName}، نود إحاطتكم بأن حجز العاملة (${workerName}) بانتظار سداد العربون وتوقيع الاتفاقية لتأكيد الحجز وتحديد موعد التسليم.`,
        createdAt: pb.createdAt,
      });
    }

    // 3. Check Workers waiting for Musaned approval
    const waitingGov = this.transferCases.filter(t => t.transferStatus === 'بانتظار نقل الخدمات');
    for (const wg of waitingGov) {
      if (officeFilter && wg.executingOfficeId !== officeFilter && wg.originalOfficeId !== officeFilter) continue;
      const worker = this.getWorkerById(wg.workerId);
      const workerName = worker?.fullNameAr || 'العاملة';
      const alertId = `alert-musaned-${wg.id}`;

      alerts.push({
        id: alertId,
        type: 'musaned_approval_pending',
        urgency: 'info',
        title: `بانتظار اعتماد مساند: ${wg.transferCode}`,
        description: `تمت موافقة العميل ${wg.newClientName} على نقل خدمات العاملة ${workerName} والطلب بانتظار اعتماد الوزارة وسداد الرسوم.`,
        workerId: wg.workerId,
        workerName,
        workerCode: worker?.workerCode,
        nationality: worker?.nationality,
        photoUrl: worker?.photoUrl,
        originalOfficeId: wg.originalOfficeId,
        executingOfficeId: wg.executingOfficeId,
        transferCaseId: wg.id,
        clientName: wg.newClientName,
        clientPhone: wg.newClientPhone,
        deadlineDate: wg.transferRequestDate,
        suggestedAction: 'متابعة قبول الطلب في منصة مساند من الطرفين وسداد رسوم نقل الخدمات لإغلاق الإجراء نظامياً.',
        whatsappMessageTemplate: `عزيزنا العميل ${wg.newClientName}، تم رفع طلب نقل الخدمات في منصة مساند. نرجو الدخول وقبول الطلب وسداد الرسوم لإتمام نقل الكفالة رسمياً.`,
        createdAt: wg.createdAt,
      });
    }

    // 4. Extended Shelter Stay (> 7 days)
    for (const w of this.workers) {
      if (officeFilter && w.originalOfficeId !== officeFilter) continue;
      if (w.operationalStatus === 'داخل السكن' || w.operationalStatus === 'تحت التقييم') {
        const entryDate = new Date(w.initialShelterEntryDate);
        const daysInShelter = Math.floor((now.getTime() - entryDate.getTime()) / (1000 * 60 * 60 * 24));
        if (daysInShelter >= 7) {
          const alertId = `alert-shelter-stay-${w.id}`;
          alerts.push({
            id: alertId,
            type: 'shelter_stay_extended',
            urgency: 'warning',
            title: `إشغال سكن مطول (${daysInShelter} يوماً)`,
            description: `النزيلة ${w.fullNameAr} (${w.workerCode}) مقيمة بالسكن منذ ${daysInShelter} يوماً دون إتاحتها أو حجزها.`,
            workerId: w.id,
            workerName: w.fullNameAr,
            workerCode: w.workerCode,
            nationality: w.nationality,
            photoUrl: w.photoUrl,
            originalOfficeId: w.originalOfficeId,
            deadlineDate: w.initialShelterEntryDate,
            daysRemaining: -daysInShelter,
            suggestedAction: 'إتمام التقييم الشامل وإتاحة ملفها في كتالوج نقل الخدمات لجميع المكاتب، أو اتخاذ إجراء السفر.',
            createdAt: w.createdAt,
          });
        }
      }
    }

    // 5. First Sponsor 90-day Warranty Expiring
    for (const fs of this.firstSponsors) {
      if (fs.warrantyStatus?.includes('داخل الضمان') && fs.returnDate) {
        const retDate = new Date(fs.returnDate);
        const daysSinceReturn = Math.floor((now.getTime() - retDate.getTime()) / (1000 * 60 * 60 * 24));
        const daysLeftIn90 = 90 - daysSinceReturn;
        if (daysLeftIn90 <= 15 && daysLeftIn90 >= 0) {
          const worker = this.getWorkerById(fs.workerId);
          if (officeFilter && worker && worker.originalOfficeId !== officeFilter) continue;
          const alertId = `alert-warranty-${fs.id}`;
          alerts.push({
            id: alertId,
            type: 'first_sponsor_warranty_expiring',
            urgency: 'warning',
            title: `اقتراب انتهاء مهلة الضمان (متبقي ${daysLeftIn90} يوماً)`,
            description: `الكفيل السابق ${fs.sponsorName} لعقد العاملة ${worker?.fullNameAr || ''} يقترب ضمان الـ 90 يوماً من الانتهاء.`,
            workerId: fs.workerId,
            workerName: worker?.fullNameAr || '',
            workerCode: worker?.workerCode,
            originalOfficeId: worker?.originalOfficeId || 'SAF',
            clientName: fs.sponsorName,
            clientPhone: fs.phoneNumber,
            deadlineDate: fs.returnDate,
            daysRemaining: daysLeftIn90,
            suggestedAction: 'مراجعة الكفيل الأول لحسم المستحقات والتنازل في مساند وسداد المطالبات قبل سقوط حق الضمان.',
            whatsappMessageTemplate: `أخي الكريم ${fs.sponsorName}، نود تذكيركم بقرب انتهاء فترة الضمان النظامية (90 يوماً). نرجو مراجعة الفرع لإتمام التسوية المالية أو اعتماد التنازل في مساند.`,
            createdAt: fs.returnDate,
          });
        }
      }
    }

    const urgencyWeight: Record<AlertUrgencyLevel, number> = {
      danger: 4,
      urgent: 3,
      warning: 2,
      info: 1,
    };

    return alerts
      .filter(a => !this.dismissedAlertIds.has(a.id))
      .sort((a, b) => urgencyWeight[b.urgency] - urgencyWeight[a.urgency]);
  }

  // ============================================================================
  // WRITE / MUTATION OPERATIONS (Enforcing the 10 Business Rules)
  // ============================================================================

  // RULE 1, 2: Check-in new Worker or new Shelter Stay
  public intakeWorker(params: {
    workerData: Omit<WorkerProfile, 'id' | 'workerCode' | 'clientTrialsCount' | 'createdAt' | 'updatedAt'>;
    firstSponsorData?: Omit<WorkerFirstSponsor, 'id' | 'workerId'>;
    roomNumber?: string;
    bedNumber?: string;
    receivingEmployee: string;
  }): { worker: WorkerProfile; accommodation: AccommodationCase } {
    const nextNum = this.workers.length + 1001;
    const workerId = `w-${Date.now()}`;
    const workerCode = `WRK-${nextNum}`;

    const newWorker: WorkerProfile = {
      ...params.workerData,
      id: workerId,
      workerCode,
      clientTrialsCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.workers.unshift(newWorker);

    // First Sponsor record
    if (params.firstSponsorData) {
      const fs: WorkerFirstSponsor = {
        ...params.firstSponsorData,
        id: `fs-${Date.now()}`,
        workerId,
      };
      this.firstSponsors.unshift(fs);
    }

    // Accommodation Case record
    const accCase: AccommodationCase = {
      id: `acc-${Date.now()}`,
      caseCode: `ACC-2026-${String(this.accommodationCases.length + 1).padStart(3, '0')}`,
      workerId,
      originalOfficeId: newWorker.originalOfficeId,
      entryDateTime: new Date().toISOString(),
      entryReason: params.workerData.initialEntryReason,
      receivingEmployee: params.receivingEmployee,
      receivedDocuments: ['أصل الجواز', 'بطاقة الإقامة'],
      iqamaStatus: 'سارية',
      requiredAction: params.workerData.requiredAction,
      responsibleEmployee: params.workerData.responsibleEmployee,
      priority: 'عادية',
      caseStatus: 'نشطة بالسكن',
      roomNumber: params.roomNumber,
      bedNumber: params.bedNumber,
      createdAt: new Date().toISOString(),
    };
    this.accommodationCases.unshift(accCase);

    // Log to Movement Timeline
    this.addTimelineEvent({
      workerId,
      accommodationCaseId: accCase.id,
      movementType: 'دخول سكن',
      fromStatus: 'خارج المنظومة',
      toStatus: newWorker.operationalStatus,
      actorEmployee: params.receivingEmployee,
      officeId: newWorker.originalOfficeId,
      description: `دخول العاملة الجديدة للسكن التابع لـ ${newWorker.originalOfficeId} - سبب الدخول: ${params.workerData.initialEntryReason}`,
    });

    this.saveAll();

    triggerNotification({
      title: 'تسجيل دخول عاملة جديدة بالسكن',
      body: `تم تسجيل العاملة ${newWorker.fullNameAr} (${newWorker.workerCode}) بنجاح بالسكن المشترك.`,
      type: 'system',
    });

    return { worker: newWorker, accommodation: accCase };
  }

  // RULE 5, 6: Reserve Worker for Transfer (Prevents double reservation)
  public bookWorkerForTransfer(params: {
    workerId: string;
    executingOfficeId: GroupOfficeId; // المكتب المنفذ لعملية النقل
    clientName: string;
    clientNationalId: string;
    clientPhone: string;
    clientCity: string;
    transferFee: number; // السعر يدوي
    downPayment: number; // الدفعة الأولى يدوي
    responsibleEmployee: string;
    followupDaysDuration?: number;
    notes?: string;
  }): TransferCase {
    const worker = this.getWorkerById(params.workerId);
    if (!worker) throw new Error('العاملة غير موجودة');

    // Rule 5 + Ewaa Eligibility Guard: Only available & Ewaa-eligible workers can be reserved
    const reserveCheck = this.canReserveWorker(worker.id);
    if (!reserveCheck.canReserve) {
      throw new Error(reserveCheck.reason || `لا يمكن حجز العاملة لأن حالتها الحالية: "${worker.operationalStatus}" وليست متاحة.`);
    }

    // Active accommodation case
    const activeAcc = this.accommodationCases.find(a => a.workerId === worker.id && a.caseStatus === 'نشطة بالسكن');

    const transferId = `trf-${Date.now()}`;
    const transferCode = `TRF-2026-${String(this.transferCases.length + 1).padStart(3, '0')}`;

    const newTransfer: TransferCase = {
      id: transferId,
      transferCode,
      workerId: worker.id,
      accommodationCaseId: activeAcc?.id || '',
      originalOfficeId: worker.originalOfficeId, // مكتب العاملة الأصلي
      executingOfficeId: params.executingOfficeId, // المكتب المنفذ
      newClientName: params.clientName,
      newClientNationalId: params.clientNationalId,
      newClientPhone: params.clientPhone,
      newClientCity: params.clientCity,
      responsibleEmployee: params.responsibleEmployee,
      selectionDate: new Date().toISOString().split('T')[0],
      reservationDate: new Date().toISOString().split('T')[0],
      transferStatus: 'محجوزة',
      transferFee: params.transferFee,
      downPayment: params.downPayment,
      remainingAmount: Math.max(0, params.transferFee - params.downPayment),
      paymentStatus: params.downPayment >= params.transferFee ? 'مسدد بالكامل' : (params.downPayment > 0 ? 'دفعة أولى' : 'معلق'),
      followupDaysDuration: params.followupDaysDuration || EWAA_TRIAL_DAYS_DEFAULT,
      notes: params.notes,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.transferCases.unshift(newTransfer);

    // Update Worker Status to locked (Rule 6: prevent double booking)
    worker.operationalStatus = 'محجوزة';
    worker.updatedAt = new Date().toISOString();

    // Log to Timeline
    this.addTimelineEvent({
      workerId: worker.id,
      transferCaseId: transferId,
      movementType: 'حجز لعميل',
      fromStatus: 'متاحة لنقل الخدمات',
      toStatus: 'محجوزة',
      actorEmployee: params.responsibleEmployee,
      officeId: params.executingOfficeId,
      description: `حجز العاملة للعميل ${params.clientName} بقيمة ${params.transferFee.toLocaleString()} ⃁ (منفذ بواسطة: ${params.executingOfficeId})`,
    });

    this.saveAll();

    triggerNotification({
      title: 'حجز عاملة لنقل الخدمات',
      body: `تم حجز العاملة ${worker.fullNameAr} للعميل ${params.clientName} بسعر ${params.transferFee} ⃁.`,
      type: 'sponsorship',
    });

    return newTransfer;
  }

  // RULE 8: Handover / Delivery to Client (Auto-starts countdown)
  public confirmWorkerDelivery(params: {
    transferCaseId: string;
    deliveryDateTime?: string;
    followupDaysDuration?: number;
    agreementRefNo?: string;
    actorEmployee: string;
  }): TransferCase {
    const transfer = this.transferCases.find(t => t.id === params.transferCaseId);
    if (!transfer) throw new Error('عملية النقل غير موجودة');

    const worker = this.getWorkerById(transfer.workerId);
    if (!worker) throw new Error('العاملة غير موجودة');

    const deliveryTime = params.deliveryDateTime || new Date().toISOString();
    const duration = params.followupDaysDuration || transfer.followupDaysDuration || EWAA_TRIAL_DAYS_DEFAULT;

    const endDate = new Date(new Date(deliveryTime).getTime() + duration * 86400000).toISOString().split('T')[0];

    transfer.deliveryDateTime = deliveryTime;
    transfer.followupDaysDuration = duration;
    transfer.followupEndDate = endDate;
    transfer.transferStatus = 'خرجت للعميل';
    transfer.clientDecision = 'قيد التجربة';
    if (params.agreementRefNo) transfer.agreementRefNo = params.agreementRefNo;
    transfer.updatedAt = new Date().toISOString();

    // Update worker state (Ewaa: physicalPresence = 'with_client_trial', ewaaJourneyStage = 'transfer_trial')
    worker.operationalStatus = 'خرجت للعميل';
    worker.physicalPresence = 'with_client_trial';
    worker.ewaaJourneyStage = 'transfer_trial';
    worker.lastDispatchDate = deliveryTime;
    worker.updatedAt = new Date().toISOString();

    // Update accommodation state
    const acc = this.accommodationCases.find(a => a.id === transfer.accommodationCaseId);
    if (acc) {
      acc.exitDateTime = deliveryTime;
      acc.exitType = 'خروج لتجربة عميل';
      acc.caseStatus = 'مكتملة - خرجت';
    }

    // Log to Timeline
    this.addTimelineEvent({
      workerId: worker.id,
      transferCaseId: transfer.id,
      movementType: 'تسليم للعميل',
      fromStatus: 'محجوزة',
      toStatus: 'خرجت للعميل',
      actorEmployee: params.actorEmployee,
      officeId: transfer.executingOfficeId,
      description: `تسليم العاملة فعلياً للعميل ${transfer.newClientName} وبدء عداد المتابعة (${duration} أيام) حتى تاريخ ${endDate}`,
    });

    this.saveAll();

    triggerNotification({
      title: 'تسليم عاملة وبدء عداد التجربة',
      body: `خرجت العاملة ${worker.fullNameAr} للعميل ${transfer.newClientName}. مدة التجربة: ${duration} أيام.`,
      type: 'sponsorship',
    });

    return transfer;
  }

  // RULE 13: Record Daily Follow-up Contact
  public recordFollowUp(params: {
    transferCaseId: string;
    contactedPerson: string;
    contactChannel: 'اتصال هاتفي' | 'واتساب' | 'زيارة فرع';
    contactResult: ClientFollowUp['contactResult'];
    clientFeedback: string;
    requiredActionToday: string;
    nextContactDate?: string;
    actorEmployee: string;
  }): ClientFollowUp {
    const transfer = this.transferCases.find(t => t.id === params.transferCaseId);
    if (!transfer) throw new Error('عملية النقل غير موجودة');

    const { alertLevel } = this.calculateFollowupStatus(transfer);

    const newFollowUp: ClientFollowUp = {
      id: `fu-${Date.now()}`,
      transferCaseId: transfer.id,
      workerId: transfer.workerId,
      contactDateTime: new Date().toISOString(),
      contactedPerson: params.contactedPerson,
      contactChannel: params.contactChannel,
      employeeName: params.actorEmployee,
      contactResult: params.contactResult,
      clientFeedback: params.clientFeedback,
      requiredActionToday: params.requiredActionToday,
      nextContactDate: params.nextContactDate,
      alertLevel,
    };

    this.followUps.unshift(newFollowUp);

    // If client agreed, update decision
    if (params.contactResult === 'موافق تماماً على نقل الخدمات') {
      transfer.clientDecision = 'موافق على نقل الخدمات';
    } else if (params.contactResult === 'يرغب بإرجاع العاملة') {
      transfer.clientDecision = 'طلب إرجاع العاملة';
    }

    // Log to timeline
    this.addTimelineEvent({
      workerId: transfer.workerId,
      transferCaseId: transfer.id,
      movementType: 'تسجيل متابعة',
      actorEmployee: params.actorEmployee,
      officeId: transfer.executingOfficeId,
      description: `متابعة هاتفية مع العميل ${params.contactedPerson} - النتيجة: ${params.contactResult} | الملاحظات: ${params.clientFeedback}`,
    });

    this.saveAll();
    return newFollowUp;
  }

  // PATH A: Client Approval -> Government Sponsorship Transfer
  public approveAndCompleteTransfer(params: {
    transferCaseId: string;
    transferRequestDate?: string;
    govRefNo?: string;
    actorEmployee: string;
    markAsFullyCompleted?: boolean;
  }): TransferCase {
    const transfer = this.transferCases.find(t => t.id === params.transferCaseId);
    if (!transfer) throw new Error('عملية النقل غير موجودة');

    const worker = this.getWorkerById(transfer.workerId);
    if (!worker) throw new Error('العاملة غير موجودة');

    if (params.markAsFullyCompleted) {
      transfer.transferStatus = 'تم نقل الخدمات';
      transfer.transferCompletionDate = new Date().toISOString().split('T')[0];
      worker.operationalStatus = 'تم نقل الخدمات';

      this.addTimelineEvent({
        workerId: worker.id,
        transferCaseId: transfer.id,
        movementType: 'إتمام نقل الخدمات',
        fromStatus: 'بانتظار نقل الخدمات',
        toStatus: 'تم نقل الخدمات',
        actorEmployee: params.actorEmployee,
        officeId: transfer.executingOfficeId,
        description: `تم اكتمال نقل خدمات العاملة رسمياً للعميل ${transfer.newClientName} وإغلاق العملية بنجاح.`,
      });

      triggerNotification({
        title: 'إتمام نقل خدمات العاملة بنجاح',
        body: `تم نقل خدمات ${worker.fullNameAr} للعميل ${transfer.newClientName} نهائياً.`,
        type: 'sponsorship',
      });

      // Auto-post Sponsorship Transfer revenue & 15% VAT to COA and IFRS Trial Balance
      const transferAmt = Number(transfer.transferFee) || 0;
      if (transferAmt > 0) {
      journalEngine.autoPostOperationalTransaction({
        companyId: 'SAF',
        transactionType: 'SPONSORSHIP_TRANSFER',
        referenceNumber: transfer.id,
        description: `إثبات إيراد نقل خدمات وكفالة العاملة (${worker.fullNameAr}) للعميل (${transfer.newClientName})`,
        amount: transferAmt,
        amountIncludesVat: true,
        vatRate: 0.15,
        paymentChannel: 'BANK',
        createdBy: params.actorEmployee || 'النظام المحاسبي الآلي',
      });
      }
    } else {
      transfer.transferStatus = 'بانتظار نقل الخدمات';
      transfer.transferRequestDate = params.transferRequestDate || new Date().toISOString().split('T')[0];
      transfer.transferRequestStatus = 'بانتظار قبول مساند';
      transfer.clientDecision = 'موافق على نقل الخدمات';
      worker.operationalStatus = 'بانتظار نقل الخدمات';

      this.addTimelineEvent({
        workerId: worker.id,
        transferCaseId: transfer.id,
        movementType: 'طلب نقل خدمات',
        fromStatus: 'خرجت للعميل',
        toStatus: 'بانتظار نقل الخدمات',
        actorEmployee: params.actorEmployee,
        officeId: transfer.executingOfficeId,
        description: `رفع طلب نقل الخدمات عبر منصة مساند/أبشر برقم مرجع: ${params.govRefNo || 'قيد المعالجة'}`,
      });
    }

    transfer.updatedAt = new Date().toISOString();
    worker.updatedAt = new Date().toISOString();

    this.saveAll();
    return transfer;
  }

  // PATH B: Client Disapproval / Return -> Return to Shelter & Settlement (RULE 10, 11)
  public returnWorkerToShelter(params: {
    transferCaseId: string;
    returnReason: string;
    actualTrialDays: number;
    deductionAmount: number;
    refundAmount: number;
    settlementStatus: 'تمت التسوية' | 'معلق' | 'نزاع';
    nextAction: 'متاحة لنقل الخدمات' | 'تحت التقييم' | 'مرحلة الترحيل';
    roomNumber?: string;
    bedNumber?: string;
    actorEmployee: string;
  }): TransferCase {
    const transfer = this.transferCases.find(t => t.id === params.transferCaseId);
    if (!transfer) throw new Error('عملية النقل غير موجودة');

    const worker = this.getWorkerById(transfer.workerId);
    if (!worker) throw new Error('العاملة غير موجودة');

    const nowIso = new Date().toISOString();

    // 1. Update transfer case (close it, but NEVER delete it - Rule 10)
    transfer.transferStatus = 'عادت من العميل';
    transfer.clientDecision = 'طلب إرجاع العاملة';
    transfer.returnDateTime = nowIso;
    transfer.returnReason = params.returnReason;
    transfer.actualTrialDays = params.actualTrialDays;
    transfer.deductionAmount = params.deductionAmount;
    transfer.refundAmount = params.refundAmount;
    transfer.settlementStatus = params.settlementStatus;
    transfer.paymentStatus = 'مسترد';
    transfer.updatedAt = nowIso;

    // 2. Rule 11 + Ewaa Rule: Increment client_trials_count on worker & require intent re-confirmation before new transfer
    worker.clientTrialsCount = (worker.clientTrialsCount || 0) + 1;
    worker.operationalStatus = params.nextAction;
    worker.physicalPresence = 'inside_housing';
    worker.ewaaJourneyStage = 'verification';
    worker.intentConfirmedAfterReturn = false;
    worker.lastReturnDate = nowIso;
    worker.updatedAt = nowIso;

    // 3. Rule 2: Open a new Accommodation Case for her new stay!
    const newAccCase: AccommodationCase = {
      id: `acc-${Date.now()}`,
      caseCode: `ACC-2026-${String(this.accommodationCases.length + 1).padStart(3, '0')}`,
      workerId: worker.id,
      originalOfficeId: worker.originalOfficeId,
      entryDateTime: nowIso,
      entryReason: `إعادة من تجربة العميل ${transfer.newClientName} - السبب: ${params.returnReason}`,
      receivingEmployee: params.actorEmployee,
      receivedDocuments: ['أصل الجواز', 'الإقامة'],
      iqamaStatus: 'سارية',
      requiredAction: params.nextAction === 'متاحة لنقل الخدمات' ? 'إعادة عرض لنقل الخدمات' : 'تقييم ودراسة الحالة',
      responsibleEmployee: params.actorEmployee,
      priority: 'عادية',
      caseStatus: 'نشطة بالسكن',
      roomNumber: params.roomNumber,
      bedNumber: params.bedNumber,
      createdAt: nowIso,
    };
    this.accommodationCases.unshift(newAccCase);

    // 4. Log to timeline
    this.addTimelineEvent({
      workerId: worker.id,
      transferCaseId: transfer.id,
      accommodationCaseId: newAccCase.id,
      movementType: 'إرجاع للسكن',
      fromStatus: 'خرجت للعميل',
      toStatus: params.nextAction,
      actorEmployee: params.actorEmployee,
      officeId: transfer.executingOfficeId,
      description: `إرجاع العاملة للسكن بعد تجربة ${params.actualTrialDays} أيام لدى العميل ${transfer.newClientName}. سبب الإرجاع: ${params.returnReason}. عداد التجارب الآن: ${worker.clientTrialsCount}. تسوية المستحقات: خصم ${params.deductionAmount} ⃁ واسترداد ${params.refundAmount} ⃁ (${params.settlementStatus}).`,
    });

    this.saveAll();

    triggerNotification({
      title: 'إرجاع عاملة للسكن المشترك',
      body: `عادت العاملة ${worker.fullNameAr} من تجربة العميل ${transfer.newClientName}. عدد مرات الخروج: ${worker.clientTrialsCount}.`,
      type: 'warning',
    });

    return transfer;
  }

  // Update Worker Status / Evaluation
  public evaluateWorker(params: {
    workerId: string;
    newStatus: WorkerProfile['operationalStatus'];
    notes?: string;
    actorEmployee: string;
  }): WorkerProfile {
    const worker = this.getWorkerById(params.workerId);
    if (!worker) throw new Error('العاملة غير موجودة');

    const prevStatus = worker.operationalStatus;
    worker.operationalStatus = params.newStatus;
    if (params.notes) worker.notes = params.notes;
    worker.updatedAt = new Date().toISOString();

    this.addTimelineEvent({
      workerId: worker.id,
      movementType: 'تقييم أهلية',
      fromStatus: prevStatus,
      toStatus: params.newStatus,
      actorEmployee: params.actorEmployee,
      officeId: worker.originalOfficeId,
      description: `تغيير حالة العاملة إلى "${params.newStatus}" - الملاحظات: ${params.notes || 'لا يوجد'}`,
    });

    this.saveAll();
    return worker;
  }

  public createTransferCase(params: {
    workerId: string;
    executingOfficeId: GroupOfficeId;
    newClientName: string;
    newClientNationalId: string;
    newClientPhone: string;
    newClientCity: string;
    responsibleEmployee: string;
    transferFee: number;
    downPayment: number;
    followupDaysDuration?: number;
    deliveryDateTime?: string;
    notes?: string;
    accommodationCaseId?: string;
    originalOfficeId?: GroupOfficeId;
  }): { success: boolean; transferCase?: TransferCase; error?: string } {
    try {
      const trf = this.bookWorkerForTransfer({
        workerId: params.workerId,
        executingOfficeId: params.executingOfficeId,
        clientName: params.newClientName,
        clientNationalId: params.newClientNationalId,
        clientPhone: params.newClientPhone,
        clientCity: params.newClientCity,
        transferFee: params.transferFee,
        downPayment: params.downPayment,
        responsibleEmployee: params.responsibleEmployee,
        followupDaysDuration: params.followupDaysDuration,
        notes: params.notes,
      });

      if (params.deliveryDateTime) {
        this.confirmWorkerDelivery({
          transferCaseId: trf.id,
          deliveryDateTime: params.deliveryDateTime,
          followupDaysDuration: params.followupDaysDuration,
          actorEmployee: params.responsibleEmployee,
        });
      }

      return { success: true, transferCase: trf };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public addWorker(params: Partial<WorkerProfile>): { success: boolean; worker?: WorkerProfile; error?: string } {
    try {
      const nextNum = this.workers.length + 1001;
      const workerId = `w-${Date.now()}-${nextNum}`;
      const workerCode = `WRK-${nextNum}`;
      const newWorker: WorkerProfile = {
        id: workerId,
        workerCode,
        originalOfficeId: params.originalOfficeId || 'SAF',
        fullNameAr: params.fullNameAr || '',
        fullNameEn: params.fullNameEn || params.fullNameAr || '',
        nationality: params.nationality || 'غير محدد',
        passportNumber: params.passportNumber || '',
        iqamaNumber: params.iqamaNumber,
        birthDate: params.birthDate,
        age: params.age ?? 0,
        religion: params.religion,
        initialShelterEntryDate: new Date().toISOString().split('T')[0],
        initialEntryReason: params.initialEntryReason || 'استقدام جديد',
        operationalStatus: params.operationalStatus || 'متاحة لنقل الخدمات',
        requiredAction: 'نقل خدمات',
        requestedSalary: params.requestedSalary ?? 0,
        experienceYears: params.experienceYears ?? 0,
        languages: params.languages ?? [],
        skills: params.skills ?? [],
        photoUrl: params.photoUrl || '',
        documentsStatus: params.passportNumber ? 'مكتملة' : 'ناقصة',
        clientTrialsCount: params.clientTrialsCount ?? 0,
        responsibleEmployee: params.responsibleEmployee || authService.getCurrentUser()?.full_name || '',
        notes: params.notes,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      this.workers.unshift(newWorker);
      this.saveAll();
      return { success: true, worker: newWorker };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public createAccommodationCase(params: {
    workerId: string;
    originalOfficeId: GroupOfficeId;
    shelterBranch: string;
    intakeDateTime: string;
    intakeReason: string;
    assignedRoom?: string;
    assignedBed?: string;
    workWillingness?: 'ترغب بالعمل' | 'لا ترغب بالعمل' | 'مشروطة';
    medicalStatus?: string;
    luggageReceived?: boolean;
    receivingEmployee?: string;
    responsibleEmployee?: string;
    receivedDocuments?: string[];
    notes?: string;
  }): { success: boolean; accommodationCase?: AccommodationCase; error?: string } {
    try {
      const actorFallback = authService.getCurrentUser()?.full_name || '';
      const receivingEmp = params.receivingEmployee || actorFallback;
      const responsibleEmp = params.responsibleEmployee || actorFallback;
      const accSeq = this.accommodationCases.length + 1;
      const accCase: AccommodationCase = {
        id: `acc-${Date.now()}-${accSeq}`,
        caseCode: `ACC-2026-${String(accSeq).padStart(3, '0')}`,
        workerId: params.workerId,
        originalOfficeId: params.originalOfficeId,
        entryDateTime: params.intakeDateTime,
        entryReason: params.intakeReason,
        receivingEmployee: receivingEmp,
        receivedDocuments: params.receivedDocuments ?? [],
        iqamaStatus: 'سارية',
        requiredAction: params.workWillingness === 'لا ترغب بالعمل' ? 'سفر / خروج نهائي' : 'نقل خدمات',
        responsibleEmployee: responsibleEmp,
        priority: 'عادية',
        caseStatus: 'نشطة بالسكن',
        roomNumber: params.assignedRoom,
        bedNumber: params.assignedBed,
        createdAt: new Date().toISOString(),
      };
      this.accommodationCases.unshift(accCase);
      const worker = this.getWorkerById(params.workerId);
      if (worker) {
        worker.operationalStatus = params.workWillingness === 'لا ترغب بالعمل' ? 'مرحلة الترحيل' : 'متاحة لنقل الخدمات';
        worker.updatedAt = new Date().toISOString();
      }
      this.addTimelineEvent({
        workerId: params.workerId,
        accommodationCaseId: accCase.id,
        movementType: 'دخول سكن',
        fromStatus: 'خارج المنظومة',
        toStatus: worker?.operationalStatus || 'داخل السكن',
        actorEmployee: receivingEmp,
        officeId: params.originalOfficeId,
        description: `تسكين في ${params.shelterBranch} - غرفة: ${params.assignedRoom || '-'}، سبب الدخول: ${params.intakeReason}`,
      });
      this.saveAll();
      return { success: true, accommodationCase: accCase };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public recordFirstSponsor(params: {
    workerId: string;
    sponsorName: string;
    sponsorNationalId?: string;
    sponsorPhone?: string;
    originalContractRef?: string;
    reasonForReturn?: string;
    warrantyStatus?: string;
    financialClaimAmount?: number;
    settlementStatus?: string;
  }): { success: boolean; firstSponsor?: WorkerFirstSponsor; error?: string } {
    try {
      const fs: WorkerFirstSponsor = {
        id: `fs-${Date.now()}`,
        workerId: params.workerId,
        sponsorName: params.sponsorName,
        nationalIdOrIqama: params.sponsorNationalId || '',
        phoneNumber: params.sponsorPhone || '',
        city: 'الرياض',
        recruitmentOffice: 'مكتب المجموعة',
        contractRefNo: params.originalContractRef,
        returnDate: new Date().toISOString().split('T')[0],
        returnReason: params.reasonForReturn || 'تنازل كفيل أول',
        warrantyStatus: (params.warrantyStatus as any) || 'داخل الضمان (90 يوم)',
        hasClaim: (params.financialClaimAmount || 0) > 0,
        financialClaimAmount: params.financialClaimAmount || 0,
        settlementStatus: (params.settlementStatus as any) || 'معلق',
        previousRelationshipStatus: 'منتهية ودية',
      };
      this.firstSponsors.unshift(fs);
      this.saveAll();
      return { success: true, firstSponsor: fs };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }


  // ============================================================================
  // EWAA ENGINE STORE METHODS (عمليات محرك الإيواء المبني على الوقائع والأدلة)
  // ============================================================================

  private resolveWorkerCanonicalStateKey(worker: WorkerProfile): EwaaWorkflowStateKey {
    const activeTransfer = this.transferCases.find(
      (t) =>
        t.workerId === worker.id &&
        ['خرجت للعميل', 'محجوزة', 'بانتظار الاتفاقية', 'جاهزة للتسليم', 'بانتظار نقل الخدمات'].includes(t.transferStatus)
    );
    if (worker.ewaaJourneyStage && EWAA_WORKFLOW_STATES.some((s) => s.state_key === worker.ewaaJourneyStage)) {
      return worker.ewaaJourneyStage as EwaaWorkflowStateKey;
    }
    return determineWorkerJourneyState(
      {
        worker_declared_intent:
          worker.workerDeclaredIntent ||
          (worker.requiredAction === 'سفر / خروج نهائي' ? 'final_exit' : 'transfer'),
        employer_intent: worker.employerIntent,
        decision_route: worker.decisionRoute,
        absconding_status: worker.abscondingStatus || 'none',
        safety_concern: worker.hasOpenProtectionCase ? 'yes' : 'no',
        salary_due: (worker.wageClaimTotal || 0) > 0 ? 'yes' : 'no',
        prior_official_case: worker.requiredAction === 'تسوية ونزاع' ? 'yes' : 'no',
        final_exit_status: worker.finalExitVisaIssuedAt ? 'issued' : 'not_issued',
        final_exit_visa_issued_at: worker.finalExitVisaIssuedAt,
        flight_at: worker.flightAt,
        ticket_responsible: worker.ticketResponsibility || 'office',
        physical_presence: worker.physicalPresence,
        departure_confirmed: worker.departureEvidenceRef ? 'true' : 'false',
        intent_confirmed_after_return: worker.intentConfirmedAfterReturn,
      },
      {
        hasActiveTransfer: Boolean(activeTransfer),
        activeTransferStatus: activeTransfer?.transferStatus || worker.operationalStatus,
        returnedFromTrialWithoutIntentConfirmation:
          worker.clientTrialsCount > 0 && worker.intentConfirmedAfterReturn === false,
        isAirportArrivalHandoverOnly: worker.receivingSource === 'airport' && worker.workerDeclaredIntent === 'return_employer',
      }
    );
  }

  public getWorkerEwaaDiagnostic(workerId: string) {
    const worker = this.getWorkerById(workerId);
    if (!worker) return null;

    const activeTransfer = this.transferCases.find(
      (t) => t.workerId === worker.id && t.transferStatus === 'خرجت للعميل'
    );
    const inHousing =
      worker.physicalPresence === 'inside_housing' ||
      worker.operationalStatus === 'داخل السكن' ||
      worker.operationalStatus === 'تحت التقييم' ||
      worker.operationalStatus === 'متاحة لنقل الخدمات' ||
      worker.operationalStatus === 'عادت من العميل' ||
      worker.operationalStatus === 'مرحلة الترحيل';

    const canonicalStateKey = this.resolveWorkerCanonicalStateKey(worker);
    const canonicalStateDef = getEwaaWorkflowStateDef(canonicalStateKey);
    const canonicalRouteDef =
      EWAA_WORKFLOW_ROUTES.find((r) => r.key === canonicalStateDef.route_key) || EWAA_WORKFLOW_ROUTES[0];
    const canonicalRequirements = getEwaaWorkflowStateRequirements(canonicalStateKey);

    const wageReconciliation = reconcileWageClaimPayments(
      worker.wageClaimTotal || 0,
      worker.wageClaimPayments || []
    );

    const summary = workerOperationSummary({
      fullNameAr: worker.fullNameAr,
      inHousing,
      physicalPresence: worker.physicalPresence || (inHousing ? 'inside_housing' : 'outside'),
      journeyStage: canonicalStateKey,
      canonicalStateKey,
      workerDeclaredIntent: worker.workerDeclaredIntent || (worker.requiredAction === 'سفر / خروج نهائي' ? 'final_exit' : 'transfer'),
      employerIntent: worker.employerIntent,
      decisionRoute: worker.decisionRoute,
      intakeFacts: worker.intakeFactsJson,
      finalExitVisaIssuedAt: worker.finalExitVisaIssuedAt,
      flightAt: worker.flightAt,
      ticketResponsibility: worker.ticketResponsibility,
      transferDeliveredAt: activeTransfer?.deliveryDateTime,
      trialEndsAt: activeTransfer?.followupEndDate,
      claimRemainingAmount: wageReconciliation.remainingVerifiedBalance,
      missingVerificationsCount: (worker.missingVerifications || []).length,
      responsibleEmployee: worker.responsibleEmployee,
    });

    const outlook = getHousingOutlook({
      journey_stage: canonicalStateKey,
      intake_facts: worker.intakeFactsJson,
      worker_declared_intent: worker.workerDeclaredIntent,
      employer_intent: worker.employerIntent,
      decision_route: worker.decisionRoute,
      receiving_source: worker.receivingSource,
      physical_presence: worker.physicalPresence,
      missing_verifications_count: (worker.missingVerifications || []).length,
      claim_remaining_amount: wageReconciliation.remainingVerifiedBalance,
      final_exit_visa_issued_at: worker.finalExitVisaIssuedAt,
      flight_at: worker.flightAt,
    });

    const eligibility = validateTransferEligibilityAndReplacement({
      workerId: worker.id,
      nationality: worker.nationality,
      workerDeclaredIntent: worker.workerDeclaredIntent,
      abscondingStatus: worker.abscondingStatus,
      hasOpenProtectionCase: worker.hasOpenProtectionCase,
      completedTrialsCount: worker.clientTrialsCount || 0,
      returnedFromPreviousTrialWithoutIntentConfirmation:
        worker.clientTrialsCount > 0 && worker.intentConfirmedAfterReturn === false,
    });

    const showInHousingWorkQueue = shouldShowHousingWork({
      inHousing,
      routeKey: canonicalStateDef.route_key,
      stateKey: canonicalStateKey,
      journeyStage: canonicalStateKey,
      transferDeliveredAt: activeTransfer?.deliveryDateTime,
      trialEndsAt: activeTransfer?.followupEndDate,
      transferCompletedAt: null,
    });

    const awaitingExitTicket = isIssuedVisaAwaitingTicket({
      inHousing,
      journeyStage: canonicalStateKey,
      finalExitVisaIssuedAt: worker.finalExitVisaIssuedAt,
      flightAt: worker.flightAt,
    });

    const remStageKeys = remainingJourneyStages(
      {
        worker_declared_intent:
          worker.workerDeclaredIntent ||
          (worker.requiredAction === 'سفر / خروج نهائي' ? 'final_exit' : 'transfer'),
        decision_route: worker.decisionRoute,
        journey_stage: canonicalStateKey,
        final_exit_visa_issued_at: worker.finalExitVisaIssuedAt,
        flight_at: worker.flightAt,
        ticket_responsible: worker.ticketResponsibility || 'office',
      },
      [canonicalStateKey]
    );
    const remainingStages = remStageKeys.map((key) => getEwaaWorkflowStateDef(key));

    return {
      summary,
      outlook,
      wageReconciliation,
      eligibility,
      showInHousingWorkQueue,
      awaitingExitTicket,
      maxTrialsLimit: EWAA_MAX_CLIENT_TRIALS,
      defaultTrialDays: EWAA_TRIAL_DAYS_DEFAULT,
      canonicalStateKey,
      canonicalStateDef,
      canonicalRouteDef,
      canonicalRequirements,
      remainingStages,
      allWorkflowStates: EWAA_WORKFLOW_STATES,
    };
  }

  public getHousingOperationalBoard() {
    const rows = this.workers.map((w) => {
      const diag = this.getWorkerEwaaDiagnostic(w.id)!;
      const sponsor = this.getFirstSponsor(w.id);
      const activeTransfer = this.transferCases.find(
        (t) => t.workerId === w.id && t.transferStatus === 'خرجت للعميل'
      );
      const entryMs = new Date(w.initialShelterEntryDate || w.createdAt).getTime();
      const daysInHousing = Math.max(1, Math.ceil((Date.now() - entryMs) / 86400000));
      const slaHours = diag.canonicalStateDef.sla_hours;
      const slaDueMs = slaHours ? new Date(w.updatedAt || w.createdAt).getTime() + slaHours * 3600000 : null;
      const slaOverdue =
        Boolean(slaDueMs && slaDueMs < Date.now()) ||
        (activeTransfer ? this.calculateFollowupStatus(activeTransfer).isOverdue : false);
      const residenceOverLimit = daysInHousing > 14;
      const missingCount =
        (w.missingVerifications?.length || 0) +
        (diag.wageReconciliation.remainingVerifiedBalance > 0 ? 1 : 0) +
        (diag.awaitingExitTicket ? 1 : 0) +
        (w.clientTrialsCount > 0 && w.intentConfirmedAfterReturn === false ? 1 : 0);

      const inHousing =
        w.physicalPresence === 'inside_housing' ||
        ['داخل السكن', 'تحت التقييم', 'متاحة لنقل الخدمات', 'عادت من العميل', 'مرحلة الترحيل'].includes(w.operationalStatus);

      return {
        worker: w,
        workerId: w.id,
        workerCode: w.workerCode,
        fullNameAr: w.fullNameAr,
        nationality: w.nationality,
        passportNumber: w.passportNumber,
        iqamaNumber: w.iqamaNumber || '—',
        employerName: activeTransfer?.newClientName || sponsor?.sponsorName || 'صاحب العمل الأول',
        employerId: activeTransfer?.newClientNationalId || sponsor?.nationalIdOrIqama || '—',
        inHousing,
        workerStatusAr:
          w.operationalStatus === 'خرجت للعميل'
            ? 'عند العميل - فترة تجربة'
            : w.physicalPresence === 'at_airport'
            ? 'غادرت السكن - بانتظار السفر'
            : w.operationalStatus === 'مغلق'
            ? 'خارج السكن'
            : 'في السكن',
        routeKey: diag.canonicalStateDef.route_key as EwaaWorkflowRouteKey,
        routeLabelAr: diag.canonicalRouteDef.label_ar,
        stateKey: diag.canonicalStateKey,
        stateLabelAr: diag.canonicalStateDef.label_ar,
        requiredNowAr: diag.summary.nextBestActionAr,
        daysInHousing,
        responsibleEmployee: w.responsibleEmployee || 'مشرف السكن',
        waitingOnAr: diag.canonicalStateDef.waiting_on_default || 'المكتب',
        slaDisplayAr: slaHours ? `${slaHours} ساعة (${slaOverdue ? 'متأخرة' : 'ضمن المهلة'})` : 'مفتوحة حسب الجهة',
        caseTypeAr: diag.canonicalRouteDef.card_label_ar,
        escalationAr:
          diag.canonicalStateDef.priority === 'urgent' || slaOverdue
            ? 'تصعيد عاجل للمشرف'
            : diag.canonicalStateDef.priority === 'high' || residenceOverLimit
            ? 'متابعة عالية الأولوية'
            : 'اعتيادي',
        issuedAwaitingTicket: diag.awaitingExitTicket,
        missingCount,
        slaOverdue,
        residenceOverLimit,
      };
    });

    const distribution = computeHousingOperationalDistribution(rows);
    return {
      rows,
      operationalCards: distribution.operationalCards,
      attentionCards: distribution.attentionCards,
    };
  }

  public updateWorkerJourneyState(params: {
    workerId: string;
    nextStateKey: EwaaWorkflowStateKey;
    actorEmployee: string;
    notes?: string;
  }) {
    const worker = this.getWorkerById(params.workerId);
    if (!worker) throw new Error('العاملة غير موجودة');

    const prevDef = getEwaaWorkflowStateDef(this.resolveWorkerCanonicalStateKey(worker));
    const nextDef = getEwaaWorkflowStateDef(params.nextStateKey);

    worker.ewaaJourneyStage = nextDef.state_key;
    if (nextDef.route_key === 'transfer') {
      worker.decisionRoute = 'transfer';
      worker.operationalStatus =
        nextDef.state_key === 'transfer_trial'
          ? 'خرجت للعميل'
          : nextDef.state_key === 'transfer_completed'
          ? 'تم نقل الخدمات'
          : nextDef.state_key === 'transfer_returned'
          ? 'عادت من العميل'
          : 'متاحة لنقل الخدمات';
    } else if (nextDef.route_key === 'final_exit') {
      worker.decisionRoute = 'final_exit';
      worker.operationalStatus = nextDef.state_key === 'departed' ? 'مغلق' : 'مرحلة الترحيل';
      if (['ticket_office', 'ticket_worker', 'ticket_booked', 'airport_transit', 'at_airport'].includes(nextDef.state_key) && !worker.finalExitVisaIssuedAt) {
        worker.finalExitVisaIssuedAt = new Date().toISOString();
      }
      if (nextDef.state_key === 'at_airport') {
        worker.physicalPresence = 'at_airport';
      }
    } else if (nextDef.route_key === 'return' || nextDef.route_key === 'arrival_delivery') {
      worker.decisionRoute = 'return_employer';
      worker.operationalStatus = nextDef.is_terminal ? 'مغلق' : 'داخل السكن';
    } else {
      worker.operationalStatus = 'تحت التقييم';
    }
    worker.updatedAt = new Date().toISOString();

    this.addTimelineEvent({
      workerId: worker.id,
      movementType: 'تقييم أهلية',
      fromStatus: prevDef.label_ar,
      toStatus: nextDef.label_ar,
      actorEmployee: params.actorEmployee,
      officeId: worker.originalOfficeId,
      description: `تحديث مرحلة الإيواء والسكن من (${prevDef.label_ar}) إلى (${nextDef.label_ar}) — المسار: ${nextDef.route_key}${params.notes ? ` — ${params.notes}` : ''}`,
    });

    this.saveAll();
    return nextDef;
  }

  public intakeWorkerWithEwaaFacts(params: {
    workerId?: string;
    fullNameAr: string;
    nationality: string;
    passportNumber: string;
    originalOfficeId: GroupOfficeId;
    shelterBranch: string;
    assignedRoom?: string;
    assignedBed?: string;
    sponsorName?: string;
    sponsorPhone?: string;
    receivingEmployee: string;
    observationInput: IntakeObservationInput;
  }): {
    success: boolean;
    worker?: WorkerProfile;
    accommodationCase?: AccommodationCase | null;
    observationResult?: ReturnType<typeof intakeObservation>;
    error?: string;
  } {
    try {
      const obs = intakeObservation(params.observationInput);

      let worker = params.workerId ? this.getWorkerById(params.workerId) : undefined;
      if (!worker) {
        const added = this.addWorker({
          fullNameAr: params.fullNameAr,
          fullNameEn: params.fullNameAr,
          nationality: params.nationality,
          passportNumber: params.passportNumber,
          originalOfficeId: params.originalOfficeId,
          initialEntryReason: `استلام عبر (${params.observationInput.source || 'أخرى'}) - ${obs.next_action.slice(0, 80)}`,
          operationalStatus:
            obs.journey_stage === 'employer_delivered'
              ? 'مغلق'
              : obs.journey_stage === 'protection'
              ? 'تحت التقييم'
              : params.observationInput.worker_intent === 'final_exit'
              ? 'مرحلة الترحيل'
              : 'متاحة لنقل الخدمات',
          responsibleEmployee: params.receivingEmployee,
        });
        if (!added.worker) throw new Error(added.error || 'تعذر إنشاء ملف العاملة');
        worker = added.worker;
      }

      worker.ewaaJourneyStage = obs.canonical_state_key || obs.journey_stage;
      worker.physicalPresence = obs.physical_presence;
      worker.workerDeclaredIntent = (params.observationInput.worker_intent as any) || 'undecided';
      worker.employerIntent = (params.observationInput.employer_intent as any) || 'undecided';
      worker.receivingSource = (params.observationInput.source as any) || 'other';
      worker.intakeFactsJson = obs.intake_facts;
      worker.belongings = params.observationInput.belongings || [];
      worker.missingVerifications = obs.missing_verifications;
      worker.parallelActions = obs.parallel_actions;
      worker.abscondingStatus = (params.observationInput.absconding_status as any) || 'unknown';
      worker.hasOpenProtectionCase = params.observationInput.safety_concern === 'yes';
      if (params.observationInput.unpaid_wages === 'yes' && Number(params.observationInput.salary_amount || 0) > 0) {
        worker.wageClaimTotal = Number(params.observationInput.salary_amount);
      }
      worker.intentConfirmedAfterReturn = worker.workerDeclaredIntent !== 'undecided';
      worker.updatedAt = new Date().toISOString();

      let accCase: AccommodationCase | null = null;
      // Ewaa Rule: Direct airport handover or unknown whereabouts NEVER creates a fake housing stay!
      if (obs.creates_housing_stay) {
        const accRes = this.createAccommodationCase({
          workerId: worker.id,
          originalOfficeId: params.originalOfficeId,
          shelterBranch: params.shelterBranch,
          intakeDateTime: new Date().toISOString(),
          intakeReason: obs.next_action,
          assignedRoom: params.assignedRoom,
          assignedBed: params.assignedBed,
          workWillingness:
            worker.workerDeclaredIntent === 'final_exit'
              ? 'لا ترغب بالعمل'
              : worker.workerDeclaredIntent === 'transfer'
              ? 'ترغب بالعمل'
              : 'مشروطة',
          notes: obs.missing_verifications.length > 0 ? `بنود قيد التحقق: ${obs.missing_verifications.join('، ')}` : undefined,
        });
        accCase = accRes.accommodationCase || null;
      } else if (params.observationInput.direct_airport_handover) {
        this.addTimelineEvent({
          workerId: worker.id,
          movementType: 'تسليم مباشر من المطار',
          fromStatus: 'المطار',
          toStatus: 'تسلّمها الكفيل مباشرة (بدون دخول السكن)',
          actorEmployee: params.receivingEmployee,
          officeId: params.originalOfficeId,
          description: `تسليم مباشر من المطار إلى المستلم: ${params.observationInput.handover_recipient_name} (هوية: ${params.observationInput.handover_recipient_id}) - مرجع المحضر: ${params.observationInput.handover_receipt_ref || 'موثق'}`,
        });
      }

      if (params.sponsorName) {
        this.recordFirstSponsor({
          workerId: worker.id,
          sponsorName: params.sponsorName,
          sponsorPhone: params.sponsorPhone,
          reasonForReturn: obs.next_action.slice(0, 120),
          financialClaimAmount: worker.wageClaimTotal || 0,
        });
      }

      this.saveAll();
      return { success: true, worker, accommodationCase: accCase, observationResult: obs };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public recordWageClaimPayment(params: {
    workerId: string;
    amount: number;
    status: 'reported_unverified' | 'verified_with_evidence';
    evidenceRef?: string;
    recordedBy: string;
    notes?: string;
  }) {
    const worker = this.getWorkerById(params.workerId);
    if (!worker) throw new Error('العاملة غير موجودة');

    if (params.status === 'verified_with_evidence' && (!params.evidenceRef || params.evidenceRef.trim().length < 3)) {
      throw new Error('لا يمكن اعتماد دفعة أجور كموثقة بدون إدخال رقم مرجع الحوالة أو الإيصال الرسمي.');
    }

    if (!worker.wageClaimPayments) worker.wageClaimPayments = [];
    worker.wageClaimPayments.unshift({
      id: `wcp-${Date.now()}`,
      amount: Number(params.amount),
      status: params.status,
      evidenceRef: params.evidenceRef,
      paidAt: new Date().toISOString().split('T')[0],
      recordedBy: params.recordedBy,
      notes: params.notes,
    });

    const rec = reconcileWageClaimPayments(worker.wageClaimTotal || 0, worker.wageClaimPayments);
    worker.updatedAt = new Date().toISOString();

    this.addTimelineEvent({
      workerId: worker.id,
      movementType: 'توثيق مطالبة أجور',
      actorEmployee: params.recordedBy,
      officeId: worker.originalOfficeId,
      description: `${
        params.status === 'verified_with_evidence' ? 'دفعة أجور موثقة بدليل' : 'دفعة أجور مسجلة حسب الإفادة فقط (غير موثقة)'
      } بمبلغ ⃁ ${Number(params.amount).toLocaleString()} — ${rec.statusSummaryAr}`,
      attachmentRef: params.evidenceRef,
    });

    this.saveAll();
    return rec;
  }

  public verifyFinalDeparture(params: {
    workerId: string;
    departureEvidenceRef: string;
    verifiedByEmployee: string;
  }) {
    const worker = this.getWorkerById(params.workerId);
    if (!worker) throw new Error('العاملة غير موجودة');

    const gate = verifyDepartureGate({
      physicalPresence: worker.physicalPresence || 'at_airport',
      flightAt: worker.flightAt,
      departureEvidenceRef: params.departureEvidenceRef,
      verifiedByEmployee: params.verifiedByEmployee,
    });

    if (!gate.isVerifiedDeparted) {
      throw new Error(gate.warningAr || 'لا يمكن إغلاق الملف كمغادرة نهائية بدون دليل مغادرة موثق.');
    }

    worker.ewaaJourneyStage = gate.resultingStage;
    worker.physicalPresence = gate.resultingPresence;
    worker.departureEvidenceRef = params.departureEvidenceRef;
    worker.operationalStatus = 'مغلق';
    worker.updatedAt = new Date().toISOString();

    const activeAcc = this.accommodationCases.find((a) => a.workerId === worker.id && a.caseStatus === 'نشطة بالسكن');
    if (activeAcc) {
      activeAcc.exitDateTime = new Date().toISOString();
      activeAcc.exitType = 'خروج نهائي وسفر';
      activeAcc.caseStatus = 'مكتملة - خرجت';
    }

    this.addTimelineEvent({
      workerId: worker.id,
      movementType: 'إثبات مغادرة نهائية',
      fromStatus: 'مرحلة الترحيل / المطار',
      toStatus: 'غادرت المملكة نهائياً (موثقة)',
      actorEmployee: params.verifiedByEmployee,
      officeId: worker.originalOfficeId,
      description: `تم التحقق من الإقلاع والمغادرة الفعلية من المملكة بموجب دليل المغادرة رقم: ${params.departureEvidenceRef}`,
      attachmentRef: params.departureEvidenceRef,
    });

    this.saveAll();
    return gate;
  }

  public reconfirmWorkerIntentAfterReturn(params: {
    workerId: string;
    confirmedIntent: 'transfer' | 'final_exit' | 'return_employer';
    actorEmployee: string;
  }) {
    const worker = this.getWorkerById(params.workerId);
    if (!worker) throw new Error('العاملة غير موجودة');

    worker.workerDeclaredIntent = params.confirmedIntent;
    worker.intentConfirmedAfterReturn = true;
    worker.operationalStatus =
      params.confirmedIntent === 'transfer' ? 'متاحة لنقل الخدمات' : 'مرحلة الترحيل';
    worker.updatedAt = new Date().toISOString();

    this.addTimelineEvent({
      workerId: worker.id,
      movementType: 'تقييم أهلية',
      actorEmployee: params.actorEmployee,
      officeId: worker.originalOfficeId,
      description: `تأكيد رغبة العاملة المستقلة بعد العودة من التجربة: (${
        params.confirmedIntent === 'transfer'
          ? 'ترغب بنقل خدمات جديد'
          : params.confirmedIntent === 'final_exit'
          ? 'ترغب بالخروج النهائي'
          : 'ترغب بالعودة للكفيل'
      })`,
    });

    this.saveAll();
    return worker;
  }

  private addTimelineEvent(event: Omit<WorkerMovementTimeline, 'id' | 'eventDateTime'>) {
    const newEv: WorkerMovementTimeline = {
      ...event,
      id: `tm-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      eventDateTime: new Date().toISOString(),
    };
    this.timeline.unshift(newEv);
  }
}

export const shelterTransferStore = new ShelterTransferStore();
export default shelterTransferStore;

/**
 * Musaned Inbound Pull & Auto-Sync Service
 * =========================================
 * Pulls contracts / visas / arrivals from the hardened `gov-gateway/musaned` endpoint
 * (Bearer JWT + Idempotency-Key + Company scope) and synchronizes them automatically
 * into:
 *   1. Recruitment Contracts (`recruitment_contracts`)
 *   2. External Follow-up Pipeline (`musaned_followup_transactions` via Mahmoud Fouda / Islam Arafa)
 */

import { realErpDataStore } from './realErpDataStore';
import {
  syncContractToMusanedFollowup,
  type RecruitmentSubsidiaryCode,
} from './externalAgencyMasterService';

export interface MusanedPulledContractRaw {
  musanedContractNo?: string;
  contract_number?: string;
  internalContractNo?: string;
  clientName?: string;
  client_name?: string;
  clientPhone?: string;
  client_phone?: string;
  visaNumber?: string;
  visa_number?: string;
  maidName?: string;
  worker_name?: string;
  passportNumber?: string;
  passport_number?: string;
  nationality?: string;
  externalOfficeName?: string;
  foreign_agency_name?: string;
  paidAmountSar?: number;
  amount_sar?: number;
}

export interface MusanedPullSyncResult {
  ok: boolean;
  upstreamMode: 'LIVE_M2M' | 'EDGE_CERTIFIED_SANDBOX';
  pulledCount: number;
  syncedContractsCount: number;
  syncedFollowupCount: number;
  skippedInvalidCount: number;
  noteAr?: string;
  syncedAt: string;
}

export function normalizeMusanedPulledRecord(
  raw: MusanedPulledContractRaw,
  companyId: RecruitmentSubsidiaryCode
) {
  const musanedContractNo = String(raw.musanedContractNo || raw.contract_number || '').trim();
  const clientName = String(raw.clientName || raw.client_name || '').trim();
  if (!musanedContractNo || !clientName) return null;

  return {
    musanedContractNo,
    internalContractNo: String(raw.internalContractNo || `${companyId}-MSN-${musanedContractNo.slice(-6)}`).trim(),
    companyId,
    clientName,
    clientPhone: String(raw.clientPhone || raw.client_phone || '').trim(),
    visaNumber: String(raw.visaNumber || raw.visa_number || '').trim(),
    maidName: String(raw.maidName || raw.worker_name || '').trim(),
    passportNumber: String(raw.passportNumber || raw.passport_number || '').trim(),
    nationality: String(raw.nationality || 'أثيوبيا').trim(),
    externalOfficeName: String(raw.externalOfficeName || raw.foreign_agency_name || '').trim(),
    paidAmountSar: Math.max(0, Number(raw.paidAmountSar ?? raw.amount_sar ?? 0) || 0),
  };
}

export interface MusanedPullOptions {
  companyId: RecruitmentSubsidiaryCode;
  environment?: 'SANDBOX' | 'PRODUCTION';
  sinceIso?: string;
  gatewayUrl?: string;
  authToken?: string;
  fetcher?: typeof fetch;
}

export interface MusanedResourcePullResponse<T> {
  ok?: boolean;
  upstreamMode?: 'LIVE_M2M' | 'EDGE_CERTIFIED_SANDBOX';
  records?: T[];
  noteAr?: string;
}

async function fetchMusanedResource<T>(
  resource: 'contracts' | 'followup' | 'complaints' | 'refunds' | 'transfers',
  options: MusanedPullOptions
): Promise<MusanedResourcePullResponse<T>> {
  const {
    companyId,
    environment = 'PRODUCTION',
    sinceIso,
    gatewayUrl = '/functions/v1/gov-gateway/musaned',
    authToken,
    fetcher = fetch,
  } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Company-Id': companyId,
    'X-Gov-Environment': environment,
    'Idempotency-Key': `MSN-PULL-${resource.toUpperCase()}-${companyId}-${new Date().toISOString().slice(0, 13)}`,
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const resp = await fetcher(gatewayUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'pull', resource, sinceIso }),
  });

  if (!resp.ok) {
    throw new Error(`Musaned pull gateway (${resource}) failed with HTTP ${resp.status}`);
  }

  return (await resp.json()) as MusanedResourcePullResponse<T>;
}

export async function pullAndSyncFromMusaned(options: MusanedPullOptions): Promise<MusanedPullSyncResult> {
  const { companyId } = options;
  const payload = await fetchMusanedResource<MusanedPulledContractRaw>('contracts', options);

  const rawRecords = Array.isArray(payload?.records) ? payload.records : [];
  let syncedContractsCount = 0;
  let syncedFollowupCount = 0;
  let skippedInvalidCount = 0;

  for (const raw of rawRecords) {
    const normalized = normalizeMusanedPulledRecord(raw, companyId);
    if (!normalized) {
      skippedInvalidCount += 1;
      continue;
    }

    await realErpDataStore.addRecord('recruitment_contracts', {
      id: `MSN-${companyId}-${normalized.musanedContractNo}`,
      company_id: companyId,
      musaned_contract_no: normalized.musanedContractNo,
      contract_number: normalized.internalContractNo,
      client_name: normalized.clientName,
      client_phone: normalized.clientPhone,
      visa_number: normalized.visaNumber,
      worker_name: normalized.maidName,
      passport_number: normalized.passportNumber,
      nationality: normalized.nationality,
      external_office: normalized.externalOfficeName,
      total_amount: normalized.paidAmountSar,
      status: 'مسحوب من مساند',
      source: 'MUSANED_LIVE_PULL',
      created_at: new Date().toISOString(),
    });
    syncedContractsCount += 1;

    await syncContractToMusanedFollowup(normalized);
    syncedFollowupCount += 1;
  }

  return {
    ok: true,
    upstreamMode: payload?.upstreamMode || 'EDGE_CERTIFIED_SANDBOX',
    pulledCount: rawRecords.length,
    syncedContractsCount,
    syncedFollowupCount,
    skippedInvalidCount,
    noteAr: payload?.noteAr,
    syncedAt: new Date().toISOString(),
  };
}

// ─── Package 2: Country Follow-up, Medical, Visa Stamp, Flight & Arrival ───────

export interface MusanedPulledFollowupRaw {
  musanedContractNo?: string;
  musaned_contract_no?: string;
  contract_number?: string;
  stage?: string;
  status?: string;
  medicalStatus?: string;
  medical_status?: string;
  visaStampStatus?: string;
  visa_stamp_status?: string;
  flightDate?: string;
  flight_date?: string;
  arrivalDate?: string;
  arrival_date?: string;
  externalOfficeName?: string;
  foreign_agency_name?: string;
  notes?: string;
}

export function normalizeMusanedFollowupRecord(
  raw: MusanedPulledFollowupRaw,
  companyId: RecruitmentSubsidiaryCode
) {
  const musanedContractNo = String(
    raw.musanedContractNo || raw.musaned_contract_no || raw.contract_number || ''
  ).trim();
  if (!musanedContractNo) return null;

  return {
    musanedContractNo,
    companyId,
    stage: String(raw.stage || raw.status || 'قيد المتابعة').trim(),
    medicalStatus: String(raw.medicalStatus || raw.medical_status || '').trim(),
    visaStampStatus: String(raw.visaStampStatus || raw.visa_stamp_status || '').trim(),
    flightDate: String(raw.flightDate || raw.flight_date || '').trim(),
    arrivalDate: String(raw.arrivalDate || raw.arrival_date || '').trim(),
    externalOfficeName: String(raw.externalOfficeName || raw.foreign_agency_name || '').trim(),
    notes: String(raw.notes || '').trim(),
  };
}

export interface MusanedResourceSyncResult {
  ok: boolean;
  resource: string;
  upstreamMode: 'LIVE_M2M' | 'EDGE_CERTIFIED_SANDBOX';
  pulledCount: number;
  syncedCount: number;
  skippedInvalidCount: number;
  noteAr?: string;
  syncedAt: string;
}

export async function pullAndSyncFollowupFromMusaned(
  options: MusanedPullOptions
): Promise<MusanedResourceSyncResult> {
  const { companyId } = options;
  const payload = await fetchMusanedResource<MusanedPulledFollowupRaw>('followup', options);
  const rawRecords = Array.isArray(payload?.records) ? payload.records : [];

  let syncedCount = 0;
  let skippedInvalidCount = 0;

  for (const raw of rawRecords) {
    const norm = normalizeMusanedFollowupRecord(raw, companyId);
    if (!norm) {
      skippedInvalidCount += 1;
      continue;
    }

    await realErpDataStore.addRecord('musaned_followup_transactions', {
      id: `MSN-FLW-${companyId}-${norm.musanedContractNo}`,
      company_id: companyId,
      musaned_contract_no: norm.musanedContractNo,
      status: norm.stage,
      medical_status: norm.medicalStatus,
      visa_stamp_status: norm.visaStampStatus,
      flight_date: norm.flightDate,
      arrival_date: norm.arrivalDate,
      agency_raw_name: norm.externalOfficeName,
      notes: norm.notes,
      source: 'MUSANED_LIVE_PULL',
      updated_at: new Date().toISOString(),
    });
    syncedCount += 1;
  }

  return {
    ok: true,
    resource: 'followup',
    upstreamMode: payload?.upstreamMode || 'EDGE_CERTIFIED_SANDBOX',
    pulledCount: rawRecords.length,
    syncedCount,
    skippedInvalidCount,
    noteAr: payload?.noteAr,
    syncedAt: new Date().toISOString(),
  };
}

// ─── Package 3: Complaints, Refunds & Sponsorship Transfers ───────────────────

export interface MusanedPulledComplaintRaw {
  ticketNo?: string;
  ticket_no?: string;
  complaintId?: string;
  complaint_id?: string;
  musanedContractNo?: string;
  contract_number?: string;
  clientName?: string;
  client_name?: string;
  clientPhone?: string;
  client_phone?: string;
  subject?: string;
  description?: string;
  priority?: string;
  status?: string;
  createdDate?: string;
  created_date?: string;
}

export function normalizeMusanedComplaintRecord(
  raw: MusanedPulledComplaintRaw,
  companyId: RecruitmentSubsidiaryCode
) {
  const ticketNo = String(raw.ticketNo || raw.ticket_no || raw.complaintId || raw.complaint_id || '').trim();
  const clientName = String(raw.clientName || raw.client_name || '').trim();
  const subject = String(raw.subject || raw.description || '').trim();
  if (!ticketNo || (!clientName && !subject)) return null;

  return {
    ticketNo,
    companyId,
    musanedContractNo: String(raw.musanedContractNo || raw.contract_number || '').trim(),
    clientName: clientName || 'عميل مساند',
    clientPhone: String(raw.clientPhone || raw.client_phone || '').trim(),
    subject: subject || `شكوى مساند #${ticketNo}`,
    priority: String(raw.priority || 'عالية').trim(),
    status: String(raw.status || 'مفتوحة').trim(),
    createdDate: String(raw.createdDate || raw.created_date || new Date().toISOString().slice(0, 10)).trim(),
  };
}

export async function pullAndSyncComplaintsFromMusaned(
  options: MusanedPullOptions
): Promise<MusanedResourceSyncResult> {
  const { companyId } = options;
  const payload = await fetchMusanedResource<MusanedPulledComplaintRaw>('complaints', options);
  const rawRecords = Array.isArray(payload?.records) ? payload.records : [];

  let syncedCount = 0;
  let skippedInvalidCount = 0;

  for (const raw of rawRecords) {
    const norm = normalizeMusanedComplaintRecord(raw, companyId);
    if (!norm) {
      skippedInvalidCount += 1;
      continue;
    }

    await realErpDataStore.addRecord('complaints', {
      id: `MSN-CMP-${companyId}-${norm.ticketNo}`,
      company_id: companyId,
      ticket_no: norm.ticketNo,
      musaned_contract_no: norm.musanedContractNo,
      client_name: norm.clientName,
      client_phone: norm.clientPhone,
      subject: norm.subject,
      priority: norm.priority,
      status: norm.status,
      created_date: norm.createdDate,
      source: 'MUSANED_LIVE_PULL',
      created_at: new Date().toISOString(),
    });
    syncedCount += 1;
  }

  return {
    ok: true,
    resource: 'complaints',
    upstreamMode: payload?.upstreamMode || 'EDGE_CERTIFIED_SANDBOX',
    pulledCount: rawRecords.length,
    syncedCount,
    skippedInvalidCount,
    noteAr: payload?.noteAr,
    syncedAt: new Date().toISOString(),
  };
}

export interface MusanedPulledRefundRaw {
  claimId?: string;
  id?: string;
  musanedContractNo?: string;
  contract_number?: string;
  clientName?: string;
  client_name?: string;
  reason?: string;
  amount?: number;
  refund_amount?: number;
  iban?: string;
  status?: string;
}

export function normalizeMusanedRefundRecord(
  raw: MusanedPulledRefundRaw,
  companyId: RecruitmentSubsidiaryCode
) {
  const ref = String(raw.musanedContractNo || raw.contract_number || raw.claimId || raw.id || '').trim();
  const client = String(raw.clientName || raw.client_name || '').trim();
  if (!ref || !client) return null;

  return {
    id: String(raw.claimId || raw.id || `RFN-${companyId}-${ref}`).trim(),
    companyId,
    ref,
    client,
    reason: String(raw.reason || 'إلغاء / استرداد عبر مساند').trim(),
    amount: Math.max(0, Number(raw.amount ?? raw.refund_amount ?? 0) || 0),
    iban: String(raw.iban || '').trim(),
    status: String(raw.status || 'بانتظار التحويل').trim(),
  };
}

export async function pullAndSyncRefundsFromMusaned(
  options: MusanedPullOptions
): Promise<MusanedResourceSyncResult> {
  const { companyId } = options;
  const payload = await fetchMusanedResource<MusanedPulledRefundRaw>('refunds', options);
  const rawRecords = Array.isArray(payload?.records) ? payload.records : [];

  let syncedCount = 0;
  let skippedInvalidCount = 0;

  for (const raw of rawRecords) {
    const norm = normalizeMusanedRefundRecord(raw, companyId);
    if (!norm) {
      skippedInvalidCount += 1;
      continue;
    }

    await realErpDataStore.addRecord('crm_refund_claims', {
      id: norm.id,
      company_id: companyId,
      ref: norm.ref,
      client: norm.client,
      reason: norm.reason,
      amount: norm.amount,
      iban: norm.iban,
      status: norm.status,
      source: 'MUSANED_LIVE_PULL',
      created_at: new Date().toISOString(),
    });
    syncedCount += 1;
  }

  return {
    ok: true,
    resource: 'refunds',
    upstreamMode: payload?.upstreamMode || 'EDGE_CERTIFIED_SANDBOX',
    pulledCount: rawRecords.length,
    syncedCount,
    skippedInvalidCount,
    noteAr: payload?.noteAr,
    syncedAt: new Date().toISOString(),
  };
}

export interface MusanedPulledTransferRaw {
  transferId?: string;
  id?: string;
  workerName?: string;
  worker_name?: string;
  passportOrIqama?: string;
  iqama_number?: string;
  previousSponsor?: string;
  previous_sponsor?: string;
  newSponsor?: string;
  new_sponsor?: string;
  feeSar?: number;
  fee_sar?: number;
  status?: string;
}

export function normalizeMusanedTransferRecord(
  raw: MusanedPulledTransferRaw,
  companyId: RecruitmentSubsidiaryCode
) {
  const transferId = String(raw.transferId || raw.id || '').trim();
  const workerName = String(raw.workerName || raw.worker_name || '').trim();
  if (!transferId || !workerName) return null;

  return {
    transferId,
    companyId,
    workerName,
    passportOrIqama: String(raw.passportOrIqama || raw.iqama_number || '').trim(),
    previousSponsor: String(raw.previousSponsor || raw.previous_sponsor || '').trim(),
    newSponsor: String(raw.newSponsor || raw.new_sponsor || '').trim(),
    feeSar: Math.max(0, Number(raw.feeSar ?? raw.fee_sar ?? 0) || 0),
    status: String(raw.status || 'قيد الإجراء').trim(),
  };
}

export async function pullAndSyncTransfersFromMusaned(
  options: MusanedPullOptions
): Promise<MusanedResourceSyncResult> {
  const { companyId } = options;
  const payload = await fetchMusanedResource<MusanedPulledTransferRaw>('transfers', options);
  const rawRecords = Array.isArray(payload?.records) ? payload.records : [];

  let syncedCount = 0;
  let skippedInvalidCount = 0;

  for (const raw of rawRecords) {
    const norm = normalizeMusanedTransferRecord(raw, companyId);
    if (!norm) {
      skippedInvalidCount += 1;
      continue;
    }

    await realErpDataStore.addRecord('sponsorship_transfers', {
      id: `MSN-TRF-${companyId}-${norm.transferId}`,
      company_id: companyId,
      transfer_no: norm.transferId,
      worker_name: norm.workerName,
      iqama_number: norm.passportOrIqama,
      previous_sponsor: norm.previousSponsor,
      new_sponsor: norm.newSponsor,
      fee_amount: norm.feeSar,
      status: norm.status,
      source: 'MUSANED_LIVE_PULL',
      created_at: new Date().toISOString(),
    });
    syncedCount += 1;
  }

  return {
    ok: true,
    resource: 'transfers',
    upstreamMode: payload?.upstreamMode || 'EDGE_CERTIFIED_SANDBOX',
    pulledCount: rawRecords.length,
    syncedCount,
    skippedInvalidCount,
    noteAr: payload?.noteAr,
    syncedAt: new Date().toISOString(),
  };
}

// ─── Ordered Full-System Pull Orchestrator (Packages 1 -> 2 -> 3) ─────────────

export interface MusanedFullOrderSyncResult {
  ok: boolean;
  companyId: RecruitmentSubsidiaryCode;
  package1Contracts: MusanedPullSyncResult;
  package2Followup: MusanedResourceSyncResult;
  package3Complaints: MusanedResourceSyncResult;
  package3Refunds: MusanedResourceSyncResult;
  package3Transfers: MusanedResourceSyncResult;
  totalSyncedRecords: number;
  completedAt: string;
}

/**
 * Executes all 3 Musaned recruitment packages strictly in order:
 * 1. Package 1: Contracts, Visas, Clients & Payments
 * 2. Package 2: Country Follow-up, Medical, Visa Stamping & Arrivals
 * 3. Package 3: Complaints, Refunds & Sponsorship Transfers
 */
export async function pullAndSyncAllMusanedInOrder(
  options: MusanedPullOptions
): Promise<MusanedFullOrderSyncResult> {
  const package1Contracts = await pullAndSyncFromMusaned(options);
  const package2Followup = await pullAndSyncFollowupFromMusaned(options);
  const package3Complaints = await pullAndSyncComplaintsFromMusaned(options);
  const package3Refunds = await pullAndSyncRefundsFromMusaned(options);
  const package3Transfers = await pullAndSyncTransfersFromMusaned(options);

  const totalSyncedRecords =
    package1Contracts.syncedContractsCount +
    package2Followup.syncedCount +
    package3Complaints.syncedCount +
    package3Refunds.syncedCount +
    package3Transfers.syncedCount;

  return {
    ok: true,
    companyId: options.companyId,
    package1Contracts,
    package2Followup,
    package3Complaints,
    package3Refunds,
    package3Transfers,
    totalSyncedRecords,
    completedAt: new Date().toISOString(),
  };
}

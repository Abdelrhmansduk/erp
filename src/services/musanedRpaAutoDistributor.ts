/**
 * Musaned Tawtheeq RPA Auto-Distribution Service
 * ==============================================
 * Parses full snapshots produced by `scripts/rpa/musaned_rpa_collector.mjs`
 * (`api-tawtheeq.musaned.com.sa`: all list pages + per-record detail responses) and
 * distributes every record into the matching ERP tables and subsidiary (`company_id`):
 *   - `api/search/employment*`            -> `recruitment_contracts` + `musaned_followup_transactions`
 *   - `api/search/partnership/contracts*` -> `recruitment_contracts`
 *   - `api/search/employers*`             -> `clients`
 *   - `api/search/hrpool*`                -> `cvs`
 *   - `api/organizations/epro*`           -> `external_offices`
 *   - `complaints` bucket                 -> `complaints`
 *   - `refunds` bucket                    -> `crm_refund_claims`
 *   - `transfers` bucket / transfer lists -> `sponsorship_transfers`
 *
 * Detail responses (`packages.details`) are merged onto their list row by `id`, mapped to
 * known columns where possible, and the complete raw detail is preserved in `musaned_details`.
 * All writes use chunked bulk upserts so tens of thousands of rows import safely.
 */

import { realErpDataStore } from './realErpDataStore';
import { bulkSyncContractsToMusanedFollowup } from './externalAgencyMasterService';

export interface MusanedRpaCapturedItem {
  url: string;
  pageUrl?: string;
  status?: number;
  capturedAt?: string;
  body: unknown;
}

export interface MusanedRpaDetailItem {
  listPath: string;
  id: string;
  template?: string;
  url?: string;
  body: unknown;
}

export interface MusanedRpaSnapshot {
  companyId?: string;
  collectedAt?: string;
  packages?: Record<string, Array<MusanedRpaCapturedItem | MusanedRpaDetailItem>>;
}

export interface MusanedAutoDistributionResult {
  ok: boolean;
  defaultCompanyId: string;
  contractsSynced: number;
  followupSynced: number;
  clientsSynced: number;
  cvsSynced: number;
  externalOfficesSynced: number;
  complaintsSynced: number;
  refundsSynced: number;
  transfersSynced: number;
  detailsMerged: number;
  totalDistributed: number;
  branchesTouched: string[];
  distributedAt: string;
}

const BRANCH_KEYWORDS: Array<{ pattern: RegExp; code: string }> = [
  { pattern: /السفير|safir|diamond/i, code: 'SAF' },
  { pattern: /وساطة|wasata/i, code: 'WAS' },
  { pattern: /ماريا|maria/i, code: 'MAR' },
  { pattern: /ياقوت|yaqout/i, code: 'YAQ' },
  { pattern: /توباز|topaz/i, code: 'TOP' },
  { pattern: /دار الرواد|dar/i, code: 'DAR' },
];

export function resolveCompanyIdFromBranchName(
  branchName: unknown,
  fallbackCompanyId: string = 'SAF'
): string {
  const text = String(branchName || '').trim();
  if (text) {
    for (const rule of BRANCH_KEYWORDS) {
      if (rule.pattern.test(text)) return rule.code;
    }
  }
  return fallbackCompanyId || 'SAF';
}

function extractRows(body: unknown): Record<string, any>[] {
  if (Array.isArray(body)) return body.filter((r) => r && typeof r === 'object');
  if (!body || typeof body !== 'object') return [];
  const obj = body as Record<string, unknown>;
  for (const key of ['content', 'data', 'items', 'records', 'rows']) {
    if (Array.isArray(obj[key])) {
      return (obj[key] as unknown[]).filter((r): r is Record<string, any> => Boolean(r && typeof r === 'object'));
    }
  }
  return [];
}

/** Deep getter: returns the first non-empty value among dotted paths. */
export function pickDeep(obj: unknown, paths: string[]): any {
  for (const p of paths) {
    let cur: any = obj;
    for (const seg of p.split('.')) {
      if (cur === null || cur === undefined) break;
      cur = cur[seg];
    }
    if (cur !== undefined && cur !== null && cur !== '' && typeof cur !== 'object') return cur;
  }
  return undefined;
}

const str = (v: unknown, fallback = ''): string => {
  const s = v === undefined || v === null ? '' : String(v).trim();
  return s || fallback;
};
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

function fullName(firstAr?: unknown, lastAr?: unknown, firstEn?: unknown, lastEn?: unknown): string {
  const ar = [firstAr, lastAr].map((v) => str(v)).filter(Boolean).join(' ');
  if (ar) return ar;
  return [firstEn, lastEn].map((v) => str(v)).filter(Boolean).join(' ');
}

function listKind(url: string): string {
  const u = url.toLowerCase();
  if (u.includes('/api/search/employment')) return 'employment';
  if (u.includes('/api/search/partnership/contracts')) return 'partnership';
  if (u.includes('/api/search/employers')) return 'employers';
  if (u.includes('/api/search/hrpool')) return 'hrpool';
  if (u.includes('/api/organizations/epro')) return 'epro';
  if (u.includes('transfer')) return 'transfer';
  return 'other';
}

const PROS_STATUS_AR: Record<string, string> = {
  WAITING_FOR_PAYMENT: 'بانتظار السداد',
  PAID: 'مسدد',
  UNDER_PROCESS: 'قيد التنفيذ',
  IN_PROGRESS: 'قيد التنفيذ',
  VISA_ISSUED: 'تم التفييز',
  TRAVELED: 'تم السفر',
  ARRIVED: 'وصلت العاملة',
  DELIVERED: 'تم التسليم',
  COMPLETED: 'مكتمل',
  CANCELLED: 'ملغي',
  CANCELED: 'ملغي',
  REJECTED: 'مرفوض',
};

/** Returns the contract object from a Musaned pros (econtracting) row, financial row, or bill/detail body. */
export function normalizeProsContract(source: unknown): Record<string, any> | null {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const obj = source as Record<string, any>;
  if (obj.contract && typeof obj.contract === 'object') {
    // Merge outer bill/financial fields onto the contract if not already nested
    const inner = obj.contract as Record<string, any>;
    if (!inner.id) return null;
    const merged = { ...inner };
    if (!merged.bill && ('amount' in obj || 'payment_method' in obj || 'paid_date' in obj)) {
      merged.bill = obj;
    }
    return merged;
  }
  if (obj.contract_id && ('amount' in obj || 'payment_method' in obj || 'status' in obj)) {
    return { id: obj.contract_id, bill: obj, ...obj };
  }
  if (!obj.id) return null;
  if (!('offer_id' in obj) && !('pro_id' in obj) && !('new_status' in obj) && !('bill' in obj) && !('followup_number' in obj)) {
    return null;
  }
  return obj;
}

function isProsContractsUrl(url: string): boolean {
  const u = url.toLowerCase();
  return (
    u.includes('econtracting.musaned.com.sa') &&
    (u.includes('/api/office/contracts') || u.includes('/api/office/financials') || u.includes('/api/office/requests')) &&
    !u.includes('cancel')
  );
}

/** Merge detail responses onto list rows (detail fields win, nested objects kept). */
function buildDetailIndex(details: MusanedRpaDetailItem[]): Map<string, Map<string, Record<string, any>>> {
  const index = new Map<string, Map<string, Record<string, any>>>();
  for (const d of details) {
    if (!d || !d.id || !d.body || typeof d.body !== 'object' || Array.isArray(d.body)) continue;
    const kind = listKind(d.listPath || d.url || '');
    if (!index.has(kind)) index.set(kind, new Map());
    const byId = index.get(kind)!;
    const prev = byId.get(String(d.id)) || {};
    byId.set(String(d.id), { ...prev, ...(d.body as Record<string, any>) });
  }
  return index;
}

export async function distributeMusanedRpaSnapshot(
  snapshot: MusanedRpaSnapshot,
  overrideCompanyId?: string
): Promise<MusanedAutoDistributionResult> {
  const defaultCompanyId = (overrideCompanyId || snapshot.companyId || 'SAF').toUpperCase();
  const packages = snapshot.packages || {};
  const nowIso = new Date().toISOString();

  const detailItems = (Array.isArray(packages.details) ? packages.details : []) as MusanedRpaDetailItem[];
  const detailIndex = buildDetailIndex(detailItems);
  let detailsMerged = 0;
  const withDetail = (kind: string, row: Record<string, any>) => {
    const d = detailIndex.get(kind)?.get(String(row?.id ?? ''));
    if (!d) return { full: row, raw: undefined as Record<string, any> | undefined };
    detailsMerged += 1;
    return { full: { ...row, ...d }, raw: d };
  };

  const contracts = new Map<string, Record<string, any>>();
  const clients = new Map<string, Record<string, any>>();
  const cvs = new Map<string, Record<string, any>>();
  const offices = new Map<string, Record<string, any>>();
  const complaints = new Map<string, Record<string, any>>();
  const refunds = new Map<string, Record<string, any>>();
  const transfers = new Map<string, Record<string, any>>();
  const followupInputs = new Map<string, Parameters<typeof bulkSyncContractsToMusanedFollowup>[0][number]>();
  const branchesTouched = new Set<string>();
  const prosContracts = new Map<string, Record<string, any>>();

  // Pros contract details (per-record bill/detail responses) merge onto the same contract id
  for (const d of detailItems) {
    if (!d || !isProsContractsUrl(String(d.url || d.template || `https://econtracting.musaned.com.sa${d.listPath || ''}`))) continue;
    const c = normalizeProsContract(d.body);
    if (!c) continue;
    const key = String(c.id);
    prosContracts.set(key, { ...(prosContracts.get(key) || {}), ...c });
    detailsMerged += 1;
  }

  for (const [bucket, items] of Object.entries(packages)) {
    if (bucket === 'details' || !Array.isArray(items)) continue;
    for (const item of items as MusanedRpaCapturedItem[]) {
      if (!item || !item.url) continue;
      const url = item.url.toLowerCase();
      const kind = listKind(url);

      // 0. Musaned pros (econtracting) contracts: list rows and single bill/detail bodies
      if (isProsContractsUrl(url)) {
        const listRowsPros = extractRows(item.body);
        const sources = listRowsPros.length > 0 ? listRowsPros : [item.body];
        for (const src of sources) {
          const c = normalizeProsContract(src);
          if (!c) continue;
          const key = String(c.id);
          prosContracts.set(key, { ...(prosContracts.get(key) || {}), ...c });
        }
        continue;
      }

      const rows = extractRows(item.body);
      if (rows.length === 0) continue;

      // 1. Employment contracts
      if (kind === 'employment') {
        for (const row of rows) {
          const { full, raw } = withDetail('employment', row);
          const orderNo = str(full.orderNumber || full.id);
          if (!orderNo) continue;
          const companyId = resolveCompanyIdFromBranchName(
            pickDeep(full, ['proNameAr', 'proNameEn', 'pro.nameAr', 'pro.name', 'organization.name']),
            defaultCompanyId
          );
          branchesTouched.add(companyId);

          const clientName =
            fullName(
              pickDeep(full, ['employerFirstNameAr', 'employer.firstNameAr']),
              pickDeep(full, ['employerLastNameAr', 'employer.familyNameAr', 'employer.lastNameAr']),
              pickDeep(full, ['employerFirstNameEn', 'employer.firstNameEn']),
              pickDeep(full, ['employerLastNameEn', 'employer.familyNameEn', 'employer.lastNameEn'])
            ) || 'عميل مساند';
          const workerName = str(
            pickDeep(full, [
              'candidateName',
              'candidate.name',
              'candidate.fullName',
              'candidateOtherName',
              'candidate.otherName',
            ])
          );
          const externalOffice = str(pickDeep(full, ['eproNameAr', 'eproNameEn', 'epro.name', 'epro.nameAr']));
          const nationality = str(
            pickDeep(full, ['countryNameAr', 'countryNameEn', 'country.nameAr', 'candidate.country.nameAr']),
            'أثيوبيا'
          );
          const visaNumber = str(pickDeep(full, ['visaNumber', 'visa.visaNumber', 'visa.number']));
          const passportNumber = str(pickDeep(full, ['passportNumber', 'candidate.passportNumber']));
          const amount = num(
            pickDeep(full, [
              'amount',
              'totalAmount',
              'contractAmount',
              'recruitmentFee',
              'price',
              'payment.amount',
              'payment.totalAmount',
              'fees.total',
              'invoice.totalAmount',
            ])
          );
          const salary = num(pickDeep(full, ['salary', 'monthlySalary', 'candidate.salary', 'contract.salary']));
          const clientPhone = str(pickDeep(full, ['employerMobileNumber', 'employer.mobileNumber', 'employer.phone']));
          const clientNationalId = str(pickDeep(full, ['employerIdNumber', 'nationalId', 'employer.nationalId']));
          const job = str(pickDeep(full, ['careerNameAr', 'careerNameEn', 'career.nameAr', 'candidate.career.nameAr']), 'عاملة منزلية');
          const id = `MSN-EMP-${companyId}-${orderNo}`;

          contracts.set(id, {
            id,
            company_id: companyId,
            musaned_contract_no: orderNo,
            musaned_number: orderNo,
            contract_number: `${companyId}-MSN-${orderNo.slice(-6)}`,
            client_name: clientName,
            client_national_id: clientNationalId,
            client_phone: clientPhone,
            visa_number: visaNumber,
            maid_name: workerName,
            worker_name: workerName,
            passport_number: passportNumber,
            nationality,
            job,
            salary: salary || undefined,
            external_office: externalOffice,
            amount: amount || undefined,
            total_amount: amount || undefined,
            payment_status: str(pickDeep(full, ['paymentStatus', 'payment.status'])),
            sent_to_mofa: Boolean(full.sentToMofa),
            arrival_date: str(pickDeep(full, ['arrivalDate', 'expectedArrivalDate', 'flight.arrivalDate'])) || undefined,
            status: str(full.status, 'قيد المتابعة'),
            musaned_details: raw,
            source: 'MUSANED_RPA_AUTO',
            created_at: str(full.createdAt, nowIso),
          });

          followupInputs.set(`${companyId}:${orderNo}`, {
            musanedContractNo: orderNo,
            internalContractNo: `${companyId}-MSN-${orderNo.slice(-6)}`,
            companyId,
            clientName,
            clientNationalId,
            clientPhone,
            visaNumber,
            maidName: workerName,
            passportNumber,
            nationality,
            profession: job,
            monthlySalary: salary || undefined,
            externalOfficeName: externalOffice,
            paidAmountSar: amount,
          });
        }
        continue;
      }

      // 2. Partnership contracts
      if (kind === 'partnership') {
        for (const row of rows) {
          const { full, raw } = withDetail('partnership', row);
          const orderNo = str(full.orderNumber || full.id);
          if (!orderNo) continue;
          const companyId = resolveCompanyIdFromBranchName(
            pickDeep(full, ['organization.name', 'organization.nameAr']),
            defaultCompanyId
          );
          branchesTouched.add(companyId);
          const amount = num(pickDeep(full, ['amount', 'totalAmount', 'contractAmount', 'price', 'payment.amount']));
          const eproLabel = str(pickDeep(full, ['epro.name', 'epro.nameAr', 'epro']));
          const employerLabel = fullName(
            pickDeep(full, ['employerFirstNameAr', 'employer.firstNameAr']),
            pickDeep(full, ['employerLastNameAr', 'employer.familyNameAr', 'employer.lastNameAr']),
            pickDeep(full, ['employerFirstNameEn', 'employer.firstNameEn']),
            pickDeep(full, ['employerLastNameEn', 'employer.familyNameEn', 'employer.lastNameEn'])
          );
          const id = `MSN-PRT-${companyId}-${orderNo}`;
          contracts.set(id, {
            id,
            company_id: companyId,
            contract_kind: 'B2B_PARTNERSHIP',
            musaned_contract_no: orderNo,
            musaned_number: orderNo,
            contract_number: `${companyId}-PRT-${orderNo.slice(-6)}`,
            client_name: employerLabel || (eproLabel ? `اتفاقية وكالة: ${eproLabel}` : 'عقد ارتباط مساند'),
            maid_name: str(pickDeep(full, ['candidateName', 'candidate.name'])),
            external_office: eproLabel,
            nationality: str(pickDeep(full, ['nationality.nameAr', 'nationality.nameEn', 'nationality'])),
            amount: amount || undefined,
            total_amount: amount || undefined,
            status: str(full.status, 'نشط'),
            musaned_details: raw,
            source: 'MUSANED_RPA_AUTO',
            created_at: str(full.createdAt, nowIso),
          });
        }
        continue;
      }

      // 3. Employers -> clients
      if (kind === 'employers') {
        for (const row of rows) {
          const { full, raw } = withDetail('employers', row);
          const idKey = str(full.nationalId || full.orderNumber || full.id);
          if (!idKey) continue;
          branchesTouched.add(defaultCompanyId);
          const id = `MSN-CLI-${defaultCompanyId}-${idKey}`;
          clients.set(id, {
            id,
            company_id: defaultCompanyId,
            name: fullName(full.firstNameAr, full.familyNameAr, full.firstNameEn, full.familyNameEn) || 'عميل مساند',
            national_id: str(full.nationalId),
            phone: str(pickDeep(full, ['mobileNumber', 'phone', 'contact.mobileNumber'])),
            email: str(pickDeep(full, ['email', 'contact.email'])) || undefined,
            city: str(pickDeep(full, ['city.nameAr', 'address.city.nameAr', 'country.nameAr']), 'الرياض'),
            address: str(pickDeep(full, ['address.street', 'address.district', 'address'])) || undefined,
            type: 'شخص',
            musaned_details: raw,
            source: 'MUSANED_RPA_AUTO',
            created_at: str(full.createdAt, nowIso),
          });
        }
        continue;
      }

      // 4. HR pool -> cvs
      if (kind === 'hrpool') {
        for (const row of rows) {
          const { full, raw } = withDetail('hrpool', row);
          const key = str(full.passportNumber || full.orderNumber || full.id);
          if (!key) continue;
          branchesTouched.add(defaultCompanyId);
          const maidName = [full.name, full.middleName, full.otherName].map((v) => str(v)).filter(Boolean).join(' ');
          const id = `MSN-CV-${defaultCompanyId}-${key}`;
          cvs.set(id, {
            id,
            company_id: defaultCompanyId,
            maid_name: maidName || `مرشح ${key}`,
            passport_number: str(full.passportNumber),
            nationality: str(pickDeep(full, ['country.nameAr', 'country.nameEn', 'country'])),
            job: str(pickDeep(full, ['career.nameAr', 'career.nameEn', 'career']), 'عاملة منزلية'),
            religion: str(pickDeep(full, ['religion.nameAr', 'religion'])),
            marital_status: str(pickDeep(full, ['maritalStatus.nameAr', 'maritalStatus'])),
            age: (() => {
              const dob = str(full.dateOfBirthGregorian);
              const y = dob ? new Date(dob).getFullYear() : NaN;
              return Number.isFinite(y) ? new Date().getFullYear() - y : undefined;
            })(),
            experience_years: num(pickDeep(full, ['experienceYears', 'yearsOfExperience'])) || undefined,
            salary: num(pickDeep(full, ['salary', 'expectedSalary'])) || undefined,
            external_office: str(pickDeep(full, ['epro.name', 'epro.nameAr', 'epro'])),
            status: str(full.status, 'متاح'),
            musaned_details: raw,
            source: 'MUSANED_RPA_AUTO',
            created_at: str(full.createdAt, nowIso),
          });
        }
        continue;
      }

      // 5. External offices
      if (kind === 'epro') {
        for (const row of rows) {
          const { full, raw } = withDetail('epro', row);
          const key = str(full.licenseNo || full.id || full.name);
          if (!key) continue;
          branchesTouched.add(defaultCompanyId);
          const id = `MSN-EPRO-${defaultCompanyId}-${key}`;
          offices.set(id, {
            id,
            company_id: defaultCompanyId,
            name: str(full.name),
            country: str(pickDeep(full, ['country.nameAr', 'country.nameEn', 'country'])),
            city: str(pickDeep(full, ['city.nameAr', 'city.nameEn', 'city'])),
            license_no: str(full.licenseNo),
            responsible_person: str(full.responsiblePerson),
            phone: str(full.contactNumber1 || full.contactNumber2),
            email: str(full.email),
            address: str(full.address) || undefined,
            active: full.active !== false,
            musaned_details: raw,
            source: 'MUSANED_RPA_AUTO',
            created_at: str(full.createdAt, nowIso),
          });
        }
        continue;
      }

      // 6. Complaints
      if (bucket === 'complaints' && !url.endsWith('/jwt')) {
        for (const row of rows) {
          const ticketNo = str(row.ticketNumber || row.ticket_no || row.complaintId || row.complaint_id || row.id);
          if (!ticketNo) continue;
          const companyId = resolveCompanyIdFromBranchName(row.pro_name || row.proNameAr || row.pro?.name, defaultCompanyId);
          branchesTouched.add(companyId);
          const id = `MSN-CMP-${companyId}-${ticketNo}`;
          complaints.set(id, {
            id,
            company_id: companyId,
            ticket_no: ticketNo,
            musaned_contract_no: str(row.contract_id || row.contractId || row.orderNumber) || undefined,
            client_name: str(row.employer_name || row.client_name || row.clientName || row.employerName, 'عميل مساند'),
            client_phone: str(row.client_phone || row.clientPhone || row.mobileNumber || row.employer_mobile),
            subject: str(row.subject || row.title || row.description || row.reason, `شكوى مساند #${ticketNo}`),
            priority: str(row.priority, 'عالية'),
            status: str(row.status, 'مفتوحة'),
            created_date: str(row.created_at || row.createdAt, nowIso).slice(0, 10),
            musaned_details: row,
            source: 'MUSANED_RPA_AUTO',
          });
        }
        continue;
      }

      // 7. Refunds and contract cancellation requests
      if (bucket === 'refunds') {
        for (const row of rows) {
          const ref = str(pickDeep(row, ['contract_id', 'contract.id', 'orderNumber', 'contractNumber', 'id']));
          if (!ref) continue;
          const companyId = resolveCompanyIdFromBranchName(
            pickDeep(row, ['pro_name', 'pro.name', 'proNameAr']),
            defaultCompanyId
          );
          branchesTouched.add(companyId);
          const isCancel = url.includes('cancel');
          const id = `MSN-${isCancel ? 'CNL' : 'RFN'}-${companyId}-${str(row.id) || ref}`;
          refunds.set(id, {
            id,
            company_id: companyId,
            ref,
            client: str(
              pickDeep(row, ['employer_name', 'client_name', 'clientName', 'employerName', 'user.name', 'contract.user.name']),
              'عميل مساند'
            ),
            reason: str(
              pickDeep(row, ['reason', 'cancellation_reason', 'reason.name_ar', 'reported_by', 'type']),
              isCancel ? 'طلب إلغاء عقد (مساند)' : 'استرداد مساند'
            ),
            amount: num(
              pickDeep(row, [
                'refund_amount',
                'refund_required_contract_amount',
                'amount',
                'refundAmount',
                'total_amount',
                'bill.amount',
              ])
            ),
            iban: str(pickDeep(row, ['iban', 'v_iban'])),
            status: str(pickDeep(row, ['status', 'new_status']), 'بانتظار التحويل'),
            musaned_details: row,
            source: 'MUSANED_RPA_AUTO',
            created_at: str(pickDeep(row, ['created_at', 'createdAt']), nowIso),
          });
        }
        continue;
      }

      // 8. Sponsorship transfers
      if (bucket === 'transfers' || kind === 'transfer') {
        for (const row of rows) {
          const { full, raw } = withDetail('transfer', row);
          const transferNo = str(full.orderNumber || full.transferId || full.id);
          if (!transferNo) continue;
          branchesTouched.add(defaultCompanyId);
          const id = `MSN-TRF-${defaultCompanyId}-${transferNo}`;
          transfers.set(id, {
            id,
            company_id: defaultCompanyId,
            transfer_no: transferNo,
            worker_name: str(pickDeep(full, ['candidateName', 'workerName', 'candidate.name']), 'عامل مساند'),
            iqama_number: str(pickDeep(full, ['iqamaNumber', 'borderNumber', 'passportNumber'])),
            previous_sponsor: str(pickDeep(full, ['previousSponsor', 'currentEmployer', 'oldEmployer.name'])),
            new_sponsor: str(pickDeep(full, ['newSponsor', 'newEmployer', 'newEmployer.name'])),
            fee_amount: num(pickDeep(full, ['feeAmount', 'amount', 'fees.total'])),
            status: str(full.status, 'قيد الإجراء'),
            musaned_details: raw,
            source: 'MUSANED_RPA_AUTO',
            created_at: str(full.createdAt, nowIso),
          });
        }
      }
    }
  }

  // Map collected Musaned pros contracts (list + bill + detail merged per contract id)
  for (const c of prosContracts.values()) {
    const contractNo = str(c.id);
    if (!contractNo) continue;
    const companyId = resolveCompanyIdFromBranchName(
      pickDeep(c, ['pro_name', 'pro.name', 'proNameAr', 'organization.name']),
      defaultCompanyId
    );
    branchesTouched.add(companyId);
    const req = (c.offer && c.offer.contract_request) || c.contract_request || {};
    const amount = num(pickDeep(c, ['bill.amount', 'amount', 'total_amount']));
    const salary = num(pickDeep(c, ['offer.worker_salary', 'worker_salary']));
    const rawStatus = str(c.new_status || c.status).toUpperCase();
    const workerName = str(pickDeep(c, ['offer.contract_request.worker_name', 'worker.name', 'laborer.name', 'worker_name']));
    const passport = str(pickDeep(c, ['offer.contract_request.worker_passport', 'worker.passport_number', 'worker_passport']));
    const visaRef = str(pickDeep(c, ['offer.contract_request.followup_number', 'visa.visa_number', 'visa_number', 'visa_id']));
    const clientName = str(pickDeep(c, ['user.name', 'employer.name', 'offer.contract_request.user.name', 'client_name']), 'عميل مساند');
    const clientNationalId = str(c.id_number || req.id_number);
    const clientPhone = str(pickDeep(c, ['client_phone', 'user.mobile', 'employer.mobile', 'offer.contract_request.mobile']));
    const nationality = str(pickDeep(c, ['nationality', 'offer.service.nationality.name_ar', 'worker.nationality.name_ar'])) || undefined;
    const job = str(pickDeep(c, ['occupation', 'job', 'offer.service.occupation.name_ar']), 'عاملة منزلية');
    const externalOffice = str(pickDeep(c, ['external_office', 'agency.name', 'externalOffice'])) || undefined;
    const id = `MSN-PRO-${companyId}-${contractNo}`;

    contracts.set(id, {
      id,
      company_id: companyId,
      musaned_contract_no: contractNo,
      musaned_number: contractNo,
      contract_number: `${companyId}-MSN-${contractNo.slice(-6)}`,
      client_name: clientName,
      client_national_id: clientNationalId,
      client_phone: clientPhone || undefined,
      client_email: str(req.email) || undefined,
      visa_number: visaRef,
      border_number: str(req.border_number) || undefined,
      maid_name: workerName,
      worker_name: workerName,
      passport_number: passport,
      nationality,
      job,
      external_office: externalOffice,
      salary: salary || undefined,
      amount: amount || undefined,
      total_amount: amount || undefined,
      payment_status: str(pickDeep(c, ['bill.status'])) || undefined,
      payment_method: str(pickDeep(c, ['bill.payment_method'])) || undefined,
      paid_date: str(pickDeep(c, ['bill.paid_date'])) || undefined,
      musaned_status: rawStatus || undefined,
      status: PROS_STATUS_AR[rawStatus] || str(c.status) || 'قيد المتابعة',
      contract_date: str(c.started_at || c.created_at) || undefined,
      arrival_date: str(c.worker_eta) || undefined,
      fulfilment_date: str(c.fulfilment_at) || undefined,
      cancellation_reason: str(c.cancellation_reason) || undefined,
      musaned_details: c,
      source: 'MUSANED_PROS_RPA',
      created_at: str(c.created_at, nowIso),
    });

    if (clientNationalId || (clientName && clientName !== 'عميل مساند')) {
      const cliKey = clientNationalId || clientPhone || contractNo;
      const cliId = `MSN-CLI-${companyId}-${cliKey}`;
      if (!clients.has(cliId)) {
        clients.set(cliId, {
          id: cliId,
          company_id: companyId,
          name: clientName,
          national_id: clientNationalId,
          phone: clientPhone,
          email: str(req.email) || undefined,
          city: 'الرياض',
          type: 'شخص',
          source: 'MUSANED_PROS_RPA',
          created_at: str(c.created_at, nowIso),
        });
      }
    }

    followupInputs.set(`${companyId}:${contractNo}`, {
      musanedContractNo: contractNo,
      internalContractNo: `${companyId}-MSN-${contractNo.slice(-6)}`,
      companyId,
      clientName,
      clientNationalId,
      clientPhone: clientPhone || undefined,
      visaNumber: visaRef,
      maidName: workerName,
      passportNumber: passport,
      nationality,
      profession: job,
      externalOfficeName: externalOffice,
      monthlySalary: salary || undefined,
      paidAmountSar: amount,
    });
  }

  const strip = (rows: Map<string, Record<string, any>>) =>
    Array.from(rows.values()).map((r) => {
      const clean: Record<string, any> = {};
      for (const [k, v] of Object.entries(r)) if (v !== undefined) clean[k] = v;
      return clean as { id: string } & Record<string, any>;
    });

  const store = realErpDataStore as typeof realErpDataStore;
  await store.bulkUpsertRecords('recruitment_contracts', strip(contracts));
  await store.bulkUpsertRecords('clients', strip(clients));
  await store.bulkUpsertRecords('cvs', strip(cvs));
  await store.bulkUpsertRecords('external_offices', strip(offices));
  await store.bulkUpsertRecords('complaints', strip(complaints));
  await store.bulkUpsertRecords('crm_refund_claims', strip(refunds));
  await store.bulkUpsertRecords('sponsorship_transfers', strip(transfers));
  const followupRes = await bulkSyncContractsToMusanedFollowup(Array.from(followupInputs.values()));

  const result = {
    contractsSynced: contracts.size,
    followupSynced: followupRes.total,
    clientsSynced: clients.size,
    cvsSynced: cvs.size,
    externalOfficesSynced: offices.size,
    complaintsSynced: complaints.size,
    refundsSynced: refunds.size,
    transfersSynced: transfers.size,
  };

  return {
    ok: true,
    defaultCompanyId,
    ...result,
    detailsMerged,
    totalDistributed: Object.values(result).reduce((a, b) => a + b, 0),
    branchesTouched: Array.from(branchesTouched),
    distributedAt: nowIso,
  };
}

import { describe, expect, it } from 'vitest';
import {
  resolveCompanyIdFromBranchName,
  distributeMusanedRpaSnapshot,
  pickDeep,
} from '../musanedRpaAutoDistributor';
import { realErpDataStore } from '../realErpDataStore';

describe('Musaned RPA Auto-Distribution Service', () => {
  it('resolves branch/subsidiary company_id from Arabic or English office name', () => {
    expect(resolveCompanyIdFromBranchName('شركة السفير الماسي للاستقدام', 'WAS')).toBe('SAF');
    expect(resolveCompanyIdFromBranchName('شركة وساطة للاستقدام', 'SAF')).toBe('WAS');
    expect(resolveCompanyIdFromBranchName('مكتب ماريا للاستقدام', 'SAF')).toBe('MAR');
    expect(resolveCompanyIdFromBranchName('مكتب غير معروف', 'SAF')).toBe('SAF');
  });

  it('distributes all captured Tawtheeq endpoints across ERP tables and branches without duplicates', async () => {
    const snapshot = {
      companyId: 'SAF',
      packages: {
        contracts: [
          {
            url: 'https://api-tawtheeq.musaned.com.sa/api/search/partnership/contracts?page=0',
            body: {
              content: [
                {
                  id: 101,
                  orderNumber: 'PRT-2026-01',
                  organization: { name: 'شركة وساطة للاستقدام' },
                  epro: { name: 'SHEGER AGENCY' },
                  nationality: { nameAr: 'أثيوبيا' },
                  status: 'ACTIVE',
                },
              ],
            },
          },
        ],
        other: [
          {
            url: 'https://api-tawtheeq.musaned.com.sa/api/search/employment?page=0',
            body: {
              content: [
                {
                  id: 201,
                  orderNumber: 'EMP-2026-01',
                  proNameAr: 'شركة السفير الماسي للاستقدام',
                  eproNameAr: 'النحيمان',
                  employerFirstNameAr: 'فهد',
                  employerLastNameAr: 'العتيبي',
                  candidateName: 'MARTA TESFAYE',
                  visaNumber: 'V-12345',
                  passportNumber: 'EP12345',
                  countryNameAr: 'أثيوبيا',
                  status: 'PENDING',
                },
                {
                  id: 201,
                  orderNumber: 'EMP-2026-01',
                  proNameAr: 'شركة السفير الماسي للاستقدام',
                },
              ],
            },
          },
          {
            url: 'https://api-tawtheeq.musaned.com.sa/api/search/employers?page=0',
            body: {
              content: [
                {
                  id: 301,
                  nationalId: '1098765432',
                  firstNameAr: 'فهد',
                  familyNameAr: 'العتيبي',
                  mobileNumber: '0551234567',
                },
              ],
            },
          },
          {
            url: 'https://api-tawtheeq.musaned.com.sa/api/search/hrpool?page=0',
            body: {
              content: [
                {
                  id: 401,
                  name: 'ABEBA',
                  otherName: 'TEKLE',
                  passportNumber: 'EP998877',
                  country: { nameAr: 'أثيوبيا' },
                  career: { nameAr: 'عاملة منزلية' },
                },
              ],
            },
          },
          {
            url: 'https://api-tawtheeq.musaned.com.sa/api/organizations/epro?page=0',
            body: {
              content: [
                {
                  id: 501,
                  name: 'SHEGER AGENCY',
                  licenseNo: 'LIC-991',
                  country: { nameAr: 'أثيوبيا' },
                  active: true,
                },
              ],
            },
          },
        ],
        complaints: [
          {
            url: 'https://api-tawtheeq.musaned.com.sa/api/complaints/list',
            body: {
              content: [
                { ticketNumber: 'CMP-771', clientName: 'فهد العتيبي', subject: 'تأخر الوصول' },
              ],
            },
          },
        ],
        transfers: [
          {
            url: 'https://api-tawtheeq.musaned.com.sa/api/search/transfer-contracts',
            body: {
              content: [
                { orderNumber: 'TRF-881', candidateName: 'SARA HASSAN', feeAmount: 2000 },
              ],
            },
          },
        ],
      },
    };

    const res = await distributeMusanedRpaSnapshot(snapshot);
    expect(res.ok).toBe(true);
    expect(res.contractsSynced).toBe(2); // 1 partnership + 1 deduplicated employment
    expect(res.followupSynced).toBe(1);
    expect(res.clientsSynced).toBe(1);
    expect(res.cvsSynced).toBe(1);
    expect(res.externalOfficesSynced).toBe(1);
    expect(res.complaintsSynced).toBe(1);
    expect(res.transfersSynced).toBe(1);
    expect(res.branchesTouched).toEqual(expect.arrayContaining(['SAF', 'WAS']));

    const contracts = await realErpDataStore.getRecords('recruitment_contracts');
    expect(contracts.some((c: any) => c.id === 'MSN-EMP-SAF-EMP-2026-01')).toBe(true);
    expect(contracts.some((c: any) => c.id === 'MSN-PRT-WAS-PRT-2026-01')).toBe(true);
  });

  it('maps Musaned pros (econtracting) contract bills into recruitment contracts', async () => {
    const res = await distributeMusanedRpaSnapshot({
      companyId: 'SAF',
      packages: {
        contracts: [
          {
            url: 'https://econtracting.musaned.com.sa/api/office/contracts/bill/13425207?expand[]=bill',
            body: {
              contract: {
                id: 13425207,
                id_number: 1000000001,
                pro_id: 1298,
                offer_id: 16859862,
                status: 'WAITING_FOR_PAYMENT',
                new_status: 'ARRIVED',
                worker_eta: '2026-10-03 17:06:08',
                started_at: '2026-07-05 17:06:08',
                created_at: '2026-06-30 16:48:09',
                bill: { amount: 4284.73, status: 'PAID', payment_method: 'MADA', paid_date: '2026-06-30 17:06:08' },
                offer: {
                  worker_salary: 1000,
                  contract_request: { followup_number: 1908188192, border_number: 3641595677, email: 'client@example.com' },
                },
              },
            },
          },
        ],
        refunds: [
          {
            url: 'https://refunds.musaned.com.sa/api/v1/pro/refunds/refund/stats',
            body: { stats: { not_closed: 2 } },
          },
          {
            url: 'https://refunds.musaned.com.sa/api/v1/pro/refunds?page=1&per_page=100',
            body: {
              data: [
                {
                  id: '991',
                  contract_id: '13425207',
                  pro_name: 'شركة وساطة للاستقدام',
                  employer_name: 'منصور الشهري',
                  refund_amount: null,
                  refund_required_contract_amount: '4284.73',
                  status: 'OPEN',
                  created_at: '2026-12-01',
                },
              ],
            },
          },
        ],
      },
    });

    expect(res.contractsSynced).toBe(1);
    expect(res.refundsSynced).toBe(1);
    expect(res.branchesTouched).toEqual(expect.arrayContaining(['SAF', 'WAS']));
    const refunds = await realErpDataStore.getRecords('crm_refund_claims');
    const rfn: any = refunds.find((x: any) => x.id === 'MSN-RFN-WAS-991');
    expect(rfn).toBeDefined();
    expect(rfn.client).toBe('منصور الشهري');
    expect(rfn.amount).toBe(4284.73);
    const contracts = await realErpDataStore.getRecords('recruitment_contracts');
    const c: any = contracts.find((x: any) => x.id === 'MSN-PRO-SAF-13425207');
    expect(c).toBeDefined();
    expect(c.musaned_number).toBe('13425207');
    expect(c.total_amount).toBe(4284.73);
    expect(c.salary).toBe(1000);
    expect(c.visa_number).toBe('1908188192');
    expect(c.status).toBe('وصلت العاملة');
    expect(c.payment_status).toBe('PAID');
    expect(c.arrival_date).toBe('2026-10-03 17:06:08');
  });

  it('reads nested values with pickDeep', () => {
    expect(pickDeep({ a: { b: { c: 'x' } } }, ['a.b.z', 'a.b.c'])).toBe('x');
    expect(pickDeep({ a: '' }, ['a', 'b'])).toBeUndefined();
  });

  it('merges per-record detail responses onto list rows and keeps raw details', async () => {
    const res = await distributeMusanedRpaSnapshot({
      companyId: 'SAF',
      packages: {
        contracts: [
          {
            url: 'https://api-tawtheeq.musaned.com.sa/api/search/employment?page=0&size=100',
            body: {
              content: [
                { id: 9001, orderNumber: 'EMP-DTL-1', proNameAr: 'شركة السفير الماسي للاستقدام' },
              ],
            },
          },
        ],
        details: [
          {
            listPath: '/api/search/employment',
            id: '9001',
            body: {
              candidate: { name: 'HANA BEKELE', passportNumber: 'EP555000' },
              employer: { firstNameAr: 'سلمان', familyNameAr: 'الشهري', mobileNumber: '0509990000' },
              visa: { visaNumber: 'V-900100' },
              payment: { totalAmount: 16250 },
            },
          },
        ],
      },
    });

    expect(res.detailsMerged).toBe(1);
    const contracts = await realErpDataStore.getRecords('recruitment_contracts');
    const c: any = contracts.find((x: any) => x.id === 'MSN-EMP-SAF-EMP-DTL-1');
    expect(c).toBeDefined();
    expect(c.maid_name).toBe('HANA BEKELE');
    expect(c.passport_number).toBe('EP555000');
    expect(c.visa_number).toBe('V-900100');
    expect(c.client_name).toBe('سلمان الشهري');
    expect(c.client_phone).toBe('0509990000');
    expect(c.total_amount).toBe(16250);
    expect(c.musaned_details?.payment?.totalAmount).toBe(16250);
  });
});

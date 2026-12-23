import { describe, it, expect, beforeEach } from 'vitest';
import {
  realErpDataStore,
  setDataMode,
  hasActiveSupabaseAuthSession,
  prepareSupabasePayload,
  mergeRemoteWithPendingLocal,
} from './realErpDataStore';
import {
  clearStaleSupabaseAuthStorage,
  canAccessCloudTable,
  isSupabaseConfigured,
  isDummySupabase,
  SUPABASE_SESSION_EXPIRED_EVENT,
} from './supabaseClient';
import { journalEngine } from './accounting/journalEngine';
import { erpIndexedStorage } from './storage/erpIndexedStorage';

interface TestItem {
  id: string;
  name: string;
  count: number;
}

const MOCK_ITEMS: TestItem[] = [
  { id: 'item-1', name: 'Original Alpha', count: 10 },
  { id: 'item-2', name: 'Original Beta', count: 20 },
];

describe('realErpDataStore (Offline & LocalStorage Persistence)', () => {
  beforeEach(() => {
    localStorage.clear();
    setDataMode('demo_preview');
  });

  it('should return initial data when store is empty in demo mode', async () => {
    const data = await realErpDataStore.getRecords<TestItem>('test_entities', MOCK_ITEMS);
    expect(data).toHaveLength(2);
    expect(data[0].name).toBe('Original Alpha');
  });

  it('should add a new record and persist it to store', async () => {
    const newRecord: TestItem = { id: 'item-3', name: 'New Gamma', count: 30 };
    const updated = await realErpDataStore.addRecord<TestItem>('test_entities', newRecord, MOCK_ITEMS);

    expect(updated).toHaveLength(3);
    expect(updated[0].name).toBe('New Gamma'); // newly added is prepended

    const reloaded = await realErpDataStore.getRecords<TestItem>('test_entities', MOCK_ITEMS);
    expect(reloaded).toHaveLength(3);
  });

  it('should update an existing record by id', async () => {
    const updatedList = await realErpDataStore.updateRecord<TestItem>(
      'test_entities',
      'item-1',
      { name: 'Updated Alpha Name', count: 99 },
      MOCK_ITEMS
    );

    const found = updatedList.find((i) => i.id === 'item-1');
    expect(found?.name).toBe('Updated Alpha Name');
    expect(found?.count).toBe(99);
  });

  it('should delete a record by id', async () => {
    const reducedList = await realErpDataStore.deleteRecord<TestItem>(
      'test_entities',
      'item-2',
      MOCK_ITEMS
    );

    expect(reducedList).toHaveLength(1);
    expect(reducedList.find((i) => i.id === 'item-2')).toBeUndefined();
  });

  it('detects active Supabase JWT session stored under erp-supabase-auth storageKey and rejects expired JWTs', () => {
    expect(hasActiveSupabaseAuthSession()).toBe(false);
    localStorage.setItem(
      'erp-supabase-auth',
      JSON.stringify({ access_token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature' })
    );
    expect(hasActiveSupabaseAuthSession()).toBe(true);

    const expiredPayload = btoa(JSON.stringify({ sub: '123', exp: Math.floor(Date.now() / 1000) - 120 }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    localStorage.setItem(
      'erp-supabase-auth',
      JSON.stringify({ access_token: `eyJhbGciOiJIUzI1NiJ9.${expiredPayload}.signature` })
    );
    expect(hasActiveSupabaseAuthSession()).toBe(false);

    const freshPayload = btoa(JSON.stringify({ sub: '123', exp: Math.floor(Date.now() / 1000) + 3600 }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    localStorage.setItem(
      'erp-supabase-auth',
      JSON.stringify({ access_token: `eyJhbGciOiJIUzI1NiJ9.${freshPayload}.signature` })
    );
    expect(hasActiveSupabaseAuthSession()).toBe(true);

    let expiredEvents = 0;
    const onExpired = () => { expiredEvents += 1; };
    window.addEventListener(SUPABASE_SESSION_EXPIRED_EVENT, onExpired);
    clearStaleSupabaseAuthStorage(false);
    expect(hasActiveSupabaseAuthSession()).toBe(false);
    expect(expiredEvents).toBe(0);

    localStorage.setItem(
      'erp-supabase-auth',
      JSON.stringify({ access_token: `eyJhbGciOiJIUzI1NiJ9.${freshPayload}.signature` })
    );
    clearStaleSupabaseAuthStorage(true);
    expect(expiredEvents).toBe(1);
    window.removeEventListener(SUPABASE_SESSION_EXPIRED_EVENT, onExpired);
  });

  it('persists lists via saveRecords with company scope', async () => {
    const saved = await realErpDataStore.saveRecords('hr_custodies', [
      { id: 'cust-1', item_name: 'MacBook Pro' },
    ]);
    expect(saved).toHaveLength(1);
    expect((saved[0] as any).company_id).toBe('SAF');
  });

  it('maps camelCase keys to snake_case and strips unknown top-level columns for hr_smart_alerts without data loss', () => {
    const clean = prepareSupabasePayload('hr_smart_alerts', {
      id: 'ALERT-1',
      company_id: 'SAF',
      alertKey: 'IQAMA-101',
      category: 'IQAMA_EXPIRY',
      severity: 'CRITICAL',
      sourceRecordId: 'EMP-101',
      correctiveActionCode: 'RENEW_IQAMA',
      correctiveActionLabelAr: 'تجديد الإقامة عبر مقيم',
      titleAr: 'قرب انتهاء إقامة موظف',
      messageAr: 'يتبقى 14 يوماً على انتهاء الإقامة',
      dueDate: '2026-12-20',
      daysRemaining: 14,
      targetTab: 'hr-org-muqeem',
      acknowledged: false,
      dispatchedChannels: ['IN_APP'],
      createdAt: '2026-12-03T10:00:00Z',
    });

    // SQL columns exist in snake_case
    expect(clean.alert_key).toBe('IQAMA-101');
    expect(clean.title_ar).toBe('قرب انتهاء إقامة موظف');
    expect(clean.message_ar).toBe('يتبقى 14 يوماً على انتهاء الإقامة');
    expect(clean.due_date).toBe('2026-12-20');
    expect(clean.days_remaining).toBe(14);
    expect(clean.target_tab).toBe('hr-org-muqeem');
    // Unrecognized camelCase keys are NOT sent as top-level PostgREST columns (zero HTTP 400)
    expect('alertKey' in clean).toBe(false);
    expect('sourceRecordId' in clean).toBe(false);
    expect('correctiveActionCode' in clean).toBe(false);
    // Preserved losslessly inside JSONB payload
    expect(clean.payload.sourceRecordId).toBe('EMP-101');
    expect(clean.payload.correctiveActionCode).toBe('RENEW_IQAMA');
  });

  it('preserves local candidate records when remote returns empty array (e.g. pre-JWT anon RLS or unbackfilled cloud)', async () => {
    await realErpDataStore.addRecord('ats_candidates', {
      id: 'CAND-LOC-1',
      company_id: 'SAF',
      full_name: 'سارة العتيبي',
      stage: 'مؤهل',
    });

    const merged = mergeRemoteWithPendingLocal<any>('ats_candidates', [], 'SAF');
    expect(merged).toHaveLength(1);
    expect(merged[0].full_name).toBe('سارة العتيبي');
  });

  it('never overwrites local hr_interview_schedules candidates with an empty or stale remote batch', async () => {
    await realErpDataStore.addRecord('hr_interview_schedules', {
      id: 'HR-INTV-BATCH-SAF',
      company_id: 'SAF',
      title: 'قائمة مرشحي الموارد البشرية',
      updated_at: '2026-12-03T12:00:00.000Z',
      candidates: [
        { id: 'C1', candidateName: 'أحمد السالم', phone: '0501112233' },
        { id: 'C2', candidateName: 'نورة القحطاني', phone: '0504445566' },
      ],
      stages: [
        {
          id: 'STAGE-1',
          stageNumber: 1,
          candidates: [
            { id: 'C1', candidateName: 'أحمد السالم', phone: '0501112233' },
            { id: 'C2', candidateName: 'نورة القحطاني', phone: '0504445566' },
          ],
        },
      ],
    });

    // Simulate remote returning an empty placeholder batch with Postgres +00:00 timestamp
    const mergedEmptyRemote = mergeRemoteWithPendingLocal<any>(
      'hr_interview_schedules',
      [
        {
          id: 'HR-INTV-BATCH-SAF',
          company_id: 'SAF',
          title: 'قائمة مرشحي الموارد البشرية',
          updated_at: '2026-12-03T11:59:59+00:00',
          candidates: [],
          stages: [],
        },
      ],
      'SAF'
    );
    expect(mergedEmptyRemote).toHaveLength(1);
    expect(mergedEmptyRemote[0].candidates).toHaveLength(2);
    expect(mergedEmptyRemote[0].stages[0].candidates).toHaveLength(2);

    // Simulate remote returning fewer candidates with an older timestamp
    const mergedPartialRemote = mergeRemoteWithPendingLocal<any>(
      'hr_interview_schedules',
      [
        {
          id: 'HR-INTV-BATCH-SAF',
          company_id: 'SAF',
          updated_at: '2026-12-03T11:50:00+00:00',
          candidates: [{ id: 'C1', candidateName: 'أحمد السالم', phone: '0501112233' }],
          stages: [{ id: 'STAGE-1', stageNumber: 1, candidates: [{ id: 'C1', candidateName: 'أحمد السالم' }] }],
        },
      ],
      'SAF'
    );
    expect(mergedPartialRemote[0].candidates).toHaveLength(2);
  });

  it('respects explicit local deletion and does not resurrect deleted candidates', async () => {
    await realErpDataStore.addRecord('ats_candidates', {
      id: 'CAND-DEL-1',
      company_id: 'SAF',
      full_name: 'مرشح محذوف',
    });
    await realErpDataStore.deleteRecord('ats_candidates', 'CAND-DEL-1');

    const merged = mergeRemoteWithPendingLocal<any>('ats_candidates', [], 'SAF');
    expect(merged).toHaveLength(0);
  });

  it('scopes mergeRemoteWithPendingLocal by activeCompany so other companies records are not leaked into view', async () => {
    await realErpDataStore.addRecord('hr_interview_schedules', {
      id: 'BATCH-SAF',
      company_id: 'SAF',
      candidates: [{ id: 'C1', candidateName: 'مرشح صفاة' }],
    });
    await realErpDataStore.addRecord('hr_interview_schedules', {
      id: 'BATCH-YAQ',
      company_id: 'YAQ',
      candidates: [{ id: 'C2', candidateName: 'مرشح ياقوت' }],
    });

    const safMerged = mergeRemoteWithPendingLocal<any>('hr_interview_schedules', [], 'SAF');
    expect(safMerged).toHaveLength(1);
    expect(safMerged[0].id).toBe('BATCH-SAF');
  });

  it('never queues pending cloud writes or upserts for service_role-only tables (user_biometrics)', async () => {
    localStorage.setItem('ALSULAIM_ERP_PENDING_V1_user_biometrics', JSON.stringify(['bio-legacy-1']));
    await realErpDataStore.addRecord('user_biometrics', {
      id: 'bio-1',
      company_id: 'SAF',
      email: 'khalid@kas.sa',
      credential_id: 'cred-1',
    });

    const merged = mergeRemoteWithPendingLocal<any>('user_biometrics', [], 'SAF');
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('bio-1');
    expect(localStorage.getItem('ALSULAIM_ERP_PENDING_V1_user_biometrics')).toBeNull();
  });

  it('filters non-UUID cross-company rows on uuidScopedTables in mergeRemoteWithPendingLocal', () => {
    const merged = mergeRemoteWithPendingLocal<any>(
      'kas_tenders',
      [
        { id: 'T-KAS-1', company_id: 'KAS', title: 'منافسة كاس' },
        { id: 'T-SAF-1', company_id: 'SAF', title: 'سجل شركة أخرى' },
      ],
      'KAS'
    );
    expect(merged.map((r) => r.id)).toEqual(['T-KAS-1']);
  });

  it('routes invoice accounting through journalEngine cache and blocks/surfaces locked-period posts without orphaned invoices', async () => {
    erpIndexedStorage.clearMemoryCache();
    // 2026-03 is locked by default -> addRecord on contracts must reject & create zero orphaned invoices
    await expect(
      realErpDataStore.addRecord('contracts', {
        id: 'C-LOCKED-01',
        company_id: 'SAF',
        contract_number: 'CNT-LOCKED',
        client_name: 'عميل فترة مقفلة',
        contract_date: '2026-03-15',
        amount: 11500,
      })
    ).rejects.toThrow(/Fiscal Period Locked/);
    const invoicesAfterLocked = await realErpDataStore.getRecords<any>('invoices', [], 'SAF');
    expect(invoicesAfterLocked.some((i) => i.contract_number === 'CNT-LOCKED')).toBe(false);

    // Open period 2026-09 -> invoices integration syncs into journalEngine and survives subsequent journalEngine writes
    const trigRes = realErpDataStore.triggerAccountingIntegration('invoices', {
      id: 'INV-SYNC-01',
      company_id: 'SAF',
      invoice_number: 'SAF-INV-9001',
      client_name: 'شركة اختبار',
      issue_date: '2026-09-10',
      subtotal: 1000,
      vat_amount: 150,
      total_amount: 1150,
    });
    expect(trigRes.ok).toBe(true);
    expect(trigRes.entry?.entryNumber).toContain('SAF-JV-');

    journalEngine.createJournalEntry('SAF', {
      entryDate: '2026-09-11',
      description: 'قيد تالي',
      createdBy: 'اختبار',
      lines: [
        { accountCode: '110101', debit: 500, credit: 0 },
        { accountCode: '410101', debit: 0, credit: 500 },
      ],
    });
    const journals = journalEngine.getJournalsByCompany('SAF');
    expect(journals.some((j) => j.sourceReference === 'SAF-INV-9001')).toBe(true);
  });

  it('strips non-UUID company_id on uuidScopedTables and enforces operation-level anon table gates', () => {
    const cleanedTender = prepareSupabasePayload('kas_tenders', {
      id: 'TND-TEST-01',
      company_id: 'SAF',
      title: 'منافسة توريد',
    });
    expect(cleanedTender.company_id).toBeUndefined();

    const uuid = '11111111-1111-4111-8111-111111111111';
    const validUuidTender = prepareSupabasePayload('kas_tenders', {
      id: 'TND-TEST-02',
      company_id: uuid,
      title: 'منافسة صالحة',
    });
    expect(validUuidTender.company_id).toBe(uuid);

    if (isSupabaseConfigured && !isDummySupabase) {
      expect(canAccessCloudTable('hr_career_job_postings', 'select')).toBe(true);
      expect(canAccessCloudTable('hr_career_job_postings', 'insert')).toBe(false);
      expect(canAccessCloudTable('hr_career_applications', 'insert')).toBe(true);
      expect(canAccessCloudTable('hr_career_applications', 'select')).toBe(false);
      expect(canAccessCloudTable('iam_companies', 'select')).toBe(false);
      expect(canAccessCloudTable('module_visibility_settings', 'select')).toBe(false);
      expect(canAccessCloudTable('employees', 'select')).toBe(false);

      const futureExp = btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 }))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      localStorage.setItem(
        'erp-supabase-auth',
        JSON.stringify({ access_token: `eyJhbGciOiJIUzI1NiJ9.${futureExp}.sig` })
      );
      expect(canAccessCloudTable('iam_companies', 'select')).toBe(true);
      expect(canAccessCloudTable('hr_career_applications', 'select')).toBe(true);
    }
  });

  it('normalizes system_users full_name/email and prevents duplicate email/username 409 conflicts', async () => {
    const clean = prepareSupabasePayload('system_users', {
      id: 'IAM-EMP-100',
      company_id: 'SAF',
      name: 'سارة محمد بركات',
      username: ' s.barakat.yaqoot ',
      email: ' S.Barakat.Yaqoot@kas.sa ',
      role: 'مبيعات استقدام',
      branch: 'الرياض',
      status: 'نشط',
    });
    expect(clean.full_name).toBe('سارة محمد بركات');
    expect(clean.email).toBe('s.barakat.yaqoot@kas.sa');
    expect(clean.username).toBe('s.barakat.yaqoot');
    expect('name' in clean).toBe(false);

    // Adding a second system_users record with a different id (e.g. IAM-...) for the same email reuses canonical id
    await realErpDataStore.addRecord('system_users', {
      id: 'KAS-EMP-018',
      company_id: 'YAQ',
      name: 'سارة بركات',
      username: 's.barakat.yaqoot',
      email: 's.barakat.yaqoot@kas.sa',
      role: 'مبيعات استقدام',
      branch: 'الرياض',
      status: 'نشط',
    });
    const afterSecondAdd = await realErpDataStore.addRecord('system_users', {
      id: 'IAM-EMP-018-99999',
      company_id: 'YAQ',
      name: 'سارة محمد مضوي بركات',
      username: 's.barakat.yaqoot',
      email: 'S.BARAKAT.YAQOOT@KAS.SA',
      role: 'مبيعات استقدام — ياقوت نجد',
      branch: 'الرياض',
      status: 'نشط',
    });

    const matchingEmailRows = afterSecondAdd.filter(
      (u: any) => String(u.email).toLowerCase() === 's.barakat.yaqoot@kas.sa'
    );
    expect(matchingEmailRows).toHaveLength(1);
    expect(matchingEmailRows[0].id).toBe('KAS-EMP-018');

    // mergeRemoteWithPendingLocal recognizes remote row with UUID id as matching local row with same email
    localStorage.setItem(
      'ALSULAIM_ERP_PENDING_V1_system_users',
      JSON.stringify(['KAS-EMP-018'])
    );
    const mergedWithRemoteUuid = mergeRemoteWithPendingLocal<any>(
      'system_users',
      [
        {
          id: '22222222-2222-4222-8222-222222222222',
          company_id: 'YAQ',
          full_name: 'سارة محمد مضوي بركات',
          username: 's.barakat.yaqoot',
          email: 's.barakat.yaqoot@kas.sa',
          role: 'مبيعات استقدام — ياقوت نجد',
          status: 'نشط',
        },
      ],
      'YAQ'
    );
    expect(mergedWithRemoteUuid).toHaveLength(1);
    expect(mergedWithRemoteUuid[0].id).toBe('22222222-2222-4222-8222-222222222222');
  });

  it('prepares movement_arrival_flights_matrix payloads cleanly with lossless JSONB payload snapshot', () => {
    const clean = prepareSupabasePayload('movement_arrival_flights_matrix', {
      id: 'arr-seed-01',
      company_id: 'DAR',
      arrival_date: '2026-12-22',
      day_label: 'Tue',
      arrival_time: '21:15',
      airport: 'الرياض',
      flight_number: 'SV 861',
      nationality: 'الفلبين',
      safir_count: 0,
      topaz_count: 0,
      yaqoot_count: 2,
      rowad_count: 2,
      total_count: 4,
      delegate_name: 'Mansour',
      delegate_email: 'm.rahman.driver@kas.sa',
      delegate_phone: '0540010064',
      alert_sent: false,
      alert_sent_at: '',
      reception_status: 'مجدولة',
      notes: '',
      created_at: '2026-12-22T12:00:00.000Z',
    });
    expect(clean.id).toBe('arr-seed-01');
    expect(clean.flight_number).toBe('SV 861');
    expect(clean.total_count).toBe(4);
    expect(clean.payload).toBeDefined();
  });
});

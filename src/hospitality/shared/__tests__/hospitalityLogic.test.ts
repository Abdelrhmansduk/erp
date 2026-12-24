import { describe, expect, it, vi } from 'vitest';
import { handleDeviceClaimAction } from '../../../../cloudflare/hospitality/worker.mjs';
import { buildAdminRpc, handleApproveDeviceClaim } from '../../../services/hospitalityGatewayServer.mjs';
import {
  DEVICE_ONLINE_WINDOW_MS,
  HOSP_CLIENT_MENU_CONFIG_SLIDE_ID,
  buildClaimQrPayload,
  buildPairingUrl,
  buildStationHoursWithMode,
  classifyHospError,
  extractClaimCode,
  extractCleanSchedule,
  extractClientMenuConfig,
  extractPairingCodeFromInput,
  extractPairingCodeFromUrl,
  filterAndSortClientCategories,
  filterAndSortClientItems,
  findNextCommonOpenSlot,
  formatClaimCode,
  formatPairingCode,
  getDeviceStatus,
  getStationOpenMode,
  hoursToText,
  hospErrorMessage,
  isStationOpen,
  isValidClaimCode,
  isValidPairingCode,
  mergeClientMenuConfigIntoPromoSlides,
  moveOrderableItem,
  normalizeClaimCode,
  normalizePairingCode,
  parseEmailList,
  parseHoursText,
  resolveInitialClientCategoryId,
  stripInternalPromoConfigSlides,
  suggestHospitalityCompanyCode,
  toDeviceInsert,
  validateDeviceDraft,
} from '../hospitalityLogic';
import {
  enqueueHospitalityAction,
  flushHospitalityOfflineQueue,
  listQueuedHospitalityActions,
} from '../hospOfflineQueue';
import {
  HOSP_CATALOG_GALLERY,
  HOSP_COMPANY_BRANDING,
  HOSP_MENU_ILLUSTRATIONS_PACK,
  getHospCompanyBranding,
  getHospCompanyShortLabel,
  registerDynamicHospCompanies,
} from '../HospIcons';
import {
  cycleSoundVolumeMode,
  getSoundVolumeMode,
  hospSounds,
  isContinuousAttentionRingActive,
  isSoundMuted,
  setSoundMuted,
  setSoundVolumeMode,
  startContinuousAttentionRing,
  stopContinuousAttentionRing,
} from '../soundEngine';
import { isDocumentFullscreen, toggleDocumentFullscreen } from '../fullscreen';
import {
  DELIVERY_LANGUAGES,
  DELIVERY_UI,
  translateGuestSeatLabel,
  translateItemOrModifier,
} from '../../delivery/deliveryI18n';

describe('pairing codes', () => {
  it('normalizes separators and case', () => {
    expect(normalizePairingCode(' abcd-efgh jkmn ')).toBe('ABCDEFGHJKMN');
  });

  it('accepts only 12 characters from the unambiguous alphabet', () => {
    expect(isValidPairingCode('ABCD-EFGH-JKMN')).toBe(true);
    expect(isValidPairingCode('ABCD-EFGH-JKM')).toBe(false);
    // O, 0, I, 1 and L are excluded to avoid misreading on tablets
    expect(isValidPairingCode('ABCD-EFGH-JKM0')).toBe(false);
    expect(isValidPairingCode('ABCD-EFGH-JKMO')).toBe(false);
    expect(isValidPairingCode('ABCD-EFGH-JKML')).toBe(false);
  });

  it('formats in groups of four', () => {
    expect(formatPairingCode('abcdefghjkmn')).toBe('ABCD-EFGH-JKMN');
  });

  it('builds and parses the pairing link for cafe.kas-erp.com', () => {
    const url = buildPairingUrl('abcd-efgh-jkmn');
    expect(url).toBe('https://cafe.kas-erp.com/?pair=ABCDEFGHJKMN');
    expect(extractPairingCodeFromUrl(url)).toBe('ABCDEFGHJKMN');
    expect(extractPairingCodeFromUrl('https://cafe.kas-erp.com/#pair=ABCDEFGHJKMN')).toBe('ABCDEFGHJKMN');
    expect(extractPairingCodeFromUrl('https://cafe.kas-erp.com/?pair=short')).toBeNull();
    expect(extractPairingCodeFromUrl('not a url')).toBeNull();
  });

  it('extracts pairing codes from pasted URLs, messages, or raw input', () => {
    expect(extractPairingCodeFromInput('https://cafe.kas-erp.com/?pair=ABCD-EFGH-JKMN')).toBe('ABCDEFGHJKMN');
    expect(extractPairingCodeFromInput('رابط ربط الآيباد: https://cafe.kas-erp.com/?pair=abcdefghjkmn')).toBe(
      'ABCDEFGHJKMN'
    );
    expect(extractPairingCodeFromInput(' abcd efgh jkmn ')).toBe('ABCDEFGHJKMN');
    expect(extractPairingCodeFromInput('invalid')).toBeNull();
  });

  it('formats, builds, and parses 6-character iPad self-claim QR payloads and codes', () => {
    expect(normalizeClaimCode(' abc-def ')).toBe('ABCDEF');
    expect(isValidClaimCode('ABC-DEF')).toBe(true);
    expect(isValidClaimCode('ABC-DE0')).toBe(false);
    expect(isValidClaimCode('ABC-DE')).toBe(false);
    expect(formatClaimCode('abcdef')).toBe('ABC-DEF');

    const qrPayload = buildClaimQrPayload('abc-def');
    expect(qrPayload).toBe('KAS-HOSP-IPAD:ABCDEF');
    expect(extractClaimCode(qrPayload)).toBe('ABCDEF');
    expect(extractClaimCode('https://kas-erp.com/?hosp_claim=ABC-DEF')).toBe('ABCDEF');
    expect(extractClaimCode('abc-def')).toBe('ABCDEF');
    expect(extractClaimCode('KAS-HOSP-IPAD:SHORT')).toBeNull();
  });
});

describe('device status', () => {
  const now = Date.parse('2026-12-14T10:00:00Z');

  it('prioritizes revoked over everything', () => {
    expect(getDeviceStatus({ revoked_at: '2026-12-14T09:00:00Z', paired_at: 'x', last_seen_at: new Date(now).toISOString() }, now)).toBe('revoked');
  });

  it('reports unpaired devices', () => {
    expect(getDeviceStatus({ revoked_at: null, paired_at: null, last_seen_at: null }, now)).toBe('unpaired');
  });

  it('uses the online window for last_seen_at', () => {
    const recent = new Date(now - DEVICE_ONLINE_WINDOW_MS + 1000).toISOString();
    const stale = new Date(now - DEVICE_ONLINE_WINDOW_MS - 1000).toISOString();
    expect(getDeviceStatus({ revoked_at: null, paired_at: recent, last_seen_at: recent }, now)).toBe('online');
    expect(getDeviceStatus({ revoked_at: null, paired_at: stale, last_seen_at: stale }, now)).toBe('offline');
  });
});

describe('device drafts', () => {
  it('requires a place for location and station tablets', () => {
    expect(validateDeviceDraft({ name: 'T1', role: 'location' })).not.toBeNull();
    expect(validateDeviceDraft({ name: 'T1', role: 'station' })).not.toBeNull();
    expect(validateDeviceDraft({ name: ' ', role: 'delivery' })).not.toBeNull();
    expect(validateDeviceDraft({ name: 'T1', role: 'delivery' })).toBeNull();
  });

  it('clears foreign keys that do not match the role (DB CHECK constraint)', () => {
    expect(toDeviceInsert({ company_id: 'SAF', name: ' Bar ', role: 'station', location_id: 'L', station_id: 'S' })).toEqual({
      company_id: 'SAF',
      name: 'Bar',
      role: 'station',
      location_id: null,
      station_id: 'S',
    });
    expect(toDeviceInsert({ company_id: 'SAF', name: 'D', role: 'delivery', location_id: 'L', station_id: 'S' })).toMatchObject({
      location_id: null,
      station_id: null,
    });
  });
});

describe('opening hours', () => {
  const hours = { sun: [['08:00', '17:00']] as Array<[string, string]>, fri: [] as Array<[string, string]> };

  it('evaluates in the company time zone (Asia/Riyadh, UTC+3)', () => {
    // Sunday 2026-12-13 07:30 UTC = 10:30 Riyadh -> open
    expect(isStationOpen(hours, new Date('2026-12-13T07:30:00Z'), 'Asia/Riyadh')).toBe(true);
    // Sunday 2026-12-13 14:30 UTC = 17:30 Riyadh -> closed
    expect(isStationOpen(hours, new Date('2026-12-13T14:30:00Z'), 'Asia/Riyadh')).toBe(false);
    // Friday -> closed
    expect(isStationOpen(hours, new Date('2026-12-18T07:30:00Z'), 'Asia/Riyadh')).toBe(false);
  });

  it('parses and prints the admin text format', () => {
    expect(parseHoursText('8:00-12:00, 13:00-17:00')).toEqual([
      ['08:00', '12:00'],
      ['13:00', '17:00'],
    ]);
    expect(parseHoursText('')).toEqual([]);
    expect(parseHoursText('8 to 5')).toBeNull();
    expect(parseHoursText('25:00-26:00')).toBeNull();
    expect(hoursToText([['08:00', '17:00']])).toBe('08:00-17:00');
    expect(parseHoursText('00:00-24:00')).toEqual([['00:00', '24:00']]);
  });

  it('supports 1-click force_open, force_closed, open_today, and restores saved schedule', () => {
    const fridayClosed = new Date('2026-12-18T15:30:00Z'); // Friday 18:30 Riyadh
    expect(isStationOpen(hours, fridayClosed, 'Asia/Riyadh')).toBe(false);

    const forcedOpen = buildStationHoursWithMode(hours, 'force_open', 'Asia/Riyadh', fridayClosed);
    expect(getStationOpenMode(forcedOpen)).toBe('force_open');
    expect(isStationOpen(forcedOpen, fridayClosed, 'Asia/Riyadh')).toBe(true);

    const forcedClosed = buildStationHoursWithMode(forcedOpen, 'force_closed', 'Asia/Riyadh', fridayClosed);
    expect(getStationOpenMode(forcedClosed)).toBe('force_closed');
    expect(isStationOpen(forcedClosed, fridayClosed, 'Asia/Riyadh')).toBe(false);

    const restored = buildStationHoursWithMode(forcedClosed, 'schedule', 'Asia/Riyadh', fridayClosed);
    expect(getStationOpenMode(restored)).toBe('schedule');
    expect(extractCleanSchedule(restored).sun).toEqual([['08:00', '17:00']]);
    expect(isStationOpen(restored, fridayClosed, 'Asia/Riyadh')).toBe(false);
  });

  it('finds the next common open slot when stations are currently closed', () => {
    // Sunday 2026-12-13 14:35 UTC = 17:35 Riyadh (closed after 17:00) -> next open Monday 08:00 Riyadh (05:00 UTC)
    const schedule = {
      sun: [['08:00', '17:00']] as Array<[string, string]>,
      mon: [['08:00', '17:00']] as Array<[string, string]>,
    };
    const nextSlot = findNextCommonOpenSlot(
      [{ id: 'bar-1', opening_hours: schedule }],
      ['bar-1'],
      'Asia/Riyadh',
      new Date('2026-12-13T14:35:00Z')
    );
    expect(nextSlot).not.toBeNull();
    expect(nextSlot!.hhmm).toBe('08:00');
    expect(nextSlot!.isTomorrowOrLater).toBe(true);
    expect(isStationOpen(schedule, nextSlot!.date, 'Asia/Riyadh')).toBe(true);
  });
});

describe('error classification', () => {
  it('maps database errors to user facing kinds', () => {
    expect(classifyHospError(new Error('hosp: device revoked or unknown'))).toBe('revoked');
    expect(classifyHospError({ message: 'hosp: pairing code expired or already used' })).toBe('pairing_invalid');
    expect(classifyHospError(new Error('hosp: device limit reached (20 of 20)'))).toBe('limit');
    expect(classifyHospError(new Error('hosp: station closed: البار'))).toBe('station_closed');
    expect(classifyHospError(new Error('hosp: item unavailable: حليب شوفان'))).toBe('item_unavailable');
    expect(classifyHospError(new Error('hosp: invalid modifiers for group الحجم'))).toBe('invalid_modifiers');
    expect(classifyHospError(new Error('hosp: order exceeds max_items_per_order (25)'))).toBe('order_limit');
    expect(classifyHospError(new Error('hosp: session limit reached'))).toBe('session_limit');
    expect(classifyHospError(new Error('hosp: rate limit exceeded'))).toBe('rate_limit');
    expect(classifyHospError(new Error('new row violates row-level security policy'))).toBe('forbidden');
    expect(classifyHospError(new Error('invalid_or_expired_jwt'))).toBe('session_expired');
    expect(classifyHospError(new Error('unauthorized_kas_session'))).toBe('session_expired');
    expect(classifyHospError(new Error('violates RESTRICT setting of foreign key constraint'))).toBe('open_orders');
    expect(classifyHospError(new TypeError('Failed to fetch'))).toBe('network');
  });
});

describe('manager email list', () => {
  it('splits, lowercases, validates and de-duplicates', () => {
    expect(parseEmailList('Host.SAF@kas.sa\nhost.saf@kas.sa, bad-email ; other@kas.sa')).toEqual(['host.saf@kas.sa', 'other@kas.sa']);
  });
});

describe('visual catalog, branding, sound mute & offline queue', () => {
  it('registers all 24 studio Saudi hospitality visuals and 6 company logos', () => {
    expect(HOSP_CATALOG_GALLERY).toHaveLength(24);
    expect(Object.keys(HOSP_COMPANY_BRANDING)).toEqual(
      expect.arrayContaining(['HOLDING', 'SAF', 'YAQ', 'TOP', 'KAS', 'DAR'])
    );
  });

  it('persists sound mute state safely', () => {
    setSoundMuted(true);
    expect(isSoundMuted()).toBe(true);
    setSoundMuted(false);
    expect(isSoundMuted()).toBe(false);
  });

  it('cycles kitchen loud alarm volume modes and fires kitchenOrderAlarm safely', () => {
    setSoundVolumeMode('kitchen_max');
    expect(getSoundVolumeMode()).toBe('kitchen_max');
    expect(cycleSoundVolumeMode('kitchen_max')).toBe('normal');
    expect(cycleSoundVolumeMode('normal')).toBe('loud');
    expect(cycleSoundVolumeMode('loud')).toBe('kitchen_max');
    expect(() => hospSounds.kitchenOrderAlarm()).not.toThrow();
  });

  it('starts and stops continuous KDS attention ringing cleanly', () => {
    stopContinuousAttentionRing();
    expect(isContinuousAttentionRingActive()).toBe(false);
    startContinuousAttentionRing();
    expect(isContinuousAttentionRingActive()).toBe(true);
    // Starting twice is idempotent
    startContinuousAttentionRing();
    expect(isContinuousAttentionRingActive()).toBe(true);
    stopContinuousAttentionRing();
    expect(isContinuousAttentionRingActive()).toBe(false);
  });

  it('toggles fullscreen with CSS viewport fallback in headless environments', async () => {
    expect(isDocumentFullscreen()).toBe(false);
    const entered = await toggleDocumentFullscreen();
    expect(entered).toBe(true);
    expect(isDocumentFullscreen()).toBe(true);
    const exited = await toggleDocumentFullscreen();
    expect(exited).toBe(false);
    expect(isDocumentFullscreen()).toBe(false);
  });

  it('provides 8 complete delivery runner languages with native item, modifier, and seat translations', () => {
    expect(DELIVERY_LANGUAGES.map(l => l.code)).toEqual(['ar', 'en', 'ur', 'hi', 'bn', 'tl', 'ne', 'am']);
    for (const lang of DELIVERY_LANGUAGES) {
      const ui = DELIVERY_UI[lang.code];
      expect(ui.title.length).toBeGreaterThan(3);
      expect(ui.deliverToOfficeBtn.length).toBeGreaterThan(2);
      expect(ui.services.water_refill.length).toBeGreaterThan(2);
    }
    expect(translateItemOrModifier('قهوة سعودية بالهيل والزعفران', null, 'ur').primary).toContain('سعودی');
    expect(translateItemOrModifier('بدون سكر', null, 'bn').primary).toContain('চিনি ছাড়া');
    expect(translateGuestSeatLabel('مقعد 4', 'hi')).toBe('सीट 4');
    expect(translateGuestSeatLabel('ضيف 2', 'tl')).toBe('Bisita 2');
  });

  it('queues actions offline, preserves them on network errors, and flushes sequentially on reconnect', async () => {
    await enqueueHospitalityAction({ action: 'create_order', n: 1 }, 'req-1');
    await enqueueHospitalityAction({ action: 'add_round', n: 2 }, 'req-2');
    expect((await listQueuedHospitalityActions()).length).toBeGreaterThanOrEqual(2);

    // Simulate still offline: nothing dropped
    const stillOffline = await flushHospitalityOfflineQueue(
      async () => {
        throw new Error('network: Failed to fetch');
      },
      err => String(err).includes('network')
    );
    expect(stillOffline.sent).toBe(0);
    expect(stillOffline.remaining).toBe(2);

    // Simulate back online: all queued mutations sent in FIFO order
    const sentOrder: number[] = [];
    const online = await flushHospitalityOfflineQueue(
      async payload => {
        sentOrder.push(Number(payload.n));
      },
      err => String(err).includes('network')
    );
    expect(online.sent).toBe(2);
    expect(online.remaining).toBe(0);
    expect(sentOrder).toEqual([1, 2]);
  });

  it('completes reverse iPad self-claim handshake (start_claim -> approve_device_claim -> poll_claim one-time exchange)', async () => {
    const kvRows = new Map<string, Record<string, unknown>>();
    const origFetch = globalThis.fetch;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || 'GET').toUpperCase();

      if (url.includes('/rest/v1/rpc/hosp_admin_issue_pairing_code')) {
        return new Response(
          JSON.stringify({ code: 'ABCDEFGHJKMN', expires_at: new Date(Date.now() + 600_000).toISOString() }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/rest/v1/erp_cloud_kv_store')) {
        if (method === 'POST') {
          const parsed = JSON.parse(String(init?.body || '{}'));
          const mapKey = `${parsed.company_id}::${parsed.key}`;
          if (kvRows.has(mapKey)) return new Response(JSON.stringify({ message: 'duplicate' }), { status: 409 });
          kvRows.set(mapKey, parsed.value);
          return new Response('', { status: 201 });
        }
        const u = new URL(url);
        const comp = (u.searchParams.get('company_id') || '').replace(/^eq\./, '');
        const key = decodeURIComponent((u.searchParams.get('key') || '').replace(/^eq\./, ''));
        const mapKey = `${comp}::${key}`;
        if (method === 'GET') {
          const found = kvRows.get(mapKey);
          return new Response(JSON.stringify(found ? [{ value: found }] : []), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (method === 'PATCH') {
          const parsed = JSON.parse(String(init?.body || '{}'));
          kvRows.set(mapKey, parsed.value);
          return new Response(null, { status: 204 });
        }
        if (method === 'DELETE') {
          kvRows.delete(mapKey);
          return new Response(null, { status: 204 });
        }
      }

      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    try {
      const secret = 'a'.repeat(64);
      const wrongSecret = 'b'.repeat(64);

      const started = await handleDeviceClaimAction(
        { action: 'start_claim', claimSecret: secret, appVersion: '0.2.0' },
        'https://mock.supabase.co',
        'svc-key'
      );
      expect(started?.status).toBe(200);
      const claimCode = String(started?.payload.data?.code || '');
      expect(isValidClaimCode(claimCode)).toBe(true);

      // Polling before approval returns waiting
      const waiting = await handleDeviceClaimAction(
        { action: 'poll_claim', code: claimCode, claimSecret: secret },
        'https://mock.supabase.co',
        'svc-key'
      );
      expect(waiting?.payload.data?.status).toBe('waiting');

      // Polling with wrong secret is rejected (403)
      const forbidden = await handleDeviceClaimAction(
        { action: 'poll_claim', code: claimCode, claimSecret: wrongSecret },
        'https://mock.supabase.co',
        'svc-key'
      );
      expect(forbidden?.status).toBe(403);

      // Admin approves the iPad claim code
      const approved = await handleApproveDeviceClaim(
        { deviceId: '11111111-2222-3333-4444-555555555555', claimCode },
        { p_actor_email: 'admin@kas.sa', p_actor_company: 'all' },
        'https://mock.supabase.co',
        'svc-key'
      );
      expect(approved.status).toBe(200);

      // Next poll delivers the 12-char pairing code and deletes the one-time KV entry
      const delivered = await handleDeviceClaimAction(
        { action: 'poll_claim', code: claimCode, claimSecret: secret },
        'https://mock.supabase.co',
        'svc-key'
      );
      expect(delivered?.payload.data).toEqual({
        status: 'approved',
        pairing_code: 'ABCDEFGHJKMN',
      });

      // Subsequent poll sees expired/consumed
      const afterConsume = await handleDeviceClaimAction(
        { action: 'poll_claim', code: claimCode, claimSecret: secret },
        'https://mock.supabase.co',
        'svc-key'
      );
      expect(afterConsume?.payload.data?.status).toBe('expired');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('dynamic hospitality companies & add/delete company gateway RPCs', () => {
  it('registers newly added companies dynamically across ERP tabs, KDS, and visitor tablets', () => {
    registerDynamicHospCompanies([
      {
        company_id: 'SRE',
        company_name_ar: 'شركة السليم العقارية',
        company_name_en: 'Al-Sulaim Real Estate',
        logo_url: 'https://cdn.kas-erp.com/logos/sre.webp',
      },
    ]);

    expect(getHospCompanyShortLabel('SRE', 'ar')).toBe('السليم العقارية');
    expect(getHospCompanyShortLabel('SRE', 'en')).toBe('Al-Sulaim Real');
    expect(getHospCompanyBranding('sre')).toEqual({
      nameAr: 'شركة السليم العقارية',
      nameEn: 'Al-Sulaim Real Estate',
      shortAr: 'السليم العقارية',
      logoUrl: 'https://cdn.kas-erp.com/logos/sre.webp',
    });

    // Also supports bootstrap root `companies` map from `hosp_device_bootstrap`
    registerDynamicHospCompanies({
      JED: {
        name_ar: 'فرع جدة الإقليمي',
        name_en: 'Jeddah Regional Branch',
        logo_url: null,
      },
    });
    expect(getHospCompanyShortLabel('JED', 'ar')).toBe('جدة الإقليمي');
    expect(getHospCompanyBranding('JED').logoUrl).toBe('/hospitality/logos/group-logo.png');
  });

  it('auto-suggests clean uppercase company codes from English or Arabic names', () => {
    expect(suggestHospitalityCompanyCode('Sulaim Real Estate', 'شركة السليم العقارية')).toBe('SRE');
    expect(suggestHospitalityCompanyCode('', 'شركة السليم العقارية')).toBe('SAC');
    expect(suggestHospitalityCompanyCode('Jeddah Logistics', '')).toBe('JEDLO');
  });

  it('formats Arabic hosp: validation exceptions cleanly without generic wrapper noise', () => {
    expect(hospErrorMessage(new Error('hosp: رمز الشركة (SRE) مسجل مسبقا في قسم الضيافة'))).toBe(
      'رمز الشركة (SRE) مسجل مسبقا في قسم الضيافة'
    );
  });

  it('builds create_company and delete_company admin RPC payloads securely', () => {
    const actor = { p_actor_email: 'admin@kas.sa', p_actor_company: 'HOLDING' };
    const created = buildAdminRpc(
      {
        action: 'create_company',
        companyId: ' sre ',
        companyNameAr: ' شركة السليم العقارية ',
        companyNameEn: 'Al-Sulaim Real Estate',
        maxDevices: 30,
        managerEmails: ['host.sre@kas.sa'],
        cloneFromCompanyId: 'saf',
        seedDefaultMenu: false,
        seedDefaultLocations: true,
      },
      actor
    );
    expect(created).toEqual({
      rpcName: 'hosp_admin_create_company',
      rpcArgs: {
        p_company_id: 'SRE',
        p_company_name_ar: 'شركة السليم العقارية',
        p_company_name_en: 'Al-Sulaim Real Estate',
        p_logo_url: null,
        p_welcome_title_ar: null,
        p_welcome_title_en: null,
        p_max_devices: 30,
        p_manager_emails: ['host.sre@kas.sa'],
        p_expense_account_code: null,
        p_clearing_account_code: null,
        p_default_cost_center_code: null,
        p_clone_from_company_id: 'SAF',
        p_seed_default_menu: false,
        p_seed_default_locations: true,
        ...actor,
      },
    });

    const invalid = buildAdminRpc({ action: 'create_company', companyId: 'SRE', companyNameAr: '   ' }, actor);
    expect(invalid.status).toBe(400);

    const deleted = buildAdminRpc({ action: 'delete_company', companyId: 'sre' }, actor);
    expect(deleted).toEqual({
      rpcName: 'hosp_admin_delete_company',
      rpcArgs: {
        p_company_id: 'SRE',
        ...actor,
      },
    });
  });
});

describe('menu reordering, client category visibility & menu illustrations pack', () => {
  it('registers all 6 editorial Menu vector illustrations', () => {
    expect(HOSP_MENU_ILLUSTRATIONS_PACK).toHaveLength(6);
    expect(HOSP_MENU_ILLUSTRATIONS_PACK.every(i => i.url.startsWith('/hospitality/illustrations/'))).toBe(true);
  });

  it('reorders categories, items, and modifiers up/down or by drag index with normalized sort_order', () => {
    const initial = [
      { id: 'c1', name_ar: 'قهوة ساخنة', sort_order: 10 },
      { id: 'c2', name_ar: 'مشروبات باردة', sort_order: 20 },
      { id: 'c3', name_ar: 'الشاي والأعشاب', sort_order: 30 },
    ];

    const movedDown = moveOrderableItem(initial, 'c1', 'down');
    expect(movedDown.map(c => [c.id, c.sort_order])).toEqual([
      ['c2', 0],
      ['c1', 1],
      ['c3', 2],
    ]);

    const draggedToTop = moveOrderableItem(movedDown, 'c3', 0);
    expect(draggedToTop.map(c => [c.id, c.sort_order])).toEqual([
      ['c3', 0],
      ['c2', 1],
      ['c1', 2],
    ]);
  });

  it('stores and extracts supervisor client category config inside promo_slides without leaking into visible promos', () => {
    const realPromo = {
      id: 'promo-1',
      badge_ar: 'ضيافة الأصالة',
      title_ar: 'القهوة السعودية الشقراء',
      placement: 'both' as const,
      is_active: true,
    };

    const merged = mergeClientMenuConfigIntoPromoSlides([realPromo], {
      hidden_category_names_ar: ['  المأكولات الخفيفة  '],
      hidden_category_ids: ['cat-food'],
      show_all_tab: false,
      default_category_name_ar: 'القهوة المختصة',
      location_allowed_categories: { 'loc-vip': ['cat-coffee', 'cat-sweets'] },
    });

    expect(merged).toHaveLength(2);
    expect(merged.some(s => s.id === HOSP_CLIENT_MENU_CONFIG_SLIDE_ID && s.is_active === false)).toBe(true);
    expect(stripInternalPromoConfigSlides(merged)).toEqual([realPromo]);

    const extracted = extractClientMenuConfig(merged);
    expect(extracted).toEqual({
      hidden_category_names_ar: ['المأكولات الخفيفة'],
      hidden_category_ids: ['cat-food'],
      show_all_tab: false,
      default_category_name_ar: 'القهوة المختصة',
      location_allowed_categories: { 'loc-vip': ['cat-coffee', 'cat-sweets'] },
    });

    // Resetting back to default removes the internal sentinel cleanly
    const resetSlides = mergeClientMenuConfigIntoPromoSlides(merged, {
      hidden_category_names_ar: [],
      hidden_category_ids: [],
      show_all_tab: true,
      default_category_name_ar: null,
      location_allowed_categories: {},
    });
    expect(resetSlides).toEqual([realPromo]);
  });

  it('filters and sorts client categories & items according to supervisor and per-location selections', () => {
    const cats = [
      { id: 'cat-sweets', name_ar: 'التمور والحلويات', sort_order: 2 },
      { id: 'cat-food', name_ar: 'المأكولات الخفيفة', sort_order: 1 },
      { id: 'cat-coffee', name_ar: 'القهوة المختصة', sort_order: 0 },
    ];
    const items = [
      { id: 'i-sandwich', category_id: 'cat-food', name_ar: 'ميني ساندوتش', sort_order: 0 },
      { id: 'i-latte', category_id: 'cat-coffee', name_ar: 'لاتيه', sort_order: 1 },
      { id: 'i-dallah', category_id: 'cat-coffee', name_ar: 'قهوة سعودية', sort_order: 0 },
      { id: 'i-dates', category_id: 'cat-sweets', name_ar: 'تمر خلاص', sort_order: 0 },
    ];

    const cfg = extractClientMenuConfig(
      mergeClientMenuConfigIntoPromoSlides([], {
        hidden_category_names_ar: ['المأكولات الخفيفة'],
        show_all_tab: false,
        default_category_name_ar: 'التمور والحلويات',
        location_allowed_categories: { 'loc-coffee-only': ['cat-coffee'] },
      })
    );

    const visibleCompanyWide = filterAndSortClientCategories(cats, cfg, 'loc-general');
    expect(visibleCompanyWide.map(c => c.id)).toEqual(['cat-coffee', 'cat-sweets']);

    const visibleItems = filterAndSortClientItems(items, visibleCompanyWide);
    expect(visibleItems.map(i => i.id)).toEqual(['i-dallah', 'i-latte', 'i-dates']);

    // Supervisor default category honored
    expect(resolveInitialClientCategoryId(visibleCompanyWide, cfg)).toBe('cat-sweets');

    // Location with coffee-only override hides sweets and falls back to first visible category ('cat-coffee')
    const visibleCoffeeOnly = filterAndSortClientCategories(cats, cfg, 'loc-coffee-only');
    expect(visibleCoffeeOnly.map(c => c.id)).toEqual(['cat-coffee']);
    expect(resolveInitialClientCategoryId(visibleCoffeeOnly, cfg)).toBe('cat-coffee');
  });
});

describe('persistent tablet barcode & zero-disconnect session storage', () => {
  it('defaults issue_pairing_code to permanent non-rotating mode (p_force_rotate = false)', () => {
    const devUuid = '11111111-2222-4333-8444-555555555555';
    const defaultRpc = buildAdminRpc(
      { action: 'issue_pairing_code', deviceId: devUuid },
      { p_actor_email: 'a.salif.dev@kas.sa', p_actor_company: 'ALL' }
    );
    expect(defaultRpc.rpcName).toBe('hosp_admin_issue_pairing_code');
    expect(defaultRpc.rpcArgs?.p_force_rotate).toBe(false);

    const rotatedRpc = buildAdminRpc(
      { action: 'issue_pairing_code', deviceId: devUuid, forceRotate: true },
      { p_actor_email: 'a.salif.dev@kas.sa', p_actor_company: 'ALL' }
    );
    expect(rotatedRpc.rpcArgs?.p_force_rotate).toBe(true);
  });

  it('recovers tablet device_token and permanent_code from persistent cookie if localStorage is evicted', async () => {
    const { pairDevice, readDeviceToken, readSavedPairingCode, forgetDevice } = await import(
      '../deviceClient'
    );
    forgetDevice();

    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            device_token: 'tok_persistent_tablet_session_1234567890abcdef',
            permanent_code: 'ABCD2345JKMN',
            device: { id: 'dev-1', name: 'آيباد الاستقبال', role: 'location', company_id: 'SAF' },
            company: {
              company_id: 'SAF',
              enabled: true,
              languages: ['ar'],
              idle_seconds: 60,
              session_idle_minutes: 30,
              max_items_per_order: 10,
              max_items_per_session: 30,
              timezone: 'Asia/Riyadh',
            },
            location: { id: 'loc-1', name: 'مكتب الاستقبال', kind: 'reception', archived: false },
            station: null,
            topics: { company: 'hosp:c:saf', location: 'hosp:l:loc1' },
            menu: { categories: [], items: [], stations: [] },
            server_time: new Date().toISOString(),
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', mockFetch);

    await pairDevice('ABCD-2345-JKMN');
    expect(readDeviceToken()).toBe('tok_persistent_tablet_session_1234567890abcdef');
    expect(readSavedPairingCode()).toBe('ABCD2345JKMN');

    // Simulate Safari ITP evicting localStorage completely
    localStorage.clear();
    expect(readDeviceToken()).toBe('tok_persistent_tablet_session_1234567890abcdef');
    expect(readSavedPairingCode()).toBe('ABCD2345JKMN');

    forgetDevice();
    vi.unstubAllGlobals();
  });

  it('initializes Hospitality & Client PWA background engine, toggles background mode, and generates launcher downloads', async () => {
    const bg = await import('../hospBackgroundEngine');
    bg.initHospitalityBackgroundAndPwa();
    const initial = bg.getHospitalityBackgroundState();
    expect(initial.backgroundModeEnabled).toBe(true);

    const disabled = await bg.setHospitalityBackgroundMode(false, 'تطبيق العميل');
    expect(disabled.backgroundModeEnabled).toBe(false);

    const reEnabled = await bg.setHospitalityBackgroundMode(true, 'تطبيق الضيافة');
    expect(reEnabled.backgroundModeEnabled).toBe(true);

    // Verify app badge sync does not throw when API is absent in jsdom
    expect(() => bg.syncHospitalityAppBadge(3)).not.toThrow();
    expect(() => bg.syncHospitalityAppBadge(0)).not.toThrow();
  });

  it('builds and adopts same-pairing URLs (?pair= + #dt=) so Kitchen and Hospitality app downloads preserve the active pairing', async () => {
    const dc = await import('../deviceClient');
    dc.forgetDevice();

    const sampleToken = 'tok_kitchen_same_pairing_1234567890abcdef123456';
    const sampleCode = 'KDS23456JKMN';
    const adopted = dc.adoptPairingCredentialsFromUrl(
      `https://cafe.kas-erp.com/?pair=${sampleCode}&install=1#dt=${sampleToken}`
    );

    expect(adopted.adoptedToken).toBe(sampleToken);
    expect(adopted.pairCode).toBe(sampleCode);
    expect(dc.readDeviceToken()).toBe(sampleToken);
    expect(dc.readSavedPairingCode()).toBe(sampleCode);

    const sameUrlWithModal = dc.buildSamePairingAppUrl({ includeInstallModal: true });
    expect(sameUrlWithModal).toContain(`pair=${sampleCode}`);
    expect(sameUrlWithModal).toContain('install=1');
    expect(sameUrlWithModal).toContain(`#dt=${sampleToken}`);

    const sameUrlDirect = dc.buildSamePairingAppUrl({ includeInstallModal: false });
    expect(sameUrlDirect).toContain(`pair=${sampleCode}`);
    expect(sameUrlDirect).not.toContain('install=1');
    expect(sameUrlDirect).toContain(`#dt=${sampleToken}`);

    const sameUrlApk = dc.buildSamePairingAppUrl({
      includeInstallModal: true,
      includeApkAutoDownload: true,
    });
    expect(sameUrlApk).toContain('apk=1');

    const bg = await import('../hospBackgroundEngine');
    const deepLink = bg.buildAndroidApkDeepLink();
    expect(deepLink).toContain('kashosp://pair?');
    expect(deepLink).toContain(`code=${sampleCode}`);
    expect(deepLink).toContain(`dt=${sampleToken}`);

    dc.forgetDevice();
  });

  it('registers and claims same-pairing Android APK handoff on the Edge gateway by client IP', async () => {
    const kvStore = new Map<string, Record<string, unknown>>();
    const origFetch = globalThis.fetch;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || 'GET').toUpperCase();

      if (url.includes('/rest/v1/rpc/hosp_device_heartbeat')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes('/rest/v1/erp_cloud_kv_store')) {
        if (method === 'POST') {
          const parsed = JSON.parse(String(init?.body || '{}'));
          kvStore.set(`${parsed.company_id}::${parsed.key}`, parsed.value);
          return new Response('', { status: 201 });
        }
        const u = new URL(url);
        const comp = (u.searchParams.get('company_id') || '').replace(/^eq\./, '');
        const key = decodeURIComponent((u.searchParams.get('key') || '').replace(/^eq\./, ''));
        const mapKey = `${comp}::${key}`;
        if (method === 'GET') {
          const found = kvStore.get(mapKey);
          return new Response(JSON.stringify(found ? [{ value: found }] : []), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (method === 'DELETE') {
          kvStore.delete(mapKey);
          return new Response(null, { status: 204 });
        }
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    try {
      const reg = await handleDeviceClaimAction(
        {
          action: 'register_apk_handoff',
          token: 'tok_live_kitchen_apk_handoff_1234567890abcdef',
          code: 'ABCD2345JKMN',
          targetLabel: 'المطبخ الرئيسي الموحّد',
        },
        'https://mock.supabase.co',
        'svc-key',
        '203.0.113.42'
      );
      expect(reg?.status).toBe(200);
      expect(reg?.payload.ok).toBe(true);

      const claimed = await handleDeviceClaimAction(
        { action: 'claim_apk_handoff' },
        'https://mock.supabase.co',
        'svc-key',
        '203.0.113.42'
      );
      expect(claimed?.status).toBe(200);
      expect(claimed?.payload.data?.status).toBe('ready');
      expect(claimed?.payload.data?.device_token).toBe('tok_live_kitchen_apk_handoff_1234567890abcdef');
      expect(claimed?.payload.data?.pairing_code).toBe('ABCD2345JKMN');

      const otherIp = await handleDeviceClaimAction(
        { action: 'claim_apk_handoff' },
        'https://mock.supabase.co',
        'svc-key',
        '198.51.100.99'
      );
      expect(otherIp?.payload.data?.status).toBe('none');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

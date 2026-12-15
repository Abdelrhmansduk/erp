import { describe, expect, it } from 'vitest';
import {
  formatDurationBetweenAr,
  formatHospitalityTimestamp,
  formatRelativeAgeAr,
} from '../hospitalityDateTime';
import { buildAdminRpc } from '../../../services/hospitalityGatewayServer.mjs';

describe('hospitalityDateTime detailed dual-calendar timestamps', () => {
  it('formats valid ISO dates with Gregorian weekday, Umm al-Qura Hijri date, and seconds', () => {
    const res = formatHospitalityTimestamp('2026-12-15T13:58:12.000Z', 'Asia/Riyadh');
    expect(res.valid).toBe(true);
    expect(res.gregorianShort).toBe('2026-12-15');
    expect(res.gregorianFull).toContain('2026');
    expect(res.hijriDate).toContain('هـ');
    expect(res.timeWithSeconds).toMatch(/58:12/);
    expect(res.exportStamp).toContain('2026-12-15 16:58:12');
  });

  it('handles empty or invalid timestamps safely', () => {
    expect(formatHospitalityTimestamp(null).valid).toBe(false);
    expect(formatHospitalityTimestamp('').gregorianFull).toBe('-');
  });

  it('computes exact Arabic stage durations and relative ages', () => {
    expect(formatDurationBetweenAr('2026-12-15T10:00:00Z', '2026-12-15T10:03:25Z')).toBe('3 د 25 ث');
    expect(formatDurationBetweenAr('2026-12-15T10:00:00Z', '2026-12-15T10:00:42Z')).toBe('42 ث');
    const base = Date.parse('2026-12-15T10:10:00Z');
    expect(formatRelativeAgeAr('2026-12-15T10:05:00Z', base)).toBe('منذ 5 د');
  });
});

describe('hospitalityGatewayServer new admin delete, recipe, and clone RPC routing', () => {
  const actor = { p_actor_email: 'khalid@kas.sa', p_actor_company: 'HOLDING' };
  const uuid1 = '11111111-1111-4111-8111-111111111111';
  const uuid2 = '22222222-2222-4222-8222-222222222222';

  it('routes delete_orders, delete_devices, reassign_and_delete, delete_draft_posting, seed_default_ingredients, and clone_company_catalog', () => {
    expect(
      buildAdminRpc({ action: 'delete_orders', companyId: 'top', mode: 'selected', orderIds: [uuid1] }, actor)
    ).toEqual({
      rpcName: 'hosp_admin_delete_orders',
      rpcArgs: {
        p_company_id: 'TOP',
        p_mode: 'selected',
        p_order_ids: [uuid1],
        p_before_date: null,
        ...actor,
      },
    });

    expect(buildAdminRpc({ action: 'delete_devices', companyId: 'saf', mode: 'purge_revoked' }, actor)).toEqual({
      rpcName: 'hosp_admin_delete_devices',
      rpcArgs: {
        p_company_id: 'SAF',
        p_mode: 'purge_revoked',
        p_device_ids: null,
        ...actor,
      },
    });

    expect(
      buildAdminRpc(
        { action: 'reassign_and_delete', companyId: 'top', entity: 'station', sourceId: uuid1, targetId: uuid2 },
        actor
      )
    ).toEqual({
      rpcName: 'hosp_admin_reassign_and_delete',
      rpcArgs: {
        p_company_id: 'TOP',
        p_entity: 'station',
        p_source_id: uuid1,
        p_target_id: uuid2,
        ...actor,
      },
    });

    expect(buildAdminRpc({ action: 'delete_draft_posting', postingId: uuid1 }, actor)).toEqual({
      rpcName: 'hosp_admin_delete_draft_posting',
      rpcArgs: {
        p_posting_id: uuid1,
        ...actor,
      },
    });

    expect(buildAdminRpc({ action: 'seed_default_ingredients', companyId: 'kas', overwrite: true }, actor)).toEqual({
      rpcName: 'hosp_admin_seed_default_ingredients',
      rpcArgs: {
        p_company_id: 'KAS',
        p_overwrite: true,
        ...actor,
      },
    });

    expect(
      buildAdminRpc(
        { action: 'clone_company_catalog', sourceCompanyId: 'saf', companyId: 'yaq', overwritePrices: true },
        actor
      )
    ).toEqual({
      rpcName: 'hosp_admin_clone_company_catalog',
      rpcArgs: {
        p_source_company_id: 'SAF',
        p_target_company_id: 'YAQ',
        p_include_menu: true,
        p_include_ingredients: true,
        p_include_promos: true,
        p_overwrite_prices: true,
        ...actor,
      },
    });
  });
});

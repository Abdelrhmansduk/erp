import { describe, it, expect, beforeEach } from 'vitest';
import {
  normalizeSaudiPhoneDigits,
  lookupClientByPhoneOrId,
  saveFormDraft,
  loadFormDraft,
  clearFormDraft,
  recordRecentWorkedEntity,
  getRecentWorkedRecords,
  computeEmployeeActionsNow,
  getTodayQuickPulse,
  setTodayQuickPulse,
  isGoogleBindingPromptSnoozed,
  snoozeGoogleBindingPrompt,
  getUsualHospitalityPreference,
  saveUsualHospitalityPreference,
} from '../employeeExperienceEngine';
import { encryptStoragePayload } from '../../utils/securitySanitizers';
import type { UserProfile } from '../authService';

const SAF_RECRUITMENT_USER: UserProfile = {
  id: 'EMP-SAF-01',
  email: 'a.salif.dev@kas.sa',
  username: 'a.salif.dev',
  full_name: 'أحمد صالح',
  role: 'مدير النظام',
  company_id: 'SAF',
  department_id: 'executive',
  branch: 'الفرع الرئيسي - الرياض',
};

const YAQ_SALES_USER: UserProfile = {
  id: 'EMP-YAQ-18',
  email: 's.barakat.yaqoot@kas.sa',
  username: 's.barakat.yaqoot',
  full_name: 'سارة بركات',
  role: 'مبيعات استقدام',
  company_id: 'YAQ',
  department_id: 'recruitment',
  branch: 'فرع الرياض',
};

describe('employeeExperienceEngine (8 Employee UX Accelerators)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('normalizes Saudi mobile numbers across +966, 00966, 5xxxxxxxx, and 05xxxxxxxx formats', () => {
    expect(normalizeSaudiPhoneDigits('+966 55 123 4567')).toBe('0551234567');
    expect(normalizeSaudiPhoneDigits('00966509876543')).toBe('0509876543');
    expect(normalizeSaudiPhoneDigits('541112233')).toBe('0541112233');
    expect(normalizeSaudiPhoneDigits('056-778-8990')).toBe('0567788990');
  });

  it('autofills client details by phone and strictly enforces multi-company isolation', () => {
    localStorage.setItem(
      'ALSULAIM_ERP_DB_V1_clients',
      encryptStoragePayload(
        JSON.stringify([
          {
            id: 'CLI-1',
            company_id: 'SAF',
            name: 'سلطان بن عبدالعزيز المقرن',
            phone: '0551234567',
            national_id: '1034567890',
            city: 'الرياض',
            branch: 'الفرع الرئيسي - الرياض',
          },
          {
            id: 'CLI-2',
            company_id: 'KAS',
            name: 'عميل كاس التجاري المستقل',
            phone: '0509998877',
            national_id: '7001122334',
            city: 'جدة',
          },
        ])
      )
    );

    // SAF executive finds SAF client via +966 format
    const safMatch = lookupClientByPhoneOrId('+966551234567', SAF_RECRUITMENT_USER);
    expect(safMatch).not.toBeNull();
    expect(safMatch?.name).toBe('سلطان بن عبدالعزيز المقرن');
    expect(safMatch?.nationalId).toBe('1034567890');
    expect(safMatch?.city).toBe('الرياض');

    // YAQ non-admin sales user MUST NOT see SAF or KAS client records
    expect(lookupClientByPhoneOrId('0551234567', YAQ_SALES_USER)).toBeNull();
    expect(lookupClientByPhoneOrId('0509998877', YAQ_SALES_USER)).toBeNull();
  });

  it('saves, loads, and clears encrypted form drafts per user, tab, and modal title', () => {
    saveFormDraft(
      'orders',
      'إضافة طلب جديد',
      { client_name: 'فاطمة الشمري', client_phone: '0541122334', empty_field: '   ' },
      SAF_RECRUITMENT_USER
    );

    const draft = loadFormDraft('orders', 'إضافة طلب جديد', SAF_RECRUITMENT_USER);
    expect(draft).not.toBeNull();
    expect(draft?.fields.client_name).toBe('فاطمة الشمري');
    expect(draft?.fields.client_phone).toBe('0541122334');
    expect(draft?.fields.empty_field).toBeUndefined();

    // Isolated from other users
    expect(loadFormDraft('orders', 'إضافة طلب جديد', YAQ_SALES_USER)).toBeNull();

    clearFormDraft('orders', 'إضافة طلب جديد', SAF_RECRUITMENT_USER);
    expect(loadFormDraft('orders', 'إضافة طلب جديد', SAF_RECRUITMENT_USER)).toBeNull();
  });

  it('records recent worked-on records and hospitality/pulse preferences cleanly', () => {
    recordRecentWorkedEntity(
      {
        id: 'ORD-2026-019',
        entityType: 'order',
        title: 'طلب حجز #ORD-2026-019',
        subtitle: 'سلطان المقرن',
        href: 'orders',
        companyId: 'SAF',
      },
      SAF_RECRUITMENT_USER
    );
    const recents = getRecentWorkedRecords(SAF_RECRUITMENT_USER);
    expect(recents).toHaveLength(1);
    expect(recents[0].id).toBe('ORD-2026-019');

    setTodayQuickPulse('high_focus', SAF_RECRUITMENT_USER);
    expect(getTodayQuickPulse(SAF_RECRUITMENT_USER)).toBe('high_focus');

    expect(isGoogleBindingPromptSnoozed('s.barakat.yaqoot@kas.sa')).toBe(false);
    snoozeGoogleBindingPrompt('s.barakat.yaqoot@kas.sa', 14);
    expect(isGoogleBindingPromptSnoozed('s.barakat.yaqoot@kas.sa')).toBe(true);

    saveUsualHospitalityPreference(
      { presetId: 'saudi_coffee', labelAr: 'قهوة سعودية بالهيل', locationName: 'مكتب المبيعات' },
      SAF_RECRUITMENT_USER
    );
    expect(getUsualHospitalityPreference(SAF_RECRUITMENT_USER)?.presetId).toBe('saudi_coffee');
  });

  it('computes live role-aware My Tasks Now items for SLA orders and scheduled arrival flights', () => {
    localStorage.setItem(
      'ALSULAIM_ERP_DB_V1_orders',
      encryptStoragePayload(
        JSON.stringify([
          {
            id: 'ORD-2026-001',
            company_id: 'SAF',
            client_name: 'خالد الحربي',
            status: 'جديد',
            timer_status: 'متأخر',
          },
        ])
      )
    );
    localStorage.setItem(
      'ALSULAIM_ERP_DB_V1_movement_arrival_flights_matrix',
      encryptStoragePayload(
        JSON.stringify([
          {
            id: 'arr-01',
            company_id: 'DAR',
            arrival_date: '2099-01-01',
            flight_number: 'SV 861',
            reception_status: 'مجدولة',
          },
        ])
      )
    );

    const actions = computeEmployeeActionsNow(SAF_RECRUITMENT_USER);
    expect(actions.some((a) => a.category === 'sla_orders' && a.count === 1)).toBe(true);
    expect(actions.some((a) => a.category === 'today_flights' && a.count === 1)).toBe(true);
  });
});

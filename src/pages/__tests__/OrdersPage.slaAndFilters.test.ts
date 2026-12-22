import { describe, expect, it } from 'vitest';
import {
  evaluateOrderSla,
  generateNextOrderId,
  getMappedOrderFilter,
  matchesOrderFilter,
  type OrderRecord,
} from '../OrdersPage';

function makeOrder(overrides: Partial<OrderRecord> = {}): OrderRecord {
  return {
    id: 'ORD-2026-001',
    company_id: 'SAF',
    client_name: 'أحمد السالم',
    client_phone: '+966501234567',
    maid_name: 'حسب المواصفات المختارة',
    nationality: 'الفلبين',
    passport_number: 'PENDING',
    request_type: 'حسب المواصفات',
    status: 'جديد',
    timer_status: 'عادي',
    deadline: '24 ساعة',
    contract_status: 'بدون عقد',
    branch: 'فرع الرياض الرئيسي',
    created_at: '2026-12-22T10:00:00.000Z',
    ...overrides,
  };
}

describe('OrdersPage filters, collision-free IDs, and live SLA evaluation', () => {
  it('maps contact-requests and in-progress-orders tabs without hiding valid orders', () => {
    expect(getMappedOrderFilter('in-progress-orders')).toBe('in_progress');
    expect(getMappedOrderFilter('contact-requests')).toBe('contact');

    const nowMs = Date.parse('2026-12-22T12:00:00.000Z');
    const inProgressOrder = makeOrder({ id: 'ORD-2026-010', status: 'تحت الإجراء' });
    const newOrder = makeOrder({ id: 'ORD-2026-011', status: 'جديد' });
    const contractedOrder = makeOrder({
      id: 'ORD-2026-012',
      status: 'تم التعاقد',
      contract_status: 'تم التعاقد',
    });

    expect(
      matchesOrderFilter(inProgressOrder, 'in_progress', evaluateOrderSla(inProgressOrder, nowMs))
    ).toBe(true);
    expect(
      matchesOrderFilter(newOrder, 'in_progress', evaluateOrderSla(newOrder, nowMs))
    ).toBe(false);

    expect(
      matchesOrderFilter(newOrder, 'contact', evaluateOrderSla(newOrder, nowMs))
    ).toBe(true);
    expect(
      matchesOrderFilter(contractedOrder, 'contact', evaluateOrderSla(contractedOrder, nowMs))
    ).toBe(false);
  });

  it('generates collision-free sequential order IDs even after earlier orders are deleted', () => {
    // Suppose ORD-2026-001 was deleted, leaving 2 records: 002 and 003
    const remaining = [{ id: 'ORD-2026-002' }, { id: 'ORD-2026-003' }];
    const nextId = generateNextOrderId(remaining, 2026);
    expect(nextId).toBe('ORD-2026-004');
  });

  it('computes live SLA countdown and transitions from normal to critical and expired', () => {
    const order = makeOrder({
      created_at: '2026-12-22T00:00:00.000Z',
      deadline: '24 ساعة',
    });

    // 2 hours elapsed -> 22 hours left -> normal
    const early = evaluateOrderSla(order, Date.parse('2026-12-22T02:00:00.000Z'));
    expect(early.timerStatus).toBe('عادي');
    expect(early.isBreachedOrCritical).toBe(false);
    expect(early.displayLabel).toContain('متبقي');

    // 22 hours elapsed -> 2 hours left (<= 4h threshold) -> critical
    const critical = evaluateOrderSla(order, Date.parse('2026-12-22T22:00:00.000Z'));
    expect(critical.timerStatus).toBe('حرج');
    expect(critical.isBreachedOrCritical).toBe(true);

    // 26 hours elapsed -> 2 hours overdue -> expired
    const expired = evaluateOrderSla(order, Date.parse('2026-12-23T02:00:00.000Z'));
    expect(expired.timerStatus).toBe('منتهي');
    expect(expired.isBreachedOrCritical).toBe(true);
    expect(expired.displayLabel).toContain('منتهي منذ');

    // Once contracted, SLA breach is cleared
    const contracted = evaluateOrderSla(
      { ...order, status: 'تم التعاقد', contract_status: 'تم التعاقد' },
      Date.parse('2026-12-25T00:00:00.000Z')
    );
    expect(contracted.timerStatus).toBe('عادي');
    expect(contracted.isBreachedOrCritical).toBe(false);
  });
});

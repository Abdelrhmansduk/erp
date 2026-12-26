import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CorporateEmailExchangeHub } from '../../components/common/CorporateEmailExchangeHub';
import { isHrDocumentSection } from '../../components/hr/ReemHrDocumentSignatureBlock';
import { isHrSharePayload, shareViaEmail } from '../quickShareService';
import { authService } from '../authService';

describe('Employee Email Sender Identity Isolation (Never Hijack with HR@kas.sa)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('does not misclassify Musaned, Shelter, Recruitment, or Sales records as HR@kas.sa documents', () => {
    expect(isHrDocumentSection('musaned', 'عقود استقدام مساند')).toBe(false);
    expect(isHrDocumentSection('shelter', 'سكن العمالة والإيواء')).toBe(false);
    expect(isHrDocumentSection('recruitment', 'مرشح جديد')).toBe(false);
    expect(isHrDocumentSection('sales_invoices', 'فواتير المبيعات')).toBe(false);

    expect(isHrSharePayload({ title: 'عقد مساند موثق', moduleName: 'musaned_contracts' })).toBe(
      false
    );
    expect(isHrSharePayload({ title: 'ملف نزيلة إيواء', moduleName: 'shelter_workers' })).toBe(
      false
    );

    // Genuine HR modules remain true
    expect(isHrDocumentSection('employees', 'سجل الموظفين')).toBe(true);
    expect(isHrDocumentSection('payroll', 'مسير الرواتب')).toBe(true);
    expect(isHrSharePayload({ title: 'شهادة تعريف بالراتب', department: 'hr' })).toBe(true);
  });

  it('sends from newly added employee own @kas.sa identity in CorporateEmailExchangeHub (internal & external) instead of HR@kas.sa', async () => {
    vi.spyOn(authService, 'getCurrentUser').mockReturnValue({
      id: 'EMP-TOP-001',
      email: 'ahmed.topaz@kas.sa',
      full_name: 'احمد توباز',
      role: 'أخصائي خدمة عملاء',
      company_id: 'TOP',
      department_id: 'recruitment',
      branch: 'الفرع الرئيسي - الرياض',
    } as any);

    const capturedBodies: any[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/api/hr-email-send') && init?.method === 'POST') {
        capturedBodies.push(JSON.parse(String(init.body || '{}')));
        return new Response(
          JSON.stringify({ ok: true, provider: 'resend', messageId: 're-emp-101' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('[]', { status: 200 });
    }) as typeof fetch;

    const { container } = render(
      React.createElement(CorporateEmailExchangeHub, { companyId: 'TOP' })
    );

    // Verified sender envelope immediately reflects ahmed.topaz@kas-erp.com (NOT hr@kas-erp.com)
    expect(screen.getAllByText('ahmed.topaz@kas-erp.com').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('ahmed.topaz@kas.sa').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('hr@kas-erp.com')).toBeNull();

    // Select a colleague checkbox for internal email
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBeGreaterThan(0);
    fireEvent.click(checkboxes[0]);

    const subjectInput = screen.getByPlaceholderText(/تنسيق مطابقة عقود الشهر الحالي/i);
    const bodyTextarea = container.querySelector('textarea')!;

    fireEvent.change(subjectInput, { target: { value: 'متابعة ملف استقدام' } });
    fireEvent.change(bodyTextarea, { target: { value: 'يرجى مراجعة العقد المرفق.' } });

    const formEl = container.querySelector('form')!;
    fireEvent.submit(formEl);

    await waitFor(() => {
      expect(capturedBodies.length).toBeGreaterThanOrEqual(1);
    });

    expect(capturedBodies[0].senderEmail).toBe('ahmed.topaz@kas.sa');
    expect(capturedBodies[0].senderEmail.toLowerCase()).not.toBe('hr@kas.sa');
    expect(capturedBodies[0].mailScope).toBe('internal_employees');
    expect(capturedBodies[0].skipHrSignature).toBe(true);
  });

  it('dispatches shareViaEmail using logged-in non-HR employee own email rather than HR@kas.sa', async () => {
    vi.spyOn(authService, 'getCurrentUser').mockReturnValue({
      id: 'KAS-EMP-039',
      email: 'a.alkinani.acc@kas.sa',
      full_name: 'اكرم محمد الكناني',
      role: 'محاسب استقدام',
      company_id: 'SAF',
      department_id: 'finance',
      branch: 'الفرع الرئيسي - الرياض',
    } as any);

    const capturedBodies: any[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/api/hr-email-send') && init?.method === 'POST') {
        capturedBodies.push(JSON.parse(String(init.body || '{}')));
        return new Response(
          JSON.stringify({ ok: true, provider: 'resend', messageId: 're-fin-202' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    shareViaEmail({
      title: 'مطابقة دفعة عقد مساند',
      recipientEmail: 'partner@external-client.com',
      recipientName: 'شركة الشريك الخارجي',
      moduleName: 'musaned_contracts',
      entityCode: 'SAF',
    });

    await waitFor(() => {
      expect(capturedBodies).toHaveLength(1);
    });

    expect(capturedBodies[0].senderEmail).toBe('a.alkinani.acc@kas.sa');
    expect(capturedBodies[0].mailScope).toBe('outbound_external');
    expect(capturedBodies[0].skipHrSignature).toBe(true);
  });
});

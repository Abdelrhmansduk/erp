import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  HrEmployeesCardsAndTableWorkspace,
  isEmployeeProfileIncomplete,
} from '../HrEmployeesCardsAndTableWorkspace';
import type { EmployeeRecord } from '../../../pages/HRPage';
import { COMPANIES_LIST } from '../../../contexts/CompanyContext';

const SAMPLE_EMPLOYEES: EmployeeRecord[] = [
  {
    id: 'EMP-YAQ-001',
    company_id: 'YAQ',
    employee_code: 'EMP-YAQ-001',
    name: 'عبدالله فتحي حجار',
    national_id: '2448148518',
    email: 'a.hajjar.yaqoot@kas.sa',
    job_title: 'أخصائي خدمة عملاء',
    department: 'خدمة العملاء (CRM)',
    branch: 'الفرع الرئيسي - الرياض',
    hire_date: '2026-12-21',
    salary: 8000,
    status: 'نشط',
  },
  {
    id: 'KAS-EMP-027',
    company_id: 'SAF',
    employee_code: 'KAS-EMP-027',
    name: 'اسلام احمد عرفه محمود',
    national_id: '',
    email: 'i.mahmoud.followup@kas.sa',
    job_title: 'متابعة المكاتب الخارجية',
    department: 'قسم التوظيف والسير الذاتية والوكلاء',
    branch: 'المقر الرئيسي للمجموعة - الرياض',
    hire_date: '2026-12-05',
    salary: 0,
    status: 'نشط',
  },
];

describe('HrEmployeesCardsAndTableWorkspace', () => {
  it('classifies complete vs incomplete employee profiles accurately', () => {
    expect(isEmployeeProfileIncomplete(SAMPLE_EMPLOYEES[0])).toEqual({
      incomplete: false,
      missingLabel: '',
    });
    expect(isEmployeeProfileIncomplete(SAMPLE_EMPLOYEES[1])).toEqual({
      incomplete: true,
      missingLabel: 'الهوية والراتب',
    });
  });

  it('renders interactive company cards, employee cards by default, completion filters, and grouped/table modes', () => {
    const onSelectCompany = vi.fn();
    const onOpen360 = vi.fn();
    const onOpenEdit = vi.fn();

    render(
      <HrEmployeesCardsAndTableWorkspace
        filteredEmployees={SAMPLE_EMPLOYEES}
        allGroupEmployees={SAMPLE_EMPLOYEES}
        activeCompanyId="all"
        isSessionCompanyLocked={false}
        visibleCompanyOptions={COMPANIES_LIST}
        effectiveCompanyCode="SAF"
        revealPii={true}
        onToggleRevealPii={() => {}}
        onSelectCompany={onSelectCompany}
        onOpen360={onOpen360}
        onOpenEdit={onOpenEdit}
        onOpenStudioLetter={() => {}}
        onOpenSalaryCertificate={() => {}}
        onOpenPromotion={() => {}}
        onOpenWelcomeTv={() => {}}
        onDeleteEmployee={() => {}}
      />
    );

    // Company cards strip
    expect(screen.getByText('جميع الشركات')).toBeTruthy();
    fireEvent.click(screen.getByText('ياقوت نجد'));
    expect(onSelectCompany).toHaveBeenCalledWith('YAQ');

    // Employee cards rendered with missing-data indicator
    expect(screen.getByText('عبدالله فتحي حجار')).toBeTruthy();
    expect(screen.getByText('اسلام احمد عرفه محمود')).toBeTruthy();
    expect(screen.getByText(/بانتظار استكمال: الهوية والراتب/)).toBeTruthy();

    // Quick completion button opens edit handler directly
    fireEvent.click(screen.getByText('استكمال الآن'));
    expect(onOpenEdit).toHaveBeenCalledWith(SAMPLE_EMPLOYEES[1]);

    // Filter to complete profiles only
    fireEvent.click(screen.getByText(/مكتمل البيانات \(1\)/));
    expect(screen.getByText('عبدالله فتحي حجار')).toBeTruthy();
    expect(screen.queryByText('اسلام احمد عرفه محمود')).toBeNull();

    // Reset back to ALL and switch to Grouped by Company mode
    fireEvent.click(screen.getByText(/الكل \(2\)/));
    fireEvent.click(screen.getByText('تجميع بالشركة'));
    expect(screen.getByText('شركة السفير الماسي للاستقدام')).toBeTruthy();

    // Switch to Table mode
    fireEvent.click(screen.getByText('جدول'));
    expect(screen.getByText('الإجراءات والملف الشامل')).toBeTruthy();
  });
});

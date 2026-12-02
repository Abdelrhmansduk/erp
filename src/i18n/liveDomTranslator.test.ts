import { describe, it, expect } from 'vitest';
import { lookupExactTranslation, translateDomSubtree } from './liveDomTranslator';

describe('liveDomTranslator (Zero-Corruption i18n Engine)', () => {
  it('translates HR & Interview Scheduler phrases cleanly into pure English without partial Arabic word corruption', () => {
    expect(lookupExactTranslation('المركز الإداري', 'en')).toBe('Admin Center');
    expect(lookupExactTranslation('إدارة الموارد البشرية ومسيرات الرواتب (WPS)', 'en')).toBe(
      'Human Resources & Payroll Management (WPS)'
    );
    expect(lookupExactTranslation('1. شؤون الموظفين والعقود', 'en')).toBe(
      '1. Employee Affairs & Contracts'
    );
    expect(lookupExactTranslation('سجل الموظفين (0)', 'en')).toBe('Employee Directory (0)');
    expect(lookupExactTranslation('الطلبات والإجراءات', 'en')).toBe('Requests & Actions');
    expect(lookupExactTranslation('1 مرحلة نشطة', 'en')).toBe('1 Active Stage');
    expect(lookupExactTranslation('إجمالي زمن المرحلة', 'en')).toBe('Total Stage Duration');
    expect(lookupExactTranslation('تصدير الكشوفات (12 صيغة)', 'en')).toBe(
      'Export Reports (12 Formats)'
    );
    expect(lookupExactTranslation('المطابقون: 0 موظف', 'en')).toBe('Matched: 0 Employees');
    expect(
      lookupExactTranslation('+ إنشاء قسم المتأهلين للمرحلة 2 (0 متأهل)', 'en')
    ).toBe('+ Create Stage 2 Qualified Section (0 Qualified)');
    expect(lookupExactTranslation('باللغتين (عربي + إنجليزي)', 'en')).toBe('Bilingual (AR + EN)');
    expect(lookupExactTranslation('تلقائي حسب الجنسية', 'en')).toBe('Auto by Nationality');
  });

  it('never mangles unknown Arabic sentences into half-Arabic/half-English gibberish', () => {
    const unknown = 'تخصيص جدول الموظفين والطلبات الجديدة للإدارة';
    expect(lookupExactTranslation(unknown, 'en')).toBeNull();
  });

  it('translates DOM nodes to English and cleanly restores original Arabic when switching back', () => {
    const container = document.createElement('div');
    container.innerHTML =
      '<h1>المركز الإداري</h1><span>سجل الموظفين (5)</span><p>تخصيص جدول الموظفين والطلبات الجديدة</p>';

    translateDomSubtree(container, 'en');
    expect(container.querySelector('h1')?.textContent).toBe('Admin Center');
    expect(container.querySelector('span')?.textContent).toBe('Employee Directory (5)');
    // Untranslated sentence stays clean Arabic rather than mangled hybrid text
    expect(container.querySelector('p')?.textContent).toBe(
      'تخصيص جدول الموظفين والطلبات الجديدة'
    );

    translateDomSubtree(container, 'ar');
    expect(container.querySelector('h1')?.textContent).toBe('المركز الإداري');
    expect(container.querySelector('span')?.textContent).toBe('سجل الموظفين (5)');
  });
});

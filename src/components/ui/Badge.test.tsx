import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { Badge } from './Badge';
import {
  resolveMessageChannelPresentation,
  resolveMessageStatusPresentation,
} from '../../pages/SentMessagesPage';

describe('Badge UI Component & Message Status Classification', () => {
  it('should render badge text correctly with single-line anti-wrap geometry', () => {
    const { container } = render(<Badge text="نشط" type="success" />);
    expect(screen.getByText('نشط')).toBeDefined();
    const badgeElement = container.querySelector('.erp-badge');
    expect(badgeElement?.className).toContain('whitespace-nowrap');
    expect(container.querySelector('.erp-badge-dot')).not.toBeNull();
  });

  it('should render with correct type classes and avoid bg-[#141414]/text-[#ffffff] CSS collision classes', () => {
    const { container } = render(<Badge text="فشل الإرسال" type="danger" />);
    const badgeElement = container.querySelector('.badge-danger');
    expect(badgeElement).not.toBeNull();
    expect(badgeElement?.className).not.toContain('bg-[#141414]');
    expect(badgeElement?.className).not.toContain('text-[#ffffff]');
  });

  it('should render icon if provided and hide indicator dot when showDot is false', () => {
    const { container } = render(<Badge text="معتمد" type="success" icon="fa-solid fa-check" />);
    const icon = container.querySelector('.fa-check');
    expect(icon).not.toBeNull();
    expect(container.querySelector('.erp-badge-dot')).toBeNull();

    const { container: noDotContainer } = render(
      <Badge text="بريد HR@kas.sa" type="shade" showDot={false} />
    );
    expect(noDotContainer.querySelector('.erp-badge-dot')).toBeNull();
  });

  it('classifies all positive ERP dispatch statuses as success with concise single-line labels', () => {
    expect(resolveMessageStatusPresentation('تم الفتح والإرسال عبر واتساب')).toEqual({
      label: 'تم الإرسال',
      fullText: 'تم الفتح والإرسال عبر واتساب',
      type: 'success',
    });

    expect(resolveMessageStatusPresentation('تم التسليم (إرسال مباشر عبر الخادم)')).toEqual({
      label: 'تم التسليم',
      fullText: 'تم التسليم (إرسال مباشر عبر الخادم)',
      type: 'success',
    });

    expect(
      resolveMessageStatusPresentation('تم الإرسال التلقائي لبريد الترحيب ومعلومات الإيميل (@kas.sa)')
    ).toEqual({
      label: 'إرسال تلقائي',
      fullText: 'تم الإرسال التلقائي لبريد الترحيب ومعلومات الإيميل (@kas.sa)',
      type: 'success',
    });

    expect(resolveMessageStatusPresentation('قيد الإرسال').type).toBe('warning');
    expect(resolveMessageStatusPresentation('تم التصعيد').type).toBe('warning');
    expect(resolveMessageStatusPresentation('فشل الإرسال').type).toBe('danger');
  });

  it('normalizes verbose channel strings into concise scannable channel labels', () => {
    expect(
      resolveMessageChannelPresentation('واتساب المؤسسي (زمن القدوم (06:00 مساءً))')
    ).toEqual({
      label: 'واتساب المؤسسي',
      fullText: 'واتساب المؤسسي (زمن القدوم (06:00 مساءً))',
      category: 'WhatsApp',
    });

    expect(
      resolveMessageChannelPresentation('بريد الموارد البشرية المباشر (HR@kas.sa)')
    ).toEqual({
      label: 'بريد HR@kas.sa',
      fullText: 'بريد الموارد البشرية المباشر (HR@kas.sa)',
      category: 'Email (HR@kas.sa)',
    });
  });
});

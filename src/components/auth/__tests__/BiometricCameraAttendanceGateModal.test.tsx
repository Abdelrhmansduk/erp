import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { BiometricCameraAttendanceGateModal } from '../BiometricCameraAttendanceGateModal';
import type { UserProfile } from '../../../services/authService';

const MOCK_USER: UserProfile = {
  id: 'KAS-EMP-004',
  username: 'hr',
  email: 'hr@kas.sa',
  full_name: 'ريم احمد بن حسين',
  role: 'مديرة الموارد البشرية',
  branch: 'المركز الرئيسي — الرياض',
  company_id: 'SAF',
  department_id: 'hr',
};

describe('BiometricCameraAttendanceGateModal — Proportional Multi-Device Quick Entry Gate', () => {
  it('renders Quick Entry Gate as a compact centered proportional card in TOTP mode and expands smoothly in Biometric/Camera mode', () => {
    const onVerified = vi.fn();
    const onSwitchAccount = vi.fn();

    const { container, rerender, getByText } = render(
      <BiometricCameraAttendanceGateModal
        isOpen={true}
        mode="CHECK_IN"
        user={MOCK_USER}
        onVerified={onVerified}
        onSwitchAccount={onSwitchAccount}
      />
    );

    const outerBackdrop = container.querySelector('[data-slot="biometric-attendance-gate-modal"]');
    const innerModal = container.querySelector('[data-printable-modal="true"]');
    expect(outerBackdrop).not.toBeNull();
    expect(innerModal).not.toBeNull();

    // Ensure centered scrollable backdrop + compact proportional card (max-w-[540px]) with zero overflow-hidden clipping
    expect(outerBackdrop!.className).toContain('overflow-y-auto');
    expect(outerBackdrop!.className).toContain('justify-center');
    expect(innerModal!.className).toContain('overflow-x-hidden');
    expect(innerModal!.className).toContain('shrink-0');
    expect(innerModal!.className).toContain('max-w-[540px]');
    expect(innerModal!.className.split(/\s+/)).not.toContain('overflow-hidden');

    // All 4 verification tabs, primary CTA, and bottom switch-account action are immediately accessible
    expect(container.querySelector('[data-slot="gate-tab-totp"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="gate-tab-biometric"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="gate-tab-barcode"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="gate-tab-desktop-bridge"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="totp-verify-primary-btn"]')).not.toBeNull();
    expect(getByText('تبديل الحساب / العودة لشاشة الدخول')).toBeTruthy();

    // Switching to BIOMETRIC tab expands card proportionally to max-w-4xl and renders camera + biometric CTA
    const bioTab = container.querySelector('[data-slot="gate-tab-biometric"]') as HTMLButtonElement;
    fireEvent.click(bioTab);
    expect(innerModal!.className).toContain('max-w-4xl');
    expect(container.querySelector('[data-slot="biometric-verify-primary-btn"]')).not.toBeNull();

    // Rerender in CHECK_OUT mode and confirm compact proportional layout + cancel button
    const onCancel = vi.fn();
    rerender(
      <BiometricCameraAttendanceGateModal
        isOpen={true}
        mode="CHECK_OUT"
        user={MOCK_USER}
        onVerified={onVerified}
        onCancel={onCancel}
      />
    );
    expect(getByText('إلغاء والبقاء في النظام')).toBeTruthy();
    expect(container.querySelector('[data-slot="totp-verify-primary-btn"]')).not.toBeNull();

    // Rerender in BADGE_VIEW mode and verify proportional max-w-3xl card
    rerender(
      <BiometricCameraAttendanceGateModal
        isOpen={true}
        mode="BADGE_VIEW"
        user={MOCK_USER}
        onVerified={onVerified}
        onCancel={onCancel}
      />
    );
    const badgeModal = container.querySelector('[data-printable-modal="true"]');
    expect(badgeModal!.className).toContain('max-w-3xl');
    expect(badgeModal!.className.split(/\s+/)).not.toContain('overflow-hidden');
  });
});

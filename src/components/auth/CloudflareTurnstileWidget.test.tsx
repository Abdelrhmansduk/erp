import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import React, { StrictMode } from 'react';
import { CloudflareTurnstileWidget } from './CloudflareTurnstileWidget';

vi.mock('../../services/cloudflareEdgeService', () => ({
  getTurnstileSiteKey: () => '0x4AAAAAAATestSiteKey',
  isTurnstileEnabled: () => true,
}));

describe('CloudflareTurnstileWidget', () => {
  type TurnstileApi = NonNullable<Window['turnstile']>;
  let renderMock: ReturnType<typeof vi.fn<TurnstileApi['render']>>;
  let removeMock: ReturnType<typeof vi.fn<TurnstileApi['remove']>>;
  let resetMock: ReturnType<typeof vi.fn<TurnstileApi['reset']>>;

  beforeEach(() => {
    vi.useFakeTimers();
    renderMock = vi.fn<TurnstileApi['render']>().mockReturnValue('widget-1');
    removeMock = vi.fn<TurnstileApi['remove']>();
    resetMock = vi.fn<TurnstileApi['reset']>();
    window.turnstile = {
      render: renderMock,
      remove: removeMock,
      reset: resetMock,
    };
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete window.turnstile;
    document.getElementById('kas-cf-turnstile-script')?.remove();
  });

  it('renders once across StrictMode double-mount and unstable onTokenChange callbacks', () => {
    const firstCb = vi.fn();
    const secondCb = vi.fn();

    const { rerender, unmount } = render(
      <StrictMode>
        <CloudflareTurnstileWidget onTokenChange={firstCb} />
      </StrictMode>
    );

    act(() => {
      vi.runAllTimers();
    });

    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(removeMock).not.toHaveBeenCalled();

    // Parent re-renders with an inline callback while Turnstile iframe is active
    rerender(
      <StrictMode>
        <CloudflareTurnstileWidget onTokenChange={secondCb} />
      </StrictMode>
    );

    act(() => {
      vi.runAllTimers();
    });

    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(removeMock).not.toHaveBeenCalled();

    // Invoke widget callback and verify latest ref callback receives token
    const renderOptions = renderMock.mock.calls[0][1];
    act(() => {
      renderOptions.callback?.('tok-123');
    });
    expect(secondCb).toHaveBeenCalledWith('tok-123');
    expect(firstCb).not.toHaveBeenCalled();

    unmount();
    expect(removeMock).toHaveBeenCalledWith('widget-1');
  });

  it('removes widget cleanly on unmount even when initialized after script load', () => {
    delete window.turnstile;
    const onToken = vi.fn();

    const { unmount } = render(<CloudflareTurnstileWidget onTokenChange={onToken} />);

    act(() => {
      vi.runAllTimers();
    });

    const script = document.getElementById('kas-cf-turnstile-script') as HTMLScriptElement | null;
    expect(script).not.toBeNull();

    window.turnstile = {
      render: renderMock,
      remove: removeMock,
      reset: resetMock,
    };

    act(() => {
      script!.dispatchEvent(new Event('load'));
    });

    expect(renderMock).toHaveBeenCalledTimes(1);

    unmount();
    expect(removeMock).toHaveBeenCalledWith('widget-1');
  });
});

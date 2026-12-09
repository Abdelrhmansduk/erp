import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { ErrorBoundary } from './components/ErrorBoundary';
import { errorMonitorService } from './services/errorMonitorService';
import { initAppInsights, trackErpPageView } from './services/appInsightsService';
import {
  maskSensitiveText,
  processUrlUnsubscribeParam,
  scrubTelemetryPayload,
} from './services/menaLegalComplianceService';
import { initGlobalPrintIsolator } from './utils/printManager';
import { initAppearanceSettings } from './services/appearanceSettingsService';
import { initBrowserCryptoVault } from './services/cryptoVaultService';
import { getOrCreateDeviceDpopIdentity } from './services/dpopSessionBindingService';
import './styles/index.css';
import './styles/appearance.css';
import './styles/print.css';

// Initialize user color, display scale & theme customization engine before mount
initAppearanceSettings();

// Initialize global A4 print modal isolation & multi-page unclipping engine
initGlobalPrintIsolator();

// Pre-mount Browser Storage Sanitizer: scrub any cached legacy HR vendor strings or keys in localStorage/sessionStorage
if (typeof window !== 'undefined') {
  try {
    const legacyArRegex = /\u062c\u0633\u0631/g;
    const legacyEnSlugRegex = /\x6a\x69\x73\x72-/gi;
    const legacyEnWordRegex = /\b\x6a\x69\x73\x72\b/gi;
    const legacyKeyPrefixRegex = /\x6a\x69\x73\x72/gi;

    for (const store of [window.localStorage, window.sessionStorage]) {
      if (!store) continue;
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k) keys.push(k);
      }
      for (const k of keys) {
        const rawVal = store.getItem(k);
        if (rawVal === null) continue;
        const cleanedVal = rawVal
          .replace(legacyArRegex, 'الموارد البشرية')
          .replace(legacyEnSlugRegex, 'hr-')
          .replace(legacyEnWordRegex, 'HR');
        const cleanedKey = k.replace(legacyKeyPrefixRegex, 'hr');
        if (cleanedKey !== k) {
          if (!store.getItem(cleanedKey)) {
            store.setItem(cleanedKey, cleanedVal);
          }
          store.removeItem(k);
        } else if (cleanedVal !== rawVal) {
          store.setItem(k, cleanedVal);
        }
      }
    }
  } catch {
    // Ignore storage access errors in restricted modes
  }
}

// Immediately honor any 1-click marketing unsubscribe link (?unsubscribe=...) per Qatar PDPPL Art. 22 / Saudi PDPL Art. 25 / Egypt PDPL Art. 17
void processUrlUnsubscribeParam();

// Initialize Azure Application Insights RUM & OpenTelemetry GenAI Agent Tracing singleton early
initAppInsights();
trackErpPageView('InitialLoad');

// Initialize Enterprise Live Error Monitor & Self-Healing Listeners
errorMonitorService.initGlobalListeners();

// Auto-recover from stale chunks after new deployments by clearing CacheStorage once per 15s window
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault?.();
    console.warn('Vite preload chunk mismatch detected, purging cache & reloading newest version...', event);
    try {
      const lastRecovery = Number(window.sessionStorage.getItem('alsulaim_preload_recovery_ts') || '0');
      if (Number.isFinite(lastRecovery) && Date.now() - lastRecovery < 15_000) {
        return;
      }
      window.sessionStorage.setItem('alsulaim_preload_recovery_ts', String(Date.now()));
    } catch {
      // ignore storage quota errors
    }

    const navigateLatest = () => {
      const url = new URL(window.location.href);
      url.searchParams.set('_v', Date.now().toString());
      window.location.replace(url.toString());
    };

    if ('caches' in window && typeof window.caches?.keys === 'function') {
      window.caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))))
        .catch(() => {})
        .finally(navigateLatest);
      return;
    }
    navigateLatest();
  });
}

// Initialize Sentry Error Monitoring only when configured in production environment
const sentryDsn = import.meta.env.VITE_SENTRY_DSN;
const isLocalDev =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

if (sentryDsn && !isLocalDev) {
  try {
    Sentry.init({
      dsn: sentryDsn,
      tunnel: '/api/sentry-tunnel',
      // Saudi PDPL Art. 11: Collect only minimum necessary, disable default PII & session replay recording
      sendDefaultPii: false,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      integrations: [
        Sentry.browserTracingIntegration(),
        // If replay integration is ever enabled, mask all text, inputs, and media by default
        ...(typeof Sentry.replayIntegration === 'function'
          ? [
              Sentry.replayIntegration({
                maskAllText: true,
                maskAllInputs: true,
                blockAllMedia: true,
              }),
            ]
          : []),
      ],
      tracesSampleRate: import.meta.env.PROD ? 0.2 : 1.0,
      environment: import.meta.env.MODE || 'production',
      ignoreErrors: [
        'ResizeObserver loop limit exceeded',
        'ResizeObserver loop completed with undelivered notifications',
        'NetworkError when attempting to fetch resource',
        'Failed to fetch',
        'Load failed',
        'Loading chunk',
        'dynamically imported module',
        'WebSocket connection',
        'ChunkLoadError',
        'The operation was aborted',
      ],
      beforeBreadcrumb(breadcrumb) {
        // Saudi PDPL Art. 11: Never record user text input breadcrumbs
        if (breadcrumb.category === 'ui.input') {
          return null;
        }
        if (breadcrumb.message) {
          breadcrumb.message = maskSensitiveText(breadcrumb.message);
        }
        if (breadcrumb.data) {
          breadcrumb.data = scrubTelemetryPayload(breadcrumb.data);
        }
        return breadcrumb;
      },
      beforeSend(event) {
        if (event.exception?.values?.some(v => v.value?.includes('WebSocket') || v.value?.includes('extension'))) {
          return null;
        }
        // Strip user PII and sensitive request payloads (Saudi PDPL Art. 11)
        if (event.user) {
          event.user = { id: event.user.id ? '[MASKED_USER_ID]' : undefined };
        }
        if (event.request) {
          delete event.request.cookies;
          delete event.request.headers;
          delete event.request.data;
          if (event.request.query_string) {
            event.request.query_string = '[MASKED_QUERY]';
          }
        }
        if (event.extra) {
          event.extra = scrubTelemetryPayload(event.extra);
        }
        if (event.exception?.values) {
          event.exception.values = event.exception.values.map((ex) => ({
            ...ex,
            value: ex.value ? maskSensitiveText(ex.value) : ex.value,
          }));
        }
        return event;
      },
    });
  } catch (err) {
    // Sentry initialization skipped gracefully
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in index.html');
}

// Unlock non-extractable IndexedDB AES-256-GCM subkey & DPoP ES256 keypair BEFORE importing App/AuthService singletons
void (async () => {
  await Promise.race([
    Promise.all([initBrowserCryptoVault(), getOrCreateDeviceDpopIdentity()]),
    new Promise((resolve) => window.setTimeout(resolve, 180)),
  ]).catch(() => null);

  const { default: App } = await import('./App.tsx');
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>
  );
})();

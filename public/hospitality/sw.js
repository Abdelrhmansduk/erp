/**
 * KAS Hospitality & Client App Service Worker (`cafe.kas-erp.com/sw.js`)
 * ----------------------------------------------------------------------
 * Enables:
 *   1. Native PWA / WebAPK Installability on Android, iPadOS, iOS, Windows, and macOS.
 *   2. Offline-first App Shell & Catalog Media Caching.
 *   3. Background Sync (`kas-hosp-offline-sync`) & Periodic Background Sync (`kas-hosp-periodic-sync`).
 *   4. Native OS Background Notifications (`showNotification`) & click-to-focus when minimized.
 */

const CACHE_NAME = 'kas-hospitality-app-v5-native-apk-20261224';
const PRECACHE_URLS = [
  '/',
  '/hospitality/manifest.json',
  '/hospitality/logos/group-logo.png',
  '/hospitality/logos/saf.png',
  '/hospitality/logos/yaq.png',
  '/hospitality/logos/top.png',
  '/hospitality/logos/dar.png',
  '/hospitality/logos/khalid-alsulaim-trading-group.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('kas-hospitality-app-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function notifyAllClients(message) {
  const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clientList) {
    try {
      client.postMessage(message);
    } catch {
      // ignore
    }
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: Network-first with cached app-shell fallback for instant offline startup
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put('/', clone)).catch(() => {});
          return resp;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          return cached || Response.error();
        })
    );
    return;
  }

  // Never intercept binary Android APK downloads
  if (url.pathname.endsWith('.apk') || url.pathname.startsWith('/hospitality/downloads/')) {
    return;
  }

  // Static assets (/assets/*, /hospitality/*): Stale-while-revalidate
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/hospitality/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const netFetch = fetch(req)
          .then((resp) => {
            if (resp && resp.status === 200) {
              const clone = resp.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
            }
            return resp;
          })
          .catch(() => cached);
        return cached || netFetch;
      })
    );
  }
});

// Background Sync: wake clients to flush offline IndexedDB hospitality queue
self.addEventListener('sync', (event) => {
  if (event.tag === 'kas-hosp-offline-sync') {
    event.waitUntil(notifyAllClients({ type: 'HOSP_SW_SYNC_WAKE', reason: 'background-sync' }));
  }
});

// Periodic Background Sync: keep orders & client tracking fresh while app is in background
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'kas-hosp-periodic-sync') {
    event.waitUntil(notifyAllClients({ type: 'HOSP_SW_SYNC_WAKE', reason: 'periodic-sync' }));
  }
});

// Client -> Service Worker messages (OS Background Notifications & Badge Sync)
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'HOSP_SHOW_NOTIFICATION' && self.registration?.showNotification) {
    const title = String(data.title || 'ضيافة مجموعة خالد السليم');
    const options = {
      body: String(data.body || ''),
      icon: '/hospitality/logos/group-logo.png',
      badge: '/hospitality/logos/group-logo.png',
      tag: String(data.tag || `hosp-${Date.now()}`),
      renotify: true,
      requireInteraction: Boolean(data.requireInteraction),
      dir: 'rtl',
      lang: 'ar',
      vibrate: [240, 120, 240, 120, 320],
      data: { url: data.url || '/' },
    };
    event.waitUntil(self.registration.showNotification(title, options).catch(() => {}));
  }
});

// Tap on background notification -> focus existing Hospitality/Client app window or open it
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if ('focus' in client) {
            client.postMessage({ type: 'HOSP_SW_NOTIFICATION_CLICK' });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});

// ==============================================================================
// Service Worker: Firebase Cloud Messaging Background Push Receiver
// Group Khalid Al-Sulaim Enterprise ERP
// ==============================================================================

importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-messaging-compat.js');

// Initialize the Firebase app in the service worker with default/fallback config
firebase.initializeApp({
  apiKey: "AIzaSyByjG0E7ctLIhsoNhgwL6CoMdzvrr8FN4Q",
  authDomain: "suda-wallet.firebaseapp.com",
  projectId: "suda-wallet",
  storageBucket: "suda-wallet.firebasestorage.app",
  messagingSenderId: "225048343678",
  appId: "1:225048343678:web:2629936bff605a58ae142f"
});

const messaging = firebase.messaging();

// Handle background messages
messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Received background message:', payload);

  const notificationTitle = payload.notification?.title || payload.data?.title || 'إشعار من منظومة خالد السليم ERP';
  const notificationOptions = {
    body: payload.notification?.body || payload.data?.body || 'لديك تحديث جديد في المنظومة.',
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    data: payload.data || {},
    tag: payload.data?.type || 'general-erp-notification'
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

// Focus or open ERP when clicking on notification
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let client of windowClients) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow('/');
      }
    })
  );
});

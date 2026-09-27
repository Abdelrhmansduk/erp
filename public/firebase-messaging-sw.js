// ==============================================================================
// Service Worker: Firebase Cloud Messaging Background Push Receiver
// Group Khalid Al-Sulaim Enterprise ERP
// ==============================================================================

importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-messaging-compat.js');

// Initialize the Firebase app in the service worker with alsulaim-erp config
firebase.initializeApp({
  apiKey: "AIzaSyAgotn_nMICi5GS7AHujdQAzQLdsRNp8kQ",
  authDomain: "alsulaim-erp.firebaseapp.com",
  projectId: "alsulaim-erp",
  storageBucket: "alsulaim-erp.firebasestorage.app",
  messagingSenderId: "204180754600",
  appId: "1:204180754600:web:b408704116fd433527b29d"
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

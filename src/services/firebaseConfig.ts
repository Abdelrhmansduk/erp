import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getMessaging, Messaging, isSupported } from 'firebase/messaging';

// Default / fallback Firebase configuration
// Users can provide these via .env (VITE_FIREBASE_*) or in browser localStorage
const DEFAULT_FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAgotn_nMICi5GS7AHujdQAzQLdsRNp8kQ',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'alsulaim-erp.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'alsulaim-erp',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'alsulaim-erp.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '204180754600',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:204180754600:web:b408704116fd433527b29d',
  measurementId: 'G-P89G8CRCKH',
  vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY || ''
};

export const getStoredFirebaseConfig = () => {
  if (typeof window !== 'undefined') {
    try {
      const custom = localStorage.getItem('CUSTOM_FIREBASE_CONFIG');
      if (custom) {
        return { ...DEFAULT_FIREBASE_CONFIG, ...JSON.parse(custom) };
      }
    } catch {
      // fallback
    }
  }
  return DEFAULT_FIREBASE_CONFIG;
};

export const saveCustomFirebaseConfig = (cfg: Partial<typeof DEFAULT_FIREBASE_CONFIG>) => {
  if (typeof window !== 'undefined') {
    localStorage.setItem('CUSTOM_FIREBASE_CONFIG', JSON.stringify(cfg));
  }
};

let app: FirebaseApp | null = null;
let messaging: Messaging | null = null;

export const initFirebase = (): FirebaseApp | null => {
  if (typeof window === 'undefined') return null;

  try {
    const config = getStoredFirebaseConfig();
    if (!getApps().length) {
      app = initializeApp(config);
    } else {
      app = getApp();
    }
    return app;
  } catch (err) {
    console.warn('[Firebase] Initialization notice:', err);
    return null;
  }
};

export const getFirebaseMessaging = async (): Promise<Messaging | null> => {
  if (typeof window === 'undefined') return null;

  const supported = await isSupported().catch(() => false);
  if (!supported) {
    console.info('[Firebase] FCM messaging is not supported in this browser environment.');
    return null;
  }

  if (!messaging) {
    const firebaseApp = initFirebase();
    if (firebaseApp) {
      try {
        messaging = getMessaging(firebaseApp);
      } catch (e) {
        console.warn('[Firebase] Failed to get messaging instance:', e);
      }
    }
  }
  return messaging;
};

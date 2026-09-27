import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getMessaging, Messaging, isSupported } from 'firebase/messaging';

// Default / fallback Firebase configuration
// Users can provide these via .env (VITE_FIREBASE_*) or in browser localStorage
const DEFAULT_FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyByjG0E7ctLIhsoNhgwL6CoMdzvrr8FN4Q',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'suda-wallet.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'suda-wallet',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'suda-wallet.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '225048343678',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:225048343678:web:2629936bff605a58ae142f',
  measurementId: 'G-53E47Z0ZRX',
  vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY || 'BEl8...demoVapidKey...Alsulaim2026'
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

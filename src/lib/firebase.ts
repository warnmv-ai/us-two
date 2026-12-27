import { initializeApp, getApp, getApps, type FirebaseOptions } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer, connectFirestoreEmulator } from 'firebase/firestore';
import { getDatabase, connectDatabaseEmulator } from 'firebase/database';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  getMessaging,
  getToken,
  isSupported as isMessagingSupported,
  onMessage,
  type MessagePayload,
} from 'firebase/messaging';
import fallbackConfig from '../../firebase-applet-config.json';

interface ValidatedFirebaseConfig extends FirebaseOptions {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  databaseURL?: string;
}

const env: Record<string, string | undefined> =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env as Record<string, string | undefined>)
    : {};

function readEnvOrFallback(envVal: string | undefined, fallbackVal: string | undefined): string {
  const clean = (v: string | undefined) => (v ?? '').trim().replace(/^["']+|["']+$/g, '').trim();
  const trimmed = clean(envVal);
  if (trimmed) return trimmed;
  return clean(fallbackVal);
}

function normalizeAuthDomain(value: string): string {
  return value
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/^["']+|["']+$/g, '')
    .trim();
}

export const isFirebaseEnabled: boolean =
  String(env.VITE_USE_FIREBASE ?? 'true').toLowerCase() !== 'false';

function resolveAndValidateFirebaseConfig(): ValidatedFirebaseConfig {
  const config: ValidatedFirebaseConfig = {
    apiKey: readEnvOrFallback(env.VITE_FIREBASE_API_KEY, fallbackConfig.apiKey),
    authDomain: normalizeAuthDomain(
      readEnvOrFallback(env.VITE_FIREBASE_AUTH_DOMAIN, fallbackConfig.authDomain),
    ),
    projectId: readEnvOrFallback(env.VITE_FIREBASE_PROJECT_ID, fallbackConfig.projectId),
    storageBucket: readEnvOrFallback(env.VITE_FIREBASE_STORAGE_BUCKET, fallbackConfig.storageBucket),
    messagingSenderId: readEnvOrFallback(env.VITE_FIREBASE_MESSAGING_SENDER_ID, fallbackConfig.messagingSenderId),
    appId: readEnvOrFallback(env.VITE_FIREBASE_APP_ID, fallbackConfig.appId),
  };

  const databaseURL = readEnvOrFallback(env.VITE_FIREBASE_DATABASE_URL, undefined);
  if (databaseURL) {
    config.databaseURL = databaseURL;
  }

  const requiredKeys: Array<keyof ValidatedFirebaseConfig> = [
    'apiKey',
    'authDomain',
    'projectId',
    'storageBucket',
    'messagingSenderId',
    'appId',
  ];
  const missing = requiredKeys.filter((k) => !config[k]);
  if (missing.length > 0) {
    throw new Error(
      `Invalid Firebase configuration. Missing required values: ${missing.join(', ')}. Configure VITE_FIREBASE_* environment variables.`,
    );
  }

  return config;
}

export const firebaseConfig = resolveAndValidateFirebaseConfig();

// Singleton initialization: never initialize multiple Firebase apps unnecessarily
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const firebaseApp = app;

export const auth = getAuth(app);
export const firestoreDatabaseId = (fallbackConfig.firestoreDatabaseId ?? '').trim();
export const db = firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app);
export const realtimeDb = getDatabase(app);
/** Alias retained for existing imports */
export const rtdb = realtimeDb;
export const storage = getStorage(app);
export const functions = getFunctions(app);

// Initialize App Check when a public reCAPTCHA Enterprise site key is configured
const recaptchaSiteKey = readEnvOrFallback(
  env.VITE_FIREBASE_RECAPTCHA_SITE_KEY,
  fallbackConfig.recaptchaSiteKey,
);
if (typeof window !== 'undefined' && isFirebaseEnabled && recaptchaSiteKey) {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

// Connect Firebase Emulator Suite automatically when VITE_USE_FIREBASE_EMULATORS === 'true'
let emulatorsConnected = false;
if (
  typeof window !== 'undefined' &&
  !emulatorsConnected &&
  String(env.VITE_USE_FIREBASE_EMULATORS ?? 'false').toLowerCase() === 'true'
) {
  emulatorsConnected = true;
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectDatabaseEmulator(realtimeDb, '127.0.0.1', 9000);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

export const firebaseVapidKey: string = readEnvOrFallback(
  env.VITE_FIREBASE_VAPID_KEY,
  (fallbackConfig as { vapidKey?: string }).vapidKey,
);

export async function getFirebaseMessaging() {
  if (typeof window === 'undefined' || !isFirebaseEnabled) return null;
  const supported = await isMessagingSupported().catch(() => false);
  return supported ? getMessaging(app) : null;
}

/**
 * Registers the Firebase Messaging service worker and fetches a Web Push FCM token
 * using the configured public VAPID key. Fails softly in unsupported browsers/iframes.
 */
export async function registerWebPushToken(): Promise<string | null> {
  if (
    typeof window === 'undefined' ||
    !isFirebaseEnabled ||
    !firebaseVapidKey ||
    !('Notification' in window) ||
    Notification.permission !== 'granted' ||
    !('serviceWorker' in navigator)
  ) {
    return null;
  }

  try {
    const messaging = await getFirebaseMessaging();
    if (!messaging) return null;
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    const token = await getToken(messaging, {
      vapidKey: firebaseVapidKey,
      serviceWorkerRegistration: registration,
    });
    return token || null;
  } catch {
    return null;
  }
}

export async function onForegroundPush(
  handler: (payload: MessagePayload) => void,
): Promise<(() => void) | null> {
  const messaging = await getFirebaseMessaging();
  if (!messaging) return null;
  return onMessage(messaging, handler);
}

/**
 * Startup Firestore connectivity check (fails softly if offline or before rules are published).
 */
export async function testFirestoreConnection(): Promise<boolean> {
  if (!isFirebaseEnabled) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch {
    return false;
  }
}

export const firebaseProjectId = firebaseConfig.projectId;
export default app;

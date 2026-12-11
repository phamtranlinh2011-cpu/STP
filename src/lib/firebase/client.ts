import { getApp, getApps, initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { doc, getDocFromServer, getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import appletConfig from "../../../firebase-applet-config.json";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || appletConfig.apiKey,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || appletConfig.authDomain,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || appletConfig.projectId,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || appletConfig.storageBucket,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || appletConfig.messagingSenderId,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || appletConfig.appId,
};

const databaseId = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || appletConfig.firestoreDatabaseId;

const hasPlaceholderConfig =
  config.projectId === "remixed-project-id" ||
  databaseId === "remixed-firestore-database-id";

export const isFirebaseConfigured =
  !hasPlaceholderConfig && Object.values(config).every(Boolean);

export const firebaseApp = isFirebaseConfigured
  ? (getApps().length ? getApp() : initializeApp(config))
  : null;

export const auth = firebaseApp ? getAuth(firebaseApp) : null;
export const googleProvider = new GoogleAuthProvider();

export const db = firebaseApp
  ? databaseId && databaseId !== "(default)"
    ? getFirestore(firebaseApp, databaseId)
    : getFirestore(firebaseApp)
  : null;

export const storage = firebaseApp ? getStorage(firebaseApp) : null;
if (storage) {
  storage.maxUploadRetryTime = 5000;
  storage.maxOperationRetryTime = 5000;
}


async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

const recaptchaSiteKey = (
  process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY
  || appletConfig.recaptchaSiteKey
  || ""
).trim();

if (typeof window !== "undefined") {
  if (firebaseApp && recaptchaSiteKey) {
    try {
      initializeAppCheck(firebaseApp, {
        provider: new ReCaptchaV3Provider(recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      // Ignore duplicate App Check initialization in browser re-renders.
    }
  }
  void testConnection();
}


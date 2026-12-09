import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import appletConfig from "../../../firebase-applet-config.json";

export const hasAdminCredentials = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);

function getTokenVerifierApp() {
  const existingApp = getApps().find((app) => app.name === "[DEFAULT]") ?? getApps()[0];
  if (existingApp) return existingApp;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (raw) {
    return getAdminApp();
  }

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || appletConfig.projectId;
  if (!projectId || projectId === "remixed-project-id") {
    throw new Error("Firebase projectId is not configured.");
  }
  return initializeApp({ projectId });
}

function getAdminApp() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  }

  const existingAdminApp = getApps().find((app) => app.name === "stp-admin");
  if (existingAdminApp) return existingAdminApp;

  const serviceAccount = JSON.parse(raw) as {
    project_id?: string;
    client_email?: string;
    private_key?: string;
  };

  if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT_JSON must contain project_id, client_email and private_key.",
    );
  }

  return initializeApp(
    {
      credential: cert({
        projectId: serviceAccount.project_id,
        clientEmail: serviceAccount.client_email,
        privateKey: serviceAccount.private_key.replace(/\\n/g, "\n"),
      }),
    },
    getApps().length ? "stp-admin" : undefined,
  );
}

export function adminAuth() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return getAuth(getAdminApp());
  }
  return getAuth(getTokenVerifierApp());
}

export function adminDb() {
  const app = getAdminApp();
  const databaseId =
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || appletConfig.firestoreDatabaseId;
  if (databaseId && databaseId !== "(default)") {
    return getFirestore(app, databaseId);
  }
  return getFirestore(app);
}

export function getDefaultApp() {
  return getApps().length ? getApp() : getTokenVerifierApp();
}

export function adminStorageBucket() {
  const app = getAdminApp();
  const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || appletConfig.storageBucket;
  if (!bucketName) throw new Error("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is not configured.");
  return getStorage(app).bucket(bucketName);
}

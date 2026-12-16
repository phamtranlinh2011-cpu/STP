import { cert, getApps, initializeApp, type ServiceAccount } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import appletConfig from "../../../firebase-applet-config.json";

const ADMIN_APP_NAME = "stp-admin";

function parseServiceAccount(rawValue: string | undefined): ServiceAccount | null {
  const raw = rawValue?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      project_id?: unknown;
      client_email?: unknown;
      private_key?: unknown;
    };
    if (
      typeof parsed?.project_id !== "string" ||
      !parsed.project_id.trim() ||
      typeof parsed?.client_email !== "string" ||
      !parsed.client_email.trim() ||
      typeof parsed?.private_key !== "string" ||
      !parsed.private_key.trim()
    ) {
      return null;
    }
    return {
      projectId: parsed.project_id.trim(),
      clientEmail: parsed.client_email.trim(),
      privateKey: parsed.private_key.replace(/\\n/g, "\n"),
    };
  } catch {
    return null;
  }
}

export const hasAdminCredentials = Boolean(parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT_JSON));

function getTokenVerifierApp() {
  if (hasAdminCredentials) {
    return getAdminApp();
  }
  const existingDefault = getApps().find((app) => app.name === "[DEFAULT]");
  if (existingDefault) return existingDefault;

  const projectId = (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || appletConfig.projectId || "").trim();
  if (!projectId || projectId === "remixed-project-id") {
    throw new Error("Firebase projectId is not configured.");
  }
  return initializeApp({ projectId });
}

function getAdminApp() {
  const existingAdminApp = getApps().find((app) => app.name === ADMIN_APP_NAME);
  if (existingAdminApp) return existingAdminApp;

  const serviceAccount = parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!serviceAccount) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured or invalid.");
  }

  return initializeApp(
    {
      credential: cert(serviceAccount),
    },
    ADMIN_APP_NAME,
  );
}

export function adminAuth() {
  if (hasAdminCredentials) {
    return getAuth(getAdminApp());
  }
  return getAuth(getTokenVerifierApp());
}

export function adminDb() {
  const app = getAdminApp();
  const databaseId = (
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || appletConfig.firestoreDatabaseId || ""
  ).trim();
  if (databaseId && databaseId !== "(default)") {
    return getFirestore(app, databaseId);
  }
  return getFirestore(app);
}

export function getDefaultApp() {
  return getApps().find((app) => app.name === "[DEFAULT]") ?? getTokenVerifierApp();
}

export function adminStorageBucket() {
  const app = getAdminApp();
  const bucketName = (
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || appletConfig.storageBucket || ""
  ).trim();
  if (!bucketName) throw new Error("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is not configured.");
  return getStorage(app).bucket(bucketName);
}

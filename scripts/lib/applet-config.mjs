import fs from "node:fs";
import path from "node:path";

let cachedConfig = null;

export function readAppletConfig() {
  if (cachedConfig) return cachedConfig;
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), "firebase-applet-config.json"), "utf8");
    cachedConfig = JSON.parse(raw);
  } catch {
    cachedConfig = {};
  }
  return cachedConfig;
}

export function resolveDatabaseId(env = process.env) {
  const fromEnv = typeof env.NEXT_PUBLIC_FIREBASE_DATABASE_ID === "string"
    ? env.NEXT_PUBLIC_FIREBASE_DATABASE_ID.trim()
    : "";
  if (fromEnv) return fromEnv;
  const fromApplet = typeof readAppletConfig().firestoreDatabaseId === "string"
    ? readAppletConfig().firestoreDatabaseId.trim()
    : "";
  return fromApplet || "(default)";
}

export function resolveStorageBucket(env = process.env) {
  const fromEnv = typeof env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET === "string"
    ? env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET.trim()
    : "";
  if (fromEnv) return fromEnv;
  const fromApplet = typeof readAppletConfig().storageBucket === "string"
    ? readAppletConfig().storageBucket.trim()
    : "";
  return fromApplet;
}

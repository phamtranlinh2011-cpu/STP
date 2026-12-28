import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { resolveDatabaseId } from "./lib/applet-config.mjs";
import { toMillisOrNull } from "../src/lib/redeem-code.mjs";

const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!serviceAccountJson && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error("Missing FIREBASE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS. Cannot scan live Firestore.");
  process.exit(1);
}

const credential = serviceAccountJson ? cert(JSON.parse(serviceAccountJson)) : applicationDefault();
const projectId = serviceAccountJson
  ? JSON.parse(serviceAccountJson).project_id
  : process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT;

const app = initializeApp({ credential, projectId });
const db = getFirestore(app, resolveDatabaseId(process.env));

const [usersSnap, publicSnap, privateSnap, upgradeSnap] = await Promise.all([
  db.collection("users").get(),
  db.collection("publicProfiles").get(),
  db.collection("privateUsers").get(),
  db.collection("upgradeRequests").where("status", "==", "approved").get(),
]);

const memberIdOwners = new Map();
const usernameOwners = new Map();
const studentIdOwners = new Map();

function pushOwner(map, key, owner) {
  const normalized = String(key || "").trim();
  if (!normalized) return;
  if (!map.has(normalized)) map.set(normalized, []);
  map.get(normalized).push(owner);
}

const approvedUpgradeUids = new Set(upgradeSnap.docs.map((doc) => doc.id));
const permanentFromApprovedRequests = [];

for (const doc of usersSnap.docs) {
  const data = doc.data();
  pushOwner(memberIdOwners, data.memberId, doc.id);
  pushOwner(usernameOwners, String(data.username || "").toLowerCase(), doc.id);

  const rank = String(data.rank || "").trim().toLowerCase();
  const expiresMs = toMillisOrNull(data.premiumExpiresAt);
  if (approvedUpgradeUids.has(doc.id) && rank === "premium" && expiresMs === null) {
    permanentFromApprovedRequests.push({
      uid: doc.id,
      memberId: String(data.memberId || ""),
      username: String(data.username || ""),
    });
  }
}

for (const doc of privateSnap.docs) {
  const data = doc.data();
  pushOwner(studentIdOwners, String(data.studentId || "").toUpperCase(), doc.id);
}

const publicOwnerMismatches = [];
for (const doc of publicSnap.docs) {
  const data = doc.data();
  const ownerUid = String(data.uid || "");
  if (!ownerUid) {
    publicOwnerMismatches.push({ memberId: doc.id, reason: "missing_uid" });
    continue;
  }
  const userDoc = usersSnap.docs.find((u) => u.id === ownerUid);
  if (!userDoc) {
    publicOwnerMismatches.push({ memberId: doc.id, uid: ownerUid, reason: "missing_user_doc" });
  } else if (String(userDoc.data().memberId || "") !== doc.id) {
    publicOwnerMismatches.push({
      memberId: doc.id,
      uid: ownerUid,
      userMemberId: String(userDoc.data().memberId || ""),
      reason: "member_id_mismatch",
    });
  }
}

function findDuplicates(map) {
  return Array.from(map.entries())
    .filter(([, owners]) => owners.length > 1)
    .map(([value, owners]) => ({ value, count: owners.length, owners }));
}

const report = {
  scanned: {
    users: usersSnap.size,
    publicProfiles: publicSnap.size,
    privateUsers: privateSnap.size,
    approvedUpgradeRequests: upgradeSnap.size,
  },
  duplicates: {
    memberId: findDuplicates(memberIdOwners),
    username: findDuplicates(usernameOwners),
    studentId: findDuplicates(studentIdOwners),
  },
  publicOwnerMismatches,
  permanentPremiumFromApprovedRequests: permanentFromApprovedRequests,
};

console.log(JSON.stringify(report, null, 2));

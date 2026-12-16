import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldPath, getFirestore } from "firebase-admin/firestore";
import { buildSearchTokens } from "../src/lib/search-index.mjs";
import { stripInlineFormatTags } from "../src/lib/rich-text.mjs";
import { resolveDatabaseId } from "./lib/applet-config.mjs";

const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is required.");
const serviceAccount = JSON.parse(raw);
if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) throw new Error("Service account JSON is missing required fields.");
const app = getApps()[0] || initializeApp({ credential: cert({ projectId: serviceAccount.project_id, clientEmail: serviceAccount.client_email, privateKey: serviceAccount.private_key.replace(/\\n/g, "\n") }) });
const databaseId = resolveDatabaseId();
const db = databaseId !== "(default)" ? getFirestore(app, databaseId) : getFirestore(app);
const sources = [
  { name: "news", fields: ["title", "summary", "category"] },
  { name: "opportunities", fields: ["title", "summary", "details", "category", "reward"] },
  { name: "tools", fields: ["title", "summary", "description", "category"] },
  { name: "materials", fields: ["title", "summary", "category", "format", "subject", "courseCode"] },
  { name: "forumPosts", fields: ["title", "content", "category"] },
];
let total = 0;
for (const source of sources) {
  const collectionRef = db.collection(source.name);
  let cursor = null;
  let sourceCount = 0;
  while (true) {
    let pageQuery = collectionRef.orderBy(FieldPath.documentId()).limit(400);
    if (cursor) pageQuery = pageQuery.startAfter(cursor);
    const snapshot = await pageQuery.get();
    if (snapshot.empty) break;
    const batch = db.batch();
    for (const document of snapshot.docs) {
      const data = document.data();
      const values = source.fields.map(field => typeof data[field] === "string" ? stripInlineFormatTags(data[field]) : "");
      batch.update(document.ref, { searchTokens: buildSearchTokens(...values) });
      total += 1; sourceCount += 1;
    }
    await batch.commit();
    cursor = snapshot.docs.at(-1);
    if (snapshot.size < 400) break;
  }
  console.log(`${source.name}: indexed ${sourceCount} document(s)`);
}
console.log(`Search index ready: ${total} documents in ${databaseId}. Re-run after importing legacy data.`);

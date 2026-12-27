import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  USER_RANK,
  isBootstrappedSuperAdminIdentity,
  normalizeUserRank,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { resolveEffectiveUserRank } from "@/lib/redeem-code.mjs";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Admin service is not configured." }, { status: 503 });
  }
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 2048) {
      return NextResponse.json({ message: "Payload too large" }, { status: 413 });
    }
    const body = JSON.parse(rawBody) as { uid?: unknown; rank?: unknown; requestAction?: unknown };
    const targetUid = typeof body.uid === "string" ? body.uid.trim() : "";
    const requestAction = body.requestAction === "approve" || body.requestAction === "reject" ? body.requestAction : null;
    const rawRank = typeof body.rank === "string" ? body.rank.trim().toLowerCase() : "";
    const validRank = rawRank === USER_RANK.FREE || rawRank === USER_RANK.PREMIUM;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || (!validRank && requestAction !== "reject")) {
      return NextResponse.json({ message: "Invalid target or rank value." }, { status: 400 });
    }

    const db = adminDb();
    const [adminSnap, actorSnap, actorAuth] = await Promise.all([
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("users").doc(decoded.uid).get(),
      auth.getUser(decoded.uid),
    ]);

    const isBootstrappedActor = isBootstrappedSuperAdminIdentity(
      decoded.email || actorAuth.email,
      decoded.email_verified === true,
    );
    const actorAdminRole = adminSnap.exists ? String(adminSnap.get("role") || "") : "";
    const hasSuperDoc = actorAdminRole === "super_admin";
    const actorAllowed = !actorAuth.disabled && (isBootstrappedActor
      ? (!actorSnap.exists || actorSnap.get("status") !== "suspended")
      : (hasSuperDoc && actorSnap.exists && actorSnap.get("status") === "active"));
    if (!actorAllowed) {
      return NextResponse.json({ message: "Only an active super administrator can manage member ranks." }, { status: 403 });
    }

    const userRef = db.collection("users").doc(targetUid);
    const upgradeReqRef = db.collection("upgradeRequests").doc(targetUid);
    const nextRank = requestAction === "approve" ? USER_RANK.PREMIUM : normalizeUserRank(rawRank);

    const outcome = await db.runTransaction(async (transaction) => {
      const [targetUserSnap, upgradeReqSnap] = await Promise.all([
        transaction.get(userRef),
        transaction.get(upgradeReqRef),
      ]);
      if (!targetUserSnap.exists) {
        throw new Error("TARGET_NOT_FOUND");
      }

      const now = FieldValue.serverTimestamp();
      if (requestAction === "reject") {
        if (!upgradeReqSnap.exists) {
          throw new Error("REQUEST_NOT_FOUND");
        }
        transaction.update(upgradeReqRef, {
          status: "rejected",
          reviewedAt: now,
          reviewerUid: decoded.uid,
        });
        return {
          rank: resolveEffectiveUserRank(targetUserSnap.get("rank"), targetUserSnap.get("premiumExpiresAt")),
          requestStatus: "rejected" as const,
        };
      }

      const memberId = typeof targetUserSnap.get("memberId") === "string"
        ? String(targetUserSnap.get("memberId"))
        : "";
      const publicRef = /^\d{6}$/.test(memberId) && memberId !== "000000"
        ? db.collection("publicProfiles").doc(memberId)
        : null;
      const publicSnap = publicRef ? await transaction.get(publicRef) : null;

      transaction.update(userRef, {
        rank: nextRank,
        premiumExpiresAt: FieldValue.delete(),
        updatedAt: now,
      });
      if (publicRef && publicSnap?.exists && publicSnap.get("uid") === targetUid) {
        transaction.update(publicRef, {
          rank: nextRank,
          updatedAt: now,
        });
      }
      if (nextRank === USER_RANK.PREMIUM && upgradeReqSnap.exists) {
        transaction.update(upgradeReqRef, {
          status: "approved",
          reviewedAt: now,
          reviewerUid: decoded.uid,
        });
      }

      return {
        rank: nextRank,
        requestStatus: upgradeReqSnap.exists && nextRank === USER_RANK.PREMIUM ? ("approved" as const) : null,
      };
    });

    try {
      await db.collection("auditLogs").add({
        actorUid: decoded.uid,
        actorRole: "super_admin",
        action: requestAction === "reject" ? "upgrade_request.reject" : "account.rank_update",
        entityType: "user",
        entityId: targetUid,
        summary: requestAction === "reject"
          ? "Rejected Premium upgrade request."
          : `Updated member account rank to ${outcome.rank}.`,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch { /* Rank state is already committed. */ }

    return NextResponse.json(
      { ok: true, ...outcome },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "TARGET_NOT_FOUND") {
      return NextResponse.json({ message: "Member account was not found." }, { status: 404 });
    }
    if (msg === "REQUEST_NOT_FOUND") {
      return NextResponse.json({ message: "Upgrade request was not found." }, { status: 404 });
    }
    return NextResponse.json({ message: "Unable to update member rank." }, { status: 400 });
  }
}

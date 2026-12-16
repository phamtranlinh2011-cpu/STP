import { FieldValue, type DocumentSnapshot, type Firestore, type Transaction } from "firebase-admin/firestore";
import { formatMemberId } from "./onboarding-helpers.mjs";

export const MAX_MEMBER_ID_NUMBER = 999_999;

export type AllocatedMemberSlot = {
  memberId: string;
  counterNumber: number;
  existingPublicProfileSnap: DocumentSnapshot | null;
};

/**
 * Reserves the next sequential 6-digit member ID in an Admin Firestore transaction.
 * Must be executed before any writes inside the transaction.
 */
export async function reserveNextMemberIdInTransaction(
  db: Firestore,
  tx: Transaction,
  uid: string,
  maxProbes = 25,
): Promise<AllocatedMemberSlot> {
  const counterRef = db.collection("counters").doc("memberId");
  const counterSnap = await tx.get(counterRef);
  const rawCurrent = counterSnap.exists ? Number(counterSnap.data()?.current ?? 0) : 0;
  const currentCount = Number.isInteger(rawCurrent) && rawCurrent >= 0 ? rawCurrent : 0;

  let candidateNum = Math.max(1, currentCount + 1);
  for (let attempt = 0; attempt < maxProbes; attempt += 1) {
    if (!Number.isInteger(candidateNum) || candidateNum < 1 || candidateNum > MAX_MEMBER_ID_NUMBER) {
      throw new Error("Đã đạt giới hạn mã thành viên.");
    }
    const candidateId = formatMemberId(candidateNum);
    const publicSnap = await tx.get(db.collection("publicProfiles").doc(candidateId));
    if (!publicSnap.exists || publicSnap.get("uid") === uid) {
      return {
        memberId: candidateId,
        counterNumber: candidateNum,
        existingPublicProfileSnap: publicSnap,
      };
    }
    candidateNum += 1;
  }

  throw new Error("Không thể cấp mã thành viên mới. Vui lòng thử lại.");
}

export function writeMemberCounterInTransaction(
  db: Firestore,
  tx: Transaction,
  counterNumber: number,
  memberId: string,
): void {
  if (!Number.isInteger(counterNumber) || counterNumber < 1 || counterNumber > MAX_MEMBER_ID_NUMBER) {
    throw new Error("Đã đạt giới hạn mã thành viên.");
  }
  tx.set(db.collection("counters").doc("memberId"), {
    current: counterNumber,
    lastMemberId: memberId,
    updatedAt: FieldValue.serverTimestamp(),
  });
}

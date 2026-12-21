import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  GroqApiError,
  callGroqChat,
  resolveGroqConfig,
  type GroqMessageTurn,
} from "@/lib/groq/server";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  AI_DAILY_LIMIT_FREE,
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
  normalizeUserRank,
} from "@/lib/firebase/onboarding-helpers.mjs";
import {
  buildAiUsageSummary,
  computeNextUsageCount,
  computeRefundedUsageCount,
  type AiUsageSummary,
} from "@/lib/ai-quota-helpers.mjs";

export const runtime = "nodejs";

const SYSTEM_INSTRUCTION = `Bạn là Trợ lý AI chính thức của STP (Share Training Points) — một không gian cộng đồng sinh viên độc lập (không phải website chính thức của Trường Đại học Tôn Đức Thắng / TDTU).

Vai trò và nguyên tắc trả lời:
1. Hỗ trợ sinh viên về điểm rèn luyện (DRL), phương pháp học tập, tìm kiếm cơ hội (học bổng, cuộc thi, việc làm, thực tập), viết bài Forum hiệu quả và hướng dẫn sử dụng các khu vực trên STP (Trang chủ, Điểm rèn luyện, Forum, Tin tức, Kiếm tiền & cơ hội, Trang cá nhân, Cài đặt).
2. Trên công cụ theo dõi ĐRL của STP, cấu trúc đánh giá theo thang 100 gồm 6 hạng mục (mỗi hạng mục tối đa 20 điểm, tổng điểm ghi nhận tối đa 100 điểm): Học tập / Học thuật; Chấp hành nội quy, quy chế, quy định của trường; Chính trị – xã hội, văn hóa, văn nghệ, thể thao; Hoạt động cộng đồng, công tác xã hội, tình nguyện; Tinh thần tiên phong, gương mẫu; và Điểm thưởng.
3. Không tự bịa liên kết hoặc tuyên bố đang truy cập web trực tiếp. Hãy nhắc rõ khi thông tin phụ thuộc quy định mới của từng học kỳ.
4. Không bao giờ yêu cầu hoặc khuyến khích người dùng nhập mật khẩu cổng sinh viên, mã OTP hay thông tin nhạy cảm.
5. Trả lời rõ ràng, súc tích, thân thiện, có cấu trúc (gạch đầu dòng khi liệt kê). Mặc định dùng ngôn ngữ phù hợp với yêu cầu của người dùng (ưu tiên tiếng Việt trừ khi người dùng hỏi bằng tiếng Anh).`;

function normalizeHistory(raw: unknown): GroqMessageTurn[] {
  if (!Array.isArray(raw)) return [];
  const valid: GroqMessageTurn[] = [];
  for (const item of raw.slice(-16)) {
    if (!item || typeof item !== "object") continue;
    const role = (item as { role?: unknown }).role;
    const text = (item as { text?: unknown }).text;
    if ((role === "user" || role === "model") && typeof text === "string") {
      const cleaned = text.trim().slice(0, 4000);
      if (cleaned.length > 0) {
        if (valid.length === 0 && role !== "user") continue;
        if (valid.length > 0 && valid[valid.length - 1].role === role) {
          valid[valid.length - 1] = { role, text: cleaned };
        } else {
          valid.push({ role, text: cleaned });
        }
      }
    }
  }
  if (valid.length > 0 && valid[valid.length - 1].role !== "model") {
    valid.pop();
  }
  return valid;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorStatus(error: unknown): number | null {
  if (error instanceof GroqApiError) return error.status;
  if (typeof error === "object" && error && "status" in error) {
    const status = Number((error as { status?: unknown }).status);
    if (Number.isFinite(status)) return status;
  }
  return null;
}

function countWords(value: string): number {
  return value.trim().split(/\s+/u).filter(Boolean).length;
}

function vietnamDateKey(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value || "00";
  return part("year") + "-" + part("month") + "-" + part("day");
}

export async function POST(request: Request) {
  let activeDb: ReturnType<typeof adminDb> | null = null;
  let quotaRef: FirebaseFirestore.DocumentReference | null = null;
  let quotaCharged = false;
  let isPremiumUser = false;
  let lastUsageCount = 0;

  const refundQuota = async (): Promise<AiUsageSummary | null> => {
    if (!quotaCharged || !activeDb || !quotaRef) return null;
    quotaCharged = false;
    let restoredUsed = computeRefundedUsageCount(lastUsageCount);
    try {
      restoredUsed = await activeDb.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(quotaRef!);
        if (!snapshot.exists) return 0;
        const current = Number(snapshot.data()?.count ?? 0);
        if (!Number.isInteger(current) || current <= 0) return 0;
        const refunded = computeRefundedUsageCount(current);
        transaction.update(quotaRef!, {
          count: refunded,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return refunded;
      });
    } catch {
      // Best-effort quota refund should not mask the upstream AI error response.
    }
    return buildAiUsageSummary({ used: restoredUsed, isPremium: isPremiumUser });
  };

  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!token) {
      return NextResponse.json(
        { message: "Vui lòng đăng nhập để sử dụng Trợ lý AI." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 32_768) {
      return NextResponse.json({ message: "Nội dung hội thoại vượt quá giới hạn cho phép." }, { status: 413 });
    }
    let body: { message?: unknown; history?: unknown; locale?: unknown };
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid JSON");
      body = parsed as { message?: unknown; history?: unknown; locale?: unknown };
    } catch {
      return NextResponse.json({ message: "Yêu cầu gửi lên không hợp lệ." }, { status: 400 });
    }

    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) return NextResponse.json({ message: "Vui lòng nhập nội dung câu hỏi." }, { status: 400 });
    if (countWords(message) > 750) {
      return NextResponse.json({ message: "Mỗi câu hỏi được tối đa 750 từ." }, { status: 400 });
    }
    if (message.length > 10_000) {
      return NextResponse.json({ message: "Câu hỏi vượt quá giới hạn ký tự cho phép." }, { status: 400 });
    }

    const auth = adminAuth();
    if (!hasAdminCredentials) {
      try {
        const decoded = await auth.verifyIdToken(token, false);
        const isSuper = decoded.email_verified === true
          && decoded.mustChangePassword !== true
          && isBootstrappedSuperAdminIdentity(decoded.email, true);
        if (isSuper) {
          const groqConfig = await resolveGroqConfig(null);
          if (!groqConfig.configured || !groqConfig.apiKey) {
            return NextResponse.json(
              { message: "Trợ lý AI chưa sẵn sàng. Hãy vào Giám sát hệ thống (/admin/monitoring) để nhập GROQ_API_KEY." },
              { status: 503, headers: { "Cache-Control": "no-store" } },
            );
          }
          const history = normalizeHistory(body.history);
          const localeHint = body.locale === "en"
            ? "\n\nƯu tiên trả lời bằng tiếng Anh nếu người dùng dùng giao diện tiếng Anh và câu hỏi viết bằng tiếng Anh."
            : "";
          const result = await callGroqChat({
            apiKey: groqConfig.apiKey,
            model: groqConfig.model,
            systemInstruction: SYSTEM_INSTRUCTION + localeHint,
            history,
            message,
          });
          const reply = result.reply.trim();
          if (!reply) {
            return NextResponse.json(
              { message: "Trợ lý AI chưa thể tạo câu trả lời cho yêu cầu này. Hãy thử diễn đạt lại." },
              { status: 502, headers: { "Cache-Control": "no-store" } },
            );
          }
          return NextResponse.json(
            {
              reply,
              sources: [],
              rank: "premium",
              usage: buildAiUsageSummary({ used: 0, isPremium: true }),
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        }
      } catch (fallbackErr) {
        if (fallbackErr instanceof GroqApiError) throw fallbackErr;
      }
      return NextResponse.json(
        { message: "Trợ lý AI tạm thời không khả dụng vì máy chủ chưa cấu hình Firebase Admin." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json(
        { message: "Vui lòng xác minh email trước khi sử dụng Trợ lý AI." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const db = adminDb();
    const groqConfig = await resolveGroqConfig(db);
    if (!groqConfig.configured || !groqConfig.apiKey) {
      return NextResponse.json(
        { message: "Trợ lý AI chưa sẵn sàng vì GROQ_API_KEY chưa được cấu hình trên máy chủ hoặc trong trang Quản trị." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const account = await auth.getUser(decoded.uid);
    if (account.disabled) {
      return NextResponse.json(
        { message: "Tài khoản đã bị vô hiệu hóa." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const [profile, privateProfile, adminSnap] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
    ]);
    const isBootstrappedSuper = decoded.mustChangePassword !== true
      && isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    const isAdmin = (decoded.mustChangePassword !== true && adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role"))))
      || isBootstrappedSuper;
    const accountAllowed = isAdmin
      ? (isBootstrappedSuper ? (!profile.exists || profile.get("status") !== "suspended") : (profile.exists && profile.get("status") === "active"))
      : (
        profile.exists && profile.get("status") === "active" &&
        isActivePrivateUserData(privateProfile.data())
      );
    if (!accountAllowed) {
      return NextResponse.json(
        { message: "Tài khoản chưa hoàn tất xác minh thành viên hoặc đang bị khóa." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const userRank = normalizeUserRank(profile.get("rank"));
    const isPremium = userRank === "premium";
    isPremiumUser = isPremium;
    activeDb = db;

    const dateKey = vietnamDateKey();
    quotaRef = db.collection("aiChatUsage").doc(decoded.uid + "_" + dateKey);
    const activeQuotaRef = quotaRef;
    const usage = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(activeQuotaRef);
      const used = Number(snapshot.data()?.count ?? 0);
      if (!Number.isInteger(used) || used < 0) throw new Error("Invalid AI quota state");
      if (!isPremium && used >= AI_DAILY_LIMIT_FREE) return { allowed: false, used };
      const nextUsed = computeNextUsageCount(used);
      transaction.set(activeQuotaRef, {
        uid: decoded.uid,
        date: dateKey,
        count: nextUsed,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return { allowed: true, used: nextUsed };
    });

    if (!usage.allowed) {
      return NextResponse.json(
        {
          message: `Bạn đã sử dụng hết ${AI_DAILY_LIMIT_FREE} lượt hỏi STP AI hôm nay. Hãy nâng cấp Premium để nhắn tin không giới hạn.`,
          rank: userRank,
          usage: buildAiUsageSummary({ used: usage.used, isPremium: false }),
        },
        { status: 429, headers: { "Cache-Control": "no-store" } },
      );
    }

    quotaCharged = true;
    lastUsageCount = usage.used;

    const history = normalizeHistory(body.history);
    const localeHint = body.locale === "en"
      ? "\n\nƯu tiên trả lời bằng tiếng Anh nếu người dùng dùng giao diện tiếng Anh và câu hỏi viết bằng tiếng Anh."
      : "";

    const apiKey = groqConfig.apiKey;
    const callModel = () => callGroqChat({
      apiKey,
      model: groqConfig.model,
      systemInstruction: SYSTEM_INSTRUCTION + localeHint,
      history,
      message,
    });

    let result;
    try {
      result = await callModel();
    } catch (firstError) {
      const status = getErrorStatus(firstError);
      if (status !== null && status >= 400 && status < 500) throw firstError;
      await sleep(400);
      result = await callModel();
    }

    const reply = result.reply.trim();
    if (!reply) {
      const refundedUsage = await refundQuota();
      return NextResponse.json(
        {
          message: "Trợ lý AI chưa thể tạo câu trả lời cho yêu cầu này. Hãy thử diễn đạt lại.",
          ...(refundedUsage ? { usage: refundedUsage } : {}),
        },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    quotaCharged = false;
    return NextResponse.json(
      {
        reply,
        sources: [],
        rank: userRank,
        usage: buildAiUsageSummary({ used: usage.used, isPremium }),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const refundedUsage = await refundQuota();
    const status = getErrorStatus(error);
    const rawMsg = error instanceof Error ? error.message : String(error);
    const usagePayload = refundedUsage ? { usage: refundedUsage } : {};
    if (status === 401 && !(error instanceof GroqApiError)) {
      return NextResponse.json(
        { message: "Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (status === 429 || /rate_limit_exceeded/i.test(rawMsg)) {
      return NextResponse.json(
        { message: "Trợ lý AI đang vượt quá giới hạn lượt gọi. Vui lòng thử lại sau ít phút.", ...usagePayload },
        { status: 429, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (status === 404 || /model_not_found|does not exist/i.test(rawMsg)) {
      return NextResponse.json(
        { message: "Mô hình Groq AI được cấu hình hiện không khả dụng.", ...usagePayload },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (error instanceof GroqApiError && (status === 401 || status === 403 || /invalid_api_key/i.test(rawMsg))) {
      return NextResponse.json(
        { message: "Groq API key không hợp lệ hoặc chưa được cấp quyền. Hãy kiểm tra lại trong trang Quản trị hoặc biến môi trường.", ...usagePayload },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { message: "Không thể kết nối tới trợ lý AI lúc này." + (status ? " (HTTP " + status + ")" : ""), ...usagePayload },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}

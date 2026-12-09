import { NextResponse } from "next/server";
import type { Content } from "@google/genai";
import { getGeminiClient } from "@/lib/gemini/server";

export const runtime = "nodejs";

type ClientTurn = {
  role: "user" | "model";
  text: string;
};

type GroundingSource = {
  title: string;
  uri: string;
};

const SYSTEM_INSTRUCTION = `Bạn là Trợ lý AI chính thức của STP (Share Training Points) — một không gian cộng đồng sinh viên độc lập (không phải website chính thức của Trường Đại học Tôn Đức Thắng / TDTU).

Vai trò và nguyên tắc trả lời:
1. Hỗ trợ sinh viên về điểm rèn luyện (DRL), phương pháp học tập, tìm kiếm cơ hội (học bổng, cuộc thi, việc làm, thực tập), viết bài Forum hiệu quả và hướng dẫn sử dụng các khu vực trên STP (Trang chủ, Điểm rèn luyện, Forum, Tin tức, Kiếm tiền & cơ hội, Trang cá nhân, Cài đặt).
2. Khi câu hỏi liên quan đến thông tin cập nhật, quy định mới, sự kiện, học bổng hoặc kiến thức cần kiểm chứng ngoài thực tế, hãy sử dụng công cụ Google Search được cung cấp để tra cứu dữ liệu mới và chính xác.
3. Không bao giờ yêu cầu hoặc khuyến khích người dùng nhập mật khẩu cổng sinh viên, mã OTP hay thông tin nhạy cảm. Nhấn mạnh minh bạch khi thông tin phụ thuộc quy định từng học kỳ của nhà trường.
4. Trả lời rõ ràng, súc tích, thân thiện, có cấu trúc (gạch đầu dòng khi liệt kê). Mặc định dùng ngôn ngữ phù hợp với yêu cầu của người dùng (ưu tiên tiếng Việt trừ khi người dùng hỏi bằng tiếng Anh).`;

function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function extractGroundingSources(chunks: unknown): GroundingSource[] {
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];

  for (const chunk of chunks) {
    if (!chunk || typeof chunk !== "object") continue;
    const web = (chunk as { web?: { uri?: unknown; title?: unknown } }).web;
    if (!web) continue;
    const uri = safeHttpUrl(web.uri);
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    const rawTitle = typeof web.title === "string" ? web.title.trim() : "";
    let fallbackHost = uri;
    try {
      fallbackHost = new URL(uri).hostname.replace(/^www\./, "");
    } catch {
      fallbackHost = uri;
    }
    sources.push({
      title: (rawTitle || fallbackHost).slice(0, 120),
      uri,
    });
    if (sources.length >= 6) break;
  }

  return sources;
}

function normalizeHistory(raw: unknown): Content[] {
  if (!Array.isArray(raw)) return [];
  const valid: ClientTurn[] = [];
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
  return valid.map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }],
  }));
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorStatus(error: unknown): number | null {
  if (typeof error === "object" && error && "status" in error) {
    const status = Number((error as { status?: unknown }).status);
    if (Number.isFinite(status)) return status;
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 32_768) {
      return NextResponse.json({ message: "Nội dung hội thoại vượt quá giới hạn cho phép." }, { status: 413 });
    }

    let body: { message?: unknown; history?: unknown; locale?: unknown };
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Invalid JSON");
      }
      body = parsed as { message?: unknown; history?: unknown; locale?: unknown };
    } catch {
      return NextResponse.json({ message: "Yêu cầu gửi lên không hợp lệ." }, { status: 400 });
    }

    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) {
      return NextResponse.json({ message: "Vui lòng nhập nội dung câu hỏi." }, { status: 400 });
    }
    if (message.length > 2000) {
      return NextResponse.json({ message: "Câu hỏi tối đa 2000 ký tự." }, { status: 400 });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return NextResponse.json(
        { message: "Trợ lý AI chưa sẵn sàng vì GEMINI_API_KEY chưa được cấu hình trên máy chủ." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const history = normalizeHistory(body.history);
    const localeHint = body.locale === "en" ? "\n\nƯu tiên trả lời bằng tiếng Anh nếu người dùng dùng giao diện tiếng Anh và câu hỏi viết bằng tiếng Anh." : "";

    const callModel = async () => {
      const chat = ai.chats.create({
        model: "gemini-4-hydrogen",
        history,
        config: {
          systemInstruction: `${SYSTEM_INSTRUCTION}${localeHint}`,
          tools: [{ googleSearch: {} }],
        },
      });
      return chat.sendMessage({ message });
    };

    let response;
    try {
      response = await callModel();
    } catch (firstError) {
      const status = getErrorStatus(firstError);
      if (status !== null && status >= 400 && status < 500) {
        throw firstError;
      }
      await sleep(400);
      response = await callModel();
    }

    const reply = (response.text ?? "").trim();
    if (!reply) {
      return NextResponse.json(
        { message: "Trợ lý AI chưa thể tạo câu trả lời cho yêu cầu này. Hãy thử diễn đạt lại." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    const sources = extractGroundingSources(
      response.candidates?.[0]?.groundingMetadata?.groundingChunks,
    );

    return NextResponse.json(
      { reply, sources },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const status = getErrorStatus(error);
    const rawMsg = error instanceof Error ? error.message : String(error);

    if (status === 403 || /API_KEY_INVALID|PERMISSION_DENIED|API key not valid/i.test(rawMsg)) {
      return NextResponse.json(
        { message: "API key Gemini không hợp lệ hoặc chưa được cấp quyền. Hãy kiểm tra trong Settings > Secrets." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (status === 429 || /RESOURCE_EXHAUSTED/i.test(rawMsg)) {
      return NextResponse.json(
        { message: "Trợ lý AI đang vượt quá giới hạn lượt gọi. Vui lòng thử lại sau ít phút." },
        { status: 429, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (status === 404 || /NOT_FOUND/i.test(rawMsg)) {
      return NextResponse.json(
        { message: "Mô hình AI được cấu hình hiện không khả dụng." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      { message: `Không thể kết nối tới trợ lý AI lúc này.${status ? ` (HTTP ${status})` : ""}` },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}

import { NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return NextResponse.json({ message: "Vui lòng đăng nhập lại." }, { status: 401 });
    const decoded = await adminAuth().verifyIdToken(token);
    if (decoded.email_verified !== true) {
      return NextResponse.json({ message: "Vui lòng xác minh email trước khi sử dụng tính năng này." }, { status: 403 });
    }
    // A real TDTU connector is intentionally not enabled until the university-approved
    // authentication and data-access method is confirmed. Never accept portal passwords here.
    return NextResponse.json({ message: "Bộ kết nối cổng sinh viên chưa được cấu hình. STP hiện chưa nhận hoặc lưu mật khẩu TDTU." }, { status: 501 });
  } catch {
    return NextResponse.json({ message: "Phiên đăng nhập không hợp lệ hoặc máy chủ chưa được cấu hình." }, { status: 401 });
  }
}

"use client";

import Image from "next/image";
import {
  ArrowUpRight,
  CalendarDays,
  Coffee,
  GraduationCap,
  HeartHandshake,
  Lightbulb,
  Target,
  UserRound,
  Users,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { useApp } from "@/components/providers/app-provider";

export default function AboutPage() {
  const { locale } = useApp();
  const isEn = locale === "en";
  return (
    <>
      <PageHeading
        eyebrow="ABOUT STP"
        title="Share Training Points"
        description={isEn ? "An independent student community to learn, share resources and tools, and grow together." : "Không gian cộng đồng độc lập dành cho sinh viên học hỏi, chia sẻ tài liệu, công cụ và phát triển cùng nhau."}
      />

      <div className="grid two-col" style={{ alignItems: "start" }}>
        <div className="grid">
          <section className="card card-pad">
            <div className="panel-head">
              <div>
                <h2 className="section-title">{isEn ? "About the STP project" : "Thông tin dự án STP"}</h2>
                <p className="section-subtitle">{isEn ? "Origin, purpose and the community we serve" : "Nguồn gốc, mục đích và cộng đồng hướng tới"}</p>
              </div>
              <span className="badge badge-blue">Student Project</span>
            </div>

            <div className="list">
              <div className="list-row">
                <div className="list-icon"><UserRound size={18} /></div>
                <div className="list-main">
                  <strong>{isEn ? "Project founder" : "Người tạo ra dự án"}</strong>
                  <p>{isEn ? "Lý Hoàng Gia Bảo — student founder and developer of the STP platform." : "Lý Hoàng Gia Bảo — Sinh viên sáng lập và phát triển nền tảng STP."}</p>
                </div>
              </div>

              <div className="list-row">
                <div className="list-icon"><CalendarDays size={18} /></div>
                <div className="list-main">
                  <strong>{isEn ? "Created" : "Ngày khởi tạo"}</strong>
                  <p>08/12/2026</p>
                </div>
              </div>

              <div className="list-row">
                <div className="list-icon"><Target size={18} /></div>
                <div className="list-main">
                  <strong>{isEn ? "Purpose" : "Mục đích xây dựng"}</strong>
                  <p>
{isEn ? "A focused place for students to track conduct points (DRL), discuss learning in the Forum, share moderated resources, discover useful tools and follow scholarships, competitions and job opportunities." : "Tạo một nơi gọn gàng để sinh viên theo dõi tiến độ điểm rèn luyện (DRL), trao đổi học tập qua Forum, chia sẻ tài liệu có kiểm duyệt, khám phá công cụ hữu ích (Tool) và cập nhật cơ hội học bổng, cuộc thi, việc làm."}                  </p>
                </div>
              </div>

              <div className="list-row">
                <div className="list-icon"><Users size={18} /></div>
                <div className="list-main">
                  <strong>{isEn ? "Who is it for?" : "Dành cho ai"}</strong>
                  <p>
{isEn ? "STP is built for the student community of Ton Duc Thang University (TDTU) to connect, support one another and make progress together." : "Dự án được xây dựng dành riêng cho cộng đồng sinh viên Trường Đại học Tôn Đức Thắng (TDTU) kết nối, hỗ trợ lẫn nhau và cùng tiến bộ mỗi ngày."}                  </p>
                </div>
              </div>
            </div>
          </section>

          <div className="grid three-col">
            {[
              {
                icon: GraduationCap,
                title: isEn ? "Track progress" : "Theo dõi tiến bộ",
                text: isEn ? "Organize conduct point and learning activity information clearly." : "Tổ chức thông tin điểm rèn luyện và hoạt động học tập một cách rõ ràng.",
              },
              {
                icon: HeartHandshake,
                title: isEn ? "Connect the community" : "Kết nối cộng đồng",
                text: isEn ? "Create a space for TDTU students to share knowledge and useful resources." : "Tạo môi trường để sinh viên TDTU chia sẻ kiến thức và tài liệu hữu ích.",
              },
              {
                icon: Lightbulb,
                title: isEn ? "Discover opportunities" : "Mở rộng cơ hội",
                text: isEn ? "Collect learning tools, competitions, scholarships and growth opportunities." : "Tổng hợp Tool học tập, cuộc thi, học bổng và các cơ hội phát triển.",
              },
            ].map((x) => {
              const Icon = x.icon;
              return (
                <div className="card card-pad" key={x.title}>
                  <div className="list-icon"><Icon size={18} /></div>
                  <h3 style={{ marginTop: 12, marginBottom: 6, fontSize: 15 }}>{x.title}</h3>
                  <p className="muted" style={{ margin: 0, fontSize: 12 }}>{x.text}</p>
                </div>
              );
            })}
          </div>

          <section className="card card-pad">
            <h2 className="section-title">{isEn ? "Relationship with TDTU" : "Quan hệ với TDTU"}</h2>
            <p className="muted" style={{ marginTop: 8 }}>
{isEn ? "STP is an independent student community project. It is not the official website of Ton Duc Thang University and does not represent the university. The TDTU logo is displayed only in a small size to identify the student community context." : "STP là dự án cộng đồng độc lập do sinh viên thực hiện, không phải website chính thức của Trường Đại học Tôn Đức Thắng và không đại diện cho nhà trường. Logo TDTU được hiển thị ở kích thước nhỏ để nhận diện bối cảnh cộng đồng sinh viên."}            </p>
            <a className="text-link" href="https://tdtu.edu.vn/" target="_blank" rel="noopener noreferrer">
              {isEn ? "Official TDTU website" : "Website chính thức TDTU"} <ArrowUpRight size={13} style={{ verticalAlign: "middle" }} />
            </a>
          </section>
        </div>

        <aside className="card card-pad" style={{ textAlign: "center" }}>
          <div className="panel-head" style={{ justifyContent: "center", textAlign: "center", flexDirection: "column" }}>
            <div className="list-icon" style={{ margin: "0 auto" }}><Coffee size={19} /></div>
            <div>
              <h2 className="section-title">{isEn ? "Support STP" : "Ủng hộ phát triển STP"}</h2>
              <p className="section-subtitle">{isEn ? "Your donation helps keep the platform free" : "Donate tiếp sức duy trì hệ thống miễn phí"}</p>
            </div>
          </div>

          <div
            style={{
              maxWidth: 320,
              margin: "0 auto",
              padding: 10,
              borderRadius: 18,
              border: "1px solid var(--line)",
              background: "#fff",
            }}
          >
            <Image
              src="/assets/aistudio/715adf73ccde4c8015cf_9b0531ed.jpg"
              alt={isEn ? "MoMo VietQR donation code for Lý Hoàng Gia Bảo" : "Mã QR MoMo VietQR ủng hộ Lý Hoàng Gia Bảo"}
              width={720}
              height={768}
              sizes="(max-width: 760px) 100vw, 320px"
              loading="eager"
              decoding="async"
              style={{ width: "100%", height: "auto", borderRadius: 12, display: "block" }}
            />
          </div>

          <div style={{ marginTop: 14 }}>
            <span className="badge badge-blue">MoMo · VietQR · Napas 247</span>
            <p style={{ margin: "10px 0 4px", fontWeight: 700 }}>LY HOANG GIA BAO</p>
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
{isEn ? "Every contribution helps maintain the servers and build more useful features for the TDTU student community." : "Mọi đóng góp của bạn đều giúp duy trì máy chủ và phát triển thêm tính năng hữu ích cho cộng đồng sinh viên TDTU."}            </p>
          </div>
        </aside>
      </div>
    </>
  );
}

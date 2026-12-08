"use client";

import { useEffect, useState } from "react";
import { FileText, Settings, ShieldAlert, Users } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { useApp } from "@/components/providers/app-provider";

export default function AdminPage() {
  const { user, authLoading } = useApp();
  const [role, setRole] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function check() {
      if (authLoading) return;
      setLoading(true);

      if (!user || !user.emailVerified) {
        if (active) {
          setRole(undefined);
          setLoading(false);
        }
        return;
      }

      try {
        const token = await user.getIdTokenResult(true);
        if (active) {
          setRole(typeof token.claims.role === "string" ? token.claims.role : undefined);
        }
      } catch {
        if (active) setRole(undefined);
      } finally {
        if (active) setLoading(false);
      }
    }

    void check();
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  const hasAdminAccess = role === "admin" || role === "super_admin";

  return (
    <>
      <PageHeading
        eyebrow="CONTROL CENTER"
        title="Quản trị STP"
        description="Khu vực quản lý dành cho tài khoản được cấp quyền quản trị."
      />
      {loading ? (
        <div className="card card-pad">Đang kiểm tra quyền...</div>
      ) : !hasAdminAccess ? (
        <section className="card card-pad" style={{ textAlign: "center", padding: 42 }}>
          <ShieldAlert size={34} color="var(--red)" />
          <h2 className="section-title" style={{ marginTop: 12 }}>Không có quyền truy cập</h2>
          <p className="muted">Khu vực này chỉ dành cho tài khoản được cấp custom claim admin/super_admin bằng Firebase Admin SDK.</p>
        </section>
      ) : (
        <div className="grid three-col">
          {[
            { name: "Thành viên", icon: Users, desc: "Xác minh và quản lý tài khoản" },
            { name: "Nội dung", icon: FileText, desc: "Kiểm duyệt Forum và News" },
            { name: "Cấu hình", icon: Settings, desc: "Quản lý thiết lập hệ thống" },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <section className="card card-pad" key={item.name}>
                <Icon size={22} color="var(--blue)" />
                <h3>{item.name}</h3>
                <p className="muted">{item.desc}</p>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}

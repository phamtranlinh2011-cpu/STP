"use client";

import Image from "next/image";
import Link from "next/link";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      className={compact ? "mobile-brand" : "brand"}
      aria-label="STP — Share Training Points"
      title="STP — Share Training Points"
    >
      <span className="brand-lockup">
        <Image
          src="/stp-logo.svg"
          alt="STP — Share Training Points"
          title="STP — Share Training Points"
          width={180}
          height={46}
          className="stp-logo-image"
          priority
        />
        <span className="brand-university">
          <Image
            className="tdtu-brand"
            src="https://tdtu.edu.vn/sites/www/files/logo_2.png"
            alt="Logo Trường Đại học Tôn Đức Thắng"
            width={74}
            height={22}
            decoding="async"
            unoptimized
            onError={(event) => {
              event.currentTarget.style.display = "none";
              const fallback = event.currentTarget.nextElementSibling as HTMLElement | null;
              if (fallback) fallback.style.display = "inline-flex";
            }}
          />
          <span className="tdtu-fallback" style={{ display: "none" }}>TDTU</span>
        </span>
      </span>
    </Link>
  );
}

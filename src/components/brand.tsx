"use client";

import Image from "next/image";
import Link from "next/link";
import { useId } from "react";

export function Brand({ compact = false }: { compact?: boolean }) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const bgGradientId = `stp-bg-${uid}`;
  const redGradientId = `stp-red-${uid}`;

  return (
    <Link
      href="/"
      className={compact ? "mobile-brand" : "brand"}
      aria-label="STP — Share Training Points"
      title="STP — Share Training Points"
    >
      <span className="brand-lockup">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 520 132"
          width={180}
          height={46}
          role="img"
          aria-label="STP — Share Training Points"
          className="stp-logo-image"
        >
          <defs>
            <linearGradient id={bgGradientId} x1="8" y1="4" x2="118" y2="124" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0E397C" />
              <stop offset=".58" stopColor="#1557AE" />
              <stop offset="1" stopColor="#2676D0" />
            </linearGradient>
            <linearGradient id={redGradientId} x1="27" y1="90" x2="106" y2="75" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FF5965" />
              <stop offset="1" stopColor="#D91F35" />
            </linearGradient>
          </defs>
          <rect
            x="5"
            y="5"
            width="122"
            height="122"
            rx="34"
            fill={`url(#${bgGradientId})`}
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="2"
          />
          <path
            d="M96 35C84 23 63 20 45 27C25 35 20 51 32 62C39 69 50 72 65 77L79 82C89 86 89 95 80 101C65 111 41 106 28 94"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="14"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M28 94C44 109 68 113 86 104C99 97 106 86 102 74"
            fill="none"
            stroke={`url(#${redGradientId})`}
            strokeWidth="13"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <text
            x="153"
            y="79"
            fontFamily="Arial, Helvetica, sans-serif"
            fontSize="66"
            fontWeight="800"
            letterSpacing="4"
            className="stp-logo-wordmark"
          >
            STP
          </text>
          <text
            x="157"
            y="108"
            fontFamily="Arial, Helvetica, sans-serif"
            fontSize="17"
            fontWeight="700"
            letterSpacing="2.2"
            className="stp-logo-tagline"
          >
            SHARE TRAINING POINTS
          </text>
        </svg>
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

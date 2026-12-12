"use client";

import { BadgeCheck } from "lucide-react";

export function PremiumTick({
  isEn = false,
  size = 16,
  className = "",
}: {
  isEn?: boolean;
  size?: number;
  className?: string;
}) {
  const label = isEn ? "Premium account" : "Tài khoản Premium";
  return (
    <span
      className={`premium-tick${className ? ` ${className}` : ""}`}
      title={label}
      aria-label={label}
    >
      <BadgeCheck size={size} aria-hidden="true" />
    </span>
  );
}

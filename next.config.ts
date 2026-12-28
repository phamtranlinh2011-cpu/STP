import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const isStrictSelfFraming = process.env.VERCEL === "1" || process.env.STP_STRICT_CSP === "true";

// Static baseline CSP; per-request script nonces are set dynamically in src/proxy.ts for HTML pages.
const frameAncestors = isStrictSelfFraming
  ? "frame-ancestors 'self'"
  : "frame-ancestors 'self' https://aistudio.google.com";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self'${isDev ? " 'unsafe-inline' 'unsafe-eval'" : ""} https://challenges.cloudflare.com https://apis.google.com https://www.gstatic.com https://va.vercel-scripts.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://storage.googleapis.com https://challenges.cloudflare.com https://vitals.vercel-insights.com https://va.vercel-scripts.com wss://*.firebaseio.com${isDev ? " ws://localhost:* ws://127.0.0.1:*" : ""}`,
  "frame-src 'self' https://challenges.cloudflare.com https://*.firebaseapp.com https://accounts.google.com",
  frameAncestors,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  ...(isDev ? { allowedDevOrigins: ["**.run.app", "127.0.0.1"] } : {}),
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      { protocol: "https", hostname: "tdtu.edu.vn" },
      { protocol: "https", hostname: "firebasestorage.googleapis.com" },
      { protocol: "https", hostname: "storage.googleapis.com" },
    ],
  },
  experimental: { optimizePackageImports: ["lucide-react"] },
  async headers() {
    const securityHeaders = [
      { key: "Content-Security-Policy", value: contentSecurityPolicy },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "X-DNS-Prefetch-Control", value: "off" },
      ...(!isDev
        ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
        : []),
    ];
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;


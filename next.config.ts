import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: { remotePatterns: [{ protocol: "https", hostname: "tdtu.edu.vn" }] },
  experimental: { optimizePackageImports: ["lucide-react"] }
};

export default nextConfig;

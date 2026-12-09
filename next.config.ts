import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  images: { remotePatterns: [{ protocol: "https", hostname: "tdtu.edu.vn" }] },
  experimental: { optimizePackageImports: ["lucide-react"] }
};

export default nextConfig;

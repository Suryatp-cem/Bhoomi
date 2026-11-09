import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  allowedDevOrigins: ["192.0.0.2", "localhost"],
  experimental: {
    turbopackLocalPostcssConfig: true,
  },
};

export default nextConfig;

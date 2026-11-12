import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  allowedDevOrigins: ["192.0.0.2", "localhost", "192.168.18.64"],
  experimental: {
    turbopackLocalPostcssConfig: true,
  },
};

export default nextConfig;

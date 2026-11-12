import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg"],
  allowedDevOrigins: ["192.0.0.2", "localhost", "192.168.18.64", "10.129.103.162"],
  experimental: {
    turbopackLocalPostcssConfig: true,
  },
};

export default nextConfig;

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingExcludes: {
    "/*": [
      "./ml-service/**/*",
      "./ml-model/**/*",
      "./mlruns/**/*",
      "./ml-experiments/**/*",
      "./.venv/**/*",
    ],
  },
  serverExternalPackages: ["pg", "web-push", "twilio", "@sendgrid/mail", "nodemailer"],
  allowedDevOrigins: ["192.0.0.2", "localhost", "192.168.18.64", "10.129.103.162"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
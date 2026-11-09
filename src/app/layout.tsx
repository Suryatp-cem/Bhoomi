import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/Providers";

export const metadata: Metadata = {
  title: "BHOOMI – Smart Irrigation & Crop Support",
  description:
    "BHOOMI helps farmers register farms and sensors and view farm information in Malayalam, English, and Hindi. Frontend demo for Infosys internship.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ml">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

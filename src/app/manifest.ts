import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BHOOMI — Smart Irrigation & Crop Support",
    short_name: "BHOOMI",
    description: "Mobile-first AI smart irrigation assistant, schedule, and sensor alerts for farmers in English, Hindi, and Kannada.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#f8faf7",
    theme_color: "#1b5e20",
    categories: ["agriculture", "productivity", "utilities"],
    icons: [
      {
        src: "/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

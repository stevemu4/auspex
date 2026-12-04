import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["postgres"],
  devIndicators: false,
  // Preserve both supported Linux native targets when the build host is macOS.
  outputFileTracingIncludes: {
    "/api/merch/photo/*": ["./merch-assets/full/*.webp", "./merch-assets/thumb/*.jpg"],
    "/api/merch/workbook": ["./merch-assets/catalog.xlsx"],
    "/*": [
      "./node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/@img/sharp-libvips-linux-x64/**/*",
      "./node_modules/@img/sharp-linux-arm64/**/*",
      "./node_modules/@img/sharp-libvips-linux-arm64/**/*",
    ],
  },
  distDir:
    process.env.NODE_ENV === "development" && process.env.AUSPEX_LOCAL_PREVIEW === "1"
      ? ".next-preview"
      : ".next",
};
export default nextConfig;

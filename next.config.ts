import type { NextConfig } from "next";
// One opaque identifier shared by the compiled ping route and Next's BUILD_ID.
const release = process.env.AUSPEX_BUILD_REVISION;
if (release && !/^[a-f0-9]{12}-[a-f0-9]{12}$/.test(release)) throw Error("INVALID_BUILD_REVISION");
const nextConfig: NextConfig = {
  ...(release ? { generateBuildId: async () => release } : {}),
  env: { AUSPEX_COMPILED_REVISION: release || "unversioned" },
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

import type { Metadata } from "next";
import "./base.css";
export const metadata: Metadata = {
  title: "AUSPEX · 营销案例库",
  description: "所见有出处，所推有分寸，所验有回音。",
  icons: { icon: "/brand/auspex-mark.svg" },
  openGraph: {
    title: "AUSPEX · 营销案例库",
    description: "所见有出处，所推有分寸，所验有回音。",
  },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

import { AuthScreen } from "../../auth-screen";
import { ReverseBriefApp } from "../../reverse-brief-app";
import { archiveContext } from "../../../lib/archive/access";
import { previewEnabled } from "../../../lib/archive/store";
export const dynamic = "force-dynamic";
export const metadata = { title: "AUSPEX · 方案历史" };
export default async function Plans() {
  const ctx = await archiveContext().catch((e) => {
    if (e.message === "UNAUTHORIZED") return null;
    throw e;
  });
  if (!ctx) return <AuthScreen />;
  return (
    <ReverseBriefApp
      key="plan-history"
      viewer={{ ...ctx.user, isAdmin: ctx.admin, canEditArchive: ctx.canEdit }}
      preview={previewEnabled()}
      initialHistoryOpen
    />
  );
}

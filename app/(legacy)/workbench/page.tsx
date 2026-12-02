import { AuthScreen } from "../../auth-screen";
import { ReverseBriefApp, type HistoryEntry } from "../../reverse-brief-app";
import { archiveContext } from "../../../lib/archive/access";
import { previewEnabled } from "../../../lib/archive/store";
import { getWorkbenchHistory } from "../../../lib/archive/plan-history";
import { notFound, redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export const metadata = { title: "AUSPEX · 分析方案" };
export default async function Workbench({
  searchParams,
}: {
  searchParams: Promise<{ entry?: string; history?: string }>;
}) {
  const ctx = await archiveContext().catch((e) => {
    if (e.message === "UNAUTHORIZED") return null;
    throw e;
  });
  if (!ctx) return <AuthScreen />;
  const q = await searchParams;
  if (q.history === "1") redirect("/plans");
  const entry = q.entry
    ? (await getWorkbenchHistory(ctx.user.id)).find((e) => e.id === q.entry)
    : undefined;
  if (q.entry && !entry) notFound();
  return (
    <ReverseBriefApp
      key={q.entry || "standalone"}
      viewer={{ ...ctx.user, isAdmin: ctx.admin, canEditArchive: ctx.canEdit }}
      preview={previewEnabled()}
      initialEntry={entry as HistoryEntry | undefined}
      initialHistoryOpen={q.history === "1"}
    />
  );
}

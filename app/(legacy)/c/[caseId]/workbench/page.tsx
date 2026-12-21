import { referenceContext } from "../../../../../lib/archive/workbench";
import { AuthScreen } from "../../../../auth-screen";
import { ReverseBriefApp, type HistoryEntry } from "../../../../reverse-brief-app";
import { archiveContext } from "../../../../../lib/archive/access";
import { previewEnabled } from "../../../../../lib/archive/store";
import { readCasePlan } from "../../../../../lib/archive/briefs";
import { caseToBriefForm, caseEvidenceFingerprint } from "../../../../../lib/archive/workbench";
import { digest } from "../../../../../lib/archive/repository";
import { notFound } from "next/navigation";
export const dynamic = "force-dynamic";
export const metadata = { title: "AUSPEX · 案卷分析" };
export default async function CaseWorkbench({
  params,
  searchParams,
}: {
  params: Promise<{ caseId: string }>;
  searchParams: Promise<{ brief?: string; refresh?: string }>;
}) {
  const ctx = await archiveContext().catch((e) => {
    if (e.message === "UNAUTHORIZED") return null;
    throw e;
  });
  if (!ctx) return <AuthScreen />;
  const { caseId } = await params;
  const q = await searchParams;
  const c = await ctx.repo.readableCase(caseId);
  if (!c) notFound();
  let entry;
  if (q.brief) {
    try {
      entry = await readCasePlan(ctx.repo, caseId, q.brief, ctx.user.id);
    } catch (e) {
      if (e instanceof Error && e.message === "NOT_FOUND") notFound();
      throw e;
    }
  }
  const fingerprint = digest(caseEvidenceFingerprint(c));
  const ref = c.briefs?.find((p) => p.id === q.brief);
  return (
    <ReverseBriefApp
      key={q.brief || q.refresh || caseId}
      viewer={{ ...ctx.user, isAdmin: ctx.admin, canEditArchive: ctx.canEdit }}
      preview={previewEnabled()}
      initialEntry={entry as HistoryEntry | undefined}
      caseContext={{
        id: c.id,
        title: c.title,
        brand: c.brandName,
        version: c.version,
        form: caseToBriefForm(c),
        fingerprint,
        references: referenceContext(c),
        confirmedCount: c.facts.filter((f) => f.confirmedBy).length,
        refresh: !!q.refresh,
        savedPlan: !!entry,
        savedFingerprint: ref?.evidenceFingerprint,
        sourceChanged: !!ref?.evidenceFingerprint && ref.evidenceFingerprint !== fingerprint,
      }}
    />
  );
}

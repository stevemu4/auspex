import { requireArchiveEditor } from "../../../../lib/archive/sharing";
import { archiveContext, failure, json, sameOrigin } from "../../../../lib/archive/access";
import { getWorkbenchHistory } from "../../../../lib/archive/plan-history";
import { linkPlan, type PlanSnapshot } from "../../../../lib/archive/briefs";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const ctx = await archiveContext();
    requireArchiveEditor(ctx);
    const { repo, user, ownerId } = ctx;
    const text = await request.text();
    if (text.length > 100000) return json({ error: "请求过大" }, 413);
    const body = JSON.parse(text);
    const entry = (await getWorkbenchHistory(user.id)).find((e) => e.id === body.historyId);
    if (!entry) throw new Error("NOT_FOUND");
    // Read the authenticated owner's history, never an arbitrary browser result.
    const record = await linkPlan(repo, ownerId, entry as PlanSnapshot, {
      planOwnerId: user.id,
      caseId: body.caseId,
      newCase: body.newCase,
      evidenceFingerprint:
        typeof body.evidenceFingerprint === "string" &&
        /^[a-f0-9]{64}$/.test(body.evidenceFingerprint)
          ? body.evidenceFingerprint
          : undefined,
    });
    return json({ caseId: record.id, title: record.title });
  } catch (e) {
    return failure(e);
  }
}

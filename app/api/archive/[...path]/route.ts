import { dayKey } from "../../../../lib/collection/config";
import { weekView } from "../../../../lib/archive/week";
import { correctCase, reconcile } from "../../../../lib/archive/corrections";
import { planModel } from "../../../../shared/plan-config.ts";
import { traced, storeTelemetrySnapshot } from "../../../../lib/archive/telemetry";
import { archiveCacheStats } from "../../../../lib/archive/repository";
import { recoverableReverse } from "../../../../lib/archive/reverse-attempt";
import { archiveIndex } from "../../../../lib/archive/index-data";
import { requireArchiveEditor, visiblePlanLinks } from "../../../../lib/archive/sharing";
import { previewEnabled } from "../../../../lib/archive/store";
import { archiveContext, failure, json, sameOrigin } from "../../../../lib/archive/access";
import { suggestions } from "../../../../lib/archive/candidates";
import { digest, safeId } from "../../../../lib/archive/repository";
import { evidenceResponse } from "../../../../lib/archive/evidence-response";
import { reverseCase } from "../../../../lib/archive/model";
import { consumeDailyQuota, refundDailyQuota } from "../../model-service";
import { checkQuotes } from "../../../../lib/archive/domain";
export const runtime = "nodejs";
async function archiveGet(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const ctx = await archiveContext();
    const { repo, user } = ctx;
    const p = (await params).path;
    if (p[0] === "note-link" && p[1]) {
      if (!ctx.admin) throw Error("FORBIDDEN");
      requireArchiveEditor(ctx);
      const job = await repo.job(safeId("xhs-" + safeId(p[1])));
      if (job?.caseId) {
        const record = await repo.readableCase(job.caseId);
        return json(record ? { caseId: record.id } : { unavailable: true });
      }
      return json(job?.status === "ready" ? { jobId: job.id } : {});
    }
    if (p[0] === "week") return json(weekView(await repo.list(), dayKey()));
    if (p[0] === "correction-brands") {
      requireArchiveEditor(ctx);
      return json(await repo.brands());
    }
    if (p[0] === "pending") {
      requireArchiveEditor(ctx);
      return json({ drafts: await repo.pendingJobs(), withdrawn: await repo.withdrawn() });
    }
    if (p.length === 1 && p[0] === "diagnostics") {
      if (!ctx.admin) throw Error("FORBIDDEN");
      return json({ cache: archiveCacheStats(), store: storeTelemetrySnapshot() });
    }
    if (p.length === 2 && p[0] === "brand-cases") return json(await repo.brandCases(p[1]));
    if (p[0] === "index") {
      return json(await archiveIndex(ctx));
    }
    if (p[0] === "cases" && p[1]) {
      if (p[2] === "evidence" && p[3]) return await evidenceResponse(_request, repo, p[1], p[3]);
      const c = await repo.readableCase(p[1]);
      if (!c) throw new Error("NOT_FOUND");
      return json(visiblePlanLinks(c, user.id));
    }
    throw new Error("NOT_FOUND");
  } catch (e) {
    return failure(e);
  }
}
async function archivePost(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    sameOrigin(request);
    const ctx = await archiveContext();
    const { repo, user } = ctx;
    const p = (await params).path;
    if (p[0] !== "preferences") requireArchiveEditor(ctx);
    const body = await request.json();
    if (p[0] === "preferences") {
      if (!Array.isArray(body.compare)) throw new Error("INVALID_FIELDS");
      const selected = await repo.saveComparison(body.compare);
      return json(body.includeSelected === true ? { ok: true, selected } : { ok: true });
    }
    if (p[0] !== "cases" || !p[1]) throw new Error("NOT_FOUND");
    const c = await repo.get(p[1]);
    if (!c) throw new Error("NOT_FOUND");
    const requestId = safeId(body.requestId);
    c.signal ??= { reportPublished: false };
    if (p[2] === "restore" || p[2] === "withdraw" || p[2] === "correct") {
      if (p[2] === "restore") delete c.withdrawnAt;
      else if (c.withdrawnAt) throw Error("NOT_FOUND");
      else if (p[2] === "withdraw") c.withdrawnAt = new Date().toISOString();
      else correctCase(c, body, await repo.brands());
      return json(visiblePlanLinks(await repo.save(c, Number(body.version), requestId), user.id));
    }
    if (c.withdrawnAt) throw Error("NOT_FOUND");
    if (p[2] === "facts") {
      if (body.action === "suggest") {
        const candidates = suggestions(c)
          .map((f) => ({
            ...f,
            id:
              "candidate-" +
              digest(JSON.stringify([c.id, f.key, f.value, f.evidenceIds])).slice(0, 24),
          }))
          .filter((f) => !c.facts.some((x) => x.id === f.id));
        if (!candidates.length) return json(visiblePlanLinks(c, user.id));
        c.facts.push(...candidates);
        return json(visiblePlanLinks(await repo.save(c, Number(body.version), requestId), user.id));
      }
      const f = c.facts.find((f) => f.id === body.factId);
      if (!f) throw new Error("NOT_FOUND");
      const prior = c.facts.filter((x) => x.confirmedBy);
      if (body.action === "delete") {
        reconcile(c, f, false);
        c.facts = c.facts.filter((x) => x.id !== f.id);
      } else if (body.action === "confirm") {
        reconcile(c, f, true);
        f.confirmedBy = user.id;
      } else if (
        body.action === "edit" &&
        typeof body.value === "string" &&
        body.value.trim() &&
        body.value.length <= 2000
      ) {
        reconcile(c, f, false);
        f.value = body.value.trim();
        f.confirmedBy = undefined;
      } else throw new Error("INVALID_FIELDS");
      c.runs = c.runs.map((r) => ({
        ...r,
        inferences: [
          ...new Set([f.id, ...prior.filter((x) => !x.confirmedBy).map((x) => x.id)]),
        ].reduce((rows, id) => checkQuotes(rows, c.facts, c.evidence, id), r.inferences),
      }));
      if (c.runs.at(-1)?.inferences.some((i) => i.needsReview)) delete c.signal.reviewedAt;
      return json(visiblePlanLinks(await repo.save(c, Number(body.version), requestId), user.id));
    }
    if (p[2] === "verdict") {
      if (!["证实", "证伪", "无从得知"].includes(body.verdict)) throw new Error("INVALID_FIELDS");
      const row = c.runs.flatMap((r) => r.inferences).find((i) => i.id === body.inferenceId);
      if (!row) throw new Error("NOT_FOUND");
      delete row.needsReview;
      row.verdict = body.verdict;
      row.verdictAt = new Date().toISOString();
      row.verdictNote = String(body.note || "").slice(0, 2000);
      if (c.runs.at(-1)?.inferences.every((i) => i.verdict && !i.needsReview))
        c.signal.reviewedAt = new Date().toISOString();
      return json(visiblePlanLinks(await repo.save(c, Number(body.version), requestId), user.id));
    }
    if (p[2] === "reverse") {
      if (previewEnabled() || !process.env.RBB_KEY) throw new Error("MODEL_NOT_CONFIGURED");
      const result = await recoverableReverse(repo, c, requestId, Number(body.version), {
        model: planModel(process.env),
        generate: (record) => reverseCase(record, requestId, user.id),
        charge: () => consumeDailyQuota(user.id),
        refund: (quota) => refundDailyQuota(user.id, quota),
      });
      return json(visiblePlanLinks(result, user.id));
    }
    throw new Error("NOT_FOUND");
  } catch (e) {
    return failure(e);
  }
}

type Params = { params: Promise<{ path: string[] }> };
export async function GET(request: Request, params: Params) {
  const [name] = (await params.params).path;
  const route =
    name === "brand-cases"
      ? new URL(request.url).searchParams.get("prefetch") === "1"
        ? "brand-prefetch"
        : "brand-cases"
      : name === "diagnostics"
        ? "diagnostics"
        : "archive-read";
  return traced(route, () => archiveGet(request, params));
}
export function POST(request: Request, params: Params) {
  return traced("archive-write", () => archivePost(request, params));
}

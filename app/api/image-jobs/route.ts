import { resolve } from "node:path";
import { readdir } from "node:fs/promises";
import { archiveContext, json, failure, sameOrigin } from "../../../lib/archive/access";
import { previewEnabled } from "../../../lib/archive/store";
import { root, read, jobs, enqueue, atomic, saveJob } from "../../../lib/image-pipeline/state";
import { candidate, candidateAsset, reviewCandidate } from "../../../lib/image-pipeline/review";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function context(request: Request) {
  if (
    !previewEnabled() ||
    !["127.0.0.1:3294", "localhost:3294"].includes(request.headers.get("host") || "")
  )
    throw Error("NOT_FOUND");
  sameOrigin(request);
  const c = await archiveContext();
  if (!c.canEdit) throw Error("ARCHIVE_READ_ONLY");
  return c;
}
export async function GET(request: Request) {
  try {
    const c = await context(request);
    const asset = new URL(request.url).searchParams.get("asset");
    if (asset) {
      const { bytes, meta } = await candidateAsset(await candidate(asset));
      return new Response(Uint8Array.from(bytes), {
        headers: {
          "Content-Type": meta.contentType,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const list = await jobs(),
      heartbeat = await read<{ at: string; stopped?: boolean; runtime?: string; model?: string }>(
        resolve(root(), "heartbeat.json"),
      );
    const online =
      !!heartbeat && !heartbeat.stopped && Date.now() - Date.parse(heartbeat.at) < 20000;
    const names = await readdir(resolve(root(), "findings")).catch(() => []);
    const findings = await Promise.all(
      names
        .filter((n) => n.endsWith(".json"))
        .map(async (n): Promise<Record<string, unknown> | null> => {
          const f = await read<Record<string, unknown>>(resolve(root(), "findings", n));
          return f ? { ...f, id: n.slice(0, -5) } : null;
        }),
    );
    const rows = await c.repo.list();
    const coverage = await Promise.all(
      rows.map(async (row) => {
        const record = await c.repo.readableCase(row.id);
        return {
          id: row.id,
          title: row.title,
          month: row.start?.slice(0, 7) || "",
          count: record?.evidence.filter((e) => e.kind === "image").length || 0,
        };
      }),
    );
    const usageFiles = await readdir(resolve(root(), "usage")).catch(() => []);
    const usage = await Promise.all(
      usageFiles
        .filter((n) => n.endsWith(".json"))
        .map((n) =>
          read<{ endpoint: string; usage?: { total_tokens?: number } }>(
            resolve(root(), "usage", n),
          ),
        ),
    );
    return json({
      jobs: list.slice(0, 10),
      worker: { online, model: heartbeat?.model || "deepseek-flash", runtime: "独立 Node 后台" },
      coverage,
      review: findings.filter((f) => f?.status === "review"),
      usage: {
        requests: usage.length,
        tokens: usage.reduce((s, u) => s + (u?.usage?.total_tokens || 0), 0),
      },
    });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    const c = await context(request);
    if (Number(request.headers.get("content-length") || 0) > 4096) throw Error("INVALID_FIELDS");
    const body = await request.json();
    if (["approve", "reject"].includes(body.action)) {
      return json(
        await reviewCandidate(body.id, body.action, c.repo, c.store, {
          caption: body.caption,
          group: body.group,
          rationale: body.rationale,
        }),
      );
    }
    if (body.action === "cancel") {
      const job = (await jobs()).find((j) => j.id === body.id);
      if (!job) throw Error("NOT_FOUND");
      await atomic(resolve(root(), `control-${job.id}.json`), { action: "cancel" });
      if (["queued", "paused"].includes(job.status)) {
        job.status = "cancelled";
        await saveJob(job);
      }
      return json({ ok: true });
    }
    if (body.action === "resume") {
      const job = (await jobs()).find((j) => j.id === body.id && j.status === "paused");
      if (!job) throw Error("NOT_FOUND");
      for (const item of job.items) if (item.status === "error") item.status = "queued";
      job.status = "queued";
      await saveJob(job);
      return json({ ok: true });
    }
    if (body.action !== "start") throw Error("INVALID_FIELDS");
    const rows = await c.repo.list();
    const ids = body.caseIds ?? (body.caseId ? [body.caseId] : null);
    if (
      ids &&
      (!Array.isArray(ids) ||
        !ids.length ||
        ids.length > 100 ||
        ids.some((id) => typeof id !== "string"))
    )
      throw Error("INVALID_FIELDS");
    const selected = ids ? rows.filter((r) => ids.includes(r.id)) : rows;
    if (ids && selected.length !== new Set(ids).size) throw Error("INVALID_FIELDS");
    if (!selected.length) throw Error("INVALID_FIELDS");
    return json(await enqueue(selected.map((r) => ({ caseId: r.id, title: r.title }))));
  } catch (e) {
    return failure(e);
  }
}

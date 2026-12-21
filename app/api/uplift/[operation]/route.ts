import { gunzipSync } from "node:zlib";
import { archiveContext, failure, json, sameOrigin } from "../../../../lib/archive/access";
import { requirePrivateRoomOwner } from "../../../../lib/archive/private-rooms";
import {
  head,
  readScores,
  stageMonth,
  previewReplacement,
  commitImport,
} from "../../../../lib/uplift/sales-store";
import { freeze, saveNote } from "../../../../lib/uplift/operations";
import { registry, projectStats } from "../../../../lib/uplift/campaign-model";
import { salesIndex } from "../../../../lib/uplift/yoy";
import { benchmarkSchema, parseTargets } from "../../../../lib/uplift/benchmarks-schema";
import { saveEntry } from "../../../../lib/opportunities/entries";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
type Params = { params: Promise<{ operation: string }> };
async function owner() {
  const ctx = await archiveContext();
  requirePrivateRoomOwner(ctx.user);
  return ctx;
}
function reply(e: unknown) {
  const msg = e instanceof Error ? e.message : "";
  return /^[\u4e00-\u9fff]/u.test(msg) ? json({ error: msg }, 400) : failure(e);
}
export async function GET(_req: Request, { params }: Params) {
  try {
    const ctx = await owner(),
      { operation } = await params;
    if (operation === "status") {
      const r = await head(ctx.store, ctx.user.id);
      return json({ version: r?.version ?? 0, at: r?.at ?? null });
    }
    if (operation !== "benchmarks") throw Error("NOT_FOUND");
    const r = await head(ctx.store, ctx.user.id),
      idx = salesIndex(await readScores(ctx.store, ctx.user.id, r)),
      region = r?.summary.region || "";
    const projects = (await registry(ctx, "campaigns")).map((c) => projectStats(c, idx, region));
    return new Response(
      JSON.stringify(
        {
          schema: benchmarkSchema,
          currency: "CNY",
          moneyUnit: "fen",
          region,
          salesVersion: r?.salesHash ?? null,
          projects,
        },
        null,
        2,
      ),
      {
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": 'attachment; filename="auspex-benchmarks.json"',
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (e) {
    return reply(e);
  }
}
export async function POST(request: Request, { params }: Params) {
  try {
    sameOrigin(request);
    const ctx = await owner(),
      { operation } = await params;
    const gz = operation === "import" && request.headers.get("content-type") === "application/gzip";
    if (
      (!gz && !request.headers.get("content-type")?.startsWith("application/json")) ||
      Number(request.headers.get("content-length") || 0) > 8e6
    )
      throw Error("INVALID_FIELDS:请求格式不支持或单月数据超过 8 MB 上限");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let body: any;
    try {
      body = gz
        ? JSON.parse(
            gunzipSync(Buffer.from(await request.arrayBuffer()), {
              maxOutputLength: 8e6,
            }).toString(),
          )
        : await request.json();
    } catch {
      throw Error("INVALID_FIELDS:上传数据解析失败，或单月解压后超过 8 MB 上限");
    }
    if (!body || typeof body !== "object") throw Error("INVALID_FIELDS:请求内容为空或格式无效");
    switch (operation) {
      case "import":
        if (body.action === "stage")
          return json({ part: await stageMonth(ctx.store, ctx.user.id, body.id, body.month) });
        if (body.action === "previewReplacement")
          return json({
            removed: await previewReplacement(
              ctx.store,
              ctx.user.id,
              body.id,
              body.version,
              body.summary,
            ),
          });
        if (body.action === "commit") {
          const r = await commitImport(
            ctx.store,
            ctx.user.id,
            body.id,
            body.version,
            body.summary,
            body.mode,
            body.confirmed,
          );
          return json({ version: r.version, summary: r.summary });
        }
        throw Error("INVALID_FIELDS");
      case "freeze":
        return json({ snapshot: await freeze(ctx, body.id, body.salesHash, body.preview) });
      case "labels":
      case "reviews":
      case "stock":
        return json({ saved: await saveNote(ctx, operation, body.id, body.version, body.fields) });
      case "targets": {
        const t = parseTargets(body.file),
          c = (await registry(ctx, "campaigns")).find((r) => r.id === t.campaignId);
        if (!c || c.fields.scope !== t.scope) throw Error("项目编号或目标统计范围不匹配。");
        return json({
          entry: await saveEntry(
            ctx.store,
            ctx,
            "campaigns",
            c.id,
            { ...c.fields, targetBasis: t.basis, targets: JSON.stringify(t.targets) },
            body.version,
          ),
        });
      }
      default:
        throw Error("NOT_FOUND");
    }
  } catch (e) {
    return reply(e);
  }
}

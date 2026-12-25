import { provenance } from "../../../lib/intelligence/query";
import { archiveContext, failure, json } from "../../../lib/archive/access";
import { assertSameOrigin } from "../../../lib/archive/origin";
import { ownsPrivateRooms } from "../../../lib/archive/private-rooms";
import { merchFor } from "../../../lib/merch/catalog";
import { boundedBody } from "../../../lib/archive/limited-body";
import { mergeRows } from "../../../lib/packaging/library";
import { archiveEntries, catalogEntries } from "../../../lib/packaging/records";
import { visualIndex } from "../../../lib/packaging/inference";
import { readBrandBoard, type Board } from "../../../lib/archive/xhs-board";
import { dayKey } from "../../../lib/collection/config";
import {
  buildCompetitorMatrix,
  buildExecutiveRadar,
  generateForwardBrief,
  runCrossModuleResearch,
  type ForwardBriefParams,
} from "../../../lib/intelligence/engine";
import type { Entry as PackagingEntry } from "../../../lib/packaging/library";

export const dynamic = "force-dynamic";

async function loadAuthorizedContext() {
  const ctx = await archiveContext();
  const cases = await ctx.repo.list();

  let packaging: PackagingEntry[] = [];
  if (ownsPrivateRooms(ctx.user)) {
    const { catalog, photos } = merchFor(ctx);
    const index = await visualIndex();
    packaging = catalogEntries(catalog.rows, photos, (id) => {
      const item = index?.get(id);
      return item
        ? {
            visual: item.visual,
            style: item.style,
            secondaryStyle: item.secondaryStyle,
            palette: item.palette,
          }
        : undefined;
    });
    const live = await archiveEntries(ctx.repo, cases);
    if (live.missing) throw Error("INCOMPLETE_ARCHIVE");
    packaging = mergeRows(packaging, live.rows, new Set(live.ids));
  }

  let xhsBoard: Board | null = null;
  if (ctx.admin) {
    try {
      xhsBoard = readBrandBoard(dayKey());
    } catch {
      xhsBoard = null;
    }
  }

  return { ctx, cases, packaging, xhsBoard };
}

export async function GET() {
  try {
    const { cases, packaging, xhsBoard } = await loadAuthorizedContext();
    return json(buildExecutiveRadar({ cases, packaging, xhsBoard, today: dayKey() }));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const { ctx, cases, packaging, xhsBoard } = await loadAuthorizedContext();
    const body = (await boundedBody(request, 16384).then((raw) => {
      try {
        return JSON.parse(raw.toString());
      } catch {
        return null;
      }
    })) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action : "";

    if (action === "research") {
      const question = typeof body?.question === "string" ? body.question.trim() : "";
      if (!question || question.length > 400) throw Error("INVALID_FIELDS");
      const narrowed = body?.type && body.type !== "全部";
      const rows = narrowed ? cases.filter((c) => c.type === body?.type) : cases;
      const ids = new Set(rows.map((c) => c.id));
      const input = {
        question,
        cases: rows,
        packaging: narrowed ? packaging.filter((p) => ids.has(p.project)) : packaging,
        xhsBoard: narrowed ? null : xhsBoard,
      };
      const refs = runCrossModuleResearch(input).citations.filter((c) => c.kind === "case");
      const verified = provenance(await Promise.all(refs.map((c) => ctx.repo.readableCase(c.id))));
      return json(runCrossModuleResearch({ ...input, verified }));
    }

    if (action === "compare") {
      if (
        !Array.isArray(body?.caseIds) ||
        body.caseIds.length > 6 ||
        body.caseIds.some((v) => typeof v !== "string")
      )
        throw Error("INVALID_FIELDS");
      const ids = body.caseIds as string[];
      const selected = ids
        .map((id) => cases.find((c) => c.id === id))
        .filter((c): c is (typeof cases)[number] => Boolean(c));
      if (selected.length < 2 || selected.length !== ids.length || new Set(ids).size !== ids.length)
        throw Error("INVALID_FIELDS");
      return json(buildCompetitorMatrix({ cases: selected, packaging }));
    }

    if (action === "concept") {
      const params: ForwardBriefParams = {
        goal:
          typeof body?.goal === "string" && body.goal.trim()
            ? body.goal.trim().slice(0, 200)
            : "提升双杯客单与社媒自然晒单率",
        category:
          typeof body?.category === "string" && body.category.trim()
            ? body.category.trim().slice(0, 40)
            : "柠檬茶 / 鲜果茶",
        season:
          typeof body?.season === "string" && body.season.trim()
            ? body.season.trim().slice(0, 40)
            : "春季上新档",
        targetThreshold:
          typeof body?.targetThreshold === "string" && body.targetThreshold.trim()
            ? body.targetThreshold.trim().slice(0, 40)
            : "¥39 双杯套餐",
        focusIp: typeof body?.focusIp === "string" ? body.focusIp.trim().slice(0, 60) : undefined,
        referenceCaseIds: Array.isArray(body?.referenceCaseIds)
          ? body.referenceCaseIds.filter((x): x is string => typeof x === "string").slice(0, 6)
          : undefined,
      };
      if (params.referenceCaseIds?.some((id) => !cases.some((c) => c.id === id)))
        throw Error("INVALID_FIELDS");
      return json(generateForwardBrief({ params, cases, packaging, xhsBoard }));
    }

    throw Error("INVALID_FIELDS");
  } catch (error) {
    return failure(error);
  }
}

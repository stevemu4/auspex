import { archiveContext, failure, json } from "../../../lib/archive/access";
import { assertSameOrigin } from "../../../lib/archive/origin";
import { ownsPrivateRooms } from "../../../lib/archive/private-rooms";
import { merchFor } from "../../../lib/merch/catalog";
import { catalogEntries } from "../../../lib/packaging/records";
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
    try {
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
    } catch {
      packaging = [];
    }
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
    const { cases, packaging, xhsBoard } = await loadAuthorizedContext();
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action : "";

    if (action === "research") {
      const question = typeof body?.question === "string" ? body.question.trim() : "";
      if (!question || question.length > 400) throw Error("INVALID_FIELDS");
      return json(runCrossModuleResearch({ question, cases, packaging, xhsBoard }));
    }

    if (action === "compare") {
      const ids = Array.isArray(body?.caseIds)
        ? body.caseIds.filter((x): x is string => typeof x === "string").slice(0, 6)
        : [];
      const selected = ids
        .map((id) => cases.find((c) => c.id === id))
        .filter((c): c is (typeof cases)[number] => Boolean(c));
      if (selected.length < 2) throw Error("INVALID_FIELDS");
      return json(buildCompetitorMatrix({ cases: selected, packaging }));
    }

    if (action === "concept") {
      const params: ForwardBriefParams = {
        goal: typeof body?.goal === "string" && body.goal.trim() ? body.goal.trim().slice(0, 200) : "提升双杯客单与社媒自然晒单率",
        category: typeof body?.category === "string" && body.category.trim() ? body.category.trim().slice(0, 40) : "柠檬茶 / 鲜果茶",
        season: typeof body?.season === "string" && body.season.trim() ? body.season.trim().slice(0, 40) : "春季上新档",
        targetThreshold:
          typeof body?.targetThreshold === "string" && body.targetThreshold.trim()
            ? body.targetThreshold.trim().slice(0, 40)
            : "¥39 双杯套餐",
        focusIp: typeof body?.focusIp === "string" ? body.focusIp.trim().slice(0, 60) : undefined,
        referenceCaseIds: Array.isArray(body?.referenceCaseIds)
          ? body.referenceCaseIds.filter((x): x is string => typeof x === "string").slice(0, 6)
          : undefined,
      };
      return json(generateForwardBrief({ params, cases, packaging, xhsBoard }));
    }

    throw Error("INVALID_FIELDS");
  } catch (error) {
    return failure(error);
  }
}

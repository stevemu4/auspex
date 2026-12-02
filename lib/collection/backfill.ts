import { digest, type BlobCaseRepository } from "../archive/repository.ts";
import type { CaseSummary } from "../archive/domain.ts";
import { brandFor, inactiveBrand } from "./config.ts";
import { openPending } from "./import.ts";
import type { CollectionStore, NewsItem } from "./state.ts";
/** Gaps the collector can try to close for an existing case: a missing activity date, and every open
 * phase-level gap. A case with one proven phase still keeps a task while other phases stay unproven. */
export function caseGaps(c: Pick<CaseSummary, "campaign" | "start">) {
  const ev = c.campaign?.events || [];
  const gaps: string[] = [];
  if (!ev.some((e) => e.kind !== "报道" && e.date))
    gaps.push(
      ev.some((e) => e.kind !== "报道" && e.month)
        ? "仅知月份，缺具体活动日期"
        : "缺少有来源的活动日期（现有日期只是报道或未拆分）",
    );
  for (const g of openPending(c))
    if (g.status === "open")
      gaps.push(
        `待核阶段 · ${g.kind}${g.date ? " " + g.date : g.month ? " " + g.month : ""}「${g.label}」`,
      );
  return gaps;
}
export const backfillId = (caseId: string) => digest("backfill|" + caseId).slice(0, 32);
const same = (a?: string[], b?: string[]) => JSON.stringify(a || []) === JSON.stringify(b || []);
/** Idempotent: one evidence task per case, never a new case. The task closes only when no gap remains and
 * reopens when a gap appears again. Searches reuse the daily repair budget through the supplement step;
 * results inherit targetCaseId and can only append to that case. Writes happen only on a state change. */
export async function syncBackfill(
  state: CollectionStore,
  repo: BlobCaseRepository,
  limit: number,
) {
  let created = 0,
    resolved = 0,
    reopened = 0;
  const now = new Date().toISOString();
  for (const c of (await repo.list()).sort((a, b) => a.id.localeCompare(b.id))) {
    const b = brandFor(c.brandName);
    if (!b || inactiveBrand(c.brandName)) continue;
    const id = backfillId(c.id),
      gaps = caseGaps(c),
      old = await state.read<NewsItem>("items/" + id);
    if (old) {
      if (old.reviewer || old.status === "excluded") continue;
      if (!gaps.length && old.status === "review") {
        await state.save(
          "items/" + id,
          {
            ...old,
            status: "imported",
            caseId: c.id,
            gaps: [],
            reason: "历史案卷的活动日期与待核阶段均已有来源",
            verification: { ...old.verification!, state: "passed" },
          },
          old.version,
        );
        resolved++;
      } else if (gaps.length && old.status === "imported") {
        await state.save(
          "items/" + id,
          {
            ...old,
            status: "review",
            caseId: undefined,
            gaps,
            reason: "历史案卷待补证：" + gaps.join("；"),
            verification: { ...old.verification!, state: "waiting", nextAt: undefined },
          },
          old.version,
        );
        reopened++;
      } else if (gaps.length && !same(gaps, old.gaps))
        await state.save(
          "items/" + id,
          { ...old, gaps, reason: "历史案卷待补证：" + gaps.join("；") },
          old.version,
        );
      continue;
    }
    if (!gaps.length || created >= limit) continue;
    const title = [
      c.title
        .split(/[｜|]/)
        .map((s) => s.trim())
        .filter((s) => s && s !== c.brandName)
        .join(" "),
      c.ip?.name && !c.title.includes(c.ip.name) ? c.ip.name : "",
    ]
      .filter(Boolean)
      .join(" ");
    const task: NewsItem = {
      id,
      version: 0,
      url: "/c/" + encodeURIComponent(c.id),
      title: title.slice(0, 100) || c.title,
      body: "",
      images: [],
      brand: b.id,
      sourceId: "backfill-" + b.id,
      sourceName: "历史案卷补证",
      publishedAt: null,
      capturedAt: now,
      status: "review",
      reason: "历史案卷待补证：" + gaps.join("；"),
      attempts: 0,
      fullText: false,
      targetCaseId: c.id,
      gaps,
      verification: { state: "waiting", attempts: 0 },
    };
    try {
      await state.save("items/" + id, task);
      created++;
    } catch (e) {
      if (!(e instanceof Error) || e.message !== "VERSION_CONFLICT") throw e;
    }
  }
  return { created, resolved, reopened };
}

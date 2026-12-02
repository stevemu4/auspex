import type { NewsItem } from "./state.ts";
/** Two recent slots, then one backlog/recovery slot, independently in extraction and review.
 * Capture order remains the fallback; historical gap tasks never masquerade as fresh news. */
export function prioritizeRecent(
  items: NewsItem[],
  date: string,
  analyses: number,
  lookbackDays: number,
) {
  if (Math.floor(analyses / 2) % 3 === 2) return items;
  const end = Date.parse(date + "T16:00:00Z"),
    start = end - (lookbackDays + 1) * 86400000;
  const recent = (n: NewsItem) => {
    const time = Date.parse(n.sourcePublishedAt || n.publishedAt || n.capturedAt);
    return !n.targetCaseId && time >= start && time < end;
  };
  return [...items].sort(
    (a, b) =>
      Number(recent(b)) - Number(recent(a)) ||
      (recent(a) && recent(b)
        ? (b.sourcePublishedAt || b.publishedAt || b.capturedAt).localeCompare(
            a.sourcePublishedAt || a.publishedAt || a.capturedAt,
          )
        : 0),
  );
}

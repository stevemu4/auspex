import type { CaseSummary } from "./domain.ts";
export function weekView(rows: CaseSummary[], today: string) {
  const start = new Date(Date.parse(today) - ((new Date(today).getUTCDay() + 6) % 7) * 86400000)
    .toISOString()
    .slice(0, 10);
  const created = (r: CaseSummary) =>
    Number.isFinite(Date.parse(r.createdAt))
      ? new Date(Date.parse(r.createdAt) + 28800000).toISOString().slice(0, 10)
      : "";
  const due = (r: CaseSummary) => r.signal?.reviewDueAt || "";
  function section(
    getDate: (c: CaseSummary) => string,
    filter: (r: CaseSummary, d: string) => boolean,
    ascending = false,
  ) {
    const items = rows
      .filter((c) => !c.withdrawnAt && filter(c, getDate(c)))
      .map((c) => ({ id: c.id, title: c.title, brand: c.brandName, date: getDate(c) }))
      .sort(
        (a, b) => (ascending ? 1 : -1) * a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
      );
    return { count: items.length, items };
  }
  const inWeek = (_: CaseSummary, d: string) => d >= start && d <= today;
  return {
    today,
    start,
    added: section(created, inWeek),
    started: section((c) => c.start, inWeek),
    review: section(due, (c, d) => !!d && d <= today && !c.signal?.reviewedAt, true),
    unknown: section(
      (c) => c.start,
      (c) => c.stage === 2 && !due(c) && !c.signal?.reviewedAt,
    ),
  };
}
export type Week = ReturnType<typeof weekView>;

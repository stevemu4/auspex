import type { CaseSummary } from "./domain.ts";
export function calendarMonth(c: CaseSummary): string | null {
  if (exactDate(c.start)) return c.start.slice(0, 7);
  const { year, month } = c.imported ?? {};
  return year && month && month >= 1 && month <= 12
    ? `${year}-${String(month).padStart(2, "0")}`
    : null;
}
export function exactDate(value: string | undefined): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function occursOn(c: CaseSummary, date: string): boolean {
  if (!exactDate(c.start)) return false;
  const end = exactDate(c.end) && c.end >= c.start ? c.end : c.start;
  return c.start <= date && end >= date;
}
export function inCalendarMonth(c: CaseSummary, month: string): boolean {
  if (!exactDate(c.start)) return calendarMonth(c) === month;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);
  const end = exactDate(c.end) && c.end >= c.start ? c.end : c.start;
  return c.start <= last && end >= `${month}-01`;
}
export function monthDays(month: string): string[] {
  const start = new Date(`${month}-01T00:00:00Z`);
  const offset = (start.getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) =>
    new Date(start.getTime() + (i - offset) * 86400000).toISOString().slice(0, 10),
  );
}

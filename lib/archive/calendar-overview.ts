import type { CaseSummary, CampaignEvent } from "./domain.ts";
import { exactDate } from "./calendar-view.ts";
import { campaignEvents } from "./campaign-view.ts";
export interface CalendarSegment {
  item: CaseSummary;
  event: CampaignEvent;
  start: string;
  end: string;
  column: number;
  span: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}
/** Clip only verified date precision, then pack non-overlapping stages into week lanes. */
export function weekSegments(
  cases: CaseSummary[],
  days: string[],
  showReports = false,
): CalendarSegment[] {
  const segments: CalendarSegment[] = [];
  for (const item of cases)
    for (const event of campaignEvents(item)) {
      if (!exactDate(event.date) || (!showReports && event.kind === "报道")) continue;
      const end = exactDate(event.end) && event.end >= event.date ? event.end : event.date;
      if (event.date > days.at(-1)! || end < days[0]) continue;
      const start = event.date < days[0] ? days[0] : event.date,
        stop = end > days.at(-1)! ? days.at(-1)! : end;
      const column = days.indexOf(start),
        span = days.indexOf(stop) - column + 1;
      segments.push({
        item,
        event,
        start,
        end: stop,
        column,
        span,
        lane: 0,
        continuesBefore: event.date < start,
        continuesAfter: end > stop,
      });
    }
  segments.sort(
    (a, b) =>
      a.column - b.column ||
      b.span - a.span ||
      a.item.brandName.localeCompare(b.item.brandName, "zh") ||
      a.event.id.localeCompare(b.event.id),
  );
  const occupied: number[] = [];
  for (const s of segments) {
    let lane = occupied.findIndex((end) => end <= s.column);
    if (lane < 0) lane = occupied.length;
    s.lane = lane;
    occupied[lane] = s.column + s.span;
  }
  return segments;
}

/** One clipped stage inside a campaign bar. `column` is relative to the bar's first column. */
export interface StageSlice {
  event: CampaignEvent;
  column: number;
  span: number;
  sublane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
  outside: boolean;
  /** swimlane only: draw the marker's label on its left (near month end) */ labelLeft?: boolean;
}
/** A whole campaign inside one week: one bar, its stages drawn within. */
export interface CampaignWeekBar {
  item: CaseSummary;
  column: number;
  span: number;
  lane: number;
  stages: StageSlice[];
  sublanes: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
  outside: boolean;
}

/** Pack slices into sub-rows so overlapping stages never share a row. */
function packSublanes(slices: StageSlice[]): number {
  const occupied: number[] = [];
  for (const s of slices) {
    let lane = occupied.findIndex((end) => end <= s.column);
    if (lane < 0) lane = occupied.length;
    s.sublane = lane;
    occupied[lane] = s.column + s.span;
  }
  return Math.max(1, occupied.length);
}

/**
 * Same clipping rules as weekSegments, grouped per campaign: a campaign gets one bar per week
 * spanning its in-week stages, so multi-stage campaigns read as one thing instead of loose cards.
 * `month` (YYYY-MM) marks bars/stages that fall entirely in the neighbouring month.
 */
export function weekCampaigns(
  cases: CaseSummary[],
  days: string[],
  showReports = false,
  month?: string,
): CampaignWeekBar[] {
  const byCase = new Map<string, CalendarSegment[]>();
  for (const seg of weekSegments(cases, days, showReports)) {
    const list = byCase.get(seg.item.id) ?? [];
    list.push(seg);
    byCase.set(seg.item.id, list);
  }
  const inMonth = (start: string, end: string) =>
    !month || (start.slice(0, 7) <= month && end.slice(0, 7) >= month);
  const bars: CampaignWeekBar[] = [];
  for (const segs of byCase.values()) {
    const column = Math.min(...segs.map((s) => s.column));
    const stop = Math.max(...segs.map((s) => s.column + s.span));
    const stages: StageSlice[] = segs
      .map((s) => ({
        event: s.event,
        column: s.column - column,
        span: s.span,
        sublane: 0,
        continuesBefore: s.continuesBefore,
        continuesAfter: s.continuesAfter,
        outside: !inMonth(s.start, s.end),
      }))
      .sort(
        (a, b) => a.column - b.column || b.span - a.span || a.event.id.localeCompare(b.event.id),
      );
    const sublanes = packSublanes(stages);
    bars.push({
      item: segs[0].item,
      column,
      span: stop - column,
      lane: 0,
      stages,
      sublanes,
      continuesBefore: stages.some((s) => s.column === 0 && s.continuesBefore),
      continuesAfter: stages.some((s) => s.column + s.span === stop - column && s.continuesAfter),
      outside: stages.every((s) => s.outside),
    });
  }
  bars.sort(
    (a, b) =>
      a.column - b.column ||
      b.span - a.span ||
      a.item.brandName.localeCompare(b.item.brandName, "zh") ||
      a.item.id.localeCompare(b.item.id),
  );
  const occupied: number[] = [];
  for (const bar of bars) {
    let lane = occupied.findIndex((end) => end <= bar.column);
    if (lane < 0) lane = occupied.length;
    bar.lane = lane;
    occupied[lane] = bar.column + bar.span;
  }
  return bars;
}

/** One row per campaign across a whole month, for the brand-rhythm (swimlane) view. */
export interface CampaignMonthRow {
  item: CaseSummary;
  stages: StageSlice[];
  sublanes: number;
  first: string;
}
export function monthCampaignRows(
  cases: CaseSummary[],
  days: string[],
  showReports = false,
): CampaignMonthRow[] {
  const rows: CampaignMonthRow[] = [];
  for (const item of cases) {
    const segs = weekSegments([item], days, showReports);
    if (!segs.length) continue;
    // A single-day marker (not clipped by the month edge) reserves two extra columns for its label:
    // to the right normally, to the left in the last days of the month so the label is never cut off.
    const stages: StageSlice[] = segs
      .map((s) => {
        const marker = s.span === 1 && !s.continuesBefore && !s.continuesAfter;
        return {
          event: s.event,
          column: s.column,
          span: s.span,
          sublane: 0,
          continuesBefore: s.continuesBefore,
          continuesAfter: s.continuesAfter,
          outside: false,
          labelLeft: marker && s.column >= days.length - 3,
        };
      })
      .sort(
        (a, b) => a.column - b.column || b.span - a.span || a.event.id.localeCompare(b.event.id),
      );
    const padded = stages.map((s) =>
      s.span > 1 || s.continuesBefore || s.continuesAfter
        ? { ...s }
        : { ...s, column: s.labelLeft ? s.column - 2 : s.column, span: 3 },
    );
    const sublanes = packSublanes(padded);
    stages.forEach((s, i) => {
      s.sublane = padded[i].sublane;
    });
    rows.push({ item, stages, sublanes, first: days[stages[0].column] });
  }
  return rows.sort(
    (a, b) =>
      a.item.brandName.localeCompare(b.item.brandName, "zh") ||
      a.first.localeCompare(b.first) ||
      a.item.id.localeCompare(b.item.id),
  );
}

/** Calendar nodes never fill the intervening days of a duration. Unknown dates stay unknown. */
export function campaignMoments(cases: CaseSummary[], showReports = false) {
  return cases
    .flatMap((item) =>
      campaignEvents(item).flatMap((event) => {
        if (!exactDate(event.date) || (!showReports && event.kind === "报道")) return [];
        const start = { case: item, event, date: event.date, kind: event.kind, isEnd: false };
        return exactDate(event.end) && event.end > event.date
          ? [start, { ...start, date: event.end, isEnd: true }]
          : [start];
      }),
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        Number(a.isEnd) - Number(b.isEnd) ||
        a.case.id.localeCompare(b.case.id),
    );
}
/** Only explicit duration segments count as ongoing; gaps between stages do not. */
export function runningCampaigns(cases: CaseSummary[], day: string, showReports = false) {
  return cases.flatMap((item) => {
    const ends = campaignEvents(item)
      .filter(
        (e) =>
          (showReports || e.kind !== "报道") &&
          exactDate(e.date) &&
          exactDate(e.end) &&
          e.end > e.date &&
          e.date <= day &&
          e.end >= day,
      )
      .map((e) => e.end!)
      .sort();
    return ends.length ? [{ item, end: ends.at(-1)! }] : [];
  });
}

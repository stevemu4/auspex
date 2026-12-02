"use client";
import { useEffect, useRef, type CSSProperties } from "react";
import type { CaseSummary } from "../../lib/archive/domain";
import { brandColor } from "../../lib/archive/brand-colors";
import { monthCampaignRows } from "../../lib/archive/calendar-overview";
import {
  brandShort,
  campaignTitleParts,
  eventDate,
  eventStatus,
} from "../../lib/archive/campaign-view";
import s from "./campaign-rhythm.module.css";

const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];
const paint = (name: string) => ({ "--brand-color": brandColor(name) }) as CSSProperties;

/** Brand swimlanes: one row per campaign, stages laid on a shared day axis for the whole month. */
export function CampaignRhythm({
  cases,
  month,
  showReports,
  today,
  day,
  selectedId,
  onPick,
  onDay,
}: {
  cases: CaseSummary[];
  month: string;
  showReports: boolean;
  today: string;
  day: string;
  selectedId?: string;
  onPick: (id: string) => void;
  onDay: (d: string) => void;
}) {
  const total = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
  const days = Array.from(
    { length: total },
    (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`,
  );
  const rows = monthCampaignRows(cases, days, showReports);
  const template = { "--days": total } as CSSProperties;
  const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const scroller = useRef<HTMLDivElement>(null),
    focusDay = day.startsWith(month) ? day : today.startsWith(month) ? today : "";
  // On narrow screens, open with the selected day (or today) in view instead of the 1st.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !focusDay || el.scrollWidth <= el.clientWidth) return;
    const head = el.querySelector<HTMLElement>(`[data-date="${focusDay}"]`),
      label = el.querySelector<HTMLElement>("[data-corner]");
    if (head)
      el.scrollLeft = Math.max(
        0,
        head.offsetLeft - (label?.offsetWidth || 0) - head.offsetWidth * 3,
      );
  }, [focusDay, month]);
  if (!rows.length)
    return (
      <div className={s.empty}>
        本月当前条件下没有可放上时间轴的阶段。仅知月份的活动见下方「日期待核」。
      </div>
    );
  return (
    <div ref={scroller} className={s.scroll} tabIndex={0} aria-label="品牌节奏，窄屏可横向滚动">
      <div className={s.board} style={template}>
        <div className={s.axis}>
          <span className={s.corner} data-corner>
            品牌 / 活动
          </span>
          {days.map((d) => {
            const w = weekday(d);
            return (
              <button
                key={d}
                className={s.dayHead}
                data-weekend={w === 0 || w === 6 || undefined}
                data-today={d === today || undefined}
                aria-pressed={day === d}
                onClick={() => onDay(d)}
                aria-label={d}
                data-date={d}
              >
                <small>{WEEKDAY[w]}</small>
                <time>{Number(d.slice(8))}</time>
              </button>
            );
          })}
        </div>
        <div className={s.body}>
          <div className={s.columns} aria-hidden="true">
            <span />
            {days.map((d) => {
              const w = weekday(d);
              return (
                <span
                  key={d}
                  data-weekend={w === 0 || w === 6 || undefined}
                  data-today={d === today || undefined}
                  data-day={day === d || undefined}
                />
              );
            })}
          </div>
          {rows.map((row, i) => {
            const [main, sub] = campaignTitleParts(row.item),
              brand = brandShort(row.item.brandName),
              newBrand = i === 0 || brandShort(rows[i - 1].item.brandName) !== brand;
            return (
              <div
                key={row.item.id}
                className={s.row}
                data-new-brand={newBrand || undefined}
                data-active={selectedId === row.item.id || undefined}
                style={{
                  ...paint(row.item.brandName),
                  gridTemplateRows: `repeat(${row.sublanes},minmax(24px,auto))`,
                }}
              >
                <button
                  className={s.label}
                  style={{ gridRow: `1 / span ${row.sublanes}` }}
                  onClick={() => onPick(row.item.id)}
                  title={row.item.title}
                >
                  {newBrand ? (
                    <b>
                      <i />
                      {brand}
                    </b>
                  ) : (
                    <b className={s.repeat}>
                      <i />
                    </b>
                  )}
                  <span>{main}</span>
                  {sub && <small>{sub}</small>}
                </button>
                {row.stages.map((st) => {
                  const single = st.span === 1 && !st.continuesBefore && !st.continuesAfter;
                  return (
                    <button
                      key={st.event.id}
                      className={s.stage}
                      data-single={single || undefined}
                      data-label-left={st.labelLeft || undefined}
                      data-narrow={(!single && st.span === 1) || undefined}
                      data-status={st.event.status}
                      data-cut-before={st.continuesBefore || undefined}
                      data-cut-after={st.continuesAfter || undefined}
                      style={{
                        gridColumn: `${st.column + 2} / span ${st.span}`,
                        gridRow: st.sublane + 1,
                      }}
                      onClick={() => onPick(row.item.id)}
                      title={`${row.item.title}\n${st.event.kind} · ${st.event.label}\n${eventDate(st.event)} · ${eventStatus[st.event.status]}`}
                    >
                      <span>
                        <b>{st.event.kind}</b>
                        {!single && <em>{st.event.label}</em>}
                        {st.event.status !== "recorded" && (
                          <small>{st.event.status === "planned" ? "预告" : "待核"}</small>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

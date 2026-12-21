"use client";
import { useMemo, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import type { CaseSummary } from "../../lib/archive/domain";
import {
  campaignEvents,
  campaignInMonth,
  brandShort,
  campaignTitleParts,
  eventStatus,
} from "../../lib/archive/campaign-view";
import {
  campaignMoments,
  runningCampaigns,
  weekSegments,
} from "../../lib/archive/calendar-overview";
import { brandColor } from "../../lib/archive/brand-colors";
import { exactDate } from "../../lib/archive/calendar-view";
import s from "./calendar-nodes.module.css";
const paint = (name: string) => ({ "--brand-color": brandColor(name) }) as CSSProperties;
export function CalendarNodes({
  cases,
  month,
  grid,
  day,
  today,
  showReports,
  onDay,
  onPick,
  keyboard,
  dayRefs,
}: {
  cases: CaseSummary[];
  month: string;
  grid: string[];
  day: string;
  today: string;
  showReports: boolean;
  onDay: (day: string) => void;
  onPick: (id: string) => void;
  keyboard: (e: KeyboardEvent, day: string) => void;
  dayRefs: RefObject<Record<string, HTMLButtonElement | null>>;
}) {
  const [hover, setHover] = useState("");
  const [expanded, setExpanded] = useState(false);
  const {
    days,
    moments,
    segments,
    rows,
    monthly,
    monthNodes,
    counts,
    starts,
    ends,
    running,
    ongoing,
  } = useMemo(() => {
    const days = grid.filter((d) => d.startsWith(month));
    const moments = campaignMoments(cases, showReports);
    const segments = weekSegments(cases, days, showReports);
    const rows = [...new Map(segments.map((n) => [n.item.id, n.item])).values()].sort((a, b) => {
      const first = (c: CaseSummary) =>
        campaignEvents(c)
          .filter((e) => (showReports || e.kind !== "报道") && e.date)
          .map((e) => e.date!)
          .sort()[0] || "";
      return first(a).localeCompare(first(b)) || a.id.localeCompare(b.id);
    });
    const monthly = cases.filter((c) => campaignInMonth(c, month, showReports));
    const monthNodes = moments.filter(
      (m) => m.date.startsWith(month) && !m.isEnd && m.kind !== "报道",
    );
    const counts = monthNodes.reduce<Record<string, number>>(
      (acc, m) => ((acc[m.kind] = (acc[m.kind] || 0) + 1), acc),
      {},
    );
    const picked = moments.filter((m) => m.date === day),
      starts = picked.filter((m) => !m.isEnd),
      ends = picked.filter((m) => m.isEnd);
    const running = runningCampaigns(cases, day, showReports);
    const ongoing = running.filter((r) => !picked.some((m) => m.case.id === r.item.id));
    return {
      days,
      moments,
      segments,
      rows,
      monthly,
      monthNodes,
      counts,
      starts,
      ends,
      running,
      ongoing,
    };
  }, [cases, grid, showReports, month, day]);
  const hoverItem = cases.find((c) => c.id === hover);
  const active = (c: CaseSummary) => ({
    onMouseEnter: () => setHover(c.id),
    onMouseLeave: () => setHover(""),
    onFocus: () => setHover(c.id),
    onBlur: () => setHover(""),
    "data-dim": (!!hoverItem && hover !== c.id) || undefined,
    style: paint(c.brandName),
  });
  const card = (m: (typeof moments)[number]) => (
    <button
      key={`${m.case.id}-${m.event.id}-${m.isEnd}`}
      className={s.card}
      {...active(m.case)}
      onClick={() => onPick(m.case.id)}
    >
      <span>
        {m.case.brandName} · {m.case.campaign?.category || "待整理"}
        <em>
          {m.isEnd ? "收官" : m.kind} · {eventStatus[m.event.status]}
        </em>
      </span>
      <strong>{campaignTitleParts(m.case)[0]}</strong>
      <p>{m.event.note || m.event.label}</p>
      <small>{m.date} · 查看完整活动 ↗</small>
    </button>
  );
  return (
    <div className={s.layout}>
      <div className={s.main}>
        <div className={s.stats}>
          <b>
            本月 {monthly.length} 场活动 · {new Set(monthly.map((c) => c.brandId)).size} 个品牌
          </b>
          <span>
            节点 {monthNodes.length} 个
            {monthNodes.length
              ? `：${Object.entries(counts)
                  .map(([k, v]) => `${k} ${v}`)
                  .join(" · ")}`
              : ""}
          </span>
        </div>
        <div className={s.label}>
          <h3>本月在跑</h3>
          <small>一行一场 · ◆ 关键节点</small>
        </div>
        <div className={s.gantt} aria-label="本月活动时间轨道">
          <div className={s.scale}>
            <span />
            <div style={{ gridTemplateColumns: `repeat(${days.length},1fr)` }}>
              {days.map((d, i) => (
                <span key={d}>
                  {i === 0 || new Date(d).getUTCDay() === 1 || i === days.length - 1 ? i + 1 : ""}
                </span>
              ))}
            </div>
          </div>
          {(expanded ? rows : rows.slice(0, 8)).map((c) => (
            <button
              key={c.id}
              className={s.row}
              {...active(c)}
              onClick={() => onPick(c.id)}
              title={c.title}
            >
              <span className={s.who}>
                <i />
                <b>{brandShort(c.brandName)}</b>
                <span>{campaignTitleParts(c)[0]}</span>
              </span>
              <span className={s.track}>
                {segments
                  .filter((n) => n.item.id === c.id && n.event.end && n.event.end > n.event.date!)
                  .map((n) => (
                    <span
                      key={n.event.id}
                      className={s.bar}
                      data-cut-left={n.continuesBefore || undefined}
                      data-cut-right={n.continuesAfter || undefined}
                      style={{
                        left: `${(n.column / days.length) * 100}%`,
                        width: `${(n.span / days.length) * 100}%`,
                      }}
                    />
                  ))}
                {moments
                  .filter((m) => m.case.id === c.id && !m.isEnd && m.date.startsWith(month))
                  .map((m) => (
                    <span
                      key={m.event.id}
                      className={s.node}
                      data-status={m.event.status}
                      style={{ left: `${((days.indexOf(m.date) + 0.5) / days.length) * 100}%` }}
                      title={`${m.date} ${m.kind} · ${eventStatus[m.event.status]}`}
                    />
                  ))}
                {day.startsWith(month) && (
                  <span
                    className={s.dayline}
                    style={{ left: `${((days.indexOf(day) + 0.5) / days.length) * 100}%` }}
                  />
                )}
              </span>
            </button>
          ))}
          {!rows.length && <p>本月暂无已知具体日期的活动。</p>}
        </div>
        {rows.length > 8 && (
          <button className={s.expand} onClick={() => setExpanded(!expanded)}>
            {expanded ? "收起活动" : `展开其余 ${rows.length - 8} 场`}
          </button>
        )}
        <div className={s.label}>
          <h3>节点日历</h3>
          <small>点日期看当天，悬停看覆盖范围</small>
        </div>
        <div className={s.grid} aria-label="节点日历日期网格">
          {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
            <span className={s.dow} key={d}>
              周{d}
            </span>
          ))}
          {grid.map((d, i) => {
            const ms = moments.filter((m) => m.date === d);
            const inRange =
              hoverItem &&
              campaignEvents(hoverItem).some(
                (e) =>
                  (showReports || e.kind !== "报道") &&
                  exactDate(e.date) &&
                  e.date <= d &&
                  (exactDate(e.end) && e.end >= e.date ? e.end : e.date) >= d,
              );
            return (
              <button
                key={d}
                ref={(el) => {
                  dayRefs.current[d] = el;
                }}
                className={s.cell}
                style={inRange ? paint(hoverItem.brandName) : undefined}
                data-range={inRange || undefined}
                data-has={!!ms.length || undefined}
                data-out={!d.startsWith(month) || undefined}
                data-weekend={i % 7 > 4 || undefined}
                data-today={d === today || undefined}
                aria-current={d === today ? "date" : undefined}
                aria-pressed={day === d}
                aria-label={`${d}，${ms.filter((m) => !m.isEnd).length} 个节点，${ms.filter((m) => m.isEnd).length} 个收官`}
                onClick={() => onDay(d)}
                onKeyDown={(e) => keyboard(e, d)}
              >
                <time>
                  {Number(d.slice(8)) === 1 ? (
                    <>
                      <span className={s.mo}>{Number(d.slice(5, 7))}月</span>1
                      <span className={s.mo}>日</span>
                    </>
                  ) : (
                    Number(d.slice(8))
                  )}
                </time>
                <span className={s.chips}>
                  {ms.slice(0, 3).map((m) => (
                    <span
                      key={`${m.case.id}-${m.event.id}-${m.isEnd}`}
                      className={s.chip}
                      {...active(m.case)}
                      data-status={m.event.status}
                      data-end={m.isEnd || undefined}
                      role="link"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPick(m.case.id);
                      }}
                      title={`${m.case.title} · ${m.isEnd ? "收官" : m.kind} · ${eventStatus[m.event.status]}`}
                    >
                      <em>{m.isEnd ? "· 收官" : m.kind}</em>
                      <span>{brandShort(m.case.brandName)}</span>
                    </span>
                  ))}
                  {ms.length > 3 && <span className={s.more}>+{ms.length - 3}</span>}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <aside className={s.side} aria-label="当天活动" aria-live="polite">
        <div>
          <h3>
            {Number(day.slice(5, 7))} 月 {Number(day.slice(8))} 日{" "}
            <small>
              {["周日", "周一", "周二", "周三", "周四", "周五", "周六"][new Date(day).getUTCDay()]}
            </small>
          </h3>
          <p>
            {starts.length} 个节点 · {running.length} 场活动进行中
          </p>
          {starts.length === 0 && ends.length === 0 && ongoing.length === 0 ? (
            <p>这一天暂无已收录活动节点。</p>
          ) : (
            <>
              {starts.length > 0 && (
                <>
                  <h4>当天发生</h4>
                  {starts.map(card)}
                </>
              )}
              {ends.length > 0 && (
                <>
                  <h4>当天收官</h4>
                  {ends.map(card)}
                </>
              )}
              {ongoing.length > 0 && (
                <>
                  <h4>仍在进行</h4>
                  {ongoing.map(({ item, end }) => {
                    const left = Math.round((Date.parse(end) - Date.parse(day)) / 86400000);
                    return (
                      <button
                        className={s.run}
                        key={item.id}
                        {...active(item)}
                        onClick={() => onPick(item.id)}
                      >
                        <b>{brandShort(item.brandName)}</b>
                        <span>{campaignTitleParts(item)[0]}</span>
                        <small>{left <= 0 ? "今日收官" : `还剩 ${left} 天`}</small>
                      </button>
                    );
                  })}
                </>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

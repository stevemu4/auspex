"use client";
import type { CaseRecord, CampaignEvent } from "../../lib/archive/domain";
import { eventDate, eventStatus } from "../../lib/archive/campaign-view";
import { sourceUrl } from "../../lib/archive/activity-view";
import s from "./campaign-timeline.module.css";
export function CampaignTimeline({
  record,
  day,
  onDate,
  collapseReports = false,
}: {
  record: CaseRecord;
  day?: string;
  onDate?: (date: string) => void;
  collapseReports?: boolean;
}) {
  if (!record.campaign) return null;
  const events = record.campaign.events.filter((e) => !collapseReports || e.kind !== "报道"),
    reports = collapseReports
      ? record.campaign.events
          .filter((e) => e.kind === "报道")
          .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
      : [];
  const dated = events.filter((e) => e.date).sort((a, b) => a.date!.localeCompare(b.date!)),
    undated = events.filter((e) => !e.date);
  function item(e: CampaignEvent) {
    const refs = e.evidenceIds
      .map((id) => record.evidence.find((x) => x.id === id))
      .filter((x) => x && sourceUrl(x.url));
    return (
      <li key={e.id} data-status={e.status} data-current={(!!day && day === e.date) || undefined}>
        <div className={s.date}>
          {e.date && onDate ? (
            <button onClick={() => onDate(e.date!)} aria-label={`定位 ${e.date} ${e.label}`}>
              {eventDate(e)}
            </button>
          ) : (
            <span>{eventDate(e)}</span>
          )}
          <small>{e.kind}</small>
        </div>
        <div className={s.body}>
          <div className={s.title}>
            <strong>{e.label}</strong>
            <span className={s.badge} data-status={e.status}>
              {eventStatus[e.status]}
            </span>
          </div>
          <p>{e.note}</p>
          <div className={s.refs}>
            {refs.map((ref) => (
              <a key={ref!.id} href={ref!.url} target="_blank" rel="noopener noreferrer">
                {ref!.sourceLabel || "来源"} ↗
              </a>
            ))}
          </div>
        </div>
      </li>
    );
  }
  return (
    <section className={s.timeline} aria-label="完整活动节奏">
      <header>
        <div>
          <p>CAMPAIGN TIMELINE</p>
          <h3>完整活动节奏</h3>
        </div>
        <span>{events.length} 个活动阶段</span>
      </header>
      <p className={s.explainer}>按证据串联阶段；没有材料的环节保留空缺。</p>
      {dated.length > 0 && <ol>{dated.map(item)}</ol>}
      {undated.length > 0 && (
        <div className={s.undated}>
          <h4>{dated.length ? "尚未锁定具体日期的阶段" : "目前仅有月份或未定日期"}</h4>
          <ol>{undated.map(item)}</ol>
        </div>
      )}
      {reports.length > 0 && (
        <details className={s.reports}>
          <summary>来源发布记录 · {reports.length} 条</summary>
          <ol>{reports.map(item)}</ol>
        </details>
      )}
      <footer>「来源记载」不等于独立验收；「仅预告」不会随日期过去自动变为已执行。</footer>
    </section>
  );
}

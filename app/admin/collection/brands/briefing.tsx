import { useId, useRef, useState } from "react";
import { ChevronDown, History, TriangleAlert } from "lucide-react";
import { noteStyle } from "./note-style";
import { BrandMark } from "./trend";
import { captureHours, ageDays } from "../../../../lib/archive/xhs-metrics";
import type { Board, Note, Run } from "../../../../lib/archive/xhs-board";
import { freshness, shDay, signals } from "../../../../lib/archive/xhs-metrics";
const hm = (value: string) =>
  new Date(value).toLocaleTimeString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const when = (r: Run) => hm(r.finish ?? r.start);

function warning(r: Run, board: Board) {
  const receipt = board.scheduled?.start === r.start ? board.receipt : undefined;
  const missing = board.unreadBrands[r.start] ?? [];
  if (r.failed)
    return (missing.length === r.failed ? missing.join("、") : r.failed + " 个官号") + " 未读到";
  if (r.problem || receipt?.state === "error") return "巡检异常";
  if (receipt?.code === "INCOMPLETE_NOTES") return "部分详情未读";
  if (receipt?.pending) return receipt.pending + " 篇待推送";
  if (receipt?.state === "partial") return "部分完成";
  return "";
}

function coverage(r: Run, board: Board) {
  if (r.start === board.scheduled?.start && board.receipt) return board.receipt.totalAccounts;
  return r.finish && !r.problem && r.ok + r.failed > 0 ? r.ok + r.failed : null;
}

export function PatrolStatus({ board }: { board: Board }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const r = board.scheduled;
  const after =
    board.latestOther && (!r || board.latestOther.start > r.start) ? board.latestOther : null;
  const alert = r ? warning(r, board) : "";
  const total = r ? coverage(r, board) : null;
  const rows = board.todayRuns;
  const latestOutside = r && !rows.some((v) => v.start === r.start);
  const list = latestOutside ? [r, ...rows].sort((a, b) => b.start.localeCompare(a.start)) : rows;
  return (
    <>
      <button
        className="patrol-toggle"
        ref={trigger}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        data-tone={alert ? "warn" : r?.finish ? "ok" : "muted"}
      >
        <i className="patrol-live" aria-hidden="true" />
        <span>
          {r ? (
            <>
              <b>{when(r)}</b> 定时巡检
            </>
          ) : (
            "暂无定时巡检"
          )}
        </span>
        {r?.finish && (
          <span className="patrol-meter">
            {total !== null && total > 0 && (
              <i aria-hidden="true">
                <b style={{ width: Math.min(100, (r.ok / total) * 100) + "%" }} />
              </i>
            )}
            {total === null ? r.ok + " 个成功" : r.ok + "/" + total}
          </span>
        )}
        {r?.finish && <span className="patrol-pushed">推送 {r.pushed}</span>}
        {r && !r.finish && <span>等待回执</span>}
        {after && (
          <span className="patrol-after">
            <History size={14} />
            随后{after.mode === "history-recovery" ? "补录" : "采集"} {when(after)}
          </span>
        )}
        {alert && (
          <span className="patrol-warn">
            <TriangleAlert size={14} />
            {alert}
          </span>
        )}
        <ChevronDown size={16} className="patrol-chevron" aria-hidden="true" />
      </button>
      <div
        className="patrol-history"
        id={id}
        hidden={!open}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            trigger.current?.focus();
          }
        }}
      >
        <section className="patrol-runbox" aria-label="巡检明细">
          {list.map((v) => {
            const scheduled = v.mode === "scheduled",
              recovery = v.mode === "history-recovery",
              latest = v.start === r?.start,
              count = coverage(v, board);
            const warn = warning(v, board);
            const summary = v.finish
              ? recovery
                ? "补录 " + v.fresh + " 篇"
                : (count === null ? v.ok + " 个官号已读" : v.ok + "/" + count + " 个官号") +
                  " · 推送 " +
                  v.pushed +
                  " 篇"
              : "等待完成回执";
            return (
              <div key={v.start + v.mode} className="patrol-runrow">
                <span className="patrol-tag" data-scheduled={scheduled}>
                  {scheduled ? "定时巡检" : recovery ? "历史补录" : "手动巡检"}
                </span>
                <b>
                  {shDay(v.start) !== board.end && <small>{shDay(v.start).slice(5)} </small>}
                  {hm(v.start)}
                  {v.finish ? "–" + hm(v.finish) : " 起"}
                </b>
                <div>
                  {latest && v.finish ? (
                    <details className="patrol-more">
                      <summary>
                        {summary}
                        {warn && " · " + warn}
                        <ChevronDown size={12} />
                      </summary>
                      <p>
                        本轮新收录 {v.fresh} 篇
                        {board.sampleCount !== null &&
                          " · " + board.sampleCount + " 个官号有粉丝读数"}
                        {board.receipt && " · 待推 " + board.receipt.pending + " 篇"}
                      </p>
                    </details>
                  ) : (
                    <span>
                      {summary}
                      {warn && " · " + warn}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          {!rows.length && <p className="patrol-empty">今天暂无巡检记录</p>}
          <div className="patrol-runrow">
            <span className="patrol-tag">额度</span>
            <b>
              {board.opens ?? "—"}/{board.quota ?? "—"}
            </b>
            <details className="patrol-more">
              <summary>
                今日详情已用 / 上限
                <ChevronDown size={12} />
              </summary>
              <p>近 7 天安全验证 {board.guardCount ?? "—"} 次</p>
            </details>
          </div>
        </section>
      </div>
    </>
  );
}

export function DailyBrief({
  asOf,
  avatars,
  notes,
  end,
  scores,
  onInspect,
}: {
  avatars: Record<string, string>;
  asOf: number;
  notes: Note[];
  end: string;
  scores: Map<string, number>;
  onInspect: (n: Note) => void;
}) {
  const now = asOf;
  const recent = notes.filter(
    (n) =>
      n.brand !== "林里" &&
      n.published &&
      freshness(n, end) === "本周新发" &&
      (n.precision === "day"
        ? ageDays(end, n.published) < 3
        : now >= Date.parse(n.published) && now - Date.parse(n.published) <= 48 * 3600000),
  );

  const weight = (n: Note) =>
    (signals(n).some((s) => ["产品上新", "联名合作", "周边文创", "领取攻略"].includes(s)) ? 2 : 0) +
    ((scores.get(n.id) ?? 0) >= 1.5 ? 3 : 0) +
    (captureHours(n) !== null && captureHours(n)! < 6 ? 1 : 0) +
    (shDay(n.at) === end ? 1 : 0);
  const seen = new Set<string>(),
    events = new Set<string>();
  const picks = recent
    .slice()
    .sort((a, b) => weight(b) - weight(a) || b.at.localeCompare(a.at))
    .filter((n) => {
      const event =
        n.title.match(/[《「]([^》」]{3,30})[》」]/)?.[1] ??
        n.tags.find((t) => t.length >= 5 && /联名|联动/.test(t));
      if (seen.has(n.brand) || (event && events.has(event))) return false;
      if (event) events.add(event);
      seen.add(n.brand);
      return true;
    })
    .slice(0, 3);
  return (
    <section className="xb-panel daily">
      <div className="panel-title">
        <h2>今天值得看</h2>
        <small>{end} · 近 48 小时新发 · 只到日的看近 3 天</small>
      </div>
      <div className="daily-grid">
        {picks.map((n, index) => {
          const { Icon, color } = noteStyle(signals(n)[0]);
          return (
            <button key={n.id} onClick={() => onInspect(n)}>
              <i className="daily-icon" aria-hidden="true" style={{ background: color }}>
                <Icon size={22} />
              </i>
              <small>
                <BrandMark name={n.brand} avatars={avatars} /> · {signals(n)[0]}
              </small>
              <strong>{n.title}</strong>
              <span>
                {(scores.get(n.id) ?? 0) >= 1.5
                  ? "高于同品牌可比样本"
                  : signals(n).includes("领取攻略")
                    ? "可借鉴领取规则的讲法"
                    : "本周有新的品牌动作"}{" "}
                ↗
              </span>
              <small>
                赞 {n.likes ?? "—"}　藏 {n.collects ?? "—"}　评 {n.comments ?? "—"}
              </small>
              <em className="daily-rank" aria-hidden="true">
                {index + 1}
              </em>
            </button>
          );
        })}
      </div>
      {!picks.length && <p>今天尚无符合当前筛选的新发竞品笔记。</p>}
    </section>
  );
}

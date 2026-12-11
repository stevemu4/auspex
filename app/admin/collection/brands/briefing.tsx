import { BrandMark } from "./trend";
import { captureHours, ageDays } from "../../../../lib/archive/xhs-metrics";
import type { Board, Note, Run } from "../../../../lib/archive/xhs-board";
import { freshness, shDay, signals } from "../../../../lib/archive/xhs-metrics";
const clock = (s: string) =>
  new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(s));
function result(r: Run) {
  return !r.finish
    ? "尚无完成回执"
    : r.problem || r.failed
      ? "有异常"
      : r.ok === 0
        ? "未检查账号"
        : "完成";
}
export function CheckStatus({ board }: { board: Board }) {
  const r = board.scheduled,
    other = board.latestOther;
  const receipt = board.receipt;
  return (
    <section className="check-status" aria-label="巡检状态">
      <div>
        <strong>最近定时巡检</strong>{" "}
        {r ? (
          <>
            {clock(r.start)} ·{" "}
            {receipt
              ? ({ checked: "完成", partial: "部分完成", error: "有异常" } as const)[receipt.state]
              : result(r)}{" "}
            · 成功 {r.ok}
            {receipt ? "/" + receipt.totalAccounts : ""} 个账号
            {r.failed > 0 && "，失败 " + r.failed + " 个"} · 新 {r.fresh} 篇 / 推送 {r.pushed} 篇
            {receipt ? " · 待推 " + receipt.pending + " 篇" : ""}
            {receipt?.code === "INCOMPLETE_NOTES" ? " · 部分详情未读" : ""}
          </>
        ) : (
          "暂无定时回执"
        )}
      </div>
      <div>
        <strong>本轮粉丝记录</strong>{" "}
        {board.sampleCount == null ? "暂无快照统计" : board.sampleCount + " 个官号有读数"}
      </div>
      {other && (!r || other.start > r.start) && (
        <div>
          <strong>{other.mode === "history-recovery" ? "随后历史补录" : "随后独立采集"}</strong>{" "}
          {clock(other.start)} · {result(other)} · 新收录 {other.fresh} 篇
        </div>
      )}
      <details>
        <summary>今日全部巡检 · {board.todayRuns.length} 轮</summary>
        {board.todayRuns.map((v, i) => (
          <p key={i}>
            {clock(v.start)} — {v.finish ? clock(v.finish).split(" ").at(-1) : "进行中"} ·{" "}
            {v.mode === "scheduled"
              ? "定时巡检"
              : v.mode === "history-recovery"
                ? "历史补录"
                : "手动巡检"}{" "}
            · 成功 {v.ok} / 失败 {v.failed} · 新增 {v.fresh} / 推送 {v.pushed}
          </p>
        ))}
        <p>近 7 天触发安全验证 {board.guardCount ?? "—"} 次</p>
      </details>
      {board.opens !== null && board.quota !== null && (
        <div>
          今日详情读取 {board.opens} / {board.quota}
        </div>
      )}
    </section>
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
  const today = notes.filter((n) => shDay(n.at) === end);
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
  const other = today.filter((n) => freshness(n, end) !== "本周新发");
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
        {picks.map((n) => (
          <button key={n.id} onClick={() => onInspect(n)}>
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
          </button>
        ))}
      </div>
      {!picks.length && <p>今天尚无符合当前筛选的新发竞品笔记。</p>}
      {other.length > 0 && (
        <details>
          <summary>另有 {other.length} 篇历史、往期或日期待核笔记</summary>
          {other.slice(0, 6).map((n) => (
            <button className="pitch-source" key={n.id} onClick={() => onInspect(n)}>
              {freshness(n, end)} · {n.brand}《{n.title}》
            </button>
          ))}
        </details>
      )}
    </section>
  );
}

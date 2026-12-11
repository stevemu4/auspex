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
      {board.opens !== null && board.quota !== null && (
        <div>
          今日详情读取 {board.opens} / {board.quota}
        </div>
      )}
    </section>
  );
}
export function DailyBrief({
  notes,
  end,
  scores,
  onInspect,
}: {
  notes: Note[];
  end: string;
  scores: Map<string, number>;
  onInspect: (n: Note) => void;
}) {
  const today = notes.filter((n) => shDay(n.at) === end);
  const recent = today.filter((n) => freshness(n, end) === "本周新发" && n.brand !== "林里");
  const other = today.filter((n) => freshness(n, end) !== "本周新发");
  const weight = (n: Note) =>
    (scores.get(n.id) ?? 0) >= 1.5 ? 2 : signals(n).includes("领取攻略") ? 1 : 0;
  const seen = new Set<string>();
  const picks = recent
    .slice()
    .sort((a, b) => weight(b) - weight(a) || b.at.localeCompare(a.at))
    .filter((n) => {
      if (seen.has(n.brand)) return false;
      seen.add(n.brand);
      return true;
    })
    .slice(0, 3);
  return (
    <section className="xb-panel daily">
      <div className="panel-title">
        <h2>今天值得看</h2>
        <small>{end} · 今天收录的本周新帖</small>
      </div>
      <div className="daily-grid">
        {picks.map((n) => (
          <button key={n.id} onClick={() => onInspect(n)}>
            <small>
              {n.brand} · {signals(n)[0]}
            </small>
            <strong>{n.title}</strong>
            <span>
              {weight(n) === 2
                ? "高于同品牌可比样本"
                : weight(n) === 1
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

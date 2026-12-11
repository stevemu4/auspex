import { noteStyle } from "./note-style";
import { useState, type CSSProperties } from "react";
import {
  Activity,
  Flame,
  Gift,
  Heart,
  MessageCircle,
  Sparkles,
  Star,
  Thermometer,
  Layers3,
} from "lucide-react";
import type { Board, Note } from "../../../../lib/archive/xhs-board";
import { ageDays, freshness, shDay, signals } from "../../../../lib/archive/xhs-metrics";
import { BrandMark } from "./trend";
import { CheckStatus } from "./briefing";

export function PatrolStatus({ board }: { board: Board }) {
  const run = board.scheduled;
  const time = run
    ? new Date(run.start).toLocaleTimeString("zh-CN", {
        timeZone: "Asia/Shanghai",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  return (
    <details className="patrol-status">
      <summary>
        <Activity size={15} />
        <strong>{time} 定时巡检</strong>
        <span>
          {board.receipt
            ? run?.ok + "/" + board.receipt.totalAccounts
            : run
              ? run.ok + " 个成功"
              : "暂无回执"}
        </span>
        {board.opens !== null && board.quota !== null && (
          <span>
            额度 {board.opens}/{board.quota}
          </span>
        )}
        {run && <span>推送 {run.pushed} 篇</span>}
        {board.latestOther && (!run || board.latestOther.start > run.start) && (
          <span>
            {board.latestOther.mode === "history-recovery" ? "随后补录" : "随后采集"}{" "}
            {new Date(board.latestOther.start).toLocaleTimeString("zh-CN", {
              timeZone: "Asia/Shanghai",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        )}
        {!!run?.failed && <b>{run.failed} 个异常</b>}
      </summary>
      <CheckStatus board={board} />
    </details>
  );
}

const palette: Record<string, string> = {
  林里: "#ae8013",
  蜜雪冰城: "#bd4546",
  霸王茶姬: "#934442",
  喜茶: "#516375",
  瑞幸咖啡: "#325eaa",
  古茗: "#4e7459",
};
const extra = ["#476a81", "#736187", "#597452", "#93624e", "#507675"];
const color = (brand: string) =>
  palette[brand] ??
  extra[Array.from(brand).reduce((sum, c) => sum + c.charCodeAt(0), 0) % extra.length];
const fmt = (n: number | null) => (n === null ? "—" : n.toLocaleString("zh-CN"));
const isArchive = (n: Note, end: string) =>
  ["历史补录", "发布时间待核", "疑似新发 · 待核"].includes(freshness(n, end));
const isCampaign = (n: Note) =>
  signals(n).some((s) => ["产品上新", "联名合作", "周边文创"].includes(s));

export function Patrol({
  avatars,
  arrivals,
  notes,
  end,
  days,
  seen,
  scores,
  tile,
  changeTile,
  inspect,
  sort,
  sortBy,
}: {
  avatars: Record<string, string>;
  arrivals: string[];
  notes: Note[];
  end: string;
  days: number;
  seen: boolean;
  scores: Map<string, number>;
  tile: string;
  changeTile: (v: string) => void;
  inspect: (n: Note) => void;
  sort: string;
  sortBy: (v: string) => void;
}) {
  const [filter, setFilter] = useState("");

  const [limit, setLimit] = useState(12);
  const labelDate = (n: Note) => (seen ? n.at : n.published!);
  const within = (t: string) => {
    const a = ageDays(end, t);
    return a >= 0 && a < days;
  };
  const normal = notes.filter((n) => !isArchive(n, end));
  const rows = normal.filter((n) => within(labelDate(n)));
  const late = notes.filter((n) => isArchive(n, end) && within(n.at));
  const published = normal.filter((n) => within(n.published!));
  const previous = normal.filter((n) => {
    const a = ageDays(end, n.published!);
    return a >= days && a < 2 * days;
  }).length;
  const delta = published.length - previous;
  const high = rows.filter((n) => (scores.get(n.id) ?? 0) >= 1.5);
  const campaigns = rows.filter(isCampaign);
  const value = (n: Note) =>
    sort === "comments"
      ? (n.comments ?? -1)
      : sort === "collects"
        ? (n.collects ?? -1)
        : sort === "relative"
          ? (scores.get(n.id) ?? -1)
          : 0;
  const feed = (
    tile === "new" ? published : tile === "high" ? high : tile === "campaign" ? campaigns : rows
  )
    .filter((n) => !filter || signals(n).includes(filter))
    .slice()
    .sort(
      (a, b) =>
        value(b) - value(a) ||
        String(tile === "new" ? b.published : labelDate(b)).localeCompare(
          String(tile === "new" ? a.published : labelDate(a)),
        ) ||
        a.id.localeCompare(b.id),
    );
  const added = new Set(arrivals),
    newCount = feed.filter((n) => added.has(n.id)).length;
  const counts = Array.from(
    { length: days },
    (_, i) => published.filter((n) => ageDays(end, n.published!) === days - i - 1).length,
  );
  const maxCount = Math.max(1, ...counts);
  const groups = ["产品上新", "联名合作", "周边文创"].map((k) => ({
    k,
    n: campaigns.filter(
      (n) => signals(n).find((sig) => ["产品上新", "联名合作", "周边文创"].includes(sig)) === k,
    ).length,
  }));
  let offset = 0;
  const segments = groups
    .filter((g) => g.n)
    .map((g) => {
      const from = offset;
      offset += (g.n / campaigns.length) * 100;
      return noteStyle(g.k).color + " " + from + "% " + offset + "%";
    });
  const metrics = [
    {
      key: "new",
      name: days === 7 ? "本周新发" : "近 30 天新发",
      value: published.length,
      help:
        (delta === 0 ? "持平" : (delta > 0 ? "增加 " : "减少 ") + Math.abs(delta) + " 篇") +
        " · 较前 " +
        days +
        " 天",
      icon: Sparkles,
    },
    {
      key: "high",
      name: "早期互动偏高",
      value: high.length,
      help: "≥1.5× 同品牌可比样本中位数",
      icon: Flame,
    },
    {
      key: "campaign",
      name: "上新·联名·周边",
      value: campaigns.length,
      help: new Set(campaigns.map((n) => n.brand)).size + " 个品牌",
      icon: Gift,
    },
  ];
  return (
    <div className="patrol-body">
      <section className="patrol-kpis" aria-label="巡盘指标">
        {metrics.map((m) => (
          <button
            key={m.key}
            aria-pressed={tile === m.key}
            onClick={() => {
              changeTile(tile === m.key ? "" : m.key);
              setLimit(12);
            }}
          >
            <span>
              <m.icon size={16} /> {m.name}
            </span>
            <strong>
              {m.value}
              <small> 篇</small>
            </strong>
            <small>{m.help}</small>
            {m.key === "new" && (
              <span className="mini-bars" aria-hidden="true">
                {counts.map((n, i) => (
                  <i key={i} style={{ height: Math.max(1, (n / maxCount) * 21) }} />
                ))}
              </span>
            )}
            {m.key === "campaign" && segments.length > 0 && (
              <i
                aria-hidden="true"
                className="mini-ring"
                style={{ background: "conic-gradient(" + segments.join(",") + ")" }}
              />
            )}
          </button>
        ))}
      </section>
      <div className="trend-choices signal-strip" aria-label="按信号筛选">
        {Array.from(new Set(rows.flatMap(signals))).map((t) => (
          <button
            key={t}
            aria-pressed={filter === t}
            onClick={() => setFilter(filter === t ? "" : t)}
          >
            {t} · {rows.filter((n) => signals(n).includes(t)).length}
          </button>
        ))}
      </div>
      <section className="patrol-feed">
        <div className="panel-title">
          <h2>
            <Layers3 size={18} />
            动态 <small>{feed.length}</small>
            {newCount > 0 && <small>{newCount} 篇新收录 · 已高亮</small>}
          </h2>
          <select aria-label="动态排序" value={sort} onChange={(e) => sortBy(e.target.value)}>
            <option value="latest">按时间</option>
            <option value="comments">评论优先</option>
            <option value="collects">收藏优先</option>
            <option value="relative">互动倍数优先</option>
          </select>
        </div>
        <div className="patrol-wall">
          {feed.slice(0, limit).map((n) => (
            <button
              className={"patrol-card" + (added.has(n.id) ? " is-new" : "")}
              key={n.id}
              onClick={() => inspect(n)}
              style={{ "--brand": color(n.brand) } as CSSProperties}
            >
              <div
                className="patrol-cover"
                style={{ "--brand": noteStyle(signals(n)[0]).color } as CSSProperties}
              >
                <span>
                  {freshness(n, end)}　{shDay(n.published!).slice(5)}
                </span>
                {signals(n).includes("冷热喝法") ? (
                  <Thermometer aria-hidden="true" />
                ) : isCampaign(n) ? (
                  <Gift aria-hidden="true" />
                ) : (
                  <Layers3 aria-hidden="true" />
                )}
                <strong>{n.title}</strong>
              </div>
              <div className="patrol-foot">
                <BrandMark name={n.brand} avatars={avatars} />
                <span>
                  <Heart />
                  {fmt(n.likes)} <Star />
                  {fmt(n.collects)} <MessageCircle />
                  {fmt(n.comments)}
                </span>
              </div>
            </button>
          ))}
        </div>
        {!feed.length && <p className="empty">当前筛选下暂无笔记。</p>}
        {feed.length > limit && (
          <button className="more" onClick={() => setLimit(limit + 12)}>
            查看更多动态
          </button>
        )}
      </section>
      <details className="xb-panel">
        <summary>补录与日期待核 · {late.length} 篇</summary>
        {late.slice(0, 20).map((n) => (
          <button className="pitch-source" key={n.id} onClick={() => inspect(n)}>
            {n.brand}《{n.title}》 · {freshness(n, end)}
          </button>
        ))}
      </details>
    </div>
  );
}

"use client";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Layers3,
  LayoutDashboard,
  ListFilter,
  Megaphone,
  NotebookPen,
  Search,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import type { Board, Note, Sample } from "../../../../lib/archive/xhs-board";
import "./board.css";
import { TopicPitches } from "./pitches";

const DAY = 86400000;
const fmt = (n: number | null) => (n == null ? "—" : n.toLocaleString("zh-CN"));
const day = (s: string) => new Date(Date.parse(s) + 8 * 3600000).toISOString().slice(0, 10);
const shift = (s: string, days: number) =>
  new Date(Date.parse(s + "T00:00:00Z") + days * DAY).toISOString().slice(0, 10);
const total = (n: Note) =>
  n.likes == null || n.collects == null || n.comments == null
    ? null
    : n.likes + n.collects + n.comments;
function median(rows: Note[]) {
  const values = rows
    .map(total)
    .filter((v) => v !== null)
    .sort((a, b) => a - b);
  if (!values.length) return null;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}
function followerValue(raw: string) {
  const m = raw.replaceAll(",", "").match(/^(\d+(?:\.\d+)?)(万|亿|w)?$/i);
  return m ? Number(m[1]) * (m[2] === "亿" ? 1e8 : m[2] ? 1e4 : 1) : null;
}
function FanChart({ points, start, end }: { points: Sample[]; start: string; end: string }) {
  const values = points.flatMap((s) => {
    const value = followerValue(s.raw);
    return value === null ? [] : [{ day: day(s.at), value, raw: s.raw }];
  });
  if (values.length < 2) return null;
  const min = Math.min(...values.map((p) => p.value)),
    max = Math.max(...values.map((p) => p.value));
  const xy = (p: (typeof values)[number]) => ({
    x: 12 + (476 * (Date.parse(p.day) - Date.parse(start))) / (Date.parse(end) - Date.parse(start)),
    y: max === min ? 46 : 78 - (64 * (p.value - min)) / (max - min),
  });
  return (
    <figure className="xb-chart">
      <figcaption>
        每日粉丝显示值 · {fmt(min)} 至 {fmt(max)}
      </figcaption>
      <svg viewBox="0 0 500 92" role="img" aria-label="每日粉丝趋势，间断日期留空">
        <path d="M12 78H488 M12 14H488" fill="none" stroke="#343a36" />
        {values.map((p, i) => {
          const a = xy(p),
            prev = values[i - 1];
          return (
            <g key={p.day}>
              {prev && shift(prev.day, 1) === p.day && (
                <line
                  x1={xy(prev).x}
                  y1={xy(prev).y}
                  x2={a.x}
                  y2={a.y}
                  stroke="#a6dc69"
                  strokeWidth="2"
                />
              )}
              <circle cx={a.x} cy={a.y} r="3" fill="#a6dc69">
                <title>
                  {p.day} · {p.raw}
                </title>
              </circle>
            </g>
          );
        })}
      </svg>
      <small>
        {start} — {end}
      </small>
    </figure>
  );
}
function FanPanel({
  samples,
  brand,
  start,
  end,
}: {
  samples: Sample[];
  brand: string;
  start: string;
  end: string;
}) {
  const selected = samples
    .filter((s) => day(s.at) <= end && (!brand || s.brand === brand))
    .slice()
    .sort((a, b) => a.at.localeCompare(b.at));
  const profiles = [...new Set(selected.map((s) => s.profile))];
  return (
    <section className="xb-panel">
      <h2>粉丝观察</h2>
      <p className="xb-sub">保留主页显示精度，每日取最后一次有效读数。</p>
      {!profiles.length && <p className="xb-empty">尚无粉丝快照。首次读数用于建立基线。</p>}
      {profiles.map((profile) => {
        const all = selected.filter((s) => s.profile === profile);
        const latest = all[all.length - 1];
        const byDay = new Map(all.map((s) => [day(s.at), s]));
        const points = [...byDay.values()].filter((s) => day(s.at) >= start && day(s.at) <= end);
        const first = points[0],
          last = points.at(-1);
        const v0 = first ? followerValue(first.raw) : null,
          v1 = last ? followerValue(last.raw) : null;
        const change = points.length >= 2 && v0 !== null && v1 !== null ? v1 - v0 : null;
        const approx = first && last && /[万亿w.]/i.test(first.raw + last.raw);
        return (
          <details key={profile} open={!!brand || profiles.length === 1} className="xb-fan">
            <summary>
              <strong>{latest.brand}</strong>
              <b>{latest.raw}</b>
              <small>{day(latest.at)} 观测</small>
            </summary>
            <p>
              {change === null
                ? points.length < 2
                  ? "本期不足两个观测日，涨跌待积累。"
                  : "主页显示下限值，涨跌待确认。"
                : `${day(first.at).slice(5)} 至 ${day(last!.at).slice(5)} · ${approx ? "按显示值约" : ""}${change > 0 ? "+" : ""}${fmt(change)} 人`}
            </p>
            <FanChart points={points} start={start} end={end} />
            {points.length > 0 && (
              <div className="xb-series">
                {points.map((s) => (
                  <span key={s.at}>
                    <small>{day(s.at).slice(5)}</small>
                    <b>{s.raw}</b>
                  </span>
                ))}
              </div>
            )}
          </details>
        );
      })}
    </section>
  );
}
const rooms = [
  { id: "overview", name: "运营总览", icon: LayoutDashboard },
  { id: "weekly", name: "每周选题会", icon: NotebookPen },
  { id: "campaign", name: "上新与联名", icon: Layers3 },
  { id: "month", name: "月度复盘", icon: BarChart3 },
  { id: "notes", name: "笔记资料库", icon: BookOpen },
] as const;
type Room = (typeof rooms)[number]["id"];
const colors = ["#b2d87d", "#8faaff", "#e6ad76", "#b5a0e3", "#72beb7", "#d89aba"];
function searchNote(n: Note, query: string) {
  const tokens = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const text = [n.title, n.brand, n.topic, n.excerpt, ...n.tags].join(" ").toLocaleLowerCase();
  return tokens.every((t) => text.includes(t));
}
function relative(n: Note, notes: Note[]) {
  const peers = notes.filter((x) => x.brand === n.brand && x.id !== n.id && total(x) !== null);
  const base = median(peers),
    value = total(n);
  return peers.length >= 5 && base && value !== null ? value / base : null;
}
function Stats({ notes, topics }: { notes: Note[]; topics: { name: string; rows: Note[] }[] }) {
  const main = topics.filter((t) => t.name !== "其他选题");
  const lead = main[0];
  const cards = [
    {
      label: "巡检收录笔记",
      value: fmt(notes.length),
      suffix: "篇",
      detail: "按首次收录日统计",
      Icon: BookOpen,
    },
    {
      label: "有记录的品牌",
      value: fmt(new Set(notes.map((n) => n.brand)).size),
      suffix: "个",
      detail: "所选范围内有笔记",
      Icon: Users,
    },
    {
      label: "单篇互动中位数",
      value: fmt(median(notes)),
      suffix: "",
      detail: "首次采集的赞、藏、评",
      Icon: Activity,
    },
    {
      label: "常见已识别选题",
      value: lead?.name || "—",
      suffix: "",
      detail: lead
        ? lead.rows.length +
          " 篇 · 占样本 " +
          Math.round((100 * lead.rows.length) / notes.length) +
          "%" +
          (main[1]?.rows.length === lead.rows.length ? " · 并列" : "")
        : "等待样本",
      Icon: Layers3,
    },
  ];
  return (
    <div className="metrics">
      {cards.map(({ label, value, suffix, detail, Icon }, i) => (
        <article key={label}>
          <header>
            <span>{label}</span>
            <Icon size={16} color={colors[i]} />
          </header>
          <strong>
            {value}
            <small>{suffix}</small>
          </strong>
          <footer>{detail}</footer>
        </article>
      ))}
    </div>
  );
}
function Rhythm({
  notes,
  start,
  end,
  onDay,
  focus,
}: {
  notes: Note[];
  start: string;
  end: string;
  onDay: (day: string) => void;
  focus: string;
}) {
  const count = Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1;
  const dates = Array.from({ length: count }, (_, i) => shift(start, i));
  const counts = dates.map((d) => notes.filter((n) => day(n.at) === d).length);
  const max = Math.max(1, ...counts);
  return (
    <section className="xb-panel rhythm">
      <header className="panel-title">
        <div>
          <h2>笔记收录节奏</h2>
          <p>逐日收录篇数 · 北京时间</p>
        </div>
        <CalendarDays size={17} />
      </header>
      <div className="plot">
        <div className="axis-y">
          <span>{max}</span>
          <span>0</span>
        </div>
        <div className="bars">
          {dates.map((d, i) => (
            <button
              onClick={() => onDay(d)}
              aria-label={d + " 收录 " + counts[i] + " 篇"}
              title={d + " · " + counts[i] + " 篇"}
              key={d}
              aria-pressed={focus === d}
            >
              <i
                style={{
                  height: counts[i] ? (100 * counts[i]) / max + "%" : "1px",
                  background: counts[i] === max || focus === d ? "#c3ef90" : undefined,
                }}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="axis-x">
        <span>{start.slice(5)}</span>
        <span>{dates[Math.floor(count / 2)].slice(5)}</span>
        <span>{end.slice(5)}</span>
      </div>
    </section>
  );
}
function Evidence({ note, notes }: { note?: Note; notes: Note[] }) {
  if (!note) return null;
  const ratio = relative(note, notes);
  return (
    <aside className="xb-panel evidence" id="xb-evidence">
      <header className="panel-title">
        <div>
          <h2>原帖速览</h2>
        </div>
        <ClipboardList size={17} />
      </header>
      <div className="eyeline">
        <i />
        {note.brand} <span>／</span> {note.topic}
      </div>
      <h3>{note.title}</h3>
      <p className="excerpt">{note.excerpt || "未保存正文摘录"}</p>
      <div className="evidence-stats">
        {[
          ["赞", note.likes],
          ["藏", note.collects],
          ["评", note.comments],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <b>{fmt(v as number | null)}</b>
          </div>
        ))}
      </div>
      <dl>
        <div>
          <dt>收录日期</dt>
          <dd>{day(note.at)}</dd>
        </div>
        <div>
          <dt>品牌内互动倍数</dt>
          <dd>{ratio === null ? "样本不足" : ratio.toFixed(1) + "×"}</dd>
        </div>
      </dl>
      <p className="fine">倍数以同品牌本期其他笔记的互动中位数为基准，至少需要 5 篇可比笔记。</p>
      <a
        className="source-link"
        href={"https://www.xiaohongshu.com/explore/" + note.id}
        target="_blank"
        rel="noreferrer"
      >
        打开小红书原帖 <ArrowUpRight size={15} />
      </a>
    </aside>
  );
}
export default function BoardView({ board, history = false }: { board: Board; history?: boolean }) {
  const [room, setRoom] = useState<Room>("overview"),
    [brand, setBrand] = useState(""),
    [days, setDays] = useState(30),
    [topic, setTopic] = useState(""),
    [query, setQuery] = useState(""),
    [date, setDate] = useState(""),
    [id, setId] = useState(""),
    [limit, setLimit] = useState(8),
    [order, setOrder] = useState("total"),
    [month, setMonth] = useState("prev"),
    [peer, setPeer] = useState("");
  const currentMonth = board.end.slice(0, 7),
    previousMonth = shift(currentMonth + "-01", -1).slice(0, 7);
  const monthly = room === "month",
    periodEnd = monthly && month === "prev" ? shift(currentMonth + "-01", -1) : board.end;
  const start = monthly ? periodEnd.slice(0, 7) + "-01" : shift(periodEnd, 1 - days);
  const brands = board.brands.slice().sort((a, b) => a.localeCompare(b, "zh-CN"));
  const period = board.notes.filter((n) => day(n.at) >= start && day(n.at) <= periodEnd);
  const own = "林里";
  const scope = period.filter((n) =>
    monthly ? n.brand === own || !peer || n.brand === peer : !brand || n.brand === brand,
  );
  const topics = [...new Set(scope.map((n) => n.topic))]
    .map((name) => ({ name, rows: scope.filter((n) => n.topic === name) }))
    .sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name, "zh-CN"));
  const rankedBrands = brands
    .filter((b) => !peer || !monthly || b === own || b === peer)
    .map((name) => ({ name, rows: period.filter((n) => n.brand === name) }))
    .sort(
      (a, b) => Number(b.name === own) - Number(a.name === own) || b.rows.length - a.rows.length,
    );
  const scoped =
    room === "campaign" && !query.trim()
      ? []
      : scope.filter(
          (n) =>
            (!topic || n.topic === topic) && (!date || day(n.at) === date) && searchNote(n, query),
        );
  const ratios = new Map(scoped.map((n) => [n.id, relative(n, scope)]));
  const score = (n: Note) =>
    order === "relative"
      ? (ratios.get(n.id) ?? -1)
      : order === "collects"
        ? (n.collects ?? -1)
        : order === "comments"
          ? (n.comments ?? -1)
          : (total(n) ?? -1);
  const listed = scoped
    .slice()
    .sort((a, b) =>
      room === "campaign"
        ? a.at.localeCompare(b.at)
        : order === "latest"
          ? b.at.localeCompare(a.at)
          : score(b) - score(a) || b.at.localeCompare(a.at),
    );
  const note = listed.find((n) => n.id === id) ?? listed[0];
  function reset() {
    setTopic("");
    setQuery("");
    setDate("");
    setId("");
    setLimit(8);
  }
  function go(next: Room) {
    reset();
    setRoom(next);
    setDays(next === "weekly" ? 7 : 30);
    setOrder(next === "weekly" ? "relative" : "total");
  }
  function selectNote(n: Note) {
    setId(n.id);
    if (window.innerWidth < 1050)
      requestAnimationFrame(() =>
        document.getElementById("xb-evidence")?.scrollIntoView({ block: "start" }),
      );
  }
  const title = rooms.find((r) => r.id === room)!.name;
  const topicPanel = (
    <section className="xb-panel">
      <header className="panel-title">
        <div>
          <h2>选题表现</h2>
          <p>按标题与话题归类，点选查看样本</p>
        </div>
        <Layers3 size={17} />
      </header>
      <div className="topic-head">
        <span>选题</span>
        <span>篇数</span>
        <span>互动中位数</span>
      </div>
      {topics.map((t, i) => (
        <button
          key={t.name}
          className="topic-row"
          aria-pressed={topic === t.name}
          onClick={() => {
            setTopic(t.name === topic ? "" : t.name);
            setDate("");
            setId("");
            setLimit(8);
          }}
        >
          <span>{t.name}</span>
          <i>
            <em
              style={{
                width: (100 * t.rows.length) / topics[0].rows.length + "%",
                background: colors[i % colors.length],
              }}
            />
          </i>
          <b>{t.rows.length}</b>
          <b>{fmt(median(t.rows))}</b>
        </button>
      ))}
      {!topics.length && <p className="empty">这段时间尚无选题样本。</p>}
    </section>
  );
  const table = (
    <section className="xb-panel">
      <header className="panel-title">
        <div>
          <h2>
            {room === "campaign"
              ? "活动笔记时间线"
              : room === "weekly"
                ? "选题会候选笔记"
                : "笔记明细"}{" "}
            <small>{listed.length}</small>
          </h2>
          <p>
            {room === "campaign"
              ? "按收录先后排列。原文中的活动日期可用于复核实际传播顺序。"
              : "选中一篇查看原文摘录和互动构成"}
          </p>
        </div>
        {room !== "campaign" && (
          <select
            aria-label="笔记排序"
            value={order}
            onChange={(e) => {
              setOrder(e.target.value);
              setLimit(8);
            }}
          >
            <option value="total">总互动优先</option>
            <option value="relative">品牌内倍数优先</option>
            <option value="collects">收藏优先</option>
            <option value="comments">评论优先</option>
            <option value="latest">最新收录优先</option>
          </select>
        )}
      </header>
      {(topic || date) && (
        <button
          className="filter-chip"
          onClick={() => {
            setTopic("");
            setDate("");
          }}
        >
          {[topic, date].filter(Boolean).join(" · ")} <X size={12} />
        </button>
      )}
      <div className="note-table">
        <table>
          <thead>
            <tr>
              <th>笔记 / 品牌</th>
              <th>收录日</th>
              <th>{order === "collects" ? "收藏" : order === "comments" ? "评论" : "互动"}</th>
              <th>品牌内倍数</th>
            </tr>
          </thead>
          <tbody>
            {listed.slice(0, limit).map((n) => (
              <tr key={n.id} data-selected={note?.id === n.id}>
                <td>
                  <button onClick={() => selectNote(n)} aria-pressed={n.id === note?.id}>
                    {n.title}
                  </button>
                  <small>
                    {n.brand} · {n.topic}
                  </small>
                </td>
                <td>{day(n.at).slice(5)}</td>
                <td>
                  {fmt(
                    order === "collects"
                      ? n.collects
                      : order === "comments"
                        ? n.comments
                        : total(n),
                  )}
                </td>
                <td>{ratios.get(n.id) != null ? ratios.get(n.id)!.toFixed(1) + "×" : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {listed.length === 0 && (
        <p className="empty">
          {room === "campaign" && !query.trim()
            ? "输入活动关键词后，这里会列出匹配的笔记。"
            : "没有匹配笔记，可更换品牌、关键词或日期。"}
        </p>
      )}
      {listed.length > limit && (
        <button className="more" onClick={() => setLimit(limit + 20)}>
          查看更多 <ChevronRight size={14} />
        </button>
      )}
    </section>
  );
  const search = (
    <label className="search">
      <Search size={16} />
      <input
        aria-label="搜索笔记"
        placeholder={
          room === "campaign"
            ? "输入产品、IP 或活动名，例如「以闪亮之名」"
            : "搜索标题、话题或正文摘录"
        }
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(8);
          setId("");
        }}
      />
      {query && (
        <button aria-label="清除搜索" onClick={() => setQuery("")}>
          <X size={15} />
        </button>
      )}
    </label>
  );
  return (
    <main className="xb">
      <aside className="rail">
        <div className="logo">
          <i>Λ</i>
          <b>AUSPEX</b>
        </div>
        <div className="rail-section">竞品情报</div>
        <nav>
          {rooms.map(({ id: r, icon: Icon, name }) => (
            <button key={r} aria-current={room === r ? "page" : undefined} onClick={() => go(r)}>
              <Icon size={17} />
              {name}
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <span className="dot" />
          小红书官号巡检{!history && <a href="/admin/collection">返回自动采集 ↗</a>}
        </div>
      </aside>
      <div className="workspace">
        <header className="top">
          <div>
            品牌情报 <ChevronRight size={13} /> <b>{title}</b>
          </div>
          <span className="status">
            <i />
            {history ? "历史样本" : "公司巡检库"}
          </span>
        </header>
        <div className="canvas">
          <header className="hero">
            <div>
              <p>小红书官号监测</p>
              <h1>{room === "overview" ? "竞品运营总览" : title}</h1>
            </div>
            <div className="period">
              <CalendarDays size={15} />
              {start.replaceAll("-", ".")} — {periodEnd.replaceAll("-", ".")}
            </div>
          </header>
          <div className="toolbar">
            <div className="tools">
              <ListFilter size={16} />
              {monthly ? (
                <>
                  <span>林里 对照</span>
                  <select
                    aria-label="对照品牌"
                    value={peer}
                    onChange={(e) => {
                      setPeer(e.target.value);
                      reset();
                    }}
                  >
                    <option value="">全部竞品</option>
                    {brands
                      .filter((b) => b !== own)
                      .map((b) => (
                        <option key={b}>{b}</option>
                      ))}
                  </select>
                </>
              ) : (
                <select
                  aria-label="品牌"
                  value={brand}
                  onChange={(e) => {
                    setBrand(e.target.value);
                    reset();
                  }}
                >
                  <option value="">全部品牌</option>
                  {brands.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              )}
            </div>
            {monthly ? (
              <div className="seg">
                {[
                  ["prev", previousMonth],
                  ["cur", currentMonth + " 至今"],
                ].map(([v, t]) => (
                  <button
                    key={v}
                    aria-pressed={month === v}
                    onClick={() => {
                      setMonth(v);
                      reset();
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            ) : (
              <div className="seg">
                {[7, 30].map((d) => (
                  <button
                    key={d}
                    aria-pressed={days === d}
                    onClick={() => {
                      setDays(d);
                      reset();
                    }}
                  >
                    {d} 天
                  </button>
                ))}
              </div>
            )}
          </div>
          {room !== "notes" && <Stats notes={scope} topics={topics} />}
          <div className="studio">
            <div className="stream">
              {room === "overview" && (
                <>
                  <Rhythm
                    notes={scope}
                    start={start}
                    end={periodEnd}
                    focus={date}
                    onDay={(d) => {
                      setDate(date === d ? "" : d);
                      setTopic("");
                      setLimit(8);
                    }}
                  />
                  {topicPanel}
                </>
              )}
              {room === "weekly" && (
                <>
                  <TopicPitches notes={scoped} onInspect={selectNote} />
                  {topicPanel}
                  {search}
                </>
              )}
              {room === "campaign" && (
                <section className="xb-panel">
                  <header className="panel-title">
                    <div>
                      <h2>查找一次上新或联名</h2>
                      <p>选择品牌，输入同一产品或 IP 名，串起相关笔记。</p>
                    </div>
                    <Megaphone size={18} />
                  </header>
                  {search}
                </section>
              )}
              {room === "notes" && search}
              {room === "month" && (
                <>
                  <section className="xb-panel">
                    <header className="panel-title">
                      <div>
                        <h2>品牌对照</h2>
                        <p>自然月内的已收录样本 · 收藏和评论分别取单篇中位数</p>
                      </div>
                      <Users size={18} />
                    </header>
                    <div className="note-table">
                      <table>
                        <thead>
                          <tr>
                            <th>品牌</th>
                            <th>篇数</th>
                            <th>互动中位数</th>
                            <th>收藏</th>
                            <th>评论</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rankedBrands.map((r) => (
                            <tr key={r.name} data-selected={r.name === own}>
                              <td>
                                <b>{r.name}</b>
                              </td>
                              <td>{r.rows.length}</td>
                              <td>{fmt(median(r.rows))}</td>
                              <td>{fmt(medianMetric(r.rows, "collects"))}</td>
                              <td>{fmt(medianMetric(r.rows, "comments"))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                  <FanPanel
                    samples={board.samples.filter(
                      (s) => !peer || s.brand === own || s.brand === peer,
                    )}
                    brand=""
                    start={start}
                    end={periodEnd}
                  />
                </>
              )}
              {table}
            </div>
            <div className="inspector">
              <Evidence note={note} notes={scope} />
              {room === "overview" && (
                <section className="xb-panel workflow">
                  <header className="panel-title">
                    <h2>运营任务</h2>
                    <ArrowDownRight size={17} />
                  </header>
                  {rooms.slice(1, 4).map(({ id: r, name, icon: Icon }) => (
                    <button key={r} onClick={() => go(r)}>
                      <Icon size={16} />
                      {name}
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </section>
              )}
              {room === "overview" && (
                <FanPanel samples={board.samples} brand={brand} start={start} end={periodEnd} />
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
function medianMetric(rows: Note[], key: "collects" | "comments") {
  const vals = rows
    .map((n) => n[key])
    .filter((n) => n !== null)
    .sort((a, b) => a - b);
  if (!vals.length) return null;
  return (vals[Math.floor((vals.length - 1) / 2)] + vals[Math.floor(vals.length / 2)]) / 2;
}

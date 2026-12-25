"use client";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronRight,
  Layers3,
  Radar,
  ListFilter,
  Megaphone,
  NotebookPen,
  Search,
  Users,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ageDays,
  captureHours,
  comparableRatios,
  fanChange,
  precisionChange,
  freshness,
  signals,
} from "../../../../lib/archive/xhs-metrics";
import { pitchWeek, assets, type Asset } from "../../../../lib/archive/xhs-pitches";
import { DailyBrief, PatrolStatus } from "./briefing";
import { noteStyle } from "./note-style";
import { Trend } from "./trend";
import { Patrol } from "./patrol";
import { useBoardLocation, updateBoardLocation } from "./board-url";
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
  if (!values.length) return null;
  const min = Math.min(...values.map((p) => p.value)),
    max = Math.max(...values.map((p) => p.value));
  const xy = (p: (typeof values)[number]) => ({
    x:
      end === start
        ? 250
        : 12 +
          (476 * (Date.parse(p.day) - Date.parse(start))) / (Date.parse(end) - Date.parse(start)),
    y: max === min ? 46 : 78 - (64 * (p.value - min)) / (max - min),
  });
  return (
    <figure className="xb-chart">
      <figcaption>
        每日粉丝显示值 · {fmt(min)} 至 {fmt(max)}
      </figcaption>
      <svg viewBox="0 0 500 96" role="img" aria-label="每日粉丝趋势，间断日期留空">
        <path d="M12 78H488 M12 14H488" fill="none" stroke="var(--ui-line)" strokeWidth="1" />
        <text x="12" y="11" fontSize="9" fill="#5c626b" fontFamily="var(--ui-num)">
          {fmt(max)}
        </text>
        <text x="12" y="91" fontSize="9" fill="#5c626b" fontFamily="var(--ui-num)">
          {fmt(min)}
        </text>
        {values.map((p, i) => {
          const a = xy(p),
            prev = values[i - 1];
          const isPeak = p.value === max && max > min;
          return (
            <g key={p.day}>
              {prev && (
                <line
                  strokeDasharray={shift(prev.day, 1) === p.day ? undefined : "4 5"}
                  x1={xy(prev).x}
                  y1={xy(prev).y}
                  x2={a.x}
                  y2={a.y}
                  stroke="var(--ui-accent-strong)"
                  strokeWidth="2.2"
                />
              )}
              <circle
                cx={a.x}
                cy={a.y}
                r={isPeak ? 4 : 3}
                fill={isPeak ? "var(--ui-accent)" : "var(--ui-accent-strong)"}
              >
                <title>{p.day + " · " + p.raw}</title>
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
        const baseline = all.filter((s) => day(s.at) < start).at(-1);
        const first = baseline ?? points[0],
          last = points.at(-1);
        const change =
          first && last && first.at !== last.at ? fanChange(first.raw, last.raw) : null;
        const interval = first && last && change ? precisionChange(first.raw, last.raw) : null;
        return (
          <details key={profile} open={!!brand || profiles.length === 1} className="xb-fan">
            <summary>
              <strong>{latest.brand}</strong>
              <b>{latest.raw}</b>
              <small>{day(latest.at)} 观测</small>
            </summary>
            <p>
              {change && first && last
                ? day(first.at) + " 至 " + day(last.at) + " · " + change
                : points.length
                  ? "首次读数用于建立基线，涨跌待积累。"
                  : "本期暂无读数。"}
            </p>
            {interval && interval.low !== interval.high && (
              <small>
                按主页显示精度估计，变化范围 {interval.low.toLocaleString("zh-CN")} 至{" "}
                {interval.high.toLocaleString("zh-CN")} 人。
              </small>
            )}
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
  { id: "overview", name: "今日巡盘", icon: Radar },
  { id: "weekly", name: "每周选题会", icon: NotebookPen },
  { id: "trend", name: "品牌走势", icon: Activity },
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
function Stats({ notes, topics }: { notes: Note[]; topics: { name: string; rows: Note[] }[] }) {
  const main = topics.filter((t) => t.name !== "其他选题");
  const lead = main[0];
  const cards = [
    {
      label: "窗口内笔记",
      value: fmt(notes.length),
      suffix: "篇",
      detail: "按所选日期口径统计",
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
  label,
}: {
  notes: Note[];
  start: string;
  end: string;
  onDay: (day: string) => void;
  focus: string;
  label: string;
}) {
  const count = Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1;
  const dates = Array.from({ length: count }, (_, i) => shift(start, i));
  const counts = dates.map((d) => notes.filter((n) => day(n.at) === d).length);
  const max = Math.max(1, ...counts);
  return (
    <section className="xb-panel rhythm">
      <header className="panel-title">
        <div>
          <h2>笔记{label}节奏</h2>
          <p>逐日{label}篇数 · 北京时间</p>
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
              aria-label={d + " " + label + " " + counts[i] + " 篇"}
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
function RelatedCase({ id, brand }: { id: string; brand: string }) {
  const [state, set] = useState<{ caseId?: string; jobId?: string; unavailable?: boolean }>();
  useEffect(() => {
    const ctrl = new AbortController();
    void fetch("/api/archive/note-link/" + encodeURIComponent(id), {
      cache: "no-store",
      signal: ctrl.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((x) => {
        if (!ctrl.signal.aborted) set(x);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) set({ unavailable: true });
      });
    return () => ctrl.abort();
  }, [id]);
  if (!state) return <small>正在核对投料记录…</small>;
  if (state.caseId)
    return (
      <Link className="source-link" href={"/c/" + state.caseId}>
        查看已关联案卷 ↗
      </Link>
    );
  if (state.jobId)
    return (
      <Link className="source-link" href={"/?ingest=1&job=" + encodeURIComponent(state.jobId)}>
        继续官号草稿 ↗
      </Link>
    );
  return (
    <p className="fine">
      {state.unavailable ? "暂时无法核对关联。" : "未找到这篇笔记的直接投料记录。"}
      <Link href={"/ask?q=" + encodeURIComponent(brand)}>查同品牌案卷</Link>
      {!state.unavailable && (
        <>
          {" "}
          · <Link href="/?ingest=1">确认未收录后投料</Link>
        </>
      )}
    </p>
  );
}
function Evidence({
  openTrend,
  note,
  ratio,
  end,
  close,
}: {
  note: Note;
  ratio?: number;
  end: string;
  close: () => void;
  openTrend: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const hours = captureHours(note);
  const { Icon, color } = noteStyle(signals(note)[0]);
  const saves =
    note.likes !== null && note.likes > 0 && note.collects !== null
      ? note.collects / note.likes
      : null;
  return (
    <dialog
      ref={ref}
      className="xb-panel evidence"
      id="xb-evidence"
      aria-label="原帖速览"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close();
        }
      }}
    >
      <header className="panel-title">
        <div>
          <h2>原帖速览</h2>
        </div>
        <button aria-label="关闭原帖" onClick={close}>
          <X size={20} />
        </button>
      </header>
      <div className="evidence-cover" style={{ background: color }}>
        <Icon aria-hidden="true" />
        <small>
          {freshness(note, end)} · {signals(note)[0]}
        </small>
        <h3>{note.title}</h3>
      </div>
      <p>
        <strong>{note.brand}</strong> · {note.photos ?? 0} 张图
      </p>
      <div className={"capture-line" + (hours === null ? " coarse" : "")}>
        <span>发布 {note.published ? day(note.published) : "待核"}</span>
        <i />
        <span>收录 {day(note.at)}</span>
      </div>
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
          <dt>发布日</dt>
          <dd>
            {note.published ? day(note.published) : "待核"}
            {note.precision === "day" ? " · 只到日" : ""}
            {note.publishedRaw && <small> · 页面显示 {note.publishedRaw}</small>}
          </dd>
        </div>
        <div>
          <dt>收录日期</dt>
          <dd>{day(note.at)}</dd>
        </div>
        <div>
          <dt>品牌内互动倍数</dt>
          <dd>{ratio == null ? "暂无可比倍数" : ratio.toFixed(1) + "×"}</dd>
        </div>
      </dl>
      <p className="fine">
        {hours === null
          ? "发布时间精度不足，无法按小时比较。"
          : hours < 6
            ? "采集时不足 6 小时，互动尚早。"
            : "与近 30 天同品牌、相近采集帖龄的至少 3 篇完整互动样本比较。"}
      </p>
      <p className="save-ratio">
        <b>{saves === null ? "—" : Math.round(saves * 100) + "%"}</b> 藏赞比 ·{" "}
        {ratio === undefined ? "暂无同品牌早期比较" : ratio.toFixed(1) + "× 同品牌可比样本"}
      </p>
      <RelatedCase key={note.id} id={note.id} brand={note.brand} />
      <p className="excerpt">{note.excerpt || "未保存正文摘录"}</p>
      <button className="more" onClick={openTrend}>
        看走势 · {note.brand}
      </button>
      <a
        className="source-link"
        href={"https://www.xiaohongshu.com/explore/" + note.id}
        target="_blank"
        rel="noreferrer"
      >
        打开小红书原帖 <ArrowUpRight size={15} />
      </a>
    </dialog>
  );
}
export default function BoardView({
  arrivals = [],
  board,
  canViewHistory = false,
}: {
  board: Board;
  canViewHistory?: boolean;
  history?: boolean;
  arrivals?: string[];
}) {
  const { params, update, closeNote } = useBoardLocation();
  const room: Room = rooms.find((r) => r.id === params.get("room"))?.id ?? "overview";
  const brand = params.get("brand") || "",
    topic = params.get("sig") || "",
    query = params.get("q") || "",
    date = params.get("date") || "",
    id = params.get("note") || "",
    peer = params.get("peer") || "";
  const month = params.get("month") === "cur" ? "cur" : "prev",
    days = params.get("days") === "7" || (!params.has("days") && room === "overview") ? 7 : 30,
    order = params.get("sort") || "latest";
  const basis = params.get("basis") === "seen" ? "seen" : "published";
  const [limit, setLimit] = useState(8);
  const emptyFilters = { sig: "", q: "", date: "", note: "" };
  const week = pitchWeek(board.end);
  const assetKey = "auspex-brand-assets:" + week;
  const confirmed = (params.get("assetWeek") === week ? params.get("assets") || "" : "")
    .split(",")
    .filter((k): k is Asset => Object.hasOwn(assets, k));
  useEffect(() => {
    if (new URLSearchParams(location.search).get("assetWeek") !== week) {
      try {
        const saved = localStorage.getItem(assetKey);
        if (saved) {
          updateBoardLocation({ assets: saved, assetWeek: week });
        }
      } catch {}
    }
  }, [week, assetKey]);
  const saveAssets = (keys: Asset[]) => {
    const value = keys.join(",") || "none";
    update({ assets: value, assetWeek: week });
    try {
      localStorage.setItem(assetKey, value);
    } catch {}
  };
  const go = (next: Room) => {
    setLimit(8);
    update({
      ...emptyFilters,
      room: next,
      tile: "",
      days: next === "weekly" || next === "overview" ? "7" : "30",
      sort: "latest",
    });
  };
  const selectNote = (n: Note) => update({ note: n.id }, !id);
  const currentMonth = board.end.slice(0, 7),
    previousMonth = shift(currentMonth + "-01", -1).slice(0, 7);
  const monthly = room === "month",
    periodEnd = monthly && month === "prev" ? shift(currentMonth + "-01", -1) : board.end;
  const start = monthly ? periodEnd.slice(0, 7) + "-01" : shift(periodEnd, 1 - days);
  const brands = board.brands.slice().sort((a, b) => a.localeCompare(b, "zh-CN"));
  const timestamp = (n: Note) => (basis === "seen" || room === "weekly" ? n.at : n.published);
  const period = board.notes.filter((n) => {
    const t = timestamp(n);
    return t && day(t) >= start && day(t) <= periodEnd;
  });
  const baseScores = comparableRatios(board.notes, periodEnd);
  const own = "林里";
  const scope = period.filter((n) =>
    monthly ? n.brand === own || !peer || n.brand === peer : !brand || n.brand === brand,
  );
  const topics = [...new Set(scope.flatMap(signals))]
    .map((name) => ({ name, rows: scope.filter((n) => signals(n).includes(name)) }))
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
            (!topic || signals(n).includes(topic)) &&
            (!date || day(timestamp(n)!) === date) &&
            searchNote(n, query),
        );
  const ratios = baseScores;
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
        ? String(timestamp(a)).localeCompare(String(timestamp(b)))
        : order === "latest"
          ? String(timestamp(b)).localeCompare(String(timestamp(a)))
          : score(b) - score(a) || b.at.localeCompare(a.at),
    );
  const note = id ? board.notes.find((n) => n.id === id) : undefined;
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
            update({ sig: topic === t.name ? "" : t.name, date: "", note: "" });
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
              ? "按所选日期口径排列，可从原帖核对实际活动日期。"
              : "选中一篇查看原文摘录和互动构成"}
          </p>
        </div>
        {room !== "campaign" && (
          <select
            aria-label="笔记排序"
            value={order}
            onChange={(e) => {
              update({ sort: e.target.value });
              setLimit(8);
            }}
          >
            <option value="total">总互动优先</option>
            <option value="relative">品牌内倍数优先</option>
            <option value="collects">收藏优先</option>
            <option value="comments">评论优先</option>
            <option value="latest">按时间排序</option>
          </select>
        )}
      </header>
      {(topic || date) && (
        <button
          className="filter-chip"
          onClick={() => {
            update({ sig: "", date: "" });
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
              <th>{room === "weekly" || basis === "seen" ? "收录日" : "发布日"}</th>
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
                <td>{day(timestamp(n)!).slice(5)}</td>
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
          update({ q: e.target.value, note: "" });
          setLimit(8);
        }}
      />
      {query && (
        <button aria-label="清除搜索" onClick={() => update({ q: "" })}>
          <X size={15} />
        </button>
      )}
    </label>
  );
  return (
    <main className="xb">
      <div className="workspace">
        {room === "overview" && (
          <header className="patrol-heading">
            <h1>品牌官号看板</h1>
            <PatrolStatus board={board} />
          </header>
        )}
        <nav className="board-tabs" aria-label="看板栏目">
          {rooms
            .filter((item) => item.id !== "campaign" || room === "campaign")
            .map(({ id: r, icon: Icon, name }) => (
              <button key={r} aria-current={room === r ? "page" : undefined} onClick={() => go(r)}>
                <Icon size={15} />
                {name}
              </button>
            ))}
        </nav>
        <div className="canvas">
          {room !== "overview" && (
            <header className="hero">
              <div>
                {canViewHistory && (
                  <Link
                    className="history-link"
                    prefetch={false}
                    href="/admin/collection/brands/history"
                  >
                    历史笔记与图片 ↗
                  </Link>
                )}
                <h1>{title}</h1>
              </div>
              <div className="period">
                <CalendarDays size={15} />
                {(room === "trend"
                  ? shift(
                      board.end,
                      1 -
                        ([7, 15].includes(Number(params.get("span")))
                          ? Number(params.get("span"))
                          : 30),
                    )
                  : start
                ).replaceAll("-", ".")}{" "}
                — {periodEnd.replaceAll("-", ".")}
              </div>
            </header>
          )}
          {room !== "trend" && (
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
                        update({ ...emptyFilters, peer: e.target.value });
                        setLimit(8);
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
                      update({ ...emptyFilters, brand: e.target.value });
                      setLimit(8);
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
                        update({ ...emptyFilters, month: v });
                        setLimit(8);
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
                        update({ ...emptyFilters, days: String(d) });
                        setLimit(8);
                      }}
                    >
                      {d} 天
                    </button>
                  ))}
                </div>
              )}
              {room === "overview" && (
                <div className="seg" aria-label="日期口径">
                  {(["published", "seen"] as const).map((v) => (
                    <button
                      key={v}
                      aria-pressed={basis === v}
                      onClick={() => update({ basis: v, date: "", tile: "" })}
                    >
                      {v === "seen" ? "按收录" : "按发布"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {room === "overview" && (
            <>
              <DailyBrief
                asOf={board.asOf}
                avatars={board.avatars}
                notes={board.notes.filter(
                  (n) =>
                    (!brand || n.brand === brand) &&
                    (!topic || signals(n).includes(topic)) &&
                    searchNote(n, query),
                )}
                end={board.end}
                scores={baseScores}
                onInspect={selectNote}
              />
              <Patrol
                avatars={board.avatars}
                arrivals={arrivals}
                key={[brand, days, basis].join("/")}
                notes={board.notes.filter(
                  (n) =>
                    (!brand || n.brand === brand) &&
                    (!topic || signals(n).includes(topic)) &&
                    searchNote(n, query),
                )}
                seen={basis === "seen"}
                end={board.end}
                days={days}
                scores={baseScores}
                inspect={selectNote}
                tile={params.get("tile") || ""}
                changeTile={(tile) => update({ tile })}
                sort={order}
                sortBy={(sort) => update({ sort })}
              />
              {canViewHistory && (
                <Link
                  className="history-link"
                  prefetch={false}
                  href="/admin/collection/brands/history"
                >
                  历史笔记与图片 ↗
                </Link>
              )}
            </>
          )}
          {room !== "trend" && room !== "overview" && room !== "weekly" && (
            <label className="basis">
              日期口径{" "}
              <select
                aria-label="日期口径"
                value={basis}
                onChange={(e) => update({ basis: e.target.value, date: "" })}
              >
                <option value="published">按发布日</option>
                <option value="seen">按收录日</option>
              </select>
            </label>
          )}
          {room === "month" && <Stats notes={scope} topics={topics} />}
          {room === "trend" && (
            <Trend
              board={board}
              params={params}
              update={update}
              inspect={selectNote}
              scores={baseScores}
            />
          )}
          <div className="studio">
            <div className="stream">
              {room === "overview" && <>{topicPanel}</>}
              {room === "weekly" && (
                <>
                  <TopicPitches
                    since={board.scheduled?.start}
                    notes={board.notes.filter(
                      (n) =>
                        (!brand || n.brand === brand) &&
                        (!topic || signals(n).includes(topic)) &&
                        searchNote(n, query) &&
                        ageDays(board.end, n.at) < Math.max(14, days),
                    )}
                    end={board.end}
                    confirmed={confirmed}
                    onAssets={saveAssets}
                    scores={baseScores}
                    onInspect={selectNote}
                  />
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
              {room === "notes" && (
                <>
                  {search}
                  <button className="more" onClick={() => go("campaign")}>
                    查看上新与联名时间线
                  </button>
                </>
              )}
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
                  <Rhythm
                    notes={scope.map((n) => ({ ...n, at: timestamp(n)! }))}
                    start={start}
                    end={periodEnd}
                    focus={date}
                    onDay={(d) => update({ date: date === d ? "" : d })}
                    label={basis === "published" ? "发布" : "收录"}
                  />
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
              {room !== "trend" && table}
            </div>
            <div className="inspector">
              {note && (
                <Evidence
                  openTrend={() => update({ room: "trend", brands: note.brand, note: "" })}
                  note={note}
                  ratio={ratios.get(note.id)}
                  end={periodEnd}
                  close={closeNote}
                />
              )}
              {id && !note && <button onClick={closeNote}>所选笔记不在当前数据窗口，关闭</button>}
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
